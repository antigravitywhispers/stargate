import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraPreset } from '../scene/environments/types';
import { sampleSnowTerrainHeight } from '../scene/environments/snowyForest';

/**
 * Smooth dual-mode movable camera:
 * - Orbit / pan / zoom with mouse or touch (OrbitControls)
 * - Free WASD / Arrow keys + Q/E vertical flight/walk movement
 * - Smooth animated camera presets (1..5) with terrain clearance protection
 */
export class CameraController {
  public readonly controls: OrbitControls;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pressedKeys = new Set<string>();
  private readonly presets = new Map<string, CameraPreset>();

  private activePresetId: string = 'dhd';
  private transition: {
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endPos: THREE.Vector3;
    endTarget: THREE.Vector3;
    elapsed: number;
    duration: number;
  } | null = null;

  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpMove = new THREE.Vector3();

  private readonly onPresetChange?: (presetId: string | null) => void;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    presets: readonly CameraPreset[],
    onPresetChange?: (presetId: string | null) => void,
  ) {
    this.camera = camera;
    this.onPresetChange = onPresetChange;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.65;
    this.controls.panSpeed = 0.75;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 0.85;
    this.controls.maxDistance = 42;
    this.controls.maxPolarAngle = Math.PI * 0.495;

    for (const p of presets) {
      this.presets.set(p.id, p);
    }

    // Cancel preset tween immediately if user grabs the camera
    this.controls.addEventListener('start', () => {
      if (this.transition) {
        this.transition = null;
      }
      if (this.activePresetId !== '') {
        this.activePresetId = '';
        this.onPresetChange?.(null);
      }
    });

    this.applyPresetImmediate('dhd');
  }

  public setKeyState(code: string, down: boolean): void {
    if (down) {
      this.pressedKeys.add(code);
      if (this.transition) {
        this.transition = null;
      }
      if (this.activePresetId !== '') {
        this.activePresetId = '';
        this.onPresetChange?.(null);
      }
    } else {
      this.pressedKeys.delete(code);
    }
  }

  public clearKeys(): void {
    this.pressedKeys.clear();
  }

  public applyPresetImmediate(id: string): void {
    const preset = this.presets.get(id);
    if (!preset) return;
    this.transition = null;
    this.camera.position.set(...preset.position);
    this.controls.target.set(...preset.target);
    this.adjustForAspectRatio(preset);
    this.controls.update();
    this.activePresetId = id;
    this.onPresetChange?.(id);
  }

  public goToPreset(id: string, duration = 0.85): void {
    const preset = this.presets.get(id);
    if (!preset) return;

    const endPos = new THREE.Vector3(...preset.position);
    const endTarget = new THREE.Vector3(...preset.target);

    // Slight pullback on narrow mobile screens so both DHD and Stargate stay well-framed
    const aspect = this.camera.aspect;
    if (aspect < 0.85 && id === 'dhd') {
      endPos.z += 0.95;
      endPos.y += 0.18;
    } else if (aspect > 2.2 && id === 'dhd') {
      // Slightly tighter framing on ultrawide/short viewports (e.g., 1600x600)
      endPos.y += 0.08;
    }

    this.transition = {
      startPos: this.camera.position.clone(),
      startTarget: this.controls.target.clone(),
      endPos,
      endTarget,
      elapsed: 0,
      duration,
    };
    this.activePresetId = id;
    this.onPresetChange?.(id);
  }

  private adjustForAspectRatio(preset: CameraPreset): void {
    const aspect = this.camera.aspect;
    if (aspect < 0.85 && preset.id === 'dhd') {
      this.camera.position.z += 0.95;
      this.camera.position.y += 0.18;
    }
  }

  public update(dt: number): void {
    if (this.transition) {
      this.transition.elapsed += dt;
      const u = Math.min(1, this.transition.elapsed / this.transition.duration);
      const eased = 1 - Math.pow(1 - u, 3);
      this.camera.position.lerpVectors(this.transition.startPos, this.transition.endPos, eased);
      this.controls.target.lerpVectors(this.transition.startTarget, this.transition.endTarget, eased);
      if (u >= 1) {
        this.transition = null;
      }
    } else if (this.pressedKeys.size > 0) {
      const speed = (this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight') ? 10.5 : 5.2) * dt;

      this.camera.getWorldDirection(this.tmpForward);
      this.tmpForward.y = 0;
      if (this.tmpForward.lengthSq() > 0.0001) this.tmpForward.normalize();
      this.tmpRight.crossVectors(this.tmpForward, THREE.Object3D.DEFAULT_UP).normalize();

      this.tmpMove.set(0, 0, 0);
      if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) this.tmpMove.add(this.tmpForward);
      if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) this.tmpMove.sub(this.tmpForward);
      if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) this.tmpMove.add(this.tmpRight);
      if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) this.tmpMove.sub(this.tmpRight);
      if (this.pressedKeys.has('KeyE')) this.tmpMove.y += 0.85;
      if (this.pressedKeys.has('KeyQ')) this.tmpMove.y -= 0.85;

      if (this.tmpMove.lengthSq() > 0.0001) {
        this.tmpMove.normalize().multiplyScalar(speed);
        this.camera.position.add(this.tmpMove);
        this.controls.target.add(this.tmpMove);
      }
    }

    // Prevent camera from clipping below the snowy terrain or wandering past the alpine boundary
    const rDist = Math.hypot(this.camera.position.x, this.camera.position.z);
    if (rDist > 42) {
      const s = 42 / rDist;
      this.camera.position.x *= s;
      this.camera.position.z *= s;
    }

    const groundY = sampleSnowTerrainHeight(this.camera.position.x, this.camera.position.z);
    if (this.camera.position.y < groundY + 0.55) {
      this.camera.position.y = groundY + 0.55;
    }
    if (this.camera.position.y > 26) {
      this.camera.position.y = 26;
    }

    this.controls.update();
  }
}
