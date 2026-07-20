#!/usr/bin/env python
import argparse
import json
from pathlib import Path

from docx import Document
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer


def build_docx(package: dict, output_path: Path) -> None:
    document = Document()
    document.add_heading(package.get("title", "公众号文章"), level=0)
    document.add_paragraph(package.get("summary", ""))

    for section in package.get("sections", []):
        document.add_heading(section.get("heading", ""), level=1)
        for paragraph in section.get("paragraphs", []):
            document.add_paragraph(paragraph)

    document.add_heading("发布前检查", level=1)
    for item in package.get("next_steps", []):
        document.add_paragraph(item, style="List Bullet")

    document.save(output_path)


def build_pdf(package: dict, output_path: Path) -> None:
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ArticleTitle",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=20,
        leading=24,
        textColor=colors.HexColor("#16324F"),
        spaceAfter=12,
    )
    heading_style = ParagraphStyle(
        "ArticleHeading",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=14,
        leading=18,
        textColor=colors.HexColor("#135D66"),
        spaceBefore=10,
        spaceAfter=6,
    )
    body_style = ParagraphStyle(
        "ArticleBody",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=10.5,
        leading=16,
        textColor=colors.HexColor("#334155"),
        spaceAfter=8,
    )

    doc = SimpleDocTemplate(str(output_path), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=18 * mm, bottomMargin=18 * mm)
    story = [Paragraph(package.get("title", "公众号文章"), title_style), Paragraph(package.get("summary", ""), body_style), Spacer(1, 4 * mm)]

    for section in package.get("sections", []):
        story.append(Paragraph(section.get("heading", ""), heading_style))
        for paragraph in section.get("paragraphs", []):
            story.append(Paragraph(paragraph, body_style))

    story.append(Paragraph("发布前检查", heading_style))
    for item in package.get("next_steps", []):
        story.append(Paragraph(f"- {item}", body_style))

    doc.build(story)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, help="Path to popular-article-package.json")
    parser.add_argument("--output-dir", required=True, help="Directory for exported files")
    args = parser.parse_args()

    package = json.loads(Path(args.input).read_text(encoding="utf-8"))
    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    docx_path = output_dir / "popular-article.docx"
    pdf_path = output_dir / "popular-article.pdf"
    build_docx(package, docx_path)
    build_pdf(package, pdf_path)

    print(json.dumps({"docx": str(docx_path), "pdf": str(pdf_path)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
