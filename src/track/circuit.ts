/**
 * The circuit, and the only place its shape is defined.
 *
 * Each point is a corner: where the two straights either side of it would meet, and the
 * radius that rounds it off. The centreline spline, road, kerbs, run-off, barriers, racing
 * line, DRS zones, sectors and scenery are all derived from this list. Move a point and
 * everything follows.
 *
 * Seen from above: x runs right, z runs down the page, y is height. The lap runs clockwise.
 */
export type RunoffKind = 'grass' | 'gravel' | 'asphalt';

export interface CircuitPoint {
  x: number;
  z: number;
  /** Track height at this corner. */
  y: number;
  /** Corner radius in metres. */
  r: number;
  name?: string;
  /** Full road width here. Blends to its neighbours. */
  width?: number;
  /** What sits on the outside of the corner. */
  runoff?: RunoffKind;
}

export interface CircuitDefinition {
  name: string;
  width: number;
  /** Distance of the start line after the last corner point, along the main straight. */
  startLineAfterLastCorner: number;
  /** Extra smoothing of the centreline. Turns arcs into spiral entries and exits. */
  smoothing: number;
  points: CircuitPoint[];
}

export const CIRCUIT: CircuitDefinition = {
  name: 'Circuito di Vellmare',
  width: 14,
  startLineAfterLastCorner: 330,
  smoothing: 9,
  points: [
    { x: 560, z: 0, y: 2, r: 27, name: 'Dogana', runoff: 'asphalt', width: 15 },
    { x: 470, z: 215, y: 3.5, r: 52, name: 'Lavatoio', runoff: 'grass' },
    { x: 700, z: 335, y: 8, r: 92, name: 'Ulivo', runoff: 'gravel' },
    { x: 655, z: 600, y: 14, r: 150, name: 'Onda Prima', runoff: 'gravel' },
    { x: 400, z: 670, y: 19, r: 135, name: 'Onda Lunga', runoff: 'gravel' },
    { x: 285, z: 915, y: 24, r: 150, name: 'Onda Ultima', runoff: 'gravel' },
    // The hairpin is two right-angles back to back.
    { x: -175, z: 940, y: 29, r: 17.5, name: 'Tornante', runoff: 'asphalt', width: 16 },
    { x: -168, z: 898, y: 29.5, r: 17.5, runoff: 'asphalt', width: 15 },
    { x: 115, z: 780, y: 25, r: 44, name: 'Cava', runoff: 'gravel' },
    { x: -70, z: 585, y: 19, r: 85, name: 'Cantiere', runoff: 'gravel' },
    { x: -330, z: 560, y: 13, r: 700, name: 'Discesa', runoff: 'grass' },
    { x: -735, z: 575, y: 8, r: 38, name: 'Faro', runoff: 'gravel' },
    { x: -650, z: 330, y: 6, r: 46, name: 'Porto', runoff: 'asphalt' },
    { x: -775, z: 215, y: 4, r: 42, name: 'Bacino', runoff: 'asphalt' },
    { x: -700, z: 0, y: 2, r: 74, name: 'Molo', runoff: 'gravel', width: 15 },
  ],
};
