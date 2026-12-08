// Unified Item, Tool, Food, Block Hardness & Drop System + Procedural Pixel-Art Item Icons
import { BLOCK, BLOCK_DEFS, TEX } from '../world/blocks.js';

export const ITEM = {
  // Materials (100+)
  STICK: 101,
  COAL: 102,
  IRON_INGOT: 103,
  DIAMOND: 104,
  WOOL: 105,
  GOLD_INGOT: 106,

  // Food (120+)
  APPLE: 120,
  RAW_PORK: 121,
  COOKED_PORK: 122,
  RAW_BEEF: 123,
  COOKED_BEEF: 124,
  RAW_CHICKEN: 125,
  COOKED_CHICKEN: 126,

  // Vehicles & Buckets (130+)
  BOAT: 130,
  BUCKET: 131,
  WATER_BUCKET: 132,

  // Pickaxes (200+)
  WOOD_PICKAXE: 201,
  STONE_PICKAXE: 202,
  IRON_PICKAXE: 203,
  DIAMOND_PICKAXE: 204,

  // Axes (210+)
  WOOD_AXE: 211,
  STONE_AXE: 212,
  IRON_AXE: 213,
  DIAMOND_AXE: 214,

  // Shovels (220+)
  WOOD_SHOVEL: 221,
  STONE_SHOVEL: 222,
  IRON_SHOVEL: 223,
  DIAMOND_SHOVEL: 224,

  // Swords (230+)
  WOOD_SWORD: 231,
  STONE_SWORD: 232,
  IRON_SWORD: 233,
  DIAMOND_SWORD: 234,
};

