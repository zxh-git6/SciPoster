import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import type { BillingSummary, CreditAccountSnapshot, JobResult, JobType, PaperInput } from "../types.js";
import {
  buildFastClawJobResultFromOutput,
  copyFastClawArtifactsToWebRoot,
} from "../providers/fastclawProvider.js";
import { artifactRoot, attachRenderedArtifacts } from "./artifactRenderer.js";
import {
  confirmReservedCredits,
  getCreditOverview,
  recordJobHistory,
  releaseReservedCredits,
  reserveCredits,
} from "./creditService.js";

type TaskStatus = "queued" | "running" | "succeeded" | "failed";

export interface GenerationTaskSnapshot {
  taskId: string;
  userId: string;
  jobType: JobType;
  title: string;
  status: TaskStatus;
  percent: number;
  stage: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  previewUrl?: string;
  result?: JobResult;
  downloads?: Array<{ name: string; format: string; url?: string }>;
  error?: string;
  billing?: BillingSummary;
  account?: CreditAccountSnapshot;
}

type CommandStep = {
  cmd: string;
  args: string[];
  timeoutMs?: number;
};

type SkillContext = {
  workspaceDir: string;
  outputDir: string;
  skillDir: string;
  pythonExe: string;
  paper: PaperInput;
};

type SkillConfig = {
  agentId: string;
  skillDirName: string;
  progressFileName: string;
  scriptChain: (ctx: SkillContext) => CommandStep[];
  fallbackGlobalSkillDirName?: string;
};

type InternalTask = GenerationTaskSnapshot & {
  paper: PaperInput;
  reservationId: string;
  outputDir: string;
  workspaceDir: string;
  progressFile: string;
  progressTimer?: NodeJS.Timeout;
};

const tasks = new Map<string, InternalTask>();

const FASTCLAW_HOME = path.resolve("D:/SciPoster/fastclaw-home-fixed");
const AGENTS_ROOT = path.join(FASTCLAW_HOME, "agents");
const GLOBAL_SKILLS_ROOT = path.join(config.fastclawWorkspaceRoot ?? path.join(FASTCLAW_HOME, "workspaces"), "_global", "skills");
const GENERATED_RUNS_ROOT = path.resolve("D:/SciPoster/backend/generated/fastclaw-runs");
const WEB_ADAPTER_SKILLS_ROOT = path.resolve("D:/SciPoster/backend/fastclaw-web-adapters");

const skillConfig: Record<JobType, SkillConfig> = {
  poster: {
    agentId: config.fastclawPosterAgentId ?? "agt_f6c97456d360089a89",
    skillDirName: "academic-poster-fastclaw-upload",
    progressFileName: "poster-progress.json",
    scriptChain: ({ workspaceDir, outputDir, skillDir, pythonExe, paper }) => [
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "prepare_workspace_inputs.py"), "--workspace", workspaceDir, "--output", path.join(outputDir, "workspace-inputs.json")],
      },
      {
        cmd: pythonExe,
        args: [
          path.join(skillDir, "scripts", "run_academic_poster_pipeline.py"),
          "--workspace",
          workspaceDir,
          "--input",
          path.join(outputDir, "workspace-inputs.json"),
          "--output-dir",
          outputDir,
          "--style",
          paper.posterOptions?.style ?? "classic-blue",
          "--template",
          paper.posterOptions?.templateId ?? "conference-classic",
        ],
      },
    ],
  },
  slides: {
    agentId: config.fastclawSlidesAgentId ?? "agt_61b6142fc55b5abc06",
    skillDirName: "slides-fastclaw-upload",
    progressFileName: "slides-progress.json",
    scriptChain: ({ workspaceDir, outputDir, skillDir, pythonExe }) => [
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "run_academic_slides_pipeline.py"), "--workspace", workspaceDir, "--input", path.join(outputDir, "parsed-paper.json"), "--output-dir", outputDir],
        timeoutMs: 12 * 60 * 1000,
      },
    ],
  },
  popular_article: {
    agentId: config.fastclawPopularArticleAgentId ?? "agt_4f85db24506036a386",
    skillDirName: "popular-article-fastclaw-upload-fixed",
    fallbackGlobalSkillDirName: "popular-article-fastclaw-upload",
    progressFileName: "popular-article-progress.json",
    scriptChain: ({ workspaceDir, outputDir, skillDir, pythonExe }) => [
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "prepare_workspace_inputs.py"), "--workspace", workspaceDir, "--output", path.join(outputDir, "workspace-inputs.json")],
      },
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "parse_paper.py"), "--input", path.join(outputDir, "workspace-inputs.json"), "--output-dir", outputDir],
      },
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "run_popular_article_pipeline.py"), "--workspace", workspaceDir, "--input", path.join(outputDir, "parsed-paper.json"), "--output-dir", outputDir],
      },
    ],
  },
  xiaohongshu: {
    agentId: config.fastclawXiaohongshuAgentId ?? "agt_dc123cbb5623a46dd9",
    skillDirName: "xhs-fastclaw-upload-local",
    progressFileName: "xhs-progress.json",
    scriptChain: ({ workspaceDir, outputDir, skillDir, pythonExe }) => [
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "prepare_workspace_inputs.py"), "--workspace", workspaceDir, "--output", path.join(outputDir, "workspace-inputs.json")],
      },
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "parse_paper.py"), "--input", path.join(outputDir, "workspace-inputs.json"), "--output-dir", outputDir],
      },
      {
        cmd: pythonExe,
        args: [path.join(skillDir, "scripts", "run_xhs_pipeline.py"), "--workspace", workspaceDir, "--input", path.join(outputDir, "parsed-paper.json"), "--output-dir", outputDir],
      },
    ],
  },
};

