import { describe, expect, it, vi } from 'vitest';
import {
  CANONICAL_ADDRESSES,
  findCanonicalAddress,
  MILKY_WAY_GLYPHS,
} from '../src/data/glyphs';
import {
  computeSpinDelta,
  DialController,
  type DialControllerHooks,
  type DialStateSnapshot,
} from '../src/controller/dialController';
import { DIAL_CHEVRON_TO_PHYSICAL_INDEX } from '../src/scene/stargate';

function createMockHooks() {
  let ringAngle = 0;
  const snapshots: DialStateSnapshot[] = [];
  const hooks: DialControllerHooks = {
    getRingAngle: () => ringAngle,
    getRingAngleForGlyph: (g) => ((g - 1) * Math.PI * 2) / 39,
    setRingAngle: (a) => {
      ringAngle = a;
    },
    setDialChevronGlow: vi.fn(),
    setTopChevronClamp: vi.fn(),
    setTopChevronFlash: vi.fn(),
    extinguishAllChevrons: vi.fn(),
    setDhdKeyPressed: vi.fn(),
    triggerDhdDomePress: vi.fn(),
    setDhdDomeState: vi.fn(),
    resetDhd: vi.fn(),
    triggerKawoosh: vi.fn(),
    setEventHorizonActive: vi.fn(),
    setShutdownProgress: vi.fn(),
    resetVfx: vi.fn(),
    playDhdButton: vi.fn(),
    playDhdDome: vi.fn(),
    startRingSpin: vi.fn(),
    updateRingSpin: vi.fn(),
    stopRingSpin: vi.fn(),
    playChevronLock: vi.fn(),
    playKawoosh: vi.fn(),
    startEventHorizonHum: vi.fn(),
    stopEventHorizonHum: vi.fn(),
    playShutdown: vi.fn(),
    playDialAbort: vi.fn(),
    onStateChange: (s) => snapshots.push(s),
  };
  return { hooks, snapshots, getAngle: () => ringAngle };
}

function advance(ctrl: DialController, totalSec: number, step = 0.02): void {
  const steps = Math.ceil(totalSec / step);
  for (let i = 0; i < steps; i++) {
    ctrl.update(step);
  }
}

describe('Milky Way glyphs & canonical addresses', () => {
  // Verifies all 39 glyphs are uniquely indexed 1..39 and have drawable geometry.
  it('contains 39 uniquely indexed glyphs with vector paths', () => {
    expect(MILKY_WAY_GLYPHS).toHaveLength(39);
    const ids = new Set(MILKY_WAY_GLYPHS.map((g) => g.id));
    expect(ids.size).toBe(39);
    for (let id = 1; id <= 39; id++) {
      expect(ids.has(id)).toBe(true);
    }
    for (const g of MILKY_WAY_GLYPHS) {
      expect(g.strokes.length + g.nodes.length).toBeGreaterThan(0);
    }
  });

  // Verifies every canonical SG-1 preset has 6 distinct valid DHD glyphs (2..39) and resolves by lookup.
  it.each(CANONICAL_ADDRESSES)(
    'validates canonical address $name ($id)',
    (addr) => {
      expect(addr.glyphs).toHaveLength(6);
      expect(new Set(addr.glyphs).size).toBe(6);
      for (const g of addr.glyphs) {
        expect(g).toBeGreaterThanOrEqual(2);
        expect(g).toBeLessThanOrEqual(39);
      }
      expect(addr.origin).toBe(1);
      expect(findCanonicalAddress(addr.glyphs)?.id).toBe(addr.id);
    },
  );

  // Verifies the 7 active Milky Way chevrons skip buried bottom chevrons (physical indices 4 & 5).
  it('maps dialing chevrons 1..7 to the 7 exposed physical chevron housings', () => {
    const mapped = Object.values(DIAL_CHEVRON_TO_PHYSICAL_INDEX);
    expect(mapped).toHaveLength(7);
    expect(new Set(mapped).size).toBe(7);
    expect(mapped).not.toContain(4);
    expect(mapped).not.toContain(5);
    expect(DIAL_CHEVRON_TO_PHYSICAL_INDEX[7]).toBe(0);
  });
});

