"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LANGUAGES } from "../../data/languages";
import type { BookStorageMode } from "../../lib/books-server";
import { isDrivePdfUrl } from "../../lib/public-books";
import { CATEGORIES, type Book, type Category } from "../../lib/types";
import { AlertIcon, ChevronDownIcon, CloseIcon } from "./AdminIcons";
import styles from "./BookEditorDrawer.module.css";

type Props = {
  open: boolean;
  mode: "create" | "edit";
  book: Book | null;
  storageMode: BookStorageMode;
  onClose: () => void;
  onSaved: (book: Book, mode: "create" | "edit") => void;
  onDeleted: (id: string, title: string) => void;
};

type FormValues = {
  title: string;
  author: string;
  edition: string;
  language: string;
  category: Category;
  coverImage: string;
  driveUrl: string;
};

type ApiBookResponse = {
  ok?: boolean;
  book?: Book;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
};

const EDITABLE_CATEGORIES = CATEGORIES.filter(
  (c): c is { id: Category; label: string } => c.id !== "all",
);

function getInitialValues(mode: "create" | "edit", book: Book | null): FormValues {
  if (mode === "edit" && book) {
    return {
      title: book.title || "",
      author: book.author || "",
      edition: book.edition || "",
      language: book.language || LANGUAGES[0].id,
      category: book.category || "beginner",
      coverImage: book.coverImage || "",
      driveUrl: book.driveUrl || "",
    };
  }
  return {
    title: "",
    author: "",
    edition: "",
    language: LANGUAGES[0].id,
    category: "beginner",
    coverImage: "",
    driveUrl: "",
  };
}

function getSafePreviewUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\/covers\/[a-z0-9._-]+$/i.test(trimmed) && !trimmed.includes("..")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function BookEditorDrawer({
  open,
  mode,
  book,
  storageMode,
  onClose,
  onSaved,
  onDeleted,
}: Props) {
  const titleId = useId();
  const baseId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const previewImgRef = useRef<HTMLImageElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const handleCloseRef = useRef<() => void>(() => {});
  const submitFormRef = useRef<() => Promise<void>>(async () => {});

  const [mounted, setMounted] = useState(false);
  const [values, setValues] = useState<FormValues>(() =>
    getInitialValues(mode, book),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [topError, setTopError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [previewState, setPreviewState] = useState<
    "idle" | "loading" | "loaded" | "error"
  >("idle");
  const [previewDims, setPreviewDims] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [previewWide, setPreviewWide] = useState(false);

  const busy = submitting || deleting;
  const isReadonly = storageMode === "readonly";

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setValues(getInitialValues(mode, book));
    setFieldErrors({});
    setTopError(null);
    setSubmitting(false);
    setDeleting(false);
    setConfirmDelete(false);
  }, [open, mode, book]);

  const trimmedCover = values.coverImage.trim();
  const safePreviewUrl = getSafePreviewUrl(trimmedCover);

  useEffect(() => {
    if (!safePreviewUrl) {
      setPreviewState("idle");
      setPreviewDims(null);
      setPreviewWide(false);
      return;
    }
    setPreviewState("loading");
    setPreviewDims(null);
    setPreviewWide(false);
    const img = previewImgRef.current;
    if (img && img.complete) {
      if (img.naturalWidth > 0) {
        setPreviewDims({ w: img.naturalWidth, h: img.naturalHeight });
        setPreviewWide(
          img.naturalHeight > 0 && img.naturalWidth / img.naturalHeight > 0.9,
        );
        setPreviewState("loaded");
      } else {
        setPreviewState("error");
      }
    }
  }, [safePreviewUrl]);

  const handleClose = useCallback(() => {
    if (busy) return;
    onClose();
  }, [busy, onClose]);

  const submitForm = useCallback(async () => {
    if (busy || isReadonly) return;

    const trimmedTitle = values.title.trim();
    if (!trimmedTitle) {
      setFieldErrors({ title: "Book name is required." });
      setTopError(null);
      titleInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setTopError(null);
    setFieldErrors({});

    const payload = {
      title: values.title,
      author: values.author,
      edition: values.edition,
      language: values.language,
      category: values.category,
      coverImage: values.coverImage,
      driveUrl: values.driveUrl,
    };

    try {
      const endpoint =
        mode === "edit" && book
          ? `/api/admin/books/${encodeURIComponent(book.id)}`
          : "/api/admin/books";
      const res = await fetch(endpoint, {
        method: mode === "edit" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as ApiBookResponse;

      if (!res.ok || !data.ok || !data.book) {
        if (data.fieldErrors && Object.keys(data.fieldErrors).length > 0) {
          setFieldErrors(data.fieldErrors);
        }
        setTopError(
          data.error || "Could not save changes. Check the fields and try again.",
        );
        setSubmitting(false);
        return;
      }

      setSubmitting(false);
      onSaved(data.book, mode);
    } catch {
      setTopError("Network error while saving book. Try again.");
      setSubmitting(false);
    }
  }, [busy, isReadonly, values, mode, book, onSaved]);

  useEffect(() => {
    handleCloseRef.current = handleClose;
    submitFormRef.current = submitForm;
  });

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 30);

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        handleCloseRef.current();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void submitFormRef.current();
        return;
      }

      if (e.key === "Tab" && drawerRef.current) {
        const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open || !mounted) return null;

  function updateField<K extends keyof FormValues>(key: K, next: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: next }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }

  async function handleDeleteConfirm() {
    if (mode !== "edit" || !book || busy || isReadonly) return;
    setDeleting(true);
    setTopError(null);

    try {
      const res = await fetch(
        `/api/admin/books/${encodeURIComponent(book.id)}`,
        {
          method: "DELETE",
        },
      );
      const data = (await res.json().catch(() => ({}))) as ApiBookResponse;

      if (!res.ok || !data.ok) {
        setTopError(data.error || "Could not delete this book.");
        setDeleting(false);
        setConfirmDelete(false);
        return;
      }

      setDeleting(false);
      onDeleted(book.id, book.title);
    } catch {
      setTopError("Network error while deleting book. Try again.");
      setDeleting(false);
    }
  }

  const hasDrivePdf = isDrivePdfUrl(values.driveUrl);

  let previewStatusText = "Paste an image address to preview";
  let previewStatusClass = styles.previewStatus;
  if (trimmedCover && !safePreviewUrl) {
    previewStatusText =
      "Use an https://, http://, or /covers/ address to preview.";
    previewStatusClass = styles.previewStatusError;
  } else if (safePreviewUrl) {
    if (previewState === "loading") {
      previewStatusText = "Loading image preview...";
    } else if (previewState === "loaded" && previewDims) {
      previewStatusText = `Loaded ${previewDims.w} × ${previewDims.h}`;
      previewStatusClass = styles.previewStatusOk;
    } else if (previewState === "error") {
      previewStatusText = "Could not load image at this address";
      previewStatusClass = styles.previewStatusError;
    }
  }

  return createPortal(
    <div
      className={styles.backdrop}
      role="presentation"
      onClick={handleClose}
    >
      <div
        ref={drawerRef}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {mode === "edit" ? "Edit book" : "Add book"}
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={handleClose}
            aria-label="Close"
            disabled={busy}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void submitForm();
          }}
          noValidate
        >
          <div className={styles.body}>
            {isReadonly ? (
              <div className={styles.readonlyNotice} role="status">
                <AlertIcon size={16} className={styles.bannerIcon} />
                <span>
                  Read-only mode: configure <code>GITHUB_ADMIN_TOKEN</code> to
                  save edits on Vercel.
                </span>
              </div>
            ) : null}

            {topError ? (
              <div className={styles.alertError} role="alert">
                <AlertIcon size={16} className={styles.bannerIcon} />
                <span>{topError}</span>
              </div>
            ) : null}

            <div className={styles.previewCard}>
              <div className={styles.previewFrame}>
                {safePreviewUrl && previewState !== "error" ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      key={safePreviewUrl}
                      ref={previewImgRef}
                      src={safePreviewUrl}
                      alt="Cover preview"
                      className={`${styles.previewImg} ${previewWide ? styles.previewImgContain : ""}`}
                      onLoad={(e) => {
                        const { naturalWidth: w, naturalHeight: h } =
                          e.currentTarget;
                        setPreviewDims({ w, h });
                        setPreviewWide(h > 0 && w / h > 0.9);
                        setPreviewState("loaded");
                      }}
                      onError={() => setPreviewState("error")}
                    />
                  </>
                ) : (
                  <div className={styles.previewBlank} aria-hidden="true">
                    <span className={styles.previewSpine} />
                    <span className={styles.previewBlankLabel}>Cover</span>
                  </div>
                )}
              </div>

              <div className={styles.previewMeta}>
                <p className={styles.previewLabel}>Cover preview</p>
                <p className={previewStatusClass}>{previewStatusText}</p>
                <button
                  type="button"
                  className={styles.clearCoverBtn}
                  disabled={!trimmedCover || busy}
                  onClick={() => updateField("coverImage", "")}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${baseId}-title`}>
                Book name
              </label>
              <input
                ref={titleInputRef}
                id={`${baseId}-title`}
                name="title"
                type="text"
                className={styles.input}
                required
                value={values.title}
                onChange={(e) => updateField("title", e.target.value)}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={
                  fieldErrors.title ? `${baseId}-title-err` : undefined
                }
              />
              {fieldErrors.title ? (
                <p id={`${baseId}-title-err`} className={styles.fieldError}>
                  {fieldErrors.title}
                </p>
              ) : null}
            </div>

            <div className={styles.rowTwo}>
              <div className={styles.field}>
                <div className={styles.labelRow}>
                  <label className={styles.label} htmlFor={`${baseId}-author`}>
                    Author
                  </label>
                  <span className={styles.optional}>Optional</span>
                </div>
                <input
                  id={`${baseId}-author`}
                  name="author"
                  type="text"
                  className={styles.input}
                  value={values.author}
                  onChange={(e) => updateField("author", e.target.value)}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.author)}
                  aria-describedby={
                    fieldErrors.author ? `${baseId}-author-err` : undefined
                  }
                />
                {fieldErrors.author ? (
                  <p id={`${baseId}-author-err`} className={styles.fieldError}>
                    {fieldErrors.author}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <div className={styles.labelRow}>
                  <label className={styles.label} htmlFor={`${baseId}-edition`}>
                    Edition
                  </label>
                  <span className={styles.optional}>Optional</span>
                </div>
                <input
                  id={`${baseId}-edition`}
                  name="edition"
                  type="text"
                  className={styles.input}
                  placeholder="2nd Edition"
                  value={values.edition}
                  onChange={(e) => updateField("edition", e.target.value)}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.edition)}
                  aria-describedby={
                    fieldErrors.edition ? `${baseId}-edition-err` : undefined
                  }
                />
                {fieldErrors.edition ? (
                  <p id={`${baseId}-edition-err`} className={styles.fieldError}>
                    {fieldErrors.edition}
                  </p>
                ) : null}
              </div>
            </div>

            <div className={styles.rowTwo}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor={`${baseId}-language`}>
                  Language
                </label>
                <div className={styles.selectWrap}>
                  <select
                    id={`${baseId}-language`}
                    name="language"
                    className={styles.select}
                    value={values.language}
                    onChange={(e) => updateField("language", e.target.value)}
                    disabled={busy}
                    aria-invalid={Boolean(fieldErrors.language)}
                    aria-describedby={
                      fieldErrors.language ? `${baseId}-language-err` : undefined
                    }
                  >
                    {LANGUAGES.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon size={15} className={styles.selectChevron} />
                </div>
                {fieldErrors.language ? (
                  <p
                    id={`${baseId}-language-err`}
                    className={styles.fieldError}
                  >
                    {fieldErrors.language}
                  </p>
                ) : null}
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`${baseId}-category`}>
                  Category
                </label>
                <div className={styles.selectWrap}>
                  <select
                    id={`${baseId}-category`}
                    name="category"
                    className={styles.select}
                    value={values.category}
                    onChange={(e) =>
                      updateField("category", e.target.value as Category)
                    }
                    disabled={busy}
                    aria-invalid={Boolean(fieldErrors.category)}
                    aria-describedby={
                      fieldErrors.category ? `${baseId}-category-err` : undefined
                    }
                  >
                    {EDITABLE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon size={15} className={styles.selectChevron} />
                </div>
                {fieldErrors.category ? (
                  <p
                    id={`${baseId}-category-err`}
                    className={styles.fieldError}
                  >
                    {fieldErrors.category}
                  </p>
                ) : null}
              </div>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${baseId}-cover`}>
                Cover image address
              </label>
              <input
                id={`${baseId}-cover`}
                name="coverImage"
                type="text"
                inputMode="url"
                className={styles.input}
                placeholder="https://..."
                value={values.coverImage}
                onChange={(e) => updateField("coverImage", e.target.value)}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.coverImage)}
                aria-describedby={`${baseId}-cover-help${fieldErrors.coverImage ? ` ${baseId}-cover-err` : ""}`}
              />
              <p id={`${baseId}-cover-help`} className={styles.helper}>
                Paste a direct image link (https://...). No file uploads.
              </p>
              {fieldErrors.coverImage ? (
                <p id={`${baseId}-cover-err`} className={styles.fieldError}>
                  {fieldErrors.coverImage}
                </p>
              ) : null}
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${baseId}-drive`}>
                Book link / Drive PDF URL
              </label>
              <input
                id={`${baseId}-drive`}
                name="driveUrl"
                type="text"
                inputMode="url"
                className={styles.input}
                placeholder="https://drive.google.com/file/d/..."
                value={values.driveUrl}
                onChange={(e) => updateField("driveUrl", e.target.value)}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.driveUrl)}
                aria-describedby={`${baseId}-drive-help${fieldErrors.driveUrl ? ` ${baseId}-drive-err` : ""}`}
              />
              <p
                id={`${baseId}-drive-help`}
                className={hasDrivePdf ? styles.helperPositive : styles.helper}
              >
                {hasDrivePdf
                  ? 'Drive PDF opens with "Read book"'
                  : 'Other links or empty show "Request book"'}
              </p>
              {fieldErrors.driveUrl ? (
                <p id={`${baseId}-drive-err`} className={styles.fieldError}>
                  {fieldErrors.driveUrl}
                </p>
              ) : null}
            </div>
          </div>

          <div className={styles.footer}>
            {mode === "edit" && book ? (
              <div className={styles.footerLeft}>
                {confirmDelete ? (
                  <>
                    <span className={styles.confirmText}>
                      Delete this book?
                    </span>
                    <button
                      type="button"
                      className={styles.deleteConfirmBtn}
                      disabled={busy || isReadonly}
                      onClick={() => void handleDeleteConfirm()}
                    >
                      {deleting ? "Deleting..." : "Confirm delete"}
                    </button>
                    <button
                      type="button"
                      className={styles.cancelBtn}
                      disabled={busy}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    disabled={busy || isReadonly}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete
                  </button>
                )}
              </div>
            ) : null}

            <div className={styles.footerRight}>
              <button
                type="button"
                className={styles.cancelBtn}
                disabled={busy}
                onClick={handleClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.submitBtn}
                disabled={busy || isReadonly}
              >
                {submitting
                  ? mode === "edit"
                    ? "Saving..."
                    : "Adding..."
                  : mode === "edit"
                    ? "Save changes"
                    : "Add book"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
