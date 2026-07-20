import fs from "node:fs/promises";
import path from "node:path";
import type { Request } from "express";
import { z } from "zod";
import { createJobSchema } from "../schema.js";
import { mergeParsedDocumentWithOverrides, parseUploadedDocument } from "./documentParser.js";
import type { CreateJobRequest } from "../schema.js";

const multipartFieldSchema = z.object({
  userId: z.union([z.string(), z.array(z.string())]).optional(),
  jobType: z.union([z.string(), z.array(z.string())]),
  title: z.union([z.string(), z.array(z.string())]).optional(),
  abstract: z.union([z.string(), z.array(z.string())]).optional(),
  pdfUrl: z.union([z.string(), z.array(z.string())]).optional(),
  pdfText: z.union([z.string(), z.array(z.string())]).optional(),
  highlights: z.union([z.string(), z.array(z.string())]).optional(),
  audience: z.union([z.string(), z.array(z.string())]).optional(),
  language: z.union([z.enum(["zh-CN", "en"]), z.array(z.enum(["zh-CN", "en"]))]).optional(),
  templateId: z.union([z.string(), z.array(z.string())]).optional(),
  style: z.union([z.string(), z.array(z.string())]).optional(),
});

function pickSingle(value?: string | string[]): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function pickLanguage(value?: "zh-CN" | "en" | Array<"zh-CN" | "en">): "zh-CN" | "en" | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function parseHighlights(value?: string): string[] | undefined {
  if (!value?.trim()) {
    return undefined;
  }
  const highlights = value
    .split(/\r?\n|;/)
    .map((item) => item.trim())
    .filter(Boolean);
  return highlights.length ? highlights : undefined;
}

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "paper";
}

async function persistUploadedFile(originalName: string, buffer: Buffer): Promise<string> {
  const uploadsDir = path.resolve("backend/generated/uploads");
  await fs.mkdir(uploadsDir, { recursive: true });
  const ext = path.extname(originalName) || ".bin";
  const base = path.basename(originalName, ext);
  const targetPath = path.join(uploadsDir, `${Date.now()}-${sanitizeFileName(base)}${ext.toLowerCase()}`);
  await fs.writeFile(targetPath, buffer);
  return targetPath;
}

export async function parseIncomingJobRequest(req: Request): Promise<CreateJobRequest> {
  if (req.is("multipart/form-data")) {
    const parsedFields = multipartFieldSchema.parse(req.body);
    const jobType = pickSingle(parsedFields.jobType);
    const uploadedFile = req.file;

    if (!jobType) {
      throw new Error("Missing jobType in multipart form.");
    }

    if (!uploadedFile) {
      throw new Error("No paper file uploaded. Please upload a PDF, DOC, DOCX, or TXT file.");
    }

    const parsedDocument = await parseUploadedDocument(uploadedFile.originalname, uploadedFile.buffer);
    const sourceFilePath = await persistUploadedFile(uploadedFile.originalname, uploadedFile.buffer);
    const paper = mergeParsedDocumentWithOverrides(parsedDocument, {
      title: pickSingle(parsedFields.title),
      abstract: pickSingle(parsedFields.abstract),
      pdfUrl: pickSingle(parsedFields.pdfUrl),
      pdfText: pickSingle(parsedFields.pdfText),
      sourceFilePath,
      highlights: parseHighlights(pickSingle(parsedFields.highlights)),
      audience: pickSingle(parsedFields.audience),
      language: pickLanguage(parsedFields.language),
      posterOptions: {
        templateId: pickSingle(parsedFields.templateId),
        style: pickSingle(parsedFields.style),
      },
    });

    return createJobSchema.parse({
      jobType,
      userId: pickSingle(parsedFields.userId) ?? "demo-user",
      paper,
    });
  }

  return createJobSchema.parse(req.body);
}
