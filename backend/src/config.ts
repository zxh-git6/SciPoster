import dotenv from "dotenv";

dotenv.config();

export interface AppConfig {
  port: number;
  authDataPath: string;
  databasePath: string;
  fastclawBaseUrl?: string;
  fastclawApiKey?: string;
  fastclawEndUser?: string;
  fastclawDefaultModel?: string;
  fastclawTimeoutMs: number;
  fastclawWorkspaceRoot?: string;
  fastclawPosterAgentId?: string;
  fastclawSlidesAgentId?: string;
  fastclawPopularArticleAgentId?: string;
  fastclawXiaohongshuAgentId?: string;
  posterProvider: "stub" | "paper2poster" | "fastclaw" | "local";
  slidesProvider: "stub" | "pptagent" | "fastclaw" | "local";
  articleProvider: "stub" | "fastclaw" | "local";
  socialProvider: "stub" | "fastclaw" | "local";
}

export const config: AppConfig = {
  port: Number(process.env.PORT ?? 8787),
  authDataPath: process.env.AUTH_DATA_PATH ?? "./data/auth.db.json",
  databasePath: process.env.DATABASE_PATH ?? "./data/sciposter.db",
  fastclawBaseUrl: process.env.FASTCLAW_BASE_URL,
  fastclawApiKey: process.env.FASTCLAW_API_KEY,
  fastclawEndUser: process.env.FASTCLAW_END_USER,
  fastclawDefaultModel: process.env.FASTCLAW_MODEL ?? "fastclaw-router",
  fastclawTimeoutMs: Number(process.env.FASTCLAW_TIMEOUT_MS ?? 120000),
  fastclawWorkspaceRoot: process.env.FASTCLAW_WORKSPACE_ROOT ?? "D:/SciPoster/fastclaw-home-fixed/workspaces",
  fastclawPosterAgentId: process.env.FASTCLAW_POSTER_AGENT_ID,
  fastclawSlidesAgentId: process.env.FASTCLAW_SLIDES_AGENT_ID,
  fastclawPopularArticleAgentId: process.env.FASTCLAW_POPULAR_ARTICLE_AGENT_ID,
  fastclawXiaohongshuAgentId: process.env.FASTCLAW_XIAOHONGSHU_AGENT_ID,
  posterProvider: (process.env.POSTER_PROVIDER as AppConfig["posterProvider"]) ?? "stub",
  slidesProvider: (process.env.SLIDES_PROVIDER as AppConfig["slidesProvider"]) ?? "stub",
  articleProvider: (process.env.ARTICLE_PROVIDER as AppConfig["articleProvider"]) ?? "stub",
  socialProvider: (process.env.SOCIAL_PROVIDER as AppConfig["socialProvider"]) ?? "stub",
};
