// Procedural Village & Explorable Landmark Structure Generator (seamlessly stamped across chunk boundaries)
import { BLOCK } from './blocks.js';
import { hash2D } from '../math/noise.js';

export const VILLAGE_GRID = 224;  // Larger spacing & lower spawn frequency for rewarding exploration
export const LANDMARK_GRID = 176; // Sparser wild landmarks across the world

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
export function isInsideAnyVillage(world, wx, wz, seaLevel, radius = 42) {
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
    // Starter large village placed reliably inside positive (0, 0) region (~42-56 blocks from origin)
    let best = null;
    for (let deg = 12; deg <= 78; deg += 11) {
      const rad = (deg * Math.PI) / 180;
      const cx = Math.round(Math.cos(rad) * 44) + 18;
      const cz = Math.round(Math.sin(rad) * 44) + 18;
      const h = world.getTerrainHeight(cx, cz);
      if (h > seaLevel + 1 && h < 33) {
        best = { x: cx, z: cz, y: h };
        break;
      }
    }
    if (!best) {
      const h = Math.max(seaLevel + 2, world.getTerrainHeight(48, 48));
      best = { x: 48, z: 48, y: h };
    }
    vx = best.x;
    vz = best.z;
  } else {
    // Lower village generation probability (26% per 224x224 region)
    const roll = hash2D(rx, rz, world.seed + 901);
    if (roll > 0.26) {
      world._villageCache.set(cacheKey, null);
      return null;
    }
    vx = rx * VILLAGE_GRID + 44 + Math.floor(hash2D(rx, rz, world.seed + 911) * (VILLAGE_GRID - 88));
    vz = rz * VILLAGE_GRID + 44 + Math.floor(hash2D(rx, rz, world.seed + 929) * (VILLAGE_GRID - 88));
    const h = world.getTerrainHeight(vx, vz);
    if (h <= seaLevel + 1 || h >= 34) {
      world._villageCache.set(cacheKey, null);
      return null;
    }
  }

  const centerY = world.getTerrainHeight(vx, vz);
  const buildings = [];

  // 1. Central Village Well
  buildings.push({
    type: 'well', x: vx, y: centerY, z: vz,
    minX: vx - 3, maxX: vx + 3, minZ: vz - 3, maxZ: vz + 3,
  });

  // Building footprint dimensions in local coords (front door always at +Z):
  const getBuildingDims = (bType) => {
    if (bType === 'blacksmith') return { hw: 4, hd: 3, frontOffset: 3, doorLocalX: 1 };
    if (bType === 'greenhouse') return { hw: 3, hd: 4, frontOffset: 4, doorLocalX: 0 };
    if (bType === 'tower')      return { hw: 2, hd: 2, frontOffset: 2, doorLocalX: 0 };
    return { hw: 3, hd: 3, frontOffset: 3, doorLocalX: 0 }; // house, library
  };

  // 2. Expanded Village Layout (±24 cross avenues + end-caps) with Road-Locked Plots!
  // Every single plot is strictly outside both main avenues and explicitly faces the road right in front of it:
  // - kind 'ew': roadside along East-West avenue (z = vz), faces +Z (0) from north side or -Z (2) from south side
  // - kind 'ns': roadside along North-South avenue (x = vx), faces +X (1) from west side or -X (3) from east side
  // - kind 'endcap': terminates an avenue at ±24 and faces STRAIGHT back down the avenue toward the well!
  const candidatePlots = [
    // Roadside along East-West avenue (inner + outer, north & south)
    { kind: 'ew', along:  11, side: -1 },
    { kind: 'ew', along:  11, side:  1 },
    { kind: 'ew', along: -11, side: -1 },
    { kind: 'ew', along: -11, side:  1 },
    { kind: 'ew', along:  21, side: -1 },
    { kind: 'ew', along:  21, side:  1 },
    { kind: 'ew', along: -21, side: -1 },
    { kind: 'ew', along: -21, side:  1 },
    // Roadside along North-South avenue (inner + outer, west & east)
    { kind: 'ns', along: -11, side: -1 },
    { kind: 'ns', along: -11, side:  1 },
    { kind: 'ns', along:  11, side: -1 },
    { kind: 'ns', along:  11, side:  1 },
    { kind: 'ns', along: -20, side: -1 },
    { kind: 'ns', along: -20, side:  1 },
    { kind: 'ns', along:  20, side: -1 },
    { kind: 'ns', along:  20, side:  1 },
    // Avenue end-caps facing straight back down the road toward the central well
    { kind: 'endcap', axis: 'ns', side: -1 }, // North end -> faces +Z (0)
    { kind: 'endcap', axis: 'ns', side:  1 }, // South end -> faces -Z (2)
    { kind: 'endcap', axis: 'ew', side: -1 }, // West end  -> faces +X (1)
    { kind: 'endcap', axis: 'ew', side:  1 }, // East end  -> faces -X (3)
  ];

  // Deterministic Fisher-Yates shuffle of candidate plots per village
  const vSeed = world.seed + rx * 73856093 + rz * 19349663;
  const shuffled = candidatePlots.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(hash2D(i, rx * 31 + rz, vSeed + 101) * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  // Pick 7 to 10 non-overlapping random buildings per village so every village feels lively & distinct
  const targetCount = 7 + Math.floor(hash2D(rx, rz, vSeed + 211) * 4);
  const typePool = ['house', 'house', 'blacksmith', 'library', 'greenhouse', 'tower', 'house', 'house', 'library', 'house'];
  let placedCount = 0;

  for (let i = 0; i < shuffled.length && placedCount < targetCount; i++) {
    const plot = shuffled[i];

    // Pick building type FIRST so we know exact footprint (hw, hd, frontOffset, doorLocalX)
    let bType;
    if (placedCount < 5) {
      bType = typePool[placedCount];
    } else {
      const idx = Math.floor(hash2D(i, 3, vSeed + 409) * typePool.length);
      bType = typePool[idx];
    }
    const { hw, hd, frontOffset, doorLocalX } = getBuildingDims(bType);

    let bx, bz, facing, roadTargetX, roadTargetZ;
    const jitterA = Math.floor(hash2D(i, 1, vSeed + 307) * 3) - 1; // -1..+1 along road
    const jitterP = Math.floor(hash2D(i, 2, vSeed + 313) * 3);     // 0..+2 setback away from road

    if (plot.kind === 'ew') {
      // Faces straight toward East-West avenue (z = vz): north side -> +Z (0), south side -> -Z (2)
      facing = plot.side < 0 ? 0 : 2;
      const minAlong = hw + 4;
      const rawAlong = plot.along + jitterA;
      const clampedAlong = rawAlong >= 0
        ? Math.max(minAlong, Math.min(22, rawAlong))
        : -Math.max(minAlong, Math.min(22, -rawAlong));
      const perpDist = frontOffset + 4 + jitterP; // porch ends at >= 3 blocks from z = vz
      bx = vx + clampedAlong;
      bz = vz + plot.side * perpDist;
      const doorWorldX = facing === 0 ? (bx + doorLocalX) : (bx - doorLocalX);
      roadTargetX = doorWorldX;
      roadTargetZ = vz;
    } else if (plot.kind === 'ns') {
      // Faces straight toward North-South avenue (x = vx): west side -> +X (1), east side -> -X (3)
      facing = plot.side < 0 ? 1 : 3;
      const minAlong = hw + 4;
      const rawAlong = plot.along + jitterA;
      const clampedAlong = rawAlong >= 0
        ? Math.max(minAlong, Math.min(22, rawAlong))
        : -Math.max(minAlong, Math.min(22, -rawAlong));
      const perpDist = frontOffset + 4 + jitterP; // porch ends at >= 3 blocks from x = vx
      bx = vx + plot.side * perpDist;
      bz = vz + clampedAlong;
      const doorWorldZ = facing === 1 ? (bz - doorLocalX) : (bz + doorLocalX);
      roadTargetX = vx;
      roadTargetZ = doorWorldZ;
    } else {
      // Avenue end-cap: centered directly on the road with front door facing back toward the central well!
      const outDist = 24 + frontOffset + 3 + (jitterP & 1); // porch sits 2-3 blocks past ±24
      if (plot.axis === 'ns') {
        facing = plot.side < 0 ? 0 : 2; // North end faces +Z (0); South end faces -Z (2)
        bx = facing === 0 ? (vx - doorLocalX) : (vx + doorLocalX);
        bz = vz + plot.side * outDist;
        roadTargetX = vx;
        roadTargetZ = vz + plot.side * 24;
      } else {
        facing = plot.side < 0 ? 1 : 3; // West end faces +X (1); East end faces -X (3)
        bx = vx + plot.side * outDist;
        bz = facing === 1 ? (vz + doorLocalX) : (vz - doorLocalX);
        roadTargetX = vx + plot.side * 24;
        roadTargetZ = vz;
      }
    }

    // Exact world-space AABB including roof eaves & front porch (+1)
    const halfX = (facing === 0 || facing === 2) ? (hw + 1) : (hd + 1);
    const halfZ = (facing === 0 || facing === 2) ? (hd + 1) : (hw + 1);
    const minX = bx - halfX, maxX = bx + halfX;
    const minZ = bz - halfZ, maxZ = bz + halfZ;

    // Guarantee building NEVER overlaps either main cross avenue (±24 x ±1)
    const hitsEW = (minX <= vx + 24 && maxX >= vx - 24 && minZ <= vz + 1 && maxZ >= vz - 1);
    const hitsNS = (minX <= vx + 1  && maxX >= vx - 1  && minZ <= vz + 24 && maxZ >= vz - 24);
    if (hitsEW || hitsNS) continue;

    // Guarantee clean walkable clearance between all buildings (including the central well)
    let overlap = false;
    for (const prev of buildings) {
      if (minX <= prev.maxX + 1 && maxX >= prev.minX - 1 &&
          minZ <= prev.maxZ + 1 && maxZ >= prev.minZ - 1) {
        overlap = true;
        break;
      }
    }
    if (overlap) continue;

    const style = Math.floor(hash2D(i, 4, vSeed + 521) * 3);
    const terrainH = world.getTerrainHeight(bx, bz);
    const inWater = terrainH <= seaLevel;
    const by = Math.max(seaLevel + 1, terrainH);

    buildings.push({
      type: bType, x: bx, y: by, z: bz, style, facing, frontOffset, doorLocalX,
      roadTargetX, roadTargetZ, inWater, minX, maxX, minZ, maxZ,
    });
    placedCount++;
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

// Rotate local building coordinates (front door = +Z) into world (wx, wz) by facing: 0=+Z, 1=+X, 2=-Z, 3=-X
function rotLocalXZ(cx, cz, facing, lx, lz) {
  if (facing === 1) return [cx + lz, cz - lx];
  if (facing === 2) return [cx - lx, cz - lz];
  if (facing === 3) return [cx - lz, cz + lx];
  return [cx + lx, cz + lz];
}

function rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, lx, dy, lz, id) {
  const [wx, wz] = rotLocalXZ(cx, cz, facing, lx, lz);
  putInChunk(world, chunk, baseX, baseZ, wx, cy + dy, wz, id);
}

function rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, lx0, lx1, lz0, lz1, mat = BLOCK.COBBLESTONE) {
  for (let lz = lz0; lz <= lz1; lz++) {
    for (let lx = lx0; lx <= lx1; lx++) {
      const [wx, wz] = rotLocalXZ(cx, cz, facing, lx, lz);
      const clx = wx - baseX;
      const clz = wz - baseZ;
      if (clx < 0 || clx >= 16 || clz < 0 || clz >= 16) continue;
      for (let y = cy; y >= Math.max(1, cy - 8); y--) {
        if (y === cy || chunk.getLocal(clx, y, clz) === BLOCK.AIR || chunk.getLocal(clx, y, clz) === BLOCK.WATER) {
          chunk.setLocal(clx, y, clz, mat);
        }
      }
    }
  }
}

