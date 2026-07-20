#!/usr/bin/env python
import argparse
import base64
import html
import json
import mimetypes
from pathlib import Path


def esc(text: str) -> str:
    return html.escape(text or "")


def file_data_uri(path: Path) -> str:
    mime, _ = mimetypes.guess_type(str(path))
    mime = mime or "application/octet-stream"
    data = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{data}"


def rgba(hex_color: str, opacity: float) -> str:
    value = (hex_color or "#000000").lstrip("#")
    alpha = max(0, min(255, int(opacity * 255)))
    return f"#{value}{alpha:02X}"


def normalize_template_id(raw: str) -> str:
    value = (raw or "").strip().lower()
    aliases = {
        "conference-classic": "neurips-four-column",
        "data-focus": "icml-spotlight",
        "visual-showcase": "colorful-four-column",
        "compact-journal": "reference-portrait",
    }
    return aliases.get(value, value or "neurips-four-column")


def text_block(lines, x, y, font_size, color, weight="400", line_gap=1.24, anchor="start", family="Arial, Microsoft YaHei, sans-serif"):
    spans = []
    dy = 0
    for line in lines:
        spans.append(f'<tspan x="{x}" y="{y + dy}">{esc(line)}</tspan>')
        dy += int(font_size * line_gap)
    return (
        f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="{font_size}" '
        f'fill="{color}" font-weight="{weight}" font-family="{family}">{"".join(spans)}</text>'
    )


def wrap_text(text: str, max_chars: int, max_lines: int = 3):
    text = (text or "").strip()
    if not text:
        return [""]
    words = text.split()
    if len(words) <= 1:
        lines = []
        for index in range(0, len(text), max_chars):
            if len(lines) >= max_lines:
                break
            lines.append(text[index : index + max_chars])
        return lines or [text]
    lines = []
    current = []
    for word in words:
        trial = " ".join(current + [word]).strip()
        if current and len(trial) > max_chars:
            lines.append(" ".join(current))
            current = [word]
            if len(lines) >= max_lines - 1:
                break
        else:
            current.append(word)
    if current and len(lines) < max_lines:
        lines.append(" ".join(current))
    return lines[:max_lines]


def bullets(items, limit=3):
    return [f"- {item}" for item in (items or [])[:limit]]


def rect(x, y, w, h, fill, stroke="none", stroke_width=0, rx=8):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" ry="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{stroke_width}"/>'


def panel(title, items, x, y, w, h, accent, body, title_size=20, body_size=14, fill="#FFFFFF", stroke=None, limit=3):
    stroke = stroke or rgba(accent, 0.18)
    return "".join(
        [
            rect(x, y, w, h, fill, stroke, 1.2, 8),
            text_block([title], x + 18, y + 30, title_size, accent, "700"),
            text_block(bullets(items, limit), x + 20, y + 58, body_size, body),
        ]
    )


def image_frame(fig, x, y, w, h, accent, muted, fill="#FFFFFF", stroke=None):
    stroke = stroke or rgba(accent, 0.18)
    parts = [rect(x, y, w, h, fill, stroke, 1.1, 6)]
    fig_path = Path(fig.get("path", "")) if fig and fig.get("path") else None
    if fig_path and fig_path.exists():
        parts.append(
            f'<image href="{file_data_uri(fig_path)}" x="{x+10}" y="{y+10}" width="{w-20}" height="{h-20}" preserveAspectRatio="xMidYMid meet"/>'
        )
    else:
        parts.append(text_block(["Figure placeholder"], x + w / 2, y + h / 2, 16, muted, "400", anchor="middle"))
    caption = (fig or {}).get("caption") or (fig or {}).get("title") or "Figure"
    parts.append(text_block([caption], x + w / 2, y + h + 18, 11.5, muted, anchor="middle"))
    return "".join(parts)


