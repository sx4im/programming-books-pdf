import type { Metadata } from "next";
import { getAllBooks } from "../lib/books-server";
import { countByLanguage, SITE_URL } from "../lib/site";
import { HomePage } from "../components/HomePage";

export const revalidate = 300;

export const metadata: Metadata = {
  alternates: { canonical: SITE_URL },
};

export default async function Page() {
  const books = await getAllBooks();
  return <HomePage bookCount={books.length} counts={countByLanguage(books)} />;
}
