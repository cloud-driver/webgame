// Dynamic Point Light Manager:
// Collects nearby placed Torches, Glowstone, Handheld Torch/Glowstone (OptiFine style),
// and temporary TNT explosion light flashes for real-time GPU lighting!
import { BLOCK } from '../world/blocks.js';

export const MAX_POINT_LIGHTS = 32;
// Uniform layout: count(vec4) + positions[32](vec4) + colors[32](vec4) = 65 * 4 = 260 floats (1040 bytes)
export const LIGHT_UNIFORM_FLOATS = 4 + MAX_POINT_LIGHTS * 4 * 2;
export const LIGHT_UNIFORM_BYTES = LIGHT_UNIFORM_FLOATS * 4;

export class LightManager {
  constructor() {
    this.flashes = []; // temporary explosion / muzzle flashes
    this.buffer = new Float32Array(LIGHT_UNIFORM_FLOATS);
    this.activeCount = 0;
  }

  addExplosionFlash(x, y, z) {
    this.flashes.push({
      x, y, z,
      radius: 22.0,
      r: 1.0, g: 0.68, b: 0.28,
      intensity: 3.4,
      life: 0.45,
      maxLife: 0.45,
    });
  }

  update(dt, time, world, player, heldBlockId, primedTNTs) {
    const step = Math.min(dt, 0.05);
    const list = [];

    // 1. Handheld Torch or Glowstone (dynamic OptiFine-style lighting!)
    if (heldBlockId === BLOCK.TORCH || heldBlockId === BLOCK.GLOWSTONE) {
      const eye = player.getEyePos();
      const fwd = player.getForwardDir();
      const flicker = heldBlockId === BLOCK.TORCH
        ? (0.94 + 0.08 * Math.sin(time * 13.5) + 0.04 * Math.cos(time * 21.3))
        : 1.0;
      list.push({
        x: eye[0] + fwd[0] * 0.55,
        y: eye[1] + fwd[1] * 0.55 - 0.12,
        z: eye[2] + fwd[2] * 0.55,
        radius: heldBlockId === BLOCK.GLOWSTONE ? 16.0 : 13.5,
        r: 1.0,
        g: heldBlockId === BLOCK.GLOWSTONE ? 0.84 : 0.68,
        b: heldBlockId === BLOCK.GLOWSTONE ? 0.48 : 0.28,
        intensity: (heldBlockId === BLOCK.GLOWSTONE ? 1.55 : 1.45) * flicker,
        dist2: 0,
      });
    }

    // 2. Temporary explosion flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= step;
      if (f.life <= 0) {
        this.flashes.splice(i, 1);
        continue;
      }
      const fade = (f.life / f.maxLife) ** 1.6;
      list.push({
        x: f.x, y: f.y, z: f.z,
        radius: f.radius * (0.5 + 0.5 * fade),
        r: f.r, g: f.g, b: f.b,
        intensity: f.intensity * fade,
        dist2: 0.01,
      });
    }

    // 3. Primed TNT fuse glow
    for (const t of primedTNTs) {
      const flash = Math.floor(t.fuse * 9) % 2 === 0 ? 1.4 : 0.5;
      list.push({
        x: t.x, y: t.y + 0.4, z: t.z,
        radius: 8.5,
        r: 1.0, g: 0.55, b: 0.2,
        intensity: flash,
        dist2: (t.x - player.pos[0]) ** 2 + (t.z - player.pos[2]) ** 2,
      });
    }

    // 4. Placed Torches & Glowstone (only within 24 blocks — torch radius is 14, so farther lights have 0 effect!)
    const px = player.pos[0];
    const py = player.pos[1];
    const pz = player.pos[2];
    const maxDist2 = 24 * 24;

    for (const lb of world.lightBlocks.values()) {
      const x = lb.x + 0.5;
      const y = lb.y + (lb.id === BLOCK.TORCH ? 0.72 : 0.5);
      const z = lb.z + 0.5;
      const d2 = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
      if (d2 > maxDist2) continue;

      const phase = x * 3.1 + z * 5.7;
      const isTorch = lb.id === BLOCK.TORCH;
      const isFurnace = lb.id === BLOCK.FURNACE_LIT;
      const isRedTorch = lb.id === BLOCK.REDSTONE_TORCH;
      const isLamp = lb.id === BLOCK.REDSTONE_LAMP_ON;

      const flicker = (isTorch || isFurnace)
        ? (0.92 + 0.09 * Math.sin(time * 11.0 + phase) + 0.05 * Math.cos(time * 19.0 + phase * 1.3))
        : 1.0;

      let radius = 14.0, r = 1.0, g = 0.66, b = 0.24, intensity = 1.65;
      if (lb.id === BLOCK.GLOWSTONE || isLamp) {
        radius = 17.0; r = 1.0; g = 0.86; b = 0.48; intensity = 1.85;
      } else if (isFurnace) {
        radius = 13.5; r = 1.0; g = 0.52; b = 0.16; intensity = 1.55;
      } else if (isRedTorch) {
        radius = 9.5; r = 1.0; g = 0.18; b = 0.12; intensity = 1.15;
      }

      list.push({
        x, y, z,
        radius,
        r, g, b,
        intensity: intensity * flicker,
        dist2: d2,
      });
    }

    // Always sort by distance so WATER_SHADER's closest-4 lights & voxel closest-12 lights are exact!
    const maxActive = 12;
    if (list.length > 1) {
      list.sort((a, b) => a.dist2 - b.dist2);
    }
    const count = Math.min(list.length, maxActive);
    this.activeCount = count;

    const buf = this.buffer;
    buf[0] = count;
    buf[1] = 0;
    buf[2] = 0;
    buf[3] = 0;

    const posOffset = 4;
    const colOffset = 4 + MAX_POINT_LIGHTS * 4;
    for (let i = 0; i < count; i++) {
      const l = list[i];
      const pi = posOffset + i * 4;
      buf[pi] = l.x;
      buf[pi + 1] = l.y;
      buf[pi + 2] = l.z;
      buf[pi + 3] = l.radius;

      const ci = colOffset + i * 4;
      buf[ci] = l.r;
      buf[ci + 1] = l.g;
      buf[ci + 2] = l.b;
      buf[ci + 3] = l.intensity;
    }

    return buf;
  }
}
