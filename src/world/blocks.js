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
  FURNACE: 30,
  FURNACE_LIT: 31,
  REDSTONE_ORE: 32,
  REDSTONE_WIRE: 33,
  REDSTONE_TORCH: 34,
  REDSTONE_TORCH_OFF: 35,
  LEVER_OFF: 36,
  LEVER_ON: 37,
  REDSTONE_LAMP_OFF: 38,
  REDSTONE_LAMP_ON: 39,
  PRESSURE_PLATE: 40,
  WOOD_DOOR_CLOSED: 41,
  WOOD_DOOR_OPEN: 42,
  BED_HEAD: 43,
  WOOD_DOOR_TOP_CLOSED: 44,
  WOOD_DOOR_TOP_OPEN: 45,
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
  FURNACE_TOP: 44,
  FURNACE_SIDE: 45,
  FURNACE_FRONT: 46,
  FURNACE_FRONT_LIT: 47,
  REDSTONE_ORE: 48,
  REDSTONE_WIRE_OFF: 49,
  REDSTONE_WIRE_ON: 50,
  REDSTONE_TORCH_ON: 51,
  REDSTONE_TORCH_OFF: 52,
  LEVER: 53,
  REDSTONE_LAMP_OFF: 54,
  REDSTONE_LAMP_ON: 55,
  WOOD_DOOR: 56,
  WOOD_DOOR_BOTTOM: 57,
  BED_BLANKET: 58,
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
    id: BLOCK.SAND, name: '沙子', solid: true, transparent: false, gravity: true,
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
  [BLOCK.FURNACE]: {
    id: BLOCK.FURNACE, name: '熔爐', solid: true, transparent: false,
    textures: { top: TEX.FURNACE_TOP, bottom: TEX.FURNACE_TOP, side: TEX.FURNACE_FRONT },
    sound: 'stone',
  },
  [BLOCK.FURNACE_LIT]: {
    id: BLOCK.FURNACE_LIT, name: '燃燒熔爐', solid: true, transparent: false, emissive: true,
    textures: { top: TEX.FURNACE_TOP, bottom: TEX.FURNACE_TOP, side: TEX.FURNACE_FRONT_LIT },
    sound: 'stone',
  },
  [BLOCK.REDSTONE_ORE]: {
    id: BLOCK.REDSTONE_ORE, name: '紅石礦', solid: true, transparent: false,
    textures: { top: TEX.REDSTONE_ORE, bottom: TEX.REDSTONE_ORE, side: TEX.REDSTONE_ORE },
    sound: 'stone',
  },
  [BLOCK.REDSTONE_WIRE]: {
    id: BLOCK.REDSTONE_WIRE, name: '紅石線', solid: false, transparent: true, needsSupport: true, customMesh: 'wire',
    textures: { top: TEX.REDSTONE_WIRE_ON, bottom: TEX.REDSTONE_WIRE_ON, side: TEX.REDSTONE_WIRE_ON },
    sound: 'stone',
  },
  [BLOCK.REDSTONE_TORCH]: {
    id: BLOCK.REDSTONE_TORCH, name: '紅石火把', solid: false, transparent: true, emissive: true, needsSupport: true, customMesh: 'redstone_torch',
    textures: { top: TEX.REDSTONE_TORCH_ON, bottom: TEX.REDSTONE_TORCH_ON, side: TEX.REDSTONE_TORCH_ON },
    sound: 'wood',
  },
  [BLOCK.REDSTONE_TORCH_OFF]: {
    id: BLOCK.REDSTONE_TORCH_OFF, name: '熄滅紅石火把', solid: false, transparent: true, needsSupport: true, customMesh: 'redstone_torch',
    textures: { top: TEX.REDSTONE_TORCH_OFF, bottom: TEX.REDSTONE_TORCH_OFF, side: TEX.REDSTONE_TORCH_OFF },
    sound: 'wood',
  },
  [BLOCK.LEVER_OFF]: {
    id: BLOCK.LEVER_OFF, name: '拉桿', solid: false, transparent: true, needsSupport: true, customMesh: 'lever',
    textures: { top: TEX.LEVER, bottom: TEX.COBBLESTONE, side: TEX.LEVER },
    sound: 'stone',
  },
  [BLOCK.LEVER_ON]: {
    id: BLOCK.LEVER_ON, name: '拉桿 (開)', solid: false, transparent: true, needsSupport: true, customMesh: 'lever',
    textures: { top: TEX.LEVER, bottom: TEX.COBBLESTONE, side: TEX.LEVER },
    sound: 'stone',
  },
  [BLOCK.REDSTONE_LAMP_OFF]: {
    id: BLOCK.REDSTONE_LAMP_OFF, name: '紅石燈', solid: true, transparent: false,
    textures: { top: TEX.REDSTONE_LAMP_OFF, bottom: TEX.REDSTONE_LAMP_OFF, side: TEX.REDSTONE_LAMP_OFF },
    sound: 'glass',
  },
  [BLOCK.REDSTONE_LAMP_ON]: {
    id: BLOCK.REDSTONE_LAMP_ON, name: '紅石燈 (亮)', solid: true, transparent: false, emissive: true,
    textures: { top: TEX.REDSTONE_LAMP_ON, bottom: TEX.REDSTONE_LAMP_ON, side: TEX.REDSTONE_LAMP_ON },
    sound: 'glass',
  },
  [BLOCK.PRESSURE_PLATE]: {
    id: BLOCK.PRESSURE_PLATE, name: '石質壓力板', solid: false, transparent: true, needsSupport: true, customMesh: 'plate',
    textures: { top: TEX.STONE, bottom: TEX.STONE, side: TEX.STONE },
    sound: 'stone',
  },
  [BLOCK.WOOD_DOOR_CLOSED]: {
    id: BLOCK.WOOD_DOOR_CLOSED, name: '橡木門', solid: true, transparent: true, needsSupport: true, customMesh: 'door',
    textures: { top: TEX.OAK_PLANKS, bottom: TEX.OAK_PLANKS, side: TEX.WOOD_DOOR_BOTTOM },
    sound: 'wood',
  },
  [BLOCK.WOOD_DOOR_OPEN]: {
    id: BLOCK.WOOD_DOOR_OPEN, name: '橡木門 (開)', solid: false, transparent: true, needsSupport: true, customMesh: 'door',
    textures: { top: TEX.OAK_PLANKS, bottom: TEX.OAK_PLANKS, side: TEX.WOOD_DOOR_BOTTOM },
    sound: 'wood',
  },
  [BLOCK.WOOD_DOOR_TOP_CLOSED]: {
    id: BLOCK.WOOD_DOOR_TOP_CLOSED, name: '橡木門', solid: true, transparent: true, customMesh: 'door_top',
    textures: { top: TEX.OAK_PLANKS, bottom: TEX.OAK_PLANKS, side: TEX.WOOD_DOOR },
    sound: 'wood',
  },
  [BLOCK.WOOD_DOOR_TOP_OPEN]: {
    id: BLOCK.WOOD_DOOR_TOP_OPEN, name: '橡木門 (開)', solid: false, transparent: true, customMesh: 'door_top',
    textures: { top: TEX.OAK_PLANKS, bottom: TEX.OAK_PLANKS, side: TEX.WOOD_DOOR },
    sound: 'wood',
  },
  [BLOCK.BED_HEAD]: {
    id: BLOCK.BED_HEAD, name: '床', solid: true, transparent: true, customMesh: 'bed', needsSupport: true,
    textures: { top: TEX.BED_TOP, bottom: TEX.OAK_PLANKS, side: TEX.BED_SIDE },
    sound: 'wood',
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
  BLOCK.FURNACE,
  BLOCK.REDSTONE_WIRE,
  BLOCK.REDSTONE_TORCH,
  BLOCK.LEVER_OFF,
  BLOCK.PRESSURE_PLATE,
  BLOCK.REDSTONE_LAMP_OFF,
  BLOCK.WOOD_DOOR_CLOSED,
  BLOCK.SNOW,
  BLOCK.GOLD_BLOCK,
  BLOCK.DIAMOND_ORE,
  BLOCK.IRON_ORE,
  BLOCK.COAL_ORE,
  BLOCK.REDSTONE_ORE,
  BLOCK.OBSIDIAN,
  BLOCK.FLOWER_RED,
  BLOCK.FLOWER_YELLOW,
  BLOCK.TALL_GRASS,
  BLOCK.WATER,
];