function now(): string {
  return new Date().toISOString();
}

function sanitizeName(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "paper";
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function resolveSkillDir(jobType: JobType): Promise<string> {
  const cfg = skillConfig[jobType];
  const adapterCandidates = [cfg.skillDirName, cfg.fallbackGlobalSkillDirName].filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
  for (const adapterName of adapterCandidates) {
    const adapterSkillDir = path.join(WEB_ADAPTER_SKILLS_ROOT, adapterName);
    const adapterScriptsDir = path.join(adapterSkillDir, "scripts");
    if (await pathExists(adapterScriptsDir)) {
      return adapterSkillDir;
    }
  }

  const agentSkillDir = path.join(AGENTS_ROOT, cfg.agentId, "agent", "skills", cfg.skillDirName);
  const agentScriptsDir = path.join(agentSkillDir, "scripts");
  if (await pathExists(agentScriptsDir)) {
    return agentSkillDir;
  }

  if (cfg.fallbackGlobalSkillDirName) {
    const globalSkillDir = path.join(GLOBAL_SKILLS_ROOT, cfg.fallbackGlobalSkillDirName);
    const globalScriptsDir = path.join(globalSkillDir, "scripts");
    if (await pathExists(globalScriptsDir)) {
      return globalSkillDir;
    }
  }

  throw new Error(`No runnable FastClaw skill directory found for "${jobType}".`);
}

function getPythonExe(): string {
  return process.platform === "win32" ? "python" : "python3";
}

function buildHistoryDownloads(job: JobResult): Array<{ name: string; format: string; url?: string }> {
  return job.deliverables
    .filter((item) => item.path || item.downloadUrl)
    .map((item) => {
      let url = item.downloadUrl;
      if (!url && item.path) {
        const relativePath = path.relative(artifactRoot, item.path).replace(/\\/g, "/");
        if (!relativePath.startsWith("..")) {
          url = `/generated/${relativePath}`;
        }
      }
      return {
        name: item.name,
        format: item.format,
        url,
      };
    });
}

async function writeWorkspaceInputFiles(task: InternalTask): Promise<void> {
  await fs.mkdir(task.workspaceDir, { recursive: true });
  await fs.mkdir(task.outputDir, { recursive: true });

  if (task.paper.sourceFilePath) {
    const sourceExt = path.extname(task.paper.sourceFilePath) || ".bin";
    const baseName = task.paper.sourceFileName || `${sanitizeName(task.paper.title)}${sourceExt}`;
    const targetPath = path.join(task.workspaceDir, baseName);
    await fs.copyFile(task.paper.sourceFilePath, targetPath);
  } else {
    const fallbackPath = path.join(task.workspaceDir, "paper.txt");
    await fs.writeFile(
      fallbackPath,
      [task.paper.title, "", task.paper.abstract || "", "", task.paper.pdfText || ""].join("\n"),
      "utf8",
    );
  }
}

function spawnCommand(cmd: string, args: string[], cwd: string, timeoutMs = 10 * 60 * 1000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        FASTCLAW_HOME,
        FASTCLAW_WORKSPACE_ROOT: config.fastclawWorkspaceRoot ?? "",
        PYTHONUTF8: "1",
      },
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(
        new Error(
          [
            `Command timed out after ${Math.round(timeoutMs / 1000)}s`,
            `Command: ${cmd} ${args.join(" ")}`,
            stdout.trim() ? `stdout:\n${stdout.trim()}` : "",
            stderr.trim() ? `stderr:\n${stderr.trim()}` : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        ),
      );
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new Error(
          [
            error.message,
            `Command: ${cmd} ${args.join(" ")}`,
            stdout.trim() ? `stdout:\n${stdout.trim()}` : "",
            stderr.trim() ? `stderr:\n${stderr.trim()}` : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        ),
      );
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          [
            `Command failed with exit code ${code}`,
            `Command: ${cmd} ${args.join(" ")}`,
            stdout.trim() ? `stdout:\n${stdout.trim()}` : "",
            stderr.trim() ? `stderr:\n${stderr.trim()}` : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        ),
      );
    });
  });
}

