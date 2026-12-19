import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";

export type AdminSession = { username: string };

export type AdminLockoutStatus = {
  locked: boolean;
  count: number;
  attemptsRemaining: number;
  retryAfterSec: number;
  lockedUntil: number | null;
  resetAtSec: number | null;
};

export const ADMIN_SESSION_COOKIE = "admin_session";
export const ADMIN_SESSION_MAX_AGE_SEC = 60 * 60 * 12;

export const ADMIN_LOCKOUT_COOKIE = "admin_lockout";
export const ADMIN_MAX_LOGIN_ATTEMPTS = 3;
export const ADMIN_LOCKOUT_WINDOW_SEC = 24 * 60 * 60;

const LOGIN_WINDOW_MS = ADMIN_LOCKOUT_WINDOW_SEC * 1000;
const MAX_RATE_ENTRIES = 5000;
const AUTH_FAILURE_DELAY_MS = 350;

type ParsedScrypt = {
  salt: Buffer;
  hash: Buffer;
  raw: string;
};

type AdminConfig = {
  username: string;
  passwordHash: ParsedScrypt | null;
  passwordPlain: string | null;
  passwordMaterial: string;
  signingKey: Buffer;
  fingerprint: string;
};

type SessionPayload = {
  u: string;
  iat: number;
  exp: number;
  v: string;
};

type LockoutPayload = {
  t: "lock";
  c: number;
  r: number;
  m: string;
};

// ponytail: signed HttpOnly cookie persists 24h browser lock across cold starts; globalThis IP+fingerprint map shares locks across Next.js route/RSC chunks and covers other browsers on the same machine per warm instance (add Vercel Firewall / Upstash Redis for global cold-start IP bans)
const LOCKOUT_STORE_KEY = Symbol.for("upb.admin.lockouts");
type LockoutStore = Map<string, { count: number; resetAt: number }>;

function getLockoutStore(): LockoutStore {
  const g = globalThis as typeof globalThis & {
    [LOCKOUT_STORE_KEY]?: LockoutStore;
  };
  if (!g[LOCKOUT_STORE_KEY]) {
    g[LOCKOUT_STORE_KEY] = new Map();
  }
  return g[LOCKOUT_STORE_KEY];
}

const failedAttempts = getLockoutStore();

function sha256Equal(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a, "utf8").digest();
  const hashB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(hashA, hashB);
}

export function parseScryptHash(raw: string): ParsedScrypt | null {
  const trimmed = raw.trim();
  const parts = trimmed.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return null;
  const [, saltHex, hashHex] = parts;
  if (
    !/^[0-9a-f]+$/i.test(saltHex) ||
    saltHex.length < 32 ||
    saltHex.length % 2 !== 0
  ) {
    return null;
  }
  if (!/^[0-9a-f]+$/i.test(hashHex) || hashHex.length !== 128) {
    return null;
  }
  const salt = Buffer.from(saltHex, "hex");
  const hash = Buffer.from(hashHex, "hex");
  if (salt.length < 16 || hash.length !== 64) return null;
  return { salt, hash, raw: trimmed };
}

function getAdminConfig(): AdminConfig | null {
  const username = process.env.ADMIN_USERNAME?.trim() || "";
  if (!username) return null;

  const secret = (
    process.env.ADMIN_SESSION_SECRET ||
    process.env.STAR_GATE_SECRET ||
    ""
  ).trim();
  if (!secret) return null;
  if (process.env.NODE_ENV === "production" && secret.length < 32) {
    return null;
  }

  const rawHash = process.env.ADMIN_PASSWORD_HASH?.trim() || "";
  const rawPassword = process.env.ADMIN_PASSWORD ?? "";

  let passwordHash: ParsedScrypt | null = null;
  let passwordPlain: string | null = null;
  let passwordMaterial = "";

  if (rawHash) {
    passwordHash = parseScryptHash(rawHash);
    if (!passwordHash) return null;
    passwordMaterial = passwordHash.raw;
  } else if (rawPassword.length > 0) {
    passwordPlain = rawPassword;
    passwordMaterial = rawPassword;
  } else {
    return null;
  }

  const fingerprint = createHash("sha256")
    .update(`${username}:${passwordMaterial}:${secret}`, "utf8")
    .digest("hex")
    .slice(0, 16);

  // Purpose-bound key: the secret may be shared with the star gate (STAR_GATE_SECRET fallback).
  const signingKey = createHmac("sha256", secret)
    .update("admin-session-v1")
    .digest();

  return {
    username,
    passwordHash,
    passwordPlain,
    passwordMaterial,
    signingKey,
    fingerprint,
  };
}

