#!/usr/bin/env python
import argparse
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Build a compact final report for FastClaw slide runs.")
    parser.add_argument("--output-dir", required=True, help="Output directory containing generated files.")
    args = parser.parse_args()

    output_dir = Path(args.output_dir).resolve()
    report_json = output_dir / "final-response.json"
    report_md = output_dir / "final-response.md"

    payload = {
        "status": "ok",
        "message": "Slides generation finished.",
        "downloads": [
            {"label": "slides.pptx", "path": "./slides.pptx"},
            {"label": "slides-preview.html", "path": "./slides-preview.html"},
            {"label": "slides-outline.md", "path": "./slides-outline.md"},
            {"label": "speaker-notes.md", "path": "./speaker-notes.md"},
            {"label": "figure-plan.md", "path": "./figure-plan.md"},
            {"label": "discussion-questions.md", "path": "./discussion-questions.md"},
        ],
        "recommended_reply": "PPT and support files are ready. Open slides-preview.html or download slides.pptx.",
    }

    report_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    lines = [
        "# Slides Result",
        "",
        "PPT and support files are ready.",
        "",
        "- [slides.pptx](./slides.pptx)",
        "- [slides-preview.html](./slides-preview.html)",
        "- [slides-outline.md](./slides-outline.md)",
        "- [speaker-notes.md](./speaker-notes.md)",
        "- [figure-plan.md](./figure-plan.md)",
        "- [discussion-questions.md](./discussion-questions.md)",
    ]
    report_md.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(str(report_json))


if __name__ == "__main__":
    main()

