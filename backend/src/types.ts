export const jobTypes = [
  "poster",
  "slides",
  "popular_article",
  "xiaohongshu",
] as const;

export type JobType = (typeof jobTypes)[number];

export interface PaperInput {
  title: string;
  abstract?: string;
  pdfUrl?: string;
  pdfText?: string;
  sourceFileName?: string;
  sourceFileType?: "pdf" | "doc" | "docx" | "txt";
  sourceFilePath?: string;
  extractedImages?: Array<{
    name: string;
    contentType: string;
    dataBase64: string;
  }>;
  highlights?: string[];
  audience?: string;
  language?: "zh-CN" | "en";
  posterOptions?: {
    templateId?: string;
    style?: string;
  };
}

export interface AssetPlan {
  charts: string[];
  animations: string[];
  figures: string[];
}

export interface JobResult {
  jobType: JobType;
  provider: string;
  summary: string;
  outline: string[];
  assets: AssetPlan;
  deliverables: Array<{
    name: string;
    format: string;
    content: string;
    path?: string;
    downloadUrl?: string;
  }>;
  nextSteps: string[];
}

export interface BillingSummary {
  userId: string;
  creditsCharged: number;
  balanceBefore: number;
  balanceAfter: number;
  frozenBefore: number;
  frozenAfter: number;
  reservationId: string;
  pricingLabel: string;
}

export interface CreditAccountSnapshot {
  userId: string;
  balance: number;
  frozen: number;
  available: number;
  updatedAt: string;
}

export interface AuthUser {
  userId: string;
  email: string;
  username: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface AuthSession {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface JobHistoryItem {
  userId: string;
  jobId: string;
  jobType: JobType;
  title: string;
  provider: string;
  status: "succeeded" | "failed";
  summary: string;
  createdAt: string;
  updatedAt: string;
  creditsCharged: number;
  language?: "zh-CN" | "en";
  result?: JobResult;
  downloads?: Array<{
    name: string;
    format: string;
    url?: string;
  }>;
}

export interface PosterTemplateInfo {
  id: string;
  name: string;
  description: string;
  previewImage: string;
  previewImageFileName: string;
}
