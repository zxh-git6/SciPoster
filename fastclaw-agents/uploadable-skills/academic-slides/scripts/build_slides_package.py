#!/usr/bin/env python
import argparse
import json
import re
from pathlib import Path


def clean(text):
    return re.sub(r"\s+", " ", (text or "")).strip()


def split_items(text, limit=4, max_len=80):
    out = []
    for raw in re.split(r"[\n。.!?；;]+", text or ""):
        item = clean(raw)
        if not item:
            continue
        if len(item) > max_len:
            item = item[: max_len - 3].rstrip() + "..."
        if item not in out:
            out.append(item)
        if len(out) >= limit:
            break
    return out


def first_sentences(text, limit=3, max_len=96):
    parts = []
    for raw in re.split(r"[。.!?；;\n]+", text or ""):
        item = clean(raw)
        if not item:
            continue
        if len(item) > max_len:
            item = item[: max_len - 3].rstrip() + "..."
        if item not in parts:
            parts.append(item)
        if len(parts) >= limit:
            break
    return parts


def detect_language(parsed):
    return parsed.get("language") or "zh-CN"


def is_zh(lang):
    return str(lang).startswith("zh")


def t(lang, zh, en):
    return zh if is_zh(lang) else en


def pick_title(parsed):
    title = clean(parsed.get("title") or "")
    return title or "Group Meeting Slides"


def choose_source_text(parsed):
    abstract = clean(parsed.get("abstract") or "")
    body = clean(parsed.get("body_excerpt") or "")
    return abstract or body


def build_slides(parsed):
    lang = detect_language(parsed)
    title = pick_title(parsed)
    abstract = clean(parsed.get("abstract") or "")
    highlights = parsed.get("highlights") or []
    sections = parsed.get("sections") or {}
    intro = clean(sections.get("introduction") or abstract)
    method = clean(sections.get("method") or "")
    results = clean(sections.get("results") or "")
    discussion = clean(sections.get("discussion") or "")
    conclusion = clean(sections.get("conclusion") or "")
    body = clean(parsed.get("body_excerpt") or "")

    slides = [
        {
            "id": "title",
            "title": title,
            "subtitle": t(lang, "组会PPT", "Lab meeting slides"),
            "bullets": first_sentences(choose_source_text(parsed), 3, 96),
            "figure_hint": t(lang, "论文封面或核心图", "Paper cover or key figure"),
        },
        {
            "id": "background",
            "title": t(lang, "研究背景", "Background"),
            "bullets": first_sentences(intro or abstract or body, 3, 88),
            "figure_hint": t(lang, "问题示意图 / 数据场景图", "Problem sketch / dataset scene"),
        },
        {
            "id": "question",
            "title": t(lang, "研究问题", "Research Question"),
            "bullets": first_sentences(" ".join(highlights[:2]) or abstract or body, 2, 90),
            "figure_hint": t(lang, "流程图或研究动机图", "Workflow or motivation figure"),
        },
        {
            "id": "method",
            "title": t(lang, "方法概览", "Method Overview"),
            "bullets": first_sentences(method or body, 3, 92),
            "figure_hint": t(lang, "模型结构图 / 算法流程图", "Model architecture / pipeline"),
        },
        {
            "id": "pipeline",
            "title": t(lang, "实验与流程", "Experiment Setup"),
            "bullets": first_sentences(results or body, 3, 92),
            "figure_hint": t(lang, "实验流程图 / 指标图", "Experiment flow / metrics"),
        },
        {
            "id": "results",
            "title": t(lang, "核心结果", "Key Results"),
            "bullets": first_sentences(results or abstract or body, 3, 88),
            "figure_hint": t(lang, "结果对比图 / 表格", "Comparison chart / table"),
        },
        {
            "id": "discussion",
            "title": t(lang, "讨论与局限", "Discussion & Limits"),
            "bullets": first_sentences(discussion or conclusion or body, 3, 88),
            "figure_hint": t(lang, "局限性图 / 关键问题", "Limitations / open questions"),
        },
        {
            "id": "summary",
            "title": t(lang, "总结", "Conclusion"),
            "bullets": first_sentences(conclusion or abstract or body, 2, 90),
            "figure_hint": t(lang, "一页总结图", "One-slide summary"),
        },
        {
            "id": "questions",
            "title": t(lang, "讨论问题", "Discussion Questions"),
            "bullets": [
                t(lang, "这项工作的关键创新是什么？", "What is the main innovation?"),
                t(lang, "哪些结果最需要补充数据或图表？", "Which results need stronger evidence?"),
                t(lang, "下一步最值得推进的实验是什么？", "What is the most useful next experiment?"),
            ],
            "figure_hint": t(lang, "问答页", "Q&A slide"),
        },
    ]
    return lang, title, slides


