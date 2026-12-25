/**
 * Milky Way Stargate SG-1 — Complete 39-Glyph Catalog, Procedural Vector Paths & Canonical Addresses
 *
 * Glyph 1 is Earth's Point of Origin ("At").
 * Glyphs 2–39 are the 38 universal Milky Way constellation symbols found on every DHD.
 */

export interface GlyphStroke {
  points: ReadonlyArray<readonly [number, number]>;
  closed?: boolean;
}

export interface GlyphNode {
  x: number;
  y: number;
  kind?: 'dot' | 'ring' | 'tri';
  r?: number;
}

export interface StargateGlyph {
  /** 1-indexed position on the Milky Way inner ring (1..39) */
  id: number;
  name: string;
  shortLabel: string;
  strokes: ReadonlyArray<GlyphStroke>;
  nodes: ReadonlyArray<GlyphNode>;
}

export interface GateAddress {
  id: string;
  name: string;
  subtitle: string;
  /** 6 destination glyph IDs (each in 2..39) */
  glyphs: readonly [number, number, number, number, number, number];
  /** 7th symbol Point of Origin (defaults to 1 = Earth) */
  origin: number;
}

/**
 * Coordinates are normalized in [-0.42, +0.42] around (0, 0),
 * with -Y = top (outward on ring / DHD) and +Y = bottom.
 */
