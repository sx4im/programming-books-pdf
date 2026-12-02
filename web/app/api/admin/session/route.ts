import { getAdminSession, isAdminConfigured } from "../../../../lib/admin-auth";
import { adminJson } from "../../../../lib/admin-http";
import { getBookStorageMode } from "../../../../lib/books-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const configured = isAdminConfigured();
  const storageMode = getBookStorageMode();
  const session = await getAdminSession();

  if (!session) {
    return adminJson({
      ok: true,
      authenticated: false,
      configured,
      storageMode,
    });
  }

  return adminJson({
    ok: true,
    authenticated: true,
    username: session.username,
    configured,
    storageMode,
  });
}
