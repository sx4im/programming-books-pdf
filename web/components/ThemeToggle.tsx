"use client";

import { useEffect, useState } from "react";
import styles from "./ThemeToggle.module.css";

type Theme = "light" | "dark";
type ThemeMode = "auto" | Theme;

const STORAGE_KEY = "upb-theme";

function readStoredMode(): ThemeMode {
  if (typeof window === "undefined") return "auto";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Ignore storage access failures.
  }
  return "auto";
}

function resolveTheme(mode: ThemeMode): Theme {
  if (mode === "light" || mode === "dark") return mode;
  if (typeof window !== "undefined") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return "light";
}

export function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>("auto");

  useEffect(() => {
    const mql = window.matchMedia("(prefers-color-scheme: dark)");

    const syncFromSystemOrStorage = () => {
      const currentMode = readStoredMode();
      setMode(currentMode);
      document.documentElement.setAttribute(
        "data-theme",
        resolveTheme(currentMode),
      );
    };

    syncFromSystemOrStorage();

    const onSystemChange = () => {
      if (readStoredMode() === "auto") {
        document.documentElement.setAttribute(
          "data-theme",
          mql.matches ? "dark" : "light",
        );
      }
    };

    const onStorageChange = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_KEY) {
        syncFromSystemOrStorage();
      }
    };

    mql.addEventListener("change", onSystemChange);
    window.addEventListener("storage", onStorageChange);
    return () => {
      mql.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorageChange);
    };
  }, []);

  function selectMode(next: ThemeMode) {
    setMode(next);
    try {
      if (next === "auto") {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage access failures.
    }
    document.documentElement.setAttribute("data-theme", resolveTheme(next));
  }

  return (
    <div className={styles.wrap} role="group" aria-label="Theme">
      <button
        type="button"
        className={mode === "auto" ? styles.active : styles.btn}
        onClick={() => selectMode("auto")}
        aria-pressed={mode === "auto"}
        title="Match device theme"
      >
        Auto
      </button>
      <button
        type="button"
        className={mode === "light" ? styles.active : styles.btn}
        onClick={() => selectMode("light")}
        aria-pressed={mode === "light"}
      >
        Light
      </button>
      <button
        type="button"
        className={mode === "dark" ? styles.active : styles.btn}
        onClick={() => selectMode("dark")}
        aria-pressed={mode === "dark"}
      >
        Dark
      </button>
    </div>
  );
}
