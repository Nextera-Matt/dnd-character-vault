import { ApiError, api } from "./api";
import type { CharacterData, CharacterPayload, SessionCharacter } from "./types";

/** Fields the owner or any GM may change mid-fight. hpChange is signed: negative is damage. */
export type CombatEdit = {
  hpChange?: number;
  hpCur?: number;
  tempHp?: number;
  conditions?: string;
  slotsUsed?: Record<string, number>;
  usesUsed?: Record<string, number>;
  /** Free uses spent per prepared spell name, such as Shield once per long rest. */
  spellFreeUsed?: Record<string, number>;
};

export type CombatResult = {
  updatedAt: string;
  ac: number;
  hpCur: number;
  hpMax: number;
  tempHp: number;
  conditions: string;
  slots?: SessionCharacter["slots"];
  resourcesUsed?: Record<string, number>;
  spellFreeUsed?: Record<string, number>;
};

type CombatTarget = Pick<SessionCharacter, "id" | "updatedAt"> &
  Partial<Pick<SessionCharacter, "slots" | "resourcesUsed" | "spellFreeUsed">>;

function tierUsed(slots: CharacterData["slots"] | SessionCharacter["slots"] | undefined, level: string): number {
  if (!slots) return 0;
  if (Array.isArray(slots)) {
    const tier = slots.find((item) => String(item.level) === level);
    return tier ? tier.used : 0;
  }
  return level === "1" ? slots.used || 0 : 0;
}

function tierTotal(slots: CharacterData["slots"] | undefined, level: string): number {
  if (!slots) return 0;
  if (Array.isArray(slots)) {
    const tier = slots.find((item) => String(item.level) === level);
    return tier ? tier.total : 0;
  }
  return level === "1" ? slots.total || 0 : 0;
}

function conflictSheet(err: unknown): { updatedAt: string; data: CharacterData | null } | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const body = err.body as { updatedAt?: unknown; data?: CharacterData } | null;
  if (!body || typeof body.updatedAt !== "string") return null;
  const data = body.data && typeof body.data === "object" ? body.data : null;
  return { updatedAt: body.updatedAt, data };
}

// Slot, feature, and free-use counts are absolute. On a version conflict, add
// only the difference from the sheet this edit was built from.
function rebaseCombatEdit(edit: CombatEdit, baseline: CombatTarget, fresh: CharacterData): CombatEdit {
  const next: CombatEdit = {};
  if (edit.hpChange !== undefined) next.hpChange = edit.hpChange;
  if (edit.hpCur !== undefined) next.hpCur = edit.hpCur;
  if (edit.tempHp !== undefined) next.tempHp = edit.tempHp;
  if (edit.conditions !== undefined) next.conditions = edit.conditions;
  if (edit.slotsUsed) {
    const slotsUsed: Record<string, number> = {};
    for (const [level, wanted] of Object.entries(edit.slotsUsed)) {
      const delta = wanted - tierUsed(baseline.slots, level);
      const total = tierTotal(fresh.slots, level);
      const current = tierUsed(fresh.slots, level);
      slotsUsed[level] = Math.max(0, Math.min(total, current + delta));
    }
    next.slotsUsed = slotsUsed;
  }
  if (edit.usesUsed) {
    const usesUsed: Record<string, number> = {};
    const base = baseline.resourcesUsed || {};
    const current = fresh.vitals.resourcesUsed || {};
    for (const [name, wanted] of Object.entries(edit.usesUsed)) {
      const delta = wanted - (base[name] || 0);
      usesUsed[name] = Math.max(0, Math.min(99, (current[name] || 0) + delta));
    }
    next.usesUsed = usesUsed;
  }
  if (edit.spellFreeUsed) {
    const spellFreeUsed: Record<string, number> = {};
    const base = baseline.spellFreeUsed || {};
    for (const [name, wanted] of Object.entries(edit.spellFreeUsed)) {
      const card = (fresh.prepared || []).find((spell) => spell.name === name);
      if (!card) continue;
      const delta = wanted - (base[name] || 0);
      const cap = Math.max(0, Math.floor(Number(card.free) || 0));
      const current = Math.max(0, Math.floor(Number(card.freeUsed) || 0));
      spellFreeUsed[name] = Math.max(0, Math.min(cap, current + delta));
    }
    if (Object.keys(spellFreeUsed).length > 0) next.spellFreeUsed = spellFreeUsed;
  }
  return next;
}

function hasCombatField(edit: CombatEdit): boolean {
  return (
    edit.hpChange !== undefined ||
    edit.hpCur !== undefined ||
    edit.tempHp !== undefined ||
    edit.conditions !== undefined ||
    edit.slotsUsed !== undefined ||
    edit.usesUsed !== undefined ||
    edit.spellFreeUsed !== undefined
  );
}

// hpChange is relative, so a retry can send it again. Spent slots and uses are
// absolute counts from the sheet the caller had; a conflict re-reads the
// character and applies that difference to the current sheet.
export async function sendCombatEdit(
  sessionId: string | number,
  character: CombatTarget,
  edit: CombatEdit,
): Promise<CombatResult> {
  const send = (updatedAt: string, body: CombatEdit): Promise<CombatResult> =>
    api<CombatResult>(`/api/sessions/${sessionId}/characters/${character.id}/combat`, {
      method: "PATCH",
      headers: { "If-Match": updatedAt },
      body: JSON.stringify(body),
    });
  try {
    return await send(character.updatedAt, edit);
  } catch (err) {
    const conflict = conflictSheet(err);
    if (!conflict) throw err;
    const fresh = conflict.data
      ? { updatedAt: conflict.updatedAt, data: conflict.data }
      : await api<CharacterPayload>(`/api/characters/${character.id}`);
    const next = rebaseCombatEdit(edit, character, fresh.data);
    if (!hasCombatField(next)) throw err;
    return send(fresh.updatedAt, next);
  }
}
