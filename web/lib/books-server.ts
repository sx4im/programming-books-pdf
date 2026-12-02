import { randomBytes } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath, revalidateTag } from "next/cache";
import booksJson from "../data/books.json";
import {
  generateBookId,
  validateBookInput,
  type BookInput,
} from "./book-validation";
import type { Book } from "./types";

export type BookStorageMode = "github" | "local" | "readonly";

export class BookStorageError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "BookStorageError";
    this.status = status;
  }
}

const BUNDLED_BOOKS = booksJson as Book[];

let localWriteQueue: Promise<unknown> = Promise.resolve();

function getLocalBooksPath(): string {
  return path.join(process.cwd(), "data/books.json");
}

function getGithubConfig() {
  const owner = process.env.GITHUB_REPO_OWNER?.trim() || "sx4im";
  const repo = process.env.GITHUB_REPO_NAME?.trim() || "programming-books-pdf";
  const branch = process.env.GITHUB_REPO_BRANCH?.trim() || "main";
  const filePath =
    process.env.GITHUB_BOOKS_PATH?.trim() || "web/data/books.json";
  const encodedPath = filePath
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  const token =
    process.env.GITHUB_ADMIN_TOKEN?.trim() ||
    (process.env.VERCEL === "1" ? process.env.GITHUB_TOKEN?.trim() : "") ||
    "";

  return { owner, repo, branch, filePath, encodedPath, token };
}

function githubHeaders(token: string, accept: string): HeadersInit {
  return {
    Accept: accept,
    Authorization: `Bearer ${token}`,
    "User-Agent": "programming-books-pdf-admin",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export function getBookStorageMode(): BookStorageMode {
  if (
    process.env.ADMIN_STORAGE !== "local" &&
    Boolean(
      process.env.GITHUB_ADMIN_TOKEN?.trim() ||
        (process.env.VERCEL === "1" && process.env.GITHUB_TOKEN?.trim()),
    )
  ) {
    return "github";
  }
  if (process.env.VERCEL === "1") {
    return "readonly";
  }
  return "local";
}

function parseBooksArray(raw: string): Book[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Book[]) : null;
  } catch {
    return null;
  }
}

async function readLocalBooks(fallbackToBundled: boolean): Promise<Book[]> {
  try {
    const raw = await readFile(getLocalBooksPath(), "utf8");
    const parsed = parseBooksArray(raw);
    if (parsed) return parsed;
    if (fallbackToBundled) return BUNDLED_BOOKS;
    throw new BookStorageError("Local books.json is malformed.", 500);
  } catch (err) {
    if (err instanceof BookStorageError) throw err;
    if (fallbackToBundled) return BUNDLED_BOOKS;
    throw new BookStorageError("Could not read local books.json.", 500);
  }
}

async function readGithubBooksWithSha(): Promise<{
  books: Book[];
  sha: string;
}> {
  const { owner, repo, branch, encodedPath, token } = getGithubConfig();
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: githubHeaders(token, "application/vnd.github+json"),
      cache: "no-store",
    });
  } catch {
    throw new BookStorageError("Could not reach GitHub API.", 502);
  }

  if (res.status === 401 || res.status === 403) {
    throw new BookStorageError(
      "GitHub token is missing Contents read/write access.",
      502,
    );
  }
  if (!res.ok) {
    throw new BookStorageError(
      `Failed to load catalog from GitHub (${res.status}).`,
      502,
    );
  }

  const data = (await res.json()) as {
    sha?: string;
    encoding?: string;
    content?: string;
  };
  if (!data.sha) {
    throw new BookStorageError("GitHub response did not include file SHA.", 502);
  }

  let rawText = "";
  if (typeof data.content === "string" && data.content.length > 0) {
    rawText = Buffer.from(
      data.content.replace(/\n/g, ""),
      data.encoding === "base64" || !data.encoding ? "base64" : "utf8",
    ).toString("utf8");
  } else {
    // Contents API omits content when the file exceeds 1 MB; fall back to Git Blob API.
    const blobUrl = `https://api.github.com/repos/${owner}/${repo}/git/blobs/${encodeURIComponent(data.sha)}`;
    let blobRes: Response;
    try {
      blobRes = await fetch(blobUrl, {
        headers: githubHeaders(token, "application/vnd.github+json"),
        cache: "no-store",
      });
    } catch {
      throw new BookStorageError("Could not reach GitHub Blob API.", 502);
    }
    if (blobRes.status === 401 || blobRes.status === 403) {
      throw new BookStorageError(
        "GitHub token is missing Contents read/write access.",
        502,
      );
    }
    if (!blobRes.ok) {
      throw new BookStorageError(
        `Failed to load catalog blob from GitHub (${blobRes.status}).`,
        502,
      );
    }
    const blob = (await blobRes.json()) as {
      encoding?: string;
      content?: string;
    };
    if (typeof blob.content !== "string") {
      throw new BookStorageError("GitHub blob response was empty.", 502);
    }
    rawText = Buffer.from(
      blob.content.replace(/\n/g, ""),
      blob.encoding === "base64" ? "base64" : "utf8",
    ).toString("utf8");
  }

  const books = parseBooksArray(rawText);
  if (!books) {
    throw new BookStorageError("Catalog file on GitHub is not valid JSON.", 502);
  }

  return { books, sha: data.sha };
}

