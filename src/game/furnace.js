// Authentic Minecraft-style Furnace Smelting System (background ticking, fuel values, smelting recipes & persistence)
import { BLOCK } from '../world/blocks.js';
import { ITEM, getItemDef } from './items.js';
import { createStack } from './inventory.js';

const FURNACE_STORAGE_PREFIX = 'webgpu_craft_furnaces_v1_';
export const SMELT_DURATION = 4.5; // Seconds per item (snappy & rewarding)

export const SMELT_RECIPES = {
  [BLOCK.IRON_ORE]:     { id: ITEM.IRON_INGOT, count: 1 },
  [BLOCK.COBBLESTONE]:  { id: BLOCK.STONE, count: 1 },
  [BLOCK.SAND]:         { id: BLOCK.GLASS, count: 1 },
  [BLOCK.DIRT]:         { id: BLOCK.BRICKS, count: 1 },
  [BLOCK.OAK_LOG]:      { id: ITEM.COAL, count: 1 },
  [BLOCK.BIRCH_LOG]:    { id: ITEM.COAL, count: 1 },
  [BLOCK.REDSTONE_ORE]: { id: BLOCK.REDSTONE_WIRE, count: 4 },
  [ITEM.RAW_PORK]:      { id: ITEM.COOKED_PORK, count: 1 },
  [ITEM.RAW_BEEF]:      { id: ITEM.COOKED_BEEF, count: 1 },
  [ITEM.RAW_CHICKEN]:   { id: ITEM.COOKED_CHICKEN, count: 1 },
};

export const FUEL_BURN_TIMES = {
  [ITEM.COAL]:            SMELT_DURATION * 8, // 8 items
  [BLOCK.OAK_LOG]:        SMELT_DURATION * 2, // 2 items
  [BLOCK.BIRCH_LOG]:      SMELT_DURATION * 2,
  [BLOCK.OAK_PLANKS]:     SMELT_DURATION * 2,
  [BLOCK.BOOKSHELF]:      SMELT_DURATION * 2,
  [BLOCK.CRAFTING_TABLE]: SMELT_DURATION * 2,
  [ITEM.STICK]:           SMELT_DURATION * 1, // 1 item
};

export function getSmeltResult(itemId) {
  return SMELT_RECIPES[itemId] || null;
}

export function getFuelBurnTime(itemId) {
  return FUEL_BURN_TIMES[itemId] || 0;
}

export class FurnaceManager {
  constructor(seed, storage = null) {
    this.seed = seed;
    this.storage = storage;
    this.storageKey = FURNACE_STORAGE_PREFIX + seed;
    this.furnaces = new Map(); // "x,y,z" -> state
    this._saveTimer = null;
    this.onChange = null;
    this.load();
  }

  setSeed(seed) {
    this.seed = seed;
    this.storageKey = FURNACE_STORAGE_PREFIX + seed;
    this.furnaces.clear();
    this.load();
  }

  key(x, y, z) {
    return `${x},${y},${z}`;
  }

  getOrCreate(x, y, z) {
    const k = this.key(x, y, z);
    let f = this.furnaces.get(k);
    if (!f) {
      f = {
        x, y, z,
        input: null,
        fuel: null,
        output: null,
        burnTime: 0,
        burnTotal: 0,
        cookTime: 0,
        cookTotal: SMELT_DURATION,
      };
      this.furnaces.set(k, f);
    }
    return f;
  }

  removeFurnace(x, y, z) {
    const k = this.key(x, y, z);
    const f = this.furnaces.get(k);
    if (!f) return [];
    this.furnaces.delete(k);
    this.scheduleSave();
    const drops = [];
    if (f.input && f.input.count > 0) drops.push({ id: f.input.id, count: f.input.count });
    if (f.fuel && f.fuel.count > 0) drops.push({ id: f.fuel.id, count: f.fuel.count });
    if (f.output && f.output.count > 0) drops.push({ id: f.output.id, count: f.output.count });
    return drops;
  }

