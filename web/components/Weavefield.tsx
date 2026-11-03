"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useTheme } from "@/components/ThemeProvider";
import {
  FLOW_IMPULSE_EVENT,
  ROLL_IMPULSE_EVENT,
  impulseForRoll,
  moodForPath,
  paletteForTheme,
  type FlowImpulse,
  type RollImpulse,
  type WeaveMood,
  type WeavePalette,
} from "@/lib/weave";

type DieKind = "d4" | "d6" | "d8" | "d12" | "d20";

type DieDef = {
  kind: DieKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  hot: boolean;
  phase: number;
  spin: number;
  tilt: number;
  yaw: number;
};

/** Kept off the center of the page, where the sheet and forms sit. */
const DICE: DieDef[] = [
  { kind: "d20", x: -4.6, y: 1.5, z: -0.6, scale: 0.78, hot: true, phase: 0.4, spin: 0.18, tilt: 0.35, yaw: 0.22 },
  { kind: "d12", x: 4.8, y: -0.4, z: -0.2, scale: 0.66, hot: false, phase: 1.7, spin: 0.14, tilt: 0.2, yaw: 0.28 },
  { kind: "d8", x: -3.6, y: -1.7, z: 0.9, scale: 0.5, hot: false, phase: 2.4, spin: 0.22, tilt: 0.45, yaw: 0.16 },
  { kind: "d6", x: 3.5, y: 1.9, z: 0.4, scale: 0.44, hot: true, phase: 0.9, spin: 0.16, tilt: 0.12, yaw: 0.3 },
  { kind: "d4", x: 1.8, y: -2.3, z: -1.4, scale: 0.42, hot: false, phase: 3.1, spin: 0.2, tilt: 0.5, yaw: 0.18 },
  { kind: "d20", x: -1.4, y: 2.5, z: -2.2, scale: 0.4, hot: false, phase: 4.2, spin: 0.12, tilt: 0.28, yaw: 0.24 },
  { kind: "d8", x: 5.4, y: 0.5, z: -1.8, scale: 0.36, hot: false, phase: 5.1, spin: 0.19, tilt: 0.4, yaw: 0.14 },
  { kind: "d6", x: -5.3, y: 0.15, z: -1.6, scale: 0.36, hot: false, phase: 2.2, spin: 0.15, tilt: 0.22, yaw: 0.26 },
  { kind: "d12", x: 0.2, y: -2.7, z: -2.5, scale: 0.46, hot: false, phase: 1.1, spin: 0.11, tilt: 0.33, yaw: 0.2 },
  { kind: "d4", x: -2.4, y: 2.15, z: 0.7, scale: 0.34, hot: false, phase: 3.8, spin: 0.17, tilt: 0.48, yaw: 0.12 },
];

function solidGeometry(kind: DieKind): THREE.BufferGeometry {
  switch (kind) {
    case "d4":
      return new THREE.TetrahedronGeometry(1);
    case "d6":
      return new THREE.BoxGeometry(1.15, 1.15, 1.15);
    case "d8":
      return new THREE.OctahedronGeometry(1);
    case "d12":
      return new THREE.DodecahedronGeometry(0.92);
    case "d20":
      return new THREE.IcosahedronGeometry(1);
  }
}

function loopGeometry(radius: number, segments: number): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 3);
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = Math.sin(angle) * radius;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return geo;
}

function tickGeometry(inner: number, outer: number, count: number): THREE.BufferGeometry {
  const positions = new Float32Array(count * 2 * 3);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const o = i * 6;
    positions[o] = c * inner;
    positions[o + 1] = 0;
    positions[o + 2] = s * inner;
    positions[o + 3] = c * outer;
    positions[o + 4] = 0;
    positions[o + 5] = s * outer;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return geo;
}

