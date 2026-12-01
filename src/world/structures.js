// Procedural Village & Explorable Landmark Structure Generator (seamlessly stamped across chunk boundaries)
import { BLOCK } from './blocks.js';
import { hash2D } from '../math/noise.js';

const VILLAGE_GRID = 128;  // One potential village per 128x128 region
const LANDMARK_GRID = 96;  // One explorable wild landmark per 96x96 region

export const LANDMARK_INFO = {
  desert_pyramid: { name: '沙漠金字塔神廟', icon: '🏜️', radius: 11 },
  ruined_portal:  { name: '古代黑曜石遺跡', icon: '🟣', radius: 8 },
  lighthouse:     { name: '海濱燈塔',       icon: '🗼', radius: 8 },
  cabin:          { name: '森林獵人木屋',   icon: '🏕️', radius: 8 },
  fortress:       { name: '古代石造堡壘',   icon: '🏰', radius: 10 },
  snow_shrine:    { name: '雪嶺冰晶神殿',   icon: '❄️', radius: 9 },
};

/**
 * Fast check whether world coordinate (wx, wz) lies within any village or wild landmark clearing.
 * Prevents trees, cacti, and cave mouths from spawning inside buildings!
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
  // Also protect wild explorable landmarks from trees & caves
  const lrx = Math.floor(wx / LANDMARK_GRID);
  const lrz = Math.floor(wz / LANDMARK_GRID);
  for (let drz = -1; drz <= 1; drz++) {
    for (let drx = -1; drx <= 1; drx++) {
      const lm = getLandmarkInRegion(world, lrx + drx, lrz + drz, seaLevel);
      if (!lm) continue;
      const lr = (LANDMARK_INFO[lm.type]?.radius || 9) + 3;
      const dx = wx - lm.x;
      const dz = wz - lm.z;
      if (dx * dx + dz * dz <= lr * lr) return true;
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

  // 2. Diverse village buildings: House, Blacksmith Forge, Library, Watchtower & Glass Greenhouse!
  const variantRoll = hash2D(rx, rz, world.seed + 953);
  const offsets = [
    { dx: 11, dz: -2, type: 'house', style: 0 },
    { dx: -11, dz: 2, type: variantRoll < 0.55 ? 'blacksmith' : 'house', style: 1 },
    { dx: 0, dz: -12, type: 'library', style: 2 },
    { dx: -2, dz: 12, type: 'tower', style: 0 },
    { dx: 11, dz: 10, type: 'greenhouse', style: 0 },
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
 * Village Blacksmith Forge: stone & brick smithy with glowing forge chimney, crafting table, ore piles & bed.
 */
