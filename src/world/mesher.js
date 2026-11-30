// Chunk mesher with face culling, Minecraft-style per-vertex Ambient Occlusion (AO),
// quad diagonal flipping, and separate opaque/transparent geometry buffers.
import {
  BLOCK,
  isBlockTransparent,
  isBlockLiquid,
  isBlockEmissive,
  isBlockCross,
  getFaceTexture,
} from './blocks.js';
import { CHUNK_SIZE, CHUNK_HEIGHT } from './world.js';
import { ATLAS_TILES } from '../renderer/atlas.js';

// Vertex layout: [px, py, pz, nx, ny, nz, u, v, ao, flags] -> 10 floats (40 bytes)
export const FLOATS_PER_VERTEX = 10;

const AO_CURVE = [0.46, 0.66, 0.83, 1.0];
const UV_EPS = 0.0006;

// 6 faces with CCW vertex order looking from outside along -normal
const FACES = [
  {
    dir: 'top',
    normal: [0, 1, 0],
    corners: [
      { pos: [0, 1, 0], uv: [0, 0], aoU: [-1, 0, 0], aoV: [0, 0, -1] },
      { pos: [0, 1, 1], uv: [0, 1], aoU: [-1, 0, 0], aoV: [0, 0, 1] },
      { pos: [1, 1, 1], uv: [1, 1], aoU: [1, 0, 0], aoV: [0, 0, 1] },
      { pos: [1, 1, 0], uv: [1, 0], aoU: [1, 0, 0], aoV: [0, 0, -1] },
    ],
  },
  {
    dir: 'bottom',
    normal: [0, -1, 0],
    corners: [
      { pos: [0, 0, 1], uv: [0, 0], aoU: [-1, 0, 0], aoV: [0, 0, 1] },
      { pos: [0, 0, 0], uv: [0, 1], aoU: [-1, 0, 0], aoV: [0, 0, -1] },
      { pos: [1, 0, 0], uv: [1, 1], aoU: [1, 0, 0], aoV: [0, 0, -1] },
      { pos: [1, 0, 1], uv: [1, 0], aoU: [1, 0, 0], aoV: [0, 0, 1] },
    ],
  },
  {
    dir: 'side',
    normal: [1, 0, 0],
    corners: [
      { pos: [1, 1, 1], uv: [0, 0], aoU: [0, 1, 0], aoV: [0, 0, 1] },
      { pos: [1, 0, 1], uv: [0, 1], aoU: [0, -1, 0], aoV: [0, 0, 1] },
      { pos: [1, 0, 0], uv: [1, 1], aoU: [0, -1, 0], aoV: [0, 0, -1] },
      { pos: [1, 1, 0], uv: [1, 0], aoU: [0, 1, 0], aoV: [0, 0, -1] },
    ],
  },
  {
    dir: 'side',
    normal: [-1, 0, 0],
    corners: [
      { pos: [0, 1, 0], uv: [0, 0], aoU: [0, 1, 0], aoV: [0, 0, -1] },
      { pos: [0, 0, 0], uv: [0, 1], aoU: [0, -1, 0], aoV: [0, 0, -1] },
      { pos: [0, 0, 1], uv: [1, 1], aoU: [0, -1, 0], aoV: [0, 0, 1] },
      { pos: [0, 1, 1], uv: [1, 0], aoU: [0, 1, 0], aoV: [0, 0, 1] },
    ],
  },
  {
    dir: 'side',
    normal: [0, 0, 1],
    corners: [
      { pos: [0, 1, 1], uv: [0, 0], aoU: [-1, 0, 0], aoV: [0, 1, 0] },
      { pos: [0, 0, 1], uv: [0, 1], aoU: [-1, 0, 0], aoV: [0, -1, 0] },
      { pos: [1, 0, 1], uv: [1, 1], aoU: [1, 0, 0], aoV: [0, -1, 0] },
      { pos: [1, 1, 1], uv: [1, 0], aoU: [1, 0, 0], aoV: [0, 1, 0] },
    ],
  },
  {
    dir: 'side',
    normal: [0, 0, -1],
    corners: [
      { pos: [1, 1, 0], uv: [0, 0], aoU: [1, 0, 0], aoV: [0, 1, 0] },
      { pos: [1, 0, 0], uv: [0, 1], aoU: [1, 0, 0], aoV: [0, -1, 0] },
      { pos: [0, 0, 0], uv: [1, 1], aoU: [-1, 0, 0], aoV: [0, -1, 0] },
      { pos: [0, 1, 0], uv: [1, 0], aoU: [-1, 0, 0], aoV: [0, 1, 0] },
    ],
  },
];

