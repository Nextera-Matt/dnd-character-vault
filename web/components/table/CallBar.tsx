"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api } from "@/lib/api";

type PeerInfo = {
  userId: number;
  displayName: string;
  muted?: boolean;
  camera?: boolean;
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
  children?: ReactNode;
};

const QUALITY_KEY = "dnd-call-quality";
const AUDIO_KEY = "dnd-call-audio";
const VIDEO_KEY = "dnd-call-video";
const MIRROR_KEY = "dnd-call-mirror";

const PRESETS: Record<Quality, { width: number; height: number; frameRate: number; maxBitrate: number; audioBitrate: number }> = {
  low: { width: 320, height: 180, frameRate: 10, maxBitrate: 180_000, audioBitrate: 24_000 },
  balanced: { width: 640, height: 360, frameRate: 20, maxBitrate: 550_000, audioBitrate: 40_000 },
  high: { width: 1280, height: 720, frameRate: 30, maxBitrate: 1_600_000, audioBitrate: 64_000 },
};

export function CallBar({ sessionId, meId, children }: Props) {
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
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const iceRef = useRef<RTCIceServer[]>([]);
  const localRef = useRef<MediaStream | null>(null);
  const pcs = useRef(new Map<number, RTCPeerConnection>());
  const makingOffer = useRef(new Set<number>());
  const remoteAudio = useRef(new Map<number, HTMLAudioElement | null>());
  const remoteVideo = useRef(new Map<number, HTMLVideoElement | null>());
  const remoteStreams = useRef(new Map<number, MediaStream>());
  const localPreview = useRef<HTMLVideoElement>(null);
  const [remoteVideoOn, setRemoteVideoOn] = useState<Record<number, boolean>>({});
  const meIdRef = useRef(meId);
  const qualityRef = useRef<Quality>("balanced");
  meIdRef.current = meId;
  qualityRef.current = quality;

  useEffect(() => {
    const storedQuality = localStorage.getItem(QUALITY_KEY);
    if (storedQuality === "low" || storedQuality === "balanced" || storedQuality === "high") {
      setQuality(storedQuality);
    }
    setAudioId(localStorage.getItem(AUDIO_KEY) || "");
    setVideoId(localStorage.getItem(VIDEO_KEY) || "");
    setMirror(localStorage.getItem(MIRROR_KEY) !== "0");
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
  }

  async function sendSignal(toUserId: number, body: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    await api(`/api/sessions/${sessionId}/call/signal`, {
      method: "POST",
      body: JSON.stringify({ toUserId, ...body }),
    });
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
          encoding.maxBitrate = preset.audioBitrate;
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

  function peerConnection(userId: number, stream: MediaStream) {
    const existing = pcs.current.get(userId);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: iceRef.current });
    pcs.current.set(userId, pc);
    for (const track of stream.getTracks()) pc.addTrack(track, stream);
    pc.onnegotiationneeded = () => {
      void (async () => {
        try {
          makingOffer.current.add(userId);
          await pc.setLocalDescription();
          await tuneSenders(qualityRef.current);
          if (pc.localDescription) await sendSignal(userId, { description: pc.localDescription });
        } catch (err) {
          console.error("Could not negotiate a call", err);
        } finally {
          makingOffer.current.delete(userId);
        }
      })();
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) void sendSignal(userId, { candidate: ev.candidate.toJSON() });
    };
    pc.ontrack = (ev) => {
      const remote = ev.streams[0];
      if (!remote) return;
      playRemote(userId, remote);
      const hasVideo = remote.getVideoTracks().some((track) => track.readyState === "live");
      if (hasVideo) setRemoteVideoOn((prev) => ({ ...prev, [userId]: true }));
      attachAnalyser(userId, remote);
    };
    return pc;
  }

  async function onSignal(signal: Signal) {
    if (signal.toUserId !== meIdRef.current) return;
    const stream = localRef.current;
    if (!stream) return;
    const pc = peerConnection(signal.fromUserId, stream);
    const polite = meIdRef.current < signal.fromUserId;
    try {
      if (signal.description) {
        const collision = signal.description.type === "offer" && (makingOffer.current.has(signal.fromUserId) || pc.signalingState !== "stable");
        if (collision && !polite) return;
        await pc.setRemoteDescription(signal.description);
        if (signal.description.type === "offer") {
          await pc.setLocalDescription();
          if (pc.localDescription) await sendSignal(signal.fromUserId, { description: pc.localDescription });
        }
      } else if (signal.candidate) {
        await pc.addIceCandidate(signal.candidate);
      }
    } catch (err) {
      console.error("Could not apply a call signal", err);
    }
  }

  useEffect(() => {
    const source = new EventSource(`/api/sessions/${sessionId}/events`);
    const onJoin = (ev: Event) => {
      const peer = readPeer(ev);
      if (!peer || peer.userId === meIdRef.current) return;
      setPeers((prev) => (prev.some((p) => p.userId === peer.userId) ? prev : [...prev, peer]));
    };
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
      if (message.signal) void onSignal(message.signal);
    };
    source.addEventListener("call-join", onJoin);
    source.addEventListener("call-leave", onLeave);
    source.addEventListener("call-state", onState);
    source.addEventListener("call-signal", onSignalEvent);
    return () => source.close();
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

  async function replaceKind(kind: "audio" | "video", track: MediaStreamTrack) {
    const stream = localRef.current;
    if (!stream) return;
    for (const old of stream.getTracks().filter((item) => item.kind === kind)) {
      stream.removeTrack(old);
      old.stop();
    }
    stream.addTrack(track);
    for (const pc of pcs.current.values()) {
      const sender = pc.getSenders().find((item) => item.track?.kind === kind);
      if (sender) await sender.replaceTrack(track);
      else pc.addTrack(track, stream);
    }
    await tuneSenders(qualityRef.current);
  }

  async function join() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint(), video: false });
      localRef.current = stream;
      const data = await api<{ peers: PeerInfo[]; iceServers: RTCIceServer[] }>(`/api/sessions/${sessionId}/call/join`, {
        method: "POST",
        body: JSON.stringify({ muted: false, camera: false }),
      });
      iceRef.current = data.iceServers || [];
      const others = (data.peers || []).filter((p) => p.userId !== meId);
      setPeers(others);
      for (const peer of others) peerConnection(peer.userId, stream);
      setJoined(true);
      setMuted(false);
      setCameraOn(false);
      void listDevices();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the call.");
    }
  }

  async function leave() {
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
      await replaceKind("video", track);
      setCameraOn(true);
      await api(`/api/sessions/${sessionId}/call/state`, {
        method: "PATCH",
        body: JSON.stringify({ muted, camera: true }),
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not use the camera.");
    }
  }

  async function chooseQuality(next: Quality) {
    setQuality(next);
    qualityRef.current = next;
    localStorage.setItem(QUALITY_KEY, next);
    const track = localRef.current?.getVideoTracks()[0];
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
      await replaceKind("video", track);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch camera.");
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
  const voiceOnly = peers.filter((peer) => !withVideo.some((item) => item.userId === peer.userId));
  const showStrip = cameraOn || withVideo.length > 0;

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
              {voiceOnly.map((peer) => (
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
        <div className="flex flex-wrap gap-2 px-3 pb-2">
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
  };
}
