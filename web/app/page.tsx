import { getAllBooks } from "../lib/books-server";
import { HomePage } from "../components/HomePage";

export const revalidate = 300;

export default async function Page() {
  const books = await getAllBooks();
  const counts: Record<string, number> = {};
  for (const book of books) {
    counts[book.language] = (counts[book.language] ?? 0) + 1;
  }
  return <HomePage bookCount={books.length} counts={counts} />;
}
