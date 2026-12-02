import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export type AdminSession = { username: string };

export const ADMIN_SESSION_COOKIE = "admin_session";
export const ADMIN_SESSION_MAX_AGE_SEC = 60 * 60 * 12;

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const MAX_RATE_ENTRIES = 5000;
const AUTH_FAILURE_DELAY_MS = 250;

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
  secret: string;
  fingerprint: string;
};

type SessionPayload = {
  u: string;
  iat: number;
  exp: number;
  v: string;
};

// ponytail: in-memory rate limit per serverless instance; add Upstash/Vercel Firewall if brute-force volume grows
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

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

  return {
    username,
    passwordHash,
    passwordPlain,
    passwordMaterial,
    secret,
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

  const usernameMatch = sha256Equal(username.trim(), config.username);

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

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = createHmac("sha256", config.secret)
    .update(encoded, "utf8")
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyAdminSessionToken(
  token: string | undefined | null,
  nowSec = Math.floor(Date.now() / 1000),
): AdminSession | null {
  const config = getAdminConfig();
  if (!config || !token) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = createHmac("sha256", config.secret)
    .update(encoded, "utf8")
    .digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null) return null;
  const payload = parsed as Partial<SessionPayload>;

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

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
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

export function checkLoginRateLimit(
  ip: string,
  nowMs = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const row = failedAttempts.get(ip);
  if (!row) return { allowed: true };
  if (nowMs >= row.resetAt) {
    failedAttempts.delete(ip);
    return { allowed: true };
  }
  if (row.count >= LOGIN_MAX_FAILURES) {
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
  const existing = failedAttempts.get(ip);
  if (!existing || nowMs >= existing.resetAt) {
    pruneRateLimits(nowMs);
    failedAttempts.set(ip, { count: 1, resetAt: nowMs + LOGIN_WINDOW_MS });
    return { allowed: true };
  }

  existing.count += 1;
  if (existing.count >= LOGIN_MAX_FAILURES) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
  return { allowed: true };
}

export function clearLoginRateLimit(ip: string): void {
  failedAttempts.delete(ip);
}

export function authFailureDelay(ms = AUTH_FAILURE_DELAY_MS): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
