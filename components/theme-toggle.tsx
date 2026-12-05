"use client";

import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export function ThemeToggle({ inverse = false }: { inverse?: boolean }) {
  function toggle() {
    const root = document.documentElement;
    const theme = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = theme;
    document.cookie = `brieflock-theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors",
        inverse ? "text-white hover:bg-white/10" : "text-muted hover:bg-slate-100",
      )}
    >
      <span className="theme-light-only">
        <Moon className="h-4 w-4" aria-hidden />
        <span className="sr-only">Switch to dark mode</span>
      </span>
      <span className="theme-dark-only">
        <Sun className="h-4 w-4" aria-hidden />
        <span className="sr-only">Switch to light mode</span>
      </span>
    </button>
  );
}
