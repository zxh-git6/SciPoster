import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { JobResult, JobType, PaperInput } from "../types.js";

export interface FastClawClientOptions {
  baseUrl?: string;
  apiKey?: string;
  endUser?: string;
  model?: string;
  timeoutMs?: number;
  agentIds?: Partial<Record<JobType, string>>;
  workspaceRoot?: string;
}

interface FastClawChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

interface FastClawRunOutput {
  rawText: string;
  sessionDir: string;
  outputDir: string;
}

const DEFAULT_WORKSPACE_ROOT = "D:/SciPoster/fastclaw-home-fixed/workspaces";

const preferredFilesByJobType: Record<JobType, string[]> = {
  poster: [
    "poster-preview.html",
    "academic-poster.svg",
    "academic-poster.png",
    "academic-poster.pptx",
    "poster-package.json",
    "poster-spec.json",
    "final-response.json",
    "final-response.md",
  ],
  slides: [
    "slides-preview.html",
    "slides-preview.png",
    "slides.pptx",
    "slides-outline.md",
    "speaker-notes.md",
    "figure-plan.md",
    "discussion-questions.md",
    "slides-package.json",
    "final-response.json",
    "final-response.md",
  ],
  popular_article: [
    "popular-article-preview.html",
    "popular-article.md",
    "popular-article.docx",
    "popular-article.pdf",
    "article-title-options.md",
    "chart-briefs.md",
    "animation-briefs.md",
    "wechat-cover-900x383.png",
    "popular-article-package.json",
    "final-response.json",
    "final-response.md",
  ],
  xiaohongshu: [
    "xiaohongshu-preview.html",
    "xiaohongshu-post.md",
    "title-options.md",
    "cover-copy.md",
    "carousel-cards.md",
    "hashtags.md",
    "pinned-comment.md",
    "xiaohongshu-package.docx",
    "xiaohongshu-package.pdf",
    "xiaohongshu-total-guide.docx",
    "xiaohongshu-package.json",
    "final-response.json",
    "final-response.md",
  ],
};

const preferredDirsByJobType: Record<JobType, string[]> = {
  poster: ["extracted_assets"],
  slides: ["slides-pages"],
  popular_article: ["extracted-paper-assets"],
  xiaohongshu: ["xiaohongshu-images", "extracted-paper-assets"],
};

function buildAgentPrompt(jobType: JobType, paper: PaperInput): string {
  const language = paper.language ?? "zh-CN";
  const abstract = paper.abstract?.trim() || "Not provided.";
  const highlights = (paper.highlights ?? []).map((item) => `- ${item}`).join("\n") || "Not provided.";
  const audience = paper.audience?.trim() || "general academic audience";
  const pdfText = paper.pdfText?.trim() || "Not provided.";
  const posterTemplate = paper.posterOptions?.templateId?.trim() || "conference-classic";
  const posterStyle = paper.posterOptions?.style?.trim() || "classic-blue";
  const fileHint = paper.sourceFileName
    ? `Uploaded source file: ${paper.sourceFileName}${paper.sourceFileType ? ` (${paper.sourceFileType})` : ""}`
    : "Uploaded source file: Not provided.";

  const taskMap: Record<JobType, string> = {
    poster:
      "请直接完成正式学术海报生成流程，并产出最终可交付文件。优先确保 preview html、pptx、svg、png 和 final-response.json 等最终成果已经生成。",
    slides:
      "请直接完成正式组会 PPT 生成流程，并产出最终可交付文件。优先确保 slides-preview.html、slides-preview.png、slides.pptx 和 final-response.json 等最终成果已经生成。",
    popular_article:
      "请直接完成公众号科普推文生成流程，并产出最终可交付文件。优先确保 preview html、markdown、docx、pdf、package json 和 final-response.json 等最终成果已经生成。",
    xiaohongshu:
      "请直接完成小红书科研传播内容生成流程，并产出最终可交付文件。优先确保 preview html、正文 markdown、卡片图片、docx/package json 和 final-response.json 等最终成果已经生成。",
  };

  return [
    taskMap[jobType],
    "你现在应该直接执行本地生成流程，而不是只返回规划大纲。",
    "不要只返回 JSON 草稿。",
    "如果工作区已经有最终文件，请复用并确认最终交付结构。",
    `Target language: ${language}`,
    jobType === "poster" ? `Requested poster template: ${posterTemplate}` : null,
    jobType === "poster" ? `Requested poster style: ${posterStyle}` : null,
    `Paper title: ${paper.title}`,
    `Abstract: ${abstract}`,
    `Audience: ${audience}`,
    fileHint,
    `Highlights:\n${highlights}`,
    `Paper excerpt:\n${pdfText}`,
  ].join("\n\n");
}