def render_neurips(spec, theme, paper, hero, sections, figures, footer, missing):
    accent = theme.get("accent_color", "#1E5AA8")
    headline = theme.get("headline_color", "#163A63")
    muted = theme.get("muted_color", "#5B6B7F")
    bg = theme.get("background", "#F7FAFC")
    sec0, sec1, sec2, sec3 = sections
    title = wrap_text(paper.get("title") or hero.get("headline") or "Academic Poster", 52, 3)
    authors = wrap_text(", ".join(paper.get("authors") or ["Authors TBD"]), 96, 2)
    affiliation = wrap_text(paper.get("affiliation") or "Affiliation TBD", 88, 2)
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
        rect(0, 0, 1920, 1080, bg, rx=0),
        rect(0, 0, 1920, 74, accent, rx=0),
        text_block(title, 72, 122, 30, headline, "700"),
        text_block(authors, 74, 200, 16, muted),
        text_block(affiliation, 74, 228, 14, muted),
        rect(72, 266, 1176, 104, rgba(accent, 0.06), rx=10),
        rect(1274, 266, 574, 104, "#FFFFFF", rgba(accent, 0.14), 1.2, 10),
        text_block(wrap_text(hero.get("subheadline") or "Poster summary", 92, 3), 98, 294, 17, headline, "700"),
        text_block(["Key Highlights"] + bullets(hero.get("key_findings") or [], 2), 1300, 290, 14, headline, "700"),
        panel(sec0.get("title", "Background"), sec0.get("content", []), 72, 394, 416, 180, accent, headline),
        panel(sec1.get("title", "Method"), sec1.get("content", []), 72, 596, 416, 186, accent, headline),
        panel(sec2.get("title", "Results"), sec2.get("content", []), 1504, 394, 416, 208, accent, headline, limit=4),
        panel(sec3.get("title", "Conclusion"), sec3.get("content", []), 1504, 628, 416, 154, accent, headline),
        panel("References", (footer.get("references") or [])[:3], 1504, 806, 416, 122, accent, headline, 18, 12),
        image_frame(figures[0], 512, 394, 408, 220, accent, muted),
        image_frame(figures[1], 944, 394, 408, 220, accent, muted),
        image_frame(figures[2], 512, 640, 840, 252, accent, muted),
        text_block([f'Template: {theme.get("template_id")}  |  Style: {theme.get("style_id", "classic-blue")}'], 72, 956, 13, muted),
        text_block([f'Missing: {", ".join(missing) if missing else "none"}'], 1848, 956, 12, muted, anchor="end"),
        rect(72, 994, 1776, 28, rgba(accent, 0.91), rx=4),
        text_block(["Generated by academic-poster skill. Editable in PowerPoint."], 90, 1013, 12, "#FFFFFF"),
        "</svg>",
    ]
    return "".join(out)