describe('computeSpinDelta invariants', () => {
  const cases: Array<{ fromDeg: number; targetDeg: number; dir: 1 | -1 }> = [
    { fromDeg: 0, targetDeg: 90, dir: 1 },
    { fromDeg: 0, targetDeg: 90, dir: -1 },
    { fromDeg: 350, targetDeg: 10, dir: 1 },
    { fromDeg: 10, targetDeg: 350, dir: -1 },
    { fromDeg: 180, targetDeg: 180, dir: 1 },
    { fromDeg: 180, targetDeg: 185, dir: 1 },
  ];

  // Verifies ring spin deltas honor direction, enforce weighty minimum travel, and land on the exact target angle.
  it.each(cases)(
    'lands accurately from $fromDeg° to $targetDeg° (dir=$dir)',
    ({ fromDeg, targetDeg, dir }) => {
      const fromRad = (fromDeg * Math.PI) / 180;
      const targetRad = (targetDeg * Math.PI) / 180;
      const minTravel = (48 * Math.PI) / 180;
      const delta = computeSpinDelta(fromRad, targetRad, dir, minTravel);

      expect(Math.sign(delta)).toBe(dir);
      expect(Math.abs(delta)).toBeGreaterThanOrEqual(minTravel - 1e-6);

      const landed = (((fromRad + delta) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const expected = ((targetRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const angularErr = Math.abs(Math.atan2(Math.sin(landed - expected), Math.cos(landed - expected)));
      expect(angularErr).toBeLessThan(1e-6);
    },
  );
});

describe('DialController end-to-end dialing lifecycle', () => {
  // Verifies manual 6-glyph + dome dialing spins, locks 7 chevrons, triggers kawoosh + puddle, and shuts down cleanly.
  it('completes full 7-chevron dial, kawoosh, active event horizon, and shutdown', () => {
    const { hooks } = createMockHooks();
    const ctrl = new DialController(hooks);
    const abydos = CANONICAL_ADDRESSES[0];

    for (let i = 0; i < abydos.glyphs.length; i++) {
      const ok = ctrl.pressDhdGlyph(abydos.glyphs[i], i, i < 3);
      expect(ok).toBe(true);
    }
    // Duplicate or 7th glyph press before dome should be ignored cleanly
    expect(ctrl.pressDhdGlyph(abydos.glyphs[0], 0, true)).toBe(false);
    expect(ctrl.pressDhdGlyph(39, 37, false)).toBe(false);

    // Press red center crystal to queue Earth Point of Origin (Chevron 7)
    ctrl.pressDhdDome();
    expect(hooks.playDhdDome).toHaveBeenCalledTimes(1);

    // Advance until KAWOOSH begins
    let sawKawoosh = false;
    for (let step = 0; step < 1800; step++) {
      ctrl.update(0.02);
      const phase = ctrl.getSnapshot().phase;
      if (phase === 'KAWOOSH') sawKawoosh = true;
      if (phase === 'ACTIVE') break;
    }

    expect(sawKawoosh).toBe(true);
    expect(ctrl.getSnapshot().phase).toBe('ACTIVE');
    expect(ctrl.getSnapshot().lockedCount).toBe(7);
    expect(ctrl.getSnapshot().activeDestination).toBe('Abydos');
    expect(hooks.playChevronLock).toHaveBeenCalledTimes(7);
    expect(hooks.playChevronLock).toHaveBeenLastCalledWith(true);
    expect(hooks.triggerKawoosh).toHaveBeenCalledTimes(1);
    expect(hooks.playKawoosh).toHaveBeenCalledTimes(1);
    expect(hooks.startEventHorizonHum).toHaveBeenCalledTimes(1);

    // Pressing dome while active triggers clean shutdown back to IDLE
    ctrl.pressDhdDome();
    expect(ctrl.getSnapshot().phase).toBe('SHUTTING_DOWN');
    expect(hooks.playShutdown).toHaveBeenCalledTimes(1);

    advance(ctrl, 2.0);
    expect(ctrl.getSnapshot().phase).toBe('IDLE');
    expect(ctrl.getSnapshot().lockedCount).toBe(0);
    expect(ctrl.getSnapshot().dialedGlyphs).toHaveLength(0);
  });

  // Verifies pressing the red dome with an incomplete address (1..5 glyphs) cleanly aborts and resets.
  it('aborts and powers down when center dome is pressed with fewer than 6 glyphs', () => {
    const { hooks } = createMockHooks();
    const ctrl = new DialController(hooks);

    ctrl.pressDhdGlyph(9, 7, true);
    ctrl.pressDhdGlyph(2, 0, true);
    ctrl.pressDhdDome();

    expect(ctrl.getSnapshot().phase).toBe('ABORTING');
    expect(hooks.playDialAbort).toHaveBeenCalledTimes(1);
    expect(hooks.extinguishAllChevrons).toHaveBeenCalled();

    advance(ctrl, 1.4);
    expect(ctrl.getSnapshot().phase).toBe('IDLE');
    expect(ctrl.getSnapshot().dialedGlyphs).toHaveLength(0);
  });

  // Verifies forceKawoosh runs the rapid ~2.7s 7-chevron flash cascade, enters KAWOOSH, and settles into ACTIVE.
  it('rapidly flashes all 7 chevrons (~2.7s) before kawoosh from idle or active state', () => {
    const { hooks } = createMockHooks();
    const ctrl = new DialController(hooks);
    const chulak = CANONICAL_ADDRESSES[1];

    ctrl.forceKawoosh(chulak);
    expect(ctrl.getSnapshot().phase).toBe('CHEVRON_CASCADE');
    expect(ctrl.getSnapshot().lockedCount).toBe(0);

    // Mid-cascade (~1.2s): partial chevrons flashing sequentially
    advance(ctrl, 1.2);
    expect(ctrl.getSnapshot().phase).toBe('CHEVRON_CASCADE');
    expect(ctrl.getSnapshot().lockedCount).toBeGreaterThanOrEqual(3);
    expect(ctrl.getSnapshot().lockedCount).toBeLessThan(7);

    // Finish cascade (~2.7s total) -> immediately enters KAWOOSH with all 7 locked!
    advance(ctrl, 1.6);
    expect(ctrl.getSnapshot().phase).toBe('KAWOOSH');
    expect(ctrl.getSnapshot().lockedCount).toBe(7);
    expect(ctrl.getSnapshot().activeDestination).toBe('Chulak');
    expect(hooks.playChevronLock).toHaveBeenCalledTimes(7);
    expect(hooks.triggerKawoosh).toHaveBeenCalledTimes(1);
    expect(hooks.playKawoosh).toHaveBeenCalledTimes(1);

    advance(ctrl, 3.6);
    expect(ctrl.getSnapshot().phase).toBe('ACTIVE');

    // Re-triggering while active cleanly restarts the cascade + kawoosh
    ctrl.forceKawoosh(chulak);
    expect(ctrl.getSnapshot().phase).toBe('CHEVRON_CASCADE');
    advance(ctrl, 2.8);
    expect(ctrl.getSnapshot().phase).toBe('KAWOOSH');
    expect(hooks.triggerKawoosh).toHaveBeenCalledTimes(2);
  });
});