export function isAdminConfigured(): boolean {
  return getAdminConfig() !== null;
}

export function verifyAdminCredentials(
  username: string,
  password: string,
): boolean {
  const config = getAdminConfig();
  if (!config) return false;

  const trimmedUser = username.trim();
  if (
    trimmedUser.length === 0 ||
    trimmedUser.length > 128 ||
    password.length === 0 ||
    password.length > 256
  ) {
    return false;
  }

  const usernameMatch = sha256Equal(trimmedUser, config.username);

  // Always evaluate password verification even when username fails to prevent timing oracles.
  let passwordMatch = false;
  if (config.passwordHash) {
    const derived = scryptSync(
      password,
      config.passwordHash.salt,
      config.passwordHash.hash.length,
    );
    passwordMatch = timingSafeEqual(derived, config.passwordHash.hash);
  } else if (config.passwordPlain !== null) {
    passwordMatch = sha256Equal(password, config.passwordPlain);
  }

  return usernameMatch && passwordMatch;
}

export function getConfiguredAdminUsername(): string | null {
  return getAdminConfig()?.username ?? null;
}

function signTokenPayload(payload: object, secret: Buffer): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = createHmac("sha256", secret)
    .update(encoded, "utf8")
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyTokenPayload(
  token: string | undefined | null,
  secret: Buffer,
): Record<string, unknown> | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = createHmac("sha256", secret)
    .update(encoded, "utf8")
    .digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    );
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function createAdminSessionToken(
  username: string,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const config = getAdminConfig();
  if (!config) {
    throw new Error("Admin credentials are not configured on the server.");
  }

  const payload: SessionPayload = {
    u: username.trim() || config.username,
    iat: nowSec,
    exp: nowSec + ADMIN_SESSION_MAX_AGE_SEC,
    v: config.fingerprint,
  };

  return signTokenPayload(payload, config.signingKey);
}

export function verifyAdminSessionToken(
  token: string | undefined | null,
  nowSec = Math.floor(Date.now() / 1000),
): AdminSession | null {
  const config = getAdminConfig();
  if (!config || !token) return null;

  const payload = verifyTokenPayload(token, config.signingKey) as
    | Partial<SessionPayload>
    | null;
  if (!payload) return null;

  if (
    typeof payload.u !== "string" ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    typeof payload.v !== "string"
  ) {
    return null;
  }
  if (!Number.isFinite(payload.iat) || !Number.isFinite(payload.exp)) {
    return null;
  }
  if (payload.exp <= nowSec) return null;
  if (!sha256Equal(payload.v, config.fingerprint)) return null;
  if (!sha256Equal(payload.u, config.username)) return null;

  return { username: config.username };
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const jar = await cookies();
  return verifyAdminSessionToken(jar.get(ADMIN_SESSION_COOKIE)?.value);
}

export function isHttpsRequest(req: Request): boolean {
  const proto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (proto === "https") return true;
  return req.url.toLowerCase().startsWith("https://");
}

export function adminCookieOptions(
  req: Request,
  maxAge = ADMIN_SESSION_MAX_AGE_SEC,
) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    path: "/",
    maxAge,
    secure: process.env.VERCEL === "1" || isHttpsRequest(req),
  };
}

