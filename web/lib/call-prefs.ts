export const CALL_QUALITY_KEY = "dnd-call-quality";
export const CALL_AUDIO_KEY = "dnd-call-audio";
export const CALL_VIDEO_KEY = "dnd-call-video";
export const CALL_MIRROR_KEY = "dnd-call-mirror";
export const CALL_CAMERA_BG_KEY = "dnd-call-camera-bg";
export const CALL_MUSIC_VOLUME_KEY = "dnd-call-music";

export type CallQuality = "low" | "balanced" | "high";

export function readCallQuality(value: string | null): CallQuality {
  if (value === "low" || value === "balanced" || value === "high") return value;
  return "balanced";
}

export function readMusicVolume(value: string | null): number {
  if (value === null) return 0.7;
  const next = Number(value);
  if (!Number.isFinite(next)) return 0.7;
  return Math.min(1, Math.max(0, next));
}
