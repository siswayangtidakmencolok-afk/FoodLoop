"""Deterministic source grouping and duplicate quarantine for leakage prevention."""

from __future__ import annotations

import hashlib
import re
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

from .labels import extract_authoritative_folder_label

AUG_PREFIX_RE = re.compile(r"^aug_(\d+)_(.+)$", re.IGNORECASE)


@dataclass
class PreparedRecord:
    relative_path: str
    folder_name: str
    normalized_label: str
    sha256: str
    is_valid: bool
    source_group_id: str
    lineage_evidence: str
    split_eligible: bool
    quarantine_reason: str


class _UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def build_source_groups(inventory_rows: list[dict[str, str]]) -> list[PreparedRecord]:
    """Build deterministic source_group_id values and quarantine duplicates/conflicts.

    Grouping evidence used:
    1. Exact SHA-256 hash matches.
    2. Confirmed aug_<N>_<stem> filenames matched to <stem> in the same folder.
    """
    n = len(inventory_rows)
    uf = _UnionFind(n)

    sha_to_indices: dict[str, list[int]] = defaultdict(list)
    folder_fname_to_idx: dict[tuple[str, str], int] = {}
    aug_links: list[tuple[int, str, str]] = []

    extracted_labels: list[tuple[str, str]] = []
    for idx, row in enumerate(inventory_rows):
        rel = row["relative_path"].replace("\\", "/")
        folder, label = extract_authoritative_folder_label(rel)
        extracted_labels.append((folder, label))

        sha = (row.get("sha256") or "").strip()
        if sha:
            sha_to_indices[sha].append(idx)

        p = Path(rel)
        fname = p.name
        folder_key = p.parent.as_posix()
        folder_fname_to_idx[(folder_key, fname)] = idx

        m = AUG_PREFIX_RE.match(fname)
        if m:
            base_fname = m.group(2)
            aug_links.append((idx, folder_key, base_fname))

    # 1. Union exact SHA-256 duplicates
    for indices in sha_to_indices.values():
        if len(indices) > 1:
            first = indices[0]
            for other in indices[1:]:
                uf.union(first, other)

    # 2. Union aug_<N>_<stem> with its exact original <stem> in the same folder
    stem_groups: dict[tuple[str, str], list[int]] = defaultdict(list)
    confirmed_aug_indices: set[int] = set()
    for idx, folder_key, base_fname in aug_links:
        stem_groups[(folder_key, base_fname)].append(idx)

    for (folder_key, base_fname), aug_indices in stem_groups.items():
        orig_idx = folder_fname_to_idx.get((folder_key, base_fname))
        if orig_idx is not None:
            confirmed_aug_indices.add(orig_idx)
            for a_idx in aug_indices:
                confirmed_aug_indices.add(a_idx)
                uf.union(orig_idx, a_idx)
        elif len(aug_indices) > 1:
            first = aug_indices[0]
            for other in aug_indices[1:]:
                uf.union(first, other)

    # Determine SHA-256 quarantine status
    sha_quarantine_reason: dict[int, str] = {}
    for sha, indices in sha_to_indices.items():
        if len(indices) <= 1:
            continue
        labels_in_sha = {extracted_labels[i][1] for i in indices}
        if len(labels_in_sha) > 1:
            # Cross-label exact duplicate: contradictory ground truth -> quarantine ALL
            for i in indices:
                sha_quarantine_reason[i] = "cross_label_sha256_duplicate"
        else:
            # Same-label exact duplicate: keep 1 canonical (prefer non-aug_, lexicographically first)
            sorted_idx = sorted(
                indices,
                key=lambda i: (
                    bool(AUG_PREFIX_RE.match(Path(inventory_rows[i]["relative_path"]).name)),
                    inventory_rows[i]["relative_path"],
                ),
            )
            for i in sorted_idx[1:]:
                sha_quarantine_reason[i] = "redundant_sha256_duplicate"

    # Compute connected component IDs
    comp_members: dict[int, list[int]] = defaultdict(list)
    for idx in range(n):
        comp_members[uf.find(idx)].append(idx)

    comp_group_id: dict[int, str] = {}
    comp_mixed_labels: set[int] = set()
    for root, members in comp_members.items():
        member_paths = sorted(inventory_rows[i]["relative_path"] for i in members)
        digest = hashlib.sha256("\n".join(member_paths).encode("utf-8")).hexdigest()[:12]
        comp_group_id[root] = f"grp_{digest}"
        if len({extracted_labels[i][1] for i in members}) > 1:
            comp_mixed_labels.add(root)

    records: list[PreparedRecord] = []
    for idx, row in enumerate(inventory_rows):
        rel = row["relative_path"].replace("\\", "/")
        folder, label = extracted_labels[idx]
        sha = (row.get("sha256") or "").strip()
        is_valid = str(row.get("is_valid", "")).strip().lower() == "true"
        root = uf.find(idx)
        group_id = comp_group_id[root]
        group_size = len(comp_members[root])

        if not is_valid:
            q_reason = "invalid_image"
        elif label in ("unknown", "conflicting"):
            q_reason = f"invalid_label_{label}"
        elif idx in sha_quarantine_reason:
            q_reason = sha_quarantine_reason[idx]
        elif root in comp_mixed_labels:
            q_reason = "cross_label_lineage_conflict"
        else:
            q_reason = ""

        if idx in confirmed_aug_indices:
            evidence = "confirmed_aug_family"
        elif sha and len(sha_to_indices[sha]) > 1:
            evidence = "exact_sha256_group"
        elif group_size > 1:
            evidence = "shared_aug_stem_without_original"
        else:
            evidence = "singleton_unverified_near_dup"

        records.append(
            PreparedRecord(
                relative_path=rel,
                folder_name=folder,
                normalized_label=label,
                sha256=sha,
                is_valid=is_valid,
                source_group_id=group_id,
                lineage_evidence=evidence,
                split_eligible=(q_reason == ""),
                quarantine_reason=q_reason,
            )
        )
    return records
