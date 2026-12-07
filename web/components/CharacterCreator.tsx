"use client";

import { useState } from "react";
import { ABILITY_LABEL, classById, classCatalog, featChoices, readChoices, type CharacterChoices, type ClassDef } from "@/lib/classes";
import {
  ABILITY_ORDER,
  applyCreationArmorClass,
  applyLanguages,
  applySavingThrows,
  applySkillProficiencies,
  applyStartingPackage,
  assignAbilityScores,
  assignmentFromSlots,
  attackForWeapon,
  acceptCharacterName,
  classSkillOffer,
  creationProfile,
  finishedCharacterName,
  levelOneFeatureNotes,
  mergeLevelOneTraits,
  rollAbilitySet,
  standardArray,
  suggestedPlacement,
  type StartingOption,
} from "@/lib/creation";
import { LANGUAGE_LIST, SKILL_LIST, fmtMod, mod } from "@/lib/sheet";
import {
  applySpeciesGrants,
  lineageOption,
  nextCreationStep,
  originFeatNames,
  resolveSpeciesGrants,
  speciesById,
  speciesCatalog,
  speciesClassSubtitle,
  speciesGrantBlockers,
  wizardCantripNames,
  type SpeciesBuild,
  type SpeciesDef,
} from "@/lib/species";
import {
  GAMING_SETS,
  applyBackgroundGrants,
  backgroundById,
  backgroundCatalog,
  backgroundOption,
  bumpedScores,
  scoreBumpBlockers,
  type ScoreBump,
} from "@/lib/backgrounds";
import type { CharacterData } from "@/lib/types";

function stepsFor(species: SpeciesDef | undefined, build: SpeciesBuild): { id: string; label: string }[] {
  const steps = [{ id: "species", label: "Name" }];
  if (species?.size === "choice") steps.push({ id: "size", label: "Size" });
  if (species?.lineage) steps.push({ id: "lineage", label: species.lineage.label });
  if (species?.spellAbility) steps.push({ id: "casting", label: "Casting" });
  if (species?.skill) steps.push({ id: "speciesSkill", label: "Species skill" });
  if (species?.feat) steps.push({ id: "feat", label: "Feat" });
  if (build.feat === "Skilled") steps.push({ id: "featSkills", label: "Skilled" });
  if (species?.lineage && lineageOption(species, build.lineageId || "")?.cantripChoice) steps.push({ id: "cantrip", label: "Cantrip" });
  steps.push(
    { id: "background", label: "Background" },
    { id: "class", label: "Class" },
    { id: "scores", label: "Scores" },
    { id: "grants", label: "Grants" },
    { id: "skills", label: "Skills" },
    { id: "languages", label: "Languages" },
    { id: "features", label: "Features" },
    { id: "gear", label: "Gear" },
  );
  return steps;
}