// High-speed flat typed-array Lookup Tables (O(1) array indexing for 2x-3x faster greedy meshing!)
const FLAG_SOLID       = 1 << 0;
const FLAG_TRANSPARENT = 1 << 1;
const FLAG_LIQUID      = 1 << 2;
const FLAG_EMISSIVE    = 1 << 3;
const FLAG_CROSS       = 1 << 4;
const FLAG_SUPPORT     = 1 << 5;
const FLAG_GRAVITY     = 1 << 6;
const FLAG_CUSTOM      = 1 << 7;

export const BLOCK_FLAGS = new Uint8Array(64);
export const TEX_TOP_LUT = new Uint8Array(64);
export const TEX_BOT_LUT = new Uint8Array(64);
export const TEX_SIDE_LUT = new Uint8Array(64);

// Default unknown/air to transparent
BLOCK_FLAGS.fill(FLAG_TRANSPARENT);
for (const def of Object.values(BLOCK_DEFS)) {
  const id = def.id;
  if (id < 0 || id >= 64) continue;
  let f = 0;
  if (def.solid) f |= FLAG_SOLID;
  if (def.transparent) f |= FLAG_TRANSPARENT;
  if (def.liquid) f |= FLAG_LIQUID;
  if (def.emissive) f |= FLAG_EMISSIVE;
  if (def.cross) f |= FLAG_CROSS;
  if (def.needsSupport) f |= FLAG_SUPPORT;
  if (def.gravity) f |= FLAG_GRAVITY;
  if (def.customMesh || def.cross || id === BLOCK.TORCH) f |= FLAG_CUSTOM;
  BLOCK_FLAGS[id] = f;
  if (def.textures) {
    TEX_TOP_LUT[id] = def.textures.top;
    TEX_BOT_LUT[id] = def.textures.bottom;
    TEX_SIDE_LUT[id] = def.textures.side;
  }
}

