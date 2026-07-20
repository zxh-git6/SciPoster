import { randomUUID } from "node:crypto";
import { getDatabase, withTransaction } from "./database.js";
import type { BillingSummary, CreditAccountSnapshot, JobHistoryItem, JobType } from "../types.js";

export type PricingRule = {
  jobType: JobType;
  credits: number;
  label: string;
};

export type CreditPackage = {
  packageId: string;
  name: string;
  credits: number;
  amountCny: number;
  badge?: string;
  description: string;
};

export type PaymentMethod = "wechat" | "alipay" | "bank_card";
export type PaymentOrderStatus = "pending" | "paid" | "cancelled";

export type PaymentOrder = {
  orderId: string;
  userId: string;
  packageId: string;
  packageName: string;
  amountCny: number;
  credits: number;
  paymentMethod: PaymentMethod;
  status: PaymentOrderStatus;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
};

type Reservation = {
  reservationId: string;
  userId: string;
  jobType: JobType;
  amount: number;
  createdAt: string;
};

type CreditTransaction = {
  transactionId: string;
  userId: string;
  type: "grant" | "reserve" | "consume" | "release" | "recharge";
  amount: number;
  balanceAfter: number;
  frozenAfter: number;
  remark: string;
  createdAt: string;
};

const db = getDatabase();

const pricingRules: PricingRule[] = [
  { jobType: "poster", credits: 30, label: "学术海报生成" },
  { jobType: "slides", credits: 40, label: "组会 PPT 生成" },
  { jobType: "popular_article", credits: 20, label: "公众号图文生成" },
  { jobType: "xiaohongshu", credits: 15, label: "小红书笔记生成" },
];

const creditPackages: CreditPackage[] = [
  {
    packageId: "starter",
    name: "入门包",
    credits: 200,
    amountCny: 19,
    badge: "新手常用",
    description: "适合首次体验、单次生成和轻量试用。",
  },
  {
    packageId: "growth",
    name: "进阶包",
    credits: 600,
    amountCny: 49,
    badge: "推荐",
    description: "适合连续生成海报、PPT 和图文内容。",
  },
  {
    packageId: "pro",
    name: "专业包",
    credits: 2000,
    amountCny: 99,
    badge: "高性价比",
    description: "适合团队演示、高频生成和历史内容留存。",
  },
];

function now(): string {
  return new Date().toISOString();
}

function mapAccount(row: Record<string, unknown>): CreditAccountSnapshot {
  return {
    userId: String(row.user_id),
    balance: Number(row.balance),
    frozen: Number(row.frozen),
    available: Number(row.available),
    updatedAt: String(row.updated_at),
  };
}

function mapTransaction(row: Record<string, unknown>): CreditTransaction {
  return {
    transactionId: String(row.transaction_id),
    userId: String(row.user_id),
    type: row.type as CreditTransaction["type"],
    amount: Number(row.amount),
    balanceAfter: Number(row.balance_after),
    frozenAfter: Number(row.frozen_after),
    remark: String(row.remark),
    createdAt: String(row.created_at),
  };
}

function mapPaymentOrder(row: Record<string, unknown>): PaymentOrder {
  return {
    orderId: String(row.order_id),
    userId: String(row.user_id),
    packageId: String(row.package_id),
    packageName: String(row.package_name),
    amountCny: Number(row.amount_cny),
    credits: Number(row.credits),
    paymentMethod: row.payment_method as PaymentMethod,
    status: row.status as PaymentOrderStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    paidAt: row.paid_at ? String(row.paid_at) : undefined,
  };
}

function mapReservation(row: Record<string, unknown>): Reservation {
  return {
    reservationId: String(row.reservation_id),
    userId: String(row.user_id),
    jobType: row.job_type as JobType,
    amount: Number(row.amount),
    createdAt: String(row.created_at),
  };
}

