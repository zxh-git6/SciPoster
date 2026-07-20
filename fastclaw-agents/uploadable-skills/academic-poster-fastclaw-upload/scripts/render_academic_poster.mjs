#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

async function resolveArtifactToolUrl() {
  const userProfile = process.env.USERPROFILE || process.env.HOME || "";
  const baseDir = path.join(userProfile, ".codex", "plugins", "cache", "openai-primary-runtime", "presentations");
  const candidates = [];

  try {
    const versions = await fs.readdir(baseDir, { withFileTypes: true });
    for (const entry of versions) {
      if (!entry.isDirectory()) continue;
      candidates.push(
        path.join(
          baseDir,
          entry.name,
          "skills",
          "presentations",
          "container_tools",
          "artifact_tool_utils.mjs",
        ),
      );
    }
  } catch {}

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return pathToFileURL(candidate).href;
    } catch {}
  }
  throw new Error("Unable to locate artifact_tool_utils.mjs in the local Codex cache.");
}

async function loadArtifactTool() {
  const moduleUrl = await resolveArtifactToolUrl();
  return import(moduleUrl);
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key.startsWith("--")) throw new Error(`Unexpected arg: ${key}`);
    if (!value || value.startsWith("--")) {
      args[key.slice(2)] = true;
      continue;
    }
    args[key.slice(2)] = value;
    index += 1;
  }
  return args;
}

function must(args, key) {
  if (!args[key]) throw new Error(`Missing --${key}`);
  return args[key];
}

function rgba(hex, alpha = "FF") {
  const value = String(hex || "#000000").replace("#", "");
  return `#${value}${alpha}`.toUpperCase();
}

function safeList(value, fallback = []) {
  return Array.isArray(value) ? value : fallback;
}

function bullets(lines) {
  return safeList(lines)
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join("\n");
}

function normalizeTemplateId(raw) {
  const value = String(raw || "").trim().toLowerCase();
  const aliases = {
    "conference-classic": "neurips-four-column",
    "data-focus": "icml-spotlight",
    "visual-showcase": "colorful-four-column",
    "compact-journal": "reference-portrait",
  };
  return aliases[value] || value || "neurips-four-column";
}

function wrapTitle(text, maxChars = 54, maxLines = 3) {
  const source = String(text || "").trim();
  if (!source) return [""];
  const words = source.split(/\s+/);
  if (words.length <= 1) {
    const lines = [];
    for (let i = 0; i < source.length && lines.length < maxLines; i += maxChars) {
      lines.push(source.slice(i, i + maxChars));
    }
    return lines;
  }
  const lines = [];
  let current = [];
  for (const word of words) {
    const trial = [...current, word].join(" ");
    if (current.length && trial.length > maxChars) {
      lines.push(current.join(" "));
      current = [word];
      if (lines.length >= maxLines - 1) break;
    } else {
      current.push(word);
    }
  }
  if (current.length && lines.length < maxLines) lines.push(current.join(" "));
  return lines.slice(0, maxLines);
}

function wrapLines(text, maxChars = 88, maxLines = 3) {
  const source = String(text || "").trim();
  if (!source) return [];
  const words = source.split(/\s+/);
  if (words.length <= 1) {
    const lines = [];
    for (let i = 0; i < source.length && lines.length < maxLines; i += maxChars) {
      lines.push(source.slice(i, i + maxChars));
    }
    return lines;
  }
  const lines = [];
  let current = [];
  for (const word of words) {
    const trial = [...current, word].join(" ");
    if (current.length && trial.length > maxChars) {
      lines.push(current.join(" "));
      current = [word];
      if (lines.length >= maxLines - 1) break;
    } else {
      current.push(word);
    }
  }
  if (current.length && lines.length < maxLines) lines.push(current.join(" "));
  return lines.slice(0, maxLines);
}

