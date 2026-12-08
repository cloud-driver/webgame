// Roaming 3D Voxel Mobs (Pigs & Sheep) + Primed Exploding TNT Entities
// Emits colored-voxel geometry: [px, py, pz, nx, ny, nz, r, g, b] (9 floats per vertex)
import { BLOCK, isBlockSolid, isBlockLiquid } from './blocks.js';
import { SEA_LEVEL } from './world.js';
import { ITEM } from '../game/items.js';

export const ENTITY_FLOATS_PER_VERTEX = 9;

const BOX_FACES = [
  { n: [0, 1, 0],  c: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
  { n: [0, -1, 0], c: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
  { n: [1, 0, 0],  c: [[1, 1, 1], [1, -1, 1], [1, -1, -1], [1, 1, -1]] },
  { n: [-1, 0, 0], c: [[-1, 1, -1], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1]] },
  { n: [0, 0, 1],  c: [[-1, 1, 1], [-1, -1, 1], [1, -1, 1], [1, 1, 1]] },
  { n: [0, 0, -1], c: [[1, 1, -1], [1, -1, -1], [-1, -1, -1], [-1, 1, -1]] },
];
const TRI_IDX = [0, 1, 2, 0, 2, 3];

// Pre-allocated zero-GC color constants for buildMesh() (eliminates hundreds of per-frame array allocations!)
const COL = {
  HURT_1: [1.0, 0.35, 0.35], HURT_2: [1.0, 0.4, 0.4], HURT_3: [0.95, 0.3, 0.3], HURT_4: [1.0, 0.45, 0.45], HURT_5: [0.9, 0.3, 0.3], HURT_6: [1.0, 0.5, 0.5],
  PIG_BODY: [0.95, 0.66, 0.68], PIG_SNOUT: [0.88, 0.54, 0.58], PIG_LEG: [0.86, 0.56, 0.59], PIG_EYE: [0.12, 0.12, 0.14],
  SHEEP_WOOL: [0.94, 0.94, 0.92], SHEEP_FACE: [0.78, 0.68, 0.58], SHEEP_LEG: [0.72, 0.62, 0.54], SHEEP_EYE: [0.10, 0.10, 0.12],
  COW_HIDE: [0.36, 0.24, 0.16], COW_SPOT: [0.88, 0.86, 0.82], COW_HORN: [0.76, 0.74, 0.68], COW_EYE: [0.08, 0.08, 0.10],
  CHICK_BODY: [0.96, 0.96, 0.95], CHICK_BEAK: [0.94, 0.70, 0.16], CHICK_WATTLE: [0.85, 0.16, 0.16],
  VIL_ROBES: [[0.48, 0.32, 0.18], [0.88, 0.88, 0.84], [0.24, 0.36, 0.52]],
  VIL_SKIN: [0.80, 0.60, 0.48], VIL_EYE: [0.16, 0.58, 0.28], VIL_LEG: [0.30, 0.22, 0.16],
  ZOM_SKIN: [0.34, 0.56, 0.30], ZOM_SHIRT: [0.16, 0.54, 0.58], ZOM_PANTS: [0.24, 0.22, 0.48], ZOM_EYE: [0.06, 0.08, 0.06],
  TNT_FLASH: [1.0, 1.0, 1.0], TNT_RED: [0.88, 0.22, 0.18],
  HULL_LIGHT: [0.68, 0.52, 0.31], HULL_DARK: [0.50, 0.36, 0.20], OAR: [0.42, 0.29, 0.15],
  SAND_BODY: [0.87, 0.81, 0.58], SAND_TOP: [0.92, 0.86, 0.64],
  ITEM_DEFAULT: [0.90, 0.75, 0.45],
  ITEM_PORK: [0.92, 0.56, 0.56], ITEM_PORK_FAT: [0.98, 0.88, 0.88],
  ITEM_BEEF: [0.78, 0.18, 0.18], ITEM_BEEF_FAT: [0.96, 0.85, 0.85],
  ITEM_CHICK: [0.96, 0.78, 0.70], ITEM_CHICK_BONE: [0.95, 0.95, 0.92],
  ITEM_WOOL: [0.95, 0.95, 0.93], ITEM_COAL: [0.16, 0.17, 0.20], ITEM_IRON: [0.84, 0.88, 0.92],
  ITEM_REDSTONE: [0.92, 0.14, 0.14], ITEM_SAND: [0.88, 0.82, 0.58],
};

// Zero-allocation oriented box writer into a pre-allocated Float32Array
function writeOrientedBox(buf, writeIdx, ox, oy, oz, yaw, lx, ly, lz, hx, hy, hz, col, legPitch = 0, pivotY = 0) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = legPitch !== 0 ? Math.cos(legPitch) : 1;
  const sp = legPitch !== 0 ? Math.sin(legPitch) : 0;
  const r = col[0], g = col[1], b = col[2];

  for (let f = 0; f < 6; f++) {
    const face = BOX_FACES[f];
    const fn0 = face.n[0], fn1 = face.n[1], fn2 = face.n[2];
    const rny = legPitch !== 0 ? (fn1 * cp - fn2 * sp) : fn1;
    const rnz = legPitch !== 0 ? (fn1 * sp + fn2 * cp) : fn2;
    const wnx = fn0 * cy + rnz * sy;
    const wnz = -fn0 * sy + rnz * cy;

    for (let k = 0; k < 6; k++) {
      const c = face.c[TRI_IDX[k]];
      const px = c[0] * hx;
      const py = c[1] * hy;
      const pz = c[2] * hz;
      let ry = py - pivotY;
      let rz = pz;
      if (legPitch !== 0) {
        const ny = ry * cp - rz * sp;
        const nz = ry * sp + rz * cp;
        ry = ny;
        rz = nz;
      }
      const x1 = px + lx;
      const y1 = ry + pivotY + ly;
      const z1 = rz + lz;

      buf[writeIdx++] = ox + x1 * cy + z1 * sy;
      buf[writeIdx++] = oy + y1;
      buf[writeIdx++] = oz - x1 * sy + z1 * cy;
      buf[writeIdx++] = wnx;
      buf[writeIdx++] = rny;
      buf[writeIdx++] = wnz;
      buf[writeIdx++] = r;
      buf[writeIdx++] = g;
      buf[writeIdx++] = b;
    }
  }
  return writeIdx;
}

export class EntityManager {
  constructor() {
    this.mobs = [];
    this.primedTNTs = [];
    this.boats = [];
    this.droppedItems = []; // 3D rotating floating mob/world dropped items!
    this.fallingBlocks = []; // 3D gravity-driven falling sand blocks!
    this.spawnTimer = 0;
    this.animTime = 0;
    // Pre-allocated vertex buffer (up to 24 mobs * 11 boxes + 24 primed TNTs + boats + falling sand + dropped items)
    this.vertexData = new Float32Array(520 * 36 * ENTITY_FLOATS_PER_VERTEX);
  }

  clear() {
    this.mobs.length = 0;
    this.primedTNTs.length = 0;
    this.boats.length = 0;
    this.droppedItems.length = 0;
    this.fallingBlocks.length = 0;
  }

  spawnFallingBlock(bx, by, bz, blockId = BLOCK.SAND) {
    if (this.fallingBlocks.length >= 48) {
      // Safety cap: settle oldest immediately as dropped item
      const old = this.fallingBlocks.shift();
      this.spawnDroppedItem(old.x, old.y, old.z, old.blockId, 1);
    }
    this.fallingBlocks.push({
      x: bx + 0.5,
      y: by + 0.5,
      z: bz + 0.5,
      vy: 0,
      blockId,
      age: 0,
    });
  }

