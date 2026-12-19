"""Label extraction, normalization, conflict detection, and source-lineage heuristics."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

FRESHNESS_ALIASES: dict[str, str] = {
    "fresh": "fresh",
    "segar": "fresh",
    "good": "fresh",
    "healthy": "fresh",
    "ripe": "fresh",
    "semi fresh": "semi_fresh",
    "semi_fresh": "semi_fresh",
    "semi-fresh": "semi_fresh",
    "semifresh": "semi_fresh",
    "medium": "semi_fresh",
    "moderate": "semi_fresh",
    "aging": "semi_fresh",
    "rotten": "rotten",
    "busuk": "rotten",
    "spoiled": "rotten",
    "bad": "rotten",
    "decayed": "rotten",
    "overripe": "rotten",
    "moldy": "rotten",
}

AUGMENTATION_PATTERNS = re.compile(
    r"(?:_aug|_rot\d*|_flip|_blur|_bright|_crop|_noise|_zoom|_shift|_mirror|augmented|aug_)",
    re.IGNORECASE,
)

SEMI_FRESH_PATTERN = re.compile(r"(?<![a-z0-9])semi[\s_-]*fresh(?![a-z0-9])", re.IGNORECASE)


@dataclass(frozen=True)
class LabelAnalysis:
    relative_path: str
    dir_label: str | None
    filename_label: str | None
    metadata_label: str | None
    normalized_label: str  # "fresh" | "semi_fresh" | "rotten" | "unknown" | "conflicting"
    label_source: str
    is_quarantined: bool
    quarantine_reason: str | None
    augmentation_hint: bool
    source_group_id: str  # "unknown" unless grouped by evidence


def _extract_tokens(text: str) -> list[str]:
    return [t for t in re.split(r"[^a-zA-Z0-9]+", text.lower()) if t]


def _match_freshness_in_text(text: str) -> set[str]:
    lower = text.lower()
    found: set[str] = set()
    # Check multi-word / space / hyphen / underscore semi-fresh forms FIRST and mask them
    # so "Semi Fresh" or "semi-fresh" does not also match "fresh".
    if SEMI_FRESH_PATTERN.search(lower):
        found.add("semi_fresh")
        lower = SEMI_FRESH_PATTERN.sub(" ", lower)

    for alias, canon in FRESHNESS_ALIASES.items():
        if alias in ("semi fresh", "semi_fresh", "semi-fresh", "semifresh"):
            continue
        if re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", lower):
            found.add(canon)
    return found


def extract_authoritative_folder_label(relative_path: str) -> tuple[str, str]:
    """Extract normalized freshness label using the top-level folder path as authoritative.

    Returns (folder_name, normalized_label) where normalized_label is one of:
    'fresh', 'semi_fresh', 'rotten', 'unknown', 'conflicting'.
    """
    parts = Path(relative_path.replace("\\", "/")).parts
    if len(parts) < 2:
        return ("<root>", "unknown")
    folder = parts[0]
    matches = _match_freshness_in_text(folder)
    if len(matches) == 0:
        return (folder, "unknown")
    if len(matches) > 1:
        return (folder, "conflicting")
    return (folder, next(iter(matches)))


def analyze_labels(
    relative_path: str,
    metadata_label: str | None = None,
) -> LabelAnalysis:
    """Extract and normalize freshness labels from directory, filename, and metadata."""
    p = Path(relative_path)
    parts = list(p.parts[:-1])
    stem = p.stem

    dir_matches: set[str] = set()
    for part in parts:
        dir_matches.update(_match_freshness_in_text(part))

    file_matches = _match_freshness_in_text(stem)
    meta_matches = _match_freshness_in_text(metadata_label) if metadata_label else set()

    dir_label = ",".join(sorted(dir_matches)) if dir_matches else None
    filename_label = ",".join(sorted(file_matches)) if file_matches else None
    meta_norm = ",".join(sorted(meta_matches)) if meta_matches else None

    all_candidates = dir_matches | file_matches | meta_matches
    aug_hint = bool(AUGMENTATION_PATTERNS.search(relative_path))

    if len(all_candidates) == 0:
        return LabelAnalysis(
            relative_path=relative_path,
            dir_label=dir_label,
            filename_label=filename_label,
            metadata_label=meta_norm,
            normalized_label="unknown",
            label_source="none",
            is_quarantined=True,
            quarantine_reason="missing_label",
            augmentation_hint=aug_hint,
            source_group_id="unknown",
        )

    if len(all_candidates) > 1:
        return LabelAnalysis(
            relative_path=relative_path,
            dir_label=dir_label,
            filename_label=filename_label,
            metadata_label=meta_norm,
            normalized_label="conflicting",
            label_source="multiple_conflicting",
            is_quarantined=True,
            quarantine_reason=f"conflicting_labels: {sorted(all_candidates)}",
            augmentation_hint=aug_hint,
            source_group_id="unknown",
        )

    canon = next(iter(all_candidates))
    sources = []
    if dir_matches:
        sources.append("directory")
    if file_matches:
        sources.append("filename")
    if meta_matches:
        sources.append("metadata")

    return LabelAnalysis(
        relative_path=relative_path,
        dir_label=dir_label,
        filename_label=filename_label,
        metadata_label=meta_norm,
        normalized_label=canon,
        label_source="+".join(sources),
        is_quarantined=False,
        quarantine_reason=None,
        augmentation_hint=aug_hint,
        source_group_id="unknown",
    )
