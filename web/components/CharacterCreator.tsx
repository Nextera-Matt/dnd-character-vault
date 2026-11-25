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
  attackForWeapon,
  creationProfile,
  levelOneFeatureNotes,
  mergeLevelOneTraits,
  rollAbilitySet,
  standardArray,
  suggestedPlacement,
  type StartingOption,
} from "@/lib/creation";
import { LANGUAGE_LIST, SKILL_LIST, fmtMod, mod } from "@/lib/sheet";
import type { CharacterData } from "@/lib/types";

const CREATION_STEPS = [
  { id: "scores", label: "Scores" },
  { id: "skills", label: "Skills" },
  { id: "languages", label: "Languages" },
  { id: "features", label: "Features" },
  { id: "gear", label: "Gear" },
] as const;

type StepId = (typeof CREATION_STEPS)[number]["id"];

export function CharacterCreator({
  data,
  classDef,
  onPatch,
  onComplete,
}: {
  data: CharacterData;
  classDef: ClassDef;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
  onComplete?: () => void;
}) {
  const profile = creationProfile(classDef.id);
  const [pool, setPool] = useState<number[] | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [armed, setArmed] = useState<number | null>(null);
  const [scoresDone, setScoresDone] = useState(false);
  const [scoreNote, setScoreNote] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [skillsDone, setSkillsDone] = useState(false);
  const [langs, setLangs] = useState<string[]>(profile?.languages || []);
  const [typedLang, setTypedLang] = useState("");
  const [langsDone, setLangsDone] = useState(false);
  const [featuresDone, setFeaturesDone] = useState(false);
  const [gearDone, setGearDone] = useState("");
  const [step, setStep] = useState(0);
  const [continued, setContinued] = useState(false);

  if (!profile) return null;
  const kit = profile;
  const finished = scoresDone && skillsDone && langsDone && featuresDone && Boolean(gearDone);
  if (finished && continued) {
    return <p className="guide-done">Creation is on the sheet.</p>;
  }

  const skillOptions = kit.skills.length > 0 ? kit.skills : SKILL_LIST;
  const assignment = pool ? assignmentFromSlots(pool, slots) : null;
  const saves = kit.saves.map((key) => ABILITY_LABEL[key]).join(" and ");
  const current = CREATION_STEPS[Math.min(step, CREATION_STEPS.length - 1)];
  const done: Record<StepId, boolean> = {
    scores: scoresDone,
    skills: skillsDone,
    languages: langsDone,
    features: featuresDone,
    gear: Boolean(gearDone),
  };
  const languageChoices = [
    ...kit.languages,
    ...LANGUAGE_LIST.filter((name) => name !== "Common" && !kit.languages.some((lang) => lang.toLowerCase() === name.toLowerCase())),
  ];

  function advance() {
    setStep((currentStep) => Math.min(CREATION_STEPS.length - 1, currentStep + 1));
  }

  function openPool(next: number[]) {
    setPool(next);
    setSlots(next.map(() => ""));
    setArmed(null);
    setScoreNote("");
  }

  function placeOn(key: string) {
    if (armed == null) {
      const index = slots.findIndex((slot) => slot === key);
      if (index >= 0) {
        setSlots((currentSlots) => currentSlots.map((value, i) => (i === index ? "" : value)));
        setArmed(index);
      }
      setScoreNote("");
      return;
    }
    setSlots((currentSlots) => {
      const next = currentSlots.map((value) => (value === key ? "" : value));
      next[armed] = key;
      return next;
    });
    setArmed(null);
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
    advance();
  }

  function keepDefaults() {
    onPatch((draft) => {
      draft.abilities = applySavingThrows(draft.abilities, kit.saves);
    });
    setScoresDone(true);
    setScoreNote("");
    advance();
  }

  function toggleSkill(name: string) {
    setSkills((currentSkills) => {
      const has = currentSkills.some((item) => item.toLowerCase() === name.toLowerCase());
      if (has) return currentSkills.filter((item) => item.toLowerCase() !== name.toLowerCase());
      if (currentSkills.length >= kit.skillCount) return currentSkills;
      return [...currentSkills, name];
    });
  }

  function toggleLang(name: string) {
    setLangs((currentLangs) => {
      const has = currentLangs.some((item) => item.toLowerCase() === name.toLowerCase());
      if (has) return currentLangs.filter((item) => item.toLowerCase() !== name.toLowerCase());
      return [...currentLangs, name];
    });
  }

  return (
    <div className="guide-flow mt-4 border-t border-[var(--hairline)] pt-3">
      <nav className="step-rail" aria-label="Creation steps">
        {CREATION_STEPS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className={`step-pip${done[item.id] ? " is-done" : ""}`}
            aria-current={item.id === current.id ? "step" : undefined}
            onClick={() => setStep(index)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <p className="step-kicker">Step {step + 1} of {CREATION_STEPS.length} · New {classDef.name}</p>
      <h3 className="step-title">{current.label}</h3>

      {current.id === "scores" ? (
        scoresDone ? (
          <p className="guide-done">Scores saved ({data.abilities.map((ability) => `${ability.key} ${ability.score}`).join(", ")}). {saves} saving throws are marked.</p>
        ) : (
          <>
            <p className="step-help">
              Primary ability: {classDef.primaryAbilityText}. Place the highest score there if you want the suggested spread. Nothing is written until you accept it.
            </p>
            {pool ? (
              <>
                <p className="step-help">
                  {armed == null ? "Choose a number, then place it on an ability." : `Placing ${pool[armed]}. Choose an ability. Click a filled ability to pick that number back up.`}
                </p>
                <div className="chip-row" aria-label="Scores left to place">
                  {slots.map((slot, index) => slot ? null : (
                    <button
                      key={`${pool[index]}-${index}`}
                      type="button"
                      className={`score-chip${armed === index ? " is-armed" : ""}`}
                      aria-pressed={armed === index}
                      aria-label={`Place ${pool[index]}`}
                      onClick={() => {
                        setArmed((currentArmed) => (currentArmed === index ? null : index));
                        setScoreNote("");
                      }}
                    >
                      {pool[index]}
                    </button>
                  ))}
                </div>
                {slots.every(Boolean) ? <p className="guide-done">All six numbers are placed.</p> : null}
                <div className="ability-board">
                  {ABILITY_ORDER.map((key) => {
                    const index = slots.findIndex((slot) => slot === key);
                    const score = index >= 0 && pool ? pool[index] : null;
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`pick-card ability-tile${score != null ? " is-selected" : ""}`}
                        aria-label={score == null ? `${ABILITY_LABEL[key]}, empty` : `${ABILITY_LABEL[key]}, ${score}, ${fmtMod(mod(score))}`}
                        onClick={() => placeOn(key)}
                      >
                        <span className="ability-key">{key}</span>
                        <span className="ability-score">{score == null ? "—" : score}</span>
                        <span className="ability-mod">{score == null ? "Place" : fmtMod(mod(score))}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="step-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setSlots(suggestedPlacement(classDef.primaryAbilities, pool));
                      setArmed(null);
                      setScoreNote("Suggestion filled in. Accept it, or move the numbers first.");
                    }}
                  >
                    Suggest a placement
                  </button>
                  <button type="button" className="btn" onClick={acceptScores}>
                    Accept these scores
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setPool(null);
                      setSlots([]);
                      setArmed(null);
                      setScoreNote("");
                    }}
                  >
                    Start over
                  </button>
                </div>
              </>
            ) : (
              <div className="pick-grid">
                <button type="button" className="pick-card" onClick={() => openPool(standardArray())}>
                  <span className="pick-kicker">Array</span>
                  <span>Use the standard array</span>
                  <span className="pick-note">15, 14, 13, 12, 10, 8. You place each one.</span>
                </button>
                <button type="button" className="pick-card" onClick={() => openPool(rollAbilitySet(() => Math.random()))}>
                  <span className="pick-kicker">Dice</span>
                  <span>Roll 4d6, drop the lowest</span>
                  <span className="pick-note">Six scores. You place each one.</span>
                </button>
                <button type="button" className="pick-card" onClick={keepDefaults}>
                  <span className="pick-kicker">Plain</span>
                  <span>Keep every score at 10</span>
                  <span className="pick-note">Marks {saves} saving throws and leaves the numbers.</span>
                </button>
              </div>
            )}
            {scoreNote ? <p className="step-note">{scoreNote}</p> : null}
            {pool ? <p className="guide-done">Accepting also marks {saves} saving throws.</p> : null}
          </>
        )
      ) : null}

      {current.id === "skills" ? (
        skillsDone ? (
          <p className="guide-done">Skill proficiencies saved{skills.length ? `: ${skills.join(", ")}` : ""}.</p>
        ) : (
          <>
            <p className="step-help">
              Choose {kit.skillCount}
              {kit.skills.length === 0 ? " skills. A bard may choose any skill." : ` from the ${classDef.name} list.`} {skills.length} of {kit.skillCount} selected.
            </p>
            <div className="chip-row">
              {skillOptions.map((name) => {
                const checked = skills.some((item) => item.toLowerCase() === name.toLowerCase());
                return (
                  <button
                    key={name}
                    type="button"
                    className="pick-chip"
                    aria-pressed={checked}
                    disabled={!checked && skills.length >= kit.skillCount}
                    onClick={() => toggleSkill(name)}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
            <div className="step-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (skills.length !== kit.skillCount) return;
                  onPatch((draft) => {
                    draft.skills = applySkillProficiencies(draft.skills, skills);
                  });
                  setSkillsDone(true);
                  advance();
                }}
              >
                Save skill proficiencies
              </button>
            </div>
            {skills.length !== kit.skillCount ? <p className="guide-done">Pick {kit.skillCount} before saving.</p> : null}
          </>
        )
      ) : null}

      {current.id === "languages" ? (
        langsDone ? (
          <p className="guide-done">Languages saved. Common stays on the sheet.</p>
        ) : (
          <>
            <p className="step-help">
              Common is already on the sheet. This checkout has no background list, so a background can be added later as a trait.
              {kit.languages.length ? ` ${classDef.name} also grants ${kit.languages.join(" and ")}.` : " Add any other languages this character knows."}
            </p>
            <div className="chip-row">
              {languageChoices.map((name) => {
                const checked = langs.some((item) => item.toLowerCase() === name.toLowerCase());
                return (
                  <button key={name} type="button" className="pick-chip" aria-pressed={checked} onClick={() => toggleLang(name)}>
                    {name}
                  </button>
                );
              })}
            </div>
            <div className="step-actions">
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
            {langs.length ? <p className="guide-done">Will add: {langs.join(", ")}.</p> : null}
            <div className="step-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onPatch((draft) => {
                    draft.languages = applyLanguages(draft.languages || [], langs);
                  });
                  setLangsDone(true);
                  advance();
                }}
              >
                Save languages
              </button>
            </div>
          </>
        )
      ) : null}

      {current.id === "features" ? (
        featuresDone ? (
          <p className="guide-done">Level 1 features are on the sheet.</p>
        ) : (
          <>
            <p className="step-help">Each feature is written into traits. A subclass is not level 1.</p>
            <div className="pick-grid">
              {levelOneFeatureNotes(classDef).map((feature) => (
                <div key={feature.title} className="pick-card is-static">
                  <span>{feature.title}</span>
                  {feature.body ? <span className="pick-note">{feature.body}</span> : null}
                </div>
              ))}
            </div>
            <div className="step-actions">
              <button
                type="button"
                className="btn"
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
                  advance();
                }}
              >
                Write level 1 features
              </button>
            </div>
          </>
        )
      ) : null}

      {current.id === "gear" ? (
        <>
          <p className="step-help">
            Choose one SRD package. A gear package adds those items and its own GP. A GP option sets gold and adds no items. You do not get both.
            {scoresDone ? "" : " Set ability scores first so a weapon attack uses the right ability."}
          </p>
          <div className="pick-grid">
            {kit.options.map((option) => (
              <PackageCard
                key={option.id}
                option={option}
                selected={gearDone === option.id}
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
          {gearDone ? (
            <p className="guide-done">Starting equipment saved ({gearDone}). Weapons from that package are attacks, and those weapons and armor are equipped. The other option was not added.</p>
          ) : null}
        </>
      ) : null}

      {finished ? (
        <div className="step-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setContinued(true);
              onComplete?.();
            }}
          >
            Continue to hit points
          </button>
        </div>
      ) : null}
    </div>
  );
}

function attackNames(option: StartingOption): string[] {
  const abilities = ABILITY_ORDER.map((key) => ({ key, score: 10 }));
  const names: string[] = [];
  for (const entry of option.items) {
    const attack = attackForWeapon(entry.name, abilities, 2);
    if (!attack) continue;
    if (names.some((name) => name.toLowerCase() === attack.name.toLowerCase())) continue;
    names.push(attack.name);
  }
  return names;
}

function PackageCard({
  option,
  selected,
  disabled,
  onChoose,
}: {
  option: StartingOption;
  selected: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  const weapons = attackNames(option);
  const goldOnly = option.items.length === 0;
  return (
    <button type="button" className={`pick-card${selected ? " is-selected" : ""}`} aria-pressed={selected} disabled={disabled} onClick={onChoose}>
      <span className="pick-kicker">{goldOnly ? "Gold" : "Package"} {option.id}</span>
      <span>{option.label}</span>
      <span className="pick-note">
        {weapons.length ? `Attacks: ${weapons.join(", ")}.` : "No weapon attacks."}
        {option.note ? ` ${option.note}` : ""}
      </span>
    </button>
  );
}