export function isBlockSolid(id) {
  return (BLOCK_FLAGS[id] & FLAG_SOLID) !== 0;
}

export function isBlockTransparent(id) {
  return (BLOCK_FLAGS[id] & FLAG_TRANSPARENT) !== 0;
}

export function isBlockLiquid(id) {
  return (BLOCK_FLAGS[id] & FLAG_LIQUID) !== 0;
}

export function isBlockEmissive(id) {
  return (BLOCK_FLAGS[id] & FLAG_EMISSIVE) !== 0;
}

export function isBlockCross(id) {
  return (BLOCK_FLAGS[id] & FLAG_CROSS) !== 0;
}

export function blockNeedsSupport(id) {
  return (BLOCK_FLAGS[id] & FLAG_SUPPORT) !== 0;
}

export function hasBlockGravity(id) {
  return (BLOCK_FLAGS[id] & FLAG_GRAVITY) !== 0;
}

export function isBlockCustomMesh(id) {
  return (BLOCK_FLAGS[id] & FLAG_CUSTOM) !== 0;
}

export function getFaceTexture(id, faceDir) {
  if (faceDir === 'top') return TEX_TOP_LUT[id];
  if (faceDir === 'bottom') return TEX_BOT_LUT[id];
  return TEX_SIDE_LUT[id];
}
