import type {
  AppState,
  AuthSession,
  AuthUser,
  CreditAccount,
  CreditPackage,
  CreditTransaction,
  FastClawWorkspaceFile,
  JobHistoryItem,
  JobResult,
  JobType,
  LanguageCode,
  PaperInput,
  PaymentOrder,
  PricingRule,
} from "./types";

type OverviewResponse = {
  ok: boolean;
  account?: CreditAccount;
  pricingRules?: PricingRule[];
  creditPackages?: CreditPackage[];
  transactions?: CreditTransaction[];
  paymentOrders?: PaymentOrder[];
  error?: unknown;
};

type AuthResponse = OverviewResponse & {
  token?: string;
  user?: AuthUser;
};

type HistoryResponse = {
  ok: boolean;
  history?: JobHistoryItem[];
  error?: unknown;
};

type JobResponse = {
  ok: boolean;
  result?: {
    job: JobResult;
    billing: {
      creditsCharged: number;
    };
    account: CreditAccount;
  };
  error?: unknown;
};

const baseUrl = "http://localhost:8787";

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function toErrorMessage(error: unknown): string {
  return typeof error === "string" ? error : "请求失败，请稍后重试。";
}

function authHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const api = {
  baseUrl,
  fastclawBaseUrl: "http://localhost:18954",
  async health(): Promise<boolean> {
    const response = await fetch(`${baseUrl}/health`);
    return response.ok;
  },
  async register(email: string, username: string, password: string): Promise<AuthResponse> {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, username, password }),
    });
    return readJson<AuthResponse>(response);
  },
  async login(account: string, password: string): Promise<AuthResponse> {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account, password }),
    });
    return readJson<AuthResponse>(response);
  },
  async me(token: string): Promise<AuthResponse> {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: authHeaders(token),
    });
    return readJson<AuthResponse>(response);
  },
  async credits(userId: string): Promise<OverviewResponse> {
    const response = await fetch(`${baseUrl}/api/credits/${userId}`);
    return readJson<OverviewResponse>(response);
  },
  async history(userId: string): Promise<HistoryResponse> {
    const response = await fetch(`${baseUrl}/api/jobs/history/${userId}`);
    return readJson<HistoryResponse>(response);
  },
  async createJob(userId: string, jobType: JobType, paper: PaperInput): Promise<JobResponse> {
    const hasFile = Boolean(paper.file);
    const response = await fetch(`${baseUrl}/api/jobs`, {
      method: "POST",
      headers: hasFile ? undefined : { "Content-Type": "application/json" },
      body: hasFile
        ? (() => {
            const formData = new FormData();
            formData.set("userId", userId);
            formData.set("jobType", jobType);
            formData.set("title", paper.title);
            if (paper.abstract) formData.set("abstract", paper.abstract);
            if (paper.pdfUrl) formData.set("pdfUrl", paper.pdfUrl);
            if (paper.pdfText) formData.set("pdfText", paper.pdfText);
            if (paper.highlights?.length) formData.set("highlights", paper.highlights.join("\n"));
            if (paper.audience) formData.set("audience", paper.audience);
            if (paper.language) formData.set("language", paper.language);
            if (paper.file) formData.set("paperFile", paper.file);
            return formData;
          })()
        : JSON.stringify({
            userId,
            jobType,
            paper: {
              title: paper.title,
              abstract: paper.abstract,
              pdfUrl: paper.pdfUrl,
              pdfText: paper.pdfText,
              highlights: paper.highlights,
              audience: paper.audience,
              language: paper.language,
            },
          }),
    });
    return readJson<JobResponse>(response);
  },
  async uploadToFastClawWorkspace(
    agentId: string,
    sessionId: string,
    file: File,
  ): Promise<{ ok: boolean; files: Array<{ name: string; size: number }>; verified: boolean; visiblePaths: string[] }> {
    const formData = new FormData();
    formData.append("file", file, file.name);
    const response = await fetch(
      `${this.fastclawBaseUrl}/api/agents/${encodeURIComponent(agentId)}/files?sessionId=${encodeURIComponent(sessionId)}`,
      {
        method: "POST",
        body: formData,
        credentials: "include",
      },
    );
    const payload = await readJson<{ ok: boolean; files: Array<{ name: string; size: number }> }>(response);
    const visiblePaths: string[] = [];
    let verified = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const listed = await this.listFastClawWorkspaceFiles(agentId, sessionId);
      const files = listed.files ?? [];
      visiblePaths.splice(0, visiblePaths.length, ...files.map((item) => item.path));
      verified = files.some((item) => item.path.endsWith(`/${file.name}`) || item.path.endsWith(`\\${file.name}`) || item.path === file.name);
      if (verified) break;
      await new Promise((resolve) => window.setTimeout(resolve, 800 * (attempt + 1)));
    }
    return { ...payload, verified, visiblePaths };
  },
  async listFastClawWorkspaceFiles(agentId: string, sessionId: string): Promise<{ files: FastClawWorkspaceFile[] }> {
    const response = await fetch(
      `${this.fastclawBaseUrl}/api/agents/${encodeURIComponent(agentId)}/files?sessionId=${encodeURIComponent(sessionId)}`,
      {
        credentials: "include",
      },
    );
    return readJson<{ files: FastClawWorkspaceFile[] }>(response);
  },
  async createOrder(userId: string, packageId: string, paymentMethod: "wechat" | "alipay" | "bank_card") {
    const response = await fetch(`${baseUrl}/api/payments/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, packageId, paymentMethod }),
    });
    return readJson<OverviewResponse & { order?: PaymentOrder }>(response);
  },
  async refreshState(userId: string): Promise<Partial<AppState>> {
    const [credits, history] = await Promise.all([this.credits(userId), this.history(userId)]);
    if (!credits.ok || !history.ok) {
      throw new Error("刷新状态失败。");
    }
    return {
      account: credits.account,
      pricingRules: credits.pricingRules ?? [],
      creditPackages: credits.creditPackages ?? [],
      transactions: credits.transactions ?? [],
      paymentOrders: credits.paymentOrders ?? [],
      history: history.history ?? [],
    };
  },
  toSession(payload: AuthResponse): AuthSession | null {
    if (!payload.ok || !payload.token || !payload.user) {
      return null;
    }
    return {
      token: payload.token,
      user: payload.user,
    };
  },
  errorMessage(error: unknown): string {
    return toErrorMessage(error);
  },
  defaultLanguage: "zh-CN" as LanguageCode,
};