async function addFigureOrPlaceholder(ctx, slide, figure, frame, theme, options = {}) {
  const fill = options.fill || "#FFFFFF";
  const border = options.border || rgba(theme.accent_color || "#1E5AA8", "2B");
  const padding = options.padding ?? 10;
  const fit = options.fit || "contain";

  ctx.addShape(slide, {
    left: frame.left,
    top: frame.top,
    width: frame.width,
    height: frame.height,
    fill,
    line: { style: "solid", fill: border, width: options.borderWidth || 1.2 },
    name: `${figure?.id || "figure"}-frame`,
  });

  if (figure?.path) {
    try {
      await ctx.readImageBlob(figure.path);
      await ctx.addImage(slide, {
        path: figure.path,
        left: frame.left + padding,
        top: frame.top + padding,
        width: Math.max(10, frame.width - padding * 2),
        height: Math.max(10, frame.height - padding * 2),
        fit,
        name: figure.id || "figure",
        alt: figure.caption || figure.title || "research figure",
      });
      return;
    } catch {}
  }

  ctx.addText(slide, {
    text: figure?.caption || "Upload a research figure to replace this placeholder.",
    left: frame.left + 24,
    top: frame.top + 18,
    width: frame.width - 48,
    height: frame.height - 36,
    fontSize: options.placeholderSize || 15,
    color: theme.muted_color || "#5B6B7F",
    valign: "middle",
    align: "center",
    typeface: theme.body_font || "Aptos",
    name: `${figure?.id || "placeholder"}-text`,
  });
}

function makeHelpers(ctx, slide, theme) {
  const accent = theme.accent_color || "#1E5AA8";
  const headline = theme.headline_color || "#163A63";
  const muted = theme.muted_color || "#5B6B7F";
  const panelBg = theme.panel_bg || "#FFFFFF";
  const titleFont = theme.title_font || "Aptos Display";
  const bodyFont = theme.body_font || "Aptos";

  return {
    accent,
    headline,
    muted,
    panelBg,
    titleFont,
    bodyFont,
    box(left, top, width, height, fill, lineFill, widthPx = 1.1) {
      ctx.addShape(slide, {
        left,
        top,
        width,
        height,
        fill,
        line: { style: "solid", fill: lineFill, width: widthPx },
      });
    },
    text(text, left, top, width, height, fontSize, color, extra = {}) {
      ctx.addText(slide, {
        text,
        left,
        top,
        width,
        height,
        fontSize,
        color,
        typeface: extra.typeface || bodyFont,
        bold: extra.bold || false,
        align: extra.align || "left",
        valign: extra.valign || "top",
        name: extra.name,
      });
    },
    panel({ name, left, top, width, height, title, items, titleSize = 20, bodySize = 14, itemLimit = 3, fill, lineFill, titleColor, bodyColor, titlePad = 18, bodyTop = 54 }) {
      this.box(left, top, width, height, fill || panelBg, lineFill || rgba(accent, "30"));
      this.text(title, left + titlePad, top + 14, width - titlePad * 2, 28, titleSize, titleColor || accent, {
        bold: true,
        name: `${name}-title`,
      });
      this.text(bullets(safeList(items).slice(0, itemLimit)), left + 18, top + bodyTop, width - 36, height - bodyTop - 16, bodySize, bodyColor || headline, {
        name: `${name}-body`,
      });
    },
    caption(text, left, top, width) {
      this.text(text, left, top, width, 20, 11.5, muted, { align: "center", name: `caption-${left}-${top}` });
    },
  };
}

function buildDoc(spec) {
  const theme = spec.theme || {};
  const paper = spec.paper || {};
  const hero = spec.hero || {};
  const sections = safeList(spec.sections);
  const figures = safeList(spec.figures);
  const footer = spec.footer || {};
  const missing = safeList(spec.missing_information);
  const templateId = normalizeTemplateId(theme.template_id);

  return {
    theme: { ...theme, template_id: templateId },
    paper,
    hero,
    sections,
    figures,
    footer,
    missing,
    sec0: sections[0] || { title: "Background", content: [] },
    sec1: sections[1] || { title: "Method", content: [] },
    sec2: sections[2] || { title: "Results", content: [] },
    sec3: sections[3] || { title: "Conclusion", content: [] },
    titleLines: wrapTitle(paper.title || hero.headline || "Academic Poster", templateId === "reference-portrait" ? 28 : 52, templateId === "reference-portrait" ? 4 : 3),
    authorLines: wrapLines(safeList(paper.authors).join(", ") || "Authors TBD", templateId === "reference-portrait" ? 42 : 96, templateId === "reference-portrait" ? 4 : 2),
    affiliationLines: wrapLines(paper.affiliation || "Affiliation TBD", templateId === "reference-portrait" ? 42 : 88, templateId === "reference-portrait" ? 4 : 2),
  };
}