def render_icml(spec, theme, paper, hero, sections, figures, footer, missing):
    accent = theme.get("accent_color", "#1E5AA8")
    headline = theme.get("headline_color", "#163A63")
    muted = theme.get("muted_color", "#5B6B7F")
    bg = theme.get("background", "#F4F8FD")
    sec0, sec1, sec2, sec3 = sections
    title = wrap_text(paper.get("title") or hero.get("headline") or "Academic Poster", 52, 3)
    authors = wrap_text(", ".join(paper.get("authors") or ["Authors TBD"]), 90, 2)
    affiliation = wrap_text(paper.get("affiliation") or "Affiliation TBD", 46, 2)
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
        rect(0, 0, 1920, 1080, bg, rx=0),
        rect(0, 0, 1920, 88, rgba(accent, 0.91), rx=0),
        rect(1388, 0, 532, 88, rgba(accent, 0.78), rx=0),
        text_block(title, 74, 130, 31, headline, "700"),
        text_block(authors, 76, 202, 16, muted),
        text_block(affiliation, 1372, 202, 14, muted, anchor="end"),
        rect(74, 244, 1248, 126, "#FFFFFF", rgba(accent, 0.16), 1.1, 10),
        rect(1350, 244, 496, 126, rgba(accent, 0.07), rgba(accent, 0.12), 1.0, 10),
        text_block(["Spotlight Summary"], 100, 268, 18, accent, "700"),
        text_block(wrap_text(hero.get("subheadline") or "Poster summary", 102, 3), 100, 296, 18, headline, "700"),
        text_block(["Why It Matters"] + bullets(hero.get("key_findings") or [], 2), 1374, 268, 14, headline, "700"),
        panel(sec0.get("title", "Background"), sec0.get("content", []), 74, 396, 350, 234, accent, headline),
        panel(sec1.get("title", "Method"), sec1.get("content", []), 74, 654, 350, 220, accent, headline),
        panel(sec2.get("title", "Results"), sec2.get("content", []), 1350, 396, 496, 236, accent, headline, limit=4),
        panel(sec3.get("title", "Conclusion"), sec3.get("content", []), 1350, 656, 496, 136, accent, headline),
        panel("References", (footer.get("references") or [])[:3], 1350, 814, 496, 112, accent, headline, 17, 11.5),
        image_frame(figures[0], 452, 396, 420, 228, accent, muted, fill=rgba(accent, 0.04), stroke=rgba(accent, 0.22)),
        image_frame(figures[1], 896, 396, 420, 228, accent, muted, fill=rgba(accent, 0.04), stroke=rgba(accent, 0.22)),
        image_frame(figures[2], 452, 648, 864, 248, accent, muted, fill=rgba(accent, 0.04), stroke=rgba(accent, 0.22)),
        text_block([f'Template: {theme.get("template_id")}'], 74, 952, 12, muted),
        text_block([f'Missing: {", ".join(missing) if missing else "none"}'], 1846, 952, 12, muted, anchor="end"),
        rect(74, 988, 1772, 30, rgba(accent, 0.84), rx=4),
        text_block(["ICML-style spotlight composition with a results-first center stage."], 92, 1007, 12, "#FFFFFF"),
        "</svg>",
    ]
    return "".join(out)


def render_colorful(spec, theme, paper, hero, sections, figures, footer, missing):
    headline = theme.get("headline_color", "#163A63")
    muted = theme.get("muted_color", "#5B6B7F")
    title = wrap_text(paper.get("title") or hero.get("headline") or "Academic Poster", 50, 3)
    authors = wrap_text(", ".join(paper.get("authors") or ["Authors TBD"]), 78, 2)
    affiliation = wrap_text(paper.get("affiliation") or "Affiliation TBD", 38, 2)
    sec0, sec1, sec2, sec3 = sections
    columns = [
        (72, 228, 410, 708, "#ECFDF3", "#16A34A", sec0, None),
        (506, 228, 410, 708, "#EFF6FF", "#2563EB", sec1, figures[0]),
        (940, 228, 410, 708, "#FFF7ED", "#EA580C", sec2, figures[1]),
        (1374, 228, 474, 708, "#FDF2F8", "#DB2777", sec3, figures[2]),
    ]
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
        rect(0, 0, 1920, 1080, "#F7F7FB", rx=0),
        rect(0, 0, 1920, 64, "#0F172A", rx=0),
        text_block(title, 72, 116, 30, "#12263F", "700"),
        text_block(authors, 74, 184, 16, muted),
        text_block(affiliation, 1360, 184, 14, muted, anchor="end"),
        rect(1388, 86, 460, 108, rgba(theme.get("accent_color", "#1E5AA8"), 0.08), rgba(theme.get("accent_color", "#1E5AA8"), 0.12), 1.0, 10),
        text_block([f'Template: {theme.get("template_id")}'] + wrap_text(hero.get("subheadline") or "Poster summary", 34, 3), 1412, 112, 15, headline, "700"),
    ]
    for index, (x, y, w, h, fill, stroke, sec, fig) in enumerate(columns, start=1):
        out.extend(
            [
                rect(x, y, w, h, fill, stroke, 1.3, 10),
                rect(x, y, w, 56, stroke, rx=10),
                text_block([sec.get("title", f"Section {index}")], x + 20, y + 36, 20, "#FFFFFF", "700"),
                text_block(bullets(sec.get("content", []), 4 if index == 3 else 3), x + 20, y + 88, 14, "#163047"),
            ]
        )
        if fig:
            fig_height = 250 if index == 4 else 210
            out.append(image_frame(fig, x + 20, y + 286, w - 40, fig_height, stroke, muted, fill="#FFFFFF", stroke=stroke))
    out.extend(
        [
            rect(72, 958, 1776, 48, "#111827", rx=8),
            text_block([f'Highlights: {"  |  ".join((hero.get("key_findings") or [])[:2])}'], 96, 986, 13, "#FFFFFF"),
            text_block([f'Missing: {", ".join(missing) if missing else "none"}'], 1824, 986, 12, "#E5E7EB", anchor="end"),
            "</svg>",
        ]
    )
    return "".join(out)


