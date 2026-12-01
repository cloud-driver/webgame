// Upgraded 3D Rotating Voxel Particle System:
// Tumbling block shards, place dust, sprint/land dust, water splashes, torch embers, TNT fuse sparks & fireballs
import { TEX, getFaceTexture, isBlockSolid, isBlockEmissive } from '../world/blocks.js';
import { ATLAS_TILES } from './atlas.js';
import { FLOATS_PER_VERTEX } from '../world/mesher.js';

const MAX_PARTICLES = 640;
const VERTS_PER_CUBE = 36;
const TILE_STEP = 1 / ATLAS_TILES;
const UV_EPS = 0.0006;

const CUBE_FACES = [
  { n: [0, 1, 0],  c: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
  { n: [0, -1, 0], c: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
  { n: [1, 0, 0],  c: [[1, 1, 1], [1, -1, 1], [1, -1, -1], [1, 1, -1]] },
  { n: [-1, 0, 0], c: [[-1, 1, -1], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1]] },
  { n: [0, 0, 1],  c: [[-1, 1, 1], [-1, -1, 1], [1, -1, 1], [1, 1, 1]] },
  { n: [0, 0, -1], c: [[1, 1, -1], [1, -1, -1], [-1, -1, -1], [-1, 1, -1]] },
];
const TRI_IDX = [0, 1, 2, 0, 2, 3];

function tileUV(texIdx, sub = false) {
  const tx = (texIdx % ATLAS_TILES) * TILE_STEP;
  const ty = Math.floor(texIdx / ATLAS_TILES) * TILE_STEP;
  if (sub) {
    const subU = tx + (0.08 + Math.random() * 0.62) * TILE_STEP;
    const subV = ty + (0.08 + Math.random() * 0.62) * TILE_STEP;
    const span = 0.25 * TILE_STEP;
    return [subU, subV, subU + span, subV + span];
  }
  return [tx + UV_EPS, ty + UV_EPS, tx + TILE_STEP - UV_EPS, ty + TILE_STEP - UV_EPS];
}

export class ParticleSystem {
  constructor() {
    this.particles = [];
    this.vertexData = new Float32Array(MAX_PARTICLES * VERTS_PER_CUBE * FLOATS_PER_VERTEX);
    this.vertexCount = 0;
  }

  pushParticle(p) {
    if (this.particles.length >= MAX_PARTICLES) {
      // O(1) overwrite oldest slot via swap instead of O(N) shift()
      this.particles[0] = p;
      return;
    }
    this.particles.push(p);
  }

  spawnBlockBreak(bx, by, bz, blockId, count = 18) {
    const texIdx = getFaceTexture(blockId, 'side');
    const emissive = isBlockEmissive(blockId) ? 1.0 : 0.0;

    for (let i = 0; i < count; i++) {
      const [u0, v0, u1, v1] = tileUV(texIdx, true);
      const maxLife = 0.5 + Math.random() * 0.42;
      this.pushParticle({
        x: bx + 0.12 + Math.random() * 0.76,
        y: by + 0.12 + Math.random() * 0.76,
        z: bz + 0.12 + Math.random() * 0.76,
        vx: (Math.random() - 0.5) * 4.8,
        vy: 1.8 + Math.random() * 3.6,
        vz: (Math.random() - 0.5) * 4.8,
        gravity: 19.0,
        drag: 0.985,
        bounce: 0.35,
        size: 0.048 + Math.random() * 0.046,
        rotX: Math.random() * 6.28,
        rotY: Math.random() * 6.28,
        vRotX: (Math.random() - 0.5) * 14,
        vRotY: (Math.random() - 0.5) * 14,
        life: maxLife,
        maxLife,
        u0, v0, u1, v1,
        flags: emissive,
        collide: true,
      });
    }

    // Subtle dust puff
    for (let i = 0; i < 4; i++) {
      const [u0, v0, u1, v1] = tileUV(TEX.PARTICLE_SMOKE, false);
      const maxLife = 0.32 + Math.random() * 0.2;
      this.pushParticle({
        x: bx + 0.3 + Math.random() * 0.4,
        y: by + 0.3 + Math.random() * 0.4,
        z: bz + 0.3 + Math.random() * 0.4,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 0.6 + Math.random() * 1.0,
        vz: (Math.random() - 0.5) * 1.4,
        gravity: -1.5,
        drag: 0.94,
        bounce: 0,
        size: 0.07 + Math.random() * 0.05,
        rotX: 0, rotY: Math.random() * 6.28,
        vRotX: 0, vRotY: (Math.random() - 0.5) * 3,
        life: maxLife, maxLife,
        u0, v0, u1, v1,
        flags: 0.0,
        collide: false,
      });
    }
  }

  spawnBlockPlace(bx, by, bz, blockId) {
    const texIdx = getFaceTexture(blockId, 'side');
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2 + Math.random() * 0.4;
      const [u0, v0, u1, v1] = tileUV(texIdx, true);
      const maxLife = 0.24 + Math.random() * 0.16;
      this.pushParticle({
        x: bx + 0.5 + Math.cos(ang) * 0.52,
        y: by + 0.18 + Math.random() * 0.55,
        z: bz + 0.5 + Math.sin(ang) * 0.52,
        vx: Math.cos(ang) * (1.2 + Math.random() * 0.9),
        vy: 0.8 + Math.random() * 1.0,
        vz: Math.sin(ang) * (1.2 + Math.random() * 0.9),
        gravity: 9.0,
        drag: 0.92,
        bounce: 0.1,
        size: 0.036 + Math.random() * 0.022,
        rotX: Math.random() * 6.28,
        rotY: Math.random() * 6.28,
        vRotX: (Math.random() - 0.5) * 10,
        vRotY: (Math.random() - 0.5) * 10,
        life: maxLife, maxLife,
        u0, v0, u1, v1,
        flags: isBlockEmissive(blockId) ? 1.0 : 0.0,
        collide: false,
      });
    }
  }

  spawnFootstep(x, y, z, blockId, count = 3) {
    const texIdx = getFaceTexture(blockId, 'top');
    for (let i = 0; i < count; i++) {
      const [u0, v0, u1, v1] = tileUV(texIdx, true);
      const maxLife = 0.28 + Math.random() * 0.2;
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 0.4,
        y: y + 0.06,
        z: z + (Math.random() - 0.5) * 0.4,
        vx: (Math.random() - 0.5) * 1.8,
        vy: 1.2 + Math.random() * 1.4,
        vz: (Math.random() - 0.5) * 1.8,
        gravity: 14.0,
        drag: 0.95,
        bounce: 0.2,
        size: 0.032 + Math.random() * 0.024,
        rotX: Math.random() * 6.28,
        rotY: Math.random() * 6.28,
        vRotX: (Math.random() - 0.5) * 10,
        vRotY: (Math.random() - 0.5) * 10,
        life: maxLife, maxLife,
        u0, v0, u1, v1,
        flags: 0.0,
        collide: true,
      });
    }
  }

  spawnWaterSplash(x, y, z, count = 14) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.4;
      const [u0, v0, u1, v1] = tileUV(TEX.PARTICLE_SPLASH, false);
      const maxLife = 0.35 + Math.random() * 0.3;
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 0.5,
        y: y + 0.15,
        z: z + (Math.random() - 0.5) * 0.5,
        vx: Math.cos(ang) * spd,
        vy: 2.6 + Math.random() * 2.8,
        vz: Math.sin(ang) * spd,
        gravity: 16.0,
        drag: 0.98,
        bounce: 0,
        size: 0.042 + Math.random() * 0.034,
        rotX: 0, rotY: Math.random() * 6.28,
        vRotX: (Math.random() - 0.5) * 8,
        vRotY: (Math.random() - 0.5) * 8,
        life: maxLife, maxLife,
        u0, v0, u1, v1,
        flags: 0.0,
        collide: false,
      });
    }
  }

  spawnTorchEmber(bx, by, bz) {
    // Rising bright flame ember
    const isFlame = Math.random() < 0.65;
    const [u0, v0, u1, v1] = tileUV(isFlame ? TEX.PARTICLE_FLAME : TEX.PARTICLE_SMOKE, false);
    const maxLife = isFlame ? (0.45 + Math.random() * 0.35) : (0.7 + Math.random() * 0.45);
    this.pushParticle({
      x: bx + 0.46 + (Math.random() - 0.5) * 0.12,
      y: by + 0.72,
      z: bz + 0.46 + (Math.random() - 0.5) * 0.12,
      vx: (Math.random() - 0.5) * 0.25,
      vy: isFlame ? (0.55 + Math.random() * 0.45) : (0.75 + Math.random() * 0.4),
      vz: (Math.random() - 0.5) * 0.25,
      gravity: isFlame ? -0.4 : -0.8,
      drag: 0.97,
      bounce: 0,
      size: isFlame ? (0.028 + Math.random() * 0.018) : (0.042 + Math.random() * 0.025),
      rotX: 0, rotY: Math.random() * 6.28,
      vRotX: 0, vRotY: (Math.random() - 0.5) * 4,
      life: maxLife, maxLife,
      u0, v0, u1, v1,
      flags: isFlame ? 1.0 : 0.0,
      collide: false,
    });
  }

  spawnFuseSpark(x, y, z) {
    const isSpark = Math.random() < 0.65;
    const [u0, v0, u1, v1] = tileUV(isSpark ? TEX.PARTICLE_SPARK : TEX.PARTICLE_SMOKE, false);
    const maxLife = 0.22 + Math.random() * 0.22;
    this.pushParticle({
      x: x + (Math.random() - 0.5) * 0.2,
      y: y + 0.54,
      z: z + (Math.random() - 0.5) * 0.2,
      vx: (Math.random() - 0.5) * 2.4,
      vy: 1.8 + Math.random() * 2.2,
      vz: (Math.random() - 0.5) * 2.4,
      gravity: isSpark ? 10.0 : -1.8,
      drag: 0.95,
      bounce: 0,
      size: isSpark ? 0.036 : 0.065,
      rotX: Math.random() * 6.28,
      rotY: Math.random() * 6.28,
      vRotX: (Math.random() - 0.5) * 14,
      vRotY: (Math.random() - 0.5) * 14,
      life: maxLife, maxLife,
      u0, v0, u1, v1,
      flags: isSpark ? 1.0 : 0.0,
      collide: false,
    });
  }

  spawnMobHit(x, y, z) {
    for (let i = 0; i < 8; i++) {
      const ang = Math.random() * Math.PI * 2;
      const [u0, v0, u1, v1] = tileUV(TEX.PARTICLE_SPARK, false);
      const maxLife = 0.25 + Math.random() * 0.18;
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 0.3,
        y: y + 0.6 + (Math.random() - 0.5) * 0.25,
        z: z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(ang) * (1.8 + Math.random() * 1.4),
        vy: 1.4 + Math.random() * 1.6,
        vz: Math.sin(ang) * (1.8 + Math.random() * 1.4),
        gravity: 8.0,
        drag: 0.93,
        bounce: 0,
        size: 0.042,
        rotX: Math.random() * 6.28,
        rotY: Math.random() * 6.28,
        vRotX: 10, vRotY: 10,
        life: maxLife, maxLife,
        u0, v0, u1, v1,
        flags: 1.0,
        collide: false,
      });
    }
  }

  spawnAmbientMote(px, py, pz, isNight) {
    const ang = Math.random() * Math.PI * 2;
    const dist = 3.0 + Math.random() * 18.0;
    const [u0, v0, u1, v1] = tileUV(isNight ? TEX.PARTICLE_SPARK : TEX.PARTICLE_FLAME, false);
    const maxLife = isNight ? (2.2 + Math.random() * 2.0) : (1.8 + Math.random() * 1.6);
    this.pushParticle({
      x: px + Math.cos(ang) * dist,
      y: py + (Math.random() - 0.25) * 7.0,
      z: pz + Math.sin(ang) * dist,
      vx: (Math.random() - 0.5) * 0.45,
      vy: isNight ? (0.12 + (Math.random() - 0.4) * 0.25) : (0.05 + Math.random() * 0.15),
      vz: (Math.random() - 0.5) * 0.45,
      gravity: 0.0,
      drag: 0.995,
      bounce: 0,
      size: isNight ? (0.042 + Math.random() * 0.025) : (0.022 + Math.random() * 0.014),
      rotX: Math.random() * 6.28,
      rotY: Math.random() * 6.28,
      vRotX: (Math.random() - 0.5) * 2.0,
      vRotY: (Math.random() - 0.5) * 2.0,
      life: maxLife,
      maxLife,
      u0, v0, u1, v1,
      flags: isNight ? 1.0 : 0.0, // glowing golden fireflies at night!
      collide: false,
    });
  }

  spawnExplosion(cx, cy, cz) {
    // 1. Fiery glowing blast core
    for (let i = 0; i < 28; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.3) * Math.PI * 0.7;
      const spd = 3.5 + Math.random() * 7.5;
      const [u0, v0, u1, v1] = tileUV(TEX.PARTICLE_FLAME, false);
      const maxLife = 0.35 + Math.random() * 0.35;
      this.pushParticle({
        x: cx + (Math.random() - 0.5) * 0.9,
        y: cy + (Math.random() - 0.5) * 0.9,
        z: cz + (Math.random() - 0.5) * 0.9,
        vx: Math.cos(ang) * Math.cos(elev) * spd,
        vy: 2.0 + Math.sin(elev) * spd,
        vz: Math.sin(ang) * Math.cos(elev) * spd,
        gravity: -2.0,
        drag: 0.91,
        bounce: 0,
        size: 0.14 + Math.random() * 0.14,
        rotX: Math.random() * 6.28,
        rotY: Math.random() * 6.28,
        vRotX: (Math.random() - 0.5) * 10,
        vRotY: (Math.random() - 0.5) * 10,
        life: maxLife, maxLife,
        u0, v0, u1, v1,
        flags: 1.0,
        collide: false,
      });
    }

    // 2. Billowing rising dark smoke plumes
    for (let i = 0; i < 24; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 4.5;
      const [u0, v0, u1, v1] = tileUV(TEX.PARTICLE_SMOKE, false);
      const maxLife = 0.85 + Math.random() * 0.75;
      this.pushParticle({
        x: cx + (Math.random() - 0.5) * 1.8,
        y: cy + (Math.random() - 0.3) * 1.2,
        z: cz + (Math.random() - 0.5) * 1.8,
        vx: Math.cos(ang) * spd,
        vy: 2.2 + Math.random() * 3.2,
        vz: Math.sin(ang) * spd,
        gravity: -2.6,
        drag: 0.94,
        bounce: 0,
        size: 0.16 + Math.random() * 0.16,
        rotX: Math.random() * 6.28,
        rotY: Math.random() * 6.28,
        vRotX: (Math.random() - 0.5) * 5,
        vRotY: (Math.random() - 0.5) * 5,
        life: maxLife, maxLife,
        u0, v0, u1, v1,
        flags: 0.0,
        collide: false,
      });
    }
  }

  update(dt, world) {
    const step = Math.min(dt, 0.05);
    let write = 0;

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= step;
      if (p.life <= 0) {
        // O(1) swap-and-pop removal
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last];
        this.particles.pop();
        continue;
      }

      p.vy -= p.gravity * step;
      const dragPow = Math.pow(p.drag, step * 60);
      p.vx *= dragPow;
      p.vz *= dragPow;
      if (p.gravity <= 0) {
        // Apply vertical air drag to buoyant/explosion fireballs & smoke so blasts expand spherically!
        p.vy *= dragPow;
      }

      p.rotX += p.vRotX * step;
      p.rotY += p.vRotY * step;

      const nx = p.x + p.vx * step;
      const ny = p.y + p.vy * step;
      const nz = p.z + p.vz * step;

      if (p.collide) {
        if (isBlockSolid(world.getBlock(nx, p.y, p.z))) {
          p.vx *= -p.bounce;
        } else {
          p.x = nx;
        }
        if (isBlockSolid(world.getBlock(p.x, p.y, nz))) {
          p.vz *= -p.bounce;
        } else {
          p.z = nz;
        }
        if (isBlockSolid(world.getBlock(p.x, ny - p.size, p.z))) {
          p.vy *= -p.bounce;
          p.vx *= 0.72;
          p.vz *= 0.72;
          p.vRotX *= 0.6;
          p.vRotY *= 0.6;
        } else {
          p.y = ny;
        }
      } else {
        p.x = nx;
        p.y = ny;
        p.z = nz;
      }

      // Smooth pop-in and ease-out shrink
      const age = p.maxLife - p.life;
      const popIn = Math.min(1.0, age / 0.06);
      const shrinkOut = Math.min(1.0, p.life / (p.maxLife * 0.35));
      const scale = p.size * popIn * shrinkOut;

      const cx = Math.cos(p.rotX), sx = Math.sin(p.rotX);
      const cy = Math.cos(p.rotY), sy = Math.sin(p.rotY);

      for (let f = 0; f < 6; f++) {
        const face = CUBE_FACES[f];
        const [fnx, fny, fnz] = face.n;
        // Rotate normal
        const rny = fny * cx - fnz * sx;
        const rnz = fny * sx + fnz * cx;
        const wnx = fnx * cy + rnz * sy;
        const wnz = -fnx * sy + rnz * cy;

        for (let k = 0; k < 6; k++) {
          const ci = TRI_IDX[k];
          const c = face.c[ci];
          const lx = c[0] * scale;
          const ly = c[1] * scale;
          const lz = c[2] * scale;
          // Rotate X then Y
          const ry = ly * cx - lz * sx;
          const rz = ly * sx + lz * cx;
          const wx = p.x + lx * cy + rz * sy;
          const wy = p.y + ry;
          const wz = p.z - lx * sy + rz * cy;

          this.vertexData[write++] = wx;
          this.vertexData[write++] = wy;
          this.vertexData[write++] = wz;
          this.vertexData[write++] = wnx;
          this.vertexData[write++] = rny;
          this.vertexData[write++] = wnz;
          this.vertexData[write++] = (ci === 0 || ci === 1) ? p.u0 : p.u1;
          this.vertexData[write++] = (ci === 0 || ci === 3) ? p.v0 : p.v1;
          this.vertexData[write++] = 1.0;
          this.vertexData[write++] = p.flags;
        }
      }
    }

    this.vertexCount = write / FLOATS_PER_VERTEX;
  }

  getActiveBufferView() {
    return this.vertexData.subarray(0, this.vertexCount * FLOATS_PER_VERTEX);
  }
}
