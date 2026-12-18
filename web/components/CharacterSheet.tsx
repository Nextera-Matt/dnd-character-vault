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
import { refetchOnReconnect } from "@/lib/sse";
import { ABILITY_LABEL, choiceSummary, readChoices } from "@/lib/classes";
import { removeOtherCondition, setExhaustionLevel, toggleCondition } from "@/lib/conditions";
import { repairLoadedSheet, syncAutomaticTotals } from "@/lib/creation";
import {
  applyDerived,
  applyHpChange,
  deriveCombat,
  derivedSpellRoll,
  spendResource,
  takeLongRest,
  takeShortRest,
  type DerivedCombat,
} from "@/lib/derive";
import { applyCatalogToGear, normalizeGearList, type GearCatalog } from "@/lib/gear";
import { srdEquipment, srdSpellLine, useSrdSpells } from "@/lib/srd";
import { RulesTip, type RulesTipContent } from "@/components/RulesTip";
import {
  LANGUAGE_LIST,
  SKILL_LIST,
  WEAPON_LIST,
  characterLevel,
  derivedInit,
  derivedSkillVal,
  shownSkillModifier,
  fmtMod,
  initIsAuto,
  mergeSpellFreeUses,
  mod,
  normalizeSlots,
  normalizeSpellCard,
  ordinal,
  resolveCast,
  storedCharacterLevel,
  parseModifier,
  skillIsAuto,
} from "@/lib/sheet";
import type { Attack, CharacterData, CharacterPayload, SessionCharacter, SessionSummary, SpellCard } from "@/lib/types";

const SHEET_PANELS = ["vitals", "attacks", "spells", "gear", "story"] as const;
type SheetPanel = (typeof SHEET_PANELS)[number];

const PANEL_LABELS: { id: SheetPanel; label: string }[] = [
  { id: "vitals", label: "I. Vitals" },
  { id: "attacks", label: "II. Combat" },
  { id: "spells", label: "III. Spells" },
  { id: "gear", label: "IV. Gear" },
  { id: "story", label: "V. Journal" },
];

