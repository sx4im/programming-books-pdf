export type JsonBodyResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string };

/** Reads a JSON body, aborting once it exceeds `maxBytes` instead of buffering it all. */
export async function readJsonWithLimit(
  req: Request,
  maxBytes: number,
): Promise<JsonBodyResult> {
  const tooLarge = {
    ok: false,
    status: 413,
    error: "Request body is too large.",
  } as const;

  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge;

  if (!req.body) return { ok: false, status: 400, error: "Invalid JSON body." };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return tooLarge;
    }
    chunks.push(value);
  }

  try {
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON body." };
  }
}
