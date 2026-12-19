import { useId } from "react";
import Link from "next/link";
import { REQUEST_BOOK_EMAIL } from "../lib/contact";
import { LANGUAGES } from "../data/languages";
import { BrandLogo } from "./BrandLogo";
import styles from "./SiteFooter.module.css";

const REPO_URL = "https://github.com/sx4im/programming-books-pdf";

const BROWSE_LINKS = [
  { href: "/", label: "Home" },
  { href: "/library", label: "All languages" },
  { href: "/library/python", label: "Python" },
  { href: "/library/javascript", label: "JavaScript" },
  { href: "/library/rust", label: "Rust" },
  { href: "/library/go", label: "Go" },
] as const;

const COMMUNITY_LINKS = [
  { href: REPO_URL, label: "GitHub repository", external: true },
  {
    href: `${REPO_URL}/issues/new?template=book-suggestion.yml`,
    label: "Suggest a book",
    external: true,
  },
  {
    href: `${REPO_URL}/issues/new?template=broken-link.yml`,
    label: "Report a broken link",
    external: true,
  },
  {
    href: `mailto:${REQUEST_BOOK_EMAIL}`,
    label: "Request by email",
    external: false,
  },
] as const;

export function SiteFooter() {
  const browseId = useId();
  const communityId = useId();

  return (
    <footer className={styles.footer}>
      <div className="container">
        <div className={styles.top}>
          <div className={styles.brandCol}>
            <Link className={styles.brand} href="/">
              <BrandLogo className={styles.logo} size={24} />
              <span className={styles.brandName}>
                Ultimate Programming Books
              </span>
            </Link>
            <p className={styles.tagline}>
              A free directory of programming books across {LANGUAGES.length} languages,
              organized from beginner to advanced.
            </p>
          </div>

          <nav className={styles.col} aria-labelledby={browseId}>
            <h2 id={browseId} className={styles.heading}>
              Browse
            </h2>
            <ul className={styles.list}>
              {BROWSE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link className={styles.link} href={item.href}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className={styles.col} aria-labelledby={communityId}>
            <h2 id={communityId} className={styles.heading}>
              Community
            </h2>
            <ul className={styles.list}>
              {COMMUNITY_LINKS.map((item) => (
                <li key={item.label}>
                  <a
                    className={styles.link}
                    href={item.href}
                    {...(item.external
                      ? { target: "_blank", rel: "noopener noreferrer" }
                      : {})}
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className={styles.bottom}>
          <p className={styles.legal}>Open source under the MIT License.</p>
          <p className={styles.credit}>
            Maintained by{" "}
            <a
              className={styles.creditLink}
              href="https://github.com/sx4im"
              target="_blank"
              rel="noopener noreferrer"
            >
              Saim Shafique
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