function mapJobHistory(row: Record<string, unknown>): JobHistoryItem {
  let result: JobHistoryItem["result"];
  let downloads: JobHistoryItem["downloads"];
  try {
    result = row.result_json ? (JSON.parse(String(row.result_json)) as JobHistoryItem["result"]) : undefined;
  } catch {
    result = undefined;
  }
  try {
    downloads = row.downloads_json ? (JSON.parse(String(row.downloads_json)) as JobHistoryItem["downloads"]) : undefined;
  } catch {
    downloads = undefined;
  }
  return {
    userId: String(row.user_id),
    jobId: String(row.job_id),
    jobType: row.job_type as JobType,
    title: String(row.title),
    provider: String(row.provider),
    status: row.status as "succeeded" | "failed",
    summary: String(row.summary),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    creditsCharged: Number(row.credits_charged),
    language: row.language ? (String(row.language) as "zh-CN" | "en") : undefined,
    result,
    downloads,
  };
}

function getAccountRow(userId: string): Record<string, unknown> | undefined {
  return db.prepare("SELECT * FROM credit_accounts WHERE user_id = ? LIMIT 1").get(userId) as
    | Record<string, unknown>
    | undefined;
}

function saveAccount(account: CreditAccountSnapshot): CreditAccountSnapshot {
  account.available = account.balance - account.frozen;
  account.updatedAt = now();
  db.prepare(`
    INSERT INTO credit_accounts (user_id, balance, frozen, available, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      balance = excluded.balance,
      frozen = excluded.frozen,
      available = excluded.available,
      updated_at = excluded.updated_at
  `).run(account.userId, account.balance, account.frozen, account.available, account.updatedAt);
  return account;
}

function appendTransaction(
  userId: string,
  input: Omit<CreditTransaction, "transactionId" | "userId" | "createdAt">,
): void {
  db.prepare(`
    INSERT INTO credit_transactions (
      transaction_id, user_id, type, amount, balance_after, frozen_after, remark, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), userId, input.type, input.amount, input.balanceAfter, input.frozenAfter, input.remark, now());
}

function ensureAccount(userId: string): CreditAccountSnapshot {
  const existing = getAccountRow(userId);
  if (existing) {
    return mapAccount(existing);
  }

  const created: CreditAccountSnapshot = {
    userId,
    balance: 50,
    frozen: 0,
    available: 50,
    updatedAt: now(),
  };

  withTransaction(() => {
    saveAccount(created);
    appendTransaction(userId, {
      type: "grant",
      amount: 50,
      balanceAfter: created.balance,
      frozenAfter: created.frozen,
      remark: "新用户注册赠送积分",
    });
  });

  return created;
}

function getOrders(userId: string): PaymentOrder[] {
  const rows = db
    .prepare("SELECT * FROM payment_orders WHERE user_id = ? ORDER BY created_at DESC")
    .all(userId) as Record<string, unknown>[];
  return rows.map(mapPaymentOrder);
}

function getTransactions(userId: string): CreditTransaction[] {
  const rows = db
    .prepare("SELECT * FROM credit_transactions WHERE user_id = ? ORDER BY created_at DESC")
    .all(userId) as Record<string, unknown>[];
  return rows.map(mapTransaction);
}

export function recordJobHistory(item: JobHistoryItem): void {
  withTransaction(() => {
    db.prepare(`
      INSERT INTO job_history (
        user_id, job_id, job_type, title, provider, status, summary, created_at, updated_at, credits_charged, language, result_json, downloads_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      item.userId,
      item.jobId,
      item.jobType,
      item.title,
      item.provider,
      item.status,
      item.summary,
      item.createdAt,
      item.updatedAt,
      item.creditsCharged,
      item.language ?? null,
      item.result ? JSON.stringify(item.result) : null,
      item.downloads ? JSON.stringify(item.downloads) : null,
    );

    db.prepare(`
      DELETE FROM job_history
      WHERE user_id = ?
        AND id NOT IN (
          SELECT id FROM job_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 20
        )
    `).run(item.userId, item.userId);
  });

}

export function getJobHistory(userId: string): JobHistoryItem[] {
  const rows = db
    .prepare("SELECT * FROM job_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 20")
    .all(userId) as Record<string, unknown>[];
  return rows.map(mapJobHistory);
}

