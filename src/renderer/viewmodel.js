// First-person 3D Right Hand + Held Block Viewmodel with full Minecraft-style animations
import {
  createMat4,
  perspectiveZO,
  translationMat4,
  rotationXMat4,
  rotationYMat4,
  rotationZMat4,
  multiply,
} from '../math/mat4.js';
import { BLOCK, TEX, getFaceTexture, isBlockEmissive, isBlockCross } from '../world/blocks.js';
import { ATLAS_TILES } from './atlas.js';
import { ITEM, ITEM_DEFS, isBlockItem } from '../game/items.js';

const UV_EPS = 0.0006;

// Helper to append an axis-aligned textured box [x0..x1, y0..y1, z0..z1] into a 10-float vertex array
function pushBox(out, x0, y0, z0, x1, y1, z1, faceTex, flags = 0.0) {
  const tileStep = 1 / ATLAS_TILES;
  const faces = [
    // +Y top
    {
      tex: faceTex.top, n: [0, 1, 0],
      v: [[x0, y1, z0, 0, 0], [x0, y1, z1, 0, 1], [x1, y1, z1, 1, 1], [x1, y1, z0, 1, 0]],
    },
    // -Y bottom
    {
      tex: faceTex.bottom, n: [0, -1, 0],
      v: [[x0, y0, z1, 0, 0], [x0, y0, z0, 0, 1], [x1, y0, z0, 1, 1], [x1, y0, z1, 1, 0]],
    },
    // +X right
    {
      tex: faceTex.side, n: [1, 0, 0],
      v: [[x1, y1, z1, 0, 0], [x1, y0, z1, 0, 1], [x1, y0, z0, 1, 1], [x1, y1, z0, 1, 0]],
    },
    // -X left
    {
      tex: faceTex.side, n: [-1, 0, 0],
      v: [[x0, y1, z0, 0, 0], [x0, y0, z0, 0, 1], [x0, y0, z1, 1, 1], [x0, y1, z1, 1, 0]],
    },
    // +Z front
    {
      tex: faceTex.side, n: [0, 0, 1],
      v: [[x0, y1, z1, 0, 0], [x0, y0, z1, 0, 1], [x1, y0, z1, 1, 1], [x1, y1, z1, 1, 0]],
    },
    // -Z back
    {
      tex: faceTex.side, n: [0, 0, -1],
      v: [[x1, y1, z0, 0, 0], [x1, y0, z0, 0, 1], [x0, y0, z0, 1, 1], [x0, y1, z0, 1, 0]],
    },
  ];

  const triOrder = [0, 1, 2, 0, 2, 3];
  for (const f of faces) {
    const tx = (f.tex % ATLAS_TILES) * tileStep;
    const ty = Math.floor(f.tex / ATLAS_TILES) * tileStep;
    const u0 = tx + UV_EPS;
    const v0 = ty + UV_EPS;
    const u1 = tx + tileStep - UV_EPS;
    const v1 = ty + tileStep - UV_EPS;
    const [nx, ny, nz] = f.n;

    for (const idx of triOrder) {
      const c = f.v[idx];
      const u = c[3] === 0 ? u0 : u1;
      const v = c[4] === 0 ? v0 : v1;
      out.push(c[0], c[1], c[2], nx, ny, nz, u, v, 1.0, flags);
    }
  }
}

/**
 * Builds combined geometry for the right forearm (skin + sleeve) holding the selected 3D block.
 * Pivot (0, 0, 0) is anchored at the elbow/rear of the forearm so rotations pivot naturally
 * forward/downward without flipping the back of the arm into view.
 */
