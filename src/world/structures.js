// Procedural Village & Landmark Structure Generator (seamlessly stamped across chunk boundaries)
import { BLOCK } from './blocks.js';
import { hash2D } from '../math/noise.js';

const VILLAGE_GRID = 128; // One potential village per 128x128 region

/**
 * Fast check whether world coordinate (wx, wz) lies within `radius` blocks of any village center.
 * Used to prevent trees, cacti, and cave mouths from spawning inside villages!
 */
export function isInsideAnyVillage(world, wx, wz, seaLevel, radius = 23) {
  const rx = Math.floor(wx / VILLAGE_GRID);
  const rz = Math.floor(wz / VILLAGE_GRID);
  const r2 = radius * radius;
  for (let drz = -1; drz <= 1; drz++) {
    for (let drx = -1; drx <= 1; drx++) {
      const v = getVillageInRegion(world, rx + drx, rz + drz, seaLevel);
      if (!v) continue;
      const dx = wx - v.x;
      const dz = wz - v.z;
      if (dx * dx + dz * dz <= r2) return true;
    }
  }
  return false;
}

/**
 * Deterministically computes the village (if any) in region (rx, rz).
 * Region (0, 0) ALWAYS generates a scenic starter village ~28-38 blocks from origin so players can discover it easily!
 */
export function getVillageInRegion(world, rx, rz, seaLevel) {
  if (!world._villageCache) world._villageCache = new Map();
  const cacheKey = ((rx & 0xFFFF) << 16) | (rz & 0xFFFF);
  if (world._villageCache.has(cacheKey)) {
    return world._villageCache.get(cacheKey);
  }

  let vx, vz;
  if (rx === 0 && rz === 0) {
    // Starter village placed reliably inside positive (0, 0) region (~28-44 blocks from origin, never colliding with negative regions!)
    let best = null;
    for (let deg = 10; deg <= 80; deg += 10) {
      const rad = (deg * Math.PI) / 180;
      const cx = Math.round(Math.cos(rad) * 36) + 12;
      const cz = Math.round(Math.sin(rad) * 36) + 12;
      const h = world.getTerrainHeight(cx, cz);
      if (h > seaLevel + 1 && h < 33) {
        best = { x: cx, z: cz, y: h };
        break;
      }
    }
    if (!best) {
      const h = Math.max(seaLevel + 2, world.getTerrainHeight(36, 36));
      best = { x: 36, z: 36, y: h };
    }
    vx = best.x;
    vz = best.z;
  } else {
    const roll = hash2D(rx, rz, world.seed + 901);
    if (roll > 0.55) {
      world._villageCache.set(cacheKey, null);
      return null;
    }
    vx = rx * VILLAGE_GRID + 24 + Math.floor(hash2D(rx, rz, world.seed + 911) * (VILLAGE_GRID - 48));
    vz = rz * VILLAGE_GRID + 24 + Math.floor(hash2D(rx, rz, world.seed + 929) * (VILLAGE_GRID - 48));
    const h = world.getTerrainHeight(vx, vz);
    if (h <= seaLevel + 1 || h >= 34) {
      world._villageCache.set(cacheKey, null);
      return null;
    }
  }

  const centerY = world.getTerrainHeight(vx, vz);
  const buildings = [];

  // 1. Central Village Well
  buildings.push({ type: 'well', x: vx, y: centerY, z: vz });

  // 2. Three surrounding houses + 1 watchtower/library
  const offsets = [
    { dx: 11, dz: -2, type: 'house', style: 0 },
    { dx: -11, dz: 2, type: 'house', style: 1 },
    { dx: 0, dz: -12, type: 'library', style: 2 },
    { dx: -2, dz: 12, type: 'tower', style: 0 },
  ];

  for (const o of offsets) {
    const bx = vx + o.dx;
    const bz = vz + o.dz;
    const by = Math.max(seaLevel + 1, world.getTerrainHeight(bx, bz));
    buildings.push({ type: o.type, x: bx, y: by, z: bz, style: o.style });
  }

  const result = { x: vx, y: centerY, z: vz, buildings };
  world._villageCache.set(cacheKey, result);
  return result;
}

