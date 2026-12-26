"""Near-duplicate adjudication, contact sheet generation, and confirmed group merging."""

from __future__ import annotations

import hashlib
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from PIL import Image, ImageDraw

from .duplicates import hamming_distance_hex
from .grouping import PreparedRecord, _UnionFind

TIMESTAMP_RE = re.compile(r"(\d{8})_(\d{6})")


@dataclass(frozen=True)
class AdjudicatedPair:
    path_a: str
    split_a: str
    group_a: str
    label_a: str
    phash_a: str
    path_b: str
    split_b: str
    group_b: str
    label_b: str
    phash_b: str
    hamming_distance: int
    same_folder: bool
    timestamp_a: str
    timestamp_b: str
    time_diff_seconds: int | None
    adjudication: str  # "confirmed_same_session" | "uncertain_candidate" | "likely_false_positive"
    reason: str


def extract_filename_timestamp(path_str: str) -> datetime | None:
    """Extract YYYYMMDD_HHMMSS timestamp from filename if present."""
    name = Path(path_str).name
    m = TIMESTAMP_RE.search(name)
    if not m:
        return None
    try:
        return datetime.strptime(f"{m.group(1)}_{m.group(2)}", "%Y%m%d_%H%M%S")
    except ValueError:
        return None


def classify_candidate_pair(row: dict[str, str], session_window_seconds: int = 120) -> AdjudicatedPair:
    """Classify a cross-split candidate pair using folder, timestamp, and pHash evidence."""
    path_a = row["path_a"]
    path_b = row["path_b"]
    dist = int(row["hamming_distance"])
    same_folder = path_a.split("/")[0] == path_b.split("/")[0]

    ts_a = extract_filename_timestamp(path_a)
    ts_b = extract_filename_timestamp(path_b)
    diff_sec: int | None = int(abs((ts_a - ts_b).total_seconds())) if (ts_a and ts_b) else None

    if not same_folder and dist >= 4:
        adj = "likely_false_positive"
        reason = "different_folder_and_distance_ge_4"
    elif same_folder and diff_sec is not None and diff_sec <= session_window_seconds and dist <= 4:
        adj = "confirmed_same_session"
        reason = f"same_folder_and_capture_within_{diff_sec}s_dist_{dist}"
    elif dist == 6 and diff_sec is not None and diff_sec > 86400:
        adj = "likely_false_positive"
        reason = "dist_6_and_captured_different_days"
    elif dist == 6 and not same_folder:
        adj = "likely_false_positive"
        reason = "dist_6_different_folder"
    else:
        adj = "uncertain_candidate"
        reason = f"same_folder={same_folder}_dist={dist}_time_diff={diff_sec}"

    return AdjudicatedPair(
        path_a=path_a,
        split_a=row["split_a"],
        group_a=row["group_a"],
        label_a=row["label_a"],
        phash_a=row["phash_a"],
        path_b=path_b,
        split_b=row["split_b"],
        group_b=row["group_b"],
        label_b=row["label_b"],
        phash_b=row["phash_b"],
        hamming_distance=dist,
        same_folder=same_folder,
        timestamp_a=ts_a.isoformat() if ts_a else "",
        timestamp_b=ts_b.isoformat() if ts_b else "",
        time_diff_seconds=diff_sec,
        adjudication=adj,
        reason=reason,
    )


