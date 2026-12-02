import {
  adminJson,
  adminStorageErrorResponse,
  readJsonBody,
  requireAdminApi,
} from "../../../../../lib/admin-http";
import { validateBookInput } from "../../../../../lib/book-validation";
import {
  deleteBook,
  getBookStorageMode,
  updateBook,
} from "../../../../../lib/books-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PUT(req: Request, { params }: Params) {
  const auth = await requireAdminApi(req, { mutating: true });
  if (!auth.ok) return auth.res;

  const { id } = await params;
  if (!id || id.length > 200) {
    return adminJson({ ok: false, error: "Invalid book id." }, { status: 400 });
  }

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
    const book = await updateBook(id, validated.data);
    return adminJson({
      ok: true,
      book,
      storageMode: getBookStorageMode(),
    });
  } catch (err) {
    return adminStorageErrorResponse(err);
  }
}

export async function DELETE(req: Request, { params }: Params) {
  const auth = await requireAdminApi(req, { mutating: true });
  if (!auth.ok) return auth.res;

  const { id } = await params;
  if (!id || id.length > 200) {
    return adminJson({ ok: false, error: "Invalid book id." }, { status: 400 });
  }

  try {
    await deleteBook(id);
    return adminJson({
      ok: true,
      id,
      storageMode: getBookStorageMode(),
    });
  } catch (err) {
    return adminStorageErrorResponse(err);
  }
}