export function renameJobHistoryItem(userId: string, jobId: string, title: string): JobHistoryItem {
  const normalizedTitle = title.trim();
  if (!normalizedTitle) {
    throw new Error("Title cannot be empty.");
  }

  const updatedAt = now();
  const result = db.prepare(
    "UPDATE job_history SET title = ?, updated_at = ? WHERE user_id = ? AND job_id = ?",
  ).run(normalizedTitle, updatedAt, userId, jobId);

  if (Number(result.changes ?? 0) < 1) {
    throw new Error("History item not found.");
  }

  const row = db
    .prepare("SELECT * FROM job_history WHERE user_id = ? AND job_id = ? LIMIT 1")
    .get(userId, jobId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new Error("History item not found.");
  }

  return mapJobHistory(row);
}

export function ensureDemoUser(userId: string, _nickname?: string): CreditAccountSnapshot {
  return ensureAccount(userId);
}

export function getCreditOverview(userId: string): {
  userId: string;
  account: CreditAccountSnapshot;
  pricingRules: PricingRule[];
  creditPackages: CreditPackage[];
  transactions: CreditTransaction[];
  paymentOrders: PaymentOrder[];
} {
  return {
    userId,
    account: ensureAccount(userId),
    pricingRules,
    creditPackages,
    transactions: getTransactions(userId),
    paymentOrders: getOrders(userId),
  };
}

export function rechargeCredits(userId: string, amount: number, remark?: string): CreditAccountSnapshot {
  const account = ensureAccount(userId);
  account.balance += amount;

  withTransaction(() => {
    saveAccount(account);
    appendTransaction(userId, {
      type: "recharge",
      amount,
      balanceAfter: account.balance,
      frozenAfter: account.frozen,
      remark: remark ?? "模拟充值",
    });
  });

  return ensureAccount(userId);
}

export function createPaymentOrder(
  userId: string,
  packageId: string,
  paymentMethod: PaymentMethod,
): PaymentOrder {
  ensureAccount(userId);
  const pkg = creditPackages.find((item) => item.packageId === packageId);
  if (!pkg) {
    throw new Error("Credit package not found.");
  }

  const order: PaymentOrder = {
    orderId: randomUUID(),
    userId,
    packageId: pkg.packageId,
    packageName: pkg.name,
    amountCny: pkg.amountCny,
    credits: pkg.credits,
    paymentMethod,
    status: "pending",
    createdAt: now(),
    updatedAt: now(),
  };

  db.prepare(`
    INSERT INTO payment_orders (
      order_id, user_id, package_id, package_name, amount_cny, credits, payment_method, status, created_at, updated_at, paid_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    order.orderId,
    order.userId,
    order.packageId,
    order.packageName,
    order.amountCny,
    order.credits,
    order.paymentMethod,
    order.status,
    order.createdAt,
    order.updatedAt,
    null,
  );

  return order;
}

export function markPaymentOrderPaid(
  userId: string,
  orderId: string,
): { order: PaymentOrder; account: CreditAccountSnapshot } {
  const row = db
    .prepare("SELECT * FROM payment_orders WHERE user_id = ? AND order_id = ? LIMIT 1")
    .get(userId, orderId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error("Payment order not found.");
  }

  const order = mapPaymentOrder(row);
  if (order.status !== "pending") {
    return { order, account: ensureAccount(userId) };
  }

  const account = ensureAccount(userId);
  account.balance += order.credits;
  order.status = "paid";
  order.paidAt = now();
  order.updatedAt = order.paidAt;

  withTransaction(() => {
    db.prepare(`
      UPDATE payment_orders
      SET status = ?, updated_at = ?, paid_at = ?
      WHERE order_id = ?
    `).run(order.status, order.updatedAt, order.paidAt ?? null, order.orderId);
    saveAccount(account);
    appendTransaction(userId, {
      type: "recharge",
      amount: order.credits,
      balanceAfter: account.balance,
      frozenAfter: account.frozen,
      remark: `${getPaymentMethodLabel(order.paymentMethod)}支付成功，${order.packageName} 已到账`,
    });
  });

  return { order, account: ensureAccount(userId) };
}

export function cancelPaymentOrder(userId: string, orderId: string): PaymentOrder {
  const row = db
    .prepare("SELECT * FROM payment_orders WHERE user_id = ? AND order_id = ? LIMIT 1")
    .get(userId, orderId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error("Payment order not found.");
  }

  const order = mapPaymentOrder(row);
  if (order.status === "paid") {
    throw new Error("Paid order cannot be cancelled.");
  }

  order.status = "cancelled";
  order.updatedAt = now();
  db.prepare("UPDATE payment_orders SET status = ?, updated_at = ? WHERE order_id = ?").run(
    order.status,
    order.updatedAt,
    order.orderId,
  );

  return order;
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case "wechat":
      return "微信";
    case "alipay":
      return "支付宝";
    case "bank_card":
      return "银行卡";
  }
}

export function reserveCredits(userId: string, jobType: JobType): BillingSummary {
  const account = ensureAccount(userId);
  const pricing = pricingRules.find((item) => item.jobType === jobType);

  if (!pricing) {
    throw new Error(`No pricing rule configured for job type "${jobType}".`);
  }

  if (account.available < pricing.credits) {
    throw new Error(`积分不足：当前可用 ${account.available}，${pricing.label} 需要 ${pricing.credits} 积分。`);
  }

  const reservationId = randomUUID();
  const createdAt = now();
  const balanceBefore = account.balance;
  const frozenBefore = account.frozen;
  account.frozen += pricing.credits;

  withTransaction(() => {
    saveAccount(account);
    db.prepare(`
      INSERT INTO credit_reservations (reservation_id, user_id, job_type, amount, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(reservationId, userId, jobType, pricing.credits, createdAt);
    appendTransaction(userId, {
      type: "reserve",
      amount: pricing.credits,
      balanceAfter: account.balance,
      frozenAfter: account.frozen,
      remark: `${pricing.label} 预扣积分`,
    });
  });

  return {
    userId,
    creditsCharged: pricing.credits,
    balanceBefore,
    balanceAfter: account.balance,
    frozenBefore,
    frozenAfter: account.frozen,
    reservationId,
    pricingLabel: pricing.label,
  };
}

