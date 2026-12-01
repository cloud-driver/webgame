// Low-Overhead Tile-Cached Interactive World Map (Zero cost when closed, time-sliced progressive tile generation)
import { BLOCK } from '../world/blocks.js';
import { SEA_LEVEL } from '../world/world.js';
import { getVillageInRegion, getLandmarkInRegion } from '../world/structures.js';

const TILE_BLOCKS = 64;     // Each cached map tile covers 64x64 world blocks
const STEP = 2;             // 1 pixel = 2x2 blocks -> 32x32 px per tile (4x fewer noise evals!)
const TILE_PX = TILE_BLOCKS / STEP; // 32
const MAX_CACHED_TILES = 180;
const FRAME_BUDGET_MS = 4.5; // Max CPU budget per frame for generating missing tiles

const BLOCK_MAP_COLORS = {
  [BLOCK.GRASS]: [92, 160, 62],
  [BLOCK.DIRT]: [134, 96, 67],
  [BLOCK.STONE]: [125, 125, 128],
  [BLOCK.COBBLESTONE]: [110, 110, 114],
  [BLOCK.OAK_PLANKS]: [172, 136, 82],
  [BLOCK.OAK_LOG]: [102, 76, 46],
  [BLOCK.BIRCH_LOG]: [220, 216, 208],
  [BLOCK.OAK_LEAVES]: [52, 114, 42],
  [BLOCK.SAND]: [224, 210, 152],
  [BLOCK.CACTUS]: [44, 118, 42],
  [BLOCK.WATER]: [42, 116, 210],
  [BLOCK.BRICKS]: [166, 76, 60],
  [BLOCK.GLASS]: [180, 224, 238],
  [BLOCK.GLOWSTONE]: [246, 216, 122],
  [BLOCK.SNOW]: [240, 246, 252],
  [BLOCK.TNT]: [216, 52, 42],
  [BLOCK.GOLD_BLOCK]: [246, 206, 54],
  [BLOCK.OBSIDIAN]: [36, 24, 52],
  [BLOCK.BOOKSHELF]: [152, 110, 64],
  [BLOCK.BED]: [204, 42, 46],
  [BLOCK.CRAFTING_TABLE]: [164, 114, 62],
};

export class WorldMap {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.open = false;

    this.elModal = document.getElementById('worldmap-modal');
    this.canvas = document.getElementById('worldmap-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.elCoords = document.getElementById('worldmap-coords');
    this.elBtnClose = document.getElementById('btn-close-worldmap');
    this.elBtnCenter = document.getElementById('btn-wm-center');
    this.elBtnZoomIn = document.getElementById('btn-wm-zoom-in');
    this.elBtnZoomOut = document.getElementById('btn-wm-zoom-out');

    // View state in world coordinates
    this.centerX = 0;
    this.centerZ = 0;
    this.zoom = 1.5; // screen px per world block (range: 0.4 .. 4.0)

    // Tile cache: "tx,tz" -> { canvas, hasLoadedChunks, chunkVersion }
    this.tileCache = new Map();
    this.cachedSeed = null;
    this._rafId = null;
    this._world = null;
    this._player = null;
    this._getBedSpawn = null;

    // Interactive markers hit-testing list (rebuilt on render)
    this._markers = [];
    this._hoveredMarker = null;
    this._cursorWorld = null;

    // Drag / Pan state
    this._dragging = false;
    this._dragMoved = false;
    this._lastX = 0;
    this._lastY = 0;

    this.bindEvents();
  }

  clearCache() {
    this.tileCache.clear();
    this.cachedSeed = null;
  }

  setOpen(open, world = null, player = null, getBedSpawn = null) {
    this.open = !!open;
    this.elModal?.classList.toggle('hidden', !this.open);
    if (this.open && world && player) {
      this._world = world;
      this._player = player;
      this._getBedSpawn = getBedSpawn;
      if (this.cachedSeed !== world.seed) {
        this.tileCache.clear();
        this.cachedSeed = world.seed;
      }
      this.centerX = player.pos[0];
      this.centerZ = player.pos[2];
      this.resizeCanvas();
      this.startLoop();
    } else {
      this.stopLoop();
      this._dragging = false;
      this._hoveredMarker = null;
    }
  }