function stampBlacksmith(world, chunk, baseX, baseZ, cx, cy, cz) {
  const hw = 4, hd = 3, wallH = 4;
  buildFoundation(world, chunk, baseX, baseZ, cx - hw, cx + hw, cz - hd, cz + hd, cy, BLOCK.COBBLESTONE);
  buildFoundation(world, chunk, baseX, baseZ, cx - 2, cx + 2, cz + hd + 1, cz + hd + 1, cy, BLOCK.COBBLESTONE);

  for (let dz = -hd - 1; dz <= hd + 1; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= wallH + 4; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  for (let dz = -hd; dz <= hd; dz++) {
    for (let dx = -hw; dx <= hw; dx++) {
      const wx = cx + dx, wz = cz + dz;
      putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, BLOCK.COBBLESTONE);
      const isLeftPorch = dx < -1;
      if (isLeftPorch) {
        // Open-air forge porch on the left with log pillars & overhang roof
        if (dx === -hw && Math.abs(dz) === hd) {
          for (let dy = 1; dy <= wallH; dy++) putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, BLOCK.OAK_LOG);
        }
        putInChunk(world, chunk, baseX, baseZ, wx, cy + wallH + 1, wz, BLOCK.COBBLESTONE);
        continue;
      }

      const onX = dx === -1 || dx === hw;
      const onZ = Math.abs(dz) === hd;
      const isCorner = onX && onZ;
      const isWall = onX || onZ;
      for (let dy = 1; dy <= wallH; dy++) {
        if (!isWall) continue;
        // Doorway on +Z
        if (dz === hd && dx === 1 && (dy === 1 || dy === 2)) continue;
        if (isCorner) {
          putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, BLOCK.STONE);
        } else if (dy === 2 && ((dx === hw && dz === 0) || (dz === -hd && dx === 1))) {
          putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, BLOCK.GLASS);
        } else {
          putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, dy === 1 ? BLOCK.COBBLESTONE : BLOCK.OAK_PLANKS);
        }
      }
      putInChunk(world, chunk, baseX, baseZ, wx, cy + wallH + 1, wz, BLOCK.COBBLESTONE);
    }
  }

  // Glowing brick forge & tall chimney on the open porch
  for (let dy = 1; dy <= wallH + 3; dy++) {
    putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + dy, cz - 2, BLOCK.BRICKS);
    putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + dy, cz - 2, BLOCK.BRICKS);
  }
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 1, cz - 1, BLOCK.GLOWSTONE); // Forge hearth
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 1, cz - 1, BLOCK.IRON_ORE);  // Raw ore to smelt
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 1, cz + 1, BLOCK.COAL_ORE);  // Coal stockpile
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 1, cz + 1, BLOCK.CRAFTING_TABLE);
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 2, cz + 1, BLOCK.TORCH);

  // Interior workshop: Crafting table, Bed, Gold ingot display & torch
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 1, cz - 2, BLOCK.CRAFTING_TABLE);
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 2, cz - 2, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 1, cz + 1, BLOCK.BED);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 1, cz - 2, BLOCK.GOLD_BLOCK);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 1, cz + hd + 1, BLOCK.OAK_LOG);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 2, cz + hd + 1, BLOCK.TORCH);
}

/**
 * Village Glass Greenhouse: timber-framed glass conservatory with indoor irrigation canal, flowers & glowstone lamps.
 */
function stampGreenhouse(world, chunk, baseX, baseZ, cx, cy, cz) {
  const hw = 3, hd = 4, wallH = 3;
  buildFoundation(world, chunk, baseX, baseZ, cx - hw, cx + hw, cz - hd, cz + hd, cy, BLOCK.COBBLESTONE);

  for (let dz = -hd - 1; dz <= hd + 1; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= wallH + 3; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  for (let dz = -hd; dz <= hd; dz++) {
    for (let dx = -hw; dx <= hw; dx++) {
      const wx = cx + dx, wz = cz + dz;
      const onX = Math.abs(dx) === hw;
      const onZ = Math.abs(dz) === hd;
      const isCorner = onX && onZ;
      const isWall = onX || onZ;

      if (!isWall) {
        if (dx === 0 && Math.abs(dz) <= 2) {
          putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, BLOCK.WATER);
        } else if (Math.abs(dx) === 2 && Math.abs(dz) <= 2) {
          putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, BLOCK.GRASS);
          putInChunk(world, chunk, baseX, baseZ, wx, cy + 1, wz, (dx + dz) % 2 === 0 ? BLOCK.FLOWER_RED : BLOCK.FLOWER_YELLOW);
        } else {
          putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, BLOCK.OAK_PLANKS);
        }
      } else {
        putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, BLOCK.OAK_LOG);
        for (let dy = 1; dy <= wallH; dy++) {
          if (dz === hd && dx === 0 && (dy === 1 || dy === 2)) continue;
          if (isCorner) {
            putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, BLOCK.OAK_LOG);
          } else {
            putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, dy === 1 ? BLOCK.OAK_PLANKS : BLOCK.GLASS);
          }
        }
      }
      // Glass dome roof
      putInChunk(world, chunk, baseX, baseZ, wx, cy + wallH + 1, wz, isWall ? BLOCK.OAK_PLANKS : BLOCK.GLASS);
    }
  }
  putInChunk(world, chunk, baseX, baseZ, cx, cy + wallH + 1, cz, BLOCK.GLOWSTONE);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 1, cz - 3, BLOCK.CRAFTING_TABLE);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 2, cz - 3, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 1, cz - 3, BLOCK.OAK_LOG);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 2, cz - 3, BLOCK.TORCH);
}

// ============================================================================
// WILD EXPLORABLE LANDMARK SYSTEM (6 Distinct Biome / Adventure Structures!)
// ============================================================================