export function confirmReservedCredits(
  userId: string,
  reservationId: string,
  _relatedJobId: string,
): CreditAccountSnapshot {
  const row = db
    .prepare("SELECT * FROM credit_reservations WHERE reservation_id = ? AND user_id = ? LIMIT 1")
    .get(reservationId, userId) as Record<string, unknown> | undefined;
  const account = ensureAccount(userId);

  if (!row) {
    return account;
  }

  const reservation = mapReservation(row);
  account.frozen = Math.max(0, account.frozen - reservation.amount);
  account.balance = Math.max(0, account.balance - reservation.amount);

  withTransaction(() => {
    saveAccount(account);
    db.prepare("DELETE FROM credit_reservations WHERE reservation_id = ?").run(reservationId);
    appendTransaction(userId, {
      type: "consume",
      amount: reservation.amount,
      balanceAfter: account.balance,
      frozenAfter: account.frozen,
      remark: `${reservation.jobType} 生成成功，确认扣费`,
    });
  });

  return ensureAccount(userId);
}

export function releaseReservedCredits(
  userId: string,
  reservationId: string,
  _relatedJobId: string | undefined,
  reason: string,
): CreditAccountSnapshot {
  const row = db
    .prepare("SELECT * FROM credit_reservations WHERE reservation_id = ? AND user_id = ? LIMIT 1")
    .get(reservationId, userId) as Record<string, unknown> | undefined;
  const account = ensureAccount(userId);

  if (!row) {
    return account;
  }

  const reservation = mapReservation(row);
  account.frozen = Math.max(0, account.frozen - reservation.amount);

  withTransaction(() => {
    saveAccount(account);
    db.prepare("DELETE FROM credit_reservations WHERE reservation_id = ?").run(reservationId);
    appendTransaction(userId, {
      type: "release",
      amount: reservation.amount,
      balanceAfter: account.balance,
      frozenAfter: account.frozen,
      remark: reason,
    });
  });

  return ensureAccount(userId);
}