/**
 * Stamps a single road tile at (wx, wz):
 * - On dry land: cobblestone path (or oak planks if `preferPlank`)
 * - Over water (ph <= seaLevel): elevated wooden plank bridge at y = seaLevel + 1 with submerged oak log pilings!
 */
function stampRoadTile(world, chunk, baseX, baseZ, wx, wz, seaLevel, preferPlank = false, isEdge = false) {
  if (wx < baseX || wx >= baseX + 16 || wz < baseZ || wz >= baseZ + 16) return;
  const ph = world.getTerrainHeight(wx, wz);
  if (ph <= seaLevel) {
    const deckY = seaLevel + 1;
    putInChunk(world, chunk, baseX, baseZ, wx, deckY, wz, BLOCK.OAK_PLANKS);
    for (let cy = 1; cy <= 4; cy++) {
      putInChunk(world, chunk, baseX, baseZ, wx, deckY + cy, wz, BLOCK.AIR);
    }
    // Wooden oak log bridge pilings extending down to the lakebed along bridge edges every 4 blocks!
    if (isEdge && ((Math.abs(wx) + Math.abs(wz)) % 4 === 0)) {
      for (let y = deckY - 1; y >= Math.max(1, ph); y--) {
        putInChunk(world, chunk, baseX, baseZ, wx, y, wz, BLOCK.OAK_LOG);
      }
    }
  } else {
    putInChunk(world, chunk, baseX, baseZ, wx, ph, wz, preferPlank ? BLOCK.OAK_PLANKS : BLOCK.COBBLESTONE);
    for (let cy = 1; cy <= 4; cy++) {
      putInChunk(world, chunk, baseX, baseZ, wx, ph + cy, wz, BLOCK.AIR);
    }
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

function stampHouse(world, chunk, baseX, baseZ, cx, cy, cz, isLibrary = false, style = 0, facing = 0) {
  const hw = 3; // 7x7 footprint
  const hd = 3;
  const wallH = 4;
  const wallMat = isLibrary ? BLOCK.BRICKS : (style === 1 ? BLOCK.COBBLESTONE : BLOCK.OAK_PLANKS);
  const pillarMat = (isLibrary || style === 2) ? BLOCK.BIRCH_LOG : BLOCK.OAK_LOG;
  const roofRimMat = style === 2 ? BLOCK.BIRCH_LOG : BLOCK.OAK_LOG;

  // Solid rotated foundation for house + front porch doorstep
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -hw, hw, -hd, hd, BLOCK.COBBLESTONE);
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -1, 1, hd + 1, hd + 1, BLOCK.COBBLESTONE);

  // Clear trees/flora in the porch & perimeter air space
  for (let dz = -hd - 1; dz <= hd + 1; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= wallH + 4; dy++) {
        rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.AIR);
      }
    }
  }

  // Build floor & walls (local front door = +Z, rotated cleanly to face road!)
  for (let dz = -hd; dz <= hd; dz++) {
    for (let dx = -hw; dx <= hw; dx++) {
      const onX = Math.abs(dx) === hw;
      const onZ = Math.abs(dz) === hd;
      const isCorner = onX && onZ;
      const isWall = onX || onZ;

      if (!isWall) {
        rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, 0, dz, BLOCK.OAK_PLANKS);
      }

      for (let dy = 1; dy <= wallH; dy++) {
        if (!isWall) continue;
        if (dz === hd && dx === 0 && (dy === 1 || dy === 2)) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, dy === 1 ? BLOCK.WOOD_DOOR_CLOSED : BLOCK.WOOD_DOOR_TOP_CLOSED);
          continue;
        }
        if (isCorner) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, pillarMat);
        } else if (dy === 2 && (dx === 0 || dz === 0) && !(dz === hd && dx === 0)) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.GLASS);
        } else {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, wallMat);
        }
      }
    }
  }

  // Pitched layered roof
  for (let step = 0; step <= 2; step++) {
    const dy = wallH + 1 + step;
    const rxSpan = hw + 1 - step;
    const rzSpan = hd + 1 - step;
    for (let dz = -rzSpan; dz <= rzSpan; dz++) {
      for (let dx = -rxSpan; dx <= rxSpan; dx++) {
        const isRim = Math.abs(dx) === rxSpan || Math.abs(dz) === rzSpan;
        rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, isRim ? roofRimMat : BLOCK.OAK_PLANKS);
      }
    }
  }

  // Cozy interior furniture: Bookshelves, full 2-block Bed (Foot + Head), and Grounded Interior Torch!
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, 1, -2, BLOCK.BOOKSHELF);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -1, 1, -2, BLOCK.BOOKSHELF);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, 2, -2, BLOCK.TORCH);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  2, 1,  0, BLOCK.BED);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  2, 1, -1, BLOCK.BED_HEAD);

  if (isLibrary) {
    rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, 1, 1, -2, BLOCK.BOOKSHELF);
    rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, 2, 1, -2, BLOCK.BOOKSHELF);
    rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, 2, 2, -2, BLOCK.TORCH);
  }

  // Grounded porch lantern posts flanking the front door
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -1, 1, hd + 1, pillarMat);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -1, 2, hd + 1, BLOCK.TORCH);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  1, 1, hd + 1, pillarMat);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  1, 2, hd + 1, BLOCK.TORCH);
}