const WILD_LANDMARK_TYPES = [
  'desert_pyramid',
  'ruined_portal',
  'lighthouse',
  'cabin',
  'fortress',
  'snow_shrine',
];

function isNearAnyVillageOnly(world, wx, wz, seaLevel, minDist = 34) {
  const rx = Math.floor(wx / VILLAGE_GRID);
  const rz = Math.floor(wz / VILLAGE_GRID);
  const r2 = minDist * minDist;
  for (let drz = -1; drz <= 1; drz++) {
    for (let drx = -1; drx <= 1; drx++) {
      const v = getVillageInRegion(world, rx + drx, rz + drz, seaLevel);
      if (!v) continue;
      if ((wx - v.x) ** 2 + (wz - v.z) ** 2 <= r2) return true;
    }
  }
  return false;
}

/**
 * Deterministically computes an explorable wild landmark in region (lrx, lrz).
 * Guarantees varied landmarks near the starting area so players can discover & explore right away!
 */
export function getLandmarkInRegion(world, lrx, lrz, seaLevel) {
  if (!world._landmarkCache) world._landmarkCache = new Map();
  const cacheKey = ((lrx & 0xFFFF) << 16) | (lrz & 0xFFFF);
  if (world._landmarkCache.has(cacheKey)) {
    return world._landmarkCache.get(cacheKey);
  }

  // Keep spawn & starter village region (0, 0) uncluttered except outer corner
  const isStarterRing = Math.abs(lrx) <= 1 && Math.abs(lrz) <= 1 && !(lrx === 0 && lrz === 0);
  if (!isStarterRing) {
    const roll = hash2D(lrx, lrz, world.seed + 2311);
    if (roll > 0.62) {
      world._landmarkCache.set(cacheKey, null);
      return null;
    }
  }

  let lx, lz, ly;
  let found = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    const ox = 16 + Math.floor(hash2D(lrx + attempt * 7, lrz, world.seed + 2333) * (LANDMARK_GRID - 32));
    const oz = 16 + Math.floor(hash2D(lrx, lrz + attempt * 11, world.seed + 2357) * (LANDMARK_GRID - 32));
    const tx = lrx * LANDMARK_GRID + ox;
    const tz = lrz * LANDMARK_GRID + oz;
    const th = world.getTerrainHeight(tx, tz);
    if (th <= seaLevel || th >= 44) continue;
    if (isNearAnyVillageOnly(world, tx, tz, seaLevel, 34)) continue;
    lx = tx; lz = tz; ly = th;
    found = true;
    break;
  }

  if (!found) {
    world._landmarkCache.set(cacheKey, null);
    return null;
  }

  // Pick landmark type based on biome/elevation or deterministic starter-ring variety
  let type;
  const temp = world.biomeNoise.fbm2D(lx * 0.007 + 400, lz * 0.007 - 300, 2);
  if (isStarterRing) {
    // Guarantee diverse showcase of all 6 landmark types around the starting world!
    const ringIdx = ((lrx + 1) * 3 + (lrz + 1)) % WILD_LANDMARK_TYPES.length;
    type = WILD_LANDMARK_TYPES[ringIdx];
  } else if (ly >= 34) {
    type = 'snow_shrine';
  } else if (temp > 0.22 && ly < 32) {
    type = 'desert_pyramid';
  } else if (ly <= seaLevel + 3) {
    type = 'lighthouse';
  } else {
    const pick = Math.floor(hash2D(lx, lz, world.seed + 2399) * WILD_LANDMARK_TYPES.length);
    type = WILD_LANDMARK_TYPES[pick];
  }

  const info = LANDMARK_INFO[type];
  const result = {
    x: lx,
    y: ly,
    z: lz,
    type,
    name: info.name,
    icon: info.icon,
    radius: info.radius,
  };
  world._landmarkCache.set(cacheKey, result);
  return result;
}

/**
 * Returns all nearby wild landmarks within `rangeRegions` sorted by distance from (px, pz).
 */