function getPreviewUrlFromPath(filePath: string | undefined, task: InternalTask): string | undefined {
  if (!filePath) return undefined;
  const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(task.outputDir, filePath);
  const taskRelativePath = path.relative(GENERATED_RUNS_ROOT, absolutePath).replace(/\\/g, "/");
  if (!taskRelativePath.startsWith("..")) {
    return `/task-artifacts/${taskRelativePath}`;
  }
  const relativePath = path.relative(artifactRoot, absolutePath).replace(/\\/g, "/");
  if (!relativePath.startsWith("..")) {
    return `/generated/${relativePath}`;
  }
  return undefined;
}

async function refreshTaskProgress(task: InternalTask): Promise<void> {
  try {
    const raw = await fs.readFile(task.progressFile, "utf8");
    const progress = JSON.parse(raw) as Record<string, unknown>;
    const activeIndex = Number(progress.active_index ?? 0);
    const total = Math.max(Number(progress.total ?? 1), 1);
    const derived = Math.min(99, Math.max(5, Math.round(((activeIndex + 1) / total) * 100)));
    task.percent = task.status === "succeeded" ? 100 : derived;
    task.stage = typeof progress.current === "string" && progress.current.trim() ? progress.current : task.stage;
    task.note = typeof progress.note === "string" && progress.note.trim() ? progress.note : task.note;
    const previewPathCandidates = [
      progress.preview_html,
      progress.preview_png,
      progress.png,
      progress.html,
    ].filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    for (const previewPath of previewPathCandidates) {
      const previewUrl = getPreviewUrlFromPath(previewPath, task);
      if (previewUrl) {
        task.previewUrl = previewUrl;
        break;
      }
    }
    task.updatedAt = now();
  } catch {
    // progress file may not exist yet
  }
}

function startProgressPolling(task: InternalTask): void {
  task.progressTimer = setInterval(() => {
    void refreshTaskProgress(task);
  }, 1500);
}

function stopProgressPolling(task: InternalTask): void {
  if (task.progressTimer) {
    clearInterval(task.progressTimer);
    task.progressTimer = undefined;
  }
}

