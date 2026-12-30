import { describe, expect, it } from 'vitest';
import {
  chooseTransitDestination,
  detectEventHorizonCrossing,
} from '../src/controller/wormholeTransit';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS } from '../src/scene/stargate';

const ALL_ENVS = ['snowy-forest', 'abydos-desert', 'alien-jungle', 'sgc-bunker'] as const;

describe('Event Horizon crossing detection', () => {
  it('detects crossing from front (+Z) through center of the aperture into (-Z)', () => {
    const res = detectEventHorizonCrossing(
      { x: 0.2, y: STARGATE_CENTER_Y, z: 0.8 },
      { x: 0.2, y: STARGATE_CENTER_Y, z: -0.4 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(true);
    expect(res.direction).toBe(-1);
    expect(res.entryX).toBeCloseTo(0.2, 4);
    expect(res.entryY).toBeCloseTo(STARGATE_CENTER_Y, 4);
  });

  it('detects crossing from back (-Z) into front (+Z) inside aperture', () => {
    const res = detectEventHorizonCrossing(
      { x: -0.6, y: STARGATE_CENTER_Y + 0.5, z: -0.5 },
      { x: -0.6, y: STARGATE_CENTER_Y + 0.5, z: 0.5 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(true);
    expect(res.direction).toBe(1);
    expect(res.entryX).toBeCloseTo(-0.6, 4);
  });

  it('rejects movement staying on the same side of the Event Horizon plane', () => {
    const res = detectEventHorizonCrossing(
      { x: 0, y: STARGATE_CENTER_Y, z: 2.0 },
      { x: 0, y: STARGATE_CENTER_Y, z: 0.35 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(false);
  });

  it('rejects crossing the z=0 plane outside the inner Stargate stone ring', () => {
    const res = detectEventHorizonCrossing(
      { x: STARGATE_INNER_RADIUS + 0.9, y: STARGATE_CENTER_Y, z: 1.0 },
      { x: STARGATE_INNER_RADIUS + 0.9, y: STARGATE_CENTER_Y, z: -1.0 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(res.crossed).toBe(false);
  });

  it('interpolates oblique trajectories at z=0 to reject grazing misses outside the ring', () => {
    // At z=0 (t=0.5), x = 3.2 -> outside STARGATE_INNER_RADIUS (2.515)
    const miss = detectEventHorizonCrossing(
      { x: 1.2, y: STARGATE_CENTER_Y, z: 1.0 },
      { x: 5.2, y: STARGATE_CENTER_Y, z: -1.0 },
      STARGATE_CENTER_Y,
      STARGATE_INNER_RADIUS,
    );
    expect(miss.crossed).toBe(false);
  });
});

describe('Wormhole transit destination selection', () => {
  it('always routes to abydos-desert when dialing Abydos from any starting world', () => {
    for (const startEnv of ALL_ENVS) {
      expect(chooseTransitDestination(startEnv, ALL_ENVS, 'Abydos', () => 0.99)).toBe('abydos-desert');
      expect(chooseTransitDestination(startEnv, ALL_ENVS, '  abydos ', () => 0.0)).toBe('abydos-desert');
    }
  });

  it('picks a random different world (never the current one) when dialing non-Abydos addresses', () => {
    const seen = new Set<string>();
    const samples = 60;
    for (let i = 0; i < samples; i++) {
      const dest = chooseTransitDestination('snowy-forest', ALL_ENVS, 'Chulak', () => i / samples);
      expect(dest).not.toBe('snowy-forest');
      seen.add(dest);
    }
    expect(seen).toEqual(new Set(['abydos-desert', 'alien-jungle', 'sgc-bunker']));
  });

  it('also picks a random different world for custom/null destinations', () => {
    for (const startEnv of ALL_ENVS) {
      const dest = chooseTransitDestination(startEnv, ALL_ENVS, null, () => 0.42);
      expect(dest).not.toBe(startEnv);
      expect(ALL_ENVS).toContain(dest);
    }
  });
});
