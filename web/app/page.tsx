"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MotionPage } from "@/components/Motion";
import { ApiError, api } from "@/lib/api";
import type { MeUser } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"signup" | "login">("signup");
  const [error, setError] = useState("");
  const [signupCode, setSignupCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [loginName, setLoginName] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  useEffect(() => {
    api<{ user: MeUser }>("/api/me")
      .then(() => router.replace("/vault/"))
      .catch(() => undefined);
  }, [router]);

  async function onSignup(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!signupCode.trim()) return setError("Enter your signup code.");
    if (!displayName.trim()) return setError("Choose a display name.");
    if (password.length < 6) return setError("Password must be at least 6 characters.");
    try {
      await api("/api/signup", {
        method: "POST",
        body: JSON.stringify({ signupCode, displayName, password }),
      });
      router.push("/vault/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  }

  async function onLogin(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!loginName.trim() || !loginPassword) return setError("Enter your name and password.");
    try {
      await api("/api/login", {
        method: "POST",
        body: JSON.stringify({ displayName: loginName, password: loginPassword }),
      });
      router.push("/vault/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  }

  return (
    <MotionPage>
      <div className="grid min-h-screen lg:grid-cols-2">
        <section className="flex flex-col justify-center px-8 py-16 sm:px-16">
          <p className="text-sm font-semibold">Character Vault</p>
          <p className="mt-3 max-w-sm text-[var(--ink-dim)]">Your characters, ready at the table.</p>
        </section>
        <section className="flex items-center border-t border-[var(--hairline)] px-8 py-16 sm:px-16 lg:border-l lg:border-t-0">
          <div className="w-full max-w-sm">
            <div className="mb-8 flex rounded border border-[var(--hairline)] p-1">
              <button
                type="button"
                className={`flex-1 rounded py-2 text-sm ${tab === "signup" ? "btn-primary" : "text-[var(--ink-dim)]"}`}
                onClick={() => setTab("signup")}
              >
                Create account
              </button>
              <button
                type="button"
                className={`flex-1 rounded py-2 text-sm ${tab === "login" ? "btn-primary" : "text-[var(--ink-dim)]"}`}
                onClick={() => setTab("login")}
              >
                Sign in
              </button>
            </div>

            {tab === "signup" ? (
              <form onSubmit={(e) => void onSignup(e)}>
                <label className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">Signup code</label>
                <input className="field-input mb-5" value={signupCode} onChange={(e) => setSignupCode(e.target.value)} placeholder="What is the music of life?" />
                <label className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">Your name</label>
                <input className="field-input mb-5" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="This is also your login" />
                <label className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">Password</label>
                <input className="field-input mb-6" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" />
                <button className="btn btn-primary w-full py-3" type="submit">
                  Create account
                </button>
                <p className="mt-3 text-sm text-[var(--ink-dim)]">The signup code is from whoever runs the server. It is not a campaign invite.</p>
              </form>
            ) : (
              <form onSubmit={(e) => void onLogin(e)}>
                <label className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">Name</label>
                <input className="field-input mb-5" value={loginName} onChange={(e) => setLoginName(e.target.value)} />
                <label className="mb-1 block text-[0.68rem] uppercase tracking-[0.05em] text-[var(--ink-dim)]">Password</label>
                <input className="field-input mb-6" type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} />
                <button className="btn btn-primary w-full py-3" type="submit">
                  Sign in
                </button>
              </form>
            )}
            <p className="mt-4 min-h-[1.2em] text-sm text-[var(--danger)]">{error}</p>
          </div>
        </section>
      </div>
    </MotionPage>
  );
}