  canSmelt(f) {
    if (!f.input || f.input.count <= 0) return false;
    const res = getSmeltResult(f.input.id);
    if (!res) return false;
    if (!f.output) return true;
    if (f.output.id !== res.id) return false;
    const maxStack = getItemDef(res.id)?.maxStack || 64;
    return f.output.count + res.count <= maxStack;
  }

  update(dt, world) {
    if (this.furnaces.size === 0) return false;
    const step = Math.min(dt, 0.1);
    let stateChanged = false;

    for (const [k, f] of this.furnaces) {
      // Skip unloaded chunks (preserve furnace state cleanly)
      const chunk = world.getChunk(f.x >> 4, f.z >> 4);
      if (!chunk) continue;

      const curBlock = world.getBlock(f.x, f.y, f.z);
      if (curBlock !== BLOCK.FURNACE && curBlock !== BLOCK.FURNACE_LIT) {
        this.furnaces.delete(k);
        continue;
      }

      const wasLit = f.burnTime > 0;
      const canCook = this.canSmelt(f);

      if (f.burnTime > 0) {
        f.burnTime = Math.max(0, f.burnTime - step);
      }

      // Auto-ignite next fuel item if needed and input is smeltable
      if (f.burnTime <= 0 && canCook && f.fuel && f.fuel.count > 0) {
        const fuelDur = getFuelBurnTime(f.fuel.id);
        if (fuelDur > 0) {
          f.burnTime = fuelDur;
          f.burnTotal = fuelDur;
          f.fuel.count -= 1;
          if (f.fuel.count <= 0) f.fuel = null;
          stateChanged = true;
          this.scheduleSave();
        }
      }

      if (f.burnTime > 0 && canCook) {
        f.cookTime += step;
        if (f.cookTime >= f.cookTotal) {
          f.cookTime = 0;
          const res = getSmeltResult(f.input.id);
          f.input.count -= 1;
          if (f.input.count <= 0) f.input = null;
          if (!f.output) {
            f.output = createStack(res.id, res.count);
          } else {
            f.output.count += res.count;
          }
          stateChanged = true;
          this.scheduleSave();
        }
      } else {
        if (f.cookTime > 0) {
          f.cookTime = Math.max(0, f.cookTime - step * 2.0);
        }
      }

      const isLit = f.burnTime > 0;
      if (isLit !== wasLit || (isLit && curBlock !== BLOCK.FURNACE_LIT) || (!isLit && curBlock !== BLOCK.FURNACE)) {
        world._setBlockInternal(f.x, f.y, f.z, isLit ? BLOCK.FURNACE_LIT : BLOCK.FURNACE);
        stateChanged = true;
      }
    }

    if (stateChanged) {
      this.onChange?.();
    }
    return stateChanged;
  }

  scheduleSave() {
    if (this.storage && !this.storage.isAllowed()) return;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.save();
    }, 400);
  }

  save() {
    if (this.storage && !this.storage.isAllowed()) return false;
    try {
      const list = [];
      for (const f of this.furnaces.values()) {
        if (f.input || f.fuel || f.output || f.burnTime > 0) {
          list.push(f);
        }
      }
      localStorage.setItem(this.storageKey, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  load() {
    if (this.storage && !this.storage.isAllowed()) return false;
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return false;
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return false;
      for (const f of list) {
        if (f && typeof f.x === 'number' && typeof f.y === 'number' && typeof f.z === 'number') {
          this.furnaces.set(this.key(f.x, f.y, f.z), {
            x: f.x, y: f.y, z: f.z,
            input: f.input || null,
            fuel: f.fuel || null,
            output: f.output || null,
            burnTime: f.burnTime || 0,
            burnTotal: f.burnTotal || 0,
            cookTime: f.cookTime || 0,
            cookTotal: SMELT_DURATION,
          });
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  resetStorage() {
    this.furnaces.clear();
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore
    }
  }
}
