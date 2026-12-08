// Minecraft-style 2x2 & 3x3 Crafting System + Recipe Book Matcher
import { BLOCK } from '../world/blocks.js';
import { ITEM } from './items.js';

const P = BLOCK.OAK_PLANKS;
const S = ITEM.STICK;
const C = BLOCK.COBBLESTONE;
const I = ITEM.IRON_INGOT;
const D = ITEM.DIAMOND;
const W = ITEM.WOOL;
const COAL = ITEM.COAL;

/**
 * Shaped recipes use `pattern` (array of rows with item IDs or 0 for empty).
 * Shapeless recipes use `ingredients` (array of item IDs).
 * `gridSize` is the minimum grid required (2 for inventory 2x2, 3 for Crafting Table 3x3).
 */
export const RECIPES = [
  // --- Basic 2x2 Recipes (Inventory or Crafting Table) ---
  {
    id: 'planks_oak',
    name: '橡木木材',
    gridSize: 2,
    shapeless: true,
    ingredients: [BLOCK.OAK_LOG],
    output: { id: BLOCK.OAK_PLANKS, count: 4 },
  },
  {
    id: 'planks_birch',
    name: '樺木木材',
    gridSize: 2,
    shapeless: true,
    ingredients: [BLOCK.BIRCH_LOG],
    output: { id: BLOCK.OAK_PLANKS, count: 4 },
  },
  {
    id: 'sticks',
    name: '木棒',
    gridSize: 2,
    pattern: [
      [P],
      [P],
    ],
    output: { id: ITEM.STICK, count: 4 },
  },
  {
    id: 'crafting_table',
    name: '工作台',
    gridSize: 2,
    pattern: [
      [P, P],
      [P, P],
    ],
    output: { id: BLOCK.CRAFTING_TABLE, count: 1 },
  },
  {
    id: 'torches',
    name: '火把',
    gridSize: 2,
    pattern: [
      [COAL],
      [S],
    ],
    output: { id: BLOCK.TORCH, count: 4 },
  },
  {
    id: 'iron_ingot',
    name: '冶煉鐵錠',
    gridSize: 2,
    shapeless: true,
    ingredients: [BLOCK.IRON_ORE, COAL],
    output: { id: ITEM.IRON_INGOT, count: 2 },
  },
  {
    id: 'glass_smelt',
    name: '燒製玻璃',
    gridSize: 2,
    shapeless: true,
    ingredients: [BLOCK.SAND, COAL],
    output: { id: BLOCK.GLASS, count: 2 },
  },
  {
    id: 'cooked_pork',
    name: '烤豬排',
    gridSize: 2,
    shapeless: true,
    ingredients: [ITEM.RAW_PORK, COAL],
    output: { id: ITEM.COOKED_PORK, count: 1 },
  },
  {
    id: 'cooked_beef',
    name: '烤牛排',
    gridSize: 2,
    shapeless: true,
    ingredients: [ITEM.RAW_BEEF, COAL],
    output: { id: ITEM.COOKED_BEEF, count: 1 },
  },
  {
    id: 'cooked_chicken',
    name: '烤雞肉',
    gridSize: 2,
    shapeless: true,
    ingredients: [ITEM.RAW_CHICKEN, COAL],
    output: { id: ITEM.COOKED_CHICKEN, count: 1 },
  },
  {
    id: 'bricks',
    name: '紅磚',
    gridSize: 2,
    pattern: [
      [C, C],
      [C, C],
    ],
    output: { id: BLOCK.BRICKS, count: 4 },
  },

  // --- 3x3 Tools: Pickaxes ---
  {
    id: 'wood_pickaxe', name: '木鎬', gridSize: 3,
    pattern: [[P, P, P], [0, S, 0], [0, S, 0]],
    output: { id: ITEM.WOOD_PICKAXE, count: 1 },
  },
  {
    id: 'stone_pickaxe', name: '石鎬', gridSize: 3,
    pattern: [[C, C, C], [0, S, 0], [0, S, 0]],
    output: { id: ITEM.STONE_PICKAXE, count: 1 },
  },
  {
    id: 'iron_pickaxe', name: '鐵鎬', gridSize: 3,
    pattern: [[I, I, I], [0, S, 0], [0, S, 0]],
    output: { id: ITEM.IRON_PICKAXE, count: 1 },
  },
  {
    id: 'diamond_pickaxe', name: '鑽石鎬', gridSize: 3,
    pattern: [[D, D, D], [0, S, 0], [0, S, 0]],
    output: { id: ITEM.DIAMOND_PICKAXE, count: 1 },
  },

  // --- 3x3 Tools: Axes ---
  {
    id: 'wood_axe', name: '木斧', gridSize: 3,
    pattern: [[P, P], [P, S], [0, S]],
    output: { id: ITEM.WOOD_AXE, count: 1 },
  },
  {
    id: 'stone_axe', name: '石斧', gridSize: 3,
    pattern: [[C, C], [C, S], [0, S]],
    output: { id: ITEM.STONE_AXE, count: 1 },
  },
  {
    id: 'iron_axe', name: '鐵斧', gridSize: 3,
    pattern: [[I, I], [I, S], [0, S]],
    output: { id: ITEM.IRON_AXE, count: 1 },
  },
  {
    id: 'diamond_axe', name: '鑽石斧', gridSize: 3,
    pattern: [[D, D], [D, S], [0, S]],
    output: { id: ITEM.DIAMOND_AXE, count: 1 },
  },

  // --- 3x3 Tools: Shovels ---
  {
    id: 'wood_shovel', name: '木鏟', gridSize: 3,
    pattern: [[P], [S], [S]],
    output: { id: ITEM.WOOD_SHOVEL, count: 1 },
  },
  {
    id: 'stone_shovel', name: '石鏟', gridSize: 3,
    pattern: [[C], [S], [S]],
    output: { id: ITEM.STONE_SHOVEL, count: 1 },
  },
  {
    id: 'iron_shovel', name: '鐵鏟', gridSize: 3,
    pattern: [[I], [S], [S]],
    output: { id: ITEM.IRON_SHOVEL, count: 1 },
  },
  {
    id: 'diamond_shovel', name: '鑽石鏟', gridSize: 3,
    pattern: [[D], [S], [S]],
    output: { id: ITEM.DIAMOND_SHOVEL, count: 1 },
  },

  // --- 3x3 Weapons: Swords ---
  {
    id: 'wood_sword', name: '木劍', gridSize: 3,
    pattern: [[P], [P], [S]],
    output: { id: ITEM.WOOD_SWORD, count: 1 },
  },
  {
    id: 'stone_sword', name: '石劍', gridSize: 3,
    pattern: [[C], [C], [S]],
    output: { id: ITEM.STONE_SWORD, count: 1 },
  },
  {
    id: 'iron_sword', name: '鐵劍', gridSize: 3,
    pattern: [[I], [I], [S]],
    output: { id: ITEM.IRON_SWORD, count: 1 },
  },
  {
    id: 'diamond_sword', name: '鑽石劍', gridSize: 3,
    pattern: [[D], [D], [S]],
    output: { id: ITEM.DIAMOND_SWORD, count: 1 },
  },

  // --- 3x3 Utility & Building ---
  {
    id: 'bucket', name: '鐵桶', gridSize: 3,
    pattern: [[I, 0, I], [0, I, 0]],
    output: { id: ITEM.BUCKET, count: 1 },
  },
  {
    id: 'boat', name: '橡木船', gridSize: 3,
    pattern: [[P, 0, P], [P, P, P]],
    output: { id: ITEM.BOAT, count: 1 },
  },
  {
    id: 'bed', name: '床', gridSize: 3,
    pattern: [[W, W, W], [P, P, P]],
    output: { id: BLOCK.BED, count: 1 },
  },
  {
    id: 'bookshelf', name: '書櫃', gridSize: 3,
    pattern: [[P, P, P], [S, S, S], [P, P, P]],
    output: { id: BLOCK.BOOKSHELF, count: 1 },
  },
  {
    id: 'tnt', name: 'TNT 炸藥', gridSize: 3,
    pattern: [[COAL, BLOCK.SAND, COAL], [BLOCK.SAND, COAL, BLOCK.SAND], [COAL, BLOCK.SAND, COAL]],
    output: { id: BLOCK.TNT, count: 1 },
  },
  {
    id: 'glowstone', name: '螢光石', gridSize: 3,
    pattern: [[0, BLOCK.TORCH, 0], [BLOCK.TORCH, BLOCK.GLASS, BLOCK.TORCH], [0, BLOCK.TORCH, 0]],
    output: { id: BLOCK.GLOWSTONE, count: 1 },
  },
  {
    id: 'gold_ingots', name: '黃金錠', gridSize: 2,
    shapeless: true,
    ingredients: [BLOCK.GOLD_BLOCK],
    output: { id: ITEM.GOLD_INGOT, count: 9 },
  },
  {
    id: 'gold_block', name: '黃金磚', gridSize: 3,
    pattern: [[ITEM.GOLD_INGOT, ITEM.GOLD_INGOT, ITEM.GOLD_INGOT], [ITEM.GOLD_INGOT, ITEM.GOLD_INGOT, ITEM.GOLD_INGOT], [ITEM.GOLD_INGOT, ITEM.GOLD_INGOT, ITEM.GOLD_INGOT]],
    output: { id: BLOCK.GOLD_BLOCK, count: 1 },
  },
  // --- Furnace & Redstone Components ---
  {
    id: 'furnace', name: '熔爐', gridSize: 3,
    pattern: [[C, C, C], [C, 0, C], [C, C, C]],
    output: { id: BLOCK.FURNACE, count: 1 },
  },
  {
    id: 'redstone_torch', name: '紅石火把', gridSize: 2,
    pattern: [[BLOCK.REDSTONE_WIRE], [S]],
    output: { id: BLOCK.REDSTONE_TORCH, count: 2 },
  },
  {
    id: 'lever', name: '拉桿', gridSize: 2,
    pattern: [[S], [C]],
    output: { id: BLOCK.LEVER_OFF, count: 1 },
  },
  {
    id: 'pressure_plate', name: '石質壓力板', gridSize: 2,
    pattern: [[BLOCK.STONE, BLOCK.STONE]],
    output: { id: BLOCK.PRESSURE_PLATE, count: 1 },
  },
  {
    id: 'redstone_lamp', name: '紅石燈', gridSize: 3,
    pattern: [[0, BLOCK.REDSTONE_WIRE, 0], [BLOCK.REDSTONE_WIRE, BLOCK.GLOWSTONE, BLOCK.REDSTONE_WIRE], [0, BLOCK.REDSTONE_WIRE, 0]],
    output: { id: BLOCK.REDSTONE_LAMP_OFF, count: 1 },
  },
  {
    id: 'wood_door', name: '橡木門', gridSize: 3,
    pattern: [[P, P], [P, P], [P, P]],
    output: { id: BLOCK.WOOD_DOOR_CLOSED, count: 3 },
  },
];