async function buildAttachments(paper: PaperInput): Promise<Array<{ url: string; name?: string }>> {
  const attachments: Array<{ url: string; name?: string }> = [];

  if (paper.sourceFilePath) {
    const buffer = await fs.readFile(paper.sourceFilePath);
    const ext = path.extname(paper.sourceFilePath).toLowerCase();
    const mimeType =
      ext === ".pdf"
        ? "application/pdf"
        : ext === ".docx"
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : ext === ".doc"
            ? "application/msword"
            : ext === ".md"
              ? "text/markdown"
              : ext === ".txt"
                ? "text/plain"
                : "application/octet-stream";
    attachments.push({
      url: `data:${mimeType};base64,${buffer.toString("base64")}`,
      name: paper.sourceFileName ?? path.basename(paper.sourceFilePath),
    });
  } else if (paper.pdfText?.trim()) {
    attachments.push({
      url: `data:text/plain;base64,${Buffer.from(paper.pdfText, "utf8").toString("base64")}`,
      name: "paper.txt",
    });
  }

  return attachments;
}

function stripCodeFence(text: string): string {
  return text.replace(/^```(?:json|markdown|md)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

function extractJsonObject(text: string): string | null {
  const cleaned = stripCodeFence(text);
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    return null;
  }
  return cleaned.slice(start, end + 1);
}

function summarizeAssistantReply(rawText: string): string {
  const cleaned = stripCodeFence(rawText);
  const firstLine = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return firstLine || "FastClaw generation completed.";
}

async function getLatestSessionDir(workspaceRoot: string, agentId: string, afterMs: number): Promise<string> {
  const sessionsRoot = path.join(workspaceRoot, agentId, "sessions");
  const entries = await fs.readdir(sessionsRoot, { withFileTypes: true });
  const candidates: Array<{ dir: string; mtimeMs: number }> = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const fullPath = path.join(sessionsRoot, entry.name);
    const stat = await fs.stat(fullPath);
    if (stat.mtimeMs >= afterMs) {
      candidates.push({ dir: fullPath, mtimeMs: stat.mtimeMs });
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (!candidates.length) {
    throw new Error(`No FastClaw session found for agent ${agentId} after request.`);
  }
  return candidates[0].dir;
}

async function ensureOutputDir(sessionDir: string, timeoutMs: number): Promise<string> {
  const outputDir = path.join(sessionDir, "output");
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const stat = await fs.stat(outputDir);
      if (stat.isDirectory()) {
        return outputDir;
      }
    } catch {
      // wait
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`FastClaw output directory was not ready in session ${sessionDir}.`);
}

async function callFastClaw(
  jobType: JobType,
  paper: PaperInput,
  options: FastClawClientOptions,
): Promise<FastClawRunOutput> {
  if (!options.baseUrl) {
    throw new Error("FASTCLAW_BASE_URL is not configured.");
  }

  const agentId = options.agentIds?.[jobType];
  if (!agentId) {
    throw new Error(`FASTCLAW agent id is not configured for job type "${jobType}".`);
  }

  const timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : 180000;
  const workspaceRoot = options.workspaceRoot ?? DEFAULT_WORKSPACE_ROOT;
  const requestStartedAt = Date.now() - 2000;
  const attachments = await buildAttachments(paper);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${options.baseUrl.replace(/\/+$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: options.model ?? "fastclaw-router",
        agent_id: agentId,
        user: options.endUser ?? "sciposter-local-user",
        messages: [
          {
            role: "user",
            content: buildAgentPrompt(jobType, paper),
          },
        ],
        attachments,
        stream: false,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`FastClaw request timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`FastClaw request failed: ${response.status} ${errorText}`);
  }

  const payload = (await response.json()) as FastClawChatResponse;
  const content = payload.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("FastClaw response did not include assistant content.");
  }

  const sessionDir = await getLatestSessionDir(workspaceRoot, agentId, requestStartedAt);
  const outputDir = await ensureOutputDir(sessionDir, Math.min(timeoutMs, 60000));
  return {
    rawText: content,
    sessionDir,
    outputDir,
  };
}