/**
 * Helper to write a block into a specific chunk if (wx, wy, wz) falls inside it.
 * Also registers torches/glowstone in world.lightBlocks so village lanterns really glow!
 */
function putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, id) {
  if (wy < 1 || wy >= 63) return;
  const lx = wx - baseX;
  const lz = wz - baseZ;
  if (lx < 0 || lx >= 16 || lz < 0 || lz >= 16) return;
  chunk.setLocal(lx, wy, lz, id);
  if (id === BLOCK.TORCH || id === BLOCK.GLOWSTONE) {
    world.lightBlocks.set(`${wx},${wy},${wz}`, { x: wx, y: wy, z: wz, id });
  }
}

function buildFoundation(world, chunk, baseX, baseZ, x0, x1, z0, z1, floorY, mat = BLOCK.COBBLESTONE) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      // Fill foundation down up to 6 blocks so buildings sit solidly on hills
      for (let y = floorY; y >= Math.max(1, floorY - 6); y--) {
        const lx = x - baseX;
        const lz = z - baseZ;
        if (lx >= 0 && lx < 16 && lz >= 0 && lz < 16) {
          if (y === floorY || chunk.getLocal(lx, y, lz) === BLOCK.AIR || chunk.getLocal(lx, y, lz) === BLOCK.WATER) {
            chunk.setLocal(lx, y, lz, mat);
          }
        }
      }
    }
  }
}

function stampWell(world, chunk, baseX, baseZ, cx, cy, cz) {
  buildFoundation(world, chunk, baseX, baseZ, cx - 2, cx + 2, cz - 2, cz + 2, cy, BLOCK.COBBLESTONE);
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const wx = cx + dx, wz = cz + dz;
      const isEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
      const isCorner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
      // Clear air above well
      for (let y = cy + 1; y <= cy + 5; y++) {
        putInChunk(world, chunk, baseX, baseZ, wx, y, wz, BLOCK.AIR);
      }
      if (isEdge) {
        putInChunk(world, chunk, baseX, baseZ, wx, cy + 1, wz, BLOCK.COBBLESTONE);
      } else {
        putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, BLOCK.WATER);
        putInChunk(world, chunk, baseX, baseZ, wx, cy - 1, wz, BLOCK.WATER);
      }
      if (isCorner) {
        putInChunk(world, chunk, baseX, baseZ, wx, cy + 2, wz, BLOCK.OAK_LOG);
        putInChunk(world, chunk, baseX, baseZ, wx, cy + 3, wz, BLOCK.OAK_LOG);
        putInChunk(world, chunk, baseX, baseZ, wx, cy + 4, wz, BLOCK.OAK_PLANKS);
      }
    }
  }
  // Well roof + glowing torches
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + 4, cz + dz, BLOCK.OAK_PLANKS);
    }
  }
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 5, cz, BLOCK.GLOWSTONE);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 5, cz - 2, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 5, cz + 2, BLOCK.TORCH);
}