function stampWatchtower(world, chunk, baseX, baseZ, cx, cy, cz, facing = 0) {
  const hw = 2; // 5x5 stone watchtower
  const towerH = 9;
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -hw, hw, -hw, hw, BLOCK.COBBLESTONE);
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -1, 1, hw + 1, hw + 1, BLOCK.COBBLESTONE);

  for (let dy = 1; dy <= towerH; dy++) {
    for (let dz = -hw; dz <= hw; dz++) {
      for (let dx = -hw; dx <= hw; dx++) {
        const onEdge = Math.abs(dx) === hw || Math.abs(dz) === hw;
        const isCorner = Math.abs(dx) === hw && Math.abs(dz) === hw;

        if (!onEdge) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, dy === towerH - 1 ? BLOCK.OAK_PLANKS : BLOCK.AIR);
          continue;
        }
        // 2-tall Entrance Door unified on local +Z (rotates cleanly to face road!)
        if (dz === hw && dx === 0 && (dy === 1 || dy === 2)) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, dy === 1 ? BLOCK.WOOD_DOOR_CLOSED : BLOCK.WOOD_DOOR_TOP_CLOSED);
          continue;
        }
        if (dy === towerH) {
          if (isCorner || (dx === 0 || dz === 0)) {
            rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.COBBLESTONE);
          } else {
            rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.AIR);
          }
          continue;
        }
        if (isCorner) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.STONE);
        } else if ((dy === 4 || dy === 7) && (dx === 0 || dz === 0)) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.GLASS);
        } else {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.COBBLESTONE);
        }
      }
    }
  }

  // Beacon Glowstone & corner torches at top of watchtower
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, 0, towerH, 0, BLOCK.GLOWSTONE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -hw, towerH + 1, -hw, BLOCK.TORCH);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  hw, towerH + 1,  hw, BLOCK.TORCH);
}

