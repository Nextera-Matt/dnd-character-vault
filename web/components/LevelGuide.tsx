"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
  draconicResilienceHp,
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
  spellChoiceLevel,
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
import { opensCreator, sheetNeedsCreation, syncAutomaticTotals } from "@/lib/creation";
import { abilityScore, characterLevel, detectSheetClass, fmtMod, mod, normalizeSlots, rollDie } from "@/lib/sheet";
import { detectSheetSpecies, dropLineageSpells, speciesExtraHp, speciesLevelEvent } from "@/lib/species";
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

  const rich = shown.some((option) => (option.detail || "").trim().length > 16);
  const extras = picked.filter((name) => !shown.some((option) => option.name.toLowerCase() === name.toLowerCase()));

  return (
    <div className="guide-flow mt-3">
      <h3 className="step-title">{label}</h3>
      <p className="step-help">
        {note} {picked.length} of {max} selected.
      </p>
      {options.length > 8 ? (
        <input
          className="spell-name mt-3"
          placeholder="Filter the list"
          value={query}
          aria-label={`Filter ${label}`}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}
      {extras.length ? (
        <div className="chip-row">
          {extras.map((name) => (
            <button key={name} type="button" className="pick-chip is-selected" aria-pressed onClick={() => toggle(name)}>
              {name}
            </button>
          ))}
        </div>
      ) : null}
      <div className={shown.length > 12 ? "pick-scroll" : undefined}>
        <div className={rich ? "pick-grid" : "chip-row"}>
          {shown.map((option) => {
            const checked = picked.some((item) => item.toLowerCase() === option.name.toLowerCase());
            return (
              <button
                key={option.name}
                type="button"
                className={rich ? "pick-card" : "pick-chip"}
                aria-pressed={checked}
                disabled={!checked && atMax}
                onClick={() => toggle(option.name)}
              >
                <span>{option.name}</span>
                {option.detail && (rich || (option.detail !== "Skill" && option.detail !== "Language")) ? <span className="pick-note">{option.detail}</span> : null}
              </button>
            );
          })}
        </div>
        {shown.length === 0 ? <p className="guide-done">Nothing matches.</p> : null}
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

  const spellTitle = kind === "cantrip" ? "Cantrips" : "Prepared spells";
  return (
    <div className="guide-flow mt-3">
      <h3 className="step-title">{spellTitle}</h3>
      <p className="step-help">
        {classDef.name} table: {need}. Counting now: {counted.length}
        {counted.length ? ` (${counted.map((card) => card.name).join(", ")})` : ""}.
        {classDef.spellcastingAbility ? ` Spell attacks use ${ABILITY_LABEL[classDef.spellcastingAbility]}.` : ""}
      </p>
      {counted.length < need ? (
        <>
          <div className="chip-row">
            {suggestions.map((spell) => (
              <button key={spell.name} type="button" className="pick-chip" aria-label={`${spell.name}, ${spell.level === 0 ? "cantrip" : `level ${spell.level}`}`} onClick={() => add(spell.name, spell.level)}>
                {spell.name}
              </button>
            ))}
          </div>
          <div className="step-actions">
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
          {hint ? <p className="step-note">{hint}</p> : null}
        </>
      ) : (
        <p className="guide-done">That count is already met.</p>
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
  const blankStart = sheetNeedsCreation(data) && (characterLevel(data) == null || level <= 1);
  const row = def ? levelRow(def, level) : undefined;
  const gaps = def && isOwner ? choiceGaps(def, choices, level) : [];
  const cantripCount = def && row?.cantrips != null ? countedSpells(def.id, def.name, data.cantrips || [], "cantrip").length : 0;
  const preparedCount = def && row?.prepared != null ? countedSpells(def.id, def.name, data.prepared || [], "prepared").length : 0;

  return (
    <div className="guide-flow mx-auto mt-3 max-w-[860px] text-left">
      {isOwner && !def && blankStart ? (
        <div className="level-gain mt-3 p-4">
          <h2 className="font-semibold text-[var(--ink)] text-base mb-1">Species and class</h2>
          <p className="m-0 text-[var(--ink-dim)]">
            A new sheet starts with species, then class. Species grants are accepted before class skills. A filled sheet is left as written.
          </p>
          <div className="pick-grid">
            <button type="button" className="pick-card" onClick={onBeginLevelOne}>
              <span className="pick-kicker">Species</span>
              <span>Choose a species</span>
              <span className="pick-note">Class is the next step. What the species gives is shown before skills and gear.</span>
            </button>
          </div>
        </div>
      ) : null}
      {isOwner && !def && !blankStart ? (
        <div className="level-gain mt-3 p-4">
          <h2 className="font-semibold text-[var(--ink)] text-base mb-1">Choose a class</h2>
          <p className="m-0 text-[var(--ink-dim)]">
            {detected === "ambiguous"
              ? "This sheet names more than one class. Pick the table to use. Existing spells and traits stay."
              : "Pick the SRD class this sheet uses. Existing spells and traits stay."}
          </p>
          <div className="pick-grid">
            {classCatalog().map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="pick-card"
                onClick={() => {
                  onPatch((draft) => {
                    const next = ensureChoices(draft);
                    next.classId = entry.id;
                    const subtitle = draft.subtitle || "";
                    if (!new RegExp(`\\b${entry.name}s?\\b`, "i").test(subtitle.replace(/<[^>]*>/g, " "))) {
                      draft.subtitle = /\bClass\b/.test(subtitle) ? subtitle.replace(/\bClass\b/, entry.name) : `${subtitle ? `${subtitle} · ` : ""}${entry.name}`;
                    }
                  });
                }}
              >
                <span className="pick-kicker">d{entry.hitDie}</span>
                <span>{entry.name}</span>
                <span className="pick-note">{entry.primaryAbilityText}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {showGaps && def && isOwner && (gaps.length > 0 || (row?.cantrips != null && cantripCount < row.cantrips) || (row?.prepared != null && preparedCount < row.prepared)) ? (
        <div className="level-gain mt-3 p-4">
          <h2 className="font-semibold text-[var(--ink)] text-base mb-1">Choices still open</h2>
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
  afterSave,
}: {
  def: ClassDef;
  choice: ChoiceDef;
  data: CharacterData;
  level: number;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
  afterSave?: (draft: CharacterData, choice: ChoiceDef) => void;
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
      onSave={(names) => onPatch((draft) => {
        saveChoice(draft, def, choice, names, level);
        afterSave?.(draft, choice);
      })}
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
      const spellLevel = spellChoiceLevel(def, choice, name, level);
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
  const [creating] = useState(() => opensCreator(data, from));
  const [creationDone, setCreationDone] = useState(() => !opensCreator(data, from));
  const [stepId, setStepId] = useState("hp");
  const [slotsDone, setSlotsDone] = useState(false);
  const [featQuery, setFeatQuery] = useState("");
  const sawChoices = useRef(false);

  function takeIncrease(increase: AbilityIncrease) {
    if (asiLock.current) return;
    if (increase.mode === "feat" && !increase.name.trim()) return;
    const already = asiRecordedAt(readChoices(data.choices), to);
    if (already && !showAsi) return;
    asiLock.current = true;
    onPatch((draft) => {
      const previous = draft.abilities.map((ability) => ({ key: ability.key, score: ability.score }));
      const next = ensureChoices(draft);
      const result = applyAbilityIncrease(draft.abilities, next, to, increase, { another: already != null, maximum: kind === "epic" ? 30 : 20 });
      if (!result.applied) return;
      draft.abilities = result.abilities;
      syncAutomaticTotals(draft, previous);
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

  const speciesNow = detectSheetSpecies({ subtitle: data.subtitle, choices });
  const speciesEvent = speciesNow && !down ? speciesLevelEvent(speciesNow.id, choices.speciesLineage, to) : null;
  const tough = speciesExtraHp(speciesNow?.id || "");
  const draconicHpNoted = useRef(false);
  const lineageLock = useRef(false);
  const [lineageNote, setLineageNote] = useState("");
  const resilienceUp = draconicHpNoted.current ? 0 : draconicResilienceHp(choices.subclass, to);
  const resilienceDown = draconicResilienceHp(choices.subclass, from);

  useEffect(() => {
    if (!down || lineageLock.current || !speciesNow) return;
    const event = speciesLevelEvent(speciesNow.id, choices.speciesLineage, from);
    const spells = event?.spells ?? [];
    if (!spells.length) return;
    const hasSpell = spells.some((spell) => {
      const list = spell.list === "cantrips" ? data.cantrips : data.prepared;
      return (list || []).some(
        (card) =>
          (card.name || "").trim().toLowerCase() === spell.name.toLowerCase() &&
          (card.tag || "").trim().toLowerCase() === spell.tag.toLowerCase(),
      );
    });
    if (!hasSpell) return;
    lineageLock.current = true;
    setLineageNote(spells.map((spell) => spell.name).join(", "));
    onPatch((draft) => {
      draft.cantrips = dropLineageSpells(draft.cantrips || [], spells);
      draft.prepared = dropLineageSpells(draft.prepared || [], spells);
    });
  }, [down, from, speciesNow, choices.speciesLineage, data.cantrips, data.prepared, onPatch]);

  if (!def || !row) {
    return (
      <section className="level-gain guide-flow mx-auto mt-4 max-w-[860px] p-4 text-left" aria-label="What you gain">
        <h2 className="font-semibold text-[var(--ink)] text-2xl mb-1">{down ? `What to check at level ${to}` : `What you gain at level ${to}`}</h2>
        {creating ? (
          <CharacterCreator data={data} onPatch={onPatch} onComplete={() => setCreationDone(true)} />
        ) : (
          <p className="guide-done">Level {to} is saved. This sheet does not name one SRD class, so nothing else was changed. Pick a class, then step one level at a time.</p>
        )}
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
  if (choicesNow.length || leaving.length) sawChoices.current = true;
  const spellStep = (!down && ((typeof cantripNeed === "number" && cantripNeed > prevCantrips) || (typeof preparedNeed === "number" && preparedNeed > prevPrepared)))
    || (down && (((previous?.cantrips ?? 0) > (row.cantrips ?? 0)) || ((previous?.prepared ?? 0) > (row.prepared ?? 0)) || addedCantrips.length > 0 || addedPrepared.length > 0));
  const lowerPlan = down && previous ? lowerSlots(slots, previous, row) : null;
  const slotStep = !down ? showSlots || slotsDone : Boolean(lowerPlan && (lowerPlan.changed || lowerPlan.notes.length > 0));
  const choiceStep = choicesNow.length > 0 || leaving.length > 0 || sawChoices.current;
  const steps: { id: string; label: string }[] = [];
  if (creationDone) {
    steps.push({ id: "hp", label: "Hit points" });
    if (kind) steps.push({ id: "scores", label: "Scores" });
    if (spellStep) steps.push({ id: "spells", label: "Spells" });
    if (slotStep) steps.push({ id: "slots", label: "Slots" });
    if (choiceStep) steps.push({ id: "choices", label: "Choices" });
    steps.push({ id: "also", label: "This level" });
  }
  const stepIndex = Math.max(0, steps.findIndex((step) => step.id === stepId));
  const currentStep = steps[stepIndex];
  const featNeedle = featQuery.trim().toLowerCase();
  const featShown = feats.filter((feat) => !featNeedle || feat.name.toLowerCase().includes(featNeedle) || feat.detail.toLowerCase().includes(featNeedle)).slice(0, 18);
  const removedSpells = [
    ...addedCantrips.map((pick) => ({ ...pick, kind: "cantrip" as const })),
    ...addedPrepared.map((pick) => ({ ...pick, kind: "prepared" as const })),
  ];

  function moveStep(delta: number) {
    if (!steps.length) return;
    const next = steps[Math.min(steps.length - 1, Math.max(0, stepIndex + delta))];
    if (next) setStepId(next.id);
  }

  const proficiencyLine = `Proficiency ${prof >= row.proficiency ? `stays +${row.proficiency}` : `is +${prof}`}.${nextProf ? ` Next increase at level ${nextProf}.` : " Proficiency does not increase again on this table."}`;
  const proficiencyDrop = Boolean(down && previous && prof === previous.proficiency && row.proficiency < previous.proficiency);
  const proficiencyRaise = Boolean(!down && prof < row.proficiency);

  return (
    <section className="level-gain guide-flow mx-auto mt-4 max-w-[860px] p-4 text-left" aria-label={down ? "What to remove" : "What you gain"}>
      <h2 className="font-semibold text-[var(--ink)] text-2xl mb-1">
        {down ? `What to remove from level ${from}` : `What you gain at level ${to}`}
      </h2>
      <p className="guide-done">
        {speciesNow ? `${speciesNow.name} ${def.name}` : def.name}. Hit die d{def.hitDie}. Primary ability: {def.primaryAbilityText}. {down ? `Checking the step down from level ${from}.` : `From level ${from || "a new sheet"}.`} Proficiency, slot totals, attacks, and spell numbers follow the level on their own unless you turned Auto off. Hit points and choices wait for you.
      </p>

      {creating ? (
        <CharacterCreator data={data} classDef={def} onPatch={onPatch} onComplete={() => setCreationDone(true)} />
      ) : null}

      {currentStep ? (
        <>
          <nav className="step-rail" aria-label="Level-up steps">
            {steps.map((step) => (
              <button
                key={step.id}
                type="button"
                className="step-pip"
                aria-current={step.id === currentStep.id ? "step" : undefined}
                onClick={() => setStepId(step.id)}
              >
                {step.label}
              </button>
            ))}
          </nav>
          <p className="step-kicker">Step {stepIndex + 1} of {steps.length}</p>

          {currentStep.id === "hp" ? (
            <>
              <h3 className="step-title">Hit points</h3>
              {down ? (
                hpTaken ? <p className="guide-done">Average gain subtracted.</p> : (
                  <>
                    <p className="step-help">Remove the hit points you added at level {from}. The average was {average} (d{def.hitDie} average plus CON {fmtMod(conMod)}).{tough ? " Dwarven Toughness added 1 more." : ""}{resilienceDown ? ` Draconic Resilience added ${resilienceDown} more.` : ""} Your roll may have been different.</p>
                    <div className="pick-grid">
                      <button type="button" className="pick-card" onClick={() => { addHp(-(average + tough + resilienceDown)); moveStep(1); }}>
                        <span className="pick-kicker">Average</span>
                        <span>Subtract average gain ({average + tough + resilienceDown})</span>
                      </button>
                    </div>
                  </>
                )
              ) : from < 1 ? (
                hpTaken ? <p className="guide-done">Level 1 hit points set.</p> : (
                  <>
                    <p className="step-help">Level 1 hit points are the full d{def.hitDie} plus CON mod ({fmtMod(conMod)}) = {levelOneHp(def.hitDie, conMod)}.{tough ? ` Dwarven Toughness adds ${tough}, for ${levelOneHp(def.hitDie, conMod) + tough}.` : ""}</p>
                    <div className="pick-grid">
                      <button type="button" className="pick-card" onClick={() => { setLevelOne(levelOneHp(def.hitDie, conMod) + tough); moveStep(1); }}>
                        <span className="pick-kicker">Level 1</span>
                        <span>Set level 1 hit points ({levelOneHp(def.hitDie, conMod) + tough})</span>
                      </button>
                    </div>
                  </>
                )
              ) : hpTaken ? <p className="guide-done">Hit points added.</p> : (
                <>
                  <p className="step-help">One {def.name.toLowerCase()} hit die, d{def.hitDie} + CON mod. Average is {Math.floor(def.hitDie / 2) + 1} + CON ({fmtMod(conMod)}) = {average}.{tough ? ` Dwarven Toughness adds ${tough} more.` : ""}{resilienceUp ? ` Draconic Resilience adds ${resilienceUp} more.` : ""} A roll is at least 1 after Constitution and Dwarven Toughness.</p>
                  <div className="pick-grid">
                    <button type="button" className="pick-card" onClick={() => { if (resilienceUp) draconicHpNoted.current = true; addHp(average + tough + resilienceUp); moveStep(1); }}>
                      <span className="pick-kicker">Average</span>
                      <span>Take average ({average + tough + resilienceUp})</span>
                    </button>
                    <button type="button" className="pick-card" onClick={() => setHpDie(rollDie(def.hitDie))}>
                      <span className="pick-kicker">Roll</span>
                      <span>Roll d{def.hitDie}</span>
                      <span className="pick-note">{hpDie == null ? "Then add the roll and Constitution." : `Rolled ${hpDie}.`}</span>
                    </button>
                    {hpDie != null ? (
                      <button type="button" className="pick-card" onClick={() => { if (resilienceUp) draconicHpNoted.current = true; addHp(Math.max(1, hpDie + conMod + tough) + resilienceUp); moveStep(1); }}>
                        <span className="pick-kicker">Add the roll</span>
                        <span>Add {hpDie} + CON mod{tough ? " + Dwarven Toughness" : ""} = {Math.max(1, hpDie + conMod + tough) + resilienceUp}</span>
                      </button>
                    ) : null}
                  </div>
                </>
              )}
            </>
          ) : null}

          {currentStep.id === "scores" ? (
            <>
              <h3 className="step-title">{kind === "epic" ? "Epic Boon" : "Ability Score Improvement"}</h3>
              {down ? (
                <p className="guide-done">
                  Ability scores are left as they are.
                  {leavingIncrease
                    ? ` The increase recorded for level ${from} (${leavingIncrease.name}) stays. Scores are not subtracted.`
                    : ` If you raised them at level ${from}, remove that yourself. This guide does not guess which scores changed.`}
                </p>
              ) : asi ? <p className="guide-done">The increase for level {to} is recorded.</p> : increasePrompt === "recorded" && !showAsi ? (
                <>
                  <p className="guide-done">The increase for level {to} is already recorded{recordedIncrease ? ` (${recordedIncrease.name})` : ""}. Scores stay as they are.</p>
                  <div className="step-actions">
                    <button type="button" className="btn" onClick={() => setShowAsi(true)}>Apply another increase</button>
                  </div>
                </>
              ) : !showAsi ? (
                <>
                  <p className="step-help">Scores may already include this level&apos;s increase. Nothing is added until you say you have not taken it.</p>
                  <div className="pick-grid">
                    <button type="button" className="pick-card" onClick={() => setShowAsi(true)}>
                      <span>I have not taken this increase yet</span>
                      <span className="pick-note">Opens +2, a split, or a feat. Scores stay until you accept one.</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="step-help">+2 to one score, or +1 to two scores. You may take a feat instead and leave the scores unchanged. Scores change only if you accept one of these.</p>
                  {suggestion ? (
                    <div className="pick-grid">
                      <button type="button" className="pick-card" onClick={() => takeIncrease({ mode: "split", first: suggestion.first, second: suggestion.second })}>
                        <span className="pick-kicker">Split</span>
                        <span>Accept +1 {suggestion.first} and +1 {suggestion.second}</span>
                        <span className="pick-note">{suggestion.reason}</span>
                      </button>
                    </div>
                  ) : null}
                  <div className="pick-card is-static mt-3">
                    <span className="pick-kicker">+2</span>
                    <span>One ability, two points</span>
                      <div className="ability-board">
                        {data.abilities.map((ability) => (
                          <button
                            key={ability.key}
                            type="button"
                            className={`pick-card ability-tile${plusTwo === ability.key ? " is-selected" : ""}`}
                            aria-pressed={plusTwo === ability.key}
                            aria-label={`+2 ${ability.key}, ${ability.score} to ${Math.min(kind === "epic" ? 30 : 20, ability.score + 2)}, ${fmtMod(mod(ability.score))} to ${fmtMod(mod(Math.min(kind === "epic" ? 30 : 20, ability.score + 2)))}`}
                            onClick={() => setPlusTwo(ability.key)}
                          >
                            <span className="ability-key">{ability.key}</span>
                            <span className="ability-score">{ability.score}</span>
                            <span className="ability-mod">{fmtMod(mod(ability.score))} to {Math.min(kind === "epic" ? 30 : 20, ability.score + 2)}</span>
                          </button>
                        ))}
                      </div>
                      <div className="step-actions">
                        <button type="button" className="btn" onClick={() => takeIncrease({ mode: "plusTwo", key: plusTwo })}>Accept +2</button>
                      </div>
                  </div>
                  <div className="pick-card is-static mt-3">
                    <span className="pick-kicker">Feat</span>
                    <span>Skip scores, taking a feat</span>
                    <input
                      className="spell-name mt-3"
                      placeholder="Filter feats"
                      aria-label="Filter feats"
                      value={featQuery}
                      onChange={(event) => setFeatQuery(event.target.value)}
                    />
                    <div className="pick-scroll">
                      <div className="pick-grid">
                        {featShown.map((feat) => (
                          <button
                            key={feat.name}
                            type="button"
                            className="pick-card"
                            aria-pressed={featName === feat.name}
                            onClick={() => setFeatName(feat.name)}
                          >
                            <span>{feat.name}</span>
                            {feat.detail ? <span className="pick-note">{feat.detail}</span> : null}
                          </button>
                        ))}
                      </div>
                      {featShown.length === 0 ? <p className="guide-done">Nothing matches.</p> : null}
                    </div>
                    <div className="step-actions">
                      <button type="button" className="btn" onClick={() => takeIncrease({ mode: "feat", name: featName })}>Skip scores, taking a feat</button>
                    </div>
                  </div>
                </>
              )}
            </>
          ) : null}

          {currentStep.id === "spells" ? (
            <>
              {!down && typeof cantripNeed === "number" && cantripNeed > prevCantrips ? (
                <SpellAdder classDef={def} data={data} kind="cantrip" need={cantripNeed} suggestLevel={0} level={to} onPatch={onPatch} />
              ) : null}
              {!down && typeof preparedNeed === "number" && preparedNeed > prevPrepared ? (
                <SpellAdder classDef={def} data={data} kind="prepared" need={preparedNeed} suggestLevel={suggestLevel} level={to} onPatch={onPatch} />
              ) : null}
              {down && ((previous?.cantrips ?? 0) > (row.cantrips ?? 0) || (previous?.prepared ?? 0) > (row.prepared ?? 0)) ? (
                <p className="step-help">
                  Prepared allowance {previous?.prepared ?? "—"} → {row.prepared ?? "—"}. Cantrips {previous?.cantrips ?? "—"} → {row.cantrips ?? "—"}. Remove the class spells you added at level {from}. Spells already on the sheet are not deleted unless they were saved by this guide at the level you are leaving.
                </p>
              ) : null}
              {down && removedSpells.length ? (
                <div className="pick-grid">
                  {removedSpells.map((pick) => (
                    <button
                      key={`${pick.kind}-${pick.name}`}
                      type="button"
                      className="pick-card"
                      onClick={() => onPatch((draft) => {
                        const list = pick.kind === "cantrip" ? "cantrips" : "prepared";
                        const index = (draft[list] || []).findIndex((card) => (card.name || "").toLowerCase() === pick.name.toLowerCase());
                        if (index >= 0) draft[list].splice(index, 1);
                        const next = ensureChoices(draft);
                        next.picks[pick.kind === "cantrip" ? "addedCantrips" : "addedPrepared"] = (next.picks[pick.kind === "cantrip" ? "addedCantrips" : "addedPrepared"] || []).filter((item) => item.name !== pick.name || item.gainedAt !== from);
                      })}
                    >
                      <span className="pick-kicker">Remove</span>
                      <span>Remove {pick.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {down && removedSpells.length === 0 && !((previous?.cantrips ?? 0) > (row.cantrips ?? 0) || (previous?.prepared ?? 0) > (row.prepared ?? 0)) ? (
                <p className="guide-done">No spells from this guide to remove.</p>
              ) : null}
            </>
          ) : null}

          {currentStep.id === "slots" ? (
            <>
              <h3 className="step-title">Spell slots</h3>
              {showSlots ? (
                <>
                  <p className="step-help">{row.pact ? `Pact slots become ${row.pact.count} of level ${row.pact.slotLevel}. Other slot tiers stay.` : "Raise totals to the table. Used pips stay."}</p>
                  <div className="pick-grid">
                    <button type="button" className="pick-card" onClick={() => { onPatch((draft) => { draft.slots = raiseSlots(Array.isArray(draft.slots) ? draft.slots : normalizeSlots(draft.slots), previous, row); }); setSlotsDone(true); moveStep(1); }}>
                      <span>Raise slot totals</span>
                    </button>
                  </div>
                </>
              ) : slotsDone ? <p className="guide-done">Slot totals raised.</p> : (
                <SlotLower def={def} data={data} fromRowLevel={from} toRowLevel={to} onPatch={onPatch} />
              )}
            </>
          ) : null}

          {currentStep.id === "choices" ? (
            <>
              {!down && choicesNow.length ? choicesNow.slice(0, 1).map((choice) => (
                <ChoiceBlock
                  key={choice.id}
                  def={def}
                  choice={choice}
                  data={data}
                  level={to}
                  onPatch={onPatch}
                  afterSave={(draft, saved) => {
                    if (saved.storage !== "subclass" || draconicHpNoted.current) return;
                    const bonus = draconicResilienceHp(readChoices(draft.choices).subclass, to);
                    if (!bonus) return;
                    draconicHpNoted.current = true;
                    draft.vitals.hpMax = Math.max(0, draft.vitals.hpMax + bonus);
                    draft.vitals.hpCur = Math.max(0, draft.vitals.hpCur + bonus);
                  }}
                />
              )) : null}
              {!down && choicesNow.length === 0 ? <p className="guide-done">Those choices are saved.</p> : null}
              {!down && choicesNow.length > 1 ? <p className="guide-done">{choicesNow.length - 1} more after this one.</p> : null}
              {down && leaving.length ? (
                <div className="pick-grid">
                  {leaving.map(({ choice, pick }) => (
                    <button
                      key={`${choice.id}-${pick.name}`}
                      type="button"
                      className="pick-card"
                      onClick={() => onPatch((draft) => {
                        const next = ensureChoices(draft);
                        removeGained(next, choice, pick.name, from);
                        if (choice.storage === "expertise") {
                          const skill = draft.skills.find((row) => row.name.toLowerCase() === pick.name.toLowerCase());
                          if (skill && !next.expertise.some((item) => item.name.toLowerCase() === pick.name.toLowerCase())) skill.expertise = false;
                        }
                        if (choice.id === "primalKnowledge" || choice.id === "bonusSkills") {
                          const skill = draft.skills.find((row) => row.name.toLowerCase() === pick.name.toLowerCase());
                          if (skill) skill.proficient = false;
                        }
                      })}
                    >
                      <span className="pick-kicker">Remove</span>
                      <span>Remove {pick.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {down && leaving.length === 0 ? <p className="guide-done">No choices from this level to remove.</p> : null}
            </>
          ) : null}

          {currentStep.id === "also" ? (
            <>
              <h3 className="step-title">Also at this level</h3>
              {proficiencyDrop || proficiencyRaise ? (
                <div className="pick-grid">
                  <button type="button" className="pick-card" onClick={() => onPatch((draft) => { draft.vitals.prof = row.proficiency; })}>
                    <span>Set proficiency to +{row.proficiency}</span>
                  </button>
                </div>
              ) : (
                <p className="guide-done">{proficiencyLine}</p>
              )}
              {resources.length ? (
                <div className="pick-grid">
                  {resources.map((resource) => (
                    <div key={resource.name} className="pick-card is-static">
                      <span>{resource.name}</span>
                      <span className="pick-note">{resource.from} → {resource.to}. {resource.tip}</span>
                      {resource.name === "Sorcery Points" && !down && sorcery != null && data.vitals.sorceryPoints !== sorcery ? (
                        <button type="button" className="btn mt-3" onClick={() => onPatch((draft) => { draft.vitals.sorceryPoints = sorcery; })}>Set sorcery points to {sorcery}</button>
                      ) : null}
                      {resource.name === "Sorcery Points" && down && oldSorcery != null && data.vitals.sorceryPoints === oldSorcery ? (
                        <button type="button" className="btn mt-3" onClick={() => onPatch((draft) => { draft.vitals.sorceryPoints = sorcery ?? undefined; })}>
                          {sorcery == null ? "Clear sorcery points" : `Set sorcery points to ${sorcery}`}
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {features.length ? (
                <div className="pick-grid">
                  {features.map((feature) => (
                    <div key={feature.name} className="pick-card is-static">
                      <span>{feature.name}{down ? " — remove this trait note if you added it at this level." : ""}</span>
                      {feature.nextStep ? <span className="pick-note">{feature.nextStep}</span> : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {speciesEvent ? (
                <div className="pick-grid">
                  <div className="pick-card is-static">
                    <span className="pick-kicker">{speciesNow?.name}</span>
                    <span>{speciesEvent.title}</span>
                    <span className="pick-note">{speciesEvent.body}</span>
                    {speciesEvent.spells.length ? (
                      <button
                        type="button"
                        className="btn mt-3"
                        onClick={() => onPatch((draft) => {
                          const ability = readChoices(draft.choices).speciesSpellAbility;
                          const casting = ability === "INT" || ability === "WIS" || ability === "CHA" ? ability : def.spellcastingAbility;
                          for (const spell of speciesEvent.spells) {
                            const list = spell.list === "cantrips" ? "cantrips" : "prepared";
                            const cards = Array.isArray(draft[list]) ? draft[list] : [];
                            if (cards.some((card) => (card.name || "").toLowerCase() === spell.name.toLowerCase())) continue;
                            const card = makeSpellCard(spell.name, spell.tag, spell.level, draft.abilities, Number(draft.vitals.prof) || 0, casting);
                            if (!card) continue;
                            card.tag = spell.tag;
                            draft[list] = [...cards, card as SpellCard];
                          }
                        })}
                      >
                        Add {speciesEvent.spells.map((spell) => spell.name).join(", ")}
                      </button>
                    ) : null}
                    {speciesEvent.trait && data.traits.some((trait) => trait.title.toLowerCase() === speciesEvent.trait?.title.toLowerCase()) ? (
                      <p className="guide-done">Already on the sheet.</p>
                    ) : null}
                    {speciesEvent.trait && !data.traits.some((trait) => trait.title.toLowerCase() === speciesEvent.trait?.title.toLowerCase()) ? (
                      <button
                        type="button"
                        className="btn mt-3"
                        onClick={() => onPatch((draft) => {
                          const trait = speciesEvent.trait;
                          if (!trait) return;
                          if ((draft.traits || []).some((row) => row.title.toLowerCase() === trait.title.toLowerCase())) return;
                          draft.traits = [...(draft.traits || []), { title: trait.title, body: trait.body, source: `species:${speciesNow?.id || ""}` }];
                        })}
                      >
                        Write {speciesEvent.trait.title}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {lineageNote ? <p className="guide-done">Removed {lineageNote}. Those lineage spells were gained at level {from}.</p> : null}
              {!down && milestones ? <p className="guide-done">Next milestones. {milestones}</p> : null}
            </>
          ) : null}

          <div className="step-actions">
            {stepIndex > 0 ? <button type="button" className="btn" onClick={() => moveStep(-1)}>Back</button> : null}
            {stepIndex < steps.length - 1 ? <button type="button" className="btn" onClick={() => moveStep(1)}>Next</button> : null}
            <button type="button" className="btn" onClick={onClose}>Close</button>
          </div>
        </>
      ) : (
        <div className="step-actions">
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
      )}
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
    <div>
      {plan.notes.map((note) => <p key={note} className="step-help">{note}</p>)}
      {plan.changed ? (
        <div className="pick-grid">
          <button type="button" className="pick-card" onClick={() => onPatch((draft) => {
            const current = Array.isArray(draft.slots) ? draft.slots : normalizeSlots(draft.slots);
            draft.slots = lowerSlots(current, fromRow, toRow).slots;
          })}>
            <span>Lower slot totals</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
