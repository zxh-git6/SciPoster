#!/usr/bin/env python
import argparse
import json
import subprocess
import sys
from pathlib import Path


def write_progress(workspace_dir: Path, stages, active_index: int, note: str, extra: dict | None = None) -> None:
    todo_path = workspace_dir / "todo.md"
    progress_path = workspace_dir / "output" / "popular-article-progress.json"
    progress_path.parent.mkdir(parents=True, exist_ok=True)

    lines = []
    for index, label in enumerate(stages):
        mark = "x" if index < active_index else " "
        lines.append(f"- [{mark}] {label}")
    if active_index < len(stages):
        lines.append("")
        lines.append(f"Current: {stages[active_index]}")
    lines.append(f"Note: {note}")
    todo_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    payload = {
        "active_index": active_index,
        "total": len(stages),
        "current": stages[active_index] if active_index < len(stages) else "Done",
        "note": note,
    }
    if extra:
        payload.update(extra)
    progress_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[progress] {payload['current']}: {note}", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Run the popular article pipeline end-to-end.")
    parser.add_argument("--workspace", default=".", help="Workspace directory.")
    parser.add_argument("--input", required=True, help="Path to parsed-paper.json.")
    parser.add_argument("--output-dir", required=True, help="Directory for generated files.")
    parser.add_argument("--python", default=sys.executable, help="Python executable path.")
    args = parser.parse_args()

    skill_dir = Path(__file__).resolve().parent
    workspace_dir = Path(args.workspace).resolve()
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    parsed_input = Path(args.input).resolve()

    stages = [
        "Locate and normalize the uploaded paper",
        "Parse the paper into structured JSON",
        "Rewrite the paper into WeChat article copy",
        "Extract paper figures and build preview page",
        "Render DOCX and PDF exports",
        "Write final package report",
    ]

    write_progress(workspace_dir, stages, 0, "Paper intake is complete. Starting article packaging.")

    if not parsed_input.exists():
        reason = f"Parsed paper input was not found: {parsed_input}"
        write_progress(workspace_dir, stages, 0, "Parsed paper input is missing. Writing a local diagnostic report.", {"error": reason})
        report_cmd = [
            args.python,
            str(skill_dir / "build_missing_upload_report.py"),
            "--workspace",
            str(workspace_dir),
            "--output-dir",
            str(output_dir),
            "--reason",
            reason,
        ]
        subprocess.run(report_cmd, check=True)
        print(str(output_dir / "missing-upload-report.json"))
        return

    write_progress(workspace_dir, stages, 1, "Structured parsed paper JSON is ready.", {"input": str(parsed_input)})

    package_cmd = [
        args.python,
        str(skill_dir / "build_article_package.py"),
        "--input",
        str(parsed_input),
        "--output-dir",
        str(output_dir),
    ]
    write_progress(workspace_dir, stages, 2, "Rewriting the paper into readable WeChat article content.")
    subprocess.run(package_cmd, check=True)

    preview_cmd = [
        args.python,
        str(skill_dir / "build_preview_page.py"),
        "--input",
        str(output_dir / "popular-article-package.json"),
        "--output",
        str(output_dir / "popular-article-preview.html"),
    ]
    write_progress(
        workspace_dir,
        stages,
        3,
        "Building preview HTML and attaching extracted paper figure assets when available.",
        {"preview_html": str(output_dir / "popular-article-preview.html")},
    )
    subprocess.run(preview_cmd, check=True)

    export_cmd = [
        args.python,
        str(skill_dir / "render_article_exports.py"),
        "--input",
        str(output_dir / "popular-article-package.json"),
        "--output-dir",
        str(output_dir),
    ]
    write_progress(
        workspace_dir,
        stages,
        4,
        "Rendering DOCX and PDF exports for delivery and demo download.",
        {
            "docx": str(output_dir / "popular-article.docx"),
            "pdf": str(output_dir / "popular-article.pdf"),
        },
    )
    subprocess.run(export_cmd, check=True)

    report_cmd = [
        args.python,
        str(skill_dir / "build_final_report.py"),
        "--output-dir",
        str(output_dir),
    ]
    write_progress(workspace_dir, stages, 5, "Writing final response files for FastClaw.")
    subprocess.run(report_cmd, check=True)

    write_progress(
        workspace_dir,
        stages,
        len(stages),
        "Popular article generation finished. Preview page, markdown, and package report are ready.",
        {
            "preview_html": str(output_dir / "popular-article-preview.html"),
            "markdown": str(output_dir / "popular-article.md"),
            "docx": str(output_dir / "popular-article.docx"),
            "pdf": str(output_dir / "popular-article.pdf"),
            "package": str(output_dir / "popular-article-package.json"),
        },
    )
    print(str(output_dir / "popular-article-preview.html"))


if __name__ == "__main__":
    main()
