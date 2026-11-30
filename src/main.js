// Main entry point for WebGPU Craft
import { createMat4, perspectiveZO, orthoZO, lookAt, multiply, invertMat4 } from './math/mat4.js';
import { createTextureAtlas } from './renderer/atlas.js';
import { WebGPURenderer } from './renderer/webgpu.js';
import { ViewModel, buildHandMesh } from './renderer/viewmodel.js';
import { ParticleSystem } from './renderer/particles.js';
import { LightManager } from './renderer/lights.js';
import { World, CHUNK_SIZE, randomSeed, parseSeedInput } from './world/world.js';
import { buildChunkMesh } from './world/mesher.js';
import { BLOCK, BLOCK_DEFS } from './world/blocks.js';
import { EntityManager } from './world/mobs.js';
import { Player } from './player/player.js';
import { SoundEngine } from './audio/sound.js';
import { HUD } from './ui/hud.js';
import { Minimap } from './ui/minimap.js';
import { TouchControls, detectTouchDevice } from './ui/touchControls.js';

function lerp3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function getSkyPalette(timeOfDay) {
  // timeOfDay in [0, 1): 0.0 sunrise, 0.25 noon, 0.50 sunset, 0.75 midnight
  const angle = timeOfDay * Math.PI * 2;
  const sunY = Math.sin(angle);
  const sunX = Math.cos(angle);
  const sunZ = 0.28;
  const len = Math.hypot(sunX, sunY, sunZ);
  const sunDir = [sunX / len, sunY / len, sunZ / len];

  const dayFactor = Math.max(0, Math.min(1, (sunY + 0.15) / 0.55));
  const sunsetFactor = Math.max(0, 1 - Math.abs(sunY) * 3.8);

  const dayZenith = [0.22, 0.52, 0.92];
  const dayHorizon = [0.66, 0.83, 0.97];
  const nightZenith = [0.03, 0.05, 0.12];
  const nightHorizon = [0.07, 0.10, 0.20];
  const sunsetHorizon = [0.95, 0.52, 0.30];

  let zenith = lerp3(nightZenith, dayZenith, dayFactor);
  let horizon = lerp3(nightHorizon, dayHorizon, dayFactor);
  horizon = lerp3(horizon, sunsetHorizon, sunsetFactor * 0.72);

  let label = '白天';
  if (sunY < -0.15) label = '夜晚';
  else if (sunsetFactor > 0.35) label = sunX > 0 ? '日出' : '日落';

  return { sunDir, dayFactor, zenith, horizon, label };
}

