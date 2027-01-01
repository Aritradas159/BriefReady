"use client";

import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Check,
  ChevronDown,
  FileCheck2,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { THEMES, type ThemeId, type ThemeMode } from "@/lib/theme";
import type { Audit, ProjectType } from "@/lib/types";
import { PROJECT_TYPES } from "@/lib/types";

export default function TopBar({
  projectType,
  onProjectType,
  audit,
  onOpenAudit,
  onOpenBenchmarks,
  disabled,
  theme,
  mode,
  onThemeChange,
  onToggleMode,
}: {
  projectType: ProjectType;
  onProjectType: (type: ProjectType) => void;
  audit: Audit | null;
  onOpenAudit: () => void;
  onOpenBenchmarks: () => void;
  disabled: boolean;
  theme: ThemeId;
  mode: ThemeMode;
  onThemeChange: (theme: ThemeId) => void;
  onToggleMode: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [menuOpen]);

  const currentTheme = THEMES.find((t) => t.id === theme) ?? THEMES[0];
  const currentSwatch = mode === "dark" ? currentTheme.darkSwatch : currentTheme.lightSwatch;
  const downgrades = audit ? audit.vague_downgrades + audit.unverified_downgrades : 0;

  return (
    <header className="sticky top-0 z-30 min-h-14 border-b border-line bg-surface">
      <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-1.5 sm:px-4">
        <div className="flex shrink-0 items-center gap-2">
          <FileCheck2 aria-hidden className="size-5 text-accent" />
          <span className="text-[15px] font-semibold tracking-tight text-ink">BriefReady</span>
        </div>

        <div
          role="radiogroup"
          aria-label="Project type"
          className="flex shrink-0 rounded-lg border border-line bg-inset p-0.5 sm:ml-1"
        >
          {PROJECT_TYPES.map((p) => {
            const active = p.value === projectType;
            return (
              <button
                key={p.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onProjectType(p.value)}
                className={cn(
                  "rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed sm:px-2.5 sm:text-[13px]",
                  active
                    ? "border border-line bg-surface text-ink shadow-xs"
                    : "border border-transparent text-ink-2 hover:text-ink",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Theme dropdown + light/dark toggle beside Benchmarks */}
          <div ref={menuWrapRef} className="relative">
            <button
              ref={triggerRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Theme: ${currentTheme.label}`}
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-2 hover:bg-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-accent sm:text-[13px]"
            >
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-full border border-line"
                style={{ backgroundColor: currentSwatch }}
              />
              <span>Theme</span>
              <ChevronDown aria-hidden className="size-3.5 text-ink-2" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Color theme"
                className="absolute right-0 z-40 mt-1.5 w-52 rounded-lg border border-line bg-surface p-1 shadow-xs"
              >
                {THEMES.map((opt) => {
                  const selected = opt.id === theme;
                  const swatch = mode === "dark" ? opt.darkSwatch : opt.lightSwatch;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        onThemeChange(opt.id);
                        setMenuOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                        selected
                          ? "bg-tint text-ink"
                          : "text-ink-2 hover:bg-inset hover:text-ink",
                      )}
                    >
                      <span
                        aria-hidden
                        className="size-3 shrink-0 rounded-full border border-line"
                        style={{ backgroundColor: swatch }}
                      />
                      <span className="flex-1">{opt.label}</span>
                      {selected && <Check aria-hidden className="size-3.5 text-accent" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleMode}
            aria-label={mode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-pressed={mode === "dark"}
            title={mode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex size-7 items-center justify-center rounded-full border border-line bg-surface text-ink-2 hover:bg-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {mode === "dark" ? (
              <Sun aria-hidden className="size-3.5 text-ink" />
            ) : (
              <Moon aria-hidden className="size-3.5 text-ink" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenBenchmarks}
            aria-haspopup="dialog"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-2 hover:bg-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-accent sm:px-3 sm:text-[13px]"
          >
            <BarChart3 aria-hidden className="size-3.5 text-ink" />
            Benchmarks
          </button>

          <button
            type="button"
            onClick={onOpenAudit}
            disabled={!audit}
            aria-haspopup="dialog"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-ink-2 hover:bg-tint hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 sm:px-3 sm:text-[13px]"
          >
            <ShieldCheck aria-hidden className="size-4 text-ink" />
            <span className="font-medium text-ink">Verifier Audit</span>
            {audit ? (
              <span className="tabular-nums">
                {audit.quotes_matched}/{audit.total_claims} quotes matched ·{" "}
                {audit.quotes_unmatched} unmatched · {downgrades} downgraded
              </span>
            ) : (
              <span>no run yet</span>
            )}
          </button>

          <span
            title="Requests are not stored on our server. Drafts stay in your browser's localStorage until you click Reset."
            className="hidden cursor-help rounded-full border border-line bg-inset px-2.5 py-1 text-xs text-ink-2 xl:inline"
          >
            No server DB • Local draft
          </span>
        </div>
      </div>
    </header>
  );
}
