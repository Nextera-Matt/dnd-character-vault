"use client";

import type { NpcRecord } from "@/lib/monsters";
import { armorClass, damageApplyLabel } from "@/lib/table-combat";
import type { TokenRecord } from "@/lib/table-types";
import type { SessionCharacter, SessionRoll } from "@/lib/types";

type Props = {
  roll: SessionRoll;
  tokens: TokenRecord[];
  party: SessionCharacter[];
  npcs: NpcRecord[];
  isGm: boolean;
  /** The signed-in user, so a player can apply a damage roll they made. */
  meId: number | null;
  applied: boolean;
  onApply: (roll: SessionRoll, target: TokenRecord) => void;
};

// Under a targeted roll: hit or miss when the viewer may know the AC, and apply-damage.
// A GM can apply any damage roll. The player who rolled can apply it to an NPC.
export function RollTarget({ roll, tokens, party, npcs, isGm, meId, applied, onApply }: Props) {
  if (roll.targetTokenId == null) return null;
  const target = tokens.find((token) => token.id === roll.targetTokenId);
  if (!target) return null;
  const ac = roll.kind === "attack" ? armorClass(target, party, isGm ? npcs : []) : null;
  const label = damageApplyLabel(roll, target, { isGm, meId }, applied);
  return (
    <span className="mt-0.5 flex items-center gap-2 text-[0.7rem] text-[var(--ink-dim)]">
      {ac !== null ? <span>{roll.total >= ac ? `Hits AC ${ac}` : `Misses AC ${ac}`}</span> : null}
      {label ? (
        <button type="button" className="btn text-[0.6rem]" disabled={label === "Applied"} onClick={() => onApply(roll, target)}>
          {label}
        </button>
      ) : null}
    </span>
  );
}