function addFigureCaptions(h, frames, figures) {
  for (let index = 0; index < frames.length; index += 1) {
    const fig = figures[index];
    const frame = frames[index];
    h.caption(fig?.caption || fig?.title || `Figure ${index + 1}`, frame.left, frame.top + frame.height + 4, frame.width);
  }
}

async function renderNeuripsFourColumn(ctx, slide, doc) {
  const h = makeHelpers(ctx, slide, doc.theme);
  slide.background.fill = doc.theme.background || "#F7FAFC";

  h.box(0, 0, 1920, 74, h.accent, h.accent, 0);
  h.text(doc.titleLines.join("\n"), 72, 92, 1370, 104, 28, h.headline, { bold: true, typeface: h.titleFont, name: "poster-title" });
  h.text(doc.authorLines.join("\n"), 74, 190, 1120, 34, 16, h.muted, { name: "authors" });
  h.text(doc.affiliationLines.join("\n"), 74, 220, 1120, 34, 14, h.muted, { name: "affiliation" });

  h.box(72, 266, 1176, 104, rgba(h.accent, "10"), rgba(h.accent, "00"), 0);
  h.box(1274, 266, 574, 104, "#FFFFFF", rgba(h.accent, "24"), 1.2);
  h.text(doc.hero.subheadline || "Poster summary", 98, 290, 1124, 54, 17, h.headline, { bold: true, name: "hero-summary" });
  h.text(`Key Highlights\n${bullets(safeList(doc.hero.key_findings).slice(0, 2))}`, 1300, 286, 522, 70, 14, h.headline, { bold: true, name: "hero-findings" });

  const colY = 394;
  const colW = 416;
  const gap = 24;
  const x1 = 72;
  const x2 = x1 + colW + gap;
  const x3 = x2 + colW + gap;
  const x4 = x3 + colW + gap;

  h.panel({ name: "background-panel", left: x1, top: colY, width: colW, height: 180, title: doc.sec0.title, items: doc.sec0.content, itemLimit: 3 });
  h.panel({ name: "method-panel", left: x1, top: 596, width: colW, height: 186, title: doc.sec1.title, items: doc.sec1.content, itemLimit: 3 });
  h.panel({ name: "results-panel", left: x4, top: colY, width: colW, height: 208, title: doc.sec2.title, items: doc.sec2.content, itemLimit: 4 });
  h.panel({ name: "conclusion-panel", left: x4, top: 628, width: colW, height: 154, title: doc.sec3.title, items: doc.sec3.content, itemLimit: 3 });
  h.panel({ name: "references-panel", left: x4, top: 806, width: colW, height: 122, title: "References", items: safeList(doc.footer.references).slice(0, 3), titleSize: 18, bodySize: 12, itemLimit: 3 });

  const frames = [
    { left: x2, top: colY, width: 408, height: 220 },
    { left: x3, top: colY, width: 408, height: 220 },
    { left: x2, top: 640, width: 840, height: 252 },
  ];
  for (let i = 0; i < frames.length; i += 1) {
    await addFigureOrPlaceholder(ctx, slide, doc.figures[i], frames[i], doc.theme, { fill: "#FFFFFF" });
  }
  addFigureCaptions(h, frames, doc.figures);

  h.text(`Template: ${doc.theme.template_id}  |  Style: ${doc.theme.style_id || "classic-blue"}`, 72, 944, 760, 22, 13, h.muted, { name: "template-tag" });
  h.text(doc.missing.length ? `Missing: ${doc.missing.join(", ")}` : "Missing: none", 1248, 946, 600, 22, 12, h.muted, { align: "right", name: "missing-info" });
  h.box(72, 994, 1776, 28, rgba(h.accent, "E8"), rgba(h.accent, "00"), 0);
  h.text("Generated by academic-poster skill. Editable in PowerPoint.", 90, 1001, 900, 18, 12, "#FFFFFF", { name: "footer-note" });
}

