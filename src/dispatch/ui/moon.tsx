// The masthead's engraving: tonight's moon, cut in lines the way a printing plate would be. The
// phase is worked out from the date, so the front page changes a little every day.

import { useEffect, useRef } from "react";

const SYNODIC = 29.530588853;
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const NAMES = [
  "New moon",
  "Waxing crescent",
  "First quarter",
  "Waxing gibbous",
  "Full moon",
  "Waning gibbous",
  "Last quarter",
  "Waning crescent",
];

/** 0 is new, 0.5 full. */
export function moonPhase(now: number) {
  const days = (now - NEW_MOON) / 86_400_000;
  return (((days / SYNODIC) % 1) + 1) % 1;
}
export const moonName = (phase: number) => NAMES[Math.round(phase * 8) % 8];

// The maria, roughly where you'd see them: x, y, radius, darkness, on a disc of radius 1.
const MARIA = [
  [-0.38, -0.42, 0.32, 0.5],
  [-0.62, 0.05, 0.36, 0.42],
  [-0.2, 0.42, 0.22, 0.34],
  [0.2, -0.36, 0.2, 0.5],
  [0.38, -0.12, 0.23, 0.55],
  [0.66, -0.26, 0.13, 0.5],
  [0.6, 0.14, 0.18, 0.42],
  [0.08, 0.78, 0.07, -0.45],
  [-0.3, 0.02, 0.07, -0.4],
] as const;

function draw(canvas: HTMLCanvasElement, phase: number) {
  const size = canvas.clientWidth;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = canvas.height = size * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx || !size) return;
  ctx.scale(ratio, ratio);
  const r = size / 2 - 1;
  const angle = phase * Math.PI * 2;
  const light = { x: Math.sin(angle), z: -Math.cos(angle) };
  const gap = Math.max(1.9, size / 66);
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-0.32);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = "#1a1715";
  ctx.fill();
  ctx.fillStyle = "#e6b078";
  for (let line = -r * 1.08; line < r; line += gap) {
    for (let px = -r; px < r; px += 0.75) {
      const x = px / r;
      // Lines bow with the sphere.
      const y = (line + Math.sqrt(Math.max(0, 1 - x * x)) * r * 0.07) / r;
      const z2 = 1 - x * x - y * y;
      if (z2 <= 0) continue;
      let shade = Math.max(0, x * light.x + Math.sqrt(z2) * light.z);
      shade = shade ** 0.55;
      for (const [mx, my, mr, dark] of MARIA) {
        const d = Math.hypot(x - mx, y - my) / mr;
        const edge = 1 + 0.16 * Math.sin(Math.atan2(y - my, x - mx) * 5 + mx * 9);
        if (d < edge) shade *= 1 - dark * Math.min(1, (edge - d) * 3);
      }
      const width = Math.min(1, shade) * gap * 0.92;
      if (width > 0.16) ctx.fillRect(px, y * r - width / 2, 0.8, width);
    }
  }
}

export function Moon({ now, className }: { now: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const phase = Math.round(moonPhase(now) * 200) / 200;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const watch = new ResizeObserver(() => draw(canvas, phase));
    watch.observe(canvas);
    return () => watch.disconnect();
  }, [phase]);
  return <canvas ref={ref} role="img" aria-label={`Tonight’s moon: ${moonName(phase).toLowerCase()}`} className={className} />;
}

/** Contour lines behind the masthead, spreading from the moon. */
export function Contours({ className }: { className?: string }) {
  const rings = Array.from({ length: 9 }, (_, i) => {
    const points = Array.from({ length: 73 }, (__, k) => {
      const a = (k / 72) * Math.PI * 2;
      const radius = 82 + i * (17 + i * 2.4);
      const wobble = 1 + 0.09 * Math.sin(a * 3 + i * 0.35) + 0.05 * Math.sin(a * 5 - i * 0.6);
      return `${(400 + Math.cos(a) * radius * wobble * 1.75).toFixed(1)} ${(100 + Math.sin(a) * radius * wobble).toFixed(1)}`;
    });
    return `M${points.join("L")}Z`;
  });
  return (
    <svg aria-hidden viewBox="0 0 800 200" preserveAspectRatio="xMidYMid slice" className={className}>
      {rings.map((d, i) => (
        <path key={d} d={d} fill="none" stroke="#d9a878" strokeWidth={0.8} opacity={0.26 - i * 0.025} />
      ))}
    </svg>
  );
}
