"use client";

import { useEffect, useRef, useState } from "react";

const LOCAL_VOLUME_KEY = "dnd-call-music-local";
const MAX_FILES = 40;
const TITLE_MAX = 120;

type Handlers = {
  onActive: (active: boolean) => void;
  onTitle: (title: string | null) => void;
};

type Graph = {
  context: AudioContext;
  audio: HTMLAudioElement;
  gain: GainNode;
  destination: MediaStreamAudioDestinationNode;
  url: string | null;
};

type Item = {
  title: string;
  file: File | null;
  url: string | null;
};

export type LocalMusic = {
  title: string;
  paused: boolean;
  count: number;
  localVolume: number;
  setLocalVolume: (value: number) => void;
  load: (files: File[]) => Promise<void>;
  loadTrack: (title: string, url: string) => Promise<void>;
  toggle: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  stop: (options?: { silent?: boolean }) => boolean;
  stream: () => MediaStream | null;
};

function clampVolume(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function isAudioFile(file: File): boolean {
  if (file.type.startsWith("audio/")) return true;
  return /\.(aac|flac|m4a|mp3|mpeg|ogg|wav|webm)$/i.test(file.name);
}

function trackTitle(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[\u0000-\u001F]/g, "").replace(/\s+/g, " ").trim();
  return (base || "Music").slice(0, TITLE_MAX);
}

function hostedMusicUrl(path: string): string {
  if (!/^\/music\/(?:scenes|orchestra)\/[a-z0-9-]+\.(?:ogg|mp3)$/.test(path)) {
    throw new Error("Could not play that track.");
  }
  return path;
}

// Plays local files for the GM and exposes one full-level stream for the call.
// Local volume is a separate gain, so turning it down does not quiet the players.
export function useLocalMusic(handlers: Handlers): LocalMusic {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const graph = useRef<Graph | null>(null);
  const items = useRef<Item[]>([]);
  const index = useRef(0);
  const generation = useRef(0);
  const active = useRef(false);
  const ignoreEnded = useRef(false);
  const volumeRef = useRef(0.8);
  const [title, setTitle] = useState("");
  const [paused, setPaused] = useState(false);
  const [count, setCount] = useState(0);
  const [localVolume, setLocalVolumeState] = useState(0.8);

  useEffect(() => {
    const stored = localStorage.getItem(LOCAL_VOLUME_KEY);
    if (stored === null) return;
    const next = clampVolume(Number(stored), 0.8);
    volumeRef.current = next;
    setLocalVolumeState(next);
  }, []);

  function stream(): MediaStream | null {
    const media = graph.current?.destination.stream ?? null;
    const track = media?.getAudioTracks()[0];
    if (!media || !track || track.readyState !== "live") return null;
    return media;
  }

  function ensureGraph(): Graph {
    if (graph.current) return graph.current;
    const context = new AudioContext();
    try {
      const audio = new Audio();
      audio.preload = "auto";
      const source = context.createMediaElementSource(audio);
      const gain = context.createGain();
      gain.gain.value = volumeRef.current;
      const destination = context.createMediaStreamDestination();
      const track = destination.stream.getAudioTracks()[0];
      if (track) track.contentHint = "music";
      source.connect(destination);
      source.connect(gain);
      gain.connect(context.destination);
      audio.onended = () => {
        if (audio.loop || ignoreEnded.current) return;
        void playAt(index.current + 1);
      };
      const created: Graph = { context, audio, gain, destination, url: null };
      graph.current = created;
      return created;
    } catch (err) {
      void context.close();
      throw err;
    }
  }

  function closeGraph() {
    const current = graph.current;
    generation.current += 1;
    if (!current) return;
    current.audio.onended = null;
    current.audio.pause();
    if (current.url) URL.revokeObjectURL(current.url);
    current.url = null;
    current.audio.removeAttribute("src");
    current.audio.load();
    graph.current = null;
    void current.context.close();
  }

  function dispose(silent: boolean): boolean {
    const wasActive = active.current;
    const hadGraph = graph.current !== null || items.current.length > 0;
    items.current = [];
    index.current = 0;
    if (wasActive) {
      active.current = false;
      if (!silent) handlersRef.current.onTitle(null);
      handlersRef.current.onActive(false);
    }
    closeGraph();
    if (!wasActive && !hadGraph) return false;
    setTitle("");
    setPaused(false);
    setCount(0);
    return wasActive;
  }

  function useSource(current: Graph, item: Item) {
    if (current.url) URL.revokeObjectURL(current.url);
    current.url = null;
    if (item.file) {
      const url = URL.createObjectURL(item.file);
      current.url = url;
      current.audio.src = url;
      return;
    }
    if (!item.url) throw new Error("Could not play that track.");
    current.audio.src = item.url;
  }

  async function playAt(nextIndex: number): Promise<void> {
    const list = items.current;
    if (list.length === 0) return;
    const wrapped = ((nextIndex % list.length) + list.length) % list.length;
    const item = list[wrapped];
    if (!item) return;
    const token = generation.current + 1;
    generation.current = token;
    const created = graph.current === null;
    let current: Graph;
    try {
      current = ensureGraph();
      await current.context.resume();
      if (token !== generation.current) return;
      current.audio.loop = list.length === 1;
      ignoreEnded.current = true;
      useSource(current, item);
      await current.audio.play();
      ignoreEnded.current = false;
    } catch (err) {
      ignoreEnded.current = false;
      if (created) dispose(true);
      throw err instanceof Error ? err : new Error("Could not play that file.");
    }
    if (token !== generation.current) return;
    index.current = wrapped;
    setTitle(item.title);
    setPaused(false);
    if (!active.current) {
      active.current = true;
      handlersRef.current.onActive(true);
    }
    handlersRef.current.onTitle(item.title);
  }

  async function start(list: Item[]): Promise<void> {
    if (list.length === 0) throw new Error("Choose an audio file.");
    items.current = list;
    setCount(list.length);
    try {
      await playAt(0);
    } catch (err) {
      dispose(true);
      throw err instanceof Error ? err : new Error("Could not play that file.");
    }
  }

  async function load(picked: File[]): Promise<void> {
    const playable = picked.filter(isAudioFile).slice(0, MAX_FILES);
    await start(playable.map((file) => ({ title: trackTitle(file.name), file, url: null })));
  }

  async function loadTrack(title: string, url: string): Promise<void> {
    const safe = hostedMusicUrl(url);
    await start([{ title: trackTitle(title), file: null, url: safe }]);
  }

  async function toggle(): Promise<void> {
    const current = graph.current;
    const item = items.current[index.current];
    if (!current || !item) return;
    if (current.audio.paused) {
      await current.context.resume();
      await current.audio.play();
      setPaused(false);
      handlersRef.current.onTitle(item.title);
      return;
    }
    current.audio.pause();
    setPaused(true);
    handlersRef.current.onTitle(null);
  }

  function setLocalVolume(value: number) {
    const next = clampVolume(value, volumeRef.current);
    volumeRef.current = next;
    setLocalVolumeState(next);
    localStorage.setItem(LOCAL_VOLUME_KEY, String(next));
    if (graph.current) graph.current.gain.gain.value = next;
  }

  useEffect(() => () => closeGraph(), []);

  return {
    title,
    paused,
    count,
    localVolume,
    setLocalVolume,
    load,
    loadTrack,
    toggle,
    next: () => playAt(index.current + 1),
    previous: () => playAt(index.current - 1),
    stop: (options) => dispose(Boolean(options?.silent)),
    stream,
  };
}