/**
 * Village Blacksmith Forge: stone & brick smithy with glowing forge chimney, furnace, crafting table, ore piles & bed.
 */
function stampBlacksmith(world, chunk, baseX, baseZ, cx, cy, cz, facing = 0) {
  const hw = 4, hd = 3, wallH = 4;
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -hw, hw, -hd, hd, BLOCK.COBBLESTONE);
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, 2, hd + 1, hd + 1, BLOCK.COBBLESTONE);

  for (let dz = -hd - 1; dz <= hd + 1; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= wallH + 4; dy++) {
        rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.AIR);
      }
    }
  }

  for (let dz = -hd; dz <= hd; dz++) {
    for (let dx = -hw; dx <= hw; dx++) {
      rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, 0, dz, BLOCK.COBBLESTONE);
      const isLeftPorch = dx < -1;
      if (isLeftPorch) {
        if (dx === -hw && Math.abs(dz) === hd) {
          for (let dy = 1; dy <= wallH; dy++) rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.OAK_LOG);
        }
        rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, wallH + 1, dz, BLOCK.COBBLESTONE);
        continue;
      }

      const onX = dx === -1 || dx === hw;
      const onZ = Math.abs(dz) === hd;
      const isCorner = onX && onZ;
      const isWall = onX || onZ;
      for (let dy = 1; dy <= wallH; dy++) {
        if (!isWall) continue;
        // 2-tall Oak Door on local +Z facing road!
        if (dz === hd && dx === 1 && (dy === 1 || dy === 2)) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, dy === 1 ? BLOCK.WOOD_DOOR_CLOSED : BLOCK.WOOD_DOOR_TOP_CLOSED);
          continue;
        }
        if (isCorner) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.STONE);
        } else if (dy === 2 && ((dx === hw && dz === 0) || (dz === -hd && dx === 1))) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.GLASS);
        } else {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, dy === 1 ? BLOCK.COBBLESTONE : BLOCK.OAK_PLANKS);
        }
      }
      rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, wallH + 1, dz, BLOCK.COBBLESTONE);
    }
  }

  // Glowing brick forge & tall chimney on the open porch
  for (let dy = 1; dy <= wallH + 3; dy++) {
    rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -3, dy, -2, BLOCK.BRICKS);
    rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, dy, -2, BLOCK.BRICKS);
  }
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -3, 1, -1, BLOCK.FURNACE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, 1, -1, BLOCK.IRON_ORE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -3, 1,  1, BLOCK.COAL_ORE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, 1,  1, BLOCK.CRAFTING_TABLE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -3, 2,  1, BLOCK.TORCH);

  // Interior workshop: Crafting table, full 2-block Bed, Gold ingot display & torch
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  3, 1, -2, BLOCK.CRAFTING_TABLE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  3, 2, -2, BLOCK.TORCH);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  3, 1,  1, BLOCK.BED);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  3, 1,  0, BLOCK.BED_HEAD);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  0, 1, -2, BLOCK.GOLD_BLOCK);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  2, 1, hd + 1, BLOCK.OAK_LOG);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  2, 2, hd + 1, BLOCK.TORCH);
}

