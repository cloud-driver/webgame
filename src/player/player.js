// First-person player controller, AABB voxel physics, flying/swimming, and 3D DDA raycasting
import { BLOCK, BLOCK_DEFS, isBlockSolid, isBlockLiquid } from '../world/blocks.js';

const PLAYER_HALF_W = 0.3;
const PLAYER_HEIGHT = 1.78;
const EYE_HEIGHT = 1.62;
const GRAVITY = 26.0;
const JUMP_SPEED = 8.6;
const WALK_SPEED = 4.6;
const SPRINT_SPEED = 7.4;
const FLY_SPEED = 11.5;

export class Player {
  constructor(spawnPos) {
    this.pos = [...spawnPos]; // feet center position [x, y, z]
    this.vel = [0, 0, 0];
    this.yaw = 0;       // radians, 0 looks along -Z
    this.pitch = -0.15; // radians, clamped [-PI/2 + 0.01, PI/2 - 0.01]
    this.onGround = false;
    this.inWater = false;
    this.headUnderwater = false;
    this.flying = false;
    this.sprinting = false;
    this.keys = new Set();
    this.touchMove = [0, 0]; // [right, forward], each in [-1, 1]
    this.lastSpaceTime = 0;
    this.stepTimer = 0;
    this.bobPhase = 0;
    this.bobBlend = 0;
    this.landDip = 0;
    this.landVel = 0;
  }

  getEyePos() {
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.055 * this.bobBlend;
    return [this.pos[0], this.pos[1] + EYE_HEIGHT + bobY + this.landDip, this.pos[2]];
  }

  getForwardDir() {
    const cp = Math.cos(this.pitch);
    return [
      -Math.sin(this.yaw) * cp,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cp,
    ];
  }

  onKeyDown(code) {
    if (code === 'Space' && !this.keys.has('Space')) {
      const now = performance.now();
      if (now - this.lastSpaceTime < 280) {
        this.flying = !this.flying;
        this.vel[1] = 0;
        this.lastSpaceTime = 0;
      } else {
        this.lastSpaceTime = now;
      }
    }
    if (code === 'KeyF' && !this.keys.has('KeyF')) {
      this.flying = !this.flying;
      this.vel[1] = 0;
    }
    this.keys.add(code);
  }

  onKeyUp(code) {
    this.keys.delete(code);
  }

  setTouchMove(right, forward) {
    this.touchMove[0] = right;
    this.touchMove[1] = forward;
  }

  clearInput() {
    this.keys.clear();
    this.touchMove[0] = 0;
    this.touchMove[1] = 0;
  }

  onMouseMove(dx, dy, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const limit = Math.PI / 2 - 0.01;
    if (this.pitch > limit) this.pitch = limit;
    if (this.pitch < -limit) this.pitch = -limit;
  }

