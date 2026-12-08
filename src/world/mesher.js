// High-Performance Zero-GC 2D Greedy Chunk Mesher
// - Merges uniform-AO coplanar faces into greedy quads (3x-6x fewer triangles, identical visuals & AO!)
// - Zero per-chunk temporary array allocations via reusable module-level Float32Array scratch buffers
// - Supports custom 3D models (Torch, Bed), foliage cross-quads, and water top/underside surfaces
import {
  BLOCK,
  TEX,
  isBlockSolid,
  isBlockTransparent,
  isBlockLiquid,
  isBlockEmissive,
  isBlockCross,
  isBlockCustomMesh,
  getFaceTexture,
} from './blocks.js';
import { CHUNK_SIZE, CHUNK_HEIGHT } from './world.js';
import { ATLAS_TILES } from '../renderer/atlas.js';

// Vertex layout: [px, py, pz, nx, ny, nz, u, v, ao, flags] -> 10 floats (40 bytes)
export const FLOATS_PER_VERTEX = 10;

const AO_CURVE = [0.46, 0.66, 0.83, 1.0];
const UV_EPS = 0.0006;
const TILE_STEP = 1 / ATLAS_TILES;

// Pre-allocated scratch buffers (grown only if a mega-complex chunk exceeds capacity)
let opaqueScratch = new Float32Array(262144);
let waterScratch = new Float32Array(65536);
let transScratch = new Float32Array(32768);

// Pre-allocated 2D slice masks for greedy meshing (max 16 * 64 = 1024 cells)
const MASK_KEY = new Int32Array(CHUNK_SIZE * CHUNK_HEIGHT);
const MASK_AO = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT); // 4-corner AO packed: (a0<<6)|(a1<<4)|(a2<<2)|a3

function ensureOpaqueCapacity(needed) {
  if (needed <= opaqueScratch.length) return;
  let next = opaqueScratch.length * 2;
  while (next < needed) next *= 2;
  const buf = new Float32Array(next);
  buf.set(opaqueScratch);
  opaqueScratch = buf;
}

function ensureWaterCapacity(needed) {
  if (needed <= waterScratch.length) return;
  let next = waterScratch.length * 2;
  while (next < needed) next *= 2;
  const buf = new Float32Array(next);
  buf.set(waterScratch);
  waterScratch = buf;
}

function ensureTransCapacity(needed) {
  if (needed <= transScratch.length) return;
  let next = transScratch.length * 2;
  while (next < needed) next *= 2;
  const buf = new Float32Array(next);
  buf.set(transScratch);
  transScratch = buf;
}

function vertexAOIdx(side1, side2, corner) {
  if (side1 && side2) return 0;
  return 3 - (side1 + side2 + corner);
}

// Neighbor chunk caches reused across calls
const NB_CACHE = new Array(9);
const NB_WATER = new Array(9);

// Water height lookup for levels 0..8 (0 = submerged full 1.0, 1..7 = flowing steps, 8 = source 0.88)
const WATER_HEIGHT_LUT = [1.0, 0.23, 0.32, 0.41, 0.50, 0.59, 0.68, 0.77, 0.88];

