// Block registry with metadata, face texture indices, and rendering properties

export const BLOCK = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  COBBLESTONE: 4,
  OAK_PLANKS: 5,
  OAK_LOG: 6,
  OAK_LEAVES: 7,
  SAND: 8,
  WATER: 9,
  BRICKS: 10,
  GLASS: 11,
  GLOWSTONE: 12,
  SNOW: 13,
  BEDROCK: 14,
  BIRCH_LOG: 15,
  GOLD_BLOCK: 16,
  DIAMOND_ORE: 17,
  COAL_ORE: 18,
  OBSIDIAN: 19,
  BOOKSHELF: 20,
  TNT: 21,
  CACTUS: 22,
  IRON_ORE: 23,
  TALL_GRASS: 24,
  FLOWER_RED: 25,
  FLOWER_YELLOW: 26,
  TORCH: 27,
  BED: 28,
  CRAFTING_TABLE: 29,
};

// Texture tile indices in the 16x16 atlas (tile 0..255)
export const TEX = {
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  STONE: 3,
  COBBLESTONE: 4,
  OAK_PLANKS: 5,
  OAK_LOG_SIDE: 6,
  OAK_LOG_TOP: 7,
  OAK_LEAVES: 8,
  SAND: 9,
  WATER: 10,
  BRICKS: 11,
  GLASS: 12,
  GLOWSTONE: 13,
  SNOW: 14,
  BEDROCK: 15,
  BIRCH_LOG_SIDE: 16,
  BIRCH_LOG_TOP: 17,
  GOLD_BLOCK: 18,
  DIAMOND_ORE: 19,
  COAL_ORE: 20,
  OBSIDIAN: 21,
  BOOKSHELF_SIDE: 22,
  HAND_SKIN: 23,
  HAND_SLEEVE: 24,
  TNT_SIDE: 25,
  TNT_TOP: 26,
  CACTUS_SIDE: 27,
  CACTUS_TOP: 28,
  IRON_ORE: 29,
  TALL_GRASS: 30,
  FLOWER_RED: 31,
  FLOWER_YELLOW: 32,
  TORCH: 33,
  PARTICLE_SMOKE: 34,
  PARTICLE_FLAME: 35,
  PARTICLE_SPLASH: 36,
  PARTICLE_SPARK: 37,
  BED_TOP: 38,
  BED_SIDE: 39,
  CRAFTING_TOP: 40,
  CRAFTING_SIDE: 41,
  IRON_MAT: 42,
  DIAMOND_MAT: 43,
};

