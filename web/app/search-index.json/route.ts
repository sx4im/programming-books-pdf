import { getAllBooks } from "../../lib/books-server";
import { coverSrcForBook } from "../../lib/covers";
import type { SearchEntry } from "../../lib/search";

export const dynamic = "force-static";

export function GET() {
  const entries: SearchEntry[] = getAllBooks().map((book) => ({
    id: book.id,
    title: book.title,
    author: book.author,
    language: book.language,
    edition: book.edition,
    cover: coverSrcForBook(book),
  }));
  return Response.json(entries, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}
