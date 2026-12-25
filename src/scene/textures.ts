import * as THREE from 'three';
import { drawGlyph } from '../data/glyphs';

/** Deterministic PRNG for reproducible procedural textures */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ProceduralTextureSet {
  naquadahMap: THREE.CanvasTexture;
  naquadahBump: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  snowBump: THREE.CanvasTexture;
  softParticleMap: THREE.CanvasTexture;
  glowHaloMap: THREE.CanvasTexture;
}

/**
 * Generates weathered Naquadah metallic-stone albedo & bump textures,
 * basalt stone pedestal textures, snow micro-sparkle bump, and particle sprites.
 */
export function createProceduralTextures(): ProceduralTextureSet {
  const naquadah = buildNaquadahTextures();
  const stone = buildStoneTextures();
  const snowBump = buildSnowBumpTexture();
  const softParticleMap = buildRadialSprite(128, 'rgba(255,255,255,1)', 'rgba(210,240,255,0)');
  const glowHaloMap = buildRadialSprite(128, 'rgba(255,200,120,1)', 'rgba(255,95,10,0)');

  return {
    naquadahMap: naquadah.map,
    naquadahBump: naquadah.bump,
    stoneMap: stone.map,
    stoneBump: stone.bump,
    snowBump,
    softParticleMap,
    glowHaloMap,
  };
}

function buildNaquadahTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const rng = mulberry32(19970727);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Base weathered slate-charcoal metal
  cCtx.fillStyle = '#3b424c';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Broad mineral / metallic patina mottling
  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 6 + rng() * 28;
    const shade = rng() > 0.5 ? 1 : -1;
    const alpha = 0.04 + rng() * 0.08;
    cCtx.fillStyle =
      shade > 0
        ? `rgba(124, 138, 156, ${alpha.toFixed(3)})`
        : `rgba(22, 26, 34, ${alpha.toFixed(3)})`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    const bVal = shade > 0 ? 158 : 96;
    bCtx.fillStyle = `rgba(${bVal}, ${bVal}, ${bVal}, ${(alpha * 1.1).toFixed(3)})`;
    bCtx.beginPath();
    bCtx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Subtle carved architectural panel seams & micro-greeble lines
  cCtx.strokeStyle = 'rgba(18, 22, 28, 0.35)';
  bCtx.strokeStyle = 'rgba(42, 42, 42, 0.65)';
  cCtx.lineWidth = 1.5;
  bCtx.lineWidth = 2;
  for (let g = 32; g < size; g += 32) {
    cCtx.beginPath();
    cCtx.moveTo(0, g);
    cCtx.lineTo(size, g);
    cCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(0, g);
    bCtx.lineTo(size, g);
    bCtx.stroke();
  }

  // Fine cast-metal pitting & dry-brushed edge flecks
  for (let i = 0; i < 800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 1 + rng() * 2;
    const light = rng() > 0.45;
    cCtx.fillStyle = light ? 'rgba(150,162,176,0.12)' : 'rgba(12,15,20,0.16)';
    cCtx.fillRect(x, y, w, w);
    bCtx.fillStyle = light ? 'rgba(205,205,205,0.2)' : 'rgba(45,45,45,0.22)';
    bCtx.fillRect(x, y, w, w);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(6, 2);

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(6, 2);

  return { map, bump };
}

function buildStoneTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const rng = mulberry32(4041337);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;

  cCtx.fillStyle = '#474d56';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Megalithic stone block courses
  const rows = 4;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = 3 + (r % 2);
    const colW = size / cols;
    for (let c = 0; c < cols; c++) {
      const x = c * colW;
      const v = 58 + Math.floor(rng() * 26);
      cCtx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 9})`;
      cCtx.fillRect(x + 1, y + 1, colW - 2, rowH - 2);

      cCtx.strokeStyle = 'rgba(16, 20, 26, 0.65)';
      cCtx.lineWidth = 2.5;
      cCtx.strokeRect(x + 1, y + 1, colW - 2, rowH - 2);

      bCtx.strokeStyle = 'rgba(20, 20, 20, 0.85)';
      bCtx.lineWidth = 3;
      bCtx.strokeRect(x + 1, y + 1, colW - 2, rowH - 2);
    }
  }

  // Stone grain & frost dusting
  for (let i = 0; i < 900; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 2.5;
    const frosty = rng() > 0.86;
    cCtx.fillStyle = frosty
      ? 'rgba(215, 230, 248, 0.24)'
      : rng() > 0.5
        ? 'rgba(130, 140, 152, 0.14)'
        : 'rgba(18, 22, 28, 0.18)';
    cCtx.fillRect(x, y, s, s);
    bCtx.fillStyle = rng() > 0.5 ? 'rgba(190,190,190,0.22)' : 'rgba(60,60,60,0.22)';
    bCtx.fillRect(x, y, s, s);
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(3, 2);

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 2);

  return { map, bump };
}

function buildSnowBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const rng = mulberry32(991122);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 140; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 6 + rng() * 28;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const bright = rng() > 0.5 ? 165 : 95;
    g.addColorStop(0, `rgba(${bright},${bright},${bright},0.22)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Tiny snow crystal sparkles
  for (let i = 0; i < 500; i++) {
    const v = rng() > 0.5 ? 235 : 55;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  return tex;
}

