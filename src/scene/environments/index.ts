import { AbydosDesertEnvironment } from './abydosDesert';
import { AlienJungleEnvironment } from './alienJungle';
import { SgcBunkerEnvironment } from './sgcBunker';
import { SnowyForestEnvironment } from './snowyForest';
import type { SceneEnvironment } from './types';

export type {
  CameraPreset,
  EnvironmentCameraBounds,
  EnvironmentPlacement,
  SceneEnvironment,
} from './types';

/**
 * Registry of available swappable planetary environments.
 */
export function createEnvironments(): SceneEnvironment[] {
  return [
    new SnowyForestEnvironment(),
    new AbydosDesertEnvironment(),
    new AlienJungleEnvironment(),
    new SgcBunkerEnvironment(),
  ];
}
