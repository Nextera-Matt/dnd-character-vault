"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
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
import type { ThemeId } from "@/lib/themes";

type RoomMotion = { flow: number; time: number };

function flatGrid(width: number, depth: number, cols: number, rows: number): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let i = 0; i <= cols; i++) {
    const x = -width / 2 + (width * i) / cols;
    positions.push(x, 0, -depth / 2, x, 0, depth / 2);
  }
  for (let j = 0; j <= rows; j++) {
    const z = -depth / 2 + (depth * j) / rows;
    positions.push(-width / 2, 0, z, width / 2, 0, z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

function basicMat(color: string, opacity: number) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
}

function EmberHall({
  palette,
  reduced,
  coarse,
  motion,
}: {
  palette: WeavePalette;
  reduced: boolean;
  coarse: boolean;
  motion: MutableRefObject<RoomMotion>;
}) {
  const count = coarse ? 6 : 9;
  const flames = useRef<Array<THREE.Mesh | null>>([]);
  const sparks = useRef<Array<THREE.Mesh | null>>([]);
  const wax = useMemo(() => basicMat("#2a1812", palette.presence), [palette.presence]);
  const flame = useMemo(() => basicMat(palette.die, Math.min(1, palette.presence + 0.2)), [palette]);
  const blood = useMemo(() => basicMat(palette.ring, palette.presence * 0.7), [palette]);
  const sparkMat = useMemo(() => basicMat(palette.dieHot, palette.presence), [palette]);

  useFrame(() => {
    const t = reduced ? 0 : motion.current.time;
    flames.current.forEach((mesh, i) => {
      if (!mesh) return;
      const flick = reduced ? 1 : 0.75 + Math.sin(t * 7 + i * 1.3) * 0.25;
      mesh.scale.set(flick, 0.65 + Math.sin(t * 9 + i) * 0.28, flick);
    });
    sparks.current.forEach((mesh, i) => {
      if (!mesh) return;
      const rise = ((t * 0.35 + i * 0.17) % 1);
      mesh.position.y = -1.4 + rise * 3.2;
      mesh.scale.setScalar(reduced ? 0.08 : 0.12 * (1 - rise));
    });
  });

  return (
    <group position={[0, -1.15, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.55, 0]} material={blood}>
        <torusGeometry args={[3.3, 0.045, 8, 64]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.55, 0]} material={blood}>
        <torusGeometry args={[1.15, 0.03, 8, 40]} />
      </mesh>
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2;
        const x = Math.cos(angle) * 3.5;
        const z = Math.sin(angle) * 2.1;
        return (
          <group key={i} position={[x, 0, z]}>
            <mesh position={[0, -0.15, 0]} material={wax}>
              <cylinderGeometry args={[0.11, 0.14, 0.7, 8]} />
            </mesh>
            <mesh
              ref={(node) => {
                flames.current[i] = node;
              }}
              position={[0, 0.42, 0]}
              material={flame}
            >
              <coneGeometry args={[0.12, 0.38, 6]} />
            </mesh>
          </group>
        );
      })}
      {Array.from({ length: coarse ? 6 : 12 }, (_, i) => (
        <mesh
          key={`spark-${i}`}
          ref={(node) => {
            sparks.current[i] = node;
          }}
          position={[Math.cos(i) * 1.4, -1, Math.sin(i * 1.7) * 0.8]}
          material={sparkMat}
        >
          <sphereGeometry args={[0.06, 6, 6]} />
        </mesh>
      ))}
    </group>
  );
}

function Scriptorium({
  palette,
  reduced,
  motion,
}: {
  palette: WeavePalette;
  reduced: boolean;
  motion: MutableRefObject<RoomMotion>;
}) {
  const page = useMemo(() => basicMat("#f6edd6", Math.min(1, palette.presence + 0.25)), [palette.presence]);
  const ink = useMemo(() => new THREE.LineBasicMaterial({ color: palette.die, transparent: true, opacity: palette.presence }), [palette]);
  const rubric = useMemo(() => basicMat(palette.dieHot, palette.presence), [palette]);
  const quill = useMemo(() => basicMat(palette.ring, palette.presence), [palette]);
  const rules = useMemo(() => flatGrid(2.4, 3.3, 1, 8), []);
  const book = useRef<THREE.Group>(null);

  useFrame(() => {
    if (!book.current || reduced) return;
    book.current.rotation.z = Math.sin(motion.current.time * 0.25) * 0.03;
  });

  return (
    <group ref={book} position={[0, -0.7, 0]} rotation={[-0.7, 0, 0]}>
      <mesh position={[-1.45, 0, 0]} material={page}>
        <planeGeometry args={[2.7, 3.6]} />
      </mesh>
      <mesh position={[1.45, 0, 0]} material={page}>
        <planeGeometry args={[2.7, 3.6]} />
      </mesh>
      <lineSegments geometry={rules} material={ink} position={[-1.45, 0.02, 0]} />
      <lineSegments geometry={rules} material={ink} position={[1.45, 0.02, 0]} />
      <mesh position={[-2.15, 0.04, -1.15]} material={rubric}>
        <planeGeometry args={[0.55, 0.7]} />
      </mesh>
      <mesh position={[3.15, 0.2, 0.4]} rotation={[0.4, 0.2, -0.8]} material={quill}>
        <cylinderGeometry args={[0.03, 0.07, 2.4, 5]} />
      </mesh>
    </group>
  );
}