export const BLOCK_DEFS = {
  [BLOCK.AIR]: {
    id: BLOCK.AIR, name: '空氣', solid: false, transparent: true, liquid: false, breakable: false,
  },
  [BLOCK.GRASS]: {
    id: BLOCK.GRASS, name: '草地', solid: true, transparent: false,
    textures: { top: TEX.GRASS_TOP, bottom: TEX.DIRT, side: TEX.GRASS_SIDE },
    sound: 'grass',
  },
  [BLOCK.DIRT]: {
    id: BLOCK.DIRT, name: '泥土', solid: true, transparent: false,
    textures: { top: TEX.DIRT, bottom: TEX.DIRT, side: TEX.DIRT },
    sound: 'dirt',
  },
  [BLOCK.STONE]: {
    id: BLOCK.STONE, name: '石頭', solid: true, transparent: false,
    textures: { top: TEX.STONE, bottom: TEX.STONE, side: TEX.STONE },
    sound: 'stone',
  },
  [BLOCK.COBBLESTONE]: {
    id: BLOCK.COBBLESTONE, name: '鵝卵石', solid: true, transparent: false,
    textures: { top: TEX.COBBLESTONE, bottom: TEX.COBBLESTONE, side: TEX.COBBLESTONE },
    sound: 'stone',
  },
  [BLOCK.OAK_PLANKS]: {
    id: BLOCK.OAK_PLANKS, name: '橡木木材', solid: true, transparent: false,
    textures: { top: TEX.OAK_PLANKS, bottom: TEX.OAK_PLANKS, side: TEX.OAK_PLANKS },
    sound: 'wood',
  },
  [BLOCK.OAK_LOG]: {
    id: BLOCK.OAK_LOG, name: '橡木原木', solid: true, transparent: false,
    textures: { top: TEX.OAK_LOG_TOP, bottom: TEX.OAK_LOG_TOP, side: TEX.OAK_LOG_SIDE },
    sound: 'wood',
  },
  [BLOCK.OAK_LEAVES]: {
    id: BLOCK.OAK_LEAVES, name: '橡木樹葉', solid: true, transparent: false,
    textures: { top: TEX.OAK_LEAVES, bottom: TEX.OAK_LEAVES, side: TEX.OAK_LEAVES },
    sound: 'grass',
  },
  [BLOCK.SAND]: {
    id: BLOCK.SAND, name: '沙子', solid: true, transparent: false,
    textures: { top: TEX.SAND, bottom: TEX.SAND, side: TEX.SAND },
    sound: 'sand',
  },
  [BLOCK.WATER]: {
    id: BLOCK.WATER, name: '水', solid: false, transparent: true, liquid: true,
    textures: { top: TEX.WATER, bottom: TEX.WATER, side: TEX.WATER },
    sound: 'water',
  },
  [BLOCK.BRICKS]: {
    id: BLOCK.BRICKS, name: '紅磚', solid: true, transparent: false,
    textures: { top: TEX.BRICKS, bottom: TEX.BRICKS, side: TEX.BRICKS },
    sound: 'stone',
  },
  [BLOCK.GLASS]: {
    id: BLOCK.GLASS, name: '玻璃', solid: true, transparent: true, liquid: false,
    textures: { top: TEX.GLASS, bottom: TEX.GLASS, side: TEX.GLASS },
    sound: 'glass',
  },
  [BLOCK.GLOWSTONE]: {
    id: BLOCK.GLOWSTONE, name: '螢光石', solid: true, transparent: false, emissive: true,
    textures: { top: TEX.GLOWSTONE, bottom: TEX.GLOWSTONE, side: TEX.GLOWSTONE },
    sound: 'glass',
  },
  [BLOCK.SNOW]: {
    id: BLOCK.SNOW, name: '雪塊', solid: true, transparent: false,
    textures: { top: TEX.SNOW, bottom: TEX.SNOW, side: TEX.SNOW },
    sound: 'grass',
  },
  [BLOCK.BEDROCK]: {
    id: BLOCK.BEDROCK, name: '基岩', solid: true, transparent: false, breakable: false,
    textures: { top: TEX.BEDROCK, bottom: TEX.BEDROCK, side: TEX.BEDROCK },
    sound: 'stone',
  },
  [BLOCK.BIRCH_LOG]: {
    id: BLOCK.BIRCH_LOG, name: '樺木原木', solid: true, transparent: false,
    textures: { top: TEX.BIRCH_LOG_TOP, bottom: TEX.BIRCH_LOG_TOP, side: TEX.BIRCH_LOG_SIDE },
    sound: 'wood',
  },
  [BLOCK.GOLD_BLOCK]: {
    id: BLOCK.GOLD_BLOCK, name: '金磚', solid: true, transparent: false,
    textures: { top: TEX.GOLD_BLOCK, bottom: TEX.GOLD_BLOCK, side: TEX.GOLD_BLOCK },
    sound: 'stone',
  },
  [BLOCK.DIAMOND_ORE]: {
    id: BLOCK.DIAMOND_ORE, name: '鑽石礦', solid: true, transparent: false,
    textures: { top: TEX.DIAMOND_ORE, bottom: TEX.DIAMOND_ORE, side: TEX.DIAMOND_ORE },
    sound: 'stone',
  },
  [BLOCK.COAL_ORE]: {
    id: BLOCK.COAL_ORE, name: '煤礦', solid: true, transparent: false,
    textures: { top: TEX.COAL_ORE, bottom: TEX.COAL_ORE, side: TEX.COAL_ORE },
    sound: 'stone',
  },
  [BLOCK.OBSIDIAN]: {
    id: BLOCK.OBSIDIAN, name: '黑曜石', solid: true, transparent: false,
    textures: { top: TEX.OBSIDIAN, bottom: TEX.OBSIDIAN, side: TEX.OBSIDIAN },
    sound: 'stone',
  },
  [BLOCK.BOOKSHELF]: {
    id: BLOCK.BOOKSHELF, name: '書櫃', solid: true, transparent: false,
    textures: { top: TEX.OAK_PLANKS, bottom: TEX.OAK_PLANKS, side: TEX.BOOKSHELF_SIDE },
    sound: 'wood',
  },
  [BLOCK.TNT]: {
    id: BLOCK.TNT, name: 'TNT 炸藥', solid: true, transparent: false,
    textures: { top: TEX.TNT_TOP, bottom: TEX.TNT_TOP, side: TEX.TNT_SIDE },
    sound: 'grass',
  },
  [BLOCK.CACTUS]: {
    id: BLOCK.CACTUS, name: '仙人掌', solid: true, transparent: false, needsSupport: true,
    textures: { top: TEX.CACTUS_TOP, bottom: TEX.CACTUS_TOP, side: TEX.CACTUS_SIDE },
    sound: 'grass',
  },
  [BLOCK.IRON_ORE]: {
    id: BLOCK.IRON_ORE, name: '鐵礦', solid: true, transparent: false,
    textures: { top: TEX.IRON_ORE, bottom: TEX.IRON_ORE, side: TEX.IRON_ORE },
    sound: 'stone',
  },
  [BLOCK.TALL_GRASS]: {
    id: BLOCK.TALL_GRASS, name: '野草', solid: false, transparent: true, cross: true, needsSupport: true,
    textures: { top: TEX.TALL_GRASS, bottom: TEX.TALL_GRASS, side: TEX.TALL_GRASS },
    sound: 'grass',
  },
  [BLOCK.FLOWER_RED]: {
    id: BLOCK.FLOWER_RED, name: '罌粟花', solid: false, transparent: true, cross: true, needsSupport: true,
    textures: { top: TEX.FLOWER_RED, bottom: TEX.FLOWER_RED, side: TEX.FLOWER_RED },
    sound: 'grass',
  },
  [BLOCK.FLOWER_YELLOW]: {
    id: BLOCK.FLOWER_YELLOW, name: '蒲公英', solid: false, transparent: true, cross: true, needsSupport: true,
    textures: { top: TEX.FLOWER_YELLOW, bottom: TEX.FLOWER_YELLOW, side: TEX.FLOWER_YELLOW },
    sound: 'grass',
  },
  [BLOCK.TORCH]: {
    id: BLOCK.TORCH, name: '火把', solid: false, transparent: true, cross: true, emissive: true, needsSupport: true,
    textures: { top: TEX.TORCH, bottom: TEX.TORCH, side: TEX.TORCH },
    sound: 'wood',
  },
  [BLOCK.BED]: {
    id: BLOCK.BED, name: '床', solid: true, transparent: true, customMesh: 'bed', needsSupport: true,
    textures: { top: TEX.BED_TOP, bottom: TEX.OAK_PLANKS, side: TEX.BED_SIDE },
    sound: 'wood',
    hardness: 0.4, tool: 'axe',
  },
  [BLOCK.CRAFTING_TABLE]: {
    id: BLOCK.CRAFTING_TABLE, name: '工作台', solid: true, transparent: false,
    textures: { top: TEX.CRAFTING_TOP, bottom: TEX.OAK_PLANKS, side: TEX.CRAFTING_SIDE },
    sound: 'wood',
    hardness: 1.5, tool: 'axe',
  },
};