export function CharacterCreator({
  data,
  classDef,
  onPatch,
  onComplete,
}: {
  data: CharacterData;
  classDef?: ClassDef;
  onPatch: (mutator: (draft: CharacterData) => void) => void;
  onComplete?: () => void;
}) {
  const saved = readChoices(data.choices);
  const [speciesId, setSpeciesId] = useState(saved.species);
  const [size, setSize] = useState(saved.speciesSize);
  const [lineageId, setLineageId] = useState(saved.speciesLineage);
  const [spellAbility, setSpellAbility] = useState(saved.speciesSpellAbility);
  const [speciesSkill, setSpeciesSkill] = useState(saved.speciesSkills[0] || "");
  const [feat, setFeat] = useState(saved.speciesFeat);
  const [featSkills, setFeatSkills] = useState<string[]>(saved.speciesFeatSkills);
  const [lineageCantrip, setLineageCantrip] = useState(saved.speciesCantrip || "Prestidigitation");
  const [grantsDone, setGrantsDone] = useState(saved.speciesGranted);
  const [classId, setClassId] = useState(saved.classId || classDef?.id || "");
  const [pool, setPool] = useState<number[] | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [armed, setArmed] = useState<number | null>(null);
  const [scoresDone, setScoresDone] = useState(false);
  const [scoreNote, setScoreNote] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [skillsDone, setSkillsDone] = useState(false);
  const [langs, setLangs] = useState<string[]>(() => creationProfile(saved.classId || classDef?.id || "")?.languages || []);
  const [typedLang, setTypedLang] = useState("");
  const [langsDone, setLangsDone] = useState(false);
  const [featuresDone, setFeaturesDone] = useState(false);
  const [backgroundId, setBackgroundId] = useState(saved.background);
  const [backgroundTool, setBackgroundTool] = useState(saved.backgroundTool);
  const [bumpMode, setBumpMode] = useState<ScoreBump["mode"]>(saved.backgroundMode);
  const [plusTwo, setPlusTwo] = useState(saved.backgroundPlusTwo);
  const [plusOne, setPlusOne] = useState(saved.backgroundPlusOne);
  const [classGear, setClassGear] = useState("");
  const [backgroundGear, setBackgroundGear] = useState<"A" | "B" | "">(saved.backgroundPackage === "A" || saved.backgroundPackage === "B" ? saved.backgroundPackage : "");
  const [name, setName] = useState(() => finishedCharacterName(data.charName) || "");
  const [savedName, setSavedName] = useState(() => finishedCharacterName(data.charName) || "");
  const [nameNote, setNameNote] = useState("");
  const [stepId, setStepId] = useState(() => {
    const resume = nextCreationStep({
      speciesId: saved.species,
      size: saved.speciesSize,
      lineageId: saved.speciesLineage,
      spellAbility: saved.speciesSpellAbility,
      skill: saved.speciesSkills[0] || "",
      feat: saved.speciesFeat,
      featSkills: saved.speciesFeatSkills,
      lineageCantrip: saved.speciesCantrip,
    }, saved.classId || classDef?.id || "", saved.speciesGranted, saved.background);
    return finishedCharacterName(data.charName) ? resume : "species";
  });
  const [continued, setContinued] = useState(false);

  const species = speciesById(speciesId);
  const background = backgroundById(backgroundId);
  const bump: ScoreBump = { mode: bumpMode, plusTwo, plusOne };
  const chosenClass = classDef || classById(classId);
  const profile = chosenClass ? creationProfile(chosenClass.id) : undefined;
  const build: SpeciesBuild = { speciesId, size, lineageId, spellAbility, skill: speciesSkill, feat, featSkills, lineageCantrip };
  const steps = stepsFor(species, build);
  const current = steps.find((step) => step.id === stepId) || steps[0];
  const preview = resolveSpeciesGrants(build);
  const blockers = speciesGrantBlockers(build);
  const finished = Boolean(chosenClass && profile && background && scoresDone && grantsDone && skillsDone && langsDone && featuresDone && classGear && backgroundGear);
  if (finished && continued) return <p className="guide-done">Creation is on the sheet.</p>;

  const kit = profile;
  const offer = kit && preview ? classSkillOffer(kit, [...preview.skills.map((skill) => skill.name), ...(background?.skills || [])]) : null;
  const saves = kit ? kit.saves.map((key) => ABILITY_LABEL[key]).join(" and ") : "";
  const assignment = pool ? assignmentFromSlots(pool, slots) : null;
  const languageChoices = [
    ...(kit?.languages || []),
    ...LANGUAGE_LIST.filter((name) => name !== "Common" && !(kit?.languages || []).some((lang) => lang.toLowerCase() === name.toLowerCase())),
  ];
  const originFeats = featChoices("asi").filter((item) => item.category === "Origin" && originFeatNames().some((name) => name.toLowerCase() === item.name.toLowerCase()));
  const typedName = finishedCharacterName(name);
  const who = typedName || [species?.name, chosenClass?.name].filter(Boolean).join(" ") || "character";

  function commitName(): string | null {
    const accepted = finishedCharacterName(name);
    if (!accepted) {
      setNameNote('Type a name before the next step. "Character" and a blank name stay here.');
      setStepId("species");
      return null;
    }
    if (savedName !== accepted) {
      onPatch((draft) => {
        acceptCharacterName(draft, name);
      });
      setSavedName(accepted);
    }
    setNameNote("");
    return accepted;
  }

  function go(from: string, nextBuild: SpeciesBuild) {
    const list = stepsFor(speciesById(nextBuild.speciesId), nextBuild);
    const index = list.findIndex((step) => step.id === from);
    const next = list[index + 1];
    if (next) setStepId(next.id);
  }

  function writeChoices(mutator: (choices: CharacterChoices) => void, speciesName?: string, className?: string) {
    onPatch((draft) => {
      const choices = readChoices(draft.choices);
      mutator(choices);
      draft.choices = choices;
      if (speciesName !== undefined || className !== undefined) {
        const speciesLabel = speciesName !== undefined ? speciesName : (speciesById(choices.species)?.name || "");
        const classLabel = className !== undefined ? className : (classById(choices.classId)?.name || "");
        draft.subtitle = speciesClassSubtitle(draft.subtitle, speciesLabel, classLabel);
      }
    });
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
    if (!pool || !assignment || !kit || !background) {
      setScoreNote(!kit ? "Choose a class before scores." : !background ? "Choose a background before scores." : "Assign each of the six scores once.");
      return;
    }
    const blockers = scoreBumpBlockers(background, bump);
    if (blockers.length) {
      setScoreNote(blockers.join(" "));
      return;
    }
    onPatch((draft) => {
      const scored = bumpedScores(assignAbilityScores(draft.abilities, assignment), background, bump);
      draft.abilities = applySavingThrows(scored, kit.saves);
      const choices = readChoices(draft.choices);
      choices.backgroundMode = bump.mode === "even" ? "even" : "split";
      choices.backgroundPlusTwo = bump.mode === "split" ? plusTwo.toUpperCase() : "";
      choices.backgroundPlusOne = bump.mode === "split" ? plusOne.toUpperCase() : "";
      draft.choices = choices;
    });
    setScoresDone(true);
    setScoreNote("");
    go("scores", build);
  }

  function keepDefaults() {
    if (!kit || !background) return;
    const blockers = scoreBumpBlockers(background, bump);
    if (blockers.length) {
      setScoreNote(blockers.join(" "));
      return;
    }
    onPatch((draft) => {
      draft.abilities = applySavingThrows(bumpedScores(draft.abilities, background, bump), kit.saves);
      const choices = readChoices(draft.choices);
      choices.backgroundMode = bump.mode === "even" ? "even" : "split";
      choices.backgroundPlusTwo = bump.mode === "split" ? plusTwo.toUpperCase() : "";
      choices.backgroundPlusOne = bump.mode === "split" ? plusOne.toUpperCase() : "";
      draft.choices = choices;
    });
    setScoresDone(true);
    setScoreNote("");
    go("scores", build);
  }

  function writeGear(nextClass: string, nextBackground: "" | "A" | "B") {
    if (!kit || !background) return;
    const packs = [
      kit.options.find((option) => option.id === nextClass),
      nextBackground ? backgroundOption(background, nextBackground) : undefined,
    ].filter((option): option is StartingOption => Boolean(option));
    if (!packs.length) return;
    onPatch((draft) => {
      const prof = Number(draft.vitals.prof);
      const proficiency = Number.isFinite(prof) ? prof : 2;
      const gear: CharacterData["gear"] = [];
      const attacks: CharacterData["attacks"] = [];
      let gold = 0;
      for (const option of packs) {
        const result = applyStartingPackage(option, draft.abilities, proficiency);
        gear.push(...result.gear);
        for (const attack of result.attacks) {
          if (!attacks.some((row) => row.name.toLowerCase() === attack.name.toLowerCase())) attacks.push(attack);
        }
        gold += result.gold;
      }
      draft.gear = gear;
      draft.attacks = attacks;
      draft.vitals.gold = gold;
      if (nextBackground) {
        const choices = readChoices(draft.choices);
        choices.backgroundPackage = nextBackground;
        draft.choices = choices;
      }
    });
  }

  function toggleSkill(name: string) {
    if (!offer) return;
    if (offer.grantedOnList.some((skill) => skill.toLowerCase() === name.toLowerCase())) return;
    setSkills((currentSkills) => {
      const has = currentSkills.some((item) => item.toLowerCase() === name.toLowerCase());
      if (has) return currentSkills.filter((item) => item.toLowerCase() !== name.toLowerCase());
      if (currentSkills.length >= offer.count) return currentSkills;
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

  function toggleFeatSkill(name: string) {
    setFeatSkills((currentSkills) => {
      const has = currentSkills.some((item) => item.toLowerCase() === name.toLowerCase());
      if (has) return currentSkills.filter((item) => item.toLowerCase() !== name.toLowerCase());
      if (currentSkills.length >= 3) return currentSkills;
      if (speciesSkill.toLowerCase() === name.toLowerCase()) return currentSkills;
      return [...currentSkills, name];
    });
  }

  return (
    <div className="guide-flow mt-4 border-t border-[var(--hairline)] pt-3">
      <nav className="step-rail" aria-label="Creation steps">
        {steps.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`step-pip${item.id === "grants" && grantsDone ? " is-done" : ""}`}
            aria-current={item.id === current.id ? "step" : undefined}
            onClick={() => {
              if (item.id !== "species" && !commitName()) return;
              setStepId(item.id);
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <p className="step-kicker">Step {steps.findIndex((step) => step.id === current.id) + 1} of {steps.length} · New {who}</p>
      <h3 className="step-title">{current.id === "species" ? "Name and species" : current.label}</h3>

      {current.id === "species" ? (
        <>
          <p className="step-help">Start with the name, then the species, before class, scores, skills, or gear. Species sets size, speed, traits, senses, and any skill the species text actually grants. Nothing from the species is written until you accept the grants.</p>
          <label className="mt-4 block">
            <span className="step-kicker">Name</span>
            <input
              className="display-name mt-1 block w-full border-0 border-b border-[var(--hairline)] bg-transparent py-2 text-[clamp(1.8rem,5vw,2.75rem)] leading-tight outline-none placeholder:text-[var(--ink-dim)] focus:border-[var(--gold)]"
              aria-label="Character name"
              placeholder="Character"
              autoComplete="off"
              maxLength={80}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameNote("");
              }}
            />
          </label>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                commitName();
              }}
            >
              Save name
            </button>
          </div>
          {nameNote ? <p className="step-note">{nameNote}</p> : null}
          <div className="pick-grid">
            {speciesCatalog().map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`pick-card${speciesId === entry.id ? " is-selected" : ""}`}
                aria-pressed={speciesId === entry.id}
                onClick={() => {
                  setSpeciesId(entry.id);
                  setSize("");
                  setLineageId("");
                  setSpellAbility("");
                  setSpeciesSkill("");
                  setFeat("");
                  setFeatSkills([]);
                  setLineageCantrip("Prestidigitation");
                  setGrantsDone(false);
                }}
              >
                <span className="pick-kicker">{entry.size === "choice" ? "Small or Medium" : entry.size} · {entry.speed} ft</span>
                <span>{entry.name}</span>
                <span className="pick-note">{entry.summary}</span>
              </button>
            ))}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={!species || !typedName}
              onClick={() => {
                if (!species || !commitName()) return;
                writeChoices((choices) => {
                  choices.species = species.id;
                  choices.speciesLineage = "";
                  choices.speciesSize = "";
                  choices.speciesSpellAbility = "";
                  choices.speciesSkills = [];
                  choices.speciesFeat = "";
                  choices.speciesFeatSkills = [];
                  choices.speciesCantrip = "";
                  choices.speciesGranted = false;
                }, species.name);
                go("species", { ...build, speciesId: species.id, size: "", lineageId: "", spellAbility: "", skill: "", feat: "", featSkills: [], lineageCantrip: "Prestidigitation" });
              }}
            >
              Use this species
            </button>
          </div>
        </>
      ) : null}

      {current.id === "size" && species ? (
        <>
          <p className="step-help">{species.name} chooses Small or Medium. Speed stays {species.speed} feet.</p>
          <div className="pick-grid">
            {(["Medium", "Small"] as const).map((option) => (
              <button key={option} type="button" className={`pick-card${size === option ? " is-selected" : ""}`} aria-pressed={size === option} onClick={() => setSize(option)}>
                <span>{option}</span>
              </button>
            ))}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={size !== "Small" && size !== "Medium"}
              onClick={() => {
                writeChoices((choices) => { choices.speciesSize = size; });
                go("size", build);
              }}
            >
              Use this size
            </button>
          </div>
        </>
      ) : null}

      {current.id === "lineage" && species?.lineage ? (
        <>
          <p className="step-help">Choose one {species.lineage.label.toLowerCase()}. This is a species choice, not a typed note.</p>
          <div className="pick-grid">
            {species.lineage.options.map((option) => (
              <button key={option.id} type="button" className={`pick-card${lineageId === option.id ? " is-selected" : ""}`} aria-pressed={lineageId === option.id} onClick={() => setLineageId(option.id)}>
                <span>{option.name}</span>
                <span className="pick-note">{option.detail}</span>
              </button>
            ))}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={!lineageOption(species, lineageId)}
              onClick={() => {
                writeChoices((choices) => { choices.speciesLineage = lineageId; });
                go("lineage", build);
              }}
            >
              Use this {species.lineage.label.toLowerCase()}
            </button>
          </div>
        </>
      ) : null}

      {current.id === "casting" ? (
        <>
          <p className="step-help">Species spells use Intelligence, Wisdom, or Charisma. Choose one.</p>
          <div className="pick-grid">
            {(["INT", "WIS", "CHA"] as const).map((key) => (
              <button key={key} type="button" className={`pick-card${spellAbility === key ? " is-selected" : ""}`} aria-pressed={spellAbility === key} onClick={() => setSpellAbility(key)}>
                <span>{ABILITY_LABEL[key]}</span>
              </button>
            ))}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={!spellAbility}
              onClick={() => {
                writeChoices((choices) => { choices.speciesSpellAbility = spellAbility; });
                go("casting", build);
              }}
            >
              Use this ability
            </button>
          </div>
        </>
      ) : null}

      {current.id === "speciesSkill" && species?.skill ? (
        <>
          <p className="step-help">
            {species.skill.options.length
              ? `${species.name} grants one of ${species.skill.options.join(", ")}. It is not a class skill pick.`
              : `${species.name} grants one skill of your choice. It is not a class skill pick.`}
          </p>
          <div className="chip-row">
            {(species.skill.options.length ? species.skill.options : SKILL_LIST).map((name) => (
              <button key={name} type="button" className="pick-chip" aria-pressed={speciesSkill.toLowerCase() === name.toLowerCase()} onClick={() => setSpeciesSkill(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={!speciesSkill}
              onClick={() => {
                writeChoices((choices) => { choices.speciesSkills = speciesSkill ? [speciesSkill] : []; });
                go("speciesSkill", build);
              }}
            >
              Use this skill
            </button>
          </div>
        </>
      ) : null}

      {current.id === "feat" ? (
        <>
          <p className="step-help">Human Versatile is one origin feat. Skilled is the feat the species text recommends.</p>
          <div className="pick-grid">
            {originFeats.map((item) => (
              <button key={item.name} type="button" className={`pick-card${feat === item.name ? " is-selected" : ""}`} aria-pressed={feat === item.name} onClick={() => setFeat(item.name)}>
                <span>{item.name}</span>
                {item.detail ? <span className="pick-note">{item.detail}</span> : null}
              </button>
            ))}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={!feat}
              onClick={() => {
                writeChoices((choices) => { choices.speciesFeat = feat; });
                go("feat", build);
              }}
            >
              Use this feat
            </button>
          </div>
        </>
      ) : null}

      {current.id === "featSkills" ? (
        <>
          <p className="step-help">Skilled grants three skills. {featSkills.length} of 3 selected. These are species grants, not class picks.{speciesSkill ? ` ${speciesSkill} is already the Skillful pick.` : ""}</p>
          <div className="chip-row">
            {SKILL_LIST.filter((name) => name.toLowerCase() !== speciesSkill.toLowerCase()).map((name) => {
              const checked = featSkills.some((item) => item.toLowerCase() === name.toLowerCase());
              return (
                <button key={name} type="button" className="pick-chip" aria-pressed={checked} disabled={!checked && featSkills.length >= 3} onClick={() => toggleFeatSkill(name)}>
                  {name}
                </button>
              );
            })}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={featSkills.length !== 3}
              onClick={() => {
                writeChoices((choices) => { choices.speciesFeatSkills = featSkills; });
                go("featSkills", build);
              }}
            >
              Use these skills
            </button>
          </div>
        </>
      ) : null}

      {current.id === "cantrip" ? (
        <>
          <p className="step-help">High Elf knows Prestidigitation, and can swap it for another Wizard cantrip. The chosen cantrip is a species spell, not a class cantrip.</p>
          <div className="chip-row">
            {wizardCantripNames().map((name) => (
              <button key={name} type="button" className="pick-chip" aria-pressed={lineageCantrip.toLowerCase() === name.toLowerCase()} onClick={() => setLineageCantrip(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={!lineageCantrip}
              onClick={() => {
                writeChoices((choices) => { choices.speciesCantrip = lineageCantrip; });
                go("cantrip", build);
              }}
            >
              Use this cantrip
            </button>
          </div>
        </>
      ) : null}

      {current.id === "background" ? (
        <>
          <p className="step-help">
            The SRD prints four backgrounds. One ability goes up by 2 and another by 1, or all three go up by 1. That increase is applied when you accept ability scores. The feat, two skills, and tool are written now.
          </p>
          <div className="pick-grid">
            {backgroundCatalog().map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`pick-card${backgroundId === entry.id ? " is-selected" : ""}`}
                aria-pressed={backgroundId === entry.id}
                onClick={() => {
                  setBackgroundId(entry.id);
                  setBackgroundTool(entry.tool);
                }}
              >
                <span>{entry.name}</span>
                <span className="pick-note">
                  {entry.abilities.join(", ")}. {entry.spellList ? `${entry.feat} (${entry.spellList})` : entry.feat}. {entry.skills.join(" and ")}. {entry.tool || entry.toolChoice}.
                </span>
              </button>
            ))}
          </div>
          {background?.toolChoice ? (
            <>
              <p className="step-help">Soldier asks for one kind of gaming set.</p>
              <div className="chip-row">
                {GAMING_SETS.map((name) => (
                  <button key={name} type="button" className="pick-chip" aria-pressed={backgroundTool === name} onClick={() => setBackgroundTool(name)}>
                    {name}
                  </button>
                ))}
              </div>
            </>
          ) : null}
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={!background || (Boolean(background.toolChoice) && !backgroundTool)}
              onClick={() => {
                if (!background) return;
                let wrote = false;
                onPatch((draft) => {
                  wrote = Boolean(applyBackgroundGrants(draft, background.id, backgroundTool));
                });
                if (!wrote) return;
                setBackgroundId(background.id);
                go("background", build);
              }}
            >
              Use this background
            </button>
          </div>
        </>
      ) : null}

      {current.id === "class" ? (
        <>
          <p className="step-help">Class comes after the background. Class skills are extra picks and do not spend a choice on a skill the species or the background already granted.</p>
          <div className="pick-grid">
            {classCatalog().map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`pick-card${classId === entry.id ? " is-selected" : ""}`}
                aria-pressed={classId === entry.id}
                onClick={() => {
                  setClassId(entry.id);
                  setLangs(creationProfile(entry.id)?.languages || []);
                  writeChoices((choices) => { choices.classId = entry.id; }, undefined, entry.name);
                  go("class", build);
                }}
              >
                <span className="pick-kicker">d{entry.hitDie}</span>
                <span>{entry.name}</span>
                <span className="pick-note">{entry.primaryAbilityText}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}

      {current.id === "scores" ? (
        scoresDone ? (
          <p className="guide-done">Scores saved ({data.abilities.map((ability) => `${ability.key} ${ability.score}`).join(", ")}). {saves} saving throws are marked.</p>
        ) : !chosenClass || !kit ? (
          <p className="step-help">Choose a class before ability scores.</p>
        ) : (
          <>
            <p className="step-help">
              Primary ability: {chosenClass.primaryAbilityText}. Place the highest score there if you want the suggested spread. {background ? `${background.name} then adds +2 and +1, or +1 to each of ${background.abilities.join(", ")}. None of those increases can raise a score above 20.` : ""} Nothing is written until you accept it.
            </p>
            {background ? (
              <div className="pick-grid">
                <button type="button" className={`pick-card${bumpMode === "split" ? " is-selected" : ""}`} aria-pressed={bumpMode === "split"} onClick={() => setBumpMode("split")}>
                  <span>+2 and +1</span>
                  <span className="pick-note">Two different abilities from {background.abilities.join(", ")}.</span>
                </button>
                <button type="button" className={`pick-card${bumpMode === "even" ? " is-selected" : ""}`} aria-pressed={bumpMode === "even"} onClick={() => setBumpMode("even")}>
                  <span>+1 to each</span>
                  <span className="pick-note">{background.abilities.join(", ")}.</span>
                </button>
              </div>
            ) : null}
            {background && bumpMode === "split" ? (
              <div className="chip-row">
                {background.abilities.map((key) => (
                  <button key={`two-${key}`} type="button" className="pick-chip" aria-pressed={plusTwo === key} onClick={() => setPlusTwo(key)}>
                    +2 {key}
                  </button>
                ))}
                {background.abilities.map((key) => (
                  <button key={`one-${key}`} type="button" className="pick-chip" aria-pressed={plusOne === key} onClick={() => setPlusOne(key)}>
                    +1 {key}
                  </button>
                ))}
              </div>
            ) : null}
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
                      setSlots(suggestedPlacement(chosenClass.primaryAbilities, pool));
                      setArmed(null);
                      setScoreNote("Suggestion filled in. Accept it, or move the numbers first.");
                    }}
                  >
                    Suggest a placement
                  </button>
                  <button type="button" className="btn" onClick={acceptScores}>Accept these scores</button>
                  <button type="button" className="btn" onClick={() => { setPool(null); setSlots([]); setArmed(null); setScoreNote(""); }}>Start over</button>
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

      {current.id === "grants" ? (
        <>
          <p className="step-help">These are already granted by {species?.name || "the species"}. Accept them onto the sheet. Class skills come next and do not spend a pick on a skill listed here.</p>
          {blockers.length ? <p className="step-note">{blockers.join(" ")}</p> : null}
          {preview ? (
            <div className="pick-grid">
              <div className="pick-card is-static">
                <span className="pick-kicker">Species</span>
                <span>{preview.name}</span>
                <span className="pick-note">{preview.size ? `${preview.size}. ` : ""}Speed {preview.speed} feet.{preview.darkvision ? ` Darkvision ${preview.darkvision} feet.` : " No darkvision."}{preview.languages.length ? "" : " No extra language."}</span>
              </div>
              {preview.skills.map((skill) => (
                <div key={skill.name} className="pick-card is-static">
                  <span className="pick-kicker">Skill from {preview.name}</span>
                  <span>{skill.name}</span>
                </div>
              ))}
              {preview.skills.length === 0 ? (
                <div className="pick-card is-static">
                  <span className="pick-kicker">Skills</span>
                  <span>No skill from this species</span>
                </div>
              ) : null}
              {preview.spells.map((spell) => (
                <div key={`${spell.tag}-${spell.name}`} className="pick-card is-static">
                  <span className="pick-kicker">{spell.tag}</span>
                  <span>{spell.name}</span>
                </div>
              ))}
              {preview.traits.map((trait) => (
                <div key={trait.title} className="pick-card is-static">
                  <span>{trait.title}</span>
                  <span className="pick-note">{trait.body}</span>
                </div>
              ))}
            </div>
          ) : null}
          {grantsDone ? <p className="guide-done">Species grants are on the sheet.</p> : null}
          <div className="step-actions">
            <button
              type="button"
              className="btn"
              disabled={blockers.length > 0 || !preview}
              onClick={() => {
                if (!preview || blockers.length) return;
                onPatch((draft) => {
                  applySpeciesGrants(draft, build, chosenClass?.name || "");
                });
                setGrantsDone(true);
                go("grants", build);
              }}
            >
              Accept species grants
            </button>
          </div>
        </>
      ) : null}

      {current.id === "skills" ? (
        skillsDone ? (
          <p className="guide-done">Class skills saved{skills.length ? `: ${skills.join(", ")}` : ""}.{preview?.skills.length ? ` ${preview.skills.map((skill) => skill.name).join(", ")} stayed proficient from ${preview.name}.` : ""}</p>
        ) : !kit || !offer || !chosenClass ? (
          <p className="step-help">Choose a class before class skills.</p>
        ) : (
          <>
            <p className="step-help">
              Choose {offer.count}{kit.skills.length === 0 ? " skills. A bard may choose any skill." : ` from the ${chosenClass.name} list.`} {skills.length} of {offer.count} selected.
              {preview?.skills.length ? ` ${preview.skills.map((skill) => skill.name).join(", ")} ${preview.skills.length === 1 ? "is" : "are"} already proficient from ${preview.name} and ${preview.skills.length === 1 ? "is" : "are"} not one of these picks.` : " This species did not grant a skill."}
              {background?.skills.length ? ` ${background.skills.join(" and ")} ${background.skills.length === 1 ? "is" : "are"} already proficient from ${background.name}.` : ""}
            </p>
            {preview?.skills.length ? (
              <div className="chip-row">
                {preview.skills.map((skill) => (
                  <button key={skill.name} type="button" className="pick-chip" disabled aria-pressed="true">
                    {skill.name} · from {preview.name}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="chip-row">
              {offer.options.map((name) => {
                const checked = skills.some((item) => item.toLowerCase() === name.toLowerCase());
                const granted = offer.grantedOnList.some((skill) => skill.toLowerCase() === name.toLowerCase());
                return (
                  <button key={name} type="button" className="pick-chip" aria-pressed={checked} disabled={granted || (!checked && skills.length >= offer.count)} onClick={() => toggleSkill(name)}>
                    {name}
                  </button>
                );
              })}
            </div>
            <div className="step-actions">
              <button
                type="button"
                className="btn"
                disabled={!grantsDone || skills.length !== offer.count}
                onClick={() => {
                  if (!grantsDone || skills.length !== offer.count) return;
                  onPatch((draft) => {
                    draft.skills = applySkillProficiencies(draft.skills, skills);
                  });
                  setSkillsDone(true);
                  go("skills", build);
                }}
              >
                Save class skills
              </button>
            </div>
            {!grantsDone ? <p className="guide-done">Accept the species grants first.</p> : null}
            {grantsDone && skills.length !== offer.count ? <p className="guide-done">Pick {offer.count} class skills before saving.</p> : null}
          </>
        )
      ) : null}

      {current.id === "languages" ? (
        langsDone ? (
          <p className="guide-done">Languages saved. Common stays on the sheet.</p>
        ) : !chosenClass || !kit ? (
          <p className="step-help">Choose a class before languages.</p>
        ) : (
          <>
            <p className="step-help">
              Common is already on the sheet. The species in this SRD do not grant another language. {background ? `${background.name} does not add a language.` : ""}
              {kit.languages.length ? ` ${chosenClass.name} also grants ${kit.languages.join(" and ")}.` : " Add any other languages this character knows."}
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
              <input className="spell-name min-w-[12rem] flex-1" aria-label="Type a language" placeholder="Or type a language" value={typedLang} onChange={(event) => setTypedLang(event.target.value)} />
              <button type="button" className="btn" onClick={() => { const name = typedLang.trim(); if (!name) return; toggleLang(name); setTypedLang(""); }}>Add typed language</button>
            </div>
            {langs.length ? <p className="guide-done">Will add: {langs.join(", ")}.</p> : null}
            <div className="step-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onPatch((draft) => { draft.languages = applyLanguages(draft.languages || [], langs); });
                  setLangsDone(true);
                  go("languages", build);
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
        ) : !chosenClass || !kit ? (
          <p className="step-help">Choose a class before class features.</p>
        ) : (
          <>
            <p className="step-help">Each class feature is one short line in traits. Species traits were written when you accepted the grants. A subclass is not level 1.</p>
            <div className="pick-grid">
              {levelOneFeatureNotes(chosenClass).map((feature) => (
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
                  const notes = levelOneFeatureNotes(chosenClass);
                  onPatch((draft) => {
                    draft.traits = mergeLevelOneTraits(draft.traits || [], notes);
                    const granted = notes.map((feature) => feature.title).filter((title) => kit.languages.some((lang) => lang.toLowerCase() === title.toLowerCase()));
                    if (granted.length) draft.languages = applyLanguages(draft.languages || [], granted);
                  });
                  setFeaturesDone(true);
                  go("features", build);
                }}
              >
                Write level 1 features
              </button>
            </div>
          </>
        )
      ) : null}

      {current.id === "gear" && kit && background ? (
        <>
          <p className="step-help">
            Choose the class package and the {background.name} package. Each is A or B, and you receive both. A gear package adds those items and its own GP. A GP option adds that gold and no items from that package.
            {scoresDone ? "" : " Set ability scores first so a weapon attack uses the right ability."}
          </p>
          <div className="pick-grid">
            {kit.options.map((option) => (
              <PackageCard
                key={`class-${option.id}`}
                option={option}
                kicker={`${chosenClass?.name || "Class"} ${option.id}`}
                selected={classGear === option.id}
                disabled={!scoresDone}
                onChoose={() => {
                  const nextBackground = backgroundGear;
                  writeGear(option.id, nextBackground);
                  setClassGear(option.id);
                }}
              />
            ))}
            {(["A", "B"] as const).map((packageId) => {
              const option = backgroundOption(background, packageId);
              return (
                <PackageCard
                  key={`background-${packageId}`}
                  option={option}
                  kicker={`${background.name} ${packageId}`}
                  selected={backgroundGear === packageId}
                  disabled={!scoresDone}
                  onChoose={() => {
                    writeGear(classGear, packageId);
                    setBackgroundGear(packageId);
                  }}
                />
              );
            })}
          </div>
          {classGear && backgroundGear ? <p className="guide-done">Class package {classGear} and {background.name} package {backgroundGear} are on the sheet. The tool is included.</p> : null}
        </>
      ) : null}

      {finished ? (
        <div className="step-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              onPatch((draft) => {
                applyCreationArmorClass(draft);
              });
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
  kicker,
  selected,
  disabled,
  onChoose,
}: {
  option: StartingOption;
  kicker: string;
  selected: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  const weapons = attackNames(option);
  return (
    <button type="button" className={`pick-card${selected ? " is-selected" : ""}`} aria-pressed={selected} disabled={disabled} onClick={onChoose}>
      <span className="pick-kicker">{kicker}</span>
      <span>{option.label}</span>
      <span className="pick-note">
        {weapons.length ? `Attacks: ${weapons.join(", ")}.` : "No weapon attacks."}
        {option.note ? ` ${option.note}` : ""}
      </span>
    </button>
  );
}
