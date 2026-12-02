import { NextResponse } from "next/server";
import { getAdminSession, verifySameOrigin } from "./admin-auth";
import { BookStorageError } from "./books-server";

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

export async function readJsonBody(
  req: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; res: NextResponse }> {
  try {
    return { ok: true, data: await req.json() };
  } catch {
    return {
      ok: false,
      res: adminJson({ ok: false, error: "Invalid JSON body." }, { status: 400 }),
    };
  }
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
