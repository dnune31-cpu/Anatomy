/**
 * Normalised slip curve. `rho` is combined slip measured in units of peak slip, so grip
 * rises to 1 at rho = 1 and falls away beyond it. Braking and cornering both feed rho,
 * which is what makes them share one grip limit.
 */
export function slipCurve(rho: number, shape: number): number {
  const b = Math.tan(Math.PI / (2 * shape));
  return Math.sin(shape * Math.atan(b * rho));
}

/** Combined slip needed for a given share of peak grip. Used by the AI and the assists. */
export function inverseSlipCurve(share: number, shape: number): number {
  const b = Math.tan(Math.PI / (2 * shape));
  return Math.tan(Math.asin(Math.min(share, 1)) / shape) / b;
}