export const ITEM_DEFS = {
  // Materials
  [ITEM.STICK]: { id: ITEM.STICK, name: '木棒', category: 'material', maxStack: 64 },
  [ITEM.COAL]: { id: ITEM.COAL, name: '煤炭', category: 'material', maxStack: 64 },
  [ITEM.IRON_INGOT]: { id: ITEM.IRON_INGOT, name: '鐵錠', category: 'material', maxStack: 64 },
  [ITEM.DIAMOND]: { id: ITEM.DIAMOND, name: '鑽石', category: 'material', maxStack: 64 },
  [ITEM.WOOL]: { id: ITEM.WOOL, name: '羊毛', category: 'material', maxStack: 64 },
  [ITEM.GOLD_INGOT]: { id: ITEM.GOLD_INGOT, name: '金錠', category: 'material', maxStack: 64 },

  // Food
  [ITEM.APPLE]: { id: ITEM.APPLE, name: '蘋果', category: 'food', maxStack: 64, food: 4, saturation: 2.4 },
  [ITEM.RAW_PORK]: { id: ITEM.RAW_PORK, name: '生豬肉', category: 'food', maxStack: 64, food: 3, saturation: 1.8 },
  [ITEM.COOKED_PORK]: { id: ITEM.COOKED_PORK, name: '烤豬排', category: 'food', maxStack: 64, food: 8, saturation: 12.8 },
  [ITEM.RAW_BEEF]: { id: ITEM.RAW_BEEF, name: '生牛肉', category: 'food', maxStack: 64, food: 3, saturation: 1.8 },
  [ITEM.COOKED_BEEF]: { id: ITEM.COOKED_BEEF, name: '烤牛排', category: 'food', maxStack: 64, food: 8, saturation: 12.8 },
  [ITEM.RAW_CHICKEN]: { id: ITEM.RAW_CHICKEN, name: '生雞肉', category: 'food', maxStack: 64, food: 2, saturation: 1.2 },
  [ITEM.COOKED_CHICKEN]: { id: ITEM.COOKED_CHICKEN, name: '烤雞肉', category: 'food', maxStack: 64, food: 6, saturation: 7.2 },

  // Vehicles & Buckets
  [ITEM.BOAT]: { id: ITEM.BOAT, name: '橡木船', category: 'boat', maxStack: 1 },
  [ITEM.BUCKET]: { id: ITEM.BUCKET, name: '鐵桶', category: 'bucket', maxStack: 16 },
  [ITEM.WATER_BUCKET]: { id: ITEM.WATER_BUCKET, name: '水桶', category: 'bucket', maxStack: 1 },

  // Pickaxes
  [ITEM.WOOD_PICKAXE]: {
    id: ITEM.WOOD_PICKAXE, name: '木鎬', category: 'tool', toolType: 'pickaxe',
    tier: 1, speed: 2.5, damage: 2, maxDurability: 59, maxStack: 1, matTex: TEX.OAK_PLANKS,
  },
  [ITEM.STONE_PICKAXE]: {
    id: ITEM.STONE_PICKAXE, name: '石鎬', category: 'tool', toolType: 'pickaxe',
    tier: 2, speed: 4.2, damage: 3, maxDurability: 131, maxStack: 1, matTex: TEX.COBBLESTONE,
  },
  [ITEM.IRON_PICKAXE]: {
    id: ITEM.IRON_PICKAXE, name: '鐵鎬', category: 'tool', toolType: 'pickaxe',
    tier: 3, speed: 6.2, damage: 4, maxDurability: 250, maxStack: 1, matTex: TEX.IRON_MAT,
  },
  [ITEM.DIAMOND_PICKAXE]: {
    id: ITEM.DIAMOND_PICKAXE, name: '鑽石鎬', category: 'tool', toolType: 'pickaxe',
    tier: 4, speed: 8.8, damage: 5, maxDurability: 1561, maxStack: 1, matTex: TEX.DIAMOND_MAT,
  },

  // Axes
  [ITEM.WOOD_AXE]: {
    id: ITEM.WOOD_AXE, name: '木斧', category: 'tool', toolType: 'axe',
    tier: 1, speed: 2.5, damage: 4, maxDurability: 59, maxStack: 1, matTex: TEX.OAK_PLANKS,
  },
  [ITEM.STONE_AXE]: {
    id: ITEM.STONE_AXE, name: '石斧', category: 'tool', toolType: 'axe',
    tier: 2, speed: 4.2, damage: 5, maxDurability: 131, maxStack: 1, matTex: TEX.COBBLESTONE,
  },
  [ITEM.IRON_AXE]: {
    id: ITEM.IRON_AXE, name: '鐵斧', category: 'tool', toolType: 'axe',
    tier: 3, speed: 6.2, damage: 6, maxDurability: 250, maxStack: 1, matTex: TEX.IRON_MAT,
  },
  [ITEM.DIAMOND_AXE]: {
    id: ITEM.DIAMOND_AXE, name: '鑽石斧', category: 'tool', toolType: 'axe',
    tier: 4, speed: 8.8, damage: 7, maxDurability: 1561, maxStack: 1, matTex: TEX.DIAMOND_MAT,
  },

  // Shovels
  [ITEM.WOOD_SHOVEL]: {
    id: ITEM.WOOD_SHOVEL, name: '木鏟', category: 'tool', toolType: 'shovel',
    tier: 1, speed: 2.5, damage: 2, maxDurability: 59, maxStack: 1, matTex: TEX.OAK_PLANKS,
  },
  [ITEM.STONE_SHOVEL]: {
    id: ITEM.STONE_SHOVEL, name: '石鏟', category: 'tool', toolType: 'shovel',
    tier: 2, speed: 4.2, damage: 2.5, maxDurability: 131, maxStack: 1, matTex: TEX.COBBLESTONE,
  },
  [ITEM.IRON_SHOVEL]: {
    id: ITEM.IRON_SHOVEL, name: '鐵鏟', category: 'tool', toolType: 'shovel',
    tier: 3, speed: 6.2, damage: 3, maxDurability: 250, maxStack: 1, matTex: TEX.IRON_MAT,
  },
  [ITEM.DIAMOND_SHOVEL]: {
    id: ITEM.DIAMOND_SHOVEL, name: '鑽石鏟', category: 'tool', toolType: 'shovel',
    tier: 4, speed: 8.8, damage: 4, maxDurability: 1561, maxStack: 1, matTex: TEX.DIAMOND_MAT,
  },

  // Swords
  [ITEM.WOOD_SWORD]: {
    id: ITEM.WOOD_SWORD, name: '木劍', category: 'tool', toolType: 'sword',
    tier: 1, speed: 1.5, damage: 5, maxDurability: 59, maxStack: 1, matTex: TEX.OAK_PLANKS,
  },
  [ITEM.STONE_SWORD]: {
    id: ITEM.STONE_SWORD, name: '石劍', category: 'tool', toolType: 'sword',
    tier: 2, speed: 1.5, damage: 6, maxDurability: 131, maxStack: 1, matTex: TEX.COBBLESTONE,
  },
  [ITEM.IRON_SWORD]: {
    id: ITEM.IRON_SWORD, name: '鐵劍', category: 'tool', toolType: 'sword',
    tier: 3, speed: 1.5, damage: 7, maxDurability: 250, maxStack: 1, matTex: TEX.IRON_MAT,
  },
  [ITEM.DIAMOND_SWORD]: {
    id: ITEM.DIAMOND_SWORD, name: '鑽石劍', category: 'tool', toolType: 'sword',
    tier: 4, speed: 1.5, damage: 9, maxDurability: 1561, maxStack: 1, matTex: TEX.DIAMOND_MAT,
  },
};

