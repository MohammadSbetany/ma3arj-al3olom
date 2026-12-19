"use client";
import { Moon, Sun } from "lucide-react";
import { m } from "@/lib/i18n";

export function ThemeToggle() {
  const toggle = () => {
    const el = document.documentElement;
    el.dataset.theme = el.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem("maarij.theme", el.dataset.theme);
    } catch {
      // the choice lasts for this page only
    }
  };
  return (
    <button type="button" onClick={toggle} className="icon-btn" aria-label={m.nav.theme}>
      <Moon className="size-5 dark:hidden" /><Sun className="hidden size-5 dark:block" />
    </button>
  );
}