function stampHouse(world, chunk, baseX, baseZ, cx, cy, cz, isLibrary = false) {
  const hw = 3; // 7x7 footprint
  const hd = 3;
  const wallH = 4;
  const wallMat = isLibrary ? BLOCK.BRICKS : BLOCK.OAK_PLANKS;
  const pillarMat = isLibrary ? BLOCK.BIRCH_LOG : BLOCK.OAK_LOG;

  // Solid foundation for house + front porch doorstep (eliminates doorway holes on slopes)
  buildFoundation(world, chunk, baseX, baseZ, cx - hw, cx + hw, cz - hd, cz + hd, cy, BLOCK.COBBLESTONE);
  buildFoundation(world, chunk, baseX, baseZ, cx - 1, cx + 1, cz + hd + 1, cz + hd + 1, cy, BLOCK.COBBLESTONE);

  // Clear any trees/flora in the porch & perimeter air space
  for (let dz = -hd - 1; dz <= hd + 1; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= wallH + 4; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  // Build floor & walls
  for (let dz = -hd; dz <= hd; dz++) {
    for (let dx = -hw; dx <= hw; dx++) {
      const wx = cx + dx, wz = cz + dz;
      const onX = Math.abs(dx) === hw;
      const onZ = Math.abs(dz) === hd;
      const isCorner = onX && onZ;
      const isWall = onX || onZ;

      if (!isWall) {
        putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, BLOCK.OAK_PLANKS);
      }

      for (let dy = 1; dy <= wallH; dy++) {
        const wy = cy + dy;
        if (!isWall) continue;
        // Front doorway facing +Z
        if (dz === hd && dx === 0 && (dy === 1 || dy === 2)) continue;
        if (isCorner) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, pillarMat);
        } else if (dy === 2 && (dx === 0 || dz === 0) && !(dz === hd && dx === 0)) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.GLASS);
        } else {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, wallMat);
        }
      }
    }
  }

  // Pitched layered roof
  for (let step = 0; step <= 2; step++) {
    const ry = cy + wallH + 1 + step;
    const rxSpan = hw + 1 - step;
    const rzSpan = hd + 1 - step;
    for (let dz = -rzSpan; dz <= rzSpan; dz++) {
      for (let dx = -rxSpan; dx <= rxSpan; dx++) {
        const isRim = Math.abs(dx) === rxSpan || Math.abs(dz) === rzSpan;
        putInChunk(
          world, chunk, baseX, baseZ,
          cx + dx, ry, cz + dz,
          isRim ? BLOCK.OAK_LOG : BLOCK.OAK_PLANKS
        );
      }
    }
  }

  // Cozy interior furniture: Bookshelves, Grounded Bed, and Grounded Interior Torch (on top of bookshelf!)
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 1, cz - 2, BLOCK.BOOKSHELF);
  putInChunk(world, chunk, baseX, baseZ, cx - 1, cy + 1, cz - 2, BLOCK.BOOKSHELF);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 2, cz - 2, BLOCK.TORCH); // rests solidly on bookshelf
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 1, cz, BLOCK.BED);       // cozy sleepable bed on floor!

  if (isLibrary) {
    putInChunk(world, chunk, baseX, baseZ, cx + 1, cy + 1, cz - 2, BLOCK.BOOKSHELF);
    putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 1, cz - 2, BLOCK.BOOKSHELF);
    putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 2, cz - 2, BLOCK.TORCH); // rests solidly on bookshelf
  }

  // Grounded porch lantern posts flanking the front door (log pedestal + torch directly on top!)
  putInChunk(world, chunk, baseX, baseZ, cx - 1, cy + 1, cz + hd + 1, pillarMat);
  putInChunk(world, chunk, baseX, baseZ, cx - 1, cy + 2, cz + hd + 1, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 1, cy + 1, cz + hd + 1, pillarMat);
  putInChunk(world, chunk, baseX, baseZ, cx + 1, cy + 2, cz + hd + 1, BLOCK.TORCH);
}

