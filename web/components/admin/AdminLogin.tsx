"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandLogo } from "../BrandLogo";
import { ThemeToggle } from "../ThemeToggle";
import { AlertIcon, EyeIcon, EyeOffIcon } from "./AdminIcons";
import styles from "./AdminLogin.module.css";

const LOCKOUT_STORAGE_KEY = "upb-admin-lock-until";
const MAX_ATTEMPTS = 3;

type Props = {
  configured: boolean;
  initialLockedUntil?: number | null;
  initialAttemptsRemaining?: number;
};

type LoginResponse = {
  ok?: boolean;
  username?: string;
  error?: string;
  locked?: boolean;
  lockedUntil?: number | null;
  retryAfterSec?: number;
  attemptsRemaining?: number;
};

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return [hours, minutes, seconds]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function AdminLogin({
  configured,
  initialLockedUntil = null,
  initialAttemptsRemaining = MAX_ATTEMPTS,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(
    () => initialLockedUntil ?? null,
  );
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>(
    initialAttemptsRemaining,
  );

  useEffect(() => {
    const now = Date.now();
    setNowMs(now);

    let effectiveUntil: number | null =
      initialLockedUntil && initialLockedUntil > now
        ? initialLockedUntil
        : null;

    try {
      const storedRaw = window.localStorage.getItem(LOCKOUT_STORAGE_KEY);
      const storedNum = storedRaw ? Number(storedRaw) : NaN;
      if (Number.isFinite(storedNum) && storedNum > now) {
        effectiveUntil = Math.max(effectiveUntil ?? 0, storedNum);
      } else if (storedRaw !== null) {
        window.localStorage.removeItem(LOCKOUT_STORAGE_KEY);
      }
      if (effectiveUntil !== null) {
        window.localStorage.setItem(
          LOCKOUT_STORAGE_KEY,
          String(effectiveUntil),
        );
      }
    } catch {
      // Ignore storage access failures.
    }

    setLockedUntil(effectiveUntil);
  }, [initialLockedUntil]);

  useEffect(() => {
    if (lockedUntil === null) return;

    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      if (now >= lockedUntil) {
        setLockedUntil(null);
        setAttemptsRemaining(MAX_ATTEMPTS);
        setError(null);
        try {
          window.localStorage.removeItem(LOCKOUT_STORAGE_KEY);
        } catch {
          // Ignore storage access failures.
        }
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

  const isLocked =
    lockedUntil !== null && (nowMs === null || lockedUntil > nowMs);
  const remainingMs =
    lockedUntil !== null && nowMs !== null
      ? Math.max(0, lockedUntil - nowMs)
      : null;

  const submitting = busy || isPending;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!configured || submitting || isLocked) return;

    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = (await res.json().catch(() => ({}))) as LoginResponse;

      if (!res.ok || !data.ok) {
        if (res.status === 423 || data.locked) {
          const now = Date.now();
          const until =
            typeof data.lockedUntil === "number" && data.lockedUntil > now
              ? data.lockedUntil
              : now + (data.retryAfterSec ?? 86400) * 1000;
          setNowMs(now);
          setLockedUntil(until);
          setAttemptsRemaining(0);
          setPassword("");
          try {
            window.localStorage.setItem(LOCKOUT_STORAGE_KEY, String(until));
          } catch {
            // Ignore storage access failures.
          }
          setBusy(false);
          return;
        }

        const rem =
          typeof data.attemptsRemaining === "number"
            ? data.attemptsRemaining
            : attemptsRemaining;
        setAttemptsRemaining(rem);

        const baseMsg =
          data.error || "Sign in failed. Check your credentials.";
        const attemptHint =
          res.status === 401 && rem > 0
            ? ` ${rem} ${rem === 1 ? "attempt" : "attempts"} left before 24-hour lockout.`
            : "";
        setError(`${baseMsg}${attemptHint}`);
        setBusy(false);
        return;
      }

      try {
        window.localStorage.removeItem(LOCKOUT_STORAGE_KEY);
      } catch {
        // Ignore storage access failures.
      }
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setError("Network error while signing in. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={`container ${styles.topbarInner}`}>
          <Link className={styles.brand} href="/">
            <BrandLogo size={26} />
            <span className={styles.brandText}>Ultimate Programming Books</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className={styles.main}>
        <section className={styles.card} aria-labelledby="admin-login-heading">
          {isLocked ? (
            <>
              <h1 id="admin-login-heading" className={styles.title}>
                Admin panel locked
              </h1>
              <p className={styles.subtitle}>
                Access is shut down on this browser and device for 24 hours
                after 3 failed sign-in attempts.
              </p>

              <div className={styles.lockBox} role="status">
                <AlertIcon size={16} className={styles.bannerIcon} />
                <div>
                  Try again in{" "}
                  <strong className={styles.lockTimer}>
                    {remainingMs !== null
                      ? formatCountdown(remainingMs)
                      : "24:00:00"}
                  </strong>
                </div>
              </div>
            </>
          ) : (
            <>
              <h1 id="admin-login-heading" className={styles.title}>
                Admin sign in
              </h1>
              <p className={styles.subtitle}>
                Enter your username and password to manage the book catalog.
              </p>

              {!configured ? (
                <div className={styles.warning} role="alert">
                  <AlertIcon size={16} className={styles.bannerIcon} />
                  <div>
                    Admin sign-in is disabled until{" "}
                    <code>ADMIN_USERNAME</code>,{" "}
                    <code>ADMIN_PASSWORD_HASH</code> (or{" "}
                    <code>ADMIN_PASSWORD</code>), and{" "}
                    <code>ADMIN_SESSION_SECRET</code> are set in the
                    environment.
                  </div>
                </div>
              ) : null}

              {error ? (
                <div className={styles.error} role="alert">
                  <AlertIcon size={16} className={styles.bannerIcon} />
                  <span>{error}</span>
                </div>
              ) : attemptsRemaining < MAX_ATTEMPTS ? (
                <div className={styles.warning} role="status">
                  <AlertIcon size={16} className={styles.bannerIcon} />
                  <span>
                    {attemptsRemaining}{" "}
                    {attemptsRemaining === 1 ? "attempt" : "attempts"} left
                    before 24-hour lockout.
                  </span>
                </div>
              ) : null}

              <form className={styles.form} onSubmit={onSubmit}>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="admin-username">
                    Username
                  </label>
                  <input
                    id="admin-username"
                    name="username"
                    type="text"
                    className={styles.input}
                    autoComplete="username"
                    autoFocus
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={submitting || !configured}
                  />
                </div>

                <div className={styles.field}>
                  <label className={styles.label} htmlFor="admin-password">
                    Password
                  </label>
                  <div className={styles.passwordWrap}>
                    <input
                      id="admin-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      className={`${styles.input} ${styles.passwordInput}`}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={submitting || !configured}
                    />
                    <button
                      type="button"
                      className={styles.eyeBtn}
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      aria-pressed={showPassword}
                      disabled={submitting || !configured}
                    >
                      {showPassword ? (
                        <EyeOffIcon size={16} />
                      ) : (
                        <EyeIcon size={16} />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className={styles.submit}
                  disabled={submitting || !configured}
                >
                  {submitting ? "Signing in..." : "Sign in"}
                </button>
              </form>
            </>
          )}
        </section>

        <Link href="/" className={styles.backLink}>
          Back to library
        </Link>
      </main>
    </div>
  );
}