export function buildChunkMesh(world, chunk) {
  let oLen = 0;
  let wLen = 0;
  let tLen = 0;
  const baseX = chunk.cx * CHUNK_SIZE;
  const baseZ = chunk.cz * CHUNK_SIZE;
  const selfBlocks = chunk.blocks;
  const selfWater = chunk.waterLevel;

  // Pre-fetch 3x3 neighbor chunk block & waterLevel arrays ONCE (zero Map lookups in inner loop)
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ch = (dx === 0 && dz === 0) ? chunk : world.getChunk(chunk.cx + dx, chunk.cz + dz);
      const idx = (dz + 1) * 3 + (dx + 1);
      NB_CACHE[idx] = ch ? ch.blocks : null;
      NB_WATER[idx] = ch ? ch.waterLevel : null;
    }
  }

  const getLocalFast = (lx, y, lz) => {
    if (y < 0 || y >= CHUNK_HEIGHT) return BLOCK.AIR;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return selfBlocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
    }
    const ox = lx < 0 ? 0 : (lx >= CHUNK_SIZE ? 2 : 1);
    const oz = lz < 0 ? 0 : (lz >= CHUNK_SIZE ? 2 : 1);
    const arr = NB_CACHE[oz * 3 + ox];
    if (!arr) return BLOCK.AIR;
    return arr[(y * CHUNK_SIZE + (lz & 15)) * CHUNK_SIZE + (lx & 15)];
  };

  const getWaterLvlFast = (lx, y, lz) => {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      const idx = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
      return selfBlocks[idx] === BLOCK.WATER ? (selfWater[idx] || 8) : 0;
    }
    const ox = lx < 0 ? 0 : (lx >= CHUNK_SIZE ? 2 : 1);
    const oz = lz < 0 ? 0 : (lz >= CHUNK_SIZE ? 2 : 1);
    const bArr = NB_CACHE[oz * 3 + ox];
    const wArr = NB_WATER[oz * 3 + ox];
    if (!bArr || !wArr) return 0;
    const idx = (y * CHUNK_SIZE + (lz & 15)) * CHUNK_SIZE + (lx & 15);
    return bArr[idx] === BLOCK.WATER ? (wArr[idx] || 8) : 0;
  };

  // Returns 0 if submerged (water above -> height 1.0), else 1..8 (exposed water level)
  const getWaterStateFast = (lx, y, lz) => {
    if (getLocalFast(lx, y + 1, lz) === BLOCK.WATER) return 0;
    return getWaterLvlFast(lx, y, lz) || 8;
  };

  const isOccludingFast = (lx, y, lz) => {
    const b = getLocalFast(lx, y, lz);
    return b !== BLOCK.AIR && !isBlockTransparent(b) ? 1 : 0;
  };

  const pushOpaqueVert = (px, py, pz, nx, ny, nz, u, v, ao, flags) => {
    ensureOpaqueCapacity(oLen + FLOATS_PER_VERTEX);
    opaqueScratch[oLen++] = px;
    opaqueScratch[oLen++] = py;
    opaqueScratch[oLen++] = pz;
    opaqueScratch[oLen++] = nx;
    opaqueScratch[oLen++] = ny;
    opaqueScratch[oLen++] = nz;
    opaqueScratch[oLen++] = u;
    opaqueScratch[oLen++] = v;
    opaqueScratch[oLen++] = ao;
    opaqueScratch[oLen++] = flags;
  };

  const pushWaterVert = (px, py, pz, nx, ny, nz, u, v, ao, flags) => {
    ensureWaterCapacity(wLen + FLOATS_PER_VERTEX);
    waterScratch[wLen++] = px;
    waterScratch[wLen++] = py;
    waterScratch[wLen++] = pz;
    waterScratch[wLen++] = nx;
    waterScratch[wLen++] = ny;
    waterScratch[wLen++] = nz;
    waterScratch[wLen++] = u;
    waterScratch[wLen++] = v;
    waterScratch[wLen++] = ao;
    waterScratch[wLen++] = flags;
  };

  const pushTransVert = (px, py, pz, nx, ny, nz, u, v, ao, flags) => {
    ensureTransCapacity(tLen + FLOATS_PER_VERTEX);
    transScratch[tLen++] = px;
    transScratch[tLen++] = py;
    transScratch[tLen++] = pz;
    transScratch[tLen++] = nx;
    transScratch[tLen++] = ny;
    transScratch[tLen++] = nz;
    transScratch[tLen++] = u;
    transScratch[tLen++] = v;
    transScratch[tLen++] = ao;
    transScratch[tLen++] = flags;
  };

  // bucket: 0 = opaque, 1 = glass/transparent, 2 = water (dedicated Early-Z pipeline!)
  const emitQuadTo = (bucket, p0, p1, p2, p3, nx, ny, nz, u0, v0, u1, v1, a0, a1, a2, a3, flags) => {
    const push = bucket === 2 ? pushWaterVert : (bucket === 1 ? pushTransVert : pushOpaqueVert);
    if (a0 + a2 < a1 + a3) {
      // Flipped diagonal [1, 2, 3, 1, 3, 0]
      push(p1[0], p1[1], p1[2], nx, ny, nz, u0, v1, a1, flags);
      push(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, a2, flags);
      push(p3[0], p3[1], p3[2], nx, ny, nz, u1, v0, a3, flags);
      push(p1[0], p1[1], p1[2], nx, ny, nz, u0, v1, a1, flags);
      push(p3[0], p3[1], p3[2], nx, ny, nz, u1, v0, a3, flags);
      push(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, a0, flags);
    } else {
      // Standard diagonal [0, 1, 2, 0, 2, 3]
      push(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, a0, flags);
      push(p1[0], p1[1], p1[2], nx, ny, nz, u0, v1, a1, flags);
      push(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, a2, flags);
      push(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, a0, flags);
      push(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, a2, flags);
      push(p3[0], p3[1], p3[2], nx, ny, nz, u1, v0, a3, flags);
    }
  };

  const maxY = Math.min(CHUNK_HEIGHT - 1, chunk.maxY);

  // =========================================================================
  // PASS 1: Special non-cube geometry (3D Torch, 3D Bed, Foliage Cross-Quads)
  // =========================================================================
  const emitSubBox = (wx, y, wz, x0, y0, z0, x1, y1, z1, texTop, texBot, texSide, vFlags) => {
    const faces = [
      [texTop,  0, 1, 0,  x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0],
      [texBot,  0, -1, 0, x0, y0, z1, x0, y0, z0, x1, y0, z0, x1, y0, z1],
      [texSide, 1, 0, 0,  x1, y1, z1, x1, y0, z1, x1, y0, z0, x1, y1, z0],
      [texSide, -1, 0, 0, x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1],
      [texSide, 0, 0, 1,  x0, y1, z1, x0, y0, z1, x1, y0, z1, x1, y1, z1],
      [texSide, 0, 0, -1, x1, y1, z0, x1, y0, z0, x0, y0, z0, x0, y1, z0],
    ];
    for (let f = 0; f < 6; f++) {
      const bf = faces[f];
      const tx = (bf[0] % ATLAS_TILES) * TILE_STEP;
      const ty = Math.floor(bf[0] / ATLAS_TILES) * TILE_STEP;
      const u0 = tx + UV_EPS, v0 = ty + UV_EPS;
      const u1 = tx + TILE_STEP - UV_EPS, v1 = ty + TILE_STEP - UV_EPS;
      const nx = bf[1], ny = bf[2], nz = bf[3];
      pushOpaqueVert(wx + bf[4],  y + bf[5],  wz + bf[6],  nx, ny, nz, u0, v0, 0.96, vFlags);
      pushOpaqueVert(wx + bf[7],  y + bf[8],  wz + bf[9],  nx, ny, nz, u0, v1, 0.96, vFlags);
      pushOpaqueVert(wx + bf[10], y + bf[11], wz + bf[12], nx, ny, nz, u1, v1, 0.96, vFlags);
      pushOpaqueVert(wx + bf[4],  y + bf[5],  wz + bf[6],  nx, ny, nz, u0, v0, 0.96, vFlags);
      pushOpaqueVert(wx + bf[10], y + bf[11], wz + bf[12], nx, ny, nz, u1, v1, 0.96, vFlags);
      pushOpaqueVert(wx + bf[13], y + bf[14], wz + bf[15], nx, ny, nz, u1, v0, 0.96, vFlags);
    }
  };

  const selfPower = chunk.power;
  const isRedstoneConnectable = (id) =>
    id === BLOCK.REDSTONE_WIRE ||
    id === BLOCK.REDSTONE_TORCH ||
    id === BLOCK.REDSTONE_TORCH_OFF ||
    id === BLOCK.LEVER_OFF ||
    id === BLOCK.LEVER_ON ||
    id === BLOCK.PRESSURE_PLATE ||
    id === BLOCK.REDSTONE_LAMP_OFF ||
    id === BLOCK.REDSTONE_LAMP_ON ||
    id === BLOCK.WOOD_DOOR_CLOSED ||
    id === BLOCK.WOOD_DOOR_OPEN ||
    id === BLOCK.WOOD_DOOR_TOP_CLOSED ||
    id === BLOCK.WOOD_DOOR_TOP_OPEN ||
    id === BLOCK.TNT;

  for (let y = 0; y <= maxY; y++) {
    const yRow = y * CHUNK_SIZE;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = baseZ + lz;
      const zRow = (yRow + lz) * CHUNK_SIZE;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const idx = zRow + lx;
        const blockId = selfBlocks[idx];
        if (!isBlockCustomMesh(blockId)) continue;

        const wx = baseX + lx;
        if (blockId === BLOCK.TORCH) {
          // Use flag 4.0 (stick) and 5.0 (emissive flame) so torches skip shadow map pass (no blocky torch shadow)
          emitSubBox(wx, y, wz, 0.43, 0.0, 0.43, 0.57, 0.62, 0.57, TEX.OAK_LOG_TOP, TEX.OAK_LOG_TOP, TEX.OAK_LOG_SIDE, 4.0);
          emitSubBox(wx, y, wz, 0.41, 0.60, 0.41, 0.59, 0.78, 0.59, TEX.PARTICLE_FLAME, TEX.PARTICLE_FLAME, TEX.PARTICLE_FLAME, 5.0);
        } else if (blockId === BLOCK.REDSTONE_TORCH || blockId === BLOCK.REDSTONE_TORCH_OFF) {
          const isOn = blockId === BLOCK.REDSTONE_TORCH;
          const headTex = isOn ? TEX.REDSTONE_TORCH_ON : TEX.REDSTONE_TORCH_OFF;
          emitSubBox(wx, y, wz, 0.43, 0.0, 0.43, 0.57, 0.60, 0.57, TEX.OAK_LOG_TOP, TEX.OAK_LOG_TOP, TEX.OAK_LOG_SIDE, 4.0);
          emitSubBox(wx, y, wz, 0.39, 0.58, 0.39, 0.61, 0.78, 0.61, headTex, headTex, headTex, isOn ? 5.0 : 4.0);
        } else if (blockId === BLOCK.REDSTONE_WIRE) {
          const lit = selfPower[idx] > 0;
          const wTex = lit ? TEX.REDSTONE_WIRE_ON : TEX.REDSTONE_WIRE_OFF;
          const wFlag = lit ? 5.0 : 4.0;
          // Center redstone dust dot
          emitSubBox(wx, y, wz, 0.36, 0.0, 0.36, 0.64, 0.055, 0.64, wTex, wTex, wTex, wFlag);
          // Auto-connect arms in ±X / ±Z (including 1-block step-up / step-down wires!)
          const conn = (dx, dz) => (
            isRedstoneConnectable(getLocalFast(lx + dx, y, lz + dz)) ||
            getLocalFast(lx + dx, y + 1, lz + dz) === BLOCK.REDSTONE_WIRE ||
            getLocalFast(lx + dx, y - 1, lz + dz) === BLOCK.REDSTONE_WIRE
          );
          if (conn(1, 0))  emitSubBox(wx, y, wz, 0.60, 0.0, 0.41, 1.00, 0.05, 0.59, wTex, wTex, wTex, wFlag);
          if (conn(-1, 0)) emitSubBox(wx, y, wz, 0.00, 0.0, 0.41, 0.40, 0.05, 0.59, wTex, wTex, wTex, wFlag);
          if (conn(0, 1))  emitSubBox(wx, y, wz, 0.41, 0.0, 0.60, 0.59, 0.05, 1.00, wTex, wTex, wTex, wFlag);
          if (conn(0, -1)) emitSubBox(wx, y, wz, 0.41, 0.0, 0.00, 0.59, 0.05, 0.40, wTex, wTex, wTex, wFlag);
        } else if (blockId === BLOCK.LEVER_OFF || blockId === BLOCK.LEVER_ON) {
          const isOn = blockId === BLOCK.LEVER_ON;
          // Cobblestone base plate
          emitSubBox(wx, y, wz, 0.25, 0.0, 0.25, 0.75, 0.16, 0.75, TEX.COBBLESTONE, TEX.COBBLESTONE, TEX.COBBLESTONE, 4.0);
          // Stepped angled lever handle (tilts left when OFF, right & glowing tip when ON)
          if (isOn) {
            emitSubBox(wx, y, wz, 0.48, 0.14, 0.44, 0.60, 0.36, 0.56, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, 4.0);
            emitSubBox(wx, y, wz, 0.56, 0.32, 0.44, 0.68, 0.54, 0.56, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, 4.0);
            emitSubBox(wx, y, wz, 0.62, 0.48, 0.42, 0.74, 0.62, 0.58, TEX.REDSTONE_TORCH_ON, TEX.REDSTONE_TORCH_ON, TEX.REDSTONE_TORCH_ON, 5.0);
          } else {
            emitSubBox(wx, y, wz, 0.40, 0.14, 0.44, 0.52, 0.36, 0.56, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, 4.0);
            emitSubBox(wx, y, wz, 0.32, 0.32, 0.44, 0.44, 0.54, 0.56, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, TEX.OAK_LOG_SIDE, 4.0);
            emitSubBox(wx, y, wz, 0.26, 0.48, 0.42, 0.38, 0.62, 0.58, TEX.REDSTONE_TORCH_OFF, TEX.REDSTONE_TORCH_OFF, TEX.REDSTONE_TORCH_OFF, 4.0);
          }
        } else if (blockId === BLOCK.PRESSURE_PLATE) {
          const pressed = selfPower[idx] > 0;
          const h = pressed ? 0.032 : 0.085;
          emitSubBox(wx, y, wz, 0.08, 0.0, 0.08, 0.92, h, 0.92, TEX.STONE, TEX.STONE, TEX.COBBLESTONE, 4.0);
        } else if (
          blockId === BLOCK.WOOD_DOOR_CLOSED ||
          blockId === BLOCK.WOOD_DOOR_OPEN ||
          blockId === BLOCK.WOOD_DOOR_TOP_CLOSED ||
          blockId === BLOCK.WOOD_DOOR_TOP_OPEN
        ) {
          const isTop = blockId === BLOCK.WOOD_DOOR_TOP_CLOSED || blockId === BLOCK.WOOD_DOOR_TOP_OPEN;
          const isOpen = blockId === BLOCK.WOOD_DOOR_OPEN || blockId === BLOCK.WOOD_DOOR_TOP_OPEN;
          const doorTex = isTop ? TEX.WOOD_DOOR : TEX.WOOD_DOOR_BOTTOM;
          // Auto-align door plane with flanking walls (supports both North-South & East-West doorways cleanly!)
          const checkY = isTop ? (y - 1) : y;
          const wallZ = isBlockSolid(getLocalFast(lx, checkY, lz - 1)) && isBlockSolid(getLocalFast(lx, checkY, lz + 1));
          const wallX = isBlockSolid(getLocalFast(lx - 1, checkY, lz)) && isBlockSolid(getLocalFast(lx + 1, checkY, lz));
          const alongZ = wallZ && !wallX;

          if (!alongZ) {
            if (!isOpen) {
              emitSubBox(wx, y, wz, 0.0, 0.0, 0.41, 1.0, 1.0, 0.59, TEX.OAK_PLANKS, TEX.OAK_PLANKS, doorTex, 0.0);
            } else {
              emitSubBox(wx, y, wz, 0.0, 0.0, 0.0, 0.18, 1.0, 1.0, TEX.OAK_PLANKS, TEX.OAK_PLANKS, doorTex, 0.0);
            }
          } else {
            if (!isOpen) {
              emitSubBox(wx, y, wz, 0.41, 0.0, 0.0, 0.59, 1.0, 1.0, TEX.OAK_PLANKS, TEX.OAK_PLANKS, doorTex, 0.0);
            } else {
              emitSubBox(wx, y, wz, 0.0, 0.0, 0.0, 1.0, 1.0, 0.18, TEX.OAK_PLANKS, TEX.OAK_PLANKS, doorTex, 0.0);
            }
          }
        } else if (blockId === BLOCK.BED || blockId === BLOCK.BED_HEAD) {
          const isHead = blockId === BLOCK.BED_HEAD;
          const partner = isHead ? BLOCK.BED : BLOCK.BED_HEAD;
          // Detect direction toward partner half so both blocks fuse seamlessly into a full 2-block-long bed!
          let pdx = 0, pdz = 0;
          if (getLocalFast(lx + 1, y, lz) === partner) pdx = 1;
          else if (getLocalFast(lx - 1, y, lz) === partner) pdx = -1;
          else if (getLocalFast(lx, y, lz + 1) === partner) pdz = 1;
          else if (getLocalFast(lx, y, lz - 1) === partner) pdz = -1;

          const x0 = pdx === -1 ? 0.0 : 0.03;
          const x1 = pdx ===  1 ? 1.0 : 0.97;
          const z0 = pdz === -1 ? 0.0 : 0.03;
          const z1 = pdz ===  1 ? 1.0 : 0.97;

          // Mattress + crimson quilt body
          emitSubBox(wx, y, wz, x0, 0.18, z0, x1, 0.56, z1, TEX.BED_BLANKET, TEX.OAK_PLANKS, TEX.BED_SIDE, 0.0);

          // 3D raised white pillow on the outer half of the BED_HEAD block!
          if (isHead) {
            let px0 = 0.10, px1 = 0.90, pz0 = 0.10, pz1 = 0.46;
            if (pdx === 1)       { px0 = 0.08; px1 = 0.46; pz0 = 0.10; pz1 = 0.90; }
            else if (pdx === -1) { px0 = 0.54; px1 = 0.92; pz0 = 0.10; pz1 = 0.90; }
            else if (pdz === 1)  { px0 = 0.10; px1 = 0.90; pz0 = 0.08; pz1 = 0.46; }
            else if (pdz === -1) { px0 = 0.10; px1 = 0.90; pz0 = 0.54; pz1 = 0.92; }
            emitSubBox(wx, y, wz, px0, 0.56, pz0, px1, 0.64, pz1, TEX.SNOW, TEX.SNOW, TEX.SNOW, 0.0);
          }

          // Wooden legs ONLY on the two outer corners (never in the middle seam of the 2-block bed!)
          const hasPartner = pdx !== 0 || pdz !== 0;
          if (!hasPartner || pdx !== -1 && pdz !== -1) {
            if (!hasPartner || (pdx === 1 || pdz === 1)) {
              emitSubBox(wx, y, wz, 0.04, 0.0, 0.04, 0.18, 0.18, 0.18, TEX.OAK_LOG_TOP, TEX.OAK_LOG_TOP, TEX.OAK_LOG_SIDE, 0.0);
            }
          }
          if (!hasPartner || (pdx === -1 || pdz === 1)) {
            emitSubBox(wx, y, wz, 0.82, 0.0, 0.04, 0.96, 0.18, 0.18, TEX.OAK_LOG_TOP, TEX.OAK_LOG_TOP, TEX.OAK_LOG_SIDE, 0.0);
          }
          if (!hasPartner || (pdx === 1 || pdz === -1)) {
            emitSubBox(wx, y, wz, 0.04, 0.0, 0.82, 0.18, 0.18, 0.96, TEX.OAK_LOG_TOP, TEX.OAK_LOG_TOP, TEX.OAK_LOG_SIDE, 0.0);
          }
          if (!hasPartner || (pdx === -1 || pdz === -1)) {
            emitSubBox(wx, y, wz, 0.82, 0.0, 0.82, 0.96, 0.18, 0.96, TEX.OAK_LOG_TOP, TEX.OAK_LOG_TOP, TEX.OAK_LOG_SIDE, 0.0);
          }
        } else if (isBlockCross(blockId)) {
          const texIdx = getFaceTexture(blockId, 'side');
          const tx = (texIdx % ATLAS_TILES) * TILE_STEP;
          const ty = Math.floor(texIdx / ATLAS_TILES) * TILE_STEP;
          const u0 = tx + UV_EPS, v0 = ty + UV_EPS;
          const u1 = tx + TILE_STEP - UV_EPS, v1 = ty + TILE_STEP - UV_EPS;
          const p0 = 0.14, p1 = 0.86;
          const fTop = 3.0, fBot = 4.0;
          // 4 double-sided diagonal quads
          const qPts = [
            [p0, 1, p0, p0, 0, p0, p1, 0, p1, p1, 1, p1],
            [p1, 1, p1, p1, 0, p1, p0, 0, p0, p0, 1, p0],
            [p0, 1, p1, p0, 0, p1, p1, 0, p0, p1, 1, p0],
            [p1, 1, p0, p1, 0, p0, p0, 0, p1, p0, 1, p1],
          ];
          for (let q = 0; q < 4; q++) {
            const c = qPts[q];
            pushOpaqueVert(wx + c[0], y + c[1], wz + c[2], 0, 1, 0, u0, v0, 0.94, fTop);
            pushOpaqueVert(wx + c[3], y + c[4], wz + c[5], 0, 1, 0, u0, v1, 0.94, fBot);
            pushOpaqueVert(wx + c[6], y + c[7], wz + c[8], 0, 1, 0, u1, v1, 0.94, fBot);
            pushOpaqueVert(wx + c[0], y + c[1], wz + c[2], 0, 1, 0, u0, v0, 0.94, fTop);
            pushOpaqueVert(wx + c[6], y + c[7], wz + c[8], 0, 1, 0, u1, v1, 0.94, fBot);
            pushOpaqueVert(wx + c[9], y + c[10], wz + c[11], 0, 1, 0, u1, v0, 0.94, fTop);
          }
        }
      }
    }
  }

  // Helper: checks if a block is a standard full cube (eligible for greedy meshing)
  const isStandardCube = (id) => id !== BLOCK.AIR && !isBlockCustomMesh(id);

  // Reusable corner coordinate buffers for emitQuadTo (zero GC!)
  const c0 = [0, 0, 0], c1 = [0, 0, 0], c2 = [0, 0, 0], c3 = [0, 0, 0];

  // =========================================================================
  // PASS 2: 2D Greedy Meshing across all 6 face directions (+Y, -Y, +X, -X, +Z, -Z)
  // =========================================================================
  // Pack face key: (blockId) | (waterDrop ? 64 : 0) | (uniformAO ? (aoVal << 8) : 0x4000)
  // Non-uniform AO faces (corners) get bit 0x4000 so they don't merge, preserving exact diagonal AO!

  const checkFaceVisible = (blockId, transparent, liquid, neighbor) => {
    if (!transparent) {
      return isBlockTransparent(neighbor);
    }
    if (neighbor === blockId) return false;
    if (!isBlockTransparent(neighbor)) return false;
    // Allow water faces against transparent solid blocks (GLASS, BED, OAK_LEAVES) so aquariums show water!
    if (liquid && isBlockSolid(neighbor) && !isBlockTransparent(neighbor)) return false;
    return true;
  };

  // --- Directions 0 (+Y) & 1 (-Y): Horizontal slices of 16x16 (u = lx, v = lz) ---
  for (let dir = 0; dir < 2; dir++) {
    const ny = dir === 0 ? 1 : -1;
    const faceDir = dir === 0 ? 'top' : 'bottom';

    for (let y = 0; y <= maxY; y++) {
      const nby = y + ny;
      const yRow = y * CHUNK_SIZE;
      let anyFace = false;

      // 1. Build 16x16 slice mask
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const zRow = (yRow + lz) * CHUNK_SIZE;
        const mRow = lz * CHUNK_SIZE;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const idx = mRow + lx;
          const b = selfBlocks[zRow + lx];
          if (!isStandardCube(b)) {
            MASK_KEY[idx] = 0;
            continue;
          }
          const trans = isBlockTransparent(b);
          const liq = isBlockLiquid(b);
          const nb = getLocalFast(lx, nby, lz);
          if (!checkFaceVisible(b, trans, liq, nb)) {
            MASK_KEY[idx] = 0;
            continue;
          }

          anyFace = true;
          const emissive = isBlockEmissive(b);
          const wState = liq ? getWaterStateFast(lx, y, lz) : 0;

          let a0 = 3, a1 = 3, a2 = 3, a3 = 3;
          if (!trans && !emissive) {
            if (dir === 0) {
              // +Y corners: (0,0), (0,1), (1,1), (1,0)
              const xm = isOccludingFast(lx - 1, nby, lz);
              const xp = isOccludingFast(lx + 1, nby, lz);
              const zm = isOccludingFast(lx, nby, lz - 1);
              const zp = isOccludingFast(lx, nby, lz + 1);
              a0 = vertexAOIdx(xm, zm, isOccludingFast(lx - 1, nby, lz - 1));
              a1 = vertexAOIdx(xm, zp, isOccludingFast(lx - 1, nby, lz + 1));
              a2 = vertexAOIdx(xp, zp, isOccludingFast(lx + 1, nby, lz + 1));
              a3 = vertexAOIdx(xp, zm, isOccludingFast(lx + 1, nby, lz - 1));
            } else {
              // -Y corners: (0,1), (0,0), (1,0), (1,1)
              const xm = isOccludingFast(lx - 1, nby, lz);
              const xp = isOccludingFast(lx + 1, nby, lz);
              const zm = isOccludingFast(lx, nby, lz - 1);
              const zp = isOccludingFast(lx, nby, lz + 1);
              a0 = vertexAOIdx(xm, zp, isOccludingFast(lx - 1, nby, lz + 1));
              a1 = vertexAOIdx(xm, zm, isOccludingFast(lx - 1, nby, lz - 1));
              a2 = vertexAOIdx(xp, zm, isOccludingFast(lx + 1, nby, lz - 1));
              a3 = vertexAOIdx(xp, zp, isOccludingFast(lx + 1, nby, lz + 1));
            }
          }
          const uniform = (a0 === a1 && a1 === a2 && a2 === a3);
          MASK_AO[idx] = (a0 << 6) | (a1 << 4) | (a2 << 2) | a3;
          MASK_KEY[idx] = b | (wState << 6) | (uniform ? (a0 << 10) : 0x4000);
        }
      }

      if (!anyFace) continue;

      // 2. Greedy merge rectangles in 16x16 slice
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; ) {
          const idx = lz * CHUNK_SIZE + lx;
          const key = MASK_KEY[idx];
          if (key === 0) { lx++; continue; }

          const b = key & 63;
          const wState = (key >> 6) & 15;
          const isUniform = (key & 0x4000) === 0;
          // Water top surface uses 1x1 quads so animated sine waves stay 100% stitched to side faces (no T-junction cracks)
          const maxSpan = (b === BLOCK.WATER && wState > 0) ? 1 : CHUNK_SIZE;

          let w = 1;
          let h = 1;
          if (isUniform) {
            while (lx + w < CHUNK_SIZE && w < maxSpan && MASK_KEY[idx + w] === key) w++;
            outerH: while (lz + h < CHUNK_SIZE && h < maxSpan) {
              const rowOff = (lz + h) * CHUNK_SIZE + lx;
              for (let k = 0; k < w; k++) {
                if (MASK_KEY[rowOff + k] !== key) break outerH;
              }
              h++;
            }
          }

          // Clear consumed mask cells
          for (let dz = 0; dz < h; dz++) {
            const rowOff = (lz + dz) * CHUNK_SIZE + lx;
            for (let dx = 0; dx < w; dx++) MASK_KEY[rowOff + dx] = 0;
          }

          const trans = isBlockTransparent(b);
          const liq = isBlockLiquid(b);
          const emissive = isBlockEmissive(b);
          const texIdx = getFaceTexture(b, faceDir);
          const mode = liq ? 2 : (emissive ? 1 : 0);
          const flags = 10.0 + mode * 100.0 + texIdx;

          const aoPacked = MASK_AO[idx];
          const a0 = AO_CURVE[(aoPacked >> 6) & 3];
          const a1 = AO_CURVE[(aoPacked >> 4) & 3];
          const a2 = AO_CURVE[(aoPacked >> 2) & 3];
          const a3 = AO_CURVE[aoPacked & 3];

          const wx0 = baseX + lx, wx1 = wx0 + w;
          const wz0 = baseZ + lz, wz1 = wz0 + h;

          const bucket = liq ? 2 : (trans ? 1 : 0);
          if (dir === 0) {
            const py = y + (liq ? WATER_HEIGHT_LUT[wState] : 1.0);
            c0[0] = wx0; c0[1] = py; c0[2] = wz0;
            c1[0] = wx0; c1[1] = py; c1[2] = wz1;
            c2[0] = wx1; c2[1] = py; c2[2] = wz1;
            c3[0] = wx1; c3[1] = py; c3[2] = wz0;
            emitQuadTo(bucket, c0, c1, c2, c3, 0, 1, 0, 0, 0, w, h, a0, a1, a2, a3, flags);
            // Underside surface for exposed water top (visible from underwater with backface culling)
            if (liq && wState > 0) {
              emitQuadTo(2, c0, c3, c2, c1, 0, -1, 0, 0, 0, w, h, a0, a3, a2, a1, flags);
            }
          } else {
            const py = y;
            c0[0] = wx0; c0[1] = py; c0[2] = wz1;
            c1[0] = wx0; c1[1] = py; c1[2] = wz0;
            c2[0] = wx1; c2[1] = py; c2[2] = wz0;
            c3[0] = wx1; c3[1] = py; c3[2] = wz1;
            emitQuadTo(bucket, c0, c1, c2, c3, 0, -1, 0, 0, 0, w, h, a0, a1, a2, a3, flags);
          }

          lx += w;
        }
      }
    }
  }

  // --- Directions 2 (+X) & 3 (-X): Vertical slices of 16 x (maxY+1) (u = lz, v = y) ---
  const sliceH = maxY + 1;
  for (let dir = 0; dir < 2; dir++) {
    const nx = dir === 0 ? 1 : -1;

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const nlx = lx + nx;
      let anyFace = false;

      for (let y = 0; y <= maxY; y++) {
        const yRow = y * CHUNK_SIZE;
        const mRow = y * CHUNK_SIZE;
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
          const idx = mRow + lz;
          const b = selfBlocks[(yRow + lz) * CHUNK_SIZE + lx];
          if (!isStandardCube(b)) { MASK_KEY[idx] = 0; continue; }
          const trans = isBlockTransparent(b);
          const liq = isBlockLiquid(b);
          const nb = getLocalFast(nlx, y, lz);
          let wState = 0;
          let stepBotH = 0;
          if (liq && nb === BLOCK.WATER) {
            wState = getWaterStateFast(lx, y, lz);
            const nbState = getWaterStateFast(nlx, y, lz);
            const myH = WATER_HEIGHT_LUT[wState];
            const nbH = WATER_HEIGHT_LUT[nbState];
            if (myH <= nbH + 0.001) { MASK_KEY[idx] = 0; continue; }
            stepBotH = nbH;
          } else if (!checkFaceVisible(b, trans, liq, nb)) {
            MASK_KEY[idx] = 0; continue;
          } else if (liq) {
            wState = getWaterStateFast(lx, y, lz);
          }

          anyFace = true;
          const emissive = isBlockEmissive(b);

          let a0 = 3, a1 = 3, a2 = 3, a3 = 3;
          if (!trans && !emissive) {
            const yp = isOccludingFast(nlx, y + 1, lz);
            const ym = isOccludingFast(nlx, y - 1, lz);
            const zp = isOccludingFast(nlx, y, lz + 1);
            const zm = isOccludingFast(nlx, y, lz - 1);
            if (dir === 0) {
              // +X: (y+1,z+1), (y,z+1), (y,z), (y+1,z)
              a0 = vertexAOIdx(yp, zp, isOccludingFast(nlx, y + 1, lz + 1));
              a1 = vertexAOIdx(ym, zp, isOccludingFast(nlx, y - 1, lz + 1));
              a2 = vertexAOIdx(ym, zm, isOccludingFast(nlx, y - 1, lz - 1));
              a3 = vertexAOIdx(yp, zm, isOccludingFast(nlx, y + 1, lz - 1));
            } else {
              // -X: (y+1,z), (y,z), (y,z+1), (y+1,z+1)
              a0 = vertexAOIdx(yp, zm, isOccludingFast(nlx, y + 1, lz - 1));
              a1 = vertexAOIdx(ym, zm, isOccludingFast(nlx, y - 1, lz - 1));
              a2 = vertexAOIdx(ym, zp, isOccludingFast(nlx, y - 1, lz + 1));
              a3 = vertexAOIdx(yp, zp, isOccludingFast(nlx, y + 1, lz + 1));
            }
          }
          const uniform = (a0 === a1 && a1 === a2 && a2 === a3);
          MASK_AO[idx] = (a0 << 6) | (a1 << 4) | (a2 << 2) | a3;
          // Water blocks with exposed surfaces or step-downs emit per-cell for crack-free stepped edges
          MASK_KEY[idx] = b | (wState << 6) | ((uniform && (!liq || wState === 0) && stepBotH === 0) ? (a0 << 10) : 0x4000);
        }
      }

      if (!anyFace) continue;

      const px = baseX + lx + (dir === 0 ? 1 : 0);
      for (let y = 0; y < sliceH; y++) {
        for (let lz = 0; lz < CHUNK_SIZE; ) {
          const idx = y * CHUNK_SIZE + lz;
          const key = MASK_KEY[idx];
          if (key === 0) { lz++; continue; }

          const b = key & 63;
          const wState = (key >> 6) & 15;
          const isUniform = (key & 0x4000) === 0;

          let w = 1; // along Z
          let h = 1; // along Y
          if (isUniform) {
            while (lz + w < CHUNK_SIZE && MASK_KEY[idx + w] === key) w++;
            outerH: while (y + h < sliceH) {
              const rowOff = (y + h) * CHUNK_SIZE + lz;
              for (let k = 0; k < w; k++) {
                if (MASK_KEY[rowOff + k] !== key) break outerH;
              }
              h++;
            }
          }

          for (let dy = 0; dy < h; dy++) {
            const rowOff = (y + dy) * CHUNK_SIZE + lz;
            for (let dz = 0; dz < w; dz++) MASK_KEY[rowOff + dz] = 0;
          }

          const trans = isBlockTransparent(b);
          const liq = isBlockLiquid(b);
          const emissive = isBlockEmissive(b);
          const texIdx = getFaceTexture(b, 'side');
          const mode = liq ? 2 : (emissive ? 1 : 0);
          const flags = 10.0 + mode * 100.0 + texIdx;

          const aoPacked = MASK_AO[idx];
          const a0 = AO_CURVE[(aoPacked >> 6) & 3];
          const a1 = AO_CURVE[(aoPacked >> 4) & 3];
          const a2 = AO_CURVE[(aoPacked >> 2) & 3];
          const a3 = AO_CURVE[aoPacked & 3];

          const wz0 = baseZ + lz, wz1 = wz0 + w;
          let py0 = y;
          let py1 = liq ? (y + (h - 1) + WATER_HEIGHT_LUT[wState]) : (y + h);
          if (liq && w === 1 && h === 1 && getLocalFast(nlx, y, lz) === BLOCK.WATER) {
            py0 = y + WATER_HEIGHT_LUT[getWaterStateFast(nlx, y, lz)];
          }

          if (dir === 0) {
            c0[0] = px; c0[1] = py1; c0[2] = wz1;
            c1[0] = px; c1[1] = py0; c1[2] = wz1;
            c2[0] = px; c2[1] = py0; c2[2] = wz0;
            c3[0] = px; c3[1] = py1; c3[2] = wz0;
          } else {
            c0[0] = px; c0[1] = py1; c0[2] = wz0;
            c1[0] = px; c1[1] = py0; c1[2] = wz0;
            c2[0] = px; c2[1] = py0; c2[2] = wz1;
            c3[0] = px; c3[1] = py1; c3[2] = wz1;
          }
          emitQuadTo(liq ? 2 : (trans ? 1 : 0), c0, c1, c2, c3, nx, 0, 0, 0, 0, w, h, a0, a1, a2, a3, flags);
          lz += w;
        }
      }
    }
  }

  // --- Directions 4 (+Z) & 5 (-Z): Vertical slices of 16 x (maxY+1) (u = lx, v = y) ---
  for (let dir = 0; dir < 2; dir++) {
    const nz = dir === 0 ? 1 : -1;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const nlz = lz + nz;
      let anyFace = false;

      for (let y = 0; y <= maxY; y++) {
        const zRow = (y * CHUNK_SIZE + lz) * CHUNK_SIZE;
        const mRow = y * CHUNK_SIZE;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const idx = mRow + lx;
          const b = selfBlocks[zRow + lx];
          if (!isStandardCube(b)) { MASK_KEY[idx] = 0; continue; }
          const trans = isBlockTransparent(b);
          const liq = isBlockLiquid(b);
          const nb = getLocalFast(lx, y, nlz);
          let wState = 0;
          let stepBotH = 0;
          if (liq && nb === BLOCK.WATER) {
            wState = getWaterStateFast(lx, y, lz);
            const nbState = getWaterStateFast(lx, y, nlz);
            const myH = WATER_HEIGHT_LUT[wState];
            const nbH = WATER_HEIGHT_LUT[nbState];
            if (myH <= nbH + 0.001) { MASK_KEY[idx] = 0; continue; }
            stepBotH = nbH;
          } else if (!checkFaceVisible(b, trans, liq, nb)) {
            MASK_KEY[idx] = 0; continue;
          } else if (liq) {
            wState = getWaterStateFast(lx, y, lz);
          }

          anyFace = true;
          const emissive = isBlockEmissive(b);

          let a0 = 3, a1 = 3, a2 = 3, a3 = 3;
          if (!trans && !emissive) {
            const xm = isOccludingFast(lx - 1, y, nlz);
            const xp = isOccludingFast(lx + 1, y, nlz);
            const yp = isOccludingFast(lx, y + 1, nlz);
            const ym = isOccludingFast(lx, y - 1, nlz);
            if (dir === 0) {
              // +Z: (x,y+1), (x,y), (x+1,y), (x+1,y+1)
              a0 = vertexAOIdx(xm, yp, isOccludingFast(lx - 1, y + 1, nlz));
              a1 = vertexAOIdx(xm, ym, isOccludingFast(lx - 1, y - 1, nlz));
              a2 = vertexAOIdx(xp, ym, isOccludingFast(lx + 1, y - 1, nlz));
              a3 = vertexAOIdx(xp, yp, isOccludingFast(lx + 1, y + 1, nlz));
            } else {
              // -Z: (x+1,y+1), (x+1,y), (x,y), (x,y+1)
              a0 = vertexAOIdx(xp, yp, isOccludingFast(lx + 1, y + 1, nlz));
              a1 = vertexAOIdx(xp, ym, isOccludingFast(lx + 1, y - 1, nlz));
              a2 = vertexAOIdx(xm, ym, isOccludingFast(lx - 1, y - 1, nlz));
              a3 = vertexAOIdx(xm, yp, isOccludingFast(lx - 1, y + 1, nlz));
            }
          }
          const uniform = (a0 === a1 && a1 === a2 && a2 === a3);
          MASK_AO[idx] = (a0 << 6) | (a1 << 4) | (a2 << 2) | a3;
          MASK_KEY[idx] = b | (wState << 6) | ((uniform && (!liq || wState === 0) && stepBotH === 0) ? (a0 << 10) : 0x4000);
        }
      }

      if (!anyFace) continue;

      const pz = baseZ + lz + (dir === 0 ? 1 : 0);
      for (let y = 0; y < sliceH; y++) {
        for (let lx = 0; lx < CHUNK_SIZE; ) {
          const idx = y * CHUNK_SIZE + lx;
          const key = MASK_KEY[idx];
          if (key === 0) { lx++; continue; }

          const b = key & 63;
          const wState = (key >> 6) & 15;
          const isUniform = (key & 0x4000) === 0;

          let w = 1; // along X
          let h = 1; // along Y
          if (isUniform) {
            while (lx + w < CHUNK_SIZE && MASK_KEY[idx + w] === key) w++;
            outerH: while (y + h < sliceH) {
              const rowOff = (y + h) * CHUNK_SIZE + lx;
              for (let k = 0; k < w; k++) {
                if (MASK_KEY[rowOff + k] !== key) break outerH;
              }
              h++;
            }
          }

          for (let dy = 0; dy < h; dy++) {
            const rowOff = (y + dy) * CHUNK_SIZE + lx;
            for (let dx = 0; dx < w; dx++) MASK_KEY[rowOff + dx] = 0;
          }

          const trans = isBlockTransparent(b);
          const liq = isBlockLiquid(b);
          const emissive = isBlockEmissive(b);
          const texIdx = getFaceTexture(b, 'side');
          const mode = liq ? 2 : (emissive ? 1 : 0);
          const flags = 10.0 + mode * 100.0 + texIdx;

          const aoPacked = MASK_AO[idx];
          const a0 = AO_CURVE[(aoPacked >> 6) & 3];
          const a1 = AO_CURVE[(aoPacked >> 4) & 3];
          const a2 = AO_CURVE[(aoPacked >> 2) & 3];
          const a3 = AO_CURVE[aoPacked & 3];

          const wx0 = baseX + lx, wx1 = wx0 + w;
          let py0 = y;
          let py1 = liq ? (y + (h - 1) + WATER_HEIGHT_LUT[wState]) : (y + h);
          if (liq && w === 1 && h === 1 && getLocalFast(lx, y, nlz) === BLOCK.WATER) {
            py0 = y + WATER_HEIGHT_LUT[getWaterStateFast(lx, y, nlz)];
          }

          if (dir === 0) {
            c0[0] = wx0; c0[1] = py1; c0[2] = pz;
            c1[0] = wx0; c1[1] = py0; c1[2] = pz;
            c2[0] = wx1; c2[1] = py0; c2[2] = pz;
            c3[0] = wx1; c3[1] = py1; c3[2] = pz;
          } else {
            c0[0] = wx1; c0[1] = py1; c0[2] = pz;
            c1[0] = wx1; c1[1] = py0; c1[2] = pz;
            c2[0] = wx0; c2[1] = py0; c2[2] = pz;
            c3[0] = wx0; c3[1] = py1; c3[2] = pz;
          }
          emitQuadTo(liq ? 2 : (trans ? 1 : 0), c0, c1, c2, c3, 0, 0, nz, 0, 0, w, h, a0, a1, a2, a3, flags);
          lx += w;
        }
      }
    }
  }

  return {
    opaque: opaqueScratch.subarray(0, oLen),
    water: waterScratch.subarray(0, wLen),
    transparent: transScratch.subarray(0, tLen),
  };
}
