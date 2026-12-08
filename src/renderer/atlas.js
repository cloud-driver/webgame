// Procedural 16x16 pixel-art texture atlas generator (16x16 tiles = 256x256 texture)
import { BLOCK, TEX, BLOCK_DEFS } from '../world/blocks.js';

export const ATLAS_TILES = 16;
export const TILE_SIZE = 16;
export const ATLAS_SIZE = ATLAS_TILES * TILE_SIZE;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp(v, lo = 0, hi = 255) {
  return v < lo ? lo : v > hi ? hi : v | 0;
}

function fillTile(ctx, tileIdx, pixelFn) {
  const tx = (tileIdx % ATLAS_TILES) * TILE_SIZE;
  const ty = Math.floor(tileIdx / ATLAS_TILES) * TILE_SIZE;
  const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
  const data = img.data;
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const [r, g, b, a = 255] = pixelFn(x, y);
      const i = (y * TILE_SIZE + x) * 4;
      data[i] = clamp(r);
      data[i + 1] = clamp(g);
      data[i + 2] = clamp(b);
      data[i + 3] = clamp(a);
    }
  }
  ctx.putImageData(img, tx, ty);
}

export function createTextureAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

  // 0: Grass Top
  {
    const rng = makeRng(101);
    fillTile(ctx, TEX.GRASS_TOP, () => {
      const n = (rng() - 0.5) * 28;
      const blade = rng() < 0.15 ? 14 : 0;
      return [94 + n * 0.6 + blade * 0.4, 158 + n + blade, 62 + n * 0.5];
    });
  }

  // 2: Dirt
  {
    const rng = makeRng(102);
    fillTile(ctx, TEX.DIRT, () => {
      const n = (rng() - 0.5) * 26;
      const pebble = rng() < 0.08 ? -24 : (rng() < 0.06 ? 18 : 0);
      return [134 + n + pebble, 96 + n * 0.8 + pebble, 67 + n * 0.6 + pebble];
    });
  }

  // 1: Grass Side
  {
    const rng = makeRng(103);
    const overhang = [];
    for (let x = 0; x < 16; x++) {
      overhang[x] = 3 + Math.floor(rng() * 3);
    }
    fillTile(ctx, TEX.GRASS_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 24;
      if (y < overhang[x]) {
        const edge = y === overhang[x] - 1 ? -14 : 0;
        return [92 + n * 0.6 + edge, 154 + n + edge, 60 + n * 0.5 + edge];
      }
      const pebble = rng() < 0.07 ? -20 : 0;
      return [134 + n + pebble, 96 + n * 0.8 + pebble, 67 + n * 0.6 + pebble];
    });
  }

  // 3: Stone
  {
    const rng = makeRng(104);
    fillTile(ctx, TEX.STONE, (x, y) => {
      const band = ((y % 4 === 0) && rng() < 0.4) ? -14 : 0;
      const n = (rng() - 0.5) * 24 + band;
      return [128 + n, 128 + n, 130 + n];
    });
  }

  // 4: Cobblestone
  {
    const rng = makeRng(105);
    fillTile(ctx, TEX.COBBLESTONE, (x, y) => {
      const n = (rng() - 0.5) * 22;
      const row = Math.floor(y / 4);
      const ox = (x + (row % 2) * 4) % 8;
      const oy = y % 4;
      const isMortar = oy === 0 || ox === 0 || (oy === 3 && ox === 7);
      const v = isMortar ? 80 + n * 0.5 : 132 + n + ((row * 7 + Math.floor((x + (row % 2) * 4) / 8) * 13) % 19 - 9);
      return [v, v, v + 2];
    });
  }

  // 5: Oak Planks
  {
    const rng = makeRng(106);
    fillTile(ctx, TEX.OAK_PLANKS, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const plankRow = Math.floor(y / 4);
      const seamY = y % 4 === 0;
      const jointX = (x === ((plankRow * 5 + 3) % 16));
      if (seamY || jointX) return [114 + n * 0.5, 84 + n * 0.4, 48 + n * 0.3];
      const grain = Math.sin((x + plankRow * 3) * 0.7) * 6;
      return [168 + n + grain, 134 + n * 0.8 + grain * 0.7, 82 + n * 0.6 + grain * 0.5];
    });
  }

  // 6: Oak Log Side
  {
    const rng = makeRng(107);
    fillTile(ctx, TEX.OAK_LOG_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 16;
      const ridge = (x % 3 === 0) ? -16 : (x % 3 === 1 ? 8 : 0);
      const crack = ((x * 7 + y) % 13 === 0) ? -18 : 0;
      return [102 + n + ridge + crack, 78 + n * 0.8 + ridge * 0.7 + crack, 48 + n * 0.6 + ridge * 0.5];
    });
  }

  // 7: Oak Log Top
  {
    const rng = makeRng(108);
    fillTile(ctx, TEX.OAK_LOG_TOP, (x, y) => {
      const dx = x - 7.5, dy = y - 7.5;
      const dist = Math.hypot(dx, dy);
      const n = (rng() - 0.5) * 12;
      if (dist > 6.6) return [94 + n, 72 + n * 0.8, 44 + n * 0.6];
      const ring = Math.floor(dist * 1.4) % 2 === 0 ? 12 : -10;
      return [174 + n + ring, 144 + n * 0.8 + ring * 0.8, 96 + n * 0.6 + ring * 0.6];
    });
  }

  // 8: Oak Leaves
  {
    const rng = makeRng(109);
    fillTile(ctx, TEX.OAK_LEAVES, (x, y) => {
      const r = rng();
      if (r < 0.22) return [36, 86, 30];
      if (r < 0.55) return [58 + (r * 30), 124 + (r * 25), 42 + (r * 15)];
      return [78 + (r * 25), 148 + (r * 24), 52 + (r * 18)];
    });
  }

  // 9: Sand
  {
    const rng = makeRng(110);
    fillTile(ctx, TEX.SAND, () => {
      const n = (rng() - 0.5) * 18;
      const speck = rng() < 0.1 ? -14 : 0;
      return [222 + n + speck, 208 + n + speck, 152 + n + speck];
    });
  }

  // 10: Water (semi-transparent)
  {
    const rng = makeRng(111);
    fillTile(ctx, TEX.WATER, (x, y) => {
      const wave = Math.sin((x + y * 0.7) * 0.8) * 12;
      const n = (rng() - 0.5) * 12;
      return [38 + n + wave * 0.4, 118 + n + wave, 212 + n + wave * 0.5, 190];
    });
  }

  // 11: Bricks
  {
    const rng = makeRng(112);
    fillTile(ctx, TEX.BRICKS, (x, y) => {
      const row = Math.floor(y / 4);
      const oy = y % 4;
      const ox = (x + (row % 2) * 4) % 8;
      if (oy === 0 || ox === 0) {
        const m = (rng() - 0.5) * 10;
        return [192 + m, 188 + m, 180 + m];
      }
      const n = (rng() - 0.5) * 20;
      const tint = ((row * 3 + Math.floor((x + (row % 2) * 4) / 8)) % 3 - 1) * 10;
      return [158 + n + tint, 72 + n * 0.6 + tint * 0.5, 58 + n * 0.5];
    });
  }

  // 12: Glass (transparent center + crisp border & glint)
  {
    fillTile(ctx, TEX.GLASS, (x, y) => {
      const border = x === 0 || x === 15 || y === 0 || y === 15;
      if (border) return [204, 232, 240, 230];
      const inner = x === 1 || x === 14 || y === 1 || y === 14;
      if (inner) return [170, 214, 228, 120];
      // Specular diagonal glints
      if ((x === 3 && y === 4) || (x === 4 && y === 3) || (x === 5 && y === 2) ||
          (x === 11 && y === 12) || (x === 12 && y === 11)) {
        return [245, 252, 255, 210];
      }
      return [190, 232, 245, 48];
    });
  }

  // 13: Glowstone
  {
    const rng = makeRng(114);
    fillTile(ctx, TEX.GLOWSTONE, (x, y) => {
      const n = (rng() - 0.5) * 25;
      const cell = ((x * 5 + y * 3) % 7 === 0);
      if (cell) return [178 + n * 0.5, 128 + n * 0.5, 58];
      const bright = rng() < 0.25 ? 24 : 0;
      return [244 + bright, 214 + n * 0.6 + bright, 124 + n + bright];
    });
  }

  // 14: Snow
  {
    const rng = makeRng(115);
    fillTile(ctx, TEX.SNOW, () => {
      const n = (rng() - 0.5) * 12;
      return [238 + n, 244 + n, 250 + n * 0.5];
    });
  }

  // 15: Bedrock
  {
    const rng = makeRng(116);
    fillTile(ctx, TEX.BEDROCK, () => {
      const v = rng() < 0.35 ? 36 : (rng() < 0.7 ? 62 : 94);
      const n = (rng() - 0.5) * 16;
      return [v + n, v + n, v + n + 4];
    });
  }

  // 16: Birch Log Side
  {
    const rng = makeRng(117);
    fillTile(ctx, TEX.BIRCH_LOG_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const mark = (y % 4 === 1 && ((x + y * 3) % 9 < 3)) || (y % 5 === 3 && ((x + y * 5) % 11 < 2));
      if (mark) return [52 + n, 50 + n, 48 + n];
      return [226 + n, 222 + n, 214 + n];
    });
  }

  // 17: Birch Log Top
  {
    const rng = makeRng(118);
    fillTile(ctx, TEX.BIRCH_LOG_TOP, (x, y) => {
      const dist = Math.hypot(x - 7.5, y - 7.5);
      const n = (rng() - 0.5) * 10;
      if (dist > 6.6) return [218 + n, 214 + n, 206 + n];
      const ring = Math.floor(dist * 1.4) % 2 === 0 ? 10 : -8;
      return [200 + n + ring, 182 + n + ring, 134 + n + ring];
    });
  }

  // 18: Gold Block
  {
    const rng = makeRng(119);
    fillTile(ctx, TEX.GOLD_BLOCK, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const border = x === 0 || x === 15 || y === 0 || y === 15;
      if (border) return [204 + n, 152 + n, 28];
      const shine = (x + y < 8 || (x === y)) ? 22 : 0;
      return [246 + n, 208 + n + shine, 56 + shine * 1.5];
    });
  }

  // 19: Diamond Ore
  {
    const rng = makeRng(120);
    fillTile(ctx, TEX.DIAMOND_ORE, (x, y) => {
      const n = (rng() - 0.5) * 22;
      const isGem =
        (x >= 3 && x <= 5 && y >= 4 && y <= 5) ||
        (x >= 10 && x <= 12 && y >= 2 && y <= 4) ||
        (x >= 7 && x <= 9 && y >= 10 && y <= 12) ||
        (x >= 2 && x <= 3 && y >= 11 && y <= 12);
      if (isGem && rng() > 0.2) return [72 + n, 232 + n * 0.5, 224 + n * 0.5];
      return [126 + n, 126 + n, 128 + n];
    });
  }

  // 20: Coal Ore
  {
    const rng = makeRng(121);
    fillTile(ctx, TEX.COAL_ORE, (x, y) => {
      const n = (rng() - 0.5) * 22;
      const isCoal =
        (x >= 3 && x <= 6 && y >= 3 && y <= 5) ||
        (x >= 9 && x <= 12 && y >= 7 && y <= 9) ||
        (x >= 4 && x <= 6 && y >= 11 && y <= 13);
      if (isCoal && rng() > 0.25) return [42 + n * 0.5, 42 + n * 0.5, 46 + n * 0.5];
      return [126 + n, 126 + n, 128 + n];
    });
  }

  // 21: Obsidian
  {
    const rng = makeRng(122);
    fillTile(ctx, TEX.OBSIDIAN, () => {
      const r = rng();
      if (r < 0.15) return [64, 34, 96];
      if (r < 0.45) return [28, 18, 44];
      return [18, 12, 28];
    });
  }

  // 22: Bookshelf Side
  {
    const rng = makeRng(123);
    const bookColors = [
      [172, 46, 46],
      [48, 118, 168],
      [62, 138, 68],
      [186, 146, 48],
      [132, 68, 148],
      [184, 98, 48],
    ];
    fillTile(ctx, TEX.BOOKSHELF_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 10;
      if (y <= 1 || y >= 14 || y === 7 || y === 8) {
        return [162 + n, 128 + n * 0.8, 78 + n * 0.6];
      }
      if (x === 0 || x === 15) return [118 + n, 88 + n, 52 + n];
      const shelf = y < 7 ? 0 : 1;
      const col = bookColors[(Math.floor(x / 2) + shelf * 3) % bookColors.length];
      if (x % 2 === 0 && (y === 2 || y === 9)) return [42, 34, 28]; // book gap top
      const shade = (x % 2 === 1) ? -14 : 6;
      return [col[0] + shade + n, col[1] + shade + n, col[2] + shade + n];
    });
  }

  // 23: Right Hand Skin (classic Steve warm skin pixel art)
  {
    const rng = makeRng(124);
    fillTile(ctx, TEX.HAND_SKIN, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const edge = (x === 0 || x === 15) ? -10 : 0;
      const cuff = y < 2 ? -14 : 0;
      return [206 + n + edge + cuff, 156 + n * 0.8 + edge + cuff, 122 + n * 0.6 + edge + cuff];
    });
  }

  // 24: Right Hand Sleeve (classic cyan-teal shirt sleeve)
  {
    const rng = makeRng(125);
    fillTile(ctx, TEX.HAND_SLEEVE, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const hem = y >= 13 ? -16 : 0;
      return [28 + n * 0.5 + hem, 162 + n + hem, 174 + n + hem];
    });
  }

  // 25: TNT Side (red sticks + white band with dark "TNT" pixel letters)
  {
    const rng = makeRng(126);
    const tntMask = [
      '0000000000000000',
      '0111010010111000',
      '0010011010010000',
      '0010010110010000',
      '0010010010010000',
      '0000000000000000',
    ];
    fillTile(ctx, TEX.TNT_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 14;
      if (y >= 5 && y <= 10) {
        const ch = tntMask[y - 5][x];
        if (ch === '1') return [28, 28, 32];
        return [234 + n * 0.5, 232 + n * 0.5, 228 + n * 0.5];
      }
      const seam = x % 4 === 0 ? -24 : 0;
      return [212 + n + seam, 48 + n * 0.5 + seam * 0.4, 38 + n * 0.4];
    });
  }

  // 26: TNT Top
  {
    const rng = makeRng(127);
    fillTile(ctx, TEX.TNT_TOP, (x, y) => {
      const n = (rng() - 0.5) * 16;
      const dx = (x % 4) - 1.5;
      const dy = (y % 4) - 1.5;
      if (Math.hypot(dx, dy) < 0.9) return [52 + n, 48 + n, 46 + n];
      return [196 + n, 52 + n * 0.5, 42 + n * 0.4];
    });
  }

  // 27: Cactus Side
  {
    const rng = makeRng(128);
    fillTile(ctx, TEX.CACTUS_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const rib = (x % 4 === 0) ? -22 : (x % 4 === 2 ? 12 : 0);
      const spine = (x % 4 === 1 && y % 5 === 2) ? 1 : 0;
      if (spine) return [28, 42, 22];
      return [48 + n + rib, 126 + n + rib, 44 + n + rib];
    });
  }

  // 28: Cactus Top
  {
    const rng = makeRng(129);
    fillTile(ctx, TEX.CACTUS_TOP, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const border = x === 0 || x === 15 || y === 0 || y === 15;
      if (border) return [36 + n, 94 + n, 34 + n];
      return [62 + n, 144 + n, 56 + n];
    });
  }

  // 29: Iron Ore
  {
    const rng = makeRng(130);
    fillTile(ctx, TEX.IRON_ORE, (x, y) => {
      const n = (rng() - 0.5) * 20;
      const isOre =
        (x >= 2 && x <= 5 && y >= 3 && y <= 5) ||
        (x >= 9 && x <= 13 && y >= 6 && y <= 8) ||
        (x >= 5 && x <= 8 && y >= 11 && y <= 13);
      if (isOre && rng() > 0.2) return [214 + n * 0.6, 178 + n * 0.6, 146 + n * 0.6];
      return [126 + n, 126 + n, 128 + n];
    });
  }

  // 30: Tall Grass (alpha cutout blades)
  {
    const rng = makeRng(131);
    const heights = [0, 5, 8, 4, 11, 7, 13, 6, 10, 12, 5, 9, 11, 6, 4, 0];
    fillTile(ctx, TEX.TALL_GRASS, (x, y) => {
      const fromBottom = 15 - y;
      const h = heights[x];
      if (fromBottom > h) return [0, 0, 0, 0];
      if (fromBottom > h - 2 && (x % 2 === 0)) return [0, 0, 0, 0];
      const n = (rng() - 0.5) * 18;
      const tip = fromBottom / Math.max(1, h);
      return [68 + tip * 34 + n * 0.5, 134 + tip * 42 + n, 46 + tip * 20 + n * 0.5, 255];
    });
  }

  // 31: Red Poppy Flower (alpha cutout)
  {
    fillTile(ctx, TEX.FLOWER_RED, (x, y) => {
      // Red petals
      if (y >= 4 && y <= 8 && x >= 5 && x <= 10) {
        if ((x === 5 || x === 10) && (y === 4 || y === 8)) return [0, 0, 0, 0];
        if (x >= 7 && x <= 8 && y >= 6 && y <= 7) return [64, 24, 24, 255];
        return [224, 42, 42, 255];
      }
      // Stem & leaves
      if (x === 7 && y >= 9 && y <= 15) return [52, 138, 44, 255];
      if ((x === 6 && y === 12) || (x === 8 && y === 11)) return [68, 158, 52, 255];
      return [0, 0, 0, 0];
    });
  }

  // 32: Yellow Dandelion Flower (alpha cutout)
  {
    fillTile(ctx, TEX.FLOWER_YELLOW, (x, y) => {
      if (y >= 5 && y <= 8 && x >= 6 && x <= 9) {
        if (x >= 7 && x <= 8 && y === 6) return [255, 242, 120, 255];
        return [246, 206, 36, 255];
      }
      if (x === 7 && y >= 9 && y <= 15) return [56, 146, 46, 255];
      if ((x === 6 && y === 13) || (x === 8 && y === 12)) return [74, 166, 56, 255];
      return [0, 0, 0, 0];
    });
  }

  // 33: Torch (emissive flame + wooden stick)
  {
    fillTile(ctx, TEX.TORCH, (x, y) => {
      if (x >= 7 && x <= 8) {
        if (y >= 3 && y <= 4) return [255, 246, 150, 255]; // bright flame core
        if (y === 5) return [255, 168, 36, 255]; // orange flame base
        if (y >= 6 && y <= 15) return [134, 96, 52, 255]; // wooden stick
      }
      if ((x === 6 || x === 9) && y === 4) return [255, 186, 48, 220];
      return [0, 0, 0, 0];
    });
  }

  // 34: Smoke Particle (soft gray pixelated puff)
  {
    const rng = makeRng(134);
    fillTile(ctx, TEX.PARTICLE_SMOKE, () => {
      const v = 90 + (rng() - 0.5) * 40;
      return [v, v + 2, v + 6, 230];
    });
  }

  // 35: Flame / Explosion Fireball Particle (bright orange-yellow core)
  {
    const rng = makeRng(135);
    fillTile(ctx, TEX.PARTICLE_FLAME, (x, y) => {
      const d = Math.hypot(x - 7.5, y - 7.5) / 10;
      const n = (rng() - 0.5) * 20;
      return [255, clamp(238 - d * 120 + n), clamp(96 - d * 70 + n), 255];
    });
  }

  // 36: Water Splash Droplet Particle (bright cyan-white)
  {
    const rng = makeRng(136);
    fillTile(ctx, TEX.PARTICLE_SPLASH, () => {
      const n = (rng() - 0.5) * 24;
      return [148 + n, 212 + n, 255, 235];
    });
  }

  // 37: Fuse Spark / Hit Star Particle (warm white-gold)
  {
    const rng = makeRng(137);
    fillTile(ctx, TEX.PARTICLE_SPARK, () => {
      const n = (rng() - 0.5) * 18;
      return [255, 246 + n * 0.4, 185 + n, 255];
    });
  }

  // 38: Bed Top (classic Minecraft white pillow on top third + cozy crimson blanket)
  {
    const rng = makeRng(138);
    fillTile(ctx, TEX.BED_TOP, (x, y) => {
      const n = (rng() - 0.5) * 12;
      if (y <= 5) {
        // White pillow with subtle soft border
        const edge = (x <= 1 || x >= 14 || y === 0 || y === 5) ? -16 : 0;
        return [244 + n + edge, 244 + n + edge, 246 + n + edge, 255];
      }
      if (y === 6) {
        // Folded white sheet trim
        return [228 + n, 224 + n, 224 + n, 255];
      }
      // Classic red quilt with subtle woven shading
      const fold = (x === 0 || x === 15 || y === 15) ? -22 : 0;
      return [198 + n + fold, 36 + n * 0.4 + fold * 0.4, 38 + n * 0.4 + fold * 0.4, 255];
    });
  }

  // 39: Bed Side (red blanket overhang + warm oak wood frame)
  {
    const rng = makeRng(139);
    fillTile(ctx, TEX.BED_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 12;
      if (y <= 6) {
        return [186 + n, 34 + n * 0.4, 36 + n * 0.4, 255];
      }
      if (y <= 11) {
        return [162 + n, 126 + n * 0.8, 76 + n * 0.6, 255];
      }
      return [112 + n, 82 + n * 0.7, 46 + n * 0.5, 255];
    });
  }

  // 40: Crafting Table Top (classic 3x3 grid on warm oak wood)
  {
    const rng = makeRng(140);
    fillTile(ctx, TEX.CRAFTING_TOP, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const border = x === 0 || x === 15 || y === 0 || y === 15;
      if (border) return [96 + n, 66 + n * 0.8, 36 + n * 0.6, 255];
      const gridLine = (x === 5 || x === 10 || y === 5 || y === 10) && x >= 2 && x <= 13 && y >= 2 && y <= 13;
      if (gridLine) return [64 + n * 0.5, 44 + n * 0.4, 24 + n * 0.3, 255];
      return [178 + n, 134 + n * 0.8, 78 + n * 0.6, 255];
    });
  }

  // 41: Crafting Table Side (wooden frame with hanging saw/hammer silhouettes)
  {
    const rng = makeRng(141);
    fillTile(ctx, TEX.CRAFTING_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 12;
      if (y <= 2) return [116 + n, 82 + n * 0.7, 46 + n * 0.5, 255];
      if (x === 0 || x === 15 || y === 15) return [96 + n, 68 + n * 0.7, 38 + n * 0.5, 255];
      // Hanging tools silhouette
      const isToolMetal = (x >= 4 && x <= 6 && y >= 6 && y <= 11) || (x >= 10 && x <= 11 && y >= 5 && y <= 10);
      if (isToolMetal) return [186 + n, 192 + n, 200 + n, 255];
      if ((x === 5 && y >= 4 && y <= 5) || (x === 10 && y >= 11 && y <= 13)) return [126 + n, 82 + n, 44 + n, 255];
      return [162 + n, 126 + n * 0.8, 74 + n * 0.6, 255];
    });
  }

  // 42: Iron Material (for 3D held iron tools)
  {
    const rng = makeRng(142);
    fillTile(ctx, TEX.IRON_MAT, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const shine = (x + y < 10) ? 18 : -8;
      return [205 + n + shine, 212 + n + shine, 220 + n + shine, 255];
    });
  }

  // 43: Diamond Material (for 3D held diamond tools)
  {
    const rng = makeRng(143);
    fillTile(ctx, TEX.DIAMOND_MAT, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const shine = (x + y < 10) ? 24 : -6;
      return [68 + n + shine, 226 + n + shine, 222 + n + shine, 255];
    });
  }

  // 44: Furnace Top (smooth chiselled stone border + inner slab)
  {
    const rng = makeRng(144);
    fillTile(ctx, TEX.FURNACE_TOP, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const border = x === 0 || x === 15 || y === 0 || y === 15;
      const seam = x === 2 || x === 13 || y === 2 || y === 13;
      const base = border ? 86 : (seam ? 98 : 122);
      return [base + n, base + n, base + 2 + n, 255];
    });
  }

  // 45: Furnace Side (stacked stonework)
  {
    const rng = makeRng(145);
    fillTile(ctx, TEX.FURNACE_SIDE, (x, y) => {
      const n = (rng() - 0.5) * 16;
      const mortar = y === 4 || y === 10 || ((x + (y > 4 ? 4 : 0)) % 8 === 0);
      const base = mortar ? 76 : 114;
      return [base + n, base + n, base + 2 + n, 255];
    });
  }

  // 46: Furnace Front (Unlit dark hearth + upper vent)
  {
    const rng = makeRng(146);
    fillTile(ctx, TEX.FURNACE_FRONT, (x, y) => {
      const n = (rng() - 0.5) * 14;
      const topSlot = x >= 3 && x <= 12 && y >= 3 && y <= 6;
      const fireBox = x >= 4 && x <= 11 && y >= 10 && y <= 14;
      if (topSlot || fireBox) return [28 + n * 0.4, 28 + n * 0.4, 32 + n * 0.4, 255];
      const rim = (x >= 2 && x <= 13 && (y === 2 || y === 7 || y === 9 || y === 15));
      const base = rim ? 84 : 118;
      return [base + n, base + n, base + 2 + n, 255];
    });
  }

  // 47: Furnace Front (Lit blazing orange-gold fire!)
  {
    const rng = makeRng(147);
    fillTile(ctx, TEX.FURNACE_FRONT_LIT, (x, y) => {
      const n = (rng() - 0.5) * 16;
      const topSlot = x >= 3 && x <= 12 && y >= 3 && y <= 6;
      const fireBox = x >= 4 && x <= 11 && y >= 10 && y <= 14;
      if (topSlot) return [54 + n * 0.5, 32 + n * 0.4, 24 + n * 0.3, 255];
      if (fireBox) {
        if (y >= 12 && x >= 6 && x <= 9) return [255, 242 + n * 0.4, 128 + n, 255];
        if (y >= 11 && x >= 5 && x <= 10) return [255, 162 + n, 38 + n * 0.4, 255];
        return [226 + n, 74 + n * 0.6, 20, 255];
      }
      const rim = (x >= 2 && x <= 13 && (y === 2 || y === 7 || y === 9 || y === 15));
      const base = rim ? 86 : 118;
      return [base + n, base + n * 0.95, base + n * 0.9, 255];
    });
  }

  // 48: Redstone Ore (stone flecked with bright crimson crystals)
  {
    const rng = makeRng(148);
    const specks = [[3, 4], [4, 4], [4, 5], [10, 3], [11, 3], [11, 4], [6, 10], [7, 10], [7, 11], [12, 11], [13, 12], [2, 12]];
    fillTile(ctx, TEX.REDSTONE_ORE, (x, y) => {
      const n = (rng() - 0.5) * 18;
      for (const [sx, sy] of specks) {
        if (x === sx && y === sy) return [230 + n * 0.5, 28 + n * 0.3, 28 + n * 0.3, 255];
      }
      const b = 122 + n;
      return [b, b, b + 2, 255];
    });
  }

  // 49: Redstone Wire Off (deep maroon dust)
  {
    const rng = makeRng(149);
    fillTile(ctx, TEX.REDSTONE_WIRE_OFF, () => {
      const n = (rng() - 0.5) * 16;
      return [112 + n, 18 + n * 0.3, 18 + n * 0.3, 255];
    });
  }

  // 50: Redstone Wire On (vivid glowing crimson-orange dust!)
  {
    const rng = makeRng(150);
    fillTile(ctx, TEX.REDSTONE_WIRE_ON, () => {
      const n = (rng() - 0.5) * 20;
      return [255, 42 + n * 0.5, 24 + n * 0.3, 255];
    });
  }

  // 51: Redstone Torch On (glowing crimson crystal head)
  {
    const rng = makeRng(151);
    fillTile(ctx, TEX.REDSTONE_TORCH_ON, (x, y) => {
      const n = (rng() - 0.5) * 16;
      const core = x >= 5 && x <= 10 && y >= 5 && y <= 10;
      return core ? [255, 160 + n, 120 + n, 255] : [235 + n * 0.5, 26, 22, 255];
    });
  }

  // 52: Redstone Torch Off (dim dark red crystal)
  {
    const rng = makeRng(152);
    fillTile(ctx, TEX.REDSTONE_TORCH_OFF, () => {
      const n = (rng() - 0.5) * 12;
      return [88 + n, 22, 22, 255];
    });
  }

  // 53: Lever Icon / Handle texture
  {
    const rng = makeRng(153);
    fillTile(ctx, TEX.LEVER, (x, y) => {
      const n = (rng() - 0.5) * 14;
      if (y >= 11 && x >= 4 && x <= 11) return [116 + n, 116 + n, 120 + n, 255];
      if (x >= 7 && x <= 8 && y >= 3 && y <= 11) return [156 + n, 116 + n * 0.7, 66 + n * 0.5, 255];
      return [0, 0, 0, 0];
    });
  }

  // 54: Redstone Lamp Off (dark bronze framed glass)
  {
    const rng = makeRng(154);
    fillTile(ctx, TEX.REDSTONE_LAMP_OFF, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14 || x === y || x + y === 15;
      if (frame) return [64 + n, 40 + n * 0.6, 26 + n * 0.4, 255];
      return [112 + n, 76 + n * 0.7, 48 + n * 0.5, 255];
    });
  }

  // 55: Redstone Lamp On (warm luminous golden-amber lantern!)
  {
    const rng = makeRng(155);
    fillTile(ctx, TEX.REDSTONE_LAMP_ON, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14;
      if (frame) return [142 + n, 88 + n * 0.6, 40 + n * 0.4, 255];
      const inner = x >= 4 && x <= 11 && y >= 4 && y <= 11;
      if (inner) return [255, 238 + n * 0.4, 172 + n, 255];
      return [246 + n * 0.4, 188 + n * 0.6, 94 + n * 0.5, 255];
    });
  }

  // 56: Oak Wood Door Top (upper half with dual recessed window panes)
  {
    const rng = makeRng(156);
    fillTile(ctx, TEX.WOOD_DOOR, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const win = ((x >= 3 && x <= 6) || (x >= 9 && x <= 12)) && y >= 3 && y <= 11;
      if (win) return [196, 226, 240, 105];
      const border = x <= 1 || x >= 14 || y <= 1 || y === 14 || y === 15 || x === 7 || x === 8;
      const b = border ? 124 : 164;
      return [b + n, b * 0.76 + n * 0.7, b * 0.46 + n * 0.5, 255];
    });
  }

  // 57: Oak Wood Door Bottom (solid paneled lower half with iron latch handle)
  {
    const rng = makeRng(157);
    fillTile(ctx, TEX.WOOD_DOOR_BOTTOM, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const handle = x >= 11 && x <= 13 && y >= 1 && y <= 3;
      if (handle) return [54, 58, 66, 255];
      const panel = ((x >= 3 && x <= 6) || (x >= 9 && x <= 12)) && y >= 4 && y <= 12;
      const border = x <= 1 || x >= 14 || y <= 1 || y >= 14 || x === 7 || x === 8;
      const b = border ? 122 : (panel ? 148 : 166);
      return [b + n, b * 0.76 + n * 0.7, b * 0.46 + n * 0.5, 255];
    });
  }

  // 58: Bed Foot Blanket Top (pure crimson quilt with subtle woven trim for 2-block-long bed foot half)
  {
    const rng = makeRng(158);
    fillTile(ctx, TEX.BED_BLANKET, (x, y) => {
      const n = (rng() - 0.5) * 12;
      const fold = (x === 0 || x === 15 || y === 0 || y === 15) ? -22 : 0;
      const stitch = ((x === 3 || x === 12) && y % 2 === 0) ? 10 : 0;
      return [198 + n + fold + stitch, 36 + n * 0.4 + fold * 0.4, 38 + n * 0.4 + fold * 0.4, 255];
    });
  }

  return canvas;
}

