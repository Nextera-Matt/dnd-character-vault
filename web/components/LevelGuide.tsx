"use client";

import { useMemo, useRef, useState } from "react";
import {
  abilityIncreasePrompt,
  activeChoices,
  allowedCount,
  applyAbilityIncrease,
  asiKind,
  asiRecordedAt,
  averageHpGain,
  changedResources,
  choiceGaps,
  choiceOptions,
  choiceSummary,
  ABILITY_LABEL,
  classById,
  classCatalog,
  countedSpells,
  excludedSpellName,
  featChoices,
  featuresForLevel,
  highestSlotLevel,
  levelOneHp,
  levelRow,
  lowerSlots,
  makeSpellCard,
  milestoneText,
  nextProficiencyLevel,
  openedSlotLevel,
  picksGainedAt,
  raiseSlots,
  readChoices,
  rememberAddedSpell,
  removeGained,
  selectedNames,
  slotsDiffer,
  sorceryPointValue,
  spellLevelOnList,
  spellsFromLists,
  suggestAsi,
  writeChoice,
  type AbilityIncrease,
  type CharacterChoices,
  type ChoiceDef,
  type ChoiceOption,
  type ClassDef,
} from "@/lib/classes";
import { CharacterCreator } from "@/components/CharacterCreator";
import { sheetNeedsCreation } from "@/lib/creation";
import { abilityScore, characterLevel, detectSheetClass, fmtMod, mod, normalizeSlots, rollDie } from "@/lib/sheet";
import type { CharacterData, SpellCard } from "@/lib/types";

const LEVEL_TIP = "Editing the subtitle does not level you up. Raising the level by 1 opens what you gain. Lowering it by 1 opens what to remove. Change one level at a time.";

export { LEVEL_TIP };

function ensureChoices(draft: CharacterData): CharacterChoices {
  const choices = readChoices(draft.choices);
  draft.choices = choices;
  return choices;
}

function knownNames(data: CharacterData): Set<string> {
  return new Set([...(data.cantrips || []), ...(data.prepared || [])].map((card) => (card.name || "").trim().toLowerCase()).filter(Boolean));
}