function stampWatchtower(world, chunk, baseX, baseZ, cx, cy, cz) {
  const hw = 2; // 5x5 stone watchtower
  const towerH = 9;
  buildFoundation(world, chunk, baseX, baseZ, cx - hw, cx + hw, cz - hw, cz + hw, cy, BLOCK.COBBLESTONE);
  buildFoundation(world, chunk, baseX, baseZ, cx - 1, cx + 1, cz - hw - 1, cz - hw - 1, cy, BLOCK.COBBLESTONE);

  for (let dy = 1; dy <= towerH; dy++) {
    const wy = cy + dy;
    for (let dz = -hw; dz <= hw; dz++) {
      for (let dx = -hw; dx <= hw; dx++) {
        const onEdge = Math.abs(dx) === hw || Math.abs(dz) === hw;
        const isCorner = Math.abs(dx) === hw && Math.abs(dz) === hw;
        const wx = cx + dx, wz = cz + dz;

        if (!onEdge) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, dy === towerH - 1 ? BLOCK.OAK_PLANKS : BLOCK.AIR);
          continue;
        }
        // Entrance door
        if (dz === -hw && dx === 0 && (dy === 1 || dy === 2)) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.AIR);
          continue;
        }
        // Battlements on top
        if (dy === towerH) {
          if (isCorner || (dx === 0 || dz === 0)) {
            putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.COBBLESTONE);
          } else {
            putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.AIR);
          }
          continue;
        }
        if (isCorner) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.STONE);
        } else if ((dy === 4 || dy === 7) && (dx === 0 || dz === 0)) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.GLASS);
        } else {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.COBBLESTONE);
        }
      }
    }
  }

  // Beacon Glowstone & corner torches at top of watchtower
  putInChunk(world, chunk, baseX, baseZ, cx, cy + towerH, cz, BLOCK.GLOWSTONE);
  putInChunk(world, chunk, baseX, baseZ, cx - hw, cy + towerH + 1, cz - hw, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + hw, cy + towerH + 1, cz + hw, BLOCK.TORCH);
}

/**
 * Stamps any village buildings overlapping this chunk, plus cobblestone paths connecting them!
 */
export function stampStructuresInChunk(world, chunk, seaLevel) {
  const baseX = chunk.cx * 16;
  const baseZ = chunk.cz * 16;
  const rx = Math.floor((baseX + 8) / VILLAGE_GRID);
  const rz = Math.floor((baseZ + 8) / VILLAGE_GRID);

  // Check current and adjacent regions in case a village straddles region borders
  for (let drz = -1; drz <= 1; drz++) {
    for (let drx = -1; drx <= 1; drx++) {
      const village = getVillageInRegion(world, rx + drx, rz + drz, seaLevel);
      if (!village) continue;

      // Bounding box early-out (~24 blocks around village center)
      if (baseX + 16 < village.x - 24 || baseX > village.x + 24 ||
          baseZ + 16 < village.z - 24 || baseZ > village.z + 24) {
        continue;
      }

      // Cobblestone cross paths radiating from central well
      for (let d = -10; d <= 10; d++) {
        for (let w = -1; w <= 1; w++) {
          const px1 = village.x + d, pz1 = village.z + w;
          if (px1 >= baseX && px1 < baseX + 16 && pz1 >= baseZ && pz1 < baseZ + 16) {
            const ph = world.getTerrainHeight(px1, pz1);
            if (ph > seaLevel) {
              putInChunk(world, chunk, baseX, baseZ, px1, ph, pz1, BLOCK.COBBLESTONE);
              for (let cy = 1; cy <= 4; cy++) {
                putInChunk(world, chunk, baseX, baseZ, px1, ph + cy, pz1, BLOCK.AIR);
              }
            }
          }
          const px2 = village.x + w, pz2 = village.z + d;
          if (px2 >= baseX && px2 < baseX + 16 && pz2 >= baseZ && pz2 < baseZ + 16) {
            const ph = world.getTerrainHeight(px2, pz2);
            if (ph > seaLevel) {
              putInChunk(world, chunk, baseX, baseZ, px2, ph, pz2, BLOCK.COBBLESTONE);
              for (let cy = 1; cy <= 4; cy++) {
                putInChunk(world, chunk, baseX, baseZ, px2, ph + cy, pz2, BLOCK.AIR);
              }
            }
          }
        }
      }

      // Stamp each building
      for (const b of village.buildings) {
        if (b.type === 'well') {
          stampWell(world, chunk, baseX, baseZ, b.x, b.y, b.z);
        } else if (b.type === 'house') {
          stampHouse(world, chunk, baseX, baseZ, b.x, b.y, b.z, false);
        } else if (b.type === 'library') {
          stampHouse(world, chunk, baseX, baseZ, b.x, b.y, b.z, true);
        } else if (b.type === 'tower') {
          stampWatchtower(world, chunk, baseX, baseZ, b.x, b.y, b.z);
        }
      }
    }
  }
}