export function getNearbyLandmarks(world, px, pz, seaLevel, rangeRegions = 2) {
  const lrx = Math.floor(px / LANDMARK_GRID);
  const lrz = Math.floor(pz / LANDMARK_GRID);
  const out = [];
  for (let dz = -rangeRegions; dz <= rangeRegions; dz++) {
    for (let dx = -rangeRegions; dx <= rangeRegions; dx++) {
      const lm = getLandmarkInRegion(world, lrx + dx, lrz + dz, seaLevel);
      if (!lm) continue;
      out.push({
        ...lm,
        dist2: (lm.x - px) ** 2 + (lm.z - pz) ** 2,
      });
    }
  }
  out.sort((a, b) => a.dist2 - b.dist2);
  return out;
}

/**
 * 1. Desert Pyramid Temple: stepped sandstone/brick pyramid with entrance colonnade & hidden subterranean treasure chamber!
 */
function stampDesertPyramid(world, chunk, baseX, baseZ, cx, cy, cz) {
  const baseR = 6; // 13x13 footprint
  buildFoundation(world, chunk, baseX, baseZ, cx - baseR, cx + baseR, cz - baseR, cz + baseR, cy, BLOCK.SAND);

  // Clear above
  for (let dz = -baseR - 1; dz <= baseR + 1; dz++) {
    for (let dx = -baseR - 1; dx <= baseR + 1; dx++) {
      for (let dy = 1; dy <= 10; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  // Stepped pyramid shell (hollow interior hall)
  for (let step = 0; step <= baseR; step++) {
    const r = baseR - step;
    const wy = cy + 1 + step;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const onOuter = Math.abs(dx) === r || Math.abs(dz) === r;
        if (!onOuter && step < baseR) continue;
        // Entrance arch facing +Z
        if (dz === r && Math.abs(dx) <= 1 && step <= 2) continue;
        const isTrim = (step === 2 && (Math.abs(dx) === r || Math.abs(dz) === r) && (dx + dz) % 2 === 0) || step === baseR;
        putInChunk(world, chunk, baseX, baseZ, cx + dx, wy, cz + dz, isTrim ? BLOCK.BRICKS : BLOCK.SAND);
      }
    }
  }
  // Golden capstone & beacon
  putInChunk(world, chunk, baseX, baseZ, cx, cy + baseR + 1, cz, BLOCK.GOLD_BLOCK);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + baseR + 2, cz, BLOCK.GLOWSTONE);

  // Interior floor & glowing altar + entrance torches
  for (let dz = -baseR + 1; dz <= baseR - 1; dz++) {
    for (let dx = -baseR + 1; dx <= baseR - 1; dx++) {
      const isCenter = Math.abs(dx) <= 1 && Math.abs(dz) <= 1;
      putInChunk(world, chunk, baseX, baseZ, cx + dx, cy, cz + dz, isCenter ? BLOCK.BRICKS : BLOCK.SAND);
    }
  }
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 1, cz + baseR + 1, BLOCK.BRICKS);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 2, cz + baseR + 1, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 1, cz + baseR + 1, BLOCK.BRICKS);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 2, cz + baseR + 1, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 1, cz - 3, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 1, cz - 3, BLOCK.TORCH);

  // Hidden underground treasure vault (dig through center bricks to discover!)
  if (cy >= 8) {
    for (let dy = -4; dy <= -1; dy++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const isWall = Math.abs(dx) === 2 || Math.abs(dz) === 2 || dy === -4;
          putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, isWall ? BLOCK.COBBLESTONE : BLOCK.AIR);
        }
      }
    }
    // Vault treasure + classic hidden TNT under center!
    putInChunk(world, chunk, baseX, baseZ, cx - 1, cy - 3, cz - 1, BLOCK.GOLD_BLOCK);
    putInChunk(world, chunk, baseX, baseZ, cx + 1, cy - 3, cz - 1, BLOCK.DIAMOND_ORE);
    putInChunk(world, chunk, baseX, baseZ, cx - 1, cy - 3, cz + 1, BLOCK.IRON_ORE);
    putInChunk(world, chunk, baseX, baseZ, cx + 1, cy - 3, cz + 1, BLOCK.GOLD_BLOCK);
    putInChunk(world, chunk, baseX, baseZ, cx, cy - 3, cz, BLOCK.GLOWSTONE);
    putInChunk(world, chunk, baseX, baseZ, cx, cy - 4, cz, BLOCK.TNT);
  }
}