async function renderIcmlSpotlight(ctx, slide, doc) {
  const h = makeHelpers(ctx, slide, doc.theme);
  slide.background.fill = doc.theme.background || "#F4F8FD";

  h.box(0, 0, 1920, 88, rgba(h.accent, "E8"), rgba(h.accent, "00"), 0);
  h.box(1388, 0, 532, 88, rgba(h.accent, "C8"), rgba(h.accent, "00"), 0);
  h.text(doc.titleLines.join("\n"), 74, 96, 1298, 94, 30, h.headline, { bold: true, typeface: h.titleFont, name: "poster-title" });
  h.text(doc.authorLines.join("\n"), 76, 194, 900, 28, 16, h.muted, { name: "authors" });
  h.text(doc.affiliationLines.join("\n"), 980, 194, 392, 28, 14, h.muted, { align: "right", name: "affiliation" });

  h.box(74, 244, 1248, 126, "#FFFFFF", rgba(h.accent, "28"));
  h.box(1350, 244, 496, 126, rgba(h.accent, "12"), rgba(h.accent, "20"));
  h.text("Spotlight Summary", 100, 262, 240, 24, 18, h.accent, { bold: true, name: "spotlight-label" });
  h.text(doc.hero.subheadline || "Poster summary", 100, 288, 1194, 60, 18, h.headline, { bold: true, name: "hero-summary" });
  h.text(`Why It Matters\n${bullets(safeList(doc.hero.key_findings).slice(0, 2))}`, 1374, 264, 448, 78, 14, h.headline, { bold: true, name: "hero-findings" });

  h.panel({ name: "background-panel", left: 74, top: 396, width: 350, height: 234, title: doc.sec0.title, items: doc.sec0.content, itemLimit: 3 });
  h.panel({ name: "method-panel", left: 74, top: 654, width: 350, height: 220, title: doc.sec1.title, items: doc.sec1.content, itemLimit: 3 });
  h.panel({ name: "results-panel", left: 1350, top: 396, width: 496, height: 236, title: doc.sec2.title, items: doc.sec2.content, itemLimit: 4 });
  h.panel({ name: "conclusion-panel", left: 1350, top: 656, width: 496, height: 136, title: doc.sec3.title, items: doc.sec3.content, itemLimit: 2 });
  h.panel({ name: "references-panel", left: 1350, top: 814, width: 496, height: 112, title: "References", items: safeList(doc.footer.references).slice(0, 3), titleSize: 17, bodySize: 11.5, itemLimit: 3 });

  const frames = [
    { left: 452, top: 396, width: 420, height: 228 },
    { left: 896, top: 396, width: 420, height: 228 },
    { left: 452, top: 648, width: 864, height: 248 },
  ];
  for (let i = 0; i < frames.length; i += 1) {
    await addFigureOrPlaceholder(ctx, slide, doc.figures[i], frames[i], doc.theme, {
      fill: rgba(h.accent, "08"),
      border: rgba(h.accent, "38"),
      padding: 12,
    });
  }
  addFigureCaptions(h, frames, doc.figures);

  h.text(`Template: ${doc.theme.template_id}`, 74, 940, 240, 18, 12, h.muted, { name: "template-tag" });
  h.text(doc.missing.length ? `Missing: ${doc.missing.join(", ")}` : "Missing: none", 1410, 940, 436, 18, 12, h.muted, { align: "right", name: "missing-info" });
  h.box(74, 988, 1772, 30, rgba(h.accent, "D6"), rgba(h.accent, "00"), 0);
  h.text("ICML-style spotlight composition with a results-first center stage.", 92, 996, 980, 18, 12, "#FFFFFF", { name: "footer-note" });
}