async function finalizeTaskSuccess(task: InternalTask): Promise<void> {
  const result = await buildFastClawJobResultFromOutput(task.jobType, task.outputDir);
  const copied = await copyFastClawArtifactsToWebRoot(result, artifactRoot);
  const job = await attachRenderedArtifacts(copied, task.paper);
  const account = confirmReservedCredits(task.userId, task.reservationId, task.taskId);
  const downloads = buildHistoryDownloads(job);
  task.status = "succeeded";
  task.percent = 100;
  task.stage = "Done";
  task.note = "Generation completed. Preview and downloadable files are ready.";
  task.result = job;
  task.downloads = downloads;
  task.account = account;
  if (!task.previewUrl) {
    const previewDeliverable = downloads.find((item) => /preview\.(html|png|jpg|jpeg|svg)$/i.test(item.name));
    task.previewUrl = previewDeliverable?.url;
  }
  task.updatedAt = now();

  recordJobHistory({
    userId: task.userId,
    jobId: task.taskId,
    jobType: task.jobType,
    title: task.title,
    provider: "fastclaw",
    status: "succeeded",
    summary: job.summary,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    creditsCharged: task.billing?.creditsCharged ?? 0,
    language: task.paper.language,
    result: job,
    downloads,
  });
}

async function finalizeTaskFailure(task: InternalTask, error: unknown): Promise<void> {
  task.status = "failed";
  task.error = error instanceof Error ? error.message : "Generation failed.";
  task.note = task.error;
  task.updatedAt = now();
  releaseReservedCredits(task.userId, task.reservationId, undefined, task.error);
  task.account = getCreditOverview(task.userId).account;

  recordJobHistory({
    userId: task.userId,
    jobId: task.taskId,
    jobType: task.jobType,
    title: task.title,
    provider: "fastclaw",
    status: "failed",
    summary: task.error,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    creditsCharged: task.billing?.creditsCharged ?? 0,
    language: task.paper.language,
  });
}

async function runTask(task: InternalTask): Promise<void> {
  try {
    task.status = "running";
    task.percent = 5;
    task.stage = "Preparing workspace";
    task.note = "Preparing paper files and local FastClaw workspace.";
    task.updatedAt = now();

    await writeWorkspaceInputFiles(task);
    const skillDir = await resolveSkillDir(task.jobType);
    startProgressPolling(task);

    const cfg = skillConfig[task.jobType];
    const scriptSteps = cfg.scriptChain({
      workspaceDir: task.workspaceDir,
      outputDir: task.outputDir,
      skillDir,
      pythonExe: getPythonExe(),
      paper: task.paper,
    });

    for (const step of scriptSteps) {
      await spawnCommand(step.cmd, step.args, task.workspaceDir, step.timeoutMs);
      await refreshTaskProgress(task);
    }

    await finalizeTaskSuccess(task);
  } catch (error) {
    await finalizeTaskFailure(task, error);
  } finally {
    stopProgressPolling(task);
  }
}

function stripInternalFields(task: InternalTask): GenerationTaskSnapshot {
  const {
    paper: _paper,
    reservationId: _reservationId,
    outputDir: _outputDir,
    workspaceDir: _workspaceDir,
    progressFile: _progressFile,
    progressTimer: _progressTimer,
    ...rest
  } = task;
  return rest;
}

export function getGenerationTask(taskId: string): GenerationTaskSnapshot | undefined {
  const task = tasks.get(taskId);
  return task ? stripInternalFields(task) : undefined;
}

export function listGenerationTasks(userId: string): GenerationTaskSnapshot[] {
  return Array.from(tasks.values())
    .filter((task) => task.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(stripInternalFields);
}

export async function createGenerationTask(
  userId: string,
  jobType: JobType,
  paper: PaperInput,
): Promise<GenerationTaskSnapshot> {
  await fs.mkdir(GENERATED_RUNS_ROOT, { recursive: true });

  const billing = reserveCredits(userId, jobType);
  const taskId = `${jobType}-${randomUUID()}`;
  const createdAt = now();
  const workspaceDir = path.join(GENERATED_RUNS_ROOT, taskId);
  const outputDir = path.join(workspaceDir, "output");
  const progressFile = path.join(outputDir, skillConfig[jobType].progressFileName);

  const task: InternalTask = {
    taskId,
    userId,
    jobType,
    title: paper.title,
    paper,
    status: "queued",
    percent: 0,
    stage: "Queued",
    note: "Task created. Waiting to start.",
    createdAt,
    updatedAt: createdAt,
    reservationId: billing.reservationId,
    billing,
    outputDir,
    workspaceDir,
    progressFile,
  };

  tasks.set(taskId, task);
  void runTask(task);
  return stripInternalFields(task);
}