/**
 * 2. Ancient Ruined Obsidian Portal: towering fractured obsidian gate with gold blocks, glowstone & stone ruins.
 */
function stampRuinedPortal(world, chunk, baseX, baseZ, cx, cy, cz) {
  const r = 4;
  buildFoundation(world, chunk, baseX, baseZ, cx - r, cx + r, cz - r, cz + r, cy, BLOCK.COBBLESTONE);
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = 1; dy <= 9; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
      const d2 = dx * dx + dz * dz;
      if (d2 <= 16) {
        const floorB = (Math.abs(dx) + Math.abs(dz)) % 3 === 0 ? BLOCK.STONE : BLOCK.COBBLESTONE;
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy, cz + dz, floorB);
      }
    }
  }
  // Stepped altar pedestal
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + 1, cz + dz, BLOCK.STONE);
    }
  }
  // Ancient Obsidian Portal frame (5 wide x 7 tall, slightly ruined at top-right)
  for (let dx = -2; dx <= 2; dx++) {
    putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + 2, cz, BLOCK.OBSIDIAN);
    if (dx !== 2) putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + 8, cz, BLOCK.OBSIDIAN);
  }
  for (let dy = 3; dy <= 7; dy++) {
    putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + dy, cz, BLOCK.OBSIDIAN);
    if (dy <= 6) putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + dy, cz, BLOCK.OBSIDIAN);
  }
  // Glowing dimensional core & gold treasure accents
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 8, cz, BLOCK.GOLD_BLOCK);
  putInChunk(world, chunk, baseX, baseZ, cx - 1, cy + 8, cz, BLOCK.GOLD_BLOCK);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 2, cz, BLOCK.GLOWSTONE);
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 1, cz + 2, BLOCK.GOLD_BLOCK);
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 1, cz - 2, BLOCK.CRAFTING_TABLE);
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 2, cz + 2, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 2, cz - 2, BLOCK.TORCH);
}

/**
 * 3. Coastal Lighthouse: tall red-and-white striped tower with interior climbable steps & 360° glass beacon room!
 */
function stampLighthouse(world, chunk, baseX, baseZ, cx, cy, cz) {
  const hw = 2;
  const towerH = 14;
  buildFoundation(world, chunk, baseX, baseZ, cx - hw - 1, cx + hw + 1, cz - hw - 1, cz + hw + 1, cy, BLOCK.COBBLESTONE);

  for (let dz = -hw - 1; dz <= hw + 1; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= towerH + 4; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  for (let dy = 1; dy <= towerH; dy++) {
    const wy = cy + dy;
    const isLanternRoom = dy >= towerH - 2 && dy <= towerH - 1;
    const stripeMat = Math.floor((dy - 1) / 2) % 2 === 0 ? BLOCK.BRICKS : BLOCK.SNOW;

    for (let dz = -hw; dz <= hw; dz++) {
      for (let dx = -hw; dx <= hw; dx++) {
        const onEdge = Math.abs(dx) === hw || Math.abs(dz) === hw;
        const isCorner = Math.abs(dx) === hw && Math.abs(dz) === hw;
        const wx = cx + dx, wz = cz + dz;

        if (dy === towerH) {
          // Conical red roof cap
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.BRICKS);
          continue;
        }
        if (!onEdge) {
          if (dy === towerH - 3) {
            // Observation deck floor (leave hatch at -1,-1)
            if (!(dx === -1 && dz === -1)) putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.OAK_PLANKS);
          } else if (isLanternRoom && dx === 0 && dz === 0) {
            putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, BLOCK.GLOWSTONE);
          }
          continue;
        }
        // Entrance door at ground level (+Z)
        if (dz === hw && dx === 0 && (dy === 1 || dy === 2)) continue;
        if (isLanternRoom) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, isCorner ? BLOCK.OAK_LOG : BLOCK.GLASS);
        } else {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, stripeMat);
        }
      }
    }
    // Interior spiral step blocks along inner perimeter so players can jump all the way to the top!
    if (dy >= 1 && dy <= towerH - 3) {
      const phase = dy % 4;
      const sx = phase === 0 ? 1 : phase === 1 ? 1 : phase === 2 ? -1 : -1;
      const sz = phase === 0 ? 1 : phase === 1 ? -1 : phase === 2 ? -1 : 1;
      putInChunk(world, chunk, baseX, baseZ, cx + sx, wy, cz + sz, BLOCK.OAK_PLANKS);
    }
  }
  // Roof spire
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + towerH + 1, cz + dz, BLOCK.BRICKS);
    }
  }
  putInChunk(world, chunk, baseX, baseZ, cx, cy + towerH + 2, cz, BLOCK.GLOWSTONE);
  // Porch torches
  putInChunk(world, chunk, baseX, baseZ, cx - 1, cy + 1, cz + hw + 1, BLOCK.OAK_LOG);
  putInChunk(world, chunk, baseX, baseZ, cx - 1, cy + 2, cz + hw + 1, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 1, cy + 1, cz + hw + 1, BLOCK.OAK_LOG);
  putInChunk(world, chunk, baseX, baseZ, cx + 1, cy + 2, cz + hw + 1, BLOCK.TORCH);
}