  resizeCanvas() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, Math.floor(rect.width * dpr));
    const h = Math.max(200, Math.floor(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  startLoop() {
    if (this._rafId !== null) return;
    const tick = () => {
      if (!this.open) {
        this._rafId = null;
        return;
      }
      this.render();
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = this.centerX + (sx - rect.width * 0.5) / this.zoom;
    const wz = this.centerZ + (sy - rect.height * 0.5) / this.zoom;
    return [wx, wz, sx, sy];
  }

  bindEvents() {
    this.elBtnClose?.addEventListener('click', () => {
      this.callbacks.onClose?.();
    });

    this.elBtnCenter?.addEventListener('click', () => {
      if (this._player) {
        this.centerX = this._player.pos[0];
        this.centerZ = this._player.pos[2];
      }
    });

    this.elBtnZoomIn?.addEventListener('click', () => {
      this.zoom = Math.min(4.0, this.zoom * 1.35);
    });

    this.elBtnZoomOut?.addEventListener('click', () => {
      this.zoom = Math.max(0.45, this.zoom / 1.35);
    });

    if (!this.canvas) return;

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.open) return;
      e.preventDefault();
      const [wxBefore, wzBefore, sx, sy] = this.screenToWorld(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      this.zoom = Math.max(0.45, Math.min(4.0, this.zoom * factor));
      const rect = this.canvas.getBoundingClientRect();
      this.centerX = wxBefore - (sx - rect.width * 0.5) / this.zoom;
      this.centerZ = wzBefore - (sy - rect.height * 0.5) / this.zoom;
    }, { passive: false });

    const onDown = (clientX, clientY) => {
      this._dragging = true;
      this._dragMoved = false;
      this._lastX = clientX;
      this._lastY = clientY;
    };

    const onMove = (clientX, clientY) => {
      if (!this.open) return;
      const [wx, wz, sx, sy] = this.screenToWorld(clientX, clientY);
      this._cursorWorld = [Math.floor(wx), Math.floor(wz)];

      // Check marker hover
      let hovered = null;
      for (const m of this._markers) {
        if (Math.hypot(sx - m.sx, sy - m.sy) <= 15) {
          hovered = m;
          break;
        }
      }
      this._hoveredMarker = hovered;
      this.canvas.style.cursor = hovered ? 'pointer' : (this._dragging ? 'grabbing' : 'grab');

      if (this._dragging) {
        const dx = clientX - this._lastX;
        const dy = clientY - this._lastY;
        if (Math.hypot(dx, dy) > 3) this._dragMoved = true;
        this.centerX -= dx / this.zoom;
        this.centerZ -= dy / this.zoom;
        this._lastX = clientX;
        this._lastY = clientY;
      }
      this.updateCoordsBar();
    };

    const onUp = (clientX, clientY) => {
      if (!this._dragging) return;
      const wasClick = !this._dragMoved;
      this._dragging = false;
      if (wasClick) {
        const [, , sx, sy] = this.screenToWorld(clientX, clientY);
        for (const m of this._markers) {
          if (Math.hypot(sx - m.sx, sy - m.sy) <= 16 && m.teleportable) {
            this.callbacks.onTeleportMarker?.(m);
            return;
          }
        }
      }
    };

    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      onDown(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', (e) => {
      if (this.open) onMove(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', (e) => {
      if (this.open) onUp(e.clientX, e.clientY);
    });

    // Touch drag & tap support
    this.canvas.addEventListener('touchstart', (e) => {
      if (!this.open || e.touches.length !== 1) return;
      e.preventDefault();
      onDown(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    this.canvas.addEventListener('touchmove', (e) => {
      if (!this.open || e.touches.length !== 1) return;
      e.preventDefault();
      onMove(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    this.canvas.addEventListener('touchend', (e) => {
      if (!this.open || !e.changedTouches.length) return;
      onUp(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    }, { passive: true });
  }

  updateCoordsBar() {
    if (!this.elCoords) return;
    if (this._hoveredMarker) {
      this.elCoords.textContent = `${this._hoveredMarker.icon} ${this._hoveredMarker.label} (${this._hoveredMarker.wx}, ${this._hoveredMarker.wz}) — 點擊傳送`;
    } else if (this._cursorWorld) {
      this.elCoords.textContent = `游標座標：X ${this._cursorWorld[0]}, Z ${this._cursorWorld[1]} · 縮放 ${(this.zoom * 100).toFixed(0)}%`;
    } else if (this._player) {
      this.elCoords.textContent = `玩家位置：X ${Math.floor(this._player.pos[0])}, Z ${Math.floor(this._player.pos[2])}`;
    }
  }

  /**
   * Generates a single 32x32 px offscreen tile covering 64x64 world blocks.
   * Uses loaded chunk heightmaps directly when available (zero noise cost + shows builds),
   * and lightweight 2D height/biome shading for unexplored distant terrain!
   */
  generateTile(world, tx, tz) {
    const c = document.createElement('canvas');
    c.width = TILE_PX;
    c.height = TILE_PX;
    const tctx = c.getContext('2d');
    const img = tctx.createImageData(TILE_PX, TILE_PX);
    const data = img.data;

    const baseX = tx * TILE_BLOCKS;
    const baseZ = tz * TILE_BLOCKS;
    let usedLoadedChunk = false;

    for (let pz = 0; pz < TILE_PX; pz++) {
      const wz = baseZ + pz * STEP;
      const cz = wz >> 4;
      const lz = wz & 15;
      let prevH = -1;

      for (let px = 0; px < TILE_PX; px++) {
        const wx = baseX + px * STEP;
        const cx = wx >> 4;
        const lx = wx & 15;
        const chunk = world.getChunk(cx, cz);

        let r, g, b, h;
        if (chunk) {
          usedLoadedChunk = true;
          const colIdx = (lz << 4) | lx;
          const topB = chunk.topBlock[colIdx];
          h = chunk.topY[colIdx];
          const col = BLOCK_MAP_COLORS[topB] || [125, 125, 128];
          r = col[0]; g = col[1]; b = col[2];
        } else {
          h = world.getTerrainHeight(wx, wz);
          if (h <= SEA_LEVEL) {
            const depthShade = Math.max(0.58, 1.0 - (SEA_LEVEL - h) * 0.045);
            r = 36 * depthShade;
            g = 112 * depthShade;
            b = 204 * depthShade;
          } else if (h >= 37) {
            r = 238; g = 244; b = 252; // Snow peak
          } else if (h <= SEA_LEVEL + 1) {
            r = 224; g = 210; b = 152; // Beach sand
          } else {
            const temp = world.biomeNoise.fbm2D(wx * 0.007 + 400, wz * 0.007 - 300, 2);
            if (temp > 0.24 && h < 34) {
              r = 222; g = 204; b = 144; // Desert
            } else {
              r = 88; g = 156; b = 60; // Plains / forest
            }
          }
        }

        // Subtle relief slope shading + elevation tint for crisp readable cartography
        const slope = prevH >= 0 ? Math.max(-3, Math.min(3, h - prevH)) : 0;
        prevH = h;
        const elevShade = h <= SEA_LEVEL ? 1.0 : (0.82 + Math.min(0.28, (h - SEA_LEVEL) / 48) + slope * 0.055);
        const idx = (pz * TILE_PX + px) * 4;
        data[idx] = Math.min(255, Math.max(0, r * elevShade));
        data[idx + 1] = Math.min(255, Math.max(0, g * elevShade));
        data[idx + 2] = Math.min(255, Math.max(0, b * elevShade));
        data[idx + 3] = 255;
      }
    }

    tctx.putImageData(img, 0, 0);

    // LRU eviction to keep memory footprint tiny (< 2 MB)
    if (this.tileCache.size >= MAX_CACHED_TILES) {
      const oldestKey = this.tileCache.keys().next().value;
      this.tileCache.delete(oldestKey);
    }

    const entry = {
      canvas: c,
      usedLoadedChunk,
      chunkVersion: world.chunkVersion,
    };
    this.tileCache.set(`${tx},${tz}`, entry);
    return entry;
  }

  render() {
    if (!this.ctx || !this._world || !this._player) return;
    this.resizeCanvas();
    const ctx = this.ctx;
    const world = this._world;
    const player = this._player;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.width / dpr;
    const cssH = this.canvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, cssW, cssH);

    // Compute visible world bounds
    const halfW = (cssW * 0.5) / this.zoom;
    const halfH = (cssH * 0.5) / this.zoom;
    const minWX = this.centerX - halfW;
    const maxWX = this.centerX + halfW;
    const minWZ = this.centerZ - halfH;
    const maxWZ = this.centerZ + halfH;

    const minTX = Math.floor(minWX / TILE_BLOCKS);
    const maxTX = Math.floor(maxWX / TILE_BLOCKS);
    const minTZ = Math.floor(minWZ / TILE_BLOCKS);
    const maxTZ = Math.floor(maxWZ / TILE_BLOCKS);

    const tileScreenSize = TILE_BLOCKS * this.zoom;
    const startTime = performance.now();
    ctx.imageSmoothingEnabled = false;

    for (let tz = minTZ; tz <= maxTZ; tz++) {
      for (let tx = minTX; tx <= maxTX; tx++) {
        const key = `${tx},${tz}`;
        let entry = this.tileCache.get(key);

        // Refresh only tiles overlapping currently loaded chunks when chunks changed
        const needsRefresh = !entry || (entry.usedLoadedChunk && entry.chunkVersion !== world.chunkVersion);
        if (needsRefresh && (performance.now() - startTime) < FRAME_BUDGET_MS) {
          entry = this.generateTile(world, tx, tz);
        }

        const sx = (tx * TILE_BLOCKS - this.centerX) * this.zoom + cssW * 0.5;
        const sy = (tz * TILE_BLOCKS - this.centerZ) * this.zoom + cssH * 0.5;

        if (entry) {
          ctx.drawImage(entry.canvas, sx, sy, tileScreenSize + 0.6, tileScreenSize + 0.6);
        } else {
          // Subtle placeholder grid while progressive tile streams in next frame
          ctx.fillStyle = '#162033';
          ctx.fillRect(sx, sy, tileScreenSize, tileScreenSize);
          ctx.strokeStyle = 'rgba(148,163,184,0.12)';
          ctx.strokeRect(sx, sy, tileScreenSize, tileScreenSize);
        }
      }
    }

    // Collect & draw Villages + Explorable Landmarks + Bed Spawn within visible bounds
    this._markers.length = 0;

    const drawMarker = (wx, wz, icon, label, bgColor, borderColor, teleportable = true, extra = null) => {
      const sx = (wx - this.centerX) * this.zoom + cssW * 0.5;
      const sy = (wz - this.centerZ) * this.zoom + cssH * 0.5;
      if (sx < -24 || sx > cssW + 24 || sy < -24 || sy > cssH + 24) return;
      const m = { wx, wz, sx, sy, icon, label, teleportable, extra };
      this._markers.push(m);

      const isHov = this._hoveredMarker && this._hoveredMarker.wx === wx && this._hoveredMarker.wz === wz;
      const rad = isHov ? 13 : 10.5;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fillStyle = bgColor;
      ctx.fill();
      ctx.lineWidth = isHov ? 2.5 : 1.6;
      ctx.strokeStyle = borderColor;
      ctx.stroke();

      ctx.font = isHov ? '13px sans-serif' : '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icon, sx, sy + 0.5);

      if (this.zoom >= 0.85 || isHov) {
        ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "PingFang TC", sans-serif';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(10, 14, 24, 0.78)';
        ctx.fillRect(sx - tw * 0.5 - 4, sy + rad + 2, tw + 8, 14);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(label, sx, sy + rad + 9);
      }
    };

    // 1. Villages in visible 128x128 regions
    const minVRx = Math.floor(minWX / 128) - 1;
    const maxVRx = Math.floor(maxWX / 128) + 1;
    const minVRz = Math.floor(minWZ / 128) - 1;
    const maxVRz = Math.floor(maxWZ / 128) + 1;
    for (let rz = minVRz; rz <= maxVRz; rz++) {
      for (let rx = minVRx; rx <= maxVRx; rx++) {
        const v = getVillageInRegion(world, rx, rz, SEA_LEVEL);
        if (v) {
          drawMarker(v.x, v.z, '🏘️', '村莊', 'rgba(16, 185, 129, 0.9)', '#ecfdf5', true, { kind: 'village', village: v });
        }
      }
    }

    // 2. Wild Explorable Landmarks in visible 96x96 regions
    const minLRx = Math.floor(minWX / 96) - 1;
    const maxLRx = Math.floor(maxWX / 96) + 1;
    const minLRz = Math.floor(minWZ / 96) - 1;
    const maxLRz = Math.floor(maxWZ / 96) + 1;
    for (let rz = minLRz; rz <= maxLRz; rz++) {
      for (let rx = minLRx; rx <= maxLRx; rx++) {
        const lm = getLandmarkInRegion(world, rx, rz, SEA_LEVEL);
        if (lm) {
          drawMarker(lm.x, lm.z, lm.icon, lm.name, 'rgba(217, 119, 6, 0.9)', '#fef3c7', true, { kind: 'landmark', landmark: lm });
        }
      }
    }

    // 3. Bed Respawn point (if set)
    const bed = this._getBedSpawn?.();
    if (bed) {
      drawMarker(Math.floor(bed[0]), Math.floor(bed[2]), '🛏️', '重生床點', 'rgba(220, 38, 38, 0.9)', '#fee2e2', true, { kind: 'bed', pos: bed });
    }

    // 4. Player position & facing direction arrow
    const psx = (player.pos[0] - this.centerX) * this.zoom + cssW * 0.5;
    const psy = (player.pos[2] - this.centerZ) * this.zoom + cssH * 0.5;
    ctx.save();
    ctx.translate(psx, psy);
    ctx.rotate(-player.yaw);
    ctx.fillStyle = '#34d399';
    ctx.strokeStyle = '#062118';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 7);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-6.5, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Compass N indicator at top center
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(cssW * 0.5 - 12, 8, 24, 18);
    ctx.fillStyle = '#f87171';
    ctx.font = '800 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cssW * 0.5, 17);

    ctx.restore();
    this.updateCoordsBar();
  }
}