export const MILKY_WAY_GLYPHS: readonly StargateGlyph[] = [
  // 1: Earth (Point of Origin — "At": pyramid + sun ring)
  {
    id: 1,
    name: 'Earth (Point of Origin)',
    shortLabel: 'At',
    strokes: [
      { points: [[-0.30, 0.34], [-0.20, 0.34], [0.0, -0.06], [0.20, 0.34], [0.30, 0.34]] },
    ],
    nodes: [{ x: 0.0, y: -0.25, kind: 'ring', r: 0.11 }],
  },
  // 2: Crater (Chalice / cup with star above)
  {
    id: 2,
    name: 'Crater',
    shortLabel: 'Cra',
    strokes: [
      { points: [[-0.24, -0.18], [-0.14, 0.18], [0.14, 0.18], [0.24, -0.18]] },
      { points: [[0.0, 0.18], [0.0, 0.34]] },
    ],
    nodes: [
      { x: 0.0, y: -0.26, kind: 'tri', r: 0.07 },
      { x: -0.14, y: 0.18, kind: 'dot' },
    ],
  },
  // 3: Virgo (Angular loop with diagonal tail)
  {
    id: 3,
    name: 'Virgo',
    shortLabel: 'Vir',
    strokes: [
      { points: [[-0.26, 0.04], [-0.08, -0.22], [0.18, -0.10], [0.04, 0.16], [-0.26, 0.04]] },
      { points: [[0.04, 0.16], [0.28, 0.28]] },
      { points: [[-0.08, -0.22], [-0.24, -0.32]] },
    ],
    nodes: [{ x: 0.18, y: -0.10, kind: 'dot' }, { x: 0.28, y: 0.28, kind: 'dot' }],
  },
  // 4: Bootes (Kite polygon with tail)
  {
    id: 4,
    name: 'Boötes',
    shortLabel: 'Boo',
    strokes: [
      { points: [[0.0, -0.32], [0.20, -0.08], [0.10, 0.20], [-0.12, 0.16], [-0.22, -0.10]], closed: true },
      { points: [[0.10, 0.20], [0.26, 0.34]] },
    ],
    nodes: [{ x: 0.0, y: -0.32, kind: 'dot' }, { x: -0.22, y: -0.10, kind: 'dot' }],
  },
  // 5: Centaurus (Multi-branched figure)
  {
    id: 5,
    name: 'Centaurus',
    shortLabel: 'Cen',
    strokes: [
      { points: [[-0.26, -0.24], [0.0, -0.08], [0.26, -0.22]] },
      { points: [[0.0, -0.08], [0.0, 0.14], [-0.22, 0.34]] },
      { points: [[0.0, 0.14], [0.24, 0.32]] },
      { points: [[-0.14, 0.04], [0.16, 0.04]] },
    ],
    nodes: [{ x: 0.0, y: -0.28, kind: 'tri', r: 0.065 }],
  },
  // 6: Libra (Scales / trapezoid with apex)
  {
    id: 6,
    name: 'Libra',
    shortLabel: 'Lib',
    strokes: [
      { points: [[-0.24, -0.14], [0.0, -0.30], [0.24, -0.14], [0.16, 0.18], [-0.16, 0.18], [-0.24, -0.14]] },
      { points: [[-0.16, 0.18], [-0.28, 0.32]] },
      { points: [[0.16, 0.18], [0.28, 0.32]] },
    ],
    nodes: [{ x: 0.0, y: -0.30, kind: 'dot' }],
  },
  // 7: Serpens Caput (Sharp crooked hook / zigzag U)
  {
    id: 7,
    name: 'Serpens Caput',
    shortLabel: 'Ser',
    strokes: [
      { points: [[-0.24, -0.28], [-0.24, 0.04], [-0.04, 0.04], [-0.04, 0.28], [0.24, 0.16], [0.14, -0.14]] },
    ],
    nodes: [{ x: -0.24, y: -0.28, kind: 'dot' }, { x: 0.14, y: -0.14, kind: 'tri', r: 0.065 }],
  },
  // 8: Norma (Right-angle carpenter's square / bracket)
  {
    id: 8,
    name: 'Norma',
    shortLabel: 'Nor',
    strokes: [
      { points: [[-0.20, -0.28], [-0.20, 0.26], [0.26, 0.26]] },
      { points: [[-0.20, -0.02], [0.14, -0.24]] },
    ],
    nodes: [{ x: 0.14, y: -0.24, kind: 'dot' }, { x: 0.04, y: 0.06, kind: 'tri', r: 0.065 }],
  },
  // 9: Scorpius (Iconic J-hook stinger + 3-claw fork)
  {
    id: 9,
    name: 'Scorpius',
    shortLabel: 'Sco',
    strokes: [
      { points: [[-0.28, -0.28], [-0.14, -0.12], [-0.02, 0.14], [0.16, 0.30], [0.30, 0.16], [0.22, 0.02]] },
      { points: [[-0.14, -0.12], [-0.30, -0.04]] },
      { points: [[-0.14, -0.12], [-0.04, -0.30]] },
    ],
    nodes: [{ x: 0.22, y: 0.02, kind: 'dot' }, { x: -0.14, y: -0.12, kind: 'dot' }],
  },
  // 10: Corona Australis (Curved arc crown)
  {
    id: 10,
    name: 'Corona Australis',
    shortLabel: 'CrA',
    strokes: [
      { points: [[-0.28, -0.12], [-0.18, 0.12], [0.0, 0.22], [0.18, 0.12], [0.28, -0.12]] },
    ],
    nodes: [
      { x: -0.28, y: -0.12, kind: 'dot' },
      { x: 0.0, y: 0.22, kind: 'dot' },
      { x: 0.28, y: -0.12, kind: 'dot' },
      { x: 0.0, y: -0.14, kind: 'ring', r: 0.07 },
    ],
  },
  // 11: Scutum (Compact shield diamond)
  {
    id: 11,
    name: 'Scutum',
    shortLabel: 'Sct',
    strokes: [
      { points: [[0.0, -0.30], [0.24, -0.06], [0.14, 0.26], [-0.14, 0.26], [-0.24, -0.06]], closed: true },
      { points: [[-0.24, -0.06], [0.24, -0.06]] },
    ],
    nodes: [{ x: 0.0, y: -0.30, kind: 'dot' }],
  },
  // 12: Sagittarius (Teapot trapezoid + bow/spout)
  {
    id: 12,
    name: 'Sagittarius',
    shortLabel: 'Sgr',
    strokes: [
      { points: [[-0.22, 0.18], [-0.16, -0.16], [0.12, -0.20], [0.22, 0.12]], closed: true },
      { points: [[0.12, -0.20], [0.30, -0.30]] },
      { points: [[-0.16, -0.16], [-0.32, 0.02], [-0.22, 0.18]] },
      { points: [[0.0, 0.16], [0.08, 0.34]] },
    ],
    nodes: [{ x: 0.30, y: -0.30, kind: 'dot' }],
  },
  // 13: Aquila (Soaring diamond-winged eagle)
  {
    id: 13,
    name: 'Aquila',
    shortLabel: 'Aql',
    strokes: [
      { points: [[-0.30, -0.08], [0.0, -0.24], [0.30, -0.08], [0.0, 0.30], [-0.30, -0.08]] },
      { points: [[0.0, -0.24], [0.0, 0.30]] },
    ],
    nodes: [{ x: 0.0, y: -0.04, kind: 'dot' }],
  },
  // 14: Microscopium (Tall stepped bar with lower loop)
  {
    id: 14,
    name: 'Microscopium',
    shortLabel: 'Mic',
    strokes: [
      { points: [[-0.16, -0.30], [0.10, -0.12], [0.10, 0.26], [-0.18, 0.26]] },
      { points: [[0.10, 0.06], [0.28, 0.06]] },
    ],
    nodes: [{ x: -0.16, y: -0.30, kind: 'dot' }, { x: -0.18, y: 0.26, kind: 'tri', r: 0.065 }],
  },
  // 15: Capricornus (Angular horned inverted triangle + tail)
  {
    id: 15,
    name: 'Capricornus',
    shortLabel: 'Cap',
    strokes: [
      { points: [[-0.30, -0.20], [0.24, -0.16], [0.02, 0.26], [-0.30, -0.20]] },
      { points: [[0.24, -0.16], [0.34, -0.30]] },
    ],
    nodes: [{ x: -0.30, y: -0.20, kind: 'dot' }, { x: 0.02, y: 0.26, kind: 'dot' }],
  },
  // 16: Piscis Austrinus (Sleek fish loop + tail fin)
  {
    id: 16,
    name: 'Piscis Austrinus',
    shortLabel: 'PsA',
    strokes: [
      { points: [[-0.30, 0.02], [-0.04, -0.18], [0.26, 0.0], [-0.04, 0.18]], closed: true },
      { points: [[0.26, 0.0], [0.34, -0.16]] },
      { points: [[0.26, 0.0], [0.34, 0.16]] },
    ],
    nodes: [{ x: -0.30, y: 0.02, kind: 'ring', r: 0.065 }],
  },
  // 17: Equuleus (Compact four-star trapezoid)
  {
    id: 17,
    name: 'Equuleus',
    shortLabel: 'Equ',
    strokes: [
      { points: [[-0.18, -0.22], [0.18, -0.14], [0.12, 0.22], [-0.22, 0.10]], closed: true },
    ],
    nodes: [{ x: 0.18, y: -0.14, kind: 'dot' }, { x: -0.22, y: 0.10, kind: 'dot' }],
  },
  // 18: Aquarius (Double wave / zig-zag streams)
  {
    id: 18,
    name: 'Aquarius',
    shortLabel: 'Aqr',
    strokes: [
      { points: [[-0.30, -0.16], [-0.10, -0.28], [0.06, -0.06], [0.28, -0.20]] },
      { points: [[-0.26, 0.16], [-0.04, 0.04], [0.12, 0.26], [0.30, 0.10]] },
    ],
    nodes: [{ x: 0.06, y: -0.06, kind: 'dot' }, { x: -0.04, y: 0.04, kind: 'dot' }],
  },
  // 19: Pegasus (Great Square + wing legs)
  {
    id: 19,
    name: 'Pegasus',
    shortLabel: 'Peg',
    strokes: [
      { points: [[-0.16, -0.16], [0.16, -0.16], [0.16, 0.16], [-0.16, 0.16]], closed: true },
      { points: [[-0.16, -0.16], [-0.32, -0.28]] },
      { points: [[0.16, -0.16], [0.32, -0.26]] },
      { points: [[0.16, 0.16], [0.30, 0.30]] },
    ],
    nodes: [{ x: -0.16, y: 0.16, kind: 'dot' }],
  },
  // 20: Sculptor (Vertical backbone with offset cross-bars)
  {
    id: 20,
    name: 'Sculptor',
    shortLabel: 'Scl',
    strokes: [
      { points: [[0.0, -0.32], [0.0, 0.32]] },
      { points: [[-0.22, -0.16], [0.18, -0.08]] },
      { points: [[-0.18, 0.14], [0.24, 0.08]] },
    ],
    nodes: [{ x: 0.0, y: -0.32, kind: 'dot' }, { x: 0.0, y: 0.32, kind: 'dot' }],
  },
  // 21: Pisces (V-cord joining two small diamond loops)
  {
    id: 21,
    name: 'Pisces',
    shortLabel: 'Psc',
    strokes: [
      { points: [[-0.26, -0.22], [0.0, 0.28], [0.26, -0.18]] },
      { points: [[-0.26, -0.22], [-0.34, -0.08], [-0.20, -0.06], [-0.26, -0.22]] },
      { points: [[0.26, -0.18], [0.34, -0.04], [0.18, -0.04], [0.26, -0.18]] },
    ],
    nodes: [{ x: 0.0, y: 0.28, kind: 'ring', r: 0.06 }],
  },
  // 22: Andromeda (Forked sweeping arc)
  {
    id: 22,
    name: 'Andromeda',
    shortLabel: 'And',
    strokes: [
      { points: [[-0.28, 0.26], [-0.08, 0.04], [0.12, -0.14], [0.30, -0.28]] },
      { points: [[-0.08, 0.04], [-0.26, -0.16], [-0.04, -0.30]] },
      { points: [[0.12, -0.14], [0.28, 0.14]] },
    ],
    nodes: [{ x: -0.28, y: 0.26, kind: 'dot' }],
  },
  // 23: Triangulum (Crisp acute triangle + small star)
  {
    id: 23,
    name: 'Triangulum',
    shortLabel: 'Tri',
    strokes: [
      { points: [[-0.26, 0.26], [0.0, -0.30], [0.26, 0.20]], closed: true },
    ],
    nodes: [
      { x: 0.0, y: -0.30, kind: 'dot' },
      { x: -0.26, y: 0.26, kind: 'dot' },
      { x: 0.26, y: 0.20, kind: 'dot' },
    ],
  },
  // 24: Aries (Curved ram-horn arc of 4 stars)
  {
    id: 24,
    name: 'Aries',
    shortLabel: 'Ari',
    strokes: [
      { points: [[-0.28, -0.18], [0.02, -0.12], [0.22, 0.04], [0.28, 0.26]] },
    ],
    nodes: [
      { x: -0.28, y: -0.18, kind: 'dot' },
      { x: 0.02, y: -0.12, kind: 'dot' },
      { x: 0.22, y: 0.04, kind: 'dot' },
      { x: 0.28, y: 0.26, kind: 'dot' },
    ],
  },
  // 25: Perseus (Wishbone / arched warrior)
  {
    id: 25,
    name: 'Perseus',
    shortLabel: 'Per',
    strokes: [
      { points: [[0.0, -0.32], [0.04, -0.04], [-0.22, 0.26]] },
      { points: [[0.04, -0.04], [0.24, 0.28]] },
      { points: [[-0.24, -0.14], [0.04, -0.04], [0.24, -0.16]] },
    ],
    nodes: [{ x: 0.0, y: -0.32, kind: 'dot' }, { x: -0.24, y: -0.14, kind: 'ring', r: 0.055 }],
  },
  // 26: Cetus (Sprawling sea-monster spine + head loop + forked tail)
  {
    id: 26,
    name: 'Cetus',
    shortLabel: 'Cet',
    strokes: [
      { points: [[-0.32, -0.10], [-0.18, -0.26], [-0.04, -0.10], [-0.18, 0.04]], closed: true },
      { points: [[-0.04, -0.10], [0.14, 0.12], [0.30, 0.04]] },
      { points: [[0.14, 0.12], [0.28, 0.30]] },
    ],
    nodes: [{ x: -0.18, y: -0.26, kind: 'dot' }],
  },
  // 27: Taurus (Hyades V-face + diverging bull horns)
  {
    id: 27,
    name: 'Taurus',
    shortLabel: 'Tau',
    strokes: [
      { points: [[-0.28, -0.30], [-0.06, 0.02], [0.0, 0.16], [0.06, 0.02], [0.28, -0.30]] },
      { points: [[0.0, 0.16], [-0.18, 0.32]] },
      { points: [[0.0, 0.16], [0.22, 0.30]] },
    ],
    nodes: [{ x: 0.06, y: 0.02, kind: 'ring', r: 0.06 }],
  },
  // 28: Auriga (Closed pentagonal chariot wheel)
  {
    id: 28,
    name: 'Auriga',
    shortLabel: 'Aur',
    strokes: [
      { points: [[0.0, -0.32], [0.26, -0.10], [0.18, 0.24], [-0.18, 0.24], [-0.26, -0.10]], closed: true },
    ],
    nodes: [{ x: 0.0, y: -0.32, kind: 'ring', r: 0.065 }],
  },
  // 29: Eridanus (Meandering celestial S/Z river)
  {
    id: 29,
    name: 'Eridanus',
    shortLabel: 'Eri',
    strokes: [
      { points: [[-0.26, -0.30], [0.08, -0.26], [0.18, -0.06], [-0.16, 0.04], [-0.12, 0.24], [0.24, 0.30]] },
    ],
    nodes: [{ x: -0.26, y: -0.30, kind: 'dot' }, { x: 0.24, y: 0.30, kind: 'ring', r: 0.06 }],
  },
  // 30: Orion (Classic hourglass with 3-star belt)
  {
    id: 30,
    name: 'Orion',
    shortLabel: 'Ori',
    strokes: [
      { points: [[-0.24, -0.30], [0.24, -0.30], [0.08, 0.0], [0.24, 0.30], [-0.24, 0.30], [-0.08, 0.0]], closed: true },
      { points: [[-0.14, 0.0], [0.14, 0.0]] },
    ],
    nodes: [
      { x: -0.08, y: 0.0, kind: 'dot' },
      { x: 0.0, y: 0.0, kind: 'dot' },
      { x: 0.08, y: 0.0, kind: 'dot' },
    ],
  },
  // 31: Canis Minor (Twin-star diagonal bar with angled accent)
  {
    id: 31,
    name: 'Canis Minor',
    shortLabel: 'CMi',
    strokes: [
      { points: [[-0.26, 0.22], [0.24, -0.22]] },
      { points: [[-0.08, -0.16], [0.08, -0.16]] },
    ],
    nodes: [
      { x: -0.26, y: 0.22, kind: 'ring', r: 0.07 },
      { x: 0.24, y: -0.22, kind: 'dot' },
    ],
  },
  // 32: Monoceros (Elongated unicorn spine with angled side branches)
  {
    id: 32,
    name: 'Monoceros',
    shortLabel: 'Mon',
    strokes: [
      { points: [[-0.30, 0.14], [-0.04, 0.0], [0.28, -0.16]] },
      { points: [[-0.04, 0.0], [-0.14, -0.28]] },
      { points: [[-0.04, 0.0], [0.16, 0.28]] },
    ],
    nodes: [{ x: 0.28, y: -0.16, kind: 'dot' }, { x: -0.14, y: -0.28, kind: 'dot' }],
  },
  // 33: Gemini (Parallel twin pillars joined by crossbars)
  {
    id: 33,
    name: 'Gemini',
    shortLabel: 'Gem',
    strokes: [
      { points: [[-0.18, -0.30], [-0.18, 0.30]] },
      { points: [[0.18, -0.30], [0.18, 0.30]] },
      { points: [[-0.26, -0.24], [0.26, -0.24]] },
      { points: [[-0.26, 0.24], [0.26, 0.24]] },
    ],
    nodes: [{ x: -0.18, y: -0.30, kind: 'dot' }, { x: 0.18, y: -0.30, kind: 'dot' }],
  },
  // 34: Hydra (Long undulating serpent + polygonal head)
  {
    id: 34,
    name: 'Hydra',
    shortLabel: 'Hya',
    strokes: [
      { points: [[-0.28, -0.20], [-0.16, -0.30], [-0.06, -0.18], [-0.18, -0.08]], closed: true },
      { points: [[-0.06, -0.18], [0.06, 0.04], [-0.08, 0.18], [0.18, 0.28], [0.32, 0.18]] },
    ],
    nodes: [{ x: 0.32, y: 0.18, kind: 'dot' }],
  },
  // 35: Lynx (Stepped diagonal zig-zag chain)
  {
    id: 35,
    name: 'Lynx',
    shortLabel: 'Lyn',
    strokes: [
      { points: [[-0.30, -0.24], [-0.12, -0.14], [-0.04, 0.02], [0.16, 0.08], [0.30, 0.28]] },
    ],
    nodes: [
      { x: -0.30, y: -0.24, kind: 'dot' },
      { x: -0.04, y: 0.02, kind: 'dot' },
      { x: 0.30, y: 0.28, kind: 'dot' },
    ],
  },
  // 36: Cancer (Mirrored Y / crab pincer fork)
  {
    id: 36,
    name: 'Cancer',
    shortLabel: 'Cnc',
    strokes: [
      { points: [[-0.24, -0.28], [0.0, -0.02], [0.24, -0.26]] },
      { points: [[0.0, -0.02], [0.0, 0.16], [-0.22, 0.32]] },
      { points: [[0.0, 0.16], [0.22, 0.30]] },
    ],
    nodes: [{ x: 0.0, y: -0.02, kind: 'ring', r: 0.06 }],
  },
  // 37: Sextans (Wide V-bracket + offset star bar)
  {
    id: 37,
    name: 'Sextans',
    shortLabel: 'Sex',
    strokes: [
      { points: [[-0.28, -0.14], [0.0, 0.24], [0.28, -0.14]] },
      { points: [[-0.16, -0.26], [0.16, -0.26]] },
    ],
    nodes: [{ x: 0.0, y: 0.24, kind: 'dot' }],
  },
  // 38: Leo Minor (Compact tilted triangular wedge)
  {
    id: 38,
    name: 'Leo Minor',
    shortLabel: 'LMi',
    strokes: [
      { points: [[-0.28, 0.16], [-0.04, -0.22], [0.28, 0.06], [0.0, 0.22], [-0.28, 0.16]] },
    ],
    nodes: [{ x: -0.04, y: -0.22, kind: 'dot' }, { x: 0.28, y: 0.06, kind: 'dot' }],
  },
  // 39: Leo (Sickle question-mark mane + hind triangle)
  {
    id: 39,
    name: 'Leo',
    shortLabel: 'Leo',
    strokes: [
      { points: [[-0.14, -0.10], [-0.26, -0.24], [-0.08, -0.32], [0.04, -0.16], [-0.04, 0.08]] },
      { points: [[-0.04, 0.08], [0.26, 0.02], [0.30, 0.24], [-0.14, 0.24], [-0.04, 0.08]] },
    ],
    nodes: [{ x: -0.04, y: 0.08, kind: 'ring', r: 0.055 }, { x: 0.30, y: 0.24, kind: 'dot' }],
  },
];

