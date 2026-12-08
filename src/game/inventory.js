// 36-Slot Survival Inventory (0..8 Hotbar, 9..35 Backpack) with Stacking, Durability & Persistence
import { BLOCK } from '../world/blocks.js';
import { ITEM, getItemDef, isTool } from './items.js';

export const HOTBAR_SIZE = 9;
export const BACKPACK_SIZE = 27;
export const INVENTORY_SIZE = HOTBAR_SIZE + BACKPACK_SIZE;

const INV_STORAGE_PREFIX = 'webgpu_craft_inv_v1_';

export function createStack(id, count = 1, durability = null) {
  const def = getItemDef(id);
  if (!def) return null;
  if (isTool(id)) {
    const maxDur = def.maxDurability || 60;
    return {
      id,
      count: 1,
      durability: durability !== null ? Math.max(0, Math.min(maxDur, durability)) : maxDur,
      maxDurability: maxDur,
    };
  }
  return {
    id,
    count: Math.max(1, Math.min(def.maxStack || 64, count)),
  };
}

export class Inventory {
  constructor(seed, storage = null) {
    this.slots = new Array(INVENTORY_SIZE).fill(null);
    this.activeSlot = 0;
    this.seed = seed;
    this.storage = storage;
    this.storageKey = INV_STORAGE_PREFIX + seed;
    this._saveTimer = null;
    this.onChange = null;

    if (!this.load()) {
      this.giveStarterKit();
    }
  }

  setSeed(seed) {
    this.seed = seed;
    this.storageKey = INV_STORAGE_PREFIX + seed;
    if (!this.load()) {
      this.giveStarterKit();
    }
    this.notify();
  }

  giveStarterKit() {
    this.slots.fill(null);
    this.slots[0] = createStack(ITEM.WOOD_PICKAXE, 1);
    this.slots[1] = createStack(ITEM.WOOD_AXE, 1);
    this.slots[2] = createStack(ITEM.WOOD_SWORD, 1);
    this.slots[3] = createStack(ITEM.APPLE, 6);
    this.slots[4] = createStack(BLOCK.OAK_PLANKS, 16);
    this.slots[5] = createStack(BLOCK.COBBLESTONE, 12);
    this.slots[6] = createStack(BLOCK.TORCH, 8);
    this.slots[7] = createStack(BLOCK.CRAFTING_TABLE, 1);
    this.slots[8] = createStack(BLOCK.BED, 1);
    this.slots[9] = createStack(ITEM.BOAT, 1);
    this.slots[10] = createStack(ITEM.WATER_BUCKET, 1);
    this.slots[11] = createStack(ITEM.WATER_BUCKET, 1);
    this.slots[12] = createStack(BLOCK.FURNACE, 1);
    this.slots[13] = createStack(BLOCK.REDSTONE_WIRE, 16);
    this.slots[14] = createStack(BLOCK.LEVER_OFF, 2);
    this.slots[15] = createStack(BLOCK.REDSTONE_LAMP_OFF, 2);
    this.slots[16] = createStack(BLOCK.PRESSURE_PLATE, 2);
    this.slots[17] = createStack(BLOCK.WOOD_DOOR_CLOSED, 2);
    this.slots[18] = createStack(BLOCK.SAND, 16);
    this.slots[19] = createStack(ITEM.COAL, 8);
    this.slots[20] = createStack(BLOCK.IRON_ORE, 4);
    this.activeSlot = 0;
    this.scheduleSave();
  }

  notify() {
    this.scheduleSave();
    this.onChange?.();
  }

  getSlot(idx) {
    return this.slots[idx] || null;
  }

  setSlot(idx, stack) {
    this.slots[idx] = stack && stack.count > 0 ? stack : null;
    this.notify();
  }

  getSelectedSlot() {
    return this.slots[this.activeSlot] || null;
  }

  getSelectedItemId() {
    return this.slots[this.activeSlot]?.id || 0;
  }

  selectSlot(idx) {
    const next = ((idx % HOTBAR_SIZE) + HOTBAR_SIZE) % HOTBAR_SIZE;
    const changed = next !== this.activeSlot;
    this.activeSlot = next;
    return changed;
  }

