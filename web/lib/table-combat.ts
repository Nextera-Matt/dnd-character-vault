import type { CombatEdit } from "./combat";
import type { NpcRecord } from "./monsters";
import { parseModifier, resolveCast } from "./sheet";
import type { HpState, TokenRecord } from "./table-types";
import type { SessionCharacter, SessionRoll, SlotTier, SpellCard } from "./types";

export type TokenHealth = {
  /** 0..1 for the bar, or null when there is nothing to show. */
  fraction: number | null;
  /** Numbers for whoever may see them, otherwise a word. */
  label: string;
  conditions: string[];
};

const STATE_FRACTION: Record<HpState, number> = { unhurt: 1, hurt: 0.75, bloodied: 0.4, down: 0 };

export function splitConditions(text: string | undefined): string[] {
  return (text || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

// A linked token reads its sheet, so HP and conditions follow every save.
// An NPC token shows numbers to GMs and a coarse state to players.
export function tokenHealth(token: TokenRecord, party: SessionCharacter[]): TokenHealth {
  const character = token.characterId == null ? null : party.find((item) => item.id === token.characterId);
  if (character) {
    const fraction = character.hpMax > 0 ? Math.max(0, Math.min(1, character.hpCur / character.hpMax)) : null;
    return { fraction, label: `${character.hpCur}/${character.hpMax}`, conditions: splitConditions(character.conditions) };
  }
  const conditions = splitConditions(token.conditions);
  if (token.hpCur !== null && token.hpMax !== null && token.hpMax > 0) {
    return { fraction: Math.max(0, Math.min(1, token.hpCur / token.hpMax)), label: `${token.hpCur}/${token.hpMax}`, conditions };
  }
  if (token.hpState) return { fraction: STATE_FRACTION[token.hpState], label: token.hpState, conditions };
  return { fraction: null, label: "", conditions };
}

// Button text under a damage roll, or null when this viewer cannot apply it.
// A GM can apply any damage roll that has HP to land on. The player who rolled
// can apply it to an NPC. Pending or already-applied rolls read "Applied".
export function damageApplyLabel(
  roll: Pick<SessionRoll, "kind" | "total" | "userId" | "applied">,
  target: Pick<TokenRecord, "name" | "characterId" | "hpMax">,
  viewer: { isGm: boolean; meId: number | null },
  pending = false,
): string | null {
  const npc = target.characterId == null;
  const allowed = viewer.isGm
    ? target.characterId != null || target.hpMax !== null
    : npc && viewer.meId != null && roll.userId === viewer.meId;
  if (roll.kind !== "damage" || !(roll.total > 0) || !allowed) return null;
  return pending || roll.applied ? "Applied" : `Apply ${roll.total} to ${target.name}`;
}

/** Token vision from a sheet's darkvision in feet. Grid cells are 5 ft. */
export function visionFromDarkvision(feet: number): Pick<TokenRecord, "vision" | "visionRadius"> {
  if (feet > 0) return { vision: "darkvision", visionRadius: Math.round(feet / 5) };
  return { vision: "normal", visionRadius: 12 };
}

/** The dice part of a stored damage line: "1d8+3 slashing" rolls 1d8+3. Null when there are no dice. */
export function damageFormula(text: string | undefined): string | null {
  const match = (text || "").replace(/\s+/g, "").match(/^\d*d\d+(?:[+-](?:\d*d\d+|\d+))*/i);
  return match ? match[0] : null;
}

/** Initiative modifier from the sheet's stored text, such as "+2". */
export function initiativeModifier(text: string | undefined): number {
  return parseModifier(text || "0");
}

export type TokenCast =
  | { ok: true; edit: CombatEdit | null; note: string }
  | { ok: false; error: string };

// Same rule as casting from the sheet: a cantrip spends nothing, a free use goes
// before a slot, otherwise the lowest legal slot. The edit goes to the combat endpoint.
export function castFromToken(card: SpellCard, slots: SlotTier[]): TokenCast {
  const result = resolveCast(card, slots);
  if (result.level <= 0) return { ok: true, edit: null, note: "" };
  const spentFreeUse = result.marked == null && result.freeUsed > Math.max(0, Math.floor(Number(card.freeUsed) || 0));
  if (spentFreeUse) return { ok: true, edit: { spellFreeUsed: { [card.name]: result.freeUsed } }, note: "free use" };
  if (result.marked == null) return { ok: false, error: `No slot left for ${card.name || "that spell"}.` };
  const tier = result.slots.find((item) => item.level === result.marked);
  return {
    ok: true,
    edit: { slotsUsed: { [String(result.marked)]: tier ? tier.used : 0 } },
    note: `level ${result.marked} slot`,
  };
}

/** AC a viewer may know: a party member's for anyone, an NPC's only when the GM passes stat blocks. */
export function armorClass(token: TokenRecord, party: SessionCharacter[], npcs: NpcRecord[]): number | null {
  if (token.characterId != null) {
    const character = party.find((item) => item.id === token.characterId);
    if (character) return character.ac;
  }
  if (token.npcId != null) {
    const npc = npcs.find((item) => item.id === token.npcId);
    if (npc?.block) return npc.block.ac;
  }
  return null;
}
