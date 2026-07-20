import cors from "cors";
import express from "express";
import multer from "multer";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import {
  creditActionSchema,
  creditUserSchema,
  loginSchema,
  paymentConfirmSchema,
  paymentOrderSchema,
  registerSchema,
} from "./schema.js";
import { getAuthDataFilePath, getAuthUserByToken, loginUser, registerUser } from "./services/authService.js";
import {
  cancelPaymentOrder,
  createPaymentOrder,
  ensureDemoUser,
  getJobHistory,
  getCreditOverview,
  markPaymentOrderPaid,
  renameJobHistoryItem,
  rechargeCredits,
} from "./services/creditService.js";
import { artifactRoot } from "./services/artifactRenderer.js";
import { mergeParsedDocumentWithOverrides, parseUploadedDocument } from "./services/documentParser.js";
import { createJob } from "./services/jobService.js";
import {
  createGenerationTask,
  getGenerationTask,
  listGenerationTasks,
} from "./services/generationTaskService.js";
import { parseIncomingJobRequest } from "./services/requestParser.js";
import { jobTypes } from "./types.js";
import type { JobResult, JobType, PaperInput, PosterTemplateInfo } from "./types.js";
import type { GenerationTaskSnapshot } from "./services/generationTaskService.js";
import type { JobHistoryItem } from "./types.js";

const app = express();
const posterTemplateRoot = existsSync(path.resolve("D:/SciPoster/poster_model"))
  ? path.resolve("D:/SciPoster/poster_model")
  : path.resolve("D:/Poster_project/poster_model");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 30 * 1024 * 1024,
  },
});

const frontendToolMap: Record<string, JobType> = {
  poster: "poster",
  ppt: "slides",
  article: "popular_article",
  xiaohongshu: "xiaohongshu",
};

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

function mapFrontendToolToJobType(toolId: string): JobType {
  const jobType = frontendToolMap[toolId];
  if (!jobType) {
    throw new Error(`Unsupported tool id "${toolId}".`);
  }
  return jobType;
}

const posterTemplates: PosterTemplateInfo[] = [
  {
    id: "autofi-academic-poster",
    name: "AutoFi Academic Poster",
    description: "Landscape poster with balanced academic sections.",
    previewImage: "/poster-model/autofi-academic-poster.png",
    previewImageFileName: "autofi-academic-poster.png",
  },
  {
    id: "colorful-four-column-academic-poster",
    name: "Colorful Four Column",
    description: "Four-column poster with richer visual emphasis.",
    previewImage: "/poster-model/colorful-four-column-academic-poster.png",
    previewImageFileName: "colorful-four-column-academic-poster.png",
  },
  {
    id: "icml-spotlight-academic-poster",
    name: "ICML Spotlight",
    description: "Spotlight-style poster for concise research summaries.",
    previewImage: "/poster-model/icml-spotlight-academic-poster.png",
    previewImageFileName: "icml-spotlight-academic-poster.png",
  },
  {
    id: "reference-academic-poster",
    name: "Reference Academic Poster",
    description: "Reference-style landscape poster with formal red accents.",
    previewImage: "/poster-model/reference-academic-poster.png",
    previewImageFileName: "reference-academic-poster.png",
  },
  {
    id: "reference-style-academic-poster",
    name: "Reference Style Poster",
    description: "Portrait layout with a cleaner journal-like feel.",
    previewImage: "/poster-model/reference-style-academic-poster.png",
    previewImageFileName: "reference-style-academic-poster.png",
  },
  {
    id: "royal-blue-math-academic-poster",
    name: "Royal Blue Math",
    description: "Structured mathematical poster with royal-blue styling.",
    previewImage: "/poster-model/royal-blue-math-academic-poster.png",
    previewImageFileName: "royal-blue-math-academic-poster.png",
  },
];

function buildAbsoluteUrl(req: express.Request, relativePath: string): string {
  if (/^https?:\/\//i.test(relativePath)) {
    return relativePath;
  }
  return `${req.protocol}://${req.get("host")}${relativePath}`;
}

