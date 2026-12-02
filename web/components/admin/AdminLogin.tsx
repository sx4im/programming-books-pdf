"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandLogo } from "../BrandLogo";
import { ThemeToggle } from "../ThemeToggle";
import { AlertIcon, EyeIcon, EyeOffIcon } from "./AdminIcons";
import styles from "./AdminLogin.module.css";

type Props = {
  configured: boolean;
};

type LoginResponse = {
  ok?: boolean;
  username?: string;
  error?: string;
  retryAfterSec?: number;
};

export function AdminLogin({ configured }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState(0);

  useEffect(() => {
    if (retryAfter <= 0) return;
    const timer = window.setInterval(() => {
      setRetryAfter((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAfter]);

  const submitting = busy || isPending;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!configured || submitting || retryAfter > 0) return;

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
        if (
          res.status === 429 &&
          typeof data.retryAfterSec === "number" &&
          data.retryAfterSec > 0
        ) {
          setRetryAfter(Math.ceil(data.retryAfterSec));
        }
        setError(data.error || "Sign in failed. Check your credentials.");
        setBusy(false);
        return;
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
                Admin sign-in is disabled until <code>ADMIN_USERNAME</code>,{" "}
                <code>ADMIN_PASSWORD_HASH</code> (or{" "}
                <code>ADMIN_PASSWORD</code>), and{" "}
                <code>ADMIN_SESSION_SECRET</code> are set in the environment.
              </div>
            </div>
          ) : null}

          {error ? (
            <div className={styles.error} role="alert">
              <AlertIcon size={16} className={styles.bannerIcon} />
              <span>
                {error}
                {retryAfter > 0 ? ` Retry in ${retryAfter}s.` : ""}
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
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  disabled={submitting || !configured}
                >
                  {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className={styles.submit}
              disabled={submitting || !configured || retryAfter > 0}
            >
              {submitting
                ? "Signing in..."
                : retryAfter > 0
                  ? `Wait ${retryAfter}s`
                  : "Sign in"}
            </button>
          </form>
        </section>

        <Link href="/" className={styles.backLink}>
          Back to library
        </Link>
      </main>
    </div>
  );
}