// Default 9 hotbar slots
export const DEFAULT_HOTBAR = [
  BLOCK.GRASS,
  BLOCK.DIRT,
  BLOCK.STONE,
  BLOCK.OAK_PLANKS,
  BLOCK.OAK_LOG,
  BLOCK.BRICKS,
  BLOCK.BED,
  BLOCK.TORCH,
  BLOCK.TNT,
];

// All placeable blocks shown in the creative palette (E key)
export const PALETTE_BLOCKS = [
  BLOCK.GRASS,
  BLOCK.DIRT,
  BLOCK.STONE,
  BLOCK.COBBLESTONE,
  BLOCK.OAK_PLANKS,
  BLOCK.OAK_LOG,
  BLOCK.BIRCH_LOG,
  BLOCK.OAK_LEAVES,
  BLOCK.SAND,
  BLOCK.CACTUS,
  BLOCK.BRICKS,
  BLOCK.GLASS,
  BLOCK.GLOWSTONE,
  BLOCK.BED,
  BLOCK.TORCH,
  BLOCK.TNT,
  BLOCK.BOOKSHELF,
  BLOCK.CRAFTING_TABLE,
  BLOCK.SNOW,
  BLOCK.GOLD_BLOCK,
  BLOCK.DIAMOND_ORE,
  BLOCK.IRON_ORE,
  BLOCK.COAL_ORE,
  BLOCK.OBSIDIAN,
  BLOCK.FLOWER_RED,
  BLOCK.FLOWER_YELLOW,
  BLOCK.TALL_GRASS,
  BLOCK.WATER,
];

export function isBlockSolid(id) {
  const def = BLOCK_DEFS[id];
  return def ? !!def.solid : false;
}

export function isBlockTransparent(id) {
  const def = BLOCK_DEFS[id];
  return def ? !!def.transparent : true;
}

export function isBlockLiquid(id) {
  const def = BLOCK_DEFS[id];
  return def ? !!def.liquid : false;
}

export function isBlockEmissive(id) {
  const def = BLOCK_DEFS[id];
  return def ? !!def.emissive : false;
}

export function isBlockCross(id) {
  const def = BLOCK_DEFS[id];
  return def ? !!def.cross : false;
}

export function blockNeedsSupport(id) {
  const def = BLOCK_DEFS[id];
  return def ? !!def.needsSupport : false;
}

export function getFaceTexture(id, faceDir) {
  const def = BLOCK_DEFS[id];
  if (!def || !def.textures) return 0;
  if (faceDir === 'top') return def.textures.top;
  if (faceDir === 'bottom') return def.textures.bottom;
  return def.textures.side;
}
