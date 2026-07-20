import { pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { getDatabase, getDatabasePath, withTransaction } from "./database.js";
import type { AuthSession, AuthUser } from "../types.js";

type PublicAuthUser = {
  userId: string;
  email: string;
  username: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
};

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const db = getDatabase();

function now(): string {
  return new Date().toISOString();
}

function normalizeAccount(account: string): string {
  return account.trim().toLowerCase();
}

function hashPassword(password: string, salt: string): string {
  return pbkdf2Sync(password, salt, 100000, 64, "sha512").toString("hex");
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

function stripSensitiveUser(user: AuthUser): PublicAuthUser {
  return {
    userId: user.userId,
    email: user.email,
    username: user.username,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function mapUserRow(row: Record<string, unknown>): AuthUser {
  return {
    userId: String(row.user_id),
    email: String(row.email),
    username: String(row.username),
    passwordHash: String(row.password_hash),
    salt: String(row.salt),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : undefined,
  };
}

function pruneExpiredSessions(): void {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now());
}

export function registerUser(input: {
  email: string;
  username: string;
  password: string;
}): { user: PublicAuthUser; token: string } {
  pruneExpiredSessions();
  const email = normalizeAccount(input.email);
  const username = input.username.trim();

  const existing = db
    .prepare("SELECT user_id FROM users WHERE email = ? OR lower(username) = lower(?) LIMIT 1")
    .get(email, username) as { user_id?: string } | undefined;

  if (existing?.user_id) {
    throw new Error("Email or username already exists.");
  }

  const createdAt = now();
  const user: AuthUser = {
    userId: randomUUID(),
    email,
    username,
    salt: randomBytes(16).toString("hex"),
    passwordHash: "",
    createdAt,
    updatedAt: createdAt,
  };
  user.passwordHash = hashPassword(input.password, user.salt);

  const session = createSession(user.userId);

  withTransaction(() => {
    db.prepare(`
      INSERT INTO users (
        user_id, email, username, password_hash, salt, created_at, updated_at, last_login_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      user.userId,
      user.email,
      user.username,
      user.passwordHash,
      user.salt,
      user.createdAt,
      user.updatedAt,
      null,
    );

    db.prepare(`
      INSERT INTO sessions (token, user_id, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(session.token, session.userId, session.createdAt, session.expiresAt);
  });

  return {
    user: stripSensitiveUser(user),
    token: session.token,
  };
}

export function loginUser(input: {
  account: string;
  password: string;
}): { user: PublicAuthUser; token: string } {
  pruneExpiredSessions();
  const account = normalizeAccount(input.account);
  const row = db
    .prepare("SELECT * FROM users WHERE email = ? OR lower(username) = lower(?) LIMIT 1")
    .get(account, account) as Record<string, unknown> | undefined;

  if (!row) {
    throw new Error("Invalid account or password.");
  }

  const user = mapUserRow(row);
  if (!verifyPassword(input.password, user.salt, user.passwordHash)) {
    throw new Error("Invalid account or password.");
  }

  const loginAt = now();
  user.lastLoginAt = loginAt;
  user.updatedAt = loginAt;
  const session = createSession(user.userId);

  withTransaction(() => {
    db.prepare("UPDATE users SET updated_at = ?, last_login_at = ? WHERE user_id = ?").run(
      user.updatedAt,
      user.lastLoginAt ?? null,
      user.userId,
    );
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.userId);
    db.prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
      session.token,
      session.userId,
      session.createdAt,
      session.expiresAt,
    );
  });

  return {
    user: stripSensitiveUser(user),
    token: session.token,
  };
}

export function getAuthUserByToken(token: string): PublicAuthUser | null {
  pruneExpiredSessions();

  const row = db
    .prepare(`
      SELECT u.*
      FROM sessions s
      JOIN users u ON u.user_id = s.user_id
      WHERE s.token = ?
      LIMIT 1
    `)
    .get(token) as Record<string, unknown> | undefined;

  if (!row) {
    return null;
  }

  return stripSensitiveUser(mapUserRow(row));
}

export function getAuthDataFilePath(): string {
  return getDatabasePath();
}

function createSession(userId: string): AuthSession {
  const createdAt = now();
  return {
    token: randomBytes(32).toString("hex"),
    userId,
    createdAt,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  };
}
