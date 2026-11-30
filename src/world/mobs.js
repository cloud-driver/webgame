// Roaming 3D Voxel Mobs (Pigs & Sheep) + Primed Exploding TNT Entities
// Emits colored-voxel geometry: [px, py, pz, nx, ny, nz, r, g, b] (9 floats per vertex)
import { BLOCK, isBlockSolid, isBlockLiquid } from './blocks.js';
import { SEA_LEVEL } from './world.js';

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
    this.spawnTimer = 0;
    // Pre-allocated vertex buffer (up to 24 mobs * 11 boxes + 24 primed TNTs)
    this.vertexData = new Float32Array(300 * 36 * ENTITY_FLOATS_PER_VERTEX);
  }

  clear() {
    this.mobs.length = 0;
    this.primedTNTs.length = 0;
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
    return {
      type,
      x, y, z,
      vx: 0, vy: 0, vz: 0,
      yaw: startYaw,
      targetYaw: startYaw,
      walkPhase: Math.random() * Math.PI * 2,
      legAmp: 0,
      grazePhase: Math.random() * 6.28,
      headDip: 0,
      stateTimer: 1 + Math.random() * 3,
      moving: Math.random() < 0.65,
      fleeTimer: 0,
      hurtFlash: 0,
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
    // Avoid duplicates if villagers already live near this village
    let existing = 0;
    for (const m of this.mobs) {
      if (m.type === 'villager' && (m.x - village.x) ** 2 + (m.z - village.z) ** 2 < 24 * 24) {
        existing++;
      }
    }
    const toSpawn = Math.max(0, 4 - existing);
    const spots = [
      [village.x + 4, village.z + 1],
      [village.x - 4, village.z - 2],
      [village.x + 2, village.z - 6],
      [village.x - 3, village.z + 5],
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

  /**
   * Checks if player punched a nearby mob; makes it jump, flash, emit hit sparks, and flee with sound.
   */
  tryPunchMob(eyePos, fwdDir, sound, particles) {
    for (const m of this.mobs) {
      const dx = m.x - eyePos[0];
      const dy = (m.y + 0.55) - eyePos[1];
      const dz = m.z - eyePos[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 4.2 || dist < 0.2) continue;
      const dot = (dx * fwdDir[0] + dy * fwdDir[1] + dz * fwdDir[2]) / dist;
      if (dot > 0.91) {
        m.fleeTimer = 3.2;
        m.hurtFlash = 0.28;
        m.moving = true;
        m.targetYaw = Math.atan2(dx, dz);
        m.vy = 5.4;
        if (sound) sound.playMobHurt(m.type);
        if (particles) particles.spawnMobHit(m.x, m.y, m.z);
        return true;
      }
    }
    return false;
  }

  update(dt, world, playerPos, onTNTExplode, particles, dayFactor = 1.0) {
    const step = Math.min(dt, 0.05);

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

    // Update mobs
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      const dist2 = (m.x - playerPos[0]) ** 2 + (m.z - playerPos[2]) ** 2;
      if (dist2 > 75 * 75) {
        this.mobs.splice(i, 1);
        continue;
      }

      // Zombies burn in bright daylight!
      if (m.type === 'zombie' && dayFactor > 0.65) {
        m.hurtFlash = 0.2;
        if (particles && Math.random() < 0.25) {
          particles.spawnTorchEmber(m.x - 0.5, m.y + 0.9, m.z - 0.5);
        }
        m.stateTimer -= step * 2.0;
        if (m.stateTimer < -3.0) {
          this.mobs.splice(i, 1);
          continue;
        }
      }

      if (m.hurtFlash > 0) m.hurtFlash = Math.max(0, m.hurtFlash - step);
      if (m.fleeTimer > 0) {
        m.fleeTimer -= step;
      } else if (m.type === 'zombie' && dist2 < 24 * 24 && dist2 > 2.2 * 2.2) {
        // Zombies shamble toward the player at night
        m.moving = true;
        m.targetYaw = Math.atan2(playerPos[0] - m.x, playerPos[2] - m.z);
      } else {
        m.stateTimer -= step;
        if (m.stateTimer <= 0) {
          m.moving = Math.random() < 0.64;
          m.stateTimer = m.moving ? (2.0 + Math.random() * 3.5) : (1.5 + Math.random() * 2.5);
          if (m.moving) {
            if (m.type === 'villager' && (m.x - m.homeX) ** 2 + (m.z - m.homeZ) ** 2 > 14 * 14) {
              // Keep villagers wandering near their village square
              m.targetYaw = Math.atan2(m.homeX - m.x, m.homeZ - m.z) + (Math.random() - 0.5) * 0.6;
            } else {
              m.targetYaw += (Math.random() - 0.5) * 2.2;
            }
          }
        }
      }

      // Smooth shortest-angle yaw interpolation
      let angleDiff = m.targetYaw - m.yaw;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      m.yaw += angleDiff * Math.min(1, step * (m.fleeTimer > 0 ? 12 : 5.5));

      const baseSpd = m.type === 'chicken' ? 1.85 : m.type === 'zombie' ? 1.75 : m.type === 'villager' ? 1.55 : 1.4;
      const speed = m.fleeTimer > 0 ? 3.8 : (m.moving ? baseSpd : 0);
      m.vx = Math.sin(m.yaw) * speed;
      m.vz = Math.cos(m.yaw) * speed;

      const inWater = isBlockLiquid(world.getBlock(m.x, m.y + 0.3, m.z));
      if (inWater) {
        m.vy = 2.6;
      } else {
        m.vy = Math.max(m.vy - 22 * step, -24);
      }

      // Horizontal step + auto-hop 1-block ledges
      const nx = m.x + m.vx * step;
      const nz = m.z + m.vz * step;
      const blockedX = isBlockSolid(world.getBlock(nx + Math.sign(m.vx) * 0.35, m.y + 0.25, m.z));
      const blockedZ = isBlockSolid(world.getBlock(m.x, m.y + 0.25, nz + Math.sign(m.vz) * 0.35));

      if (!blockedX) {
        m.x = nx;
      } else if (m.onGround && !isBlockSolid(world.getBlock(nx + Math.sign(m.vx) * 0.35, m.y + 1.2, m.z))) {
        m.vy = 6.8;
        m.onGround = false;
      } else {
        m.targetYaw += 1.5;
      }

      if (!blockedZ) {
        m.z = nz;
      } else if (m.onGround && !isBlockSolid(world.getBlock(m.x, m.y + 1.2, nz + Math.sign(m.vz) * 0.35))) {
        m.vy = 6.8;
        m.onGround = false;
      } else {
        m.targetYaw -= 1.5;
      }

      // Vertical resolve
      const ny = m.y + m.vy * step;
      if (m.vy < 0 && isBlockSolid(world.getBlock(m.x, ny, m.z))) {
        m.y = Math.floor(ny) + 1.001;
        m.vy = 0;
        m.onGround = true;
      } else {
        m.y = ny;
        m.onGround = false;
      }

      // Smooth leg swing amplitude & idle grazing head bob
      const targetLegAmp = speed > 0.1 ? (m.fleeTimer > 0 ? 0.72 : 0.5) : 0.0;
      m.legAmp += (targetLegAmp - m.legAmp) * Math.min(1, step * 10);
      if (m.legAmp > 0.01) {
        m.walkPhase += step * Math.max(speed, 1.0) * 4.8;
      }

      m.grazePhase += step * 2.6;
      const targetDip = (!m.moving && m.fleeTimer <= 0 && m.onGround)
        ? (0.08 + Math.sin(m.grazePhase) * 0.05)
        : 0;
      m.headDip += (targetDip - m.headDip) * Math.min(1, step * 6);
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
        const bodyCol = hurt ? [1.0, 0.35, 0.35] : [0.95, 0.66, 0.68];
        const snoutCol = hurt ? [1.0, 0.4, 0.4] : [0.88, 0.54, 0.58];
        const legCol = hurt ? [0.95, 0.3, 0.3] : [0.86, 0.56, 0.59];
        const eyeCol = [0.12, 0.12, 0.14];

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
        const woolCol = hurt ? [1.0, 0.45, 0.45] : [0.94, 0.94, 0.92];
        const faceCol = hurt ? [1.0, 0.35, 0.35] : [0.78, 0.68, 0.58];
        const legCol = hurt ? [0.9, 0.3, 0.3] : [0.72, 0.62, 0.54];
        const eyeCol = [0.10, 0.10, 0.12];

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
        const hideCol = hurt ? [1.0, 0.35, 0.35] : [0.36, 0.24, 0.16];
        const spotCol = hurt ? [1.0, 0.5, 0.5] : [0.88, 0.86, 0.82];
        const hornCol = [0.76, 0.74, 0.68];
        const eyeCol = [0.08, 0.08, 0.10];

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
        const bodyCol = hurt ? [1.0, 0.4, 0.4] : [0.96, 0.96, 0.95];
        const beakCol = [0.94, 0.70, 0.16];
        const wattleCol = [0.85, 0.16, 0.16];
        const eyeCol = [0.08, 0.08, 0.10];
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
        const robes = [
          [0.48, 0.32, 0.18], // Farmer brown
          [0.88, 0.88, 0.84], // Librarian white
          [0.24, 0.36, 0.52], // Artisan blue
        ];
        const robeCol = hurt ? [1.0, 0.35, 0.35] : robes[m.variant % 3];
        const skinCol = hurt ? [1.0, 0.45, 0.45] : [0.80, 0.60, 0.48];
        const eyeCol = [0.16, 0.58, 0.28]; // Iconic emerald eyes
        const legCol = [0.30, 0.22, 0.16];

        // Tall villager robe torso + crossed arms
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.96, 0, 0.24, 0.38, 0.16, robeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.00, 0.19, 0.28, 0.10, 0.10, robeCol);
        // Classic tall villager head + iconic big nose + emerald eyes
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.56, 0.02, 0.20, 0.24, 0.20, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.46, 0.24, 0.055, 0.10, 0.06, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.09, 1.56, 0.22, 0.035, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.09, 1.56, 0.22, 0.035, 0.035, 0.02, eyeCol);
        // 2 walking legs
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.10, 0.29, 0, 0.095, 0.29, 0.095, legCol,  legSwing, 0.29);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.10, 0.29, 0, 0.095, 0.29, 0.095, legCol, -legSwing, 0.29);
      } else if (m.type === 'zombie') {
        const skinCol = hurt ? [1.0, 0.35, 0.35] : [0.34, 0.56, 0.30];
        const shirtCol = hurt ? [1.0, 0.4, 0.4] : [0.16, 0.54, 0.58];
        const pantsCol = [0.24, 0.22, 0.48];
        const eyeCol = [0.06, 0.08, 0.06];

        // Torso + Head + Eyes
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 0.96, 0, 0.23, 0.34, 0.14, shirtCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, 0, 1.50, 0, 0.21, 0.21, 0.21, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.08, 1.52, 0.21, 0.04, 0.035, 0.02, eyeCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.08, 1.52, 0.21, 0.04, 0.035, 0.02, eyeCol);
        // Outstretched zombie arms
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw, -0.32, 1.16, 0.26, 0.09, 0.09, 0.30, skinCol);
        w = writeOrientedBox(buf, w, m.x, by, m.z, m.yaw,  0.32, 1.16, 0.26, 0.09, 0.09, 0.30, skinCol);
        // 2 shambling legs
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw, -0.10, 0.31, 0, 0.095, 0.31, 0.095, pantsCol,  legSwing, 0.31);
        w = writeOrientedBox(buf, w, m.x, m.y, m.z, m.yaw,  0.10, 0.31, 0, 0.095, 0.31, 0.095, pantsCol, -legSwing, 0.31);
      }
    }

    for (let i = 0; i < this.primedTNTs.length && w < buf.length - 36 * ENTITY_FLOATS_PER_VERTEX; i++) {
      const t = this.primedTNTs[i];
      const flash = Math.floor(t.fuse * 9) % 2 === 0;
      const swell = t.fuse < 0.35 ? (1 + (0.35 - t.fuse) * 0.65) : 1.0;
      const col = flash ? [1.0, 1.0, 1.0] : [0.88, 0.22, 0.18];
      w = writeOrientedBox(buf, w, t.x, t.y, t.z, 0, 0, 0, 0, 0.5 * swell, 0.5 * swell, 0.5 * swell, col);
    }

    return buf.subarray(0, w);
  }
}