async function renderColorfulFourColumn(ctx, slide, doc) {
  const h = makeHelpers(ctx, slide, doc.theme);
  slide.background.fill = "#F7F7FB";

  h.box(0, 0, 1920, 64, "#0F172A", "#0F172A", 0);
  h.text(doc.titleLines.join("\n"), 72, 84, 1220, 88, 28, "#12263F", { bold: true, typeface: h.titleFont, name: "poster-title" });
  h.text(doc.authorLines.join("\n"), 74, 176, 860, 30, 16, h.muted, { name: "authors" });
  h.text(doc.affiliationLines.join("\n"), 940, 176, 420, 30, 14, h.muted, { align: "right", name: "affiliation" });
  h.box(1388, 86, 460, 108, rgba(h.accent, "10"), rgba(h.accent, "20"));
  h.text(`Template: ${doc.theme.template_id}\n${doc.hero.subheadline || "Poster summary"}`, 1412, 108, 412, 72, 15, h.headline, { bold: true, name: "hero-summary" });

  const columns = [
    { left: 72, top: 228, width: 410, height: 708, color: "#ECFDF3", stroke: "#16A34A" },
    { left: 506, top: 228, width: 410, height: 708, color: "#EFF6FF", stroke: "#2563EB" },
    { left: 940, top: 228, width: 410, height: 708, color: "#FFF7ED", stroke: "#EA580C" },
    { left: 1374, top: 228, width: 474, height: 708, color: "#FDF2F8", stroke: "#DB2777" },
  ];

  const sections = [
    { block: columns[0], title: doc.sec0.title, items: doc.sec0.content, fig: null },
    { block: columns[1], title: doc.sec1.title, items: doc.sec1.content, fig: doc.figures[0] },
    { block: columns[2], title: doc.sec2.title, items: doc.sec2.content, fig: doc.figures[1] },
    { block: columns[3], title: doc.sec3.title, items: doc.sec3.content, fig: doc.figures[2] },
  ];

  for (let index = 0; index < sections.length; index += 1) {
    const item = sections[index];
    h.box(item.block.left, item.block.top, item.block.width, item.block.height, item.block.color, item.block.stroke, 1.3);
    h.box(item.block.left, item.block.top, item.block.width, 56, item.block.stroke, item.block.stroke, 0);
    h.text(item.title, item.block.left + 20, item.block.top + 16, item.block.width - 40, 24, 20, "#FFFFFF", {
      bold: true,
      name: `column-${index + 1}-title`,
    });
    h.text(bullets(safeList(item.items).slice(0, index === 2 ? 4 : 3)), item.block.left + 20, item.block.top + 86, item.block.width - 40, 176, 14, "#163047", {
      name: `column-${index + 1}-body`,
    });
    if (item.fig) {
      const figureFrame = {
        left: item.block.left + 20,
        top: item.block.top + 286,
        width: item.block.width - 40,
        height: index === 3 ? 250 : 210,
      };
      await addFigureOrPlaceholder(ctx, slide, item.fig, figureFrame, doc.theme, {
        fill: "#FFFFFF",
        border: item.block.stroke,
        padding: 10,
      });
      h.caption(item.fig.caption || item.fig.title || `Figure ${index}`, figureFrame.left, figureFrame.top + figureFrame.height + 6, figureFrame.width);
    }
  }

  h.box(72, 958, 1776, 48, "#111827", "#111827", 0);
  h.text(`Highlights: ${safeList(doc.hero.key_findings).slice(0, 2).join("  |  ")}`, 96, 972, 1460, 22, 13, "#FFFFFF", { name: "footer-highlights" });
  h.text(doc.missing.length ? `Missing: ${doc.missing.join(", ")}` : "Missing: none", 1374, 972, 450, 22, 12, "#E5E7EB", { align: "right", name: "missing-info" });
}

