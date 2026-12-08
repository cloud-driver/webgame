// Voxel world manager, procedural terrain + tree generator, and localStorage persistence
import { Noise, hash2D } from '../math/noise.js';
import { BLOCK, isBlockSolid, hasBlockGravity } from './blocks.js';
import {
  stampStructuresInChunk,
  getVillageInRegion,
  isInsideAnyVillage,
  getNearbyLandmarks,
  VILLAGE_GRID,
} from './structures.js';

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 64;
export const SEA_LEVEL = 18;

const STORAGE_PREFIX = 'webgpu_craft_edits_v2_';

export function randomSeed() {
  return Math.floor(100000 + Math.random() * 900000);
}

export function parseSeedInput(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return randomSeed();
  if (/^-?\d+$/.test(trimmed)) {
    return (Math.abs(parseInt(trimmed, 10)) % 2147483647) || 1;
  }
  // FNV-1a hash for arbitrary text seeds
  let h = 2166136261;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2147483647 || 1;
}

export class Chunk {
  constructor(cx, cz) {
    this.cx = cx;
    this.cz = cz;
    this.key = World.chunkKey(cx, cz);
    this.blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    this.waterLevel = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE); // 0=none, 1..7=flowing, 8=source
    this.power = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);      // 0..15 redstone signal strength
    this.topBlock = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    this.topY = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    this.maxY = 0;
    this.dirty = true;
    this.gpuOpaque = null;
    this.gpuWater = null;
    this.gpuTransparent = null;
  }

  getLocal(lx, y, lz) {
    if (y < 0 || y >= CHUNK_HEIGHT) return BLOCK.AIR;
    return this.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
  }

  setLocal(lx, y, lz, id, waterLvl = -1) {
    if (y < 0 || y >= CHUNK_HEIGHT) return;
    const idx = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
    this.blocks[idx] = id;
    this.power[idx] = 0;
    if (id === BLOCK.WATER) {
      this.waterLevel[idx] = waterLvl >= 0 ? waterLvl : 8;
    } else {
      this.waterLevel[idx] = 0;
    }
    if (id !== BLOCK.AIR && y > this.maxY) {
      this.maxY = y;
    }
  }

  rebuildColumnSurface(lx, lz) {
    const colIdx = lz * CHUNK_SIZE + lx;
    const blocks = this.blocks;
    for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
      const b = blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
      if (b !== BLOCK.AIR && b !== BLOCK.TALL_GRASS && b !== BLOCK.FLOWER_RED && b !== BLOCK.FLOWER_YELLOW && b !== BLOCK.TORCH) {
        this.topBlock[colIdx] = b;
        this.topY[colIdx] = y;
        return;
      }
    }
    this.topBlock[colIdx] = BLOCK.AIR;
    this.topY[colIdx] = 0;
  }

  rebuildHeightmap() {
    let maxY = 0;
    const blocks = this.blocks;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const colIdx = lz * CHUNK_SIZE + lx;
        let foundTop = false;
        for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
          const b = blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
          if (b !== BLOCK.AIR) {
            if (y > maxY) maxY = y;
            if (!foundTop && b !== BLOCK.TALL_GRASS && b !== BLOCK.FLOWER_RED && b !== BLOCK.FLOWER_YELLOW && b !== BLOCK.TORCH) {
              this.topBlock[colIdx] = b;
              this.topY[colIdx] = y;
              foundTop = true;
              break;
            }
          }
        }
        if (!foundTop) {
          this.topBlock[colIdx] = BLOCK.AIR;
          this.topY[colIdx] = 0;
        }
      }
    }
    this.maxY = maxY;
  }
}

export class World {
  constructor(seed = randomSeed(), storage = null) {
    this.seed = seed;
    this.storage = storage;
    this.storageKey = STORAGE_PREFIX + seed;
    this.noise = new Noise(seed);
    this.biomeNoise = new Noise(seed + 7919);
    this.chunks = new Map();       // int32 key -> Chunk
    this.chunkList = [];           // reusable flat array of active chunks
    this.chunkVersion = 0;         // incremented on chunk load/unload/edit for minimap cache
    this.edits = new Map();        // "x,y,z" -> blockId
    this.editsByChunk = new Map(); // int32 chunkKey -> Map<"x,y,z", { wx, wy, wz, id }>
    this._villageCache = new Map();
    this._landmarkCache = new Map();
    this._caveCache = new Map();
    this.lightBlocks = new Map();  // "x,y,z" -> { x, y, z, id } for O(lights) dynamic lighting & torch embers
    this.waterQueue = new Map();   // "x,y,z" -> [x, y, z] cellular automata queue for flowing water
    this.gravityQueue = new Map(); // "x,y,z" -> [x, y, z] falling sand physics trigger queue
    this.redstoneSeeds = new Map(); // "x,y,z" -> [x, y, z] local redstone recalculation seeds
    this.activePlates = new Map();  // "x,y,z" -> { x, y, z, holdTimer }
    this.waterTimer = 0;
    this._saveTimer = null;
    this._editsDirty = false;
    this._lastStreamPcx = 1e9;
    this._lastStreamPcz = 1e9;
    this._lastStreamRd = -1;
    this._streamComplete = false;
    this._emptyUnloaded = [];
    this.loadEdits();
  }

  _recordEdit(wx, wy, wz, id, key = `${wx},${wy},${wz}`) {
    this.edits.set(key, id);
    const ck = World.chunkKey(wx >> 4, wz >> 4);
    let bucket = this.editsByChunk.get(ck);
    if (!bucket) {
      bucket = new Map();
      this.editsByChunk.set(ck, bucket);
    }
    bucket.set(key, { wx, wy, wz, id });
    this._editsDirty = true;
  }

  static isLightSourceBlock(id) {
    return (
      id === BLOCK.TORCH ||
      id === BLOCK.GLOWSTONE ||
      id === BLOCK.FURNACE_LIT ||
      id === BLOCK.REDSTONE_TORCH ||
      id === BLOCK.REDSTONE_LAMP_ON
    );
  }

  // Zero-allocation integer chunk key (supports ±32767 chunks = ±524,272 blocks)
  static chunkKey(cx, cz) {
    return ((cx & 0xFFFF) << 16) | (cz & 0xFFFF);
  }

