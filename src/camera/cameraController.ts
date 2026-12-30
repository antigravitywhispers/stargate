import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraPreset, EnvironmentCameraBounds } from '../scene/environments/types';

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
  private bounds: EnvironmentCameraBounds;
  private sampleGroundHeight: (x: number, z: number) => number;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    presets: readonly CameraPreset[],
    bounds: EnvironmentCameraBounds,
    sampleGroundHeight: (x: number, z: number) => number,
    onPresetChange?: (presetId: string | null) => void,
  ) {
    this.camera = camera;
    this.bounds = bounds;
    this.sampleGroundHeight = sampleGroundHeight;
    this.onPresetChange = onPresetChange;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.65;
    this.controls.panSpeed = 0.85;
    this.controls.zoomSpeed = 0.85;
    this.controls.screenSpacePanning = false;
    // Mobile touch controls: 1 finger rotates camera angle; 2 fingers pan/dolly camera position!
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    this.controls.minDistance = 0.85;
    this.controls.maxDistance = bounds.maxRadius;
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

  public setEnvironmentConfig(
    presets: readonly CameraPreset[],
    bounds: EnvironmentCameraBounds,
    sampleGroundHeight: (x: number, z: number) => number,
    skipPresetReset = false,
  ): void {
    this.presets.clear();
    for (const p of presets) {
      this.presets.set(p.id, p);
    }
    this.bounds = bounds;
    this.sampleGroundHeight = sampleGroundHeight;
    this.controls.maxDistance = bounds.maxRadius;
    if (!skipPresetReset) {
      const targetPreset = this.activePresetId && this.presets.has(this.activePresetId) ? this.activePresetId : 'dhd';
      this.applyPresetImmediate(targetPreset);
    }
  }

  public isTransitioning(): boolean {
    return this.transition !== null;
  }

  public setPoseImmediate(
    pos: readonly [number, number, number],
    target: readonly [number, number, number],
  ): void {
    this.transition = null;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.controls.target.set(target[0], target[1], target[2]);
    this.controls.update();
    if (this.activePresetId !== '') {
      this.activePresetId = '';
      this.onPresetChange?.(null);
    }
  }

  /**
   * Places the camera right at the shimmering front threshold of the destination Stargate
   * looking outward into the new world, then smoothly steps/glides forward off the platform.
   */
  public emergeFromGate(
    gateGroup: THREE.Object3D,
    entryLocalX: number,
    entryLocalY: number,
    duration = 1.15,
  ): void {
    gateGroup.updateMatrixWorld(true);
    const clampedX = THREE.MathUtils.clamp(entryLocalX, -1.15, 1.15);
    const startY = THREE.MathUtils.clamp(entryLocalY, 1.95, 3.45);
    const endY = THREE.MathUtils.clamp(startY * 0.4 + 2.15 * 0.6, 1.95, 2.55);

    const startPos = gateGroup.localToWorld(new THREE.Vector3(clampedX, startY, 0.18));
    const startTarget = gateGroup.localToWorld(new THREE.Vector3(clampedX * 0.45, startY - 0.24, 5.8));
    const endPos = gateGroup.localToWorld(new THREE.Vector3(clampedX * 0.35, endY, 3.35));
    const endTarget = gateGroup.localToWorld(new THREE.Vector3(clampedX * 0.15, endY - 0.34, 8.8));

    this.camera.position.copy(startPos);
    this.controls.target.copy(startTarget);
    this.controls.update();

    this.transition = {
      startPos,
      startTarget,
      endPos,
      endTarget,
      elapsed: 0,
      duration,
    };
    if (this.activePresetId !== '') {
      this.activePresetId = '';
      this.onPresetChange?.(null);
    }
  }

  public setKeyState(code: string, down: boolean): void {
    if (down) {
      const isFreshPress = !this.pressedKeys.has(code);
      this.pressedKeys.add(code);
      if (isFreshPress && this.transition) {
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

    // Prevent camera from clipping below terrain or escaping the active environment bounds
    if (this.bounds.minX !== undefined) {
      this.camera.position.x = Math.max(this.bounds.minX, this.camera.position.x);
    }
    if (this.bounds.maxX !== undefined) {
      this.camera.position.x = Math.min(this.bounds.maxX, this.camera.position.x);
    }
    if (this.bounds.minZ !== undefined) {
      this.camera.position.z = Math.max(this.bounds.minZ, this.camera.position.z);
    }
    if (this.bounds.maxZ !== undefined) {
      this.camera.position.z = Math.min(this.bounds.maxZ, this.camera.position.z);
    }

    const rDist = Math.hypot(this.camera.position.x, this.camera.position.z);
    if (rDist > this.bounds.maxRadius) {
      const s = this.bounds.maxRadius / rDist;
      this.camera.position.x *= s;
      this.camera.position.z *= s;
    }

    const groundY = this.sampleGroundHeight(this.camera.position.x, this.camera.position.z);
    if (this.camera.position.y < groundY + 0.55) {
      this.camera.position.y = groundY + 0.55;
    }
    if (this.camera.position.y > this.bounds.maxY) {
      this.camera.position.y = this.bounds.maxY;
    }

    this.controls.update();
  }
}