def render_reference_landscape(spec, theme, paper, hero, sections, figures, footer, missing):
    accent = "#7B2C2C"
    headline = "#4A1E1E"
    muted = "#6E4A43"
    sec0, sec1, sec2, sec3 = sections
    title = wrap_text(paper.get("title") or hero.get("headline") or "Academic Poster", 52, 3)
    authors = wrap_text(", ".join(paper.get("authors") or ["Authors TBD"]), 90, 2)
    affiliation = wrap_text(paper.get("affiliation") or "Affiliation TBD", 48, 2)
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
        rect(0, 0, 1920, 1080, "#F8F4F2", rx=0),
        rect(0, 0, 1920, 98, accent, rx=0),
        rect(72, 118, 1776, 118, "#FFFDFC", rgba(accent, 0.15), 1.1, 8),
        text_block(title, 104, 154, 30, headline, "700"),
        text_block(authors, 106, 220, 16, muted),
        text_block(affiliation, 1720, 182, 14, muted, anchor="end"),
        text_block(wrap_text(hero.get("subheadline") or "Poster summary", 92, 2), 112, 276, 16, headline, "700"),
        text_block(["Key Findings"] + bullets(hero.get("key_findings") or [], 2), 1388, 276, 13.5, accent, "700"),
        panel(sec0.get("title", "Background"), sec0.get("content", []), 72, 340, 468, 232, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.18)),
        panel(sec1.get("title", "Method"), sec1.get("content", []), 72, 596, 468, 224, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.18)),
        panel(sec2.get("title", "Results"), sec2.get("content", []), 1378, 340, 470, 248, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.18), limit=4),
        panel(sec3.get("title", "Conclusion"), sec3.get("content", []), 1378, 612, 470, 132, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.18)),
        panel("References", (footer.get("references") or [])[:3], 1378, 766, 470, 138, accent, headline, 18, 11.5, fill="#FFFFFF", stroke=rgba(accent, 0.18)),
        image_frame(figures[0], 570, 340, 380, 254, accent, muted, fill="#FFFDFB", stroke=rgba(accent, 0.18)),
        image_frame(figures[1], 970, 340, 380, 254, accent, muted, fill="#FFFDFB", stroke=rgba(accent, 0.18)),
        image_frame(figures[2], 570, 626, 780, 246, accent, muted, fill="#FFFDFB", stroke=rgba(accent, 0.18)),
        rect(72, 944, 1776, 30, accent, rx=4),
        text_block([f'Template: {theme.get("template_id")}'], 92, 962, 12, "#FFFFFF"),
        text_block([f'Missing: {", ".join(missing) if missing else "none"}'], 1820, 962, 11.5, "#FDEDEC", anchor="end"),
        "</svg>",
    ]
    return "".join(out)


