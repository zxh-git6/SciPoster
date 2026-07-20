#!/usr/bin/env python
import argparse
import json
import re
import shutil
import zipfile
from pathlib import Path
from typing import Dict, List
from xml.sax.saxutils import escape

from PIL import Image, ImageDraw, ImageFont

try:
    from pypdf import PdfReader
except Exception:
    PdfReader = None


SUPPORTED_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"}


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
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


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> List[str]:
    text = str(text or "").strip()
    if not text:
        return []
    chars = list(text)
    lines: List[str] = []
    current = ""
    for ch in chars:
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


def draw_multiline(
    draw: ImageDraw.ImageDraw,
    text: str,
    x: int,
    y: int,
    font: ImageFont.ImageFont,
    fill: str,
    max_width: int,
    max_lines: int,
    line_gap: int,
) -> int:
    lines = wrap_text(draw, text, font, max_width)[:max_lines]
    used_height = 0
    for line in lines:
        draw.text((x, y + used_height), line, font=font, fill=fill)
        box = draw.textbbox((x, y + used_height), line, font=font)
        used_height += (box[3] - box[1]) + line_gap
    return used_height


def strip_markdown(text: str) -> str:
    text = re.sub(r"`([^`]+)`", r"\1", str(text or ""))
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = re.sub(r"^#+\s*", "", text)
    return text.strip()


def sanitize_pub_copy(text: str) -> str:
    cleaned = " ".join(str(text or "").replace("\r", " ").replace("\n", " ").split()).strip()
    cleaned = re.sub(r"^对(?:公众号)?读者来说，?", "", cleaned)
    cleaned = re.sub(r"^如果改写成适合公众号的表达，?", "", cleaned)
    cleaned = re.sub(r"^公众号表达上，建议", "", cleaned)
    return cleaned.strip(" ，。；;")


def sanitize_heading(text: str) -> str:
    heading = sanitize_pub_copy(strip_markdown(text))
    heading_map = {
        "结果应该怎么讲给非专业读者": "结果说明",
        "作者的方法做了什么": "方法设计",
        "发布时可以怎么配图": "配图建议",
    }
    return heading_map.get(heading, heading)


def compact_text(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "").replace("\r", " ").replace("\n", " ")).strip()


def parse_deliverables(payload: Dict) -> Dict[str, str]:
    files: Dict[str, str] = {}
    for item in payload.get("deliverables", []):
        name = item.get("name")
        content = item.get("content")
        if name and isinstance(content, str):
            files[name] = content
    return files


def parse_titles(text: str) -> List[str]:
    titles: List[str] = []
    for line in str(text or "").splitlines():
        cleaned = re.sub(r"^\s*\d+\.\s*", "", line).strip()
        if cleaned and "标题备选" not in cleaned:
            titles.append(sanitize_pub_copy(cleaned))
    return titles


