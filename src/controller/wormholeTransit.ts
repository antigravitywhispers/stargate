/**
 * Pure wormhole transit detection, one-way travel rules, same-place dialing guards,
 * and destination routing helpers.
 * Kept Three.js-free so both runtime code and Vitest unit tests can exercise exact rules.
 */

export type WormholeTravelDirection = 'none' | 'outgoing' | 'incoming';

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface EventHorizonCrossingResult {
  readonly crossed: boolean;
  readonly entryX: number;
  readonly entryY: number;
  /** -1 when crossing from front (+Z) into back (-Z); +1 when crossing from back (-Z) into front (+Z). */
  readonly direction: 1 | -1;
}

/**
 * Checks whether a camera movement segment in Stargate-local space passed through the
 * circular Event Horizon plane (z = 0, centered at (0, gateCenterY), radius = innerRadius).
 */
export function detectEventHorizonCrossing(
  prevLocal: Vec3Like,
  curLocal: Vec3Like,
  gateCenterY: number,
  innerRadius: number,
  edgeMargin = 0.14,
): EventHorizonCrossingResult {
  const crossedFrontToBack = prevLocal.z > 0 && curLocal.z <= 0;
  const crossedBackToFront = prevLocal.z < 0 && curLocal.z >= 0;

  if (!crossedFrontToBack && !crossedBackToFront) {
    return { crossed: false, entryX: 0, entryY: gateCenterY, direction: -1 };
  }

  const dz = prevLocal.z - curLocal.z;
  if (Math.abs(dz) < 1e-6) {
    return { crossed: false, entryX: 0, entryY: gateCenterY, direction: -1 };
  }

  const t = prevLocal.z / dz;
  const ix = prevLocal.x + (curLocal.x - prevLocal.x) * t;
  const iy = prevLocal.y + (curLocal.y - prevLocal.y) * t;

  const usableRadius = Math.max(0.25, innerRadius - edgeMargin);
  const distFromCenter = Math.hypot(ix, iy - gateCenterY);

  if (distFromCenter >= usableRadius) {
    return { crossed: false, entryX: ix, entryY: iy, direction: crossedFrontToBack ? -1 : 1 };
  }

  return {
    crossed: true,
    entryX: ix,
    entryY: iy,
    direction: crossedFrontToBack ? -1 : 1,
  };
}

/**
 * Maps canonical addresses that correspond to a specific playable world scene.
 */
export function getEnvironmentIdForAddress(addressIdOrName: string | null | undefined): string | null {
  const normalized = addressIdOrName?.trim().toLowerCase() ?? '';
  if (normalized === 'abydos') return 'abydos-desert';
  if (normalized === 'earth' || normalized === 'earth (sgc)') return 'sgc-bunker';
  return null;
}

/**
 * Returns true if the address corresponds to the world the viewer is already standing in.
 * Stargates cannot dial their own planetary address.
 */
export function isSamePlaceAddress(
  currentEnvId: string,
  addressIdOrName: string | null | undefined,
): boolean {
  const mappedEnv = getEnvironmentIdForAddress(addressIdOrName);
  return mappedEnv !== null && mappedEnv === currentEnvId;
}

/**
 * Canonical SG-1 one-way wormhole traversal rule:
 * You may only step through an ACTIVE, unblocked Stargate from the outgoing side where you dialed.
 */
export function canTraverseWormhole(
  phase: string,
  wormholeDirection: WormholeTravelDirection,
  isIrisBlocking: boolean,
): boolean {
  return phase === 'ACTIVE' && wormholeDirection === 'outgoing' && !isIrisBlocking;
}

/**
 * Chooses the destination world environment when stepping through an active outgoing Event Horizon:
 * - Dialing Abydos from any other world ALWAYS routes to 'abydos-desert'.
 * - Never ends up in the same world (`currentEnvId`) when any other world exists.
 * - Any other dialed address picks randomly among all other worlds.
 */
export function chooseTransitDestination(
  currentEnvId: string,
  allEnvIds: readonly string[],
  activeDestination: string | null,
  rng: () => number = Math.random,
): string {
  const normalizedDest = activeDestination?.trim().toLowerCase() ?? '';
  if (
    normalizedDest === 'abydos' &&
    currentEnvId !== 'abydos-desert' &&
    allEnvIds.includes('abydos-desert')
  ) {
    return 'abydos-desert';
  }

  const candidates = allEnvIds.filter((id) => id !== currentEnvId);
  if (candidates.length === 0) {
    return currentEnvId;
  }

  const r = Math.min(0.999999, Math.max(0, rng()));
  const idx = Math.floor(r * candidates.length);
  return candidates[idx];
}
