import type { Book } from "./types";

/** Book payload safe to send to the browser (no Drive URLs). */
export type PublicBook = Omit<Book, "driveUrl"> & {
  /** True when a Google Drive PDF link is available to open after star-gate. */
  hasDrivePdf: boolean;
};

const DRIVE_PDF_HOSTS = new Set([
  "drive.google.com",
  "drive.usercontent.google.com",
  "docs.google.com",
]);

export function isDrivePdfUrl(url: string | undefined | null): boolean {
  const value = (url || "").trim();
  if (!value) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    return DRIVE_PDF_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}


export function toPublicBook(book: Book): PublicBook {
  const { driveUrl, ...rest } = book;
  return {
    ...rest,
    hasDrivePdf: isDrivePdfUrl(driveUrl),
  };
}

export function toPublicBooks(books: Book[]): PublicBook[] {
  return books.map(toPublicBook);
}