export const ALL_NON_BLOCK_ITEMS = Object.values(ITEM_DEFS).map((d) => d.id);

// Survival mining hardness, preferred tool, minimum tier, and drops for each block
const BLOCK_MINING = {
  [BLOCK.GRASS]: { hardness: 0.45, tool: 'shovel', drop: BLOCK.DIRT },
  [BLOCK.DIRT]: { hardness: 0.4, tool: 'shovel' },
  [BLOCK.SAND]: { hardness: 0.4, tool: 'shovel' },
  [BLOCK.SNOW]: { hardness: 0.35, tool: 'shovel' },
  [BLOCK.OAK_LEAVES]: { hardness: 0.25, tool: 'axe' }, // Chance to drop Apple handled in getBlockDrops
  [BLOCK.OAK_LOG]: { hardness: 1.35, tool: 'axe' },
  [BLOCK.BIRCH_LOG]: { hardness: 1.35, tool: 'axe' },
  [BLOCK.OAK_PLANKS]: { hardness: 1.2, tool: 'axe' },
  [BLOCK.BOOKSHELF]: { hardness: 1.2, tool: 'axe' },
  [BLOCK.CRAFTING_TABLE]: { hardness: 1.2, tool: 'axe' },
  [BLOCK.BED]: { hardness: 0.35, tool: 'axe' },
  [BLOCK.STONE]: { hardness: 1.8, tool: 'pickaxe', minTier: 1, drop: BLOCK.COBBLESTONE },
  [BLOCK.COBBLESTONE]: { hardness: 2.0, tool: 'pickaxe', minTier: 1 },
  [BLOCK.BRICKS]: { hardness: 2.0, tool: 'pickaxe', minTier: 1 },
  [BLOCK.COAL_ORE]: { hardness: 2.2, tool: 'pickaxe', minTier: 1, drop: ITEM.COAL },
  [BLOCK.IRON_ORE]: { hardness: 2.6, tool: 'pickaxe', minTier: 2 },
  [BLOCK.DIAMOND_ORE]: { hardness: 3.2, tool: 'pickaxe', minTier: 3, drop: ITEM.DIAMOND },
  [BLOCK.GOLD_BLOCK]: { hardness: 2.8, tool: 'pickaxe', minTier: 2 },
  [BLOCK.OBSIDIAN]: { hardness: 8.5, tool: 'pickaxe', minTier: 4 },
  [BLOCK.GLASS]: { hardness: 0.3 },
  [BLOCK.GLOWSTONE]: { hardness: 0.45 },
  [BLOCK.TNT]: { hardness: 0.15 },
  [BLOCK.CACTUS]: { hardness: 0.4 },
  [BLOCK.TALL_GRASS]: { hardness: 0.05 },
  [BLOCK.FLOWER_RED]: { hardness: 0.05 },
  [BLOCK.FLOWER_YELLOW]: { hardness: 0.05 },
  [BLOCK.TORCH]: { hardness: 0.05 },
  [BLOCK.FURNACE]: { hardness: 2.2, tool: 'pickaxe', minTier: 1 },
  [BLOCK.FURNACE_LIT]: { hardness: 2.2, tool: 'pickaxe', minTier: 1, drop: BLOCK.FURNACE },
  [BLOCK.REDSTONE_ORE]: { hardness: 2.8, tool: 'pickaxe', minTier: 3, drop: BLOCK.REDSTONE_WIRE, dropCount: 4 },
  [BLOCK.REDSTONE_WIRE]: { hardness: 0.05 },
  [BLOCK.REDSTONE_TORCH]: { hardness: 0.05 },
  [BLOCK.REDSTONE_TORCH_OFF]: { hardness: 0.05, drop: BLOCK.REDSTONE_TORCH },
  [BLOCK.LEVER_OFF]: { hardness: 0.3 },
  [BLOCK.LEVER_ON]: { hardness: 0.3, drop: BLOCK.LEVER_OFF },
  [BLOCK.REDSTONE_LAMP_OFF]: { hardness: 0.5 },
  [BLOCK.REDSTONE_LAMP_ON]: { hardness: 0.5, drop: BLOCK.REDSTONE_LAMP_OFF },
  [BLOCK.PRESSURE_PLATE]: { hardness: 0.45, tool: 'pickaxe', minTier: 1 },
  [BLOCK.WOOD_DOOR_CLOSED]: { hardness: 1.0, tool: 'axe' },
  [BLOCK.WOOD_DOOR_OPEN]: { hardness: 1.0, tool: 'axe', drop: BLOCK.WOOD_DOOR_CLOSED },
  [BLOCK.WOOD_DOOR_TOP_CLOSED]: { hardness: 1.0, tool: 'axe', drop: BLOCK.WOOD_DOOR_CLOSED },
  [BLOCK.WOOD_DOOR_TOP_OPEN]: { hardness: 1.0, tool: 'axe', drop: BLOCK.WOOD_DOOR_CLOSED },
  [BLOCK.BED_HEAD]: { hardness: 0.35, tool: 'axe', drop: BLOCK.BED },
};

