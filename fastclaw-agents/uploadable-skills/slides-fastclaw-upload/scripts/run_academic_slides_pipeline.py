#!/usr/bin/env python
import argparse
import json
import subprocess
import sys
import time
import traceback
from pathlib import Path


PREPARE_TIMEOUT_SECONDS = 90
PARSE_TIMEOUT_SECONDS = 150
PACKAGE_TIMEOUT_SECONDS = 180
PREVIEW_TIMEOUT_SECONDS = 180
RENDER_TIMEOUT_SECONDS = 240
REPORT_TIMEOUT_SECONDS = 90


def write_progress(workspace_dir, stages, active_index, note, extra=None):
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


def run_command(cmd, *, timeout, workspace_dir, output_dir, stages, active_index, stage_note):
    write_progress(
        workspace_dir,
        stages,
        active_index,
        stage_note,
        {
            "command": " ".join(cmd),
            "timeout_seconds": timeout,
        },
    )
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired as error:
        stdout = (error.stdout or "").strip()
        stderr = (error.stderr or "").strip()
        raise RuntimeError(
            "\n\n".join(
                part
                for part in [
                    f"Command timed out after {timeout}s",
                    f"Command: {' '.join(cmd)}",
                    f"stdout:\n{stdout}" if stdout else "",
                    f"stderr:\n{stderr}" if stderr else "",
                ]
                if part
            )
        ) from error

    if result.returncode != 0:
        stdout = (result.stdout or "").strip()
        stderr = (result.stderr or "").strip()
        raise RuntimeError(
            "\n\n".join(
                part
                for part in [
                    f"Command failed with exit code {result.returncode}",
                    f"Command: {' '.join(cmd)}",
                    f"stdout:\n{stdout}" if stdout else "",
                    f"stderr:\n{stderr}" if stderr else "",
                ]
                if part
            )
        )

    if result.stdout.strip():
        print(result.stdout.strip(), flush=True)
    if result.stderr.strip():
        print(result.stderr.strip(), flush=True)
    return result


def run_normalization_with_retry(args, skill_dir, workspace_dir, output_dir, stages):
    normalize_cmd = [
        args.python,
        str(skill_dir / "prepare_workspace_inputs.py"),
        "--workspace",
        str(workspace_dir),
        "--output",
        str(output_dir / "workspace-inputs.json"),
    ]
    retry_delays = [0, 2, 4]
    last_error = None
    for attempt, delay in enumerate(retry_delays, start=1):
        if delay:
            write_progress(
                workspace_dir,
                stages,
                0,
                f"Waiting {delay}s before rescanning the workspace for the uploaded paper.",
                {"attempt": attempt, "max_attempts": len(retry_delays)},
            )
            time.sleep(delay)
        try:
            return run_command(
                normalize_cmd,
                timeout=PREPARE_TIMEOUT_SECONDS,
                workspace_dir=workspace_dir,
                output_dir=output_dir,
                stages=stages,
                active_index=0,
                stage_note=f"Scanning workspace for uploaded paper files (attempt {attempt}/{len(retry_delays)}).",
            )
        except Exception as error:
            last_error = error
    raise last_error if last_error else RuntimeError("Workspace preparation failed.")


