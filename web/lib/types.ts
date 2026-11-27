export type Ability = {
  key: string;
  score: number;
  save: boolean;
};

export type Skill = {
  name: string;
  val: string;
  proficient?: boolean;
  expertise?: boolean;
  override?: boolean;
  source?: string;
};

export type Trait = {
  title: string;
  body: string;
  source?: string;
};

export type SpellCard = {
  name: string;
  tag: string;
  info?: string;
  bonus?: string;
  damage?: string;
  level?: number;
  free?: number;
  freeUsed?: number;
  /** True keeps typed to-hit and damage. False or missing on a known spell follows the formula. */
  override?: boolean;
};

export type Attack = {
  name: string;
  bonus: string;
  damage: string;
  range?: string;
  /** True keeps typed numbers on an SRD weapon. False follows ability and proficiency. */
  override?: boolean;
  /** Added because the weapon is equipped; removed when it is not. */
  fromGear?: boolean;
};

export type SlotTier = {
  level: number;
  total: number;
  used: number;
};

export type CharacterData = {
  charName: string;
  subtitle: string;
  level?: number;
  vitals: {
    ac: number;
    hpCur: number;
    hpMax: number;
    speed: number;
    init: string;
    prof: number;
    gold: number;
    initOverride?: boolean;
    acOverride?: boolean;
    profOverride?: boolean;
    slotsOverride?: boolean;
    tempHp?: number;
    resourcesUsed?: Record<string, number>;
    conditions?: string;
    level?: number;
    sorceryPoints?: number;
  };
  abilities: Ability[];
  skills: Skill[];
  languages: string[];
  traits: Trait[];
  slots: SlotTier[] | { total: number; used: number };
  attacks?: Attack[];
  cantrips: SpellCard[];
  prepared: SpellCard[];
  gear: Array<string | import("./gear").GearItem>;
  quad: {
    trait: string;
    ideal: string;
    bond: string;
    flaw: string;
  };
  backstoryHTML: string;
  choices?: import("./classes").CharacterChoices;
};

export type MeUser = {
  id: number;
  displayName: string;
  isSiteAdmin: boolean;
};

export type SessionSummary = {
  id: number;
  name: string;
  memberCount: number;
  characterCount: number;
  isAdmin: boolean;
};

export type VaultCharacter = {
  id: number;
  name: string;
  updatedAt: string;
  sessionId: number;
  sessionName: string;
};

export type SessionDetail = {
  id: number;
  name: string;
  isAdmin: boolean;
  inviteCode?: string;
  members: SessionMember[];
};

export type SessionRole = "gm" | "player";

export type SessionMember = {
  id: number;
  displayName: string;
  joinedAt: string;
  role: SessionRole;
};

export type SessionCharacter = {
  id: number;
  name: string;
  updatedAt: string;
  ownerId: number;
  ownerName: string;
  isOwner: boolean;
  ac: number;
  hpCur: number;
  hpMax: number;
  tempHp?: number;
  conditions: string;
  /** Sent on live character events only, not in the roster list. */
  slots?: CharacterData["slots"];
  resourcesUsed?: Record<string, number>;
  /** Free uses spent per prepared spell name, on live character events only. */
  spellFreeUsed?: Record<string, number>;
};

export type RollKind = "check" | "attack" | "damage";

export type SessionRoll = {
  id: number;
  userId: number;
  displayName: string;
  characterId: number | null;
  characterName: string | null;
  label: string;
  detail: string;
  total: number;
  /** Only GMs ever receive a roll while this is true. */
  hidden?: boolean;
  kind?: RollKind;
  /** The token an attack or damage roll was aimed at. Null for players when they cannot see it. */
  targetTokenId?: number | null;
  /** True once this damage roll has been subtracted from its target. */
  applied?: boolean;
  createdAt: string;
};

export type CharacterPayload = {
  id: number;
  name: string;
  data: CharacterData;
  updatedAt: string;
  ownerId: number;
  ownerName: string;
  isOwner: boolean;
  sessionId: number;
  sessionName: string;
};

export type AdminOverview = {
  users: {
    id: number;
    displayName: string;
    role: string;
    createdAt: string;
  }[];
  sessions: {
    id: number;
    name: string;
    inviteCode: string;
    createdBy: number | null;
    adminName: string | null;
    memberCount: number;
    characterCount: number;
  }[];
  characters: {
    id: number;
    name: string;
    updatedAt: string;
    ownerName: string;
    sessionName: string;
  }[];
};

export type SrdSpell = {
  name: string;
  level: number;
  school: string;
  castingTime: string;
  range: string;
  components: string;
  duration: string;
  classes: string[];
  description: string;
};

export type SrdItem = {
  name: string;
  type: string;
  rarity: string;
  requiresAttunement?: boolean;
  description: string;
};

export type SrdWeapon = {
  kind: "weapon";
  name: string;
  category: string;
  range: string;
  damage: string;
  properties: string;
  mastery: string;
  weight: string;
  cost: string;
  description: string;
};

export type SrdArmor = {
  kind: "armor";
  name: string;
  category: string;
  ac: string;
  strength: string;
  stealth: string;
  weight: string;
  cost: string;
  description: string;
};

export type SrdGear = {
  kind: "gear";
  name: string;
  category: string;
  cost: string;
  weight: string;
  description: string;
};

export type SrdEquipment = SrdWeapon | SrdArmor | SrdGear;
