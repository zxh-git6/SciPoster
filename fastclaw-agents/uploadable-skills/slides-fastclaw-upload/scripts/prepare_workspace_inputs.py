#!/usr/bin/env python
import argparse
import json
import os
import shutil
import zipfile
from pathlib import Path


PAPER_EXTS = [".docx", ".doc", ".pdf", ".md", ".txt"]
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".emf", ".wmf"}
IGNORED_NAMES = {
    "todo.md",
    "paper.docx",
    "paper.doc",
    "paper.pdf",
    "paper.md",
    "paper.txt",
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
    "final-response.json",
    "final-response.md",
    "missing-upload-report.json",
    "missing-upload-report.md",
}
IGNORED_DIRS = {"output", ".git", "__pycache__", "node_modules", ".next", ".venv", "venv"}
PREFERRED_DIR_HINTS = ("sessions", "uploads", "files", "open-files", "attachments")
IGNORED_EXECUTABLE_NAMES = {"python", "python.exe"}
MAX_IMAGE_SCAN_FILES = 200


def safe_resolve(path: Path) -> Path:
    try:
        return path.resolve()
    except Exception:
        try:
            return path.absolute()
        except Exception:
            return path


def safe_exists(path: Path) -> bool:
    try:
        return path.exists()
    except Exception:
        return False


def safe_is_dir(path: Path) -> bool:
    try:
        return path.is_dir()
    except Exception:
        return False


def safe_is_file(path: Path) -> bool:
    try:
        return path.is_file()
    except Exception:
        return False


def safe_stat(path: Path):
    try:
        return path.stat()
    except Exception:
        return None


def safe_mtime(path: Path) -> float:
    stat_result = safe_stat(path)
    return stat_result.st_mtime if stat_result else 0.0


def safe_path_str(path: Path) -> str:
    return str(safe_resolve(path))


def newest_file(paths):
    return sorted(paths, key=lambda p: (safe_mtime(p), p.name.lower()), reverse=True)[0]


def is_ignored_executable_path(path: Path) -> bool:
    lower_name = path.name.lower()
    if lower_name not in IGNORED_EXECUTABLE_NAMES:
        return False
    parts = [part.lower() for part in path.parts]
    return len(parts) >= 2 and parts[-2] in {"bin", "scripts"}


def is_ignored_path(path: Path) -> bool:
    lower_parts = {part.lower() for part in path.parts}
    if lower_parts & IGNORED_DIRS:
        return True
    if is_ignored_executable_path(path):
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


def iter_workspace_files(workspace: Path):
    def _onerror(_error):
        return None

    for root, dirs, files in os.walk(workspace, onerror=_onerror):
        filtered_dirs = []
        for name in dirs:
            lower_name = name.lower()
            if lower_name in IGNORED_DIRS:
                continue
            candidate_dir = Path(root) / name
            if is_ignored_path(candidate_dir):
                continue
            try:
                if candidate_dir.is_symlink() and not safe_exists(candidate_dir):
                    continue
            except Exception:
                continue
            filtered_dirs.append(name)
        dirs[:] = filtered_dirs
        root_path = Path(root)
        for file_name in files:
            path = root_path / file_name
            try:
                if is_ignored_path(path):
                    continue
                if path.is_symlink() and not safe_exists(path):
                    continue
                if not safe_is_file(path):
                    continue
            except (OSError, PermissionError):
                continue
            yield path


def iter_workspace_files_limited(workspace: Path, max_files: int = MAX_IMAGE_SCAN_FILES):
    count = 0
    for path in iter_workspace_files(workspace):
        yield path
        count += 1
        if count >= max_files:
            break


def candidate_scan_roots(workspace: Path):
    return [workspace]


def candidate_directories(workspace: Path):
    dirs = []
    seen = set()

    def add_dir(path: Path):
        resolved = safe_resolve(path)
        key = str(resolved).lower()
        if key in seen or not safe_exists(resolved) or not safe_is_dir(resolved):
            return
        if is_ignored_path(resolved):
            return
        seen.add(key)
        dirs.append(resolved)

    add_dir(workspace)
    for hint in PREFERRED_DIR_HINTS:
        add_dir(workspace / hint)
    try:
        children = sorted(
            [p for p in workspace.iterdir() if safe_is_dir(p) and not is_ignored_path(p)],
            key=lambda p: p.name.lower(),
        )
    except Exception:
        children = []
    for child in children[:12]:
        lower_name = child.name.lower()
        if any(hint in lower_name for hint in PREFERRED_DIR_HINTS):
            add_dir(child)
    return dirs


def local_root_paper_candidates(workspace: Path):
    candidates = []
    for name in sorted((p for p in workspace.iterdir() if safe_is_file(p)), key=lambda p: p.name.lower()):
        if is_ignored_path(name):
            continue
        detected = detect_file_type(name)
        if detected:
            candidates.append((name, detected, workspace))
    return candidates