  spawnDroppedItem(x, y, z, itemId, count = 1) {
    if (!itemId || count <= 0) return;
    if (this.droppedItems.length >= 64) this.droppedItems.shift();
    const ang = Math.random() * Math.PI * 2;
    const spd = 1.4 + Math.random() * 1.8;
    this.droppedItems.push({
      x, y, z,
      vx: Math.cos(ang) * spd,
      vy: 3.4 + Math.random() * 1.8,
      vz: Math.sin(ang) * spd,
      id: itemId,
      count,
      yaw: Math.random() * Math.PI * 2,
      age: 0,
      pickupDelay: 0.35,
      onGround: false,
    });
  }

  spawnBoat(x, y, z, yaw = 0) {
    const boat = {
      x, y, z,
      vx: 0, vy: 0, vz: 0,
      yaw,
      yawVel: 0,
      oarPhase: 0,
      inWater: false,
      onGround: false,
      rider: false,
      splashTimer: 0,
    };
    this.boats.push(boat);
    return boat;
  }

  removeBoat(boat) {
    const idx = this.boats.indexOf(boat);
    if (idx !== -1) this.boats.splice(idx, 1);
  }

  hasLineOfSight(world, x0, y0, z0, x1, y1, z1) {
    if (!world) return true;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dy, dz);
    const steps = Math.max(2, Math.ceil(dist * 3));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (isBlockSolid(world.getBlock(x0 + dx * t, y0 + dy * t, z0 + dz * t))) {
        return false;
      }
    }
    return true;
  }

  findBoatNearRay(eyePos, fwdDir, maxDist = 5.2, world = null) {
    let best = null;
    let bestDist = maxDist;
    for (const b of this.boats) {
      const dx = b.x - eyePos[0];
      const dy = (b.y + 0.35) - eyePos[1];
      const dz = b.z - eyePos[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > bestDist || dist < 0.25) continue;
      const dot = (dx * fwdDir[0] + dy * fwdDir[1] + dz * fwdDir[2]) / dist;
      if (dot > 0.88 && this.hasLineOfSight(world, eyePos[0], eyePos[1], eyePos[2], b.x, b.y + 0.35, b.z)) {
        best = b;
        bestDist = dist;
      }
    }
    return best;
  }

  /**
   * Samples 3 points along the ray from explosion center to entity to compute blast shielding (0.25..1.0).
   */
  calcBlastExposure(world, bx, by, bz, tx, ty, tz) {
    let clear = 0;
    const samples = 3;
    for (let s = 1; s <= samples; s++) {
      const frac = s / (samples + 1);
      const sx = bx + (tx - bx) * frac;
      const sy = by + (ty - by) * frac;
      const sz = bz + (tz - bz) * frac;
      if (!isBlockSolid(world.getBlock(sx, sy, sz))) clear++;
    }
    return 0.25 + 0.75 * (clear / samples);
  }

  /**
   * Applies realistic 3D shockwave damage & parabolic knockback to all nearby Mobs, Boats, and Primed TNTs!
   * Returns { killedCount, drops }.
   */
  applyExplosion(cx, cy, cz, blastRadius, world, sound, particles) {
    const bx = cx + 0.5;
    const by = cy + 0.5;
    const bz = cz + 0.5;
    const drops = [];
    let killedCount = 0;

    // 1. Blast Mobs (damage + 3D knockback + drops!)
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      const dx = m.x - bx;
      const dy = (m.y + 0.6) - by;
      const dz = m.z - bz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist >= blastRadius) continue;

      const exposure = this.calcBlastExposure(world, bx, by, bz, m.x, m.y + 0.6, m.z);
      const impact = Math.max(0, 1 - dist / blastRadius) * exposure;
      const invD = dist > 0.05 ? (1 / dist) : 0;
      const nx = dist > 0.05 ? dx * invD : (Math.random() - 0.5);
      const nz = dist > 0.05 ? dz * invD : (Math.random() - 0.5);

      // Parabolic shockwave launch!
      const horizPower = 14.5 * impact + 2.5;
      m.kbx = (m.kbx || 0) + nx * horizPower;
      m.kbz = (m.kbz || 0) + nz * horizPower;
      m.vy = Math.max(m.vy, 5.5 + 8.5 * impact);
      m.onGround = false;

      const damage = Math.max(1, Math.round((impact * impact + impact) * 14));
      m.hp -= damage;
      m.hurtFlash = 0.4;
      m.fleeTimer = 4.5;
      m.aiState = 'flee';
      if (sound) sound.playMobHurt(m.type);
      if (particles) particles.spawnMobHit(m.x, m.y + 0.4, m.z);

      if (m.hp <= 0) {
        killedCount++;
        const mobDrops = this.getMobDrops(m.type);
        for (const d of mobDrops) {
          drops.push(d);
          this.spawnDroppedItem(m.x, m.y + 0.45, m.z, d.id, d.count);
        }
        this.mobs.splice(i, 1);
      }
    }

    // 2. Blast Primed TNTs (authentic Minecraft TNT-cannon shockwave physics!)
    for (const t of this.primedTNTs) {
      const dx = t.x - bx;
      const dy = t.y - by;
      const dz = t.z - bz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist >= blastRadius || dist < 0.05) continue;
      const impact = 1 - dist / blastRadius;
      const power = 13.0 * impact;
      t.vx += (dx / dist) * power;
      t.vy += Math.max(3.5, (dy / dist) * power + 4.5 * impact);
      t.vz += (dz / dist) * power;
    }

    // 3. Blast Boats across water/air!
    for (const b of this.boats) {
      const dx = b.x - bx;
      const dy = (b.y + 0.3) - by;
      const dz = b.z - bz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist >= blastRadius || dist < 0.05) continue;
      const exposure = this.calcBlastExposure(world, bx, by, bz, b.x, b.y + 0.3, b.z);
      const impact = (1 - dist / blastRadius) * exposure;
      b.vx += (dx / dist) * (12.0 * impact);
      b.vy += 4.5 + 6.0 * impact;
      b.vz += (dz / dist) * (12.0 * impact);
      b.yawVel += (Math.random() - 0.5) * 6.0 * impact;
    }

    return { killedCount, drops };
  }

  igniteTNT(bx, by, bz) {
    this.primedTNTs.push({
      x: bx + 0.5,
      y: by + 0.5,
      z: bz + 0.5,
      vx: (Math.random() - 0.5) * 1.5,
      vy: 3.4,
      vz: (Math.random() - 0.5) * 1.5,
      fuse: 2.0,
    });
  }

  makeMob(type, x, y, z, extra = {}) {
    const startYaw = Math.random() * Math.PI * 2;
    const maxHp = type === 'chicken' ? 4 : (type === 'zombie' || type === 'villager') ? 20 : 10;
    return {
      type,
      x, y, z,
      vx: 0, vy: 0, vz: 0,
      kbx: 0, kbz: 0,
      curSpeed: 0,
      yaw: startYaw,
      targetYaw: startYaw,
      walkPhase: Math.random() * Math.PI * 2,
      legAmp: 0,
      grazePhase: Math.random() * 6.28,
      headDip: 0,
      aiState: 'wander', // 'idle' | 'graze' | 'wander' | 'social' | 'flee' | 'chase'
      stateTimer: 1.5 + Math.random() * 3.5,
      greetCooldown: 2 + Math.random() * 6,
      attackCooldown: 0,
      moving: Math.random() < 0.6,
      fleeTimer: 0,
      hurtFlash: 0,
      hp: maxHp,
      maxHp,
      onGround: false,
      variant: Math.floor(Math.random() * 3),
      homeX: x,
      homeZ: z,
      ...extra,
    };
  }

  spawnInitialMobs(world, playerPos) {
    this.mobs.length = 0;
    // 1. Spawn friendly animals around player
    for (let i = 0; i < 10; i++) {
      this.trySpawnMobNear(world, playerPos[0], playerPos[2], 8, 34, 1.0);
    }
    // 2. Spawn 4 Villagers inside the nearest village!
    const village = world.getNearestVillage(playerPos[0], playerPos[2]);
    if (village) {
      this.spawnVillagersAt(world, village);
    }
  }

  spawnVillagersAt(world, village) {
    // Avoid duplicates if villagers already live near this expanded village
    let existing = 0;
    for (const m of this.mobs) {
      if (m.type === 'villager' && (m.x - village.x) ** 2 + (m.z - village.z) ** 2 < 36 * 36) {
        existing++;
      }
    }
    const toSpawn = Math.max(0, 7 - existing);
    const spots = [
      [village.x + 5, village.z + 1],
      [village.x - 5, village.z - 2],
      [village.x + 2, village.z - 8],
      [village.x - 3, village.z + 8],
      [village.x + 15, village.z + 1],
      [village.x - 15, village.z - 1],
      [village.x + 1, village.z + 17],
    ];
    for (let i = 0; i < toSpawn; i++) {
      const [sx, sz] = spots[i % spots.length];
      const sy = Math.max(SEA_LEVEL + 1, world.getTerrainHeight(sx, sz)) + 1.1;
      this.mobs.push(this.makeMob('villager', sx + 0.5, sy, sz + 0.5, {
        homeX: village.x,
        homeZ: village.z,
        variant: i % 3, // 0=Farmer, 1=Librarian, 2=Blacksmith
      }));
    }
  }

  trySpawnMobNear(world, px, pz, minR = 14, maxR = 42, dayFactor = 1.0) {
    if (this.mobs.length >= 20) return;
    const ang = Math.random() * Math.PI * 2;
    const dist = minR + Math.random() * (maxR - minR);
    const wx = Math.floor(px + Math.cos(ang) * dist);
    const wz = Math.floor(pz + Math.sin(ang) * dist);
    const h = world.getTerrainHeight(wx, wz);
    if (h <= SEA_LEVEL + 1 || h >= 35) return;
    const ground = world.getBlock(wx, h, wz);
    if (ground !== BLOCK.GRASS && ground !== BLOCK.SAND && ground !== BLOCK.COBBLESTONE) return;

    let type;
    if (dayFactor < 0.25 && Math.random() < 0.45) {
      type = 'zombie';
    } else {
      const r = Math.random();
      if (r < 0.26) type = 'pig';
      else if (r < 0.52) type = 'sheep';
      else if (r < 0.78) type = 'cow';
      else type = 'chicken';
    }
    this.mobs.push(this.makeMob(type, wx + 0.5, h + 1.05, wz + 0.5));
  }

  getMobDrops(type) {
    if (type === 'pig') return [{ id: ITEM.RAW_PORK, count: 1 + (Math.random() < 0.5 ? 1 : 0) }];
    if (type === 'cow') return [{ id: ITEM.RAW_BEEF, count: 1 + (Math.random() < 0.5 ? 1 : 0) }];
    if (type === 'sheep') return [{ id: ITEM.WOOL, count: 1 + (Math.random() < 0.5 ? 1 : 0) }];
    if (type === 'chicken') return [{ id: ITEM.RAW_CHICKEN, count: 1 }];
    if (type === 'zombie') return Math.random() < 0.4 ? [{ id: ITEM.COAL, count: 1 }] : [];
    return [];
  }

  /**
   * Checks if player punched/attacked a nearby mob; deals damage, makes it jump, flash,
   * emit hit sparks, flee with sound, and drops loot when killed!
   */
  tryPunchMob(eyePos, fwdDir, sound, particles, damage = 2, world = null) {
    for (let i = 0; i < this.mobs.length; i++) {
      const m = this.mobs[i];
      const dx = m.x - eyePos[0];
      const dy = (m.y + 0.65) - eyePos[1];
      const dz = m.z - eyePos[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 4.2 || dist < 0.2) continue;
      const dot = (dx * fwdDir[0] + dy * fwdDir[1] + dz * fwdDir[2]) / dist;
      if (dot > 0.91 && this.hasLineOfSight(world, eyePos[0], eyePos[1], eyePos[2], m.x, m.y + 0.65, m.z)) {
        m.hp -= damage;
        m.fleeTimer = 3.5;
        m.hurtFlash = 0.28;
        m.aiState = 'flee';
        m.moving = true;
        m.targetYaw = Math.atan2(dx, dz);
        m.kbx = (dx / dist) * 5.8;
        m.kbz = (dz / dist) * 5.8;
        m.vy = 5.6;
        if (sound) sound.playMobHurt(m.type);
        if (particles) particles.spawnMobHit(m.x, m.y, m.z);

        // Herd panic contagion: startle nearby same-species animals!
        if (m.type !== 'zombie') {
          for (const other of this.mobs) {
            if (other === m || other.type !== m.type) continue;
            const odx = other.x - m.x;
            const odz = other.z - m.z;
            if (odx * odx + odz * odz < 49) {
              other.fleeTimer = 2.4;
              other.aiState = 'flee';
              other.moving = true;
              other.targetYaw = Math.atan2(odx, odz) + (Math.random() - 0.5) * 0.5;
            }
          }
        }

        if (m.hp <= 0) {
          const drops = this.getMobDrops(m.type);
          for (const d of drops) {
            this.spawnDroppedItem(m.x, m.y + 0.45, m.z, d.id, d.count);
          }
          if (particles) particles.spawnMobHit(m.x, m.y + 0.3, m.z);
          this.mobs.splice(i, 1);
          return { hit: true, killed: true, type: m.type, drops };
        }
        return { hit: true, killed: false, type: m.type, drops: [] };
      }
    }
    return { hit: false, killed: false, type: null, drops: [] };
  }

  /**
   * Evaluates whether stepping ahead in direction `yaw` is safe (no cliff >2.5 blocks,
   * no cactus, no deep water unless already swimming, and clear headroom).
   */
  isDirectionSafe(world, m, yaw) {
    const lookX = m.x + Math.sin(yaw) * 0.95;
    const lookZ = m.z + Math.cos(yaw) * 0.95;
    const footY = Math.floor(m.y);
    const tall = (m.type === 'villager' || m.type === 'zombie');

    // Avoid cactus
    const bAhead = world.getBlock(lookX, footY, lookZ);
    const bAhead1 = world.getBlock(lookX, footY + 1, lookZ);
    if (bAhead === BLOCK.CACTUS || bAhead1 === BLOCK.CACTUS) return false;

    // If blocked at feet, check if 1-block step-up has headroom
    if (isBlockSolid(bAhead)) {
      if (isBlockSolid(bAhead1)) return false;
      if (tall && isBlockSolid(world.getBlock(lookX, footY + 2, lookZ))) return false;
      return true;
    }

    // Avoid steep cliffs (>2 blocks drop) and avoid walking into water unnecessarily
    const bBelow1 = world.getBlock(lookX, footY - 1, lookZ);
    const bBelow2 = world.getBlock(lookX, footY - 2, lookZ);
    if (isBlockLiquid(bBelow1) || isBlockLiquid(bAhead)) return false;
    if (!isBlockSolid(bBelow1) && !isBlockSolid(bBelow2) && !isBlockSolid(world.getBlock(lookX, footY - 3, lookZ))) {
      return false;
    }
    return true;
  }

  hasOverheadShade(world, x, y, z) {
    const bx = Math.floor(x), bz = Math.floor(z);
    for (let sy = Math.floor(y) + 2; sy < Math.min(63, Math.floor(y) + 12); sy++) {
      if (isBlockSolid(world.getBlock(bx, sy, bz))) return true;
    }
    return false;
  }

  update(dt, world, playerPos, onTNTExplode, particles, dayFactor = 1.0, sound = null, onPlayerHit = null, onPickupItem = null) {
    const step = Math.min(dt, 0.05);
    this.animTime += step;

    // Periodically keep world populated near player (including night zombies & village residents)
    this.spawnTimer += step;
    if (this.spawnTimer > 2.2) {
      this.spawnTimer = 0;
      this.trySpawnMobNear(world, playerPos[0], playerPos[2], 14, 42, dayFactor);
      const v = world.getNearestVillage(playerPos[0], playerPos[2]);
      if (v && (v.x - playerPos[0]) ** 2 + (v.z - playerPos[2]) ** 2 < 52 * 52) {
        this.spawnVillagersAt(world, v);
      }
    }

    // Update mobs with goal-driven natural AI
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      const pdx = playerPos[0] - m.x;
      const pdz = playerPos[2] - m.z;
      const distToPlayer2 = pdx * pdx + pdz * pdz;
      if (distToPlayer2 > 75 * 75 || m.y < -8) {
        this.mobs.splice(i, 1);
        continue;
      }
      // Pause physics if the mob's chunk is currently unloaded (prevents falling into void on low render distance)
      if (!world.getChunk(Math.floor(m.x) >> 4, Math.floor(m.z) >> 4)) {
        continue;
      }

      if (m.hurtFlash > 0) m.hurtFlash = Math.max(0, m.hurtFlash - step);
      if (m.greetCooldown > 0) m.greetCooldown -= step;
      if (m.attackCooldown > 0) m.attackCooldown -= step;

      // Zombies burn in direct daylight (unless under tree shade!)
      if (m.type === 'zombie' && dayFactor > 0.65 && !this.hasOverheadShade(world, m.x, m.y, m.z)) {
        m.hurtFlash = 0.2;
        if (particles && Math.random() < 0.28) {
          particles.spawnTorchEmber(m.x - 0.5, m.y + 0.9, m.z - 0.5);
        }
        m.stateTimer -= step * 2.2;
        if (m.stateTimer < -3.0) {
          for (const d of this.getMobDrops(m.type)) {
            this.spawnDroppedItem(m.x, m.y + 0.45, m.z, d.id, d.count);
          }
          this.mobs.splice(i, 1);
          continue;
        }
      }

      // --- Goal Selection ---
      let desiredSpeed = 0;
      const baseSpd = m.type === 'chicken' ? 1.85 : m.type === 'zombie' ? 1.85 : m.type === 'villager' ? 1.5 : 1.35;

      if (m.fleeTimer > 0) {
        m.fleeTimer -= step;
        m.aiState = 'flee';
        desiredSpeed = 3.7;
      } else if (m.type === 'zombie') {
        // Hunt player or nearest villager
        let targetX = playerPos[0], targetZ = playerPos[2], bestD2 = distToPlayer2;
        let targetVillager = null;
        for (const other of this.mobs) {
          if (other.type !== 'villager' || other.hp <= 0) continue;
          const d2 = (other.x - m.x) ** 2 + (other.z - m.z) ** 2;
          if (d2 < 18 * 18 && d2 < bestD2) {
            bestD2 = d2; targetX = other.x; targetZ = other.z;
            targetVillager = other;
          }
        }
        if (bestD2 < 26 * 26 && bestD2 > 1.35 * 1.35) {
          m.aiState = 'chase';
          m.targetYaw = Math.atan2(targetX - m.x, targetZ - m.z);
          desiredSpeed = baseSpd;
        } else if (targetVillager && bestD2 <= 1.65 * 1.65 && Math.abs(targetVillager.y - m.y) < 1.8 && m.attackCooldown <= 0) {
          m.attackCooldown = 1.2;
          const vdx = targetVillager.x - m.x;
          const vdz = targetVillager.z - m.z;
          const vDist = Math.max(0.2, Math.hypot(vdx, vdz));
          m.targetYaw = Math.atan2(vdx, vdz);
          targetVillager.hp -= 3;
          targetVillager.hurtFlash = 0.3;
          targetVillager.fleeTimer = 3.5;
          targetVillager.aiState = 'flee';
          targetVillager.kbx = (vdx / vDist) * 4.5;
          targetVillager.kbz = (vdz / vDist) * 4.5;
          targetVillager.vy = 4.2;
          if (sound) sound.playMobHurt('villager');
          if (particles) particles.spawnMobHit(targetVillager.x, targetVillager.y + 0.4, targetVillager.z);
          desiredSpeed = 0;
        } else if (distToPlayer2 <= 1.85 * 1.85 && Math.abs(playerPos[1] - m.y) < 1.8 && onPlayerHit && m.attackCooldown <= 0) {
          m.attackCooldown = 1.1;
          m.targetYaw = Math.atan2(pdx, pdz);
          const dist = Math.max(0.2, Math.sqrt(distToPlayer2));
          onPlayerHit(3, [(pdx / dist) * 5.0, 3.6, (pdz / dist) * 5.0]);
          desiredSpeed = 0;
        } else {
          m.aiState = 'wander';
          desiredSpeed = 0.8;
        }
      } else if (m.type === 'villager') {
        // 1. Flee nearby zombies!
        let threat = null;
        for (const other of this.mobs) {
          if (other.type === 'zombie') {
            const d2 = (other.x - m.x) ** 2 + (other.z - m.z) ** 2;
            if (d2 < 10 * 10) { threat = other; break; }
          }
        }
        if (threat) {
          m.aiState = 'flee';
          m.targetYaw = Math.atan2(m.x - threat.x, m.z - threat.z);
          desiredSpeed = 3.1;
        } else if (distToPlayer2 < 5.5 * 5.5) {
          // 2. Polite curiosity: pause & face the player, occasionally say "Hmm!"
          m.aiState = 'social';
          m.targetYaw = Math.atan2(pdx, pdz);
          desiredSpeed = 0;
          if (m.greetCooldown <= 0 && sound && distToPlayer2 < 4.5 * 4.5) {
            m.greetCooldown = 8 + Math.random() * 10;
            sound.playMobHurt('villager');
          }
        } else {
          m.stateTimer -= step;
          if (m.stateTimer <= 0) {
            const distHome2 = (m.x - m.homeX) ** 2 + (m.z - m.homeZ) ** 2;
            // At night, stay close to warm village center torches
            const maxHomeR = dayFactor < 0.25 ? 6.5 : 15.0;
            if (distHome2 > maxHomeR * maxHomeR) {
              m.aiState = 'wander';
              m.targetYaw = Math.atan2(m.homeX - m.x, m.homeZ - m.z) + (Math.random() - 0.5) * 0.4;
              m.stateTimer = 2.5 + Math.random() * 2.0;
            } else if (Math.random() < 0.62) {
              m.aiState = 'wander';
              m.targetYaw += (Math.random() - 0.5) * 2.0;
              m.stateTimer = 2.2 + Math.random() * 3.0;
            } else {
              m.aiState = 'idle';
              m.stateTimer = 1.8 + Math.random() * 2.8;
            }
          }
          desiredSpeed = m.aiState === 'wander' ? baseSpd : 0;
        }
      } else {
        // Herd animals (Pig, Sheep, Cow, Chicken)
        m.stateTimer -= step;
        if (m.stateTimer <= 0) {
          const r = Math.random();
          if (r < 0.52) {
            m.aiState = 'wander';
            m.stateTimer = 2.2 + Math.random() * 3.4;
            // Flocking cohesion: gently steer toward same-species herd centroid if nearby
            let sumX = 0, sumZ = 0, count = 0;
            for (const other of this.mobs) {
              if (other === m || other.type !== m.type) continue;
              const d2 = (other.x - m.x) ** 2 + (other.z - m.z) ** 2;
              if (d2 > 4.5 * 4.5 && d2 < 22 * 22) {
                sumX += other.x; sumZ += other.z; count++;
              }
            }
            if (count > 0 && Math.random() < 0.65) {
              m.targetYaw = Math.atan2(sumX / count - m.x, sumZ / count - m.z) + (Math.random() - 0.5) * 0.8;
            } else {
              m.targetYaw += (Math.random() - 0.5) * 2.2;
            }
          } else if (r < 0.82) {
            m.aiState = 'graze';
            m.stateTimer = 2.4 + Math.random() * 3.0;
          } else {
            m.aiState = 'idle';
            m.stateTimer = 1.4 + Math.random() * 2.2;
            // Occasional curious glance at nearby player
            if (distToPlayer2 < 8 * 8) {
              m.targetYaw = Math.atan2(pdx, pdz);
            }
          }
        }
        desiredSpeed = m.aiState === 'wander' ? baseSpd : 0;
      }

      // Smart cliff / water / cactus / wall look-ahead steering
      if (desiredSpeed > 0.1 && !this.isDirectionSafe(world, m, m.targetYaw)) {
        // Test steering left vs right to find an open path smoothly
        if (this.isDirectionSafe(world, m, m.targetYaw + 0.9)) {
          m.targetYaw += 0.9;
        } else if (this.isDirectionSafe(world, m, m.targetYaw - 0.9)) {
          m.targetYaw -= 0.9;
        } else {
          m.targetYaw += Math.PI * 0.85;
          desiredSpeed *= 0.4;
        }
      }

      // Smooth shortest-angle yaw interpolation & smooth speed acceleration
      let angleDiff = m.targetYaw - m.yaw;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      m.yaw += angleDiff * Math.min(1, step * (m.aiState === 'flee' ? 11 : 5.5));

      m.curSpeed += (desiredSpeed - m.curSpeed) * Math.min(1, step * 7.5);
      m.moving = m.curSpeed > 0.2;

      // Soft mob-to-mob separation so mobs never clip inside each other
      let sepX = 0, sepZ = 0;
      for (let j = 0; j < this.mobs.length; j++) {
        if (i === j) continue;
        const o = this.mobs[j];
        const sdx = m.x - o.x;
        const sdz = m.z - o.z;
        const sd2 = sdx * sdx + sdz * sdz;
        if (sd2 > 0.001 && sd2 < 0.85 * 0.85) {
          const invD = 1 / Math.sqrt(sd2);
          const push = (0.85 - Math.sqrt(sd2)) * 2.2;
          sepX += sdx * invD * push;
          sepZ += sdz * invD * push;
        }
      }

      const kbDecay = Math.exp(-(m.onGround ? 7.5 : 1.8) * step);
      m.kbx *= kbDecay;
      m.kbz *= kbDecay;
      if (Math.abs(m.kbx) < 0.05) m.kbx = 0;
      if (Math.abs(m.kbz) < 0.05) m.kbz = 0;

      m.vx = Math.sin(m.yaw) * m.curSpeed + sepX + m.kbx;
      m.vz = Math.cos(m.yaw) * m.curSpeed + sepZ + m.kbz;

      const inWater = isBlockLiquid(world.getBlock(m.x, m.y + 0.3, m.z));
      if (inWater) {
        m.vy = 2.8;
      } else {
        // Chickens flutter down gently with slow-fall gliding!
        const minFall = m.type === 'chicken' ? -3.0 : -24.0;
        m.vy = Math.max(m.vy - (m.type === 'chicken' ? 12 : 22) * step, minFall);
      }

      // Horizontal collision + smooth 1-block step-up hop
      const nx = m.x + m.vx * step;
      const nz = m.z + m.vz * step;
      const rad = m.type === 'chicken' ? 0.22 : 0.34;
      const blockedX = isBlockSolid(world.getBlock(nx + Math.sign(m.vx) * rad, m.y + 0.25, m.z));
      const blockedZ = isBlockSolid(world.getBlock(m.x, m.y + 0.25, nz + Math.sign(m.vz) * rad));

      if (!blockedX) {
        m.x = nx;
      } else if (m.onGround && !isBlockSolid(world.getBlock(nx + Math.sign(m.vx) * rad, m.y + 1.25, m.z))) {
        m.vy = 6.9;
        m.onGround = false;
      } else {
        m.targetYaw += 1.2;
      }

      if (!blockedZ) {
        m.z = nz;
      } else if (m.onGround && !isBlockSolid(world.getBlock(m.x, m.y + 1.25, nz + Math.sign(m.vz) * rad))) {
        m.vy = 6.9;
        m.onGround = false;
      } else {
        m.targetYaw -= 1.2;
      }

      // Vertical resolve with sub-stepping to prevent high-speed fall tunneling
      const vSub = Math.max(1, Math.ceil(Math.abs(m.vy * step) / 0.4));
      const vDt = step / vSub;
      let landed = false;
      for (let vs = 0; vs < vSub; vs++) {
        const ny = m.y + m.vy * vDt;
        if (m.vy < 0 && isBlockSolid(world.getBlock(m.x, ny, m.z))) {
          m.y = Math.floor(ny) + 1.001;
          m.vy = 0;
          landed = true;
          break;
        }
        m.y = ny;
      }
      m.onGround = landed;

      // Smooth leg swing amplitude & grazing grass nibble particles
      const targetLegAmp = m.curSpeed > 0.15 ? Math.min(0.75, m.curSpeed * 0.34) : 0.0;
      m.legAmp += (targetLegAmp - m.legAmp) * Math.min(1, step * 10);
      if (m.legAmp > 0.01) {
        m.walkPhase += step * Math.max(m.curSpeed, 1.0) * 4.8;
      }

      m.grazePhase += step * 3.2;
      const isGrazing = m.aiState === 'graze' && m.onGround && m.type !== 'villager' && m.type !== 'zombie';
      const targetDip = isGrazing ? (0.11 + Math.sin(m.grazePhase) * 0.055) : 0;
      m.headDip += (targetDip - m.headDip) * Math.min(1, step * 6);
      if (isGrazing && particles && Math.random() < 0.04) {
        const under = world.getBlock(m.x, m.y - 0.2, m.z);
        if (under === BLOCK.GRASS) {
          particles.spawnFootstep(m.x + Math.sin(m.yaw) * 0.45, m.y, m.z + Math.cos(m.yaw) * 0.45, BLOCK.GRASS, 1);
        }
      }
      // Remove mobs killed during update (e.g., villager slain by zombie)
      if (m.hp <= 0) {
        this.mobs.splice(i, 1);
        continue;
      }
    }

    // Update primed TNT entities (spray sizzling fuse sparks!)
    for (let i = this.primedTNTs.length - 1; i >= 0; i--) {
      const t = this.primedTNTs[i];
      t.fuse -= step;
      if (particles && Math.random() < 0.75) {
        particles.spawnFuseSpark(t.x, t.y, t.z);
      }
      t.vy -= 20 * step;
      const nx = t.x + t.vx * step;
      const ny = t.y + t.vy * step;
      const nz = t.z + t.vz * step;

      if (!isBlockSolid(world.getBlock(nx, t.y, t.z))) t.x = nx;
      if (!isBlockSolid(world.getBlock(t.x, t.y, nz))) t.z = nz;
      if (t.vy < 0 && isBlockSolid(world.getBlock(t.x, ny - 0.5, t.z))) {
        t.y = Math.floor(ny - 0.5) + 1.5;
        t.vy = 0;
        t.vx *= 0.6;
        t.vz *= 0.6;
      } else {
        t.y = ny;
      }

      if (t.fuse <= 0) {
        this.primedTNTs.splice(i, 1);
        onTNTExplode?.(Math.floor(t.x), Math.floor(t.y), Math.floor(t.z));
      }
    }

    // Update 3D Oak Boats (buoyancy, water drag, land gravity, collision & wake splashes)
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      const blockAt = world.getBlock(b.x, b.y + 0.15, b.z);
      const blockBelow = world.getBlock(b.x, b.y - 0.12, b.z);
      b.inWater = isBlockLiquid(blockAt) || isBlockLiquid(blockBelow);

      if (b.inWater) {
        // Target water surface height (water surface sits at floor(y) + 0.88)
        let waterY = Math.floor(b.y);
        if (isBlockLiquid(world.getBlock(b.x, waterY + 1, b.z))) waterY += 1;
        else if (!isBlockLiquid(world.getBlock(b.x, waterY, b.z))) waterY -= 1;
        const targetY = waterY + 0.68;
        const buoyAccel = (targetY - b.y) * 28.0 - b.vy * 6.5;
        b.vy += buoyAccel * step;
        const waterDrag = Math.exp(-2.2 * step);
        b.vx *= waterDrag;
        b.vz *= waterDrag;
        b.onGround = false;
      } else {
        b.vy = Math.max(b.vy - 24.0 * step, -28.0);
        const landDrag = Math.exp(-(b.onGround ? 6.5 : 0.9) * step);
        b.vx *= landDrag;
        b.vz *= landDrag;
      }

      b.yaw += b.yawVel * step;
      b.yawVel *= Math.exp(-7.5 * step);

      // Horizontal collision (radius 0.58)
      const rad = 0.58;
      const nx = b.x + b.vx * step;
      if (!isBlockSolid(world.getBlock(nx + Math.sign(b.vx) * rad, b.y + 0.25, b.z))) {
        b.x = nx;
      } else {
        b.vx *= -0.2;
      }

      const nz = b.z + b.vz * step;
      if (!isBlockSolid(world.getBlock(b.x, b.y + 0.25, nz + Math.sign(b.vz) * rad))) {
        b.z = nz;
      } else {
        b.vz *= -0.2;
      }

      const ny = b.y + b.vy * step;
      if (b.vy < 0 && isBlockSolid(world.getBlock(b.x, ny, b.z))) {
        b.y = Math.floor(ny) + 1.001;
        b.vy = 0;
        b.onGround = true;
      } else {
        b.y = ny;
        if (!b.inWater) b.onGround = false;
      }

      // Wake water splash particles & flowing water current push on boats
      if (b.inWater && world.getWaterFlowDir) {
        const [fx, fz] = world.getWaterFlowDir(b.x, b.y, b.z);
        b.vx += fx * 5.2 * step;
        b.vz += fz * 5.2 * step;
      }
      const spd = Math.hypot(b.vx, b.vz);
      if (b.inWater && spd > 1.8) {
        b.oarPhase += step * Math.min(12, spd * 1.6);
        b.splashTimer += step;
        if (b.splashTimer >= 0.11 && particles) {
          b.splashTimer = 0;
          const backX = b.x - Math.sin(b.yaw) * 0.72;
          const backZ = b.z - Math.cos(b.yaw) * 0.72;
          particles.spawnWaterSplash(backX, b.y + 0.1, backZ, 3);
        }
      }
    }

    // Update 3D Dropped Items (gravity, bounce, water current, rotation, magnetic player pickup!)
    for (let i = this.droppedItems.length - 1; i >= 0; i--) {
      const it = this.droppedItems[i];
      it.age += step;
      it.yaw += step * 2.3;
      if (it.pickupDelay > 0) it.pickupDelay -= step;
      if (it.age > 180) {
        this.droppedItems.splice(i, 1);
        continue;
      }

      const inWater = isBlockLiquid(world.getBlock(it.x, it.y + 0.1, it.z));
      if (inWater) {
        it.vy = Math.min(1.8, it.vy + 10.0 * step);
        if (world.getWaterFlowDir) {
          const [fx, fz] = world.getWaterFlowDir(it.x, it.y, it.z);
          it.vx += fx * 6.0 * step;
          it.vz += fz * 6.0 * step;
        }
        const drag = Math.exp(-3.0 * step);
        it.vx *= drag;
        it.vz *= drag;
      } else {
        it.vy = Math.max(it.vy - 20.0 * step, -20.0);
        const drag = Math.exp(-(it.onGround ? 8.0 : 1.0) * step);
        it.vx *= drag;
        it.vz *= drag;
      }

      // Magnetic attraction toward player when within 2.4 blocks
      if (it.pickupDelay <= 0 && onPickupItem) {
        const pdx = playerPos[0] - it.x;
        const pdy = (playerPos[1] + 0.85) - it.y;
        const pdz = playerPos[2] - it.z;
        const dist = Math.hypot(pdx, pdy, pdz);
        if (dist < 0.85) {
          const rem = onPickupItem(it.id, it.count);
          if (rem <= 0) {
            this.droppedItems.splice(i, 1);
            continue;
          } else if (rem < it.count) {
            it.count = rem;
            it.pickupDelay = 0.4;
          }
        } else if (dist < 2.5) {
          const pull = (1 - dist / 2.5) * 14.0;
          it.vx += (pdx / dist) * pull * step * 6;
          it.vy += (pdy / dist) * pull * step * 6;
          it.vz += (pdz / dist) * pull * step * 6;
        }
      }

      const nx = it.x + it.vx * step;
      const nz = it.z + it.vz * step;
      const ny = it.y + it.vy * step;
      if (!isBlockSolid(world.getBlock(nx, it.y + 0.12, it.z))) it.x = nx;
      else it.vx *= -0.3;
      if (!isBlockSolid(world.getBlock(it.x, it.y + 0.12, nz))) it.z = nz;
      else it.vz *= -0.3;
      if (it.vy < 0 && isBlockSolid(world.getBlock(it.x, ny, it.z))) {
        it.y = Math.floor(ny) + 1.005;
        it.vy = Math.abs(it.vy) > 2.2 ? -it.vy * 0.25 : 0;
        it.onGround = true;
      } else {
        it.y = ny;
        it.onGround = false;
      }
    }

    // Update 3D Falling Gravity Blocks (Sand physics: smooth acceleration, settles into block or drops on torch!)
    for (let i = this.fallingBlocks.length - 1; i >= 0; i--) {
      const fb = this.fallingBlocks[i];
      fb.age += step;
      fb.vy = Math.max(fb.vy - 22.0 * step, -26.0);

      // Sub-step vertical fall to prevent tunneling through thin floors
      const vSub = Math.max(1, Math.ceil(Math.abs(fb.vy * step) / 0.4));
      const vDt = step / vSub;
      let landed = false;
      const bx = Math.floor(fb.x);
      const bz = Math.floor(fb.z);

      for (let s = 0; s < vSub; s++) {
        const ny = fb.y + fb.vy * vDt;
        const bottomY = ny - 0.5;
        if (bottomY < 0.5) {
          this.fallingBlocks.splice(i, 1);
          landed = true;
          break;
        }
        const belowY = Math.floor(bottomY);
        const belowBlock = world.getBlock(bx, belowY, bz);
        if (isBlockSolid(belowBlock) || belowBlock === BLOCK.BED || belowBlock === BLOCK.WOOD_DOOR_CLOSED) {
          const placeY = belowY + 1;
          const destBlock = world.getBlock(bx, placeY, bz);
          const isTorchLike = (
            destBlock === BLOCK.TORCH ||
            destBlock === BLOCK.REDSTONE_TORCH ||
            destBlock === BLOCK.REDSTONE_TORCH_OFF ||
            destBlock === BLOCK.LEVER_OFF ||
            destBlock === BLOCK.LEVER_ON ||
            destBlock === BLOCK.PRESSURE_PLATE
          );
          if (isTorchLike) {
            // Classic Minecraft mechanic: sand falling onto a torch breaks into a dropped item!
            this.spawnDroppedItem(bx + 0.5, placeY + 0.35, bz + 0.5, fb.blockId, 1);
          } else {
            world.setBlock(bx, placeY, bz, fb.blockId);
          }
          if (sound) sound.playPlace('sand');
          if (particles) particles.spawnFootstep(bx + 0.5, placeY + 0.05, bz + 0.5, fb.blockId, 6);
          this.fallingBlocks.splice(i, 1);
          landed = true;
          break;
        }
        fb.y = ny;
      }
      if (!landed && fb.age > 12) {
        this.fallingBlocks.splice(i, 1);
      }
    }
  }

  buildMesh() {
    const buf = this.vertexData;
    const maxWrite = buf.length - 36 * ENTITY_FLOATS_PER_VERTEX * 10;
    let w = 0;

    for (let i = 0; i < this.mobs.length && w < maxWrite; i++) {
      const m = this.mobs[i];
      const legSwing = Math.sin(m.walkPhase) * m.legAmp;
      const walkBounce = Math.abs(Math.sin(m.walkPhase)) * 0.032 * (m.legAmp / 0.5);
      const hurt = m.hurtFlash > 0;
      const by = m.y + walkBounce;
      const hd = m.headDip;

      if (m.type === 'pig') {
        const bodyCol = hurt ? COL.HURT_1 : COL.PIG_BODY;
        const snoutCol = hurt ? COL.HURT_2 : COL.PIG_SNOUT;
        const legCol = hurt ? COL.HURT_3 : COL.PIG_LEG;
        const eyeCol = COL.PIG_EYE;

        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.54, 0, 0.27, 0.22, 0.42, bodyCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.66 - hd, 0.46, 0.21, 0.21, 0.21, bodyCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.60 - hd, 0.68, 0.12, 0.08, 0.05, snoutCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.11, 0.70 - hd, 0.67, 0.035, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.11, 0.70 - hd, 0.67, 0.035, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.16, 0.17,  0.26, 0.085, 0.17, 0.085, legCol,  legSwing, 0.17);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.16, 0.17,  0.26, 0.085, 0.17, 0.085, legCol, -legSwing, 0.17);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.16, 0.17, -0.26, 0.085, 0.17, 0.085, legCol, -legSwing, 0.17);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.16, 0.17, -0.26, 0.085, 0.17, 0.085, legCol,  legSwing, 0.17);
      } else if (m.type === 'sheep') {
        const woolCol = hurt ? COL.HURT_4 : COL.SHEEP_WOOL;
        const faceCol = hurt ? COL.HURT_1 : COL.SHEEP_FACE;
        const legCol = hurt ? COL.HURT_5 : COL.SHEEP_LEG;
        const eyeCol = COL.SHEEP_EYE;

        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.66, 0, 0.31, 0.27, 0.45, woolCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.84 - hd, 0.48, 0.21, 0.20, 0.22, woolCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.78 - hd, 0.62, 0.16, 0.15, 0.12, faceCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.09, 0.82 - hd, 0.74, 0.032, 0.032, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.09, 0.82 - hd, 0.74, 0.032, 0.032, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.17, 0.22,  0.28, 0.085, 0.22, 0.085, legCol,  legSwing, 0.22);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.17, 0.22,  0.28, 0.085, 0.22, 0.085, legCol, -legSwing, 0.22);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.17, 0.22, -0.28, 0.085, 0.22, 0.085, legCol, -legSwing, 0.22);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.17, 0.22, -0.28, 0.085, 0.22, 0.085, legCol,  legSwing, 0.22);
      } else if (m.type === 'cow') {
        const hideCol = hurt ? COL.HURT_1 : COL.COW_HIDE;
        const spotCol = hurt ? COL.HURT_6 : COL.COW_SPOT;
        const hornCol = COL.COW_HORN;
        const eyeCol = COL.COW_EYE;

        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.76, 0, 0.32, 0.28, 0.48, hideCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0.14, 0.82, -0.06, 0.20, 0.16, 0.22, spotCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.94 - hd, 0.56, 0.22, 0.22, 0.20, hideCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.22, 1.12 - hd, 0.54, 0.04, 0.09, 0.04, hornCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.22, 1.12 - hd, 0.54, 0.04, 0.09, 0.04, hornCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.10, 0.96 - hd, 0.76, 0.035, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.10, 0.96 - hd, 0.76, 0.035, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.18, 0.24,  0.30, 0.09, 0.24, 0.09, hideCol,  legSwing, 0.24);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.18, 0.24,  0.30, 0.09, 0.24, 0.09, hideCol, -legSwing, 0.24);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.18, 0.24, -0.30, 0.09, 0.24, 0.09, hideCol, -legSwing, 0.24);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.18, 0.24, -0.30, 0.09, 0.24, 0.09, hideCol,  legSwing, 0.24);
      } else if (m.type === 'chicken') {
        const bodyCol = hurt ? COL.HURT_2 : COL.CHICK_BODY;
        const beakCol = COL.CHICK_BEAK;
        const wattleCol = COL.CHICK_WATTLE;
        const eyeCol = COL.COW_EYE;
        const flap = (!m.onGround ? Math.sin(m.walkPhase * 4.0) * 0.12 : 0);

        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.34, 0, 0.16, 0.14, 0.20, bodyCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.18, 0.36 + flap, 0, 0.035, 0.10, 0.15, bodyCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.18, 0.36 + flap, 0, 0.035, 0.10, 0.15, bodyCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.52 - hd * 0.5, 0.16, 0.10, 0.12, 0.10, bodyCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.50 - hd * 0.5, 0.28, 0.06, 0.035, 0.05, beakCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.44 - hd * 0.5, 0.26, 0.035, 0.04, 0.03, wattleCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.06, 0.55 - hd * 0.5, 0.26, 0.022, 0.022, 0.015, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.06, 0.55 - hd * 0.5, 0.26, 0.022, 0.022, 0.015, eyeCol);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.07, 0.10, 0.02, 0.025, 0.10, 0.025, beakCol,  legSwing, 0.10);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.07, 0.10, 0.02, 0.025, 0.10, 0.025, beakCol, -legSwing, 0.10);
      } else if (m.type === 'villager') {
        const robeCol = hurt ? COL.HURT_1 : COL.VIL_ROBES[m.variant % 3];
        const skinCol = hurt ? COL.HURT_4 : COL.VIL_SKIN;
        const eyeCol = COL.VIL_EYE;
        const legCol = COL.VIL_LEG;

        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.96, 0, 0.24, 0.38, 0.16, robeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.00, 0.19, 0.28, 0.10, 0.10, robeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.56, 0.02, 0.20, 0.24, 0.20, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.46, 0.24, 0.055, 0.10, 0.06, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.09, 1.56, 0.22, 0.035, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.09, 1.56, 0.22, 0.035, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.10, 0.29, 0, 0.095, 0.29, 0.095, legCol,  legSwing, 0.29);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.10, 0.29, 0, 0.095, 0.29, 0.095, legCol, -legSwing, 0.29);
      } else if (m.type === 'zombie') {
        const skinCol = hurt ? COL.HURT_1 : COL.ZOM_SKIN;
        const shirtCol = hurt ? COL.HURT_2 : COL.ZOM_SHIRT;
        const pantsCol = COL.ZOM_PANTS;
        const eyeCol = COL.ZOM_EYE;

        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.96, 0, 0.23, 0.34, 0.14, shirtCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.50, 0, 0.21, 0.21, 0.21, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.08, 1.52, 0.21, 0.04, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.08, 1.52, 0.21, 0.04, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.32, 1.16, 0.26, 0.09, 0.09, 0.30, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.32, 1.16, 0.26, 0.09, 0.09, 0.30, skinCol);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.10, 0.31, 0, 0.095, 0.31, 0.095, pantsCol,  legSwing, 0.31);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.10, 0.31, 0, 0.095, 0.31, 0.095, pantsCol, -legSwing, 0.31);
      }
    }

    for (let i = 0; i < this.primedTNTs.length && w < buf.length - 36 * ENTITY_FLOATS_PER_VERTEX; i++) {
      const t = this.primedTNTs[i];
      const flash = Math.floor(t.fuse * 9) % 2 === 0;
      const swell = t.fuse < 0.35 ? (1 + (0.35 - t.fuse) * 0.65) : 1.0;
      const col = flash ? COL.TNT_FLASH : COL.TNT_RED;
      w = writeOrientedBox(buf, w, t.x, t.y, t.z, 0, 0, 0, 0, 0.5 * swell, 0.5 * swell, 0.5 * swell, col);
    }

    // 3D Falling Sand Blocks!
    for (let i = 0; i < this.fallingBlocks.length && w < buf.length - 36 * ENTITY_FLOATS_PER_VERTEX * 2; i++) {
      const fb = this.fallingBlocks[i];
      w = writeOrientedBox(buf, w, fb.x, fb.y, fb.z, 0, 0, 0, 0, 0.495, 0.495, 0.495, COL.SAND_BODY);
    }

    // 3D Oak Boats (hull deck, 4 walls, bench seat, animated left & right oars!)
    for (let i = 0; i < this.boats.length && w < buf.length - 36 * ENTITY_FLOATS_PER_VERTEX * 8; i++) {
      const b = this.boats[i];
      const bob = b.inWater ? Math.sin(this.animTime * 2.6 + b.x * 0.7) * 0.035 : 0;
      const by = b.y + bob;
      const oarSwing = Math.sin(b.oarPhase) * 0.55;

      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw, 0, 0.07, 0, 0.52, 0.07, 0.72, COL.HULL_DARK);
      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw, -0.52, 0.26, 0, 0.07, 0.19, 0.74, COL.HULL_LIGHT);
      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw,  0.52, 0.26, 0, 0.07, 0.19, 0.74, COL.HULL_LIGHT);
      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw, 0, 0.26,  0.72, 0.52, 0.19, 0.08, COL.HULL_LIGHT);
      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw, 0, 0.26, -0.72, 0.52, 0.19, 0.08, COL.HULL_LIGHT);
      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw, 0, 0.24, -0.10, 0.46, 0.05, 0.14, COL.HULL_DARK);
      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw, -0.76, 0.30, 0.05, 0.24, 0.04, 0.05, COL.OAR, oarSwing, 0.0);
      w = writeOrientedBox(buf, w, b.x, by, b.z, b.yaw,  0.76, 0.30, 0.05, 0.24, 0.04, 0.05, COL.OAR, oarSwing, 0.0);
    }

    // 3D Floating & Rotating Dropped Items
    for (let i = 0; i < this.droppedItems.length && w < buf.length - 36 * ENTITY_FLOATS_PER_VERTEX * 2; i++) {
      const it = this.droppedItems[i];
      const bob = 0.22 + Math.sin(this.animTime * 3.4 + it.age * 2.0) * 0.07;
      const iy = it.y + bob;
      let mainCol = COL.ITEM_DEFAULT;
      let accentCol = null;
      let sx = 0.14, sy = 0.14, sz = 0.14;

      if (it.id === ITEM.RAW_PORK) {
        mainCol = COL.ITEM_PORK; accentCol = COL.ITEM_PORK_FAT; sx = 0.16; sy = 0.08; sz = 0.13;
      } else if (it.id === ITEM.RAW_BEEF) {
        mainCol = COL.ITEM_BEEF; accentCol = COL.ITEM_BEEF_FAT; sx = 0.16; sy = 0.08; sz = 0.13;
      } else if (it.id === ITEM.RAW_CHICKEN) {
        mainCol = COL.ITEM_CHICK; accentCol = COL.ITEM_CHICK_BONE; sx = 0.13; sy = 0.10; sz = 0.13;
      } else if (it.id === ITEM.WOOL) {
        mainCol = COL.ITEM_WOOL; sx = 0.16; sy = 0.16; sz = 0.16;
      } else if (it.id === ITEM.COAL) {
        mainCol = COL.ITEM_COAL; sx = 0.13; sy = 0.13; sz = 0.13;
      } else if (it.id === ITEM.IRON_INGOT) {
        mainCol = COL.ITEM_IRON; sx = 0.17; sy = 0.07; sz = 0.10;
      } else if (it.id === BLOCK.REDSTONE_WIRE) {
        mainCol = COL.ITEM_REDSTONE; sx = 0.14; sy = 0.07; sz = 0.14;
      } else if (it.id === BLOCK.SAND) {
        mainCol = COL.ITEM_SAND; sx = 0.15; sy = 0.15; sz = 0.15;
      }

      w = writeOrientedBox(buf, w, it.x, iy, it.z, it.yaw, 0, 0, 0, sx, sy, sz, mainCol);
      if (accentCol) {
        w = writeOrientedBox(buf, w, it.x, iy, it.z, it.yaw, 0.05, 0.03, 0.04, sx * 0.42, sy * 0.7, sz * 0.42, accentCol);
      }
    }

    return buf.subarray(0, w);
  }
}
