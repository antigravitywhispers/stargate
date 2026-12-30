import './styles.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CANONICAL_ADDRESSES, drawGlyph, GLYPH_BY_ID } from './data/glyphs';
import { createProceduralTextures } from './scene/textures';
import { STARGATE_CENTER_Y, STARGATE_INNER_RADIUS, StargateModel } from './scene/stargate';
import { DhdModel, type DhdInteractiveHit } from './scene/dhd';
import { StargateVfx, type KawooshMode } from './scene/vfx';
import { WormholeTunnelScene } from './scene/wormholeTunnel';
import { StargateIris } from './scene/iris';
import {
  HolidayEasterEggManager,
  type EasterEggTriggerOptions,
  type EasterEggVisitorKind,
} from './scene/easterEggs';
import { createEnvironments, type SceneEnvironment } from './scene/environments';
import { StargateAudioEngine } from './audio/stargateAudio';
import { DialController, type DialStateSnapshot } from './controller/dialController';
import {
  canTraverseWormhole,
  chooseTransitDestination,
  detectEventHorizonCrossing,
  isSamePlaceAddress,
} from './controller/wormholeTransit';
import { CameraController } from './camera/cameraController';

interface StargateDebugHandle {
  getState: () => DialStateSnapshot;
  dialPreset: (id: string) => boolean;
  forceKawoosh: () => boolean;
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
  isInWormholeTunnel: () => boolean;
  setEnvironment: (id: string) => boolean;
  getEnvironmentId: () => string;
  getEnvironmentIds: () => string[];
  setIrisClosed: (closed: boolean) => boolean;
  getIrisProgress: () => number;
  triggerEasterEgg: (
    kind?: EasterEggVisitorKind,
    options?: EasterEggTriggerOptions,
  ) => EasterEggVisitorKind;
  hasActiveSerpentGuards: () => boolean;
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

function hideWebGLError(): void {
  const banner = document.getElementById('webgl-error');
  if (banner) {
    banner.hidden = true;
  }
}

function getViewportSize(): { width: number; height: number } {
  const vv = window.visualViewport;
  const width = Math.max(1, Math.round(vv?.width ?? window.innerWidth));
  const height = Math.max(1, Math.round(vv?.height ?? window.innerHeight));
  return { width, height };
}

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;

  const btnWebglReload = document.getElementById('btn-webgl-reload') as HTMLButtonElement | null;
  btnWebglReload?.addEventListener('click', () => window.location.reload());

  const isMobile =
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  document.body.classList.toggle('is-mobile', isMobile);

