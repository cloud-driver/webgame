// Voxel world manager, procedural terrain + tree generator, and localStorage persistence
import { Noise, hash2D } from '../math/noise.js';
import { BLOCK } from './blocks.js';
import { stampStructuresInChunk, getVillageInRegion } from './structures.js';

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
    this.topBlock = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    this.topY = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    this.maxY = 0;
    this.dirty = true;
    this.gpuOpaque = null;
    this.gpuTransparent = null;
  }

  getLocal(lx, y, lz) {
    if (y < 0 || y >= CHUNK_HEIGHT) return BLOCK.AIR;
    return this.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
  }

  setLocal(lx, y, lz, id) {
    if (y < 0 || y >= CHUNK_HEIGHT) return;
    this.blocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] = id;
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
  constructor(seed = randomSeed()) {
    this.seed = seed;
    this.storageKey = STORAGE_PREFIX + seed;
    this.noise = new Noise(seed);
    this.biomeNoise = new Noise(seed + 7919);
    this.chunks = new Map();       // int32 key -> Chunk
    this.chunkList = [];           // reusable flat array of active chunks
    this.chunkVersion = 0;         // incremented on chunk load/unload/edit for minimap cache
    this.edits = new Map();        // "x,y,z" -> blockId
    this.lightBlocks = new Map();  // "x,y,z" -> { x, y, z, id } for O(lights) dynamic lighting & torch embers
    this._saveTimer = null;
    this.loadEdits();
  }

  // Zero-allocation integer chunk key (supports ±32767 chunks = ±524,272 blocks)
  static chunkKey(cx, cz) {
    return ((cx & 0xFFFF) << 16) | (cz & 0xFFFF);
  }

  loadEdits() {
    this.lightBlocks.clear();
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const obj = JSON.parse(raw);
      for (const [k, v] of Object.entries(obj)) {
        const id = v | 0;
        this.edits.set(k, id);
        if (id === BLOCK.TORCH || id === BLOCK.GLOWSTONE) {
          const [sx, sy, sz] = k.split(',');
          this.lightBlocks.set(k, { x: Number(sx), y: Number(sy), z: Number(sz), id });
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  scheduleSaveEdits() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.saveEdits();
    }, 300);
  }

  saveEdits() {
    try {
      const obj = Object.fromEntries(this.edits);
      localStorage.setItem(this.storageKey, JSON.stringify(obj));
    } catch {
      // Ignore quota errors
    }
  }

  resetEdits() {
    this.edits.clear();
    this.lightBlocks.clear();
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
    this.edits.clear();
    this.loadEdits();
    const oldChunks = [...this.chunks.values()];
    this.chunks.clear();
    this.chunkList.length = 0;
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
            // Carve natural 3D underground caves
            if (y >= 3 && y <= h - 4 && y < SEA_LEVEL - 1) {
              const cave = this.noise.noise3D(wx * 0.065, y * 0.095, wz * 0.065);
              if (cave > 0.42) {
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
              // Stone + ore veins (Coal, Iron, Diamond)
              b = BLOCK.STONE;
              const oreVal = this.noise.noise3D(wx * 0.14, y * 0.14, wz * 0.14);
              if (y < 12 && oreVal > 0.56) {
                b = BLOCK.DIAMOND_ORE;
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
          } else if (topB === BLOCK.SAND && isDesert && fRoll < 0.012) {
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

    // 3. Stamp procedural villages & watchtowers seamlessly across chunks
    stampStructuresInChunk(this, chunk, SEA_LEVEL);

    // 4. Apply saved player edits belonging to this chunk
    for (const [key, blockId] of this.edits) {
      const [xStr, yStr, zStr] = key.split(',');
      const wx = Number(xStr), wy = Number(yStr), wz = Number(zStr);
      const cx = Math.floor(wx / CHUNK_SIZE);
      const cz = Math.floor(wz / CHUNK_SIZE);
      if (cx === chunk.cx && cz === chunk.cz) {
        const lx = wx - baseX;
        const lz = wz - baseZ;
        chunk.setLocal(lx, wy, lz, blockId);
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

  setBlock(wx, wy, wz, id) {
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
    this.edits.set(editKey, id);
    if (id === BLOCK.TORCH || id === BLOCK.GLOWSTONE) {
      this.lightBlocks.set(editKey, { x, y, z, id });
    } else {
      this.lightBlocks.delete(editKey);
    }
    this.scheduleSaveEdits();
    return true;
  }

  /**
   * Ensures chunks within renderDistance of (playerX, playerZ) are generated,
   * and unloads far chunks (returning their GPU buffers to be destroyed).
   */
  updateLoadedChunks(playerX, playerZ, renderDistance, maxNewPerFrame = 3) {
    const pcx = Math.floor(playerX / CHUNK_SIZE);
    const pcz = Math.floor(playerZ / CHUNK_SIZE);

    // Load closest missing chunks first
    const needed = [];
    for (let dz = -renderDistance; dz <= renderDistance; dz++) {
      for (let dx = -renderDistance; dx <= renderDistance; dx++) {
        if (dx * dx + dz * dz > (renderDistance + 0.5) * (renderDistance + 0.5)) continue;
        const cx = pcx + dx;
        const cz = pcz + dz;
        if (!this.chunks.has(World.chunkKey(cx, cz))) {
          needed.push({ cx, cz, d2: dx * dx + dz * dz });
        }
      }
    }
    needed.sort((a, b) => a.d2 - b.d2);
    const count = Math.min(maxNewPerFrame, needed.length);
    for (let i = 0; i < count; i++) {
      this.getOrCreateChunk(needed[i].cx, needed[i].cz);
    }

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
      this.chunkList = [...this.chunks.values()];
      this.chunkVersion++;
    }
    return unloaded;
  }

  getNearestVillage(px, pz) {
    const rx = Math.floor(px / 128);
    const rz = Math.floor(pz / 128);
    let best = null;
    let bestD2 = Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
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

  getSpawnPoint() {
    // Pick a nice spot above sea level near origin
    for (let r = 0; r < 32; r++) {
      for (let angle = 0; angle < 8; angle++) {
        const x = Math.round(Math.cos(angle * Math.PI / 4) * r);
        const z = Math.round(Math.sin(angle * Math.PI / 4) * r);
        const h = this.getTerrainHeight(x, z);
        if (h > SEA_LEVEL + 1 && h < 34) {
          return [x + 0.5, h + 2.2, z + 0.5];
        }
      }
    }
    const h = this.getTerrainHeight(0, 0);
    return [0.5, Math.max(h, SEA_LEVEL) + 2.2, 0.5];
  }
}