async function main() {
  const canvas = document.getElementById('gpu-canvas');
  const errorOverlay = document.getElementById('error-overlay');
  const errorMsg = document.getElementById('error-message');

  // 1. Build procedural pixel-art texture atlas
  const atlasCanvas = createTextureAtlas();

  const isMobile = detectTouchDevice();

  // 2. Initialize WebGPU renderer (cap DPR on mobile for smoother framerate)
  const renderer = new WebGPURenderer(canvas, { maxDpr: isMobile ? 1.5 : 2 });
  try {
    await renderer.init(atlasCanvas);
  } catch (err) {
    errorMsg.textContent = err?.message || String(err);
    errorOverlay.classList.remove('hidden');
    document.getElementById('menu-overlay').classList.add('hidden');
    return;
  }

  // 3. Create World (fresh random seed on every page load), Player, Sound, Entities, Particles, Minimap, ViewModel, and HUD
  const initialSeed = randomSeed();
  const world = new World(initialSeed);
  const spawn = world.getSpawnPoint();
  const player = new Player(spawn);
  const sound = new SoundEngine();
  const particles = new ParticleSystem();
  const lights = new LightManager();
  const entities = new EntityManager();
  const minimap = new Minimap();

  const settings = {
    renderDistance: isMobile ? 4 : 5,
    fovDeg: 75,
    timeSpeed: 1,
  };

  let isLocked = false;
  let isPlaying = false;
  let hasStarted = false;
  let draggingLook = false;
  let holdingBreak = false;
  let breakCooldown = 0;
  let zooming = false;
  let currentFov = settings.fovDeg;
  let shakeIntensity = 0;
  let torchParticleTimer = 0;
  let ambientMoteTimer = 0;
  let timeOfDay = 0.22; // Bright sunny morning
  const timePresets = [
    { val: 0.22, name: '上午' },
    { val: 0.30, name: '正午' },
    { val: 0.49, name: '日落' },
    { val: 0.76, name: '深夜' },
  ];
  let presetIdx = 0;

  let viewModel = null;

  const regenerateWorldWithSeed = (newSeed) => {
    const oldChunks = world.reseed(newSeed);
    for (const ch of oldChunks) {
      renderer.destroyChunkBuffers(ch);
    }
    const newSpawn = world.getSpawnPoint();
    player.pos = [...newSpawn];
    player.vel = [0, 0, 0];
    player.onGround = false;

    world.updateLoadedChunks(player.pos[0], player.pos[2], 3, 64);
    for (const chunk of world.chunks.values()) {
      if (chunk.dirty) {
        const mesh = buildChunkMesh(world, chunk);
        renderer.uploadChunkMesh(chunk, mesh);
        chunk.dirty = false;
      }
    }
    entities.spawnInitialMobs(world, player.pos);
    hud.setSeedDisplay(world.seed);
    hud.showToast(`已生成新世界 · 種子碼：${world.seed}`);
  };

  let touchControls = null;

  const setPlayingState = (playing) => {
    isPlaying = playing;
    touchControls?.setPlaying(playing);
    if (!playing) {
      holdingBreak = false;
      zooming = false;
      touchControls?.setZoomActive(false);
    }
  };

  const requestLock = () => {
    sound.ensureContext();
    hasStarted = true;
    setPlayingState(true);
    hud.setMenuVisible(false, true);
    hud.setInventoryOpen(false);
    if (touchControls?.isTouch) return;
    try {
      const res = canvas.requestPointerLock?.();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          // Pointer lock unavailable (e.g., embedded view); keep playing with drag-to-look fallback
        });
      }
    } catch {
      // Ignore pointer lock errors in restricted contexts
    }
  };

  const hud = new HUD(atlasCanvas, {
    onResumePlay: () => {
      hud.setInventoryOpen(false);
      hud.setMenuVisible(false, true);
      requestLock();
    },
    onRenderDistanceChange: (v) => {
      settings.renderDistance = v;
    },
    onFovChange: (v) => {
      settings.fovDeg = v;
    },
    onTimeSpeedChange: (v) => {
      settings.timeSpeed = v;
    },
    onSoundToggle: (enabled) => {
      sound.muted = !enabled;
    },
    onResetWorld: () => {
      world.resetEdits();
    },
    onSlotChange: (blockId) => {
      viewModel?.triggerEquip(blockId);
    },
    onApplySeed: (raw) => {
      regenerateWorldWithSeed(parseSeedInput(raw));
    },
    onRandomSeed: () => {
      regenerateWorldWithSeed(randomSeed());
    },
  });
  hud.setSeedDisplay(world.seed);
  hud.setRenderDistanceDisplay(settings.renderDistance);
  if (isMobile) hud.setDebugVisible(false);

  viewModel = new ViewModel(hud.getSelectedBlock());
  renderer.uploadHandMesh(buildHandMesh(viewModel.displayedBlockId));
  viewModel.meshDirty = false;

  // Pre-generate initial nearby chunks so the opening backdrop is immediately scenic
  world.updateLoadedChunks(player.pos[0], player.pos[2], 3, 64);
  for (const chunk of world.chunks.values()) {
    if (chunk.dirty) {
      const mesh = buildChunkMesh(world, chunk);
      renderer.uploadChunkMesh(chunk, mesh);
      chunk.dirty = false;
    }
  }
  entities.spawnInitialMobs(world, player.pos);

  // Pointer Lock events
  document.addEventListener('pointerlockchange', () => {
    isLocked = document.pointerLockElement === canvas;
    if (isLocked) {
      hasStarted = true;
      setPlayingState(true);
      hud.setMenuVisible(false, true);
      hud.setInventoryOpen(false);
    } else {
      setPlayingState(false);
      player.clearInput();
      if (!hud.inventoryOpen) {
        hud.setMenuVisible(true, hasStarted);
      }
    }
  });

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') {
      e.preventDefault();
      hud.toggleDebug();
      return;
    }

    if (e.code === 'Escape' && isPlaying && !isLocked) {
      setPlayingState(false);
      player.clearInput();
      hud.setMenuVisible(true, hasStarted);
      return;
    }

    if (e.code === 'KeyE') {
      e.preventDefault();
      if (hud.inventoryOpen) {
        hud.setInventoryOpen(false);
        requestLock();
      } else if (isPlaying) {
        setPlayingState(false);
        player.clearInput();
        hud.setInventoryOpen(true);
        document.exitPointerLock?.();
      }
      return;
    }

    if (!isPlaying) return;

    if (e.code.startsWith('Digit')) {
      const num = Number(e.code.slice(5));
      if (num >= 1 && num <= 9) {
        hud.selectSlot(num - 1);
      }
      return;
    }

    if (e.code === 'KeyT') {
      presetIdx = (presetIdx + 1) % timePresets.length;
      timeOfDay = timePresets[presetIdx].val;
      hud.showToast(`時間切換：${timePresets[presetIdx].name}`);
      return;
    }

    if (e.code === 'KeyQ') {
      const hit = player.raycast(world, 7.0);
      if (hit) hud.pickBlock(hit.blockId);
      return;
    }

    if (e.code === 'KeyM') {
      const shown = minimap.toggle();
      hud.showToast(shown ? '已顯示小地圖' : '已隱藏小地圖');
      return;
    }

    if (e.code === 'KeyZ') {
      zooming = true;
      return;
    }

    if (e.code === 'KeyV') {
      const village = world.getNearestVillage(player.pos[0], player.pos[2]);
      if (village) {
        const tx = village.x + 4.5;
        const tz = village.z + 4.5;
        const ty = Math.max(village.y, world.getTerrainHeight(Math.floor(tx), Math.floor(tz))) + 2.5;
        player.pos = [tx, ty, tz];
        player.vel = [0, 0, 0];
        // Pre-load village chunks immediately so the entire village renders right away
        world.updateLoadedChunks(tx, tz, 3, 64);
        remeshDirtyChunksImmediate();
        entities.spawnVillagersAt(world, village);
        hud.showToast(`🏘️ 已傳送至附近村莊 (${village.x}, ${village.z})`);
      } else {
        hud.showToast('附近找不到村莊');
      }
      return;
    }

    if (e.code === 'KeyP') {
      try {
        const link = document.createElement('a');
        link.download = `webgpu-craft-seed-${world.seed}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        hud.showToast('已儲存遊戲截圖');
      } catch {
        // Ignore
      }
      return;
    }

    const wasFlying = player.flying;
    player.onKeyDown(e.code);
    if (player.flying !== wasFlying) {
      hud.showToast(player.flying ? '已開啟飛行模式（Space 上升 / C 下降）' : '已關閉飛行模式');
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyZ') zooming = false;
    player.onKeyUp(e.code);
  });

  // Mouse look (Pointer Lock or drag fallback)
  window.addEventListener('mousemove', (e) => {
    if (isLocked || (isPlaying && draggingLook)) {
      player.onMouseMove(e.movementX, e.movementY);
      viewModel.addLookSway(e.movementX, e.movementY);
    }
  });

  window.addEventListener('mouseup', () => {
    draggingLook = false;
    holdingBreak = false;
  });

  // Mouse wheel hotbar selection
  window.addEventListener('wheel', (e) => {
    if (!isPlaying) return;
    hud.selectSlot(hud.activeSlot + (e.deltaY > 0 ? 1 : -1));
  }, { passive: true });

  // Prevent context menu on right-click
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  const detonateTNT = (cx, cy, cz) => {
    const radius = 3.6;
    sound.playExplosion();
    particles.spawnExplosion(cx + 0.5, cy + 0.5, cz + 0.5);
    lights.addExplosionFlash(cx + 0.5, cy + 0.5, cz + 0.5);

    // Distance-scaled camera screen shake
    const distToPlayer = Math.hypot(cx + 0.5 - player.pos[0], cy + 0.5 - player.pos[1], cz + 0.5 - player.pos[2]);
    const shake = Math.max(0, 1 - distToPlayer / 26) * 0.35;
    shakeIntensity = Math.min(0.45, Math.max(shakeIntensity, shake));

    const r = Math.ceil(radius);
    for (let dy = -r; dy <= r; dy++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const dist = Math.hypot(dx, dy, dz);
          if (dist > radius + (Math.random() - 0.5) * 0.6) continue;
          const bx = cx + dx;
          const by = cy + dy;
          const bz = cz + dz;
          const b = world.getBlock(bx, by, bz);
          if (b === BLOCK.AIR || b === BLOCK.BEDROCK || b === BLOCK.OBSIDIAN) continue;
          world.setBlock(bx, by, bz, BLOCK.AIR);
          if (b === BLOCK.TNT) {
            // Chain-ignite nearby TNT!
            entities.igniteTNT(bx, by, bz);
          } else if (Math.random() < 0.2) {
            particles.spawnBlockBreak(bx, by, bz, b, 3);
          }
        }
      }
    }
    remeshDirtyChunksImmediate();
  };

  const tryBreakBlock = () => {
    viewModel.triggerSwing('break');
    // Check if punching a mob first
    if (entities.tryPunchMob(player.getEyePos(), player.getForwardDir(), sound, particles)) {
      return;
    }
    const hit = player.raycast(world, 7.0);
    if (!hit) return;
    const def = BLOCK_DEFS[hit.blockId];
    if (def && def.breakable !== false) {
      world.setBlock(hit.x, hit.y, hit.z, BLOCK.AIR);
      particles.spawnBlockBreak(hit.x, hit.y, hit.z, hit.blockId, 18);
      sound.playBreak(def.sound || 'stone');
      remeshDirtyChunksImmediate();
    }
  };

  const tryPlaceBlock = () => {
    const hit = player.raycast(world, 7.0);
    if (!hit) return;

    // Right-clicking / tapping Place on an existing TNT block ignites it!
    if (hit.blockId === BLOCK.TNT) {
      world.setBlock(hit.x, hit.y, hit.z, BLOCK.AIR);
      entities.igniteTNT(hit.x, hit.y, hit.z);
      viewModel.triggerSwing('place');
      sound.playFuse();
      hud.showToast('💥 TNT 已點燃！快退後！');
      remeshDirtyChunksImmediate();
      return;
    }

    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    const placeId = hud.getSelectedBlock();
    const def = BLOCK_DEFS[placeId];
    if (def && (!def.solid || !player.intersectsBlock(px, py, pz))) {
      if (world.setBlock(px, py, pz, placeId)) {
        viewModel.triggerSwing('place');
        particles.spawnBlockPlace(px, py, pz, placeId);
        sound.playPlace(def.sound || 'stone');
        remeshDirtyChunksImmediate();
      }
    }
  };

  touchControls = new TouchControls(canvas, {
    onMove: (rx, fy) => {
      player.setTouchMove(rx, fy);
    },
    onLook: (dx, dy) => {
      if (!isPlaying) return;
      player.onMouseMove(dx, dy, 0.0042);
      viewModel.addLookSway(dx, dy);
    },
    onBreakStart: () => {
      if (!isPlaying) return;
      holdingBreak = true;
      breakCooldown = 0.25;
      tryBreakBlock();
    },
    onBreakEnd: () => {
      holdingBreak = false;
    },
    onPlace: () => {
      if (!isPlaying) return;
      tryPlaceBlock();
    },
    onJumpStart: () => {
      if (!isPlaying) return;
      const wasFlying = player.flying;
      player.onKeyDown('Space');
      if (player.flying !== wasFlying) {
        touchControls.setFlyActive(player.flying);
        hud.showToast(player.flying ? '已開啟飛行模式' : '已關閉飛行模式');
      }
    },
    onJumpEnd: () => {
      player.onKeyUp('Space');
    },
    onDescendStart: () => {
      if (!isPlaying) return;
      if (player.flying) {
        player.onKeyDown('KeyC');
      } else {
        player.onKeyDown('ShiftLeft');
      }
    },
    onDescendEnd: () => {
      player.onKeyUp('KeyC');
      player.onKeyUp('ShiftLeft');
    },
    onOpenMenu: () => {
      if (!isPlaying) return;
      setPlayingState(false);
      player.clearInput();
      hud.setMenuVisible(true, hasStarted);
    },
    onOpenInventory: () => {
      if (!isPlaying) return;
      setPlayingState(false);
      player.clearInput();
      hud.setInventoryOpen(true);
    },
    onToggleFly: () => {
      if (!isPlaying) return;
      player.flying = !player.flying;
      player.vel[1] = 0;
      touchControls.setFlyActive(player.flying);
      hud.showToast(player.flying ? '已開啟飛行模式' : '已關閉飛行模式');
    },
    onToggleMap: () => {
      if (!isPlaying) return;
      const shown = minimap.toggle();
      touchControls.setMapActive(shown);
      hud.showToast(shown ? '已顯示小地圖' : '已隱藏小地圖');
    },
    onToggleZoom: () => {
      if (!isPlaying) return;
      zooming = !zooming;
      touchControls.setZoomActive(zooming);
    },
    onTeleportVillage: () => {
      if (!isPlaying) return;
      const village = world.getNearestVillage(player.pos[0], player.pos[2]);
      if (village) {
        const tx = village.x + 4.5;
        const tz = village.z + 4.5;
        const ty = Math.max(village.y, world.getTerrainHeight(Math.floor(tx), Math.floor(tz))) + 2.5;
        player.pos = [tx, ty, tz];
        player.vel = [0, 0, 0];
        world.updateLoadedChunks(tx, tz, 3, 64);
        remeshDirtyChunksImmediate();
        entities.spawnVillagersAt(world, village);
        hud.showToast(`🏘️ 已傳送至附近村莊 (${village.x}, ${village.z})`);
      }
    },
  });
  touchControls.setMapActive(true);
  touchControls.setFlyActive(false);

  // Block break / place / pick / TNT ignition (ignore synthetic mouse events on touch devices)
  canvas.addEventListener('mousedown', (e) => {
    if (!isPlaying || touchControls?.isTouch) return;
    if (!isLocked && e.button === 0) {
      draggingLook = true;
    }

    if (e.button === 0) {
      // Break block / punch mob / punch air
      holdingBreak = true;
      breakCooldown = 0.25;
      tryBreakBlock();
    } else if (e.button === 2) {
      tryPlaceBlock();
    } else if (e.button === 1) {
      e.preventDefault();
      const hit = player.raycast(world, 7.0);
      if (hit) hud.pickBlock(hit.blockId);
    }
  });

  function remeshDirtyChunksImmediate() {
    for (const chunk of world.chunks.values()) {
      if (chunk.dirty) {
        const mesh = buildChunkMesh(world, chunk);
        renderer.uploadChunkMesh(chunk, mesh);
        chunk.dirty = false;
      }
    }
  }

  // Matrices reused each frame
  const proj = createMat4();
  const view = createMat4();
  const viewProj = createMat4();
  const invViewProj = createMat4();
  const lightProj = createMat4();
  const lightView = createMat4();
  const lightViewProj = createMat4();

  let lastTime = performance.now();
  let elapsed = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let displayFps = 60;

  function frame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    elapsed += dt;

    // FPS counter
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      displayFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    // Advance day/night cycle (~180s full cycle at 1x)
    if (settings.timeSpeed > 0) {
      timeOfDay = (timeOfDay + (dt / 180) * settings.timeSpeed) % 1;
    }

    // Update player physics when playing, or gentle idle camera sway on start screen
    if (isPlaying) {
      player.update(dt, world, sound, particles);
      // Continuous swing/dig while holding left mouse button
      if (holdingBreak) {
        breakCooldown -= dt;
        if (breakCooldown <= 0) {
          breakCooldown = 0.25;
          tryBreakBlock();
        }
      }
    } else if (!hasStarted) {
      player.yaw += dt * 0.08;
    }

    // Emit ambient embers & smoke from nearby placed torches (O(lights), zero string splits!)
    torchParticleTimer += dt;
    if (torchParticleTimer >= 0.14) {
      torchParticleTimer = 0;
      for (const lb of world.lightBlocks.values()) {
        if (lb.id !== BLOCK.TORCH) continue;
        if ((lb.x - player.pos[0]) ** 2 + (lb.z - player.pos[2]) ** 2 < 24 * 24) {
          if (Math.random() < 0.65) particles.spawnTorchEmber(lb.x, lb.y, lb.z);
        }
      }
    }

    // Update first-person right hand viewmodel & rebuild mesh on block change
    viewModel.update(dt, player);
    if (viewModel.meshDirty) {
      renderer.uploadHandMesh(buildHandMesh(viewModel.displayedBlockId));
      viewModel.meshDirty = false;
    }

    // Emit ambient fireflies at night & warm sunlit dust motes by day
    const sky = getSkyPalette(timeOfDay);

    // Update 3D particles & roaming mobs + primed TNT
    particles.update(dt, world);
    renderer.uploadParticles(particles.getActiveBufferView());

    entities.update(dt, world, player.pos, detonateTNT, particles, sky.dayFactor);
    renderer.uploadEntities(entities.buildMesh());

    // Update live top-right terrain minimap
    minimap.update(dt, world, player, entities.mobs);

    // Smooth spyglass zoom (Z) + dynamic sprint FOV kick (+6 deg)
    const sprintBoost = (isPlaying && player.sprinting && !player.flying) ? 6 : 0;
    const targetFov = (isPlaying && zooming) ? 22 : (settings.fovDeg + sprintBoost);
    currentFov += (targetFov - currentFov) * Math.min(1, dt * 12);

    // Decay explosion screen shake
    if (shakeIntensity > 0.001) {
      shakeIntensity *= Math.exp(-7.5 * dt);
    } else {
      shakeIntensity = 0;
    }

    // Stream chunks around player
    const unloaded = world.updateLoadedChunks(player.pos[0], player.pos[2], settings.renderDistance, 2);
    for (const ch of unloaded) {
      renderer.destroyChunkBuffers(ch);
    }

    // Rebuild up to 3 dirty chunks per frame for silky smooth framerate
    let meshed = 0;
    for (const chunk of world.chunks.values()) {
      if (chunk.dirty) {
        const mesh = buildChunkMesh(world, chunk);
        renderer.uploadChunkMesh(chunk, mesh);
        chunk.dirty = false;
        meshed++;
        if (meshed >= 3) break;
      }
    }

    // Build camera matrices (WebGPU [0, 1] depth) with subtle explosion screen shake
    const eye = player.getEyePos();
    if (shakeIntensity > 0) {
      eye[0] += (Math.random() - 0.5) * shakeIntensity;
      eye[1] += (Math.random() - 0.5) * shakeIntensity;
      eye[2] += (Math.random() - 0.5) * shakeIntensity;
    }
    const fwd = player.getForwardDir();
    const target = [eye[0] + fwd[0], eye[1] + fwd[1], eye[2] + fwd[2]];
    const aspect = Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight);
    perspectiveZO(proj, (currentFov * Math.PI) / 180, aspect, 0.1, 320.0);
    lookAt(view, eye, target, [0, 1, 0]);
    multiply(viewProj, proj, view);
    invertMat4(invViewProj, viewProj);

    ambientMoteTimer += dt;
    if (ambientMoteTimer >= (sky.dayFactor < 0.35 ? 0.12 : 0.25)) {
      ambientMoteTimer = 0;
      particles.spawnAmbientMote(player.pos[0], player.pos[1] + 1.5, player.pos[2], sky.dayFactor < 0.35);
    }

    // Update dynamic point lights (Placed Torches, Glowstone, Handheld Torch, Explosions!)
    const heldId = hud.getSelectedBlock();
    const lightBuf = lights.update(dt, elapsed, world, player, heldId, entities.primedTNTs);
    renderer.uploadLights(lightBuf);

    // Build real-time sun shadow orthographic matrix centered on player (snapped to 2-block grid to prevent shimmer)
    const snapX = Math.floor(player.pos[0] / 2) * 2;
    const snapY = Math.floor(player.pos[1] / 2) * 2;
    const snapZ = Math.floor(player.pos[2] / 2) * 2;
    const shadowHalf = 52;
    orthoZO(lightProj, -shadowHalf, shadowHalf, -shadowHalf, shadowHalf, 1.0, 220.0);
    const sunEye = [
      snapX + sky.sunDir[0] * 95,
      snapY + sky.sunDir[1] * 95,
      snapZ + sky.sunDir[2] * 95,
    ];
    lookAt(lightView, sunEye, [snapX, snapY, snapZ], [0, 1, 0]);
    multiply(lightViewProj, lightProj, lightView);

    const hit = isPlaying ? player.raycast(world, 7.0) : null;
    const fogEnd = settings.renderDistance * CHUNK_SIZE * 0.92;
    const fogStart = fogEnd * 0.55;
    const heldTorchGlow = (heldId === BLOCK.TORCH || heldId === BLOCK.GLOWSTONE) ? 1.0 : 0.0;

    renderer.render({
      viewProj,
      invViewProj,
      lightViewProj,
      cameraPos: eye,
      time: elapsed,
      sunDir: sky.sunDir,
      dayFactor: sky.dayFactor,
      skyZenith: sky.zenith,
      skyHorizon: sky.horizon,
      fogStart,
      fogEnd,
      targetBlock: hit ? [hit.x, hit.y, hit.z] : null,
      underwater: player.headUnderwater,
      chunks: world.chunkList,
      handMVP: viewModel.getMVP(aspect),
      heldTorchGlow,
    });

    hud.updateDebug({
      fps: displayFps,
      drawCalls: renderer.drawCalls,
      tris: (renderer.triangleCount / 1000).toFixed(1),
      x: player.pos[0],
      y: player.pos[1],
      z: player.pos[2],
      seed: world.seed,
      cx: Math.floor(player.pos[0] / CHUNK_SIZE),
      cz: Math.floor(player.pos[2] / CHUNK_SIZE),
      chunks: world.chunks.size,
      flying: player.flying,
      inWater: player.inWater,
      timeLabel: sky.label,
      gpu: renderer.adapterInfo,
    });

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

main();