/**
 * 4. Forest Hunter / Explorer Cabin: raised wooden stilt cabin with deck, bed, crafting table, bookshelf & camp lantern.
 */
function stampCabin(world, chunk, baseX, baseZ, cx, cy, cz) {
  const hw = 3, hd = 3;
  const deckY = cy + 2;
  buildFoundation(world, chunk, baseX, baseZ, cx - hw, cx + hw, cz - hd, cz + hd + 2, cy, BLOCK.DIRT);

  for (let dz = -hd - 1; dz <= hd + 3; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= 9; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  // Stilts at corners + front steps
  const stilts = [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [-hw, hd + 2], [hw, hd + 2]];
  for (const [sx, sz] of stilts) {
    putInChunk(world, chunk, baseX, baseZ, cx + sx, cy + 1, cz + sz, BLOCK.OAK_LOG);
    putInChunk(world, chunk, baseX, baseZ, cx + sx, cy + 2, cz + sz, BLOCK.OAK_LOG);
  }
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 1, cz + hd + 3, BLOCK.OAK_PLANKS);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 2, cz + hd + 2, BLOCK.OAK_PLANKS);

  // Deck & cabin walls
  for (let dz = -hd; dz <= hd + 2; dz++) {
    for (let dx = -hw; dx <= hw; dx++) {
      putInChunk(world, chunk, baseX, baseZ, cx + dx, deckY, cz + dz, BLOCK.OAK_PLANKS);
      if (dz > hd) continue;
      const onX = Math.abs(dx) === hw;
      const onZ = Math.abs(dz) === hd;
      const isCorner = onX && onZ;
      if (!onX && !onZ) continue;
      for (let dy = 1; dy <= 3; dy++) {
        if (dz === hd && dx === 0 && (dy === 1 || dy === 2)) continue;
        if (isCorner) {
          putInChunk(world, chunk, baseX, baseZ, cx + dx, deckY + dy, cz + dz, BLOCK.OAK_LOG);
        } else if (dy === 2 && (dx === 0 || dz === 0)) {
          putInChunk(world, chunk, baseX, baseZ, cx + dx, deckY + dy, cz + dz, BLOCK.GLASS);
        } else {
          putInChunk(world, chunk, baseX, baseZ, cx + dx, deckY + dy, cz + dz, BLOCK.BIRCH_LOG);
        }
      }
    }
  }
  // Sloped roof
  for (let step = 0; step <= 2; step++) {
    const r = hw + 1 - step;
    for (let dz = -hd - 1 + step; dz <= hd + 2 - step; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, deckY + 4 + step, cz + dz, Math.abs(dx) === r ? BLOCK.OAK_LOG : BLOCK.OAK_PLANKS);
      }
    }
  }
  // Cozy explorer interior
  putInChunk(world, chunk, baseX, baseZ, cx - 2, deckY + 1, cz - 2, BLOCK.CRAFTING_TABLE);
  putInChunk(world, chunk, baseX, baseZ, cx - 1, deckY + 1, cz - 2, BLOCK.BOOKSHELF);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, deckY + 2, cz - 2, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, deckY + 1, cz - 1, BLOCK.BED);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, deckY + 1, cz + hd + 2, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, deckY + 1, cz + hd + 2, BLOCK.TORCH);
}

