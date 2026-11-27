export type CameraBackground = "room" | "blur" | "hide";

const MODEL = "/mediapipe/selfie_segmenter.tflite";
const WASM = "/mediapipe";
const MAX_WIDTH = 640;
const FRAME_MS = 1000 / 12;

export type BackgroundSender = {
  track: MediaStreamTrack;
  setMode: (mode: Exclude<CameraBackground, "room">) => void;
  stop: () => void;
};

type Active = BackgroundSender & { source: MediaStreamTrack };

let active: Active | null = null;

export function readCameraBackground(value: string | null): CameraBackground {
  if (value === "blur" || value === "hide") return value;
  return "room";
}

export function stopCameraBackground() {
  active?.stop();
}

// Replaces the room behind the person. The returned track is what the call sends.
// The camera track itself stays live so the segmenter can keep reading it.
export async function startCameraBackground(
  source: MediaStreamTrack,
  mode: Exclude<CameraBackground, "room">,
  onError: (error: Error) => void,
): Promise<BackgroundSender> {
  if (active && active.source === source) {
    active.setMode(mode);
    return active;
  }
  stopCameraBackground();
  const sender = await openBackground(source, mode, onError);
  active = sender;
  return sender;
}

async function openBackground(
  source: MediaStreamTrack,
  mode: Exclude<CameraBackground, "room">,
  onError: (error: Error) => void,
): Promise<Active> {
  const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(WASM);
  let segmenter: import("@mediapipe/tasks-vision").ImageSegmenter;
  try {
    segmenter = await ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
      runningMode: "VIDEO",
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
  } catch (err) {
    console.error("Could not load the camera background", err);
    throw new Error("Could not hide the background.");
  }

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([source]);
  video.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none";
  document.body.appendChild(video);
  try {
    await video.play();
  } catch (err) {
    video.remove();
    segmenter.close();
    console.error("Could not read the camera for a background", err);
    throw new Error("Could not hide the background.");
  }

  const output = document.createElement("canvas");
  const person = document.createElement("canvas");
  const mask = document.createElement("canvas");
  const outputCtx = output.getContext("2d");
  const personCtx = person.getContext("2d");
  const maskCtx = mask.getContext("2d", { willReadFrequently: true });
  if (!outputCtx || !personCtx || !maskCtx) {
    video.remove();
    segmenter.close();
    throw new Error("Could not hide the background.");
  }
  const frameCtx = outputCtx;
  const personDraw = personCtx;
  const maskDraw = maskCtx;

  const modeRef = { current: mode };
  let smooth: Float32Array | null = null;
  let raf = 0;
  let stopped = false;
  let last = 0;
  let timestamp = 0;
  let failures = 0;
  const track = output.captureStream(12).getVideoTracks()[0];
  if (!track) {
    video.remove();
    segmenter.close();
    throw new Error("Could not hide the background.");
  }
  track.contentHint = "motion";

  function fail(err: unknown) {
    failures += 1;
    console.error("Could not update the camera background", err);
    if (failures < 8) return;
    const error = new Error("Could not hide the background.");
    stop();
    onError(error);
  }

  function paint() {
    if (video.readyState < 2) return;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return;
    const scale = width > MAX_WIDTH ? MAX_WIDTH / width : 1;
    const outW = Math.round(width * scale);
    const outH = Math.round(height * scale);
    if (output.width !== outW || output.height !== outH) {
      output.width = outW;
      output.height = outH;
      person.width = outW;
      person.height = outH;
    }
    timestamp += FRAME_MS;
    const result = segmenter.segmentForVideo(video, timestamp);
    try {
      const masks = result.confidenceMasks;
      const personMask = masks && masks.length > 1 ? masks[1] : masks?.[0];
      if (!personMask) return;
      const data = personMask.getAsFloat32Array();
      if (!smooth || smooth.length !== data.length) smooth = new Float32Array(data);
      else {
        for (let i = 0; i < data.length; i += 1) smooth[i] = smooth[i] * 0.35 + data[i] * 0.65;
      }
      if (mask.width !== personMask.width || mask.height !== personMask.height) {
        mask.width = personMask.width;
        mask.height = personMask.height;
      }
      const image = maskDraw.createImageData(personMask.width, personMask.height);
      const pixels = image.data;
      for (let i = 0; i < smooth.length; i += 1) {
        const alpha = Math.max(0, Math.min(255, Math.round(smooth[i] * 255)));
        const offset = i * 4;
        pixels[offset] = 255;
        pixels[offset + 1] = 255;
        pixels[offset + 2] = 255;
        pixels[offset + 3] = alpha;
      }
      maskDraw.putImageData(image, 0, 0);
      if (modeRef.current === "hide") {
        frameCtx.fillStyle = "#12100e";
        frameCtx.fillRect(0, 0, outW, outH);
      } else {
        frameCtx.save();
        frameCtx.filter = "blur(18px)";
        frameCtx.drawImage(video, -16, -16, outW + 32, outH + 32);
        frameCtx.restore();
      }
      personDraw.clearRect(0, 0, outW, outH);
      personDraw.drawImage(video, 0, 0, outW, outH);
      personDraw.globalCompositeOperation = "destination-in";
      personDraw.filter = "blur(4px)";
      personDraw.drawImage(mask, 0, 0, outW, outH);
      personDraw.filter = "none";
      personDraw.globalCompositeOperation = "source-over";
      frameCtx.drawImage(person, 0, 0);
      failures = 0;
    } finally {
      result.close();
    }
  }

  function frame(now: number) {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    if (now - last < FRAME_MS) return;
    last = now;
    try {
      paint();
    } catch (err) {
      fail(err);
    }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    track.stop();
    video.pause();
    video.srcObject = null;
    video.remove();
    segmenter.close();
    if (active?.track === track) active = null;
  }

  raf = requestAnimationFrame(frame);
  source.addEventListener("ended", stop, { once: true });
  return { source, track, setMode: (next) => { modeRef.current = next; }, stop };
}
