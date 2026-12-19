import booksJson from "../data/books.json";
import { LANGUAGES } from "../data/languages";
import type { Book } from "./types";

export const SITE_URL = "https://freecodebooks.vercel.app";
export const SITE_NAME = "Programming Books";

/** Bundled catalog size, for static metadata that cannot await the live catalog. */
export const BOOK_COUNT = booksJson.length;
export const LANGUAGE_COUNT = LANGUAGES.length;

export function ogImage(bookCount = BOOK_COUNT) {
  return {
    url: "/og.png",
    width: 1200,
    height: 630,
    alt: `${SITE_NAME}: ${bookCount} titles across ${LANGUAGE_COUNT} languages`,
  };
}

export function countByLanguage(books: Book[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const book of books) {
    counts[book.language] = (counts[book.language] ?? 0) + 1;
  }
  return counts;
}

/** Serialize JSON-LD for a <script> tag; escaping "<" keeps "</script>" in data from closing it. */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