def render_reference_portrait(spec, theme, paper, hero, sections, figures, footer, missing):
    accent = "#6E4B43"
    headline = "#3A2622"
    muted = "#715B54"
    sec0, sec1, sec2, sec3 = sections
    title = wrap_text(paper.get("title") or hero.get("headline") or "Academic Poster", 28, 4)
    authors = wrap_text(", ".join(paper.get("authors") or ["Authors TBD"]), 42, 4)
    affiliation = wrap_text(paper.get("affiliation") or "Affiliation TBD", 42, 4)
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
        rect(0, 0, 1920, 1080, "#EDE8E2", rx=0),
        rect(470, 20, 980, 1040, "#FCFBF8", rgba(accent, 0.14), 1.2, 6),
        rect(470, 20, 980, 76, accent, rx=6),
        text_block([f'Template: {theme.get("template_id")}'], 536, 68, 11.5, "#F7F1ED"),
        text_block(title, 536, 138, 25, headline, "700"),
        text_block(authors, 960, 280, 15, muted, anchor="middle"),
        text_block(affiliation, 960, 330, 13.5, muted, anchor="middle"),
        rect(536, 382, 848, 100, rgba(accent, 0.08), rgba(accent, 0.12), 1.0, 8),
        text_block(["Research Summary"], 562, 406, 18, accent, "700"),
        text_block(wrap_text(hero.get("subheadline") or "Poster summary", 66, 3), 562, 434, 15.5, headline, "700"),
        panel(sec0.get("title", "Background"), sec0.get("content", []), 536, 510, 390, 178, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.14)),
        panel(sec1.get("title", "Method"), sec1.get("content", []), 960, 510, 390, 178, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.14)),
        image_frame(figures[0], 536, 712, 390, 166, accent, muted, fill="#FFFFFF", stroke=rgba(accent, 0.16)),
        image_frame(figures[1], 960, 712, 390, 166, accent, muted, fill="#FFFFFF", stroke=rgba(accent, 0.16)),
        rect(536, 886, 814, 40, rgba(accent, 0.06), rgba(accent, 0.12), 1.0, 8),
        text_block([f'Highlights: {"  |  ".join((hero.get("key_findings") or [])[:2]) or "Add key findings"}'], 960, 912, 11.5, accent, "700", anchor="middle"),
        panel(sec2.get("title", "Results"), sec2.get("content", []), 536, 910, 390, 112, accent, headline, 18, 11.5, fill="#FFFFFF", stroke=rgba(accent, 0.14)),
        panel(sec3.get("title", "Conclusion"), sec3.get("content", []), 960, 910, 390, 112, accent, headline, 18, 11.5, fill="#FFFFFF", stroke=rgba(accent, 0.14)),
        text_block([f'References: {"  |  ".join((footer.get("references") or [])[:2]) or "Add references"}'], 960, 1040, 11, muted, anchor="middle"),
        text_block([f'Missing: {", ".join(missing) if missing else "none"}'], 960, 1058, 11, muted, anchor="middle"),
        "</svg>",
    ]
    return "".join(out)


