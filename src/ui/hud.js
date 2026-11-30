// HUD, Hotbar, Creative Block Inventory Modal, Debug Panel, and Toast Notifications
import { BLOCK_DEFS, DEFAULT_HOTBAR, PALETTE_BLOCKS } from '../world/blocks.js';
import { createBlockIcon } from '../renderer/atlas.js';

export class HUD {
  constructor(atlasCanvas, callbacks) {
    this.callbacks = callbacks;
    this.hotbar = [...DEFAULT_HOTBAR];
    this.activeSlot = 0;
    this.icons = new Map();
    this.inventoryOpen = false;
    this.debugVisible = true;
    this.toastTimer = null;

    // Pre-generate crisp isometric block icons from procedural atlas
    for (const id of PALETTE_BLOCKS) {
      this.icons.set(id, createBlockIcon(atlasCanvas, id));
    }

    this.elHotbar = document.getElementById('hotbar');
    this.elBlockLabel = document.getElementById('block-label');
    this.elDebugHud = document.getElementById('debug-hud');
    this.elHudStats = document.getElementById('hud-stats');
    this.elToast = document.getElementById('toast');
    this.elMenu = document.getElementById('menu-overlay');
    this.elInvModal = document.getElementById('inventory-modal');
    this.elInvGrid = document.getElementById('inventory-grid');
    this.elBtnPlay = document.getElementById('btn-play');
    this.elBtnCloseInv = document.getElementById('btn-close-inv');
    this.elBtnReset = document.getElementById('btn-reset-world');

    this.elOptRd = document.getElementById('opt-rd');
    this.elValRd = document.getElementById('val-rd');
    this.elOptFov = document.getElementById('opt-fov');
    this.elValFov = document.getElementById('val-fov');
    this.elOptTimeSpeed = document.getElementById('opt-time-speed');
    this.elOptSound = document.getElementById('opt-sound');
    this.elOptSeed = document.getElementById('opt-seed');
    this.elBtnApplySeed = document.getElementById('btn-apply-seed');
    this.elBtnRandomSeed = document.getElementById('btn-random-seed');

    this.renderHotbar();
    this.renderInventory();
    this.bindUIEvents();
  }

  setSeedDisplay(seed) {
    if (this.elOptSeed) {
      this.elOptSeed.value = String(seed);
    }
  }

  getSelectedBlock() {
    return this.hotbar[this.activeSlot];
  }

  selectSlot(idx) {
    const next = ((idx % 9) + 9) % 9;
    const changed = next !== this.activeSlot;
    this.activeSlot = next;
    this.renderHotbar();
    if (changed) {
      this.callbacks.onSlotChange?.(this.getSelectedBlock());
    }
  }

  pickBlock(blockId) {
    if (!BLOCK_DEFS[blockId] || !this.icons.has(blockId)) return;
    const existing = this.hotbar.indexOf(blockId);
    if (existing !== -1) {
      this.activeSlot = existing;
    } else {
      this.hotbar[this.activeSlot] = blockId;
    }
    this.renderHotbar();
    this.callbacks.onSlotChange?.(this.getSelectedBlock());
    this.showToast(`已選取：${BLOCK_DEFS[blockId].name}`);
  }

  renderHotbar() {
    this.elHotbar.innerHTML = '';
    this.hotbar.forEach((blockId, idx) => {
      const slot = document.createElement('div');
      slot.className = 'hotbar-slot' + (idx === this.activeSlot ? ' active' : '');
      slot.title = BLOCK_DEFS[blockId]?.name || '';
      slot.innerHTML = `
        <span class="slot-num">${idx + 1}</span>
        <img src="${this.icons.get(blockId) || ''}" alt="" />
      `;
      slot.addEventListener('click', () => {
        this.selectSlot(idx);
      });
      this.elHotbar.appendChild(slot);
    });
    const cur = BLOCK_DEFS[this.getSelectedBlock()];
    this.elBlockLabel.textContent = cur ? cur.name : '';
  }

  renderInventory() {
    this.elInvGrid.innerHTML = '';
    for (const blockId of PALETTE_BLOCKS) {
      const def = BLOCK_DEFS[blockId];
      const item = document.createElement('div');
      item.className = 'inv-item';
      item.innerHTML = `
        <img src="${this.icons.get(blockId) || ''}" alt="${def.name}" />
        <span>${def.name}</span>
      `;
      item.addEventListener('click', () => {
        this.hotbar[this.activeSlot] = blockId;
        this.renderHotbar();
        this.callbacks.onSlotChange?.(this.getSelectedBlock());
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

    this.elBtnReset.addEventListener('click', () => {
      this.callbacks.onResetWorld();
      this.showToast('世界已重置為初始地形');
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

  setInventoryOpen(open) {
    this.inventoryOpen = open;
    this.elInvModal.classList.toggle('hidden', !open);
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
    this.elHudStats.textContent =
      `FPS: ${info.fps}  |  Draw: ${info.drawCalls}  |  Tris: ${info.tris}k\n` +
      `XYZ: ${info.x.toFixed(1)}, ${info.y.toFixed(1)}, ${info.z.toFixed(1)}  |  Seed: ${info.seed}\n` +
      `Chunk: (${info.cx}, ${info.cz})  Loaded: ${info.chunks}\n` +
      `模式: ${info.flying ? '飛行 (Creative)' : info.inWater ? '水中' : '步行'}  |  時段: ${info.timeLabel}\n` +
      `GPU: ${info.gpu}`;
  }
}