function WeaveScene({
  palette,
  mood,
  reduced,
  coarse,
}: {
  palette: WeavePalette;
  mood: WeaveMood;
  reduced: boolean;
  coarse: boolean;
}) {
  const { camera, gl, invalidate } = useThree();
  const dice = useMemo(() => (coarse ? DICE.slice(0, 6) : DICE), [coarse]);
  const elapsed = useRef(0);

  const geos = useMemo(() => {
    const kinds: DieKind[] = ["d4", "d6", "d8", "d12", "d20"];
    const map = {} as Record<DieKind, THREE.EdgesGeometry>;
    kinds.forEach((kind) => {
      const solid = solidGeometry(kind);
      map[kind] = new THREE.EdgesGeometry(solid, 1);
      solid.dispose();
    });
    return map;
  }, []);

  const rings = useMemo(
    () => ({
      outer: loopGeometry(5.4, 96),
      inner: loopGeometry(3.7, 72),
      hex: loopGeometry(2.15, 6),
      ticks: tickGeometry(4.85, 5.4, 12),
      marks: tickGeometry(3.35, 3.7, 4),
    }),
    [],
  );

  const dieMat = useMemo(
    () => new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }),
    [],
  );
  const accentMat = useMemo(
    () => new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }),
    [],
  );
  const ringMat = useMemo(
    () => new THREE.LineBasicMaterial({ transparent: true, opacity: 0.2, depthWrite: false }),
    [],
  );

  useEffect(() => {
    dieMat.color.set(palette.die);
    accentMat.color.set(palette.dieHot);
    ringMat.color.set(palette.ring);
    invalidate();
  }, [accentMat, dieMat, invalidate, palette, ringMat]);

  const dieRefs = useRef<Array<THREE.Group | null>>([]);
  const ringRef = useRef<THREE.Group>(null);
  const target = useRef<WeaveMood>({ ...mood });
  const current = useRef<WeaveMood>({ ...mood });
  const mouse = useRef({ x: 0, y: 0 });
  const scroll = useRef(0);
  const impulse = useRef<{ mood: FlowImpulse; until: number } | null>(null);
  const perspective = camera as THREE.PerspectiveCamera;

  useEffect(() => {
    target.current = { ...mood };
    if (reduced) current.current = { ...mood };
    invalidate();
  }, [invalidate, mood, reduced]);

  useEffect(() => {
    if (reduced) return;
    const onPointer = (e: PointerEvent) => {
      mouse.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.current.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      scroll.current = max > 0 ? Math.min(1, window.scrollY / max) : 0;
    };
    const onFlow = (e: Event) => {
      const detail = (e as CustomEvent<FlowImpulse>).detail ?? {};
      impulse.current = { mood: detail, until: performance.now() + 1200 };
    };
    const onRoll = (e: Event) => {
      const detail = (e as CustomEvent<RollImpulse>).detail;
      if (!detail) return;
      impulse.current = { mood: impulseForRoll(detail.kind), until: performance.now() + 1200 };
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener(FLOW_IMPULSE_EVENT, onFlow);
    window.addEventListener(ROLL_IMPULSE_EVENT, onRoll);
    onScroll();
    return () => {
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener(FLOW_IMPULSE_EVENT, onFlow);
      window.removeEventListener(ROLL_IMPULSE_EVENT, onRoll);
    };
  }, [reduced]);

  useFrame((_, delta) => {
    if (document.hidden) return;
    const dt = Math.min(delta, 0.05);
    const k = reduced ? 1 : 0.04;
    const goal = target.current;
    const cur = current.current;
    const imp = impulse.current;
    const live = imp && performance.now() < imp.until ? imp.mood : null;
    if (imp && performance.now() >= imp.until) impulse.current = null;
    (Object.keys(cur) as Array<keyof WeaveMood>).forEach((key) => {
      const g = live?.[key] ?? goal[key];
      cur[key] += (Number(g) - Number(cur[key])) * k;
    });

    const dive = reduced ? 0 : scroll.current * 1.1;
    const camZ = cur.camZ + (typeof live?.camZ === "number" && live.camZ < 0 ? live.camZ : 0) - dive;
    const sway = reduced || coarse ? 0 : 1;
    perspective.position.x += (mouse.current.x * 0.35 * sway - perspective.position.x) * 0.03;
    perspective.position.y += (cur.camY - mouse.current.y * 0.22 * sway - perspective.position.y) * 0.03;
    perspective.position.z += (camZ - perspective.position.z) * 0.03;
    perspective.lookAt(0, -0.4, 0);
    perspective.rotation.z += (cur.rotY * 0.08 - perspective.rotation.z) * 0.03;

    const ink = palette.presence * Math.min(1, 0.55 + cur.edge);
    dieMat.opacity = ink;
    accentMat.opacity = Math.min(1, ink * 1.2);
    ringMat.opacity = ink * 0.42;
    gl.domElement.style.opacity = String(cur.dim);

    const spinScale = reduced ? 0 : dt * cur.flow;
    elapsed.current += spinScale;
    dice.forEach((die, i) => {
      const group = dieRefs.current[i];
      if (!group) return;
      const bob = reduced ? 0 : Math.sin(elapsed.current * die.spin * 6 + die.phase) * 0.1;
      group.position.set(die.x, die.y + bob, die.z);
      group.rotation.x += spinScale * die.tilt;
      group.rotation.y += spinScale * die.yaw;
    });
    if (ringRef.current && !reduced) {
      ringRef.current.rotation.y += dt * 0.05 * cur.flow;
    }
  });

  return (
    <group>
      <group ref={ringRef} position={[0, -3.15, 0]}>
        <lineLoop geometry={rings.outer} material={ringMat} />
        <lineLoop geometry={rings.inner} material={ringMat} />
        <lineLoop geometry={rings.hex} material={ringMat} />
        <lineSegments geometry={rings.ticks} material={ringMat} />
        <lineSegments geometry={rings.marks} material={ringMat} />
      </group>
      {dice.map((die, i) => (
        <group
          key={`${die.kind}-${i}`}
          ref={(node) => {
            if (node && dieRefs.current[i] !== node) {
              node.rotation.set(die.phase, die.phase * 0.7, die.phase * 0.25);
            }
            dieRefs.current[i] = node;
          }}
          position={[die.x, die.y, die.z]}
          scale={die.scale}
        >
          <lineSegments geometry={geos[die.kind]} material={die.hot ? accentMat : dieMat} />
        </group>
      ))}
    </group>
  );
}

export function Weavefield() {
  const pathname = usePathname();
  const { theme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [coarse, setCoarse] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      setCoarse(window.matchMedia("(pointer: coarse)").matches);
      if (!window.WebGLRenderingContext) setFailed(true);
    } catch {
      setFailed(true);
    }
  }, []);

  const { mood } = moodForPath(pathname ?? "/");
  const palette = paletteForTheme(theme);

  if (!mounted || failed) return null;

  return (
    <div className="weavefield" aria-hidden="true">
      <Canvas
        dpr={[1, coarse ? 1.5 : 2]}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        camera={{ position: [0, 1.15, 12.2], fov: 46, near: 0.1, far: 100 }}
        frameloop={reduced ? "demand" : "always"}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          document.body.classList.add("has-3d");
          document.body.dataset.mood = moodForPath(pathname ?? "/").key;
        }}
      >
        <WeaveScene palette={palette} mood={mood} reduced={reduced} coarse={coarse} />
      </Canvas>
    </div>
  );
}
