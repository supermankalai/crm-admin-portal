import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const LINE = { stroke: "#fff", strokeOpacity: 0.16, strokeWidth: 2, fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SOLID = { fill: "#fff", fillOpacity: 0.07, stroke: "#fff", strokeOpacity: 0.16, strokeWidth: 1.5 } as const;

/** Hanging lamps: x, where the shade sits, and the pulse offset so they don't glow in step. */
const LAMPS = [
  { x: 196, y: 54, delay: "0s" },
  { x: 312, y: 86, delay: "1.4s" },
  { x: 404, y: 40, delay: "2.6s" },
];

/** Dust drifting up through the light: x, start y, duration and delay. */
const DUST = [
  { x: 186, y: 300, d: "7s", t: "0s" },
  { x: 214, y: 360, d: "9s", t: "2s" },
  { x: 300, y: 330, d: "8s", t: "1s" },
  { x: 326, y: 400, d: "10s", t: "4s" },
  { x: 392, y: 280, d: "7.5s", t: "3s" },
  { x: 410, y: 350, d: "9.5s", t: "5.5s" },
];

/** Dumbbells on the rack, lightest on the left: head width and height grow along each shelf. */
function Dumbbell({ x, y, s }: { x: number; y: number; s: number }) {
  const w = 7 + s;
  const h = 12 + s * 1.6;
  return (
    <g>
      <rect x={x} y={y - h} width={w} height={h} rx={3} {...SOLID} />
      <rect x={x + w} y={y - h / 2 - 2} width={9} height={4} rx={2} {...SOLID} />
      <rect x={x + w + 9} y={y - h} width={w} height={h} rx={3} {...SOLID} />
    </g>
  );
}

/**
 * A quiet gym behind the sign-in panel's right side: a wall mirror, hanging lamps with light falling
 * to the floor, a dumbbell rack, a bench with a barbell and a kettlebell. Line art at low contrast so
 * it never competes with the text; the lamps breathe, dust drifts up through the light and a sheen
 * crosses the mirror now and then (globals.css, .gs-*). Decorative.
 */
export function GymScene({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 440 520" preserveAspectRatio="xMaxYMax meet" overflow="visible" className={cn("pointer-events-none", className)} aria-hidden focusable="false">
      <defs>
        <linearGradient id="gs-beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--brand)" stopOpacity="0.2" />
          <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="gs-bulb">
          <stop offset="0" stopColor="#FFD9A8" stopOpacity="1" />
          <stop offset="0.35" stopColor="var(--brand)" stopOpacity="0.55" />
          <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="gs-sheen" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="gs-mirror">
          <rect x="150" y="150" width="270" height="200" rx="8" />
        </clipPath>
      </defs>

      {/* Wall mirror with a sheen that crosses it */}
      <rect x="150" y="150" width="270" height="200" rx="8" {...LINE} strokeOpacity={0.1} />
      <path d="M190 330 L250 170 M214 330 L262 200" {...LINE} strokeOpacity={0.06} />
      <g clipPath="url(#gs-mirror)">
        <rect className="gs-sheen" x="60" y="140" width="90" height="220" fill="url(#gs-sheen)" />
      </g>

      {/* Light falling from each lamp */}
      {LAMPS.map((l) => (
        <path
          key={`beam-${l.x}`}
          className="gs-beam"
          style={{ animationDelay: l.delay } as CSSProperties}
          d={`M${l.x - 10} ${l.y + 18} L${l.x + 10} ${l.y + 18} L${l.x + 70} 500 L${l.x - 70} 500 Z`}
          fill="url(#gs-beam)"
        />
      ))}

      {/* Lamps: cords run up past the top of the picture to the panel's edge */}
      {LAMPS.map((l) => (
        <g key={`lamp-${l.x}`}>
          <path d={`M${l.x} -700 V${l.y}`} {...LINE} strokeOpacity={0.12} strokeWidth={1.5} />
          <path d={`M${l.x - 8} ${l.y} H${l.x + 8} L${l.x + 15} ${l.y + 16} H${l.x - 15} Z`} {...SOLID} fillOpacity={0.12} />
          <circle className="gs-glow" style={{ animationDelay: l.delay } as CSSProperties} cx={l.x} cy={l.y + 19} r="16" fill="url(#gs-bulb)" />
        </g>
      ))}

      {/* Dust in the light */}
      {DUST.map((p) => (
        <circle key={`${p.x}-${p.y}`} className="gs-dust" style={{ animationDuration: p.d, animationDelay: p.t } as CSSProperties} cx={p.x} cy={p.y} r="1.6" fill="#FFD9A8" />
      ))}

      {/* Floor */}
      <path d="M40 500 H440" {...LINE} strokeOpacity={0.12} />

      {/* Dumbbell rack: two shelves, five pairs each */}
      <path d="M262 408 V500 M432 408 V500 M262 430 H432 M262 474 H432" {...LINE} />
      {[0, 1, 2, 3, 4].map((k) => (
        <Dumbbell key={`top-${k}`} x={268 + k * 33} y={428} s={k * 0.8} />
      ))}
      {[0, 1, 2, 3, 4].map((k) => (
        <Dumbbell key={`low-${k}`} x={268 + k * 33} y={472} s={2 + k * 0.8} />
      ))}

      {/* Bench with a barbell on the floor in front of it */}
      <rect x="128" y="456" width="104" height="11" rx="5" {...SOLID} />
      <path d="M140 467 V500 M220 467 V500" {...LINE} />
      <path d="M96 486 H256" {...LINE} strokeOpacity={0.22} strokeWidth={3} />
      <circle cx="112" cy="486" r="13" {...SOLID} />
      <circle cx="240" cy="486" r="13" {...SOLID} />

      {/* Kettlebell */}
      <path d="M62 474 Q62 460 74 460 Q86 460 86 474" {...LINE} />
      <circle cx="74" cy="486" r="13" {...SOLID} />
    </svg>
  );
}
