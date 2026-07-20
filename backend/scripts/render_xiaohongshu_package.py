#!/usr/bin/env python
import argparse
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


HEADER_MAIN_TITLE = "主标题"
HEADER_SUBTITLE = "副标题"
HEADER_SHORT_LINES = "封面短句备选"
HEADER_VISUAL = "视觉建议"


def load_font(size: int, bold: bool = False):
    candidates = [
        "C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/simsun.ttc",
    ]
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size=size)
        except Exception:
            continue
    return ImageFont.load_default()


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font, max_width: int) -> List[str]:
    if not text:
        return []
    lines: List[str] = []
    current = ""
    for ch in str(text):
        candidate = current + ch
        width = draw.textbbox((0, 0), candidate, font=font)[2]
        if current and width > max_width:
            lines.append(current)
            current = ch
        else:
            current = candidate
    if current:
        lines.append(current)
    return lines


def draw_multiline(draw: ImageDraw.ImageDraw, text: str, box: tuple[int, int, int, int], font, fill: str, max_lines: int, line_gap: int = 8) -> None:
    x1, y1, x2, y2 = box
    width = x2 - x1
    lines = wrap_text(draw, text, font, width)[:max_lines]
    y = y1
    for line in lines:
        draw.text((x1, y), line, font=font, fill=fill)
        bbox = draw.textbbox((x1, y), line, font=font)
        y += (bbox[3] - bbox[1]) + line_gap
        if y > y2:
            break


@dataclass
class Card:
    title: str
    hook: str
    body: List[str]
    visual: str