  loadEdits() {
    this.edits.clear();
    this.editsByChunk.clear();
    this.lightBlocks.clear();
    this._editsDirty = false;
    if (this.storage && !this.storage.isAllowed()) return;
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const obj = JSON.parse(raw);
      for (const [k, v] of Object.entries(obj)) {
        const id = v | 0;
        const [sx, sy, sz] = k.split(',');
        const wx = Number(sx), wy = Number(sy), wz = Number(sz);
        if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) continue;
        this._recordEdit(wx, wy, wz, id, k);
        if (World.isLightSourceBlock(id)) {
          this.lightBlocks.set(k, { x: wx, y: wy, z: wz, id });
        }
      }
      this._editsDirty = false;
    } catch {
      // Ignore storage errors
    }
  }

  scheduleSaveEdits() {
    if (this.storage && !this.storage.isAllowed()) return;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.saveEdits();
    }, 300);
  }

  saveEdits(force = false) {
    if (this.storage && !this.storage.isAllowed()) return false;
    if (!force && !this._editsDirty) return true;
    try {
      const obj = Object.fromEntries(this.edits);
      localStorage.setItem(this.storageKey, JSON.stringify(obj));
      this._editsDirty = false;
      return true;
    } catch {
      return false;
    }
  }

  resetEdits() {
    this.edits.clear();
    this.editsByChunk.clear();
    this.lightBlocks.clear();
    this.waterQueue.clear();
    this.gravityQueue.clear();
    this.redstoneSeeds.clear();
    this.activePlates.clear();
    this._editsDirty = false;
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore
    }
    for (const ch of this.chunks.values()) {
      this.generateChunkTerrain(ch);
      ch.dirty = true;
    }
    this.chunkVersion++;
  }

  reseed(newSeed) {
    this.seed = newSeed;
    this.storageKey = STORAGE_PREFIX + newSeed;
    this.noise = new Noise(newSeed);
    this.biomeNoise = new Noise(newSeed + 7919);
    this._villageCache.clear();
    this._landmarkCache.clear();
    this._caveCache.clear();
    this.loadEdits();
    const oldChunks = [...this.chunks.values()];
    this.chunks.clear();
    this.chunkList.length = 0;
    this.waterQueue.clear();
    this.gravityQueue.clear();
    this.redstoneSeeds.clear();
    this.activePlates.clear();
    this._streamComplete = false;
    this.chunkVersion++;
    return oldChunks;
  }

  getTerrainHeight(wx, wz) {
    const continental = this.noise.fbm2D(wx * 0.008, wz * 0.008, 3, 2.0, 0.5);
    const hills = this.noise.fbm2D(wx * 0.025 + 100, wz * 0.025 - 50, 4, 2.1, 0.48);
    const mountainMask = Math.max(0, this.biomeNoise.fbm2D(wx * 0.012, wz * 0.012, 2) + 0.15);
    const base = 20 + continental * 12 + hills * (8 + mountainMask * 18);
    return Math.max(4, Math.min(CHUNK_HEIGHT - 10, Math.floor(base)));
  }

  hasTreeAt(wx, wz) {
    // Use a jittered 5x5 grid so trees never collide directly
    const gx = Math.floor(wx / 5);
    const gz = Math.floor(wz / 5);
    const r = hash2D(gx, gz, this.seed + 31);
    if (r > 0.42) return null; // ~42% of 5x5 cells have a tree
    const tx = gx * 5 + 1 + Math.floor(hash2D(gx, gz, this.seed + 53) * 3);
    const tz = gz * 5 + 1 + Math.floor(hash2D(gx, gz, this.seed + 97) * 3);
    if (tx !== wx || tz !== wz) return null;

    const h = this.getTerrainHeight(tx, tz);
    if (h <= SEA_LEVEL + 2 || h >= 35) return null;
    const temp = this.biomeNoise.fbm2D(tx * 0.007 + 400, tz * 0.007 - 300, 2);
    if (temp > 0.24) return null; // Desert biome has cacti instead of trees
    if (isInsideAnyVillage(this, tx, tz, SEA_LEVEL, 38)) return null; // Wide tree-free clearing around expanded villages!
    // Avoid spawning trees right over open-air cave entrances
    const crx = Math.floor(tx / 64), crz = Math.floor(tz / 64);
    const nearCave = this.getCaveEntranceInRegion(crx, crz);
    if (nearCave && (tx - nearCave.x) ** 2 + (tz - nearCave.z) ** 2 < 49) return null;

    const isBirch = hash2D(tx, tz, this.seed + 131) < 0.28;
    const trunkHeight = 4 + Math.floor(hash2D(tx, tz, this.seed + 173) * 3);
    return { x: tx, y: h + 1, z: tz, trunkHeight, isBirch };
  }

  generateChunkTerrain(chunk) {
    const baseX = chunk.cx * CHUNK_SIZE;
    const baseZ = chunk.cz * CHUNK_SIZE;
    chunk.blocks.fill(BLOCK.AIR);

    // 1. Base terrain, biomes (desert/plains/snow), underground 3D caves, ores & water
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = baseZ + lz;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = baseX + lx;
        const h = this.getTerrainHeight(wx, wz);
        const temp = this.biomeNoise.fbm2D(wx * 0.007 + 400, wz * 0.007 - 300, 2);
        const isDesert = temp > 0.24 && h > SEA_LEVEL && h < 34;

        for (let y = 0; y <= Math.max(h, SEA_LEVEL); y++) {
          let b = BLOCK.AIR;
          if (y === 0) {
            b = BLOCK.BEDROCK;
          } else if (y <= h) {
            // Carve natural 3D underground caverns (avoiding water)
            if (y >= 3 && y <= h - 3 && (h > SEA_LEVEL + 2 || y < SEA_LEVEL - 3)) {
              const cave = this.noise.noise3D(wx * 0.062, y * 0.09, wz * 0.062);
              if (cave > 0.35) {
                continue;
              }
            }

            if (y === h) {
              if (h >= 37) b = BLOCK.SNOW;
              else if (isDesert || h <= SEA_LEVEL + 1) b = BLOCK.SAND;
              else b = BLOCK.GRASS;
            } else if (y >= h - 3) {
              if (isDesert || h <= SEA_LEVEL + 1) b = BLOCK.SAND;
              else if (h >= 38) b = BLOCK.STONE;
              else b = BLOCK.DIRT;
            } else {
              // Stone + ore veins (Coal, Iron, Redstone, Diamond)
              b = BLOCK.STONE;
              const oreVal = this.noise.noise3D(wx * 0.14, y * 0.14, wz * 0.14);
              if (y < 12 && oreVal > 0.56) {
                b = BLOCK.DIAMOND_ORE;
              } else if (y < 14 && oreVal < -0.54) {
                b = BLOCK.REDSTONE_ORE;
              } else if (y < 22 && oreVal > 0.40 && oreVal <= 0.48) {
                b = BLOCK.IRON_ORE;
              } else if (y < 28 && oreVal < -0.50) {
                b = BLOCK.COAL_ORE;
              }
            }
          } else if (y <= SEA_LEVEL) {
            b = BLOCK.WATER;
          }
          if (b !== BLOCK.AIR) {
            chunk.setLocal(lx, y, lz, b);
          }
        }

        // Surface flora: tall grass, flowers on grass; cactus on desert sand
        if (h > SEA_LEVEL + 1 && h < 36 && h + 1 < CHUNK_HEIGHT) {
          const topB = chunk.getLocal(lx, h, lz);
          const fRoll = hash2D(wx, wz, this.seed + 557);
          if (topB === BLOCK.GRASS) {
            if (fRoll < 0.09) {
              chunk.setLocal(lx, h + 1, lz, BLOCK.TALL_GRASS);
            } else if (fRoll < 0.108) {
              chunk.setLocal(lx, h + 1, lz, BLOCK.FLOWER_RED);
            } else if (fRoll < 0.126) {
              chunk.setLocal(lx, h + 1, lz, BLOCK.FLOWER_YELLOW);
            }
          } else if (topB === BLOCK.SAND && isDesert && fRoll < 0.012 && !isInsideAnyVillage(this, wx, wz, SEA_LEVEL, 38)) {
            const cHeight = 2 + Math.floor(hash2D(wx, wz, this.seed + 881) * 2);
            for (let cy = 1; cy <= cHeight && h + cy < CHUNK_HEIGHT; cy++) {
              chunk.setLocal(lx, h + cy, lz, BLOCK.CACTUS);
            }
          }
        }
      }
    }

    // 2. Seamless trees (check ±2 blocks outside chunk bounds so canopies cross chunk edges cleanly)
    for (let tz = baseZ - 2; tz < baseZ + CHUNK_SIZE + 2; tz++) {
      for (let tx = baseX - 2; tx < baseX + CHUNK_SIZE + 2; tx++) {
        const tree = this.hasTreeAt(tx, tz);
        if (!tree) continue;

        const logBlock = tree.isBirch ? BLOCK.BIRCH_LOG : BLOCK.OAK_LOG;
        const topY = tree.y + tree.trunkHeight;

        // Canopy (leaves)
        for (let dy = tree.trunkHeight - 2; dy <= tree.trunkHeight + 1; dy++) {
          const wy = tree.y + dy;
          if (wy >= CHUNK_HEIGHT) continue;
          const radius = dy >= tree.trunkHeight ? 1 : 2;
          for (let dz = -radius; dz <= radius; dz++) {
            const wz = tree.z + dz;
            const lz = wz - baseZ;
            if (lz < 0 || lz >= CHUNK_SIZE) continue;
            for (let dx = -radius; dx <= radius; dx++) {
              const wx = tree.x + dx;
              const lx = wx - baseX;
              if (lx < 0 || lx >= CHUNK_SIZE) continue;
              // Round off corners for nicer Minecraft canopy silhouette
              if (Math.abs(dx) === radius && Math.abs(dz) === radius &&
                  (dy === tree.trunkHeight + 1 || hash2D(wx + wy, wz, this.seed) < 0.5)) {
                continue;
              }
              if (chunk.getLocal(lx, wy, lz) === BLOCK.AIR) {
                chunk.setLocal(lx, wy, lz, BLOCK.OAK_LEAVES);
              }
            }
          }
        }

        // Trunk
        const tlx = tree.x - baseX;
        const tlz = tree.z - baseZ;
        if (tlx >= 0 && tlx < CHUNK_SIZE && tlz >= 0 && tlz < CHUNK_SIZE) {
          for (let y = tree.y; y < topY && y < CHUNK_HEIGHT; y++) {
            chunk.setLocal(tlx, y, tlz, logBlock);
          }
        }
      }
    }

    // 2.5. Carve open-air surface cave entrances leading down into underground ore caverns
    this.carveCaveEntrancesInChunk(chunk);

    // 3. Stamp procedural villages & watchtowers seamlessly across chunks
    stampStructuresInChunk(this, chunk, SEA_LEVEL);

    // 4. Apply saved player edits belonging to this chunk in O(chunkEdits), zero string splits!
    const chunkEdits = this.editsByChunk.get(chunk.key);
    if (chunkEdits) {
      for (const [editKey, e] of chunkEdits) {
        const lx = e.wx - baseX;
        const lz = e.wz - baseZ;
        chunk.setLocal(lx, e.wy, lz, e.id);
        // Sync lightBlocks when saved edits remove or add emissive light blocks
        if (World.isLightSourceBlock(e.id)) {
          this.lightBlocks.set(editKey, { x: e.wx, y: e.wy, z: e.wz, id: e.id });
        } else {
          this.lightBlocks.delete(editKey);
        }
        // Re-wake saved water sources or channels so waterfalls resume flowing after reload!
        if (e.id === BLOCK.WATER || e.id === BLOCK.AIR) {
          this.scheduleWaterAround(e.wx, e.wy, e.wz);
        }
        if (World.isRedstoneComponent(e.id)) {
          this.scheduleRedstoneAt(e.wx, e.wy, e.wz);
        }
      }
    }

    chunk.rebuildHeightmap();
  }

  getChunk(cx, cz) {
    return this.chunks.get(World.chunkKey(cx, cz));
  }

  getOrCreateChunk(cx, cz) {
    const key = World.chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = new Chunk(cx, cz);
      this.generateChunkTerrain(chunk);
      this.chunks.set(key, chunk);
      this.chunkList.push(chunk);
      this.chunkVersion++;
      // Mark neighbors dirty so border faces re-cull properly
      this.markChunkDirty(cx + 1, cz);
      this.markChunkDirty(cx - 1, cz);
      this.markChunkDirty(cx, cz + 1);
      this.markChunkDirty(cx, cz - 1);
    }
    return chunk;
  }

  markChunkDirty(cx, cz) {
    const ch = this.chunks.get(World.chunkKey(cx, cz));
    if (ch) ch.dirty = true;
  }

  getBlock(wx, wy, wz) {
    if (wy < 0 || wy >= CHUNK_HEIGHT) return BLOCK.AIR;
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    const cx = x >> 4;
    const cz = z >> 4;
    const chunk = this.chunks.get(((cx & 0xFFFF) << 16) | (cz & 0xFFFF));
    if (!chunk) return BLOCK.AIR;
    const lx = x & 15;
    const lz = z & 15;
    return chunk.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
  }

  getWaterLevel(wx, wy, wz) {
    if (wy < 0 || wy >= CHUNK_HEIGHT) return 0;
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    const cx = x >> 4;
    const cz = z >> 4;
    const chunk = this.chunks.get(((cx & 0xFFFF) << 16) | (cz & 0xFFFF));
    if (!chunk) return 0;
    const idx = (y * CHUNK_SIZE + (z & 15)) * CHUNK_SIZE + (x & 15);
    if (chunk.blocks[idx] !== BLOCK.WATER) return 0;
    return chunk.waterLevel[idx] || 8;
  }

  isWaterReplaceable(id) {
    return (
      id === BLOCK.AIR ||
      id === BLOCK.WATER ||
      id === BLOCK.TALL_GRASS ||
      id === BLOCK.FLOWER_RED ||
      id === BLOCK.FLOWER_YELLOW ||
      id === BLOCK.TORCH ||
      id === BLOCK.REDSTONE_WIRE ||
      id === BLOCK.REDSTONE_TORCH ||
      id === BLOCK.REDSTONE_TORCH_OFF
    );
  }

  static isRedstoneComponent(id) {
    return (
      id === BLOCK.REDSTONE_WIRE ||
      id === BLOCK.REDSTONE_TORCH ||
      id === BLOCK.REDSTONE_TORCH_OFF ||
      id === BLOCK.LEVER_OFF ||
      id === BLOCK.LEVER_ON ||
      id === BLOCK.REDSTONE_LAMP_OFF ||
      id === BLOCK.REDSTONE_LAMP_ON ||
      id === BLOCK.PRESSURE_PLATE ||
      id === BLOCK.WOOD_DOOR_CLOSED ||
      id === BLOCK.WOOD_DOOR_OPEN ||
      id === BLOCK.WOOD_DOOR_TOP_CLOSED ||
      id === BLOCK.WOOD_DOOR_TOP_OPEN ||
      id === BLOCK.TNT
    );
  }

  getRedstonePower(wx, wy, wz) {
    if (wy < 0 || wy >= CHUNK_HEIGHT) return 0;
    const x = Math.floor(wx), y = Math.floor(wy), z = Math.floor(wz);
    const chunk = this.chunks.get(((x >> 4) & 0xFFFF) << 16 | ((z >> 4) & 0xFFFF));
    if (!chunk) return 0;
    return chunk.power[(y * CHUNK_SIZE + (z & 15)) * CHUNK_SIZE + (x & 15)];
  }

  setRedstonePower(x, y, z, val) {
    if (y < 0 || y >= CHUNK_HEIGHT) return false;
    const cx = x >> 4, cz = z >> 4;
    const chunk = this.chunks.get(((cx & 0xFFFF) << 16) | (cz & 0xFFFF));
    if (!chunk) return false;
    const lx = x & 15, lz = z & 15;
    const idx = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
    if (chunk.power[idx] === val) return false;
    chunk.power[idx] = val;
    chunk.dirty = true;
    if (lx === 0) this.markChunkDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markChunkDirty(cx + 1, cz);
    if (lz === 0) this.markChunkDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markChunkDirty(cx, cz + 1);
    return true;
  }

  scheduleGravityColumn(x, y, z) {
    for (let cy = Math.max(1, y); cy < CHUNK_HEIGHT; cy++) {
      const b = this.getBlock(x, cy, z);
      if (!hasBlockGravity(b)) {
        if (cy > y) break;
        continue;
      }
      const below = this.getBlock(x, cy - 1, z);
      if (!isBlockSolid(below) && below !== BLOCK.BED && below !== BLOCK.WOOD_DOOR_CLOSED) {
        this.gravityQueue.set(`${x},${cy},${z}`, [x, cy, z]);
      }
    }
  }

  popReadyFallingBlocks(maxPerTick = 8) {
    if (this.gravityQueue.size === 0) return null;
    const out = [];
    for (const [k, pos] of this.gravityQueue) {
      this.gravityQueue.delete(k);
      const [x, y, z] = pos;
      const b = this.getBlock(x, y, z);
      if (!hasBlockGravity(b)) continue;
      const below = this.getBlock(x, y - 1, z);
      if (!isBlockSolid(below) && below !== BLOCK.BED && below !== BLOCK.WOOD_DOOR_CLOSED) {
        this.setBlock(x, y, z, BLOCK.AIR, true);
        out.push({ x, y, z, blockId: b });
        // Chain-wake the sand block directly above!
        if (y + 1 < CHUNK_HEIGHT && hasBlockGravity(this.getBlock(x, y + 1, z))) {
          this.gravityQueue.set(`${x},${y + 1},${z}`, [x, y + 1, z]);
        }
        if (out.length >= maxPerTick) break;
      }
    }
    return out.length > 0 ? out : null;
  }

  scheduleRedstoneAt(x, y, z) {
    this.redstoneSeeds.set(`${x},${y},${z}`, [x, y, z]);
  }

  setPressurePlateState(x, y, z, pressed) {
    const key = `${x},${y},${z}`;
    const existing = this.activePlates.get(key);
    if (pressed) {
      if (!existing) {
        this.activePlates.set(key, { x, y, z, holdTimer: 0.35 });
        this.setRedstonePower(x, y, z, 15);
        this.scheduleRedstoneAt(x, y, z);
        return true; // Just pressed!
      }
      existing.holdTimer = 0.35;
    }
    return false;
  }

  updatePressurePlates(dt, player, mobs) {
    let anyChanged = false;
    // Check player & mobs standing on pressure plates
    const checkFoot = (fx, fy, fz) => {
      const bx = Math.floor(fx), by = Math.floor(fy + 0.05), bz = Math.floor(fz);
      if (this.getBlock(bx, by, bz) === BLOCK.PRESSURE_PLATE) {
        if (this.setPressurePlateState(bx, by, bz, true)) anyChanged = true;
      }
    };
    if (player && !player.dead && !player.flying) {
      checkFoot(player.pos[0], player.pos[1], player.pos[2]);
    }
    if (mobs) {
      for (let i = 0; i < mobs.length; i++) {
        checkFoot(mobs[i].x, mobs[i].y, mobs[i].z);
      }
    }

    // Release plates after hold timer expires
    for (const [k, p] of this.activePlates) {
      if (this.getBlock(p.x, p.y, p.z) !== BLOCK.PRESSURE_PLATE) {
        this.activePlates.delete(k);
        continue;
      }
      p.holdTimer -= dt;
      if (p.holdTimer <= 0) {
        this.activePlates.delete(k);
        this.setRedstonePower(p.x, p.y, p.z, 0);
        this.scheduleRedstoneAt(p.x, p.y, p.z);
        anyChanged = true;
      }
    }
    return anyChanged;
  }

  /**
   * Local O(network) Redstone Circuit Engine (signal strength 0..15):
   * - Supports Redstone Dust Wire (15-block decay + 1-block step-up/down), Lever, Pressure Plate,
   *   Redstone Torch (with NOT-gate inverter logic!), Redstone Lamp, Oak Door, and TNT ignition!
   * Returns { triggeredTNTs: [x,y,z][], doorToggled: boolean }
   */
  updateRedstoneCircuit() {
    if (this.redstoneSeeds.size === 0) return null;
    const seeds = [...this.redstoneSeeds.values()];
    this.redstoneSeeds.clear();

    // 1. Collect local bounding network around dirty seeds (bounded to ±18 blocks)
    const dirs6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const wires = new Map();
    const torches = new Map();
    const lamps = new Map();
    const doors = new Map();
    const tnts = new Map();
    const visited = new Set();
    const bfsQueue = [];

    for (const [sx, sy, sz] of seeds) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const x = sx + dx, y = sy + dy, z = sz + dz;
            if (y < 1 || y >= CHUNK_HEIGHT - 1) continue;
            const k = `${x},${y},${z}`;
            if (visited.has(k)) continue;
            const b = this.getBlock(x, y, z);
            if (World.isRedstoneComponent(b)) {
              visited.add(k);
              bfsQueue.push([x, y, z, 0]);
            }
          }
        }
      }
    }

    let qHead = 0;
    while (qHead < bfsQueue.length) {
      const [x, y, z, depth] = bfsQueue[qHead++];
      const b = this.getBlock(x, y, z);
      const k = `${x},${y},${z}`;
      if (b === BLOCK.REDSTONE_WIRE) wires.set(k, [x, y, z]);
      else if (b === BLOCK.REDSTONE_TORCH || b === BLOCK.REDSTONE_TORCH_OFF) torches.set(k, [x, y, z]);
      else if (b === BLOCK.REDSTONE_LAMP_OFF || b === BLOCK.REDSTONE_LAMP_ON) lamps.set(k, [x, y, z]);
      else if (b === BLOCK.WOOD_DOOR_CLOSED || b === BLOCK.WOOD_DOOR_OPEN || b === BLOCK.WOOD_DOOR_TOP_CLOSED || b === BLOCK.WOOD_DOOR_TOP_OPEN) {
        // Normalize 2-tall door tracking to its bottom block so both halves always toggle together!
        const isTop = b === BLOCK.WOOD_DOOR_TOP_CLOSED || b === BLOCK.WOOD_DOOR_TOP_OPEN;
        const baseY = isTop ? (y - 1) : y;
        doors.set(`${x},${baseY},${z}`, [x, baseY, z]);
      }
      else if (b === BLOCK.TNT) tnts.set(k, [x, y, z]);

      if (depth >= 18) continue;
      // Traverse 6 neighbors + diagonal wire step-up/down + through 1 solid block
      for (let d = 0; d < 6; d++) {
        const nx = x + dirs6[d][0], ny = y + dirs6[d][1], nz = z + dirs6[d][2];
        if (ny < 1 || ny >= CHUNK_HEIGHT - 1) continue;
        const nk = `${nx},${ny},${nz}`;
        if (!visited.has(nk)) {
          const nb = this.getBlock(nx, ny, nz);
          if (World.isRedstoneComponent(nb)) {
            visited.add(nk);
            bfsQueue.push([nx, ny, nz, depth + 1]);
          } else if (isBlockSolid(nb)) {
            // Check actuators or torches attached to this solid block
            for (let d2 = 0; d2 < 6; d2++) {
              const bx = nx + dirs6[d2][0], by = ny + dirs6[d2][1], bz = nz + dirs6[d2][2];
              const bk = `${bx},${by},${bz}`;
              if (!visited.has(bk) && World.isRedstoneComponent(this.getBlock(bx, by, bz))) {
                visited.add(bk);
                bfsQueue.push([bx, by, bz, depth + 1]);
              }
            }
          }
        }
      }
      if (b === BLOCK.REDSTONE_WIRE) {
        for (let d = 0; d < 4; d++) {
          for (const dy of [-1, 1]) {
            const nx = x + dirs4[d][0], ny = y + dy, nz = z + dirs4[d][1];
            const nk = `${nx},${ny},${nz}`;
            if (!visited.has(nk) && this.getBlock(nx, ny, nz) === BLOCK.REDSTONE_WIRE) {
              visited.add(nk);
              bfsQueue.push([nx, ny, nz, depth + 1]);
            }
          }
        }
      }
    }

    const isDirectSource = (b, x, y, z) => {
      if (b === BLOCK.LEVER_ON || b === BLOCK.REDSTONE_TORCH) return true;
      if (b === BLOCK.PRESSURE_PLATE && this.activePlates.has(`${x},${y},${z}`)) return true;
      return false;
    };

    // Helper: compute wire power via 2-pass relaxation (handles torch inversion cleanly)
    const solveWires = () => {
      const powerMap = new Map();
      const pq = [];
      for (const [wk, [x, y, z]] of wires) {
        let p = 0;
        for (let d = 0; d < 6; d++) {
          const nx = x + dirs6[d][0], ny = y + dirs6[d][1], nz = z + dirs6[d][2];
          const nb = this.getBlock(nx, ny, nz);
          if (isDirectSource(nb, nx, ny, nz)) {
            p = 15; break;
          }
          // Solid block strongly powered by lever/plate/torch on top or side
          if (isBlockSolid(nb)) {
            for (let d2 = 0; d2 < 6; d2++) {
              const sx = nx + dirs6[d2][0], sy = ny + dirs6[d2][1], sz = nz + dirs6[d2][2];
              if (sx === x && sy === y && sz === z) continue;
              const sb = this.getBlock(sx, sy, sz);
              if (sb === BLOCK.LEVER_ON || (sb === BLOCK.PRESSURE_PLATE && this.activePlates.has(`${sx},${sy},${sz}`))) {
                p = 15; break;
              }
            }
            if (p === 15) break;
          }
        }
        powerMap.set(wk, p);
        if (p > 0) pq.push([x, y, z, p]);
      }

      // Propagate wire signal (decay by 1 per block)
      let head = 0;
      while (head < pq.length) {
        const [x, y, z, p] = pq[head++];
        if (p <= 1) continue;
        const np = p - 1;
        for (let d = 0; d < 4; d++) {
          const dx = dirs4[d][0], dz = dirs4[d][1];
          for (const dy of [0, 1, -1]) {
            const nx = x + dx, ny = y + dy, nz = z + dz;
            const nk = `${nx},${ny},${nz}`;
            if (!wires.has(nk)) continue;
            // Prevent stepping up if ceiling blocks the wire
            if (dy === 1 && isBlockSolid(this.getBlock(x, y + 1, z))) continue;
            if (dy === -1 && isBlockSolid(this.getBlock(nx, y, nz))) continue;
            if (np > (powerMap.get(nk) || 0)) {
              powerMap.set(nk, np);
              pq.push([nx, ny, nz, np]);
            }
          }
        }
      }
      for (const [wk, [x, y, z]] of wires) {
        this.setRedstonePower(x, y, z, powerMap.get(wk) || 0);
      }
      return powerMap;
    };

    let powerMap = solveWires();

    // Helper: check if block (x, y, z) receives external redstone power (excluding optional self coord)
    const isCoordPowered = (x, y, z, ignoreX = 1e9, ignoreY = 1e9, ignoreZ = 1e9) => {
      for (let d = 0; d < 6; d++) {
        const nx = x + dirs6[d][0], ny = y + dirs6[d][1], nz = z + dirs6[d][2];
        if (nx === ignoreX && ny === ignoreY && nz === ignoreZ) continue;
        const nb = this.getBlock(nx, ny, nz);
        if (isDirectSource(nb, nx, ny, nz)) return true;
        if (nb === BLOCK.REDSTONE_WIRE && (powerMap.get(`${nx},${ny},${nz}`) ?? this.getRedstonePower(nx, ny, nz)) > 0) {
          return true;
        }
        // Check indirect power through an adjacent solid block (e.g. pressure plate / lever / wire on top of block)
        if (isBlockSolid(nb) && nb !== BLOCK.REDSTONE_LAMP_OFF && nb !== BLOCK.REDSTONE_LAMP_ON && nb !== BLOCK.TNT) {
          for (let d2 = 0; d2 < 6; d2++) {
            const sx = nx + dirs6[d2][0], sy = ny + dirs6[d2][1], sz = nz + dirs6[d2][2];
            if ((sx === x && sy === y && sz === z) || (sx === ignoreX && sy === ignoreY && sz === ignoreZ)) continue;
            const sb = this.getBlock(sx, sy, sz);
            if (sb === BLOCK.LEVER_ON || (sb === BLOCK.PRESSURE_PLATE && this.activePlates.has(`${sx},${sy},${sz}`))) {
              return true;
            }
            if (sb === BLOCK.REDSTONE_WIRE && (powerMap.get(`${sx},${sy},${sz}`) ?? this.getRedstonePower(sx, sy, sz)) > 0) {
              return true;
            }
          }
        }
      }
      return false;
    };

    // 2. Evaluate Redstone Torches (NOT-gate inverter: turns OFF if supporting block below is powered!)
    let torchFlipped = false;
    for (const [, [x, y, z]] of torches) {
      const supportPowered = isCoordPowered(x, y - 1, z, x, y, z);
      const cur = this.getBlock(x, y, z);
      const desired = supportPowered ? BLOCK.REDSTONE_TORCH_OFF : BLOCK.REDSTONE_TORCH;
      if (cur !== desired) {
        this._setBlockInternal(x, y, z, desired);
        torchFlipped = true;
      }
    }
    if (torchFlipped) {
      powerMap = solveWires();
    }

    // 3. Evaluate Redstone Lamps
    for (const [, [x, y, z]] of lamps) {
      const powered = isCoordPowered(x, y, z);
      const cur = this.getBlock(x, y, z);
      const desired = powered ? BLOCK.REDSTONE_LAMP_ON : BLOCK.REDSTONE_LAMP_OFF;
      if (cur !== desired) {
        this._setBlockInternal(x, y, z, desired);
      }
    }

    // 4. Evaluate 2-Tall Oak Doors (edge-triggered by redstone power on either bottom OR top half!)
    let doorToggled = false;
    for (const [, [x, y, z]] of doors) {
      const powered = isCoordPowered(x, y, z) || isCoordPowered(x, y + 1, z);
      const prevPow = this.getRedstonePower(x, y, z) > 0;
      if (powered !== prevPow) {
        this.setRedstonePower(x, y, z, powered ? 15 : 0);
        const desiredBot = powered ? BLOCK.WOOD_DOOR_OPEN : BLOCK.WOOD_DOOR_CLOSED;
        const desiredTop = powered ? BLOCK.WOOD_DOOR_TOP_OPEN : BLOCK.WOOD_DOOR_TOP_CLOSED;
        const curBot = this.getBlock(x, y, z);
        const curTop = this.getBlock(x, y + 1, z);
        if (curBot === BLOCK.WOOD_DOOR_CLOSED || curBot === BLOCK.WOOD_DOOR_OPEN) {
          if (curBot !== desiredBot) {
            this._setBlockInternal(x, y, z, desiredBot);
            doorToggled = true;
          }
        }
        if (curTop === BLOCK.WOOD_DOOR_TOP_CLOSED || curTop === BLOCK.WOOD_DOOR_TOP_OPEN) {
          if (curTop !== desiredTop) {
            this._setBlockInternal(x, y + 1, z, desiredTop);
            doorToggled = true;
          }
        }
      }
    }

    // 5. Evaluate TNT Ignition!
    const triggeredTNTs = [];
    for (const [, [x, y, z]] of tnts) {
      if (isCoordPowered(x, y, z)) {
        triggeredTNTs.push([x, y, z]);
      }
    }

    return { triggeredTNTs, doorToggled };
  }

  _setBlockInternal(x, y, z, id) {
    const cx = x >> 4, cz = z >> 4;
    const chunk = this.chunks.get(((cx & 0xFFFF) << 16) | (cz & 0xFFFF));
    if (!chunk) return;
    const lx = x & 15, lz = z & 15;
    const idx = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
    const savedPower = chunk.power[idx];
    chunk.blocks[idx] = id;
    chunk.power[idx] = savedPower;
    chunk.rebuildColumnSurface(lx, lz);
    chunk.dirty = true;
    this.chunkVersion++;
    if (lx === 0) this.markChunkDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markChunkDirty(cx + 1, cz);
    if (lz === 0) this.markChunkDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markChunkDirty(cx, cz + 1);

    const editKey = `${x},${y},${z}`;
    this._recordEdit(x, y, z, id, editKey);
    if (World.isLightSourceBlock(id)) {
      this.lightBlocks.set(editKey, { x, y, z, id });
    } else {
      this.lightBlocks.delete(editKey);
    }
    this.scheduleSaveEdits();
  }

  scheduleWaterCell(x, y, z) {
    if (y < 1 || y >= CHUNK_HEIGHT - 1) return;
    const k = `${x},${y},${z}`;
    if (!this.waterQueue.has(k)) {
      this.waterQueue.set(k, [x, y, z]);
    }
  }

  scheduleWaterAround(x, y, z) {
    this.scheduleWaterCell(x, y, z);
    this.scheduleWaterCell(x + 1, y, z);
    this.scheduleWaterCell(x - 1, y, z);
    this.scheduleWaterCell(x, y, z + 1);
    this.scheduleWaterCell(x, y, z - 1);
    this.scheduleWaterCell(x, y - 1, z);
    this.scheduleWaterCell(x, y + 1, z);
  }

  setWaterLevel(x, y, z, level, persistSource = false) {
    if (y < 1 || y >= CHUNK_HEIGHT) return false;
    const cx = x >> 4;
    const cz = z >> 4;
    const chunk = this.chunks.get(((cx & 0xFFFF) << 16) | (cz & 0xFFFF));
    if (!chunk) return false;
    const lx = x & 15;
    const lz = z & 15;
    const prevId = chunk.getLocal(lx, y, lz);
    const id = level > 0 ? BLOCK.WATER : BLOCK.AIR;
    chunk.setLocal(lx, y, lz, id, level);
    chunk.rebuildColumnSurface(lx, lz);
    chunk.dirty = true;
    this.chunkVersion++;

    if (lx === 0) this.markChunkDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markChunkDirty(cx + 1, cz);
    if (lz === 0) this.markChunkDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markChunkDirty(cx, cz + 1);

    // Always remove ghost emissive light if washed away by flowing water!
    if (World.isLightSourceBlock(prevId)) {
      this.lightBlocks.delete(`${x},${y},${z}`);
    }
    if (World.isRedstoneComponent(prevId)) {
      this.scheduleRedstoneAt(x, y, z);
    }

    if (persistSource) {
      const editKey = `${x},${y},${z}`;
      this._recordEdit(x, y, z, id, editKey);
      this.lightBlocks.delete(editKey);
      this.scheduleSaveEdits();
    }
    return true;
  }

  /**
   * Minecraft-exact cellular automata water simulation:
   * - Single source (level 8) flows up to 8 blocks horizontally (8 -> 7 -> 6 -> 5 -> 4 -> 3 -> 2 -> 1)
   * - Two adjacent water sources over a solid/source floor form an Infinite Water Source (level 8)!
   * - Waterfalls fall vertically with level 7 and spread upon hitting a solid floor
   * - Removing a water source cleanly drains downstream flowing water
   */
  updateWaterFlow(dt) {
    if (this.waterQueue.size === 0) return;
    this.waterTimer += dt;
    if (this.waterTimer < 0.14) return;
    this.waterTimer = 0;

    // Take up to 96 queued cells per tick to guarantee silky 60+ FPS even for huge waterfalls
    const batch = [];
    for (const [k, pos] of this.waterQueue) {
      batch.push(pos);
      this.waterQueue.delete(k);
      if (batch.length >= 96) break;
    }

    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < batch.length; i++) {
      const [x, y, z] = batch[i];
      const curBlock = this.getBlock(x, y, z);
      if (!this.isWaterReplaceable(curBlock)) continue;
      const curLvl = curBlock === BLOCK.WATER ? this.getWaterLevel(x, y, z) : 0;

      const belowBlock = this.getBlock(x, y - 1, z);
      const belowSolid = isBlockSolid(belowBlock);
      const belowLvl = belowBlock === BLOCK.WATER ? this.getWaterLevel(x, y - 1, z) : 0;
      const aboveLvl = this.getWaterLevel(x, y + 1, z);

      let sourceNeighbors = 0;
      let maxHorizSpread = 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + dirs[d][0];
        const nz = z + dirs[d][1];
        const nLvl = this.getWaterLevel(nx, y, nz);
        if (nLvl === 8) {
          sourceNeighbors++;
          maxHorizSpread = Math.max(maxHorizSpread, 8);
        } else if (nLvl > 1) {
          // Flowing water only spreads horizontally if resting on a solid floor (or source below)
          const nbBelow = this.getBlock(nx, y - 1, nz);
          if (isBlockSolid(nbBelow) || (nbBelow === BLOCK.WATER && this.getWaterLevel(nx, y - 1, nz) === 8)) {
            if (nLvl > maxHorizSpread) maxHorizSpread = nLvl;
          }
        }
      }

      let desiredLvl = curLvl;
      if (curLvl === 8) {
        // Source block stays permanent source
        desiredLvl = 8;
      } else if (sourceNeighbors >= 2 && (belowSolid || belowLvl === 8)) {
        // Infinite Water Source! (2+ adjacent water sources -> becomes permanent level 8 source)
        desiredLvl = 8;
      } else if (aboveLvl > 0) {
        // Falling waterfall stream
        desiredLvl = 7;
      } else if (maxHorizSpread > 1) {
        // Horizontal spread: level decays by 1 per block (8 -> 7 -> 6 -> 5 -> 4 -> 3 -> 2 -> 1 = 8 blocks!)
        desiredLvl = maxHorizSpread - 1;
      } else {
        // No upstream supply -> drain smoothly!
        desiredLvl = curLvl > 0 ? Math.max(0, curLvl - 2) : 0;
      }

      if (desiredLvl !== curLvl) {
        if (this.setWaterLevel(x, y, z, desiredLvl, desiredLvl === 8)) {
          this.scheduleWaterAround(x, y, z);
        }
      } else if (curLvl > 0) {
        // Push water downward if below is air/lower water
        if (this.isWaterReplaceable(belowBlock) && belowLvl < 7) {
          this.scheduleWaterCell(x, y - 1, z);
        }
        // Push water horizontally if resting on solid/source floor or if source block
        if (curLvl > 1 && (curLvl === 8 || belowSolid || belowLvl === 8)) {
          for (let d = 0; d < 4; d++) {
            const nx = x + dirs[d][0];
            const nz = z + dirs[d][1];
            const nb = this.getBlock(nx, y, nz);
            if (this.isWaterReplaceable(nb) && this.getWaterLevel(nx, y, nz) < curLvl - 1) {
              this.scheduleWaterCell(nx, y, nz);
            }
          }
        }
      }
    }
  }

  /**
   * Returns horizontal downstream current vector [fx, fz] for flowing water at (wx, wy, wz).
   */
  getWaterFlowDir(wx, wy, wz) {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    const lvl = this.getWaterLevel(x, y, z);
    if (lvl === 0 || lvl === 8) return [0, 0];
    let fx = 0, fz = 0;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let d = 0; d < 4; d++) {
      const nl = this.getWaterLevel(x + dirs[d][0], y, z + dirs[d][1]);
      if (nl > 0) {
        const diff = lvl - nl;
        fx += dirs[d][0] * diff;
        fz += dirs[d][1] * diff;
      }
    }
    const len = Math.hypot(fx, fz);
    return len > 0.01 ? [fx / len, fz / len] : [0, 0];
  }

  setBlock(wx, wy, wz, id, deferSave = false) {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y < 0 || y >= CHUNK_HEIGHT) return false;
    const cx = x >> 4;
    const cz = z >> 4;
    const chunk = this.chunks.get(((cx & 0xFFFF) << 16) | (cz & 0xFFFF));
    if (!chunk) return false;

    const lx = x & 15;
    const lz = z & 15;
    const prevId = chunk.getLocal(lx, y, lz);
    chunk.setLocal(lx, y, lz, id);
    chunk.rebuildColumnSurface(lx, lz);
    chunk.dirty = true;
    this.chunkVersion++;

    // Mark adjacent chunks dirty if on chunk border
    if (lx === 0) this.markChunkDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markChunkDirty(cx + 1, cz);
    if (lz === 0) this.markChunkDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markChunkDirty(cx, cz + 1);

    const editKey = `${x},${y},${z}`;
    this._recordEdit(x, y, z, id, editKey);
    if (World.isLightSourceBlock(id)) {
      this.lightBlocks.set(editKey, { x, y, z, id });
    } else {
      this.lightBlocks.delete(editKey);
    }
    if (!deferSave) this.scheduleSaveEdits();
    this.scheduleWaterAround(x, y, z);

    // Trigger falling sand gravity check on placed gravity blocks or blocks above a newly opened space
    if (hasBlockGravity(id)) {
      this.scheduleGravityColumn(x, y, z);
    } else if (!isBlockSolid(id)) {
      this.scheduleGravityColumn(x, y + 1, z);
    }

    // Trigger local redstone circuit recalculation if a redstone component or adjacent block changed
    if (World.isRedstoneComponent(id) || World.isRedstoneComponent(prevId)) {
      this.scheduleRedstoneAt(x, y, z);
    } else {
      // Quick check if any immediate 6-neighbor is a redstone component (e.g., placing/breaking block next to wire/torch)
      if (
        World.isRedstoneComponent(this.getBlock(x + 1, y, z)) ||
        World.isRedstoneComponent(this.getBlock(x - 1, y, z)) ||
        World.isRedstoneComponent(this.getBlock(x, y + 1, z)) ||
        World.isRedstoneComponent(this.getBlock(x, y - 1, z)) ||
        World.isRedstoneComponent(this.getBlock(x, y, z + 1)) ||
        World.isRedstoneComponent(this.getBlock(x, y, z - 1))
      ) {
        this.scheduleRedstoneAt(x, y, z);
      }
    }
    return true;
  }

  /**
   * Ensures chunks within renderDistance of (playerX, playerZ) are generated,
   * and unloads far chunks (returning their GPU buffers to be destroyed).
   */
  updateLoadedChunks(playerX, playerZ, renderDistance, maxNewPerFrame = 3) {
    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);

    // O(1) fast exit when player stayed in the same chunk and all surrounding chunks are loaded!
    if (this._streamComplete && pcx === this._lastStreamPcx && pcz === this._lastStreamPcz && renderDistance === this._lastStreamRd) {
      return this._emptyUnloaded;
    }
    this._lastStreamPcx = pcx;
    this._lastStreamPcz = pcz;
    this._lastStreamRd = renderDistance;

    // Load closest missing chunks first
    const needed = [];
    const maxR2 = (renderDistance + 0.5) * (renderDistance + 0.5);
    for (let dz = -renderDistance; dz <= renderDistance; dz++) {
      for (let dx = -renderDistance; dx <= renderDistance; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > maxR2) continue;
        const cx = pcx + dx;
        const cz = pcz + dz;
        if (!this.chunks.has(((cx & 0xFFFF) << 16) | (cz & 0xFFFF))) {
          needed.push({ cx, cz, d2 });
        }
      }
    }
    if (needed.length > 0) {
      needed.sort((a, b) => a.d2 - b.d2);
      const count = Math.min(maxNewPerFrame, needed.length);
      for (let i = 0; i < count; i++) {
        this.getOrCreateChunk(needed[i].cx, needed[i].cz);
      }
    }
    this._streamComplete = needed.length <= maxNewPerFrame;

    // Unload distant chunks
    const unloaded = [];
    const unloadDist2 = (renderDistance + 2) * (renderDistance + 2);
    for (const [key, ch] of this.chunks) {
      const dx = ch.cx - pcx;
      const dz = ch.cz - pcz;
      if (dx * dx + dz * dz > unloadDist2) {
        unloaded.push(ch);
        this.chunks.delete(key);
      }
    }
    if (unloaded.length > 0) {
      // Remove lightBlocks belonging to unloaded chunks to prevent unbounded Map growth & ghost lights
      const unloadedKeys = new Set(unloaded.map((ch) => ch.key));
      for (const [lk, lb] of this.lightBlocks) {
        if (unloadedKeys.has(World.chunkKey(lb.x >> 4, lb.z >> 4))) {
          this.lightBlocks.delete(lk);
        }
      }
      this.chunkList = [...this.chunks.values()];
      this.chunkVersion++;
    }
    return unloaded;
  }

  getCaveEntranceInRegion(crx, crz) {
    const cacheKey = ((crx & 0xFFFF) << 16) | (crz & 0xFFFF);
    if (this._caveCache.has(cacheKey)) {
      return this._caveCache.get(cacheKey);
    }

    const GRID = 64;
    let mx, mz;
    if (crx === 0 && crz === 0) {
      // Guaranteed scenic open-air cave entrance inside positive (0, 0) region, outside starter village!
      for (let deg = 12; deg <= 78; deg += 11) {
        const rad = (deg * Math.PI) / 180;
        const cx = Math.round(Math.cos(rad) * 26) + 8;
        const cz = Math.round(Math.sin(rad) * 26) + 8;
        const h = this.getTerrainHeight(cx, cz);
        if (h > SEA_LEVEL + 2 && !isInsideAnyVillage(this, cx, cz, SEA_LEVEL, 38)) {
          mx = cx; mz = cz; break;
        }
      }
      if (mx === undefined) {
        this._caveCache.set(cacheKey, null);
        return null;
      }
    } else {
      if (hash2D(crx, crz, this.seed + 1701) > 0.35) {
        this._caveCache.set(cacheKey, null);
        return null;
      }
      mx = crx * GRID + 12 + Math.floor(hash2D(crx, crz, this.seed + 1721) * (GRID - 24));
      mz = crz * GRID + 12 + Math.floor(hash2D(crx, crz, this.seed + 1741) * (GRID - 24));
      const h = this.getTerrainHeight(mx, mz);
      if (h <= SEA_LEVEL + 2 || isInsideAnyVillage(this, mx, mz, SEA_LEVEL, 38)) {
        this._caveCache.set(cacheKey, null);
        return null;
      }
    }
    const startY = this.getTerrainHeight(mx, mz);
    const dir = hash2D(mx, mz, this.seed + 1777) * Math.PI * 2;
    const res = { x: mx, y: startY, z: mz, dir };
    this._caveCache.set(cacheKey, res);
    return res;
  }

  carveCaveEntrancesInChunk(chunk) {
    const GRID = 64;
    const baseX = chunk.cx * CHUNK_SIZE;
    const baseZ = chunk.cz * CHUNK_SIZE;
    const crx = Math.floor((baseX + 8) / GRID);
    const crz = Math.floor((baseZ + 8) / GRID);

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cave = this.getCaveEntranceInRegion(crx + dx, crz + dz);
        if (!cave) continue;

        // Bounding box early-out (±42 covers full 30*1.15 + radius 3.85 = 38.35 reach with no flat chunk-edge wall)
        if (baseX + 16 < cave.x - 42 || baseX > cave.x + 42 ||
            baseZ + 16 < cave.z - 42 || baseZ > cave.z + 42) {
          continue;
        }

        // Carve a wide, dramatic, walkable open-air cave mouth sloping down into underground ore caverns
        let tx = cave.x;
        let ty = cave.y + 1.4;
        let tz = cave.z;
        let angle = cave.dir;

        for (let s = 0; s < 30; s++) {
          const radius = s < 5 ? 3.8 : (s > 20 ? 3.6 : 2.6);
          const rCeil = Math.ceil(radius + 1);
          const cx0 = Math.floor(tx);
          const cy0 = Math.floor(ty);
          const cz0 = Math.floor(tz);

          if (cx0 + rCeil >= baseX && cx0 - rCeil < baseX + CHUNK_SIZE &&
              cz0 + rCeil >= baseZ && cz0 - rCeil < baseZ + CHUNK_SIZE) {
            for (let bz = cz0 - rCeil; bz <= cz0 + rCeil; bz++) {
              const lz = bz - baseZ;
              if (lz < 0 || lz >= CHUNK_SIZE) continue;
              for (let bx = cx0 - rCeil; bx <= cx0 + rCeil; bx++) {
                const lx = bx - baseX;
                if (lx < 0 || lx >= CHUNK_SIZE) continue;
                for (let by = Math.max(2, cy0 - rCeil); by <= Math.min(CHUNK_HEIGHT - 2, cy0 + rCeil); by++) {
                  const d = Math.hypot(bx - tx, (by - ty) * 1.12, bz - tz);
                  const cur = chunk.getLocal(lx, by, lz);
                  if (d <= radius) {
                    if (cur !== BLOCK.WATER && cur !== BLOCK.BEDROCK) {
                      chunk.setLocal(lx, by, lz, BLOCK.AIR);
                    }
                  } else if (s < 6 && d <= radius + 1.0 && (cur === BLOCK.DIRT || cur === BLOCK.GRASS)) {
                    // Expose natural rocky stone rim around the open-air cave mouth!
                    chunk.setLocal(lx, by, lz, BLOCK.STONE);
                  }
                }
                // Clear any floating flora left right above the carved cave rim
                for (let by = Math.max(2, cy0 + rCeil - 1); by <= Math.min(CHUNK_HEIGHT - 2, cy0 + rCeil + 3); by++) {
                  const cur = chunk.getLocal(lx, by, lz);
                  if (cur === BLOCK.TALL_GRASS || cur === BLOCK.FLOWER_RED || cur === BLOCK.FLOWER_YELLOW || cur === BLOCK.CACTUS) {
                    if (chunk.getLocal(lx, by - 1, lz) === BLOCK.AIR) {
                      chunk.setLocal(lx, by, lz, BLOCK.AIR);
                    }
                  }
                }
              }
            }
          }

          angle += Math.sin(s * 0.35 + cave.x) * 0.12;
          tx += Math.cos(angle) * 1.15;
          tz += Math.sin(angle) * 1.15;
          ty = Math.max(5.5, ty - 0.58);
        }
      }
    }
  }

  getNearestVillage(px, pz) {
    const rx = Math.floor(px / VILLAGE_GRID);
    const rz = Math.floor(pz / VILLAGE_GRID);
    let best = null;
    let bestD2 = Infinity;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const v = getVillageInRegion(this, rx + dx, rz + dz, SEA_LEVEL);
        if (!v) continue;
        const d2 = (v.x - px) ** 2 + (v.z - pz) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = v;
        }
      }
    }
    return best;
  }

  getNearbyLandmarks(px, pz, rangeRegions = 4) {
    return getNearbyLandmarks(this, px, pz, SEA_LEVEL, rangeRegions);
  }

  getSpawnPoint() {
    // Pick a safe dry spot near origin, avoiding tree trunks, cacti, and open-air cave mouths
    const cave0 = this.getCaveEntranceInRegion(0, 0);
    for (let r = 0; r < 32; r++) {
      for (let angle = 0; angle < 8; angle++) {
        const x = Math.round(Math.cos(angle * Math.PI / 4) * r);
        const z = Math.round(Math.sin(angle * Math.PI / 4) * r);
        const h = this.getTerrainHeight(x, z);
        if (h <= SEA_LEVEL + 1 || h >= 34) continue;
        if (cave0 && (x - cave0.x) ** 2 + (z - cave0.z) ** 2 < 81) continue;
        // Skip desert cacti spots
        const temp = this.biomeNoise.fbm2D(x * 0.007 + 400, z * 0.007 - 300, 2);
        if (temp > 0.24 && hash2D(x, z, this.seed + 557) < 0.02) continue;
        // Ensure no tree trunk right on or adjacent to spawn
        let treeBlocked = false;
        for (let dz = -1; dz <= 1 && !treeBlocked; dz++) {
          for (let dx = -1; dx <= 1 && !treeBlocked; dx++) {
            if (this.hasTreeAt(x + dx, z + dz)) treeBlocked = true;
          }
        }
        if (treeBlocked) continue;
        return [x + 0.5, h + 2.2, z + 0.5];
      }
    }
    const h = this.getTerrainHeight(0, 0);
    return [0.5, Math.max(h, SEA_LEVEL) + 2.2, 0.5];
  }
}
