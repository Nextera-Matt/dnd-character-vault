"use client";

import { createElement, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AutocompleteInput } from "@/components/AutocompleteInput";
import { ConditionPicker } from "@/components/ConditionPicker";
import { GearBag } from "@/components/GearBag";
import { ClassChoicePanel, LEVEL_TIP, LevelGuide } from "@/components/LevelGuide";
import { DiceTray, type AnnouncedRoll, type DiceHandle } from "@/components/DiceTray";
import { MotionPage } from "@/components/Motion";
import { ThemeSwitcher } from "@/components/ThemeProvider";
import { ApiError, api } from "@/lib/api";
import { choiceSummary, readChoices } from "@/lib/classes";
import { removeOtherCondition, setExhaustionLevel, toggleCondition } from "@/lib/conditions";
import { repairLoadedSheet, syncAutomaticTotals } from "@/lib/creation";
import { applyCatalogToGear, normalizeGearList, type GearCatalog } from "@/lib/gear";
import {
  LANGUAGE_LIST,
  SKILL_LIST,
  WEAPON_LIST,
  characterLevel,
  derivedInit,
  derivedSkillVal,
  detectSheetClass,
  shownSkillModifier,
  fmtMod,
  initIsAuto,
  mod,
  normalizeSlots,
  normalizeSpellCard,
  ordinal,
  resolveCast,
  spellHasCombatRoll,
  storedCharacterLevel,
  parseModifier,
  skillIsAuto,
} from "@/lib/sheet";
import type { Attack, CharacterData, CharacterPayload, SessionCharacter, SessionSummary, SpellCard } from "@/lib/types";

function loadedSheet(data: CharacterData): CharacterData {
  return {
    ...data,
    attacks: data.attacks || [],
    slots: normalizeSlots(data.slots),
    cantrips: (data.cantrips || []).map((card) => normalizeSpellCard(card)),
    prepared: (data.prepared || []).map((card) => normalizeSpellCard(card)),
    gear: normalizeGearList(data.gear),
  };
}