def render_royal_blue(spec, theme, paper, hero, sections, figures, footer, missing):
    accent = "#153E75"
    headline = "#153254"
    muted = "#5F6F82"
    sec0, sec1, sec2, sec3 = sections
    title = wrap_text(paper.get("title") or hero.get("headline") or "Academic Poster", 52, 3)
    authors = wrap_text(", ".join(paper.get("authors") or ["Authors TBD"]), 90, 2)
    affiliation = wrap_text(paper.get("affiliation") or "Affiliation TBD", 42, 2)
    out = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">',
        rect(0, 0, 1920, 1080, "#EEF3FA", rx=0),
        rect(0, 0, 1920, 110, accent, rx=0),
        text_block(title, 72, 146, 30, headline, "700"),
        text_block(authors, 74, 222, 16, muted),
        text_block(affiliation, 1420, 222, 14, muted, anchor="end"),
        rect(1462, 130, 388, 118, "#FFFFFF", rgba(accent, 0.15), 1.1, 8),
        text_block(["Core Claim"], 1486, 156, 17, accent, "700"),
        text_block(wrap_text(hero.get("subheadline") or "Poster summary", 28, 3), 1486, 182, 14.5, headline, "700"),
        panel(sec0.get("title", "Background"), sec0.get("content", []), 72, 292, 570, 182, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.16)),
        panel(sec1.get("title", "Method"), sec1.get("content", []), 72, 496, 570, 192, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.16)),
        panel(sec3.get("title", "Conclusion"), sec3.get("content", []), 72, 710, 570, 176, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.16)),
        rect(670, 292, 620, 142, rgba(accent, 0.05), rgba(accent, 0.14), 1.1, 8),
        text_block(["Highlights"], 694, 318, 19, accent, "700"),
        text_block(bullets(hero.get("key_findings") or [], 2), 694, 350, 15, headline),
        panel(sec2.get("title", "Results"), sec2.get("content", []), 1318, 292, 530, 220, accent, headline, fill="#FFFFFF", stroke=rgba(accent, 0.16), limit=4),
        panel("References", (footer.get("references") or [])[:3], 1318, 812, 530, 104, accent, headline, 18, 11.5, fill="#FFFFFF", stroke=rgba(accent, 0.16)),
        image_frame(figures[0], 670, 462, 300, 190, accent, muted, fill="#FFFFFF", stroke=rgba(accent, 0.18)),
        image_frame(figures[1], 990, 462, 300, 190, accent, muted, fill="#FFFFFF", stroke=rgba(accent, 0.18)),
        image_frame(figures[2], 670, 684, 620, 214, accent, muted, fill="#FFFFFF", stroke=rgba(accent, 0.18)),
        text_block([f'Template: {theme.get("template_id")}'], 72, 952, 12, muted),
        text_block([f'Missing: {", ".join(missing) if missing else "none"}'], 1848, 952, 12, muted, anchor="end"),
        rect(72, 990, 1776, 28, accent, rx=4),
        text_block(["Structured math-style layout with formal evidence zones."], 92, 1008, 12, "#FFFFFF"),
        "</svg>",
    ]
    return "".join(out)


def render(spec: dict, output: Path):
    theme = spec.get("theme", {})
    theme["template_id"] = normalize_template_id(theme.get("template_id"))
    paper = spec.get("paper", {})
    hero = spec.get("hero", {})
    raw_sections = spec.get("sections", [])
    sections = [
        raw_sections[0] if len(raw_sections) > 0 else {"title": "Background", "content": []},
        raw_sections[1] if len(raw_sections) > 1 else {"title": "Method", "content": []},
        raw_sections[2] if len(raw_sections) > 2 else {"title": "Results", "content": []},
        raw_sections[3] if len(raw_sections) > 3 else {"title": "Conclusion", "content": []},
    ]
    raw_figures = spec.get("figures", [])
    figures = [raw_figures[idx] if idx < len(raw_figures) else {} for idx in range(3)]
    footer = spec.get("footer", {})
    missing = spec.get("missing_information", [])

    if theme["template_id"] == "icml-spotlight":
        svg = render_icml(spec, theme, paper, hero, sections, figures, footer, missing)
    elif theme["template_id"] == "colorful-four-column":
        svg = render_colorful(spec, theme, paper, hero, sections, figures, footer, missing)
    elif theme["template_id"] == "reference-red-landscape":
        svg = render_reference_landscape(spec, theme, paper, hero, sections, figures, footer, missing)
    elif theme["template_id"] == "reference-portrait":
        svg = render_reference_portrait(spec, theme, paper, hero, sections, figures, footer, missing)
    elif theme["template_id"] == "royal-blue-math":
        svg = render_royal_blue(spec, theme, paper, hero, sections, figures, footer, missing)
    else:
        svg = render_neurips(spec, theme, paper, hero, sections, figures, footer, missing)

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(svg, encoding="utf-8")
    print(str(output))


def main():
    parser = argparse.ArgumentParser(description="Render a scalable SVG poster preview.")
    parser.add_argument("--spec", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    spec = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    render(spec, Path(args.output))


if __name__ == "__main__":
    main()
