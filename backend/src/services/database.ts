import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "../config.js";

type LegacyAuthStore = {
  users?: Array<{
    userId: string;
    email: string;
    username: string;
    passwordHash: string;
    salt: string;
    createdAt: string;
    updatedAt: string;
    lastLoginAt?: string;
  }>;
  sessions?: Array<{
    token: string;
    userId: string;
    createdAt: string;
    expiresAt: string;
  }>;
};

const databasePath = path.resolve(process.cwd(), config.databasePath);
const databaseDir = path.dirname(databasePath);
fs.mkdirSync(databaseDir, { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS credit_accounts (
    user_id TEXT PRIMARY KEY,
    balance INTEGER NOT NULL,
    frozen INTEGER NOT NULL,
    available INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS credit_transactions (
    transaction_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    frozen_after INTEGER NOT NULL,
    remark TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_orders (
    order_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    package_id TEXT NOT NULL,
    package_name TEXT NOT NULL,
    amount_cny INTEGER NOT NULL,
    credits INTEGER NOT NULL,
    payment_method TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    paid_at TEXT
  );

  CREATE TABLE IF NOT EXISTS job_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    job_type TEXT NOT NULL,
    title TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    credits_charged INTEGER NOT NULL,
    language TEXT,
    result_json TEXT,
    downloads_json TEXT
  );

  CREATE TABLE IF NOT EXISTS credit_reservations (
    reservation_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    job_type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_credit_transactions_user_id ON credit_transactions(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_payment_orders_user_id ON payment_orders(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_job_history_user_id ON job_history(user_id, created_at DESC);
`);

try {
  db.exec("ALTER TABLE job_history ADD COLUMN result_json TEXT");
} catch {}

try {
  db.exec("ALTER TABLE job_history ADD COLUMN downloads_json TEXT");
} catch {}

function migrateLegacyAuthData(): void {
  const row = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  if (row.count > 0) {
    return;
  }

  const legacyPath = path.resolve(process.cwd(), config.authDataPath);
  if (!fs.existsSync(legacyPath)) {
    return;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(legacyPath, "utf8")) as LegacyAuthStore;
    const users = Array.isArray(parsed.users) ? parsed.users : [];
    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    const insertUser = db.prepare(`
      INSERT OR IGNORE INTO users (
        user_id, email, username, password_hash, salt, created_at, updated_at, last_login_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertSession = db.prepare(`
      INSERT OR IGNORE INTO sessions (token, user_id, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `);

    withTransaction(() => {
      for (const user of users) {
        insertUser.run(
          user.userId,
          user.email,
          user.username,
          user.passwordHash,
          user.salt,
          user.createdAt,
          user.updatedAt,
          user.lastLoginAt ?? null,
        );
      }
      for (const session of sessions) {
        insertSession.run(session.token, session.userId, session.createdAt, session.expiresAt);
      }
    });
  } catch {
    // Ignore legacy migration failures and continue with an empty database.
  }
}

migrateLegacyAuthData();

export function getDatabase(): DatabaseSync {
  return db;
}

export function getDatabasePath(): string {
  return databasePath;
}

export function withTransaction<T>(work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore rollback failures after the original error.
    }
    throw error;
  }
}