/**
 * 5. Ancient Stone Fortress Ruins: 11x11 walled keep with 4 corner towers, battlements & central gold-obsidian monument.
 */
function stampFortress(world, chunk, baseX, baseZ, cx, cy, cz) {
  const r = 5; // 11x11
  buildFoundation(world, chunk, baseX, baseZ, cx - r, cx + r, cz - r, cz + r, cy, BLOCK.COBBLESTONE);
  for (let dz = -r - 1; dz <= r + 1; dz++) {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let dy = 1; dy <= 9; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const wx = cx + dx, wz = cz + dz;
      putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, (dx + dz) % 2 === 0 ? BLOCK.COBBLESTONE : BLOCK.STONE);
      const onOuter = Math.abs(dx) === r || Math.abs(dz) === r;
      const inCornerTower = Math.abs(dx) >= r - 1 && Math.abs(dz) >= r - 1;

      if (inCornerTower) {
        for (let dy = 1; dy <= 6; dy++) {
          const isTop = dy === 6;
          if (isTop && Math.abs(dx) === r - 1 && Math.abs(dz) === r - 1) continue;
          putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, Math.abs(dx) === r && Math.abs(dz) === r ? BLOCK.STONE : BLOCK.COBBLESTONE);
        }
      } else if (onOuter) {
        // Gateways on +Z and -Z
        if (Math.abs(dx) <= 1 && Math.abs(dz) === r) {
          putInChunk(world, chunk, baseX, baseZ, wx, cy + 4, wz, BLOCK.STONE);
          continue;
        }
        for (let dy = 1; dy <= 4; dy++) {
          if (dy === 4 && (dx + dz) % 2 !== 0) continue; // Battlement crenels
          putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, BLOCK.COBBLESTONE);
        }
      }
    }
  }

  // Central Obsidian + Gold monument & explorer workbench
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 1, cz, BLOCK.OBSIDIAN);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 2, cz, BLOCK.GOLD_BLOCK);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 3, cz, BLOCK.GLOWSTONE);
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 1, cz - 3, BLOCK.CRAFTING_TABLE);
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 1, cz - 3, BLOCK.IRON_ORE);
  putInChunk(world, chunk, baseX, baseZ, cx + 3, cy + 1, cz - 2, BLOCK.COAL_ORE);
  putInChunk(world, chunk, baseX, baseZ, cx - 3, cy + 1, cz + 3, BLOCK.BED);
  // Corner tower torches
  putInChunk(world, chunk, baseX, baseZ, cx - r, cy + 7, cz - r, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + r, cy + 7, cz - r, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx - r, cy + 7, cz + r, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + r, cy + 7, cz + r, BLOCK.TORCH);
}

/**
 * 6. Snow Ridge Crystal Shrine: luminous snow & glass temple with diamond-ore & glowstone altar.
 */
function stampSnowShrine(world, chunk, baseX, baseZ, cx, cy, cz) {
  const r = 4; // 9x9
  buildFoundation(world, chunk, baseX, baseZ, cx - r, cx + r, cz - r, cz + r, cy, BLOCK.STONE);
  for (let dz = -r - 1; dz <= r + 1; dz++) {
    for (let dx = -r - 1; dx <= r + 1; dx++) {
      for (let dy = 1; dy <= 8; dy++) {
        putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + dy, cz + dz, BLOCK.AIR);
      }
    }
  }

  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const wx = cx + dx, wz = cz + dz;
      const isCorner = Math.abs(dx) === r && Math.abs(dz) === r;
      const isInnerPillar = Math.abs(dx) === 3 && Math.abs(dz) === 3;
      putInChunk(world, chunk, baseX, baseZ, wx, cy, wz, (Math.abs(dx) <= 2 && Math.abs(dz) <= 2) ? BLOCK.SNOW : BLOCK.STONE);

      if (isCorner || isInnerPillar) {
        const h = isCorner ? 5 : 6;
        for (let dy = 1; dy <= h; dy++) {
          putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, dy % 2 === 0 ? BLOCK.GLASS : BLOCK.SNOW);
        }
      }
    }
  }
  // Glass & snow canopy roof
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      const isEdge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
      putInChunk(world, chunk, baseX, baseZ, cx + dx, cy + 6, cz + dz, isEdge ? BLOCK.SNOW : BLOCK.GLASS);
    }
  }
  // Crystal sanctum altar
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 1, cz, BLOCK.GOLD_BLOCK);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 2, cz, BLOCK.DIAMOND_ORE);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 3, cz, BLOCK.GLOWSTONE);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 1, cz, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, cy + 1, cz, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 1, cz - 2, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx, cy + 1, cz + 2, BLOCK.TORCH);
}

