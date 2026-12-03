"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MotionPage } from "@/components/Motion";
import { TopBar } from "@/components/TopBar";
import { ApiError, api, utcStamp } from "@/lib/api";
import type { MeUser, SessionSummary, VaultCharacter } from "@/lib/types";

export default function VaultPage() {
  const router = useRouter();
  const [me, setMe] = useState<MeUser | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [characters, setCharacters] = useState<VaultCharacter[]>([]);
  const [invite, setInvite] = useState("");
  const [joinError, setJoinError] = useState("");
  const [sessionName, setSessionName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdInvite, setCreatedInvite] = useState("");
  const [copied, setCopied] = useState(false);

  async function load() {
    try {
      const meData = await api<{ user: MeUser }>("/api/me");
      setMe(meData.user);
      const [sess, vault] = await Promise.all([
        api<{ sessions: SessionSummary[] }>("/api/sessions"),
        api<{ characters: VaultCharacter[] }>("/api/vault"),
      ]);
      setSessions(sess.sessions);
      setCharacters(vault.characters);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace("/");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createSession() {
    const name = sessionName.trim();
    if (!name) return;
    const data = await api<{ id: number; inviteCode: string }>("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    setCreating(false);
    setSessionName("");
    setCreatedInvite(data.inviteCode);
    setCopied(false);
  }

  async function joinSession() {
    setJoinError("");
    const inviteCode = invite.trim();
    if (!inviteCode) return;
    try {
      const data = await api<{ session: { id: number } }>("/api/join-session", {
        method: "POST",
        body: JSON.stringify({ inviteCode }),
      });
      router.push(`/session/?id=${data.session.id}`);
    } catch (err) {
      setJoinError(err instanceof ApiError ? err.message : "Something went wrong.");
    }
  }

  async function deleteCharacter(c: VaultCharacter) {
    if (!window.confirm(`Delete "${c.name}" from ${c.sessionName}? This cannot be undone.`)) return;
    await api(`/api/characters/${c.id}`, { method: "DELETE" });
    await load();
  }

  return (
    <MotionPage>
      <TopBar name={me?.displayName} isSiteAdmin={me?.isSiteAdmin} />
      <main className="mx-auto grid max-w-[1120px] gap-10 px-6 pb-16 lg:grid-cols-2">
        <section>
        <div className="mt-8 mb-3 flex items-center justify-between gap-3">
          <h1 className="display-name text-4xl">Vault</h1>
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            New session
          </button>
        </div>
        <h2 className="mb-3 text-sm font-semibold">Sessions</h2>
        {createdInvite ? (
          <div className="surface mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
            <span>Invite code</span>
            <span className="font-[family-name:var(--font-mono)] text-[var(--gold)]">{createdInvite}</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard.writeText(createdInvite).then(() => setCopied(true));
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        ) : null}
        {sessions.length === 0 ? (
          <p className="text-[var(--ink-dim)] py-6">
            You are not in any sessions yet. Ask your GM for an invite code, or start your own.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {sessions.map((s) => (
              <li key={s.id} className="surface flex items-center gap-4 px-4 py-4">
                <div className="min-w-0 flex-1">
                  <div className="display-name text-2xl">{s.name}</div>
                  <div className="text-sm text-[var(--ink-dim)]">
                    {s.isAdmin ? "GM" : "Player"} · {s.memberCount} member{s.memberCount === 1 ? "" : "s"} ·{" "}
                    {s.characterCount} character{s.characterCount === 1 ? "" : "s"}
                  </div>
                </div>
                <button type="button" className="btn" onClick={() => router.push(`/session/?id=${s.id}`)}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}

        {creating ? (
          <div className="surface mt-4 p-4 flex gap-3 flex-wrap">
            <input
              className="field-input flex-1"
              placeholder='e.g. "Curse of Strahd — Tuesdays"'
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
            />
            <button type="button" className="btn btn-primary" onClick={() => void createSession()}>
              Create
            </button>
            <button type="button" className="btn" onClick={() => setCreating(false)}>
              Cancel
            </button>
          </div>
        ) : null}

        <div className="flex gap-3 mt-6">
          <input
            className="field-input flex-1"
            placeholder="Have another invite code? Enter it here"
            value={invite}
            onChange={(e) => setInvite(e.target.value)}
          />
          <button type="button" className="btn" onClick={() => void joinSession()}>
            Join
          </button>
        </div>
        <p className="text-[var(--danger)] text-sm mt-2">{joinError}</p>
        </section>

        <section>
        <h2 className="mb-3 mt-8 text-sm font-semibold lg:mt-[4.5rem]">Characters</h2>
        {characters.length === 0 ? (
          <p className="text-[var(--ink-dim)] py-6">No characters yet. Open a session to start one.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {characters.map((c) => (
              <li key={c.id} className="surface px-4 py-4">
                <div className="display-name text-2xl">{c.name}</div>
                <div className="mt-1 text-sm text-[var(--ink-dim)]">
                  {c.sessionName} · updated {utcStamp(c.updatedAt).toLocaleString()}
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <button type="button" className="btn" onClick={() => router.push(`/sheet/?id=${c.id}`)}>
                    Open
                  </button>
                  <button type="button" className="text-sm text-[var(--ink-dim)] underline" onClick={() => void deleteCharacter(c)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        </section>
      </main>
    </MotionPage>
  );
}