def write_failure(workspace_dir, output_dir, stages, active_index, error):
    message = str(error).strip() or "Slides generation failed."
    write_progress(
        workspace_dir,
        stages,
        active_index,
        f"Failed: {message.splitlines()[0]}",
        {"error": message},
    )
    failure_payload = {
        "ok": False,
        "error": message,
        "traceback": traceback.format_exc(),
    }
    (output_dir / "slides-error.json").write_text(
        json.dumps(failure_payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main():
    parser = argparse.ArgumentParser(description="Run the group-meeting slides pipeline end-to-end.")
    parser.add_argument("--workspace", default=".", help="Workspace directory.")
    parser.add_argument("--input", default="", help="Path to parsed-paper.json.")
    parser.add_argument("--output-dir", required=True, help="Directory for generated files.")
    parser.add_argument("--python", default=sys.executable, help="Python executable path.")
    parser.add_argument("--style", default="classic-blue", help="Slide style request.")
    parser.add_argument("--language", default="zh-CN", help="Output language, such as zh-CN or en.")
    args = parser.parse_args()

    skill_dir = Path(__file__).resolve().parent
    workspace_dir = Path(args.workspace).resolve()
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    parsed_input = Path(args.input).resolve() if args.input else (output_dir / "parsed-paper.json").resolve()

    stages = [
        "Preparing workspace",
        "Parsing paper",
        "Building multi-slide structure",
        "Rendering preview assets",
        "Exporting editable PPTX",
        "Packaging final outputs",
    ]

    try:
        write_progress(workspace_dir, stages, 0, "Slides pipeline started. Preparing workspace inputs.")

        if not (output_dir / "workspace-inputs.json").exists():
            run_normalization_with_retry(args, skill_dir, workspace_dir, output_dir, stages)

        parse_cmd = [
            args.python,
            str(skill_dir / "parse_paper.py"),
            "--input",
            str(output_dir / "workspace-inputs.json"),
            "--output-dir",
            str(output_dir),
        ]
        if not parsed_input.exists():
            run_command(
                parse_cmd,
                timeout=PARSE_TIMEOUT_SECONDS,
                workspace_dir=workspace_dir,
                output_dir=output_dir,
                stages=stages,
                active_index=1,
                stage_note="Extracting title, abstract, body, figures, and paper structure.",
            )
            parsed_input = output_dir / "parsed-paper.json"

        package_cmd = [
            args.python,
            str(skill_dir / "build_slides_package.py"),
            "--input",
            str(parsed_input),
            "--output-dir",
            str(output_dir),
            "--style",
            args.style,
            "--language",
            args.language,
        ]
        run_command(
            package_cmd,
            timeout=PACKAGE_TIMEOUT_SECONDS,
            workspace_dir=workspace_dir,
            output_dir=output_dir,
            stages=stages,
            active_index=2,
            stage_note="Building a complete group-meeting slide deck structure with intro, method, results, and closing slides.",
        )

        package_path = output_dir / "slides-package.json"
        pptx_path = output_dir / "slides.pptx"
        preview_png_path = output_dir / "slides-preview.png"
        preview_html_path = output_dir / "slides-preview.html"

        png_cmd = [
            args.python,
            str(skill_dir / "render_slides_preview_png.py"),
            "--input",
            str(package_path),
            "--output",
            str(preview_png_path),
        ]
        run_command(
            png_cmd,
            timeout=PREVIEW_TIMEOUT_SECONDS,
            workspace_dir=workspace_dir,
            output_dir=output_dir,
            stages=stages,
            active_index=3,
            stage_note="Rendering preview images so the user can inspect the slide style before PPTX export finishes.",
        )

        preview_cmd = [
            args.python,
            str(skill_dir / "build_preview_page.py"),
            "--input",
            str(package_path),
            "--output",
            str(preview_html_path),
        ]
        run_command(
            preview_cmd,
            timeout=PREVIEW_TIMEOUT_SECONDS,
            workspace_dir=workspace_dir,
            output_dir=output_dir,
            stages=stages,
            active_index=3,
            stage_note="Building the slide preview HTML page.",
        )

        render_cmd = [
            args.python,
            str(skill_dir / "render_slides_ppt.py"),
            "--input",
            str(package_path),
            "--output",
            str(pptx_path),
        ]
        run_command(
            render_cmd,
            timeout=RENDER_TIMEOUT_SECONDS,
            workspace_dir=workspace_dir,
            output_dir=output_dir,
            stages=stages,
            active_index=4,
            stage_note="Exporting the editable PPTX deck.",
        )

        report_cmd = [
            args.python,
            str(skill_dir / "build_final_report.py"),
            "--output-dir",
            str(output_dir),
        ]
        run_command(
            report_cmd,
            timeout=REPORT_TIMEOUT_SECONDS,
            workspace_dir=workspace_dir,
            output_dir=output_dir,
            stages=stages,
            active_index=5,
            stage_note="Packaging final downloads and response metadata.",
        )

        write_progress(
            workspace_dir,
            stages,
            len(stages),
            "Slides generation finished. Preview and editable PPTX are ready.",
            {
                "pptx": str(pptx_path),
                "preview_png": str(preview_png_path),
                "preview_html": str(preview_html_path),
                "final_report": str(output_dir / "final-response.json"),
            },
        )
        print(str(output_dir / "final-response.json"))
    except Exception as error:
        write_failure(workspace_dir, output_dir, stages, 0, error)
        raise


if __name__ == "__main__":
    main()
