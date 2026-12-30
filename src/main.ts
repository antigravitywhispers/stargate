import './styles.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CANONICAL_ADDRESSES, drawGlyph, GLYPH_BY_ID } from './data/glyphs';
import { createProceduralTextures } from './scene/textures';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS, StargateModel } from './scene/stargate';
import { DhdModel, type DhdInteractiveHit } from './scene/dhd';
import { StargateVfx, type KawooshMode } from './scene/vfx';
import { StargateIris } from './scene/iris';
import { HolidayEasterEggManager, type EasterEggVisitorKind } from './scene/easterEggs';
import { createEnvironments, type SceneEnvironment } from './scene/environments';
import { StargateAudioEngine } from './audio/stargateAudio';
import { DialController, type DialStateSnapshot } from './controller/dialController';
import { chooseTransitDestination, detectEventHorizonCrossing } from './controller/wormholeTransit';
import { CameraController } from './camera/cameraController';

interface StargateDebugHandle {
  getState: () => DialStateSnapshot;
  dialPreset: (id: string) => void;
  forceKawoosh: () => void;
  setKawooshMode: (mode: KawooshMode) => void;
  getKawooshMode: () => KawooshMode;
  pressGlyph: (glyphId: number) => boolean;
  pressDome: () => void;
  closeOrAbort: () => void;
  setCameraPreset: (id: string) => void;
  setCameraPose: (pos: [number, number, number], target: [number, number, number]) => void;
  getCameraPosition: () => [number, number, number];
  getCameraTarget: () => [number, number, number];
  isWormholeTransiting: () => boolean;
  setEnvironment: (id: string) => boolean;
  getEnvironmentId: () => string;
  getEnvironmentIds: () => string[];
  setIrisClosed: (closed: boolean) => boolean;
  getIrisProgress: () => number;
  triggerEasterEgg: (kind?: EasterEggVisitorKind) => EasterEggVisitorKind;
  setSpeedMultiplier: (m: number) => void;
  getDhdKeyScreenCoords: (glyphId: number) => { x: number; y: number } | null;
  getDhdDomeScreenCoords: () => { x: number; y: number } | null;
}

declare global {
  interface Window {
    __stargateApp?: StargateDebugHandle;
  }
}

