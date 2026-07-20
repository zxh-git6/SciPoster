#!/usr/bin/env python
import argparse
import json
import sys
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
LOCAL_DEPS = Path(r"D:\SciPoster\.pydeps")
if LOCAL_DEPS.exists():
    sys.path.insert(0, str(LOCAL_DEPS))

from pptx import Presentation  # type: ignore
from pptx.dml.color import RGBColor  # type: ignore
from pptx.enum.shapes import MSO_AUTO_SHAPE_TYPE  # type: ignore
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN  # type: ignore
from pptx.util import Inches, Pt  # type: ignore


def clean(value):
    return " ".join(str(value or "").replace("\r", " ").replace("\n", " ").split()).strip()


def limit_text(value, max_len):
    text = clean(value)
    if len(text) <= max_len:
        return text
    return text[: max_len - 3].rstrip(" ,;:") + "..."


def hex_rgb(value):
    value = value.lstrip("#")
    return RGBColor(int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


def is_zh(package):
    return str(package.get("language", "zh-CN")).lower().startswith("zh")


def resolve_image_path(value):
    if not value:
        return None
    candidate = Path(str(value))
    if candidate.exists():
        return candidate
    return None


def add_round_rect(slide, left, top, width, height, fill_color, line_color=None, line_width=1.0, shape_type=None):
    shape = slide.shapes.add_shape(
        shape_type or MSO_AUTO_SHAPE_TYPE.ROUNDED_RECTANGLE,
        left,
        top,
        width,
        height,
    )
    shape.fill.solid()
    shape.fill.fore_color.rgb = hex_rgb(fill_color)
    shape.line.color.rgb = hex_rgb(line_color or fill_color)
    shape.line.width = Pt(line_width)
    return shape


def add_textbox(slide, text, left, top, width, height, font_size, color, bold=False, align=PP_ALIGN.LEFT):
    shape = slide.shapes.add_textbox(left, top, width, height)
    frame = shape.text_frame
    frame.clear()
    frame.word_wrap = True
    frame.vertical_anchor = MSO_ANCHOR.TOP
    para = frame.paragraphs[0]
    para.alignment = align
    run = para.add_run()
    run.text = clean(text)
    run.font.name = "Microsoft YaHei"
    run.font.size = Pt(font_size)
    run.font.bold = bold
    run.font.color.rgb = hex_rgb(color)
    return shape


def add_bullets(slide, bullets, left, top, width, height, font_size, color, fallback):
    shape = slide.shapes.add_textbox(left, top, width, height)
    frame = shape.text_frame
    frame.clear()
    frame.word_wrap = True
    items = bullets or [fallback]
    for index, bullet in enumerate(items):
        para = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        para.text = clean(bullet)
        para.level = 0
        para.bullet = True
        para.font.name = "Microsoft YaHei"
        para.font.size = Pt(font_size)
        para.font.color.rgb = hex_rgb(color)
        para.space_after = Pt(10)
    return shape


def add_header(slide, title, subtitle, index, total):
    add_round_rect(slide, Inches(0), Inches(0), Inches(13.333), Inches(0.32), "144B8B", "144B8B", 0.5, MSO_AUTO_SHAPE_TYPE.RECTANGLE)
    add_textbox(slide, title, Inches(0.72), Inches(0.58), Inches(8.0), Inches(0.52), 24, "17324D", True)
    if clean(subtitle):
        add_textbox(slide, subtitle, Inches(0.74), Inches(1.08), Inches(8.0), Inches(0.30), 11, "66778C")
    add_textbox(slide, "{0}/{1}".format(index, total), Inches(11.74), Inches(0.58), Inches(0.8), Inches(0.28), 10, "144B8B", True, PP_ALIGN.RIGHT)


def add_figure_image(slide, image_path, left, top, width, height):
    resolved = resolve_image_path(image_path)
    if not resolved:
        return False
    try:
        slide.shapes.add_picture(str(resolved), left, top, width=width, height=height)
        return True
    except Exception:
        return False


def render_title_slide(prs, slide_info, index, total, zh_mode):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    add_round_rect(slide, Inches(0.54), Inches(0.45), Inches(12.2), Inches(6.45), "FFFFFF", "D6E1EE", 1.2)
    add_round_rect(slide, Inches(0.54), Inches(0.45), Inches(12.2), Inches(0.34), "144B8B", "144B8B", 0.5, MSO_AUTO_SHAPE_TYPE.RECTANGLE)
    add_textbox(slide, slide_info.get("title", ""), Inches(0.94), Inches(1.08), Inches(7.0), Inches(1.3), 26, "17324D", True)
    add_textbox(slide, slide_info.get("subtitle", ""), Inches(0.98), Inches(2.08), Inches(5.8), Inches(0.36), 14, "144B8B")
    add_bullets(
        slide,
        slide_info.get("bullets", []),
        Inches(1.0),
        Inches(2.72),
        Inches(5.9),
        Inches(2.6),
        18,
        "17324D",
        "请在此补充论文最重要的 3 个讲解点。" if zh_mode else "Add the three most important takeaways here.",
    )
    add_round_rect(slide, Inches(8.1), Inches(1.95), Inches(3.7), Inches(3.45), "E8F0FA", "D7E4F4", 1.0)
    add_textbox(slide, "核心配图区" if zh_mode else "Key Figure Area", Inches(8.5), Inches(2.32), Inches(2.5), Inches(0.34), 16, "144B8B", True)
    image_ok = add_figure_image(slide, slide_info.get("figure_image"), Inches(8.38), Inches(2.82), Inches(3.12), Inches(2.15))
    if not image_ok:
        add_textbox(slide, slide_info.get("figure_hint", ""), Inches(8.5), Inches(2.92), Inches(2.8), Inches(1.45), 12, "66778C")
    add_textbox(slide, "SciPoster 组会汇报模板" if zh_mode else "SciPoster group-meeting deck", Inches(0.92), Inches(6.3), Inches(2.6), Inches(0.22), 9, "66778C")
    add_textbox(slide, "{0}/{1}".format(index, total), Inches(11.6), Inches(6.3), Inches(0.8), Inches(0.22), 9, "144B8B", True, PP_ALIGN.RIGHT)


def render_agenda_slide(prs, slide_info, index, total):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    add_round_rect(slide, Inches(0.54), Inches(0.45), Inches(12.2), Inches(6.45), "FFFFFF", "D6E1EE", 1.2)
    add_header(slide, slide_info.get("title", ""), slide_info.get("subtitle", ""), index, total)
    bullets = (slide_info.get("bullets", []) or [])[:3]
    for i, bullet in enumerate(bullets):
        x = 0.96 + i * 3.95
        add_round_rect(slide, Inches(x), Inches(2.35), Inches(3.35), Inches(2.15), "E8F0FA", "D7E4F4", 1.0)
        add_round_rect(slide, Inches(x + 0.22), Inches(2.60), Inches(0.62), Inches(0.44), "144B8B", "144B8B", 0.5)
        add_textbox(slide, str(i + 1), Inches(x + 0.35), Inches(2.70), Inches(0.30), Inches(0.18), 11, "FFFFFF", True, PP_ALIGN.CENTER)
        add_textbox(slide, bullet, Inches(x + 0.22), Inches(3.12), Inches(2.85), Inches(1.10), 16, "17324D")


def render_content_slide(prs, slide_info, index, total, zh_mode):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    add_round_rect(slide, Inches(0.54), Inches(0.45), Inches(12.2), Inches(6.45), "FFFFFF", "D6E1EE", 1.2)
    add_header(slide, slide_info.get("title", ""), slide_info.get("subtitle", ""), index, total)
    add_round_rect(slide, Inches(0.82), Inches(1.98), Inches(6.55), Inches(4.45), "F9FBFE", "D6E1EE", 1.0)
    add_textbox(slide, "关键要点" if zh_mode else "Key Points", Inches(1.05), Inches(2.22), Inches(1.8), Inches(0.26), 15, "144B8B", True)
    add_bullets(
        slide,
        slide_info.get("bullets", []),
        Inches(1.05),
        Inches(2.68),
        Inches(5.85),
        Inches(3.35),
        18,
        "17324D",
        "请在此补充本页最关键的内容。" if zh_mode else "Add the most important content for this slide here.",
    )
    add_round_rect(slide, Inches(7.72), Inches(1.98), Inches(4.02), Inches(4.45), "E8F0FA", "D7E4F4", 1.0)
    add_textbox(slide, "建议配图" if zh_mode else "Suggested Figure", Inches(7.98), Inches(2.22), Inches(2.2), Inches(0.26), 15, "144B8B", True)
    image_ok = add_figure_image(slide, slide_info.get("figure_image"), Inches(7.96), Inches(2.72), Inches(3.28), Inches(2.28))
    if not image_ok:
        add_textbox(slide, slide_info.get("figure_hint", ""), Inches(7.98), Inches(2.72), Inches(3.25), Inches(1.25), 13, "66778C")
        add_round_rect(slide, Inches(8.0), Inches(4.30), Inches(3.35), Inches(1.55), "FFFFFF", "CAD8EA", 1.0)
        add_textbox(
            slide,
            "建议替换为论文中的图表、流程图或关键结果表格。" if zh_mode else "Replace with a paper figure, workflow, chart, or table.",
            Inches(8.26),
            Inches(4.62),
            Inches(2.75),
            Inches(0.82),
            11,
            "17324D",
            False,
            PP_ALIGN.CENTER,
        )
    add_textbox(slide, "已包含可编辑 PPTX 导出" if zh_mode else "Editable PPTX export included", Inches(0.96), Inches(6.3), Inches(2.5), Inches(0.22), 9, "66778C")


def render_qa_slide(prs, slide_info, index, total):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    add_round_rect(slide, Inches(0.54), Inches(0.45), Inches(12.2), Inches(6.45), "FFFFFF", "D6E1EE", 1.2)
    add_header(slide, slide_info.get("title", ""), slide_info.get("subtitle", ""), index, total)
    for i, bullet in enumerate((slide_info.get("bullets", []) or [])[:3]):
        y = 2.05 + i * 1.38
        add_round_rect(slide, Inches(1.02), Inches(y), Inches(11.0), Inches(1.02), "E8F0FA", "D7E4F4", 1.0)
        add_textbox(slide, bullet, Inches(1.28), Inches(y + 0.24), Inches(10.3), Inches(0.46), 18, "17324D")


def main():
    parser = argparse.ArgumentParser(description="Render editable PPTX slides from slides-package.json.")
    parser.add_argument("--input", required=True, help="Path to slides-package.json")
    parser.add_argument("--output", required=True, help="Path to slides.pptx")
    args = parser.parse_args()

    package = json.loads(Path(args.input).read_text(encoding="utf-8"))
    slides = package.get("slides", []) or []
    zh_mode = is_zh(package)

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    prs.core_properties.author = "SciPoster"
    prs.core_properties.title = limit_text(package.get("title", "Slides"), 250)
    prs.core_properties.subject = limit_text(package.get("summary", ""), 250)

    for index, slide_info in enumerate(slides, start=1):
        layout = slide_info.get("layout", "content")
        if layout == "title":
            render_title_slide(prs, slide_info, index, len(slides), zh_mode)
        elif layout == "agenda":
            render_agenda_slide(prs, slide_info, index, len(slides))
        elif layout == "qa":
            render_qa_slide(prs, slide_info, index, len(slides))
        else:
            render_content_slide(prs, slide_info, index, len(slides), zh_mode)

    output_path = Path(args.output).resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    prs.save(str(output_path))
    print(str(output_path))


if __name__ == "__main__":
    main()
