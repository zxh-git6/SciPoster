import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import PptxGenJS from "pptxgenjs";
import type { JobResult, JobType, PaperInput } from "../types.js";

export const artifactRoot = path.resolve("D:/SciPoster/backend/generated");

function sanitizeName(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase();
}

async function ensureDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true });
}

function svgCard(title: string, lines: string[], theme: { bg: string; accent: string; text: string }): string {
  const safeTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const textLines = lines
    .slice(0, 8)
    .map(
      (line, index) =>
        `<text x="64" y="${170 + index * 60}" font-size="28" fill="${theme.text}" font-family="Segoe UI, Arial">${line
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</text>`,
    )
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="1080" height="1440" viewBox="0 0 1080 1440" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.bg}" />
      <stop offset="100%" stop-color="${theme.accent}" />
    </linearGradient>
  </defs>
  <rect width="1080" height="1440" fill="url(#bg)" rx="40" />
  <circle cx="920" cy="160" r="120" fill="rgba(255,255,255,0.08)" />
  <circle cx="160" cy="1240" r="180" fill="rgba(255,255,255,0.06)" />
  <text x="64" y="110" font-size="52" font-weight="700" fill="${theme.text}" font-family="Segoe UI, Arial">${safeTitle}</text>
  ${textLines}
</svg>`;
}

function extractDeliverableContent(result: JobResult, name: string): string {
  return result.deliverables.find((item) => item.name === name)?.content ?? "";
}

function markdownSection(content: string, heading: string): string[] {
  const lines = content.split(/\r?\n/);
  const target = `## ${heading}`.trim();
  const start = lines.findIndex((line) => line.trim() === target);
  if (start === -1) return [];
  const output: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line.startsWith("## ")) break;
    if (!line) continue;
    output.push(line.replace(/^- /, "").trim());
  }
  return output;
}

function fitText(lines: string[], fallback: string, limit = 5): string[] {
  const picked = (lines.length ? lines : [fallback])
    .map((line) => line.replace(/\*\*/g, "").trim())
    .filter(Boolean)
    .slice(0, limit);
  return picked.length ? picked : [fallback];
}