export default function CharacterSheet({ charId }: { charId: string }) {
  const router = useRouter();
  const [payload, setPayload] = useState<CharacterPayload | null>(null);
  const [state, setState] = useState<CharacterData | null>(null);
  const [saveLabel, setSaveLabel] = useState("loading…");
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<{ id: number; savedAt: string }[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [moveTo, setMoveTo] = useState("");
  const [mode, setMode] = useState<"chronicle" | "table">("chronicle");
  const [page, setPage] = useState("vitals");
  const [levelGuide, setLevelGuide] = useState<{ from: number; to: number } | null>(null);
  const [levelJumpNote, setLevelJumpNote] = useState("");
  const dice = useRef<DiceHandle | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const saveRequested = useRef(false);
  const stateRef = useRef<CharacterData | null>(null);
  const payloadRef = useRef<CharacterPayload | null>(null);
  const ownerRef = useRef(true);
  const updatedAtRef = useRef("");
  const gearTouched = useRef(false);
  const gearCatalogRef = useRef<GearCatalog | null>(null);

  function presentSheet(data: CharacterData): CharacterData {
    const loaded = loadedSheet(data);
    const catalog = gearCatalogRef.current;
    const geared = catalog ? { ...loaded, gear: applyCatalogToGear(loaded.gear, catalog) } : loaded;
    return repairLoadedSheet(geared);
  }

  useEffect(() => {
    payloadRef.current = payload;
  }, [payload]);

  function scheduleSave(next: CharacterData) {
    if (!ownerRef.current) return;
    setSaveLabel("saving…");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void doSave(next), 500);
  }

  // The updater only returns the next sheet. Saving happens after commit.
  function patch(mutator: (draft: CharacterData) => void) {
    if (!stateRef.current) return;
    saveRequested.current = true;
    setState((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      mutator(next);
      return next;
    });
  }

  useEffect(() => {
    stateRef.current = state;
    if (!state || !saveRequested.current) return;
    saveRequested.current = false;
    scheduleSave(state);
  }, [state]);

  async function doSave(data: CharacterData) {
    if (inFlight.current) {
      saveTimer.current = setTimeout(() => void doSave(stateRef.current || data), 300);
      return;
    }
    inFlight.current = true;
    try {
      const saved = await api<{ ok: boolean; updatedAt: string }>(`/api/characters/${charId}`, {
        method: "PUT",
        headers: updatedAtRef.current ? { "If-Match": updatedAtRef.current } : undefined,
        body: JSON.stringify(data),
      });
      if (saved.updatedAt) updatedAtRef.current = saved.updatedAt;
      setSaveLabel("saved");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSaveLabel("saved elsewhere — reloading");
        try {
          const p = await api<CharacterPayload>(`/api/characters/${charId}`);
          updatedAtRef.current = p.updatedAt;
          setPayload(p);
          gearTouched.current = false;
          setState(presentSheet(p.data));
          setSaveLabel("reloaded");
        } catch {
          setSaveLabel("conflict — reload the page");
        }
        return;
      }
      setSaveLabel("save failed — retrying");
      saveTimer.current = setTimeout(() => void doSave(stateRef.current || data), 2000);
    } finally {
      inFlight.current = false;
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await api("/api/me");
      } catch {
        router.replace("/");
        return;
      }
      try {
        const p = await api<CharacterPayload>(`/api/characters/${charId}`);
        if (cancelled) return;
        const data = presentSheet(p.data);
        ownerRef.current = p.isOwner;
        updatedAtRef.current = p.updatedAt;
        setPayload(p);
        setState(data);
        setSaveLabel(p.isOwner ? "saved" : "");
        if (p.isOwner) {
          const sess = await api<{ sessions: SessionSummary[] }>("/api/sessions");
          setSessions(sess.sessions.filter((s) => s.id !== p.sessionId));
        }
      } catch (err) {
        setError(
          err instanceof ApiError && err.status === 404
            ? "Character not found, or you don't have access to it."
            : "Could not load this character.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [charId, router]);

  useEffect(() => {
    const fromHash = window.location.hash.replace("#", "");
    if (["vitals", "attacks", "spells", "gear", "story"].includes(fromHash)) setPage(fromHash);
  }, []);

  useEffect(() => {
    if (!payload) return;
    const source = new EventSource(`/api/sessions/${payload.sessionId}/events`);
    function onCharacter(ev: Event) {
      let message: { character?: SessionCharacter };
      try {
        message = JSON.parse((ev as MessageEvent).data) as { character?: SessionCharacter };
      } catch (err) {
        console.error("Could not read a table update", err);
        return;
      }
      const character = message.character;
      if (!character || character.id !== Number(charId) || inFlight.current) return;
      const current = stateRef.current;
      const sameVitals =
        !!current &&
        current.vitals.hpCur === character.hpCur &&
        current.vitals.hpMax === character.hpMax &&
        current.vitals.ac === character.ac &&
        (current.vitals.conditions || "") === (character.conditions || "");
      if (ownerRef.current && sameVitals) {
        updatedAtRef.current = character.updatedAt;
        return;
      }
      if (ownerRef.current) updatedAtRef.current = character.updatedAt;
      setState((prev) =>
        prev
          ? {
              ...prev,
              charName: ownerRef.current ? prev.charName : character.name,
              vitals: {
                ...prev.vitals,
                ac: character.ac,
                hpCur: character.hpCur,
                hpMax: character.hpMax,
                conditions: character.conditions,
              },
            }
          : prev,
      );
    }
    source.addEventListener("character", onCharacter);
    return () => {
      source.removeEventListener("character", onCharacter);
      source.close();
    };
  }, [payload, charId]);

  function announceRoll(roll: AnnouncedRoll) {
    const current = payloadRef.current;
    if (!current) return;
    const body: { label: string; detail: string; total: number; characterId?: number } = {
      label: roll.label,
      detail: roll.detail,
      total: roll.total,
    };
    if (current.isOwner) body.characterId = current.id;
    void api(`/api/sessions/${current.sessionId}/rolls`, {
      method: "POST",
      body: JSON.stringify(body),
    }).catch((err: unknown) => {
      console.error("Could not share dice roll", {
        sessionId: current.sessionId,
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }

  if (error) return <p className="text-center text-[var(--danger)] py-20">{error}</p>;
  if (!state || !payload) return <p className="text-center text-[var(--ink-dim)] py-20">Loading…</p>;

  const isOwner = payload.isOwner;
  const table = mode === "table";
  const headerSummary = choiceSummary(readChoices(state.choices));
  const sheet = state;
  const slots = Array.isArray(sheet.slots) ? sheet.slots : normalizeSlots(sheet.slots);
  const spellNames = new Set(
    [...(state.cantrips || []), ...(state.prepared || [])]
      .map((spell) => (spell?.name || "").trim().toLowerCase())
      .filter((name) => name.length > 0),
  );
  const tableSpells = [
    ...(state.cantrips || []).map((spell, index) => ({ spell, index, source: "cantrips" as const })),
    ...(state.prepared || []).map((spell, index) => ({ spell, index, source: "prepared" as const })),
  ].filter((row) => spellHasCombatRoll(row.spell));
  const tableWeapons = (state.attacks || [])
    .map((attack, index) => ({ attack, index }))
    .filter((row) => row.attack && !spellNames.has((row.attack.name || "").trim().toLowerCase()));

  function castPrepared(i: number) {
    const current = sheet.prepared[i];
    if (!current) return;
    const slotTiers = Array.isArray(sheet.slots) ? sheet.slots : [];
    const result = resolveCast(current, slotTiers);
    if (result.level <= 0) return;
    const spentFreeUse = result.marked == null && result.freeUsed > Math.max(0, Math.floor(Number(current.freeUsed) || 0));
    if (result.marked == null && !spentFreeUse) {
      setSaveLabel(`no slot for ${current.name || "spell"}`);
      return;
    }
    patch((d) => {
      const spell = d.prepared[i];
      if (!spell) return;
      spell.level = result.level;
      spell.freeUsed = result.freeUsed;
      if (result.marked != null) d.slots = result.slots;
    });
  }

  function commitLevel(next: number) {
    const current = stateRef.current;
    if (!current) return;
    const prev = characterLevel(current);
    const stored = storedCharacterLevel(current);
    if (stored === next && prev === next) return;
    patch((d) => {
      d.vitals.level = next;
      if (typeof d.level === "number") d.level = next;
    });
    if (prev != null && (next === prev + 1 || next === prev - 1)) {
      setLevelJumpNote("");
      setLevelGuide({ from: prev, to: next });
    } else {
      setLevelGuide(null);
      if (prev != null && Math.abs(next - prev) > 1) {
        setLevelJumpNote("Step one level at a time so each gain or removal can be checked. This jump did not change hit points, spells, or features.");
      }
    }
  }

  const shownLevel = characterLevel(state);

  return (
    <MotionPage className="sheet-prose">
      <nav className="sticky top-0 z-20 flex flex-wrap items-center justify-center gap-2 border-b border-[var(--hairline)] bg-[color-mix(in_srgb,var(--bg)_88%,transparent)] px-4 py-3 backdrop-blur-md">
        <Link href={`/session/?id=${payload.sessionId}`} className="btn">
          ← {payload.sessionName}
        </Link>
        <Link href="/compendium/" className="btn">
          Compendium
        </Link>
        <Link href="/glossary/" className="btn">
          Glossary
        </Link>
        <ThemeSwitcher />
        <button
          type="button"
          className="btn"
          onClick={() => {
            const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = (state.charName || "character").replace(/[^a-z0-9]+/gi, "-").toLowerCase() + ".json";
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          Export JSON
        </button>
        {isOwner ? (
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const opening = !historyOpen;
              setHistoryOpen(opening);
              if (!opening) return;
              const v = await api<{ versions: { id: number; savedAt: string }[] }>(`/api/characters/${charId}/versions`);
              setVersions(v.versions);
            }}
          >
            History
          </button>
        ) : null}
        {isOwner && sessions.length ? (
          <span className="inline-flex items-center gap-2">
            <select
              className="bg-[var(--bg-raised)] border border-[var(--hairline)] text-xs px-2 py-1"
              value={moveTo}
              onChange={(e) => setMoveTo(e.target.value)}
            >
              <option value="">Move to…</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (!moveTo) return;
                const name = sessions.find((s) => String(s.id) === moveTo)?.name || "";
                if (!window.confirm(`Move this character to "${name}"? Members of its current session will no longer be able to see it.`))
                  return;
                try {
                  await api(`/api/characters/${charId}/move`, {
                    method: "PUT",
                    body: JSON.stringify({ targetSessionId: moveTo }),
                  });
                  router.push(`/session/?id=${moveTo}`);
                } catch (err) {
                  window.alert(err instanceof ApiError ? err.message : "Could not move.");
                }
              }}
            >
              Move
            </button>
          </span>
        ) : null}
        <span className="font-[family-name:var(--font-mono)] text-[0.68rem] text-[var(--ink-dim)]">{saveLabel}</span>
        <button
          type="button"
          className={`btn ${mode === "table" ? "btn-primary" : ""}`}
          onClick={() => setMode(mode === "table" ? "chronicle" : "table")}
        >
          {mode === "table" ? "Chronicle" : "At the table"}
        </button>
      </nav>

      {!isOwner ? (
        <div className="text-center py-2 border-b border-[var(--veil)] text-sm text-[var(--veil)] bg-[var(--bg-raised)]">
          Viewing {payload.ownerName}&apos;s character — read only
        </div>
      ) : null}

      {historyOpen ? (
        <div className="max-w-[760px] mx-auto px-6 py-4 border-b border-[var(--hairline)] bg-[var(--bg-raised)]">
          <div className="font-[family-name:var(--font-cinzel)] text-xs uppercase tracking-[0.1em] text-[var(--gold-dim)] mb-2">
            Version History
          </div>
          {versions.length === 0 ? (
            <p className="italic text-[var(--ink-dim)] text-sm">
              No earlier checkpoints yet — one gets saved automatically the first time you make an edit, and roughly every 10 minutes of active editing after that.
            </p>
          ) : (
            versions.map((v) => (
              <div key={v.id} className="flex justify-between items-center py-2 border-b border-dotted border-[var(--hairline)] text-sm">
                <span>{new Date(v.savedAt + "Z").toLocaleString()}</span>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    if (
                      !window.confirm(
                        "Restore the character to this earlier version? Your current state will itself be saved as a checkpoint first, so this can be undone.",
                      )
                    )
                      return;
                    const restored = await api<{ data: CharacterData }>(
                      `/api/characters/${charId}/versions/${v.id}/restore`,
                      { method: "POST" },
                    );
                    gearTouched.current = false;
                    setState(presentSheet(restored.data));
                    try {
                      const fresh = await api<CharacterPayload>(`/api/characters/${charId}`);
                      updatedAtRef.current = fresh.updatedAt;
                    } catch {
                      updatedAtRef.current = "";
                    }
                    setHistoryOpen(false);
                    setSaveLabel("saved");
                  }}
                >
                  Restore
                </button>
              </div>
            ))
          )}
        </div>
      ) : null}

      <header className={`text-center pt-14 pb-8 px-6 relative ${mode === "table" ? "pt-8 pb-4" : ""}`}>
        <div className="overflow-hidden">
        <h1 className="font-[family-name:var(--font-cinzel)] text-[clamp(2rem,6vw,3rem)] text-[var(--gold)]">
          <CaretEditable
            as="span"
            className="inline-block min-w-[200px] outline-none"
            editable={isOwner}
            ariaLabel="Character name"
            value={state.charName}
            onValue={(next) => patch((d) => { d.charName = next; })}
          />
        </h1>
        {mode === "chronicle" ? (
        <CaretEditable
          as="div"
          className="mt-2 italic text-[var(--ink-dim)] text-[1.1rem] outline-none"
          editable={isOwner}
          ariaLabel="Character subtitle"
          html
          value={state.subtitle}
          onValue={(next) => patch((d) => { d.subtitle = next; })}
        />
        ) : null}
        </div>
        {headerSummary.length ? (
          <p className="sheet-header-summary text-[var(--ink-dim)]">{headerSummary.join(" · ")}</p>
        ) : null}
        <div className="mx-auto mt-4 flex max-w-[1120px] flex-wrap items-center justify-center gap-3">
          <label
            className="inline-flex items-center gap-2 font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]"
            title={LEVEL_TIP}
          >
            Level
            <LevelField level={shownLevel} disabled={!isOwner} onCommit={commitLevel} />
          </label>
          {detectSheetClass(state) === "sorcerer" && typeof state.vitals.sorceryPoints === "number" ? (
            <span className="font-[family-name:var(--font-mono)] text-xs text-[var(--ink-dim)]">
              Sorcery points {state.vitals.sorceryPoints}
            </span>
          ) : null}
        </div>
        {levelJumpNote ? <p className="mx-auto mt-3 max-w-[640px] text-center text-sm text-[var(--ink-dim)]">{levelJumpNote}</p> : null}
        <ClassChoicePanel
          data={state}
          isOwner={isOwner}
          showGaps={!levelGuide}
          onPatch={patch}
          onBeginLevelOne={() => {
            patch((draft) => {
              draft.vitals.level = 1;
              if (typeof draft.level === "number") draft.level = 1;
            });
            setLevelJumpNote("");
            setLevelGuide({ from: 0, to: 1 });
          }}
        />
        {levelGuide && isOwner ? (
          <LevelGuide
            key={`${levelGuide.from}-${levelGuide.to}`}
            data={state}
            from={levelGuide.from}
            to={levelGuide.to}
            onPatch={patch}
            onClose={() => setLevelGuide(null)}
          />
        ) : null}
        <div className={`mx-auto mt-4 max-w-[1120px] border border-[var(--hairline)] bg-[var(--bg-raised)] ${table ? "grid grid-cols-5" : "flex flex-wrap justify-center"}`}>
          <Vital label="AC" disabled={!isOwner} value={state.vitals.ac} onChange={(n) => patch((d) => { d.vitals.ac = n; })} table={table} />
          <div className={`text-center border-r border-[var(--hairline)] flex flex-col justify-center ${table ? "min-h-[7.5rem] px-2 py-3" : "flex-1 min-w-[90px] py-4"}`}>
            <div className={`font-[family-name:var(--font-mono)] flex items-center justify-center ${table ? "text-4xl" : "text-[1.6rem]"}`}>
              <CaretInput className={`${table ? "w-[3.2ch]" : "w-10"} text-center ghost-input`} type="text" inputMode="numeric" disabled={!isOwner} aria-label="Current HP" value={state.vitals.hpCur} onValue={(raw) => patch((d) => { d.vitals.hpCur = Number(raw) || 0; })} />
              <span className="text-[var(--ink-dim)]">/</span>
              <CaretInput className={`${table ? "w-[3.2ch]" : "w-10"} text-center ghost-input`} type="text" inputMode="numeric" disabled={!isOwner} aria-label="Max HP" value={state.vitals.hpMax} onValue={(raw) => patch((d) => { d.vitals.hpMax = Number(raw) || 0; })} />
            </div>
            <div className="font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]">HP</div>
          </div>
          <Vital label="Speed" disabled={!isOwner} value={state.vitals.speed} onChange={(n) => patch((d) => { d.vitals.speed = n; })} table={table} />
          <div className={`text-center border-r border-[var(--hairline)] flex flex-col justify-center ${table ? "min-h-[7.5rem] px-2 py-3" : "flex-1 min-w-[90px] py-4"}`}>
            <CaretInput
              className={`font-[family-name:var(--font-mono)] text-center ghost-input w-full ${table ? "text-3xl" : "text-[1.6rem]"}`}
              disabled={!isOwner || initIsAuto(state.vitals)}
              aria-label="Initiative"
              value={initIsAuto(state.vitals) ? derivedInit(state.abilities) : state.vitals.init}
              onValue={(raw) => patch((d) => { d.vitals.init = raw; })}
            />
            <div className="font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)] flex items-center justify-center gap-2">
              Init
              {isOwner && table ? (
                <label className="font-[family-name:var(--font-garamond)] text-[0.62rem] tracking-normal normal-case text-[var(--ink-dim)]">
                  <input
                    type="checkbox"
                    className="mr-1"
                    checked={initIsAuto(state.vitals)}
                    onChange={(e) =>
                      patch((d) => {
                        d.vitals.initOverride = !e.target.checked;
                        if (e.target.checked) d.vitals.init = derivedInit(d.abilities);
                      })
                    }
                  />
                  Auto
                </label>
              ) : null}
            </div>
            {isOwner && !table ? (
              <label className="block text-[0.62rem] text-[var(--ink-dim)] mt-1">
                <input
                  type="checkbox"
                  className="mr-1"
                  checked={initIsAuto(state.vitals)}
                  onChange={(e) =>
                    patch((d) => {
                      d.vitals.initOverride = !e.target.checked;
                      if (e.target.checked) d.vitals.init = derivedInit(d.abilities);
                    })
                  }
                />
                Auto
              </label>
            ) : null}
          </div>
          <Vital last label="Prof" disabled={!isOwner} value={state.vitals.prof} onChange={(n) => patch((d) => { d.vitals.prof = n; })} table={table} />
        </div>
        <ConditionPicker
          value={state.vitals.conditions || ""}
          disabled={!isOwner}
          onToggle={(name) => patch((d) => { d.vitals.conditions = toggleCondition(d.vitals.conditions, name); })}
          onExhaustion={(level) => patch((d) => { d.vitals.conditions = setExhaustionLevel(d.vitals.conditions, level); })}
          onRemoveOther={(token) => patch((d) => { d.vitals.conditions = removeOtherCondition(d.vitals.conditions, token); })}
        />
      </header>

      <main className="mx-auto max-w-[1120px] px-6 pb-24">
        {mode === "chronicle" ? (
          <div className="flex flex-wrap justify-center gap-2 mb-4">
            {[
              ["vitals", "I. Vitals"],
              ["attacks", "II. Combat"],
              ["spells", "III. Spells"],
              ["gear", "IV. Gear"],
              ["story", "V. Journal"],
            ].map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className={`btn ${page === id ? "btn-primary" : ""}`}
                onClick={() => {
                  setPage(id);
                  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                {label}
              </a>
            ))}
          </div>
        ) : null}
        <div className={table ? "sheet-play" : "book-stage sheet-spread"}>
        <section id="vitals" className="book-page py-4">
          {table ? (
            <h2 className="mb-3 font-[family-name:var(--font-cinzel)] text-sm text-[var(--gold)]">Abilities</h2>
          ) : (
            <>
              <Eyebrow>I. Vitals & Traits</Eyebrow>
              <h2 className="mb-6 font-[family-name:var(--font-cinzel)] text-[1.6rem] text-[var(--gold)]">Body & Bearing</h2>
            </>
          )}
          <div className={table ? "grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-1" : "mb-8 grid grid-cols-[repeat(auto-fit,minmax(90px,1fr))] gap-3"}>
            {state.abilities.map((a, i) => {
              const m = mod(a.score);
              const saveVal = m + (a.save ? Number(state.vitals.prof) : 0);
              return (
                <div key={a.key} className={`surface text-center flex flex-col ${table ? "p-3" : "p-4"}`}>
                  <div className="font-[family-name:var(--font-cinzel)] text-xs tracking-[0.1em] text-[var(--gold-dim)]">{a.key}</div>
                  <CaretInput
                    className="font-[family-name:var(--font-mono)] text-[1.5rem] text-center ghost-input w-full"
                    type="text"
                    inputMode="numeric"
                    disabled={!isOwner}
                    aria-label={`${a.key} score`}
                    value={a.score}
                    onValue={(raw) => patch((d) => {
                      const previous = d.abilities.map((ability) => ({ key: ability.key, score: ability.score }));
                      d.abilities[i].score = Number(raw) || 0;
                      syncAutomaticTotals(d, previous);
                    })}
                  />
                  <div className="font-[family-name:var(--font-mono)] text-sm text-[var(--veil)]">{fmtMod(m)}</div>
                  <div className="mt-auto flex flex-col gap-1 pt-2">
                    <button type="button" className="btn btn-compact w-full" onClick={() => dice.current?.rollD20(m, a.key)}>
                      Roll
                    </button>
                    {isOwner ? (
                      <button
                        type="button"
                        className={`btn btn-compact w-full ${a.save ? "border-[var(--danger)] text-[var(--danger)]" : ""}`}
                        onClick={() => patch((d) => { d.abilities[i].save = !d.abilities[i].save; })}
                      >
                        {a.save ? "Save" : "Save?"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-compact w-full"
                      disabled={!a.save}
                      onClick={() => dice.current?.rollD20(saveVal, a.key + " Save")}
                    >
                      {a.save ? `Save ${fmtMod(saveVal)}` : "Save roll"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {table ? null : (
          <>
          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <h3 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] mb-2">Skills</h3>
              {state.skills.map((sk, i) => {
                const auto = skillIsAuto(sk);
                const shown = shownSkillModifier(state.abilities, state.vitals.prof, sk);
                return (
                <div key={i} className="flex flex-nowrap items-center gap-2 min-w-0 py-1 border-b border-dotted border-[var(--hairline)]">
                  <AutocompleteInput
                    value={sk.name}
                    options={SKILL_LIST}
                    className="ghost-input w-full min-w-0"
                    onChange={(v) => patch((d) => { d.skills[i].name = v; })}
                  />
                  <label className="text-[0.62rem] text-[var(--ink-dim)] whitespace-nowrap">
                    <input
                      type="checkbox"
                      className="mr-1"
                      disabled={!isOwner}
                      checked={!!sk.proficient}
                      onChange={(e) => patch((d) => { d.skills[i].proficient = e.target.checked; })}
                    />
                    Prof
                  </label>
                  <CaretInput
                    className="w-12 text-right font-[family-name:var(--font-mono)] ghost-input"
                    disabled={!isOwner || auto}
                    aria-label={`${sk.name} bonus`}
                    value={shown}
                    onValue={(raw) => patch((d) => { d.skills[i].val = raw; })}
                  />
                  <label className="text-[0.62rem] text-[var(--ink-dim)] whitespace-nowrap">
                    <input
                      type="checkbox"
                      className="mr-1"
                      disabled={!isOwner}
                      checked={auto}
                      onChange={(e) =>
                        patch((d) => {
                          d.skills[i].override = !e.target.checked;
                          if (e.target.checked) d.skills[i].val = derivedSkillVal(d.abilities, d.vitals.prof, d.skills[i]);
                        })
                      }
                    />
                    Auto
                  </label>
                  <button type="button" className="btn btn-compact shrink-0" onClick={() => dice.current?.rollD20(parseModifier(shown), sk.name)}>
                    Roll
                  </button>
                  {isOwner ? (
                    <button type="button" className="text-[var(--hairline)] hover:text-[var(--danger)]" onClick={() => patch((d) => { d.skills.splice(i, 1); })}>
                      ×
                    </button>
                  ) : null}
                </div>
                );
              })}
              {isOwner ? (
                <button type="button" className="btn w-full mt-2 border-dashed" onClick={() => patch((d) => { d.skills.push({ name: "New Skill", val: "+0", proficient: false, override: false }); })}>
                  + Add skill
                </button>
              ) : null}
            </div>
            <div>
              <h3 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] mb-2">Languages</h3>
              {state.languages.map((lang, i) => (
                <div key={i} className="flex items-center gap-2 py-1 border-b border-dotted border-[var(--hairline)]">
                  <AutocompleteInput
                    value={lang}
                    options={LANGUAGE_LIST}
                    onChange={(v) => patch((d) => { d.languages[i] = v; })}
                  />
                  {isOwner ? (
                    <button type="button" className="text-[var(--hairline)] hover:text-[var(--danger)]" onClick={() => patch((d) => { d.languages.splice(i, 1); })}>
                      ×
                    </button>
                  ) : null}
                </div>
              ))}
              {isOwner ? (
                <button type="button" className="btn w-full mt-2 border-dashed" onClick={() => patch((d) => { d.languages.push("New Language"); })}>
                  + Add language
                </button>
              ) : null}
            </div>
          </div>
          <h3 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] mt-8 mb-3">Traits & Features</h3>
          {state.traits.map((t, i) => (
            <div key={i} className="mb-4 pl-4 border-l-2 border-[var(--veil)] relative">
              {isOwner ? (
                <button type="button" className="absolute top-0 right-0 text-[var(--hairline)]" onClick={() => patch((d) => { d.traits.splice(i, 1); })}>
                  ×
                </button>
              ) : null}
              <CaretEditable
                as="div"
                className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] outline-none"
                editable={isOwner}
                ariaLabel="Trait title"
                value={t.title}
                onValue={(next) => patch((d) => { d.traits[i].title = next; })}
              />
              <CaretEditable
                as="p"
                className="m-0 mt-1 text-[var(--ink-dim)] outline-none"
                editable={isOwner}
                ariaLabel="Trait description"
                value={t.body}
                onValue={(next) => patch((d) => { d.traits[i].body = next; })}
              />
            </div>
          ))}
          {isOwner ? (
            <button type="button" className="btn w-full border-dashed" onClick={() => patch((d) => { d.traits.push({ title: "New Trait", body: "" }); })}>
              + Add trait
            </button>
          ) : null}
          </>
          )}
        </section>

        <section id="attacks" className="book-page py-4">
          <h2 className={`font-[family-name:var(--font-cinzel)] text-[var(--gold)] ${table ? "mb-3 text-xl" : "mb-6 text-[1.6rem]"}`}>Attacks</h2>
          {(table ? tableWeapons : (state.attacks || []).map((attack, index) => ({ attack, index }))).map(({ attack, index }) => (
            <AttackRow
              key={index}
              attack={{
                name: attack?.name || "",
                bonus: attack?.bonus || "",
                damage: attack?.damage || "",
                range: attack?.range || "",
              }}
              isOwner={isOwner}
              onChange={(next) => patch((d) => {
                d.attacks = d.attacks || [];
                d.attacks[index] = next;
              })}
              onRemove={() => patch((d) => { d.attacks = d.attacks || []; d.attacks.splice(index, 1); })}
              onHit={() => dice.current?.rollD20(parseModifier(attack?.bonus || "+0"), (attack?.name || "Attack") + " — to hit")}
              onDmg={() => dice.current?.rollDamage(attack?.damage || "0", (attack?.name || "Attack") + " — damage")}
            />
          ))}
          {isOwner ? (
            <button type="button" className="btn w-full border-dashed" onClick={() => patch((d) => { d.attacks = Array.isArray(d.attacks) ? d.attacks : []; d.attacks.push({ name: "New Attack", bonus: "+0", damage: "1d6", range: "" }); })}>
              + Add attack
            </button>
          ) : null}
        </section>

        <section id="spells" className="book-page py-4">
          <h2 className={`font-[family-name:var(--font-cinzel)] text-[var(--gold)] ${table ? "mb-3 text-xl" : "mb-6 text-[1.6rem]"}`}>{table ? "Cast" : "Spells & Slots"}</h2>
          {slots.map((tier, tierIdx) => (
            <div key={tier.level} className="flex flex-wrap items-center gap-2 mb-2 font-[family-name:var(--font-cinzel)] text-xs uppercase tracking-[0.08em] text-[var(--gold-dim)]">
              <span>{ordinal(tier.level)} Level</span>
              {Array.from({ length: tier.total }).map((_, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={!isOwner}
                  className={`w-3.5 h-3.5 border-[1.5px] border-[var(--gold)] ${i < tier.used ? "bg-[var(--gold)]" : "bg-transparent"}`}
                  style={{ clipPath: "polygon(50% 0%, 100% 35%, 78% 100%, 22% 100%, 0% 35%)" }}
                  aria-label={`${ordinal(tier.level)} level slot ${i + 1} ${i < tier.used ? "used" : "available"}`}
                  onClick={() =>
                    patch((d) => {
                      const t = (d.slots as typeof slots)[tierIdx];
                      t.used = i < t.used ? i : i + 1;
                    })
                  }
                />
              ))}
              {isOwner ? (
                <>
                  <button type="button" className="btn text-[0.6rem] py-0.5" onClick={() => patch((d) => { const t = (d.slots as typeof slots)[tierIdx]; if (t.total > 0) { t.total--; t.used = Math.min(t.used, t.total); } })}>
                    −slot
                  </button>
                  <button type="button" className="btn text-[0.6rem] py-0.5" onClick={() => patch((d) => { (d.slots as typeof slots)[tierIdx].total++; })}>
                    +slot
                  </button>
                  {slots.length > 1 ? (
                    <button type="button" className="btn text-[0.6rem] py-0.5" onClick={() => patch((d) => { (d.slots as typeof slots).splice(tierIdx, 1); })}>
                      remove tier
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          ))}
          {isOwner ? (
            <button
              type="button"
              className="btn w-full border-dashed mt-2"
              onClick={() =>
                patch((d) => {
                  const current = d.slots as typeof slots;
                  const nextLevel = current.length ? Math.max(...current.map((t) => t.level)) + 1 : 1;
                  current.push({ level: nextLevel, total: 0, used: 0 });
                })
              }
            >
              + Add spell level tier
            </button>
          ) : null}
          {table
            ? tableSpells.map((row) => {
                const level = Math.max(0, Math.floor(Number(row.spell?.level) || 0));
                const freeLeft = Math.max(0, Math.floor(Number(row.spell?.free) || 0)) - Math.max(0, Math.floor(Number(row.spell?.freeUsed) || 0));
                return (
                  <SpellCombatRow
                    key={`${row.source}-${row.index}`}
                    spell={row.spell}
                    castLabel={row.source === "prepared" && level > 0 ? (freeLeft > 0 ? "Free" : "Cast") : undefined}
                    onCast={row.source === "prepared" && level > 0 ? () => castPrepared(row.index) : undefined}
                    onHit={() => dice.current?.rollD20(parseModifier(row.spell?.bonus || "+0"), (row.spell?.name || "Spell") + " — to hit")}
                    onDmg={() => dice.current?.rollDamage(row.spell?.damage || "0", (row.spell?.name || "Spell") + " — damage")}
                  />
                );
              })
            : null}
          {table ? null : (
          <>
          <h3 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] mt-6 mb-3">Cantrips</h3>
          <SpellGrid
            items={state.cantrips}
            isOwner={isOwner}
            onChange={(i, field, value) => patch((d) => {
              const card = d.cantrips[i];
              if (!card) return;
              if (field === "level") card.level = Math.max(0, Math.floor(Number(value) || 0));
              else if (field === "name" || field === "tag" || field === "info" || field === "bonus" || field === "damage") card[field] = value;
            })}
            onRemove={(i) => patch((d) => { d.cantrips.splice(i, 1); })}
            onHit={(i) => {
              const spell = state.cantrips[i];
              if (!spell) return;
              dice.current?.rollD20(parseModifier(spell.bonus || "+0"), spell.name + " — to hit");
            }}
            onDmg={(i) => {
              const spell = state.cantrips[i];
              if (!spell) return;
              dice.current?.rollDamage(spell.damage || "0", spell.name + " — damage");
            }}
          />
          {isOwner ? (
            <button type="button" className="btn w-full border-dashed" onClick={() => patch((d) => { d.cantrips = Array.isArray(d.cantrips) ? d.cantrips : []; d.cantrips.push({ name: "New Cantrip", tag: "Custom", info: "", bonus: "+0", damage: "", level: 0, free: 0, freeUsed: 0 }); })}>
              + Add cantrip
            </button>
          ) : null}
          <h3 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] mt-8 mb-3">Prepared / Known Spells</h3>
          <SpellGrid
            items={state.prepared}
            isOwner={isOwner}
            onChange={(i, field, value) => patch((d) => {
              const card = d.prepared[i];
              if (!card) return;
              if (field === "level") card.level = Math.max(0, Math.floor(Number(value) || 0));
              else if (field === "name" || field === "tag" || field === "info" || field === "bonus" || field === "damage") card[field] = value;
            })}
            onRemove={(i) => patch((d) => { d.prepared.splice(i, 1); })}
            onHit={(i) => {
              const spell = state.prepared[i];
              if (!spell) return;
              dice.current?.rollD20(parseModifier(spell.bonus || "+0"), spell.name + " — to hit");
            }}
            onDmg={(i) => {
              const spell = state.prepared[i];
              if (!spell) return;
              dice.current?.rollDamage(spell.damage || "0", spell.name + " — damage");
            }}
            onCast={(i) => castPrepared(i)}
            onRestoreFree={(i) => patch((d) => { const spell = d.prepared[i]; if (spell) spell.freeUsed = 0; })}
          />
          {isOwner ? (
            <button type="button" className="btn w-full border-dashed" onClick={() => patch((d) => { d.prepared = Array.isArray(d.prepared) ? d.prepared : []; d.prepared.push({ name: "New Spell", tag: "Custom", info: "", bonus: "+0", damage: "", level: 1, free: 0, freeUsed: 0 }); })}>
              + Add spell
            </button>
          ) : null}
          </>
          )}
        </section>

        <section id="gear" className="book-page py-4">
          <h2 className="font-[family-name:var(--font-cinzel)] text-[1.6rem] text-[var(--gold)] mb-6">What I Carry</h2>
          <GearBag
            gear={state.gear}
            isOwner={isOwner}
            onChange={(next) => {
              gearTouched.current = true;
              patch((d) => {
                d.gear = next;
              });
            }}
            onCatalog={(catalog: GearCatalog) => {
              gearCatalogRef.current = catalog;
              setState((prev) => {
                if (!prev || gearTouched.current) return prev;
                const nextGear = applyCatalogToGear(prev.gear, catalog);
                if (JSON.stringify(prev.gear) === JSON.stringify(nextGear)) return prev;
                return { ...prev, gear: nextGear };
              });
            }}
          />
          <div className="mt-4 inline-flex items-center gap-2 font-[family-name:var(--font-mono)] text-[var(--gold)] border border-[var(--gold-dim)] px-3 py-1">
            GP
            <CaretInput className="w-16 text-right ghost-input" type="text" inputMode="numeric" disabled={!isOwner} aria-label="Gold" value={state.vitals.gold} onValue={(raw) => patch((d) => { d.vitals.gold = Number(raw) || 0; })} />
          </div>
        </section>

        {table ? null : (
        <section id="story" className="book-page py-4">
          <h2 className="font-[family-name:var(--font-cinzel)] text-[1.6rem] text-[var(--gold)] mb-6">Notes from the Journal</h2>
          <div className="grid md:grid-cols-2 gap-x-8 gap-y-4 mb-8">
            {(["trait", "ideal", "bond", "flaw"] as const).map((k) => (
              <div key={k}>
                <div className="font-[family-name:var(--font-cinzel)] text-[0.66rem] tracking-[0.1em] uppercase text-[var(--gold-dim)] mb-1">
                  {k}
                </div>
                <CaretEditable
                  as="p"
                  className="m-0 text-[var(--ink-dim)] outline-none"
                  editable={isOwner}
                  ariaLabel={k}
                  value={state.quad[k]}
                  onValue={(next) => patch((d) => { d.quad[k] = next; })}
                />
              </div>
            ))}
          </div>
          <CaretEditable
            as="div"
            className="text-[1.05rem] outline-none first-letter:font-[family-name:var(--font-cinzel)] first-letter:text-5xl first-letter:float-left first-letter:pr-2 first-letter:text-[var(--gold)]"
            editable={isOwner}
            ariaLabel="Backstory"
            html
            value={state.backstoryHTML}
            onValue={(next) => patch((d) => { d.backstoryHTML = next; })}
          />
        </section>
        )}
        </div>
      </main>
      <footer className="text-center py-10 text-[var(--hairline)] font-[family-name:var(--font-mono)] text-xs tracking-[0.08em]">
        Character Vault
      </footer>
      <DiceTray handleRef={dice} onRoll={announceRoll} />
    </MotionPage>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="font-[family-name:var(--font-cinzel)] text-[0.7rem] tracking-[0.18em] uppercase text-[var(--gold-dim)] flex items-center gap-3 mb-2">
      {children}
      <span className="flex-1 h-px bg-[var(--hairline)]" />
    </div>
  );
}

function Vital({
  label,
  value,
  onChange,
  disabled,
  last,
  table,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  disabled: boolean;
  last?: boolean;
  table?: boolean;
}) {
  return (
    <div className={`text-center flex flex-col justify-center ${table ? "min-h-[7.5rem] px-2 py-3" : "flex-1 min-w-[90px] py-4"} ${last ? "" : "border-r border-[var(--hairline)]"}`}>
      <CaretInput
        className={`font-[family-name:var(--font-mono)] text-center ghost-input w-full ${table ? "text-3xl" : "text-[1.6rem]"}`}
        type="text"
        inputMode="numeric"
        disabled={disabled}
        aria-label={label}
        value={value}
        onValue={(raw) => onChange(Number(raw) || 0)}
      />
      <div className="font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]">{label}</div>
    </div>
  );
}

function SpellCombatRow({
  spell,
  castLabel,
  onCast,
  onHit,
  onDmg,
}: {
  spell: SpellCard;
  castLabel?: string;
  onCast?: () => void;
  onHit: () => void;
  onDmg: () => void;
}) {
  return (
    <div className="surface p-4 mb-3">
      <div className="font-[family-name:var(--font-cinzel)]">{spell?.name || "Spell"}</div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <span className="w-12 text-center font-[family-name:var(--font-mono)]">{spell?.bonus || "—"}</span>
        <span className="w-20 text-center font-[family-name:var(--font-mono)]">{spell?.damage || "—"}</span>
        <span className="flex-1 min-w-[7rem] text-sm text-[var(--ink-dim)]">{spell?.info || ""}</span>
        <button type="button" className="btn btn-compact" onClick={onHit}>
          Hit
        </button>
        <button type="button" className="btn btn-compact" onClick={onDmg}>
          Dmg
        </button>
        {castLabel && onCast ? (
          <button type="button" className="btn btn-compact" onClick={onCast}>
            {castLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function AttackRow({
  attack,
  isOwner,
  onChange,
  onRemove,
  onHit,
  onDmg,
}: {
  attack: Attack;
  isOwner: boolean;
  onChange: (a: Attack) => void;
  onRemove: () => void;
  onHit: () => void;
  onDmg: () => void;
}) {
  return (
    <div className="surface p-4 mb-3 relative">
      {isOwner ? (
        <button type="button" className="absolute top-1 right-2" onClick={onRemove}>
          ×
        </button>
      ) : null}
      <AutocompleteInput
        value={attack.name}
        options={WEAPON_LIST}
        className="ghost-input border-b border-dotted border-[var(--hairline)] w-[calc(100%-1.5rem)]"
        onChange={(v) => onChange({ ...attack, name: v })}
      />
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <CaretInput className="w-12 text-center font-[family-name:var(--font-mono)] ghost-input" disabled={!isOwner} value={attack.bonus} onValue={(raw) => onChange({ ...attack, bonus: raw })} title="To-hit bonus" aria-label="Attack bonus" />
        <CaretInput className="w-20 text-center font-[family-name:var(--font-mono)] ghost-input" disabled={!isOwner} value={attack.damage} onValue={(raw) => onChange({ ...attack, damage: raw })} title="Damage dice" aria-label="Attack damage" />
        <CaretInput className="flex-1 min-w-[7rem] ghost-input border-b border-dotted border-[var(--hairline)] text-sm text-[var(--ink-dim)]" disabled={!isOwner} placeholder="Range / properties" value={attack.range || ""} onValue={(raw) => onChange({ ...attack, range: raw })} aria-label="Attack range" />
        <button type="button" className="btn btn-compact" onClick={onHit}>
          Hit
        </button>
        <button type="button" className="btn btn-compact" onClick={onDmg}>
          Dmg
        </button>
      </div>
    </div>
  );
}

function SpellGrid({
  items,
  isOwner,
  onChange,
  onRemove,
  onHit,
  onDmg,
  onCast,
  onRestoreFree,
}: {
  items: SpellCard[];
  isOwner: boolean;
  onChange: (i: number, field: keyof SpellCard, value: string) => void;
  onRemove: (i: number) => void;
  onHit: (i: number) => void;
  onDmg: (i: number) => void;
  onCast?: (i: number) => void;
  onRestoreFree?: (i: number) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3 mb-3">
      {(Array.isArray(items) ? items : []).map((s, i) => (
        <div key={i} className="surface p-3 relative">
          {isOwner ? (
            <button type="button" className="absolute top-1 right-2" onClick={() => onRemove(i)}>
              ×
            </button>
          ) : null}
          <CaretInput
            className="font-[family-name:var(--font-cinzel)] ghost-input w-[calc(100%-1.5rem)]"
            disabled={!isOwner}
            aria-label="Spell name"
            value={s?.name ?? ""}
            onValue={(raw) => onChange(i, "name", raw)}
          />
          <CaretInput
            className="font-[family-name:var(--font-mono)] text-[0.66rem] uppercase text-[var(--veil)] ghost-input w-full"
            disabled={!isOwner}
            aria-label="Spell source"
            value={s?.tag ?? ""}
            onValue={(raw) => onChange(i, "tag", raw)}
          />
          <CaretInput
            className="text-sm text-[var(--ink-dim)] mt-1 ghost-input w-full"
            disabled={!isOwner}
            aria-label="Spell notes"
            placeholder="Cast time · range · duration"
            value={s?.info ?? ""}
            onValue={(raw) => onChange(i, "info", raw)}
          />
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            <CaretInput
              className="w-10 text-center font-[family-name:var(--font-mono)] ghost-input"
              disabled={!isOwner}
              type="text"
              inputMode="numeric"
              aria-label="Spell level"
              title="Spell level. 0 is a cantrip and does not use a slot."
              value={s?.level ?? 0}
              onValue={(raw) => onChange(i, "level", raw)}
            />
            <CaretInput
              className="w-12 text-center font-[family-name:var(--font-mono)] ghost-input"
              disabled={!isOwner}
              aria-label="Spell to-hit"
              title="To-hit bonus"
              value={s?.bonus ?? ""}
              onValue={(raw) => onChange(i, "bonus", raw)}
            />
            <CaretInput
              className="w-16 text-center font-[family-name:var(--font-mono)] ghost-input"
              disabled={!isOwner}
              aria-label="Spell damage"
              title="Damage dice"
              value={s?.damage ?? ""}
              onValue={(raw) => onChange(i, "damage", raw)}
            />
            <button type="button" className="btn btn-compact" onClick={() => onHit(i)}>
              Hit
            </button>
            <button type="button" className="btn btn-compact" onClick={() => onDmg(i)}>
              Dmg
            </button>
            {(s?.level || 0) > 0 && onCast ? (
              <button type="button" className="btn btn-compact" onClick={() => onCast(i)}>
                {(s.free || 0) - (s.freeUsed || 0) > 0 ? "Free" : "Cast"}
              </button>
            ) : null}
          </div>
          {(s?.free || 0) > 0 && (s.freeUsed || 0) > 0 && onRestoreFree ? (
            <button type="button" className="btn btn-compact mt-1" onClick={() => onRestoreFree(i)}>
              Free again
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function writeEditable(el: HTMLElement, value: string, html: boolean) {
  if (html) {
    if (el.innerHTML !== (value || "")) el.innerHTML = value || "";
  } else if ((el.textContent || "") !== (value || "")) {
    el.textContent = value || "";
  }
}

function CaretEditable({
  as: Tag,
  value,
  html = false,
  editable,
  className,
  ariaLabel,
  onValue,
}: {
  as: "span" | "div" | "p";
  value: string;
  html?: boolean;
  editable: boolean;
  className?: string;
  ariaLabel?: string;
  onValue: (next: string) => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const focused = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || focused.current) return;
    writeEditable(el, value, html);
  }, [value, html]);

  return createElement(Tag, {
    ref: (node: HTMLElement | null) => {
      ref.current = node;
    },
    className,
    contentEditable: editable,
    suppressContentEditableWarning: true,
    role: "textbox",
    "aria-label": ariaLabel,
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
      const el = ref.current;
      if (el) writeEditable(el, valueRef.current, html);
    },
    onInput: (event: FormEvent<HTMLElement>) => {
      if (!editable) return;
      const el = event.currentTarget;
      onValue(html ? el.innerHTML : el.textContent || "");
    },
  });
}

function CaretInput({
  value,
  onValue,
  onFocus,
  onBlur,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange"> & {
  value: string | number;
  onValue: (raw: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const shown = value == null ? "" : String(value);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || focused.current) return;
    if (el.value !== shown) el.value = shown;
  }, [shown]);

  return (
    <input
      {...rest}
      ref={ref}
      defaultValue={shown}
      onFocus={(event) => {
        focused.current = true;
        onFocus?.(event);
      }}
      onBlur={(event) => {
        focused.current = false;
        const next = valueRef.current == null ? "" : String(valueRef.current);
        if (event.currentTarget.value !== next) event.currentTarget.value = next;
        onBlur?.(event);
      }}
      onChange={(event) => onValue(event.target.value)}
    />
  );
}

function LevelField({
  level,
  disabled,
  onCommit,
}: {
  level: number | null;
  disabled: boolean;
  onCommit: (n: number) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const levelRef = useRef(level);
  levelRef.current = level;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || focused.current) return;
    const next = level == null ? "" : String(level);
    if (el.value !== next) el.value = next;
  }, [level]);

  function commitFrom(raw: string) {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < 1) {
      const el = ref.current;
      if (el) el.value = levelRef.current == null ? "" : String(levelRef.current);
      return;
    }
    onCommit(Math.min(20, n));
  }

  return (
    <input
      ref={ref}
      className="w-12 text-center font-[family-name:var(--font-mono)] text-base normal-case tracking-normal text-[var(--ink)] ghost-input border-b border-dotted border-[var(--hairline)]"
      type="text"
      inputMode="numeric"
      disabled={disabled}
      aria-label="Level"
      title={LEVEL_TIP}
      defaultValue={level ?? ""}
      onFocus={(event) => {
        focused.current = true;
        event.currentTarget.select();
      }}
      onBlur={(event) => {
        focused.current = false;
        commitFrom(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

