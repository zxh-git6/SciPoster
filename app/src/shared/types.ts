export type JobType = "poster" | "slides" | "popular_article" | "xiaohongshu";

export type LanguageCode = "zh-CN" | "en";

export interface AuthUser {
  userId: string;
  email?: string;
  username: string;
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

export interface PaperInput {
  title: string;
  abstract?: string;
  pdfUrl?: string;
  pdfText?: string;
  highlights?: string[];
  audience?: string;
  language?: LanguageCode;
  file?: File | null;
}

export interface FastClawWorkspaceFile {
  path: string;
  size?: number;
  modTime?: number;
}

export interface JobResult {
  jobType: JobType;
  provider: string;
  summary: string;
  outline: string[];
  assets: {
    charts: string[];
    animations: string[];
    figures: string[];
  };
  deliverables: Array<{
    name: string;
    format: string;
    content: string;
    path?: string;
    downloadUrl?: string;
  }>;
  nextSteps: string[];
}

export interface CreditAccount {
  userId: string;
  balance: number;
  frozen: number;
  available: number;
  updatedAt: string;
}

export interface PricingRule {
  jobType: JobType;
  credits: number;
  label: string;
}

export interface CreditPackage {
  packageId: string;
  name: string;
  credits: number;
  amountCny: number;
  badge?: string;
  description: string;
}

export interface CreditTransaction {
  transactionId: string;
  type: "grant" | "reserve" | "consume" | "release" | "recharge";
  amount: number;
  balanceAfter: number;
  frozenAfter: number;
  relatedJobId?: string;
  paymentOrderId?: string;
  remark: string;
  createdAt: string;
}

export interface PaymentOrder {
  orderId: string;
  userId: string;
  packageId: string;
  packageName: string;
  amountCny: number;
  credits: number;
  paymentMethod: "wechat" | "alipay" | "bank_card";
  status: "pending" | "paid" | "cancelled";
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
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
  language?: LanguageCode;
}

export interface AppState {
  loggedIn: boolean;
  userId: string;
  nickname: string;
  token?: string;
  account?: CreditAccount;
  pricingRules: PricingRule[];
  creditPackages: CreditPackage[];
  transactions: CreditTransaction[];
  paymentOrders: PaymentOrder[];
  history: JobHistoryItem[];
  selectedJobType: JobType;
  selectedLanguage: LanguageCode;
}
