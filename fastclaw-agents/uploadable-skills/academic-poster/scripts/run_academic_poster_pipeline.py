#!/usr/bin/env python
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


def safe_copy_input(src: Path, work_dir: Path) -> Path:
    safe_stem = re.sub(r"[^A-Za-z0-9._-]+", "_", src.stem).strip("._-") or "paper"
    target = work_dir / f"{safe_stem}{src.suffix.lower()}"
    if src.resolve() != target.resolve():
        shutil.copy2(src, target)
    return target


def write_progress(workspace_dir: Path, stages, active_index: int, note: str, extra: dict | None = None) -> None:
    todo_path = workspace_dir / "todo.md"
    progress_path = workspace_dir / "output" / "poster-progress.json"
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
    parser = argparse.ArgumentParser(description="Run the academic poster pipeline end-to-end.")
    parser.add_argument("--input", required=True, help="Paper file (.pdf, .docx, .txt, .md).")
    parser.add_argument("--images-dir", default=".", help="Directory containing figure images.")
    parser.add_argument("--style", default="classic-blue", help="Poster style request.")
    parser.add_argument("--template", default="conference-classic", help="Poster template request.")
    parser.add_argument("--output-dir", required=True, help="Directory for generated files.")
    parser.add_argument("--node", default=shutil.which("node") or "", help="Node executable path.")
    parser.add_argument("--python", default=sys.executable, help="Python executable path.")
    parser.add_argument("--workspace", default=".", help="Workspace directory for todo/progress files.")
    args = parser.parse_args()

    skill_dir = Path(__file__).resolve().parent
    workspace_dir = Path(args.workspace).resolve()
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    pipeline_input_dir = output_dir / "_pipeline_input"
    pipeline_input_dir.mkdir(parents=True, exist_ok=True)

    prepared_input = safe_copy_input(Path(args.input).resolve(), pipeline_input_dir)
    package_path = output_dir / "poster-package.json"
    svg_path = output_dir / "academic-poster.svg"
    pptx_path = output_dir / "academic-poster.pptx"
    png_path = output_dir / "academic-poster.png"
    preview_html_path = output_dir / "poster-preview.html"
    extracted_asset_dir = output_dir / "extracted_assets"
    stages = [
        "Locate and normalize the uploaded paper",
        "Parse the paper and build a structured poster package",
        "Render a quick SVG preview",
        "Render the editable PPTX poster",
        "Build the preview page and finalize outputs",
    ]

    write_progress(
        workspace_dir,
        stages,
        0,
        f"Normalized source file will be copied into {pipeline_input_dir.name}.",
        {"input": str(Path(args.input).resolve())},
    )

    build_cmd = [
        args.python,
        str(skill_dir / "build_poster_package.py"),
        "--input",
        str(prepared_input),
        "--images-dir",
        str(Path(args.images_dir).resolve()),
        "--style",
        args.style,
        "--template",
        args.template,
        "--asset-output-dir",
        str(extracted_asset_dir),
        "--output",
        str(package_path),
    ]
    write_progress(
        workspace_dir,
        stages,
        1,
        "Extracting poster sections, figures, and layout metadata from the paper.",
        {"output": str(package_path)},
    )
    subprocess.run(build_cmd, check=True)

    svg_cmd = [
        args.python,
        str(skill_dir / "render_academic_poster_svg.py"),
        "--spec",
        str(package_path),
        "--output",
        str(svg_path),
    ]
    write_progress(
        workspace_dir,
        stages,
        2,
        "Rendering SVG preview first so the user can inspect the layout before PPTX export finishes.",
        {"preview_svg": str(svg_path)},
    )
    subprocess.run(svg_cmd, check=True)

    node_path = args.node or shutil.which("node")
    if not node_path:
        raise RuntimeError("Node executable not found. Pass --node explicitly.")

    render_cmd = [
        node_path,
        str(skill_dir / "render_academic_poster.mjs"),
        "--spec",
        str(package_path),
        "--output",
        str(pptx_path),
        "--preview",
        str(png_path),
        "--workspace",
        str(output_dir / "_poster_build"),
    ]
    env = os.environ.copy()
    env.setdefault("HOME", str(Path.home()))
    env.setdefault("USERPROFILE", str(Path.home()))
    write_progress(
        workspace_dir,
        stages,
        3,
        "Rendering editable PPTX poster. This is the slowest step, but the SVG preview is already available.",
        {"pptx": str(pptx_path)},
    )
    subprocess.run(render_cmd, check=True, env=env)

    html_cmd = [
        args.python,
        str(skill_dir / "build_preview_page.py"),
        "--output",
        str(preview_html_path),
    ]
    write_progress(
        workspace_dir,
        stages,
        4,
        "Building preview page and gathering final download paths.",
        {"preview_html": str(preview_html_path)},
    )
    subprocess.run(html_cmd, check=True)

    write_progress(
        workspace_dir,
        stages,
        len(stages),
        "Poster generation finished. PPTX, SVG, PNG, spec, and preview page are ready.",
        {
            "pptx": str(pptx_path),
            "svg": str(svg_path),
            "png": str(png_path),
            "preview_html": str(preview_html_path),
        },
    )

    print(str(pptx_path))


if __name__ == "__main__":
    main()