def parse_article(markdown: str) -> Dict:
    lines = str(markdown or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    title = "微信公众号文章预览"
    intro: List[str] = []
    sections: List[Dict[str, List[str]]] = []
    current = None
    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if line.startswith("# "):
            title = sanitize_pub_copy(strip_markdown(line[2:]))
            continue
        if line.startswith("## "):
            current = {"heading": sanitize_heading(line[3:]), "paragraphs": []}
            sections.append(current)
            continue
        cleaned = sanitize_pub_copy(strip_markdown(re.sub(r"^-\s*", "", line)))
        if not cleaned:
            continue
        if current is None:
            intro.append(cleaned)
        else:
            current["paragraphs"].append(cleaned)
    return {"title": title, "intro": intro, "sections": sections}


def parse_briefs(text: str) -> List[str]:
    items: List[str] = []
    for line in str(text or "").splitlines():
        cleaned = re.sub(r"^[-*]\s*", "", line).strip()
        if cleaned and not cleaned.startswith("#"):
            items.append(sanitize_pub_copy(cleaned))
    return items[:8]


def split_cn_title(title: str, max_len: int = 16) -> List[str]:
    cleaned = compact_text(title).replace("：", " ").replace(":", " ")
    cleaned = re.sub(r"[《》\"“”]", "", cleaned)
    if not cleaned:
        return []
    if len(cleaned) <= max_len:
        return [cleaned]
    pivot = -1
    for marker in ["的", "与", "及", "多污染物", "风险预测", "空气质量", "时间序列", "研究", "分析", "建模"]:
        idx = cleaned.find(marker)
        if 5 <= idx <= max_len:
            pivot = idx + len(marker)
            break
    if pivot == -1:
        pivot = max_len
    line1 = cleaned[:pivot].strip(" ，。；、")
    line2 = cleaned[pivot:].strip(" ，。；、")
    if len(line2) > max_len + 2:
        line2 = line2[: max_len + 2].rstrip(" ，。；、") + "…"
    return [line for line in [line1, line2] if line]


def build_cover_texts(title: str, summary: str) -> Dict[str, object]:
    raw_title = compact_text(title)
    raw_summary = sanitize_pub_copy(summary)
    top_label = "论文解读"
    main_title = raw_title

    match = re.match(r"^(基于[^的]{1,24}的)(.+)$", raw_title)
    if match:
        top_label = match.group(1).strip()
        main_title = match.group(2).strip()

    main_title = re.sub(r"(研究|方法|模型|框架)$", "", main_title).strip() or raw_title
    title_lines = split_cn_title(main_title, 16)
    if not title_lines:
        title_lines = [main_title[:16] or "科研解读"]

    summary_sentences = [segment.strip("。；;，, ") for segment in re.split(r"[。；;!?！？]", raw_summary) if segment.strip()]
    subtitle = summary_sentences[0] if summary_sentences else raw_summary
    subtitle = subtitle[:34].rstrip("，, ") + ("…" if len(subtitle) > 34 else "")

    accent_word = "研究速览"
    if any(token in raw_title for token in ["空气", "污染", "环境", "气象"]):
        accent_word = "环境智能"
    elif any(token in raw_title for token in ["药物", "医学", "健康", "临床"]):
        accent_word = "科研解读"

    return {
        "badge": "SciPoster 科普推送",
        "top_label": top_label[:20],
        "title_lines": title_lines[:2],
        "subtitle": subtitle or "把论文里的核心问题、方法和结论讲清楚",
        "accent_word": accent_word,
    }


def sniff_image_suffix(target: Path) -> str | None:
    try:
        header = target.read_bytes()[:32]
    except Exception:
        return None
    if not header:
        return None
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if header.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if header.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if header.startswith(b"BM"):
        return ".bmp"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    lowered = header.lstrip().lower()
    if lowered.startswith(b"<svg") or lowered.startswith(b"<?xml"):
        return ".svg"
    return None


def finalize_asset_file(target: Path) -> str | None:
    if not target.exists() or target.stat().st_size == 0:
        target.unlink(missing_ok=True)
        return None
    if target.suffix.lower() in SUPPORTED_IMAGE_SUFFIXES:
        return target.name
    suffix = sniff_image_suffix(target)
    if not suffix:
        return None
    normalized = target.with_suffix(suffix)
    normalized.write_bytes(target.read_bytes())
    target.unlink(missing_ok=True)
    return normalized.name


def extract_docx_assets(source_path: Path, asset_dir: Path) -> List[str]:
    saved: List[str] = []
    with zipfile.ZipFile(source_path) as archive:
        for info in archive.infolist():
            if not info.filename.startswith("word/media/"):
                continue
            target = asset_dir / Path(info.filename).name
            with archive.open(info) as src, open(target, "wb") as dst:
                shutil.copyfileobj(src, dst)
            final_name = finalize_asset_file(target)
            if final_name:
                saved.append(final_name)
            if len(saved) >= 8:
                break
    return saved


def extract_pdf_assets(source_path: Path, asset_dir: Path) -> List[str]:
    saved: List[str] = []
    if PdfReader is None:
        return saved
    reader = PdfReader(str(source_path))
    for page_index, page in enumerate(reader.pages):
        images = getattr(page, "images", [])
        for image_index, image_file in enumerate(images):
            suffix = Path(image_file.name).suffix or ".png"
            target = asset_dir / f"page-{page_index + 1:02d}-image-{image_index + 1:02d}{suffix}"
            target.write_bytes(image_file.data)
            final_name = finalize_asset_file(target)
            if final_name:
                saved.append(final_name)
            if len(saved) >= 8:
                return saved
    return saved


def extract_assets(source_path: str, output_dir: Path) -> Dict:
    if not source_path:
        return {"images": [], "note": "未保留原始论文路径，无法自动提取论文配图。"}

    source = Path(source_path)
    if not source.exists():
        return {"images": [], "note": f"未找到原始论文文件：{source_path}"}

    asset_dir = output_dir / "extracted-paper-assets"
    asset_dir.mkdir(parents=True, exist_ok=True)
    suffix = source.suffix.lower()
    try:
        if suffix == ".pdf":
            images = extract_pdf_assets(source, asset_dir)
        elif suffix == ".docx":
            images = extract_docx_assets(source, asset_dir)
        else:
            images = []
    except Exception as exc:
        return {"images": [], "note": f"自动提取论文配图失败：{exc}"}

    if images:
        return {"images": images, "note": "已从论文源文件中提取配图，可直接用于正文内容排版。"}
    return {"images": [], "note": "未检测到可直接使用的论文配图，头图将使用独立科技风视觉。"}


def build_package(payload: Dict) -> Dict:
    result = payload.get("result", {})
    paper = payload.get("paper", {})
    files = parse_deliverables(result)
    article = parse_article(files.get("popular-article.md", ""))
    titles = parse_titles(files.get("article-title-options.md", ""))
    charts = parse_briefs(files.get("chart-briefs.md", ""))
    motions = parse_briefs(files.get("animation-briefs.md", ""))
    title = article["title"] if article["title"] and article["title"].lower() != "paper" else (paper.get("title", "") or (titles[0] if titles else "公众号文章"))
    summary = sanitize_pub_copy(result.get("summary", "")) or sanitize_pub_copy(" ".join(article["intro"][:2]))
    return {
        "summary": summary,
        "title": title,
        "cover_text": build_cover_texts(title, summary),
        "title_options": titles,
        "article": article,
        "chart_briefs": charts,
        "animation_briefs": motions,
        "figure_ideas": result.get("assets", {}).get("figures", []),
        "next_steps": result.get("nextSteps", []),
        "paper_title": paper.get("title", ""),
        "source_file_path": paper.get("sourceFilePath", ""),
    }


def render_preview_html(package: Dict, assets: Dict, output_path: Path) -> None:
    cover_text = package.get("cover_text", {})
    title_lines = cover_text.get("title_lines", [package["title"]])

    image_cards = []
    for image_name in assets["images"]:
        image_cards.append(
            f"""
            <figure class="paper-asset">
              <img src="./extracted-paper-assets/{image_name}" alt="{image_name}" />
              <figcaption>论文提取配图：{image_name}</figcaption>
            </figure>
            """,
        )

    cover_visual = f"""
    <div class="cover-visual tech-cover">
      <div class="tech-grid"></div>
      <div class="tech-orb tech-orb-a"></div>
      <div class="tech-orb tech-orb-b"></div>
      <div class="tech-panel">
        <div class="mini-badge">{escape(str(cover_text.get("accent_word", "研究速览")))}</div>
        <h3>{escape(str(title_lines[0]))}</h3>
        <p>{escape(str(title_lines[1] if len(title_lines) > 1 else cover_text.get("subtitle", "")))}</p>
      </div>
    </div>
    """

    section_html = []
    fallback_figures = package["figure_ideas"] or ["建议放方法图、结果图或论文中的核心示意图。"]
    asset_count = len(assets["images"])
    for index, section in enumerate(package["article"]["sections"]):
        paragraphs = "".join(f"<p>{escape(paragraph)}</p>" for paragraph in section["paragraphs"])
        if asset_count and index < asset_count:
            visual_block = f"""
            <figure class="inline-visual">
              <img src="./extracted-paper-assets/{assets["images"][index]}" alt="{assets["images"][index]}" />
              <figcaption>对应段落配图</figcaption>
            </figure>
            """
        else:
            visual_block = f"""
            <div class="inline-placeholder">
              <strong>配图建议</strong>
              <p>{escape(fallback_figures[min(index, len(fallback_figures) - 1)])}</p>
            </div>
            """
        section_html.append(
            f"""
            <section class="article-section">
              <h2>{escape(section["heading"])}</h2>
              {paragraphs}
              {visual_block}
            </section>
            """,
        )

    title_options = "".join(f"<li>{escape(item)}</li>" for item in package["title_options"][:6])
    chart_items = "".join(f"<li>{escape(item)}</li>" for item in package["chart_briefs"][:6])
    animation_items = "".join(f"<li>{escape(item)}</li>" for item in package["animation_briefs"][:6])
    intro_html = "".join(f"<p>{escape(item)}</p>" for item in package["article"]["intro"])
    gallery_html = "".join(image_cards) or '<p class="empty-state">当前没有可直接使用的论文配图，请按左侧配图建议补图。</p>'
    next_steps = "".join(f"<li>{escape(item)}</li>" for item in package["next_steps"][:6])

    title_html = "<br />".join(escape(str(line)) for line in title_lines)
    top_label = escape(str(cover_text.get("top_label", "")))
    badge = escape(str(cover_text.get("badge", "SciPoster 科普推送")))

    html = f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{escape(package["title"])}</title>
  <style>
    :root {{
      --bg: #edf5fb;
      --paper: #f7fbff;
      --ink: #192531;
      --muted: #667487;
      --accent: #135d66;
      --accent-2: #4f7cff;
      --line: #d7e6f3;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      color: var(--ink);
      background:
        radial-gradient(circle at top right, rgba(38,214,255,0.16), transparent 24%),
        radial-gradient(circle at bottom left, rgba(79,124,255,0.10), transparent 28%),
        var(--bg);
      font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    }}
    .wrap {{ max-width: 1320px; margin: 0 auto; padding: 28px 22px 44px; }}
    .hero {{ display: grid; grid-template-columns: 1.35fr 0.9fr; gap: 18px; margin-bottom: 18px; }}
    .panel {{
      background: rgba(255,255,255,0.92);
      border: 1px solid var(--line);
      border-radius: 28px;
      padding: 24px;
      box-shadow: 0 18px 40px rgba(31, 41, 55, 0.06);
    }}
    .cover {{
      min-height: 320px;
      background:
        radial-gradient(circle at top right, rgba(38,214,255,0.18), transparent 24%),
        radial-gradient(circle at bottom left, rgba(84,114,255,0.12), transparent 32%),
        linear-gradient(135deg, #f8fbff, #f2f7fb 56%, #eef4f7);
      position: relative;
      overflow: hidden;
    }}
    .cover-copy {{ position: relative; z-index: 2; max-width: 60%; }}
    .cover-visual {{
      position: absolute;
      right: 24px;
      top: 24px;
      bottom: 24px;
      width: 34%;
      margin: 0;
      border-radius: 22px;
      overflow: hidden;
      border: 1px solid rgba(89,146,255,0.14);
      background: linear-gradient(160deg, #0e2036, #132d52 52%, #143c62);
      box-shadow: 0 20px 36px rgba(17,34,68,0.18);
      z-index: 1;
    }}
    .tech-grid {{
      position: absolute;
      inset: 0;
      background-image:
        linear-gradient(rgba(120,206,255,0.11) 1px, transparent 1px),
        linear-gradient(90deg, rgba(120,206,255,0.11) 1px, transparent 1px);
      background-size: 26px 26px;
      opacity: 0.35;
    }}
    .tech-orb {{
      position: absolute;
      border-radius: 999px;
      filter: blur(4px);
      opacity: 0.82;
    }}
    .tech-orb-a {{
      width: 140px;
      height: 140px;
      right: 20px;
      top: 18px;
      background: radial-gradient(circle, rgba(86,220,255,0.92), rgba(86,220,255,0.08) 72%);
    }}
    .tech-orb-b {{
      width: 180px;
      height: 180px;
      left: 12px;
      bottom: 18px;
      background: radial-gradient(circle, rgba(104,133,255,0.86), rgba(104,133,255,0.08) 72%);
    }}
    .tech-panel {{
      position: absolute;
      left: 22px;
      right: 22px;
      bottom: 22px;
      padding: 18px 18px 16px;
      border-radius: 18px;
      background: linear-gradient(180deg, rgba(255,255,255,0.16), rgba(255,255,255,0.08));
      border: 1px solid rgba(203,233,255,0.24);
      backdrop-filter: blur(6px);
      color: #f7fbff;
    }}
    .tech-panel h3 {{
      margin: 10px 0 8px;
      font-size: 22px;
      line-height: 1.24;
      color: #ffffff;
    }}
    .tech-panel p {{
      margin: 0;
      color: rgba(233,244,255,0.86);
      font-size: 13px;
      line-height: 1.6;
    }}
    .mini-badge {{
      display: inline-flex;
      padding: 6px 10px;
      border-radius: 999px;
      background: rgba(98,225,255,0.16);
      color: #bcf6ff;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.06em;
    }}
    .eyebrow {{
      display: inline-block;
      margin-bottom: 14px;
      color: var(--accent);
      letter-spacing: 0.08em;
      font-weight: 800;
    }}
    h1, h2, h3, p {{ margin: 0; }}
    h1 {{ font-size: 42px; line-height: 1.12; max-width: 13ch; }}
    .summary {{ margin-top: 16px; color: var(--muted); line-height: 1.9; max-width: 58ch; }}
    .source-note {{
      margin-top: 18px;
      padding: 14px 16px;
      border-radius: 18px;
      background: #eef7fb;
      color: #11454b;
    }}
    .meta-list ol, .meta-list ul {{ padding-left: 20px; }}
    .meta-list ol, .meta-list ul {{ margin: 12px 0 0; display: grid; gap: 10px; }}
    .layout {{ display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 18px; align-items: start; }}
    .article-body {{ display: grid; gap: 16px; }}
    .article-head {{ padding-bottom: 8px; border-bottom: 1px solid var(--line); }}
    .article-head p {{ margin-top: 12px; line-height: 1.9; color: #374151; }}
    .article-section {{ border: 1px solid var(--line); background: var(--paper); border-radius: 24px; padding: 22px; }}
    .article-section h2 {{ font-size: 26px; margin-bottom: 14px; }}
    .article-section p {{ line-height: 1.95; margin-top: 10px; color: #374151; }}
    .inline-visual, .inline-placeholder {{
      margin-top: 18px;
      border-radius: 20px;
      overflow: hidden;
      background: #f8f5f1;
      border: 1px dashed var(--line);
      padding: 16px;
    }}
    .inline-visual img, .paper-asset img {{ width: 100%; display: block; border-radius: 14px; background: #fff; }}
    .inline-visual figcaption, .paper-asset figcaption {{ margin-top: 10px; color: var(--muted); font-size: 14px; }}
    .sidebar {{ display: grid; gap: 18px; }}
    .paper-gallery {{ display: grid; gap: 14px; }}
    .paper-asset {{ margin: 0; padding: 14px; border: 1px solid var(--line); border-radius: 22px; background: #fff; }}
    .empty-state {{ color: var(--muted); line-height: 1.8; margin: 0; }}
    .tools {{ display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }}
    .btn {{
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 10px 14px;
      border-radius: 999px;
      text-decoration: none;
      background: #ea7b48;
      color: white;
      font-weight: 700;
    }}
    @media (max-width: 1024px) {{
      .hero, .layout {{ grid-template-columns: 1fr; }}
      .cover-copy {{ max-width: none; }}
      .cover-visual {{
        position: relative;
        right: auto;
        top: auto;
        bottom: auto;
        width: 100%;
        height: 240px;
        margin-top: 18px;
      }}
    }}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="tools">
      <a class="btn" href="./popular-article-package.json">下载 JSON</a>
      <a class="btn" href="./popular-article.md">下载 Markdown</a>
      <a class="btn" href="./popular-article.docx">下载 DOCX</a>
      <a class="btn" href="./popular-article.pdf">下载 PDF</a>
    </div>
    <section class="hero">
      <div class="panel cover">
        <div class="cover-copy">
          <div class="eyebrow">{badge}</div>
          <h1>{top_label + "<br />" if top_label else ""}{title_html}</h1>
          <p class="summary">{escape(package["summary"])}</p>
          <div class="source-note">{escape(assets["note"])}</div>
        </div>
        {cover_visual}
      </div>
      <div class="panel meta-list">
        <div class="eyebrow">标题备选</div>
        <h3>可发布标题</h3>
        <ol>{title_options}</ol>
      </div>
    </section>
    <section class="layout">
      <article class="panel article-body">
        <div class="article-head">
          <div class="eyebrow">正文预览</div>
          {intro_html}
        </div>
        {''.join(section_html)}
      </article>
      <aside class="sidebar">
        <section class="panel meta-list">
          <div class="eyebrow">论文配图</div>
          <h3>正文可用素材</h3>
          <div class="paper-gallery">{gallery_html}</div>
        </section>
        <section class="panel meta-list">
          <div class="eyebrow">图表建议</div>
          <ul>{chart_items}</ul>
        </section>
        <section class="panel meta-list">
          <div class="eyebrow">节奏建议</div>
          <ul>{animation_items}</ul>
        </section>
        <section class="panel meta-list">
          <div class="eyebrow">检查项</div>
          <ul>{next_steps}</ul>
        </section>
      </aside>
    </section>
  </div>
</body>
</html>
"""
    output_path.write_text(html, encoding="utf-8")


def build_cover_png(package: Dict, assets: Dict, output_path: Path, size: tuple[int, int]) -> None:
    width, height = size
    image = Image.new("RGB", (width, height), "#edf5fb")
    draw = ImageDraw.Draw(image)
    cover_text = package.get("cover_text", {})
    title_lines = cover_text.get("title_lines", [package.get("title", "公众号头图")])

    draw.rounded_rectangle((12, 12, width - 12, height - 12), radius=30, fill="#f7fbff", outline="#d6e5f0", width=2)
    draw.ellipse((width - 190, -30, width + 20, 180), fill="#d9f2fb")
    draw.ellipse((-90, height - 130, 120, height + 60), fill="#dfe5ff")
    draw.polygon([(width - 120, 22), (width - 24, 22), (width - 24, 118), (width - 168, 22)], fill="#e7f6fb")

    title_font = load_font(30, bold=True)
    sub_font = load_font(15)
    body_font = load_font(14)
    badge_font = load_font(13, bold=True)
    small_font = load_font(12)
    label_font = load_font(24, bold=True)

    draw.rounded_rectangle((38, 30, 214, 68), radius=18, fill="#e8f7fa")
    draw.text((54, 40), str(cover_text.get("badge", "SciPoster 科普推送")), font=badge_font, fill="#0f6672")

    y = 92
    top_label = str(cover_text.get("top_label", "")).strip()
    if top_label:
        y += draw_multiline(draw, top_label, 42, y, label_font, "#1f4e68", width - 320, 1, 4) + 8
    for line in title_lines[:2]:
        y += draw_multiline(draw, str(line), 42, y, title_font, "#17212f", width - 320, 1, 8) + 4

    summary = str(cover_text.get("subtitle", package.get("summary", "")))
    draw_multiline(draw, summary, 44, max(y + 12, 198), sub_font, "#5a687b", width - 340, 3, 6)

    note = "自动提炼论文核心信息生成公众号头图"
    draw.rounded_rectangle((40, height - 78, 338, height - 34), radius=18, fill="#f1f8fc")
    draw.text((56, height - 66), note, font=body_font, fill="#446170")

    frame_box = (width - 278, 42, width - 30, height - 40)
    draw.rounded_rectangle(frame_box, radius=26, fill="#0e2036", outline="#d7e6f3", width=2)
    for gx in range(frame_box[0] + 18, frame_box[2] - 10, 26):
        draw.line((gx, frame_box[1] + 16, gx, frame_box[3] - 16), fill="#1f4770", width=1)
    for gy in range(frame_box[1] + 16, frame_box[3] - 10, 26):
        draw.line((frame_box[0] + 16, gy, frame_box[2] - 16, gy), fill="#1f4770", width=1)
    draw.ellipse((frame_box[0] + 140, frame_box[1] + 22, frame_box[0] + 218, frame_box[1] + 100), fill="#56d7ff")
    draw.ellipse((frame_box[0] + 44, frame_box[3] - 118, frame_box[0] + 154, frame_box[3] - 8), fill="#5f7cff")
    draw.rounded_rectangle((frame_box[0] + 24, frame_box[3] - 120, frame_box[2] - 24, frame_box[3] - 24), radius=18, fill="#173554")
    draw.rounded_rectangle((frame_box[0] + 38, frame_box[3] - 104, frame_box[0] + 126, frame_box[3] - 80), radius=12, fill="#244f7b")
    draw.text((frame_box[0] + 48, frame_box[3] - 100), str(cover_text.get("accent_word", "研究速览")), font=small_font, fill="#bfefff")
    tech_title = str(title_lines[0]) if title_lines else "论文解读"
    tech_sub = str(title_lines[1]) if len(title_lines) > 1 else summary
    draw_multiline(draw, tech_title, frame_box[0] + 38, frame_box[1] + 126, load_font(22, bold=True), "#ffffff", 180, 2, 6)
    draw_multiline(draw, tech_sub, frame_box[0] + 38, frame_box[1] + 194, small_font, "#dcecff", 180, 3, 6)

    image.save(output_path)


def collect_doc_lines(package: Dict) -> List[str]:
    lines: List[str] = [package["title"], ""]
    summary = package.get("summary", "")
    if summary:
        lines.extend([summary, ""])
    for item in package["article"]["intro"]:
        lines.append(item)
    if package["article"]["intro"]:
        lines.append("")
    for section in package["article"]["sections"]:
        lines.append(section["heading"])
        for paragraph in section["paragraphs"]:
            lines.append(paragraph)
        lines.append("")
    if package["next_steps"]:
        lines.append("发布前检查")
        for item in package["next_steps"]:
            lines.append("- " + item)
    return lines


def xml_paragraph(text: str) -> str:
    return "<w:p><w:r><w:t xml:space=\"preserve\">" + escape(text) + "</w:t></w:r></w:p>"


def build_docx(package: Dict, output_path: Path) -> None:
    body = "".join(xml_paragraph(line) for line in collect_doc_lines(package))
    document_xml = (
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
        "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">"
        "<w:body>"
        + body
        + "<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\"/></w:sectPr>"
        "</w:body></w:document>"
    )
    content_types_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>
"""
    rels_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>
"""
    app_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SciPoster</Application></Properties>
"""
    core_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
 xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>popular article</dc:title><dc:creator>SciPoster</dc:creator></cp:coreProperties>
"""
    with zipfile.ZipFile(str(output_path), "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", rels_xml)
        zf.writestr("docProps/app.xml", app_xml)
        zf.writestr("docProps/core.xml", core_xml)
        zf.writestr("word/document.xml", document_xml)


def build_pdf(package: Dict, output_path: Path) -> None:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("ArticleTitle", parent=styles["Title"], fontName="STSong-Light", fontSize=18, leading=24, spaceAfter=10)
    body_style = ParagraphStyle("ArticleBody", parent=styles["BodyText"], fontName="STSong-Light", fontSize=11.5, leading=18, spaceAfter=7)

    story = []
    for index, raw in enumerate(collect_doc_lines(package)):
        text = raw.strip()
        if not text:
            story.append(Spacer(1, 5))
            continue
        story.append(Paragraph(escape(text), title_style if index == 0 else body_style))

    doc = SimpleDocTemplate(str(output_path), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=18 * mm, bottomMargin=18 * mm)
    doc.build(story)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output-dir", required=True)
    args = parser.parse_args()

    input_path = Path(args.input)
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    payload = json.loads(input_path.read_text(encoding="utf-8"))
    package = build_package(payload)
    assets = extract_assets(package.get("source_file_path", ""), output_dir)

    html_path = output_dir / "popular-article-preview.html"
    json_path = output_dir / "popular-article-package.json"
    markdown_path = output_dir / "popular-article.md"
    docx_path = output_dir / "popular-article.docx"
    pdf_path = output_dir / "popular-article.pdf"
    cover_png_path = output_dir / "wechat-cover-900x383.png"

    render_preview_html(package, assets, html_path)
    build_cover_png(package, assets, cover_png_path, (900, 383))
    json_path.write_text(json.dumps({"package": package, "assets": assets}, ensure_ascii=False, indent=2), encoding="utf-8")
    markdown_path.write_text(parse_deliverables(payload.get("result", {})).get("popular-article.md", ""), encoding="utf-8")
    build_docx(package, docx_path)
    build_pdf(package, pdf_path)

    print(
        json.dumps(
            {
                "html": str(html_path),
                "json": str(json_path),
                "markdown": str(markdown_path),
                "docx": str(docx_path),
                "pdf": str(pdf_path),
                "cover_png": str(cover_png_path),
                "asset_dir": str(output_dir / "extracted-paper-assets"),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
