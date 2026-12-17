"use client";

import { useEffect, useRef, type ReactNode } from "react";

type Props = {
  label: ReactNode;
  children: ReactNode;
  panelClassName?: string;
  onOpen?: () => void;
};

// One shared group so a header menu and a call-bar menu cannot sit open together.
const MENU_SELECTOR = "details[data-vault-menu]";

export function Menu({ label, children, panelClassName = "", onOpen }: Props) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    function onPointerDown(event: PointerEvent) {
      if (!el || !el.open) return;
      const target = event.target;
      if (!(target instanceof Node) || el.contains(target)) return;
      // Another menu handles its own toggle and then closes this one.
      if (target instanceof Element && target.closest(MENU_SELECTOR)) return;
      el.open = false;
    }

    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || !el || !el.open) return;
      el.open = false;
      event.preventDefault();
      event.stopPropagation();
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  function onToggle(event: React.ToggleEvent<HTMLDetailsElement>) {
    const el = event.currentTarget;
    if (!el.open) return;
    document.querySelectorAll<HTMLDetailsElement>(MENU_SELECTOR).forEach((other) => {
      if (other !== el) other.open = false;
    });
    onOpen?.();
  }

  function onPanelClick(event: React.MouseEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest("a")) return;
    if (ref.current) ref.current.open = false;
  }

  return (
    <details ref={ref} className="relative" data-vault-menu onToggle={onToggle}>
      <summary className="btn cursor-pointer list-none">{label}</summary>
      <div className={`menu-panel ${panelClassName}`} onClick={onPanelClick}>
        {children}
      </div>
    </details>
  );
}
