import React, { useEffect, useRef, useState } from "react";

const POINTS = 96;
const RAMP = 96;
const SHIMMER_S = 1.6;
const SHIMMER_W = 0.22;
const IDLE_BREATH_HZ = 0.22;
const DPR_CAP = 2;

const MORPH = { stiffness: 64, damping: 16, mass: 1 };

// [idle, thinking]
const SPAN = [0.52, 0.72];
const BRIGHT = [0.76, 1.0];

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(u) {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
}

function bump(p) {
  return 0.5 + 0.5 * Math.cos(2 * Math.PI * p);
}

function stepSpring(state, target, cfg, dt) {
  const f = -cfg.stiffness * (state.x - target) - cfg.damping * state.v;
  const a = f / cfg.mass;
  state.v += a * dt;
  state.x += state.v * dt;
}

function createEngine(initialPhase) {
  const isThinking = initialPhase === "thinking";
  const win = new Float32Array(POINTS + 1);
  for (let i = 0; i <= POINTS; i++) {
    const u = (i / POINTS) * 2 - 1;
    const q = 1 - u * u;
    win[i] = q * q;
  }
  return {
    w: [
      { x: isThinking ? 0 : 1, v: 0 },
      { x: isThinking ? 1 : 0, v: 0 },
    ],
    clock: 0,
    shimmerT: 0,
    lastPhase: initialPhase,
    ys: new Float32Array(POINTS + 1),
    win,
    ramp: null,
    rampData: null,
  };
}

function thickness(e, i, shimmerAt) {
  if (Number.isNaN(shimmerAt)) return 0.25 + 0.75 * Math.sqrt(e.win[i]);
  const u = (i / POINTS) * 2 - 1;
  const d = (u - shimmerAt) / SHIMMER_W;
  return Math.exp(-d * d) * e.win[i];
}

