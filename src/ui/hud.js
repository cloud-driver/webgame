// HUD: Hotbar, Survival Health/Hunger/Air Bars, Inventory & 2x2/3x3 Crafting Modal, Creative Palette, Death Screen
import { BLOCK_DEFS, PALETTE_BLOCKS } from '../world/blocks.js';
import { createBlockIcon } from '../renderer/atlas.js';
import {
  ALL_NON_BLOCK_ITEMS,
  getItemDef,
  isTool,
  createItemIcon,
} from '../game/items.js';
import { HOTBAR_SIZE, INVENTORY_SIZE, createStack } from '../game/inventory.js';
import {
  matchCraftingGrid,
  getAvailableRecipes,
  getRecipeRequirements,
} from '../game/crafting.js';
import { getSmeltResult, getFuelBurnTime } from '../game/furnace.js';

// Crisp inline SVGs for Health Hearts, Hunger Drumsticks, and Underwater Air Bubbles
const SVG_HEART = (mode) => {
  if (mode === 'full') {
    return `<svg class="stat-icon" viewBox="0 0 16 16"><path fill="#111" d="M2 5h1V3h3v1h1v1h2V4h1V3h3v2h1v4h-1v2h-2v2H9v1H7v-1H5v-2H3V9H2z"/><path fill="#ef4444" d="M3 5h1V4h2v1h1v1h2V5h1V4h2v1h1v3h-1v2h-2v2H9v1H7v-1H5v-2H4V8H3z"/><path fill="#fca5a5" d="M4 5h2v1H4z"/></svg>`;
  }
  if (mode === 'half') {
    return `<svg class="stat-icon" viewBox="0 0 16 16"><path fill="#111" d="M2 5h1V3h3v1h1v1h2V4h1V3h3v2h1v4h-1v2h-2v2H9v1H7v-1H5v-2H3V9H2z"/><path fill="#374151" d="M3 5h1V4h2v1h1v1h2V5h1V4h2v1h1v3h-1v2h-2v2H9v1H7v-1H5v-2H4V8H3z"/><path fill="#ef4444" d="M3 5h1V4h2v1h1v1h1v7H7v-1H5v-2H4V8H3z"/><path fill="#fca5a5" d="M4 5h2v1H4z"/></svg>`;
  }
  return `<svg class="stat-icon" viewBox="0 0 16 16"><path fill="#111" d="M2 5h1V3h3v1h1v1h2V4h1V3h3v2h1v4h-1v2h-2v2H9v1H7v-1H5v-2H3V9H2z"/><path fill="#374151" d="M3 5h1V4h2v1h1v1h2V5h1V4h2v1h1v3h-1v2h-2v2H9v1H7v-1H5v-2H4V8H3z"/></svg>`;
};

const SVG_HUNGER = (mode) => {
  if (mode === 'full') {
    return `<svg class="stat-icon" viewBox="0 0 16 16"><path fill="#111" d="M6 2h5v1h2v2h1v4h-1v2h-2v1H8v1H6v1H4v1H2v-2h1v-2h1V9h1V7h1V4h0z"/><path fill="#d97706" d="M7 3h4v1h1v1h1v3h-1v2h-2v1H8V9H7V7H6V4h1z"/><path fill="#fbbf24" d="M8 4h2v2H8z"/><path fill="#f3f4f6" d="M3 11h2v2H3zM5 9h2v2H5z"/></svg>`;
  }
  if (mode === 'half') {
    return `<svg class="stat-icon" viewBox="0 0 16 16"><path fill="#111" d="M6 2h5v1h2v2h1v4h-1v2h-2v1H8v1H6v1H4v1H2v-2h1v-2h1V9h1V7h1V4h0z"/><path fill="#374151" d="M7 3h4v1h1v1h1v3h-1v2h-2v1H8V9H7V7H6V4h1z"/><path fill="#d97706" d="M7 3h2v8H8V9H7V7H6V4h1z"/><path fill="#f3f4f6" d="M3 11h2v2H3zM5 9h2v2H5z"/></svg>`;
  }
  return `<svg class="stat-icon" viewBox="0 0 16 16"><path fill="#111" d="M6 2h5v1h2v2h1v4h-1v2h-2v1H8v1H6v1H4v1H2v-2h1v-2h1V9h1V7h1V4h0z"/><path fill="#374151" d="M7 3h4v1h1v1h1v3h-1v2h-2v1H8V9H7V7H6V4h1z"/><path fill="#6b7280" d="M3 11h2v2H3zM5 9h2v2H5z"/></svg>`;
};

const SVG_BUBBLE = (full) => full
  ? `<svg class="stat-icon" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#38bdf8" stroke="#0284c7" stroke-width="1.5"/><rect x="5" y="5" width="3" height="2" fill="#e0f2fe"/></svg>`
  : `<svg class="stat-icon" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5" fill="none" stroke="rgba(148,163,184,0.45)" stroke-width="1.2"/></svg>`;

