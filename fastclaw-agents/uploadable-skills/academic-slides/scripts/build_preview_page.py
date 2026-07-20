#!/usr/bin/env python
import argparse
from pathlib import Path


TEMPLATE = """<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8" />
<title>Slides Preview</title>
<style>
body{{font-family:Segoe UI,Microsoft YaHei,sans-serif;background:#f7fafc;color:#16324f;padding:32px;}}
.card{{max-width:960px;margin:auto;background:#fff;border:1px solid #d8e3ef;border-radius:18px;padding:28px;box-shadow:0 10px 30px rgba(22,58,99,.08);}}
.btn{{display:inline-block;padding:12px 18px;border-radius:12px;background:#1e5aa8;color:#fff;text-decoration:none;margin-right:10px}}
pre{{white-space:pre-wrap;background:#f4f8fc;padding:16px;border-radius:12px;border:1px solid #e2e8f0}}
</style>
<div class="card">
  <h1>Slides Preview</h1>
  <p>Editable PPTX is ready for download.</p>
  <p><a class="btn" href="./slides.pptx">Download PPTX</a><a class="btn" href="./slides-outline.md">Outline</a></p>
  <pre>{summary}</pre>
</div>
</html>
"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    parser.add_argument("--summary", default="Slides generation finished.")
    args = parser.parse_args()
    output = Path(args.output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(TEMPLATE.format(summary=args.summary.replace("{", "{{").replace("}", "}}")), encoding="utf-8")
    print(str(output))


if __name__ == "__main__":
    main()