/**
 * Village Glass Greenhouse: timber-framed glass conservatory with indoor irrigation canal, flowers & glowstone lamps.
 */
function stampGreenhouse(world, chunk, baseX, baseZ, cx, cy, cz, facing = 0) {
  const hw = 3, hd = 4, wallH = 3;
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -hw, hw, -hd, hd, BLOCK.COBBLESTONE);
  rotFoundation(world, chunk, baseX, baseZ, cx, cy, cz, facing, -1, 1, hd + 1, hd + 1, BLOCK.COBBLESTONE);

  for (let dz = -hd - 1; dz <= hd + 1; dz++) {
    for (let dx = -hw - 1; dx <= hw + 1; dx++) {
      for (let dy = 1; dy <= wallH + 3; dy++) {
        rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.AIR);
      }
    }
  }

  for (let dz = -hd; dz <= hd; dz++) {
    for (let dx = -hw; dx <= hw; dx++) {
      const onX = Math.abs(dx) === hw;
      const onZ = Math.abs(dz) === hd;
      const isCorner = onX && onZ;
      const isWall = onX || onZ;

      if (!isWall) {
        if (dx === 0 && Math.abs(dz) <= 2) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, 0, dz, BLOCK.WATER);
        } else if (Math.abs(dx) === 2 && Math.abs(dz) <= 2) {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, 0, dz, BLOCK.GRASS);
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, 1, dz, (dx + dz) % 2 === 0 ? BLOCK.FLOWER_RED : BLOCK.FLOWER_YELLOW);
        } else {
          rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, 0, dz, BLOCK.OAK_PLANKS);
        }
      } else {
        rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, 0, dz, BLOCK.OAK_LOG);
        for (let dy = 1; dy <= wallH; dy++) {
          if (dz === hd && dx === 0 && (dy === 1 || dy === 2)) {
            rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, dy === 1 ? BLOCK.WOOD_DOOR_CLOSED : BLOCK.WOOD_DOOR_TOP_CLOSED);
            continue;
          }
          if (isCorner) {
            rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, BLOCK.OAK_LOG);
          } else {
            rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, dy, dz, dy === 1 ? BLOCK.OAK_PLANKS : BLOCK.GLASS);
          }
        }
      }
      // Glass dome roof
      rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, dx, wallH + 1, dz, isWall ? BLOCK.OAK_PLANKS : BLOCK.GLASS);
    }
  }
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  0, wallH + 1,  0, BLOCK.GLOWSTONE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, 1, -3, BLOCK.CRAFTING_TABLE);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing, -2, 2, -3, BLOCK.TORCH);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  2, 1, -3, BLOCK.OAK_LOG);
  rotPut(world, chunk, baseX, baseZ, cx, cy, cz, facing,  2, 2, -3, BLOCK.TORCH);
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