export const GLYPH_BY_ID: ReadonlyMap<number, StargateGlyph> = new Map(
  MILKY_WAY_GLYPHS.map((g) => [g.id, g]),
);

/**
 * Famous canonical Milky Way 7-symbol Stargate SG-1 addresses.
 */
export const CANONICAL_ADDRESSES: readonly GateAddress[] = [
  {
    id: 'abydos',
    name: 'Abydos',
    subtitle: 'Original 1994 & SG-1 Pilot',
    glyphs: [27, 7, 15, 32, 12, 30],
    origin: 1,
  },
  {
    id: 'chulak',
    name: 'Chulak',
    subtitle: "Teal'c & Jaffa Homeworld",
    glyphs: [9, 2, 23, 15, 37, 20],
    origin: 1,
  },
  {
    id: 'tollana',
    name: 'Tollana',
    subtitle: 'New Tollan Homeworld',
    glyphs: [4, 29, 8, 22, 18, 25],
    origin: 1,
  },
  {
    id: 'earth',
    name: 'Earth (SGC)',
    subtitle: 'Inbound Off-World Return',
    glyphs: [28, 26, 5, 36, 11, 29],
    origin: 1,
  },
  {
    id: 'p3w451',
    name: 'P3W-451',
    subtitle: 'Black Hole World',
    glyphs: [19, 8, 4, 37, 26, 16],
    origin: 1,
  },
  {
    id: 'p4x639',
    name: 'P4X-639',
    subtitle: 'Window of Opportunity',
    glyphs: [4, 9, 28, 12, 21, 16],
    origin: 1,
  },
  {
    id: 'kheb',
    name: 'Kheb',
    subtitle: 'World of Ascension',
    glyphs: [26, 35, 6, 8, 23, 14],
    origin: 1,
  },
];