function normalizeJobForClient(req: express.Request, job: JobResult): JobResult {
  return {
    ...job,
    deliverables: job.deliverables.map((item) => {
      if (item.downloadUrl) {
        return {
          ...item,
          downloadUrl: buildAbsoluteUrl(req, item.downloadUrl),
        };
      }
      if (!item.path) {
        return item;
      }
      const relativePath = path.relative(artifactRoot, item.path).replace(/\\/g, "/");
      if (relativePath.startsWith("..")) {
        return item;
      }
      const downloadUrl = `/generated/${relativePath}`;
      return {
        ...item,
        downloadUrl,
        path: item.path,
        content: item.content,
      };
    }),
  };
}

function normalizeDownloadsForClient(
  req: express.Request,
  downloads: Array<{ name: string; format: string; url?: string }> | undefined,
): Array<{ name: string; format: string; url?: string }> {
  return (downloads ?? []).map((item) => ({
    ...item,
    url: item.url ? buildAbsoluteUrl(req, item.url) : item.url,
  }));
}

function normalizeHistoryItemForClient(req: express.Request, item: JobHistoryItem): JobHistoryItem {
  return {
    ...item,
    result: item.result ? normalizeJobForClient(req, item.result) : item.result,
    downloads: normalizeDownloadsForClient(req, item.downloads),
  };
}

function normalizeTaskForClient(req: express.Request, task: GenerationTaskSnapshot): GenerationTaskSnapshot {
  return {
    ...task,
    previewUrl: task.previewUrl ? buildAbsoluteUrl(req, task.previewUrl) : task.previewUrl,
    downloads: normalizeDownloadsForClient(req, task.downloads),
    result: task.result ? normalizeJobForClient(req, task.result) : task.result,
  };
}

function paperFromPrompt(prompt: string, language: "zh-CN" | "en" = "zh-CN"): PaperInput {
  const normalized = prompt.trim();
  return {
    title: normalized.slice(0, 80) || "Untitled request",
    abstract: normalized,
    pdfText: normalized,
    highlights: normalized ? [normalized.slice(0, 120)] : [],
    language,
  };
}

async function handleGenerateRequest(
  req: express.Request,
  res: express.Response,
  jobType: JobType,
): Promise<void> {
  try {
    const input = req.body as {
      userId?: string;
      message?: string;
      paper?: Partial<PaperInput>;
      posterOptions?: Partial<NonNullable<PaperInput["posterOptions"]>>;
      language?: "zh-CN" | "en";
    };

    const userId = input.userId?.trim() || "demo-user";
    const language = input.language === "en" ? "en" : "zh-CN";
    const paper =
      input.paper && input.paper.title
        ? ({
            ...input.paper,
            language: input.paper.language ?? language,
          } as PaperInput)
        : paperFromPrompt(input.message ?? "", language);
    const mergedPosterOptions = {
      ...(input.paper?.posterOptions ?? {}),
      ...(input.posterOptions ?? {}),
    };
    if (Object.keys(mergedPosterOptions).length > 0) {
      paper.posterOptions = {
        ...paper.posterOptions,
        ...mergedPosterOptions,
      };
    }

    const result = await createJob(userId, jobType, paper);
    const job = normalizeJobForClient(req, result.job);
    const downloads = job.deliverables
      .filter((item) => item.downloadUrl)
      .map((item) => ({
        name: item.name,
        format: item.format,
        url: buildAbsoluteUrl(req, item.downloadUrl!),
      }));

    res.json({
      ok: true,
      result: {
        ...result,
        job,
      },
      summary: job.summary,
      outline: job.outline,
      nextSteps: job.nextSteps,
      downloads,
      account: result.account,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
}

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use("/generated", express.static(artifactRoot));
app.use("/task-artifacts", express.static(path.resolve("backend/generated/fastclaw-runs")));
app.use("/poster-model", express.static(posterTemplateRoot));
app.use((_req, res, next) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  next();
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "sciposter-backend",
    jobTypes,
    authDataFile: getAuthDataFilePath(),
  });
});

