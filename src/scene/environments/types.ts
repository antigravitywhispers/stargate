import * as THREE from 'three';
import type { ProceduralTextureSet } from '../textures';

export interface CameraPreset {
  id: 'dhd' | 'front' | 'side' | 'chevron' | 'aerial';
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface EnvironmentPlacement {
  gatePosition: [number, number, number];
  gateRotationY: number;
  dhdPosition: [number, number, number];
  dhdRotationY: number;
}

export interface EnvironmentCameraBounds {
  maxRadius: number;
  maxY: number;
  minX?: number;
  maxX?: number;
  minZ?: number;
  maxZ?: number;
}

/**
 * Modular swappable scene contract so planetary worlds (Snowy Forest, Abydos Desert,
 * Alien Jungle, SGC Bunker) plug directly into the renderer and camera rig.
 */
export interface SceneEnvironment {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly placement: EnvironmentPlacement;
  readonly cameraPresets: readonly CameraPreset[];
  readonly cameraBounds: EnvironmentCameraBounds;

  sampleGroundHeight(x: number, z: number): number;
  mount(scene: THREE.Scene, textures: ProceduralTextureSet): void;
  update(dt: number, elapsed: number, gateEnergy: number): void;
  dispose(scene: THREE.Scene): void;
}
