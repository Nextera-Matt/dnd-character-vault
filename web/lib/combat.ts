import { ApiError, api } from "./api";
import type { SessionCharacter } from "./types";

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

function staleUpdatedAt(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const body = err.body as { updatedAt?: unknown } | null;
  return body && typeof body.updatedAt === "string" ? body.updatedAt : null;
}

// A combat edit is relative (damage, heal) or a small field set, so replaying it
// once on a newer save is safe. A second conflict is reported to the caller.
export async function sendCombatEdit(
  sessionId: string | number,
  character: Pick<SessionCharacter, "id" | "updatedAt">,
  edit: CombatEdit,
): Promise<CombatResult> {
  const send = (updatedAt: string): Promise<CombatResult> =>
    api<CombatResult>(`/api/sessions/${sessionId}/characters/${character.id}/combat`, {
      method: "PATCH",
      headers: { "If-Match": updatedAt },
      body: JSON.stringify(edit),
    });
  try {
    return await send(character.updatedAt);
  } catch (err) {
    const fresh = staleUpdatedAt(err);
    if (!fresh) throw err;
    return send(fresh);
  }
}
