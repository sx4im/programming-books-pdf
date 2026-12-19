import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAllBooks } from "../../../lib/books-server";
import { toPublicBooks } from "../../../lib/public-books";
import { coverSrcForBook } from "../../../lib/covers";
import { jsonLdHtml, ogImage, SITE_NAME, SITE_URL as siteUrl } from "../../../lib/site";
import { LANGUAGES } from "../../../data/languages";
import { LibraryPage } from "../../../components/LibraryPage";

type Params = { params: Promise<{ lang: string }> };

export const revalidate = 300;

export function generateStaticParams() {
  return LANGUAGES.map((lang) => ({ lang: lang.id }));
}

async function shelf(id: string) {
  const language = LANGUAGES.find((l) => l.id === id);
  if (!language) return null;
  const books = (await getAllBooks()).filter((b) => b.language === id);
  return { language, books };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const data = await shelf((await params).lang);
  if (!data) return {};
  const { language, books } = data;
  const famous = books
    .filter((b) => b.author)
    .slice(0, 3)
    .map((b) => b.title.split(":")[0])
    .join(", ");
  const title = `${language.label} Programming Books (${books.length} Books, Beginner to Advanced)`;
  const description = `${books.length} ${language.label} programming books from beginner to advanced, including ${famous}. Filter by skill level and search by title or author.`;
  const url = `${siteUrl}/library/${language.id}`;
  const image = { ...ogImage(), alt: `${language.label} programming books on ${SITE_NAME}` };
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      url,
      title,
      description,
      siteName: SITE_NAME,
      locale: "en_US",
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function LanguageLibraryRoute({ params }: Params) {
  const data = await shelf((await params).lang);
  if (!data) notFound();
  const { language, books } = data;
  const url = `${siteUrl}/library/${language.id}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#collection`,
        url,
        name: `${language.label} programming books`,
        description: `${books.length} ${language.label} books (${language.blurb}), from beginner to advanced.`,
        isPartOf: { "@id": `${siteUrl}/#website` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: books.length,
          itemListElement: books.map((book, i) => {
            const cover = coverSrcForBook(book);
            return {
              "@type": "ListItem",
              position: i + 1,
              item: {
                "@type": "Book",
                name: book.title,
                ...(book.author
                  ? { author: book.author.split(", ").map((name) => ({ "@type": "Person", name })) }
                  : {}),
                ...(book.edition ? { bookEdition: book.edition } : {}),
                ...(cover ? { image: cover.startsWith("/") ? `${siteUrl}${cover}` : cover } : {}),
                inLanguage: "en",
              },
            };
          }),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
          { "@type": "ListItem", position: 2, name: "Library", item: `${siteUrl}/library` },
          { "@type": "ListItem", position: 3, name: language.label, item: url },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }}
      />
      <LibraryPage language={language} books={toPublicBooks(books)} />
    </>
  );
}
