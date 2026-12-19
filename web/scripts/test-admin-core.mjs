#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const STUB_NEXT_HEADERS = "test-stub://next-headers";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/headers") {
      return { url: STUB_NEXT_HEADERS, shortCircuit: true };
    }
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file://")) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === STUB_NEXT_HEADERS) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          let jar = new Map();
          let hdrs = new Headers();
          export function __setCookies(entries) {
            jar = new Map(Object.entries(entries));
          }
          export function __setHeaders(entries) {
            hdrs = new Headers(entries);
          }
          export async function cookies() {
            return {
              get(name) {
                const value = jar.get(name);
                return value === undefined ? undefined : { name, value };
              },
            };
          }
          export async function headers() {
            return hdrs;
          }
        `,
      };
    }
    if (url.endsWith(".ts")) {
      const sourceText = readFileSync(fileURLToPath(url), "utf8");
      const { outputText } = ts.transpileModule(sourceText, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      });
      return { format: "module", shortCircuit: true, source: outputText };
    }
    return nextLoad(url, context);
  },
});

const nextHeadersStub = await import("next/headers");
const auth = await import("../lib/admin-auth.ts");
const publicBooks = await import("../lib/public-books.ts");
const validation = await import("../lib/book-validation.ts");
const starAccess = await import("../lib/star-access.ts");
const httpBody = await import("../lib/http-body.ts");

const ENV_KEYS = [
  "NODE_ENV",
  "VERCEL",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_PASSWORD",
  "ADMIN_SESSION_SECRET",
  "STAR_GATE_SECRET",
  "ACCESS_SECRET",
  "GITHUB_TOKEN",
];

function applyEnv(vars) {
  const prev = new Map(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const key of ENV_KEYS) {
    if (Object.hasOwn(vars, key) && vars[key] !== undefined) {
      process.env[key] = vars[key];
    } else {
      delete process.env[key];
    }
  }
  return () => {
    for (const [key, val] of prev) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  };
}

function withEnv(vars, fn) {
  const restore = applyEnv(vars);
  try {
    return fn();
  } finally {
    restore();
  }
}

async function withEnvAsync(vars, fn) {
  const restore = applyEnv(vars);
  try {
    return await fn();
  } finally {
    restore();
  }
}

function makeScryptHash(password, saltBytes = 16) {
  const salt = randomBytes(saltBytes);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

const STRONG_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";

// 1. Fail-closed configuration checks
withEnv({}, () => {
  assert.equal(auth.isAdminConfigured(), false);
  assert.equal(auth.verifyAdminCredentials("admin", "secret"), false);
  assert.equal(auth.verifyAdminSessionToken("anything"), null);
});

withEnv(
  {
    NODE_ENV: "production",
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "StrongPassword123!",
    ADMIN_SESSION_SECRET: "too-short-in-prod",
  },
  () => {
    assert.equal(auth.isAdminConfigured(), false);
  },
);

withEnv(
  {
    NODE_ENV: "production",
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "StrongPassword123!",
    STAR_GATE_SECRET: STRONG_SECRET,
  },
  () => {
    assert.equal(auth.isAdminConfigured(), true);
  },
);

withEnv(
  {
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD_HASH: "scrypt$short$deadbeef",
    ADMIN_SESSION_SECRET: STRONG_SECRET,
  },
  () => {
    assert.equal(auth.isAdminConfigured(), false);
  },
);

// 2. scrypt credential verification and timing oracle invariance
const scryptHash = makeScryptHash("CorrectHorseBatteryStaple!");
withEnv(
  {
    NODE_ENV: "production",
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD_HASH: scryptHash,
    ADMIN_SESSION_SECRET: STRONG_SECRET,
  },
  () => {
    assert.equal(auth.isAdminConfigured(), true);
    assert.equal(
      auth.verifyAdminCredentials("admin", "CorrectHorseBatteryStaple!"),
      true,
    );
    assert.equal(
      auth.verifyAdminCredentials("  admin  ", "CorrectHorseBatteryStaple!"),
      true,
    );
    assert.equal(auth.verifyAdminCredentials("admin", "wrong-pass"), false);

    // Oversized password/username rejected immediately without running scrypt.
    const tOver0 = performance.now();
    const overResult = auth.verifyAdminCredentials("admin", "x".repeat(257));
    const overMs = performance.now() - tOver0;
    assert.equal(overResult, false);
    assert.ok(overMs < 15, `Expected fast rejection for oversized password, took ${overMs.toFixed(3)}ms`);
    assert.equal(auth.verifyAdminCredentials("u".repeat(129), "CorrectHorseBatteryStaple!"), false);

    // Even when username mismatches, scrypt still runs so timing does not fast-fail.
    const t0 = performance.now();
    const mismatchResult = auth.verifyAdminCredentials(
      "wrong-user",
      "CorrectHorseBatteryStaple!",
    );
    const elapsedMs = performance.now() - t0;
    assert.equal(mismatchResult, false);
    assert.ok(
      elapsedMs >= 1,
      `Expected scrypt evaluation on username mismatch, took ${elapsedMs.toFixed(3)}ms`,
    );
  },
);

// 3. Plain password fallback
withEnv(
  {
    NODE_ENV: "production",
    ADMIN_USERNAME: "maintainer",
    ADMIN_PASSWORD: "PlainFallback!2026",
    ADMIN_SESSION_SECRET: STRONG_SECRET,
  },
  () => {
    assert.equal(auth.isAdminConfigured(), true);
    assert.equal(
      auth.verifyAdminCredentials("maintainer", "PlainFallback!2026"),
      true,
    );
    assert.equal(auth.verifyAdminCredentials("maintainer", "nope"), false);
  },
);

// 4. Signed session tokens: sign, verify, tamper, expiry, and rotation invalidation
const baseEnv = {
  NODE_ENV: "production",
  ADMIN_USERNAME: "admin",
  ADMIN_PASSWORD_HASH: scryptHash,
  ADMIN_SESSION_SECRET: STRONG_SECRET,
};

const token = withEnv(baseEnv, () => {
  const now = 1_700_000_000;
  const issued = auth.createAdminSessionToken("admin", now);
  assert.deepEqual(auth.verifyAdminSessionToken(issued, now + 10), {
    username: "admin",
  });

  // Payload structure check
  const [encoded, sig] = issued.split(".");
  const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  assert.equal(payload.u, "admin");
  assert.equal(payload.iat, now);
  assert.equal(payload.exp, now + auth.ADMIN_SESSION_MAX_AGE_SEC);
  assert.match(payload.v, /^[0-9a-f]{16}$/);

  // Tamper signature and payload
  const badSig = `${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`;
  assert.equal(auth.verifyAdminSessionToken(`${encoded}.${badSig}`, now + 10), null);
  const tamperedPayload = Buffer.from(
    JSON.stringify({ ...payload, u: "other" }),
    "utf8",
  ).toString("base64url");
  assert.equal(
    auth.verifyAdminSessionToken(`${tamperedPayload}.${sig}`, now + 10),
    null,
  );

  // Expiry
  assert.equal(
    auth.verifyAdminSessionToken(issued, now + auth.ADMIN_SESSION_MAX_AGE_SEC),
    null,
  );

  return issued;
});

// Secret rotation invalidates existing session
withEnv(
  {
    ...baseEnv,
    ADMIN_SESSION_SECRET: "fedcba9876543210fedcba9876543210fedcba9876543210",
  },
  () => {
    assert.equal(auth.verifyAdminSessionToken(token, 1_700_000_010), null);
  },
);

// Password rotation invalidates existing session
withEnv(
  {
    ...baseEnv,
    ADMIN_PASSWORD_HASH: makeScryptHash("RotatedPassword!"),
  },
  () => {
    assert.equal(auth.verifyAdminSessionToken(token, 1_700_000_010), null);
  },
);

// Username rotation invalidates existing session
withEnv(
  {
    ...baseEnv,
    ADMIN_USERNAME: "newadmin",
  },
  () => {
    assert.equal(auth.verifyAdminSessionToken(token, 1_700_000_010), null);
  },
);

// getAdminSession via next/headers cookie jar
await withEnvAsync(baseEnv, async () => {
  const validNow = auth.createAdminSessionToken("admin");
  nextHeadersStub.__setCookies({ [auth.ADMIN_SESSION_COOKIE]: validNow });
  assert.deepEqual(await auth.getAdminSession(), { username: "admin" });

  nextHeadersStub.__setCookies({});
  assert.equal(await auth.getAdminSession(), null);
});

// 5. Cookie options
withEnv({}, () => {
  const httpReq = new Request("http://127.0.0.1:3099/api/admin/login");
  assert.deepEqual(auth.adminCookieOptions(httpReq), {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 12,
    secure: false,
  });

  const proxiedHttpsReq = new Request("http://127.0.0.1:3099/api/admin/login", {
    headers: { "x-forwarded-proto": "https" },
  });
  assert.equal(auth.adminCookieOptions(proxiedHttpsReq).secure, true);
});

withEnv({ VERCEL: "1" }, () => {
  const req = new Request("http://127.0.0.1:3099/api/admin/login");
  assert.equal(auth.adminCookieOptions(req).secure, true);
});

// 6. Same-origin CSRF check
assert.equal(
  auth.verifySameOrigin(
    new Request("http://localhost:3000/api/admin/books", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    }),
  ),
  true,
);
assert.equal(
  auth.verifySameOrigin(
    new Request("http://127.0.0.1:3099/api/admin/books", {
      method: "POST",
      headers: {
        "x-forwarded-host": "freecodebooks.vercel.app",
        "x-forwarded-proto": "https",
        origin: "https://freecodebooks.vercel.app",
      },
    }),
  ),
  true,
);
assert.equal(
  auth.verifySameOrigin(
    new Request("http://localhost:3000/api/admin/books", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        referer: "http://localhost:3000/admin",
      },
    }),
  ),
  true,
);
assert.equal(
  auth.verifySameOrigin(
    new Request("http://localhost:3000/api/admin/books", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
      },
    }),
  ),
  false,
);
assert.equal(
  auth.verifySameOrigin(
    new Request("http://localhost:3000/api/admin/books", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "null",
        referer: "http://localhost:3000/admin",
      },
    }),
  ),
  false,
);
assert.equal(
  auth.verifySameOrigin(
    new Request("http://localhost:3000/api/admin/books", {
      method: "POST",
      headers: { host: "localhost:3000" },
    }),
  ),
  false,
);

// 7. 3-try / 24-hour login lockout (IP, fingerprint, and signed HttpOnly cookie)
auth.__clearLockoutsForTest();
const ipA = "203.0.113.10";
const ipB = "203.0.113.11";
const startMs = 1_700_000_000_000;

for (let i = 0; i < 3; i += 1) {
  assert.deepEqual(auth.checkLoginRateLimit(ipA, startMs + i * 1000), {
    allowed: true,
  });
  auth.recordFailedLoginAttempt(ipA, startMs + i * 1000);
}
const blocked = auth.checkLoginRateLimit(ipA, startMs + 5000);
assert.equal(blocked.allowed, false);
assert.ok(blocked.retryAfterSec >= 86390 && blocked.retryAfterSec <= 86400);
assert.deepEqual(auth.checkLoginRateLimit(ipB, startMs + 5000), {
  allowed: true,
});

// 24h window expiration resets limit
assert.deepEqual(
  auth.checkLoginRateLimit(ipA, startMs + 24 * 60 * 60 * 1000 + 5000),
  { allowed: true },
);

// Clear resets limit
for (let i = 0; i < 3; i += 1) {
  auth.recordFailedLoginAttempt(ipB, startMs + i * 1000);
}
assert.equal(auth.checkLoginRateLimit(ipB, startMs + 5000).allowed, false);
auth.clearLoginRateLimit(ipB);
assert.deepEqual(auth.checkLoginRateLimit(ipB, startMs + 6000), {
  allowed: true,
});

await withEnvAsync(baseEnv, async () => {
  auth.__clearLockoutsForTest();
  const reqHeaders = {
    "x-vercel-forwarded-for": "198.51.100.77",
    "user-agent": "Mozilla/5.0 TestBrowser",
    "accept-language": "en-US",
  };
  const makeReq = () =>
    new Request("https://freecodebooks.vercel.app/api/admin/login", {
      method: "POST",
      headers: reqHeaders,
    });

  let lockCookie = null;
  const f1 = auth.recordAdminLoginFailure(makeReq(), lockCookie, startMs);
  assert.equal(f1.status.locked, false);
  assert.equal(f1.status.attemptsRemaining, 2);
  lockCookie = f1.cookieValue;
  assert.ok(lockCookie);

  const f2 = auth.recordAdminLoginFailure(makeReq(), lockCookie, startMs + 1000);
  assert.equal(f2.status.locked, false);
  assert.equal(f2.status.attemptsRemaining, 1);
  lockCookie = f2.cookieValue;

  const f3 = auth.recordAdminLoginFailure(makeReq(), lockCookie, startMs + 2000);
  assert.equal(f3.status.locked, true);
  assert.equal(f3.status.attemptsRemaining, 0);
  assert.equal(f3.status.retryAfterSec, 86400);
  assert.equal(f3.status.lockedUntil, startMs + 2000 + 86400 * 1000);
  lockCookie = f3.cookieValue;

  // Second browser without cookie on the same IP is also locked.
  const secondBrowserHeaders = new Headers({
    "x-vercel-forwarded-for": "198.51.100.77",
    "user-agent": "curl/8.0",
  });
  const ipStatus = auth.getAdminLockoutStatus(secondBrowserHeaders, null, startMs + 3000);
  assert.equal(ipStatus.locked, true);
  assert.equal(ipStatus.attemptsRemaining, 0);

  // Cold start simulation: memory wiped, signed HttpOnly cookie still enforces 24h lock!
  auth.__clearLockoutsForTest();
  const mobileSwitchHeaders = new Headers({
    "x-vercel-forwarded-for": "198.51.100.99",
    "user-agent": "Mozilla/5.0 TestBrowser",
  });
  const coldStartStatus = auth.getAdminLockoutStatus(
    mobileSwitchHeaders,
    lockCookie,
    startMs + 3000,
  );
  assert.equal(coldStartStatus.locked, true);
  assert.equal(coldStartStatus.attemptsRemaining, 0);

  // Tampered lockout cookie is ignored.
  const [enc, sig] = lockCookie.split(".");
  const badLockCookie = `${enc}.${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`;
  assert.equal(
    auth.getAdminLockoutStatus(mobileSwitchHeaders, badLockCookie, startMs + 3000).locked,
    false,
  );

  // Server helper reads headers() + cookies().
  nextHeadersStub.__setHeaders(mobileSwitchHeaders);
  nextHeadersStub.__setCookies({ [auth.ADMIN_LOCKOUT_COOKIE]: lockCookie });
  const srvLock = await auth.getAdminLockoutFromServer();
  // Note: startMs is in the past vs Date.now(), so verify with current-time token too.
  assert.equal(srvLock.locked, false);
  const nowSec = Math.floor(Date.now() / 1000);
  const liveToken = auth.createLockoutToken(3, nowSec + 3600, "fp-live");
  nextHeadersStub.__setCookies({ [auth.ADMIN_LOCKOUT_COOKIE]: liveToken });
  const liveSrvLock = await auth.getAdminLockoutFromServer();
  assert.equal(liveSrvLock.locked, true);
  assert.equal(liveSrvLock.attemptsRemaining, 0);

  // Clear unlocks IP + fingerprint.
  auth.recordAdminLoginFailure(makeReq(), null, startMs);
  auth.clearAdminLockout(makeReq());
  assert.equal(auth.getAdminLockoutStatus(new Headers(reqHeaders), null, startMs + 5000).locked, false);
});

// 7b. isDrivePdfUrl checks
assert.equal(publicBooks.isDrivePdfUrl("https://drive.google.com/file/d/abc/view"), true);
assert.equal(publicBooks.isDrivePdfUrl("https://drive.usercontent.google.com/u/0/uc?id=abc"), true);
assert.equal(publicBooks.isDrivePdfUrl("https://docs.google.com/document/d/abc/edit"), true);
assert.equal(publicBooks.isDrivePdfUrl("http://drive.google.com/file/d/abc/view"), false);
assert.equal(publicBooks.isDrivePdfUrl("https://www.manning.com/books/grokking"), false);
assert.equal(publicBooks.isDrivePdfUrl(""), false);

// 8. Book validation
const validRes = validation.validateBookInput({
  title: "  Fluent Python  ",
  author: "  Luciano Ramalho  ",
  edition: "  2nd Edition  ",
  language: "python",
  category: "intermediate",
  coverImage: "https://covers.openlibrary.org/b/id/123-L.jpg",
  driveUrl: "https://drive.google.com/file/d/abc123/view?usp=sharing",
});
assert.equal(validRes.ok, true);
assert.deepEqual(validRes.data, {
  title: "Fluent Python",
  author: "Luciano Ramalho",
  edition: "2nd Edition",
  language: "python",
  category: "intermediate",
  coverImage: "https://covers.openlibrary.org/b/id/123-L.jpg",
  driveUrl: "https://drive.google.com/file/d/abc123/view?usp=sharing",
});

const localCoverRes = validation.validateBookInput({
  title: "Exploring JS",
  language: "javascript",
  category: "beginner",
  coverImage: "/covers/exploring-javascript.jpg",
  driveUrl: "",
});
assert.equal(localCoverRes.ok, true);
assert.equal(localCoverRes.data.author, "");
assert.equal(localCoverRes.data.edition, "");

// Control chars and length bounds
const ctrlTitle = validation.validateBookInput({
  title: "Bad\u0007Title",
  language: "python",
  category: "beginner",
});
assert.equal(ctrlTitle.ok, false);
assert.ok(ctrlTitle.fieldErrors.title);

const longTitle = validation.validateBookInput({
  title: "A".repeat(201),
  language: "python",
  category: "beginner",
});
assert.equal(longTitle.ok, false);
assert.ok(longTitle.fieldErrors.title);

const badLang = validation.validateBookInput({
  title: "Good Title",
  language: "brainfuck",
  category: "beginner",
});
assert.equal(badLang.ok, false);
assert.ok(badLang.fieldErrors.language);

const badCat = validation.validateBookInput({
  title: "Good Title",
  language: "python",
  category: "expert",
});
assert.equal(badCat.ok, false);
assert.ok(badCat.fieldErrors.category);

// Reject dangerous coverImage URLs
for (const badCover of [
  "javascript:alert(1)",
  "data:image/png;base64,abc",
  "vbscript:msgbox(1)",
  "https://user:pass@cdn.example.com/cover.png",
  "/covers/../secret.png",
  "/images/cover.png",
]) {
  const res = validation.validateBookInput({
    title: "Valid Title",
    language: "python",
    category: "beginner",
    coverImage: badCover,
  });
  assert.equal(res.ok, false, `Expected coverImage rejection for ${badCover}`);
  assert.ok(res.fieldErrors.coverImage);
}

// Reject unsafe or blocked driveUrl values
for (const badDrive of [
  "http://drive.google.com/file/d/123/view",
  "https://example.com/book.pdf",
  "https://sub.example.org/book.pdf",
  "https://example.net/book.pdf",
  "https://localhost/book.pdf",
  "https://127.0.0.1/book.pdf",
  "https://0.0.0.0/book.pdf",
  "https://[::1]/book.pdf",
  "https://user:pass@drive.google.com/file/d/123/view",
]) {
  const res = validation.validateBookInput({
    title: "Valid Title",
    language: "python",
    category: "beginner",
    driveUrl: badDrive,
  });
  assert.equal(res.ok, false, `Expected driveUrl rejection for ${badDrive}`);
  assert.ok(res.fieldErrors.driveUrl);
}

// 9. ID generation and collision handling
const ids = new Set(["python-clean-code", "python-clean-code-2", "python-book"]);
assert.equal(validation.generateBookId("python", "Clean Code", ids), "python-clean-code-3");
assert.equal(validation.generateBookId("python", "???", ids), "python-book-2");
assert.equal(validation.generateBookId("rust", "Programming Rust!", ids), "rust-programming-rust");

// 10. Signing keys are purpose-bound: a token HMAC'd with the raw secret is rejected.
withEnv(baseEnv, () => {
  const now = Math.floor(Date.now() / 1000);
  const issued = auth.createAdminSessionToken("admin", now);
  const [encoded] = issued.split(".");
  const rawSig = createHmac("sha256", STRONG_SECRET)
    .update(encoded, "utf8")
    .digest("base64url");
  assert.equal(auth.verifyAdminSessionToken(`${encoded}.${rawSig}`, now + 1), null);
  assert.deepEqual(auth.verifyAdminSessionToken(issued, now + 1), {
    username: "admin",
  });
});

// 11. Star-gate tokens fail closed in production without a real secret.
withEnv({ NODE_ENV: "production" }, () => {
  assert.throws(() => starAccess.createAccessToken("octocat"), starAccess.StarGateConfigError);
  const forged = (() => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const body = `octocat.${exp}`;
    const devKey = createHmac("sha256", "dev-star-gate-secret-change-me")
      .update("star-gate-access-v1")
      .digest();
    return `${body}.${createHmac("sha256", devKey).update(body).digest("base64url")}`;
  })();
  assert.equal(starAccess.verifyAccessToken(forged), null);
});
withEnv({ NODE_ENV: "production", STAR_GATE_SECRET: STRONG_SECRET }, () => {
  const t = starAccess.createAccessToken("OctoCat");
  assert.deepEqual(starAccess.verifyAccessToken(t), { username: "octocat" });
  const [user, exp] = t.split(".");
  const rawSig = createHmac("sha256", STRONG_SECRET)
    .update(`${user}.${exp}`)
    .digest("base64url");
  assert.equal(starAccess.verifyAccessToken(`${user}.${exp}.${rawSig}`), null);
});

// 12. JSON bodies are capped.
{
  const small = await httpBody.readJsonWithLimit(
    new Request("http://x/", { method: "POST", body: JSON.stringify({ a: 1 }) }),
    1024,
  );
  assert.deepEqual(small, { ok: true, data: { a: 1 } });
  const big = await httpBody.readJsonWithLimit(
    new Request("http://x/", { method: "POST", body: JSON.stringify({ a: "x".repeat(5000) }) }),
    1024,
  );
  assert.equal(big.ok, false);
  assert.equal(big.status, 413);
  const bad = await httpBody.readJsonWithLimit(
    new Request("http://x/", { method: "POST", body: "{nope" }),
    1024,
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 400);
}

console.log("OK: all admin-auth and book-validation assertions passed.");
