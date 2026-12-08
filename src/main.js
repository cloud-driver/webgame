// Main entry point for WebGPU Craft
import { createMat4, perspectiveZO, orthoZO, lookAt, multiply, invertMat4 } from './math/mat4.js';
import { createTextureAtlas } from './renderer/atlas.js';
import { WebGPURenderer } from './renderer/webgpu.js';
import { ViewModel, buildHandMesh } from './renderer/viewmodel.js';
import { ParticleSystem } from './renderer/particles.js';
import { LightManager } from './renderer/lights.js';
import { World, CHUNK_SIZE, randomSeed, parseSeedInput } from './world/world.js';
import { buildChunkMesh } from './world/mesher.js';
import { BLOCK, BLOCK_DEFS, isBlockSolid, blockNeedsSupport } from './world/blocks.js';
import { EntityManager } from './world/mobs.js';
import { Player } from './player/player.js';
import { SoundEngine } from './audio/sound.js';
import { HUD } from './ui/hud.js';
import { Minimap } from './ui/minimap.js';
import { WorldMap } from './ui/worldMap.js';
import { TouchControls, detectTouchDevice } from './ui/touchControls.js';
import { Inventory } from './game/inventory.js';
import { FurnaceManager } from './game/furnace.js';
import { StorageManager } from './game/storage.js';
import {
  ITEM,
  getItemDef,
  isBlockItem,
  isFood,
  isTool,
  isInstantBreakBlock,
  getMiningTime,
  getAttackDamage,
  getBlockDrops,
} from './game/items.js';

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

  // 2. Initialize WebGPU renderer (1.5x DPR gives 2.5K+ razor-sharp pixel art with 44% less GPU fillrate!)
  const renderer = new WebGPURenderer(canvas, {
    maxDpr: isMobile ? 1.25 : 1.5,
    onDeviceLost: (info) => {
      errorMsg.textContent = `WebGPU 顯示裝置已中斷 (${info?.reason || 'unknown'})，請重新整理頁面以恢復。`;
      errorOverlay.classList.remove('hidden');
    },
  });
  try {
    await renderer.init(atlasCanvas);
  } catch (err) {
    errorMsg.textContent = err?.message || String(err);
    errorOverlay.classList.remove('hidden');
    document.getElementById('menu-overlay').classList.add('hidden');
    return;
  }

  // 3. Storage Consent Manager + Restore last saved world if consented, otherwise fresh random seed
  const storage = new StorageManager();
  const savedMeta = storage.loadWorldMeta();
  const initialSeed = savedMeta ? savedMeta.seed : randomSeed();
  const world = new World(initialSeed, storage);
  const spawn = savedMeta ? savedMeta.pos : world.getSpawnPoint();
  const player = new Player(spawn);
  if (savedMeta) {
    player.yaw = savedMeta.yaw;
    player.pitch = savedMeta.pitch;
    if (savedMeta.health <= 0) {
      // Prevent 0-HP undead lock when reloading from the death screen
      player.respawn(savedMeta.homeBedSpawn || world.getSpawnPoint());
    } else {
      player.health = savedMeta.health;
      player.hunger = savedMeta.hunger;
      player.saturation = savedMeta.saturation;
    }
  }
  const sound = new SoundEngine();
  if (savedMeta && savedMeta.soundEnabled === false) {
    sound.muted = true;
  }
  const particles = new ParticleSystem();
  const lights = new LightManager();
  const entities = new EntityManager();
  const minimap = new Minimap();
  const inventory = new Inventory(world.seed, storage);
  const furnaces = new FurnaceManager(world.seed, storage);

  const settings = {
    gameMode: savedMeta ? savedMeta.gameMode : 'survival', // 'survival' | 'creative'
    renderDistance: savedMeta?.renderDistance ?? (isMobile ? 4 : 5),
    fovDeg: savedMeta?.fovDeg ?? 75,
    timeSpeed: savedMeta?.timeSpeed ?? 1,
  };

  let isLocked = false;
  let isPlaying = false;
  let hasStarted = false;
  let isTabHidden = false;
  let bgReleaseTimer = null;
  let pendingScreenshot = false;
  let rafId = null;
  let autoSaveTimer = 0;
  let draggingLook = false;
  let holdingBreak = false;
  let breakCooldown = 0;
  let miningTargetKey = '';
  let miningElapsed = 0;
  let miningSwingTimer = 0;
  let wasDead = false;
  let zooming = false;
  let currentFov = settings.fovDeg;
  let shakeIntensity = 0;
  let torchParticleTimer = 0;
  let ambientMoteTimer = 0;
  let timeOfDay = savedMeta ? savedMeta.timeOfDay : 0.22; // Bright sunny morning
  const timePresets = [
    { val: 0.22, name: '上午' },
    { val: 0.30, name: '正午' },
    { val: 0.49, name: '日落' },
    { val: 0.76, name: '夜晚' },
  ];
  let presetIdx = 0;
  let landmarkTourIdx = 0;

  let viewModel = null;

  let homeBedSpawn = savedMeta?.homeBedSpawn || null;

  const addOrDropItem = (id, count, dropX = player.pos[0], dropY = player.pos[1] + 0.5, dropZ = player.pos[2]) => {
    const rem = inventory.addItem(id, count);
    if (rem > 0) {
      entities.spawnDroppedItem(dropX, dropY, dropZ, id, rem);
    }
    return rem;
  };

  const saveFullWorldState = (forceEdits = false) => {
    if (!storage.isAllowed()) return false;
    const okEdits = world.saveEdits(forceEdits);
    const okInv = inventory.save();
    furnaces.save();
    const okMeta = storage.saveWorldMeta({
      seed: world.seed,
      gameMode: settings.gameMode,
      pos: player.pos,
      yaw: player.yaw,
      pitch: player.pitch,
      health: player.health,
      hunger: player.hunger,
      saturation: player.saturation,
      timeOfDay,
      homeBedSpawn,
      renderDistance: settings.renderDistance,
      fovDeg: settings.fovDeg,
      timeSpeed: settings.timeSpeed,
      soundEnabled: !sound.muted,
    });
    return okEdits && okInv && okMeta;
  };

  const clearTransientWorldEntities = () => {
    homeBedSpawn = null;
    worldMap?.clearCache();
    entities.clear();
    lights.flashes.length = 0;
    particles.particles.length = 0;
    particles.vertexCount = 0;
  };

  const regenerateWorldWithSeed = (newSeed) => {
    clearTransientWorldEntities();
    const oldChunks = world.reseed(newSeed);
    for (const ch of oldChunks) {
      renderer.destroyChunkBuffers(ch);
    }
    const newSpawn = world.getSpawnPoint();
    player.respawn(newSpawn);
    inventory.setSeed(world.seed);
    furnaces.setSeed(world.seed);
    hud.setDeathVisible(false);
    wasDead = false;

    const unloaded = world.updateLoadedChunks(player.pos[0], player.pos[2], 3, 64);
    for (const ch of unloaded) renderer.destroyChunkBuffers(ch);
    for (const chunk of world.chunks.values()) {
      if (chunk.dirty) {
        const mesh = buildChunkMesh(world, chunk);
        renderer.uploadChunkMesh(chunk, mesh);
        chunk.dirty = false;
      }
    }
    entities.spawnInitialMobs(world, player.pos);
    hud.setSeedDisplay(world.seed);
    saveFullWorldState(true);
    hud.showToast(`已生成新世界 · 種子碼：${world.seed}`);
  };

  let touchControls = null;
  let worldMap = null;

  const closeWorldMap = (resume = true) => {
    if (!worldMap?.open) return;
    worldMap.setOpen(false);
    if (resume && !player.dead) requestLock();
  };

  const openWorldMap = () => {
    if (player.dead) return;
    setPlayingState(false);
    player.clearInput();
    hud.setInventoryOpen(false);
    hud.setMenuVisible(false, true);
    document.exitPointerLock?.();
    worldMap?.setOpen(true, world, player, () => homeBedSpawn);
  };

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
    worldMap?.setOpen(false);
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

  const hud = new HUD(atlasCanvas, inventory, {
    onResumePlay: () => {
      if (player.dead) return;
      hud.setInventoryOpen(false);
      hud.setMenuVisible(false, true);
      requestLock();
    },
    onGameModeChange: (mode) => {
      settings.gameMode = mode === 'creative' ? 'creative' : 'survival';
      hud.setGameMode(settings.gameMode);
      touchControls?.setGameMode(settings.gameMode);
      if (settings.gameMode === 'survival' && player.flying) {
        player.flying = false;
        touchControls?.setFlyActive(false);
      }
      if (settings.gameMode === 'creative') {
        player.health = player.maxHealth;
        player.hunger = player.maxHunger;
        player.dead = false;
        hud.setDeathVisible(false);
        wasDead = false;
      }
      hud.showToast(settings.gameMode === 'survival' ? '已切換為生存模式' : '已切換為創造模式');
    },
    onOverflowDrop: (itemId, count) => {
      entities.spawnDroppedItem(player.pos[0], player.pos[1] + 0.6, player.pos[2], itemId, count);
    },
    onRespawn: () => {
      let targetSpawn = world.getSpawnPoint();
      if (homeBedSpawn) {
        const bx = Math.floor(homeBedSpawn[0]);
        const by = Math.floor(homeBedSpawn[1] - 1.0);
        const bz = Math.floor(homeBedSpawn[2]);
        // Verify bed (foot or head) still exists before respawning at it
        const b = world.getBlock(bx, by, bz);
        const bLow = world.getBlock(bx, by - 1, bz);
        if (b === BLOCK.BED || b === BLOCK.BED_HEAD || bLow === BLOCK.BED || bLow === BLOCK.BED_HEAD) {
          targetSpawn = homeBedSpawn;
        } else {
          homeBedSpawn = null;
        }
      }
      player.respawn(targetSpawn);
      wasDead = false;
      hud.setDeathVisible(false);
      hud.showToast('✨ 已重新復活！');
      requestLock();
    },
    onCraftSound: () => {
      sound.playCraft();
    },
    onFurnaceChanged: () => {
      furnaces.scheduleSave();
    },
    onRenderDistanceChange: (v) => {
      settings.renderDistance = v;
      saveFullWorldState();
    },
    onFovChange: (v) => {
      settings.fovDeg = v;
      saveFullWorldState();
    },
    onTimeSpeedChange: (v) => {
      settings.timeSpeed = v;
      saveFullWorldState();
    },
    onSoundToggle: (enabled) => {
      sound.muted = !enabled;
      saveFullWorldState();
    },
    onStorageConsentChange: (allowed) => {
      if (allowed) {
        storage.grant();
        saveFullWorldState(true);
        hud.showToast('🍪 已啟用 Cookie 與本地自動儲存，目前世界已保存');
      } else {
        storage.deny(true);
        hud.showToast('已停用 Cookie 儲存並清除本地存檔（僅本次遊玩）');
      }
    },
    onSaveWorld: () => {
      if (!storage.isAllowed()) {
        hud.setCookieBannerVisible(true);
        hud.showToast('請先同意使用 Cookie 與本地儲存以保存世界');
        return;
      }
      if (saveFullWorldState(true)) {
        hud.showToast(`💾 世界已儲存（種子碼：${world.seed}）`);
      } else {
        hud.showToast('⚠️ 儲存失敗：瀏覽器本地儲存空間不足', 2600);
      }
    },
    onResetWorld: () => {
      clearTransientWorldEntities();
      world.resetEdits();
      inventory.resetStorage();
      furnaces.resetStorage();
      storage.clearWorldMeta();
      entities.spawnInitialMobs(world, player.pos);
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
  hud.setGameMode(settings.gameMode);
  hud.setSeedDisplay(world.seed);
  hud.setRenderDistanceDisplay(settings.renderDistance);
  hud.setFovDisplay(settings.fovDeg);
  hud.setTimeSpeedDisplay(settings.timeSpeed);
  hud.setSoundDisplay(!sound.muted);
  hud.setStorageConsentDisplay(storage.isAllowed());
  hud.setCookieBannerVisible(storage.needsPrompt());
  furnaces.onChange = () => {
    if (hud.inventoryOpen && hud.activeFurnace) {
      hud.renderSurvivalInventory();
    }
  };
  if (savedMeta) {
    hud.showToast(`💾 已從存檔恢復世界（種子碼：${world.seed}）`, 2400);
  }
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
      worldMap?.setOpen(false);
    } else {
      setPlayingState(false);
      player.clearInput();
      if (!hud.inventoryOpen && !worldMap?.open) {
        hud.setMenuVisible(true, hasStarted);
      }
    }
  });

  worldMap = new WorldMap({
    onClose: () => closeWorldMap(true),
    onTeleportMarker: (marker) => {
      const extra = marker.extra;
      if (!extra) return;
      if (extra.kind === 'village' && extra.village) {
        const v = extra.village;
        const tx = v.x + 4.5, tz = v.z + 4.5;
        const ty = Math.max(v.y, world.getTerrainHeight(Math.floor(tx), Math.floor(tz))) + 2.5;
        player.pos = [tx, ty, tz];
        player.vel = [0, 0, 0];
        const unloaded = world.updateLoadedChunks(tx, tz, 3, 64);
        for (const ch of unloaded) renderer.destroyChunkBuffers(ch);
        remeshDirtyChunksImmediate();
        entities.spawnVillagersAt(world, v);
        hud.showToast(`🏘️ 已傳送至村莊 (${v.x}, ${v.z})`);
      } else if (extra.kind === 'landmark' && extra.landmark) {
        const lm = extra.landmark;
        const standX = lm.x + 0.5;
        const standZ = lm.z + lm.radius + 2.5;
        const groundY = Math.max(lm.y, world.getTerrainHeight(Math.floor(standX), Math.floor(standZ)));
        player.pos = [standX, groundY + 2.2, standZ];
        player.vel = [0, 0, 0];
        player.yaw = 0;
        player.pitch = -0.12;
        const unloaded = world.updateLoadedChunks(standX, standZ, 3, 64);
        for (const ch of unloaded) renderer.destroyChunkBuffers(ch);
        remeshDirtyChunksImmediate();
        hud.showToast(`${lm.icon} 已傳送至：${lm.name} (${lm.x}, ${lm.z})`, 2400);
      } else if (extra.kind === 'bed' && extra.pos) {
        player.pos = [...extra.pos];
        player.vel = [0, 0, 0];
        const unloaded = world.updateLoadedChunks(extra.pos[0], extra.pos[2], 3, 64);
        for (const ch of unloaded) renderer.destroyChunkBuffers(ch);
        remeshDirtyChunksImmediate();
        hud.showToast('🛏️ 已傳送回重生床點');
      }
      closeWorldMap(true);
    },
  });

  // Clicking top-right minimap opens the interactive World Map
  document.getElementById('minimap-wrap')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!hasStarted || player.dead) return;
    if (worldMap.open) closeWorldMap(true);
    else openWorldMap();
  });

  const teleportToNextLandmark = () => {
    const list = world.getNearbyLandmarks(player.pos[0], player.pos[2], 4);
    if (!list.length) {
      hud.showToast('附近找不到可探索的建築');
      return;
    }
    const lm = list[landmarkTourIdx % list.length];
    landmarkTourIdx = (landmarkTourIdx + 1) % list.length;
    const standZ = lm.z + lm.radius + 2.5;
    const standX = lm.x + 0.5;
    const groundY = Math.max(lm.y, world.getTerrainHeight(Math.floor(standX), Math.floor(standZ)));
    player.pos = [standX, groundY + 2.2, standZ];
    player.vel = [0, 0, 0];
    player.yaw = 0; // Face -Z directly toward the landmark entrance!
    player.pitch = -0.12;
    const unloaded = world.updateLoadedChunks(standX, standZ, 3, 64);
    for (const ch of unloaded) renderer.destroyChunkBuffers(ch);
    remeshDirtyChunksImmediate();
    hud.showToast(`${lm.icon} 探索建築：${lm.name} (${lm.x}, ${lm.z})`, 2400);
  };

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    // Never hijack typing inside input/textarea/select elements (e.g., Seed input box)
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
      return;
    }

    if (e.code === 'F3') {
      e.preventDefault();
      hud.toggleDebug();
      return;
    }

    if (e.code === 'Escape') {
      if (worldMap?.open) {
        e.preventDefault();
        closeWorldMap(true);
        return;
      }
      if (hud.inventoryOpen) {
        e.preventDefault();
        hud.setInventoryOpen(false);
        if (!player.dead) requestLock();
        return;
      }
      if (isPlaying && !isLocked) {
        setPlayingState(false);
        player.clearInput();
        hud.setMenuVisible(true, hasStarted);
        return;
      }
    }

    if (e.code === 'KeyN') {
      e.preventDefault();
      if (worldMap?.open) {
        closeWorldMap(true);
      } else if (isPlaying) {
        openWorldMap();
      }
      return;
    }

    if (e.code === 'KeyE') {
      e.preventDefault();
      if (hud.inventoryOpen) {
        hud.setInventoryOpen(false);
        if (!player.dead) requestLock();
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
        // Pre-load village chunks immediately & destroy unloaded chunk GPU buffers to avoid VRAM leaks!
        const unloaded = world.updateLoadedChunks(tx, tz, 3, 64);
        for (const ch of unloaded) renderer.destroyChunkBuffers(ch);
        remeshDirtyChunksImmediate();
        entities.spawnVillagersAt(world, village);
        hud.showToast(`🏘️ 已傳送至附近村莊 (${village.x}, ${village.z})`);
      } else {
        hud.showToast('附近找不到村莊');
      }
      return;
    }

    if (e.code === 'KeyG') {
      teleportToNextLandmark();
      return;
    }

    if (e.code === 'KeyP') {
      // Defer capture to right after renderer.render() while the WebGPU swapchain buffer is valid!
      pendingScreenshot = true;
      return;
    }

    const wasFlying = player.flying;
    const allowFly = settings.gameMode === 'creative';
    if (!allowFly && e.code === 'KeyF') {
      hud.showToast('生存模式無法飛行（可在選單切換創造模式）');
      return;
    }
    player.onKeyDown(e.code, allowFly);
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

    // Distance-scaled camera screen shake + realistic 3D shockwave physics for Player, Mobs, Boats & Primed TNTs!
    const bx = cx + 0.5, by = cy + 0.5, bz = cz + 0.5;
    const blastRadius = 7.8;
    const pdx = player.pos[0] - bx;
    const pdy = (player.pos[1] + 0.9) - by;
    const pdz = player.pos[2] - bz;
    const distToPlayer = Math.hypot(pdx, pdy, pdz);
    const shake = Math.max(0, 1 - distToPlayer / 26) * 0.35;
    shakeIntensity = Math.min(0.45, Math.max(shakeIntensity, shake));

    if (distToPlayer < blastRadius && !player.dead) {
      const exposure = entities.calcBlastExposure(world, bx, by, bz, player.pos[0], player.pos[1] + 0.9, player.pos[2]);
      const impact = Math.max(0, 1 - distToPlayer / blastRadius) * exposure;
      const invD = distToPlayer > 0.05 ? (1 / distToPlayer) : 0;
      const kx = (distToPlayer > 0.05 ? pdx * invD : 0) * (15.5 * impact + 2.5);
      const ky = 5.2 + 7.5 * impact;
      const kz = (distToPlayer > 0.05 ? pdz * invD : 0) * (15.5 * impact + 2.5);

      if (settings.gameMode === 'survival') {
        const dmg = Math.max(1, Math.round((impact * impact + impact) * 12));
        player.takeDamage(dmg, sound, [kx, ky, kz], '你被 TNT 爆炸的衝擊波炸飛了。');
      } else if (!player.flying) {
        // Even in Creative (when walking/boating), let the player feel the realistic blast knockback!
        player.applyImpulse(kx, ky, kz);
      }
    }

    // Blast all nearby Mobs (damage + parabolic launch + 3D dropped items!), Boats, and Primed TNTs!
    entities.applyExplosion(cx, cy, cz, blastRadius, world, sound, particles);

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
          world.setBlock(bx, by, bz, BLOCK.AIR, true);
          if (b === BLOCK.FURNACE || b === BLOCK.FURNACE_LIT) {
            for (const d of furnaces.removeFurnace(bx, by, bz)) {
              entities.spawnDroppedItem(bx + 0.5, by + 0.5, bz + 0.5, d.id, d.count);
            }
          }
          if (b === BLOCK.TNT) {
            // Chain-ignite nearby TNT!
            if (entities.primedTNTs.length < 24) {
              entities.igniteTNT(bx, by, bz);
            }
          } else if (Math.random() < 0.16) {
            particles.spawnBlockBreak(bx, by, bz, b, 2);
          }
          // Pop any unsupported torch/flower/grass/cactus directly above the crater
          let aboveY = by + 1;
          while (aboveY < 63) {
            const above = world.getBlock(bx, aboveY, bz);
            if (above === BLOCK.AIR || !blockNeedsSupport(above)) break;
            world.setBlock(bx, aboveY, bz, BLOCK.AIR, true);
            aboveY++;
          }
        }
      }
    }
    world.scheduleSaveEdits();
    remeshDirtyChunksImmediate(6);
  };

  const elSleepOverlay = document.getElementById('sleep-overlay');
  let isSleeping = false;

  const clearMultiBlockPartner = (bx, by, bz, brokenId) => {
    if (brokenId === BLOCK.BED || brokenId === BLOCK.BED_HEAD) {
      const partner = brokenId === BLOCK.BED ? BLOCK.BED_HEAD : BLOCK.BED;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of dirs) {
        if (world.getBlock(bx + dx, by, bz + dz) === partner) {
          world.setBlock(bx + dx, by, bz + dz, BLOCK.AIR);
          particles.spawnBlockBreak(bx + dx, by, bz + dz, partner, 8);
          break;
        }
      }
    } else if (brokenId === BLOCK.WOOD_DOOR_CLOSED || brokenId === BLOCK.WOOD_DOOR_OPEN) {
      const above = world.getBlock(bx, by + 1, bz);
      if (above === BLOCK.WOOD_DOOR_TOP_CLOSED || above === BLOCK.WOOD_DOOR_TOP_OPEN) {
        world.setBlock(bx, by + 1, bz, BLOCK.AIR);
        particles.spawnBlockBreak(bx, by + 1, bz, above, 8);
      }
    } else if (brokenId === BLOCK.WOOD_DOOR_TOP_CLOSED || brokenId === BLOCK.WOOD_DOOR_TOP_OPEN) {
      const below = world.getBlock(bx, by - 1, bz);
      if (below === BLOCK.WOOD_DOOR_CLOSED || below === BLOCK.WOOD_DOOR_OPEN) {
        world.setBlock(bx, by - 1, bz, BLOCK.AIR);
        particles.spawnBlockBreak(bx, by - 1, bz, below, 8);
      }
    }
  };

  const breakWithSupportCascade = (bx, by, bz, collectDrops = false, heldId = 0) => {
    const b = world.getBlock(bx, by, bz);
    if (b === BLOCK.AIR) return false;
    const def = BLOCK_DEFS[b];
    if (def && def.breakable === false) return false;
    world.setBlock(bx, by, bz, BLOCK.AIR);
    particles.spawnBlockBreak(bx, by, bz, b, 18);
    sound.playBreak(def?.sound || 'stone');

    // Synchronously remove the partner half of a 2-block Bed or 2-tall Oak Door (without duplicating drops!)
    clearMultiBlockPartner(bx, by, bz, b);

    if (b === BLOCK.FURNACE || b === BLOCK.FURNACE_LIT) {
      for (const d of furnaces.removeFurnace(bx, by, bz)) {
        entities.spawnDroppedItem(bx + 0.5, by + 0.5, bz + 0.5, d.id, d.count);
      }
    }

    if (collectDrops) {
      const drops = getBlockDrops(b, heldId);
      for (const d of drops) {
        addOrDropItem(d.id, d.count, bx + 0.5, by + 0.5, bz + 0.5);
      }
    }

    // Cascade upward: pop any unsupported torch, flower, tall grass, cactus, door, or bed above!
    let cy = by + 1;
    while (cy < 63) {
      const above = world.getBlock(bx, cy, bz);
      if (above === BLOCK.AIR || !blockNeedsSupport(above)) break;
      world.setBlock(bx, cy, bz, BLOCK.AIR);
      clearMultiBlockPartner(bx, cy, bz, above);
      particles.spawnBlockBreak(bx, cy, bz, above, 10);
      if (collectDrops) {
        for (const d of getBlockDrops(above, heldId)) {
          addOrDropItem(d.id, d.count, bx + 0.5, cy + 0.5, bz + 0.5);
        }
      }
      cy++;
    }
    return true;
  };

  const resetMining = () => {
    miningTargetKey = '';
    miningElapsed = 0;
    miningSwingTimer = 0;
    hud.setMiningProgress(0);
  };

  const applyToolWear = () => {
    if (settings.gameMode !== 'survival') return;
    const res = inventory.damageTool(inventory.activeSlot, 1);
    if (res.broken) {
      sound.playToolBreak();
      hud.showToast(`💥 ${res.itemName} 已損壞！`);
    }
  };

  const tryBreakBlock = (isInitialClick = true) => {
    viewModel.triggerSwing('break');
    const heldId = hud.getSelectedBlock();

    // Check if punching a boat (pick it up into inventory) or punching/attacking a mob first (with line-of-sight check!)
    if (isInitialClick) {
      const targetBoat = entities.findBoatNearRay(player.getEyePos(), player.getForwardDir(), 4.5, world);
      if (targetBoat && targetBoat !== player.ridingBoat) {
        entities.removeBoat(targetBoat);
        sound.playBreak('wood');
        particles.spawnBlockBreak(Math.floor(targetBoat.x), Math.floor(targetBoat.y), Math.floor(targetBoat.z), BLOCK.OAK_PLANKS, 10);
        if (settings.gameMode === 'survival') {
          addOrDropItem(ITEM.BOAT, 1, targetBoat.x, targetBoat.y + 0.4, targetBoat.z);
        }
        hud.showToast('🚣 已收回橡木船');
        resetMining();
        return;
      }

      const dmg = getAttackDamage(heldId);
      const mobRes = entities.tryPunchMob(player.getEyePos(), player.getForwardDir(), sound, particles, dmg, world);
      if (mobRes.hit) {
        if (settings.gameMode === 'survival') {
          player.addExhaustion(0.1);
          if (isTool(heldId)) applyToolWear();
        }
        resetMining();
        return;
      }
    }

    const hit = player.raycast(world, 7.0);
    if (!hit) {
      resetMining();
      return;
    }

    // Creative mode breaks instantly
    if (settings.gameMode === 'creative') {
      if (breakWithSupportCascade(hit.x, hit.y, hit.z, false, heldId)) {
        remeshDirtyChunksImmediate();
      }
      return;
    }

    // Survival mode: instant break for ultra-soft blocks (flowers, grass, torches — zero tool durability cost!)
    const reqTime = getMiningTime(hit.blockId, heldId);
    if (reqTime <= 0.1) {
      if (breakWithSupportCascade(hit.x, hit.y, hit.z, true, heldId)) {
        player.addExhaustion(0.025);
        if (isTool(heldId) && !isInstantBreakBlock(hit.blockId)) applyToolWear();
        remeshDirtyChunksImmediate();
      }
      resetMining();
    } else if (isInitialClick) {
      miningTargetKey = `${hit.x},${hit.y},${hit.z}`;
      miningElapsed = 0;
      miningSwingTimer = 0;
    }
  };

  const trySleepInBed = (bx, by, bz) => {
    if (isSleeping) return;
    homeBedSpawn = [bx + 0.5, by + 1.2, bz + 0.5];
    const skyNow = getSkyPalette(timeOfDay);
    if (skyNow.dayFactor > 0.45) {
      sound.playPlace('wood');
      hud.showToast('🛏️ 已設定重生點（只能在傍晚或夜晚睡覺）', 2200);
      return;
    }

    isSleeping = true;
    sound.playSleepChime();
    elSleepOverlay?.classList.add('active');
    hud.showToast('🛏️ 正在入睡，跳至隔日清晨...', 1800);

    setTimeout(() => {
      timeOfDay = 0.22; // Sunny morning!
      presetIdx = 0;
      elSleepOverlay?.classList.remove('active');
      isSleeping = false;
      hud.showToast('☀️ 早安！睡了一頓好覺，重生點已設定', 2200);
    }, 950);
  };

  const tryPlaceBlock = () => {
    const heldId = hud.getSelectedBlock();

    // 0. Right-clicking while riding dismounts; right-clicking a visible nearby Boat boards it!
    if (player.ridingBoat) {
      player.dismountBoat(world);
      hud.showToast('已下船');
      return;
    }
    const targetBoat = entities.findBoatNearRay(player.getEyePos(), player.getForwardDir(), 5.0, world);
    if (targetBoat) {
      viewModel.triggerSwing('place');
      player.boardBoat(targetBoat);
      sound.playPlace('wood');
      hud.showToast('🚣 已上船（WASD 划船轉向 · Space / Shift 下船）', 2400);
      return;
    }

    // 0.5 Placing an Oak Boat on water or land!
    if (heldId === ITEM.BOAT) {
      const boatHit = player.raycast(world, 6.5, true);
      if (boatHit) {
        const isWater = boatHit.blockId === BLOCK.WATER;
        const bx = (isWater ? boatHit.x : boatHit.x + boatHit.nx) + 0.5;
        const by = isWater ? (boatHit.y + 0.70) : (boatHit.y + boatHit.ny + 0.05);
        const bz = (isWater ? boatHit.z : boatHit.z + boatHit.nz) + 0.5;
        entities.spawnBoat(bx, by, bz, Math.PI - player.yaw);
        viewModel.triggerSwing('place');
        sound.playPlace('wood');
        if (settings.gameMode === 'survival') {
          inventory.consumeSlot(inventory.activeSlot, 1);
        }
        hud.showToast('🚣 已放置橡木船（右鍵上船）');
      }
      return;
    }

    // 0.6 Iron Bucket (scoop water source) & Water Bucket (place flowing water source!)
    if (heldId === ITEM.BUCKET) {
      const wHit = player.raycast(world, 6.5, true);
      if (wHit && wHit.blockId === BLOCK.WATER && world.getWaterLevel(wHit.x, wHit.y, wHit.z) === 8) {
        world.setBlock(wHit.x, wHit.y, wHit.z, BLOCK.AIR);
        viewModel.triggerSwing('place');
        sound.playSplash();
        if (settings.gameMode === 'survival') {
          inventory.consumeSlot(inventory.activeSlot, 1);
          addOrDropItem(ITEM.WATER_BUCKET, 1, player.pos[0], player.pos[1] + 0.6, player.pos[2]);
        }
        hud.showToast('🪣 已裝滿一桶水！');
        remeshDirtyChunksImmediate(4);
      }
      return;
    }

    if (heldId === ITEM.WATER_BUCKET) {
      const wHit = player.raycast(world, 6.5, false);
      if (wHit) {
        const px = wHit.x + wHit.nx;
        const py = wHit.y + wHit.ny;
        const pz = wHit.z + wHit.nz;
        if (world.isWaterReplaceable(world.getBlock(px, py, pz))) {
          // Only consume water bucket when setWaterLevel succeeds (e.g., within valid y=1..63 bounds)!
          if (world.setWaterLevel(px, py, pz, 8, true)) {
            world.scheduleWaterAround(px, py, pz);
            viewModel.triggerSwing('place');
            sound.playSplash();
            if (settings.gameMode === 'survival') {
              inventory.consumeSlot(inventory.activeSlot, 1);
              addOrDropItem(ITEM.BUCKET, 1, player.pos[0], player.pos[1] + 0.6, player.pos[2]);
            }
            remeshDirtyChunksImmediate(4);
          }
        }
      }
      return;
    }

    const hit = player.raycast(world, 7.0);

    // 1. Interact with Crafting Table -> open 3x3 Crafting Modal!
    if (hit && hit.blockId === BLOCK.CRAFTING_TABLE) {
      viewModel.triggerSwing('place');
      setPlayingState(false);
      player.clearInput();
      hud.setInventoryOpen(true, 3);
      document.exitPointerLock?.();
      return;
    }

    // 1.2 Interact with Furnace -> open Furnace Smelting UI!
    if (hit && (hit.blockId === BLOCK.FURNACE || hit.blockId === BLOCK.FURNACE_LIT)) {
      viewModel.triggerSwing('place');
      setPlayingState(false);
      player.clearInput();
      const fState = furnaces.getOrCreate(hit.x, hit.y, hit.z);
      hud.setInventoryOpen(true, 2, fState);
      document.exitPointerLock?.();
      return;
    }

    // 1.3 Toggle Redstone Lever ON / OFF!
    if (hit && (hit.blockId === BLOCK.LEVER_OFF || hit.blockId === BLOCK.LEVER_ON)) {
      const turningOn = hit.blockId === BLOCK.LEVER_OFF;
      world.setBlock(hit.x, hit.y, hit.z, turningOn ? BLOCK.LEVER_ON : BLOCK.LEVER_OFF);
      viewModel.triggerSwing('place');
      sound.playClick(turningOn);
      remeshDirtyChunksImmediate();
      hud.showToast(turningOn ? '⚡ 拉桿：開啟（輸出紅石訊號）' : '⚡ 拉桿：關閉', 1100);
      return;
    }

    // 1.4 Toggle 2-Tall Oak Door Open / Closed (clicking either bottom OR top half toggles both!)
    if (
      hit &&
      (hit.blockId === BLOCK.WOOD_DOOR_CLOSED ||
       hit.blockId === BLOCK.WOOD_DOOR_OPEN ||
       hit.blockId === BLOCK.WOOD_DOOR_TOP_CLOSED ||
       hit.blockId === BLOCK.WOOD_DOOR_TOP_OPEN)
    ) {
      const isTop = hit.blockId === BLOCK.WOOD_DOOR_TOP_CLOSED || hit.blockId === BLOCK.WOOD_DOOR_TOP_OPEN;
      const baseY = isTop ? (hit.y - 1) : hit.y;
      const opening = hit.blockId === BLOCK.WOOD_DOOR_CLOSED || hit.blockId === BLOCK.WOOD_DOOR_TOP_CLOSED;
      const botCur = world.getBlock(hit.x, baseY, hit.z);
      const topCur = world.getBlock(hit.x, baseY + 1, hit.z);
      if (botCur === BLOCK.WOOD_DOOR_CLOSED || botCur === BLOCK.WOOD_DOOR_OPEN) {
        world.setBlock(hit.x, baseY, hit.z, opening ? BLOCK.WOOD_DOOR_OPEN : BLOCK.WOOD_DOOR_CLOSED);
      }
      if (topCur === BLOCK.WOOD_DOOR_TOP_CLOSED || topCur === BLOCK.WOOD_DOOR_TOP_OPEN) {
        world.setBlock(hit.x, baseY + 1, hit.z, opening ? BLOCK.WOOD_DOOR_TOP_OPEN : BLOCK.WOOD_DOOR_TOP_CLOSED);
      }
      viewModel.triggerSwing('place');
      sound.playClick(opening);
      remeshDirtyChunksImmediate();
      return;
    }

    // 2. Right-clicking / tapping Place on a Bed (foot or head) lets you sleep & set respawn!
    if (hit && (hit.blockId === BLOCK.BED || hit.blockId === BLOCK.BED_HEAD)) {
      viewModel.triggerSwing('place');
      trySleepInBed(hit.x, hit.y, hit.z);
      return;
    }

    // 3. Right-clicking / tapping Place on an existing TNT block ignites it!
    if (hit && hit.blockId === BLOCK.TNT) {
      world.setBlock(hit.x, hit.y, hit.z, BLOCK.AIR);
      entities.igniteTNT(hit.x, hit.y, hit.z);
      viewModel.triggerSwing('place');
      sound.playFuse();
      hud.showToast('💥 TNT 已點燃！快退後！');
      remeshDirtyChunksImmediate();
      return;
    }

    // 4. Eating food in Survival mode!
    if (isFood(heldId)) {
      const foodDef = getItemDef(heldId);
      if (settings.gameMode === 'creative') {
        hud.showToast('創造模式不需要進食');
        return;
      }
      if (player.eatFood(foodDef, sound)) {
        viewModel.triggerSwing('place');
        inventory.consumeSlot(inventory.activeSlot, 1);
        hud.showToast(`🍖 已食用 ${foodDef.name} (+${foodDef.food} 飽食度)`);
      } else {
        hud.showToast('目前飽食度已滿');
      }
      return;
    }

    if (!hit) return;

    // 5. Place block if holding a placeable block item
    if (!isBlockItem(heldId)) return;
    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    const def = BLOCK_DEFS[heldId];
    if (!def) return;

    // Prevent placing support-dependent blocks (Torch, Bed, Door, Flowers, Cactus) floating in mid-air!
    if (def.needsSupport) {
      const below = world.getBlock(px, py - 1, pz);
      if (!isBlockSolid(below) || below === BLOCK.BED || below === BLOCK.BED_HEAD || below === BLOCK.WOOD_DOOR_CLOSED || below === BLOCK.WOOD_DOOR_TOP_CLOSED) {
        hud.showToast(`⚠️ ${def.name} 需要放置在實體方塊上方`);
        return;
      }
    }

    // 5a. Place full 2-block-long Bed (Foot + Head in player's facing direction)
    if (heldId === BLOCK.BED) {
      const fwd = player.getForwardDir();
      const dx = Math.abs(fwd[0]) >= Math.abs(fwd[2]) ? (fwd[0] >= 0 ? 1 : -1) : 0;
      const dz = dx === 0 ? (fwd[2] >= 0 ? 1 : -1) : 0;
      const hx = px + dx, hz = pz + dz;
      const footCur = world.getBlock(px, py, pz);
      const headCur = world.getBlock(hx, py, hz);
      const headBelow = world.getBlock(hx, py - 1, hz);
      const canReplace = (id) => id === BLOCK.AIR || id === BLOCK.TALL_GRASS || id === BLOCK.FLOWER_RED || id === BLOCK.FLOWER_YELLOW;
      if (!canReplace(footCur) || !canReplace(headCur) || !isBlockSolid(headBelow) || headBelow === BLOCK.BED || headBelow === BLOCK.BED_HEAD) {
        hud.showToast('⚠️ 床需要連續兩格平坦空間');
        return;
      }
      if (player.intersectsBlock(px, py, pz) || player.intersectsBlock(hx, py, hz)) return;
      if (world.setBlock(px, py, pz, BLOCK.BED)) {
        world.setBlock(hx, py, hz, BLOCK.BED_HEAD);
        viewModel.triggerSwing('place');
        particles.spawnBlockPlace(px, py, pz, BLOCK.BED);
        sound.playPlace('wood');
        if (settings.gameMode === 'survival') {
          inventory.consumeSlot(inventory.activeSlot, 1);
        }
        remeshDirtyChunksImmediate();
      }
      return;
    }

    // 5b. Place full 2-block-tall Oak Door (Bottom + Top)
    if (heldId === BLOCK.WOOD_DOOR_CLOSED) {
      const botCur = world.getBlock(px, py, pz);
      const topCur = world.getBlock(px, py + 1, pz);
      const canReplace = (id) => id === BLOCK.AIR || id === BLOCK.TALL_GRASS || id === BLOCK.FLOWER_RED || id === BLOCK.FLOWER_YELLOW;
      if (!canReplace(botCur) || !canReplace(topCur) || py + 1 >= 63) {
        hud.showToast('⚠️ 橡木門需要兩格高度空間');
        return;
      }
      if (player.intersectsBlock(px, py, pz) || player.intersectsBlock(px, py + 1, pz)) return;
      if (world.setBlock(px, py, pz, BLOCK.WOOD_DOOR_CLOSED)) {
        world.setBlock(px, py + 1, pz, BLOCK.WOOD_DOOR_TOP_CLOSED);
        viewModel.triggerSwing('place');
        particles.spawnBlockPlace(px, py, pz, BLOCK.WOOD_DOOR_CLOSED);
        sound.playPlace('wood');
        if (settings.gameMode === 'survival') {
          inventory.consumeSlot(inventory.activeSlot, 1);
        }
        remeshDirtyChunksImmediate();
      }
      return;
    }

    if (!def.solid || !player.intersectsBlock(px, py, pz)) {
      if (world.setBlock(px, py, pz, heldId)) {
        viewModel.triggerSwing('place');
        particles.spawnBlockPlace(px, py, pz, heldId);
        sound.playPlace(def.sound || 'stone');
        if (settings.gameMode === 'survival') {
          inventory.consumeSlot(inventory.activeSlot, 1);
        }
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
      player.onKeyDown('Space', settings.gameMode === 'creative');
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
      if (settings.gameMode !== 'creative') {
        hud.showToast('生存模式無法飛行（可在選單切換創造模式）');
        return;
      }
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
        const unloaded = world.updateLoadedChunks(tx, tz, 3, 64);
        for (const ch of unloaded) renderer.destroyChunkBuffers(ch);
        remeshDirtyChunksImmediate();
        entities.spawnVillagersAt(world, village);
        hud.showToast(`🏘️ 已傳送至附近村莊 (${village.x}, ${village.z})`);
      }
    },
    onTeleportLandmark: () => {
      if (!isPlaying) return;
      teleportToNextLandmark();
    },
  });
  touchControls.setGameMode(settings.gameMode);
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

  function remeshDirtyChunksImmediate(maxCount = Infinity) {
    let done = 0;
    for (const chunk of world.chunks.values()) {
      if (chunk.dirty) {
        const mesh = buildChunkMesh(world, chunk);
        renderer.uploadChunkMesh(chunk, mesh);
        chunk.dirty = false;
        if (++done >= maxCount) break;
      }
    }
  }

  // Matrices & scratch vectors reused each frame (Zero-GC render loop!)
  const proj = createMat4();
  const view = createMat4();
  const viewProj = createMat4();
  const invViewProj = createMat4();
  const lightProj = createMat4();
  const lightView = createMat4();
  const lightViewProj = createMat4();
  const _upVec = [0, 1, 0];
  const _targetVec = [0, 0, 0];
  const _sunEye = [0, 0, 0];
  const _snapTarget = [0, 0, 0];
  const _targetBlockArr = [0, 0, 0];
  const _renderState = {
    viewProj,
    invViewProj,
    lightViewProj,
    cameraPos: null,
    time: 0,
    sunDir: null,
    dayFactor: 1,
    skyZenith: null,
    skyHorizon: null,
    fogStart: 0,
    fogEnd: 0,
    targetBlock: null,
    underwater: false,
    chunks: null,
    handMVP: null,
    heldTorchGlow: 0,
  };

  let lastTime = performance.now();
  let elapsed = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let displayFps = 60;

  function frame(now) {
    if (isTabHidden) {
      rafId = null;
      return;
    }
    try {
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    elapsed += dt;

    // Periodic lightweight world metadata save to Cookie every 10s when consented
    if (storage.isAllowed() && isPlaying) {
      autoSaveTimer += dt;
      if (autoSaveTimer >= 10) {
        autoSaveTimer = 0;
        saveFullWorldState();
      }
    }

    // FPS counter
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      displayFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    // Freeze world simulation when paused in menu after starting (so primed TNT/zombies can't kill you while paused!)
    const isPaused = hasStarted && !isPlaying && !hud.inventoryOpen;

    // Advance day/night cycle (~180s full cycle at 1x)
    if (settings.timeSpeed > 0 && !isPaused) {
      timeOfDay = (timeOfDay + (dt / 180) * settings.timeSpeed) % 1;
    }

    // Update player physics when playing, or gentle idle camera sway on start screen
    const isSurvival = settings.gameMode === 'survival';
    if (isPlaying) {
      player.update(dt, world, sound, particles, isSurvival);

      // Continuous dig/mining while holding left mouse button
      if (holdingBreak && !player.dead) {
        if (!isSurvival) {
          breakCooldown -= dt;
          if (breakCooldown <= 0) {
            breakCooldown = 0.25;
            tryBreakBlock(false);
          }
        } else {
          const mHit = player.raycast(world, 7.0);
          const heldIdNow = hud.getSelectedBlock();
          if (!mHit) {
            resetMining();
          } else {
            const key = `${mHit.x},${mHit.y},${mHit.z}`;
            if (key !== miningTargetKey) {
              miningTargetKey = key;
              miningElapsed = 0;
              miningSwingTimer = 0;
            }
            const reqTime = getMiningTime(mHit.blockId, heldIdNow);
            if (Number.isFinite(reqTime)) {
              miningElapsed += dt;
              miningSwingTimer += dt;
              if (miningSwingTimer >= 0.22) {
                miningSwingTimer = 0;
                viewModel.triggerSwing('break');
                particles.spawnBlockBreak(mHit.x, mHit.y, mHit.z, mHit.blockId, 3);
                sound.playStep(BLOCK_DEFS[mHit.blockId]?.sound || 'stone');
              }
              hud.setMiningProgress(miningElapsed / reqTime);
              if (miningElapsed >= reqTime) {
                if (breakWithSupportCascade(mHit.x, mHit.y, mHit.z, true, heldIdNow)) {
                  player.addExhaustion(0.025);
                  if (isTool(heldIdNow) && !isInstantBreakBlock(mHit.blockId)) applyToolWear();
                  remeshDirtyChunksImmediate();
                }
                resetMining();
              }
            } else {
              resetMining();
            }
          }
        }
      } else {
        if (miningElapsed > 0) resetMining();
      }
    } else if (!hasStarted) {
      player.yaw += dt * 0.08;
    }

    // Always handle survival death transition even if killed while inventory/map is open (prevents UI soft-lock!)
    if (player.dead && !wasDead) {
      wasDead = true;
      setPlayingState(false);
      resetMining();
      hud.setInventoryOpen(false);
      worldMap?.setOpen(false);
      hud.setMenuVisible(false, true);
      document.exitPointerLock?.();
      hud.setDeathVisible(true, player.lastDeathReason);
    }

    hud.updateSurvivalBars(player);

    // Emit ambient embers & smoke from nearby placed torches, lit furnaces & redstone torches (O(lights), zero string splits!)
    if (!isPaused) {
      torchParticleTimer += dt;
      if (torchParticleTimer >= 0.14) {
        torchParticleTimer = 0;
        for (const lb of world.lightBlocks.values()) {
          if (lb.id !== BLOCK.TORCH && lb.id !== BLOCK.FURNACE_LIT && lb.id !== BLOCK.REDSTONE_TORCH) continue;
          if ((lb.x - player.pos[0]) ** 2 + (lb.z - player.pos[2]) ** 2 < 24 * 24) {
            if (Math.random() < (lb.id === BLOCK.REDSTONE_TORCH ? 0.35 : 0.65)) {
              particles.spawnTorchEmber(lb.x, lb.y, lb.z);
            }
          }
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

    if (!isPaused) {
      // Advance cellular-automata water flow physics (8-block spread + infinite water sources!)
      world.updateWaterFlow(dt);

      // Advance Sand Falling Gravity Physics!
      const fallingList = world.popReadyFallingBlocks(8);
      if (fallingList) {
        for (let i = 0; i < fallingList.length; i++) {
          const fb = fallingList[i];
          entities.spawnFallingBlock(fb.x, fb.y, fb.z, fb.blockId);
        }
        remeshDirtyChunksImmediate(4);
      }

      // Advance Pressure Plates & Redstone Circuit Simulation (0..15 signal, NOT-gate, Lamps, Doors, TNT!)
      if (world.updatePressurePlates(dt, player, entities.mobs)) {
        sound.playClick(world.activePlates.size > 0);
      }
      const rsRes = world.updateRedstoneCircuit();
      if (rsRes) {
        if (rsRes.doorToggled) sound.playClick(true);
        if (rsRes.triggeredTNTs.length > 0) {
          for (const [tx, ty, tz] of rsRes.triggeredTNTs) {
            if (world.getBlock(tx, ty, tz) === BLOCK.TNT) {
              world.setBlock(tx, ty, tz, BLOCK.AIR);
              entities.igniteTNT(tx, ty, tz);
            }
          }
          sound.playFuse();
          hud.showToast('⚡ 紅石訊號點燃了 TNT！快退後！');
        }
        remeshDirtyChunksImmediate(6);
      }

      // Advance background Furnace Smelting & live UI bars
      furnaces.update(dt, world);
      if (hud.inventoryOpen && hud.activeFurnace) {
        hud.updateFurnaceBars();
      }

      // Update 3D particles & roaming mobs + primed TNT + boats + falling sand + 3D dropped items
      particles.update(dt, world);
      renderer.uploadParticles(particles.getActiveBufferView());

      const onZombieHit = (isPlaying && isSurvival && !player.dead)
        ? (dmg, kb) => {
            if (player.takeDamage(dmg, sound, kb, '你被夜晚出沒的殭屍擊倒了。')) {
              shakeIntensity = Math.max(shakeIntensity, 0.14);
            }
          }
        : null;
      const onPickupItem = (isPlaying && !player.dead)
        ? (itemId, count) => {
            const rem = inventory.addItem(itemId, count);
            if (rem < count) {
              sound.playPickup();
              const def = getItemDef(itemId);
              hud.showToast(`✨ 撿起：${def?.name || '物品'} ×${count - rem}`, 1400);
            }
            return rem;
          }
        : null;
      entities.update(dt, world, player.pos, detonateTNT, particles, sky.dayFactor, sound, onZombieHit, onPickupItem);
      renderer.uploadEntities(entities.buildMesh());
    }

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
    _targetVec[0] = eye[0] + fwd[0];
    _targetVec[1] = eye[1] + fwd[1];
    _targetVec[2] = eye[2] + fwd[2];
    const aspect = renderer.getAspect();
    perspectiveZO(proj, (currentFov * Math.PI) / 180, aspect, 0.1, 320.0);
    lookAt(view, eye, _targetVec, _upVec);
    multiply(viewProj, proj, view);
    invertMat4(invViewProj, viewProj);

    ambientMoteTimer += dt;
    if (ambientMoteTimer >= (sky.dayFactor < 0.35 ? 0.12 : 0.25)) {
      ambientMoteTimer = 0;
      particles.spawnAmbientMote(player.pos[0], player.pos[1] + 1.5, player.pos[2], sky.dayFactor < 0.35);
    }

    // Update dynamic point lights (Placed Torches, Glowstone, Furnaces, Redstone Lamps/Torches, Handheld Torch, Explosions!)
    const heldId = hud.getSelectedBlock();
    const lightBuf = lights.update(dt, elapsed, world, player, heldId, entities.primedTNTs);
    renderer.uploadLights(lightBuf);

    // Build real-time sun shadow orthographic matrix centered on player (snapped to 2-block grid to prevent shimmer)
    const snapX = Math.floor(player.pos[0] / 2) * 2;
    const snapY = Math.floor(player.pos[1] / 2) * 2;
    const snapZ = Math.floor(player.pos[2] / 2) * 2;
    const shadowHalf = 52;
    orthoZO(lightProj, -shadowHalf, shadowHalf, -shadowHalf, shadowHalf, 1.0, 220.0);
    _sunEye[0] = snapX + sky.sunDir[0] * 95;
    _sunEye[1] = snapY + sky.sunDir[1] * 95;
    _sunEye[2] = snapZ + sky.sunDir[2] * 95;
    _snapTarget[0] = snapX; _snapTarget[1] = snapY; _snapTarget[2] = snapZ;
    lookAt(lightView, _sunEye, _snapTarget, _upVec);
    multiply(lightViewProj, lightProj, lightView);

    const hit = isPlaying ? player.raycast(world, 7.0) : null;
    const fogEnd = settings.renderDistance * CHUNK_SIZE * 0.92;
    const fogStart = fogEnd * 0.55;
    const heldTorchGlow = (heldId === BLOCK.TORCH || heldId === BLOCK.GLOWSTONE || heldId === BLOCK.REDSTONE_TORCH) ? 1.0 : 0.0;

    if (hit) {
      _targetBlockArr[0] = hit.x; _targetBlockArr[1] = hit.y; _targetBlockArr[2] = hit.z;
    }
    _renderState.cameraPos = eye;
    _renderState.time = elapsed;
    _renderState.sunDir = sky.sunDir;
    _renderState.dayFactor = sky.dayFactor;
    _renderState.skyZenith = sky.zenith;
    _renderState.skyHorizon = sky.horizon;
    _renderState.fogStart = fogStart;
    _renderState.fogEnd = fogEnd;
    _renderState.targetBlock = hit ? _targetBlockArr : null;
    _renderState.underwater = player.headUnderwater;
    _renderState.chunks = world.chunkList;
    _renderState.handMVP = viewModel.getMVP(aspect);
    _renderState.heldTorchGlow = heldTorchGlow;

    renderer.render(_renderState);

    // Capture screenshot synchronously right after WebGPU submit before swapchain clears!
    if (pendingScreenshot) {
      pendingScreenshot = false;
      try {
        canvas.toBlob((blob) => {
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.download = `webgpu-craft-seed-${world.seed}.png`;
          link.href = url;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          hud.showToast('📸 已儲存遊戲截圖');
        }, 'image/png');
      } catch {
        // Ignore
      }
    }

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
      gameMode: settings.gameMode,
      hp: player.health,
      hunger: player.hunger,
      flying: player.flying,
      inWater: player.inWater,
      timeLabel: sky.label,
      gpu: renderer.adapterInfo,
    });
    } catch (err) {
      console.error('[WebGPU Craft Frame Error]', err);
    } finally {
      if (!isTabHidden) {
        rafId = requestAnimationFrame(frame);
      }
    }
  }

  // Pause world simulation & audio immediately on tab hide; defer heavy VRAM release to 45s in background!
  const suspendForBackground = (immediateRelease = false) => {
    if (isTabHidden) return;
    isTabHidden = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    setPlayingState(false);
    player.clearInput();
    resetMining();
    document.exitPointerLock?.();
    saveFullWorldState();
    sound.suspend();
    if (bgReleaseTimer) {
      clearTimeout(bgReleaseTimer);
      bgReleaseTimer = null;
    }
    const doRelease = () => {
      bgReleaseTimer = null;
      if (!isTabHidden) return;
      particles.particles.length = 0;
      particles.vertexCount = 0;
      renderer.releaseTransientResources(world.chunkList);
    };
    if (immediateRelease) {
      doRelease();
    } else {
      bgReleaseTimer = setTimeout(doRelease, 45000);
    }
  };

  const resumeFromBackground = () => {
    if (!isTabHidden) return;
    isTabHidden = false;
    if (bgReleaseTimer) {
      clearTimeout(bgReleaseTimer);
      bgReleaseTimer = null;
    }
    sound.resume();
    // Immediately rebuild chunks closest to player if VRAM was released during long idle
    const pcx = Math.floor(player.pos[0] / CHUNK_SIZE);
    const pcz = Math.floor(player.pos[2] / CHUNK_SIZE);
    let rebuilt = false;
    for (const chunk of world.chunks.values()) {
      if (chunk.dirty && Math.abs(chunk.cx - pcx) <= 2 && Math.abs(chunk.cz - pcz) <= 2) {
        const mesh = buildChunkMesh(world, chunk);
        renderer.uploadChunkMesh(chunk, mesh);
        chunk.dirty = false;
        rebuilt = true;
      }
    }
    if (hasStarted && !hud.inventoryOpen && !player.dead) {
      hud.setMenuVisible(true, true);
      if (rebuilt) hud.showToast('⏸️ 已從背景恢復世界並重建資源', 2000);
    }
    lastTime = performance.now();
    if (rafId === null) {
      rafId = requestAnimationFrame(frame);
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      suspendForBackground(false);
    } else {
      resumeFromBackground();
    }
  });

  let _unloadingSaved = false;
  const flushOnUnload = () => {
    if (_unloadingSaved) return;
    _unloadingSaved = true;
    // Return items held in crafting grid or cursor before saving so they are never lost on reload!
    if (hud.inventoryOpen) {
      hud.returnCraftItemsToInventory();
    }
    saveFullWorldState();
  };

  window.addEventListener('pagehide', () => {
    flushOnUnload();
    suspendForBackground(true);
  });

  window.addEventListener('beforeunload', () => {
    flushOnUnload();
  });

  rafId = requestAnimationFrame(frame);
}

main();