  // --- 1. RENDERER (with mobile-safe fallback so Chrome Mobile / iOS GPUs never stall or fail context init) ---
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isMobile,
      alpha: false,
      stencil: false,
      powerPreference: isMobile ? 'default' : 'high-performance',
    });
  } catch {
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        stencil: false,
        powerPreference: 'low-power',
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
  }

  let contextLost = false;
  let contextLostTimer: number | null = null;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    if (contextLostTimer === null) {
      contextLostTimer = window.setTimeout(() => {
        if (contextLost) {
          showWebGLError(
            'Graphics context was paused by the browser. Tap Reload 3D Scene to restore the Stargate.',
          );
        }
      }, 2500);
    }
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    if (contextLostTimer !== null) {
      window.clearTimeout(contextLostTimer);
      contextLostTimer = null;
    }
    hideWebGLError();
  });

  const initialViewport = getViewportSize();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 2));
  renderer.setSize(initialViewport.width, initialViewport.height);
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
    initialViewport.width / initialViewport.height,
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

  const vfx = new StargateVfx(textures, isMobile);
  stargate.group.add(vfx.group);

  const wormholeTunnel = new WormholeTunnelScene();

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

  // --- 5. SAMPLE-BACKED WEB AUDIO ENGINE (batched core-only preload on mobile to avoid network/decode bursts) ---
  const audio = new StargateAudioEngine();
  window.setTimeout(() => audio.preload(isMobile), isMobile ? 650 : 120);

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
  const btnVisitorMenu = document.getElementById('btn-visitor-menu') as HTMLButtonElement | null;
  const visitorMenu = document.getElementById('visitor-menu') as HTMLDivElement | null;
  const visitorMenuItems = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.visitor-menu-item[data-visitor]'),
  );
  const hoverReadout = document.getElementById('hover-readout')!;
  const hoverGlyphCanvas = document.getElementById('hover-glyph-canvas') as HTMLCanvasElement;
  const hoverGlyphLabel = document.getElementById('hover-glyph-label')!;
  const appRoot = document.getElementById('app');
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
  const presetOptions = new Map<string, HTMLOptionElement>();
  for (const addr of CANONICAL_ADDRESSES) {
    const opt = document.createElement('option');
    opt.value = addr.id;
    opt.textContent = `${addr.name} — ${addr.subtitle}`;
    presetSelect.appendChild(opt);
    presetOptions.set(addr.id, opt);
  }
  presetSelect.value = CANONICAL_ADDRESSES[0].id;

  const syncPresetOptionsForEnvironment = (envId: string): void => {
    for (const addr of CANONICAL_ADDRESSES) {
      const opt = presetOptions.get(addr.id);
      if (!opt) continue;
      const samePlace = isSamePlaceAddress(envId, addr.id);
      opt.disabled = samePlace;
      opt.textContent = samePlace
        ? `${addr.name} — Already here`
        : `${addr.name} — ${addr.subtitle}`;
    }
    const currentSelected = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
    if (!currentSelected || isSamePlaceAddress(envId, currentSelected.id)) {
      const fallback = CANONICAL_ADDRESSES.find((a) => !isSamePlaceAddress(envId, a.id));
      if (fallback) {
        presetSelect.value = fallback.id;
      }
    }
  };
  syncPresetOptionsForEnvironment(activeEnv.id);

  presetSelect.addEventListener('change', () => {
    presetSelect.blur();
  });

  const renderHudState = (snap: DialStateSnapshot): void => {
    statusMessage.textContent = snap.statusMessage;
    btnShutdown.disabled = !snap.canCloseOrAbort;
    btnShutdown.textContent = snap.phase === 'ACTIVE' ? 'Close' : 'Abort';

    statusBadge.className = 'status-badge';
    if (snap.phase === 'ACTIVE') {
      statusBadge.classList.add('status-active');
      if (snap.wormholeDirection === 'incoming') {
        statusBadge.textContent = snap.activeDestination
          ? `INCOMING · ${snap.activeDestination.toUpperCase()}`
          : 'INCOMING WORMHOLE';
      } else {
        statusBadge.textContent = snap.activeDestination
          ? `ACTIVE · ${snap.activeDestination.toUpperCase()}`
          : 'WORMHOLE ACTIVE';
      }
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
    isSameWorldAddress: (addr) => isSamePlaceAddress(activeEnv.id, addr.id),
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
    playGoauldCatMeow: () => audio.playGoauldCatMeow(),
    playShibaBark: () => audio.playShibaBark(),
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
  let oneWayHintCooldown = 0;
  const transitTimers: number[] = [];

  const clearPendingTransitTimers = (): void => {
    while (transitTimers.length > 0) {
      const id = transitTimers.pop()!;
      window.clearTimeout(id);
    }
  };

  const scheduleTransitStep = (fn: () => void, delayMs: number): void => {
    const id = window.setTimeout(() => {
      const idx = transitTimers.indexOf(id);
      if (idx >= 0) transitTimers.splice(idx, 1);
      fn();
    }, delayMs);
    transitTimers.push(id);
  };

  const triggerFlashIn = (): void => {
    if (!transitOverlay) return;
    transitOverlay.classList.remove('is-emerging');
    void transitOverlay.offsetWidth;
    transitOverlay.classList.add('is-entering');
  };

  const triggerFlashOut = (): void => {
    if (!transitOverlay) return;
    transitOverlay.classList.remove('is-entering');
    transitOverlay.classList.add('is-emerging');
  };

  const switchEnvironment = (envId: string, options?: { skipCameraReset?: boolean }): boolean => {
    const nextEnv = environments.find((e) => e.id === envId);
    if (!nextEnv) return false;
    const skipCameraReset = options?.skipCameraReset ?? false;
    if (nextEnv === activeEnv) {
      syncPresetOptionsForEnvironment(activeEnv.id);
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
    syncPresetOptionsForEnvironment(activeEnv.id);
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
    const originWorldName = activeEnv.name;
    const destEnvId = chooseTransitDestination(activeEnv.id, envIds, snap.activeDestination);
    if (destEnvId === activeEnv.id) return;

    clearPendingTransitTimers();
    transitInProgress = true;
    transitCooldown = 4.0;
    audio.playGateTravel();
    triggerFlashIn();
    statusMessage.textContent = 'Transiting wormhole…';

    // 1. Enter 3D cylindrical wormhole energy tunnel + streaking stars right after entry splash
    scheduleTransitStep(() => {
      appRoot?.classList.add('is-in-wormhole');
      wormholeTunnel.start(1.70);
      triggerFlashOut();
    }, 155);

    // 2. Midway through the tunnel (hidden behind the energy vortex), swap to destination planet
    scheduleTransitStep(() => {
      easterEggs.clearImmediate();
      switchEnvironment(destEnvId, { skipCameraReset: true });
      dialController.markArrivedIncoming(originWorldName, activeEnv.name);
    }, 780);

    // 3. Peak white-cyan flare as the far exit aperture rushes in
    scheduleTransitStep(() => {
      triggerFlashIn();
    }, 1820);

    // 4. Exit tunnel onto destination Stargate threshold (gentle short step forward, one-way incoming gate behind)
    scheduleTransitStep(() => {
      wormholeTunnel.stop();
      appRoot?.classList.remove('is-in-wormhole');
      vfx.triggerTransitRipple();
      cameraController.emergeFromGate(stargate.group, entryLocalX, entryLocalY, 0.65);

      stargate.group.updateMatrixWorld(true);
      prevCamGateLocal = stargate.group.worldToLocal(camera.position.clone());
      triggerFlashOut();
    }, 1975);

    // 5. Clear transit state after exit flash dissipates
    scheduleTransitStep(() => {
      transitInProgress = false;
      transitOverlay?.classList.remove('is-emerging');
    }, 2440);
  };

  if (sceneSelect) {
    sceneSelect.addEventListener('change', () => {
      if (dialController.getSnapshot().phase !== 'IDLE') {
        dialController.resetImmediate();
      }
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
    btnDialPreset.blur();
  });

  const sdfSupported = renderer.capabilities.isWebGL2;
  if (btnKawooshMode && !sdfSupported) {
    btnKawooshMode.hidden = true;
  }

  const syncKawooshModeUi = (): void => {
    if (!btnKawooshMode) return;
    const isSdf = vfx.getKawooshMode() === 'sdf';
    btnKawooshMode.textContent = isSdf ? 'Vortex: SDF' : 'Vortex: Classic';
    btnKawooshMode.setAttribute('aria-pressed', isSdf ? 'true' : 'false');
    btnKawooshMode.classList.toggle('is-closed', isSdf);
  };

  if (btnKawooshMode) {
    btnKawooshMode.addEventListener('click', () => {
      if (!sdfSupported) return;
      const next: KawooshMode = vfx.getKawooshMode() === 'classic' ? 'sdf' : 'classic';
      vfx.setKawooshMode(next);
      syncKawooshModeUi();
      btnKawooshMode.blur();
    });
  }

  btnKawoosh.addEventListener('click', () => {
    audio.unlock();
    const addr = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
    dialController.forceKawoosh(addr);
    btnKawoosh.blur();
  });

  if (btnIris) {
    btnIris.addEventListener('click', () => {
      toggleIris();
      btnIris.blur();
    });
  }

  btnShutdown.addEventListener('click', () => {
    audio.unlock();
    easterEggs.clearImmediate();
    dialController.abortOrClose();
    btnShutdown.blur();
  });

  btnMute.addEventListener('click', () => {
    const muted = audio.toggleMute();
    btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    muteIcon.textContent = muted ? '🔇' : '🔊';
    btnMute.blur();
  });

  const setVisitorMenuOpen = (open: boolean): void => {
    if (!visitorMenu || !btnVisitorMenu) return;
    visitorMenu.hidden = !open;
    btnVisitorMenu.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && !helpDrawer.hidden) {
      helpDrawer.hidden = true;
      btnHelp.setAttribute('aria-expanded', 'false');
    }
  };

  btnHelp.addEventListener('click', () => {
    const open = helpDrawer.hidden;
    helpDrawer.hidden = !open;
    btnHelp.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) setVisitorMenuOpen(false);
    btnHelp.blur();
  });

  if (btnVisitorMenu && visitorMenu) {
    btnVisitorMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      setVisitorMenuOpen(visitorMenu.hidden);
      btnVisitorMenu.blur();
    });

    for (const item of visitorMenuItems) {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        audio.unlock();
        const choice = item.dataset.visitor;
        if (choice === 'random' || !choice) {
          easterEggs.trigger();
        } else {
          easterEggs.trigger(choice as EasterEggVisitorKind);
        }
        setVisitorMenuOpen(false);
        item.blur();
      });
    }

    document.addEventListener('pointerdown', (e) => {
      if (visitorMenu.hidden) return;
      const target = e.target as Node | null;
      if (target && !visitorMenu.contains(target) && !btnVisitorMenu.contains(target)) {
        setVisitorMenuOpen(false);
      }
    });
  }

  for (const btn of camButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.preset;
      if (id) cameraController.goToPreset(id);
      btn.blur();
    });
  }

  window.addEventListener('keydown', (e) => {
    const targetEl = e.target as HTMLElement | null;
    const tag = targetEl?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (tag === 'SELECT') {
      // Allow immediate WASD/Space flight even if a dropdown still held focus
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'KeyQ' ||
        e.code === 'KeyE' ||
        e.code === 'KeyC' ||
        e.code === 'Space'
      ) {
        targetEl?.blur();
      } else {
        return;
      }
    }

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (e.code === 'Digit1') cameraController.goToPreset('dhd');
    else if (e.code === 'Digit2') cameraController.goToPreset('front');
    else if (e.code === 'Digit3') cameraController.goToPreset('side');
    else if (e.code === 'Digit4') cameraController.goToPreset('chevron');
    else if (e.code === 'Digit5') cameraController.goToPreset('aerial');
    else if (e.code === 'KeyK') {
      audio.unlock();
      const addr = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
      dialController.forceKawoosh(addr);
    } else if (e.code === 'KeyT') {
      toggleIris();
    } else if (e.code === 'KeyI') {
      audio.unlock();
      easterEggs.trigger('shiba');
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
    } else if (e.code === 'KeyG') {
      audio.unlock();
      easterEggs.trigger('goauld-cat');
    } else if (e.code === 'Escape') {
      if (visitorMenu && !visitorMenu.hidden) {
        setVisitorMenuOpen(false);
      } else {
        easterEggs.clearImmediate();
        dialController.abortOrClose();
      }
    } else {
      cameraController.setKeyState(e.code, true);
    }
  });

  window.addEventListener('keyup', (e) => {
    cameraController.setKeyState(e.code, false);
  });

  window.addEventListener('blur', () => {
    cameraController.clearKeys();
  });

  const handleResize = (): void => {
    const { width, height } = getViewportSize();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  };

  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', handleResize);
  window.visualViewport?.addEventListener('resize', handleResize);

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
      return addr ? dialController.dialPresetAddress(addr) : false;
    },
    forceKawoosh: () => {
      const addr = CANONICAL_ADDRESSES.find((a) => a.id === presetSelect.value);
      return dialController.forceKawoosh(addr);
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
    closeOrAbort: () => {
      easterEggs.clearImmediate();
      dialController.abortOrClose();
    },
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
    isInWormholeTunnel: () => wormholeTunnel.isActive(),
    setEnvironment: (id: string) => switchEnvironment(id),
    getEnvironmentId: () => activeEnv.id,
    getEnvironmentIds: () => environments.map((e) => e.id),
    setIrisClosed: (closed: boolean) => toggleIris(closed),
    getIrisProgress: () => iris.getProgress(),
    triggerEasterEgg: (kind?: EasterEggVisitorKind, options?: EasterEggTriggerOptions) =>
      easterEggs.trigger(kind, options),
    hasActiveSerpentGuards: () => easterEggs.hasActiveSerpentGuards(),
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
    if (oneWayHintCooldown > 0) {
      oneWayHintCooldown = Math.max(0, oneWayHintCooldown - rawDt);
    }

    if (contextLost) return;

    if (wormholeTunnel.isActive()) {
      wormholeTunnel.render(renderer, camera.aspect, rawDt);
      return;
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
          if (canTraverseWormhole(snap.phase, snap.wormholeDirection, iris.isBlockingKawoosh())) {
            beginWormholeTransit(crossing.entryX, crossing.entryY);
          } else if (snap.wormholeDirection === 'incoming' && oneWayHintCooldown <= 0) {
            oneWayHintCooldown = 2.2;
            statusMessage.textContent =
              'Wormholes are one-way! Close this incoming gate and dial out from this world to travel.';
          }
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

  // Render first frame immediately for snappy time-to-first-paint, then pre-warm hidden VFX shaders cleanly.
  // On mobile GPUs (Chrome Android / iOS), stagger lightweight compiles across separate ticks, keep the heavy
  // GLSL3 SDF raymarcher detached until toggled, and build Easter egg visitors lazily on demand (never at boot!).
  renderer.render(scene, camera);
  window.setTimeout(() => {
    if (contextLost) return;
    try {
      vfx.prewarm(renderer, scene, camera, !isMobile);
    } catch {
      // Ignore optional prewarm errors on restricted mobile drivers
    }
  }, isMobile ? 220 : 60);
  window.setTimeout(() => {
    if (contextLost) return;
    try {
      wormholeTunnel.prewarm(renderer);
    } catch {
      // Ignore optional prewarm errors on restricted mobile drivers
    }
  }, isMobile ? 480 : 90);
  if (!isMobile) {
    window.setTimeout(() => {
      if (contextLost) return;
      try {
        easterEggs.prewarm(renderer, scene, camera);
      } catch {
        // Ignore optional prewarm errors
      }
    }, 140);
  }

  requestAnimationFrame(animate);
}

try {
  bootstrap();
} catch (err) {
  showWebGLError(`Failed to initialize 3D Stargate: ${String(err)}`);
}