/**
 * Stamps any village buildings & wild explorable landmarks overlapping this chunk!
 */
export function stampStructuresInChunk(world, chunk, seaLevel) {
  const baseX = chunk.cx * 16;
  const baseZ = chunk.cz * 16;
  const rx = Math.floor((baseX + 8) / VILLAGE_GRID);
  const rz = Math.floor((baseZ + 8) / VILLAGE_GRID);

  // 1. Check current and adjacent village regions
  for (let drz = -1; drz <= 1; drz++) {
    for (let drx = -1; drx <= 1; drx++) {
      const village = getVillageInRegion(world, rx + drx, rz + drz, seaLevel);
      if (!village) continue;

      // Bounding box early-out (~26 blocks around village center)
      if (baseX + 16 < village.x - 26 || baseX > village.x + 26 ||
          baseZ + 16 < village.z - 26 || baseZ > village.z + 26) {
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

      // Stamp each village building
      for (const b of village.buildings) {
        if (b.type === 'well') {
          stampWell(world, chunk, baseX, baseZ, b.x, b.y, b.z);
        } else if (b.type === 'house') {
          stampHouse(world, chunk, baseX, baseZ, b.x, b.y, b.z, false);
        } else if (b.type === 'library') {
          stampHouse(world, chunk, baseX, baseZ, b.x, b.y, b.z, true);
        } else if (b.type === 'tower') {
          stampWatchtower(world, chunk, baseX, baseZ, b.x, b.y, b.z);
        } else if (b.type === 'blacksmith') {
          stampBlacksmith(world, chunk, baseX, baseZ, b.x, b.y, b.z);
        } else if (b.type === 'greenhouse') {
          stampGreenhouse(world, chunk, baseX, baseZ, b.x, b.y, b.z);
        }
      }
    }
  }

  // 2. Check current and adjacent wild landmark regions (96x96 grid)
  const lrx = Math.floor((baseX + 8) / LANDMARK_GRID);
  const lrz = Math.floor((baseZ + 8) / LANDMARK_GRID);
  for (let drz = -1; drz <= 1; drz++) {
    for (let drx = -1; drx <= 1; drx++) {
      const lm = getLandmarkInRegion(world, lrx + drx, lrz + drz, seaLevel);
      if (!lm) continue;

      const pad = lm.radius + 2;
      if (baseX + 16 < lm.x - pad || baseX > lm.x + pad ||
          baseZ + 16 < lm.z - pad || baseZ > lm.z + pad) {
        continue;
      }

      if (lm.type === 'desert_pyramid') {
        stampDesertPyramid(world, chunk, baseX, baseZ, lm.x, lm.y, lm.z);
      } else if (lm.type === 'ruined_portal') {
        stampRuinedPortal(world, chunk, baseX, baseZ, lm.x, lm.y, lm.z);
      } else if (lm.type === 'lighthouse') {
        stampLighthouse(world, chunk, baseX, baseZ, lm.x, lm.y, lm.z);
      } else if (lm.type === 'cabin') {
        stampCabin(world, chunk, baseX, baseZ, lm.x, lm.y, lm.z);
      } else if (lm.type === 'fortress') {
        stampFortress(world, chunk, baseX, baseZ, lm.x, lm.y, lm.z);
      } else if (lm.type === 'snow_shrine') {
        stampSnowShrine(world, chunk, baseX, baseZ, lm.x, lm.y, lm.z);
      }
    }
  }
}