async function renderReferenceRedLandscape(ctx, slide, doc) {
  const h = makeHelpers(ctx, slide, doc.theme);
  slide.background.fill = "#F8F4F2";

  h.box(0, 0, 1920, 98, "#7B2C2C", "#7B2C2C", 0);
  h.box(72, 118, 1776, 118, "#FFFDFC", rgba("#7B2C2C", "26"), 1.1);
  h.text(doc.titleLines.join("\n"), 104, 140, 1280, 80, 29, "#4A1E1E", { bold: true, typeface: h.titleFont, name: "poster-title" });
  h.text(doc.authorLines.join("\n"), 106, 216, 900, 26, 16, "#6E4A43", { name: "authors" });
  h.text(doc.affiliationLines.join("\n"), 1120, 172, 600, 48, 14, "#6E4A43", { align: "right", name: "affiliation" });
  h.text(doc.hero.subheadline || "Poster summary", 112, 264, 1120, 42, 16, "#4A1E1E", { bold: true, name: "hero-summary" });
  h.text(`Key Findings\n${bullets(safeList(doc.hero.key_findings).slice(0, 2))}`, 1388, 262, 420, 46, 13.5, "#7B2C2C", { bold: true, name: "hero-findings" });

  h.panel({ name: "background-panel", left: 72, top: 340, width: 468, height: 232, title: doc.sec0.title, items: doc.sec0.content, fill: "#FFFFFF", lineFill: rgba("#7B2C2C", "30"), titleColor: "#7B2C2C" });
  h.panel({ name: "method-panel", left: 72, top: 596, width: 468, height: 224, title: doc.sec1.title, items: doc.sec1.content, fill: "#FFFFFF", lineFill: rgba("#7B2C2C", "30"), titleColor: "#7B2C2C" });
  h.panel({ name: "results-panel", left: 1378, top: 340, width: 470, height: 248, title: doc.sec2.title, items: doc.sec2.content, fill: "#FFFFFF", lineFill: rgba("#7B2C2C", "30"), titleColor: "#7B2C2C", itemLimit: 4 });
  h.panel({ name: "conclusion-panel", left: 1378, top: 612, width: 470, height: 132, title: doc.sec3.title, items: doc.sec3.content, fill: "#FFFFFF", lineFill: rgba("#7B2C2C", "30"), titleColor: "#7B2C2C", itemLimit: 2 });
  h.panel({ name: "references-panel", left: 1378, top: 766, width: 470, height: 138, title: "References", items: safeList(doc.footer.references).slice(0, 3), fill: "#FFFFFF", lineFill: rgba("#7B2C2C", "30"), titleColor: "#7B2C2C", titleSize: 18, bodySize: 11.5 });

  const frames = [
    { left: 570, top: 340, width: 380, height: 254 },
    { left: 970, top: 340, width: 380, height: 254 },
    { left: 570, top: 626, width: 780, height: 246 },
  ];
  for (let i = 0; i < frames.length; i += 1) {
    await addFigureOrPlaceholder(ctx, slide, doc.figures[i], frames[i], doc.theme, {
      fill: "#FFFDFB",
      border: rgba("#7B2C2C", "30"),
      padding: 12,
    });
  }
  addFigureCaptions(h, frames, doc.figures);

  h.box(72, 944, 1776, 30, "#7B2C2C", "#7B2C2C", 0);
  h.text(`Template: ${doc.theme.template_id}`, 92, 951, 260, 16, 12, "#FFFFFF", { name: "template-tag" });
  h.text(doc.missing.length ? `Missing: ${doc.missing.join(", ")}` : "Missing: none", 1260, 951, 564, 16, 11.5, "#FDEDEC", { align: "right", name: "missing-info" });
}

async function renderReferencePortrait(ctx, slide, doc) {
  const h = makeHelpers(ctx, slide, doc.theme);
  slide.background.fill = "#EDE8E2";

  h.box(470, 20, 980, 1040, "#FCFBF8", rgba("#6E4B43", "24"), 1.2);
  h.box(470, 20, 980, 76, "#6E4B43", "#6E4B43", 0);
  h.text(doc.titleLines.join("\n"), 536, 124, 848, 144, 24, "#3A2622", { bold: true, typeface: h.titleFont, name: "poster-title" });
  h.text(doc.authorLines.join("\n"), 538, 266, 812, 52, 15, "#715B54", { align: "center", name: "authors" });
  h.text(doc.affiliationLines.join("\n"), 538, 314, 812, 46, 13.5, "#715B54", { align: "center", name: "affiliation" });

  h.box(536, 382, 848, 100, rgba("#8A6A63", "10"), rgba("#8A6A63", "20"));
  h.text("Research Summary", 562, 402, 220, 22, 18, "#6E4B43", { bold: true, name: "summary-label" });
  h.text(doc.hero.subheadline || "Poster summary", 562, 430, 792, 40, 15.5, "#3A2622", { bold: true, name: "hero-summary" });

  const leftCol = 536;
  const rightCol = 960;
  const colW = 390;
  h.panel({ name: "background-panel", left: leftCol, top: 510, width: colW, height: 178, title: doc.sec0.title, items: doc.sec0.content, fill: "#FFFFFF", lineFill: rgba("#6E4B43", "24"), titleColor: "#6E4B43" });
  h.panel({ name: "method-panel", left: rightCol, top: 510, width: colW, height: 178, title: doc.sec1.title, items: doc.sec1.content, fill: "#FFFFFF", lineFill: rgba("#6E4B43", "24"), titleColor: "#6E4B43" });
  h.panel({ name: "results-panel", left: leftCol, top: 910, width: colW, height: 112, title: doc.sec2.title, items: doc.sec2.content, fill: "#FFFFFF", lineFill: rgba("#6E4B43", "24"), titleColor: "#6E4B43", titleSize: 18, bodySize: 11.5, itemLimit: 3 });
  h.panel({ name: "conclusion-panel", left: rightCol, top: 910, width: colW, height: 112, title: doc.sec3.title, items: doc.sec3.content, fill: "#FFFFFF", lineFill: rgba("#6E4B43", "24"), titleColor: "#6E4B43", titleSize: 18, bodySize: 11.5, itemLimit: 3 });

  const frames = [
    { left: 536, top: 712, width: 390, height: 166 },
    { left: 960, top: 712, width: 390, height: 166 },
  ];
  for (let i = 0; i < frames.length; i += 1) {
    await addFigureOrPlaceholder(ctx, slide, doc.figures[i], frames[i], doc.theme, {
      fill: "#FFFFFF",
      border: rgba("#6E4B43", "2A"),
      padding: 10,
    });
  }
  addFigureCaptions(h, frames, doc.figures);

  h.box(536, 886, 814, 40, rgba("#8A6A63", "0A"), rgba("#8A6A63", "1E"));
  h.text(`Highlights: ${safeList(doc.hero.key_findings).slice(0, 2).join("  |  ") || "Add key findings"}`, 556, 900, 774, 18, 11.5, "#6E4B43", { align: "center", name: "highlights-inline" });
  h.text(`References: ${safeList(doc.footer.references).slice(0, 2).join("  |  ") || "Add references"}`, 536, 1030, 814, 18, 11, "#715B54", { align: "center", name: "references-inline" });
  h.text(`Template: ${doc.theme.template_id}`, 536, 68, 210, 18, 11.5, "#F7F1ED", { name: "template-tag" });
}

