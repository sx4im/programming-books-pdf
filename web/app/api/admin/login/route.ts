import {
  ADMIN_SESSION_COOKIE,
  adminCookieOptions,
  authFailureDelay,
  checkLoginRateLimit,
  clearLoginRateLimit,
  createAdminSessionToken,
  getClientIp,
  getConfiguredAdminUsername,
  isAdminConfigured,
  recordFailedLoginAttempt,
  verifyAdminCredentials,
  verifySameOrigin,
} from "../../../../lib/admin-auth";
import { adminJson, readJsonBody } from "../../../../lib/admin-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return adminJson({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  if (!isAdminConfigured()) {
    return adminJson(
      { ok: false, error: "Admin credentials are not configured on the server." },
      { status: 503 },
    );
  }

  const ip = getClientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (!limit.allowed) {
    return adminJson(
      {
        ok: false,
        error: "Too many failed login attempts. Try again later.",
        retryAfterSec: limit.retryAfterSec,
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      },
    );
  }

  const parsed = await readJsonBody(req);
  if (!parsed.ok) return parsed.res;

  const body = parsed.data;
  const username =
    typeof body === "object" &&
    body !== null &&
    "username" in body &&
    typeof (body as { username: unknown }).username === "string"
      ? (body as { username: string }).username
      : "";
  const password =
    typeof body === "object" &&
    body !== null &&
    "password" in body &&
    typeof (body as { password: unknown }).password === "string"
      ? (body as { password: string }).password
      : "";

  if (!username.trim() || password.length === 0) {
    return adminJson(
      { ok: false, error: "Enter both username and password." },
      { status: 400 },
    );
  }

  if (!verifyAdminCredentials(username, password)) {
    recordFailedLoginAttempt(ip);
    await authFailureDelay();
    return adminJson(
      { ok: false, error: "Invalid username or password." },
      { status: 401 },
    );
  }

  clearLoginRateLimit(ip);
  const configuredUser = getConfiguredAdminUsername() ?? username.trim();
  const token = createAdminSessionToken(configuredUser);

  const res = adminJson({ ok: true, username: configuredUser });
  res.cookies.set(ADMIN_SESSION_COOKIE, token, adminCookieOptions(req));
  return res;
}