def build_package(parsed, source_path, style_request):
    lang, title, slides = build_slides(parsed)
    summary = parsed.get("abstract") or parsed.get("body_excerpt") or title
    package = {
        "jobType": "slides",
        "provider": "local-deterministic",
        "language": lang,
        "summary": summary[:260],
        "title": title,
        "source_path": source_path,
        "style_request": style_request,
        "slides": slides,
        "deliverables": [
            {"name": "slides-outline.md", "format": "markdown"},
            {"name": "speaker-notes.md", "format": "markdown"},
            {"name": "figure-plan.md", "format": "markdown"},
            {"name": "discussion-questions.md", "format": "markdown"},
            {"name": "slides.pptx", "format": "pptx"},
            {"name": "slides-preview.html", "format": "html"},
        ],
        "nextSteps": [
            "If any paper section is missing, add the full PDF or DOCX for a richer deck.",
            "Replace placeholder charts with paper-specific figures before final presentation.",
        ],
    }
    return package


def main():
    parser = argparse.ArgumentParser(description="Build a structured slide package from parsed paper JSON.")
    parser.add_argument("--input", required=True, help="Path to parsed-paper.json.")
    parser.add_argument("--output-dir", required=True, help="Output directory for slide files.")
    parser.add_argument("--style", default="classic-blue", help="Style request.")
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    parsed = json.loads(input_path.read_text(encoding="utf-8"))
    package = build_package(parsed, parsed.get("source_path", str(input_path)), args.style)

    package_path = output_dir / "slides-package.json"
    outline_path = output_dir / "slides-outline.md"
    notes_path = output_dir / "speaker-notes.md"
    figure_path = output_dir / "figure-plan.md"
    questions_path = output_dir / "discussion-questions.md"

    outline_lines = [f"# {package['title']}"]
    notes_lines = [f"# Speaker Notes: {package['title']}"]
    figure_lines = ["# Figure and Visual Plan"]
    question_lines = ["# Discussion Questions"]

    for idx, slide in enumerate(package["slides"], start=1):
        outline_lines.append(f"\n## Slide {idx}: {slide['title']}")
        outline_lines.extend([f"- {item}" for item in slide["bullets"] or [slide["figure_hint"]]])
        outline_lines.append(f"- Figure suggestion: {slide['figure_hint']}")

        notes_lines.append(f"\n## Slide {idx}: {slide['title']}")
        notes_lines.append(" ".join(slide["bullets"] or [slide["figure_hint"]]))

        figure_lines.append(f"\n## Slide {idx}: {slide['title']}")
        figure_lines.append(f"- Figure: {slide['figure_hint']}")

    for question in package["slides"][-1]["bullets"]:
        question_lines.append(f"- {question}")

    package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    outline_path.write_text("\n".join(outline_lines) + "\n", encoding="utf-8")
    notes_path.write_text("\n".join(notes_lines) + "\n", encoding="utf-8")
    figure_path.write_text("\n".join(figure_lines) + "\n", encoding="utf-8")
    questions_path.write_text("\n".join(question_lines) + "\n", encoding="utf-8")

    print(str(package_path))


if __name__ == "__main__":
    main()