function ribbon(ctx, e, x0, dx, base, half, shimmerAt) {
  ctx.beginPath();
  for (let i = 0; i <= POINTS; i++) {
    const y = base - e.ys[i] - half * thickness(e, i, shimmerAt);
    if (i === 0) ctx.moveTo(x0, y);
    else ctx.lineTo(x0 + i * dx, y);
  }
  for (let i = POINTS; i >= 0; i--) {
    ctx.lineTo(x0 + i * dx, base - e.ys[i] + half * thickness(e, i, shimmerAt));
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Lightweight monochrome Canvas 2D bottom-edge beam for the prompt box.
 * Pauses its animation loop completely when `active` is false or the document is hidden.
 */
export function HandoffBeam({
  phase = "idle",
  active = true,
  radius = 24,
  reach = 26,
  intensity = 1,
  center = 0.5,
  heldLevel = 0.75,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const sizeRef = useRef({ width: 0, height: reach });
  const propsRef = useRef({ phase, active, reach, intensity, center, heldLevel });

  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    propsRef.current = { phase, active, reach, intensity, center, heldLevel };
  }, [phase, active, reach, intensity, center, heldLevel]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduceMotion(mq.matches);
    const onChange = (e) => setReduceMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      sizeRef.current = { width: rect.width, height: reach };
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [reach]);

  useEffect(() => {
    if (!active) return;

    let rafId = 0;
    let lastTs = performance.now();
    let stopped = false;

    const drawFrame = (nowTs) => {
      if (stopped) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const dtRaw = (nowTs - lastTs) / 1000;
      lastTs = nowTs;
      const dt = reduceMotion ? 0 : Math.min(0.05, Math.max(0.001, dtRaw));

      const L = propsRef.current;
      const cssW = sizeRef.current.width;
      const cssH = L.reach;
      if (cssW <= 0 || cssH <= 0) {
        if (!reduceMotion) rafId = requestAnimationFrame(drawFrame);
        return;
      }

      if (!engineRef.current) {
        engineRef.current = createEngine(L.phase);
      }
      const e = engineRef.current;
      e.clock += dt;
      const t = reduceMotion ? 0.8 : e.clock;

      if (L.phase === "thinking" && e.lastPhase !== "thinking") {
        e.shimmerT = 0;
      }
      e.lastPhase = L.phase;

      const targetThinking = L.phase === "thinking" ? 1 : 0;
      if (reduceMotion) {
        e.w[0].x = 1 - targetThinking;
        e.w[0].v = 0;
        e.w[1].x = targetThinking;
        e.w[1].v = 0;
      } else {
        stepSpring(e.w[0], 1 - targetThinking, MORPH, dt);
        stepSpring(e.w[1], targetThinking, MORPH, dt);
      }

      const wI = clamp01(e.w[0].x);
      const wT = clamp01(e.w[1].x);

      if (!reduceMotion) {
        e.shimmerT += dt * (0.35 + 0.65 * wT);
      }
      const shimmerAt = reduceMotion ? 0 : -1.4 + 2.8 * ((e.shimmerT / SHIMMER_S) % 1);
      const breath = reduceMotion ? 0 : Math.sin(2 * Math.PI * IDLE_BREATH_HZ * t);

      const span = wI * SPAN[0] + wT * SPAN[1];
      const bright = wI * (BRIGHT[0] + 0.12 * breath) + wT * BRIGHT[1];
      const amp = cssH * 0.72;
      const held = clamp01(L.heldLevel);

      for (let i = 0; i <= POINTS; i++) {
        const u = (i / POINTS) * 2 - 1;
        const d = Math.sqrt(u * u + 0.004);
        // Smooth, visible idle wave along the bottom edge
        const idleWave =
          0.08 +
          0.22 * bump(1.2 * d - 0.42 * t) +
          0.11 * bump(2.2 * d + 0.32 * t);
        const sd = (u - shimmerAt) / (SHIMMER_W * 1.6);
        // Thinking wave: taller, faster traveling crests + bright shimmer crest
        const thinkWave =
          held *
          (0.22 +
            0.46 * Math.exp(-sd * sd) +
            0.24 * bump(1.4 * d - 0.85 * t) +
            0.12 * bump(2.6 * d + 0.65 * t));
        e.ys[i] = amp * e.win[i] * (wI * idleWave + wT * thinkWave);
      }

      if (!e.ramp) {
        e.ramp = document.createElement("canvas");
        e.ramp.width = RAMP;
        e.ramp.height = 1;
        const rctx = e.ramp.getContext("2d");
        e.rampData = rctx ? rctx.createImageData(RAMP, 1) : null;
      }

      const ramp = e.ramp;
      const data = e.rampData;
      if (!ramp || !data) return;

      // Monochrome white -> soft silver ramp matching ZNinja's black & white theme
      const px = data.data;
      for (let j = 0; j < RAMP; j++) {
        const u = ((j + 0.5) / RAMP) * 2 - 1;
        const d = u < 0 ? -u : u;
        const m = smoothstep01((d - 0.15) / 0.75);
        const sd = (u - shimmerAt) / SHIMMER_W;
        const lift = wT * Math.exp(-sd * sd);
        const q = 1 - d * d;
        const a = clamp01(bright * L.intensity * q * Math.sqrt(q) * (1 + 0.55 * lift));
        const o = j * 4;
        px[o] = 244 - 52 * m;
        px[o + 1] = 244 - 52 * m;
        px[o + 2] = 246 - 46 * m;
        px[o + 3] = a * 255;
      }
      const rctx = ramp.getContext("2d");
      if (!rctx) return;
      rctx.putImageData(data, 0, 0);

      const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, DPR_CAP);
      const bw = Math.max(1, Math.round(cssW * dpr));
      const bh = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(bw / cssW, 0, 0, bh / cssH, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, cssW, cssH);

      const spanPx = Math.max(8, span * cssW);
      const x0 = Math.min(cssW - spanPx, Math.max(0, L.center * cssW - spanPx / 2));
      const dx = spanPx / POINTS;
      const base = cssH - 1;
      const glow = 0.75;

      ctx.fillStyle = "#fff";
      for (let layer = 1; layer <= 3; layer++) {
        const f = layer / 3;
        ctx.globalAlpha = 0.04 * glow;
        ctx.beginPath();
        ctx.moveTo(x0, base);
        for (let i = 0; i <= POINTS; i++) {
          ctx.lineTo(x0 + i * dx, base - e.ys[i] * f);
        }
        ctx.lineTo(x0 + spanPx, base);
        ctx.closePath();
        ctx.fill();
      }

      ctx.globalAlpha = 0.07 * glow;
      ribbon(ctx, e, x0, dx, base, 5.2, Number.NaN);
      ctx.globalAlpha = 0.24 * glow;
      ribbon(ctx, e, x0, dx, base, 2.0, Number.NaN);
      ctx.globalAlpha = 1;
      ribbon(ctx, e, x0, dx, base, 0.85, Number.NaN);
      if (wT > 0.01) {
        ctx.globalAlpha = 0.5 * wT;
        ribbon(ctx, e, x0, dx, base, 1.5, shimmerAt);
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-in";
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(ramp, x0, 0, spanPx, cssH);
      ctx.globalCompositeOperation = "source-over";

      if (!reduceMotion && !document.hidden) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafId);
      } else if (!reduceMotion) {
        lastTs = performance.now();
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    if (!document.hidden) {
      rafId = requestAnimationFrame(drawFrame);
    }

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [active, reduceMotion]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300"
      style={{
        borderRadius: radius,
        opacity: active ? 1 : 0,
      }}
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-x-0 bottom-0 block"
        style={{ width: "100%", height: reach }}
      />
    </div>
  );
}

export default HandoffBeam;
