import {
  ADMIN_SESSION_COOKIE,
  adminCookieOptions,
  verifySameOrigin,
} from "../../../../lib/admin-auth";
import { adminJson } from "../../../../lib/admin-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!verifySameOrigin(req)) {
    return adminJson({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const res = adminJson({ ok: true });
  res.cookies.set(ADMIN_SESSION_COOKIE, "", adminCookieOptions(req, 0));
  return res;
}
