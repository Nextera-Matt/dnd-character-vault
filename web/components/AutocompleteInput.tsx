"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export function AutocompleteInput({
  value,
  onChange,
  options,
  className,
  placeholder,
  ariaLabel,
  disabled,
  onPick,
  onSubmit,
  suggestWhenEmpty = true,
  clearOnPick = false,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  onPick?: (value: string) => void;
  onSubmit?: (value: string) => void;
  suggestWhenEmpty?: boolean;
  clearOnPick?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const wrap = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const q = (value ?? "").trim().toLowerCase();
  const pool = q ? options.filter((o) => o.toLowerCase().includes(q)) : suggestWhenEmpty ? options : [];
  const matches = pool.slice(0, 8);

  useEffect(() => {
    function close(e: MouseEvent) {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || focused.current) return;
    const next = value ?? "";
    if (el.value !== next) el.value = next;
  }, [value]);

  function choose(next: string) {
    const el = inputRef.current;
    onChange(next);
    onPick?.(next);
    if (el) el.value = clearOnPick ? "" : next;
    setOpen(false);
    setHi(-1);
  }

  return (
    <div ref={wrap} className="relative min-w-0 flex-1">
      <input
        ref={inputRef}
        className={className || "ghost-input w-full"}
        defaultValue={value ?? ""}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        autoComplete="off"
        onFocus={() => {
          focused.current = true;
          setOpen(true);
        }}
        onBlur={() => {
          focused.current = false;
          const el = inputRef.current;
          const next = value ?? "";
          if (el && el.value !== next) el.value = next;
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHi(-1);
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown" && matches.length) {
            e.preventDefault();
            setOpen(true);
            setHi((v) => Math.min(v + 1, matches.length - 1));
          } else if (e.key === "ArrowUp" && matches.length) {
            e.preventDefault();
            setOpen(true);
            setHi((v) => Math.max(v - 1, 0));
          } else if (e.key === "Enter" && hi >= 0 && matches[hi]) {
            e.preventDefault();
            choose(matches[hi]);
          } else if (e.key === "Enter" && onSubmit) {
            e.preventDefault();
            onSubmit(inputRef.current?.value ?? "");
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && matches.length ? (
        <div className="absolute z-50 left-0 right-0 bg-[var(--bg-raised)] border border-[var(--gold-dim)] max-h-[200px] overflow-y-auto">
          {matches.map((m, i) => (
            <button
              type="button"
              key={m}
              className={`block w-full text-left px-3 py-2 text-sm ${i === hi ? "text-[var(--gold)] bg-[color-mix(in_srgb,var(--gold)_12%,transparent)]" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(m);
              }}
            >
              {m}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
