"""Archive and directory inspection with ZIP path-traversal protection."""

from __future__ import annotations

import os
import posixpath
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

SUPPORTED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


@dataclass(frozen=True)
class FileEntry:
    relative_path: str
    size_bytes: int
    extension: str
    source_type: str  # "directory" | "zip"


@dataclass
class ArchiveSummary:
    source_path: str
    source_type: str
    total_files: int = 0
    total_bytes: int = 0
    extension_counts: dict[str, int] = field(default_factory=dict)
    top_directories: dict[str, int] = field(default_factory=dict)
    unexpected_files: list[str] = field(default_factory=list)
    unsafe_entries: list[str] = field(default_factory=list)
    entries: list[FileEntry] = field(default_factory=list)


def is_safe_archive_member(member_name: str, target_dir: Path | None = None) -> bool:
    """Return True if a ZIP member path is safe against path traversal."""
    if not member_name or member_name.startswith(("/", "\\")):
        return False
    # Check Windows drive letters like C:\ or C:/
    if len(member_name) >= 2 and member_name[1] == ":":
        return False
    normalized = posixpath.normpath(member_name.replace("\\", "/"))
    if normalized in (".", "..") or normalized.startswith("../") or "/../" in normalized:
        return False
    if target_dir is not None:
        resolved_target = target_dir.resolve()
        resolved_member = (resolved_target / normalized).resolve()
        try:
            resolved_member.relative_to(resolved_target)
        except ValueError:
            return False
    return True


def inspect_directory(root: Path, supported_exts: Iterable[str] = SUPPORTED_EXTENSIONS) -> ArchiveSummary:
    """Inspect a local directory without loading file contents into memory."""
    supported = {e.lower() for e in supported_exts}
    summary = ArchiveSummary(source_path=str(root), source_type="directory")
    if not root.exists() or not root.is_dir():
        return summary

    ext_counter: Counter[str] = Counter()
    dir_counter: Counter[str] = Counter()

    for dirpath, _, filenames in os.walk(root):
        for fname in sorted(filenames):
            fpath = Path(dirpath) / fname
            rel = fpath.relative_to(root).as_posix()
            ext = fpath.suffix.lower()
            size = fpath.stat().st_size
            entry = FileEntry(relative_path=rel, size_bytes=size, extension=ext, source_type="directory")
            summary.entries.append(entry)
            summary.total_files += 1
            summary.total_bytes += size
            ext_counter[ext or "<none>"] += 1
            top_dir = rel.split("/")[0] if "/" in rel else "<root>"
            dir_counter[top_dir] += 1
            if ext not in supported:
                summary.unexpected_files.append(rel)

    summary.extension_counts = dict(ext_counter.most_common())
    summary.top_directories = dict(dir_counter.most_common())
    return summary


def inspect_zip(zip_path: Path, supported_exts: Iterable[str] = SUPPORTED_EXTENSIONS) -> ArchiveSummary:
    """Inspect a ZIP archive's metadata without extracting files."""
    supported = {e.lower() for e in supported_exts}
    summary = ArchiveSummary(source_path=str(zip_path), source_type="zip")
    if not zip_path.exists() or not zipfile.is_zipfile(zip_path):
        return summary

    ext_counter: Counter[str] = Counter()
    dir_counter: Counter[str] = Counter()

    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            if not is_safe_archive_member(info.filename):
                summary.unsafe_entries.append(info.filename)
                continue
            ext = Path(info.filename).suffix.lower()
            entry = FileEntry(
                relative_path=info.filename,
                size_bytes=info.file_size,
                extension=ext,
                source_type="zip",
            )
            summary.entries.append(entry)
            summary.total_files += 1
            summary.total_bytes += info.file_size
            ext_counter[ext or "<none>"] += 1
            top_dir = info.filename.split("/")[0] if "/" in info.filename else "<root>"
            dir_counter[top_dir] += 1
            if ext not in supported:
                summary.unexpected_files.append(info.filename)

    summary.extension_counts = dict(ext_counter.most_common())
    summary.top_directories = dict(dir_counter.most_common())
    return summary


def safe_extract_zip(zip_path: Path, target_dir: Path) -> list[str]:
    """Safely extract a ZIP archive to target_dir, skipping any unsafe paths."""
    target_dir.mkdir(parents=True, exist_ok=True)
    extracted: list[str] = []
    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            if not is_safe_archive_member(info.filename, target_dir):
                continue
            dest = (target_dir / info.filename).resolve()
            dest.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(dest, "wb") as dst:
                while chunk := src.read(65536):
                    dst.write(chunk)
            extracted.append(info.filename)
    return extracted
