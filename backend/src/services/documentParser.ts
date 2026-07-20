import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import mammoth from "mammoth";
import WordExtractor from "word-extractor";
import { PDFParse } from "pdf-parse";
import type { PaperInput } from "../types.js";

const execFileAsync = promisify(execFile);
const MAX_TEXT_LENGTH = 40000;

export interface ParsedDocument {
  sourceFileName: string;
  sourceFileType: "pdf" | "doc" | "docx" | "txt";
  rawText: string;
  title: string;
  abstract?: string;
  bodyText: string;
  language: "zh-CN" | "en";
  highlights: string[];
  extractedImages: Array<{
    name: string;
    contentType: string;
    dataBase64: string;
  }>;
}

function normalizeWhitespace(input: string): string {
  return input
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function detectLanguage(text: string): "zh-CN" | "en" {
  const chineseMatches = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const latinMatches = text.match(/[A-Za-z]/g)?.length ?? 0;
  return chineseMatches > latinMatches * 0.2 ? "zh-CN" : "en";
}

function splitParagraphs(text: string): string[] {
  return normalizeWhitespace(text)
    .split(/\n{2,}/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function inferTitle(paragraphs: string[], fallbackName: string): string {
  const candidate = paragraphs.find((item) => item.length > 8 && item.length < 180);
  if (candidate) {
    return candidate.replace(/\s+/g, " ").trim();
  }
  return fallbackName.replace(path.extname(fallbackName), "");
}

function inferAbstract(paragraphs: string[], language: "zh-CN" | "en"): string | undefined {
  const lowerParagraphs = paragraphs.map((item) => item.toLowerCase());
  const abstractIndex = lowerParagraphs.findIndex((item) =>
    language === "zh-CN" ? item.includes("摘要") : item.startsWith("abstract"),
  );

  if (abstractIndex !== -1) {
    const abstractBlock = paragraphs[abstractIndex];
    const nextBlock = paragraphs[abstractIndex + 1];

    if (abstractBlock.length > 20 && abstractBlock.length < 2500) {
      return abstractBlock.replace(/^abstract[:：]?\s*/i, "").replace(/^摘要[:：]?\s*/i, "").trim();
    }
    if (nextBlock && nextBlock.length > 20 && nextBlock.length < 2500) {
      return nextBlock.trim();
    }
  }

  return paragraphs.find((item, index) => index > 0 && item.length > 120 && item.length < 2500);
}

function inferHighlights(paragraphs: string[], abstract?: string): string[] {
  const candidates = paragraphs
    .filter((item) => item.length > 20 && item.length < 180)
    .filter((item) => !/^keywords?[:：]/i.test(item) && !/^关键词[:：]/i.test(item))
    .slice(0, 6);

  const unique = new Set<string>();
  for (const item of candidates) {
    if (abstract && item === abstract) {
      continue;
    }
    unique.add(item);
  }
  return [...unique].slice(0, 4);
}

async function parsePdf(buffer: Buffer): Promise<string> {
  try {
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    return result.text ?? "";
  } catch {
    return "";
  }
}

function fileExtensionFromContentType(contentType: string): string {
  if (contentType === "image/png") return "png";
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/gif") return "gif";
  if (contentType === "image/webp") return "webp";
  if (contentType === "image/svg+xml") return "svg";
  return "bin";
}

async function parseDocx(buffer: Buffer): Promise<{
  rawText: string;
  extractedImages: ParsedDocument["extractedImages"];
}> {
  try {
    const extractedImages: ParsedDocument["extractedImages"] = [];
    const textResult = await mammoth.extractRawText({ buffer });
    await mammoth.convertToHtml(
      { buffer },
      {
        convertImage: mammoth.images.imgElement(async (image) => {
          const dataBase64 = await image.read("base64");
          const contentType = image.contentType || "application/octet-stream";
          extractedImages.push({
            name: `docx-image-${extractedImages.length + 1}.${fileExtensionFromContentType(contentType)}`,
            contentType,
            dataBase64,
          });
          return { src: `data:${contentType};base64,${dataBase64}` };
        }),
      },
    );
    return {
      rawText: textResult.value ?? "",
      extractedImages,
    };
  } catch {
    return {
      rawText: "",
      extractedImages: [],
    };
  }
}

async function parseDocViaWord(buffer: Buffer): Promise<string> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "sciposter-doc-"));
  const inputPath = path.join(tempDir, "input.doc");
  const outputPath = path.join(tempDir, "output.txt");

  try {
    await fs.writeFile(inputPath, buffer);
    const script = [
      "$word = New-Object -ComObject Word.Application",
      "$word.Visible = $false",
      `$doc = $word.Documents.Open('${inputPath.replace(/'/g, "''")}')`,
      `$doc.SaveAs([ref] '${outputPath.replace(/'/g, "''")}', [ref] 2)`,
      "$doc.Close()",
      "$word.Quit()",
    ].join("; ");

    await execFileAsync(
      "C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      ["-Command", script],
      { windowsHide: true },
    );

    return await fs.readFile(outputPath, "utf8");
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

async function parseDoc(buffer: Buffer): Promise<string> {
  try {
    return await parseDocViaWord(buffer);
  } catch {
    const extractor = new WordExtractor();
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "sciposter-doc-fallback-"));
    const inputPath = path.join(tempDir, "input.doc");
    try {
      await fs.writeFile(inputPath, buffer);
      const extracted = await extractor.extract(inputPath);
      return extracted.getBody();
    } catch {
      return "";
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  }
}

function inferFileType(fileName: string): ParsedDocument["sourceFileType"] {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf") {
    return "pdf";
  }
  if (ext === ".docx") {
    return "docx";
  }
  if (ext === ".doc") {
    return "doc";
  }
  return "txt";
}