function isNearAnyVillageOnly(world, wx, wz, seaLevel, minDist = 48) {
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
 * Deterministically computes a rare, explorable wild landmark in region (lrx, lrz).
 * Lower spawn rate (24% per 176x176 region) makes discovering ruins genuinely exciting!
 */
export function getLandmarkInRegion(world, lrx, lrz, seaLevel) {
  if (!world._landmarkCache) world._landmarkCache = new Map();
  const cacheKey = ((lrx & 0xFFFF) << 16) | (lrz & 0xFFFF);
  if (world._landmarkCache.has(cacheKey)) {
    return world._landmarkCache.get(cacheKey);
  }

  // Keep spawn & starter village region (0, 0) uncluttered; all other regions roll a rare 24% chance
  if (lrx === 0 && lrz === 0) {
    world._landmarkCache.set(cacheKey, null);
    return null;
  }
  const roll = hash2D(lrx, lrz, world.seed + 2311);
  if (roll > 0.24) {
    world._landmarkCache.set(cacheKey, null);
    return null;
  }

  let lx, lz, ly;
  let found = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    const ox = 24 + Math.floor(hash2D(lrx + attempt * 7, lrz, world.seed + 2333) * (LANDMARK_GRID - 48));
    const oz = 24 + Math.floor(hash2D(lrx, lrz + attempt * 11, world.seed + 2357) * (LANDMARK_GRID - 48));
    const tx = lrx * LANDMARK_GRID + ox;
    const tz = lrz * LANDMARK_GRID + oz;
    const th = world.getTerrainHeight(tx, tz);
    if (th <= seaLevel || th >= 44) continue;
    if (isNearAnyVillageOnly(world, tx, tz, seaLevel, 48)) continue;
    lx = tx; lz = tz; ly = th;
    found = true;
    break;
  }

  if (!found) {
    world._landmarkCache.set(cacheKey, null);
    return null;
  }

  // Pick landmark type based on biome/elevation or deterministic hash
  let type;
  const temp = world.biomeNoise.fbm2D(lx * 0.007 + 400, lz * 0.007 - 300, 2);
  if (ly >= 34) {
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
        // 2-tall Entrance Door at ground level (+Z)
        if (dz === hw && dx === 0 && (dy === 1 || dy === 2)) {
          putInChunk(world, chunk, baseX, baseZ, wx, wy, wz, dy === 1 ? BLOCK.WOOD_DOOR_CLOSED : BLOCK.WOOD_DOOR_TOP_CLOSED);
          continue;
        }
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
        if (dz === hd && dx === 0 && (dy === 1 || dy === 2)) {
          putInChunk(world, chunk, baseX, baseZ, cx + dx, deckY + dy, cz + dz, dy === 1 ? BLOCK.WOOD_DOOR_CLOSED : BLOCK.WOOD_DOOR_TOP_CLOSED);
          continue;
        }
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
  // Cozy explorer interior (with full 2-block Bed!)
  putInChunk(world, chunk, baseX, baseZ, cx - 2, deckY + 1, cz - 2, BLOCK.CRAFTING_TABLE);
  putInChunk(world, chunk, baseX, baseZ, cx - 1, deckY + 1, cz - 2, BLOCK.BOOKSHELF);
  putInChunk(world, chunk, baseX, baseZ, cx - 2, deckY + 2, cz - 2, BLOCK.TORCH);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, deckY + 1, cz,     BLOCK.BED);
  putInChunk(world, chunk, baseX, baseZ, cx + 2, deckY + 1, cz - 1, BLOCK.BED_HEAD);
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
  putInChunk(world, chunk, baseX, baseZ, cx - 2, cy + 1, cz + 3, BLOCK.BED_HEAD);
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

      // Bounding box early-out (±42 blocks around expanded village center + end-cap buildings)
      if (baseX + 16 < village.x - 42 || baseX > village.x + 42 ||
          baseZ + 16 < village.z - 42 || baseZ > village.z + 42) {
        continue;
      }

      // 1a. Expanded main cross avenues (±24 blocks) — cobblestone on land, oak plank bridges with log pilings over water!
      for (let d = -24; d <= 24; d++) {
        for (let w = -1; w <= 1; w++) {
          const isEdge = Math.abs(w) === 1;
          stampRoadTile(world, chunk, baseX, baseZ, village.x + d, village.z + w, seaLevel, false, isEdge);
          stampRoadTile(world, chunk, baseX, baseZ, village.x + w, village.z + d, seaLevel, false, isEdge);
        }
      }

      // 1b. Door-to-road connector paths & wooden plank boardwalks for EVERY building (especially houses over water!)
      const connectorBoxes = [];
      for (const b of village.buildings) {
        if (b.type === 'well') continue;
        const f = b.facing || 0;
        const frontOff = (b.frontOffset || 3) + 1;
        const doorLocalX = b.doorLocalX || 0;
        const [startX, startZ] = rotLocalXZ(b.x, b.z, f, doorLocalX, frontOff);
        // Step vector along facing direction (0=+Z, 1=+X, 2=-Z, 3=-X)
        const stepX = f === 1 ? 1 : (f === 3 ? -1 : 0);
        const stepZ = f === 0 ? 1 : (f === 2 ? -1 : 0);
        // Sideways perpendicular vector for a 3-wide boardwalk/path
        const sideX = stepZ !== 0 ? 1 : 0;
        const sideZ = stepX !== 0 ? 1 : 0;

        // Exact signed step count directly from porch doorstep into the target road tile
        const signedSteps = (b.roadTargetX - startX) * stepX + (b.roadTargetZ - startZ) * stepZ;
        const distSteps = Math.max(0, Math.min(24, signedSteps));

        const endX = startX + stepX * distSteps;
        const endZ = startZ + stepZ * distSteps;
        connectorBoxes.push({
          minX: Math.min(startX, endX) - sideX,
          maxX: Math.max(startX, endX) + sideX,
          minZ: Math.min(startZ, endZ) - sideZ,
          maxZ: Math.max(startZ, endZ) + sideZ,
        });

        // Walk straight from building front door to the main avenue
        for (let s = 0; s <= distSteps; s++) {
          const cx0 = startX + stepX * s;
          const cz0 = startZ + stepZ * s;
          for (let w = -1; w <= 1; w++) {
            const rx = cx0 + sideX * w;
            const rz = cz0 + sideZ * w;
            // Use oak plank boardwalk over water or when connecting a waterborne house!
            const preferPlank = b.inWater || world.getTerrainHeight(rx, rz) <= seaLevel;
            stampRoadTile(world, chunk, baseX, baseZ, rx, rz, seaLevel, preferPlank, Math.abs(w) === 1);
          }
        }
      }

      // 1c. Road lantern posts along main avenues (skipping any spot that intersects a house walkway!)
      const lampSpots = [
        [village.x + 12, village.z + 2], [village.x - 12, village.z - 2],
        [village.x + 2, village.z + 12], [village.x - 2, village.z - 12],
        [village.x + 22, village.z + 2], [village.x - 22, village.z - 2],
      ];
      for (const [lx, lz] of lampSpots) {
        if (lx >= baseX && lx < baseX + 16 && lz >= baseZ && lz < baseZ + 16) {
          let blocked = false;
          for (const cb of connectorBoxes) {
            if (lx >= cb.minX && lx <= cb.maxX && lz >= cb.minZ && lz <= cb.maxZ) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
          const ph = world.getTerrainHeight(lx, lz);
          const baseY = ph <= seaLevel ? (seaLevel + 1) : ph;
          if (ph <= seaLevel) {
            for (let y = baseY; y >= Math.max(1, ph); y--) {
              putInChunk(world, chunk, baseX, baseZ, lx, y, lz, BLOCK.OAK_LOG);
            }
          }
          putInChunk(world, chunk, baseX, baseZ, lx, baseY + 1, lz, BLOCK.OAK_LOG);
          putInChunk(world, chunk, baseX, baseZ, lx, baseY + 2, lz, BLOCK.OAK_LOG);
          putInChunk(world, chunk, baseX, baseZ, lx, baseY + 3, lz, BLOCK.TORCH);
        }
      }

      // 1d. Stamp each randomized village building oriented toward its road!
      for (const b of village.buildings) {
        const f = b.facing || 0;
        if (b.type === 'well') {
          stampWell(world, chunk, baseX, baseZ, b.x, b.y, b.z);
        } else if (b.type === 'house') {
          stampHouse(world, chunk, baseX, baseZ, b.x, b.y, b.z, false, b.style || 0, f);
        } else if (b.type === 'library') {
          stampHouse(world, chunk, baseX, baseZ, b.x, b.y, b.z, true, b.style || 0, f);
        } else if (b.type === 'tower') {
          stampWatchtower(world, chunk, baseX, baseZ, b.x, b.y, b.z, f);
        } else if (b.type === 'blacksmith') {
          stampBlacksmith(world, chunk, baseX, baseZ, b.x, b.y, b.z, f);
        } else if (b.type === 'greenhouse') {
          stampGreenhouse(world, chunk, baseX, baseZ, b.x, b.y, b.z, f);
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
