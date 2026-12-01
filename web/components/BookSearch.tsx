"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { buildIndex, search, type SearchEntry, type SearchHit } from "../lib/search";
import { requestBookMailto } from "../lib/contact";
import styles from "./BookSearch.module.css";

type Props = {
  bookCount: number;
};

let indexPromise: Promise<ReturnType<typeof buildIndex>> | null = null;

function loadIndex() {
  indexPromise ??= fetch("/search-index.json")
    .then((res) => {
      if (!res.ok) throw new Error(`search index ${res.status}`);
      return res.json() as Promise<SearchEntry[]>;
    })
    .then(buildIndex)
    .catch((err) => {
      indexPromise = null;
      throw err;
    });
  return indexPromise;
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function Highlight({ text, query }: { text: string; query: string }) {
  const words = query.trim().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map(escapeRegExp).join("|")})`, "ig");
  return (
    <>
      {text.split(re).map((part, i) =>
        i % 2 === 1 ? <mark key={i}>{part}</mark> : part,
      )}
    </>
  );
}

function Thumb({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className={styles.thumbBlank} aria-hidden />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={styles.thumb}
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export function BookSearch({ bookCount }: Props) {
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState<ReturnType<typeof buildIndex> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const ensureIndex = useCallback(() => {
    if (index) return;
    setLoadError(false);
    loadIndex().then(setIndex, () => setLoadError(true));
  }, [index]);

  const { hits, total } = useMemo(
    () => (index ? search(index, query) : { hits: [] as SearchHit[], total: 0 }),
    [index, query],
  );

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA";
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    function onPointer(e: PointerEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  function openHit(hit: SearchHit) {
    setOpen(false);
    router.push(`/library/${hit.language}?q=${encodeURIComponent(hit.title)}`);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (hits.length ? (i + 1) % hits.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (hits.length ? (i - 1 + hits.length) % hits.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = hits[active];
      if (hit) openHit(hit);
      else if (query.trim() && index) window.location.assign(requestBookMailto(query.trim()));
    } else if (e.key === "Escape") {
      if (open) setOpen(false);
      else setQuery("");
    }
  }

  const trimmed = query.trim();
  const showPanel = open && trimmed.length > 0;
  const activeId = hits[active] ? `${listId}-${active}` : undefined;

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <form
        role="search"
        className={styles.field}
        onSubmit={(e) => e.preventDefault()}
      >
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden>
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <label className="sr-only" htmlFor={`${listId}-input`}>
          Search all books
        </label>
        <input
          id={`${listId}-input`}
          ref={inputRef}
          className={styles.input}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel ? activeId : undefined}
          placeholder={`Search ${bookCount} books by title, author, or language`}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onFocus={() => {
            ensureIndex();
            setOpen(true);
          }}
          onChange={(e) => {
            ensureIndex();
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        {query ? (
          <button
            type="button"
            className={styles.clear}
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        ) : (
          <kbd className={styles.kbd} aria-hidden>
            /
          </kbd>
        )}
      </form>

      {showPanel ? (
        <div className={styles.panel}>
          {!index ? (
            <p className={styles.status} role="status">
              {loadError ? (
                <>
                  Couldn&apos;t load the catalog.{" "}
                  <button type="button" className={styles.linkBtn} onClick={ensureIndex}>
                    Try again
                  </button>
                </>
              ) : (
                "Loading books…"
              )}
            </p>
          ) : hits.length === 0 ? (
            <div className={styles.empty} role="status">
              <p className={styles.emptyTitle}>
                No book found for “{trimmed}”
              </p>
              <p className={styles.emptyBody}>
                Tell us and we&apos;ll add it to the library.
              </p>
              <a className={styles.requestBtn} href={requestBookMailto(trimmed)}>
                Request “{trimmed}” by email
              </a>
            </div>
          ) : (
            <>
              <ul className={styles.list} id={listId} role="listbox" aria-label="Books">
                {hits.map((hit, i) => (
                  <li
                    key={hit.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={i === active ? styles.optionActive : styles.option}
                    onPointerMove={() => setActive(i)}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => openHit(hit)}
                  >
                    <Thumb src={hit.cover} />
                    <span className={styles.meta}>
                      <span className={styles.title}>
                        <Highlight text={hit.title} query={trimmed} />
                      </span>
                      <span className={styles.author}>
                        {hit.author ? <Highlight text={hit.author} query={trimmed} /> : "Author TBA"}
                      </span>
                      <span className={styles.tags}>
                        {hit.languages.map((lang) => (
                          <span key={lang.id} className={styles.lang}>
                            {lang.label}
                          </span>
                        ))}
                        {hit.edition ? <span className={styles.edition}>{hit.edition}</span> : null}
                      </span>
                    </span>
                    <span className={styles.go} aria-hidden>
                      ↵
                    </span>
                  </li>
                ))}
              </ul>
              <p className={styles.footer}>
                {total > hits.length
                  ? `Top ${hits.length} of ${total} matches — keep typing to narrow down`
                  : `${total} ${total === 1 ? "match" : "matches"}`}
                <span className={styles.hint}>↑↓ to move · Enter to open · Esc to close</span>
              </p>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