app.get("/api/poster/templates", (_req, res) => {
  res.json({
    ok: true,
    templates: posterTemplates.map((item) => ({
      ...item,
      previewImage: buildAbsoluteUrl(_req, item.previewImage),
    })),
  });
});

app.post("/api/auth/register", (req, res) => {
  try {
    const payload = registerSchema.parse(req.body);
    const result = registerUser(payload);
    ensureDemoUser(result.user.userId, result.user.username);
    const overview = getCreditOverview(result.user.userId);
    res.status(201).json({
      ok: true,
      token: result.token,
      user: result.user,
      account: overview.account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/auth/login", (req, res) => {
  try {
    const payload = loginSchema.parse(req.body);
    const result = loginUser(payload);
    ensureDemoUser(result.user.userId, result.user.username);
    const overview = getCreditOverview(result.user.userId);
    res.json({
      ok: true,
      token: result.token,
      user: result.user,
      account: overview.account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.get("/api/auth/me", (req, res) => {
  try {
    const header = req.header("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) {
      res.status(401).json({
        ok: false,
        error: "Missing bearer token.",
      });
      return;
    }

    const user = getAuthUserByToken(token);
    if (!user) {
      res.status(401).json({
        ok: false,
        error: "Invalid or expired token.",
      });
      return;
    }

    ensureDemoUser(user.userId, user.username);
    const overview = getCreditOverview(user.userId);
    res.json({
      ok: true,
      user,
      account: overview.account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/demo/login", (req, res) => {
  try {
    const payload = creditUserSchema.parse(req.body);
    const account = ensureDemoUser(payload.userId, payload.nickname);
    const overview = getCreditOverview(payload.userId);
    res.json({
      ok: true,
      user: {
        userId: payload.userId,
        nickname: payload.nickname ?? "演示用户",
      },
      account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.get("/api/credits/:userId", (req, res) => {
  try {
    const overview = getCreditOverview(req.params.userId);
    res.json({
      ok: true,
      ...overview,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.get("/api/jobs/history/:userId", (req, res) => {
  try {
    res.json({
      ok: true,
      history: getJobHistory(req.params.userId).map((item) => normalizeHistoryItemForClient(req, item)),
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/jobs/history/rename", (req, res) => {
  try {
    const body = req.body as {
      userId?: string;
      jobId?: string;
      title?: string;
    };
    if (!body.userId || !body.jobId || !body.title) {
      throw new Error("Missing userId, jobId, or title.");
    }
    const item = renameJobHistoryItem(body.userId, body.jobId, body.title);
    res.json({
      ok: true,
      item: normalizeHistoryItemForClient(req, item),
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.get("/api/tasks/:taskId", (req, res) => {
  try {
    const task = getGenerationTask(req.params.taskId);
    if (!task) {
      res.status(404).json({
        ok: false,
        error: "Task not found.",
      });
      return;
    }
    res.json({
      ok: true,
      task: normalizeTaskForClient(req, task),
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.get("/api/tasks/user/:userId", (req, res) => {
  try {
    res.json({
      ok: true,
      tasks: listGenerationTasks(req.params.userId).map((item) => normalizeTaskForClient(req, item)),
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/credits/recharge", (req, res) => {
  try {
    const payload = creditActionSchema.parse(req.body);
    const account = rechargeCredits(payload.userId, payload.amount, payload.remark);
    const overview = getCreditOverview(payload.userId);
    res.json({
      ok: true,
      account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/payments/orders", (req, res) => {
  try {
    const payload = paymentOrderSchema.parse(req.body);
    const order = createPaymentOrder(payload.userId, payload.packageId, payload.paymentMethod);
    const overview = getCreditOverview(payload.userId);
    res.json({
      ok: true,
      order,
      account: overview.account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/payments/orders/confirm", (req, res) => {
  try {
    const payload = paymentConfirmSchema.parse(req.body);
    const result = markPaymentOrderPaid(payload.userId, payload.orderId);
    const overview = getCreditOverview(payload.userId);
    res.json({
      ok: true,
      order: result.order,
      account: result.account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/payments/orders/cancel", (req, res) => {
  try {
    const payload = paymentConfirmSchema.parse(req.body);
    const order = cancelPaymentOrder(payload.userId, payload.orderId);
    const overview = getCreditOverview(payload.userId);
    res.json({
      ok: true,
      order,
      account: overview.account,
      pricingRules: overview.pricingRules,
      creditPackages: overview.creditPackages,
      transactions: overview.transactions,
      paymentOrders: overview.paymentOrders,
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/jobs", upload.single("paperFile"), async (req, res) => {
  try {
    const parsedRequest = await parseIncomingJobRequest(req);
    const result = await createJob(parsedRequest.userId, parsedRequest.jobType, parsedRequest.paper);
    const job = {
      ...result.job,
      deliverables: result.job.deliverables.map((item) => {
        if (!item.path) {
          return item;
        }
        const relativePath = path.relative(artifactRoot, item.path).replace(/\\/g, "/");
        if (relativePath.startsWith("..")) {
          return item;
        }
        return {
          ...item,
          downloadUrl: `/generated/${relativePath}`,
        };
      }),
    };
    res.json({
      ok: true,
      result: {
        ...result,
        job,
      },
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/upload", upload.single("file"), async (req, res) => {
  try {
    const uploadedFile = req.file;
    if (!uploadedFile) {
      res.status(400).json({
        ok: false,
        error: "No file uploaded.",
      });
      return;
    }

    const parsedDocument = await parseUploadedDocument(uploadedFile.originalname, uploadedFile.buffer);
    const sourceFilePath = await persistUploadedFile(uploadedFile.originalname, uploadedFile.buffer);
    const paper = mergeParsedDocumentWithOverrides(parsedDocument, {
      sourceFilePath,
    });

    res.json({
      ok: true,
      paper,
      parsed: {
        title: paper.title,
        abstract: paper.abstract,
        language: paper.language,
        highlights: paper.highlights ?? [],
        sourceFileName: paper.sourceFileName,
        sourceFileType: paper.sourceFileType,
      },
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/tasks", async (req, res) => {
  try {
    const input = req.body as {
      toolId?: string;
      jobType?: JobType;
      userId?: string;
      message?: string;
      paper?: Partial<PaperInput>;
      posterOptions?: Partial<NonNullable<PaperInput["posterOptions"]>>;
      language?: "zh-CN" | "en";
    };

    const userId = input.userId?.trim() || "demo-user";
    const language = input.language === "en" ? "en" : "zh-CN";
    const jobType = input.jobType ?? (input.toolId ? mapFrontendToolToJobType(input.toolId) : undefined);
    if (!jobType) {
      throw new Error("Missing jobType or toolId.");
    }

    const paper =
      input.paper && input.paper.title
        ? ({
            ...input.paper,
            language: input.paper.language ?? language,
          } as PaperInput)
        : paperFromPrompt(input.message ?? "", language);
    const mergedPosterOptions = {
      ...(input.paper?.posterOptions ?? {}),
      ...(input.posterOptions ?? {}),
    };
    if (Object.keys(mergedPosterOptions).length > 0) {
      paper.posterOptions = {
        ...paper.posterOptions,
        ...mergedPosterOptions,
      };
    }

    const task = await createGenerationTask(userId, jobType, paper);
    res.status(202).json({
      ok: true,
      task: normalizeTaskForClient(req, task),
    });
  } catch (error) {
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.post("/api/generate-poster", async (req, res) => {
  await handleGenerateRequest(req, res, mapFrontendToolToJobType("poster"));
});

app.post("/api/generate-ppt", async (req, res) => {
  await handleGenerateRequest(req, res, mapFrontendToolToJobType("ppt"));
});

app.post("/api/generate-article", async (req, res) => {
  await handleGenerateRequest(req, res, mapFrontendToolToJobType("article"));
});

app.post("/api/generate-xiaohongshu", async (req, res) => {
  await handleGenerateRequest(req, res, mapFrontendToolToJobType("xiaohongshu"));
});

app.listen(config.port, () => {
  console.log(`SciPoster backend listening on http://localhost:${config.port}`);
});
