import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import {
  BOOK_COUNT,
  LANGUAGE_COUNT,
  SITE_NAME,
  SITE_URL as siteUrl,
  jsonLdHtml,
  ogImage,
} from "../lib/site";
import "./globals.css";

const defaultTitle = `${SITE_NAME} | ${BOOK_COUNT} Books in ${LANGUAGE_COUNT} Languages, Beginner to Advanced`;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: defaultTitle,
    template: `%s · ${SITE_NAME}`,
  },
  description: `Browse ${BOOK_COUNT} programming books for Python, JavaScript, Java, Rust, Go, and ${LANGUAGE_COUNT - 5} more languages. Search by title or author, filter by level, and read online.`,
  keywords: [
    "programming books",
    "programming ebooks",
    "python books",
    "javascript books",
    "learn to code",
    "coding books",
    "rust books",
    "golang books",
    "developer learning resources",
  ],
  authors: [{ name: SITE_NAME }],
  creator: SITE_NAME,
  openGraph: {
    type: "website",
    url: siteUrl,
    title: defaultTitle,
    description: `Searchable library of ${BOOK_COUNT} programming books by language and skill level. Python, JavaScript, Java, Rust, Go, and more.`,
    siteName: SITE_NAME,
    locale: "en_US",
    images: [ogImage()],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: `${BOOK_COUNT} programming books across ${LANGUAGE_COUNT} languages, from beginner to advanced.`,
    images: [ogImage()],
  },
  verification: {
    google: "hjrmhXsKGT3OPqZQeaH8hOVoX2kYTlUlvowz-CJBGzY",
  },
  category: "education",
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      url: siteUrl,
      name: SITE_NAME,
      description: `${BOOK_COUNT} programming books for ${LANGUAGE_COUNT} languages with a searchable web library.`,
      inLanguage: "en",
      publisher: { "@id": `${siteUrl}/#organization` },
    },
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      name: SITE_NAME,
      url: siteUrl,
      logo: `${siteUrl}/logo.svg`,
      sameAs: ["https://github.com/sx4im/programming-books-pdf"],
    },
  ],
};

const themeInitScript = `(function(){try{var s=localStorage.getItem("upb-theme");var t=s==="light"||s==="dark"?s:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.setAttribute("data-theme",t);}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