export function isBlockItem(id) {
  return id > 0 && id < 100 && !!BLOCK_DEFS[id];
}

export function isTool(id) {
  return ITEM_DEFS[id]?.category === 'tool';
}

export function isFood(id) {
  return ITEM_DEFS[id]?.category === 'food';
}

export function getItemDef(id) {
  if (!id) return null;
  if (ITEM_DEFS[id]) return ITEM_DEFS[id];
  if (BLOCK_DEFS[id]) {
    return {
      id,
      name: BLOCK_DEFS[id].name,
      category: 'block',
      maxStack: 64,
      blockDef: BLOCK_DEFS[id],
    };
  }
  return null;
}

export function getAttackDamage(itemId) {
  const def = ITEM_DEFS[itemId];
  return def?.damage || 2;
}

export function isInstantBreakBlock(blockId) {
  const info = BLOCK_MINING[blockId];
  return !!(info && info.hardness <= 0.08);
}

/**
 * Computes survival mining time (seconds) for breaking `blockId` with held `itemId`.
 */
export function getMiningTime(blockId, itemId) {
  const bDef = BLOCK_DEFS[blockId];
  if (!bDef || bDef.breakable === false) return Infinity;
  const info = BLOCK_MINING[blockId] || { hardness: 0.6 };
  const h = info.hardness;
  if (h <= 0.08) return 0.08;

  const tool = ITEM_DEFS[itemId];
  let mult = 1.0;
  if (info.minTier && (!tool || tool.toolType !== info.tool || tool.tier < info.minTier)) {
    // Mining stone/ore without the required pickaxe tier is much slower
    mult = 0.35;
  } else if (tool && tool.category === 'tool' && info.tool && tool.toolType === info.tool) {
    mult = tool.speed;
  }
  return Math.max(0.12, h / mult);
}

