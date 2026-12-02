import { getAllBooks } from "../../lib/books-server";
import { coverSrcForBook } from "../../lib/covers";
import type { SearchEntry } from "../../lib/search";

export const revalidate = 300;

export async function GET() {
  const books = await getAllBooks();
  const entries: SearchEntry[] = books.map((book) => ({
    id: book.id,
    title: book.title,
    author: book.author,
    language: book.language,
    edition: book.edition,
    cover: coverSrcForBook(book),
  }));
  return Response.json(entries, {
    headers: {
      "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=3600",
    },
  });
}
