"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api } from "@/lib/api";
import { readCameraBackground, startCameraBackground, stopCameraBackground, type CameraBackground } from "@/components/table/cameraBackground";
import { MUSIC_CREDIT, MUSIC_TRACKS, type MusicGroup } from "@/components/table/musicCatalog";
import { useLocalMusic } from "@/components/table/useLocalMusic";

type PeerInfo = {
  userId: number;
  displayName: string;
  muted?: boolean;
  camera?: boolean;
  musicTitle?: string | null;
};

type Signal = {
  fromUserId: number;
  toUserId: number;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

type Quality = "low" | "balanced" | "high";

type Props = {
  sessionId: string;
  meId: number;
  isGm?: boolean;
  children?: ReactNode;
};

const QUALITY_KEY = "dnd-call-quality";
const AUDIO_KEY = "dnd-call-audio";
const VIDEO_KEY = "dnd-call-video";
const MIRROR_KEY = "dnd-call-mirror";
const CAMERA_BG_KEY = "dnd-call-camera-bg";
const MUSIC_VOLUME_KEY = "dnd-call-music";
const MUSIC_BITRATE = 128_000;

const PRESETS: Record<Quality, { width: number; height: number; frameRate: number; maxBitrate: number; audioBitrate: number }> = {
  low: { width: 320, height: 180, frameRate: 10, maxBitrate: 180_000, audioBitrate: 24_000 },
  balanced: { width: 640, height: 360, frameRate: 20, maxBitrate: 550_000, audioBitrate: 40_000 },
  high: { width: 1280, height: 720, frameRate: 30, maxBitrate: 1_600_000, audioBitrate: 64_000 },
};

export function CallBar({ sessionId, meId, isGm = false, children }: Props) {
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [error, setError] = useState("");
  const [speaking, setSpeaking] = useState<Record<number, boolean>>({});
  const [quality, setQuality] = useState<Quality>("balanced");
  const [audioId, setAudioId] = useState("");
  const [videoId, setVideoId] = useState("");
  const [mirror, setMirror] = useState(true);
  const [cameraBg, setCameraBg] = useState<CameraBackground>("room");
  const cameraBgRef = useRef<CameraBackground>("room");
  const rawVideoRef = useRef<MediaStreamTrack | null>(null);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [musicVolume, setMusicVolume] = useState(0.7);
  const [musicChoice, setMusicChoice] = useState("");
  const [musicOn, setMusicOn] = useState<Record<number, boolean>>({});
  const onMusicActive = useRef<(active: boolean) => void>(() => undefined);
  const onMusicTitle = useRef<(title: string | null) => void>(() => undefined);
  const musicTitleRef = useRef<string | null>(null);
  const music = useLocalMusic({
    onActive: (active) => onMusicActive.current(active),
    onTitle: (title) => onMusicTitle.current(title),
  });
  useEffect(() => {
    if (music.count === 0) setMusicChoice("");
  }, [music.count]);
  const iceRef = useRef<RTCIceServer[]>([]);
  const localRef = useRef<MediaStream | null>(null);
  const pcs = useRef(new Map<number, RTCPeerConnection>());
  const makingOffer = useRef(new Set<number>());
  const settling = useRef(new Set<number>());
  const deferNegotiate = useRef(new Set<number>());
  const inboundIce = useRef(new Map<number, RTCIceCandidateInit[]>());
  const signalChain = useRef(new Map<number, Promise<void>>());
  const remoteAudio = useRef(new Map<number, HTMLAudioElement | null>());
  const remoteVideo = useRef(new Map<number, HTMLVideoElement | null>());
  const remoteStreams = useRef(new Map<number, MediaStream>());
  const musicAudio = useRef(new Map<number, HTMLAudioElement | null>());
  const musicStreams = useRef(new Map<number, MediaStream>());
  const musicStreamRef = useRef<MediaStream | null>(null);
  const musicTrackId = useRef<string | null>(null);
  const musicVolumeRef = useRef(0.7);
  const analysed = useRef(new Set<number>());
  const joinedRef = useRef(false);
  const localPreview = useRef<HTMLVideoElement>(null);
  const [remoteVideoOn, setRemoteVideoOn] = useState<Record<number, boolean>>({});
  const meIdRef = useRef(meId);
  const qualityRef = useRef<Quality>("balanced");
  const mutedRef = useRef(false);
  const cameraOnRef = useRef(false);
  const registerCallRef = useRef<(presence: { muted: boolean; camera: boolean }) => Promise<void>>(async () => undefined);
  const leaveRef = useRef<() => Promise<void>>(async () => undefined);
  meIdRef.current = meId;
  qualityRef.current = quality;
  joinedRef.current = joined;
  mutedRef.current = muted;
  cameraOnRef.current = cameraOn;
  musicVolumeRef.current = musicVolume;

  useEffect(() => {
    const storedQuality = localStorage.getItem(QUALITY_KEY);
    if (storedQuality === "low" || storedQuality === "balanced" || storedQuality === "high") {
      setQuality(storedQuality);
    }
    setAudioId(localStorage.getItem(AUDIO_KEY) || "");
    setVideoId(localStorage.getItem(VIDEO_KEY) || "");
    setMirror(localStorage.getItem(MIRROR_KEY) !== "0");
    const storedBg = readCameraBackground(localStorage.getItem(CAMERA_BG_KEY));
    cameraBgRef.current = storedBg;
    setCameraBg(storedBg);
    const storedMusic = localStorage.getItem(MUSIC_VOLUME_KEY);
    if (storedMusic !== null) {
      const value = Number(storedMusic);
      if (Number.isFinite(value)) setMusicVolume(Math.min(1, Math.max(0, value)));
    }
  }, []);

  function playRemote(userId: number, stream: MediaStream) {
    remoteStreams.current.set(userId, stream);
    for (const node of [remoteAudio.current.get(userId), remoteVideo.current.get(userId)]) {
      if (!node || node.srcObject === stream) continue;
      node.srcObject = stream;
      void node.play().catch(() => undefined);
    }
  }

  function closePeer(userId: number) {
    const pc = pcs.current.get(userId);
    if (pc) pc.close();
    pcs.current.delete(userId);
    makingOffer.current.delete(userId);
    settling.current.delete(userId);
    deferNegotiate.current.delete(userId);
    inboundIce.current.delete(userId);
    signalChain.current.delete(userId);
    analysed.current.delete(userId);
    clearMusic(userId);
  }

  async function sendSignal(toUserId: number, body: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    await api(`/api/sessions/${sessionId}/call/signal`, {
      method: "POST",
      body: JSON.stringify({ toUserId, ...body }),
    });
  }

  function tracksToSend(stream: MediaStream): { track: MediaStreamTrack; stream: MediaStream }[] {
    const items: { track: MediaStreamTrack; stream: MediaStream }[] = [];
    for (const track of stream.getTracks()) {
      if (track.readyState === "live") items.push({ track, stream });
    }
    const musicMedia = musicStreamRef.current;
    const musicTrack = musicMedia?.getAudioTracks()[0];
    if (musicMedia && musicTrack && musicTrack.readyState === "live" && !items.some((item) => item.track === musicTrack)) {
      items.push({ track: musicTrack, stream: musicMedia });
    }
    return items;
  }

  // An answer can only fill m-lines the offer already has. Adding a camera
  // track before that answer makes the browser reject an audio-only offer.
  async function fillOfferedSlots(pc: RTCPeerConnection, stream: MediaStream) {
    const used = new Set<RTCRtpTransceiver>();
    for (const item of tracksToSend(stream)) {
      const slot = pc.getTransceivers().find((transceiver) => {
        if (used.has(transceiver) || transceiver.sender.track) return false;
        return transceiver.receiver.track?.kind === item.track.kind;
      });
      if (!slot) continue;
      used.add(slot);
      await slot.sender.replaceTrack(item.track);
    }
  }

  function addMissingTracks(pc: RTCPeerConnection, stream: MediaStream) {
    const have = new Set(pc.getSenders().map((sender) => sender.track).filter((track) => track !== null));
    for (const item of tracksToSend(stream)) {
      if (have.has(item.track)) continue;
      pc.addTrack(item.track, item.stream);
      have.add(item.track);
    }
  }

  async function negotiate(userId: number, pc: RTCPeerConnection) {
    if (settling.current.has(userId) || pc.signalingState !== "stable" || pc.connectionState === "closed") {
      if (pc.connectionState !== "closed") deferNegotiate.current.add(userId);
      return;
    }
    deferNegotiate.current.delete(userId);
    makingOffer.current.add(userId);
    try {
      await pc.setLocalDescription();
      await tuneSenders(qualityRef.current);
      if (pc.localDescription) await sendSignal(userId, { description: pc.localDescription });
    } catch (err) {
      console.error("Could not negotiate a call", err);
    } finally {
      makingOffer.current.delete(userId);
    }
    if (deferNegotiate.current.has(userId)) void negotiate(userId, pc);
  }

  async function flushInbound(userId: number, pc: RTCPeerConnection) {
    const queued = inboundIce.current.get(userId);
    inboundIce.current.delete(userId);
    if (!queued) return;
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (err) {
        console.error("Could not apply a call signal", err);
      }
    }
  }

  async function tuneSenders(level: Quality) {
    const preset = PRESETS[level];
    for (const pc of pcs.current.values()) {
      for (const sender of pc.getSenders()) {
        if (!sender.track) continue;
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        const encoding = params.encodings[0];
        if (sender.track.kind === "video") {
          encoding.maxBitrate = preset.maxBitrate;
          encoding.maxFramerate = preset.frameRate;
          params.degradationPreference = level === "low" ? "maintain-framerate" : "balanced";
        } else {
          encoding.maxBitrate = sender.track.contentHint === "music" || sender.track.id === musicTrackId.current ? MUSIC_BITRATE : preset.audioBitrate;
        }
        try {
          await sender.setParameters(params);
        } catch (err) {
          console.error("Could not apply call quality", err);
        }
      }
    }
  }

  function attachAnalyser(userId: number, stream: MediaStream) {
    const track = stream.getAudioTracks()[0];
    if (!track) return;
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let timer = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const value of data) {
        const n = (value - 128) / 128;
        sum += n * n;
      }
      const loud = Math.sqrt(sum / data.length) > 0.06;
      setSpeaking((prev) => (prev[userId] === loud ? prev : { ...prev, [userId]: loud }));
      timer = window.setTimeout(tick, 200);
    };
    tick();
    return () => {
      window.clearTimeout(timer);
      void ctx.close();
    };
  }

  function peerConnection(userId: number, stream: MediaStream, offer = true) {
    const existing = pcs.current.get(userId);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: iceRef.current });
    pcs.current.set(userId, pc);
    pc.onnegotiationneeded = () => {
      void negotiate(userId, pc);
    };
    pc.onicecandidate = (ev) => {
      if (!ev.candidate) return;
      void sendSignal(userId, { candidate: ev.candidate.toJSON() }).catch((err: unknown) => console.error("Could not negotiate a call", err));
    };
    pc.ontrack = (ev) => {
      const provided = ev.streams[0];
      let remote = provided;
      if (!remote) {
        remote = remoteStreams.current.get(userId) ?? new MediaStream();
        if (!remote.getTracks().some((track) => track.id === ev.track.id)) remote.addTrack(ev.track);
      }
      if (ev.track.kind === "audio" && incomingMusic(pc, ev.transceiver)) {
        listenForMusic(userId, provided ?? new MediaStream([ev.track]), ev.track);
        return;
      }
      playRemote(userId, remote);
      if (ev.track.kind === "audio") listenForVoice(userId, remote);
      const hasVideo = remote.getVideoTracks().some((track) => track.readyState === "live");
      if (hasVideo) setRemoteVideoOn((prev) => ({ ...prev, [userId]: true }));
    };
    if (offer) addMissingTracks(pc, stream);
    return pc;
  }

  // The microphone is the first audio transceiver. A later live audio track is the GM's music.
  function incomingMusic(pc: RTCPeerConnection, transceiver: RTCRtpTransceiver): boolean {
    if (transceiver.direction === "sendonly" || transceiver.currentDirection === "sendonly") return false;
    const audio = pc.getTransceivers().filter((item) => item.receiver.track.kind === "audio");
    return audio.indexOf(transceiver) > 0;
  }

  function listenForVoice(userId: number, stream: MediaStream) {
    if (analysed.current.has(userId)) return;
    analysed.current.add(userId);
    attachAnalyser(userId, stream);
  }

  function listenForMusic(userId: number, stream: MediaStream, track: MediaStreamTrack) {
    const start = () => {
      if (track.readyState === "ended" || track.muted) return;
      musicStreams.current.set(userId, stream);
      setMusicOn((prev) => (prev[userId] ? prev : { ...prev, [userId]: true }));
      const node = musicAudio.current.get(userId);
      if (node && node.srcObject !== stream) {
        node.srcObject = stream;
        node.volume = musicVolumeRef.current;
        void node.play().catch(() => undefined);
      }
    };
    track.addEventListener("unmute", start);
    track.addEventListener("ended", () => clearMusic(userId, stream));
    start();
  }

  function clearMusic(userId: number, stream?: MediaStream) {
    if (stream && musicStreams.current.get(userId) !== stream) return;
    if (!musicStreams.current.has(userId)) return;
    musicStreams.current.delete(userId);
    const node = musicAudio.current.get(userId);
    if (node) node.srcObject = null;
    setMusicOn((prev) => {
      if (!prev[userId]) return prev;
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  }

  async function onSignal(signal: Signal) {
    if (signal.toUserId !== meIdRef.current) return;
    const stream = localRef.current;
    if (!stream) return;
    const fromUserId = signal.fromUserId;
    const pc = peerConnection(fromUserId, stream, false);
    const polite = meIdRef.current < fromUserId;
    settling.current.add(fromUserId);
    try {
      if (signal.description) {
        const offer = signal.description.type === "offer";
        const collision = offer && (makingOffer.current.has(fromUserId) || pc.signalingState !== "stable");
        if (!(collision && !polite)) {
          if (collision) await pc.setLocalDescription({ type: "rollback" });
          await pc.setRemoteDescription(signal.description);
          if (offer) {
            await fillOfferedSlots(pc, stream);
            await pc.setLocalDescription();
            if (pc.localDescription) await sendSignal(fromUserId, { description: pc.localDescription });
            addMissingTracks(pc, stream);
          }
          await flushInbound(fromUserId, pc);
        }
      } else if (signal.candidate) {
        if (!pc.remoteDescription) {
          const queued = inboundIce.current.get(fromUserId) ?? [];
          queued.push(signal.candidate);
          inboundIce.current.set(fromUserId, queued);
        } else {
          await pc.addIceCandidate(signal.candidate);
        }
      }
    } catch (err) {
      console.error("Could not apply a call signal", err);
    } finally {
      settling.current.delete(fromUserId);
      if (deferNegotiate.current.has(fromUserId)) void negotiate(fromUserId, pc);
    }
  }

  useEffect(() => {
    const source = new EventSource(`/api/sessions/${sessionId}/events`);
    const onLeave = (ev: Event) => {
      const message = readJson(ev) as { userId?: number };
      if (message.userId == null) return;
      closePeer(message.userId);
      setPeers((prev) => prev.filter((p) => p.userId !== message.userId));
    };
    const onState = (ev: Event) => {
      const peer = readPeer(ev);
      if (!peer || peer.userId === meIdRef.current) return;
      setPeers((prev) =>
        prev.some((p) => p.userId === peer.userId) ? prev.map((p) => (p.userId === peer.userId ? { ...p, ...peer } : p)) : [...prev, peer],
      );
      if (!peer.camera) setRemoteVideoOn((prev) => ({ ...prev, [peer.userId]: false }));
    };
    const onSignalEvent = (ev: Event) => {
      const message = readJson(ev) as { signal?: Signal };
      const signal = message.signal;
      if (!signal) return;
      const prev = signalChain.current.get(signal.fromUserId) ?? Promise.resolve();
      const next = prev.catch(() => undefined).then(() => onSignal(signal));
      signalChain.current.set(signal.fromUserId, next);
    };
    const onJoin = (ev: Event) => {
      const peer = readPeer(ev);
      if (!peer || peer.userId === meIdRef.current) return;
      setPeers((prev) => (prev.some((p) => p.userId === peer.userId) ? prev.map((p) => (p.userId === peer.userId ? { ...p, ...peer } : p)) : [...prev, peer]));
      const stream = localRef.current;
      if (joinedRef.current && stream) openPeer(peer.userId, stream);
    };
    source.addEventListener("open", () => {
      if (!joinedRef.current || !localRef.current) return;
      void registerCallRef
        .current({ muted: mutedRef.current, camera: cameraOnRef.current })
        .then(() => {
          const title = musicTitleRef.current;
          if (!title) return;
          return api(`/api/sessions/${sessionId}/call/state`, {
            method: "PATCH",
            body: JSON.stringify({ musicTitle: title }),
          });
        })
        .catch((err: unknown) => {
          console.error("Could not rejoin the call", err);
        });
    });
    let closed = false;
    let checking = false;
    async function leaveIfRemoved(refreshCall: boolean) {
      if (closed || checking) return;
      checking = true;
      try {
        const data = await api<{ members?: { id: number }[] }>(`/api/sessions/${sessionId}`);
        const ids = new Set((data.members || []).map((member) => member.id));
        if (!ids.has(meIdRef.current)) {
          if (joinedRef.current) await leaveRef.current();
          return;
        }
        setPeers((prev) => prev.filter((peer) => ids.has(peer.userId)));
        for (const id of [...pcs.current.keys()]) {
          if (!ids.has(id)) closePeer(id);
        }
        if (refreshCall && joinedRef.current) {
          await api(`/api/sessions/${sessionId}/call/state`, {
            method: "PATCH",
            body: JSON.stringify({ muted: mutedRef.current, camera: cameraOnRef.current }),
          }).catch((err: unknown) => {
            console.error("Could not refresh the call after a membership change", err);
          });
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
          if (joinedRef.current) await leaveRef.current();
          return;
        }
        console.error("Could not tell whether this player is still in the session", err);
      } finally {
        checking = false;
      }
    }
    source.onerror = () => {
      void leaveIfRemoved(false);
    };
    source.addEventListener("members-changed", () => {
      void leaveIfRemoved(true);
    });
    source.addEventListener("call-join", onJoin);
    source.addEventListener("call-leave", onLeave);
    source.addEventListener("call-state", onState);
    source.addEventListener("call-signal", onSignalEvent);
    return () => {
      closed = true;
      source.close();
    };
  }, [sessionId]);

  const stopMusic = useRef(music.stop);
  stopMusic.current = music.stop;
  useEffect(() => {
    if (!isGm) stopMusic.current();
  }, [isGm]);
  useEffect(() => {
    const endingSession = sessionId;
    return () => {
      const wasPlaying = stopMusic.current({ silent: true });
      if (!wasPlaying) return;
      void api(`/api/sessions/${endingSession}/call/state`, {
        method: "PATCH",
        body: JSON.stringify({ musicTitle: null }),
      }).catch((err: unknown) => {
        if (err instanceof ApiError && (err.status === 400 || err.status === 403)) return;
        console.error("Could not clear the music title", err);
      });
    };
  }, [sessionId]);

  async function listDevices() {
    let listed = await navigator.mediaDevices.enumerateDevices();
    const unnamed = listed.some((device) => (device.kind === "audioinput" || device.kind === "videoinput") && !device.label);
    if (unnamed && !localRef.current) {
      try {
        const probe = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        for (const track of probe.getTracks()) track.stop();
        listed = await navigator.mediaDevices.enumerateDevices();
      } catch (err) {
        console.error("Could not list call devices", err);
      }
    }
    setMics(listed.filter((device) => device.kind === "audioinput"));
    setCams(listed.filter((device) => device.kind === "videoinput"));
  }

  function audioConstraint(): boolean | MediaTrackConstraints {
    return audioId ? { deviceId: { exact: audioId } } : true;
  }

  function videoConstraint(): MediaTrackConstraints {
    const preset = PRESETS[qualityRef.current];
    return {
      ...(videoId ? { deviceId: { exact: videoId } } : {}),
      width: { ideal: preset.width },
      height: { ideal: preset.height },
      frameRate: { ideal: preset.frameRate, max: preset.frameRate },
    };
  }

  async function replaceKind(kind: "audio" | "video", track: MediaStreamTrack, options?: { keep?: MediaStreamTrack | null }) {
    const stream = localRef.current;
    if (!stream) return;
    for (const old of stream.getTracks().filter((item) => item.kind === kind)) {
      stream.removeTrack(old);
      if (old !== options?.keep) old.stop();
    }
    stream.addTrack(track);
    if (kind === "video") showLocal();
    for (const pc of pcs.current.values()) {
      const sender = pc.getSenders().find((item) => item.track?.kind === kind && item.track.contentHint !== "music" && item.track.id !== musicTrackId.current);
      if (sender) await sender.replaceTrack(track);
      else pc.addTrack(track, stream);
    }
    await tuneSenders(qualityRef.current);
  }

  async function registerCall(presence: { muted: boolean; camera: boolean }) {
    const stream = localRef.current;
    if (!stream) return;
    const data = await api<{ peers: PeerInfo[]; iceServers: RTCIceServer[] }>(`/api/sessions/${sessionId}/call/join`, {
      method: "POST",
      body: JSON.stringify(presence),
    });
    iceRef.current = data.iceServers || [];
    const others = (data.peers || []).filter((peer) => peer.userId !== meIdRef.current);
    setPeers((prev) => {
      const live = new Set(
        [...pcs.current.entries()]
          .filter(([, pc]) => pc.connectionState !== "closed" && pc.connectionState !== "failed")
          .map(([id]) => id),
      );
      const byId = new Map<number, PeerInfo>();
      for (const peer of prev) {
        if (live.has(peer.userId)) byId.set(peer.userId, peer);
      }
      for (const peer of others) byId.set(peer.userId, { ...byId.get(peer.userId), ...peer });
      return [...byId.values()];
    });
    for (const peer of others) openPeer(peer.userId, stream);
  }

  function openPeer(userId: number, stream: MediaStream) {
    const existing = pcs.current.get(userId);
    if (existing && existing.connectionState !== "closed" && existing.connectionState !== "failed") return;
    if (existing) closePeer(userId);
    peerConnection(userId, stream);
  }

  registerCallRef.current = registerCall;

  async function join() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint(), video: false });
      localRef.current = stream;
      joinedRef.current = true;
      await registerCall({ muted: false, camera: false });
      setJoined(true);
      setMuted(false);
      setCameraOn(false);
      void listDevices();
    } catch (err) {
      joinedRef.current = false;
      for (const track of localRef.current?.getTracks() ?? []) track.stop();
      localRef.current = null;
      setError(err instanceof ApiError ? err.message : "Could not join the call.");
    }
  }

  function showLocal() {
    const preview = localPreview.current;
    if (!preview || !localRef.current) return;
    preview.srcObject = localRef.current;
    void preview.play().catch(() => undefined);
  }

  function releaseCamera() {
    stopCameraBackground();
    rawVideoRef.current?.stop();
    rawVideoRef.current = null;
  }

  async function publishCamera(raw: MediaStreamTrack) {
    rawVideoRef.current = raw;
    const mode = cameraBgRef.current;
    if (mode === "room") {
      stopCameraBackground();
      const current = localRef.current?.getVideoTracks()[0];
      if (current?.id !== raw.id) await replaceKind("video", raw, { keep: raw });
      return;
    }
    try {
      const sent = await startCameraBackground(raw, mode, (error) => {
        cameraBgRef.current = "room";
        setCameraBg("room");
        localStorage.setItem(CAMERA_BG_KEY, "room");
        setError(error.message);
        if (rawVideoRef.current === raw && raw.readyState === "live") {
          void replaceKind("video", raw, { keep: raw }).catch((err: unknown) => console.error("Could not restore the camera", err));
        }
      });
      if (cameraBgRef.current === "room" || rawVideoRef.current !== raw) {
        sent.stop();
        if (rawVideoRef.current === raw && raw.readyState === "live") await replaceKind("video", raw, { keep: raw });
        return;
      }
      const current = localRef.current?.getVideoTracks()[0];
      if (current?.id === sent.track.id) return;
      await replaceKind("video", sent.track, { keep: raw });
    } catch (err) {
      stopCameraBackground();
      if (raw.readyState === "live") await replaceKind("video", raw, { keep: raw });
      throw err;
    }
  }

  async function leave() {
    joinedRef.current = false;
    music.stop({ silent: true });
    releaseCamera();
    for (const id of [...pcs.current.keys()]) closePeer(id);
    for (const track of localRef.current?.getTracks() ?? []) track.stop();
    localRef.current = null;
    setJoined(false);
    setPeers([]);
    setCameraOn(false);
    try {
      await api(`/api/sessions/${sessionId}/call/leave`, { method: "POST" });
    } catch (err) {
      console.error("Could not leave the call", err);
    }
  }
  leaveRef.current = leave;

  async function toggleMute() {
    const next = !muted;
    const track = localRef.current?.getAudioTracks()[0];
    if (track) track.enabled = !next;
    setMuted(next);
    await api(`/api/sessions/${sessionId}/call/state`, {
      method: "PATCH",
      body: JSON.stringify({ muted: next, camera: cameraOn }),
    }).catch((err: unknown) => console.error("Could not update mute", err));
  }

  async function toggleCamera() {
    if (!localRef.current) return;
    const cameras = peers.filter((p) => p.camera).length + (cameraOn ? 1 : 0);
    if (!cameraOn && cameras >= 4) {
      const ok = window.confirm("Four cameras are already on. Another one will be heavy on everyone's connection. Turn it on anyway?");
      if (!ok) return;
    }
    try {
      if (cameraOn) {
        releaseCamera();
        for (const track of localRef.current.getVideoTracks()) {
          track.stop();
          localRef.current.removeTrack(track);
        }
        for (const pc of pcs.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === "video");
          if (sender) pc.removeTrack(sender);
        }
        setCameraOn(false);
        await api(`/api/sessions/${sessionId}/call/state`, {
          method: "PATCH",
          body: JSON.stringify({ muted, camera: false }),
        });
        return;
      }
      const video = await navigator.mediaDevices.getUserMedia({ video: videoConstraint(), audio: false });
      const track = video.getVideoTracks()[0];
      if (!track) return;
      await publishCamera(track);
      setCameraOn(true);
      await api(`/api/sessions/${sessionId}/call/state`, {
        method: "PATCH",
        body: JSON.stringify({ muted, camera: true }),
      });
    } catch (err) {
      if (!cameraOn) releaseCamera();
      setError(err instanceof ApiError ? err.message : "Could not use the camera.");
    }
  }

  async function chooseQuality(next: Quality) {
    setQuality(next);
    qualityRef.current = next;
    localStorage.setItem(QUALITY_KEY, next);
    const track = rawVideoRef.current ?? localRef.current?.getVideoTracks()[0];
    if (track) {
      const preset = PRESETS[next];
      try {
        await track.applyConstraints({
          width: { ideal: preset.width },
          height: { ideal: preset.height },
          frameRate: { ideal: preset.frameRate, max: preset.frameRate },
        });
      } catch (err) {
        console.error("Could not resize the camera", err);
      }
    }
    await tuneSenders(next);
  }

  async function chooseMic(next: string) {
    setAudioId(next);
    localStorage.setItem(AUDIO_KEY, next);
    if (!localRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: next ? { deviceId: { exact: next } } : true,
        video: false,
      });
      const track = stream.getAudioTracks()[0];
      if (!track) return;
      track.enabled = !muted;
      await replaceKind("audio", track);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch microphone.");
    }
  }

  async function chooseCamera(next: string) {
    setVideoId(next);
    localStorage.setItem(VIDEO_KEY, next);
    if (!cameraOn || !localRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(next ? { deviceId: { exact: next } } : {}),
          ...sizeConstraint(),
        },
      });
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      const previous = rawVideoRef.current;
      await publishCamera(track);
      if (previous && previous !== track) previous.stop();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch camera.");
    }
  }

  async function chooseBackground(next: CameraBackground) {
    setCameraBg(next);
    cameraBgRef.current = next;
    localStorage.setItem(CAMERA_BG_KEY, next);
    const raw = rawVideoRef.current;
    if (!cameraOn || !raw || raw.readyState !== "live") return;
    setError("");
    try {
      await publishCamera(raw);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not hide the background.");
    }
  }

  function sizeConstraint(): MediaTrackConstraints {
    const preset = PRESETS[qualityRef.current];
    return {
      width: { ideal: preset.width },
      height: { ideal: preset.height },
      frameRate: { ideal: preset.frameRate, max: preset.frameRate },
    };
  }

  useEffect(() => {
    const preview = localPreview.current;
    if (!preview) return;
    preview.srcObject = cameraOn ? localRef.current : null;
    if (cameraOn) void preview.play().catch(() => undefined);
  }, [cameraOn, joined]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if (ev.key.toLowerCase() === "v" && joined) {
        ev.preventDefault();
        void toggleMute();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const withVideo = peers.filter((peer) => peer.camera || remoteVideoOn[peer.userId]);
  const showStrip = cameraOn || withVideo.length > 0;
  const musicTitles = peers.flatMap((peer) => (peer.musicTitle ? [peer.musicTitle] : []));
  const hearingMusic = musicTitles.length > 0 || Object.values(musicOn).some(Boolean);

  onMusicActive.current = (active) => {
    if (!active) {
      for (const pc of pcs.current.values()) {
        for (const sender of [...pc.getSenders()]) {
          if (sender.track?.contentHint === "music" || sender.track?.id === musicTrackId.current) pc.removeTrack(sender);
        }
      }
      musicStreamRef.current = null;
      musicTrackId.current = null;
      return;
    }
    const stream = music.stream();
    const track = stream?.getAudioTracks()[0];
    if (!stream || !track) return;
    musicStreamRef.current = stream;
    musicTrackId.current = track.id;
    for (const pc of pcs.current.values()) {
      const already = pc.getSenders().some((sender) => sender.track?.id === track.id);
      if (!already) pc.addTrack(track, stream);
    }
    void tuneSenders(qualityRef.current);
  };

  onMusicTitle.current = (title) => {
    musicTitleRef.current = title;
    if (!joinedRef.current) return;
    void api(`/api/sessions/${sessionId}/call/state`, {
      method: "PATCH",
      body: JSON.stringify({ musicTitle: title }),
    }).catch((err: unknown) => console.error("Could not update the music title", err));
  };

  function chooseMusicVolume(next: number) {
    const value = Math.min(1, Math.max(0, next));
    musicVolumeRef.current = value;
    setMusicVolume(value);
    localStorage.setItem(MUSIC_VOLUME_KEY, String(value));
    for (const node of musicAudio.current.values()) {
      if (node) node.volume = value;
    }
  }

  function playFiles(list: File[]) {
    setMusicChoice("");
    setError("");
    void music.load(list).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Could not play that file.");
    });
  }

  function playHosted(id: string) {
    const track = MUSIC_TRACKS.find((item) => item.id === id);
    if (!track) return;
    setMusicChoice(id);
    setError("");
    void music.loadTrack(track.title, track.src).catch((err: unknown) => {
      setMusicChoice("");
      setError(err instanceof Error ? err.message : "Could not play that track.");
    });
  }

  function runMusic(action: () => Promise<void>) {
    setError("");
    void action().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Could not play that file.");
    });
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">{children}</div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <label className="flex items-center gap-1 text-sm text-[var(--ink-dim)]">
            Quality
            <select
              className="theme-switch"
              value={quality}
              title="Low sends a smaller, slower picture for a poor connection. High is for a fast one."
              onChange={(event) => void chooseQuality(event.target.value as Quality)}
            >
              <option value="low">Low</option>
              <option value="balanced">Balanced</option>
              <option value="high">High</option>
            </select>
          </label>
          <details
            className="relative"
            onToggle={(event) => {
              if (event.currentTarget.open) void listDevices();
            }}
          >
            <summary className="btn">Devices</summary>
            <div className="menu-panel w-72">
              <label className="block px-1 text-sm">
                Microphone
                <select className="theme-switch mt-1 w-full" value={audioId} onChange={(event) => void chooseMic(event.target.value)}>
                  <option value="">Default</option>
                  {mics.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || "Microphone"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block px-1 text-sm">
                Camera
                <select className="theme-switch mt-1 w-full" value={videoId} onChange={(event) => void chooseCamera(event.target.value)}>
                  <option value="">Default</option>
                  {cams.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || "Camera"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block px-1 text-sm">
                Background
                <select
                  className="theme-switch mt-1 w-full"
                  value={cameraBg}
                  aria-label="Camera background"
                  onChange={(event) => void chooseBackground(readCameraBackground(event.target.value))}
                >
                  <option value="room">Room</option>
                  <option value="blur">Blurred</option>
                  <option value="hide">Hidden</option>
                </select>
              </label>
              <p className="px-1 text-sm text-[var(--ink-dim)]">Hidden and blurred are what the table sees.</p>
              <label className="flex items-center gap-2 px-1 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={mirror}
                  onChange={(event) => {
                    setMirror(event.target.checked);
                    localStorage.setItem(MIRROR_KEY, event.target.checked ? "1" : "0");
                  }}
                />
                Mirror my camera
              </label>
            </div>
          </details>
          {joined ? (
            <>
              {isGm ? (
                <details className="relative">
                  <summary className="btn">{music.title && !music.paused ? "Music on" : "Music"}</summary>
                  <div className="menu-panel w-80">
                    <label className="block px-1 text-sm">
                      Track
                      <select
                        className="theme-switch mt-1 w-full"
                        value={musicChoice}
                        aria-label="Music track"
                        onChange={(event) => playHosted(event.target.value)}
                      >
                        <option value="">Choose a track</option>
                        {(["Scenes", "Orchestra"] as MusicGroup[]).map((group) => (
                          <optgroup key={group} label={group}>
                            {MUSIC_TRACKS.filter((track) => track.group === group).map((track) => (
                              <option key={track.id} value={track.id}>
                                {track.title}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    <label className="block px-1 text-sm">
                      Or files on this device
                      <input
                        className="mt-1 block w-full text-sm"
                        type="file"
                        accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.webm"
                        multiple
                        onChange={(event) => {
                          const picked = [...(event.target.files ?? [])];
                          event.target.value = "";
                          if (picked.length > 0) playFiles(picked);
                        }}
                      />
                    </label>
                    {music.count > 0 ? (
                      <>
                        <p className="px-1 text-sm">
                          {music.title}
                          {music.paused ? " · paused" : ""}
                        </p>
                        <div className="flex flex-wrap gap-1">
                          <button type="button" className="btn" onClick={() => runMusic(() => music.previous())}>
                            Prev
                          </button>
                          <button type="button" className="btn" onClick={() => runMusic(() => music.toggle())}>
                            {music.paused ? "Play" : "Pause"}
                          </button>
                          <button type="button" className="btn" onClick={() => runMusic(() => music.next())}>
                            Next
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setMusicChoice("");
                              music.stop();
                            }}
                          >
                            Stop
                          </button>
                        </div>
                        <label className="block px-1 text-sm">
                          Your volume
                          <input
                            className="mt-1 w-full"
                            type="range"
                            min={0}
                            max={100}
                            value={Math.round(music.localVolume * 100)}
                            aria-label="Your music volume"
                            onChange={(event) => music.setLocalVolume(Number(event.target.value) / 100)}
                          />
                        </label>
                      </>
                    ) : (
                      <p className="px-1 text-sm text-[var(--ink-dim)]">Pick a track or add files. Players in the call hear it.</p>
                    )}
                    <p className="px-1 text-sm text-[var(--ink-dim)]">{MUSIC_CREDIT}</p>
                    <p className="px-1 text-sm text-[var(--ink-dim)]">Your volume is only for you. Headphones keep it out of the microphone.</p>
                  </div>
                </details>
              ) : null}
              {hearingMusic ? (
                <label className="flex items-center gap-2 text-sm text-[var(--ink-dim)]">
                  <span className="max-w-[10rem] truncate">{musicTitles.length > 0 ? `Music · ${musicTitles.join(", ")}` : "Music"}</span>
                  <input
                    className="w-24"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(musicVolume * 100)}
                    aria-label="Music volume"
                    onChange={(event) => chooseMusicVolume(Number(event.target.value) / 100)}
                  />
                </label>
              ) : null}
              <button type="button" className="btn" onClick={() => void toggleMute()}>
                {muted ? "Unmute" : "Mute"}
              </button>
              <button type="button" className="btn" onClick={() => void toggleCamera()}>
                {cameraOn ? "Camera off" : "Camera"}
              </button>
              <button type="button" className="btn" onClick={() => void leave()}>
                Leave
              </button>
              {peers.map((peer) => (
                <audio
                  key={`audio-${peer.userId}`}
                  ref={(node) => {
                    remoteAudio.current.set(peer.userId, node);
                    const stream = remoteStreams.current.get(peer.userId);
                    if (node && stream && node.srcObject !== stream) {
                      node.srcObject = stream;
                      void node.play().catch(() => undefined);
                    }
                  }}
                  autoPlay
                  className="absolute h-px w-px"
                />
              ))}
              {peers.map((peer) => (
                <audio
                  key={`music-${peer.userId}`}
                  ref={(node) => {
                    musicAudio.current.set(peer.userId, node);
                    const stream = musicStreams.current.get(peer.userId);
                    if (!node || !stream || node.srcObject === stream) return;
                    node.srcObject = stream;
                    node.volume = musicVolumeRef.current;
                    void node.play().catch(() => undefined);
                  }}
                  autoPlay
                  className="absolute h-px w-px"
                />
              ))}
              {peers.map((peer) => (
                <span
                  key={peer.userId}
                  className="rounded-md border border-[var(--hairline)] px-2 py-1 text-sm"
                  style={{ outline: speaking[peer.userId] ? "2px solid var(--gold)" : undefined }}
                >
                  {peer.displayName}
                  {peer.muted ? " · muted" : ""}
                </span>
              ))}
            </>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => void join()}>
              Join call
            </button>
          )}
          {error ? <span className="text-sm text-[var(--danger)]">{error}</span> : null}
        </div>
      </div>
      {showStrip ? (
        <div className="fixed bottom-3 left-3 z-30 flex gap-2">
          {cameraOn ? (
            <figure className="relative">
              <video
                ref={localPreview}
                autoPlay
                muted
                playsInline
                className={`h-40 w-64 rounded bg-black object-cover ${mirror ? "-scale-x-100" : ""}`}
              />
              <figcaption className="absolute inset-x-0 bottom-0 rounded-b bg-black/60 px-2 py-0.5 text-xs text-white">You</figcaption>
            </figure>
          ) : null}
          {withVideo.map((peer) => (
            <figure
              key={peer.userId}
              className="relative"
              style={{ outline: speaking[peer.userId] ? "2px solid var(--gold)" : undefined }}
            >
              <video
                ref={(node) => {
                  remoteVideo.current.set(peer.userId, node);
                  const stream = remoteStreams.current.get(peer.userId);
                  if (node && stream && node.srcObject !== stream) {
                    node.srcObject = stream;
                    void node.play().catch(() => undefined);
                  }
                }}
                autoPlay
                muted
                playsInline
                className="h-40 w-64 rounded bg-black object-cover"
              />
              <figcaption className="absolute inset-x-0 bottom-0 rounded-b bg-black/60 px-2 py-0.5 text-xs text-white">
                {peer.displayName}
                {peer.muted ? " · muted" : ""}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function readJson(ev: Event): Record<string, unknown> {
  try {
    return JSON.parse((ev as MessageEvent).data as string) as Record<string, unknown>;
  } catch (err) {
    console.error("Could not read a call event", err);
    return {};
  }
}

function readPeer(ev: Event): PeerInfo | null {
  const message = readJson(ev);
  const peer = (message.peer ?? message) as Partial<PeerInfo>;
  if (typeof peer.userId !== "number") return null;
  return {
    userId: peer.userId,
    displayName: typeof peer.displayName === "string" ? peer.displayName : "Player",
    muted: Boolean(peer.muted),
    camera: Boolean(peer.camera),
    ...(typeof peer.musicTitle === "string" || peer.musicTitle === null ? { musicTitle: peer.musicTitle || null } : {}),
  };
}