function buildRadialSprite(size: number, innerColor: string, outerColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.38, innerColor.replace(',1)', ',0.65)'));
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Packs all 39 Stargate inner-ring glyph tiles into ONE shared texture atlas (8x5 grid),
 * eliminating 76 GPU texture uploads & 38 material swaps during initial startup!
 */
export const RING_ATLAS_COLS = 8;
export const RING_ATLAS_ROWS = 5;

export function createRingGlyphAtlasTextures(): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const cell = 96;
  const w = cell * RING_ATLAS_COLS;
  const h = cell * RING_ATLAS_ROWS;

  const cCanvas = document.createElement('canvas');
  cCanvas.width = w;
  cCanvas.height = h;
  const cCtx = cCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = w;
  bCanvas.height = h;
  const bCtx = bCanvas.getContext('2d')!;

  for (let i = 0; i < 39; i++) {
    const glyphId = i + 1;
    const col = i % RING_ATLAS_COLS;
    const row = Math.floor(i / RING_ATLAS_COLS);
    const ox = col * cell;
    const oy = row * cell;

    const bg = cCtx.createLinearGradient(ox, oy, ox, oy + cell);
    bg.addColorStop(0, '#2e343e');
    bg.addColorStop(0.5, '#3b424d');
    bg.addColorStop(1, '#292f38');
    cCtx.fillStyle = bg;
    cCtx.fillRect(ox, oy, cell, cell);

    cCtx.strokeStyle = '#181c22';
    cCtx.lineWidth = 4.5;
    cCtx.strokeRect(ox + 2.5, oy + 2.5, cell - 5, cell - 5);

    drawGlyph(cCtx, glyphId, ox + cell / 2 + 1.5, oy + cell / 2 + 1.5, cell * 0.78, {
      strokeStyle: 'rgba(12, 15, 20, 0.82)',
      lineWidth: 5.0,
    });
    drawGlyph(cCtx, glyphId, ox + cell / 2, oy + cell / 2, cell * 0.78, {
      strokeStyle: '#8f9ba9',
      fillStyle: '#9aa6b5',
      lineWidth: 4.0,
    });

    bCtx.fillStyle = '#484848';
    bCtx.fillRect(ox, oy, cell, cell);
    bCtx.strokeStyle = '#1a1a1a';
    bCtx.lineWidth = 5;
    bCtx.strokeRect(ox + 2.5, oy + 2.5, cell - 5, cell - 5);
    drawGlyph(bCtx, glyphId, ox + cell / 2, oy + cell / 2, cell * 0.78, {
      strokeStyle: '#f0f0f0',
      fillStyle: '#f0f0f0',
      lineWidth: 4.5,
    });
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.anisotropy = 4;

  return { map, bump };
}

/**
 * Creates albedo & emissive-mask textures for a clickable DHD amber key.
 * Sized to crisp 64x64 (~2x screen pixel density) for 4x faster startup upload.
 */
export function createDhdKeyTextures(glyphId: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const size = 64;

  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const grad = cCtx.createRadialGradient(size * 0.5, size * 0.5, 3, size * 0.5, size * 0.5, size * 0.56);
  grad.addColorStop(0, '#6e431c');
  grad.addColorStop(0.75, '#4c2c12');
  grad.addColorStop(1, '#311a09');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, size, size);

  cCtx.strokeStyle = 'rgba(255, 195, 120, 0.22)';
  cCtx.lineWidth = 2;
  cCtx.strokeRect(2, 2, size - 4, size - 4);

  drawGlyph(cCtx, glyphId, size / 2, size / 2, size * 0.72, {
    strokeStyle: '#140b05',
    fillStyle: '#140b05',
    lineWidth: 3.4,
  });

  const eCanvas = document.createElement('canvas');
  eCanvas.width = size;
  eCanvas.height = size;
  const eCtx = eCanvas.getContext('2d')!;

  const eGrad = eCtx.createRadialGradient(size * 0.5, size * 0.5, 3, size * 0.5, size * 0.5, size * 0.58);
  eGrad.addColorStop(0, '#ffc456');
  eGrad.addColorStop(0.55, '#ff8d1a');
  eGrad.addColorStop(1, '#c74a00');
  eCtx.fillStyle = eGrad;
  eCtx.fillRect(0, 0, size, size);

  drawGlyph(eCtx, glyphId, size / 2, size / 2, size * 0.72, {
    strokeStyle: '#080402',
    fillStyle: '#080402',
    lineWidth: 3.8,
  });

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(eCanvas);

  return { map, emissiveMap };
}
