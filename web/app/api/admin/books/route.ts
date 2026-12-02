import {
  adminJson,
  adminStorageErrorResponse,
  readJsonBody,
  requireAdminApi,
} from "../../../../lib/admin-http";
import { validateBookInput } from "../../../../lib/book-validation";
import {
  createBook,
  getBooksForAdmin,
  getBookStorageMode,
} from "../../../../lib/books-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAdminApi(req);
  if (!auth.ok) return auth.res;

  try {
    const books = await getBooksForAdmin();
    return adminJson({
      ok: true,
      books,
      storageMode: getBookStorageMode(),
    });
  } catch (err) {
    return adminStorageErrorResponse(err);
  }
}

export async function POST(req: Request) {
  const auth = await requireAdminApi(req, { mutating: true });
  if (!auth.ok) return auth.res;

  const parsed = await readJsonBody(req);
  if (!parsed.ok) return parsed.res;

  const validated = validateBookInput(parsed.data);
  if (!validated.ok) {
    return adminJson(
      {
        ok: false,
        error: validated.error,
        fieldErrors: validated.fieldErrors,
      },
      { status: 400 },
    );
  }

  try {
    const book = await createBook(validated.data);
    return adminJson(
      {
        ok: true,
        book,
        storageMode: getBookStorageMode(),
      },
      { status: 201 },
    );
  } catch (err) {
    return adminStorageErrorResponse(err);
  }
}
