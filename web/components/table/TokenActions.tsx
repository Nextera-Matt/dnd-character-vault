"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { sendCombatEdit } from "@/lib/combat";
import { rollFormula } from "@/lib/dice";
import { rollableEntries, type NpcRecord } from "@/lib/monsters";
import { fmtMod, normalizeSlots, parseModifier } from "@/lib/sheet";
import { armorClass, castFromToken, damageFormula } from "@/lib/table-combat";
import type { TokenRecord } from "@/lib/table-types";
import type { CharacterData, CharacterPayload, RollKind, SessionCharacter, SpellCard } from "@/lib/types";
import { StatBlockView } from "./StatBlockView";

type Props = {
  sessionId: string;
  token: TokenRecord;
  tokens: TokenRecord[];
  party: SessionCharacter[];
  npcs: NpcRecord[];
  isGm: boolean;
  onError: (message: string) => void;
};

type ActionOption = {
  key: string;
  name: string;
  /** Null when the option makes no attack roll (a save spell). */
  toHit: number | null;
  damage: string | null;
  /** Set for a leveled spell, so casting spends a slot or free use. */
  spell?: SpellCard;
};

function sheetOptions(sheet: CharacterData): ActionOption[] {
  const attacks: ActionOption[] = (sheet.attacks || []).map((attack, index) => ({
    key: `attack-${index}`,
    name: attack.name,
    toHit: attack.bonus.trim() ? parseModifier(attack.bonus) : null,
    damage: damageFormula(attack.damage),
  }));
  const spells: ActionOption[] = [...(sheet.cantrips || []), ...(sheet.prepared || [])]
    .filter((card) => card.name)
    .map((card, index) => ({
      key: `spell-${index}`,
      name: card.name,
      toHit: card.bonus && card.bonus.trim() ? parseModifier(card.bonus) : null,
      damage: damageFormula(card.damage),
      spell: (card.level || 0) > 0 ? card : undefined,
    }))
    .filter((option) => option.toHit !== null || option.damage || option.spell);
  return [...attacks, ...spells];
}

