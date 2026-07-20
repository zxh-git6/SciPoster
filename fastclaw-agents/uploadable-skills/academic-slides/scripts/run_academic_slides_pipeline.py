#!/usr/bin/env python
import argparse
import json
import os
import shutil
import subprocess
import sys
from typing import Optional
from pathlib import Path


def write_progress(workspace_dir: Path, stages, active_index: int, note: str, extra: Optional[dict] = None) -> None:
    todo_path = workspace_dir / "todo.md"
    progress_path = workspace_dir / "output" / "slides-progress.json"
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
    parser = argparse.ArgumentParser(description="Run the academic slides pipeline end-to-end.")
    parser.add_argument("--workspace", default=".", help="Workspace directory.")
    parser.add_argument("--input", required=True, help="Path to parsed-paper.json.")
    parser.add_argument("--output-dir", required=True, help="Directory for generated files.")
    parser.add_argument("--python", default=sys.executable, help="Python executable path.")
    parser.add_argument("--powershell", default="powershell", help="PowerShell executable path.")
    parser.add_argument("--style", default="classic-blue", help="Slide style request.")
    args = parser.parse_args()

    skill_dir = Path(__file__).resolve().parent
    workspace_dir = Path(args.workspace).resolve()
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    parsed_input = Path(args.input).resolve()

    stages = [
        "Locate and normalize the uploaded paper",
        "Parse the paper into structured JSON",
        "Build the compact slide package",
        "Write outline and support materials",
        "Render the editable PPTX deck",
        "Build preview and final report",
    ]

    write_progress(workspace_dir, stages, 0, "Starting slide intake and normalization.")
    normalize_cmd = [
        args.python,
        str(skill_dir / "prepare_workspace_inputs.py"),
        "--workspace",
        str(workspace_dir),
        "--output",
        str(output_dir / "workspace-inputs.json"),
    ]
    parse_cmd = [
        args.python,
        str(skill_dir / "parse_paper.py"),
        "--input",
        str(output_dir / "workspace-inputs.json"),
        "--output-dir",
        str(output_dir),
    ]

    if not parsed_input.exists():
        write_progress(workspace_dir, stages, 0, "Parsed input missing, running normalization first.")
        normalize_result = subprocess.run(normalize_cmd, capture_output=True, text=True)
        if normalize_result.returncode != 0:
            reason = normalize_result.stderr.strip() or normalize_result.stdout.strip() or "No uploaded paper was detected in the current workspace."
            write_progress(workspace_dir, stages, 0, "No uploaded paper was detected. Writing a local diagnostic report.", {"error": reason})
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
        write_progress(workspace_dir, stages, 1, "Parsing paper into structured JSON.")
        subprocess.run(parse_cmd, check=True)
        parsed_input = output_dir / "parsed-paper.json"

    write_progress(workspace_dir, stages, 2, "Building compact slide package from parsed paper.")
    package_cmd = [
        args.python,
        str(skill_dir / "build_slides_package.py"),
        "--input",
        str(parsed_input),
        "--output-dir",
        str(output_dir),
        "--style",
        args.style,
    ]
    subprocess.run(package_cmd, check=True)

    package_path = output_dir / "slides-package.json"
    pptx_path = output_dir / "slides.pptx"

    write_progress(
        workspace_dir,
        stages,
        3,
        "Writing outline, notes, figure plan, and discussion questions.",
        {"package": str(package_path)},
    )

    write_progress(
        workspace_dir,
        stages,
        4,
        "Rendering editable PowerPoint slides. This is the slowest step, but the process is live.",
    )
    render_cmd = [
        args.powershell,
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(skill_dir / "render_slides_ppt.ps1"),
        "-Package",
        str(package_path),
        "-Output",
        str(pptx_path),
    ]
    env = os.environ.copy()
    env.setdefault("HOME", str(Path.home()))
    env.setdefault("USERPROFILE", str(Path.home()))
    subprocess.run(render_cmd, check=True, env=env)

    preview_cmd = [
        args.python,
        str(skill_dir / "build_preview_page.py"),
        "--output",
        str(output_dir / "slides-preview.html"),
        "--summary",
        "Slides generation finished. Download the editable PPTX from the link below.",
    ]
    write_progress(workspace_dir, stages, 5, "Building preview page and final download links.")
    subprocess.run(preview_cmd, check=True)

    report_cmd = [
        args.python,
        str(skill_dir / "build_final_report.py"),
        "--output-dir",
        str(output_dir),
    ]
    subprocess.run(report_cmd, check=True)

    write_progress(
        workspace_dir,
        stages,
        len(stages),
        "Slides generation finished. PPTX, preview page, and final report are ready.",
        {
            "pptx": str(pptx_path),
            "preview_html": str(output_dir / "slides-preview.html"),
            "final_report": str(output_dir / "final-response.json"),
        },
    )
    print(str(pptx_path))


if __name__ == "__main__":
    main()