export function buildHandMesh(blockId) {
  const verts = [];

  // 1. Shirt sleeve anchored behind the elbow pivot
  pushBox(
    verts,
    0.03, -0.11, -0.02,
    0.25,  0.11,  0.40,
    { top: TEX.HAND_SLEEVE, bottom: TEX.HAND_SLEEVE, side: TEX.HAND_SLEEVE },
    0.0
  );

  // 2. Forearm (skin) extending forward along -Z from the pivot
  pushBox(
    verts,
    0.04, -0.10, -0.50,
    0.24,  0.10,  0.00,
    { top: TEX.HAND_SKIN, bottom: TEX.HAND_SKIN, side: TEX.HAND_SKIN },
    0.0
  );

  // 3. Held 3D item / tool / block at the front end of the forearm
  const itemDef = ITEM_DEFS[blockId];
  if (blockId === BLOCK.TORCH || blockId === BLOCK.REDSTONE_TORCH) {
    const isRed = blockId === BLOCK.REDSTONE_TORCH;
    const tipTex = isRed ? TEX.REDSTONE_TORCH_ON : TEX.PARTICLE_FLAME;
    // Slender 3D wooden torch stick + glowing flame/redstone tip
    pushBox(
      verts,
      -0.06, -0.02, -0.58,
       0.02,  0.34, -0.50,
      { top: TEX.OAK_LOG_TOP, bottom: TEX.OAK_LOG_TOP, side: TEX.OAK_LOG_SIDE },
      0.0
    );
    pushBox(
      verts,
      -0.07, 0.32, -0.59,
       0.03, 0.44, -0.49,
      { top: tipTex, bottom: tipTex, side: tipTex },
      1.0
    );
  } else if (itemDef && itemDef.category === 'tool') {
    const handleTex = { top: TEX.OAK_LOG_TOP, bottom: TEX.OAK_LOG_TOP, side: TEX.OAK_LOG_SIDE };
    const mat = itemDef.matTex ?? TEX.OAK_PLANKS;
    const headTex = { top: mat, bottom: mat, side: mat };
    // Wooden handle held in fist
    pushBox(verts, -0.04, -0.02, -0.56, 0.02, 0.38, -0.50, handleTex, 0.0);
    if (itemDef.toolType === 'pickaxe') {
      pushBox(verts, -0.04, 0.34, -0.74, 0.02, 0.42, -0.32, headTex, 0.0);
      pushBox(verts, -0.04, 0.27, -0.78, 0.02, 0.35, -0.70, headTex, 0.0);
      pushBox(verts, -0.04, 0.27, -0.36, 0.02, 0.35, -0.28, headTex, 0.0);
    } else if (itemDef.toolType === 'axe') {
      pushBox(verts, -0.05, 0.24, -0.68, 0.03, 0.42, -0.50, headTex, 0.0);
      pushBox(verts, -0.04, 0.18, -0.66, 0.02, 0.25, -0.56, headTex, 0.0);
    } else if (itemDef.toolType === 'shovel') {
      pushBox(verts, -0.07, 0.36, -0.60, 0.05, 0.54, -0.46, headTex, 0.0);
    } else if (itemDef.toolType === 'sword') {
      // Crossguard + long blade
      pushBox(verts, -0.08, 0.14, -0.62, 0.06, 0.20, -0.44, headTex, 0.0);
      pushBox(verts, -0.04, 0.20, -0.58, 0.02, 0.64, -0.48, headTex, 0.0);
    }
  } else if (itemDef && itemDef.category === 'boat') {
    const wood = { top: TEX.OAK_PLANKS, bottom: TEX.OAK_PLANKS, side: TEX.OAK_PLANKS };
    const dark = { top: TEX.OAK_LOG_SIDE, bottom: TEX.OAK_LOG_SIDE, side: TEX.OAK_LOG_SIDE };
    // Mini 3D wooden boat hull held in hand
    pushBox(verts, -0.22, 0.02, -0.72, 0.08, 0.08, -0.44, dark, 0.0);
    pushBox(verts, -0.22, 0.08, -0.72, -0.17, 0.16, -0.44, wood, 0.0);
    pushBox(verts,  0.03, 0.08, -0.72,  0.08, 0.16, -0.44, wood, 0.0);
    pushBox(verts, -0.22, 0.08, -0.72,  0.08, 0.16, -0.67, wood, 0.0);
    pushBox(verts, -0.22, 0.08, -0.49,  0.08, 0.16, -0.44, wood, 0.0);
  } else if (itemDef && itemDef.category === 'bucket') {
    const iron = { top: TEX.IRON_MAT, bottom: TEX.IRON_MAT, side: TEX.IRON_MAT };
    const isWater = blockId === ITEM.WATER_BUCKET;
    // 3D Iron Bucket with optional glowing blue water fill
    pushBox(verts, -0.14, 0.00, -0.66, 0.06, 0.04, -0.46, iron, 0.0);
    pushBox(verts, -0.14, 0.04, -0.66, -0.11, 0.22, -0.46, iron, 0.0);
    pushBox(verts,  0.03, 0.04, -0.66,  0.06, 0.22, -0.46, iron, 0.0);
    pushBox(verts, -0.14, 0.04, -0.66,  0.06, 0.22, -0.63, iron, 0.0);
    pushBox(verts, -0.14, 0.04, -0.49,  0.06, 0.22, -0.46, iron, 0.0);
    if (isWater) {
      const wat = { top: TEX.WATER, bottom: TEX.WATER, side: TEX.WATER };
      pushBox(verts, -0.11, 0.14, -0.63, 0.03, 0.20, -0.49, wat, 0.0);
    }
  } else if (itemDef) {
    // Distinct 3D voxel silhouettes & accurate textures per item type (no more brick apples or plank diamonds!)
    if (blockId === ITEM.STICK) {
      const wood = { top: TEX.OAK_LOG_TOP, bottom: TEX.OAK_LOG_TOP, side: TEX.OAK_LOG_SIDE };
      pushBox(verts, -0.05, -0.02, -0.57, 0.01, 0.34, -0.51, wood, 0.0);
    } else if (blockId === ITEM.APPLE) {
      const red = { top: TEX.BED_TOP, bottom: TEX.BED_TOP, side: TEX.BED_TOP };
      const stem = { top: TEX.OAK_LOG_TOP, bottom: TEX.OAK_LOG_TOP, side: TEX.OAK_LOG_SIDE };
      pushBox(verts, -0.10, 0.03, -0.62, 0.04, 0.17, -0.48, red, 0.0);
      pushBox(verts, -0.04, 0.17, -0.56, -0.01, 0.22, -0.53, stem, 0.0);
    } else if (itemDef.category === 'food') {
      const isCooked = blockId === ITEM.COOKED_PORK || blockId === ITEM.COOKED_BEEF || blockId === ITEM.COOKED_CHICKEN;
      const tex = isCooked ? TEX.DIRT : TEX.BED_SIDE;
      pushBox(verts, -0.12, 0.04, -0.62, 0.06, 0.12, -0.48, { top: tex, bottom: tex, side: tex }, 0.0);
    } else if (blockId === ITEM.DIAMOND) {
      const d = { top: TEX.DIAMOND_MAT, bottom: TEX.DIAMOND_MAT, side: TEX.DIAMOND_MAT };
      pushBox(verts, -0.09, 0.05, -0.60, 0.03, 0.17, -0.48, d, 0.0);
    } else if (blockId === ITEM.IRON_INGOT || blockId === ITEM.GOLD_INGOT) {
      const mTex = blockId === ITEM.GOLD_INGOT ? TEX.GOLD_BLOCK : TEX.IRON_MAT;
      pushBox(verts, -0.12, 0.04, -0.60, 0.06, 0.11, -0.50, { top: mTex, bottom: mTex, side: mTex }, 0.0);
    } else if (blockId === ITEM.COAL) {
      const cTex = { top: TEX.OBSIDIAN, bottom: TEX.OBSIDIAN, side: TEX.OBSIDIAN };
      pushBox(verts, -0.09, 0.04, -0.60, 0.03, 0.15, -0.48, cTex, 0.0);
    } else if (blockId === ITEM.WOOL) {
      const wTex = { top: TEX.SNOW, bottom: TEX.SNOW, side: TEX.SNOW };
      pushBox(verts, -0.11, 0.03, -0.62, 0.05, 0.19, -0.46, wTex, 0.0);
    } else {
      const tex = TEX.OAK_PLANKS;
      pushBox(verts, -0.10, 0.04, -0.62, 0.06, 0.20, -0.46, { top: tex, bottom: tex, side: tex }, 0.0);
    }
  } else if (blockId && isBlockItem(blockId)) {
    if (isBlockCross(blockId)) {
      // Flat upright card for held flowers & tall grass instead of a floating cube
      const fTex = getFaceTexture(blockId, 'side');
      pushBox(verts, -0.12, 0.00, -0.56, 0.08, 0.28, -0.54, { top: fTex, bottom: fTex, side: fTex }, 0.0);
    } else {
      const s = 0.175; // half-size (0.35 cube)
      const cx = -0.08;
      const cy = 0.14;
      const cz = -0.58;
      const flags = isBlockEmissive(blockId) ? 1.0 : 0.0;
      pushBox(
        verts,
        cx - s, cy - s, cz - s,
        cx + s, cy + s, cz + s,
        {
          top: getFaceTexture(blockId, 'top'),
          bottom: getFaceTexture(blockId, 'bottom'),
          side: getFaceTexture(blockId, 'side'),
        },
        flags
      );
    }
  }

  return new Float32Array(verts);
}