export async function collectFastClawDeliverables(outputDir: string, jobType: JobType): Promise<JobResult["deliverables"]> {
  const deliverables: JobResult["deliverables"] = [];
  const fileNames = preferredFilesByJobType[jobType];
  for (const fileName of fileNames) {
    const filePath = path.join(outputDir, fileName);
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      let content = `FastClaw artifact: ${fileName}`;
      const lower = fileName.toLowerCase();
      if (
        lower.endsWith(".md") ||
        lower.endsWith(".json") ||
        lower.endsWith(".html") ||
        lower.endsWith(".txt") ||
        lower.endsWith(".svg")
      ) {
        content = await fs.readFile(filePath, "utf8");
      }
      deliverables.push({
        name: fileName,
        format: path.extname(fileName).replace(/^\./, "").toLowerCase() || "file",
        content,
        path: filePath,
      });
    } catch {
      // file optional
    }
  }

  if (jobType === "xiaohongshu") {
    for (let i = 1; i <= 12; i += 1) {
      const fileName = `card${i}.png`;
      const filePath = path.join(outputDir, fileName);
      try {
        const stat = await fs.stat(filePath);
        if (!stat.isFile()) continue;
        deliverables.push({
          name: fileName,
          format: "png",
          content: `FastClaw artifact: ${fileName}`,
          path: filePath,
        });
      } catch {
        // optional
      }
    }
  }

  const dirNames = preferredDirsByJobType[jobType];
  for (const dirName of dirNames) {
    const dirPath = path.join(outputDir, dirName);
    try {
      const stat = await fs.stat(dirPath);
      if (!stat.isDirectory()) continue;
      const children = await fs.readdir(dirPath);
      for (const child of children) {
        const childPath = path.join(dirPath, child);
        const childStat = await fs.stat(childPath);
        if (!childStat.isFile()) continue;
        deliverables.push({
          name: `${dirName}/${child}`,
          format: path.extname(child).replace(/^\./, "").toLowerCase() || "file",
          content: `FastClaw artifact: ${dirName}/${child}`,
          path: childPath,
        });
      }
    } catch {
      // directory optional
    }
  }

  if (!deliverables.length) {
    throw new Error(`No expected FastClaw deliverables were found in ${outputDir}.`);
  }

  return deliverables;
}

function parseOutlineFromTextDeliverable(text: string): string[] {
  return stripCodeFence(text)
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*#\d.\s]+/, "").trim())
    .filter((line) => line.length >= 2)
    .slice(0, 12);
}

function inferOutline(jobType: JobType, deliverables: JobResult["deliverables"]): string[] {
  const preferredTextNames: Record<JobType, string[]> = {
    poster: ["final-response.md", "poster-package.json", "poster-spec.json"],
    slides: ["slides-outline.md", "speaker-notes.md", "final-response.md"],
    popular_article: ["popular-article.md", "article-title-options.md", "final-response.md"],
    xiaohongshu: ["xiaohongshu-post.md", "carousel-cards.md", "title-options.md", "final-response.md"],
  };

  for (const name of preferredTextNames[jobType]) {
    const match = deliverables.find((item) => item.name === name && item.content);
    if (!match) continue;
    const lines = parseOutlineFromTextDeliverable(match.content);
    if (lines.length) return lines;
  }
  return [];
}

