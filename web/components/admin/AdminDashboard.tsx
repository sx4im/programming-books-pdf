"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LANGUAGES } from "../../data/languages";
import type { BookStorageMode } from "../../lib/books-server";
import { coverSrcForBook } from "../../lib/covers";
import { isDrivePdfUrl } from "../../lib/public-books";
import { CATEGORIES, type Book, type Category } from "../../lib/types";
import { BookCover } from "../BookCover";
import { BrandLogo } from "../BrandLogo";
import { ThemeToggle } from "../ThemeToggle";
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  GridIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
} from "./AdminIcons";
import { BookEditorDrawer } from "./BookEditorDrawer";
import styles from "./AdminDashboard.module.css";

type Props = {
  initialBooks: Book[];
  username: string;
  storageMode: BookStorageMode;
};

type QuickFilter = "all" | "drive" | "missing-pdf" | "missing-cover";
type ViewMode = "grid" | "list";

const PAGE_SIZE = 60;

const LANGUAGE_LABELS = new Map(LANGUAGES.map((l) => [l.id, l.label]));
const CATEGORY_LABELS = new Map(CATEGORIES.map((c) => [c.id, c.label]));

function storageLabel(mode: BookStorageMode): string {
  if (mode === "github") return "GitHub main";
  if (mode === "local") return "Local JSON";
  return "Read-only";
}

function storageBadgeClass(mode: BookStorageMode): string {
  if (mode === "github") return styles.storageGithub;
  if (mode === "local") return styles.storageLocal;
  return styles.storageReadonly;
}

function pdfBadgeInfo(driveUrl: string): { label: string; className: string } {
  if (isDrivePdfUrl(driveUrl)) {
    return { label: "Drive PDF", className: styles.pdfDrive };
  }
  if (driveUrl.trim()) {
    return { label: "External link", className: styles.pdfExternal };
  }
  return { label: "No link", className: styles.pdfMissing };
}

