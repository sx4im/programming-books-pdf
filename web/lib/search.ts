import { LANGUAGES } from "../data/languages";

export type SearchEntry = {
  id: string;
  title: string;
  author: string;
  language: string;
  edition: string;
  cover: string;
};

export type SearchHit = SearchEntry & {
  /** Shelves holding this title; the first is where the result opens. */
  languages: { id: string; label: string }[];
  score: number;
};

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/c\+\+/g, "cpp")
    .replace(/c#/g, "csharp")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const LABELS = new Map(LANGUAGES.map((l) => [l.id, l.label]));

type Indexed = {
  entry: SearchEntry;
  title: string;
  mainTitle: string;
  author: string;
  haystack: string;
};

export function buildIndex(entries: SearchEntry[]): Indexed[] {
  return entries.map((entry) => {
    const label = LABELS.get(entry.language) ?? entry.language;
    const title = normalize(entry.title);
    const author = normalize(entry.author);
    return {
      entry,
      title,
      mainTitle: normalize(entry.title.split(":")[0]),
      author,
      haystack: ` ${title} ${author} ${normalize(label)} ${entry.language} ${normalize(entry.edition)} `,
    };
  });
}

const startsWord = (text: string, word: string) => ` ${text}`.includes(` ${word}`);

/**
 * Every query word must start a word somewhere (title, author, language,
 * edition), so "clean" finds "Clean Code" but not the author "McLean".
 * Ranking prefers exact and prefix title matches over author or
 * language-only matches. A title on several shelves is returned once.
 */
export function search(index: Indexed[], query: string, limit = 8): { hits: SearchHit[]; total: number } {
  const q = normalize(query);
  if (!q) return { hits: [], total: 0 };
  const words = q.split(" ");

  const byTitle = new Map<string, SearchHit>();
  for (const item of index) {
    if (!words.every((w) => item.haystack.includes(` ${w}`))) continue;
    const t = item.title;
    let score: number;
    if (t === q || item.mainTitle === q) score = 100;
    else if (t.startsWith(q)) score = 80;
    else if (startsWord(t, q)) score = 65;
    else if (words.every((w) => startsWord(t, w))) score = 45;
    else if (startsWord(item.author, q)) score = 30;
    else score = 10;
    if (item.entry.author) score += 1;
    if (item.entry.cover.startsWith("http")) score += 1;

    const lang = { id: item.entry.language, label: LABELS.get(item.entry.language) ?? item.entry.language };
    const existing = byTitle.get(t);
    if (existing) {
      if (score > existing.score) {
        byTitle.set(t, { ...item.entry, score, languages: [lang, ...existing.languages] });
      } else {
        existing.languages.push(lang);
      }
    } else {
      byTitle.set(t, { ...item.entry, score, languages: [lang] });
    }
  }

  const scored = [...byTitle.values()].sort(
    (a, b) => b.score - a.score || a.title.length - b.title.length,
  );
  return { hits: scored.slice(0, limit), total: scored.length };
}
