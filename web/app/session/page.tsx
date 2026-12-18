"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { MotionPage, Rise, Stagger, TiltCard } from "@/components/Motion";
import { TopBar } from "@/components/TopBar";
import { ApiError, api, utcStamp } from "@/lib/api";
import { refetchOnReconnect } from "@/lib/sse";
import { sendCombatEdit, type CombatResult } from "@/lib/combat";
import type { MeUser, SessionCharacter, SessionDetail, SessionMember, SessionRole, SessionRoll } from "@/lib/types";

function mergeRoster(
  current: SessionCharacter[],
  incoming: SessionCharacter[],
  started: ReadonlyMap<number, string>,
): SessionCharacter[] {
  const currentById = new Map(current.map((character) => [character.id, character]));
  const seen = new Set<number>();
  const merged = incoming.map((next) => {
    seen.add(next.id);
    const prev = currentById.get(next.id);
    if (prev && prev.updatedAt > next.updatedAt) return prev;
    return next;
  });
  for (const prev of current) {
    if (seen.has(prev.id)) continue;
    const baseline = started.get(prev.id);
    if (baseline == null || prev.updatedAt > baseline) merged.push(prev);
  }
  return merged;
}

function SessionInner() {
  const router = useRouter();
  const params = useSearchParams();
  const sessionId = params.get("id");
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [characters, setCharacters] = useState<SessionCharacter[]>([]);
  const [rolls, setRolls] = useState<SessionRoll[]>([]);
  const [limit, setLimit] = useState(6);
  const [countForYou, setCountForYou] = useState(0);
  const [missing, setMissing] = useState(false);
  const [tableError, setTableError] = useState("");
  const [hpAmounts, setHpAmounts] = useState<Record<number, string>>({});
  const [meId, setMeId] = useState<number | null>(null);
  const meIdRef = useRef<number | null>(null);
  const charactersRef = useRef<SessionCharacter[]>([]);
  const hpChain = useRef(new Map<number, Promise<void>>());
  const loadSeq = useRef(0);

  function rememberCharacters(next: SessionCharacter[]) {
    charactersRef.current = next;
    setCharacters(next);
  }

  async function load() {
    if (!sessionId) return;
    const seq = ++loadSeq.current;
    const started = new Map(charactersRef.current.map((character) => [character.id, character.updatedAt]));
    try {
      const meData = await api<{ user: MeUser }>("/api/me");
      if (seq !== loadSeq.current) return;
      meIdRef.current = meData.user.id;
      setMeId(meData.user.id);
    } catch {
      if (seq !== loadSeq.current) return;
      router.replace("/");
      return;
    }
    try {
      const s = await api<SessionDetail>(`/api/sessions/${sessionId}`);
      const [chars, log] = await Promise.all([
        api<{ characters: SessionCharacter[]; limit: number; countForYou: number }>(
          `/api/sessions/${sessionId}/characters`,
        ),
        api<{ rolls: SessionRoll[] }>(`/api/sessions/${sessionId}/rolls`),
      ]);
      if (seq !== loadSeq.current) return;
      setSession(s);
      setLimit(chars.limit);
      setCountForYou(chars.countForYou);
      rememberCharacters(mergeRoster(charactersRef.current, chars.characters, started));
      setRolls(log.rolls);
      setMissing(false);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      if (err instanceof ApiError) setMissing(true);
    }
  }

  useEffect(() => {
    void load();
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    const source = new EventSource(`/api/sessions/${sessionId}/events`);
    refetchOnReconnect(source, () => {
      void load();
    });

    function onRoll(ev: Event) {
      let message: { roll?: SessionRoll };
      try {
        message = JSON.parse((ev as MessageEvent).data) as { roll?: SessionRoll };
      } catch (err) {
        console.error("Could not read a shared roll", err);
        return;
      }
      const roll = message.roll;
      if (!roll) return;
      setRolls((prev) => (prev.some((r) => r.id === roll.id) ? prev : [roll, ...prev].slice(0, 40)));
    }

    function onCharacter(ev: Event) {
      let message: { character?: Omit<SessionCharacter, "isOwner"> };
      try {
        message = JSON.parse((ev as MessageEvent).data) as { character?: Omit<SessionCharacter, "isOwner"> };
      } catch (err) {
        console.error("Could not read a table update", err);
        return;
      }
      const character = message.character;
      if (!character) return;
      const existing = charactersRef.current.find((c) => c.id === character.id);
      const isOwner =
        meIdRef.current != null ? character.ownerId === meIdRef.current : (existing?.isOwner ?? false);
      const nextCharacter: SessionCharacter = { ...character, isOwner, conditions: character.conditions || "" };
      const prev = charactersRef.current;
      const exists = prev.some((c) => c.id === nextCharacter.id);
      const next = exists
        ? prev.map((c) => (c.id === nextCharacter.id ? { ...c, ...nextCharacter } : c))
        : [nextCharacter, ...prev];
      rememberCharacters(next);
    }

    function onRemoved(ev: Event) {
      let message: { characterId?: number };
      try {
        message = JSON.parse((ev as MessageEvent).data) as { characterId?: number };
      } catch (err) {
        console.error("Could not read a table update", err);
        return;
      }
      if (message.characterId == null) return;
      rememberCharacters(charactersRef.current.filter((c) => c.id !== message.characterId));
    }

    function onRevealed(ev: Event) {
      let message: { roll?: SessionRoll };
      try {
        message = JSON.parse((ev as MessageEvent).data) as { roll?: SessionRoll };
      } catch (err) {
        console.error("Could not read a revealed roll", err);
        return;
      }
      const roll = message.roll;
      if (!roll) return;
      setRolls((prev) =>
        prev.some((r) => r.id === roll.id)
          ? prev.map((r) => (r.id === roll.id ? roll : r))
          : [roll, ...prev].sort((a, b) => b.id - a.id).slice(0, 40),
      );
    }

    source.addEventListener("roll", onRoll);
    source.addEventListener("roll-revealed", onRevealed);
    source.addEventListener("members-changed", () => void load());
    source.addEventListener("rolls-cleared", () => setRolls([]));
    source.addEventListener("character", onCharacter);
    source.addEventListener("character-removed", onRemoved);
    const poll = window.setInterval(() => {
      void load();
    }, 4000);
    return () => {
      window.clearInterval(poll);
      source.close();
    };
  }, [sessionId]);

  if (!sessionId) {
    return <p className="text-center italic text-[var(--ink-dim)] py-20">No session selected.</p>;
  }
  if (missing) {
    return <p className="text-center text-[var(--danger)] py-20">Session not found.</p>;
  }

  async function createCharacter() {
    const res = await api<{ id: number; error?: string }>("/api/characters", {
      method: "POST",
      body: JSON.stringify({ sessionId }),
    }).catch((err: unknown) => {
      window.alert(err instanceof ApiError ? err.message : "Could not create.");
      return null;
    });
    if (res) router.push(`/sheet/?id=${res.id}`);
  }

  async function deleteCharacter(c: SessionCharacter) {
    if (!window.confirm(`Delete "${c.name}"? This cannot be undone.`)) return;
    await api(`/api/characters/${c.id}`, { method: "DELETE" });
    await load();
  }

  async function removeMember(id: number, name: string) {
    if (
      !window.confirm(
        `Remove ${name} from this session? Their characters here will be deleted (their account and other sessions are unaffected).`,
      )
    )
      return;
    try {
      await api(`/api/sessions/${sessionId}/members/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : "Could not remove.");
    }
  }

  async function regen() {
    if (!window.confirm("Regenerate the invite code? The old code will stop working immediately.")) return;
    const data = await api<{ inviteCode: string }>(`/api/sessions/${sessionId}/regenerate-code`, { method: "POST" });
    setSession((prev) => (prev ? { ...prev, inviteCode: data.inviteCode } : prev));
  }

  async function clearRolls() {
    if (!window.confirm("Clear the dice log for everyone in this session? This cannot be undone.")) return;
    try {
      await api(`/api/sessions/${sessionId}/rolls`, { method: "DELETE" });
      setRolls([]);
    } catch (err) {
      console.error("Could not clear the dice log", err);
      window.alert(err instanceof ApiError ? err.message : "Could not clear the dice log.");
    }
  }

  async function clearChat() {
    if (!window.confirm("Clear the table chat for everyone in this session? This cannot be undone.")) return;
    try {
      await api(`/api/sessions/${sessionId}/messages`, { method: "DELETE" });
    } catch (err) {
      console.error("Could not clear the table chat", err);
      window.alert(err instanceof ApiError ? err.message : "Could not clear the table chat.");
    }
  }

  async function deleteSession() {
    if (!window.confirm("Delete this entire session, including every member's characters in it? This cannot be undone."))
      return;
    await api(`/api/sessions/${sessionId}`, { method: "DELETE" });
    router.push("/vault/");
  }

  // Clicks on one character run in order so each edit sends the latest updatedAt.
  function changeHp(id: number, hpChange: number) {
    if (!Number.isInteger(hpChange) || hpChange === 0) return;
    const prev = hpChain.current.get(id) ?? Promise.resolve();
    const next = prev.then(() => adjustHp(id, hpChange));
    hpChain.current.set(
      id,
      next.catch((err: unknown) => {
        console.error("HP update failed", err);
      }),
    );
  }

  async function adjustHp(id: number, hpChange: number) {
    const current = charactersRef.current.find((c) => c.id === id);
    if (!current || !sessionId) return;
    try {
      const saved: CombatResult = await sendCombatEdit(sessionId, current, { hpChange });
      rememberCharacters(
        charactersRef.current.map((c) => {
          if (c.id !== id) return c;
          if (c.updatedAt > saved.updatedAt) return c;
          return { ...c, ...saved };
        }),
      );
      setTableError("");
    } catch (err) {
      console.error("Combat edit failed", { characterId: id, err });
      setTableError(err instanceof ApiError ? err.message : "Could not update HP.");
      await load();
    }
  }

  function hpAmount(id: number): number {
    const amount = Math.trunc(Number(hpAmounts[id] ?? 1));
    return Number.isFinite(amount) && amount > 0 ? Math.min(amount, 999) : 1;
  }

  async function setRole(member: SessionMember, role: SessionRole) {
    try {
      await api(`/api/sessions/${sessionId}/members/${member.id}/role`, {
        method: "POST",
        body: JSON.stringify({ role }),
      });
      await load();
    } catch (err) {
      console.error("Could not change a member role", err);
      window.alert(err instanceof ApiError ? err.message : "Could not change the role.");
    }
  }

  async function transferGm(member: SessionMember) {
    if (!window.confirm(`Hand the GM role to ${member.displayName}? You become a player.`)) return;
    try {
      await api(`/api/sessions/${sessionId}/transfer`, { method: "POST", body: JSON.stringify({ userId: member.id }) });
      await load();
    } catch (err) {
      console.error("Could not hand over the GM role", err);
      window.alert(err instanceof ApiError ? err.message : "Could not hand over the GM role.");
    }
  }

  async function leaveSession() {
    if (!window.confirm("Leave this session? Your characters here stay yours and come back if you rejoin with the invite code.")) return;
    try {
      await api(`/api/sessions/${sessionId}/leave`, { method: "POST" });
      router.push("/vault/");
    } catch (err) {
      console.error("Could not leave the session", err);
      window.alert(err instanceof ApiError ? err.message : "Could not leave the session.");
    }
  }

  async function revealRoll(roll: SessionRoll) {
    try {
      const data = await api<{ roll: SessionRoll }>(`/api/sessions/${sessionId}/rolls/${roll.id}/reveal`, { method: "POST" });
      setRolls((prev) => prev.map((r) => (r.id === data.roll.id ? data.roll : r)));
    } catch (err) {
      console.error("Could not reveal a roll", err);
      window.alert(err instanceof ApiError ? err.message : "Could not reveal the roll.");
    }
  }

  return (
    <MotionPage>
      <TopBar backHref="/vault/" backLabel="My Vault" />
      <main className="max-w-[1080px] mx-auto px-6 pb-16">
        <div className="flex flex-wrap items-end justify-between gap-3 pt-8 mb-6">
          <div>
            <h1 className="display-name text-4xl">{session?.name || "Loading…"}</h1>
            <p className="text-sm text-[var(--ink-dim)]">HP and dice update for everyone in this session.</p>
          </div>
          {sessionId ? (
            <Link href={`/table/?id=${sessionId}`} className="btn btn-primary">
              Open table
            </Link>
          ) : null}
        </div>
        {tableError ? <p className="text-center text-[var(--danger)] text-sm mb-4">{tableError}</p> : null}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px] items-start">
          <Stagger className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
            {characters.map((c) => {
              const ratio = c.hpMax > 0 ? Math.min(1, Math.max(0, c.hpCur / c.hpMax)) : 0;
              return (
                <Rise key={c.id}>
                  <TiltCard>
                  <article className="surface p-5 min-h-[180px] flex flex-col gap-2">
                    <h3 className="display-name text-2xl">{c.name}</h3>
                    <div className="font-[family-name:var(--font-mono)] text-[0.7rem] text-[var(--veil)]">
                      {c.isOwner ? "Yours" : `by ${c.ownerName}`}
                    </div>
                    <div className="flex items-end justify-between gap-3 mt-1">
                      <div className="min-w-0">
                        <div className="font-[family-name:var(--font-mono)] text-2xl leading-none">
                          {c.hpCur}
                          <span className="text-sm text-[var(--ink-dim)]"> / {c.hpMax}</span>
                          {c.tempHp ? <span className="text-sm text-[var(--gold)]"> +{c.tempHp}</span> : null}
                        </div>
                        <div className="mt-1 h-1.5 w-28 bg-[var(--hairline)]">
                          <div
                            className={`h-full ${ratio < 0.3 ? "bg-[var(--danger)]" : "bg-[var(--gold)]"}`}
                            style={{ width: `${ratio * 100}%` }}
                          />
                        </div>
                        <div className="font-[family-name:var(--font-cinzel)] text-[0.6rem] tracking-[0.12em] uppercase text-[var(--gold-dim)] mt-1">
                          HP
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-[family-name:var(--font-mono)] text-2xl leading-none">{c.ac}</div>
                        <div className="font-[family-name:var(--font-cinzel)] text-[0.6rem] tracking-[0.12em] uppercase text-[var(--gold-dim)] mt-1">
                          AC
                        </div>
                      </div>
                    </div>
                    {c.isOwner || session?.isAdmin ? (
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="w-14 text-center"
                          value={hpAmounts[c.id] ?? "1"}
                          onChange={(e) => setHpAmounts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                          aria-label={`HP amount for ${c.name}`}
                        />
                        <button type="button" className="btn flex-1" onClick={() => changeHp(c.id, -hpAmount(c.id))} aria-label={`Damage ${c.name}`}>
                          Damage
                        </button>
                        <button type="button" className="btn flex-1" onClick={() => changeHp(c.id, hpAmount(c.id))} aria-label={`Heal ${c.name}`}>
                          Heal
                        </button>
                      </div>
                    ) : null}
                    {c.conditions ? <p className="text-sm italic text-[var(--ink-dim)]">{c.conditions}</p> : null}
                    <div className="flex gap-2 mt-auto">
                      <button type="button" className="btn flex-1" onClick={() => router.push(`/sheet/?id=${c.id}`)}>
                        {c.isOwner ? "Open" : "View"}
                      </button>
                      {c.isOwner || session?.isAdmin ? (
                        <button type="button" className="text-sm text-[var(--ink-dim)] underline" onClick={() => void deleteCharacter(c)}>
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </article>
                  </TiltCard>
                </Rise>
              );
            })}
            {countForYou < limit ? (
              <>
                <Rise>
                  <button type="button" className="surface min-h-[180px] w-full text-[var(--ink-dim)]" onClick={() => void createCharacter()}>
                    New character
                  </button>
                </Rise>
                <Rise>
                  <button
                    type="button"
                    className="surface min-h-[180px] w-full text-[var(--ink-dim)]"
                    onClick={() => router.push(`/import/?sessionId=${sessionId}`)}
                  >
                    Import from PDF
                  </button>
                </Rise>
              </>
            ) : null}
          </Stagger>
          <aside className="surface p-4 lg:sticky lg:top-4">
            <h2 className="font-[family-name:var(--font-cinzel)] text-xs tracking-[0.08em] uppercase text-[var(--gold-dim)] mb-3">
              Dice log
            </h2>
            {rolls.length === 0 ? (
              <p className="text-sm italic text-[var(--ink-dim)]">Rolls from open character sheets land here.</p>
            ) : (
              <ol className="max-h-[480px] overflow-y-auto">
                {rolls.map((roll) => (
                  <li key={roll.id} className="border-b border-[var(--hairline)] py-2 text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold">{roll.displayName}</span>
                      <span className="font-[family-name:var(--font-mono)] text-[var(--ink)]">{roll.total}</span>
                    </div>
                    {roll.hidden ? (
                      <div className="flex items-center justify-between gap-2 text-[0.7rem] text-[var(--veil)]">
                        <span>Secret: only GMs see this</span>
                        <button type="button" className="btn text-[0.6rem]" onClick={() => void revealRoll(roll)}>
                          Reveal
                        </button>
                      </div>
                    ) : null}
                    <div className="text-[var(--ink-dim)]">
                      {roll.characterName ? `${roll.characterName} — ` : ""}
                      {roll.label}
                    </div>
                    <div className="font-[family-name:var(--font-mono)] text-[0.7rem] text-[var(--veil)]">{roll.detail}</div>
                    <div className="text-[0.7rem] text-[var(--ink-dim)]">{utcStamp(roll.createdAt).toLocaleTimeString()}</div>
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>
        {countForYou >= limit ? (
          <p className="text-center text-[var(--ink-dim)] text-sm mt-3">You&apos;ve reached the limit of {limit} characters in this session.</p>
        ) : null}

        {session ? (
          <section className="surface mt-10 p-5">
            <h3 className="mb-3 font-semibold">Members</h3>
            {session.members.map((m) => (
              <MemberRow
                key={m.id}
                member={m}
                isMe={m.id === meId}
                canManage={session.isAdmin}
                onRole={(role) => void setRole(m, role)}
                onTransfer={() => void transferGm(m)}
                onRemove={() => void removeMember(m.id, m.displayName)}
              />
            ))}
            <div className="mt-4">
              <button type="button" className="btn" onClick={() => void leaveSession()}>
                Leave session
              </button>
            </div>
          </section>
        ) : null}

        {session?.isAdmin ? (
          <section className="surface mt-6 p-5 border-[var(--gold-dim)]">
            <h3 className="mb-3 font-semibold">GM tools</h3>
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <span>Invite code:</span>
              <span className="font-[family-name:var(--font-mono)] text-[var(--gold)] text-lg">{session.inviteCode}</span>
              <button type="button" className="btn" onClick={() => void regen()}>
                Regenerate
              </button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => void clearRolls()}>
                Clear rolls
              </button>
              <button type="button" className="btn" onClick={() => void clearChat()}>
                Clear chat
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void deleteSession()}>
                Delete this session
              </button>
            </div>
          </section>
        ) : null}
      </main>
    </MotionPage>
  );
}

function MemberRow({
  member,
  isMe,
  canManage,
  onRole,
  onTransfer,
  onRemove,
}: {
  member: SessionMember;
  isMe: boolean;
  canManage: boolean;
  onRole: (role: SessionRole) => void;
  onTransfer: () => void;
  onRemove: () => void;
}) {
  const isGm = member.role === "gm";
  return (
    <div className="flex flex-wrap justify-between items-center gap-2 py-2 border-b border-dotted border-[var(--hairline)]">
      <span>
        {member.displayName}
        {isMe ? <span className="text-[var(--ink-dim)]"> (you)</span> : null}
        <span className="ml-2 font-[family-name:var(--font-cinzel)] text-[0.6rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]">
          {isGm ? "GM" : "Player"}
        </span>
      </span>
      {canManage ? (
        <span className="flex flex-wrap gap-2">
          <button type="button" className="btn text-[0.6rem]" onClick={() => onRole(isGm ? "player" : "gm")}>
            {isGm ? "Make player" : "Make co-GM"}
          </button>
          {!isMe ? (
            <>
              <button type="button" className="btn text-[0.6rem]" onClick={onTransfer}>
                Hand over GM
              </button>
              <button type="button" className="btn btn-danger text-[0.6rem]" onClick={onRemove}>
                Remove
              </button>
            </>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

export default function SessionPage() {
  return (
    <Suspense fallback={<p className="text-center py-20 text-[var(--ink-dim)]">Loading…</p>}>
      <SessionInner />
    </Suspense>
  );
}