function readSheetPanel(hash: string): SheetPanel | null {
  const id = hash.replace(/^#/, "");
  return (SHEET_PANELS as readonly string[]).includes(id) ? (id as SheetPanel) : null;
}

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

/** Combat fields a table event carries. Notes, gear, and in-progress typing stay on the sheet. */
function applyRemoteCombat(sheet: CharacterData, character: SessionCharacter, keepName: boolean): CharacterData {
  const tempHp = character.tempHp ?? 0;
  return {
    ...sheet,
    charName: keepName ? sheet.charName : character.name,
    slots: character.slots ?? sheet.slots,
    prepared: mergeSpellFreeUses(sheet.prepared, character.spellFreeUsed),
    vitals: {
      ...sheet.vitals,
      ac: character.ac,
      hpCur: character.hpCur,
      hpMax: character.hpMax,
      tempHp,
      conditions: character.conditions,
      resourcesUsed: character.resourcesUsed ?? sheet.vitals.resourcesUsed,
    },
  };
}

function combatFieldsMatch(sheet: CharacterData, character: SessionCharacter): boolean {
  const tempHp = character.tempHp ?? 0;
  return (
    sheet.vitals.hpCur === character.hpCur &&
    sheet.vitals.hpMax === character.hpMax &&
    sheet.vitals.ac === character.ac &&
    (sheet.vitals.tempHp ?? 0) === tempHp &&
    (sheet.vitals.conditions || "") === (character.conditions || "") &&
    (!character.slots || JSON.stringify(sheet.slots) === JSON.stringify(character.slots)) &&
    (!character.resourcesUsed ||
      JSON.stringify(sheet.vitals.resourcesUsed || {}) === JSON.stringify(character.resourcesUsed)) &&
    JSON.stringify(mergeSpellFreeUses(sheet.prepared, character.spellFreeUsed)) === JSON.stringify(sheet.prepared)
  );
}

function readRemote(slot: { current: SessionCharacter | null }): SessionCharacter | null {
  return slot.current;
}

function combatSignature(sheet: CharacterData): string {
  const resources = sheet.vitals.resourcesUsed || {};
  const spent: Record<string, number> = {};
  for (const key of Object.keys(resources).sort()) spent[key] = resources[key] ?? 0;
  return JSON.stringify({
    ac: sheet.vitals.ac,
    hpCur: sheet.vitals.hpCur,
    hpMax: sheet.vitals.hpMax,
    tempHp: sheet.vitals.tempHp ?? 0,
    conditions: sheet.vitals.conditions || "",
    resourcesUsed: spent,
    slots: sheet.slots,
    free: (sheet.prepared || []).map((spell) => [spell.name, spell.freeUsed ?? 0]),
  });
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
  const [page, setPage] = useState<SheetPanel>("vitals");
  const [levelGuide, setLevelGuide] = useState<{ from: number; to: number } | null>(null);
  const [levelJumpNote, setLevelJumpNote] = useState("");
  const [rollError, setRollError] = useState("");
  const dice = useRef<DiceHandle | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const saveRequested = useRef(false);
  const stateRef = useRef<CharacterData | null>(null);
  const payloadRef = useRef<CharacterPayload | null>(null);
  const ownerRef = useRef(true);
  const updatedAtRef = useRef("");
  /** Body the next PUT will send. Combat events patch this instead of a closed-over snapshot. */
  const pendingSaveRef = useRef<CharacterData | null>(null);
  const remoteCombatRef = useRef<SessionCharacter | null>(null);
  const deferredCombatRef = useRef<SessionCharacter | null>(null);
  /** True after the player edits HP, slots, or resources, until a newer table event arrives. */
  const localCombatDirtyRef = useRef(false);
  const dropSavesRef = useRef(false);
  const sentBodyRef = useRef<CharacterData | null>(null);
  const sentIfMatchRef = useRef("");
  const gearTouched = useRef(false);
  const gearCatalogRef = useRef<GearCatalog | null>(null);
  const srdSpells = useSrdSpells();

  function presentSheet(data: CharacterData): CharacterData {
    const loaded = loadedSheet(data);
    const catalog = gearCatalogRef.current;
    const geared = catalog ? { ...loaded, gear: applyCatalogToGear(loaded.gear, catalog) } : loaded;
    return repairLoadedSheet(geared);
  }

  /** Loaded data with live numbers applied. If that changed anything, the owner's copy is saved so the roster matches. */
  function showLoadedSheet(data: CharacterData) {
    const repaired = presentSheet(data);
    const live = structuredClone(repaired);
    applyDerived(live);
    if (ownerRef.current && JSON.stringify(live) !== JSON.stringify(repaired)) saveRequested.current = true;
    setState(live);
  }

  useEffect(() => {
    payloadRef.current = payload;
  }, [payload]);

  function cancelQueuedSave() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    pendingSaveRef.current = null;
    saveRequested.current = false;
  }

  function withRemoteCombat(next: CharacterData): CharacterData {
    const remote = remoteCombatRef.current;
    if (!remote || localCombatDirtyRef.current) return next;
    if (remote.updatedAt !== updatedAtRef.current) return next;
    if (combatFieldsMatch(next, remote)) return next;
    return applyRemoteCombat(next, remote, true);
  }

  function scheduleSave(next: CharacterData) {
    if (!ownerRef.current || dropSavesRef.current) return;
    pendingSaveRef.current = withRemoteCombat(next);
    setSaveLabel("saving…");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const latest = pendingSaveRef.current;
      if (latest) void doSave(latest);
    }, 500);
  }

  // The updater only returns the next sheet. Saving happens after commit.
  function patch(mutator: (draft: CharacterData) => void) {
    if (!stateRef.current) return;
    saveRequested.current = true;
    setState((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      const before = combatSignature(prev);
      mutator(next);
      if (combatSignature(next) !== before) localCombatDirtyRef.current = true;
      applyDerived(next);
      return next;
    });
  }

  useEffect(() => {
    stateRef.current = state;
    if (!state || !saveRequested.current) return;
    saveRequested.current = false;
    scheduleSave(state);
  }, [state]);

  function sheetForSave(data: CharacterData): CharacterData {
    const source = stateRef.current ?? data;
    const attacks = Array.isArray(data.attacks) ? data.attacks : source.attacks;
    const cantrips = Array.isArray(data.cantrips) ? data.cantrips : source.cantrips;
    const prepared = Array.isArray(data.prepared) ? data.prepared : source.prepared;
    const { attacks: _attacks, cantrips: _cantrips, prepared: _prepared, ...rest } = data;
    return {
      ...rest,
      ...(Array.isArray(attacks) ? { attacks } : {}),
      ...(Array.isArray(cantrips) ? { cantrips } : {}),
      ...(Array.isArray(prepared) ? { prepared } : {}),
    } as CharacterData;
  }

  async function doSave(fallback: CharacterData) {
    if (dropSavesRef.current) return;
    if (inFlight.current) {
      if (!pendingSaveRef.current) pendingSaveRef.current = withRemoteCombat(fallback);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        const latest = pendingSaveRef.current ?? stateRef.current;
        if (latest) void doSave(latest);
      }, 300);
      return;
    }

    const data = withRemoteCombat(pendingSaveRef.current ?? fallback);
    const ifMatch = updatedAtRef.current;
    const body = sheetForSave(data);
    pendingSaveRef.current = null;
    sentBodyRef.current = body;
    sentIfMatchRef.current = ifMatch;
    deferredCombatRef.current = null;
    inFlight.current = true;
    let followUp: CharacterData | null = null;
    try {
      const saved = await api<{ ok: boolean; updatedAt: string }>(`/api/characters/${charId}`, {
        method: "PUT",
        headers: ifMatch ? { "If-Match": ifMatch } : undefined,
        body: JSON.stringify(body),
      });
      if (saved.updatedAt && saved.updatedAt > updatedAtRef.current) updatedAtRef.current = saved.updatedAt;
      const deferred = readRemote(deferredCombatRef);
      deferredCombatRef.current = null;
      if (deferred && ownerRef.current) {
        const savedStamp = saved.updatedAt || "";
        const newerOnServer = deferred.updatedAt > savedStamp;
        const wroteOverCombat =
          deferred.updatedAt === ifMatch && deferred.updatedAt !== savedStamp && !combatFieldsMatch(body, deferred);
        if (newerOnServer || wroteOverCombat) {
          if (newerOnServer && deferred.updatedAt > updatedAtRef.current) updatedAtRef.current = deferred.updatedAt;
          remoteCombatRef.current = deferred;
          localCombatDirtyRef.current = false;
          const combat = deferred;
          setState((prev) => (prev && !combatFieldsMatch(prev, combat) ? applyRemoteCombat(prev, combat, true) : prev));
          const queued = pendingSaveRef.current;
          if (wroteOverCombat || queued) {
            const base = queued ?? stateRef.current ?? body;
            pendingSaveRef.current = applyRemoteCombat(base, combat, true);
            followUp = pendingSaveRef.current;
          }
        }
      }
      if (!followUp) setSaveLabel("saved");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const keptMatch = updatedAtRef.current || ifMatch;
        dropSavesRef.current = true;
        cancelQueuedSave();
        deferredCombatRef.current = null;
        sentBodyRef.current = null;
        setSaveLabel("saved elsewhere — reloading");
        try {
          const p = await api<CharacterPayload>(`/api/characters/${charId}`);
          updatedAtRef.current = p.updatedAt || keptMatch;
          remoteCombatRef.current = null;
          localCombatDirtyRef.current = false;
          setPayload(p);
          gearTouched.current = false;
          saveRequested.current = false;
          showLoadedSheet(p.data);
          saveRequested.current = false;
          setSaveLabel("reloaded");
        } catch {
          // Keep the last If-Match. Clearing it would let the next save overwrite the newer sheet.
          if (!updatedAtRef.current) updatedAtRef.current = keptMatch;
          setSaveLabel("conflict — reload the page");
        } finally {
          dropSavesRef.current = false;
        }
        return;
      }
      setSaveLabel("save failed — retrying");
      if (!pendingSaveRef.current) pendingSaveRef.current = withRemoteCombat(stateRef.current ?? data);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        const latest = pendingSaveRef.current ?? stateRef.current;
        if (latest) void doSave(latest);
      }, 2000);
      return;
    } finally {
      inFlight.current = false;
    }
    if (followUp && !dropSavesRef.current) void doSave(followUp);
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
        ownerRef.current = p.isOwner;
        updatedAtRef.current = p.updatedAt;
        setPayload(p);
        showLoadedSheet(p.data);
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

  useLayoutEffect(() => {
    const fromHash = readSheetPanel(window.location.hash);
    if (fromHash) setPage(fromHash);
    function onHash() {
      const next = readSheetPanel(window.location.hash);
      if (next) setPage(next);
    }
    window.addEventListener("hashchange", onHash);
    window.addEventListener("popstate", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("popstate", onHash);
    };
  }, []);

  useEffect(() => {
    if (!payload) return;
    const source = new EventSource(`/api/sessions/${payload.sessionId}/events`);
    const sessionId = payload.sessionId;
    refetchOnReconnect(source, () => {
      void api<CharacterPayload>(`/api/characters/${charId}`)
        .then((p) => {
          if (p.sessionId !== sessionId) return;
          ownerRef.current = p.isOwner;
          updatedAtRef.current = p.updatedAt;
          setPayload(p);
          showLoadedSheet(p.data);
          if (!inFlight.current) setSaveLabel(p.isOwner ? "saved" : "");
        })
        .catch((err: unknown) => {
          console.error("Could not refresh the sheet after reconnect", err);
        });
    });
    function onCharacter(ev: Event) {
      let message: { character?: SessionCharacter };
      try {
        message = JSON.parse((ev as MessageEvent).data) as { character?: SessionCharacter };
      } catch (err) {
        console.error("Could not read a table update", err);
        return;
      }
      const character = message.character;
      if (!character || character.id !== Number(charId)) return;
      const sent = sentBodyRef.current;
      const sentMatch = sentIfMatchRef.current;
      const stale = Boolean(updatedAtRef.current && character.updatedAt < updatedAtRef.current);
      // A save can land with a newer If-Match and an older body. Keep the combat
      // event for that version even if the echo already moved the stamp forward.
      const missedBySave =
        !!sent &&
        !!sentMatch &&
        !combatFieldsMatch(sent, character) &&
        character.updatedAt >= sentMatch &&
        (inFlight.current || character.updatedAt === sentMatch);
      if (stale && !missedBySave) return;

      const echoesSent = inFlight.current && !!sent && combatFieldsMatch(sent, character);
      if (echoesSent) {
        if (character.updatedAt > updatedAtRef.current) updatedAtRef.current = character.updatedAt;
        if (!deferredCombatRef.current) remoteCombatRef.current = character;
        return;
      }

      if (!stale && character.updatedAt) updatedAtRef.current = character.updatedAt;
      remoteCombatRef.current = character;
      if (ownerRef.current) localCombatDirtyRef.current = false;
      if (inFlight.current && sent && !combatFieldsMatch(sent, character)) deferredCombatRef.current = character;
      if (pendingSaveRef.current) {
        pendingSaveRef.current = applyRemoteCombat(pendingSaveRef.current, character, ownerRef.current);
      }
      if (missedBySave && !inFlight.current && ownerRef.current && !dropSavesRef.current) {
        const base = pendingSaveRef.current ?? stateRef.current ?? sent;
        if (base) {
          pendingSaveRef.current = applyRemoteCombat(base, character, true);
          setSaveLabel("saving…");
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = setTimeout(() => {
            const latest = pendingSaveRef.current;
            if (latest) void doSave(latest);
          }, 0);
        }
      }
      const displayed = stateRef.current;
      const sameOnScreen =
        !!displayed &&
        combatFieldsMatch(displayed, character) &&
        (ownerRef.current || displayed.charName === character.name);
      if (sameOnScreen) return;
      setState((prev) => (prev ? applyRemoteCombat(prev, character, ownerRef.current) : prev));
    }
    source.addEventListener("character", onCharacter);
    return () => {
      source.removeEventListener("character", onCharacter);
      source.close();
    };
  }, [payload?.sessionId, charId]);

  function announceRoll(roll: AnnouncedRoll) {
    const current = payloadRef.current;
    if (!current) return;
    const body: { label: string; detail: string; total: number; characterId?: number } = {
      label: roll.label,
      detail: roll.detail,
      total: roll.total,
    };
    if (current.isOwner) body.characterId = current.id;
    setRollError("");
    void api(`/api/sessions/${current.sessionId}/rolls`, {
      method: "POST",
      body: JSON.stringify(body),
    }).catch((err: unknown) => {
      console.error("Could not share dice roll", {
        sessionId: current.sessionId,
        message: err instanceof Error ? err.message : String(err),
      });
      setRollError("The table missed this roll.");
      setSaveLabel("not shared");
    });
  }

  if (error) return <p className="text-center text-[var(--danger)] py-20">{error}</p>;
  if (!state || !payload) return <p className="text-center text-[var(--ink-dim)] py-20">Loading…</p>;

  const isOwner = payload.isOwner;
  const headerSummary = choiceSummary(readChoices(state.choices));
  const sheet = state;
  const slots = Array.isArray(sheet.slots) ? sheet.slots : normalizeSlots(sheet.slots);
  const live: DerivedCombat = deriveCombat(sheet);

  function spellTip(card: SpellCard): RulesTipContent | null {
    const spell = srdSpells?.get((card.name || "").trim().toLowerCase());
    if (!spell) return card.info ? { title: card.name || "Spell", facts: [], body: card.info } : null;
    const kind = spell.level === 0 ? `${spell.school} cantrip` : `${ordinal(spell.level)}-level ${spell.school}`;
    return { title: spell.name, facts: [kind, spell.castingTime, spell.range, spell.components, spell.duration], body: spell.description };
  }

  function spellPlaceholder(card: SpellCard): string {
    const spell = srdSpells?.get((card.name || "").trim().toLowerCase());
    return spell ? srdSpellLine(spell) : "Cast time · range · duration";
  }

  function spellAuto(card: SpellCard): boolean | null {
    if (!derivedSpellRoll(sheet, card, Number(sheet.vitals.prof) || 0, live.spellAbility, live.level)) return null;
    return card.override !== true;
  }

  function showPanel(next: SheetPanel) {
    setPage(next);
    const url = new URL(window.location.href);
    if (url.hash === `#${next}`) return;
    url.hash = next;
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    // Pass the existing history entry so Next.js does not treat a hash-only
    // push as a new navigation and drop ?id=, which unmounts the sheet.
    const current = window.history.state;
    if (current && typeof current === "object") {
      window.history.pushState(current, "", nextUrl);
    } else {
      window.history.pushState(null, "", nextUrl);
    }
  }

  function showMode(next: "chronicle" | "table") {
    setMode(next);
    showPanel(next === "table" ? "attacks" : "vitals");
  }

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
        <span
          className={`font-[family-name:var(--font-mono)] text-[0.68rem] ${rollError ? "text-[var(--danger)]" : "text-[var(--ink-dim)]"}`}
          role={rollError ? "status" : undefined}
        >
          {rollError || saveLabel}
        </span>
        <button
          type="button"
          className={`btn ${mode === "table" ? "btn-primary" : ""}`}
          onClick={() => showMode(mode === "table" ? "chronicle" : "table")}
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
                    showLoadedSheet(restored.data);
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

      <header className="text-center pt-10 pb-6 px-6 relative">
        <div className="overflow-hidden">
        <h1 className="display-name text-[clamp(2rem,5vw,2.75rem)]">
          <CaretEditable
            as="span"
            className="inline-block min-w-[200px] outline-none"
            editable={isOwner}
            ariaLabel="Character name"
            value={state.charName}
            onValue={(next) => patch((d) => { d.charName = next; })}
          />
        </h1>
        <CaretEditable
          as="div"
          className="mt-2 italic text-[var(--ink-dim)] text-[1.1rem] outline-none"
          editable={isOwner}
          ariaLabel="Character subtitle"
          html
          value={state.subtitle}
          onValue={(next) => patch((d) => { d.subtitle = next; })}
        />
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
        <div className="combat-strip-scroll">
        <div className="combat-strip">
          <Vital
            label="AC"
            disabled={!isOwner}
            value={state.vitals.ac}
            onChange={(n) => patch((d) => { d.vitals.ac = n; d.vitals.acOverride = true; })}
            auto={state.vitals.acOverride !== true}
            autoTitle={`Armor class from worn armor, shield, and Dexterity: ${live.ac}`}
            onAuto={isOwner ? (on) => patch((d) => { d.vitals.acOverride = !on; }) : undefined}
          />
          <div className="combat-cell">
            <div className="font-[family-name:var(--font-mono)] flex items-center justify-center text-[1.6rem]">
              <CaretInput className="w-10 text-center ghost-input" type="text" inputMode="numeric" disabled={!isOwner} aria-label="Current HP" value={state.vitals.hpCur} onValue={(raw) => patch((d) => { d.vitals.hpCur = Number(raw) || 0; })} />
              <span className="text-[var(--ink-dim)]">/</span>
              <CaretInput className="w-10 text-center ghost-input" type="text" inputMode="numeric" disabled={!isOwner} aria-label="Max HP" value={state.vitals.hpMax} onValue={(raw) => patch((d) => { d.vitals.hpMax = Number(raw) || 0; })} />
            </div>
            <div className="hp-fill" aria-hidden="true">
              <span style={{ width: `${Math.max(0, Math.min(100, state.vitals.hpMax > 0 ? (state.vitals.hpCur / state.vitals.hpMax) * 100 : 0))}%` }} />
            </div>
            <div className="font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]">HP</div>
            <label className="auto-toggle">
              Temp
              <CaretInput className="ml-1 w-8 text-center ghost-input font-[family-name:var(--font-mono)]" type="text" inputMode="numeric" disabled={!isOwner} aria-label="Temporary HP" value={state.vitals.tempHp ?? 0} onValue={(raw) => patch((d) => { d.vitals.tempHp = Math.max(0, Math.floor(Number(raw) || 0)); })} />
            </label>
          </div>
          <Vital label="Speed" disabled={!isOwner} value={state.vitals.speed} onChange={(n) => patch((d) => { d.vitals.speed = n; })} />
          <div className="combat-cell">
            <CaretInput
              className="font-[family-name:var(--font-mono)] text-center ghost-input w-14 text-[1.6rem]"
              disabled={!isOwner || initIsAuto(state.vitals)}
              aria-label="Initiative"
              value={initIsAuto(state.vitals) ? derivedInit(state.abilities) : state.vitals.init}
              onValue={(raw) => patch((d) => { d.vitals.init = raw; })}
            />
            <div className="font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]">Init</div>
            {isOwner ? (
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
          <Vital
            label="Prof"
            disabled={!isOwner}
            value={state.vitals.prof}
            onChange={(n) => patch((d) => { d.vitals.prof = n; d.vitals.profOverride = true; })}
            auto={live.proficiency != null ? state.vitals.profOverride !== true : undefined}
            autoTitle={live.proficiency != null ? `Proficiency from the class table at this level: +${live.proficiency}` : undefined}
            onAuto={isOwner && live.proficiency != null ? (on) => patch((d) => { d.vitals.profOverride = !on; }) : undefined}
          />
        </div>
        </div>
        {isOwner ? (
          <PlayRow
            live={live}
            onHp={(amount) => patch((d) => { applyHpChange(d.vitals, amount); })}
            onSpend={(name, delta) => patch((d) => { spendResource(d, name, delta); })}
            onShortRest={() => patch((d) => { takeShortRest(d); })}
            onLongRest={() => {
              if (!window.confirm("Take a Long Rest? Hit points, slots, and limited uses come back, and one level of Exhaustion is removed.")) return;
              patch((d) => { takeLongRest(d); });
            }}
          />
        ) : live.resources.length ? (
          <div className="play-row">
            {live.resources.map((counter) => (
              <span key={counter.name} className="counter">{counter.name} {counter.max - counter.used}/{counter.max}</span>
            ))}
          </div>
        ) : null}
        <ConditionPicker
          value={state.vitals.conditions || ""}
          disabled={!isOwner}
          onToggle={(name) => patch((d) => { d.vitals.conditions = toggleCondition(d.vitals.conditions, name); })}
          onExhaustion={(level) => patch((d) => { d.vitals.conditions = setExhaustionLevel(d.vitals.conditions, level); })}
          onRemoveOther={(token) => patch((d) => { d.vitals.conditions = removeOtherCondition(d.vitals.conditions, token); })}
        />
      </header>

      <main className="mx-auto max-w-[1120px] px-6 pb-24">
        <nav className="sheet-switches" aria-label="Sheet panels">
          {PANEL_LABELS.map(({ id, label }) => (
            <a
              key={id}
              href={`#${id}`}
              className={`btn ${page === id ? "btn-primary" : ""}`}
              aria-current={page === id ? "true" : undefined}
              onClick={(event) => {
                event.preventDefault();
                showPanel(id);
              }}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="book-stage">
        {page === "vitals" ? (
        <section id="vitals" className="book-page py-4">
          <Eyebrow>I. Vitals & Traits</Eyebrow>
          <h2 className="mb-6 font-[family-name:var(--font-cinzel)] text-[1.25rem] font-semibold text-[var(--ink)]">Body & Bearing</h2>
          <div className="vitals-board">
          <div className="ability-rail">
            {state.abilities.map((a, i) => {
              const m = mod(a.score);
              const saveVal = m + (a.save ? Number(state.vitals.prof) : 0);
              return (
                <div key={a.key} className="surface text-center flex flex-col p-3">
                  <div className="font-[family-name:var(--font-cinzel)] text-xs tracking-[0.1em] text-[var(--gold-dim)]">{a.key}</div>
                  <div className="font-[family-name:var(--font-mono)] text-[1.6rem] leading-none">{fmtMod(m)}</div>
                  <CaretInput
                    className="font-[family-name:var(--font-mono)] text-sm text-center text-[var(--ink-dim)] ghost-input w-full"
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
                  <div className="mt-auto flex flex-col gap-1 pt-2">
                    <button type="button" className="btn btn-compact w-full" onClick={() => dice.current?.rollD20(m, a.key)}>
                      Roll
                    </button>
                    {isOwner ? (
                      <button
                        type="button"
                        className={`btn btn-compact w-full ${a.save ? "btn-primary" : ""}`}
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
          <div className="vitals-main">
              <h3 className="text-[var(--ink)] mb-2">Skills</h3>
              <div className="skill-columns">
              {state.skills.map((sk, i) => {
                const auto = skillIsAuto(sk);
                const shown = shownSkillModifier(state.abilities, state.vitals.prof, sk);
                return (
                <div key={i} className="skill-row">
                  <div className="skill-name">
                  <AutocompleteInput
                    value={sk.name}
                    options={SKILL_LIST}
                    className="ghost-input w-full"
                    ariaLabel={sk.name ? `${sk.name} skill` : "Skill name"}
                    onChange={(v) => patch((d) => { d.skills[i].name = v; })}
                  />
                  </div>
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
              </div>
              {isOwner ? (
                <button type="button" className="btn w-full mt-2 border-dashed" onClick={() => patch((d) => { d.skills.push({ name: "New Skill", val: "+0", proficient: false, override: false }); })}>
                  + Add skill
                </button>
              ) : null}
              <h3 className="text-[var(--ink)] mt-8 mb-2">Languages</h3>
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
          <h3 className="text-[var(--ink)] mt-8 mb-3">Traits & Features</h3>
          {state.traits.map((t, i) => (
            <div key={i} className="mb-4 pl-4 border-l-2 border-[var(--veil)] relative">
              {isOwner ? (
                <button type="button" className="absolute top-0 right-0 text-[var(--hairline)]" onClick={() => patch((d) => { d.traits.splice(i, 1); })}>
                  ×
                </button>
              ) : null}
              <CaretEditable
                as="div"
                className="text-[var(--ink)] outline-none"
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
          </div>
          </div>
        </section>
        ) : null}

        {page === "attacks" ? (
        <section id="attacks" className="book-page py-4">
          <h2 className="mb-2 font-[family-name:var(--font-cinzel)] text-[1.25rem] font-semibold text-[var(--ink)]">Attacks</h2>
          <p className="mb-6 text-sm text-[var(--ink-dim)]">Equipped weapons appear here and follow your scores and proficiency. Untick Auto on a row to type your own numbers.</p>
          {(state.attacks || []).map((attack, index) => ({ attack, index })).map(({ attack, index }) => (
            <AttackRow
              key={index}
              attack={{
                name: attack?.name || "",
                bonus: attack?.bonus || "",
                damage: attack?.damage || "",
                range: attack?.range || "",
              }}
              auto={srdEquipment(attack?.name || "")?.kind === "weapon" ? attack?.override !== true : null}
              tip={weaponTip(attack?.name || "")}
              isOwner={isOwner}
              onChange={(next) => patch((d) => {
                d.attacks = d.attacks || [];
                const previous = d.attacks[index];
                const typedNumbers = previous && (next.bonus !== previous.bonus || next.damage !== previous.damage);
                const renamed = previous && next.name !== previous.name;
                d.attacks[index] = {
                  ...previous,
                  ...next,
                  ...(typedNumbers ? { override: true } : {}),
                  ...(renamed ? { fromGear: false } : {}),
                };
              })}
              onAuto={(on) => patch((d) => {
                const row = d.attacks?.[index];
                if (row) row.override = !on;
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
        ) : null}

        {page === "spells" ? (
        <section id="spells" className="book-page py-4">
          <h2 className="mb-2 font-[family-name:var(--font-cinzel)] text-[1.25rem] font-semibold text-[var(--ink)]">Spells & Slots</h2>
          {live.spellAbility ? (
            <p className="mb-4 flex flex-wrap gap-x-5 gap-y-1 font-[family-name:var(--font-mono)] text-sm text-[var(--ink-dim)]">
              <span>Spellcasting {ABILITY_LABEL[live.spellAbility]}</span>
              <span>Spell attack <b>{live.spellAttack}</b></span>
              <span>Save DC <b>{live.spellSaveDc}</b></span>
              {live.spellAttack ? (
                <button type="button" className="btn btn-compact" onClick={() => dice.current?.rollD20(parseModifier(live.spellAttack || "+0"), "Spell attack")}>
                  Roll spell attack
                </button>
              ) : null}
            </p>
          ) : null}
          {live.slotTotals && isOwner ? (
            <label className="mb-3 block text-[0.7rem] text-[var(--ink-dim)]">
              <input
                type="checkbox"
                className="mr-1"
                checked={state.vitals.slotsOverride !== true}
                onChange={(e) => patch((d) => { d.vitals.slotsOverride = !e.target.checked; })}
              />
              Slot totals follow the class table for level {live.level}
            </label>
          ) : null}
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
                  <button type="button" className="btn text-[0.6rem] py-0.5" onClick={() => patch((d) => { const t = (d.slots as typeof slots)[tierIdx]; d.vitals.slotsOverride = true; if (t.total > 0) { t.total--; t.used = Math.min(t.used, t.total); } })}>
                    −slot
                  </button>
                  <button type="button" className="btn text-[0.6rem] py-0.5" onClick={() => patch((d) => { d.vitals.slotsOverride = true; (d.slots as typeof slots)[tierIdx].total++; })}>
                    +slot
                  </button>
                  {slots.length > 1 ? (
                    <button type="button" className="btn text-[0.6rem] py-0.5" onClick={() => patch((d) => { d.vitals.slotsOverride = true; (d.slots as typeof slots).splice(tierIdx, 1); })}>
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
                  d.vitals.slotsOverride = true;
                  const current = d.slots as typeof slots;
                  const nextLevel = current.length ? Math.max(...current.map((t) => t.level)) + 1 : 1;
                  current.push({ level: nextLevel, total: 0, used: 0 });
                })
              }
            >
              + Add spell level tier
            </button>
          ) : null}
          <h3 className="text-[var(--ink)] mt-6 mb-3">Cantrips</h3>
          <SpellGrid
            items={state.cantrips}
            isOwner={isOwner}
            tipFor={spellTip}
            placeholderFor={spellPlaceholder}
            autoFor={spellAuto}
            onAuto={(i, on) => patch((d) => { const card = d.cantrips[i]; if (card) card.override = !on; })}
            onChange={(i, field, value) => patch((d) => { editSpellCard(d.cantrips[i], field, value); })}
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
          <h3 className="text-[var(--ink)] mt-8 mb-3">Prepared / Known Spells</h3>
          <SpellGrid
            items={state.prepared}
            isOwner={isOwner}
            tipFor={spellTip}
            placeholderFor={spellPlaceholder}
            autoFor={spellAuto}
            onAuto={(i, on) => patch((d) => { const card = d.prepared[i]; if (card) card.override = !on; })}
            onChange={(i, field, value) => patch((d) => { editSpellCard(d.prepared[i], field, value); })}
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
        </section>
        ) : null}

        {page === "gear" ? (
        <section id="gear" className="book-page py-4">
          <h2 className="font-[family-name:var(--font-cinzel)] text-[1.25rem] font-semibold text-[var(--ink)] mb-6">What I Carry</h2>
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
          <div className="mt-4 inline-flex items-center gap-2 rounded border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1 font-[family-name:var(--font-mono)]">
            GP
            <CaretInput className="w-16 text-right ghost-input" type="text" inputMode="numeric" disabled={!isOwner} aria-label="Gold" value={state.vitals.gold} onValue={(raw) => patch((d) => { d.vitals.gold = Number(raw) || 0; })} />
          </div>
        </section>
        ) : null}

        {page === "story" ? (
        <section id="story" className="book-page py-4">
          <h2 className="font-[family-name:var(--font-cinzel)] text-[1.25rem] font-semibold text-[var(--ink)] mb-6">Notes from the Journal</h2>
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
            className="text-[1.05rem] outline-none"
            editable={isOwner}
            ariaLabel="Backstory"
            html
            value={state.backstoryHTML}
            onValue={(next) => patch((d) => { d.backstoryHTML = next; })}
          />
        </section>
        ) : null}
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
  auto,
  autoTitle,
  onAuto,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  disabled: boolean;
  /** Undefined when the value has no formula. */
  auto?: boolean;
  autoTitle?: string;
  onAuto?: (on: boolean) => void;
}) {
  return (
    <div className="combat-cell" title={auto ? autoTitle : undefined}>
      <CaretInput
        className="font-[family-name:var(--font-mono)] text-center ghost-input w-14 text-[1.6rem]"
        type="text"
        inputMode="numeric"
        disabled={disabled || auto === true}
        aria-label={label}
        value={value}
        onValue={(raw) => onChange(Number(raw) || 0)}
      />
      <div className="font-[family-name:var(--font-cinzel)] text-[0.65rem] tracking-[0.12em] uppercase text-[var(--gold-dim)]">{label}</div>
      {auto !== undefined && onAuto ? (
        <label className="auto-toggle" title={autoTitle}>
          <input type="checkbox" className="mr-1" checked={auto} onChange={(e) => onAuto(e.target.checked)} />
          Auto
        </label>
      ) : null}
    </div>
  );
}

function PlayRow({
  live,
  onHp,
  onSpend,
  onShortRest,
  onLongRest,
}: {
  live: DerivedCombat;
  onHp: (amount: number) => void;
  onSpend: (name: string, delta: number) => void;
  onShortRest: () => void;
  onLongRest: () => void;
}) {
  const [amount, setAmount] = useState("");
  const value = Math.max(0, Math.floor(Number(amount) || 0));
  function apply(sign: 1 | -1) {
    if (value <= 0) return;
    onHp(sign * value);
    setAmount("");
  }
  return (
    <div className="play-row">
      <span className="inline-flex items-center gap-1">
        <input
          className="w-12 text-center ghost-input border-b border-dotted border-[var(--hairline)] font-[family-name:var(--font-mono)]"
          type="text"
          inputMode="numeric"
          aria-label="Hit points to apply"
          placeholder="HP"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") apply(-1);
          }}
        />
        <button type="button" className="btn btn-compact" disabled={value <= 0} onClick={() => apply(-1)} title="Temporary hit points are spent first">
          Damage
        </button>
        <button type="button" className="btn btn-compact" disabled={value <= 0} onClick={() => apply(1)} title="Healing stops at your maximum">
          Heal
        </button>
      </span>
      {live.resources.map((counter) => (
        <span key={counter.name} className="counter">
          {counter.name}
          {Array.from({ length: counter.max }).map((_, i) => {
            const spent = i < counter.used;
            return (
              <button
                key={i}
                type="button"
                className={`w-3 h-3 rounded-full border-[1.5px] border-[var(--gold)] ${spent ? "bg-transparent" : "bg-[var(--gold)]"}`}
                aria-label={`${counter.name} ${i + 1} ${spent ? "spent" : "available"}`}
                onClick={() => onSpend(counter.name, spent ? -1 : 1)}
              />
            );
          })}
        </span>
      ))}
      <button type="button" className="btn btn-compact" onClick={onShortRest} title="Pact slots, Focus Points, and one use of Rage, Channel Divinity, Wild Shape, or Second Wind">
        Short rest
      </button>
      <button type="button" className="btn btn-compact" onClick={onLongRest}>
        Long rest
      </button>
    </div>
  );
}

function weaponTip(name: string): RulesTipContent | null {
  const entry = srdEquipment(name);
  if (!entry || entry.kind !== "weapon") return null;
  const facts = [`${entry.category} ${entry.range.toLowerCase()} weapon`, entry.damage, entry.properties, entry.mastery ? `Mastery: ${entry.mastery}` : ""].filter(Boolean);
  return { title: entry.name, facts, body: entry.description || "" };
}

function AttackRow({
  attack,
  auto,
  tip,
  isOwner,
  onChange,
  onAuto,
  onRemove,
  onHit,
  onDmg,
}: {
  attack: Attack;
  /** Null when the row is not an SRD weapon, so there is no formula to follow. */
  auto: boolean | null;
  tip: RulesTipContent | null;
  isOwner: boolean;
  onChange: (a: Attack) => void;
  onAuto: (on: boolean) => void;
  onRemove: () => void;
  onHit: () => void;
  onDmg: () => void;
}) {
  const locked = !isOwner || auto === true;
  return (
    <div className="surface p-4 mb-3 relative">
      {isOwner ? (
        <button type="button" className="absolute top-1 right-2" onClick={onRemove}>
          ×
        </button>
      ) : null}
      <div className="flex items-center gap-2 w-[calc(100%-1.5rem)]">
        <AutocompleteInput
          value={attack.name}
          options={WEAPON_LIST}
          className="ghost-input border-b border-dotted border-[var(--hairline)] w-full"
          onChange={(v) => onChange({ ...attack, name: v })}
        />
        <RulesTip content={tip} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <CaretInput className="w-12 text-center font-[family-name:var(--font-mono)] ghost-input" disabled={locked} value={attack.bonus} onValue={(raw) => onChange({ ...attack, bonus: raw })} title="To-hit bonus" aria-label="Attack bonus" />
        <CaretInput className="w-20 text-center font-[family-name:var(--font-mono)] ghost-input" disabled={locked} value={attack.damage} onValue={(raw) => onChange({ ...attack, damage: raw })} title="Damage dice" aria-label="Attack damage" />
        {auto != null && isOwner ? (
          <label className="text-[0.62rem] text-[var(--ink-dim)] whitespace-nowrap" title="To-hit and damage follow your ability scores and proficiency">
            <input type="checkbox" className="mr-1" checked={auto} onChange={(e) => onAuto(e.target.checked)} />
            Auto
          </label>
        ) : null}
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

/** Beam count lives in the card notes ("1 beam", "2 beams"), the same prefix the rules engine writes. */
function beamsNotedOn(card: SpellCard | undefined): number | null {
  const match = /^(\d+) beams?\b/i.exec((card?.info || "").trim());
  if (!match) return null;
  const count = Number(match[1]);
  return count > 0 ? count : null;
}

function spellDamageTitle(card: SpellCard | undefined): string {
  if ((card?.level || 0) !== 0) return "Damage dice";
  if (!/^eldritch blast$/i.test((card?.name || "").trim())) {
    return "Damage dice. Cantrips add a die at levels 5, 11, and 17.";
  }
  const beams = beamsNotedOn(card);
  if (beams === 1) return "Damage dice. 1 separate beam that deals 1d10.";
  if (beams != null) return `Damage dice. ${beams} separate beams that each deal 1d10.`;
  return "Damage dice. Separate beams that each deal 1d10.";
}

/** Typing a to-hit or damage on a card turns its formula off, so the next edit does not overwrite it. */
function editSpellCard(card: SpellCard | undefined, field: keyof SpellCard, value: string) {
  if (!card) return;
  if (field === "level") card.level = Math.max(0, Math.floor(Number(value) || 0));
  else if (field === "name" || field === "tag" || field === "info") card[field] = value;
  else if (field === "bonus" || field === "damage") {
    card[field] = value;
    card.override = true;
  }
}

function SpellGrid({
  items,
  isOwner,
  tipFor,
  placeholderFor,
  autoFor,
  onAuto,
  onChange,
  onRemove,
  onHit,
  onDmg,
  onCast,
  onRestoreFree,
}: {
  items: SpellCard[];
  isOwner: boolean;
  tipFor: (card: SpellCard) => RulesTipContent | null;
  placeholderFor: (card: SpellCard) => string;
  /** Null when the spell has no known roll to follow. */
  autoFor: (card: SpellCard) => boolean | null;
  onAuto: (i: number, on: boolean) => void;
  onChange: (i: number, field: keyof SpellCard, value: string) => void;
  onRemove: (i: number) => void;
  onHit: (i: number) => void;
  onDmg: (i: number) => void;
  onCast?: (i: number) => void;
  onRestoreFree?: (i: number) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3 mb-3">
      {(Array.isArray(items) ? items : []).map((s, i) => {
        const auto = autoFor(s);
        const locked = !isOwner || auto === true;
        return (
        <div key={i} className="surface p-3 relative">
          {isOwner ? (
            <button type="button" className="absolute top-1 right-2" onClick={() => onRemove(i)}>
              ×
            </button>
          ) : null}
          <div className="flex items-center gap-2 w-[calc(100%-1.5rem)]">
            <CaretInput
              className="font-[family-name:var(--font-cinzel)] ghost-input w-full"
              disabled={!isOwner}
              aria-label="Spell name"
              value={s?.name ?? ""}
              onValue={(raw) => onChange(i, "name", raw)}
            />
            <RulesTip content={tipFor(s)} />
          </div>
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
            placeholder={placeholderFor(s)}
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
              disabled={locked}
              aria-label="Spell to-hit"
              title="To-hit bonus"
              value={s?.bonus ?? ""}
              onValue={(raw) => onChange(i, "bonus", raw)}
            />
            <CaretInput
              className="w-16 text-center font-[family-name:var(--font-mono)] ghost-input"
              disabled={locked}
              aria-label="Spell damage"
              title={spellDamageTitle(s)}
              value={s?.damage ?? ""}
              onValue={(raw) => onChange(i, "damage", raw)}
            />
            {auto != null && isOwner ? (
              <label className="text-[0.62rem] text-[var(--ink-dim)] whitespace-nowrap" title="To-hit and damage follow your spellcasting ability, proficiency, and level">
                <input type="checkbox" className="mr-1" checked={auto} onChange={(e) => onAuto(i, e.target.checked)} />
                Auto
              </label>
            ) : null}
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
        );
      })}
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

