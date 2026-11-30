"use client";

import { useEffect, useRef } from "react";

type Mote = {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  life: number;
  max: number;
};

type Palette = {
  count: number;
  dust: boolean;
};

function palette(): Palette {
  const vellum = document.documentElement.getAttribute("data-theme") === "vellum";
  return vellum ? { count: 46, dust: true } : { count: 64, dust: false };
}

function spawn(width: number, height: number, dust: boolean, anywhere: boolean): Mote {
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : height + 8,
    r: dust ? 0.8 + Math.random() * 1.5 : 0.7 + Math.random() * 1.7,
    vx: (Math.random() - 0.5) * (dust ? 0.2 : 0.32),
    vy: dust ? (Math.random() - 0.35) * 0.18 : -(0.22 + Math.random() * 0.5),
    alpha: dust ? 0.35 + Math.random() * 0.4 : 0.28 + Math.random() * 0.5,
    life: anywhere ? Math.random() * 200 : 0,
    max: dust ? 520 + Math.random() * 380 : 260 + Math.random() * 280,
  };
}

/** Hearth light and drifting motes behind the page. Never covers the sheet. */
export function AmbientLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;

    let motes: Mote[] = [];
    let frame = 0;
    let running = true;
    let last = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const fill = () => {
      const { count, dust } = palette();
      motes = Array.from({ length: count }, () => spawn(window.innerWidth, window.innerHeight, dust, true));
    };

    const draw = (now: number) => {
      if (!running) return;
      const dt = Math.min(2, (now - last) / 16.67);
      last = now;
      const width = window.innerWidth;
      const height = window.innerHeight;
      const { dust } = palette();
      context.clearRect(0, 0, width, height);

      for (const mote of motes) {
        mote.life += dt;
        mote.x += mote.vx * dt;
        mote.y += mote.vy * dt;
        mote.vx += (Math.random() - 0.5) * (dust ? 0.01 : 0.02) * dt;
        const progress = mote.life / mote.max;
        const fade = progress < 0.12 ? progress / 0.12 : progress > 0.78 ? (1 - progress) / 0.22 : 1;
        const alpha = mote.alpha * fade;
        if (!dust && mote.r > 1.5) {
          context.beginPath();
          context.fillStyle = `rgba(255, 150, 60, ${alpha * 0.22})`;
          context.arc(mote.x, mote.y, mote.r * 4, 0, Math.PI * 2);
          context.fill();
        }
        context.beginPath();
        context.fillStyle = dust
          ? `rgba(92, 58, 28, ${alpha})`
          : `rgba(255, ${140 + Math.round(mote.r * 28)}, 64, ${alpha})`;
        context.arc(mote.x, mote.y, mote.r, 0, Math.PI * 2);
        context.fill();
        const offscreen = mote.x < -24 || mote.x > width + 24 || mote.y < -24 || mote.y > height + 24;
        if (mote.life > mote.max || offscreen) {
          Object.assign(mote, spawn(width, height, dust, false));
          if (dust) mote.y = Math.random() * height;
        }
      }

      frame = requestAnimationFrame(draw);
    };

    resize();
    fill();
    frame = requestAnimationFrame(draw);

    const onResize = () => {
      resize();
      fill();
    };
    const onHidden = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(frame);
        return;
      }
      if (!running) {
        running = true;
        last = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };
    const onReduce = () => {
      if (!reduce.matches) return;
      running = false;
      cancelAnimationFrame(frame);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
    };
    const themeObserver = new MutationObserver(() => fill());

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onHidden);
    reduce.addEventListener("change", onReduce);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onHidden);
      reduce.removeEventListener("change", onReduce);
      themeObserver.disconnect();
    };
  }, []);

  return (
    <>
      <div className="ambient-veil" aria-hidden="true" />
      <div className="room-mark" aria-hidden="true" />
      <canvas ref={canvasRef} className="ambient-motes" aria-hidden="true" />
      <div className="ambient-grain" aria-hidden="true" />
    </>
  );
}
