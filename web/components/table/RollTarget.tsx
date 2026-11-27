"use client";

import type { NpcRecord } from "@/lib/monsters";
import { armorClass } from "@/lib/table-combat";
import type { TokenRecord } from "@/lib/table-types";
import type { SessionCharacter, SessionRoll } from "@/lib/types";

type Props = {
  roll: SessionRoll;
  tokens: TokenRecord[];
  party: SessionCharacter[];
  npcs: NpcRecord[];
  isGm: boolean;
  applied: boolean;
  onApply: (roll: SessionRoll, target: TokenRecord) => void;
};

// Under a targeted roll: hit or miss when the viewer may know the AC, and a GM's apply-damage button.
export function RollTarget({ roll, tokens, party, npcs, isGm, applied, onApply }: Props) {
  if (roll.targetTokenId == null) return null;
  const target = tokens.find((token) => token.id === roll.targetTokenId);
  if (!target) return null;
  const ac = roll.kind === "attack" ? armorClass(target, party, isGm ? npcs : []) : null;
  const canApply = isGm && roll.kind === "damage" && (target.characterId != null || target.hpMax !== null);
  return (
    <span className="mt-0.5 flex items-center gap-2 text-[0.7rem] text-[var(--ink-dim)]">
      {ac !== null ? <span>{roll.total >= ac ? `Hits AC ${ac}` : `Misses AC ${ac}`}</span> : null}
      {canApply ? (
        <button type="button" className="btn text-[0.6rem]" disabled={applied} onClick={() => onApply(roll, target)}>
          {applied ? "Applied" : `Apply ${roll.total} to ${target.name}`}
        </button>
      ) : null}
    </span>
  );
}
