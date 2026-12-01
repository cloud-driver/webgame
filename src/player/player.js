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
    this.knockbackVel = [0, 0, 0]; // true physics impulse velocity (TNT blasts, zombie hits)
    this.ridingBoat = null;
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

    // Survival stats
    this.maxHealth = 20;
    this.health = 20;
    this.maxHunger = 20;
    this.hunger = 20;
    this.saturation = 5.0;
    this.exhaustion = 0;
    this.maxAir = 10;
    this.air = 10;
    this.drownTimer = 0;
    this.regenTimer = 0;
    this.starveTimer = 0;
    this.hurtCooldown = 0;
    this.hurtFlash = 0;
    this.cactusTimer = 0;
    this.dead = false;
    this.lastDeathReason = '你在生存冒險中耗盡了生命值。';
    this.fallStartY = spawnPos[1];
    this.wasFalling = false;
  }

  applyImpulse(ix, iy, iz) {
    if (this.ridingBoat) {
      // Transfer shockwave directly to the boat!
      this.ridingBoat.vx += ix * 0.85;
      this.ridingBoat.vy += iy * 0.7;
      this.ridingBoat.vz += iz * 0.85;
      return;
    }
    this.knockbackVel[0] += ix;
    this.knockbackVel[2] += iz;
    if (iy > 0) {
      this.vel[1] = Math.max(this.vel[1], iy);
      this.onGround = false;
    }
  }

  boardBoat(boat) {
    this.ridingBoat = boat;
    boat.rider = true;
    this.flying = false;
    this.vel = [0, 0, 0];
    this.knockbackVel = [0, 0, 0];
    this.wasFalling = false;
  }

  dismountBoat(world = null) {
    if (!this.ridingBoat) return false;
    const b = this.ridingBoat;
    b.rider = false;
    this.ridingBoat = null;
    // Pick a safe dismount position (avoid clipping into low bridge ceilings)
    const candidates = [
      [b.x, b.y + 0.85, b.z],
      [b.x, b.y + 0.35, b.z],
      [b.x + 1.0, b.y + 0.4, b.z],
      [b.x - 1.0, b.y + 0.4, b.z],
      [b.x, b.y + 0.4, b.z + 1.0],
      [b.x, b.y + 0.4, b.z - 1.0],
    ];
    let chosen = candidates[0];
    if (world) {
      for (const c of candidates) {
        if (!this.aabbCollides(world, c[0], c[1], c[2])) {
          chosen = c;
          break;
        }
      }
    }
    this.pos = [chosen[0], chosen[1], chosen[2]];
    this.vel = [b.vx * 0.35, world && this.aabbCollides(world, chosen[0], chosen[1] + 0.35, chosen[2]) ? 0 : 3.2, b.vz * 0.35];
    this.onGround = false;
    return true;
  }

  takeDamage(amount, sound = null, knockback = null, reason = null) {
    if (this.dead || this.hurtCooldown > 0 || amount <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.hurtCooldown = 0.55;
    this.hurtFlash = 0.45;
    if (reason) this.lastDeathReason = reason;
    if (knockback) {
      this.applyImpulse(knockback[0], knockback[1], knockback[2]);
    }
    if (sound) sound.playHurt();
    if (this.health <= 0) {
      this.dead = true;
      if (this.ridingBoat) this.dismountBoat();
      this.clearInput();
    }
    return true;
  }

  eatFood(foodDef, sound = null) {
    if (!foodDef || this.hunger >= this.maxHunger) return false;
    this.hunger = Math.min(this.maxHunger, this.hunger + (foodDef.food || 2));
    this.saturation = Math.min(this.hunger, this.saturation + (foodDef.saturation || 2));
    if (sound) sound.playEat();
    return true;
  }

  addExhaustion(amount) {
    this.exhaustion += amount;
    while (this.exhaustion >= 4.0) {
      this.exhaustion -= 4.0;
      if (this.saturation > 0) {
        this.saturation = Math.max(0, this.saturation - 1.0);
      } else if (this.hunger > 0) {
        this.hunger = Math.max(0, this.hunger - 1);
      }
    }
  }

  respawn(spawnPos) {
    if (this.ridingBoat) {
      this.ridingBoat.rider = false;
      this.ridingBoat = null;
    }
    this.pos = [...spawnPos];
    this.vel = [0, 0, 0];
    this.knockbackVel = [0, 0, 0];
    this.health = this.maxHealth;
    this.hunger = this.maxHunger;
    this.saturation = 5.0;
    this.exhaustion = 0;
    this.air = this.maxAir;
    this.hurtCooldown = 1.0;
    this.hurtFlash = 0;
    this.dead = false;
    this.fallStartY = spawnPos[1];
    this.wasFalling = false;
    this.clearInput();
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

  onKeyDown(code, allowFly = true) {
    if (allowFly && code === 'Space' && !this.keys.has('Space')) {
      const now = performance.now();
      if (now - this.lastSpaceTime < 280) {
        this.flying = !this.flying;
        this.vel[1] = 0;
        this.lastSpaceTime = 0;
      } else {
        this.lastSpaceTime = now;
      }
    }
    if (allowFly && code === 'KeyF' && !this.keys.has('KeyF')) {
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

  update(dt, world, sound, particles, isSurvival = true) {
    // Clamp dt to avoid tunneling on tab switch
    const stepDt = Math.min(dt, 0.05);

    if (this.hurtCooldown > 0) this.hurtCooldown = Math.max(0, this.hurtCooldown - stepDt);
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - stepDt);
    if (this.dead) return;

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

    // Riding an Oak Boat: smooth steering, rowing acceleration, and Space/Shift dismount!
    if (this.ridingBoat) {
      const b = this.ridingBoat;
      if (this.keys.has('Space') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) {
        this.dismountBoat(world);
      } else {
        // Steering with A/D (smooth angular momentum)
        if (Math.abs(moveR) > 0.05) {
          b.yawVel -= moveR * 5.2 * stepDt;
        }
        // Rowing thrust with W/S (fast on water, slow drag on land)
        const thrust = b.inWater ? 19.5 : 5.5;
        if (Math.abs(moveF) > 0.05) {
          const dirSign = moveF > 0 ? 1 : -0.55;
          b.vx += Math.sin(b.yaw) * thrust * Math.abs(moveF) * dirSign * stepDt;
          b.vz += Math.cos(b.yaw) * thrust * Math.abs(moveF) * dirSign * stepDt;
          b.oarPhase += stepDt * 7.5 * Math.abs(moveF);
        }
        // Clamp max boat cruising speed
        const maxSpd = b.inWater ? 9.2 : 2.2;
        const curSpd = Math.hypot(b.vx, b.vz);
        if (curSpd > maxSpd && b.inWater) {
          b.vx = (b.vx / curSpd) * maxSpd;
          b.vz = (b.vz / curSpd) * maxSpd;
        }
        // Sync player seated inside the boat
        this.pos[0] = b.x;
        this.pos[1] = b.y - 0.12;
        this.pos[2] = b.z;
        this.vel[0] = b.vx;
        this.vel[1] = b.vy;
        this.vel[2] = b.vz;
        this.onGround = b.onGround;
        this.sprinting = false;
        this.wasFalling = false;
        this.bobBlend *= Math.exp(-10 * stepDt);
        // Still update survival vitals (air, regen, hunger, void) while seated in boat!
        this.updateSurvivalVitals(stepDt, world, sound, isSurvival, false);
        return;
      }
    }

    const len = Math.hypot(moveF, moveR);
    if (len > 1) {
      moveF /= len;
      moveR /= len;
    }

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const wishX = -sinY * moveF + cosY * moveR;
    const wishZ = -cosY * moveF - sinY * moveR;

    const canSprint = !isSurvival || this.hunger > 6;
    const sprint = canSprint && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && moveF > 0;
    this.sprinting = sprint && len > 0 && !this.inWater;

    // Decay knockback velocity smoothly (slow decay in mid-air so blasts launch you cleanly!)
    const kbDecay = Math.exp(-(this.onGround || this.inWater ? 7.8 : 1.4) * stepDt);
    this.knockbackVel[0] *= kbDecay;
    this.knockbackVel[2] *= kbDecay;
    if (Math.abs(this.knockbackVel[0]) < 0.05) this.knockbackVel[0] = 0;
    if (Math.abs(this.knockbackVel[2]) < 0.05) this.knockbackVel[2] = 0;

    if (this.flying) {
      const speed = sprint ? FLY_SPEED * 1.65 : FLY_SPEED;
      this.vel[0] = wishX * speed + this.knockbackVel[0];
      this.vel[2] = wishZ * speed + this.knockbackVel[2];
      let vy = 0;
      if (this.keys.has('Space')) vy += FLY_SPEED * 0.85;
      if (this.keys.has('ControlLeft') || this.keys.has('KeyC')) vy -= FLY_SPEED * 0.85;
      this.vel[1] = vy;
    } else if (this.inWater) {
      const speed = 3.2;
      let flowX = 0, flowZ = 0;
      if (world.getWaterFlowDir) {
        [flowX, flowZ] = world.getWaterFlowDir(this.pos[0], this.pos[1] + 0.2, this.pos[2]);
      }
      this.vel[0] = wishX * speed + this.knockbackVel[0] + flowX * 2.4;
      this.vel[2] = wishZ * speed + this.knockbackVel[2] + flowZ * 2.4;
      if (this.keys.has('Space')) {
        this.vel[1] = 4.2;
      } else {
        this.vel[1] = Math.max(this.vel[1] - GRAVITY * 0.25 * stepDt, -2.5);
      }
    } else {
      const speed = sprint ? SPRINT_SPEED : WALK_SPEED;
      this.vel[0] = wishX * speed + this.knockbackVel[0];
      this.vel[2] = wishZ * speed + this.knockbackVel[2];
      if (this.keys.has('Space') && this.onGround) {
        this.vel[1] = JUMP_SPEED;
        this.onGround = false;
        if (isSurvival) this.addExhaustion(this.sprinting ? 0.2 : 0.05);
      }
      this.vel[1] = Math.max(this.vel[1] - GRAVITY * stepDt, -36);
    }

    // Resolve X, Z, Y with sub-stepping so high-speed falls / knockback never tunnel into solid blocks!
    const totalDx = this.vel[0] * stepDt;
    const totalDy = this.vel[1] * stepDt;
    const totalDz = this.vel[2] * stepDt;
    const maxDisp = Math.max(Math.abs(totalDx), Math.abs(totalDy), Math.abs(totalDz));
    const subSteps = Math.max(1, Math.ceil(maxDisp / 0.35));
    const subDt = stepDt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      // Resolve X axis
      const nx = this.pos[0] + this.vel[0] * subDt;
      if (!this.aabbCollides(world, nx, this.pos[1], this.pos[2])) {
        this.pos[0] = nx;
      } else {
        this.vel[0] = 0;
      }

      // Resolve Z axis
      const nz = this.pos[2] + this.vel[2] * subDt;
      if (!this.aabbCollides(world, this.pos[0], this.pos[1], nz)) {
        this.pos[2] = nz;
      } else {
        this.vel[2] = 0;
      }

      // Resolve Y axis
      const ny = this.pos[1] + this.vel[1] * subDt;
      if (!this.aabbCollides(world, this.pos[0], ny, this.pos[2])) {
        this.pos[1] = ny;
        this.onGround = false;
      } else {
        if (this.vel[1] < 0) {
          // Snap cleanly onto the top of the highest solid block directly below previous safe feet height
          let landY = Math.floor(ny) + 1.0001;
          while (this.aabbCollides(world, this.pos[0], landY, this.pos[2]) && landY < this.pos[1] + 1.0) {
            landY += 1.0;
          }
          this.pos[1] = landY;
          this.onGround = true;
        } else if (this.vel[1] > 0) {
          this.pos[1] = Math.ceil(ny + PLAYER_HEIGHT) - 1 - PLAYER_HEIGHT - 0.0001;
        }
        this.vel[1] = 0;
      }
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

    // Survival mode: fall damage, cactus, drowning, void damage, hunger & health regeneration
    this.updateSurvivalVitals(stepDt, world, sound, isSurvival, !wasOnGround && this.onGround);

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

  updateSurvivalVitals(stepDt, world, sound, isSurvival, justLanded) {
    // Void safety: falling below world bottom deals rapid void damage even in creative
    if (this.pos[1] < -6) {
      this.takeDamage(4, sound, null, '你墜入了無底虛空。');
      return;
    }

    if (isSurvival && !this.flying) {
      // 1. Fall distance & fall damage
      if (!this.onGround && !this.inWater && !this.ridingBoat && this.vel[1] < 0) {
        if (!this.wasFalling) {
          this.fallStartY = this.pos[1];
          this.wasFalling = true;
        } else if (this.pos[1] > this.fallStartY) {
          this.fallStartY = this.pos[1];
        }
      } else if (this.inWater || this.ridingBoat) {
        this.wasFalling = false;
      }
      if (justLanded && this.wasFalling) {
        const fallDist = this.fallStartY - this.pos[1];
        this.wasFalling = false;
        if (fallDist > 3.6) {
          const dmg = Math.floor(fallDist - 3.0);
          if (dmg > 0) this.takeDamage(dmg, sound, null, `你從 ${fallDist.toFixed(1)} 格高處重重摔落。`);
        }
      }

      // 2. Cactus contact damage
      const cx0 = Math.floor(this.pos[0] - PLAYER_HALF_W - 0.06);
      const cx1 = Math.floor(this.pos[0] + PLAYER_HALF_W + 0.06);
      const cz0 = Math.floor(this.pos[2] - PLAYER_HALF_W - 0.06);
      const cz1 = Math.floor(this.pos[2] + PLAYER_HALF_W + 0.06);
      const cy = Math.floor(this.pos[1] + 0.5);
      let nearCactus = false;
      for (let bx = cx0; bx <= cx1 && !nearCactus; bx++) {
        for (let bz = cz0; bz <= cz1 && !nearCactus; bz++) {
          if (world.getBlock(bx, cy, bz) === BLOCK.CACTUS || world.getBlock(bx, cy + 1, bz) === BLOCK.CACTUS) {
            nearCactus = true;
          }
        }
      }
      if (nearCactus) {
        this.cactusTimer += stepDt;
        if (this.cactusTimer >= 0.5) {
          this.cactusTimer = 0;
          this.takeDamage(1, sound, null, '你被仙人掌刺傷了。');
        }
      } else {
        this.cactusTimer = 0.4;
      }

      // 3. Underwater air & drowning
      if (this.headUnderwater) {
        this.air = Math.max(0, this.air - stepDt * 0.75);
        if (this.air <= 0) {
          this.drownTimer += stepDt;
          if (this.drownTimer >= 1.1) {
            this.drownTimer = 0;
            this.takeDamage(2, sound, null, '你在水下窒息溺斃了。');
          }
        }
      } else {
        this.air = Math.min(this.maxAir, this.air + stepDt * 3.5);
        this.drownTimer = 0;
      }

      // 4. Movement exhaustion -> Hunger drain
      const hSpeedNow = Math.hypot(this.vel[0], this.vel[2]);
      if (hSpeedNow > 0.3 && !this.ridingBoat) {
        const rate = this.sprinting ? 0.14 : (this.inWater ? 0.06 : 0.025);
        this.addExhaustion(rate * stepDt);
      }

      // 5. Natural Health Regeneration (hunger >= 18) or Starvation (hunger === 0)
      if (this.hunger >= 18 && this.health < this.maxHealth && this.health > 0) {
        this.regenTimer += stepDt;
        if (this.regenTimer >= 2.2) {
          this.regenTimer = 0;
          this.health = Math.min(this.maxHealth, this.health + 1);
          this.addExhaustion(1.5);
        }
      } else {
        this.regenTimer = 0;
      }

      if (this.hunger <= 0 && this.health > 1) {
        this.starveTimer += stepDt;
        if (this.starveTimer >= 3.2) {
          this.starveTimer = 0;
          this.takeDamage(1, sound, null, '你因極度飢餓而體力不支。');
        }
      } else {
        this.starveTimer = 0;
      }
    } else {
      this.wasFalling = false;
      this.air = this.maxAir;
    }
  }

  /**
   * 3D DDA Voxel Raycast (Amanatides & Woo)
   * Returns { x, y, z, nx, ny, nz, blockId } or null
   */
  raycast(world, maxDist = 7.0, hitLiquids = false) {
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
      if (b !== BLOCK.AIR && (hitLiquids || !isBlockLiquid(b))) {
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