function OptionPicker({
  label,
  note,
  options,
  selected,
  max,
  custom,
  onSave,
}: {
  label: string;
  note: string;
  options: ChoiceOption[];
  selected: string[];
  max: number;
  custom: boolean;
  onSave: (names: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>(selected);
  const [query, setQuery] = useState("");
  const [customName, setCustomName] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = options.filter((option) => !needle || option.name.toLowerCase().includes(needle)).slice(0, 40);
  const atMax = picked.length >= max;

  function toggle(name: string) {
    setPicked((current) => {
      const has = current.some((item) => item.toLowerCase() === name.toLowerCase());
      if (has) return current.filter((item) => item.toLowerCase() !== name.toLowerCase());
      if (current.length >= max) return current;
      return [...current, name];
    });
  }

  return (
    <div className="mt-3">
      <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">{label}</div>
      <p className="m-0 mt-1 text-[var(--ink-dim)]">
        {note} {picked.length} of {max} selected.
      </p>
      {options.length > 8 ? (
        <input
          className="mt-2 w-full bg-[var(--bg-raised)] border border-[var(--hairline)] px-2 py-1 text-sm"
          placeholder="Filter the list"
          value={query}
          aria-label={`Filter ${label}`}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}
      <div className="choice-options mt-2 max-h-48 border border-[var(--hairline)] p-2">
        {shown.map((option) => {
          const checked = picked.some((item) => item.toLowerCase() === option.name.toLowerCase());
          return (
            <label key={option.name} className="choice-option flex items-start gap-2 py-1 text-sm">
              <input type="checkbox" checked={checked} disabled={!checked && atMax} onChange={() => toggle(option.name)} />
              <span className="min-w-0">
                <span className="block">{option.name}</span>
                {option.detail ? <span className="mt-0.5 block text-[var(--ink-dim)]">{option.detail}</span> : null}
              </span>
            </label>
          );
        })}
        {shown.length === 0 ? <p className="m-0 text-sm text-[var(--ink-dim)]">Nothing matches.</p> : null}
      </div>
      {custom ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            className="spell-name min-w-[12rem] flex-1"
            placeholder="Type a name not in the list"
            aria-label={`Custom ${label}`}
            value={customName}
            onChange={(event) => setCustomName(event.target.value)}
          />
          <button
            type="button"
            className="btn"
            onClick={() => {
              const name = customName.trim();
              if (!name || picked.length >= max) return;
              setPicked((current) => [...current, name]);
              setCustomName("");
            }}
          >
            Add typed name
          </button>
        </div>
      ) : null}
      <button type="button" className="btn mt-2" onClick={() => onSave(picked)}>
        Save {label}
      </button>
    </div>
  );
}

function SpellAdder({
  classDef,
  data,
  kind,
  need,
  suggestLevel,
  onPatch,
  level,
}: {
  classDef: ClassDef;
  data: CharacterData;
  kind: "cantrip" | "prepared";
  need: number;
  suggestLevel: number;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
  level: number;
}) {
  const [customName, setCustomName] = useState("");
  const [hint, setHint] = useState("");
  const cards = kind === "cantrip" ? data.cantrips || [] : data.prepared || [];
  const counted = countedSpells(classDef.id, classDef.name, cards, kind);
  const known = knownNames(data);
  const pool = spellsFromLists([classDef.id], kind === "cantrip" ? 0 : suggestLevel, kind === "cantrip" ? 0 : suggestLevel, kind === "cantrip" ? 0 : suggestLevel)
    .filter((spell) => !known.has(spell.name.toLowerCase()) && !excludedSpellName(classDef.id, kind, spell.name));
  const suggestions = pool.slice(0, 8);

  function add(name: string, spellLevel: number) {
    const card = makeSpellCard(name, classDef.name, spellLevel, data.abilities, Number(data.vitals.prof) || 0, classDef.spellcastingAbility);
    if (!card) {
      setHint("Type a spell name first.");
      return;
    }
    onPatch((draft) => {
      const list = kind === "cantrip" ? "cantrips" : "prepared";
      draft[list] = Array.isArray(draft[list]) ? draft[list] : [];
      draft[list].push({ ...card });
      rememberAddedSpell(ensureChoices(draft), kind, card.name, level);
    });
    setCustomName("");
    setHint("");
  }

  return (
    <div className="mt-3">
      <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">
        {kind === "cantrip" ? "Cantrips" : "Prepared spells"}
      </div>
      <p className="m-0 mt-1">
        {classDef.name} table: {need}. Counting now: {counted.length}
        {counted.length ? ` (${counted.map((card) => card.name).join(", ")})` : ""}.
        {classDef.spellcastingAbility ? ` Spell attacks use ${ABILITY_LABEL[classDef.spellcastingAbility]}.` : ""}
        {classDef.id === "sorcerer" && kind === "cantrip" ? " Mage Hand, Toll the Dead, and Prestidigitation do not count." : ""}
        {classDef.id === "sorcerer" && kind === "prepared" ? " Shield, Detect Magic, and Darkness do not count." : ""}
      </p>
      {counted.length < need ? (
        <>
          <div className="mt-2 flex flex-wrap gap-2">
            {suggestions.map((spell) => (
              <button key={spell.name} type="button" className="btn" aria-label={`${spell.name}, ${spell.level === 0 ? "cantrip" : `level ${spell.level}`}`} onClick={() => add(spell.name, spell.level)}>
                {spell.name}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <input
              className="spell-name min-w-[12rem] flex-1"
              placeholder="Type a spell"
              aria-label={kind === "cantrip" ? "New cantrip" : "Prepared spell you choose"}
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
            />
            <button
              type="button"
              className="btn"
              onClick={() => add(customName, kind === "cantrip" ? 0 : spellLevelOnList(classDef, customName, suggestLevel || 1))}
            >
              Add {kind === "cantrip" ? "cantrip" : "prepared spell"}
            </button>
          </div>
          {hint ? <p className="m-0 mt-1 text-xs text-[var(--gold)]">{hint}</p> : null}
        </>
      ) : (
        <p className="m-0 mt-1">That count is already met.</p>
      )}
    </div>
  );
}

export function ClassChoicePanel({
  data,
  isOwner,
  onPatch,
  onBeginLevelOne,
  showGaps = true,
}: {
  data: CharacterData;
  isOwner: boolean;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
  onBeginLevelOne: () => void;
  showGaps?: boolean;
}) {
  const detected = detectSheetClass(data);
  const def = detected === "unknown" || detected === "ambiguous" ? undefined : classById(detected);
  const choices = readChoices(data.choices);
  const level = Math.max(1, characterLevel(data) || Number(data.vitals.level) || 1);
  const row = def ? levelRow(def, level) : undefined;
  const gaps = def && isOwner ? choiceGaps(def, choices, level) : [];
  const cantripCount = def && row?.cantrips != null ? countedSpells(def.id, def.name, data.cantrips || [], "cantrip").length : 0;
  const preparedCount = def && row?.prepared != null ? countedSpells(def.id, def.name, data.prepared || [], "prepared").length : 0;
  const summary = choiceSummary(choices);

  return (
    <div className="mx-auto mt-3 max-w-[640px] text-left text-sm">
      {summary.length ? (
        <p className="m-0 text-[var(--ink-dim)]">
          {summary.join(" · ")}
        </p>
      ) : null}
      {isOwner && !def ? (
        <div className="level-gain mt-3 p-4">
          <h2 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] text-base mb-1">Choose a class</h2>
          <p className="m-0 text-[var(--ink-dim)]">
            {detected === "ambiguous"
              ? "This sheet names more than one class. Pick the table to use. Existing spells and traits stay."
              : "Pick the SRD class this sheet uses. Existing spells and traits stay. A new sheet then opens the level 1 choices."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {classCatalog().map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="btn"
                onClick={() => {
                  onPatch((draft) => {
                    const next = ensureChoices(draft);
                    next.classId = entry.id;
                    const subtitle = draft.subtitle || "";
                    if (!new RegExp(`\\b${entry.name}s?\\b`, "i").test(subtitle.replace(/<[^>]*>/g, " "))) {
                      draft.subtitle = /\bClass\b/.test(subtitle) ? subtitle.replace(/\bClass\b/, entry.name) : `${subtitle ? `${subtitle} · ` : ""}${entry.name}`;
                    }
                  });
                  const existing = characterLevel(data);
                  const blank = sheetNeedsCreation(data);
                  if (blank && (existing == null || existing <= 1)) onBeginLevelOne();
                }}
              >
                {entry.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {showGaps && def && isOwner && (gaps.length > 0 || (row?.cantrips != null && cantripCount < row.cantrips) || (row?.prepared != null && preparedCount < row.prepared)) ? (
        <div className="level-gain mt-3 p-4">
          <h2 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] text-base mb-1">Choices still open</h2>
          <p className="m-0 text-[var(--ink-dim)]">These {def.name} picks are short of the table. Saving them does not change unrelated spells or traits.</p>
          {gaps.map((choice) => (
            <ChoiceBlock key={choice.id} def={def} choice={choice} data={data} level={level} onPatch={onPatch} />
          ))}
          {row?.cantrips != null && cantripCount < row.cantrips ? (
            <SpellAdder classDef={def} data={data} kind="cantrip" need={row.cantrips} suggestLevel={0} level={level} onPatch={onPatch} />
          ) : null}
          {row?.prepared != null && preparedCount < row.prepared ? (
            <SpellAdder classDef={def} data={data} kind="prepared" need={row.prepared} suggestLevel={highestSlotLevel(row) || 1} level={level} onPatch={onPatch} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ChoiceBlock({
  def,
  choice,
  data,
  level,
  onPatch,
}: {
  def: ClassDef;
  choice: ChoiceDef;
  data: CharacterData;
  level: number;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
}) {
  const choices = readChoices(data.choices);
  const max = allowedCount(def, choice, level, choices.subclass);
  const options = choiceOptions(def, choice, level);
  return (
    <OptionPicker
      label={choice.label}
      note={choice.note || choice.label}
      options={options}
      selected={selectedNames(choices, choice)}
      max={Math.max(1, max)}
      custom={choice.custom}
      onSave={(names) => onPatch((draft) => saveChoice(draft, def, choice, names, level))}
    />
  );
}

function saveChoice(draft: CharacterData, def: ClassDef, choice: ChoiceDef, names: string[], level: number) {
  const choices = ensureChoices(draft);
  const before = selectedNames(choices, choice);
  writeChoice(choices, def, choice, names, level);
  if (choice.storage === "expertise") {
    for (const name of before) {
      if (names.some((item) => item.toLowerCase() === name.toLowerCase())) continue;
      const skill = draft.skills.find((row) => row.name.toLowerCase() === name.toLowerCase());
      if (skill && !choices.expertise.some((item) => item.name.toLowerCase() === name.toLowerCase())) skill.expertise = false;
    }
  }
  if (choice.storage === "expertise" || choice.id === "primalKnowledge" || choice.id === "bonusSkills") {
    for (const name of names) {
      let skill = draft.skills.find((row) => row.name.toLowerCase() === name.toLowerCase());
      if (!skill) {
        skill = { name, val: "+0", proficient: true, override: false };
        draft.skills.push(skill);
      }
      skill.proficient = true;
      if (choice.storage === "expertise") skill.expertise = true;
    }
  }
  if (choice.optionSource === "languages") {
    for (const name of names) if (!draft.languages.some((lang) => lang.toLowerCase() === name.toLowerCase())) draft.languages.push(name);
  }
  const spellish = choice.optionSource === "spells" && choice.id !== "spellbook" && !choice.id.startsWith("spellMastery") && choice.id !== "signatureSpells";
  if (spellish) {
    for (const name of names) {
      if (before.some((item) => item.toLowerCase() === name.toLowerCase())) continue;
      const spellLevel = choice.spellLevel ?? choice.spellLevelByGrant[String(level)] ?? spellLevelOnList(def, name, 1);
      const list: "cantrips" | "prepared" = spellLevel <= 0 ? "cantrips" : "prepared";
      const card = makeSpellCard(name, def.name, Math.max(0, spellLevel), draft.abilities, Number(draft.vitals.prof) || 0, def.spellcastingAbility);
      if (!card) continue;
      if (choice.id === "mysticArcanum") card.free = 1;
      draft[list] = Array.isArray(draft[list]) ? draft[list] : [];
      draft[list].push(card as SpellCard);
      rememberAddedSpell(choices, list === "cantrips" ? "cantrip" : "prepared", card.name, level);
    }
  }
}

export function LevelGuide({
  data,
  from,
  to,
  onPatch,
  onClose,
}: {
  data: CharacterData;
  from: number;
  to: number;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
  onClose: () => void;
}) {
  const choices = readChoices(data.choices);
  const detected = detectSheetClass(data);
  const def = detected === "unknown" || detected === "ambiguous" ? undefined : classById(detected);
  const down = to < from;
  const target = down ? from : to;
  const row = def ? levelRow(def, to) : undefined;
  const previous = def && from > 0 ? levelRow(def, from) : undefined;
  const conMod = mod(abilityScore(data.abilities, "CON"));
  const average = def ? averageHpGain(def.hitDie, conMod) : 0;
  const [hpDie, setHpDie] = useState<number | null>(null);
  const [hpTaken, setHpTaken] = useState(false);
  const hpLock = useRef(false);
  const [asi, setAsi] = useState<string | null>(null);
  const [showAsi, setShowAsi] = useState(false);
  const [plusTwo, setPlusTwo] = useState("CON");
  const [featName, setFeatName] = useState("");
  const asiLock = useRef(false);
  const slots = Array.isArray(data.slots) ? data.slots : normalizeSlots(data.slots);
  const kind = def ? asiKind(def, down ? from : to) : null;
  const suggestion = def ? suggestAsi(def.id, def.primaryAbilities, data.abilities) : null;
  const feats = kind ? featChoices(kind) : [];
  const features = def ? featuresForLevel(def, target, choices.subclass) : [];
  const resources = changedResources(previous, row);
  const leaving = def && down ? activeChoices(def, choices, from).flatMap((choice) => picksGainedAt(choices, choice, from).map((pick) => ({ choice, pick }))) : [];
  const addedCantrips = (choices.picks.addedCantrips || []).filter((pick) => pick.gainedAt === from);
  const addedPrepared = (choices.picks.addedPrepared || []).filter((pick) => pick.gainedAt === from);
  const prof = Number(data.vitals.prof) || 0;
  const nextProf = def && row ? nextProficiencyLevel(def, to) : null;
  const sorcery = row ? sorceryPointValue(row) : null;
  const oldSorcery = previous ? sorceryPointValue(previous) : null;
  const raised = def && row && !down ? raiseSlots(slots, previous, row) : slots;
  const showSlots = Boolean(def && row && !down && slotsDiffer(slots, raised));
  const cantripNeed = row?.cantrips;
  const preparedNeed = row?.prepared;
  const prevCantrips = previous?.cantrips ?? 0;
  const prevPrepared = previous?.prepared ?? 0;
  const suggestLevel = useMemo(() => {
    if (!row) return 1;
    return openedSlotLevel(previous, row) || highestSlotLevel(row) || 1;
  }, [previous, row]);
  const milestones = def ? milestoneText(def, to, choices.subclass) : "";
  const recordedIncrease = asiRecordedAt(choices, to);
  const increasePrompt = abilityIncreasePrompt(choices, to);
  const leavingIncrease = asiRecordedAt(choices, from);
  const [creating] = useState(() => from < 1 && sheetNeedsCreation(data));

  function takeIncrease(increase: AbilityIncrease) {
    if (asiLock.current) return;
    if (increase.mode === "feat" && !increase.name.trim()) return;
    const already = asiRecordedAt(readChoices(data.choices), to);
    if (already && !showAsi) return;
    asiLock.current = true;
    onPatch((draft) => {
      const next = ensureChoices(draft);
      const result = applyAbilityIncrease(draft.abilities, next, to, increase, { another: already != null });
      if (!result.applied) return;
      draft.abilities = result.abilities;
    });
    setAsi("done");
  }

  function addHp(gain: number) {
    if (hpLock.current) return;
    hpLock.current = true;
    setHpTaken(true);
    onPatch((draft) => {
      draft.vitals.hpMax = Math.max(0, draft.vitals.hpMax + gain);
      draft.vitals.hpCur = Math.max(0, draft.vitals.hpCur + gain);
    });
  }

  function setLevelOne(total: number) {
    if (hpLock.current) return;
    hpLock.current = true;
    setHpTaken(true);
    onPatch((draft) => {
      draft.vitals.hpMax = total;
      draft.vitals.hpCur = total;
    });
  }

  if (!def || !row) {
    return (
      <section className="level-gain mx-auto mt-4 max-w-[640px] p-4 text-left text-sm" aria-label="What you gain">
        <h2 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] text-base mb-1">{down ? `What to check at level ${to}` : `What you gain at level ${to}`}</h2>
        <p className="m-0 text-[var(--ink-dim)]">Level {to} is saved. This sheet does not name one SRD class, so nothing else was changed. Pick a class, then step one level at a time.</p>
        <button type="button" className="btn mt-4" onClick={onClose}>Close</button>
      </section>
    );
  }

  const choicesNow = activeChoices(def, readChoices(data.choices), to).filter((choice) => {
    if (down) return false;
    const max = allowedCount(def, choice, to, readChoices(data.choices).subclass);
    const prevMax = from > 0 ? allowedCount(def, choice, from, readChoices(data.choices).subclass) : 0;
    return max > prevMax || selectedNames(readChoices(data.choices), choice).length < max;
  });

  return (
    <section className="level-gain mx-auto mt-4 max-w-[640px] p-4 text-left text-sm" aria-label={down ? "What to remove" : "What you gain"}>
      <h2 className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] text-base mb-1">
        {down ? `What to remove from level ${from}` : `What you gain at level ${to}`}
      </h2>
      <p className="m-0 text-[var(--ink-dim)]">
        {def.name}. Hit die d{def.hitDie}. Primary ability: {def.primaryAbilityText}. {down ? `Checking the step down from level ${from}.` : `From level ${from || "a new sheet"}.`} Nothing else on the sheet changes until you accept it.
      </p>

      {creating ? <CharacterCreator data={data} classDef={def} onPatch={onPatch} /> : null}

      <div className="mt-3">
        <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Hit points</div>
        {down ? (
          <>
            <p className="m-0 mt-1">
              Remove the hit points you added at level {from}. The average was {average} (d{def.hitDie} average plus CON {fmtMod(conMod)}). Your roll may have been different.
            </p>
            {hpTaken ? <p className="m-0 mt-1">Average gain subtracted.</p> : (
              <button type="button" className="btn mt-2" onClick={() => addHp(-average)}>Subtract average gain ({average})</button>
            )}
          </>
        ) : from < 1 ? (
          <>
            <p className="m-0 mt-1">Level 1 hit points are the full d{def.hitDie} plus CON mod ({fmtMod(conMod)}) = {levelOneHp(def.hitDie, conMod)}.</p>
            {hpTaken ? <p className="m-0 mt-1">Level 1 hit points set.</p> : (
              <button type="button" className="btn mt-2" onClick={() => setLevelOne(levelOneHp(def.hitDie, conMod))}>Set level 1 hit points ({levelOneHp(def.hitDie, conMod)})</button>
            )}
          </>
        ) : (
          <>
            <p className="m-0 mt-1">One {def.name.toLowerCase()} hit die, d{def.hitDie} + CON mod. Average is {Math.floor(def.hitDie / 2) + 1} + CON ({fmtMod(conMod)}) = {average}.</p>
            {hpTaken ? <p className="m-0 mt-1">Hit points added.</p> : (
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn" onClick={() => addHp(average)}>Take average ({average})</button>
                <button type="button" className="btn" onClick={() => setHpDie(rollDie(def.hitDie))}>Roll d{def.hitDie}</button>
                {hpDie != null ? (
                  <button type="button" className="btn" onClick={() => addHp(hpDie + conMod)}>Add {hpDie} + CON mod = {hpDie + conMod}</button>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>

      <p className="m-0 mt-3">
        {down && previous && prof === previous.proficiency && row.proficiency < previous.proficiency ? (
          <button type="button" className="btn" onClick={() => onPatch((draft) => { draft.vitals.prof = row.proficiency; })}>Set proficiency to +{row.proficiency}</button>
        ) : !down && prof < row.proficiency ? (
          <button type="button" className="btn" onClick={() => onPatch((draft) => { draft.vitals.prof = row.proficiency; })}>Set proficiency to +{row.proficiency}</button>
        ) : (
          <span>Proficiency {prof >= row.proficiency ? `stays +${row.proficiency}` : `is +${prof}`}.{nextProf ? ` Next increase at level ${nextProf}.` : " Proficiency does not increase again on this table."}</span>
        )}
      </p>

      {resources.map((resource) => (
        <p key={resource.name} className="m-0 mt-2">
          <span className="block">{resource.name} {resource.from} → {resource.to}.</span>
          <span className="mt-0.5 block text-[var(--ink-dim)]">{resource.tip}</span>
          {resource.name === "Sorcery Points" && !down && sorcery != null && data.vitals.sorceryPoints !== sorcery ? (
            <button type="button" className="btn ml-2" onClick={() => onPatch((draft) => { draft.vitals.sorceryPoints = sorcery; })}>Set sorcery points to {sorcery}</button>
          ) : null}
          {resource.name === "Sorcery Points" && down && oldSorcery != null && data.vitals.sorceryPoints === oldSorcery ? (
            <button type="button" className="btn ml-2" onClick={() => onPatch((draft) => { draft.vitals.sorceryPoints = sorcery ?? undefined; })}>
              {sorcery == null ? "Clear sorcery points" : `Set sorcery points to ${sorcery}`}
            </button>
          ) : null}
        </p>
      ))}

      {!down && kind ? (
        <div className="mt-3">
          <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">{kind === "epic" ? "Epic Boon" : "Ability Score Improvement"}</div>
          {asi ? <p className="m-0 mt-1">The increase for level {to} is recorded.</p> : increasePrompt === "recorded" && !showAsi ? (
            <>
              <p className="m-0 mt-1">The increase for level {to} is already recorded{recordedIncrease ? ` (${recordedIncrease.name})` : ""}. Scores stay as they are.</p>
              <button type="button" className="btn mt-2" onClick={() => setShowAsi(true)}>Apply another increase</button>
            </>
          ) : !showAsi ? (
            <>
              <p className="m-0 mt-1">Scores may already include this level&apos;s increase. Nothing is added until you say you have not taken it.</p>
              <button type="button" className="btn mt-2" onClick={() => setShowAsi(true)}>I have not taken this increase yet</button>
            </>
          ) : (
            <>
              <p className="m-0 mt-1">
                +2 to one score, or +1 to two scores. You may take a feat instead and leave the scores unchanged. Scores change only if you accept one of these.
              </p>
              {suggestion ? (
                <>
                  <p className="m-0 mt-1">{suggestion.reason}</p>
                  <button type="button" className="btn mt-2" onClick={() => takeIncrease({ mode: "split", first: suggestion.first, second: suggestion.second })}>
                    Accept +1 {suggestion.first} and +1 {suggestion.second}
                  </button>
                </>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span>Or +2</span>
                <select className="bg-[var(--bg-raised)] border border-[var(--hairline)] text-xs px-2 py-1" value={plusTwo} aria-label="Ability for a +2 increase" onChange={(event) => setPlusTwo(event.target.value)}>
                  {data.abilities.map((ability) => (
                    <option key={ability.key} value={ability.key}>{ability.key} ({ability.score} to {ability.score + 2})</option>
                  ))}
                </select>
                <button type="button" className="btn" onClick={() => takeIncrease({ mode: "plusTwo", key: plusTwo })}>Accept +2</button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select className="bg-[var(--bg-raised)] border border-[var(--hairline)] text-xs px-2 py-1" value={featName} aria-label="Feat name" onChange={(event) => setFeatName(event.target.value)}>
                  <option value="">Feat name</option>
                  {feats.map((feat) => (
                    <option key={feat.name} value={feat.name}>{feat.name}</option>
                  ))}
                </select>
                <button type="button" className="btn" onClick={() => takeIncrease({ mode: "feat", name: featName })}>Skip scores, taking a feat</button>
              </div>
              {featName ? <p className="m-0 mt-1 text-[var(--ink-dim)]">{feats.find((feat) => feat.name === featName)?.detail}</p> : null}
            </>
          )}
        </div>
      ) : null}
      {down && kind ? (
        <p className="m-0 mt-3">
          Ability scores are left as they are.
          {leavingIncrease
            ? ` The increase recorded for level ${from} (${leavingIncrease.name}) stays. Scores are not subtracted.`
            : ` If you raised them at level ${from}, remove that yourself. This guide does not guess which scores changed.`}
        </p>
      ) : null}

      {!down && typeof cantripNeed === "number" && cantripNeed > prevCantrips ? (
        <SpellAdder classDef={def} data={data} kind="cantrip" need={cantripNeed} suggestLevel={0} level={to} onPatch={onPatch} />
      ) : null}
      {!down && typeof preparedNeed === "number" && preparedNeed > prevPrepared ? (
        <SpellAdder classDef={def} data={data} kind="prepared" need={preparedNeed} suggestLevel={suggestLevel} level={to} onPatch={onPatch} />
      ) : null}
      {down && ((previous?.cantrips ?? 0) > (row.cantrips ?? 0) || (previous?.prepared ?? 0) > (row.prepared ?? 0)) ? (
        <p className="m-0 mt-3">
          Prepared allowance {previous?.prepared ?? "—"} → {row.prepared ?? "—"}. Cantrips {previous?.cantrips ?? "—"} → {row.cantrips ?? "—"}. Remove the class spells you added at level {from}. Spells already on the sheet are not deleted unless they were saved by this guide at the level you are leaving.
        </p>
      ) : null}
      {down ? [...addedCantrips.map((pick) => ({ ...pick, kind: "cantrip" as const })), ...addedPrepared.map((pick) => ({ ...pick, kind: "prepared" as const }))].map((pick) => (
        <button
          key={`${pick.kind}-${pick.name}`}
          type="button"
          className="btn mt-2 mr-2"
          onClick={() => onPatch((draft) => {
            const list = pick.kind === "cantrip" ? "cantrips" : "prepared";
            const index = (draft[list] || []).findIndex((card) => (card.name || "").toLowerCase() === pick.name.toLowerCase());
            if (index >= 0) draft[list].splice(index, 1);
            const next = ensureChoices(draft);
            next.picks[pick.kind === "cantrip" ? "addedCantrips" : "addedPrepared"] = (next.picks[pick.kind === "cantrip" ? "addedCantrips" : "addedPrepared"] || []).filter((item) => item.name !== pick.name || item.gainedAt !== from);
          })}
        >
          Remove {pick.name}
        </button>
      )) : null}

      {showSlots ? (
        <div className="mt-3">
          <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Spell slots</div>
          <p className="m-0 mt-1">{row.pact ? `Pact slots become ${row.pact.count} of level ${row.pact.slotLevel}. Other slot tiers stay.` : "Raise totals to the table. Used pips stay."}</p>
          <button type="button" className="btn mt-2" onClick={() => onPatch((draft) => { draft.slots = raiseSlots(Array.isArray(draft.slots) ? draft.slots : normalizeSlots(draft.slots), previous, row); })}>Raise slot totals</button>
        </div>
      ) : null}
      {down && previous ? (
        <SlotLower def={def} data={data} fromRowLevel={from} toRowLevel={to} onPatch={onPatch} />
      ) : null}

      {!down ? choicesNow.map((choice) => (
        <ChoiceBlock key={choice.id} def={def} choice={choice} data={data} level={to} onPatch={onPatch} />
      )) : null}
      {down ? leaving.map(({ choice, pick }) => (
        <button
          key={`${choice.id}-${pick.name}`}
          type="button"
          className="btn mt-2 mr-2"
          onClick={() => onPatch((draft) => {
            const next = ensureChoices(draft);
            removeGained(next, choice, pick.name, from);
            if (choice.storage === "expertise") {
              const skill = draft.skills.find((row) => row.name.toLowerCase() === pick.name.toLowerCase());
              if (skill && !next.expertise.some((item) => item.name.toLowerCase() === pick.name.toLowerCase())) skill.expertise = false;
            }
          })}
        >
          Remove {pick.name}
        </button>
      )) : null}

      {features.map((feature) => (
        <p key={feature.name} className="m-0 mt-3">
          <span className="block">{feature.name}{down ? " — remove this trait note if you added it at this level." : ""}</span>
          {feature.nextStep ? <span className="mt-0.5 block text-[var(--ink-dim)]">{feature.nextStep}</span> : null}
        </p>
      ))}
      {!down ? (
        <p className="m-0 mt-3">
          <span className="block">Next milestones</span>
          {milestones ? <span className="mt-0.5 block text-[var(--ink-dim)]">{milestones}</span> : null}
        </p>
      ) : null}
      <button type="button" className="btn mt-4" onClick={onClose}>Close</button>
    </section>
  );
}

function SlotLower({
  data,
  fromRowLevel,
  toRowLevel,
  onPatch,
}: {
  def: ClassDef;
  data: CharacterData;
  fromRowLevel: number;
  toRowLevel: number;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
}) {
  const detected = detectSheetClass(data);
  const def = detected === "unknown" || detected === "ambiguous" ? undefined : classById(detected);
  const fromRow = def ? levelRow(def, fromRowLevel) : undefined;
  const toRow = def ? levelRow(def, toRowLevel) : undefined;
  if (!fromRow || !toRow) return null;
  const slots = Array.isArray(data.slots) ? data.slots : [];
  const plan = lowerSlots(slots, fromRow, toRow);
  if (!plan.changed && plan.notes.length === 0) return null;
  return (
    <div className="mt-3">
      <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Spell slots</div>
      {plan.notes.map((note) => <p key={note} className="m-0 mt-1">{note}</p>)}
      {plan.changed ? (
        <button type="button" className="btn mt-2" onClick={() => onPatch((draft) => {
          const current = Array.isArray(draft.slots) ? draft.slots : normalizeSlots(draft.slots);
          draft.slots = lowerSlots(current, fromRow, toRow).slots;
        })}>
          Lower slot totals
        </button>
      ) : null}
    </div>
  );
}
