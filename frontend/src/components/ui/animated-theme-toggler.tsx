"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";

type Theme = "light" | "dark";
export type TransitionVariant = "circle";

type ThemeContextValue = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getThemeSnapshot(): Theme {
  const savedTheme = window.localStorage.getItem("beacon-theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    return savedTheme;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function subscribeToThemeChanges(onChange: () => void) {
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  window.addEventListener("storage", onChange);
  window.addEventListener("beacon-theme-change", onChange);
  systemTheme.addEventListener("change", onChange);

  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("beacon-theme-change", onChange);
    systemTheme.removeEventListener("change", onChange);
  };
}

function getServerTheme(): Theme {
  return "light";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(
    subscribeToThemeChanges,
    getThemeSnapshot,
    getServerTheme,
  );
  const setTheme = useCallback((nextTheme: Theme) => {
    window.localStorage.setItem("beacon-theme", nextTheme);
    window.dispatchEvent(new Event("beacon-theme-change"));
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

type AnimatedThemeTogglerProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  duration?: number;
  variant?: TransitionVariant;
};

export function AnimatedThemeToggler({
  className = "",
  duration = 450,
  variant = "circle",
  ...props
}: AnimatedThemeTogglerProps) {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error(
      "AnimatedThemeToggler must be rendered inside ThemeProvider",
    );
  }

  const { theme, setTheme } = context;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const transitioning = useRef(false);
  const isDark = theme === "dark";

  const toggleTheme = useCallback(() => {
    const button = buttonRef.current;
    if (!button || transitioning.current) {
      return;
    }

    const nextTheme: Theme = isDark ? "light" : "dark";
    const root = document.documentElement;
    const bounds = button.getBoundingClientRect();
    const originX = bounds.left + bounds.width / 2;
    const originY = bounds.top + bounds.height / 2;
    const radius = Math.hypot(
      Math.max(originX, window.innerWidth - originX),
      Math.max(originY, window.innerHeight - originY),
    );
    const transitionDocument = document as ViewTransitionDocument;
    const startViewTransition = transitionDocument.startViewTransition;

    const applyTheme = () => {
      root.dataset.theme = nextTheme;
      root.classList.toggle("dark", nextTheme === "dark");
      setTheme(nextTheme);
    };

    if (
      !startViewTransition ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      applyTheme();
      return;
    }

    root.dataset.themeTransition = variant;
    root.style.setProperty("--theme-transition-duration", `${duration}ms`);
    root.style.setProperty("--theme-transition-x", `${originX}px`);
    root.style.setProperty("--theme-transition-y", `${originY}px`);
    root.style.setProperty("--theme-transition-radius", `${radius}px`);
    transitioning.current = true;

    const cleanup = () => {
      transitioning.current = false;
      delete root.dataset.themeTransition;
      root.style.removeProperty("--theme-transition-duration");
      root.style.removeProperty("--theme-transition-x");
      root.style.removeProperty("--theme-transition-y");
      root.style.removeProperty("--theme-transition-radius");
    };

    try {
      const transition = startViewTransition.call(transitionDocument, () => {
        flushSync(applyTheme);
      });
      void transition.finished.then(cleanup, (error: unknown) => {
        cleanup();
        console.error("Theme transition failed:", error);
      });
    } catch (error) {
      cleanup();
      throw error;
    }
  }, [duration, isDark, setTheme, variant]);

  return (
    <button
      {...props}
      ref={buttonRef}
      type="button"
      className={`theme-toggler ${className}`.trim()}
      onClick={toggleTheme}
      aria-label={`Switch to ${isDark ? "light" : "dark"} theme`}
      aria-pressed={isDark}
      title={`Switch to ${isDark ? "light" : "dark"} theme`}
    >
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
      <span className="sr-only">Toggle color theme</span>
    </button>
  );
}