function showWebGLError(message: string): void {
  const banner = document.getElementById('webgl-error');
  const text = document.getElementById('webgl-error-text');
  if (banner && text) {
    text.textContent = message;
    banner.hidden = false;
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;

  const isMobile =
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);

  // --- 1. RENDERER (with mobile-safe fallback so phones never crash or stall WebGL startup) ---
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isMobile,
      powerPreference: isMobile ? 'default' : 'high-performance',
    });
  } catch {
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'default',
      });
    } catch (err) {
      showWebGLError(`Could not start WebGL renderer: ${String(err)}`);
      return;
    }
  }

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = !isMobile;
  if (!isMobile) {
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  renderer.localClippingEnabled = true;

  // --- 2. SCENE, PROCEDURAL PMREM ENVIRONMENT, CAMERA & TEXTURES ---
  const scene = new THREE.Scene();
  if (!isMobile) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      scene.environmentIntensity = 0.52;
      pmrem.dispose();
    } catch {
      // Fall back gracefully if GPU lacks half-float PMREM support
      scene.add(new THREE.HemisphereLight(0xb8dcff, 0x263244, 0.55));
    }
  } else {
    // Lightweight hemisphere reflection fill on mobile avoids heavy offscreen PMREM render targets
    scene.add(new THREE.HemisphereLight(0xb8dcff, 0x263244, 0.62));
  }

  const camera = new THREE.PerspectiveCamera(
    56,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    220,
  );

  const textures = createProceduralTextures();

  // --- 3. SWAPPABLE PLANETARY ENVIRONMENTS (Snowy Forest default) ---
  const environments = createEnvironments();
  let activeEnv: SceneEnvironment = environments[0];
  activeEnv.mount(scene, textures);

  const sceneSelect = document.getElementById('scene-select') as HTMLSelectElement | null;
  if (sceneSelect) {
    for (const env of environments) {
      const opt = document.createElement('option');
      opt.value = env.id;
      opt.textContent = env.name;
      sceneSelect.appendChild(opt);
    }
    sceneSelect.value = activeEnv.id;
  }

  // --- 4. HERO 3D MODELS & VFX ---
  const stargate = new StargateModel(textures);
  stargate.group.position.set(...activeEnv.placement.gatePosition);
  stargate.group.rotation.y = activeEnv.placement.gateRotationY;
  scene.add(stargate.group);

  const vfx = new StargateVfx(textures);
  stargate.group.add(vfx.group);

  const iris = new StargateIris(textures);
  stargate.group.add(iris.group);

  const dhd = new DhdModel(textures);
  dhd.group.position.set(...activeEnv.placement.dhdPosition);
  dhd.group.rotation.y = activeEnv.placement.dhdRotationY;
  dhd.group.scale.setScalar(1.08);
  scene.add(dhd.group);

  const btnIris = document.getElementById('btn-iris') as HTMLButtonElement | null;

  const syncIrisButtonUi = (): void => {
    if (!btnIris) return;
    const avail = iris.isAvailable();
    btnIris.hidden = !avail;
    const closed = iris.isTargetClosed();
    btnIris.textContent = closed ? 'Open Iris' : 'Close Iris';
    btnIris.classList.toggle('is-closed', closed);
    btnIris.setAttribute('aria-pressed', closed ? 'true' : 'false');
  };

  const toggleIris = (desiredClosed?: boolean): boolean => {
    if (!iris.isAvailable()) return false;
    const next = desiredClosed ?? !iris.isTargetClosed();
    if (!iris.setClosed(next)) return false;
    audio.unlock();
    if (next) audio.playIrisClose();
    else audio.playIrisOpen();
    vfx.setIrisBlocking(iris.isBlockingKawoosh());
    syncIrisButtonUi();
    return true;
  };

  const syncHeroPropsForEnvironment = (env: SceneEnvironment): void => {
    const isSnow = env.id === 'snowy-forest';
    const isSgc = env.id === 'sgc-bunker';
    stargate.setSnowVisible(isSnow);
    dhd.setSnowVisible(isSnow);
    // SGC Bunker supplies its own steel gate clamp & embarkation ramp; Titanium Iris is available in ALL scenes!
    stargate.setPedestalVisible(!isSgc);
    iris.setAvailable(true);
    vfx.setIrisBlocking(iris.isBlockingKawoosh());
    syncIrisButtonUi();
  };
  syncHeroPropsForEnvironment(activeEnv);

  // --- 5. SAMPLE-BACKED WEB AUDIO ENGINE (deferred 120ms so initial 3D paint isn't bandwidth-contested) ---
  const audio = new StargateAudioEngine();
  window.setTimeout(() => audio.preload(), 120);

  // --- 6. HUD ELEMENTS ---
  const statusBadge = document.getElementById('gate-status-badge')!;
  const statusMessage = document.getElementById('status-message')!;
  const chevronSlotsEl = document.getElementById('chevron-slots')!;
  const presetSelect = document.getElementById('preset-select') as HTMLSelectElement;
  const btnDialPreset = document.getElementById('btn-dial-preset') as HTMLButtonElement;
  const btnKawoosh = document.getElementById('btn-kawoosh') as HTMLButtonElement;
  const btnKawooshMode = document.getElementById('btn-kawoosh-mode') as HTMLButtonElement | null;
  const btnShutdown = document.getElementById('btn-shutdown') as HTMLButtonElement;
  const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  const muteIcon = document.getElementById('mute-icon')!;
  const btnHelp = document.getElementById('btn-help') as HTMLButtonElement;
  const helpDrawer = document.getElementById('help-drawer')!;
  const hoverReadout = document.getElementById('hover-readout')!;
  const hoverGlyphCanvas = document.getElementById('hover-glyph-canvas') as HTMLCanvasElement;
  const hoverGlyphLabel = document.getElementById('hover-glyph-label')!;
  const transitOverlay = document.getElementById('wormhole-transit-overlay');
  const camButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.cam-btn'));

  // Build 7 HUD chevron glyph slots
  const slotElements: Array<{ root: HTMLDivElement; canvas: HTMLCanvasElement }> = [];
  for (let i = 1; i <= 7; i++) {
    const slot = document.createElement('div');
    slot.className = i === 7 ? 'chevron-slot is-origin' : 'chevron-slot';
    const num = document.createElement('span');
    num.className = 'chevron-slot-num';
    num.textContent = String(i);
    const cv = document.createElement('canvas');
    cv.width = 48;
    cv.height = 48;
    slot.append(num, cv);
    chevronSlotsEl.appendChild(slot);
    slotElements.push({ root: slot, canvas: cv });
  }

  // Populate Quick-Dial canonical SG-1 addresses
  for (const addr of CANONICAL_ADDRESSES) {
    const opt = document.createElement('option');
    opt.value = addr.id;
    opt.textContent = `${addr.name} — ${addr.subtitle}`;
    presetSelect.appendChild(opt);
  }
  presetSelect.value = CANONICAL_ADDRESSES[0].id;

  const renderHudState = (snap: DialStateSnapshot): void => {
    statusMessage.textContent = snap.statusMessage;
    btnShutdown.disabled = !snap.canCloseOrAbort;
    btnShutdown.textContent = snap.phase === 'ACTIVE' ? 'Close' : 'Abort';

    statusBadge.className = 'status-badge';
    if (snap.phase === 'ACTIVE') {
      statusBadge.classList.add('status-active');
      statusBadge.textContent = snap.activeDestination
        ? `ACTIVE · ${snap.activeDestination.toUpperCase()}`
        : 'WORMHOLE ACTIVE';
    } else if (snap.phase === 'KAWOOSH') {
      statusBadge.classList.add('status-active');
      statusBadge.textContent = 'KAWOOSH';
    } else if (
      snap.phase === 'DIALING_SPIN' ||
      snap.phase === 'CHEVRON_LOCKING' ||
      snap.phase === 'CHEVRON_CASCADE'
    ) {
      statusBadge.classList.add('status-dialing');
      statusBadge.textContent = `CHEVRON ${Math.min(7, Math.max(1, snap.lockedCount + (snap.phase === 'CHEVRON_CASCADE' ? 0 : 1)))}`;
    } else if (snap.phase === 'SHUTTING_DOWN' || snap.phase === 'ABORTING') {
      statusBadge.classList.add('status-error');
      statusBadge.textContent = snap.phase === 'SHUTTING_DOWN' ? 'CLOSING' : 'ABORTING';
    } else {
      statusBadge.classList.add('status-idle');
      statusBadge.textContent = 'IDLE';
    }

    for (let i = 0; i < 7; i++) {
      const slot = slotElements[i];
      const glyphId = snap.dialedGlyphs[i];
      const isLocked = i < snap.lockedCount;
      const isQueued = glyphId !== undefined && !isLocked;

      slot.root.classList.toggle('is-locked', isLocked);
      slot.root.classList.toggle('is-queued', isQueued);

      const ctx = slot.canvas.getContext('2d')!;
      ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
      if (glyphId !== undefined) {
        drawGlyph(ctx, glyphId, 24, 24, 34, {
          strokeStyle: isLocked ? '#ffb85c' : '#e08b36',
          lineWidth: 3.1,
        });
      }
    }
  };

  // --- 7. DIALING STATE MACHINE ---
  const dialController = new DialController({
    getRingAngle: () => stargate.getInnerRingAngle(),
    getRingAngleForGlyph: (g) => stargate.getRingAngleForGlyph(g),
    setRingAngle: (a) => stargate.setInnerRingAngle(a),
    setDialChevronGlow: (n, lvl) => stargate.setDialChevronGlow(n, lvl),
    setTopChevronClamp: (c) => stargate.setTopChevronClamp(c),
    setTopChevronFlash: (lvl) => stargate.setTopChevronFlash(lvl),
    extinguishAllChevrons: () => stargate.extinguishAllChevrons(),
    setDhdKeyPressed: (g, p) => dhd.setGlyphKeyPressed(g, p),
    triggerDhdDomePress: () => dhd.triggerDomePress(),
    setDhdDomeState: (active, pre) => dhd.setDomeState(active, pre),
    resetDhd: () => dhd.resetAllKeys(),
    triggerKawoosh: () => vfx.triggerKawoosh(),
    setEventHorizonActive: (a) => vfx.setEventHorizonActive(a),
    setShutdownProgress: (p) => vfx.setShutdownProgress(p),
    resetVfx: () => vfx.resetImmediate(),
    playDhdButton: (k, inner) => audio.playDhdButton(k, inner),
    playDhdDome: () => audio.playDhdDome(),
    startRingSpin: () => audio.startRingSpin(),
    updateRingSpin: (dt, spd) => audio.updateRingSpin(dt, spd),
    stopRingSpin: () => audio.stopRingSpin(),
    playChevronLock: (is7) => audio.playChevronLock(is7),
    playKawoosh: () => audio.playKawoosh(),
    playIncomingAnnounce: () => audio.playIncomingAnnounce(),
    playIncomingWormhole: () => audio.playIncomingWormhole(),
    isIrisClosed: () => iris.isBlockingKawoosh(),
    startEventHorizonHum: () => audio.startEventHorizonHum(),
    stopEventHorizonHum: () => audio.stopEventHorizonHum(),
    playShutdown: () => audio.playShutdown(),
    playDialAbort: () => audio.playDialAbort(),
    onStateChange: renderHudState,
  });

  // --- 7B. HOLIDAY INCOMING-WORMHOLE EASTER EGGS (Black Cat in Santa Hat, Santa, Goa'uld Santa) ---
  const easterEggs = new HolidayEasterEggManager({
    isGateIdle: () => dialController.getSnapshot().phase === 'IDLE',
    isGateActive: () => dialController.getSnapshot().phase === 'ACTIVE',
    isSgcBunker: () => activeEnv.id === 'sgc-bunker',
    isIrisClosed: () => iris.isBlockingKawoosh(),
    openIrisForVisitor: () => {
      toggleIris(false);
    },
    triggerIncomingWormhole: (label) => dialController.triggerIncomingConnection(label),
    closeWormhole: () => dialController.abortOrClose(),
    playCatMeow: () => audio.playCatMeow(),
    playSantaHoHoHo: () => audio.playSantaHoHoHo(),
    playGoauldJaffaKree: () => audio.playGoauldJaffaKree(),
    playRingTransporter: () => audio.playRingTransporter(),
    playCodeReceived: () => audio.playCodeReceived(),
    playIrisThud: () => audio.playIrisThud(),
    triggerIrisImpact: () => iris.triggerImpactFlash(),
    setStatusMessage: (msg) => {
      statusMessage.textContent = msg;
    },
    getCameraPosition: () => camera.position,
    sampleGroundHeight: (x, z) => activeEnv.sampleGroundHeight(x, z),
  });
  scene.add(easterEggs.group);

  // --- 8. MOVABLE CAMERA CONTROLLER ---
  const syncCameraPresetLabels = (env: SceneEnvironment): void => {
    for (const btn of camButtons) {
      const preset = env.cameraPresets.find((p) => p.id === btn.dataset.preset);
      if (preset) {
        btn.textContent = preset.label;
      }
    }
  };

  syncCameraPresetLabels(activeEnv);

  const cameraController = new CameraController(
    camera,
    canvas,
    activeEnv.cameraPresets,
    activeEnv.cameraBounds,
    (x, z) => activeEnv.sampleGroundHeight(x, z),
    (activeId) => {
      // Clear stale hover readout when switching viewpoints
      dhd.setHoveredObject(null);
      hoverReadout.hidden = true;
      canvas.classList.remove('is-interactive-hover');
      for (const btn of camButtons) {
        const match = btn.dataset.preset === activeId;
        btn.classList.toggle('is-active', match);
        btn.setAttribute('aria-pressed', match ? 'true' : 'false');
      }
    },
  );

  let prevCamGateLocal: THREE.Vector3 | null = null;
  const tmpCamGateLocal = new THREE.Vector3();
  let transitInProgress = false;
  let transitCooldown = 0;
  let transitSwapTimer: number | null = null;
  let transitFinishTimer: number | null = null;

  const clearPendingTransitTimers = (): void => {
    if (transitSwapTimer !== null) {
      window.clearTimeout(transitSwapTimer);
      transitSwapTimer = null;
    }
    if (transitFinishTimer !== null) {
      window.clearTimeout(transitFinishTimer);
      transitFinishTimer = null;
    }
  };

  const switchEnvironment = (envId: string, options?: { skipCameraReset?: boolean }): boolean => {
    const nextEnv = environments.find((e) => e.id === envId);
    if (!nextEnv) return false;
    const skipCameraReset = options?.skipCameraReset ?? false;
    if (nextEnv === activeEnv) {
      if (!skipCameraReset) {
        prevCamGateLocal = null;
      }
      return true;
    }

    activeEnv.dispose(scene);
    activeEnv = nextEnv;
    activeEnv.mount(scene, textures);

    stargate.group.position.set(...activeEnv.placement.gatePosition);
    stargate.group.rotation.y = activeEnv.placement.gateRotationY;
    dhd.group.position.set(...activeEnv.placement.dhdPosition);
    dhd.group.rotation.y = activeEnv.placement.dhdRotationY;
    syncHeroPropsForEnvironment(activeEnv);

    syncCameraPresetLabels(activeEnv);
    cameraController.setEnvironmentConfig(
      activeEnv.cameraPresets,
      activeEnv.cameraBounds,
      (x, z) => activeEnv.sampleGroundHeight(x, z),
      skipCameraReset,
    );
    if (sceneSelect && sceneSelect.value !== activeEnv.id) {
      sceneSelect.value = activeEnv.id;
    }
    prevCamGateLocal = null;
    return true;
  };

  const beginWormholeTransit = (entryLocalX: number, entryLocalY: number): void => {
    if (transitInProgress) return;
    const snap = dialController.getSnapshot();
    const envIds = environments.map((e) => e.id);
    const destEnvId = chooseTransitDestination(activeEnv.id, envIds, snap.activeDestination);

    clearPendingTransitTimers();
    transitInProgress = true;
    transitCooldown = 2.4;
    audio.playGateTravel();

    if (transitOverlay) {
      transitOverlay.classList.remove('is-emerging');
      // Force layout flush so rapid consecutive transits re-trigger the enter transition cleanly
      void transitOverlay.offsetWidth;
      transitOverlay.classList.add('is-entering');
    }

    transitSwapTimer = window.setTimeout(() => {
      transitSwapTimer = null;
      easterEggs.clearImmediate();
      switchEnvironment(destEnvId, { skipCameraReset: true });
      vfx.triggerTransitRipple();
      cameraController.emergeFromGate(stargate.group, entryLocalX, entryLocalY, 1.15);

      stargate.group.updateMatrixWorld(true);
      prevCamGateLocal = stargate.group.worldToLocal(camera.position.clone());
      statusMessage.textContent = `Stepped through the Stargate — arrived at ${activeEnv.name}!`;

      if (transitOverlay) {
        transitOverlay.classList.remove('is-entering');
        transitOverlay.classList.add('is-emerging');
      }

      transitFinishTimer = window.setTimeout(() => {
        transitFinishTimer = null;
        transitInProgress = false;
        transitOverlay?.classList.remove('is-emerging');
      }, 740);
    }, 165);
  };

  if (sceneSelect) {
    sceneSelect.addEventListener('change', () => {
      switchEnvironment(sceneSelect.value);
      sceneSelect.blur();
    });
  }

  // --- 9. DHD 3D RAYCAST INTERACTION (Hover + Click vs Orbit Drag) ---
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let pointerDownPos: { x: number; y: number } | null = null;
  let lastHoverHit: DhdInteractiveHit | null = null;

  const updatePointerNdc = (clientX: number, clientY: number): void => {
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  };

  const raycastDhd = (clientX: number, clientY: number): THREE.Object3D | null => {
    updatePointerNdc(clientX, clientY);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(dhd.interactiveMeshes, false);
    return hits.length > 0 ? hits[0].object : null;
  };

  const updateHoverUi = (hit: DhdInteractiveHit | null): void => {
    lastHoverHit = hit;
    canvas.classList.toggle('is-interactive-hover', hit !== null);

    if (!hit) {
      hoverReadout.hidden = true;
      return;
    }

    const ctx = hoverGlyphCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, hoverGlyphCanvas.width, hoverGlyphCanvas.height);

    if (hit.kind === 'dome') {
      ctx.fillStyle = '#ff4318';
      ctx.beginPath();
      ctx.arc(16, 16, 10, 0, Math.PI * 2);
      ctx.fill();
      const snap = dialController.getSnapshot();
      hoverGlyphLabel.textContent =
        snap.phase === 'ACTIVE'
          ? 'Center Crystal — Shut Down Wormhole'
          : snap.dialedGlyphs.length === 6
            ? 'Center Crystal — Lock Chevron 7 & Engage!'
            : 'Center Crystal — Engage Wormhole (6 glyphs first)';
    } else {
      drawGlyph(ctx, hit.glyphId, 16, 16, 26, { strokeStyle: '#ffbe66', lineWidth: 2.3 });
      hoverGlyphLabel.textContent = `#${hit.glyphId} · ${hit.name}`;
    }
    hoverReadout.hidden = false;
  };

  const activePointers = new Set<number>();
  let multiTouchGesture = false;

  canvas.addEventListener('pointermove', (e) => {
    if (activePointers.size > 1 || multiTouchGesture) {
      pointerDownPos = null;
      updateHoverUi(null);
      dhd.setHoveredObject(null);
      return;
    }
    if (pointerDownPos) {
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 8) {
        canvas.classList.add('is-dragging');
        updateHoverUi(null);
        dhd.setHoveredObject(null);
        return;
      }
    }
    if (e.pointerType !== 'touch') {
      const hitObj = raycastDhd(e.clientX, e.clientY);
      const hitInfo = dhd.setHoveredObject(hitObj);
      updateHoverUi(hitInfo);
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    audio.unlock();
    activePointers.add(e.pointerId);
    if (activePointers.size > 1) {
      multiTouchGesture = true;
      pointerDownPos = null;
      return;
    }
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });

  canvas.addEventListener('pointerup', (e) => {
    activePointers.delete(e.pointerId);
    canvas.classList.remove('is-dragging');
    if (multiTouchGesture) {
      if (activePointers.size === 0) multiTouchGesture = false;
      pointerDownPos = null;
      return;
    }
    if ((e.pointerType === 'mouse' && e.button !== 0) || !pointerDownPos) {
      pointerDownPos = null;
      return;
    }
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    pointerDownPos = null;

    // Only treat as a DHD button press if the user tapped/clicked rather than dragged the camera
    const tapTolerance = e.pointerType === 'touch' ? 12 : 6;
    if (dist <= tapTolerance) {
      const hitObj = raycastDhd(e.clientX, e.clientY);
      const hitInfo = dhd.setHoveredObject(hitObj);
      updateHoverUi(e.pointerType === 'touch' ? null : hitInfo);
      if (hitInfo?.kind === 'glyph') {
        dialController.pressDhdGlyph(hitInfo.glyphId, hitInfo.keyIndex, hitInfo.ring === 'inner');
      } else if (hitInfo?.kind === 'dome') {
        dialController.pressDhdDome();
      }
    }
  });

  canvas.addEventListener('pointercancel', (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0) multiTouchGesture = false;
    pointerDownPos = null;
    canvas.classList.remove('is-dragging');
  });

  canvas.addEventListener('pointerleave', () => {
    pointerDownPos = null;
    canvas.classList.remove('is-dragging');
    dhd.setHoveredObject(null);
    updateHoverUi(null);
  });

  // --- 10. HUD & KEYBOARD BINDINGS ---
  btnDialPreset.addEventListener('click', () => {
    audio.unlock();
    const addr = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
    if (addr) {
      dialController.dialPresetAddress(addr);
    }
  });

  const syncKawooshModeUi = (): void => {
    if (!btnKawooshMode) return;
    const isSdf = vfx.getKawooshMode() === 'sdf';
    btnKawooshMode.textContent = isSdf ? 'Vortex: SDF' : 'Vortex: Classic';
    btnKawooshMode.setAttribute('aria-pressed', isSdf ? 'true' : 'false');
    btnKawooshMode.classList.toggle('is-closed', isSdf);
  };

  if (btnKawooshMode) {
    btnKawooshMode.addEventListener('click', () => {
      const next: KawooshMode = vfx.getKawooshMode() === 'classic' ? 'sdf' : 'classic';
      vfx.setKawooshMode(next);
      syncKawooshModeUi();
    });
  }

  btnKawoosh.addEventListener('click', () => {
    audio.unlock();
    const addr = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
    dialController.forceKawoosh(addr);
  });

  if (btnIris) {
    btnIris.addEventListener('click', () => {
      toggleIris();
    });
  }

  btnShutdown.addEventListener('click', () => {
    audio.unlock();
    easterEggs.clearImmediate();
    dialController.abortOrClose();
  });

  btnMute.addEventListener('click', () => {
    const muted = audio.toggleMute();
    btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    muteIcon.textContent = muted ? '🔇' : '🔊';
  });

  btnHelp.addEventListener('click', () => {
    const open = helpDrawer.hidden;
    helpDrawer.hidden = !open;
    btnHelp.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  for (const btn of camButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.preset;
      if (id) cameraController.goToPreset(id);
    });
  }

  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (e.code === 'Digit1') cameraController.goToPreset('dhd');
    else if (e.code === 'Digit2') cameraController.goToPreset('front');
    else if (e.code === 'Digit3') cameraController.goToPreset('side');
    else if (e.code === 'Digit4') cameraController.goToPreset('chevron');
    else if (e.code === 'Digit5') cameraController.goToPreset('aerial');
    else if (e.code === 'KeyK') {
      audio.unlock();
      const addr = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
      dialController.forceKawoosh(addr);
    } else if (e.code === 'KeyI') {
      toggleIris();
    } else if (e.code === 'KeyV') {
      audio.unlock();
      easterEggs.trigger();
    } else if (e.code === 'KeyJ') {
      audio.unlock();
      easterEggs.trigger('goauld-santa');
    } else if (e.code === 'KeyP') {
      audio.unlock();
      easterEggs.trigger('santa');
    } else if (e.code === 'KeyM') {
      audio.unlock();
      easterEggs.trigger('cat');
    } else if (e.code === 'Escape') dialController.abortOrClose();
    else {
      cameraController.setKeyState(e.code, true);
    }
  });

  window.addEventListener('keyup', (e) => {
    cameraController.setKeyState(e.code, false);
  });

  window.addEventListener('blur', () => {
    cameraController.clearKeys();
  });

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });

  // --- 11. ANIMATION LOOP ---
  let speedMultiplier = 1.0;
  let lastTime = performance.now();
  let elapsed = 0;

  const projectWorldToScreen = (obj: THREE.Object3D): { x: number; y: number } | null => {
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const center = new THREE.Vector3();
    box.getCenter(center);
    center.project(camera);
    if (center.z > 1) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + (center.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-center.y * 0.5 + 0.5) * rect.height,
    };
  };

  window.__stargateApp = {
    getState: () => dialController.getSnapshot(),
    dialPreset: (id: string) => {
      const addr = CANONICAL_ADDRESSES.find((a) => a.id === id);
      if (addr) dialController.dialPresetAddress(addr);
    },
    forceKawoosh: () => {
      const addr = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
      dialController.forceKawoosh(addr);
    },
    setKawooshMode: (mode: KawooshMode) => {
      vfx.setKawooshMode(mode);
      syncKawooshModeUi();
    },
    getKawooshMode: () => vfx.getKawooshMode(),
    pressGlyph: (glyphId: number) => {
      const g = GLYPH_BY_ID.get(glyphId);
      if (!g || glyphId < 2) return false;
      return dialController.pressDhdGlyph(glyphId, glyphId - 2, glyphId <= 20);
    },
    pressDome: () => dialController.pressDhdDome(),
    closeOrAbort: () => dialController.abortOrClose(),
    setCameraPreset: (id: string) => {
      cameraController.applyPresetImmediate(id);
      prevCamGateLocal = null;
    },
    setCameraPose: (pos: [number, number, number], target: [number, number, number]) => {
      cameraController.setPoseImmediate(pos, target);
    },
    getCameraPosition: () => [camera.position.x, camera.position.y, camera.position.z],
    getCameraTarget: () => [
      cameraController.controls.target.x,
      cameraController.controls.target.y,
      cameraController.controls.target.z,
    ],
    isWormholeTransiting: () => transitInProgress,
    setEnvironment: (id: string) => switchEnvironment(id),
    getEnvironmentId: () => activeEnv.id,
    getEnvironmentIds: () => environments.map((e) => e.id),
    setIrisClosed: (closed: boolean) => toggleIris(closed),
    getIrisProgress: () => iris.getProgress(),
    triggerEasterEgg: (kind?: EasterEggVisitorKind) => easterEggs.trigger(kind),
    setSpeedMultiplier: (m: number) => {
      speedMultiplier = Math.max(0.2, Math.min(12, m));
    },
    getDhdKeyScreenCoords: (glyphId: number) => {
      const key = dhd.keyByGlyphId.get(glyphId);
      return key ? projectWorldToScreen(key.mesh) : null;
    },
    getDhdDomeScreenCoords: () => projectWorldToScreen(dhd.dome.mesh),
  };

  const animate = (now: number): void => {
    requestAnimationFrame(animate);
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const dt = rawDt * speedMultiplier;
    elapsed += dt;

    dialController.update(dt);
    easterEggs.update(dt, elapsed);
    vfx.setIrisBlocking(iris.isBlockingKawoosh());
    vfx.update(dt, elapsed);

    const gateEnergy = vfx.getGateEnergy();
    const chevronPulse =
      dialController.getSnapshot().phase === 'KAWOOSH'
        ? 1.18 + Math.sin(elapsed * 14) * 0.12
        : 1.0;

    stargate.update(dt, chevronPulse);
    iris.update(dt, gateEnergy);
    dhd.update(dt, elapsed);
    activeEnv.update(dt, elapsed, gateEnergy);
    cameraController.update(rawDt);

    if (transitCooldown > 0) {
      transitCooldown = Math.max(0, transitCooldown - rawDt);
    }

    stargate.group.updateMatrixWorld(true);
    stargate.group.worldToLocal(tmpCamGateLocal.copy(camera.position));

    if (
      prevCamGateLocal !== null &&
      !transitInProgress &&
      transitCooldown <= 0 &&
      !cameraController.isTransitioning()
    ) {
      const snap = dialController.getSnapshot();
      if (snap.phase === 'ACTIVE' && !iris.isBlockingKawoosh()) {
        const crossing = detectEventHorizonCrossing(
          prevCamGateLocal,
          tmpCamGateLocal,
          STARGATE_CENTER_Y,
          STARGATE_INNER_RADIUS,
        );
        if (crossing.crossed) {
          beginWormholeTransit(crossing.entryX, crossing.entryY);
        }
      }
    }

    if (prevCamGateLocal === null) {
      prevCamGateLocal = tmpCamGateLocal.clone();
    } else {
      prevCamGateLocal.copy(tmpCamGateLocal);
    }

    if (lastHoverHit?.kind === 'dome') {
      const snap = dialController.getSnapshot();
      if (snap.phase === 'KAWOOSH' || snap.phase === 'SHUTTING_DOWN') {
        dhd.setHoveredObject(null);
        updateHoverUi(null);
      } else {
        updateHoverUi(lastHoverHit);
      }
    }

    renderer.render(scene, camera);
  };

  // Render first frame immediately for snappy time-to-first-paint, then pre-warm hidden VFX & cached
  // Easter egg visitor/Ring Transporter shaders right away so first activation & travel have ZERO compile hitch!
  // On mobile GPUs, stagger prewarm and defer heavy SDF raymarch compilation until toggled to prevent watchdog kills.
  renderer.render(scene, camera);
  window.setTimeout(() => {
    try {
      vfx.prewarm(renderer, scene, camera, !isMobile);
    } catch {
      // Ignore optional prewarm errors on restricted mobile drivers
    }
  }, isMobile ? 160 : 60);
  window.setTimeout(() => {
    try {
      easterEggs.prewarm(renderer, scene, camera);
    } catch {
      // Ignore optional prewarm errors
    }
  }, isMobile ? 420 : 90);

  requestAnimationFrame(animate);
}

try {
  bootstrap();
} catch (err) {
  showWebGLError(`Failed to initialize 3D Stargate: ${String(err)}`);
}
