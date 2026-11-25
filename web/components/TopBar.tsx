"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ThemeSwitcher } from "@/components/ThemeProvider";
import { api } from "@/lib/api";

type Props = {
  name?: string;
  isSiteAdmin?: boolean;
  backHref?: string;
  backLabel?: string;
};

export function TopBar({ name, isSiteAdmin, backHref, backLabel }: Props) {
  const router = useRouter();

  async function logout() {
    await api("/api/logout", { method: "POST" });
    router.push("/");
  }

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] bg-[var(--bg)] px-4 py-2">
      <Link href="/vault/" className="font-semibold tracking-tight">
        Character Vault
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        {backHref ? (
          <Link href={backHref} className="btn">
            {backLabel || "Back"}
          </Link>
        ) : null}
        <details className="relative">
          <summary className="btn cursor-pointer list-none">Reference</summary>
          <div className="menu-panel">
            <Link href="/compendium/" className="btn">
              Compendium
            </Link>
            <Link href="/glossary/" className="btn">
              Glossary
            </Link>
          </div>
        </details>
        <details className="relative">
          <summary className="btn cursor-pointer list-none">{name || "Account"}</summary>
          <div className="menu-panel">
            <ThemeSwitcher />
            {isSiteAdmin ? (
              <Link href="/admin/" className="btn">
                Site admin
              </Link>
            ) : null}
            <button type="button" className="btn" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        </details>
      </div>
    </header>
  );
}
