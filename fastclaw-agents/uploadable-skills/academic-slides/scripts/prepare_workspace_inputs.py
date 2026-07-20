#!/usr/bin/env python
import argparse
import json
import re
import shutil
import zipfile
from pathlib import Path


PAPER_EXTS = [".docx", ".doc", ".pdf", ".md", ".txt"]
IGNORED_NAMES = {
    "todo.md",
    "workspace-inputs.json",
    "parsed-paper.json",
    "paper-body.txt",
    "slides-package.json",
    "slides-outline.md",
    "speaker-notes.md",
    "figure-plan.md",
    "discussion-questions.md",
    "slides.pptx",
    "slides-preview.html",
}
IGNORED_DIRS = {"output", ".git", "__pycache__", "node_modules"}


def newest_file(paths):
    return sorted(paths, key=lambda p: (p.stat().st_mtime, p.name.lower()), reverse=True)[0]


def is_ignored_path(path: Path) -> bool:
    lower_parts = {part.lower() for part in path.parts}
    if lower_parts & IGNORED_DIRS:
        return True
    return path.name.lower() in IGNORED_NAMES


def detect_file_type(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix in PAPER_EXTS:
        return suffix
    try:
        with path.open("rb") as fh:
            head = fh.read(4096)
    except Exception:
        return ""
    if head.startswith(b"%PDF"):
        return ".pdf"
    if head.startswith(b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1"):
        return ".doc"
    if zipfile.is_zipfile(path):
        try:
            with zipfile.ZipFile(path) as zf:
                names = set(zf.namelist())
            if "word/document.xml" in names:
                return ".docx"
        except Exception:
            return ""
    try:
        text_head = head.decode("utf-8")
    except Exception:
        return ""
    if text_head.strip():
        return ".txt"
    return ""


def collect_paper_candidates(workspace: Path):
    out = []
    for p in workspace.rglob("*"):
        if not p.is_file() or is_ignored_path(p):
            continue
        detected = detect_file_type(p)
        if detected:
            out.append((p, detected))
    return out


def choose_paper(workspace: Path) -> Path:
    candidates = [p for p, _ in collect_paper_candidates(workspace)]
    if not candidates:
        raise FileNotFoundError("No paper file (.pdf, .doc, .docx, .md, .txt) found in workspace.")
    return newest_file(candidates)


def copy_paper_to_safe_name(workspace: Path, source: Path) -> Path:
    suffix = detect_file_type(source) or source.suffix.lower() or ".txt"
    target = workspace / f"paper{suffix}"
    if source.resolve() != target.resolve():
        shutil.copy2(source, target)
    return target


def main():
    parser = argparse.ArgumentParser(description="Normalize uploaded workspace inputs into a safe ASCII filename.")
    parser.add_argument("--workspace", default=".", help="Workspace directory containing uploaded files.")
    parser.add_argument("--output", default="", help="Optional JSON output path.")
    args = parser.parse_args()

    workspace = Path(args.workspace).resolve()
    workspace.mkdir(parents=True, exist_ok=True)

    paper_src = choose_paper(workspace)
    safe_paper = copy_paper_to_safe_name(workspace, paper_src)

    result = {
        "workspace": str(workspace),
        "paper_original": str(paper_src.resolve()),
        "paper_safe": str(safe_paper.resolve()),
        "paper_extension": safe_paper.suffix.lower(),
    }

    if args.output:
        output_path = Path(args.output).resolve()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
