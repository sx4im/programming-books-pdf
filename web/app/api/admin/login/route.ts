import { cookies } from "next/headers";
import {
  ADMIN_LOCKOUT_COOKIE,
  ADMIN_MAX_LOGIN_ATTEMPTS,
  ADMIN_SESSION_COOKIE,
  adminCookieOptions,
  authFailureDelay,
  clearAdminLockout,
  createAdminSessionToken,
  createLockoutToken,
  getAdminLockoutStatus,
  getConfiguredAdminUsername,
  getMachineFingerprintFromHeaders,
  isAdminConfigured,
  recordAdminLoginFailure,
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

  const jar = await cookies();
  const lockoutCookie = jar.get(ADMIN_LOCKOUT_COOKIE)?.value;
  const limit = getAdminLockoutStatus(req.headers, lockoutCookie);

  if (limit.locked) {
    const res = adminJson(
      {
        ok: false,
        locked: true,
        error: "Admin panel is locked for 24 hours after 3 failed attempts.",
        retryAfterSec: limit.retryAfterSec,
        lockedUntil: limit.lockedUntil,
        attemptsRemaining: 0,
      },
      {
        status: 423,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      },
    );
    if (limit.resetAtSec) {
      const fp = getMachineFingerprintFromHeaders(req.headers);
      const token = createLockoutToken(
        ADMIN_MAX_LOGIN_ATTEMPTS,
        limit.resetAtSec,
        fp,
      );
      if (token) {
        res.cookies.set(
          ADMIN_LOCKOUT_COOKIE,
          token,
          adminCookieOptions(req, limit.retryAfterSec),
        );
      }
    }
    return res;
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

  if (username.trim().length > 128 || password.length > 256) {
    return adminJson(
      { ok: false, error: "Credentials exceed allowed length." },
      { status: 400 },
    );
  }

  if (!verifyAdminCredentials(username, password)) {
    const failure = recordAdminLoginFailure(req, lockoutCookie);
    await authFailureDelay();

    const res = failure.status.locked
      ? adminJson(
          {
            ok: false,
            locked: true,
            error: "Admin panel is locked for 24 hours after 3 failed attempts.",
            retryAfterSec: failure.status.retryAfterSec,
            lockedUntil: failure.status.lockedUntil,
            attemptsRemaining: 0,
          },
          {
            status: 423,
            headers: { "Retry-After": String(failure.status.retryAfterSec) },
          },
        )
      : adminJson(
          {
            ok: false,
            locked: false,
            error: "Invalid username or password.",
            attemptsRemaining: failure.status.attemptsRemaining,
          },
          { status: 401 },
        );

    if (failure.cookieValue) {
      res.cookies.set(
        ADMIN_LOCKOUT_COOKIE,
        failure.cookieValue,
        adminCookieOptions(req, failure.cookieMaxAgeSec),
      );
    }
    return res;
  }

  clearAdminLockout(req);
  const configuredUser = getConfiguredAdminUsername() ?? username.trim();
  const token = createAdminSessionToken(configuredUser);

  const res = adminJson({ ok: true, username: configuredUser });
  res.cookies.set(ADMIN_SESSION_COOKIE, token, adminCookieOptions(req));
  res.cookies.set(ADMIN_LOCKOUT_COOKIE, "", adminCookieOptions(req, 0));
  return res;
}
