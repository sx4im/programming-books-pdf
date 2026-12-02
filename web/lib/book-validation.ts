import { LANGUAGES } from "../data/languages";
import type { Category } from "./types";

export type BookInput = {
  title: string;
  author: string;
  edition: string;
  language: string;
  category: Category;
  coverImage: string;
  driveUrl: string;
};

export type ValidationResult =
  | { ok: true; data: BookInput }
  | { ok: false; error: string; fieldErrors: Record<string, string> };

const VALID_LANGUAGES = new Set(LANGUAGES.map((l) => l.id));

const VALID_CATEGORIES = new Set<Category>([
  "beginner",
  "intermediate",
  "advanced",
  "specialized",
  "references",
]);

const BLOCKED_DRIVE_HOSTS = [
  "example.com",
  "example.org",
  "example.net",
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
];

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const LOCAL_COVER_PATH = /^\/covers\/[a-z0-9._-]+$/i;

function readStringField(
  obj: Record<string, unknown>,
  key: string,
  fieldErrors: Record<string, string>,
): string | null {
  const value = obj[key];
  if (value === undefined) return "";
  if (typeof value !== "string") {
    fieldErrors[key] = "Must be text.";
    return null;
  }
  return value.trim();
}

function validateTextField(
  value: string | null,
  key: string,
  label: string,
  opts: { required?: boolean; maxLen: number },
  fieldErrors: Record<string, string>,
): string {
  if (value === null) return "";
  if (opts.required && value.length === 0) {
    fieldErrors[key] = `${label} is required.`;
    return "";
  }
  if (value.length > opts.maxLen) {
    fieldErrors[key] = `${label} must be ${opts.maxLen} characters or fewer.`;
    return "";
  }
  if (CONTROL_CHARS.test(value)) {
    fieldErrors[key] = `${label} cannot contain control characters.`;
    return "";
  }
  return value;
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (!host) return true;
  return BLOCKED_DRIVE_HOSTS.some(
    (blocked) => host === blocked || host.endsWith(`.${blocked}`),
  );
}

function validateCoverImage(
  value: string | null,
  fieldErrors: Record<string, string>,
): string {
  if (value === null) return "";
  if (value.length === 0) return "";
  if (value.length > 1000) {
    fieldErrors.coverImage = "Cover image URL must be 1000 characters or fewer.";
    return "";
  }
  if (CONTROL_CHARS.test(value)) {
    fieldErrors.coverImage = "Cover image URL cannot contain control characters.";
    return "";
  }
  if (LOCAL_COVER_PATH.test(value) && !value.includes("..")) {
    return value;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    fieldErrors.coverImage =
      "Enter a valid http:// or https:// image URL, or /covers/... path.";
    return "";
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    fieldErrors.coverImage =
      "Cover image URL must use http:// or https:// (no data: or script URLs).";
    return "";
  }
  if (parsed.username || parsed.password) {
    fieldErrors.coverImage =
      "Cover image URL cannot include an embedded username or password.";
    return "";
  }
  if (!parsed.hostname) {
    fieldErrors.coverImage = "Enter a valid image URL.";
    return "";
  }

  return value;
}

function validateDriveUrl(
  value: string | null,
  fieldErrors: Record<string, string>,
): string {
  if (value === null) return "";
  if (value.length === 0) return "";
  if (value.length > 1000) {
    fieldErrors.driveUrl = "Book link must be 1000 characters or fewer.";
    return "";
  }
  if (CONTROL_CHARS.test(value)) {
    fieldErrors.driveUrl = "Book link cannot contain control characters.";
    return "";
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    fieldErrors.driveUrl = "Enter a valid https:// URL.";
    return "";
  }

  if (parsed.protocol !== "https:") {
    fieldErrors.driveUrl = "Book link must start with https://.";
    return "";
  }
  if (parsed.username || parsed.password) {
    fieldErrors.driveUrl =
      "Book link cannot include an embedded username or password.";
    return "";
  }
  if (isBlockedHost(parsed.hostname)) {
    fieldErrors.driveUrl =
      "Placeholder or local hostnames are not allowed for book links.";
    return "";
  }

  return value;
}

export function validateBookInput(raw: unknown): ValidationResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      ok: false,
      error: "Invalid book payload.",
      fieldErrors: {},
    };
  }

  const obj = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const title = validateTextField(
    readStringField(obj, "title", fieldErrors),
    "title",
    "Book title",
    { required: true, maxLen: 200 },
    fieldErrors,
  );
  const author = validateTextField(
    readStringField(obj, "author", fieldErrors),
    "author",
    "Author",
    { maxLen: 200 },
    fieldErrors,
  );
  const edition = validateTextField(
    readStringField(obj, "edition", fieldErrors),
    "edition",
    "Edition",
    { maxLen: 80 },
    fieldErrors,
  );

  const language = readStringField(obj, "language", fieldErrors) ?? "";
  if (!fieldErrors.language && !VALID_LANGUAGES.has(language)) {
    fieldErrors.language = "Select a supported language.";
  }

  const categoryRaw = readStringField(obj, "category", fieldErrors) ?? "";
  if (
    !fieldErrors.category &&
    !VALID_CATEGORIES.has(categoryRaw as Category)
  ) {
    fieldErrors.category = "Select a valid category.";
  }

  const coverImage = validateCoverImage(
    readStringField(obj, "coverImage", fieldErrors),
    fieldErrors,
  );
  const driveUrl = validateDriveUrl(
    readStringField(obj, "driveUrl", fieldErrors),
    fieldErrors,
  );

  const firstError = Object.values(fieldErrors)[0];
  if (firstError) {
    return {
      ok: false,
      error: firstError,
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      title,
      author,
      edition,
      language,
      category: categoryRaw as Category,
      coverImage,
      driveUrl,
    },
  };
}

export function generateBookId(
  language: string,
  title: string,
  existingIds: Set<string>,
): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");

  const base = `${language}-${slug || "book"}`;
  if (!existingIds.has(base)) return base;

  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}