async function renderRoyalBlueMath(ctx, slide, doc) {
  const h = makeHelpers(ctx, slide, doc.theme);
  slide.background.fill = "#EEF3FA";

  h.box(0, 0, 1920, 110, "#153E75", "#153E75", 0);
  h.text(doc.titleLines.join("\n"), 72, 132, 1350, 86, 30, "#153254", { bold: true, typeface: h.titleFont, name: "poster-title" });
  h.text(doc.authorLines.join("\n"), 74, 214, 920, 30, 16, "#5F6F82", { name: "authors" });
  h.text(doc.affiliationLines.join("\n"), 1000, 214, 420, 30, 14, "#5F6F82", { align: "right", name: "affiliation" });
  h.box(1462, 130, 388, 118, "#FFFFFF", rgba("#153E75", "26"), 1.2);
  h.text("Core Claim", 1486, 152, 150, 20, 17, "#153E75", { bold: true, name: "claim-label" });
  h.text(doc.hero.subheadline || "Poster summary", 1486, 178, 340, 56, 14.5, "#153254", { bold: true, name: "hero-summary" });

  h.panel({ name: "background-panel", left: 72, top: 292, width: 570, height: 182, title: doc.sec0.title, items: doc.sec0.content, fill: "#FFFFFF", lineFill: rgba("#153E75", "28"), titleColor: "#153E75" });
  h.panel({ name: "method-panel", left: 72, top: 496, width: 570, height: 192, title: doc.sec1.title, items: doc.sec1.content, fill: "#FFFFFF", lineFill: rgba("#153E75", "28"), titleColor: "#153E75" });
  h.panel({ name: "conclusion-panel", left: 72, top: 710, width: 570, height: 176, title: doc.sec3.title, items: doc.sec3.content, fill: "#FFFFFF", lineFill: rgba("#153E75", "28"), titleColor: "#153E75" });

  h.box(670, 292, 620, 142, rgba("#153E75", "0D"), rgba("#153E75", "24"), 1.1);
  h.text("Highlights", 694, 314, 170, 20, 19, "#153E75", { bold: true, name: "highlights-label" });
  h.text(bullets(safeList(doc.hero.key_findings).slice(0, 2)), 694, 346, 574, 68, 15, "#153254", { name: "hero-findings" });

  h.panel({ name: "results-panel", left: 1318, top: 292, width: 530, height: 220, title: doc.sec2.title, items: doc.sec2.content, fill: "#FFFFFF", lineFill: rgba("#153E75", "28"), titleColor: "#153E75", itemLimit: 4 });
  h.panel({ name: "references-panel", left: 1318, top: 812, width: 530, height: 104, title: "References", items: safeList(doc.footer.references).slice(0, 3), fill: "#FFFFFF", lineFill: rgba("#153E75", "28"), titleColor: "#153E75", titleSize: 18, bodySize: 11.5 });

  const frames = [
    { left: 670, top: 462, width: 300, height: 190 },
    { left: 990, top: 462, width: 300, height: 190 },
    { left: 670, top: 684, width: 620, height: 214 },
  ];
  for (let i = 0; i < frames.length; i += 1) {
    await addFigureOrPlaceholder(ctx, slide, doc.figures[i], frames[i], doc.theme, {
      fill: "#FFFFFF",
      border: rgba("#153E75", "30"),
      padding: 12,
    });
  }
  addFigureCaptions(h, frames, doc.figures);

  h.text(`Template: ${doc.theme.template_id}`, 72, 944, 260, 18, 12, h.muted, { name: "template-tag" });
  h.text(doc.missing.length ? `Missing: ${doc.missing.join(", ")}` : "Missing: none", 1240, 944, 608, 18, 12, h.muted, { align: "right", name: "missing-info" });
  h.box(72, 990, 1776, 28, "#153E75", "#153E75", 0);
  h.text("Structured math-style layout with formal evidence zones.", 92, 998, 980, 18, 12, "#FFFFFF", { name: "footer-note" });
}

