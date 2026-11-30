import { footprintOfSpec, resolveSpec, specBaseY, type BlueprintSpec } from "./blueprint.js";
import { groundHeightAt } from "./land.js";

/** A rise above this, across the footprint, is too steep to seat. */
export const SLOPE_LIMIT = 0.55;

export type Seat = { y: number; rise: number; high: number; low: number; base: number };

/**
 * Puts the blueprint's base on the highest ground sample under its footprint.
 * Rejects a slope that would leave one side buried.
 */
export function seatPlacement(
  spec: BlueprintSpec,
  x: number,
  z: number,
  rotation = 0,
  options: { allowSteep?: boolean } = {},
): Seat | { error: string } {
  const resolved = resolveSpec(spec);
  const radius = Math.max(0.35, footprintOfSpec(resolved));
  const base = specBaseY(resolved);
  const corners: [number, number][] = [
    [0, 0],
    [radius, radius],
    [radius, -radius],
    [-radius, radius],
    [-radius, -radius],
  ];
  const samples: number[] = [];
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  for (const [lx, lz] of corners) {
    const wx = x + lx * cos - lz * sin;
    const wz = z + lx * sin + lz * cos;
    samples.push(groundHeightAt(wx, wz));
  }
  const high = Math.max(...samples);
  const low = Math.min(...samples);
  const rise = Math.round((high - low) * 100) / 100;
  if (rise > SLOPE_LIMIT && !options.allowSteep) {
    return {
      error: `The ground under this footprint rises ${rise} units, from ${low.toFixed(2)} to ${high.toFixed(2)}. That is steeper than ${SLOPE_LIMIT}, so the base would sit in the slope. Try a flatter spot nearby.`,
    };
  }
  return {
    y: Math.round((high - base) * 100) / 100,
    rise,
    high,
    low,
    base,
  };
}