export class ViewModel {
  constructor(initialBlockId) {
    this.displayedBlockId = initialBlockId;
    this.pendingBlockId = initialBlockId;
    this.meshDirty = true;

    // Idle & sprint states
    this.idleTime = 0;
    this.bobPhase = 0;
    this.bobBlend = 0;
    this.sprintBlend = 0;
    this.swimBlend = 0;

    // Swing (break / place)
    this.swingProgress = 0;
    this.swinging = false;
    this.swingMode = 'break';
    this.swingDuration = 0.22;

    // Equip (switch hotbar slot)
    this.equipProgress = 1.0; // 1.0 = fully raised
    this.equipping = false;

    // Jump / land spring
    this.wasOnGround = true;
    this.landDip = 0;
    this.landVel = 0;

    // Mouse-look inertia sway
    this.swayX = 0;
    this.swayY = 0;

    // Reusable matrices
    this.proj = createMat4();
    this.model = createMat4();
    this.mvp = createMat4();
    this._t = createMat4();
    this._rx = createMat4();
    this._ry = createMat4();
    this._rz = createMat4();
    this._tmp1 = createMat4();
    this._tmp2 = createMat4();
  }

  triggerSwing(mode = 'break') {
    this.swinging = true;
    this.swingProgress = 0;
    this.swingMode = mode;
    this.swingDuration = mode === 'place' ? 0.18 : 0.22;
  }

