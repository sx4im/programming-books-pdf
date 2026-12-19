import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { getAllBooks } from "../../lib/books-server";
import {
  countByLanguage,
  jsonLdHtml,
  LANGUAGE_COUNT,
  ogImage,
  SITE_NAME,
  SITE_URL,
} from "../../lib/site";
import { LANGUAGES } from "../../data/languages";
import { TopNav } from "../../components/TopNav";
import { LanguageShelf } from "../../components/LanguageShelf";
import { SiteFooter } from "../../components/SiteFooter";

export const revalidate = 300;

const url = `${SITE_URL}/library`;

export async function generateMetadata(): Promise<Metadata> {
  const books = await getAllBooks();
  const counts = countByLanguage(books);
  const top = [...LANGUAGES]
    .sort((a, b) => (counts[b.id] ?? 0) - (counts[a.id] ?? 0))
    .slice(0, 4)
    .map((l) => `${l.label} (${counts[l.id] ?? 0})`)
    .join(", ");
  const title = `Programming Books by Language | ${books.length} Books in ${LANGUAGE_COUNT} Languages`;
  const description = `Browse ${books.length} programming books across ${LANGUAGE_COUNT} language shelves: ${top}, and more. Filter by skill level from beginner to advanced.`;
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
      images: [ogImage(books.length)],
    },
    twitter: { card: "summary_large_image", title, description, images: [ogImage(books.length)] },
  };
}

type Props = {
  searchParams: Promise<{ lang?: string | string[]; q?: string | string[] }>;
};

export default async function LibraryRoute({ searchParams }: Props) {
  const { lang, q } = await searchParams;
  const langId = Array.isArray(lang) ? lang[0] : lang;
  if (langId && LANGUAGES.some((l) => l.id === langId)) {
    const query = Array.isArray(q) ? q[0] : q;
    permanentRedirect(
      `/library/${langId}${query ? `?q=${encodeURIComponent(query)}` : ""}`,
    );
  }

  const books = await getAllBooks();
  const counts = countByLanguage(books);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#collection`,
        url,
        name: "Programming books by language",
        description: `${books.length} programming books across ${LANGUAGE_COUNT} languages, from beginner to advanced.`,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: LANGUAGES.length,
          itemListElement: LANGUAGES.map((l, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: `${l.label} programming books (${counts[l.id] ?? 0})`,
            url: `${url}/${l.id}`,
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "Library", item: url },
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
      <TopNav active="library" />
      <main>
        <LanguageShelf
          languages={LANGUAGES}
          counts={counts}
          pageTitle="Programming books by language"
        />
      </main>
      <SiteFooter />
    </>
  );
}