async function writeGithubBooks(
  nextBooks: Book[],
  sha: string,
  message: string,
): Promise<void> {
  const { owner, repo, branch, encodedPath, token } = getGithubConfig();
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}`;
  const formatted = JSON.stringify(nextBooks, null, 2) + "\n";

  let res: Response;
  try {
    res = await fetch(url, {
      method: "PUT",
      headers: {
        ...githubHeaders(token, "application/vnd.github+json"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message,
        content: Buffer.from(formatted, "utf8").toString("base64"),
        sha,
        branch,
      }),
      cache: "no-store",
    });
  } catch {
    throw new BookStorageError("Could not reach GitHub API to save changes.", 502);
  }

  if (res.status === 409) {
    throw new BookStorageError(
      "Catalog changed on GitHub. Reload and try again.",
      409,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new BookStorageError(
      "GitHub token is missing Contents read/write access.",
      502,
    );
  }
  if (!res.ok) {
    throw new BookStorageError(
      `Failed to commit catalog update to GitHub (${res.status}).`,
      502,
    );
  }
}

async function writeLocalBooksAtomic(nextBooks: Book[]): Promise<void> {
  const target = getLocalBooksPath();
  const tmpPath = `${target}.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`;
  const formatted = JSON.stringify(nextBooks, null, 2) + "\n";

  try {
    await writeFile(tmpPath, formatted, "utf8");
    await rename(tmpPath, target);
  } catch (err) {
    await unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

function runSerializedLocalWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = localWriteQueue.then(task, task);
  localWriteQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function revalidateBooks(languages: Iterable<string>): void {
  revalidateTag("books");
  revalidatePath("/");
  revalidatePath("/library");
  revalidatePath("/search-index.json");
  for (const lang of new Set(languages)) {
    if (lang) revalidatePath(`/library/${lang}`);
  }
}

export async function getAllBooks(): Promise<Book[]> {
  const mode = getBookStorageMode();
  if (mode === "readonly") {
    return BUNDLED_BOOKS;
  }
  if (mode === "local") {
    return readLocalBooks(true);
  }

  const { owner, repo, branch, encodedPath, token } = getGithubConfig();
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

  try {
    const res = await fetch(url, {
      headers: {
        ...githubHeaders(token, "application/vnd.github.raw+json"),
        "Cache-Control": "no-cache",
      },
      next: { revalidate: 300, tags: ["books"] },
    });
    if (!res.ok) return BUNDLED_BOOKS;
    const raw = await res.text();
    const parsed = parseBooksArray(raw);
    return parsed ?? BUNDLED_BOOKS;
  } catch {
    return BUNDLED_BOOKS;
  }
}

export async function getBooksForAdmin(): Promise<Book[]> {
  const mode = getBookStorageMode();
  if (mode === "readonly") {
    return BUNDLED_BOOKS;
  }
  if (mode === "local") {
    return readLocalBooks(true);
  }
  const { books } = await readGithubBooksWithSha();
  return books;
}

export async function getBookById(id: string): Promise<Book | undefined> {
  const books = await getAllBooks();
  return books.find((book) => book.id === id);
}

type MutationPlan<T> = {
  nextBooks: Book[];
  result: T;
  commitMessage: string;
  languages: string[];
};

async function mutateBooks<T>(
  planner: (books: Book[]) => MutationPlan<T>,
): Promise<T> {
  const mode = getBookStorageMode();
  if (mode === "readonly") {
    throw new BookStorageError(
      "Live edits on Vercel require GITHUB_ADMIN_TOKEN (fine-grained GitHub PAT with Contents read/write) in Environment Variables.",
      503,
    );
  }

  if (mode === "local") {
    const outcome = await runSerializedLocalWrite(async () => {
      const books = await readLocalBooks(false);
      const plan = planner(books);
      await writeLocalBooksAtomic(plan.nextBooks);
      return plan;
    });
    revalidateBooks(outcome.languages);
    return outcome.result;
  }

  const { books, sha } = await readGithubBooksWithSha();
  const plan = planner(books);
  await writeGithubBooks(plan.nextBooks, sha, plan.commitMessage);
  revalidateBooks(plan.languages);
  return plan.result;
}

export async function createBook(input: BookInput): Promise<Book> {
  const checked = validateBookInput(input);
  if (!checked.ok) {
    throw new BookStorageError(checked.error, 400);
  }
  const data = checked.data;

  return mutateBooks((books) => {
    const existingIds = new Set(books.map((b) => b.id));
    const book: Book = {
      id: generateBookId(data.language, data.title, existingIds),
      title: data.title,
      author: data.author,
      language: data.language,
      category: data.category,
      edition: data.edition,
      driveUrl: data.driveUrl,
      coverImage: data.coverImage,
    };

    return {
      nextBooks: [...books, book],
      result: book,
      commitMessage: `admin: add ${book.title}`,
      languages: [book.language],
    };
  });
}

export async function updateBook(id: string, input: BookInput): Promise<Book> {
  const checked = validateBookInput(input);
  if (!checked.ok) {
    throw new BookStorageError(checked.error, 400);
  }
  const data = checked.data;

  return mutateBooks((books) => {
    const index = books.findIndex((b) => b.id === id);
    if (index === -1) {
      throw new BookStorageError("Book not found.", 404);
    }
    const existing = books[index];
    const updated: Book = {
      id: existing.id,
      title: data.title,
      author: data.author,
      language: data.language,
      category: data.category,
      edition: data.edition,
      driveUrl: data.driveUrl,
      coverImage: data.coverImage,
    };
    const nextBooks = books.slice();
    nextBooks[index] = updated;

    return {
      nextBooks,
      result: updated,
      commitMessage: `admin: update ${updated.title}`,
      languages: [existing.language, updated.language],
    };
  });
}

export async function deleteBook(id: string): Promise<Book> {
  return mutateBooks((books) => {
    const existing = books.find((b) => b.id === id);
    if (!existing) {
      throw new BookStorageError("Book not found.", 404);
    }
    return {
      nextBooks: books.filter((b) => b.id !== id),
      result: existing,
      commitMessage: `admin: remove ${existing.title}`,
      languages: [existing.language],
    };
  });
}