  triggerEquip(newBlockId) {
    if (newBlockId === this.pendingBlockId && !this.equipping) return;
    this.pendingBlockId = newBlockId;
    this.equipping = true;
    this.equipProgress = 0;
  }

  addLookSway(dx, dy) {
    this.swayX = Math.max(-0.08, Math.min(0.08, this.swayX - dx * 0.00028));
    this.swayY = Math.max(-0.06, Math.min(0.06, this.swayY + dy * 0.00028));
  }

  update(dt, player) {
    const step = Math.min(dt, 0.05);
    this.idleTime += step;

    // 1. Walk / Sprint bobbing & swim buoyancy blend
    const horizSpeed = Math.hypot(player.vel[0], player.vel[2]);
    const isMovingOnGround = player.onGround && !player.flying && horizSpeed > 0.35;
    const targetBlend = isMovingOnGround ? Math.min(1.0, horizSpeed / 4.6) : 0.0;
    this.bobBlend += (targetBlend - this.bobBlend) * Math.min(1, step * 10);
    if (this.bobBlend > 0.005) {
      const freq = horizSpeed > 5.8 ? 11.5 : 8.2;
      this.bobPhase += step * freq;
    }

    const targetSprint = (player.sprinting && horizSpeed > 5.2 && !player.flying) ? 1.0 : 0.0;
    this.sprintBlend += (targetSprint - this.sprintBlend) * Math.min(1, step * 8);
    const targetSwim = player.inWater ? 1.0 : 0.0;
    this.swimBlend += (targetSwim - this.swimBlend) * Math.min(1, step * 6);

    // 2. Swing animation
    if (this.swinging) {
      this.swingProgress += step / this.swingDuration;
      if (this.swingProgress >= 1.0) {
        this.swingProgress = 0;
        this.swinging = false;
      }
    }

    // 3. Equip dip-and-raise animation
    if (this.equipping) {
      const prev = this.equipProgress;
      this.equipProgress += step / 0.24;
      if (prev < 0.5 && this.equipProgress >= 0.5) {
        if (this.displayedBlockId !== this.pendingBlockId) {
          this.displayedBlockId = this.pendingBlockId;
          this.meshDirty = true;
        }
      }
      if (this.equipProgress >= 1.0) {
        this.equipProgress = 1.0;
        this.equipping = false;
        if (this.displayedBlockId !== this.pendingBlockId) {
          this.displayedBlockId = this.pendingBlockId;
          this.meshDirty = true;
        }
      }
    }

    // 4. Jump / Landing spring impulse
    if (!this.wasOnGround && player.onGround && !player.flying) {
      this.landVel = -1.35; // downward impact on landing
    } else if (this.wasOnGround && !player.onGround && player.vel[1] > 2.0) {
      this.landVel = 0.55; // slight upward lag on jump
    }
    this.wasOnGround = player.onGround;

    // Damped spring for landing/jump dip
    const springK = 140;
    const damping = 16;
    const accel = -springK * this.landDip - damping * this.landVel;
    this.landVel += accel * step;
    this.landDip += this.landVel * step;
    this.landDip = Math.max(-0.14, Math.min(0.08, this.landDip));

    // 5. Look sway damping
    const swayDecay = Math.exp(-12 * step);
    this.swayX *= swayDecay;
    this.swayY *= swayDecay;
  }