export async function parseUploadedDocument(fileName: string, buffer: Buffer): Promise<ParsedDocument> {
  const sourceFileType = inferFileType(fileName);

  let rawText = "";
  let extractedImages: ParsedDocument["extractedImages"] = [];
  if (sourceFileType === "pdf") {
    rawText = await parsePdf(buffer);
  } else if (sourceFileType === "docx") {
    const parsedDocx = await parseDocx(buffer);
    rawText = parsedDocx.rawText;
    extractedImages = parsedDocx.extractedImages;
  } else if (sourceFileType === "doc") {
    rawText = await parseDoc(buffer);
  } else {
    rawText = buffer.toString("utf8");
  }

  const normalized = normalizeWhitespace(rawText).slice(0, MAX_TEXT_LENGTH);
  const paragraphs = splitParagraphs(normalized);
  const language = detectLanguage(normalized);
  const title = inferTitle(paragraphs, fileName);
  const abstract = inferAbstract(paragraphs, language);
  const highlights = inferHighlights(paragraphs, abstract);

  return {
    sourceFileName: fileName,
    sourceFileType,
    rawText: normalized,
    title,
    abstract,
    bodyText: normalized,
    language,
    highlights,
    extractedImages,
  };
}

export function mergeParsedDocumentWithOverrides(
  parsed: ParsedDocument,
  overrides: Partial<PaperInput>,
): PaperInput {
  return {
    title: overrides.title?.trim() || parsed.title,
    abstract: overrides.abstract?.trim() || parsed.abstract,
    pdfText: overrides.pdfText?.trim() || parsed.bodyText,
    pdfUrl: overrides.pdfUrl,
    sourceFileName: parsed.sourceFileName,
    sourceFileType: parsed.sourceFileType,
    sourceFilePath: overrides.sourceFilePath,
    extractedImages: overrides.extractedImages?.length ? overrides.extractedImages : parsed.extractedImages,
    highlights: overrides.highlights && overrides.highlights.length ? overrides.highlights : parsed.highlights,
    audience: overrides.audience,
    language: overrides.language ?? parsed.language,
    posterOptions: overrides.posterOptions,
  };
}