export function AdminDashboard({
  initialBooks,
  username,
  storageMode,
}: Props) {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();

  const [books, setBooks] = useState<Book[]>(initialBooks);
  const [query, setQuery] = useState("");
  const [selectedLang, setSelectedLang] = useState<string>("all");
  const [selectedCategory, setSelectedCategory] = useState<Category | "all">(
    "all",
  );
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"create" | "edit">("create");
  const [editingBook, setEditingBook] = useState<Book | null>(null);

  const [signingOut, setSigningOut] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setBooks(initialBooks);
  }, [initialBooks]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const counts = useMemo(() => {
    let drive = 0;
    let missingPdf = 0;
    let missingCover = 0;
    const byLang = new Map<string, number>();

    for (const book of books) {
      if (isDrivePdfUrl(book.driveUrl)) {
        drive += 1;
      } else {
        missingPdf += 1;
      }
      if (!(book.coverImage || "").trim()) {
        missingCover += 1;
      }
      byLang.set(book.language, (byLang.get(book.language) ?? 0) + 1);
    }

    return {
      all: books.length,
      drive,
      missingPdf,
      missingCover,
      byLang,
    };
  }, [books]);

  useEffect(() => {
    if (quickFilter === "missing-cover" && counts.missingCover === 0) {
      setQuickFilter("all");
      setVisibleLimit(PAGE_SIZE);
    }
  }, [quickFilter, counts.missingCover]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books.filter((book) => {
      if (quickFilter === "drive" && !isDrivePdfUrl(book.driveUrl)) {
        return false;
      }
      if (quickFilter === "missing-pdf" && isDrivePdfUrl(book.driveUrl)) {
        return false;
      }
      if (quickFilter === "missing-cover" && (book.coverImage || "").trim()) {
        return false;
      }
      if (selectedLang !== "all" && book.language !== selectedLang) {
        return false;
      }
      if (selectedCategory !== "all" && book.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;

      const langLabel = (LANGUAGE_LABELS.get(book.language) || "").toLowerCase();
      return (
        book.title.toLowerCase().includes(q) ||
        book.author.toLowerCase().includes(q) ||
        book.edition.toLowerCase().includes(q) ||
        book.language.toLowerCase().includes(q) ||
        langLabel.includes(q)
      );
    });
  }, [books, query, quickFilter, selectedLang, selectedCategory]);

  const visibleBooks = useMemo(
    () => filteredBooks.slice(0, visibleLimit),
    [filteredBooks, visibleLimit],
  );

  const hasActiveFilters =
    query.trim() !== "" ||
    selectedLang !== "all" ||
    selectedCategory !== "all" ||
    quickFilter !== "all";

  function updateQuery(next: string) {
    setQuery(next);
    setVisibleLimit(PAGE_SIZE);
  }

  function updateLang(next: string) {
    setSelectedLang(next);
    setVisibleLimit(PAGE_SIZE);
  }

  function updateCategory(next: Category | "all") {
    setSelectedCategory(next);
    setVisibleLimit(PAGE_SIZE);
  }

  function updateQuickFilter(next: QuickFilter) {
    setQuickFilter(next);
    setVisibleLimit(PAGE_SIZE);
  }

  function resetFilters() {
    setQuery("");
    setSelectedLang("all");
    setSelectedCategory("all");
    setQuickFilter("all");
    setVisibleLimit(PAGE_SIZE);
  }

  function openCreate() {
    setDrawerMode("create");
    setEditingBook(null);
    setDrawerOpen(true);
  }

  function openEdit(book: Book) {
    setDrawerMode("edit");
    setEditingBook(book);
    setDrawerOpen(true);
  }

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
  }, []);

  const handleSaved = useCallback((saved: Book, mode: "create" | "edit") => {
    setBooks((prev) => {
      if (mode === "create") {
        return [saved, ...prev.filter((item) => item.id !== saved.id)];
      }
      return prev.map((item) => (item.id === saved.id ? saved : item));
    });
    setDrawerOpen(false);
    setToast(
      mode === "create"
        ? `Added "${saved.title}" to catalog.`
        : `Saved changes to "${saved.title}".`,
    );
  }, []);

  const handleDeleted = useCallback((id: string, title: string) => {
    setBooks((prev) => prev.filter((item) => item.id !== id));
    setDrawerOpen(false);
    setToast(`Deleted "${title}" from catalog.`);
  }, []);

  async function handleSignOut() {
    if (signingOut || isRefreshing) return;
    setSigningOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } catch {
      // Refresh anyway to confirm current server session state.
    }
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={`${styles.inner} ${styles.headerInner}`}>
          <div className={styles.headerLeft}>
            <Link
              href="/"
              className={styles.brandMark}
              aria-label="Ultimate Programming Books home"
            >
              <BrandLogo size={24} />
            </Link>
            <h1 className={styles.pageTitle}>Catalog admin</h1>
            <span className={storageBadgeClass(storageMode)}>
              {storageLabel(storageMode)}
            </span>
            <span className={styles.userTag}>{username}</span>
          </div>

          <div className={styles.headerRight}>
            <button
              type="button"
              className={styles.addBtn}
              onClick={openCreate}
            >
              <PlusIcon size={15} />
              <span>Add book</span>
            </button>
            <Link href="/" className={styles.headerLink}>
              View site
            </Link>
            <ThemeToggle />
            <button
              type="button"
              className={styles.signOutBtn}
              onClick={() => void handleSignOut()}
              disabled={signingOut || isRefreshing}
            >
              {signingOut || isRefreshing ? "Signing out..." : "Sign out"}
            </button>
          </div>
        </div>
      </header>

      <main className={`${styles.inner} ${styles.main}`}>
        {storageMode === "readonly" ? (
          <div className={styles.readonlyNotice} role="status">
            <AlertIcon size={16} className={styles.noticeIcon} />
            <div>
              Live edits on Vercel require <code>GITHUB_ADMIN_TOKEN</code> (a
              fine-grained GitHub personal access token with Contents read and
              write permissions) in Environment Variables.
            </div>
          </div>
        ) : null}

        <div
          className={styles.quickBar}
          role="group"
          aria-label="Quick catalog filters"
        >
          <button
            type="button"
            className={
              quickFilter === "all" ? styles.quickTabActive : styles.quickTab
            }
            aria-pressed={quickFilter === "all"}
            onClick={() => updateQuickFilter("all")}
          >
            All ({counts.all})
          </button>
          <button
            type="button"
            className={
              quickFilter === "drive" ? styles.quickTabActive : styles.quickTab
            }
            aria-pressed={quickFilter === "drive"}
            onClick={() => updateQuickFilter("drive")}
          >
            Drive PDF ({counts.drive})
          </button>
          <button
            type="button"
            className={
              quickFilter === "missing-pdf"
                ? styles.quickTabActive
                : styles.quickTab
            }
            aria-pressed={quickFilter === "missing-pdf"}
            onClick={() => updateQuickFilter("missing-pdf")}
          >
            Missing PDF ({counts.missingPdf})
          </button>
          {counts.missingCover > 0 ? (
            <button
              type="button"
              className={
                quickFilter === "missing-cover"
                  ? styles.quickTabActive
                  : styles.quickTab
              }
              aria-pressed={quickFilter === "missing-cover"}
              onClick={() => updateQuickFilter("missing-cover")}
            >
              Missing cover ({counts.missingCover})
            </button>
          ) : null}
        </div>

        <section className={styles.toolbar} aria-label="Search and filter books">
          <div className={styles.toolbarTop}>
            <div className={styles.searchWrap}>
              <SearchIcon size={16} className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                placeholder="Search title, author, edition, or language..."
                aria-label="Search books"
                value={query}
                onChange={(e) => updateQuery(e.target.value)}
              />
              {query ? (
                <button
                  type="button"
                  className={styles.searchClear}
                  onClick={() => updateQuery("")}
                  aria-label="Clear search"
                >
                  <CloseIcon size={15} />
                </button>
              ) : null}
            </div>

            <div className={styles.selectWrap}>
              <select
                className={styles.langSelect}
                aria-label="Filter by language"
                value={selectedLang}
                onChange={(e) => updateLang(e.target.value)}
              >
                <option value="all">All languages ({books.length})</option>
                {LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label} ({counts.byLang.get(lang.id) ?? 0})
                  </option>
                ))}
              </select>
              <ChevronDownIcon size={15} className={styles.selectChevron} />
            </div>

            <div
              className={styles.viewToggle}
              role="group"
              aria-label="View mode"
            >
              <button
                type="button"
                className={
                  viewMode === "grid" ? styles.viewBtnActive : styles.viewBtn
                }
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
              >
                <GridIcon size={15} />
                <span>Grid</span>
              </button>
              <button
                type="button"
                className={
                  viewMode === "list" ? styles.viewBtnActive : styles.viewBtn
                }
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
              >
                <ListIcon size={15} />
                <span>List</span>
              </button>
            </div>
          </div>

          <div className={styles.toolbarBottom}>
            <div
              className={styles.categoryRow}
              role="group"
              aria-label="Filter by category"
            >
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={
                    selectedCategory === cat.id
                      ? styles.catBtnActive
                      : styles.catBtn
                  }
                  aria-pressed={selectedCategory === cat.id}
                  onClick={() => updateCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className={styles.summaryActions}>
              <p className={styles.resultCount}>
                Showing {filteredBooks.length} of {books.length} books
              </p>
              <button
                type="button"
                className={styles.resetBtn}
                disabled={!hasActiveFilters}
                onClick={resetFilters}
              >
                Reset filters
              </button>
            </div>
          </div>
        </section>

        {filteredBooks.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className={styles.emptyTitle}>No books match these filters</h2>
            <p className={styles.emptyBody}>
              Try clearing your search or switching language and category filters.
            </p>
            <div className={styles.emptyActions}>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className={styles.resetBtn}
                  onClick={resetFilters}
                >
                  Reset filters
                </button>
              ) : null}
              <button
                type="button"
                className={styles.addBtn}
                onClick={openCreate}
              >
                <PlusIcon size={15} />
                <span>Add book</span>
              </button>
            </div>
          </div>
        ) : viewMode === "grid" ? (
          <div className={styles.grid}>
            {visibleBooks.map((book) => {
              const langLabel =
                LANGUAGE_LABELS.get(book.language) ?? book.language;
              const catLabel =
                CATEGORY_LABELS.get(book.category) ?? book.category;
              const pdfInfo = pdfBadgeInfo(book.driveUrl);
              const authorText = book.author?.trim() || "";

              return (
                <article key={book.id} className={styles.card}>
                  <div className={styles.coverWrap}>
                    <BookCover
                      src={coverSrcForBook(book)}
                      title={book.title}
                    />
                  </div>

                  <div className={styles.cardMeta}>
                    <div className={styles.badges}>
                      <span className={styles.catBadge}>{catLabel}</span>
                      <span className={styles.langBadge}>{langLabel}</span>
                    </div>
                    <h2 className={styles.cardTitle}>{book.title}</h2>
                    <p
                      className={
                        authorText ? styles.cardAuthor : styles.cardAuthorMuted
                      }
                    >
                      {authorText || "Author TBA"}
                    </p>
                    {book.edition?.trim() ? (
                      <p className={styles.cardEdition}>{book.edition}</p>
                    ) : null}
                  </div>

                  <div className={styles.cardFooter}>
                    <span className={pdfInfo.className}>{pdfInfo.label}</span>
                    <button
                      type="button"
                      className={styles.cardEditBtn}
                      onClick={() => openEdit(book)}
                    >
                      <PencilIcon size={13} />
                      <span>Edit</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className={styles.listCard}>
            <div className={styles.listHeader} aria-hidden="true">
              <span />
              <span>Book</span>
              <span>Language</span>
              <span>Category</span>
              <span>Edition</span>
              <span>Link</span>
              <span />
            </div>

            {visibleBooks.map((book) => {
              const langLabel =
                LANGUAGE_LABELS.get(book.language) ?? book.language;
              const catLabel =
                CATEGORY_LABELS.get(book.category) ?? book.category;
              const pdfInfo = pdfBadgeInfo(book.driveUrl);
              const authorText = book.author?.trim() || "";

              return (
                <div key={book.id} className={styles.listRow}>
                  <div className={styles.listThumb}>
                    {coverSrcForBook(book).trim() ? (
                      <BookCover
                        src={coverSrcForBook(book)}
                        title={book.title}
                      />
                    ) : (
                      <div className={styles.listThumbBlank} aria-hidden="true" />
                    )}
                  </div>

                  <div className={styles.listBookCell}>
                    <p className={styles.listTitle}>{book.title}</p>
                    <p
                      className={
                        authorText ? styles.listAuthor : styles.listAuthorMuted
                      }
                    >
                      {authorText || "Author TBA"}
                    </p>
                    <div className={styles.listMobileMeta}>
                      <span className={styles.catBadge}>{catLabel}</span>
                      <span className={styles.langBadge}>{langLabel}</span>
                      <span className={pdfInfo.className}>{pdfInfo.label}</span>
                    </div>
                  </div>

                  <div className={styles.listCell}>{langLabel}</div>
                  <div className={styles.listCell}>{catLabel}</div>
                  <div className={styles.listCell}>
                    {book.edition?.trim() || "-"}
                  </div>
                  <div className={styles.listCell}>
                    <span className={pdfInfo.className}>{pdfInfo.label}</span>
                  </div>

                  <button
                    type="button"
                    className={styles.listEditBtn}
                    aria-label={`Edit ${book.title}`}
                    title="Edit book"
                    onClick={() => openEdit(book)}
                  >
                    <PencilIcon size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {filteredBooks.length > visibleBooks.length ? (
          <div className={styles.pagination}>
            <p className={styles.resultCount}>
              Showing {visibleBooks.length} of {filteredBooks.length} books
            </p>
            <div className={styles.paginationButtons}>
              <button
                type="button"
                className={styles.pageBtn}
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
              >
                Show 60 more
              </button>
              <button
                type="button"
                className={styles.pageBtn}
                onClick={() => setVisibleLimit(filteredBooks.length)}
              >
                Show all ({filteredBooks.length})
              </button>
            </div>
          </div>
        ) : null}
      </main>

      <BookEditorDrawer
        open={drawerOpen}
        mode={drawerMode}
        book={editingBook}
        storageMode={storageMode}
        onClose={closeDrawer}
        onSaved={handleSaved}
        onDeleted={handleDeleted}
      />

      <div className={styles.toastRegion} role="status" aria-live="polite">
        {toast ? (
          <div className={styles.toast}>
            <CheckIcon size={16} />
            <span>{toast}</span>
            <button
              type="button"
              className={styles.toastClose}
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