def strip_markdown(text: str) -> str:
    text = re.sub(r"`([^`]+)`", r"\1", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = re.sub(r"^\s*#+\s*", "", text, flags=re.MULTILINE)
    return text.strip()


def split_lines(text: str) -> List[str]:
    return [line.rstrip() for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]


def parse_deliverables(payload: Dict) -> Dict[str, str]:
    out: Dict[str, str] = {}
    for item in payload.get("deliverables", []):
        name = item.get("name")
        content = item.get("content")
        if name and isinstance(content, str):
            out[name] = content
    return out


def parse_title_options(text: str) -> List[str]:
    options: List[str] = []
    for line in split_lines(text):
        cleaned = re.sub(r"^\s*\d+\.\s*", "", line).strip()
        if cleaned and "标题" not in cleaned:
            options.append(cleaned)
    return options


def parse_cover_copy(text: str) -> Dict[str, object]:
    lines = split_lines(text)
    current = ""
    main_title = ""
    subtitle = ""
    short_lines: List[str] = []
    visual_parts: List[str] = []
    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if line.startswith("## "):
            current = line[3:].strip()
            continue
        if current == HEADER_MAIN_TITLE and not main_title:
            main_title = strip_markdown(line)
        elif current == HEADER_SUBTITLE and not subtitle:
            subtitle = strip_markdown(line)
        elif current == HEADER_SHORT_LINES:
            short_lines.append(strip_markdown(re.sub(r"^-\s*", "", line)))
        elif current == HEADER_VISUAL:
            visual_parts.append(strip_markdown(line))
    return {
        "main_title": main_title,
        "subtitle": subtitle,
        "short_lines": [line for line in short_lines if line],
        "visual": " ".join(visual_parts).strip(),
    }


def parse_hashtags(text: str) -> Dict[str, List[str]]:
    groups: Dict[str, List[str]] = {}
    current = "标签"
    for raw in split_lines(text):
        line = raw.strip()
        if not line:
            continue
        if line.startswith("## "):
            current = line[3:].strip()
            groups[current] = []
            continue
        if "#" in line:
            groups.setdefault(current, []).extend([part for part in line.split() if part.startswith("#")])
    return groups


def parse_cards(text: str, figure_ideas: List[str]) -> List[Card]:
    chunks = re.split(r"\n\s*---\s*\n", text.replace("\r\n", "\n").replace("\r", "\n"))
    visuals = figure_ideas or ["建议配图：用论文核心概念做场景化插图、结构图或流程图。"]
    cards: List[Card] = []
    for idx, chunk in enumerate(chunks):
        lines = [line.strip() for line in chunk.split("\n") if line.strip()]
        if not lines:
            continue
        title = ""
        hook = ""
        body: List[str] = []
        for line in lines:
            if line.startswith("## "):
                title = strip_markdown(line[3:])
            elif line.startswith("**") and line.endswith("**"):
                hook = strip_markdown(line)
            else:
                cleaned = strip_markdown(re.sub(r"^-\s*", "", line))
                if cleaned and cleaned != "小红书轮播卡片脚本":
                    body.append(cleaned)
        if title:
            cards.append(Card(title=title, hook=hook, body=body[:6], visual=visuals[min(idx, len(visuals) - 1)]))
    return cards


def build_package(payload: Dict) -> Dict:
    files = parse_deliverables(payload)
    titles = parse_title_options(files.get("title-options.md", ""))
    cover = parse_cover_copy(files.get("cover-copy.md", ""))
    hashtags = parse_hashtags(files.get("hashtags.md", ""))
    cards = parse_cards(files.get("carousel-cards.md", ""), payload.get("assets", {}).get("figures", []) or [])
    chosen_title = cover.get("main_title") or (titles[0] if titles else payload.get("summary", "小红书笔记"))
    return {
        "summary": payload.get("summary", ""),
        "chosen_title": chosen_title,
        "title_options": titles,
        "cover": cover,
        "hashtags": hashtags,
        "cards": [
            {
                "title": card.title,
                "hook": card.hook,
                "body": card.body,
                "visual": card.visual,
            }
            for card in cards
        ],
        "next_steps": payload.get("nextSteps", []),
    }


def render_preview_html(package: Dict, output_path: Path) -> None:
    title_options = "".join(f"<li>{option}</li>" for option in package["title_options"][:6])
    hashtags_html = []
    for group, tags in package["hashtags"].items():
        if not tags:
            continue
        chips = "".join(f'<span class="chip">{tag}</span>' for tag in tags)
        hashtags_html.append(f'<section class="meta-card"><h3>{group}</h3><div class="chips">{chips}</div></section>')
    cards_html = []
    for idx, card in enumerate(package["cards"], start=1):
        body = "".join(f"<li>{line}</li>" for line in card["body"])
        cards_html.append(
            f"""
            <article class="note-card">
              <div class="card-no">{idx:02d}</div>
              <div class="card-copy">
                <h3>{card["title"]}</h3>
                <p class="hook">{card["hook"]}</p>
                <ul>{body}</ul>
              </div>
              <div class="card-visual">
                <div class="visual-title">建议配图</div>
                <p>{card["visual"]}</p>
              </div>
            </article>
            """
        )

    html = f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{package["chosen_title"]}</title>
  <style>
    :root {{
      --bg: #f7f3ee;
      --paper: #fffdf9;
      --ink: #1f2a37;
      --muted: #6b7280;
      --accent: #d96846;
      --accent-soft: #fde8df;
      --line: #ecd9cf;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      color: var(--ink);
      background:
        radial-gradient(circle at top left, rgba(217, 104, 70, 0.12), transparent 28%),
        linear-gradient(180deg, #fcf7f2 0%, var(--bg) 100%);
    }}
    .wrap {{ max-width: 1240px; margin: 0 auto; padding: 24px; }}
    .toolbar {{ display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }}
    .btn {{
      display: inline-flex; align-items: center; justify-content: center;
      padding: 10px 14px; border-radius: 999px; text-decoration: none;
      background: var(--accent); color: white; font-weight: 700;
    }}
    .hero {{ display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 18px; margin-bottom: 18px; }}
    .panel {{
      background: rgba(255,255,255,0.9);
      border: 1px solid var(--line);
      border-radius: 28px;
      padding: 24px;
      box-shadow: 0 24px 64px rgba(31, 42, 55, 0.08);
    }}
    .cover {{
      min-height: 360px;
      position: relative;
      overflow: hidden;
      background:
        linear-gradient(135deg, rgba(217, 104, 70, 0.12), rgba(31, 42, 55, 0.02)),
        var(--paper);
    }}
    .cover::after {{
      content: "";
      position: absolute;
      right: -80px;
      top: -80px;
      width: 260px;
      height: 260px;
      border-radius: 50%;
      background: rgba(217, 104, 70, 0.12);
    }}
    .eyebrow {{
      display: inline-block;
      margin-bottom: 14px;
      color: var(--accent);
      font-weight: 700;
      letter-spacing: 0.08em;
    }}
    h1, h2, h3, p {{ margin: 0; }}
    h1 {{ font-size: 40px; line-height: 1.08; max-width: 12ch; }}
    .subtitle {{ margin-top: 12px; font-size: 18px; color: var(--muted); }}
    .visual-note {{
      margin-top: 24px;
      padding: 16px 18px;
      border-radius: 18px;
      background: var(--accent-soft);
      width: min(460px, 100%);
    }}
    .list-card ol {{ margin: 16px 0 0; padding-left: 20px; display: grid; gap: 10px; }}
    .meta {{ display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; margin-bottom: 18px; }}
    .meta-card {{ background: rgba(255,255,255,0.88); border: 1px solid var(--line); border-radius: 24px; padding: 18px; }}
    .chips {{ display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }}
    .chip {{ background: var(--accent-soft); color: var(--accent); padding: 8px 12px; border-radius: 999px; font-weight: 700; }}
    .cards {{ display: grid; gap: 18px; }}
    .note-card {{
      display: grid;
      grid-template-columns: 84px 1fr 320px;
      gap: 18px;
      background: rgba(255,255,255,0.92);
      border: 1px solid var(--line);
      border-radius: 28px;
      padding: 20px;
    }}
    .card-no {{
      width: 64px;
      height: 64px;
      border-radius: 22px;
      background: #1f2a37;
      color: white;
      display: grid;
      place-items: center;
      font-size: 24px;
      font-weight: 800;
    }}
    .card-copy h3 {{ font-size: 22px; margin-bottom: 10px; }}
    .hook {{ color: var(--accent); font-weight: 700; margin-bottom: 10px; }}
    .card-copy ul {{ margin: 0; padding-left: 20px; display: grid; gap: 8px; color: #374151; }}
    .card-visual {{ border-radius: 22px; background: #fcf7f2; border: 1px dashed var(--line); padding: 16px; }}
    .visual-title {{ font-weight: 800; margin-bottom: 8px; }}
    .next-steps ul {{ margin: 12px 0 0; padding-left: 20px; display: grid; gap: 8px; }}
    @media (max-width: 980px) {{
      .hero, .meta, .note-card {{ grid-template-columns: 1fr; }}
      .card-no {{ width: 56px; height: 56px; }}
    }}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="toolbar">
      <a class="btn" href="./xiaohongshu-package.docx">下载 DOCX</a>
      <a class="btn" href="./xiaohongshu-package.pdf">下载 PDF</a>
      <a class="btn" href="./xiaohongshu-package.json">下载 JSON</a>
    </div>
    <section class="hero">
      <div class="panel cover">
        <div class="eyebrow">Xiaohongshu Preview</div>
        <h1>{package["chosen_title"]}</h1>
        <p class="subtitle">{package["cover"].get("subtitle", "")}</p>
        <div class="visual-note">
          <strong>封面建议</strong>
          <p>{package["cover"].get("visual", "建议使用论文核心概念的场景化插图。")}</p>
        </div>
      </div>
      <div class="panel list-card">
        <div class="eyebrow">标题备选</div>
        <h2>可直接发的标题</h2>
        <ol>{title_options}</ol>
      </div>
    </section>
    <section class="meta">
      {''.join(hashtags_html)}
      <section class="meta-card">
        <h3>内容概览</h3>
        <p style="margin-top:14px;color:var(--muted);line-height:1.8;">{package["summary"]}</p>
      </section>
    </section>
    <section class="cards">
      {''.join(cards_html)}
    </section>
    <section class="panel">
      <h3>发布前检查</h3>
      <div class="next-steps">
        <ul>{"".join(f"<li>{step}</li>" for step in package["next_steps"][:6])}</ul>
      </div>
    </section>
  </div>
</body>
</html>
"""
    output_path.write_text(html, encoding="utf-8")


def build_card_png(card: Dict, index: int, output_path: Path) -> None:
    width, height = 1080, 1440
    image = Image.new("RGB", (width, height), "#fbf5f0")
    draw = ImageDraw.Draw(image)

    draw.rounded_rectangle((36, 36, width - 36, height - 36), radius=40, fill="#fffdfa", outline="#ecd9cf", width=3)
    draw.ellipse((width - 320, -40, width + 40, 300), fill="#fde8df")
    draw.ellipse((-120, height - 320, 220, height + 40), fill="#eef6f7")

    badge_font = load_font(28, bold=True)
    title_font = load_font(54, bold=True)
    hook_font = load_font(34, bold=True)
    body_font = load_font(28)
    small_font = load_font(24)

    draw.rounded_rectangle((72, 72, 242, 126), radius=24, fill="#1f2a37")
    draw.text((100, 86), f"Card {index}", font=badge_font, fill="#ffffff")

    draw_multiline(draw, card.get("title", ""), (76, 170, width - 76, 430), title_font, "#1f2a37", 3, 12)
    draw.rounded_rectangle((76, 462, width - 76, 590), radius=26, fill="#fff1e8")
    draw_multiline(draw, card.get("hook", "") or "这一页提炼一个最值得转述的科研信息点。", (104, 492, width - 104, 566), hook_font, "#d96846", 2, 10)

    body_top = 640
    for idx, line in enumerate((card.get("body") or [])[:5], start=1):
        y = body_top + (idx - 1) * 116
        draw.rounded_rectangle((78, y, width - 78, y + 88), radius=24, fill="#f8fafc", outline="#e6ebf0", width=2)
        draw.ellipse((104, y + 24, 144, y + 64), fill="#135d66")
        draw.text((117, y + 28), str(idx), font=small_font, fill="#ffffff")
        draw_multiline(draw, line, (168, y + 20, width - 110, y + 68), body_font, "#334155", 2, 8)

    draw.rounded_rectangle((78, height - 250, width - 78, height - 86), radius=30, fill="#eef6f7")
    draw.text((106, height - 226), "配图建议", font=hook_font, fill="#135d66")
    draw_multiline(draw, card.get("visual", "结合论文图表或方法示意做成简洁视觉。"), (106, height - 176, width - 106, height - 110), body_font, "#4b5563", 3, 8)

    image.save(output_path)


def build_docx(package: Dict, output_path: Path) -> None:
    document = Document()
    title = document.add_heading(package["chosen_title"], level=0)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle = package["cover"].get("subtitle", "")
    if subtitle:
        para = document.add_paragraph(subtitle)
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER

    document.add_heading("内容摘要", level=1)
    document.add_paragraph(package["summary"])

    document.add_heading("标题备选", level=1)
    for option in package["title_options"][:8]:
        document.add_paragraph(option, style="List Number")

    document.add_heading("封面建议", level=1)
    if package["cover"].get("visual"):
        document.add_paragraph(package["cover"]["visual"])

    document.add_heading("标签建议", level=1)
    for group, tags in package["hashtags"].items():
        paragraph = document.add_paragraph()
        paragraph.add_run(f"{group}：").bold = True
        paragraph.add_run(" ".join(tags))

    document.add_heading("图文卡片排版", level=1)
    for idx, card in enumerate(package["cards"], start=1):
        document.add_heading(f"{idx}. {card['title']}", level=2)
        if card["hook"]:
            para = document.add_paragraph()
            para.add_run("开场钩子：").bold = True
            para.add_run(card["hook"])
        for line in card["body"]:
            document.add_paragraph(line, style="List Bullet")
        visual = document.add_paragraph()
        visual.add_run("建议配图：").bold = True
        visual.add_run(card["visual"])

    if package["next_steps"]:
        document.add_heading("发布前检查", level=1)
        for step in package["next_steps"][:6]:
            document.add_paragraph(step, style="List Bullet")

    document.save(str(output_path))


def build_pdf(package: Dict, output_path: Path) -> None:
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "TitleZh",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=22,
        textColor=colors.HexColor("#1f2a37"),
        spaceAfter=10,
        alignment=1,
    )
    heading_style = ParagraphStyle(
        "HeadingZh",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=14,
        textColor=colors.HexColor("#d96846"),
        spaceBefore=10,
        spaceAfter=8,
    )
    body_style = ParagraphStyle(
        "BodyZh",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=10.5,
        leading=16,
        textColor=colors.HexColor("#374151"),
    )

    story = [
        Paragraph(package["chosen_title"], title_style),
        Paragraph(package["cover"].get("subtitle", ""), body_style),
        Spacer(1, 8),
        Paragraph("内容摘要", heading_style),
        Paragraph(package["summary"], body_style),
        Spacer(1, 8),
        Paragraph("标题备选", heading_style),
    ]
    for idx, option in enumerate(package["title_options"][:8], start=1):
        story.append(Paragraph(f"{idx}. {option}", body_style))

    story.extend([Spacer(1, 8), Paragraph("图文卡片排版", heading_style)])
    all_tags = sum(package["hashtags"].values(), [])
    for idx, card in enumerate(package["cards"], start=1):
        table = Table(
            [
                [Paragraph(f"{idx}. {card['title']}", body_style), Paragraph("建议配图", body_style)],
                [Paragraph(card["hook"] or "无额外开场钩子", body_style), Paragraph(card["visual"], body_style)],
                [Paragraph("<br/>".join(card["body"]), body_style), Paragraph(" ".join(all_tags[:8]), body_style)],
            ],
            colWidths=[118 * mm, 58 * mm],
        )
        table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#fde8df")),
                    ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#ecd9cf")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#ecd9cf")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("PADDING", (0, 0), (-1, -1), 8),
                ]
            )
        )
        story.extend([table, Spacer(1, 10)])

    if package["next_steps"]:
        story.append(Paragraph("发布前检查", heading_style))
        for step in package["next_steps"][:6]:
            story.append(Paragraph(f"- {step}", body_style))

    doc = SimpleDocTemplate(
        str(output_path),
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
    )
    doc.build(story)


def main() -> None:
    parser = argparse.ArgumentParser(description="Render a Xiaohongshu result into preview, JSON, DOCX, and PDF files.")
    parser.add_argument("--input", required=True)
    parser.add_argument("--output-dir", required=True)
    args = parser.parse_args()

    input_path = Path(args.input)
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    payload = json.loads(input_path.read_text(encoding="utf-8-sig"))
    package = build_package(payload)

    json_path = output_dir / "xiaohongshu-package.json"
    html_path = output_dir / "xiaohongshu-preview.html"
    docx_path = output_dir / "xiaohongshu-package.docx"
    pdf_path = output_dir / "xiaohongshu-package.pdf"
    card_paths: List[str] = []

    json_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    render_preview_html(package, html_path)
    build_docx(package, docx_path)
    build_pdf(package, pdf_path)
    for index, card in enumerate(package["cards"][:8], start=1):
        card_path = output_dir / f"card{index}.png"
        build_card_png(card, index, card_path)
        card_paths.append(str(card_path.resolve()))

    print(
        json.dumps(
            {
                "json": str(json_path.resolve()),
                "html": str(html_path.resolve()),
                "docx": str(docx_path.resolve()),
                "pdf": str(pdf_path.resolve()),
                "cards": card_paths,
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
