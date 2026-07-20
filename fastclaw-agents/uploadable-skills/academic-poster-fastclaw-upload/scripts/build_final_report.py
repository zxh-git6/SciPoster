#!/usr/bin/env python
import argparse
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Build a compact final report for FastClaw poster runs.")
    parser.add_argument("--output-dir", required=True, help="Output directory containing generated files.")
    args = parser.parse_args()

    output_dir = Path(args.output_dir).resolve()
    report_json = output_dir / "final-response.json"
    report_md = output_dir / "final-response.md"
    warning_json = output_dir / "poster-warning.json"

    files = {
        "academic-poster.pptx": output_dir / "academic-poster.pptx",
        "academic-poster.svg": output_dir / "academic-poster.svg",
        "academic-poster.png": output_dir / "academic-poster.png",
        "poster-preview.html": output_dir / "poster-preview.html",
        "poster-package.json": output_dir / "poster-package.json",
        "poster-spec.json": output_dir / "poster-spec.json",
        "poster-warning.json": warning_json,
    }

    downloads = [{"label": name, "path": f"./{path.name}"} for name, path in files.items() if path.exists()]
    warning_payload = None
    if warning_json.exists():
        try:
            warning_payload = json.loads(warning_json.read_text(encoding="utf-8"))
        except Exception:
            warning_payload = {"warning": "PPTX/PNG export warning exists, but could not be parsed."}

    missing_outputs = [name for name in ["academic-poster.pptx", "academic-poster.png"] if not files[name].exists()]

    payload = {
        "status": "warning" if warning_payload else "ok",
        "message": (
            "学术海报已生成。"
            if not warning_payload
            else "学术海报已部分生成，SVG 预览与结构化内容包已可用，但 PPTX/PNG 导出阶段出现问题。"
        ),
        "downloads": downloads,
        "recommended_reply": (
            "可以先打开 poster-preview.html 或 academic-poster.svg 预览海报，再下载 academic-poster.pptx 继续编辑。"
            if not warning_payload
            else "请先打开 poster-preview.html 或 academic-poster.svg 预览当前海报版式，并查看 poster-warning.json 获取 PPTX/PNG 导出失败原因。"
        ),
    }
    if warning_payload:
        payload["warning"] = warning_payload
        payload["missing_outputs"] = missing_outputs

    report_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    report_md.write_text(
        "\n".join(
            [
                "# 学术海报结果",
                "",
                payload["message"],
                "",
                *[f"- [{item['label']}]({item['path']})" for item in downloads],
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    print(str(report_json))


if __name__ == "__main__":
    main()