// Attacks and spells for the selected token: the owner's sheet, or a GM's NPC stat block.
export function TokenActions({ sessionId, token, tokens, party, npcs, isGm, onError }: Props) {
  const linked = token.characterId == null ? null : party.find((item) => item.id === token.characterId) || null;
  const npc = isGm && token.npcId != null ? npcs.find((item) => item.id === token.npcId) || null : null;
  const [sheet, setSheet] = useState<CharacterData | null>(null);
  const [targetId, setTargetId] = useState<number | null>(null);
  const [amount, setAmount] = useState("1");
  const [busy, setBusy] = useState(false);
  const ownsSheet = !!linked && linked.isOwner;

  // Reload when the sheet is saved anywhere, so attacks and slots stay current.
  useEffect(() => {
    if (!ownsSheet || token.characterId == null) {
      setSheet(null);
      return;
    }
    let cancelled = false;
    api<CharacterPayload>(`/api/characters/${token.characterId}`)
      .then((payload) => {
        if (!cancelled) setSheet(payload.data);
      })
      .catch((err: unknown) => {
        console.error("Could not load the sheet for token actions", { characterId: token.characterId, err });
        if (!cancelled) onError(err instanceof ApiError ? err.message : "Could not load that sheet.");
      });
    return () => {
      cancelled = true;
    };
  }, [ownsSheet, token.characterId, linked?.updatedAt, onError]);

  useEffect(() => {
    setTargetId(null);
  }, [token.id]);

  const target = targetId == null ? null : tokens.find((item) => item.id === targetId) || null;
  const targetAc = target ? armorClass(target, party, isGm ? npcs : []) : null;

  const options: ActionOption[] = sheet
    ? sheetOptions(sheet)
    : npc?.block
      ? rollableEntries(npc.block).map((entry, index) => ({
          key: `npc-${index}`,
          name: entry.name,
          toHit: entry.toHit ?? null,
          damage: entry.damage ?? null,
        }))
      : [];

  async function run(label: string, action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      onError("");
    } catch (err) {
      console.error(`Token action: ${label} failed`, err);
      onError(err instanceof ApiError || err instanceof Error ? err.message : `Could not ${label}.`);
    } finally {
      setBusy(false);
    }
  }

  function postRoll(kind: RollKind, label: string, formula: string) {
    const rolled = rollFormula(formula);
    return api(`/api/sessions/${sessionId}/rolls`, {
      method: "POST",
      body: JSON.stringify({
        label: target ? `${label} → ${target.name}` : label,
        detail: rolled.detail,
        total: rolled.total,
        kind,
        targetTokenId: target?.id ?? null,
        characterId: ownsSheet ? token.characterId : null,
      }),
    });
  }

  const cast = (card: SpellCard) =>
    run("cast that spell", async () => {
      if (!sheet || !linked) return;
      const result = castFromToken(card, normalizeSlots(sheet.slots));
      if (!result.ok) throw new Error(result.error);
      if (result.edit) {
        const spellFreeUsed: Record<string, number> = {};
        for (const spell of sheet.prepared || []) {
          if (spell.name && (spell.free || 0) > 0) spellFreeUsed[spell.name] = spell.freeUsed || 0;
        }
        await sendCombatEdit(
          sessionId,
          {
            id: linked.id,
            updatedAt: linked.updatedAt,
            slots: sheet.slots,
            resourcesUsed: sheet.vitals.resourcesUsed,
            spellFreeUsed,
          },
          result.edit,
        );
      }
    });

  const changeNpcHp = (sign: 1 | -1) =>
    run("change HP", async () => {
      const value = Math.trunc(Number(amount));
      const size = Number.isFinite(value) && value > 0 ? Math.min(value, 9999) : 1;
      await api(`/api/sessions/${sessionId}/tokens/${token.id}`, {
        method: "PATCH",
        body: JSON.stringify({ hpChange: sign * size }),
      });
    });

  const setConditions = (conditions: string) =>
    run("set conditions", () =>
      api(`/api/sessions/${sessionId}/tokens/${token.id}`, { method: "PATCH", body: JSON.stringify({ conditions }) }),
    );

  const others = tokens.filter((item) => item.id !== token.id);

  return (
    <div className="mt-2 flex flex-col gap-2">
      {isGm && token.hpMax !== null && !linked ? (
        <div>
          <div className="flex items-center gap-2">
            <span className="flex-1">
              HP {token.hpCur}/{token.hpMax}
            </span>
            <input
              type="number"
              min={1}
              max={9999}
              className="field-input w-14 text-center"
              aria-label="HP amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
            <button type="button" className="btn" disabled={busy} aria-label={`Damage ${token.name}`} onClick={() => void changeNpcHp(-1)}>
              −
            </button>
            <button type="button" className="btn" disabled={busy} aria-label={`Heal ${token.name}`} onClick={() => void changeNpcHp(1)}>
              +
            </button>
          </div>
          <input
            className="field-input mt-1 w-full"
            placeholder="Conditions, comma separated"
            defaultValue={token.conditions}
            key={`${token.id}-${token.conditions}`}
            onBlur={(event) => {
              if (event.target.value !== token.conditions) void setConditions(event.target.value);
            }}
          />
        </div>
      ) : null}
      {options.length > 0 ? (
        <>
          <label className="block">
            Target
            <select
              className="theme-switch mt-1 w-full"
              value={targetId ?? ""}
              onChange={(event) => setTargetId(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">No target</option>
              {others.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {target && targetAc !== null ? <p className="text-[var(--ink-dim)]">{target.name}: AC {targetAc}</p> : null}
          <ul className="flex flex-col gap-1">
            {options.map((option) => {
              const spell = option.spell;
              return (
                <li key={option.key} className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate">{option.name}</span>
                  {spell ? (
                    <button type="button" className="btn" disabled={busy} onClick={() => void cast(spell)}>
                      Cast
                    </button>
                  ) : null}
                  {option.toHit !== null ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void run("roll to hit", () => postRoll("attack", `${option.name} to hit`, `1d20${fmtMod(option.toHit ?? 0)}`))}
                    >
                      Hit {fmtMod(option.toHit)}
                    </button>
                  ) : null}
                  {option.damage ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void run("roll damage", () => postRoll("damage", `${option.name} damage`, option.damage ?? ""))}
                    >
                      {option.damage}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      {npc?.block ? (
        <details>
          <summary className="cursor-pointer">Stat block</summary>
          <StatBlockView block={npc.block} />
        </details>
      ) : null}
    </div>
  );
}
