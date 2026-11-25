"use client";

import { useState } from "react";
import { ABILITY_LABEL, type ClassDef } from "@/lib/classes";
import {
  ABILITY_ORDER,
  applyLanguages,
  applySavingThrows,
  applySkillProficiencies,
  applyStartingPackage,
  assignAbilityScores,
  assignmentFromSlots,
  creationProfile,
  levelOneFeatureNotes,
  mergeLevelOneTraits,
  rollAbilitySet,
  standardArray,
  suggestedPlacement,
  type StartingOption,
} from "@/lib/creation";
import { LANGUAGE_LIST, SKILL_LIST } from "@/lib/sheet";
import type { CharacterData } from "@/lib/types";

export function CharacterCreator({
  data,
  classDef,
  onPatch,
}: {
  data: CharacterData;
  classDef: ClassDef;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
}) {
  const profile = creationProfile(classDef.id);
  const [pool, setPool] = useState<number[] | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [scoresDone, setScoresDone] = useState(false);
  const [scoreNote, setScoreNote] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [skillsDone, setSkillsDone] = useState(false);
  const [langs, setLangs] = useState<string[]>(profile?.languages || []);
  const [typedLang, setTypedLang] = useState("");
  const [langsDone, setLangsDone] = useState(false);
  const [featuresDone, setFeaturesDone] = useState(false);
  const [gearDone, setGearDone] = useState("");

  if (!profile) return null;
  const kit = profile;

  const skillOptions = kit.skills.length > 0 ? kit.skills : SKILL_LIST;
  const assignment = pool ? assignmentFromSlots(pool, slots) : null;
  const saves = kit.saves.map((key) => ABILITY_LABEL[key]).join(" and ");

  function openPool(next: number[]) {
    setPool(next);
    setSlots(next.map(() => ""));
    setScoreNote("");
  }

  function setSlot(index: number, key: string) {
    setSlots((current) => current.map((value, i) => (i === index ? key : value)));
    setScoreNote("");
  }

  function acceptScores() {
    if (!pool || !assignment) {
      setScoreNote("Assign each of the six scores once.");
      return;
    }
    onPatch((draft) => {
      const scored = assignAbilityScores(draft.abilities, assignment);
      draft.abilities = applySavingThrows(scored, kit.saves);
    });
    setScoresDone(true);
    setScoreNote("");
  }

  function keepDefaults() {
    onPatch((draft) => {
      draft.abilities = applySavingThrows(draft.abilities, kit.saves);
    });
    setScoresDone(true);
    setScoreNote("");
  }

  function toggleSkill(name: string) {
    setSkills((current) => {
      const has = current.some((item) => item.toLowerCase() === name.toLowerCase());
      if (has) return current.filter((item) => item.toLowerCase() !== name.toLowerCase());
      if (current.length >= kit.skillCount) return current;
      return [...current, name];
    });
  }

  function toggleLang(name: string) {
    setLangs((current) => {
      const has = current.some((item) => item.toLowerCase() === name.toLowerCase());
      if (has) return current.filter((item) => item.toLowerCase() !== name.toLowerCase());
      return [...current, name];
    });
  }

  return (
    <div className="mt-4 border-t border-[var(--hairline)] pt-3">
      <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold)] text-sm">New {classDef.name}</div>
      <p className="m-0 mt-1 text-[var(--ink-dim)]">
        This sheet is still blank, so creation walks the SRD steps. An existing character with scores, spells, or gear does not see this.
      </p>

      <div className="mt-3">
        <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Ability scores</div>
        {scoresDone ? (
          <p className="m-0 mt-1">
            Scores saved ({data.abilities.map((ability) => `${ability.key} ${ability.score}`).join(", ")}). {saves} saving throws are marked.
          </p>
        ) : (
          <>
            <p className="m-0 mt-1">
              Primary ability: {classDef.primaryAbilityText}. A suggested spread puts the highest score there and the next in Constitution. Nothing is written until you accept it, or you keep every score at 10.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => openPool(standardArray())}>
                Use the standard array
              </button>
              <button type="button" className="btn" onClick={() => openPool(rollAbilitySet(() => Math.random()))}>
                Roll 4d6, drop the lowest
              </button>
              <button type="button" className="btn" onClick={keepDefaults}>
                Keep every score at 10
              </button>
            </div>
            {pool ? (
              <>
                <p className="m-0 mt-2">Rolled or chosen scores: {pool.join(", ")}.</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {pool.map((score, index) => (
                    <label key={`${score}-${index}`} className="flex items-center gap-2 text-sm">
                      <span className="w-8 font-[family-name:var(--font-mono)]">{score}</span>
                      <select
                        className="min-w-0 flex-1 bg-[var(--bg-raised)] border border-[var(--hairline)] px-2 py-1"
                        aria-label={`Assign ${score}`}
                        value={slots[index] || ""}
                        onChange={(event) => setSlot(index, event.target.value)}
                      >
                        <option value="">Assign to…</option>
                        {ABILITY_ORDER.map((key) => (
                          <option key={key} value={key} disabled={slots.some((slot, slotIndex) => slot === key && slotIndex !== index)}>
                            {key} · {ABILITY_LABEL[key]}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setSlots(suggestedPlacement(classDef.primaryAbilities, pool));
                      setScoreNote("Suggestion filled in. Accept it, or change the assignments first.");
                    }}
                  >
                    Suggest a placement
                  </button>
                  <button type="button" className="btn" onClick={acceptScores}>
                    Accept these scores
                  </button>
                </div>
              </>
            ) : null}
            {scoreNote ? <p className="m-0 mt-1 text-[var(--gold)]">{scoreNote}</p> : null}
            <p className="m-0 mt-1 text-[var(--ink-dim)]">Accepting also marks {saves} saving throws.</p>
          </>
        )}
      </div>

      <div className="mt-3">
        <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Skills</div>
        {skillsDone ? (
          <p className="m-0 mt-1">Skill proficiencies saved{skills.length ? `: ${skills.join(", ")}` : ""}.</p>
        ) : (
          <>
            <p className="m-0 mt-1">
              Choose {kit.skillCount}
              {kit.skills.length === 0 ? " skills. A bard may choose any skill." : ` from the ${classDef.name} list.`} {skills.length} of {kit.skillCount} selected.
            </p>
            <div className="choice-options mt-2 max-h-48 border border-[var(--hairline)] p-2">
              {skillOptions.map((name) => {
                const checked = skills.some((item) => item.toLowerCase() === name.toLowerCase());
                return (
                  <label key={name} className="choice-option flex items-center gap-2 py-1 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && skills.length >= kit.skillCount}
                      onChange={() => toggleSkill(name)}
                    />
                    <span>{name}</span>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              className="btn mt-2"
              onClick={() => {
                if (skills.length !== kit.skillCount) return;
                onPatch((draft) => {
                  draft.skills = applySkillProficiencies(draft.skills, skills);
                });
                setSkillsDone(true);
              }}
            >
              Save skill proficiencies
            </button>
            {skills.length !== kit.skillCount ? (
              <p className="m-0 mt-1 text-[var(--ink-dim)]">Pick {kit.skillCount} before saving.</p>
            ) : null}
          </>
        )}
      </div>

      <div className="mt-3">
        <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Languages</div>
        {langsDone ? (
          <p className="m-0 mt-1">Languages saved. Common stays on the sheet.</p>
        ) : (
          <>
            <p className="m-0 mt-1">
              Common is already on the sheet. This checkout has no background list, so a background can be added later as a trait. Type any languages it grants.
              {kit.languages.length ? ` ${classDef.name} also grants ${kit.languages.join(" and ")}.` : ""}
            </p>
            {kit.languages.map((name) => (
              <label key={name} className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={langs.some((item) => item.toLowerCase() === name.toLowerCase())} onChange={() => toggleLang(name)} />
                <span>{name}</span>
              </label>
            ))}
            <div className="mt-2 flex flex-wrap gap-2">
              <select
                className="bg-[var(--bg-raised)] border border-[var(--hairline)] px-2 py-1 text-sm"
                aria-label="Language from the SRD list"
                value=""
                onChange={(event) => {
                  if (event.target.value) toggleLang(event.target.value);
                }}
              >
                <option value="">Add a language from the list</option>
                {LANGUAGE_LIST.filter((name) => name !== "Common").map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <input
                className="spell-name min-w-[12rem] flex-1"
                aria-label="Type a language"
                placeholder="Or type a language"
                value={typedLang}
                onChange={(event) => setTypedLang(event.target.value)}
              />
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const name = typedLang.trim();
                  if (!name) return;
                  toggleLang(name);
                  setTypedLang("");
                }}
              >
                Add typed language
              </button>
            </div>
            {langs.length ? <p className="m-0 mt-1">Will add: {langs.join(", ")}.</p> : null}
            <button
              type="button"
              className="btn mt-2"
              onClick={() => {
                onPatch((draft) => {
                  draft.languages = applyLanguages(draft.languages || [], langs);
                });
                setLangsDone(true);
              }}
            >
              Save languages
            </button>
          </>
        )}
      </div>

      <div className="mt-3">
        <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Level 1 features</div>
        {featuresDone ? (
          <p className="m-0 mt-1">Level 1 features are in the trait list. Subclass comes later. The pickers below are the choices those features ask for.</p>
        ) : (
          <>
            <p className="m-0 mt-1">
              {levelOneFeatureNotes(classDef).map((feature) => feature.title).join(", ")}. Each one is a short reminder in traits. A subclass is not level 1.
            </p>
            <button
              type="button"
              className="btn mt-2"
              onClick={() => {
                const notes = levelOneFeatureNotes(classDef);
                onPatch((draft) => {
                  draft.traits = mergeLevelOneTraits(draft.traits || [], notes);
                  const granted = notes
                    .map((feature) => feature.title)
                    .filter((title) => kit.languages.some((lang) => lang.toLowerCase() === title.toLowerCase()));
                  if (granted.length) draft.languages = applyLanguages(draft.languages || [], granted);
                });
                setFeaturesDone(true);
              }}
            >
              Write level 1 features
            </button>
          </>
        )}
      </div>

      <div className="mt-3">
        <div className="font-[family-name:var(--font-cinzel)] text-[var(--gold-dim)] text-xs tracking-[0.08em] uppercase">Starting equipment</div>
        {gearDone ? (
          <p className="m-0 mt-1">Starting equipment saved ({gearDone}). Weapons from that package are attacks, and those weapons and armor are equipped. The other option was not added.</p>
        ) : (
          <>
            <p className="m-0 mt-1">
              Choose one SRD package. A gear package adds those items and its own GP. A GP option sets gold and adds no items. You do not get both.
              {scoresDone ? "" : " Set ability scores first so a weapon attack uses the right ability."}
            </p>
            <div className="mt-2 flex flex-col gap-2">
              {kit.options.map((option) => (
                <PackageButton
                  key={option.id}
                  option={option}
                  disabled={!scoresDone}
                  onChoose={() => {
                    onPatch((draft) => {
                      const prof = Number(draft.vitals.prof);
                      const result = applyStartingPackage(option, draft.abilities, Number.isFinite(prof) ? prof : 2);
                      draft.gear = result.gear;
                      draft.attacks = result.attacks;
                      draft.vitals.gold = result.gold;
                    });
                    setGearDone(option.id);
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PackageButton({
  option,
  disabled,
  onChoose,
}: {
  option: StartingOption;
  disabled: boolean;
  onChoose: () => void;
}) {
  const kind = option.items.length === 0 ? "GP only" : "Gear package";
  return (
    <div>
      <button type="button" className="btn" disabled={disabled} onClick={onChoose}>
        {kind} {option.id}: {option.label}
      </button>
      {option.note ? <p className="m-0 mt-1 text-[var(--ink-dim)]">{option.note}</p> : null}
    </div>
  );
}