/**
 * Returns required ingredient count map { [itemId]: count } for a recipe.
 */
export function getRecipeRequirements(recipe) {
  const req = {};
  if (recipe.shapeless) {
    for (const id of recipe.ingredients) {
      req[id] = (req[id] || 0) + 1;
    }
  } else {
    for (const row of recipe.pattern) {
      for (const id of row) {
        if (id) req[id] = (req[id] || 0) + 1;
      }
    }
  }
  return req;
}

/**
 * Trims empty outer rows & columns of a crafting grid so shaped recipes match anywhere in the grid.
 */
function trimGrid(grid, size) {
  let minR = size, maxR = -1, minC = size, maxC = -1;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const slot = grid[r * size + c];
      if (slot && slot.id) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }
  if (maxR < 0) return [];
  const out = [];
  for (let r = minR; r <= maxR; r++) {
    const row = [];
    for (let c = minC; c <= maxC; c++) {
      const slot = grid[r * size + c];
      row.push(slot && slot.id ? slot.id : 0);
    }
    out.push(row);
  }
  return out;
}

function patternsEqual(a, b, mirror = false) {
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    if (a[r].length !== b[r].length) return false;
    const cols = a[r].length;
    for (let c = 0; c < cols; c++) {
      const bc = mirror ? (cols - 1 - c) : c;
      if (a[r][c] !== b[r][bc]) return false;
    }
  }
  return true;
}

/**
 * Matches a crafting grid (array of length gridSize*gridSize) to a recipe.
 * Returns the matched recipe or null.
 */
export function matchCraftingGrid(grid, gridSize) {
  const flatItems = [];
  for (let i = 0; i < gridSize * gridSize; i++) {
    if (grid[i] && grid[i].id) flatItems.push(grid[i].id);
  }
  if (flatItems.length === 0) return null;

  const trimmed = trimGrid(grid, gridSize);

  for (const recipe of RECIPES) {
    if (recipe.gridSize > gridSize) continue;
    if (recipe.shapeless) {
      if (flatItems.length !== recipe.ingredients.length) continue;
      const a = [...flatItems].sort((x, y) => x - y);
      const b = [...recipe.ingredients].sort((x, y) => x - y);
      let ok = true;
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) { ok = false; break; }
      }
      if (ok) return recipe;
    } else {
      if (patternsEqual(trimmed, recipe.pattern, false) || patternsEqual(trimmed, recipe.pattern, true)) {
        return recipe;
      }
    }
  }
  return null;
}

export function getAvailableRecipes(gridSize) {
  return RECIPES.filter((r) => r.gridSize <= gridSize);
}