function inferAssets(jobType: JobType, deliverables: JobResult["deliverables"]): JobResult["assets"] {
  const names = deliverables.map((item) => item.name);
  return {
    charts: names.filter((name) => /chart|figure-plan|poster-spec|poster-package/i.test(name)).slice(0, 6),
    animations: jobType === "popular_article" ? names.filter((name) => /animation/i.test(name)).slice(0, 3) : [],
    figures: names.filter((name) => /\.(png|jpg|jpeg|svg|webp)$/i.test(name)).slice(0, 12),
  };
}

function inferNextSteps(jobType: JobType, deliverables: JobResult["deliverables"]): string[] {
  const hasPreviewHtml = deliverables.some((item) => item.name.endsWith("preview.html"));
  const hasEditableExport =
    deliverables.some((item) => item.name.endsWith(".pptx")) || deliverables.some((item) => item.name.endsWith(".docx"));
  const output: string[] = [];
  if (hasPreviewHtml) {
    output.push("可先打开预览文件检查排版、内容和图片是否符合预期。");
  }
  if (hasEditableExport) {
    output.push("如需细调，可下载可编辑文件继续修改。");
  }
  if (jobType === "xiaohongshu") {
    output.push("建议检查卡片图顺序与正文一致，再用于前端展示。");
  }
  return output;
}

function normalizeResult(jobType: JobType, run: FastClawRunOutput, deliverables: JobResult["deliverables"]): JobResult {
  let summary = summarizeAssistantReply(run.rawText);
  const finalJson = deliverables.find((item) => item.name === "final-response.json")?.content;
  if (finalJson) {
    const extracted = extractJsonObject(finalJson);
    if (extracted) {
      try {
        const parsed = JSON.parse(extracted) as Record<string, unknown>;
        const candidate =
          (typeof parsed.summary === "string" && parsed.summary) ||
          (typeof parsed.message === "string" && parsed.message) ||
          (typeof parsed.recommended_reply === "string" && parsed.recommended_reply) ||
          (typeof parsed.title === "string" && parsed.title);
        if (candidate) {
          summary = candidate;
        }
      } catch {
        // ignore malformed json
      }
    }
  }

  return {
    jobType,
    provider: "fastclaw",
    summary,
    outline: inferOutline(jobType, deliverables),
    assets: inferAssets(jobType, deliverables),
    deliverables,
    nextSteps: inferNextSteps(jobType, deliverables),
  };
}

export async function runFastClawProvider(
  jobType: JobType,
  paper: PaperInput,
  options: FastClawClientOptions,
): Promise<JobResult> {
  const run = await callFastClaw(jobType, paper, options);
  const deliverables = await collectFastClawDeliverables(run.outputDir, jobType);
  return normalizeResult(jobType, run, deliverables);
}

export async function buildFastClawJobResultFromOutput(
  jobType: JobType,
  outputDir: string,
  rawText = "FastClaw local pipeline completed.",
): Promise<JobResult> {
  const deliverables = await collectFastClawDeliverables(outputDir, jobType);
  return normalizeResult(
    jobType,
    {
      rawText,
      sessionDir: path.dirname(outputDir),
      outputDir,
    },
    deliverables,
  );
}

export async function copyFastClawArtifactsToWebRoot(
  job: JobResult,
  artifactRoot: string,
): Promise<JobResult> {
  if (job.provider !== "fastclaw") {
    return job;
  }

  const copiedDeliverables: JobResult["deliverables"] = [];
  const outputDir = path.join(artifactRoot, job.jobType, `fastclaw-${Date.now()}-${randomUUID().slice(0, 8)}`);
  await fs.mkdir(outputDir, { recursive: true });

  for (const item of job.deliverables) {
    if (!item.path) {
      copiedDeliverables.push(item);
      continue;
    }

    const targetPath = path.join(outputDir, item.name.replace(/[\\/]+/g, path.sep));
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.copyFile(item.path, targetPath);
    copiedDeliverables.push({
      ...item,
      path: targetPath,
    });
  }

  return {
    ...job,
    deliverables: copiedDeliverables,
  };
}