/**
 * Generates an isometric 3D-looking block icon data URL from the atlas for HUD & inventory.
 */
export function createBlockIcon(atlasCanvas, blockId) {
  const def = BLOCK_DEFS[blockId];
  if (!def || !def.textures) return '';

  const size = 48;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Cross-sprite items (flowers, tall grass, torch) render directly as crisp 2D icons
  if (def.cross) {
    const tileIdx = def.textures.side;
    const sx = (tileIdx % ATLAS_TILES) * TILE_SIZE;
    const sy = Math.floor(tileIdx / ATLAS_TILES) * TILE_SIZE;
    ctx.drawImage(atlasCanvas, sx, sy, TILE_SIZE, TILE_SIZE, 6, 4, 36, 36);
    return c.toDataURL();
  }

  const drawFace = (tileIdx, transform, brightness, srcH = 16, dstH = 16) => {
    const sx = (tileIdx % ATLAS_TILES) * TILE_SIZE;
    const sy = Math.floor(tileIdx / ATLAS_TILES) * TILE_SIZE;
    // Draw face onto a tiny scratch canvas first so `source-atop` shades ONLY opaque pixels (keeps Glass transparent!)
    const fCanvas = document.createElement('canvas');
    fCanvas.width = 16;
    fCanvas.height = dstH;
    const fCtx = fCanvas.getContext('2d');
    fCtx.imageSmoothingEnabled = false;
    fCtx.drawImage(atlasCanvas, sx, sy, TILE_SIZE, srcH, 0, 0, 16, dstH);
    if (brightness < 1) {
      fCtx.globalCompositeOperation = 'source-atop';
      fCtx.fillStyle = `rgba(0,0,0,${(1 - brightness).toFixed(2)})`;
      fCtx.fillRect(0, 0, 16, dstH);
    }
    ctx.save();
    ctx.transform(...transform);
    ctx.drawImage(fCanvas, 0, 0);
    ctx.restore();
  };

  // Custom 2D pixel icons for thin/special redstone & door blocks
  if (blockId === BLOCK.REDSTONE_WIRE) {
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(18, 12, 12, 24);
    ctx.fillRect(12, 18, 24, 12);
    ctx.fillStyle = '#f87171';
    ctx.fillRect(20, 16, 8, 16);
    ctx.fillRect(16, 20, 16, 8);
    ctx.fillStyle = '#fecaca';
    ctx.fillRect(21, 21, 6, 6);
    return c.toDataURL();
  }
  if (blockId === BLOCK.REDSTONE_TORCH || blockId === BLOCK.REDSTONE_TORCH_OFF) {
    ctx.fillStyle = '#7a5229';
    ctx.fillRect(21, 18, 6, 22);
    ctx.fillStyle = blockId === BLOCK.REDSTONE_TORCH ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(18, 10, 12, 10);
    if (blockId === BLOCK.REDSTONE_TORCH) {
      ctx.fillStyle = '#fca5a5';
      ctx.fillRect(21, 12, 6, 5);
    }
    return c.toDataURL();
  }
  if (blockId === BLOCK.LEVER_OFF || blockId === BLOCK.LEVER_ON) {
    ctx.fillStyle = '#737373';
    ctx.fillRect(14, 30, 20, 10);
    ctx.fillStyle = '#a3a3a3';
    ctx.fillRect(16, 30, 16, 4);
    ctx.fillStyle = '#8b5a2b';
    for (let i = 0; i < 6; i++) ctx.fillRect(22 + i * 2, 28 - i * 3, 5, 5);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(32, 10, 6, 6);
    return c.toDataURL();
  }
  if (blockId === BLOCK.PRESSURE_PLATE) {
    drawFace(def.textures.top, [1.15, 0.57, -1.15, 0.57, 24, 24], 1.0);
    drawFace(def.textures.side, [1.15, 0.57, 0, 0.25, 5.6, 33.1], 0.82);
    drawFace(def.textures.side, [1.15, -0.57, 0, 0.25, 24, 42.2], 0.65);
    return c.toDataURL();
  }
  if (blockId === BLOCK.WOOD_DOOR_CLOSED || blockId === BLOCK.WOOD_DOOR_OPEN) {
    // Render full 2-tall door icon (top window half + bottom paneled half)
    const sxT = (TEX.WOOD_DOOR % ATLAS_TILES) * TILE_SIZE;
    const syT = Math.floor(TEX.WOOD_DOOR / ATLAS_TILES) * TILE_SIZE;
    const sxB = (TEX.WOOD_DOOR_BOTTOM % ATLAS_TILES) * TILE_SIZE;
    const syB = Math.floor(TEX.WOOD_DOOR_BOTTOM / ATLAS_TILES) * TILE_SIZE;
    ctx.drawImage(atlasCanvas, sxT, syT, TILE_SIZE, TILE_SIZE, 13, 3, 22, 21);
    ctx.drawImage(atlasCanvas, sxB, syB, TILE_SIZE, TILE_SIZE, 13, 24, 22, 21);
    return c.toDataURL();
  }

  if (blockId === BLOCK.BED) {
    // Half-height 3D bed icon
    drawFace(def.textures.top, [1.15, 0.57, -1.15, 0.57, 24, 14], 1.0);
    drawFace(def.textures.side, [1.15, 0.57, 0, 0.72, 5.6, 23.1], 0.82);
    drawFace(def.textures.side, [1.15, -0.57, 0, 0.72, 24, 32.2], 0.65);
    return c.toDataURL();
  }

  // Top diamond face
  drawFace(def.textures.top, [1.15, 0.57, -1.15, 0.57, 24, 5], 1.0);
  // Left face
  drawFace(def.textures.side, [1.15, 0.57, 0, 1.25, 5.6, 14.1], 0.82);
  // Right face
  drawFace(def.textures.side, [1.15, -0.57, 0, 1.25, 24, 23.2], 0.65);

  return c.toDataURL();
}