  /**
   * Pure check whether `count` of `id` can completely fit in the inventory without mutating slots.
   */
  canFitItem(id, count = 1) {
    const def = getItemDef(id);
    if (!def || count <= 0) return true;
    let remaining = count;
    const maxStack = def.maxStack || 64;

    if (!isTool(id)) {
      for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
        const s = this.slots[i];
        if (s && s.id === id && s.count < maxStack) {
          remaining -= Math.min(remaining, maxStack - s.count);
        }
      }
    }
    for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
      if (!this.slots[i]) {
        remaining -= isTool(id) ? 1 : Math.min(remaining, maxStack);
      }
    }
    return remaining <= 0;
  }

  /**
   * Checks whether `count` of `id` can fit after consuming `reqMap` ingredients.
   */
  canFitAfterConsume(reqMap, outId, outCount) {
    const def = getItemDef(outId);
    if (!def || outCount <= 0) return true;
    const simCounts = this.slots.map((s) => (s ? { id: s.id, count: s.count } : null));
    for (const [idStr, needed] of Object.entries(reqMap)) {
      let rem = needed;
      const targetId = Number(idStr);
      for (let i = INVENTORY_SIZE - 1; i >= 0 && rem > 0; i--) {
        const s = simCounts[i];
        if (s && s.id === targetId) {
          const take = Math.min(rem, s.count);
          s.count -= take;
          rem -= take;
          if (s.count <= 0) simCounts[i] = null;
        }
      }
      if (rem > 0) return false;
    }
    let remaining = outCount;
    const maxStack = def.maxStack || 64;
    if (!isTool(outId)) {
      for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
        const s = simCounts[i];
        if (s && s.id === outId && s.count < maxStack) {
          remaining -= Math.min(remaining, maxStack - s.count);
        }
      }
    }
    for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
      if (!simCounts[i]) {
        remaining -= isTool(outId) ? 1 : Math.min(remaining, maxStack);
      }
    }
    return remaining <= 0;
  }

  /**
   * Adds `count` of `id` into inventory (merges into existing stacks first, then empty slots).
   * Returns leftover count that could not fit.
   */
  addItem(id, count = 1, durability = null) {
    const def = getItemDef(id);
    if (!def || count <= 0) return count;

    let remaining = count;
    const maxStack = def.maxStack || 64;

    if (!isTool(id)) {
      // 1. Merge into existing stacks (hotbar first, then backpack)
      for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
        const s = this.slots[i];
        if (s && s.id === id && s.count < maxStack) {
          const add = Math.min(remaining, maxStack - s.count);
          s.count += add;
          remaining -= add;
        }
      }
    }

    // 2. Fill empty slots (hotbar first, then backpack)
    for (let i = 0; i < INVENTORY_SIZE && remaining > 0; i++) {
      if (!this.slots[i]) {
        const add = isTool(id) ? 1 : Math.min(remaining, maxStack);
        this.slots[i] = createStack(id, add, durability);
        remaining -= add;
      }
    }

    if (remaining !== count) {
      this.notify();
    }
    return remaining;
  }

  /**
   * Consumes `amount` from a specific slot. Returns true if consumed.
   */
  consumeSlot(idx, amount = 1) {
    const s = this.slots[idx];
    if (!s || s.count < amount) return false;
    s.count -= amount;
    if (s.count <= 0) {
      this.slots[idx] = null;
    }
    this.notify();
    return true;
  }

  /**
   * Reduces durability of a tool in `idx` by `amount`.
   * Returns { damaged: boolean, broken: boolean, itemName: string }.
   */
  damageTool(idx, amount = 1) {
    const s = this.slots[idx];
    if (!s || !isTool(s.id)) return { damaged: false, broken: false, itemName: '' };
    const def = getItemDef(s.id);
    s.durability = Math.max(0, (s.durability ?? s.maxDurability) - amount);
    if (s.durability <= 0) {
      this.slots[idx] = null;
      this.notify();
      return { damaged: true, broken: true, itemName: def?.name || '工具' };
    }
    this.notify();
    return { damaged: true, broken: false, itemName: def?.name || '工具' };
  }

  countItem(id) {
    let total = 0;
    for (let i = 0; i < INVENTORY_SIZE; i++) {
      if (this.slots[i]?.id === id) total += this.slots[i].count;
    }
    return total;
  }

  hasItems(reqMap) {
    for (const [idStr, needed] of Object.entries(reqMap)) {
      if (this.countItem(Number(idStr)) < needed) return false;
    }
    return true;
  }

  consumeItems(reqMap) {
    if (!this.hasItems(reqMap)) return false;
    for (const [idStr, needed] of Object.entries(reqMap)) {
      let rem = needed;
      const targetId = Number(idStr);
      // Consume from backpack first, then hotbar
      for (let i = INVENTORY_SIZE - 1; i >= 0 && rem > 0; i--) {
        const s = this.slots[i];
        if (s && s.id === targetId) {
          const take = Math.min(rem, s.count);
          s.count -= take;
          rem -= take;
          if (s.count <= 0) this.slots[i] = null;
        }
      }
    }
    this.notify();
    return true;
  }

  scheduleSave() {
    if (this.storage && !this.storage.isAllowed()) return;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.save();
    }, 300);
  }

  save() {
    if (this.storage && !this.storage.isAllowed()) return false;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({
        activeSlot: this.activeSlot,
        slots: this.slots,
      }));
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
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.slots) || parsed.slots.length !== INVENTORY_SIZE) return false;
      this.slots = parsed.slots.map((s) => (s && s.id && s.count > 0 ? s : null));
      this.activeSlot = Math.max(0, Math.min(HOTBAR_SIZE - 1, parsed.activeSlot || 0));
      return true;
    } catch {
      return false;
    }
  }

  resetStorage() {
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore
    }
    this.giveStarterKit();
    this.notify();
  }
}
