export type MusicGroup = "Scenes" | "Orchestra";

export type MusicTrack = {
  id: string;
  title: string;
  src: string;
  group: MusicGroup;
};

export const MUSIC_CREDIT = "Orchestra tracks by Of Far Different Nature.";

export const MUSIC_TRACKS: readonly MusicTrack[] = [
  { id: "tavern", title: "Tavern", src: "/music/scenes/tavern.ogg", group: "Scenes" },
  { id: "town", title: "Town", src: "/music/scenes/town.mp3", group: "Scenes" },
  { id: "field", title: "Field", src: "/music/scenes/field.ogg", group: "Scenes" },
  { id: "dungeon", title: "Dungeon", src: "/music/scenes/dungeon.ogg", group: "Scenes" },
  { id: "whispers", title: "Whispers in the Fog", src: "/music/scenes/whispers.ogg", group: "Scenes" },
  { id: "battle", title: "Battle", src: "/music/scenes/battle.ogg", group: "Scenes" },
  { id: "heartfelt-battle", title: "Heartfelt Battle", src: "/music/scenes/heartfelt-battle.ogg", group: "Scenes" },
  { id: "adventure-begins", title: "Adventure Begins", src: "/music/orchestra/adventure-begins.ogg", group: "Orchestra" },
  { id: "clash", title: "Clash", src: "/music/orchestra/clash.ogg", group: "Orchestra" },
  { id: "eastern-treasures", title: "Eastern Treasures", src: "/music/orchestra/eastern-treasures.ogg", group: "Orchestra" },
  { id: "flow", title: "Flow", src: "/music/orchestra/flow.ogg", group: "Orchestra" },
  { id: "funny-march", title: "Funny March", src: "/music/orchestra/funny-march.ogg", group: "Orchestra" },
  { id: "horns", title: "Horns", src: "/music/orchestra/horns.ogg", group: "Orchestra" },
  { id: "hurry", title: "Hurry", src: "/music/orchestra/hurry.ogg", group: "Orchestra" },
  { id: "in-darkness", title: "In Darkness", src: "/music/orchestra/in-darkness.ogg", group: "Orchestra" },
  { id: "obscurium", title: "Obscurium", src: "/music/orchestra/obscurium.ogg", group: "Orchestra" },
  { id: "pavane", title: "Pavane", src: "/music/orchestra/pavane.ogg", group: "Orchestra" },
  { id: "pavane-short", title: "Pavane (short)", src: "/music/orchestra/pavane-short.ogg", group: "Orchestra" },
  { id: "scene", title: "Scene", src: "/music/orchestra/scene.ogg", group: "Orchestra" },
  { id: "ship-in-a-storm", title: "Ship in a Storm", src: "/music/orchestra/ship-in-a-storm.ogg", group: "Orchestra" },
  { id: "throne-room", title: "Throne Room", src: "/music/orchestra/throne-room.ogg", group: "Orchestra" },
  { id: "transcendence", title: "Transcendence", src: "/music/orchestra/transcendence.ogg", group: "Orchestra" },
  { id: "underground-town", title: "Underground Town", src: "/music/orchestra/underground-town.ogg", group: "Orchestra" },
  { id: "victory", title: "Victory", src: "/music/orchestra/victory.ogg", group: "Orchestra" },
  { id: "zwischenwelt", title: "Zwischenwelt", src: "/music/orchestra/zwischenwelt.ogg", group: "Orchestra" },
];