function addPosterPanel(
  slide: any,
  title: string,
  lines: string[],
  box: { x: number; y: number; w: number; h: number },
): void {
  slide.addShape("roundRect", {
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    rectRadius: 0.06,
    fill: { color: "F8FBFE" },
    line: { color: "D6E1EC", pt: 1 },
    shadow: { type: "outer", color: "CBD5E1", blur: 1, angle: 45, distance: 1, opacity: 0.12 },
  });
  slide.addText(title, {
    x: box.x + 0.18,
    y: box.y + 0.08,
    w: box.w - 0.36,
    h: 0.28,
    fontSize: 17,
    bold: true,
    color: "214E73",
    margin: 0,
  });
  slide.addText(
    lines.map((line) => ({ text: line, options: { bullet: { indent: 12 } } })),
    {
      x: box.x + 0.2,
      y: box.y + 0.42,
      w: box.w - 0.38,
      h: box.h - 0.5,
      fontSize: 11,
      color: "243B53",
      breakLine: true,
      margin: 0.04,
      valign: "top",
    },
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function posterSectionLines(result: JobResult) {
  const posterCopy = extractDeliverableContent(result, "poster-copy.md");
  const visualPlan = extractDeliverableContent(result, "visual-plan.md");
  return {
    background: fitText(markdownSection(posterCopy, "研究背景"), result.summary, 5),
    methods: fitText(
      markdownSection(posterCopy, "方法设计"),
      "Build a clear methodological pipeline around the paper's core research problem and validation design.",
      5,
    ),
    results: fitText(
      markdownSection(posterCopy, "关键结果"),
      "Summarize the main quantitative and qualitative findings shown in the study.",
      5,
    ),
    conclusion: fitText(
      markdownSection(posterCopy, "结论"),
      "Highlight the paper's main takeaway and its academic or practical contribution.",
      4,
    ),
    highlights: fitText(markdownSection(posterCopy, "亮点提炼"), result.outline[0] ?? result.summary, 5),
    charts: fitText(
      markdownSection(visualPlan, "推荐图表"),
      "Add one or two comparison charts to show improvements on key metrics.",
      4,
    ),
    figures: fitText(
      markdownSection(visualPlan, "推荐配图"),
      "Place the core result figure, structure diagram, or workflow illustration here.",
      4,
    ),
  };
}

function toDataUrl(image: NonNullable<PaperInput["extractedImages"]>[number]): string {
  return `data:${image.contentType};base64,${image.dataBase64}`;
}

function imageExtensionFromContentType(contentType: string): string {
  if (contentType === "image/png") return "png";
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/gif") return "gif";
  if (contentType === "image/webp") return "webp";
  if (contentType === "image/svg+xml") return "svg";
  return "bin";
}

async function persistPaperImages(paper: PaperInput, outputDir: string): Promise<string[]> {
  const images = Array.isArray(paper.extractedImages) ? paper.extractedImages : [];
  const savedPaths: string[] = [];
  for (let i = 0; i < images.length; i += 1) {
    const image = images[i];
    const buffer = Buffer.from(image.dataBase64, "base64");
    const ext = imageExtensionFromContentType(image.contentType);
    const fileName = `paper-figure-${i + 1}.${ext}`;
    const filePath = path.join(outputDir, fileName);
    await fs.writeFile(filePath, buffer);
    savedPaths.push(filePath);
  }
  return savedPaths;
}

function renderPosterPreviewHtml(result: JobResult, paper?: PaperInput): string {
  const { background, methods, results, conclusion, highlights, charts, figures } = posterSectionLines(result);
  const previewImages = Array.isArray(paper?.extractedImages) ? paper.extractedImages.slice(0, 3) : [];
  const imageStrip = previewImages.length
    ? `<div class="image-strip">${previewImages
        .map(
          (image, index) => `
            <figure class="poster-figure ${index === 0 ? "hero" : ""}">
              <img src="${toDataUrl(image)}" alt="${escapeHtml(image.name)}" />
            </figure>`,
        )
        .join("")}</div>`
    : `<div class="image-placeholder">此处将展示从论文文档中提取出的核心图表、流程图或结果图。</div>`;

  const panel = (title: string, lines: string[]) => `
    <section class="panel">
      <h2>${escapeHtml(title)}</h2>
      <ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>
    </section>
  `;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SciPoster Poster Preview</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #eef4fb;
      --surface: #ffffff;
      --line: #d6e1ec;
      --primary: #214e73;
      --accent: #2e5da8;
      --text: #243b53;
      --muted: #5b7083;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", Arial, sans-serif;
      background:
        radial-gradient(circle at top right, rgba(46,93,168,0.14), transparent 28%),
        linear-gradient(180deg, #f5f9fd 0%, var(--bg) 100%);
      color: var(--text);
    }
    .poster {
      width: min(1600px, calc(100vw - 40px));
      margin: 24px auto;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 20px 60px rgba(21, 59, 109, 0.12);
    }
    .topbar {
      background: linear-gradient(135deg, #214e73, #2e5da8);
      color: #fff;
      padding: 14px 26px;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .hero {
      padding: 28px 30px 24px;
      border-bottom: 1px solid var(--line);
    }
    .poster-meta {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 24px;
      margin-bottom: 18px;
    }
    .poster-kicker {
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: #2e5da8;
      margin-bottom: 10px;
    }
    .hero h1 {
      margin: 0 0 14px;
      font-size: clamp(26px, 2.6vw, 40px);
      line-height: 1.2;
      color: var(--primary);
    }
    .hero p {
      margin: 0;
      color: var(--muted);
      font-size: 15px;
      line-height: 1.7;
    }
    .poster-badges {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .poster-badge {
      padding: 10px 14px;
      border-radius: 999px;
      background: linear-gradient(135deg, rgba(33,78,115,0.08), rgba(46,93,168,0.14));
      color: var(--primary);
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
    }
    .image-strip {
      display: grid;
      grid-template-columns: 1.5fr 1fr 1fr;
      gap: 14px;
      margin-top: 22px;
    }
    .poster-figure {
      margin: 0;
      min-height: 180px;
      background: linear-gradient(180deg, #ffffff 0%, #f8fbfe 100%);
      border: 1px solid var(--line);
      border-radius: 18px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .poster-figure img {
      width: 100%;
      height: 100%;
      max-height: 280px;
      object-fit: cover;
      display: block;
    }
    .poster-figure.hero img {
      max-height: 320px;
    }
    .image-placeholder {
      margin-top: 22px;
      border: 1px dashed #b7c7da;
      border-radius: 18px;
      padding: 28px 24px;
      background: linear-gradient(180deg, rgba(255,255,255,0.85), rgba(248,251,254,0.96));
      color: var(--muted);
      font-size: 15px;
      line-height: 1.8;
      text-align: center;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 18px;
      padding: 22px;
    }
    .panel {
      background: linear-gradient(180deg, #ffffff 0%, #f8fbfe 100%);
      border: 1px solid var(--line);
      border-radius: 18px;
      padding: 18px 18px 16px;
      min-height: 220px;
    }
    .panel h2 {
      margin: 0 0 12px;
      font-size: 18px;
      color: var(--primary);
    }
    .panel ul {
      margin: 0;
      padding-left: 18px;
      line-height: 1.7;
      color: var(--text);
    }
    .panel li + li { margin-top: 6px; }
    .panel.wide { grid-column: span 2; }
    .panel.preview {
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      text-align: center;
      background:
        radial-gradient(circle at top, rgba(46,93,168,0.08), transparent 55%),
        linear-gradient(180deg, #ffffff 0%, #f8fbfe 100%);
    }
    .preview-box {
      width: 100%;
      border: 1px dashed #b7c7da;
      border-radius: 16px;
      padding: 20px;
      color: var(--muted);
      font-size: 14px;
      line-height: 1.7;
      background: rgba(255,255,255,0.8);
    }
    .footer {
      padding: 12px 24px 18px;
      background: #214e73;
      color: rgba(255,255,255,0.92);
      font-size: 12px;
    }
    @media (max-width: 1100px) {
      .poster-meta { flex-direction: column; }
      .poster-badges { justify-content: flex-start; }
      .image-strip { grid-template-columns: 1fr 1fr; }
      .grid { grid-template-columns: 1fr 1fr; }
      .panel.wide { grid-column: span 2; }
    }
    @media (max-width: 760px) {
      .poster { width: calc(100vw - 16px); margin: 8px auto; border-radius: 16px; }
      .hero { padding: 22px 18px 16px; }
      .image-strip { grid-template-columns: 1fr; }
      .grid { grid-template-columns: 1fr; padding: 14px; }
      .panel.wide { grid-column: span 1; }
    }
  </style>
</head>
<body>
  <main class="poster">
    <div class="topbar">SciPoster Academic Poster Preview</div>
    <header class="hero">
      <div class="poster-meta">
        <div>
          <div class="poster-kicker">Academic Poster</div>
          <h1>${escapeHtml(result.summary)}</h1>
          <p>正式学术海报预览版本，建议在最终导出前补充作者、单位、参考文献与致谢信息。</p>
        </div>
        <div class="poster-badges">
          <div class="poster-badge">单页海报结构</div>
          <div class="poster-badge">支持图片提取</div>
          <div class="poster-badge">可导出 PPTX</div>
        </div>
      </div>
      ${imageStrip}
    </header>
    <section class="grid">
      ${panel("Background", background)}
      ${panel("Results", results)}
      ${panel("Conclusion", conclusion)}
      ${panel("Method", methods)}
      ${panel("Highlights", highlights)}
      ${panel("Figures", figures)}
      <section class="panel wide">
        <h2>Charts</h2>
        <ul>${charts.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>
      </section>
      <section class="panel preview">
        <h2>Poster Composition</h2>
        <div class="preview-box">标题区保留正式学术论文标题风格，中部展示核心图表，正文区域按照背景、方法、结果、结论展开，符合单页学术海报阅读路径。</div>
      </section>
    </section>
    <footer class="footer">Generated by SciPoster web local export logic</footer>
  </main>
</body>
</html>`;
}

function renderPosterPptx(pptx: any, result: JobResult): void {
  const { background, methods, results, conclusion, highlights, charts, figures } = posterSectionLines(result);
  pptx.defineLayout({ name: "ACADEMIC_POSTER", width: 16, height: 9 });
  pptx.layout = "ACADEMIC_POSTER";

  const slide = pptx.addSlide();
  slide.background = { color: "FFFFFF" };

  slide.addShape("rect", {
    x: 0,
    y: 0,
    w: 16,
    h: 0.62,
    fill: { color: "2E5DA8" },
    line: { color: "2E5DA8", pt: 0 },
  });

  slide.addText("SciPoster Academic Poster", {
    x: 0.38,
    y: 0.12,
    w: 4,
    h: 0.2,
    fontSize: 10,
    color: "D9E7FF",
    bold: true,
  });

  slide.addText(result.summary, {
    x: 0.5,
    y: 0.84,
    w: 14.8,
    h: 0.7,
    fontSize: 22,
    bold: true,
    color: "153B6D",
    margin: 0,
    fit: "shrink",
  });

  slide.addText("Academic poster preview for local web rendering", {
    x: 0.52,
    y: 1.48,
    w: 6.2,
    h: 0.18,
    fontSize: 8.5,
    color: "64748B",
    margin: 0,
  });

  slide.addShape("line", {
    x: 0.5,
    y: 1.72,
    w: 15,
    h: 0,
    line: { color: "C8D7E6", pt: 1.2 },
  });

  addPosterPanel(slide, "Background", background, { x: 0.55, y: 4.15, w: 4.65, h: 1.65 });
  addPosterPanel(slide, "Results", results, { x: 5.45, y: 4.15, w: 4.65, h: 1.65 });
  addPosterPanel(slide, "Conclusion", conclusion, { x: 10.35, y: 4.15, w: 4.95, h: 1.65 });
  addPosterPanel(slide, "Method", methods, { x: 0.55, y: 6.02, w: 4.65, h: 1.56 });
  addPosterPanel(slide, "Highlights", highlights, { x: 5.45, y: 6.02, w: 4.65, h: 1.56 });
  addPosterPanel(slide, "Figures", figures, { x: 10.35, y: 6.02, w: 4.95, h: 1.56 });

  slide.addShape("roundRect", {
    x: 0.55,
    y: 1.98,
    w: 9.55,
    h: 1.92,
    rectRadius: 0.06,
    fill: { color: "F8FBFE" },
    line: { color: "D6E1EC", pt: 1 },
  });
  slide.addText("Core Visual Area", {
    x: 0.78,
    y: 2.14,
    w: 2.4,
    h: 0.24,
    fontSize: 15,
    bold: true,
    color: "214E73",
  });
  slide.addText("Use extracted paper figures, workflow diagrams, or key result charts here.", {
    x: 0.8,
    y: 2.46,
    w: 3.6,
    h: 0.34,
    fontSize: 10,
    color: "5B7083",
  });

  slide.addShape("roundRect", {
    x: 10.35,
    y: 1.98,
    w: 4.95,
    h: 1.92,
    rectRadius: 0.06,
    fill: { color: "F8FBFE" },
    line: { color: "D6E1EC", pt: 1 },
  });
  slide.addText("Charts / Notes", {
    x: 10.62,
    y: 2.14,
    w: 2.8,
    h: 0.2,
    fontSize: 15,
    bold: true,
    color: "214E73",
  });
  slide.addText(
    charts.map((line) => ({ text: line, options: { bullet: { indent: 10 } } })).concat(
      fitText(result.nextSteps, "Add authors, affiliation, and formal references before final submission.", 2).map(
      (line) => ({ text: line, options: { bullet: { indent: 10 } } }),
      ),
    ),
    {
      x: 10.58,
      y: 2.5,
      w: 4.08,
      h: 1.08,
      fontSize: 10,
      color: "243B53",
      breakLine: true,
      margin: 0.04,
    },
  );

  slide.addShape("rect", {
    x: 0.45,
    y: 8.45,
    w: 15.1,
    h: 0.22,
    fill: { color: "2E5DA8" },
    line: { color: "2E5DA8", pt: 0 },
  });
  slide.addText("Generated by SciPoster web local export logic", {
    x: 0.68,
    y: 8.47,
    w: 4.8,
    h: 0.1,
    fontSize: 7,
    color: "FFFFFF",
    margin: 0,
  });
}

async function renderPptx(jobType: JobType, result: JobResult): Promise<string | undefined> {
  if (jobType !== "poster" && jobType !== "slides") {
    return undefined;
  }

  const PptxCtor = ((PptxGenJS as unknown as { default?: unknown }).default ?? PptxGenJS) as { new (): any };
  const pptx = new PptxCtor();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "SciPoster";
  pptx.company = "SciPoster";
  pptx.subject = result.summary;
  pptx.title = `${jobType}-${Date.now()}`;
  pptx.lang = "zh-CN";
  pptx.theme = {
    headFontFace: "Aptos",
    bodyFontFace: "Aptos",
    lang: "zh-CN",
  };

  if (jobType === "poster") {
    renderPosterPptx(pptx, result);
    const dirName = sanitizeName(`${jobType}-${Date.now()}`);
    const outputDir = path.join(artifactRoot, jobType, dirName);
    await ensureDir(outputDir);
    const filePath = path.join(outputDir, `${jobType}.pptx`);
    await pptx.writeFile({ fileName: filePath });
    return filePath;
  }

  const titleSlide = pptx.addSlide();
  titleSlide.background = { color: "0E2238" };
  titleSlide.addText(result.jobType === "poster" ? "Academic Poster Package" : "Slides Package", {
    x: 0.5,
    y: 0.4,
    w: 8.5,
    h: 0.6,
    fontSize: 24,
    color: "FFFFFF",
    bold: true,
  });
  titleSlide.addText(result.summary, {
    x: 0.5,
    y: 1.2,
    w: 11.8,
    h: 1.4,
    fontSize: 16,
    color: "D9E7F5",
    valign: "mid",
  });

  const outlineSlide = pptx.addSlide();
  outlineSlide.background = { color: "F7FAFC" };
  outlineSlide.addText("Outline", {
    x: 0.5,
    y: 0.4,
    w: 4,
    h: 0.5,
    fontSize: 22,
    color: "16324F",
    bold: true,
  });
  outlineSlide.addText(
    result.outline.map((item) => ({ text: item, options: { bullet: { indent: 14 } } })),
    {
      x: 0.8,
      y: 1.2,
      w: 11.2,
      h: 4.5,
      fontSize: 18,
      color: "20354A",
      breakLine: true,
    },
  );

  const deliverablesSlide = pptx.addSlide();
  deliverablesSlide.background = { color: "FFFFFF" };
  deliverablesSlide.addText("Deliverables", {
    x: 0.5,
    y: 0.4,
    w: 4,
    h: 0.5,
    fontSize: 22,
    color: "16324F",
    bold: true,
  });

  let y = 1.1;
  for (const deliverable of result.deliverables.slice(0, 5)) {
    deliverablesSlide.addShape("roundRect", {
      x: 0.6,
      y,
      w: 11.5,
      h: 0.85,
      fill: { color: "EAF1F8" },
      line: { color: "D1DEEB" },
      radius: 0.08,
    });
    deliverablesSlide.addText(`${deliverable.name} (${deliverable.format})`, {
      x: 0.8,
      y: y + 0.18,
      w: 10.8,
      h: 0.3,
      fontSize: 16,
      bold: true,
      color: "17324D",
    });
    y += 1;
  }

  const dirName = sanitizeName(`${jobType}-${Date.now()}`);
  const outputDir = path.join(artifactRoot, jobType, dirName);
  await ensureDir(outputDir);
  const filePath = path.join(outputDir, `${jobType}.pptx`);
  await pptx.writeFile({ fileName: filePath });
  return filePath;
}

async function renderPosterPreview(
  result: JobResult,
  paper: PaperInput,
): Promise<Array<{ path: string; format: string; content?: string }>> {
  if (result.jobType !== "poster") {
    return [];
  }

  const dirName = sanitizeName(`${result.jobType}-preview-${Date.now()}`);
  const outputDir = path.join(artifactRoot, result.jobType, dirName);
  await ensureDir(outputDir);

  const savedImagePaths = await persistPaperImages(paper, outputDir);
  const htmlPath = path.join(outputDir, "poster-preview.html");
  const html = renderPosterPreviewHtml(result, paper);
  await fs.writeFile(htmlPath, html, "utf8");
  const files: Array<{ path: string; format: string; content?: string }> = [{ path: htmlPath, format: "html", content: html }];
  for (const imagePath of savedImagePaths) {
    files.push({
      path: imagePath,
      format: path.extname(imagePath).replace(/^\./, "").toLowerCase(),
    });
  }
  return files;
}

async function renderSocialSvg(jobType: JobType, result: JobResult): Promise<string | undefined> {
  if (jobType !== "popular_article" && jobType !== "xiaohongshu") {
    return undefined;
  }

  const theme =
    jobType === "popular_article"
      ? { bg: "#0F2B46", accent: "#1C7C8C", text: "#F8FBFF" }
      : { bg: "#13233B", accent: "#F06C4E", text: "#FFF8F3" };

  const lines = result.outline.length ? result.outline : [result.summary];
  const content = svgCard(jobType === "popular_article" ? "WeChat Article Cover" : "Xiaohongshu Cover", lines, theme);

  const dirName = sanitizeName(`${jobType}-${Date.now()}`);
  const outputDir = path.join(artifactRoot, jobType, dirName);
  await ensureDir(outputDir);
  const filePath = path.join(outputDir, `${jobType}-cover.svg`);
  await fs.writeFile(filePath, content, "utf8");
  return filePath;
}

async function runCommand(command: string, args: string[], cwd: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout.trim());
        return;
      }
      reject(new Error(`Command failed (${code}): ${stderr || stdout}`));
    });
  });
}

function bundledPythonCommand(): string {
  return process.platform === "win32"
    ? "C:/Users/36952/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe"
    : "python3";
}

async function renderXiaohongshuPackage(result: JobResult): Promise<Array<{ path: string; format: string }>> {
  if (result.jobType !== "xiaohongshu") {
    return [];
  }

  const dirName = sanitizeName(`${result.jobType}-${Date.now()}`);
  const outputDir = path.join(artifactRoot, result.jobType, dirName);
  await ensureDir(outputDir);

  const inputPath = path.join(outputDir, "xiaohongshu-result.json");
  await fs.writeFile(inputPath, JSON.stringify(result, null, 2), "utf8");

  const scriptPath = path.resolve("scripts/render_xiaohongshu_package.py");
  const raw = await runCommand(
    bundledPythonCommand(),
    [scriptPath, "--input", inputPath, "--output-dir", outputDir],
    path.resolve("backend"),
  );
  const rendered = JSON.parse(raw) as Record<string, unknown>;
  const files: Array<{ path: string; format: string }> = [];
  const addFile = (filePath: unknown, format: string) => {
    if (typeof filePath === "string" && filePath.trim()) {
      files.push({ path: filePath, format });
    }
  };

  addFile(rendered.html, "html");
  addFile(rendered.docx, "docx");
  addFile(rendered.pdf, "pdf");
  addFile(rendered.json, "json");

  if (Array.isArray(rendered.cards)) {
    for (const cardPath of rendered.cards) {
      addFile(cardPath, "png");
    }
  }

  return files;
}

async function renderPopularArticlePackage(
  result: JobResult,
  paper: PaperInput,
): Promise<Array<{ path: string; format: string }>> {
  if (result.jobType !== "popular_article") {
    return [];
  }

  const dirName = sanitizeName(`${result.jobType}-${Date.now()}`);
  const outputDir = path.join(artifactRoot, result.jobType, dirName);
  await ensureDir(outputDir);

  const inputPath = path.join(outputDir, "popular-article-result.json");
  await fs.writeFile(inputPath, JSON.stringify({ result, paper }, null, 2), "utf8");

  const scriptPath = path.resolve("scripts/render_popular_article_package.py");
  const raw = await runCommand(
    bundledPythonCommand(),
    [scriptPath, "--input", inputPath, "--output-dir", outputDir],
    path.resolve("backend"),
  );
  const rendered = JSON.parse(raw) as Record<string, unknown>;
  const files: Array<{ path: string; format: string }> = [];
  const addFile = (filePath: unknown, format: string) => {
    if (typeof filePath === "string" && filePath.trim()) {
      files.push({ path: filePath, format });
    }
  };

  addFile(rendered.html, "html");
  addFile(rendered.json, "json");
  addFile(rendered.markdown, "markdown");
  addFile(rendered.docx, "docx");
  addFile(rendered.pdf, "pdf");
  addFile(rendered.asset_dir, "dir");
  addFile(rendered.cover_png, "png");

  return files;
}

function mergeDeliverables(
  base: JobResult["deliverables"],
  additions: Array<{ path: string; format: string; content?: string }>,
): JobResult["deliverables"] {
  const merged = [...base];
  const existingKeys = new Set(base.map((item) => item.name.toLowerCase()));
  for (const file of additions) {
    const name = path.basename(file.path);
    if (existingKeys.has(name.toLowerCase())) {
      continue;
    }
    merged.push({
      name,
      format: file.format,
      content: file.content ?? `Generated file: ${file.path}`,
      path: file.path,
    });
    existingKeys.add(name.toLowerCase());
  }
  return merged;
}

function hasDeliverable(base: JobResult["deliverables"], matcher: (item: JobResult["deliverables"][number]) => boolean): boolean {
  return base.some((item) => matcher(item));
}

export async function attachRenderedArtifacts(result: JobResult, paper: PaperInput): Promise<JobResult> {
  if (result.provider === "fastclaw") {
    let deliverables = [...result.deliverables];

    if (result.jobType === "popular_article") {
      const hasFastClawCover = hasDeliverable(deliverables, (item) => {
        const name = item.name.toLowerCase();
        return item.format === "png" && /cover|head/i.test(name);
      });
      const hasFastClawDocx = hasDeliverable(deliverables, (item) => item.format === "docx");
      if (!hasFastClawCover || !hasFastClawDocx) {
        const supplemental = await renderPopularArticlePackage(result, paper);
        deliverables = mergeDeliverables(deliverables, supplemental);
      }
    }

    if (result.jobType === "xiaohongshu") {
      const hasFastClawCards = hasDeliverable(deliverables, (item) => {
        const name = item.name.toLowerCase();
        return item.format === "png" && (/^xiaohongshu-images\/card\d+\.png$/i.test(name) || /^card\d+\.png$/i.test(name));
      });
      const hasFastClawDocx = hasDeliverable(deliverables, (item) => {
        const name = item.name.toLowerCase();
        return item.format === "docx" && (name.includes("xiaohongshu-package") || name.includes("xiaohongshu-total-guide"));
      });
      if (!hasFastClawCards || !hasFastClawDocx) {
        const supplemental = await renderXiaohongshuPackage(result);
        deliverables = mergeDeliverables(deliverables, supplemental);
      }
    }

    return {
      ...result,
      deliverables,
    };
  }

  const deliverables = [...result.deliverables];

  const pptxPath = await renderPptx(result.jobType, result);
  if (pptxPath) {
    deliverables.push({
      name: path.basename(pptxPath),
      format: "pptx",
      content: `Generated file: ${pptxPath}`,
      path: pptxPath,
    });
  }

  const posterPreviewFiles = await renderPosterPreview(result, paper);
  for (const file of posterPreviewFiles) {
    deliverables.push({
      name: path.basename(file.path),
      format: file.format,
      content: file.content ?? `Generated file: ${file.path}`,
      path: file.path,
    });
  }

  const socialVisualPath = await renderSocialSvg(result.jobType, result);
  if (socialVisualPath) {
    deliverables.push({
      name: path.basename(socialVisualPath),
      format: "svg",
      content: await fs.readFile(socialVisualPath, "utf8"),
      path: socialVisualPath,
    });
  }

  const popularArticleFiles = await renderPopularArticlePackage(result, paper);
  for (const file of popularArticleFiles) {
    deliverables.push({
      name: path.basename(file.path),
      format: file.format,
      content: `Generated file: ${file.path}`,
      path: file.path,
    });
  }

  const xiaohongshuFiles = await renderXiaohongshuPackage(result);
  for (const file of xiaohongshuFiles) {
    deliverables.push({
      name: path.basename(file.path),
      format: file.format,
      content: `Generated file: ${file.path}`,
      path: file.path,
    });
  }

  return {
    ...result,
    deliverables,
  };
}
