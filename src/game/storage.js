// Cookie & LocalStorage Consent Manager + Full World Snapshot Persistence
// Uses Cookies for lightweight consent & last-world metadata (<4KB), and localStorage for block edits & inventory (up to 5MB+).

const CONSENT_COOKIE = 'webgpu_craft_consent';
const META_COOKIE = 'webgpu_craft_meta';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 180; // 180 days

function getCookie(name) {
  const prefix = `${name}=`;
  const parts = document.cookie ? document.cookie.split('; ') : [];
  for (const part of parts) {
    if (part.startsWith(prefix)) {
      try {
        return decodeURIComponent(part.slice(prefix.length));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function setCookie(name, value, maxAgeSec = COOKIE_MAX_AGE) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${maxAgeSec}; path=/; SameSite=Lax`;
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

function deleteCookie(name) {
  try {
    document.cookie = `${name}=; max-age=0; path=/; SameSite=Lax`;
  } catch {
    // Ignore
  }
}

export class StorageManager {
  constructor() {
    const raw = getCookie(CONSENT_COOKIE);
    // 'granted' | 'denied' | 'unset'
    this.consent = raw === 'granted' ? 'granted' : (raw === 'denied' ? 'denied' : 'unset');
  }

  isAllowed() {
    return this.consent === 'granted';
  }

  needsPrompt() {
    return this.consent === 'unset';
  }

  grant() {
    this.consent = 'granted';
    setCookie(CONSENT_COOKIE, 'granted');
  }

  deny(clearExisting = false) {
    this.consent = 'denied';
    deleteCookie(META_COOKIE);
    // Do not persist a cookie if user wants zero cookies; keep 'denied' for this session only
    deleteCookie(CONSENT_COOKIE);
    if (clearExisting) {
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('webgpu_craft_')) keys.push(k);
        }
        for (const k of keys) localStorage.removeItem(k);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Saves compact world metadata (seed, gameMode, player pos/stats, timeOfDay, bedSpawn) into a Cookie.
   * Compact JSON stays well under 500 bytes (safely within the 4KB Cookie limit).
   */
  saveWorldMeta(meta) {
    if (!this.isAllowed()) return false;
    try {
      const compact = {
        s: meta.seed,
        m: meta.gameMode === 'creative' ? 'c' : 's',
        p: meta.pos.map((v) => Math.round(v * 100) / 100),
        y: Math.round(meta.yaw * 1000) / 1000,
        pt: Math.round(meta.pitch * 1000) / 1000,
        hp: Math.round(meta.health * 10) / 10,
        hu: Math.round(meta.hunger * 10) / 10,
        sat: Math.round(meta.saturation * 10) / 10,
        t: Math.round(meta.timeOfDay * 10000) / 10000,
        bed: meta.homeBedSpawn ? meta.homeBedSpawn.map((v) => Math.round(v * 100) / 100) : null,
        rd: meta.renderDistance,
        fov: meta.fovDeg,
        ts: meta.timeSpeed,
        snd: meta.soundEnabled === false ? 0 : 1,
      };
      setCookie(META_COOKIE, JSON.stringify(compact));
      return true;
    } catch {
      return false;
    }
  }

  loadWorldMeta() {
    if (!this.isAllowed()) return null;
    try {
      const raw = getCookie(META_COOKIE);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || typeof d.s !== 'number' || !Array.isArray(d.p) || d.p.length !== 3) return null;
      return {
        seed: d.s,
        gameMode: d.m === 'c' ? 'creative' : 'survival',
        pos: d.p,
        yaw: typeof d.y === 'number' ? d.y : 0,
        pitch: typeof d.pt === 'number' ? d.pt : -0.15,
        health: typeof d.hp === 'number' ? d.hp : 20,
        hunger: typeof d.hu === 'number' ? d.hu : 20,
        saturation: typeof d.sat === 'number' ? d.sat : 5,
        timeOfDay: typeof d.t === 'number' ? d.t : 0.22,
        homeBedSpawn: Array.isArray(d.bed) && d.bed.length === 3 ? d.bed : null,
        renderDistance: typeof d.rd === 'number' ? Math.max(3, Math.min(8, Math.round(d.rd))) : null,
        fovDeg: typeof d.fov === 'number' ? Math.max(60, Math.min(100, Math.round(d.fov))) : null,
        timeSpeed: typeof d.ts === 'number' ? d.ts : null,
        soundEnabled: d.snd === 0 ? false : true,
      };
    } catch {
      return null;
    }
  }

  clearWorldMeta() {
    deleteCookie(META_COOKIE);
  }
}
