import type { PrintJson } from "@funding/feed-client";
import styles from "./Home.module.css";

/**
 * The hero's backdrop, decorative: SOL's real hourly prints of the last week drawn as one line
 * that writes itself in on load, and a flat line through them, the fixed rate. The product in one
 * picture: floating in, fixed out. Pure CSS motion; reduced motion shows the finished drawing.
 */
export function HeroWave({ prints }: { prints: readonly PrintJson[] }) {
  if (prints.length < 24) return null;
  const W = 1600;
  const H = 520;
  const v = prints.map((p) => Number(BigInt(p.wad)) / 1e18);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  // Scale around the mean so the swings fill the band whatever the level; one outlier hour is
  // clipped to the band (the 96th percentile of the deviations sets the scale).
  const devs = v.map((n) => Math.abs(n - mean)).sort((a, b) => a - b);
  const dev = devs[Math.floor(devs.length * 0.96)] || 1;
  const x = (k: number) => (k / (v.length - 1)) * W;
  const y = (n: number) => H / 2 - Math.max(-1.1, Math.min(1.1, (n - mean) / dev)) * (H * 0.34);
  // Hourly steps, like Phoenix's prints: flat within the hour, a jump at each boundary.
  let d = `M0,${y(v[0] ?? mean).toFixed(1)}`;
  for (let k = 1; k < v.length; k++) {
    d += `H${x(k).toFixed(1)}V${y(v[k] ?? mean).toFixed(1)}`;
  }
  return (
    <svg
      className={styles.wave}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={d} pathLength={1} className={styles.waveFloat} />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} pathLength={1} className={styles.waveFixed} />
    </svg>
  );
}
