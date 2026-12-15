"""Tests for archive and directory inspection."""

import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.inventory import inspect_directory, inspect_zip, is_safe_archive_member, safe_extract_zip


def test_is_safe_archive_member(tmp_path: Path):
    assert is_safe_archive_member("fresh/apple.jpg", tmp_path) is True
    assert is_safe_archive_member("../secret.txt", tmp_path) is False
    assert is_safe_archive_member("fresh/../../secret.txt", tmp_path) is False
    assert is_safe_archive_member("/etc/passwd", tmp_path) is False
    assert is_safe_archive_member("C:\\Windows\\system32\\cmd.exe", tmp_path) is False


def test_inspect_empty_directory(tmp_path: Path):
    summary = inspect_directory(tmp_path)
    assert summary.total_files == 0
    assert summary.entries == []


def test_inspect_zip_with_unsafe_paths(tmp_path: Path):
    zpath = tmp_path / "sample.zip"
    with zipfile.ZipFile(zpath, "w") as zf:
        zf.writestr("fresh/a.jpg", b"abc")
        zf.writestr("../evil.jpg", b"xyz")
        zf.writestr("notes.txt", b"hello")

    summary = inspect_zip(zpath)
    assert summary.total_files == 2
    assert summary.unsafe_entries == ["../evil.jpg"]
    assert summary.unexpected_files == ["notes.txt"]

    out_dir = tmp_path / "extracted"
    extracted = safe_extract_zip(zpath, out_dir)
    assert "fresh/a.jpg" in extracted
    assert "../evil.jpg" not in extracted
    assert not (tmp_path / "evil.jpg").exists()