export class HUD {
  constructor(atlasCanvas, inventory, callbacks) {
    this.inventory = inventory;
    this.callbacks = callbacks;
    this.gameMode = 'survival'; // 'survival' | 'creative'
    this.icons = new Map();
    this.inventoryOpen = false;
    this.craftingGridSize = 2; // 2 for E inventory, 3 for Crafting Table
    this.activeFurnace = null; // non-null when interacting with a Furnace block
    this.craftGrid = new Array(9).fill(null);
    this.cursorStack = null;
    this.splitMode = false; // Touch & click split / single-place toggle
    this._suppressInvRender = false;
    this._lastDebugUpdate = 0;
    this.activeInvTab = 'survival'; // 'survival' | 'creative'
    this.debugVisible = true;
    this.toastTimer = null;

    // Cache last status values to avoid unnecessary DOM rebuilds each frame
    this._lastHp = -1;
    this._lastHunger = -1;
    this._lastAir = -1;
    this._lastMode = '';

    // Pre-generate crisp isometric block icons & procedural pixel-art item icons
    for (const id of PALETTE_BLOCKS) {
      this.icons.set(id, createBlockIcon(atlasCanvas, id));
    }
    for (const id of ALL_NON_BLOCK_ITEMS) {
      this.icons.set(id, createItemIcon(id));
    }

    this.elHotbar = document.getElementById('hotbar');
    this.elBlockLabel = document.getElementById('block-label');
    this.elSurvivalBars = document.getElementById('survival-bars');
    this.elHealthBar = document.getElementById('health-bar');
    this.elHungerBar = document.getElementById('hunger-bar');
    this.elAirBar = document.getElementById('air-bar');
    this.elDamageVignette = document.getElementById('damage-vignette');
    this.elMiningWrap = document.getElementById('mining-progress-wrap');
    this.elMiningFill = document.getElementById('mining-progress-fill');

    this.elDebugHud = document.getElementById('debug-hud');
    this.elHudStats = document.getElementById('hud-stats');
    this.elToast = document.getElementById('toast');
    this.elMenu = document.getElementById('menu-overlay');
    this.elInvModal = document.getElementById('inventory-modal');
    this.elInvModeTabs = document.getElementById('inv-mode-tabs');
    this.elBtnSplitMode = document.getElementById('btn-split-mode');
    this.elTabSurvival = document.getElementById('tab-survival-inv');
    this.elTabCreative = document.getElementById('tab-creative-inv');
    this.elSurvivalView = document.getElementById('survival-inv-view');
    this.elCreativeView = document.getElementById('creative-inv-view');
    this.elInvGrid = document.getElementById('inventory-grid');
    this.elCraftGridLabel = document.getElementById('craft-grid-label');
    this.elCraftTopArea = document.getElementById('craft-top-area');
    this.elFurnaceTopArea = document.getElementById('furnace-top-area');
    this.elFurnaceInput = document.getElementById('furnace-input');
    this.elFurnaceFuel = document.getElementById('furnace-fuel');
    this.elFurnaceOutput = document.getElementById('furnace-output');
    this.elFurnaceFlameFill = document.getElementById('furnace-flame-fill');
    this.elFurnaceProgressFill = document.getElementById('furnace-progress-fill');
    this.elFurnaceStatus = document.getElementById('furnace-status-text');
    this.elCraftGrid = document.getElementById('craft-grid');
    this.elCraftOutput = document.getElementById('craft-output');
    this.elRecipeBook = document.getElementById('recipe-book');
    this.elBackpackGrid = document.getElementById('backpack-grid');
    this.elModalHotbarGrid = document.getElementById('modal-hotbar-grid');
    this.elCursorItem = document.getElementById('cursor-item');
    this.elDeathOverlay = document.getElementById('death-overlay');
    this.elDeathReason = document.getElementById('death-reason');
    this.elBtnRespawn = document.getElementById('btn-respawn');

    this.elBtnPlay = document.getElementById('btn-play');
    this.elBtnCloseInv = document.getElementById('btn-close-inv');
    this.elBtnSaveWorld = document.getElementById('btn-save-world');
    this.elBtnReset = document.getElementById('btn-reset-world');

    this.elOptGameMode = document.getElementById('opt-gamemode');
    this.elOptRd = document.getElementById('opt-rd');
    this.elValRd = document.getElementById('val-rd');
    this.elOptFov = document.getElementById('opt-fov');
    this.elValFov = document.getElementById('val-fov');
    this.elOptTimeSpeed = document.getElementById('opt-time-speed');
    this.elOptSound = document.getElementById('opt-sound');
    this.elOptCookieSave = document.getElementById('opt-cookie-save');
    this.elCookieBanner = document.getElementById('cookie-banner');
    this.elBtnCookieAccept = document.getElementById('btn-cookie-accept');
    this.elBtnCookieDecline = document.getElementById('btn-cookie-decline');
    this.elOptSeed = document.getElementById('opt-seed');
    this.elBtnApplySeed = document.getElementById('btn-apply-seed');
    this.elBtnRandomSeed = document.getElementById('btn-random-seed');

    this.inventory.onChange = () => {
      if (this._suppressInvRender) return;
      this.renderHotbar();
      if (this.inventoryOpen) this.renderSurvivalInventory();
      this.callbacks.onSlotChange?.(this.getSelectedBlock());
    };

    this.renderHotbar();
    this.renderCreativePalette();
    this.bindUIEvents();
  }

  get activeSlot() {
    return this.inventory.activeSlot;
  }

  setGameMode(mode) {
    this.gameMode = mode === 'creative' ? 'creative' : 'survival';
    if (this.elOptGameMode) this.elOptGameMode.value = this.gameMode;
    this.elSurvivalBars?.classList.toggle('hidden', this.gameMode === 'creative');
    this.elInvModeTabs?.classList.toggle('hidden', this.gameMode !== 'creative');
    if (this.gameMode === 'survival') {
      this.setInvTab('survival');
    }
    this.renderHotbar();
  }

