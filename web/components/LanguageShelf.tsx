"use client";

import Link from "next/link";
import type { LanguageMeta } from "../lib/types";
import styles from "./LanguageShelf.module.css";

type Props = {
  languages: LanguageMeta[];
  counts: Record<string, number>;
  selected?: string | null;
  /** Renders the heading as the page's h1 with this text. */
  pageTitle?: string;
};

export function LanguageShelf({ languages, counts, selected, pageTitle }: Props) {
  const Heading = pageTitle ? "h1" : "h2";
  return (
    <section className={styles.section} id="languages" aria-labelledby="lang-title">
      <div className="container">
        <div className={styles.header}>
          <Heading id="lang-title" className={styles.title}>
            {pageTitle ?? "Language shelves"}
          </Heading>
          <p className={styles.sub}>
            Pick a language to browse its shelf, filter by skill level, and search within that language.
          </p>
        </div>
        <div className={styles.grid}>
          {languages.map((lang) => {
            const active = selected === lang.id;
            const count = counts[lang.id] ?? 0;
            return (
              <Link
                key={lang.id}
                href={`/library/${lang.id}`}
                className={active ? styles.cardActive : styles.card}
                aria-current={active ? "page" : undefined}
              >
                <span className={styles.label}>{lang.label}</span>
                <span className={styles.blurb}>{lang.blurb}</span>
                <span className={styles.count}>
                  {count} {count === 1 ? "book" : "books"}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