async function renderPoster(ctx, slide, doc) {
  switch (doc.theme.template_id) {
    case "icml-spotlight":
      return renderIcmlSpotlight(ctx, slide, doc);
    case "colorful-four-column":
      return renderColorfulFourColumn(ctx, slide, doc);
    case "reference-red-landscape":
      return renderReferenceRedLandscape(ctx, slide, doc);
    case "reference-portrait":
      return renderReferencePortrait(ctx, slide, doc);
    case "royal-blue-math":
      return renderRoyalBlueMath(ctx, slide, doc);
    case "neurips-four-column":
    default:
      return renderNeuripsFourColumn(ctx, slide, doc);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const specPath = path.resolve(must(args, "spec"));
  const outputPath = path.resolve(must(args, "output"));
  const previewPath = args.preview ? path.resolve(args.preview) : undefined;
  const workspace = path.resolve(args.workspace || path.join(path.dirname(outputPath), "_poster_build"));

  const raw = await fs.readFile(specPath, "utf8");
  const spec = JSON.parse(raw);
  const doc = buildDoc(spec);

  const artifact = await loadArtifactTool();
  const { createSlideContext, ensureArtifactToolWorkspace, importArtifactTool } = artifact;
  await ensureArtifactToolWorkspace(workspace);
  const runtimeArtifact = await importArtifactTool(workspace);
  const { Presentation, PresentationFile } = runtimeArtifact;

  const slideSize = { width: 1920, height: 1080 };
  const presentation = Presentation.create({ slideSize });
  const slide = presentation.slides.add();
  const ctx = createSlideContext(runtimeArtifact, {
    slideSize,
    workspaceDir: workspace,
    outputDir: path.dirname(outputPath),
    assetDir: path.join(workspace, "assets"),
    titleFont: doc.theme.title_font || "Aptos Display",
    bodyFont: doc.theme.body_font || "Aptos",
  });

  await renderPoster(ctx, slide, doc);

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  const pptx = await PresentationFile.exportPptx(presentation);
  await pptx.save(outputPath);

  if (previewPath) {
    await fs.mkdir(path.dirname(previewPath), { recursive: true });
    const png = await presentation.export({ slide, format: "png", scale: 1 });
    await fs.writeFile(previewPath, Buffer.from(await png.arrayBuffer()));
  }

  const specMirror = path.join(path.dirname(outputPath), "poster-spec.json");
  await fs.writeFile(specMirror, `${JSON.stringify({ ...spec, theme: doc.theme }, null, 2)}\n`, "utf8");

  console.log(
    JSON.stringify(
      {
        output: outputPath,
        preview: previewPath,
        spec: specPath,
        posterSpec: specMirror,
        template_id: doc.theme.template_id,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exit(1);
});