function parseHttpUrl(raw: string | null): URL | null {
  if (!raw || raw === "null") return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifySameOrigin(req: Request): boolean {
  const rawHost =
    req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const targetHost = rawHost.split(",")[0]?.trim().toLowerCase();
  if (!targetHost) return false;

  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const requireHttps = forwardedProto === "https";

  if (req.headers.has("origin")) {
    const originUrl = parseHttpUrl(req.headers.get("origin"));
    if (!originUrl) return false;
    if (requireHttps && originUrl.protocol !== "https:") return false;
    return originUrl.host.toLowerCase() === targetHost;
  }

  const refererUrl = parseHttpUrl(req.headers.get("referer"));
  if (!refererUrl) return false;
  if (requireHttps && refererUrl.protocol !== "https:") return false;
  return refererUrl.host.toLowerCase() === targetHost;
}

export function getClientIpFromHeaders(h: Headers): string {
  const vercelForwarded = h.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const first = vercelForwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = h.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

export function getClientIp(req: Request): string {
  return getClientIpFromHeaders(req.headers);
}

export function getMachineFingerprintFromHeaders(h: Headers): string {
  const ip = getClientIpFromHeaders(h);
  const ua = h.get("user-agent")?.trim() || "";
  const lang = h.get("accept-language")?.trim() || "";
  const platform = h.get("sec-ch-ua-platform")?.trim() || "";
  return createHash("sha256")
    .update(`${ip}|${ua}|${lang}|${platform}`, "utf8")
    .digest("hex")
    .slice(0, 24);
}

export function createLockoutToken(
  count: number,
  resetAtSec: number,
  machineFp: string,
): string | null {
  const config = getAdminConfig();
  if (!config) return null;

  const safeCount = Math.min(
    ADMIN_MAX_LOGIN_ATTEMPTS,
    Math.max(1, Math.floor(count)),
  );
  const payload: LockoutPayload = {
    t: "lock",
    c: safeCount,
    r: Math.floor(resetAtSec),
    m: machineFp.slice(0, 48),
  };

  return signTokenPayload(payload, config.signingKey);
}

export function verifyLockoutToken(
  token: string | undefined | null,
  nowSec = Math.floor(Date.now() / 1000),
): { count: number; resetAtSec: number; machineFp: string } | null {
  const config = getAdminConfig();
  if (!config || !token) return null;

  const payload = verifyTokenPayload(token, config.signingKey) as
    | Partial<LockoutPayload>
    | null;
  if (!payload) return null;

  if (
    payload.t !== "lock" ||
    typeof payload.c !== "number" ||
    typeof payload.r !== "number" ||
    typeof payload.m !== "string"
  ) {
    return null;
  }
  if (!Number.isFinite(payload.c) || !Number.isFinite(payload.r)) {
    return null;
  }
  if (payload.r <= nowSec) return null;
  if (payload.c < 1) return null;

  return {
    count: Math.min(ADMIN_MAX_LOGIN_ATTEMPTS, Math.floor(payload.c)),
    resetAtSec: Math.floor(payload.r),
    machineFp: payload.m,
  };
}

function pruneRateLimits(nowMs: number) {
  if (failedAttempts.size < MAX_RATE_ENTRIES) return;
  for (const [key, row] of failedAttempts) {
    if (nowMs >= row.resetAt) failedAttempts.delete(key);
  }
  while (failedAttempts.size >= MAX_RATE_ENTRIES) {
    const oldest = failedAttempts.keys().next().value;
    if (oldest === undefined) break;
    failedAttempts.delete(oldest);
  }
}

function readActiveMemoryRow(
  key: string,
  nowMs: number,
): { count: number; resetAt: number } | null {
  const row = failedAttempts.get(key);
  if (!row) return null;
  if (nowMs >= row.resetAt) {
    failedAttempts.delete(key);
    return null;
  }
  return row;
}

export function getAdminLockoutStatus(
  h: Headers,
  lockoutCookieValue?: string | null,
  nowMs = Date.now(),
): AdminLockoutStatus {
  const ip = getClientIpFromHeaders(h);
  const fp = getMachineFingerprintFromHeaders(h);
  const nowSec = Math.floor(nowMs / 1000);

  const ipRow = readActiveMemoryRow(`ip:${ip}`, nowMs);
  const fpRow = readActiveMemoryRow(`fp:${fp}`, nowMs);
  const cookieRow = verifyLockoutToken(lockoutCookieValue, nowSec);

  const count = Math.min(
    ADMIN_MAX_LOGIN_ATTEMPTS,
    Math.max(ipRow?.count ?? 0, fpRow?.count ?? 0, cookieRow?.count ?? 0),
  );
  const locked = count >= ADMIN_MAX_LOGIN_ATTEMPTS;

  const maxResetAtMs = Math.max(
    ipRow?.resetAt ?? 0,
    fpRow?.resetAt ?? 0,
    cookieRow ? cookieRow.resetAtSec * 1000 : 0,
  );
  const hasActiveReset = maxResetAtMs > nowMs;
  const resetAtSec = hasActiveReset ? Math.ceil(maxResetAtMs / 1000) : null;
  const retryAfterSec =
    locked && hasActiveReset
      ? Math.max(1, Math.ceil((maxResetAtMs - nowMs) / 1000))
      : 0;
  const lockedUntil = locked && hasActiveReset ? maxResetAtMs : null;

  return {
    locked,
    count,
    attemptsRemaining: Math.max(0, ADMIN_MAX_LOGIN_ATTEMPTS - count),
    retryAfterSec,
    lockedUntil,
    resetAtSec,
  };
}

export async function getAdminLockoutFromServer(): Promise<AdminLockoutStatus> {
  const [reqHeaders, jar] = await Promise.all([headers(), cookies()]);
  return getAdminLockoutStatus(
    reqHeaders,
    jar.get(ADMIN_LOCKOUT_COOKIE)?.value,
  );
}

export function recordAdminLoginFailure(
  req: Request,
  lockoutCookieValue?: string | null,
  nowMs = Date.now(),
): {
  status: AdminLockoutStatus;
  cookieValue: string | null;
  cookieMaxAgeSec: number;
} {
  const prev = getAdminLockoutStatus(req.headers, lockoutCookieValue, nowMs);
  const nextCount = Math.min(ADMIN_MAX_LOGIN_ATTEMPTS, prev.count + 1);
  const locked = nextCount >= ADMIN_MAX_LOGIN_ATTEMPTS;

  const resetAtMs = locked
    ? nowMs + LOGIN_WINDOW_MS
    : prev.resetAtSec
      ? prev.resetAtSec * 1000
      : nowMs + LOGIN_WINDOW_MS;

  const ip = getClientIpFromHeaders(req.headers);
  const fp = getMachineFingerprintFromHeaders(req.headers);

  pruneRateLimits(nowMs);
  failedAttempts.set(`ip:${ip}`, { count: nextCount, resetAt: resetAtMs });
  failedAttempts.set(`fp:${fp}`, { count: nextCount, resetAt: resetAtMs });

  const resetAtSec = Math.ceil(resetAtMs / 1000);
  const cookieMaxAgeSec = Math.max(1, resetAtSec - Math.floor(nowMs / 1000));
  const cookieValue = createLockoutToken(nextCount, resetAtSec, fp);

  return {
    status: {
      locked,
      count: nextCount,
      attemptsRemaining: Math.max(0, ADMIN_MAX_LOGIN_ATTEMPTS - nextCount),
      retryAfterSec: locked ? cookieMaxAgeSec : 0,
      lockedUntil: locked ? resetAtMs : null,
      resetAtSec,
    },
    cookieValue,
    cookieMaxAgeSec,
  };
}

export function clearAdminLockout(req: Request): void {
  const ip = getClientIpFromHeaders(req.headers);
  const fp = getMachineFingerprintFromHeaders(req.headers);
  failedAttempts.delete(`ip:${ip}`);
  failedAttempts.delete(`fp:${fp}`);
  failedAttempts.delete(ip);
}

export function __clearLockoutsForTest(): void {
  failedAttempts.clear();
}

export function checkLoginRateLimit(
  ip: string,
  nowMs = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const row = readActiveMemoryRow(`ip:${ip}`, nowMs);
  if (!row) return { allowed: true };
  if (row.count >= ADMIN_MAX_LOGIN_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((row.resetAt - nowMs) / 1000)),
    };
  }
  return { allowed: true };
}

export function recordFailedLoginAttempt(
  ip: string,
  nowMs = Date.now(),
): { allowed: boolean; retryAfterSec?: number } {
  const existing = readActiveMemoryRow(`ip:${ip}`, nowMs);
  if (!existing) {
    pruneRateLimits(nowMs);
    failedAttempts.set(`ip:${ip}`, {
      count: 1,
      resetAt: nowMs + LOGIN_WINDOW_MS,
    });
    return { allowed: true };
  }

  existing.count = Math.min(ADMIN_MAX_LOGIN_ATTEMPTS, existing.count + 1);
  if (existing.count >= ADMIN_MAX_LOGIN_ATTEMPTS) {
    existing.resetAt = nowMs + LOGIN_WINDOW_MS;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
  return { allowed: true };
}

export function clearLoginRateLimit(ip: string): void {
  failedAttempts.delete(`ip:${ip}`);
}

export function authFailureDelay(ms = AUTH_FAILURE_DELAY_MS): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
