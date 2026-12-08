// High-Performance Live Top-Right Terrain Radar Minimap + Compass + Mob Dots
// Uses per-chunk cached heightmaps (topBlock + topY) and only redraws terrain when player moves or world changes!
import { BLOCK } from '../world/blocks.js';

const DEFAULT_COLOR = [26, 32, 44];
const FALLBACK_COLOR = [130, 130, 130];

const BLOCK_MAP_COLORS = {
  [BLOCK.GRASS]: [92, 160, 62],
  [BLOCK.DIRT]: [134, 96, 67],
  [BLOCK.STONE]: [125, 125, 128],
  [BLOCK.COBBLESTONE]: [110, 110, 114],
  [BLOCK.OAK_PLANKS]: [172, 136, 82],
  [BLOCK.OAK_LOG]: [102, 76, 46],
  [BLOCK.BIRCH_LOG]: [220, 216, 208],
  [BLOCK.OAK_LEAVES]: [52, 114, 42],
  [BLOCK.SAND]: [224, 210, 152],
  [BLOCK.CACTUS]: [44, 118, 42],
  [BLOCK.WATER]: [42, 116, 210],
  [BLOCK.BRICKS]: [166, 76, 60],
  [BLOCK.GLASS]: [180, 224, 238],
  [BLOCK.GLOWSTONE]: [246, 216, 122],
  [BLOCK.SNOW]: [240, 246, 252],
  [BLOCK.TNT]: [216, 52, 42],
  [BLOCK.GOLD_BLOCK]: [246, 206, 54],
  [BLOCK.OBSIDIAN]: [36, 24, 52],
  [BLOCK.BOOKSHELF]: [152, 110, 64],
  [BLOCK.BED]: [204, 42, 46],
  [BLOCK.BED_HEAD]: [236, 224, 224],
  [BLOCK.CRAFTING_TABLE]: [164, 114, 62],
  [BLOCK.COAL_ORE]: [74, 76, 82],
  [BLOCK.IRON_ORE]: [152, 140, 128],
  [BLOCK.DIAMOND_ORE]: [68, 198, 206],
  [BLOCK.BEDROCK]: [46, 48, 54],
  [BLOCK.FURNACE]: [118, 118, 124],
  [BLOCK.FURNACE_LIT]: [232, 134, 48],
  [BLOCK.REDSTONE_ORE]: [168, 66, 66],
  [BLOCK.REDSTONE_LAMP_OFF]: [106, 74, 48],
  [BLOCK.REDSTONE_LAMP_ON]: [250, 214, 112],
  [BLOCK.WOOD_DOOR_CLOSED]: [156, 118, 70],
  [BLOCK.WOOD_DOOR_TOP_CLOSED]: [156, 118, 70],
};

export class Minimap {
  constructor(canvasId = 'minimap-canvas', wrapId = 'minimap-wrap') {
    this.canvas = document.getElementById(canvasId);
    this.wrap = document.getElementById(wrapId);
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.visible = true;
    this.radius = 36;
    const size = this.radius * 2 + 1;
    this.imgData = this.ctx ? this.ctx.createImageData(size, size) : null;
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = size;
    this.offscreen.height = size;
    this.offCtx = this.offscreen.getContext('2d');
    this.lastPx = Infinity;
    this.lastPz = Infinity;
    this.lastWorldVersion = -1;
    this.overlayTimer = 0;
  }

  toggle() {
    this.visible = !this.visible;
    if (this.wrap) this.wrap.classList.toggle('hidden', !this.visible);
    return this.visible;
  }

  update(dt, world, player, mobs) {
    if (!this.visible || !this.ctx) return;
    this.overlayTimer += dt;
    if (this.overlayTimer < 0.05) return; // Smooth 20 Hz compass/mob refresh
    this.overlayTimer = 0;

    const r = this.radius;
    const size = r * 2 + 1;
    const px = Math.floor(player.pos[0]);
    const pz = Math.floor(player.pos[2]);

    // Only rescan terrain pixels when player moves to a new block or chunks change!
    if (px !== this.lastPx || pz !== this.lastPz || world.chunkVersion !== this.lastWorldVersion) {
      this.lastPx = px;
      this.lastPz = pz;
      this.lastWorldVersion = world.chunkVersion;

      const data = this.imgData.data;
      let cachedCx = Infinity, cachedCz = Infinity, cachedChunk = null;

      for (let dz = -r; dz <= r; dz++) {
        const wz = pz + dz;
        const cz = wz >> 4;
        const lz = wz & 15;
        const rowOffset = (dz + r) * size;

        for (let dx = -r; dx <= r; dx++) {
          const wx = px + dx;
          const cx = wx >> 4;
          if (cx !== cachedCx || cz !== cachedCz) {
            cachedCx = cx;
            cachedCz = cz;
            cachedChunk = world.getChunk(cx, cz);
          }

          let col = DEFAULT_COLOR;
          let topY = 0;
          if (cachedChunk) {
            const colIdx = (lz << 4) | (wx & 15);
            const b = cachedChunk.topBlock[colIdx];
            if (b !== BLOCK.AIR) {
              col = BLOCK_MAP_COLORS[b] || FALLBACK_COLOR;
              topY = cachedChunk.topY[colIdx];
            }
          }

          const shade = 0.78 + Math.min(0.35, Math.max(0, (topY - 12) / 55));
          const idx = (rowOffset + dx + r) * 4;
          const cr = col[0] * shade;
          const cg = col[1] * shade;
          const cb = col[2] * shade;
          data[idx] = cr > 255 ? 255 : cr;
          data[idx + 1] = cg > 255 ? 255 : cg;
          data[idx + 2] = cb > 255 ? 255 : cb;
          data[idx + 3] = 255;
        }
      }
      this.offCtx.putImageData(this.imgData, 0, 0);
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.offscreen, 0, 0, w, h);

    // Draw nearby explorable landmarks (gold diamonds) & village center (emerald square)
    const scale = w / size;
    if (world.getNearbyLandmarks) {
      const landmarks = world.getNearbyLandmarks(px, pz, 1);
      for (const lm of landmarks) {
        const lx = (lm.x - px + r) * scale;
        const lz = (lm.z - pz + r) * scale;
        if (lx < 4 || lx > w - 4 || lz < 4 || lz > h - 4) continue;
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(lx, lz - 4.2);
        ctx.lineTo(lx + 4.2, lz);
        ctx.lineTo(lx, lz + 4.2);
        ctx.lineTo(lx - 4.2, lz);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // Draw nearby mobs as tiny colored dots by species
    const mobColors = {
      villager: '#10b981',
      pig: '#f472b6',
      sheep: '#ffffff',
      cow: '#92400e',
      chicken: '#fde047',
      zombie: '#ef4444',
    };
    for (let i = 0; i < mobs.length; i++) {
      const m = mobs[i];
      const mx = (m.x - px + r) * scale;
      const mz = (m.z - pz + r) * scale;
      if (mx < 3 || mx > w - 3 || mz < 3 || mz > h - 3) continue;
      ctx.fillStyle = mobColors[m.type] || '#ffffff';
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx, mz, m.type === 'villager' ? 3.1 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Draw player direction arrow at center
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-player.yaw);
    ctx.fillStyle = '#34d399';
    ctx.strokeStyle = '#062118';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.2);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