/**
 * Returns array of { id, count } dropped when breaking `blockId` with `itemId`.
 */
export function getBlockDrops(blockId, itemId) {
  const info = BLOCK_MINING[blockId];
  if (!info) return [{ id: blockId, count: 1 }];

  // Check minimum tool tier for ores/stone
  if (info.minTier) {
    const tool = ITEM_DEFS[itemId];
    if (!tool || tool.toolType !== info.tool || tool.tier < info.minTier) {
      return [];
    }
  }

  if (blockId === BLOCK.OAK_LEAVES) {
    return Math.random() < 0.22 ? [{ id: ITEM.APPLE, count: 1 }] : [];
  }
  if (blockId === BLOCK.TALL_GRASS) {
    return [];
  }

  const dropId = info.drop || blockId;
  return [{ id: dropId, count: info.dropCount || 1 }];
}

/**
 * Generates crisp 48x48 pixel-art icons (scaled from 16x16 grid) for all non-block items & tools.
 */
export function createItemIcon(itemId) {
  const size = 48;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const px = (x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * 3, y * 3, w * 3, h * 3);
  };

  const woodHandle = '#7a5229';
  const woodDark = '#563618';

  const drawToolHandle = () => {
    for (let i = 0; i < 9; i++) {
      px(3 + i, 12 - i, i % 2 === 0 ? woodHandle : woodDark);
    }
  };

  const matColors = {
    1: ['#b5894b', '#8d6634', '#d1a86b'], // Wood
    2: ['#9aa0a6', '#6f757c', '#c2c8ce'], // Stone
    3: ['#d4dbe3', '#9aa4b0', '#f4f8fc'], // Iron
    4: ['#3fe0d8', '#1ca8a8', '#9cfaf4'], // Diamond
  };

  const def = ITEM_DEFS[itemId];
  if (!def) return '';

  // Tools
  if (def.category === 'tool') {
    const [base, dark, hi] = matColors[def.tier] || matColors[1];

    if (def.toolType === 'pickaxe') {
      drawToolHandle();
      // Curved pickaxe head
      const head = [
        [5, 2, hi], [6, 2, base], [7, 2, base], [8, 2, base], [9, 2, base], [10, 2, hi],
        [4, 3, dark], [5, 3, base], [10, 3, base], [11, 3, base], [12, 3, hi],
        [11, 4, dark], [12, 4, base], [13, 4, base],
        [12, 5, dark], [13, 5, base],
        [13, 6, dark], [13, 7, dark],
      ];
      for (const [x, y, col] of head) px(x, y, col);
      return c.toDataURL();
    }

    if (def.toolType === 'axe') {
      drawToolHandle();
      const head = [
        [8, 2, hi], [9, 2, hi], [10, 2, base], [11, 2, base],
        [7, 3, hi], [8, 3, base], [9, 3, base], [10, 3, base], [11, 3, dark], [12, 3, base],
        [7, 4, base], [8, 4, base], [9, 4, dark], [11, 4, dark], [12, 4, dark],
        [8, 5, dark], [9, 5, dark], [12, 5, dark],
        [12, 6, dark],
      ];
      for (const [x, y, col] of head) px(x, y, col);
      return c.toDataURL();
    }

    if (def.toolType === 'shovel') {
      drawToolHandle();
      const head = [
        [11, 2, hi], [12, 2, hi], [13, 2, base],
        [10, 3, hi], [11, 3, base], [12, 3, base], [13, 3, dark],
        [10, 4, base], [11, 4, base], [12, 4, dark],
        [11, 5, dark],
      ];
      for (const [x, y, col] of head) px(x, y, col);
      return c.toDataURL();
    }

    if (def.toolType === 'sword') {
      // Hilt
      px(3, 12, woodDark); px(4, 11, woodHandle); px(5, 10, woodDark);
      // Crossguard
      px(4, 8, dark); px(5, 9, base); px(6, 10, base); px(7, 11, dark);
      // Diagonal blade
      for (let i = 0; i < 7; i++) {
        px(6 + i, 9 - i, base);
        px(6 + i, 8 - i, hi);
        px(7 + i, 9 - i, dark);
      }
      px(13, 2, hi);
      return c.toDataURL();
    }
  }

  // Materials
  if (itemId === ITEM.STICK) {
    for (let i = 0; i < 10; i++) {
      px(3 + i, 12 - i, i % 2 === 0 ? '#9c6c38' : '#6e4921');
      if (i < 9) px(4 + i, 12 - i, '#7d5428');
    }
    return c.toDataURL();
  }

  if (itemId === ITEM.COAL) {
    const pts = [
      [6, 4, '#22242a'], [7, 4, '#2f323a'], [8, 4, '#22242a'], [9, 4, '#1b1d22'],
      [5, 5, '#2f323a'], [6, 5, '#464a54'], [7, 5, '#3a3e47'], [8, 5, '#25282e'], [9, 5, '#22242a'], [10, 5, '#1b1d22'],
      [4, 6, '#22242a'], [5, 6, '#3a3e47'], [6, 6, '#4c515c'], [7, 6, '#2f323a'], [8, 6, '#25282e'], [9, 6, '#1f2228'], [10, 6, '#22242a'], [11, 6, '#181a1f'],
      [4, 7, '#1b1d22'], [5, 7, '#2f323a'], [6, 7, '#3a3e47'], [7, 7, '#25282e'], [8, 7, '#2f323a'], [9, 7, '#1b1d22'], [10, 7, '#181a1f'], [11, 7, '#14161a'],
      [5, 8, '#1b1d22'], [6, 8, '#25282e'], [7, 8, '#22242a'], [8, 8, '#1b1d22'], [9, 8, '#181a1f'], [10, 8, '#14161a'],
      [6, 9, '#14161a'], [7, 9, '#1b1d22'], [8, 9, '#14161a'], [9, 9, '#14161a'],
    ];
    for (const [x, y, col] of pts) px(x, y, col);
    return c.toDataURL();
  }

  if (itemId === ITEM.IRON_INGOT || itemId === ITEM.GOLD_INGOT) {
    const isGold = itemId === ITEM.GOLD_INGOT;
    const hi = isGold ? '#fff282' : '#f4f8fc';
    const mid = isGold ? '#f5c230' : '#cfd8e3';
    const dark = isGold ? '#b57f14' : '#8592a1';
    px(4, 6, hi, 8, 2);
    px(3, 8, mid, 10, 2);
    px(4, 10, dark, 8, 2);
    px(5, 7, '#ffffff', 3, 1);
    return c.toDataURL();
  }

  if (itemId === ITEM.DIAMOND) {
    px(6, 3, '#a4fffb', 4, 1);
    px(5, 4, '#5bf0e8', 6, 2);
    px(4, 6, '#34d8d0', 8, 3);
    px(5, 9, '#1fb8b4', 6, 2);
    px(6, 11, '#149094', 4, 1);
    px(7, 12, '#0e6f73', 2, 1);
    px(6, 5, '#e8ffff', 2, 2);
    return c.toDataURL();
  }

  if (itemId === ITEM.WOOL) {
    px(4, 4, '#e5e7eb', 8, 8);
    px(5, 3, '#f3f4f6', 6, 10);
    px(3, 5, '#d1d5db', 10, 6);
    px(5, 5, '#ffffff', 4, 4);
    px(9, 9, '#cbd5e1', 3, 2);
    return c.toDataURL();
  }

  // Foods
  if (itemId === ITEM.APPLE) {
    px(8, 2, '#6b4226', 1, 2);
    px(9, 3, '#4ade80', 2, 1);
    px(5, 4, '#dc2626', 6, 1);
    px(4, 5, '#ef4444', 8, 5);
    px(5, 10, '#b91c1c', 6, 2);
    px(6, 12, '#991b1b', 4, 1);
    px(5, 6, '#fca5a5', 2, 2);
    return c.toDataURL();
  }

  if (itemId === ITEM.RAW_PORK || itemId === ITEM.COOKED_PORK ||
      itemId === ITEM.RAW_BEEF || itemId === ITEM.COOKED_BEEF ||
      itemId === ITEM.RAW_CHICKEN || itemId === ITEM.COOKED_CHICKEN) {
    const cooked = itemId === ITEM.COOKED_PORK || itemId === ITEM.COOKED_BEEF || itemId === ITEM.COOKED_CHICKEN;
    const isChicken = itemId === ITEM.RAW_CHICKEN || itemId === ITEM.COOKED_CHICKEN;
    const isBeef = itemId === ITEM.RAW_BEEF || itemId === ITEM.COOKED_BEEF;

    if (isChicken) {
      px(3, 11, '#f3f4f6', 2, 2); // bone
      px(5, 9, '#e5e7eb', 2, 2);
      px(6, 5, cooked ? '#c26d27' : '#f3c1b0', 6, 5);
      px(7, 4, cooked ? '#d98236' : '#fad4c5', 4, 2);
      px(7, 6, cooked ? '#f2a85a' : '#ffe4d9', 2, 2);
      return c.toDataURL();
    }

    const outer = cooked ? (isBeef ? '#5c2e18' : '#8a4c20') : (isBeef ? '#991b1b' : '#e07a7a');
    const inner = cooked ? (isBeef ? '#8c4a27' : '#c47b3d') : (isBeef ? '#dc2626' : '#f4a2a2');
    const fat = cooked ? '#e6b87d' : '#fde2e2';

    px(4, 5, outer, 8, 6);
    px(5, 4, outer, 6, 8);
    px(5, 5, inner, 6, 6);
    px(6, 6, fat, 3, 2);
    px(8, 8, fat, 2, 1);
    return c.toDataURL();
  }

  // Oak Boat (16x16 pixel art hull + oars)
  if (itemId === ITEM.BOAT) {
    // Oars
    px(3, 4, '#7a5229', 2, 1);
    px(4, 5, '#7a5229', 2, 1);
    px(11, 4, '#7a5229', 2, 1);
    px(10, 5, '#7a5229', 2, 1);
    // Hull rim
    px(2, 7, '#a87e45', 12, 2);
    px(3, 7, '#6e4d23', 10, 1); // hollow interior
    // Hull body
    px(3, 9, '#b88d50', 10, 2);
    px(4, 11, '#8c6632', 8, 2);
    px(5, 13, '#6b4b22', 6, 1);
    // Highlight
    px(4, 9, '#d1a86b', 4, 1);
    return c.toDataURL();
  }

  // Iron Bucket & Water Bucket (16x16 pixel art)
  if (itemId === ITEM.BUCKET || itemId === ITEM.WATER_BUCKET) {
    const isWater = itemId === ITEM.WATER_BUCKET;
    // Handle arc
    px(5, 2, '#9ca3af', 6, 1);
    px(4, 3, '#9ca3af', 1, 2);
    px(11, 3, '#9ca3af', 1, 2);
    // Rim & body
    px(3, 5, '#e5e7eb', 10, 2);
    px(4, 7, '#cbd5e1', 8, 4);
    px(5, 11, '#94a3b8', 6, 2);
    px(6, 13, '#64748b', 4, 1);
    // Shading & shine
    px(5, 7, '#f8fafc', 2, 3);
    px(10, 7, '#64748b', 2, 3);
    // Water fill at rim
    if (isWater) {
      px(4, 5, '#2563eb', 8, 2);
      px(5, 5, '#60a5fa', 4, 1);
      px(7, 7, '#3b82f6', 2, 2);
    } else {
      px(4, 5, '#475569', 8, 1);
    }
    return c.toDataURL();
  }

  return c.toDataURL();
}