function Moonwell({
  palette,
  reduced,
  coarse,
  motion,
}: {
  palette: WeavePalette;
  reduced: boolean;
  coarse: boolean;
  motion: MutableRefObject<RoomMotion>;
}) {
  const water = useMemo(() => basicMat("#101820", Math.min(0.85, palette.presence)), [palette.presence]);
  const moonMat = useMemo(() => basicMat(palette.dieHot, Math.min(1, palette.presence + 0.15)), [palette]);
  const ripples = useRef<Array<THREE.Mesh | null>>([]);
  const moon = useRef<THREE.Mesh>(null);
  const rings = coarse ? 3 : 4;
  const rippleMats = useMemo(
    () => Array.from({ length: rings }, () => basicMat(palette.die, palette.presence * 0.5)),
    [palette, rings],
  );

  useFrame(() => {
    const t = reduced ? 0.2 : motion.current.time * 0.18;
    ripples.current.forEach((mesh, i) => {
      if (!mesh) return;
      const phase = (t + i / rings) % 1;
      mesh.scale.setScalar(0.6 + phase * 3.4);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = palette.presence * (1 - phase) * 0.7;
    });
    if (moon.current && !reduced) {
      moon.current.position.y = 2.35 + Math.sin(motion.current.time * 0.4) * 0.08;
    }
  });

  return (
    <group position={[0, -1.3, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={water}>
        <circleGeometry args={[3.6, 48]} />
      </mesh>
      {Array.from({ length: rings }, (_, i) => (
        <mesh
          key={i}
          ref={(node) => {
            ripples.current[i] = node;
          }}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.02, 0]}
          material={rippleMats[i]}
        >
          <ringGeometry args={[0.92, 1, 48]} />
        </mesh>
      ))}
      <mesh ref={moon} position={[-3.4, 2.35, -1.2]} material={moonMat}>
        <sphereGeometry args={[0.72, 20, 16]} />
      </mesh>
    </group>
  );
}

function WarTable({
  palette,
  reduced,
  motion,
}: {
  palette: WeavePalette;
  reduced: boolean;
  motion: MutableRefObject<RoomMotion>;
}) {
  const oak = useMemo(() => basicMat("#3a2618", Math.min(1, palette.presence + 0.15)), [palette.presence]);
  const brass = useMemo(() => new THREE.LineBasicMaterial({ color: palette.die, transparent: true, opacity: palette.presence }), [palette]);
  const token = useMemo(() => basicMat(palette.die, palette.presence), [palette]);
  const dieGeo = useMemo(() => {
    const solid = new THREE.IcosahedronGeometry(0.45);
    const edges = new THREE.EdgesGeometry(solid, 1);
    solid.dispose();
    return edges;
  }, []);
  const grid = useMemo(() => flatGrid(7.2, 4.2, 8, 5), []);
  const die = useRef<THREE.LineSegments>(null);

  useFrame(() => {
    if (!die.current || reduced) return;
    die.current.rotation.y += 0.004 * motion.current.flow;
    die.current.rotation.x += 0.002 * motion.current.flow;
  });

  const tokens = [
    [-2.2, 0.9],
    [-0.4, -0.6],
    [1.5, 0.7],
    [2.4, -1.1],
    [0.2, 1.3],
  ];

  return (
    <group position={[0, -1.7, 0]} rotation={[-0.55, 0, 0]}>
      <mesh material={oak}>
        <boxGeometry args={[8.2, 0.18, 5]} />
      </mesh>
      <lineSegments geometry={grid} material={brass} position={[0, 0.12, 0]} />
      {tokens.map(([x, z], i) => (
        <mesh key={i} position={[x, 0.28, z]} material={token}>
          <cylinderGeometry args={[0.16, 0.16, 0.22, 10]} />
        </mesh>
      ))}
      <lineSegments ref={die} geometry={dieGeo} material={brass} position={[3.2, 0.45, 1.4]} />
    </group>
  );
}

function WeaveScene({
  theme,
  palette,
  mood,
  reduced,
  coarse,
}: {
  theme: ThemeId;
  palette: WeavePalette;
  mood: WeaveMood;
  reduced: boolean;
  coarse: boolean;
}) {
  const { camera, gl, invalidate } = useThree();
  const motion = useRef<RoomMotion>({ flow: 1, time: 0 });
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
    gl.domElement.style.opacity = String(cur.dim);
    motion.current.flow = cur.flow;
    motion.current.time += reduced ? 0 : dt * cur.flow;
  });

  if (theme === "scriptorium") return <Scriptorium palette={palette} reduced={reduced} motion={motion} />;
  if (theme === "moonwell") return <Moonwell palette={palette} reduced={reduced} coarse={coarse} motion={motion} />;
  if (theme === "wartable") return <WarTable palette={palette} reduced={reduced} motion={motion} />;
  return <EmberHall palette={palette} reduced={reduced} coarse={coarse} motion={motion} />;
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
        <WeaveScene theme={theme} palette={palette} mood={mood} reduced={reduced} coarse={coarse} />
      </Canvas>
    </div>
  );
}
