import { SnowyForestEnvironment } from './snowyForest';
import type { SceneEnvironment } from './types';

export type { CameraPreset, EnvironmentPlacement, SceneEnvironment } from './types';

/**
 * Registry of available swappable planetary environments.
 * Additional environments (e.g., Abydos Desert, SGC Gate Room) can be registered here.
 */
export function createEnvironments(): SceneEnvironment[] {
  return [new SnowyForestEnvironment()];
}