def build_contact_sheet(
    pairs: list[AdjudicatedPair],
    dataset_root: Path,
    out_path: Path,
    thumb_size: int = 160,
) -> None:
    """Render side-by-side image pairs with labels into a PNG contact sheet."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not pairs:
        return
    pad = 12
    text_h = 36
    row_h = thumb_size + text_h + pad
    col_w = thumb_size * 2 + pad * 3
    canvas = Image.new("RGB", (col_w, row_h * len(pairs) + pad), color=(248, 248, 248))
    draw = ImageDraw.Draw(canvas)

    for idx, p in enumerate(pairs):
        y = pad + idx * row_h
        for col, rel in enumerate((p.path_a, p.path_b)):
            x = pad + col * (thumb_size + pad)
            img_path = dataset_root / rel
            if img_path.is_file():
                with Image.open(img_path) as im:
                    thumb = im.convert("RGB").resize((thumb_size, thumb_size), Image.Resampling.BILINEAR)
                canvas.paste(thumb, (x, y))
        caption = (
            f"d={p.hamming_distance} [{p.adjudication}] | "
            f"{p.split_a}: {Path(p.path_a).name[:24]} <-> {p.split_b}: {Path(p.path_b).name[:24]}"
        )
        draw.text((pad, y + thumb_size + 6), caption, fill=(20, 20, 20))

    canvas.save(out_path, format="PNG")


def screen_aug_family_vs_singletons(
    eligible_rows: list[dict[str, str]],
    phash_by_path: dict[str, str],
    hamming_threshold: int = 4,
) -> list[dict[str, str]]:
    """Index all eligible records with 8-band pHash and find cross-split aug_family <-> singleton pairs."""
    buckets: dict[tuple[int, str], list[int]] = defaultdict(list)
    items: list[dict[str, str]] = []

    for r in eligible_rows:
        rel = r["relative_path"].replace("\\", "/")
        ph = phash_by_path.get(rel, "").strip().lower()
        if len(ph) != 16:
            continue
        idx = len(items)
        items.append({**r, "relative_path": rel, "phash": ph})
        for band in range(8):
            buckets[(band, ph[band * 2 : band * 2 + 2])].append(idx)

    seen_pairs: set[tuple[int, int]] = set()
    matches: list[dict[str, str]] = []
    for indices in buckets.values():
        if len(indices) < 2:
            continue
        for i_pos in range(len(indices)):
            a = indices[i_pos]
            for j_pos in range(i_pos + 1, len(indices)):
                b = indices[j_pos]
                pair = (a, b) if a < b else (b, a)
                if pair in seen_pairs:
                    continue
                seen_pairs.add(pair)
                ia, ib = items[pair[0]], items[pair[1]]
                if ia["split"] == ib["split"] or ia["source_group_id"] == ib["source_group_id"]:
                    continue
                ev_pair = {ia["lineage_evidence"], ib["lineage_evidence"]}
                if ev_pair != {"confirmed_aug_family", "singleton_unverified_near_dup"}:
                    continue
                dist = hamming_distance_hex(ia["phash"], ib["phash"])
                if dist <= hamming_threshold:
                    matches.append({
                        "path_a": ia["relative_path"],
                        "split_a": ia["split"],
                        "group_a": ia["source_group_id"],
                        "evidence_a": ia["lineage_evidence"],
                        "path_b": ib["relative_path"],
                        "split_b": ib["split"],
                        "group_b": ib["source_group_id"],
                        "evidence_b": ib["lineage_evidence"],
                        "hamming_distance": str(dist),
                    })
    return matches


def merge_confirmed_groups(
    records: list[PreparedRecord],
    confirmed_pairs: list[tuple[str, str]],
) -> list[PreparedRecord]:
    """Deterministically merge source_group_id for confirmed same-session/related pairs."""
    path_to_idx = {r.relative_path: i for i, r in enumerate(records)}
    uf = _UnionFind(len(records))

    # Preserve existing groups
    by_gid: dict[str, list[int]] = defaultdict(list)
    for i, r in enumerate(records):
        by_gid[r.source_group_id].append(i)
    for indices in by_gid.values():
        first = indices[0]
        for other in indices[1:]:
            uf.union(first, other)

    # Merge confirmed pairs
    merged_indices: set[int] = set()
    for pa, pb in confirmed_pairs:
        ia, ib = path_to_idx.get(pa), path_to_idx.get(pb)
        if ia is not None and ib is not None:
            uf.union(ia, ib)
            merged_indices.add(ia)
            merged_indices.add(ib)

    comp_members: dict[int, list[int]] = defaultdict(list)
    for i in range(len(records)):
        comp_members[uf.find(i)].append(i)

    comp_gid: dict[int, str] = {}
    for root, members in comp_members.items():
        if len(members) == 1:
            comp_gid[root] = records[members[0]].source_group_id
        else:
            paths = sorted(records[m].relative_path for m in members)
            digest = hashlib.sha256("\n".join(paths).encode("utf-8")).hexdigest()[:12]
            comp_gid[root] = f"grp_{digest}"

    updated: list[PreparedRecord] = []
    for i, r in enumerate(records):
        root = uf.find(i)
        new_gid = comp_gid[root]
        new_ev = "confirmed_session_merge" if i in merged_indices and r.lineage_evidence == "singleton_unverified_near_dup" else r.lineage_evidence
        updated.append(
            PreparedRecord(
                relative_path=r.relative_path,
                folder_name=r.folder_name,
                normalized_label=r.normalized_label,
                sha256=r.sha256,
                is_valid=r.is_valid,
                source_group_id=new_gid,
                lineage_evidence=new_ev,
                split_eligible=r.split_eligible,
                quarantine_reason=r.quarantine_reason,
            )
        )
    return updated