  aabbCollides(world, x, y, z) {
    const minX = Math.floor(x - PLAYER_HALF_W);
    const maxX = Math.floor(x + PLAYER_HALF_W);
    const minY = Math.floor(y);
    const maxY = Math.floor(y + PLAYER_HEIGHT);
    const minZ = Math.floor(z - PLAYER_HALF_W);
    const maxZ = Math.floor(z + PLAYER_HALF_W);

    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        for (let bx = minX; bx <= maxX; bx++) {
          if (isBlockSolid(world.getBlock(bx, by, bz))) {
            return true;
          }
        }
      }
    }
    return false;
  }

  intersectsBlock(bx, by, bz) {
    const px0 = this.pos[0] - PLAYER_HALF_W;
    const px1 = this.pos[0] + PLAYER_HALF_W;
    const py0 = this.pos[1];
    const py1 = this.pos[1] + PLAYER_HEIGHT;
    const pz0 = this.pos[2] - PLAYER_HALF_W;
    const pz1 = this.pos[2] + PLAYER_HALF_W;
    return px1 > bx && px0 < bx + 1 && py1 > by && py0 < by + 1 && pz1 > bz && pz0 < bz + 1;
  }

  update(dt, world, sound, particles) {
    // Clamp dt to avoid tunneling on tab switch
    const stepDt = Math.min(dt, 0.05);

    const feetBlock = world.getBlock(this.pos[0], this.pos[1] + 0.2, this.pos[2]);
    const eyeBlock = world.getBlock(this.pos[0], this.pos[1] + EYE_HEIGHT, this.pos[2]);
    const wasInWater = this.inWater;
    const wasOnGround = this.onGround;
    const prevVy = this.vel[1];
    this.inWater = isBlockLiquid(feetBlock) || isBlockLiquid(eyeBlock);
    this.headUnderwater = isBlockLiquid(eyeBlock);
    if (this.inWater !== wasInWater) {
      if (this.inWater && sound) sound.playSplash();
      if (particles) particles.spawnWaterSplash(this.pos[0], this.pos[1] + 0.35, this.pos[2], this.inWater ? 16 : 8);
    }

    // Horizontal movement input (keyboard + virtual joystick)
    let moveF = this.touchMove[1];
    let moveR = this.touchMove[0];
    if (this.keys.has('KeyW')) moveF += 1;
    if (this.keys.has('KeyS')) moveF -= 1;
    if (this.keys.has('KeyD')) moveR += 1;
    if (this.keys.has('KeyA')) moveR -= 1;

    const len = Math.hypot(moveF, moveR);
    if (len > 1) {
      moveF /= len;
      moveR /= len;
    }

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const wishX = -sinY * moveF + cosY * moveR;
    const wishZ = -cosY * moveF - sinY * moveR;

    const sprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && moveF > 0;
    this.sprinting = sprint && len > 0 && !this.inWater;

    if (this.flying) {
      const speed = sprint ? FLY_SPEED * 1.65 : FLY_SPEED;
      this.vel[0] = wishX * speed;
      this.vel[2] = wishZ * speed;
      let vy = 0;
      if (this.keys.has('Space')) vy += FLY_SPEED * 0.85;
      if (this.keys.has('ControlLeft') || this.keys.has('KeyC')) vy -= FLY_SPEED * 0.85;
      this.vel[1] = vy;
    } else if (this.inWater) {
      const speed = 3.2;
      this.vel[0] = wishX * speed;
      this.vel[2] = wishZ * speed;
      if (this.keys.has('Space')) {
        this.vel[1] = 4.2;
      } else {
        this.vel[1] = Math.max(this.vel[1] - GRAVITY * 0.25 * stepDt, -2.5);
      }
    } else {
      const speed = sprint ? SPRINT_SPEED : WALK_SPEED;
      this.vel[0] = wishX * speed;
      this.vel[2] = wishZ * speed;
      if (this.keys.has('Space') && this.onGround) {
        this.vel[1] = JUMP_SPEED;
        this.onGround = false;
      }
      this.vel[1] = Math.max(this.vel[1] - GRAVITY * stepDt, -36);
    }

    // Resolve X axis
    const nx = this.pos[0] + this.vel[0] * stepDt;
    if (!this.aabbCollides(world, nx, this.pos[1], this.pos[2])) {
      this.pos[0] = nx;
    } else {
      this.vel[0] = 0;
    }

    // Resolve Z axis
    const nz = this.pos[2] + this.vel[2] * stepDt;
    if (!this.aabbCollides(world, this.pos[0], this.pos[1], nz)) {
      this.pos[2] = nz;
    } else {
      this.vel[2] = 0;
    }

    // Resolve Y axis
    const ny = this.pos[1] + this.vel[1] * stepDt;
    if (!this.aabbCollides(world, this.pos[0], ny, this.pos[2])) {
      this.pos[1] = ny;
      this.onGround = false;
    } else {
      if (this.vel[1] < 0) {
        this.pos[1] = Math.floor(ny) + 1.0001;
        this.onGround = true;
      } else if (this.vel[1] > 0) {
        this.pos[1] = Math.ceil(ny + PLAYER_HEIGHT) - 1 - PLAYER_HEIGHT - 0.0001;
      }
      this.vel[1] = 0;
    }

    // Landing dust burst & camera spring dip
    if (!wasOnGround && this.onGround && !this.flying && prevVy < -5.5) {
      this.landVel = Math.max(-1.6, prevVy * 0.1);
      const under = world.getBlock(this.pos[0], this.pos[1] - 0.2, this.pos[2]);
      if (particles && under !== BLOCK.AIR) {
        particles.spawnFootstep(this.pos[0], this.pos[1], this.pos[2], under, 7);
      }
    }
    const springAccel = -160 * this.landDip - 18 * this.landVel;
    this.landVel += springAccel * stepDt;
    this.landDip += this.landVel * stepDt;
    this.landDip = Math.max(-0.14, Math.min(0.05, this.landDip));

    // Camera view-bobbing phase
    const hSpeed = Math.hypot(this.vel[0], this.vel[2]);
    const targetBob = (this.onGround && !this.flying && hSpeed > 0.35) ? Math.min(1.0, hSpeed / 4.6) : 0.0;
    this.bobBlend += (targetBob - this.bobBlend) * Math.min(1, stepDt * 10);
    if (this.bobBlend > 0.005) {
      this.bobPhase += stepDt * (this.sprinting ? 11.5 : 8.2);
    }

    // Footstep sound & sprint dust when walking on ground
    if (this.onGround && !this.flying && len > 0) {
      this.stepTimer += stepDt * (sprint ? 1.45 : 1.0);
      if (this.stepTimer > 0.36) {
        this.stepTimer = 0;
        const under = world.getBlock(this.pos[0], this.pos[1] - 0.2, this.pos[2]);
        const def = BLOCK_DEFS[under];
        if (sound) sound.playStep(def?.sound || 'stone');
        if (particles && this.sprinting && under !== BLOCK.AIR) {
          particles.spawnFootstep(this.pos[0], this.pos[1], this.pos[2], under, 3);
        }
      }
    } else {
      this.stepTimer = 0.25;
    }
  }

  /**
   * 3D DDA Voxel Raycast (Amanatides & Woo)
   * Returns { x, y, z, nx, ny, nz, blockId } or null
   */
  raycast(world, maxDist = 7.0) {
    const origin = this.getEyePos();
    const dir = this.getForwardDir();

    let x = Math.floor(origin[0]);
    let y = Math.floor(origin[1]);
    let z = Math.floor(origin[2]);

    const stepX = dir[0] >= 0 ? 1 : -1;
    const stepY = dir[1] >= 0 ? 1 : -1;
    const stepZ = dir[2] >= 0 ? 1 : -1;

    const tDeltaX = dir[0] !== 0 ? Math.abs(1 / dir[0]) : 1e30;
    const tDeltaY = dir[1] !== 0 ? Math.abs(1 / dir[1]) : 1e30;
    const tDeltaZ = dir[2] !== 0 ? Math.abs(1 / dir[2]) : 1e30;

    let tMaxX = dir[0] >= 0
      ? ((x + 1 - origin[0]) * tDeltaX)
      : ((origin[0] - x) * tDeltaX);
    let tMaxY = dir[1] >= 0
      ? ((y + 1 - origin[1]) * tDeltaY)
      : ((origin[1] - y) * tDeltaY);
    let tMaxZ = dir[2] >= 0
      ? ((z + 1 - origin[2]) * tDeltaZ)
      : ((origin[2] - z) * tDeltaZ);

    let nx = 0, ny = 0, nz = 0;
    let dist = 0;

    while (dist <= maxDist) {
      const b = world.getBlock(x, y, z);
      if (b !== BLOCK.AIR && !isBlockLiquid(b)) {
        return { x, y, z, nx, ny, nz, blockId: b };
      }

      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        dist = tMaxX;
        tMaxX += tDeltaX;
        x += stepX;
        nx = -stepX; ny = 0; nz = 0;
      } else if (tMaxY < tMaxZ) {
        dist = tMaxY;
        tMaxY += tDeltaY;
        y += stepY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        z += stepZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
    }
    return null;
  }
}
