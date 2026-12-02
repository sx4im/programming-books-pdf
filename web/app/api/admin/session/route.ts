import {
  getAdminLockoutFromServer,
  getAdminSession,
  isAdminConfigured,
} from "../../../../lib/admin-auth";
import { adminJson } from "../../../../lib/admin-http";
import { getBookStorageMode } from "../../../../lib/books-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const configured = isAdminConfigured();
  const storageMode = getBookStorageMode();
  const session = await getAdminSession();

  if (!session) {
    const lockout = await getAdminLockoutFromServer();
    return adminJson({
      ok: true,
      authenticated: false,
      configured,
      storageMode,
      locked: lockout.locked,
      lockedUntil: lockout.lockedUntil,
      attemptsRemaining: lockout.attemptsRemaining,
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
