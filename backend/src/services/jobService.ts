import { config } from "../config.js";
import { runExternalProvider } from "../providers/externalProviders.js";
import { copyFastClawArtifactsToWebRoot, runFastClawProvider } from "../providers/fastclawProvider.js";
import { runLocalProvider } from "../providers/localProvider.js";
import { runStubProvider } from "../providers/stubProvider.js";
import { artifactRoot, attachRenderedArtifacts } from "./artifactRenderer.js";
import {
  confirmReservedCredits,
  releaseReservedCredits,
  reserveCredits,
  recordJobHistory,
} from "./creditService.js";
import type { BillingSummary, CreditAccountSnapshot, JobResult, JobType, PaperInput } from "../types.js";
import { randomUUID } from "node:crypto";
import path from "node:path";

function pickProvider(jobType: JobType): string {
  switch (jobType) {
    case "poster":
      return config.posterProvider;
    case "slides":
      return config.slidesProvider;
    case "popular_article":
      return config.articleProvider;
    case "xiaohongshu":
      return config.socialProvider;
  }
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

export async function createJob(
  userId: string,
  jobType: JobType,
  paper: PaperInput,
): Promise<{ job: JobResult; billing: BillingSummary; account: CreditAccountSnapshot }> {
  const reservation = reserveCredits(userId, jobType);
  const provider = pickProvider(jobType);
  let result: JobResult;

  try {
    if (provider === "stub") {
      result = await runStubProvider(jobType, paper);
      const job = await attachRenderedArtifacts(result, paper);
      recordJobHistory({
        userId,
        jobId: `${jobType}-${randomUUID()}`,
        jobType,
        title: paper.title,
        provider: job.provider,
        status: "succeeded",
        summary: job.summary,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        creditsCharged: reservation.creditsCharged,
        language: paper.language,
        result: job,
        downloads: buildHistoryDownloads(job),
      });
      const account = confirmReservedCredits(userId, reservation.reservationId, `${jobType}-${Date.now()}`);
      return { job, billing: reservation, account };
    }

    if (provider === "local") {
      result = await runLocalProvider(jobType, paper);
      const job = await attachRenderedArtifacts(result, paper);
      recordJobHistory({
        userId,
        jobId: `${jobType}-${randomUUID()}`,
        jobType,
        title: paper.title,
        provider: job.provider,
        status: "succeeded",
        summary: job.summary,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        creditsCharged: reservation.creditsCharged,
        language: paper.language,
        result: job,
        downloads: buildHistoryDownloads(job),
      });
      const account = confirmReservedCredits(userId, reservation.reservationId, `${jobType}-${Date.now()}`);
      return { job, billing: reservation, account };
    }

    if (provider === "fastclaw") {
      result = await runFastClawProvider(jobType, paper, {
        baseUrl: config.fastclawBaseUrl,
        apiKey: config.fastclawApiKey,
        endUser: config.fastclawEndUser,
        model: config.fastclawDefaultModel,
        timeoutMs: config.fastclawTimeoutMs,
        workspaceRoot: config.fastclawWorkspaceRoot,
        agentIds: {
          poster: config.fastclawPosterAgentId,
          slides: config.fastclawSlidesAgentId,
          popular_article: config.fastclawPopularArticleAgentId,
          xiaohongshu: config.fastclawXiaohongshuAgentId,
        },
      });
      const syncedFastClawJob = await copyFastClawArtifactsToWebRoot(result, artifactRoot);
      const job = await attachRenderedArtifacts(syncedFastClawJob, paper);
      recordJobHistory({
        userId,
        jobId: `${jobType}-${randomUUID()}`,
        jobType,
        title: paper.title,
        provider: job.provider,
        status: "succeeded",
        summary: job.summary,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        creditsCharged: reservation.creditsCharged,
        language: paper.language,
        result: job,
        downloads: buildHistoryDownloads(job),
      });
      const account = confirmReservedCredits(userId, reservation.reservationId, `${jobType}-${Date.now()}`);
      return { job, billing: reservation, account };
    }

    result = await runExternalProvider(provider, jobType, paper);
    const job = await attachRenderedArtifacts(result, paper);
    recordJobHistory({
      userId,
      jobId: `${jobType}-${randomUUID()}`,
      jobType,
      title: paper.title,
      provider: job.provider,
      status: "succeeded",
      summary: job.summary,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      creditsCharged: reservation.creditsCharged,
      language: paper.language,
      downloads: [],
    });
    const account = confirmReservedCredits(userId, reservation.reservationId, `${jobType}-${Date.now()}`);
    return { job, billing: reservation, account };
  } catch (error) {
    recordJobHistory({
      userId,
      jobId: `${jobType}-${randomUUID()}`,
      jobType,
      title: paper.title,
      provider,
      status: "failed",
      summary: error instanceof Error ? error.message : "Generation failed.",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      creditsCharged: reservation.creditsCharged,
      language: paper.language,
    });
    releaseReservedCredits(
      userId,
      reservation.reservationId,
      undefined,
      `${reservation.pricingLabel} 生成失败，已自动释放预扣积分`,
    );
    throw error;
  }
}
