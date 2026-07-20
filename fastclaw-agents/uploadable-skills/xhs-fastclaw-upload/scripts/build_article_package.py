#!/usr/bin/env python
import argparse
import json
import re
import shutil
import zipfile
from pathlib import Path
from typing import Dict, List


def normalize_sentence(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def split_sentences(text: str) -> List[str]:
    return [item.strip() for item in re.split(r"(?<=[.!?。！？])\s+", text) if item.strip()]


def truncate(text: str, limit: int = 140) -> str:
    text = normalize_sentence(text)
    return text if len(text) <= limit else f"{text[: limit - 1]}..."


def parse_pdf_images(source_path: Path, asset_dir: Path) -> List[str]:
    from pypdf import PdfReader  # type: ignore

    reader = PdfReader(str(source_path))
    saved = []
    for page_index, page in enumerate(reader.pages):
        for image_index, image_file in enumerate(getattr(page, "images", [])):
            suffix = Path(image_file.name).suffix or ".png"
            target = asset_dir / f"page-{page_index + 1:02d}-image-{image_index + 1:02d}{suffix}"
            target.write_bytes(image_file.data)
            saved.append(target.name)
            if len(saved) >= 8:
                return saved
    return saved


def parse_docx_images(source_path: Path, asset_dir: Path) -> List[str]:
    saved = []
    with zipfile.ZipFile(source_path) as archive:
        for info in archive.infolist():
            if not info.filename.startswith("word/media/"):
                continue
            target = asset_dir / Path(info.filename).name
            with archive.open(info) as src, open(target, "wb") as dst:
                shutil.copyfileobj(src, dst)
            saved.append(target.name)
            if len(saved) >= 8:
                return saved
    return saved


def extract_paper_assets(parsed_paper: Dict, output_dir: Path) -> Dict:
    source_path = parsed_paper.get("source_path", "")
    if not source_path:
        return {"images": [], "note": "No source paper path was available, so figure extraction was skipped."}

    source = Path(source_path)
    if not source.exists():
        return {"images": [], "note": f"Source paper file was not found: {source_path}"}

    asset_dir = output_dir / "extracted-paper-assets"
    asset_dir.mkdir(parents=True, exist_ok=True)
    try:
        if source.suffix.lower() == ".pdf":
            images = parse_pdf_images(source, asset_dir)
        elif source.suffix.lower() == ".docx":
            images = parse_docx_images(source, asset_dir)
        else:
            images = []
    except Exception as exc:
        return {"images": [], "note": f"Figure extraction failed: {exc}"}

    if images:
        return {"images": images, "note": "Embedded paper figures were extracted for the preview package."}
    return {"images": [], "note": "No embedded paper figures were found; the preview will use suggested figure slots."}


def zh(text: str) -> str:
    return text


def build_sections(parsed_paper: Dict) -> List[Dict]:
    abstract_text = parsed_paper.get("abstract", "").strip()
    body_excerpt = parsed_paper.get("body_excerpt", "").strip()
    highlights = parsed_paper.get("highlights", []) or []
    sections = parsed_paper.get("sections", {}) or {}
    abstract_sentences = split_sentences(abstract_text or body_excerpt)
    lead = abstract_sentences[0] if abstract_sentences else zh("这篇论文围绕一个明确的研究问题展开，适合进一步改写成公众号科普文章。")
    method = sections.get("method") or (abstract_sentences[1] if len(abstract_sentences) > 1 else zh("论文介绍了作者的核心方法设计与验证路径。"))
    results = sections.get("results") or (abstract_sentences[2] if len(abstract_sentences) > 2 else zh("从现有信息看，作者希望通过实验结果证明方法的有效性。"))

    return [
        {
            "heading": zh("这篇论文在研究什么"),
            "paragraphs": [
                zh(f"这篇论文最值得先讲清楚的问题是：{truncate(lead, 100)}。"),
                zh("对公众号读者来说，先解释研究问题和现实意义，比一开始就堆方法名词更容易读懂。"),
            ],
        },
        {
            "heading": zh("作者的方法做了什么"),
            "paragraphs": [
                truncate(method, 180),
                zh("如果改写成适合公众号的表达，可以把它理解成一条更清晰的研究流程：先定义问题，再给出方法，再用实验验证效果。"),
            ],
        },
        {
            "heading": zh("这篇论文的创新点"),
            "paragraphs": [truncate(item, 160) for item in (highlights[:3] or [
                zh("从现有论文信息看，创新点主要体现在问题建模、方法设计或实验验证方式上。"),
                zh("如果补充全文，还可以继续拆成“已有方法不足 / 作者新做法 / 为什么有效”三段式写法。"),
            ])],
        },
        {
            "heading": zh("结果应该怎么讲给非专业读者"),
            "paragraphs": [
                truncate(results, 180),
                zh("公众号表达上，建议不要直接堆满指标，而是先解释这些结果意味着什么，再配一张结果图或流程图。"),
            ],
        },
        {
            "heading": zh("发布时可以怎么配图"),
            "paragraphs": [
                zh("优先使用论文原文中的方法框架图、结果对比图、示意图，尽量不要只放纯文字。"),
                zh("如果原图信息过密，可以裁切局部，并在图下方补一行通俗中文说明。"),
            ],
        },
    ]


def write_markdown_files(output_dir: Path, title: str, sections: List[Dict], summary: str) -> None:
    article_lines = [f"# {title}", "", summary, ""]
    for section in sections:
        article_lines.append(f"## {section['heading']}")
        article_lines.append("")
        article_lines.extend(section["paragraphs"])
        article_lines.append("")
    (output_dir / "popular-article.md").write_text("\n".join(article_lines).strip() + "\n", encoding="utf-8")

    title_options = [
        f"这篇论文到底解决了什么问题？一文看懂《{title}》",
        f"把论文讲明白：{truncate(title, 26)}",
        f"适合公众号发布的论文解读：{truncate(title, 24)}",
        f"{truncate(title, 22)}，它的创新点到底在哪里？",
        "从研究问题到实验结论，快速读懂这篇论文",
    ]
    (output_dir / "article-title-options.md").write_text(
        "# 标题备选\n\n" + "\n".join(f"{idx + 1}. {item}" for idx, item in enumerate(title_options)) + "\n",
        encoding="utf-8",
    )

    (output_dir / "chart-briefs.md").write_text(
        "\n".join(
            [
                "# 图表建议",
                "",
                "## 1. 研究问题与解决路径图",
                "- 用一张流程图说明问题背景、作者方法、实验验证和结论之间的关系。",
                "",
                "## 2. 关键结果对比图",
                "- 如果论文里有指标提升，建议直接截取原论文结果图，再加一句通俗解释。",
                "",
                "## 3. 方法框架图简化版",
                "- 适合从论文原图中裁出关键模块，减少过密文字。",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    (output_dir / "animation-briefs.md").write_text(
        "\n".join(
            [
                "# 动效建议",
                "",
                "- 头图可以做轻微渐变和卡片浮层，不要做复杂炫技动画。",
                "- 若用于 H5 版本，可让“研究问题 -> 方法 -> 结果”三段依次显现。",
                "- 论文配图建议采用静态截图为主，保证公众号内加载稳定。",
            ]
        )
        + "\n",
        encoding="utf-8",
    )


def build_package(parsed_paper: Dict, assets: Dict) -> Dict:
    title = parsed_paper.get("title", "未命名论文")
    sections = build_sections(parsed_paper)
    summary = truncate(
        (parsed_paper.get("abstract") or parsed_paper.get("body_excerpt") or "这篇论文适合进一步整理成适用于公众号的科普文章。"),
        180,
    )
    return {
        "title": title,
        "summary": summary,
        "sections": sections,
        "asset_note": assets["note"],
        "asset_images": assets["images"],
        "source_path": parsed_paper.get("source_path", ""),
        "next_steps": [
            "检查 extracted-paper-assets 中的配图是否适合直接用于公众号。",
            "如果论文原图文字过小，建议裁切局部并补一句中文说明。",
            "如果需要更强公众号风格，可以在当前结构上继续润色标题和开头导语。",
        ],
    }


def main():
    parser = argparse.ArgumentParser(description="Build a popular article package from parsed paper JSON.")
    parser.add_argument("--input", required=True, help="Path to parsed-paper.json.")
    parser.add_argument("--output-dir", required=True, help="Directory for generated files.")
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    parsed_paper = json.loads(input_path.read_text(encoding="utf-8"))
    assets = extract_paper_assets(parsed_paper, output_dir)
    package = build_package(parsed_paper, assets)
    write_markdown_files(output_dir, package["title"], package["sections"], package["summary"])

    package_path = output_dir / "popular-article-package.json"
    package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(str(package_path))


if __name__ == "__main__":
    main()
