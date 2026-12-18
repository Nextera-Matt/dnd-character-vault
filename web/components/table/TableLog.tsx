"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api, utcStamp } from "@/lib/api";
import { refetchOnReconnect } from "@/lib/sse";
import { isRollCommand, rollFormula } from "@/lib/dice";
import type { SessionRoll } from "@/lib/types";

type ChatMessage = {
  id: number;
  userId: number;
  displayName: string;
  body: string;
  createdAt: string;
};

type LogTab = "chat" | "rolls";

export function TableLog({
  sessionId,
  isGm,
  renderTarget,
}: {
  sessionId: string;
  isGm: boolean;
  /** Extra line under a roll aimed at a token, such as hit or miss. */
  renderTarget?: (roll: SessionRoll) => ReactNode;
}) {
  const [tab, setTab] = useState<LogTab>("chat");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [rolls, setRolls] = useState<SessionRoll[]>([]);
  const [draft, setDraft] = useState("");
  const [secret, setSecret] = useState(false);
  const [error, setError] = useState("");
  const [unseen, setUnseen] = useState({ chat: 0, rolls: 0 });
  const tabRef = useRef<LogTab>("chat");
  const logRef = useRef<HTMLDivElement>(null);
  tabRef.current = tab;

  useEffect(() => {
    let cancelled = false;
    function loadLog() {
      return Promise.all([
        api<{ messages: ChatMessage[] }>(`/api/sessions/${sessionId}/messages`),
        api<{ rolls: SessionRoll[] }>(`/api/sessions/${sessionId}/rolls`),
      ])
        .then(([chat, log]) => {
          if (cancelled) return;
          setMessages(chat.messages || []);
          setRolls([...(log.rolls || [])].reverse());
        })
        .catch((err: unknown) => {
          console.error("Could not load the table log", err);
          if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load the log.");
        });
    }
    void loadLog();

    const source = new EventSource(`/api/sessions/${sessionId}/events`);
    refetchOnReconnect(source, () => {
      void loadLog();
    });
    source.addEventListener("chat", (ev) => {
      const message = readEvent(ev)?.message as ChatMessage | undefined;
      if (!message || typeof message.id !== "number") return;
      setMessages((prev) => (prev.some((item) => item.id === message.id) ? prev : [...prev, message].slice(-80)));
      if (tabRef.current !== "chat") setUnseen((prev) => ({ ...prev, chat: prev.chat + 1 }));
    });
    source.addEventListener("roll", (ev) => {
      const roll = readEvent(ev)?.roll as SessionRoll | undefined;
      if (!roll || typeof roll.id !== "number") return;
      setRolls((prev) => (prev.some((item) => item.id === roll.id) ? prev : [...prev, roll].slice(-40)));
      if (tabRef.current !== "rolls") setUnseen((prev) => ({ ...prev, rolls: prev.rolls + 1 }));
    });
    source.addEventListener("roll-applied", (ev) => {
      const rollId = Number(readEvent(ev)?.rollId);
      if (!Number.isFinite(rollId)) return;
      setRolls((prev) => prev.map((item) => (item.id === rollId ? { ...item, applied: true } : item)));
    });
    source.addEventListener("roll-revealed", (ev) => {
      const roll = readEvent(ev)?.roll as SessionRoll | undefined;
      if (!roll || typeof roll.id !== "number") return;
      setRolls((prev) =>
        prev.some((item) => item.id === roll.id)
          ? prev.map((item) => (item.id === roll.id ? roll : item))
          : [...prev, roll].sort((a, b) => a.id - b.id).slice(-40),
      );
      if (tabRef.current !== "rolls") setUnseen((prev) => ({ ...prev, rolls: prev.rolls + 1 }));
    });
    source.addEventListener("chat-cleared", () => {
      setMessages([]);
      setUnseen((prev) => ({ ...prev, chat: 0 }));
    });
    source.addEventListener("rolls-cleared", () => {
      setRolls([]);
      setUnseen((prev) => ({ ...prev, rolls: 0 }));
    });
    return () => {
      cancelled = true;
      source.close();
    };
  }, [sessionId]);

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [tab, messages, rolls]);

  function show(next: LogTab) {
    tabRef.current = next;
    setTab(next);
    setUnseen((prev) => ({ ...prev, [next]: 0 }));
  }

  async function send() {
    const text = draft.trim();
    if (!text) return;
    const rolling = tab === "rolls" || isRollCommand(text);
    setError("");
    setDraft("");
    try {
      if (rolling) {
        const rolled = rollFormula(text);
        show("rolls");
        await api(`/api/sessions/${sessionId}/rolls`, {
          method: "POST",
          body: JSON.stringify({ label: rolled.formula, detail: rolled.detail, total: rolled.total, hidden: isGm && secret }),
        });
      } else {
        show("chat");
        await api(`/api/sessions/${sessionId}/messages`, {
          method: "POST",
          body: JSON.stringify({ body: text }),
        });
      }
    } catch (err: unknown) {
      console.error("Could not send a table log line", err);
      setDraft(text);
      setError(err instanceof Error ? err.message : "Could not send that.");
    }
  }

  async function reveal(roll: SessionRoll) {
    setError("");
    try {
      const data = await api<{ roll: SessionRoll }>(`/api/sessions/${sessionId}/rolls/${roll.id}/reveal`, { method: "POST" });
      setRolls((prev) => prev.map((item) => (item.id === data.roll.id ? data.roll : item)));
    } catch (err: unknown) {
      console.error("Could not reveal a roll", err);
      setError(err instanceof Error ? err.message : "Could not reveal that roll.");
    }
  }

  return (
    <section className="flex h-72 shrink-0 flex-col border-t border-[var(--hairline)]">
      <div className="flex border-b border-[var(--hairline)]">
        <TabButton active={tab === "chat"} label="Chat" count={unseen.chat} onClick={() => show("chat")} />
        <TabButton active={tab === "rolls"} label="Rolls" count={unseen.rolls} onClick={() => show("rolls")} />
      </div>
      <div ref={logRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {tab === "chat" ? (
          messages.length === 0 ? (
            <p className="text-sm text-[var(--ink-dim)]">No messages yet.</p>
          ) : (
            messages.map((message) => (
              <p key={message.id} className="mb-2 text-sm">
                <span className="font-semibold">{message.displayName}</span>{" "}
                <span className="text-[0.7rem] text-[var(--ink-dim)]">{clock(message.createdAt)}</span>
                <span className="mt-0.5 block whitespace-pre-wrap break-words">{message.body}</span>
              </p>
            ))
          )
        ) : rolls.length === 0 ? (
          <p className="text-sm text-[var(--ink-dim)]">No rolls yet. Try 1d20+4.</p>
        ) : (
          rolls.map((roll) => (
            <p key={roll.id} className="mb-2 text-sm">
              <span className="font-semibold">{roll.displayName}</span>{" "}
              <span className="font-[family-name:var(--font-mono)] text-base">{roll.total}</span>
              <span className="mt-0.5 block font-[family-name:var(--font-mono)] text-[0.75rem] text-[var(--ink-dim)]">
                {roll.label}
                {roll.detail ? ` · ${roll.detail}` : ""}
              </span>
              {renderTarget ? renderTarget(roll) : null}
              {roll.hidden ? (
                <span className="mt-0.5 flex items-center gap-2 text-[0.7rem] text-[var(--veil)]">
                  Secret: only GMs see this
                  <button type="button" className="btn text-[0.6rem]" onClick={() => void reveal(roll)}>
                    Reveal
                  </button>
                </span>
              ) : null}
            </p>
          ))
        )}
      </div>
      <form
        className="border-t border-[var(--hairline)] p-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          className="field-input min-h-14 w-full resize-none"
          rows={2}
          value={draft}
          placeholder={tab === "rolls" ? "1d20+4 or 1d10+1d8" : "Message, or /roll 1d20+4"}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        {isGm ? (
          <label className="mt-1 flex items-center gap-2 text-[0.75rem] text-[var(--ink-dim)]">
            <input type="checkbox" checked={secret} onChange={(event) => setSecret(event.target.checked)} />
            Roll in secret (only GMs see it until revealed)
          </label>
        ) : null}
        {error ? <p className="mt-1 text-sm text-[var(--danger)]">{error}</p> : null}
      </form>
    </section>
  );
}

function TabButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`btn flex-1 rounded-none border-0 ${active ? "btn-primary" : ""}`} onClick={onClick}>
      {label}
      {count > 0 ? ` (${count})` : ""}
    </button>
  );
}

function clock(value: string): string {
  return utcStamp(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function readEvent(ev: Event): Record<string, unknown> | null {
  try {
    return JSON.parse((ev as MessageEvent).data as string) as Record<string, unknown>;
  } catch (err) {
    console.error("Could not read a table log event", err);
    return null;
  }
}