def quick_paper_candidates(workspace: Path):
    found = []
    seen = set()
    for directory in candidate_directories(workspace):
        try:
            entries = sorted([p for p in directory.iterdir() if safe_is_file(p)], key=lambda p: p.name.lower())
        except Exception:
            continue
        for path in entries:
            if is_ignored_path(path):
                continue
            detected = detect_file_type(path)
            if not detected:
                continue
            key = safe_path_str(path).lower()
            if key in seen:
                continue
            seen.add(key)
            found.append((path, detected, directory))
    return found


def collect_paper_candidates(workspace: Path):
    local_candidates = local_root_paper_candidates(workspace)
    if local_candidates:
        return local_candidates
    fast = quick_paper_candidates(workspace)
    if fast:
        return fast
    out = []
    for root in candidate_scan_roots(workspace):
        for path in iter_workspace_files_limited(root):
            detected = detect_file_type(path)
            if detected:
                out.append((path, detected, root))
    return out


def choose_paper(workspace: Path) -> Path:
    candidates = collect_paper_candidates(workspace)
    if not candidates:
        raise FileNotFoundError("No paper file (.pdf, .doc, .docx, .md, .txt) found in workspace.")
    workspace_resolved = safe_resolve(workspace)
    scored = []
    for candidate, _, root in candidates:
        parts_lower = [part.lower() for part in candidate.parts]
        hint_score = sum(1 for part in parts_lower for hint in PREFERRED_DIR_HINTS if hint in part)
        same_root_bonus = 2 if root == workspace_resolved else 0
        workspace_name_bonus = 1 if any(part.lower() == "workspace" for part in parts_lower) else 0
        scored.append((hint_score, same_root_bonus, workspace_name_bonus, safe_mtime(candidate), candidate.name.lower(), candidate))
    scored.sort(reverse=True)
    return scored[0][5]


def copy_paper_to_safe_name(workspace: Path, source: Path) -> Path:
    suffix = detect_file_type(source) or source.suffix.lower() or ".txt"
    target = workspace / f"paper{suffix}"
    if safe_resolve(source) != safe_resolve(target):
        shutil.copy2(source, target)
    return target


def build_scan_report(workspace: Path):
    paper_candidates = collect_paper_candidates(workspace)
    scan_roots = candidate_scan_roots(workspace)
    image_candidates = []
    visible_files = []
    seen_images = set()
    seen_files = set()
    for root in scan_roots:
        for path in iter_workspace_files_limited(root):
            file_key = safe_path_str(path).lower()
            if file_key not in seen_files:
                seen_files.add(file_key)
                visible_files.append(path)
            if path.suffix.lower() in IMAGE_EXTS and file_key not in seen_images:
                seen_images.add(file_key)
                image_candidates.append(path)
    return {
        "workspace": str(workspace),
        "scan_roots": [safe_path_str(root) for root in scan_roots],
        "paper_candidate_count": len(paper_candidates),
        "paper_candidates": [
            {"path": safe_path_str(path), "detected_type": detected_type, "found_under": safe_path_str(root)}
            for path, detected_type, root in sorted(paper_candidates, key=lambda item: str(item[0]).lower())
        ],
        "image_candidate_count": len(image_candidates),
        "image_candidates": [safe_path_str(path) for path in sorted(image_candidates)],
        "other_file_count": len(visible_files),
        "other_files": [safe_path_str(path) for path in sorted(visible_files)[:30]],
        "preferred_dir_hints": list(PREFERRED_DIR_HINTS),
        "hint": "If the FastClaw attachment bubble shows a file but this report is empty, the uploaded paper did not land in the current workspace/session.",
    }


def main():
    parser = argparse.ArgumentParser(description="Normalize uploaded workspace inputs into a safe ASCII filename.")
    parser.add_argument("--workspace", default=".", help="Workspace directory containing uploaded files.")
    parser.add_argument("--output", default="", help="Optional JSON output path.")
    args = parser.parse_args()

    workspace = safe_resolve(Path(args.workspace))
    workspace.mkdir(parents=True, exist_ok=True)
    print(f"[prepare_workspace_inputs] start workspace={workspace}", flush=True)

    try:
        paper_src = choose_paper(workspace)
    except FileNotFoundError:
        report = build_scan_report(workspace)
        if args.output:
            output_path = safe_resolve(Path(args.output))
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print("[prepare_workspace_inputs] no paper detected", flush=True)
        print(json.dumps(report, ensure_ascii=False))
        raise

    safe_paper = copy_paper_to_safe_name(workspace, paper_src)
    result = {
        "workspace": str(workspace),
        "paper_original": safe_path_str(paper_src),
        "paper_safe": safe_path_str(safe_paper),
        "paper_extension": safe_paper.suffix.lower(),
        "image_candidates": build_scan_report(workspace).get("image_candidates", []),
    }

    if args.output:
        output_path = safe_resolve(Path(args.output))
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"[prepare_workspace_inputs] success paper={result['paper_safe']}", flush=True)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