  getMVP(aspect) {
    // Dedicated viewmodel perspective (70 deg FOV so hand proportions look consistent regardless of world FOV)
    perspectiveZO(this.proj, (70 * Math.PI) / 180, aspect, 0.05, 10.0);

    // Base resting position of the elbow pivot (arm & block extend forward along -Z)
    let tx = 0.78;
    let ty = -0.58;
    let tz = -0.58;

    // Base resting orientation (classic Minecraft 3/4 block + arm presentation)
    let rx = -0.12;
    let ry = 0.44;
    let rz = -0.06;

    // Idle gentle breathing + underwater buoyant drift + sprint posture tilt
    ty += Math.sin(this.idleTime * 2.1) * (0.01 + this.swimBlend * 0.025);
    rz += Math.cos(this.idleTime * 1.4) * (0.012 + this.swimBlend * 0.03);
    rx -= this.sprintBlend * 0.12;
    ry -= this.sprintBlend * 0.08;
    ty -= this.sprintBlend * 0.03;

    // Walk / Sprint figure-8 bobbing
    const bobX = Math.cos(this.bobPhase) * 0.048 * this.bobBlend;
    const bobY = -Math.abs(Math.sin(this.bobPhase)) * 0.048 * this.bobBlend;
    tx += bobX;
    ty += bobY;
    rz -= bobX * 0.7;

    // Jump / Landing dip + Look inertia sway
    tx += this.swayX;
    ty += this.swayY + this.landDip;

    // Equip dip-and-raise curve
    if (this.equipping) {
      const dip = Math.sin(this.equipProgress * Math.PI);
      ty -= dip * 0.48;
      rx -= dip * 0.28;
    }

    // Natural elbow-pivoted swing animation (fast strike in first 35%, smooth return in 65%)
    if (this.swinging) {
      const p = this.swingProgress;
      let swing;
      if (p < 0.35) {
        const u = p / 0.35;
        swing = Math.sin(u * Math.PI * 0.5); // fast snappy ease-out strike
      } else {
        const u = (p - 0.35) / 0.65;
        swing = 0.5 * (1 + Math.cos(u * Math.PI)); // smooth ease-in-out return
      }

      if (this.swingMode === 'place') {
        // Clean forward-inward placement tap
        tx -= swing * 0.12;
        ty -= swing * 0.05;
        tz -= swing * 0.18;
        rx -= swing * 0.24;
        ry += swing * 0.14;
      } else {
        // Crisp downward-inward chop / dig motion pivoting from the elbow
        tx -= swing * 0.16;
        ty -= swing * 0.06;
        tz -= swing * 0.14;
        rx -= swing * 0.46;
        ry += swing * 0.22;
        rz += swing * 0.12;
      }
    }

    // Compose model = T * Ry * Rx * Rz
    translationMat4(this._t, tx, ty, tz);
    rotationYMat4(this._ry, ry);
    rotationXMat4(this._rx, rx);
    rotationZMat4(this._rz, rz);

    multiply(this._tmp1, this._t, this._ry);
    multiply(this._tmp2, this._tmp1, this._rx);
    multiply(this.model, this._tmp2, this._rz);

    multiply(this.mvp, this.proj, this.model);
    return this.mvp;
  }
}
