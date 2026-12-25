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

/**
 * Modular swappable scene contract so new planetary worlds (e.g., Abydos Desert,
 * Chulak Woodland, SGC Gate Room, Glacial Cavern) can plug directly into the app.
 */
export interface SceneEnvironment {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly placement: EnvironmentPlacement;
  readonly cameraPresets: readonly CameraPreset[];

  mount(scene: THREE.Scene, textures: ProceduralTextureSet): void;
  update(dt: number, elapsed: number, gateEnergy: number): void;
  dispose(scene: THREE.Scene): void;
}