export function findCanonicalAddress(glyphs: readonly number[]): GateAddress | undefined {
  if (glyphs.length < 6) return undefined;
  return CANONICAL_ADDRESSES.find((addr) =>
    addr.glyphs.every((g, idx) => glyphs[idx] === g),
  );
}

export interface DrawGlyphOptions {
  strokeStyle: string;
  fillStyle?: string;
  lineWidth?: number;
  scale?: number;
}

/**
 * Draws any Milky Way glyph (1..39) centered at (cx, cy) inside a square of size `size`.
 */
export function drawGlyph(
  ctx: CanvasRenderingContext2D,
  glyphId: number,
  cx: number,
  cy: number,
  size: number,
  opts: DrawGlyphOptions,
): void {
  const glyph = GLYPH_BY_ID.get(glyphId);
  if (!glyph) return;

  const s = size * (opts.scale ?? 1.0);
  const lw = opts.lineWidth ?? Math.max(1.5, s * 0.07);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = opts.strokeStyle;
  ctx.fillStyle = opts.fillStyle ?? opts.strokeStyle;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of glyph.strokes) {
    if (stroke.points.length === 0) continue;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0][0] * s, stroke.points[0][1] * s);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i][0] * s, stroke.points[i][1] * s);
    }
    if (stroke.closed) ctx.closePath();
    ctx.stroke();
  }

  for (const node of glyph.nodes) {
    const nx = node.x * s;
    const ny = node.y * s;
    const nr = (node.r ?? 0.055) * s;
    if (node.kind === 'ring') {
      ctx.beginPath();
      ctx.arc(nx, ny, nr, 0, Math.PI * 2);
      ctx.stroke();
    } else if (node.kind === 'tri') {
      ctx.beginPath();
      ctx.moveTo(nx, ny - nr);
      ctx.lineTo(nx + nr * 0.92, ny + nr * 0.78);
      ctx.lineTo(nx - nr * 0.92, ny + nr * 0.78);
      ctx.closePath();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(nx, ny, nr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}