function vertexAO(side1, side2, corner) {
  if (side1 && side2) return AO_CURVE[0];
  return AO_CURVE[3 - (side1 + side2 + corner)];
}

export function buildChunkMesh(world, chunk) {
  const opaqueVerts = [];
  const transVerts = [];
  const baseX = chunk.cx * CHUNK_SIZE;
  const baseZ = chunk.cz * CHUNK_SIZE;
  const tileStep = 1 / ATLAS_TILES;
  const selfBlocks = chunk.blocks;

  // Pre-fetch 3x3 neighbor chunk block arrays ONCE (zero Map lookups / string allocations in inner loop!)
  const nb = new Array(9);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ch = (dx === 0 && dz === 0) ? chunk : world.getChunk(chunk.cx + dx, chunk.cz + dz);
      nb[(dz + 1) * 3 + (dx + 1)] = ch ? ch.blocks : null;
    }
  }

  const getLocalFast = (lx, y, lz) => {
    if (y < 0 || y >= CHUNK_HEIGHT) return BLOCK.AIR;
    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      return selfBlocks[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx];
    }
    const ox = lx < 0 ? 0 : (lx >= CHUNK_SIZE ? 2 : 1);
    const oz = lz < 0 ? 0 : (lz >= CHUNK_SIZE ? 2 : 1);
    const arr = nb[oz * 3 + ox];
    if (!arr) return BLOCK.AIR;
    const nlx = lx & 15;
    const nlz = lz & 15;
    return arr[(y * CHUNK_SIZE + nlz) * CHUNK_SIZE + nlx];
  };

  const isOccludingFast = (lx, y, lz) => {
    const b = getLocalFast(lx, y, lz);
    return b !== BLOCK.AIR && !isBlockTransparent(b);
  };

  const maxY = Math.min(CHUNK_HEIGHT - 1, chunk.maxY);

  for (let y = 0; y <= maxY; y++) {
    const yRow = y * CHUNK_SIZE;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = baseZ + lz;
      const zRow = (yRow + lz) * CHUNK_SIZE;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const blockId = selfBlocks[zRow + lx];
        if (blockId === BLOCK.AIR) continue;

        const wx = baseX + lx;
        const emissive = isBlockEmissive(blockId);

        // Cross-billboard blocks (flowers, tall grass, torches): emit two double-sided diagonal quads
        if (isBlockCross(blockId)) {
          const texIdx = getFaceTexture(blockId, 'side');
          const tx = (texIdx % ATLAS_TILES) * tileStep;
          const ty = Math.floor(texIdx / ATLAS_TILES) * tileStep;
          const u0 = tx + UV_EPS;
          const v0 = ty + UV_EPS;
          const u1 = tx + tileStep - UV_EPS;
          const v1 = ty + tileStep - UV_EPS;
          const p0 = 0.14;
          const p1 = 0.86;

          const quads = [
            [[p0, 1, p0, u0, v0], [p0, 0, p0, u0, v1], [p1, 0, p1, u1, v1], [p1, 1, p1, u1, v0]],
            [[p1, 1, p1, u0, v0], [p1, 0, p1, u0, v1], [p0, 0, p0, u1, v1], [p0, 1, p0, u1, v0]],
            [[p0, 1, p1, u0, v0], [p0, 0, p1, u0, v1], [p1, 0, p0, u1, v1], [p1, 1, p0, u1, v0]],
            [[p1, 1, p0, u0, v0], [p1, 0, p0, u0, v1], [p0, 0, p1, u1, v1], [p0, 1, p1, u1, v0]],
          ];
          const idxOrder = [0, 1, 2, 0, 2, 3];
          for (const q of quads) {
            for (let i = 0; i < 6; i++) {
              const v = q[idxOrder[i]];
              const vFlag = (!emissive && v[1] === 1) ? 3.0 : (emissive ? 1.0 : 0.0);
              opaqueVerts.push(wx + v[0], y + v[1], wz + v[2], 0, 1, 0, v[3], v[4], 0.94, vFlag);
            }
          }
          continue;
        }

        const transparent = isBlockTransparent(blockId);
        const liquid = isBlockLiquid(blockId);
        const flags = liquid ? 2.0 : (emissive ? 1.0 : 0.0);
        const target = transparent ? transVerts : opaqueVerts;

        // Slightly lower water surface when air is above
        const waterDrop = liquid && getLocalFast(lx, y + 1, lz) === BLOCK.AIR ? 0.12 : 0.0;

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const [nx, ny, nz] = face.normal;
          const nlx = lx + nx;
          const nby = y + ny;
          const nlz = lz + nz;
          const neighbor = getLocalFast(nlx, nby, nlz);

          if (!transparent) {
            if (!isBlockTransparent(neighbor)) continue;
          } else {
            if (neighbor === blockId) continue;
            if (liquid && !isBlockTransparent(neighbor)) continue;
          }

          const texIdx = getFaceTexture(blockId, face.dir);
          const tx = (texIdx % ATLAS_TILES) * tileStep;
          const ty = Math.floor(texIdx / ATLAS_TILES) * tileStep;
          const u0 = tx + UV_EPS;
          const v0 = ty + UV_EPS;
          const u1 = tx + tileStep - UV_EPS;
          const v1 = ty + tileStep - UV_EPS;

          const aos = [1, 1, 1, 1];
          const verts = [];

          for (let c = 0; c < 4; c++) {
            const corner = face.corners[c];
            let ao = 1.0;
            if (!transparent && !emissive) {
              const s1 = isOccludingFast(nlx + corner.aoU[0], nby + corner.aoU[1], nlz + corner.aoU[2]) ? 1 : 0;
              const s2 = isOccludingFast(nlx + corner.aoV[0], nby + corner.aoV[1], nlz + corner.aoV[2]) ? 1 : 0;
              const cr = isOccludingFast(nlx + corner.aoU[0] + corner.aoV[0], nby + corner.aoU[1] + corner.aoV[1], nlz + corner.aoU[2] + corner.aoV[2]) ? 1 : 0;
              ao = vertexAO(s1, s2, cr);
            }
            aos[c] = ao;

            const pyOffset = (corner.pos[1] === 1 && waterDrop > 0) ? (1 - waterDrop) : corner.pos[1];
            const px = wx + corner.pos[0];
            const py = y + pyOffset;
            const pz = wz + corner.pos[2];
            const u = corner.uv[0] === 0 ? u0 : u1;
            const v = corner.uv[1] === 0 ? v0 : v1;
            verts.push([px, py, pz, nx, ny, nz, u, v, ao, flags]);
          }

          const indices = (aos[0] + aos[2] < aos[1] + aos[3])
            ? [1, 2, 3, 1, 3, 0]
            : [0, 1, 2, 0, 2, 3];

          for (let i = 0; i < 6; i++) {
            const v = verts[indices[i]];
            target.push(v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9]);
          }
        }
      }
    }
  }

  return {
    opaque: new Float32Array(opaqueVerts),
    transparent: new Float32Array(transVerts),
  };
}
