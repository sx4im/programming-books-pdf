import { NextResponse } from "next/server";
import { getAdminSession, verifySameOrigin } from "./admin-auth";
import { BookStorageError } from "./books-server";
import { readJsonWithLimit } from "./http-body";

export function adminJson(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): NextResponse {
  const res = NextResponse.json(body, { status: init.status ?? 200 });
  res.headers.set("Cache-Control", "no-store, private");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  if (init.headers) {
    for (const [key, value] of Object.entries(init.headers)) {
      res.headers.set(key, value);
    }
  }
  return res;
}

export async function requireAdminApi(
  req: Request,
  opts: { mutating?: boolean } = {},
): Promise<{ ok: true; username: string } | { ok: false; res: NextResponse }> {
  const session = await getAdminSession();
  if (!session) {
    return {
      ok: false,
      res: adminJson(
        { ok: false, error: "Authentication required." },
        { status: 401 },
      ),
    };
  }

  if (opts.mutating && !verifySameOrigin(req)) {
    return {
      ok: false,
      res: adminJson({ ok: false, error: "Forbidden." }, { status: 403 }),
    };
  }

  return { ok: true, username: session.username };
}

const ADMIN_MAX_BODY_BYTES = 16 * 1024;

export async function readJsonBody(
  req: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; res: NextResponse }> {
  const parsed = await readJsonWithLimit(req, ADMIN_MAX_BODY_BYTES);
  if (parsed.ok) return parsed;
  return {
    ok: false,
    res: adminJson({ ok: false, error: parsed.error }, { status: parsed.status }),
  };
}

export function adminStorageErrorResponse(err: unknown): NextResponse {
  if (err instanceof BookStorageError) {
    return adminJson({ ok: false, error: err.message }, { status: err.status });
  }
  return adminJson(
    { ok: false, error: "Unexpected catalog storage error." },
    { status: 500 },
  );
}