  setInvTab(tab) {
    this.activeInvTab = tab;
    this.elTabSurvival?.classList.toggle('active', tab === 'survival');
    this.elTabCreative?.classList.toggle('active', tab === 'creative');
    this.elSurvivalView?.classList.toggle('hidden', tab !== 'survival');
    this.elCreativeView?.classList.toggle('hidden', tab !== 'creative');
    if (tab === 'survival') this.renderSurvivalInventory();
  }

  setSeedDisplay(seed) {
    if (this.elOptSeed) {
      this.elOptSeed.value = String(seed);
    }
  }

  getSelectedBlock() {
    return this.inventory.getSelectedItemId();
  }

  getSelectedSlot() {
    return this.inventory.getSelectedSlot();
  }

  selectSlot(idx) {
    const changed = this.inventory.selectSlot(idx);
    this.renderHotbar();
    if (changed) {
      this.callbacks.onSlotChange?.(this.getSelectedBlock());
    }
  }

  pickBlock(blockId) {
    if (!BLOCK_DEFS[blockId] || !this.icons.has(blockId)) return;
    // In survival, switch to existing slot if player owns it; in creative, place into active slot
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      if (this.inventory.slots[i]?.id === blockId) {
        this.selectSlot(i);
        this.showToast(`已選取：${BLOCK_DEFS[blockId].name}`);
        return;
      }
    }
    if (this.gameMode === 'creative') {
      this.inventory.setSlot(this.inventory.activeSlot, createStack(blockId, 64));
      this.showToast(`已選取：${BLOCK_DEFS[blockId].name}`);
    } else {
      // Search backpack and swap to active slot
      for (let i = HOTBAR_SIZE; i < INVENTORY_SIZE; i++) {
        if (this.inventory.slots[i]?.id === blockId) {
          const tmp = this.inventory.slots[this.inventory.activeSlot];
          this.inventory.slots[this.inventory.activeSlot] = this.inventory.slots[i];
          this.inventory.slots[i] = tmp;
          this.inventory.notify();
          this.showToast(`已從背包切換：${BLOCK_DEFS[blockId].name}`);
          return;
        }
      }
    }
  }

  formatSlotInnerHTML(stack, slotNum = null) {
    let html = slotNum !== null ? `<span class="slot-num">${slotNum}</span>` : '';
    if (!stack) return html;
    const icon = this.icons.get(stack.id) || '';
    html += `<img src="${icon}" alt="" />`;
    if (isTool(stack.id) && stack.maxDurability) {
      const ratio = Math.max(0, Math.min(1, (stack.durability ?? stack.maxDurability) / stack.maxDurability));
      if (ratio < 1) {
        const col = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#eab308' : '#ef4444';
        html += `<div class="durability-bar"><div class="durability-fill" style="width:${(ratio * 100).toFixed(0)}%;background:${col};"></div></div>`;
      }
    } else if (stack.count > 1) {
      html += `<span class="slot-count">${stack.count}</span>`;
    }
    return html;
  }

  renderHotbar() {
    this.elHotbar.innerHTML = '';
    for (let idx = 0; idx < HOTBAR_SIZE; idx++) {
      const stack = this.inventory.slots[idx];
      const def = stack ? getItemDef(stack.id) : null;
      const slot = document.createElement('div');
      slot.className = 'hotbar-slot' + (idx === this.inventory.activeSlot ? ' active' : '');
      slot.title = def ? def.name : '';
      slot.innerHTML = this.formatSlotInnerHTML(stack, idx + 1);
      slot.addEventListener('click', () => {
        this.selectSlot(idx);
      });
      this.elHotbar.appendChild(slot);
    }

    const cur = this.inventory.getSelectedSlot();
    if (!cur) {
      this.elBlockLabel.textContent = '空手';
    } else {
      const def = getItemDef(cur.id);
      if (isTool(cur.id) && cur.maxDurability) {
        this.elBlockLabel.textContent = `${def.name}  (${cur.durability}/${cur.maxDurability})`;
      } else {
        this.elBlockLabel.textContent = def ? def.name : '';
      }
    }
  }

  updateSurvivalBars(player) {
    if (this.elDamageVignette) {
      this.elDamageVignette.style.opacity = player.hurtFlash > 0 ? String(Math.min(0.85, player.hurtFlash * 1.9)) : '0';
    }
    if (this.gameMode !== 'survival') return;

    const hp = Math.ceil(player.health);
    const hunger = Math.ceil(player.hunger);
    const air = Math.ceil(player.air);

    if (hp !== this._lastHp) {
      this._lastHp = hp;
      let html = '';
      for (let i = 0; i < 10; i++) {
        const v = hp - i * 2;
        html += SVG_HEART(v >= 2 ? 'full' : v === 1 ? 'half' : 'empty');
      }
      this.elHealthBar.innerHTML = html;
      this.elHealthBar.classList.toggle('low-hp', hp <= 4);
    }

    if (hunger !== this._lastHunger) {
      this._lastHunger = hunger;
      let html = '';
      for (let i = 0; i < 10; i++) {
        const v = hunger - i * 2;
        html += SVG_HUNGER(v >= 2 ? 'full' : v === 1 ? 'half' : 'empty');
      }
      this.elHungerBar.innerHTML = html;
    }

    if (air !== this._lastAir) {
      this._lastAir = air;
      const showAir = air < player.maxAir;
      this.elAirBar.classList.toggle('hidden', !showAir);
      if (showAir) {
        let html = '';
        for (let i = 0; i < 10; i++) {
          html += SVG_BUBBLE(i < air);
        }
        this.elAirBar.innerHTML = html;
      }
    }
  }

  setMiningProgress(progress) {
    if (!this.elMiningWrap || !this.elMiningFill) return;
    if (progress <= 0.01) {
      this.elMiningWrap.classList.add('hidden');
      this.elMiningFill.style.width = '0%';
    } else {
      this.elMiningWrap.classList.remove('hidden');
      this.elMiningFill.style.width = `${Math.min(100, progress * 100).toFixed(0)}%`;
    }
  }

  setDeathVisible(visible, reason = '你在生存冒險中耗盡了生命值。') {
    this.elDeathOverlay?.classList.toggle('hidden', !visible);
    if (this.elDeathReason) this.elDeathReason.textContent = reason;
  }

  // ===== Inventory & Crafting Modal =====
  renderCursorItem() {
    if (!this.elCursorItem) return;
    if (!this.cursorStack || !this.inventoryOpen) {
      this.elCursorItem.classList.add('hidden');
      this.elCursorItem.innerHTML = '';
      return;
    }
    this.elCursorItem.classList.remove('hidden');
    this.elCursorItem.innerHTML = this.formatSlotInnerHTML(this.cursorStack);
  }

  positionCursorItem(e) {
    if (!this.elCursorItem || !e) return;
    const cx = e.clientX ?? e.touches?.[0]?.clientX;
    const cy = e.clientY ?? e.touches?.[0]?.clientY;
    if (typeof cx === 'number' && typeof cy === 'number' && (cx > 0 || cy > 0)) {
      this.elCursorItem.style.left = `${cx}px`;
      this.elCursorItem.style.top = `${cy}px`;
    }
  }

  handleSlotClick(container, idx, e) {
    e.preventDefault();
    this.positionCursorItem(e);
    const isRight = e.button === 2 || this.splitMode;
    const isShift = e.shiftKey;

    const getAt = () => (container === 'inv' ? this.inventory.slots[idx] : this.craftGrid[idx]);
    const setAt = (val) => {
      const clean = val && val.count > 0 ? val : null;
      if (container === 'inv') this.inventory.setSlot(idx, clean);
      else this.craftGrid[idx] = clean;
    };

    const target = getAt();

    // Shift-click quick move between hotbar & backpack (or into active furnace / return from craft grid)
    if (isShift && !this.cursorStack && target) {
      if (container === 'craft') {
        const rem = this.inventory.addItem(target.id, target.count, target.durability ?? null);
        setAt(rem > 0 ? { ...target, count: rem } : null);
      } else if (container === 'inv' && this.activeFurnace) {
        const f = this.activeFurnace;
        const maxStack = getItemDef(target.id)?.maxStack || 64;
        const tryInsertInto = (field) => {
          const cur = f[field];
          if (!cur) {
            f[field] = createStack(target.id, target.count, target.durability ?? null);
            return 0;
          }
          if (cur.id === target.id && !isTool(target.id) && cur.count < maxStack) {
            const add = Math.min(target.count, maxStack - cur.count);
            cur.count += add;
            return target.count - add;
          }
          return target.count;
        };
        let rem = target.count;
        if (getSmeltResult(target.id)) {
          rem = tryInsertInto('input');
        } else if (getFuelBurnTime(target.id) > 0) {
          rem = tryInsertInto('fuel');
        }
        if (rem !== target.count) {
          setAt(rem > 0 ? { ...target, count: rem } : null);
          this.callbacks.onFurnaceChanged?.();
          this.renderSurvivalInventory();
          this.renderCursorItem();
          return;
        }
      }
      if (container === 'inv') {
        const start = idx < HOTBAR_SIZE ? HOTBAR_SIZE : 0;
        const end = idx < HOTBAR_SIZE ? INVENTORY_SIZE : HOTBAR_SIZE;
        let rem = target.count;
        const maxStack = getItemDef(target.id)?.maxStack || 64;
        if (!isTool(target.id)) {
          for (let i = start; i < end && rem > 0; i++) {
            const s = this.inventory.slots[i];
            if (s && s.id === target.id && s.count < maxStack) {
              const add = Math.min(rem, maxStack - s.count);
              s.count += add;
              rem -= add;
            }
          }
        }
        for (let i = start; i < end && rem > 0; i++) {
          if (!this.inventory.slots[i]) {
            this.inventory.slots[i] = createStack(target.id, rem, target.durability ?? null);
            rem = 0;
          }
        }
        setAt(rem > 0 ? { ...target, count: rem } : null);
      }
      this.renderSurvivalInventory();
      this.renderCursorItem();
      return;
    }

    if (!this.cursorStack) {
      if (!target) return;
      if (isRight && target.count > 1) {
        const half = Math.ceil(target.count / 2);
        this.cursorStack = { ...target, count: half };
        setAt({ ...target, count: target.count - half });
      } else {
        this.cursorStack = target;
        setAt(null);
      }
    } else {
      const maxStack = getItemDef(this.cursorStack.id)?.maxStack || 64;
      if (!target) {
        if (isRight && this.cursorStack.count > 1) {
          setAt({ ...this.cursorStack, count: 1 });
          this.cursorStack.count -= 1;
        } else {
          setAt(this.cursorStack);
          this.cursorStack = null;
        }
      } else if (target.id === this.cursorStack.id && !isTool(target.id) && target.count < maxStack) {
        const add = isRight ? 1 : Math.min(this.cursorStack.count, maxStack - target.count);
        setAt({ ...target, count: target.count + add });
        this.cursorStack.count -= add;
        if (this.cursorStack.count <= 0) this.cursorStack = null;
      } else {
        // Swap stacks
        const tmp = target;
        setAt(this.cursorStack);
        this.cursorStack = tmp;
      }
    }

    this.renderSurvivalInventory();
    this.renderCursorItem();
  }

  handleCraftOutputClick(e) {
    e.preventDefault();
    this.positionCursorItem(e);
    const size = this.craftingGridSize;
    const activeSlice = this.craftGrid.slice(0, size * size);
    const recipe = matchCraftingGrid(activeSlice, size);
    if (!recipe) return;

    const outDef = getItemDef(recipe.output.id);
    const maxStack = outDef?.maxStack || 64;

    const consumeOneSet = () => {
      for (let i = 0; i < size * size; i++) {
        if (this.craftGrid[i]) {
          this.craftGrid[i].count -= 1;
          if (this.craftGrid[i].count <= 0) this.craftGrid[i] = null;
        }
      }
    };

    if (e.shiftKey) {
      // Atomic check BEFORE mutating inventory to prevent item duplication when nearly full!
      if (!this.inventory.canFitItem(recipe.output.id, recipe.output.count)) {
        this.showToast('背包空間不足，無法合成');
        return;
      }
      this._suppressInvRender = true;
      this.inventory.addItem(recipe.output.id, recipe.output.count);
      consumeOneSet();
      this._suppressInvRender = false;
      this.callbacks.onCraftSound?.();
      this.renderHotbar();
      this.callbacks.onSlotChange?.(this.getSelectedBlock());
    } else if (!this.cursorStack) {
      this.cursorStack = createStack(recipe.output.id, recipe.output.count);
      consumeOneSet();
      this.callbacks.onCraftSound?.();
    } else if (
      this.cursorStack.id === recipe.output.id &&
      !isTool(recipe.output.id) &&
      this.cursorStack.count + recipe.output.count <= maxStack
    ) {
      this.cursorStack.count += recipe.output.count;
      consumeOneSet();
      this.callbacks.onCraftSound?.();
    }

    this.renderSurvivalInventory();
    this.renderCursorItem();
  }

  handleQuickRecipeClick(recipe) {
    const req = getRecipeRequirements(recipe);
    if (!this.inventory.hasItems(req)) {
      const missingNames = Object.entries(req)
        .filter(([id, cnt]) => this.inventory.countItem(Number(id)) < cnt)
        .map(([id, cnt]) => `${getItemDef(Number(id))?.name || ''}×${cnt}`)
        .join('、');
      this.showToast(`材料不足：需要 ${missingNames}`);
      return;
    }
    if (!this.inventory.canFitAfterConsume(req, recipe.output.id, recipe.output.count)) {
      this.showToast('背包空間不足，請先清出空位');
      return;
    }
    this._suppressInvRender = true;
    const consumed = this.inventory.consumeItems(req);
    if (consumed) {
      this.inventory.addItem(recipe.output.id, recipe.output.count);
    }
    this._suppressInvRender = false;
    if (consumed) {
      this.callbacks.onCraftSound?.();
      const outDef = getItemDef(recipe.output.id);
      this.showToast(`✨ 已合成：${outDef?.name || recipe.name} ×${recipe.output.count}`);
      this.renderHotbar();
      this.renderSurvivalInventory();
      this.callbacks.onSlotChange?.(this.getSelectedBlock());
    }
  }

  returnCraftItemsToInventory() {
    this._suppressInvRender = true;
    if (this.cursorStack) {
      const rem = this.inventory.addItem(this.cursorStack.id, this.cursorStack.count, this.cursorStack.durability ?? null);
      if (rem > 0) this.callbacks.onOverflowDrop?.(this.cursorStack.id, rem);
      this.cursorStack = null;
    }
    for (let i = 0; i < this.craftGrid.length; i++) {
      const s = this.craftGrid[i];
      if (s) {
        const rem = this.inventory.addItem(s.id, s.count, s.durability ?? null);
        if (rem > 0) this.callbacks.onOverflowDrop?.(s.id, rem);
        this.craftGrid[i] = null;
      }
    }
    this._suppressInvRender = false;
    this.renderHotbar();
    this.renderCursorItem();
    this.callbacks.onSlotChange?.(this.getSelectedBlock());
  }

  handleFurnaceSlotClick(field, e) {
    e.preventDefault();
    this.positionCursorItem(e);
    const f = this.activeFurnace;
    if (!f) return;

    const isRight = e.button === 2 || this.splitMode;
    const isShift = e.shiftKey;
    const target = f[field];

    if (field === 'output') {
      if (!target) return;
      if (isShift) {
        const rem = this.inventory.addItem(target.id, target.count);
        f.output = rem > 0 ? { ...target, count: rem } : null;
        if (rem < target.count) this.callbacks.onCraftSound?.();
      } else if (!this.cursorStack) {
        this.cursorStack = target;
        f.output = null;
        this.callbacks.onCraftSound?.();
      } else if (this.cursorStack.id === target.id && !isTool(target.id)) {
        const maxStack = getItemDef(target.id)?.maxStack || 64;
        const add = Math.min(target.count, maxStack - this.cursorStack.count);
        if (add > 0) {
          this.cursorStack.count += add;
          target.count -= add;
          if (target.count <= 0) f.output = null;
          this.callbacks.onCraftSound?.();
        }
      }
      this.callbacks.onFurnaceChanged?.();
      this.renderSurvivalInventory();
      this.renderCursorItem();
      return;
    }

    // Input or Fuel slot
    if (isShift && !this.cursorStack && target) {
      const rem = this.inventory.addItem(target.id, target.count, target.durability ?? null);
      f[field] = rem > 0 ? { ...target, count: rem } : null;
    } else if (!this.cursorStack) {
      if (!target) return;
      if (isRight && target.count > 1) {
        const half = Math.ceil(target.count / 2);
        this.cursorStack = { ...target, count: half };
        f[field] = { ...target, count: target.count - half };
      } else {
        this.cursorStack = target;
        f[field] = null;
      }
    } else {
      const maxStack = getItemDef(this.cursorStack.id)?.maxStack || 64;
      if (!target) {
        if (isRight && this.cursorStack.count > 1) {
          f[field] = { ...this.cursorStack, count: 1 };
          this.cursorStack.count -= 1;
        } else {
          f[field] = this.cursorStack;
          this.cursorStack = null;
        }
      } else if (target.id === this.cursorStack.id && !isTool(target.id) && target.count < maxStack) {
        const add = isRight ? 1 : Math.min(this.cursorStack.count, maxStack - target.count);
        f[field] = { ...target, count: target.count + add };
        this.cursorStack.count -= add;
        if (this.cursorStack.count <= 0) this.cursorStack = null;
      } else {
        const tmp = target;
        f[field] = this.cursorStack;
        this.cursorStack = tmp;
      }
    }
    this.callbacks.onFurnaceChanged?.();
    this.renderSurvivalInventory();
    this.renderCursorItem();
  }

  updateFurnaceBars() {
    if (!this.inventoryOpen || !this.activeFurnace) return;
    const f = this.activeFurnace;
    const burnRatio = f.burnTotal > 0 ? Math.max(0, Math.min(1, f.burnTime / f.burnTotal)) : 0;
    const cookRatio = f.cookTotal > 0 ? Math.max(0, Math.min(1, f.cookTime / f.cookTotal)) : 0;
    if (this.elFurnaceFlameFill) this.elFurnaceFlameFill.style.height = `${(burnRatio * 100).toFixed(0)}%`;
    if (this.elFurnaceProgressFill) this.elFurnaceProgressFill.style.width = `${(cookRatio * 100).toFixed(0)}%`;
    if (this.elFurnaceStatus) {
      if (f.burnTime > 0 && f.cookTime > 0) this.elFurnaceStatus.textContent = `冶煉中 ${(cookRatio * 100).toFixed(0)}%`;
      else if (f.burnTime > 0) this.elFurnaceStatus.textContent = '燃燒中';
      else this.elFurnaceStatus.textContent = '待機中';
    }
  }

  renderSurvivalInventory() {
    const isFurnace = !!this.activeFurnace;
    this.elCraftTopArea?.classList.toggle('hidden', isFurnace);
    this.elFurnaceTopArea?.classList.toggle('hidden', !isFurnace);

    if (isFurnace) {
      const f = this.activeFurnace;
      if (this.elFurnaceInput) {
        this.elFurnaceInput.innerHTML = this.formatSlotInnerHTML(f.input);
        this.elFurnaceInput.title = f.input ? (getItemDef(f.input.id)?.name || '') : '原料格';
      }
      if (this.elFurnaceFuel) {
        this.elFurnaceFuel.innerHTML = this.formatSlotInnerHTML(f.fuel);
        this.elFurnaceFuel.title = f.fuel ? (getItemDef(f.fuel.id)?.name || '') : '燃料格';
      }
      if (this.elFurnaceOutput) {
        this.elFurnaceOutput.innerHTML = this.formatSlotInnerHTML(f.output);
        this.elFurnaceOutput.title = f.output ? `取出：${getItemDef(f.output.id)?.name || ''}` : '成品格';
      }
      this.updateFurnaceBars();
    } else {
      const size = this.craftingGridSize;
      this.elCraftGridLabel.textContent = size === 3 ? '工作台合成 (3×3)' : '隨身合成 (2×2)';
      this.elCraftGrid.className = `craft-grid grid-${size}`;
      this.elCraftGrid.innerHTML = '';

      for (let i = 0; i < size * size; i++) {
        const s = this.craftGrid[i];
        const cell = document.createElement('div');
        cell.className = 'inv-slot';
        cell.title = s ? (getItemDef(s.id)?.name || '') : '合成格';
        cell.innerHTML = this.formatSlotInnerHTML(s);
        cell.addEventListener('mousedown', (e) => this.handleSlotClick('craft', i, e));
        this.elCraftGrid.appendChild(cell);
      }

      // Craft output preview
      const matched = matchCraftingGrid(this.craftGrid.slice(0, size * size), size);
      const outStack = matched ? createStack(matched.output.id, matched.output.count) : null;
      this.elCraftOutput.innerHTML = this.formatSlotInnerHTML(outStack);
      this.elCraftOutput.title = matched ? `點擊合成：${matched.name} ×${matched.output.count}` : '合成結果';

      // Quick Recipe Book (craftable recipes sorted first!)
      const recipes = getAvailableRecipes(size).map((r) => ({
        recipe: r,
        req: getRecipeRequirements(r),
        ok: this.inventory.hasItems(getRecipeRequirements(r)),
      }));
      recipes.sort((a, b) => Number(b.ok) - Number(a.ok));

      this.elRecipeBook.innerHTML = '';
      for (const { recipe, req, ok } of recipes) {
        const reqText = Object.entries(req)
          .map(([id, cnt]) => `${getItemDef(Number(id))?.name || ''}×${cnt}`)
          .join(' + ');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'recipe-chip' + (ok ? ' craftable' : '');
        btn.title = `${recipe.name} ×${recipe.output.count}（需要：${reqText}）`;
        btn.innerHTML = `
          <img src="${this.icons.get(recipe.output.id) || ''}" alt="" />
          <div class="recipe-chip-info">
            <span class="recipe-chip-name">${recipe.name}${recipe.output.count > 1 ? ` ×${recipe.output.count}` : ''}</span>
            <span class="recipe-chip-req">${reqText}</span>
          </div>
        `;
        btn.addEventListener('click', () => this.handleQuickRecipeClick(recipe));
        this.elRecipeBook.appendChild(btn);
      }
    }

    // Backpack (slots 9..35)
    this.elBackpackGrid.innerHTML = '';
    for (let i = HOTBAR_SIZE; i < INVENTORY_SIZE; i++) {
      const s = this.inventory.slots[i];
      const cell = document.createElement('div');
      cell.className = 'inv-slot';
      cell.title = s ? (getItemDef(s.id)?.name || '') : '';
      cell.innerHTML = this.formatSlotInnerHTML(s);
      cell.addEventListener('mousedown', (e) => this.handleSlotClick('inv', i, e));
      this.elBackpackGrid.appendChild(cell);
    }

    // Hotbar mirror (slots 0..8)
    this.elModalHotbarGrid.innerHTML = '';
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const s = this.inventory.slots[i];
      const cell = document.createElement('div');
      cell.className = 'inv-slot' + (i === this.inventory.activeSlot ? ' active-hotbar' : '');
      cell.title = s ? (getItemDef(s.id)?.name || '') : '';
      cell.innerHTML = this.formatSlotInnerHTML(s, i + 1);
      cell.addEventListener('mousedown', (e) => this.handleSlotClick('inv', i, e));
      this.elModalHotbarGrid.appendChild(cell);
    }
  }

  renderCreativePalette() {
    this.elInvGrid.innerHTML = '';
    const allIds = [...PALETTE_BLOCKS, ...ALL_NON_BLOCK_ITEMS];
    for (const id of allIds) {
      const def = getItemDef(id);
      if (!def) continue;
      const item = document.createElement('div');
      item.className = 'inv-item';
      item.innerHTML = `
        <img src="${this.icons.get(id) || ''}" alt="${def.name}" />
        <span>${def.name}</span>
      `;
      item.addEventListener('click', () => {
        const count = isTool(id) ? 1 : 64;
        this.inventory.setSlot(this.inventory.activeSlot, createStack(id, count));
        this.setInventoryOpen(false);
        this.callbacks.onResumePlay();
      });
      this.elInvGrid.appendChild(item);
    }
  }

  bindUIEvents() {
    this.elBtnPlay.addEventListener('click', () => {
      this.callbacks.onResumePlay();
    });

    this.elBtnCloseInv.addEventListener('click', () => {
      this.setInventoryOpen(false);
      this.callbacks.onResumePlay();
    });

    this.elCraftOutput?.addEventListener('mousedown', (e) => this.handleCraftOutputClick(e));
    this.elFurnaceInput?.addEventListener('mousedown', (e) => this.handleFurnaceSlotClick('input', e));
    this.elFurnaceFuel?.addEventListener('mousedown', (e) => this.handleFurnaceSlotClick('fuel', e));
    this.elFurnaceOutput?.addEventListener('mousedown', (e) => this.handleFurnaceSlotClick('output', e));

    this.elTabSurvival?.addEventListener('click', () => this.setInvTab('survival'));
    this.elTabCreative?.addEventListener('click', () => this.setInvTab('creative'));
    this.elBtnSplitMode?.addEventListener('click', () => {
      this.splitMode = !this.splitMode;
      this.elBtnSplitMode.classList.toggle('active', this.splitMode);
      this.elBtnSplitMode.textContent = this.splitMode ? '✂️ 拆分/單放：開' : '✂️ 拆分/單放：關';
    });

    this.elBtnRespawn?.addEventListener('click', () => {
      this.callbacks.onRespawn?.();
    });

    window.addEventListener('mousemove', (e) => {
      if (this.inventoryOpen && this.cursorStack && this.elCursorItem) {
        this.elCursorItem.style.left = `${e.clientX}px`;
        this.elCursorItem.style.top = `${e.clientY}px`;
      }
    });

    this.elOptGameMode?.addEventListener('change', () => {
      this.callbacks.onGameModeChange?.(this.elOptGameMode.value);
    });

    this.elOptRd.addEventListener('input', () => {
      const v = Number(this.elOptRd.value);
      this.elValRd.textContent = String(v);
      this.callbacks.onRenderDistanceChange(v);
    });

    this.elOptFov.addEventListener('input', () => {
      const v = Number(this.elOptFov.value);
      this.elValFov.textContent = String(v);
      this.callbacks.onFovChange(v);
    });

    this.elOptTimeSpeed.addEventListener('change', () => {
      this.callbacks.onTimeSpeedChange(Number(this.elOptTimeSpeed.value));
    });

    this.elOptSound.addEventListener('change', () => {
      this.callbacks.onSoundToggle(this.elOptSound.checked);
    });

    this.elOptCookieSave?.addEventListener('change', () => {
      this.callbacks.onStorageConsentChange?.(this.elOptCookieSave.checked);
    });

    this.elBtnCookieAccept?.addEventListener('click', () => {
      this.setCookieBannerVisible(false);
      this.setStorageConsentDisplay(true);
      this.callbacks.onStorageConsentChange?.(true);
    });

    this.elBtnCookieDecline?.addEventListener('click', () => {
      this.setCookieBannerVisible(false);
      this.setStorageConsentDisplay(false);
      this.callbacks.onStorageConsentChange?.(false);
    });

    this.elBtnSaveWorld?.addEventListener('click', () => {
      this.callbacks.onSaveWorld?.();
    });

    this.elBtnReset.addEventListener('click', () => {
      if (!window.confirm('確定要重置此世界的方塊修改與背包嗎？此操作無法復原。')) return;
      this.callbacks.onResetWorld();
      this.showToast('世界與背包已重置');
    });

    this.elBtnApplySeed.addEventListener('click', () => {
      this.callbacks.onApplySeed?.(this.elOptSeed.value);
    });

    this.elOptSeed.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.callbacks.onApplySeed?.(this.elOptSeed.value);
      }
    });

    this.elBtnRandomSeed.addEventListener('click', () => {
      this.callbacks.onRandomSeed?.();
    });
  }

  setMenuVisible(visible, hasStarted = false) {
    this.elMenu.classList.toggle('hidden', !visible);
    if (hasStarted) {
      this.elBtnPlay.textContent = '繼續遊戲';
    }
  }

  setInventoryOpen(open, gridSize = 2, furnaceObj = null) {
    if (!open && this.inventoryOpen) {
      this.returnCraftItemsToInventory();
      this.activeFurnace = null;
    }
    this.inventoryOpen = open;
    this.elInvModal.classList.toggle('hidden', !open);
    if (open) {
      this.activeFurnace = furnaceObj || null;
      this.craftingGridSize = gridSize;
      if (this.activeFurnace || gridSize === 3 || this.gameMode === 'survival') {
        this.setInvTab('survival');
      } else {
        this.renderSurvivalInventory();
      }
    }
  }

  setDebugVisible(visible) {
    this.debugVisible = !!visible;
    this.elDebugHud.classList.toggle('hidden', !this.debugVisible);
  }

  toggleDebug() {
    this.setDebugVisible(!this.debugVisible);
  }

  setRenderDistanceDisplay(v) {
    if (this.elOptRd) this.elOptRd.value = String(v);
    if (this.elValRd) this.elValRd.textContent = String(v);
  }

  setFovDisplay(v) {
    if (this.elOptFov) this.elOptFov.value = String(v);
    if (this.elValFov) this.elValFov.textContent = String(v);
  }

  setTimeSpeedDisplay(v) {
    if (this.elOptTimeSpeed) this.elOptTimeSpeed.value = String(v);
  }

  setSoundDisplay(enabled) {
    if (this.elOptSound) this.elOptSound.checked = !!enabled;
  }

  setCookieBannerVisible(visible) {
    this.elCookieBanner?.classList.toggle('hidden', !visible);
  }

  setStorageConsentDisplay(allowed) {
    if (this.elOptCookieSave) this.elOptCookieSave.checked = !!allowed;
  }

  showToast(message, durationMs = 1600) {
    this.elToast.textContent = message;
    this.elToast.classList.remove('hidden');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.elToast.classList.add('hidden');
    }, durationMs);
  }

  updateDebug(info) {
    if (!this.debugVisible) return;
    const now = performance.now();
    if (now - this._lastDebugUpdate < 200) return;
    this._lastDebugUpdate = now;
    const modeLabel = info.gameMode === 'creative'
      ? (info.flying ? '創造 (飛行)' : '創造')
      : (info.inWater ? '生存 (水中)' : '生存');
    this.elHudStats.textContent =
      `FPS: ${info.fps}  |  Draw: ${info.drawCalls}  |  Tris: ${info.tris}k\n` +
      `XYZ: ${info.x.toFixed(1)}, ${info.y.toFixed(1)}, ${info.z.toFixed(1)}  |  Seed: ${info.seed}\n` +
      `Chunk: (${info.cx}, ${info.cz})  Loaded: ${info.chunks}\n` +
      `模式: ${modeLabel}  |  HP: ${Math.ceil(info.hp)}/20  |  飽食: ${Math.ceil(info.hunger)}/20\n` +
      `時段: ${info.timeLabel}  |  GPU: ${info.gpu}`;
  }
}
