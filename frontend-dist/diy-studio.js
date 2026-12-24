/*!
 * Ins DIY Studio v5 for CloudFlare-ImgBed (Sanyue-ImgHub)
 * New in v5:
 * - Built-in transparent container fix (html/body/#app/#app>div/.upload-home/.el-container/.el-main)
 *   so custom backgrounds always show cleanly even when dashboard wallpaper is turned off,
 *   without needing manual CSS overrides on new devices.
 * - Retains v4 multi-select upload & batch copy (one URL per line by default)
 */
(function () {
  'use strict';

  if (window.__INS_DIY_STUDIO_VERSION__ === '5.0') return;
  window.__INS_DIY_STUDIO_VERSION__ = '5.0';

  const STORAGE_KEY = 'ins_diy_studio_config_v1';
  const BATCH_SESSION_KEY = 'ins_diy_studio_batch_v4';
  const DB_NAME = 'InsDiyStudioDB';
  const DB_STORE = 'assets';
  const DB_VERSION = 1;

  const DEFAULT_CONFIG = {
    enabled: true,
    preset: 'frosted', // 'frosted' | 'polaroid' | 'studio'
    applyOnDashboard: false,
    bgType: 'default', // 'default' | 'local' | 'url'
    bgUrl: '',
    bgBlur: 0,
    bgMaskOpacity: 20,
    bgMaskColor: '#f4f5f7',
    cardBlur: 22,
    cardOpacity: 76,
    cardRadius: 24,
    cardMaxWidth: 520,
    hideLogo: true,
    hideFooter: true,
    monochromeIcons: true,
    customTitle: '',
    customCss: '',
    stickers: []
  };

  let config = loadConfig();
  let bgObjectUrl = null;
  let stickerUrls = new Map();
  let editStickersMode = false;
  let panelOpen = false;
  let batchOpen = false;
  let activeTab = 'preset';
  let observer = null;
  let scanTimer = null;

  // Batch uploaded links state: [{ id, url, name, selected }]
  let batchItems = loadBatchItems();
  let copyFormat = 'url'; // 'url' | 'md' | 'html'

  // ==================== IndexedDB ====================
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbPut(key, blob) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function dbGet(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbDelete(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // ==================== Config & Batch Persistence ====================
  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG, stickers: [] };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        stickers: Array.isArray(parsed.stickers) ? parsed.stickers : []
      };
    } catch (e) {
      return { ...DEFAULT_CONFIG, stickers: [] };
    }
  }

  function saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (e) {}
  }

  function loadBatchItems() {
    try {
      const raw = sessionStorage.getItem(BATCH_SESSION_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveBatchItems() {
    try {
      sessionStorage.setItem(BATCH_SESSION_KEY, JSON.stringify(batchItems.slice(0, 200)));
    } catch (e) {}
  }

  // ==================== Route Check ====================
  function isDashboardRoute() {
    const p = (location.pathname + location.hash).toLowerCase();
    return (
      p.includes('/dashboard') ||
      p.includes('/admin') ||
      p.includes('/login') ||
      p.includes('/customerconfig') ||
      p.includes('/blockimg')
    );
  }

  function shouldApplyTheme() {
    if (!config.enabled) return false;
    if (!config.applyOnDashboard && isDashboardRoute()) return false;
    return true;
  }

  // ==================== Feature 1: Multi-Select File Upload Enforcer ====================
  function enforceMultiSelectUpload() {
    if (isDashboardRoute()) return;
    document.querySelectorAll('input[type="file"]').forEach((inp) => {
      if (inp.closest('#ins-diy-studio-host')) return;
      if (!inp.multiple) {
        inp.multiple = true;
        inp.setAttribute('multiple', 'multiple');
      }
    });
  }

  document.addEventListener(
    'click',
    (e) => {
      if (isDashboardRoute()) return;
      const target = e.target;
      if (target && target.closest && !target.closest('#ins-diy-studio-host')) {
        enforceMultiSelectUpload();
      }
    },
    true
  );

  // ==================== Feature 2: Upload Response Interceptor for Batch Copy ====================
  function normalizeUploadedUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('/')) return location.origin + trimmed;
    return location.origin + '/' + trimmed;
  }

  function extractUrlsFromPayload(data) {
    const urls = [];
    if (!data) return urls;

    const visit = (item) => {
      if (!item) return;
      if (Array.isArray(item)) {
        item.forEach(visit);
      } else if (typeof item === 'object') {
        const candidate = item.src || item.url || item.link || (item.data && (item.data.src || item.data.url));
        if (typeof candidate === 'string' && (candidate.includes('/file/') || /^https?:\/\//i.test(candidate))) {
          const full = normalizeUploadedUrl(candidate);
          if (full) urls.push(full);
        } else if (Array.isArray(item.data)) {
          visit(item.data);
        }
      }
    };

    visit(data);
    return urls;
  }

  function addBatchUrls(urls) {
    if (!urls || !urls.length) return;
    let added = 0;
    urls.forEach((url) => {
      if (!url) return;
      if (batchItems.some((item) => item.url === url)) return;
      const name = decodeURIComponent(url.split('/').pop() || 'image').split('?')[0];
      batchItems.push({
        id: String(Date.now()) + '_' + Math.random().toString(36).slice(2, 7),
        url,
        name,
        selected: true
      });
      added++;
    });
    if (added > 0) {
      saveBatchItems();
      updateBatchUI();
    }
  }

  function hookUploadNetwork() {
    if (window.__INS_DIY_NET_HOOKED__) return;
    window.__INS_DIY_NET_HOOKED__ = true;

    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = async function (...args) {
        const res = await origFetch.apply(this, args);
        try {
          const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
          if (reqUrl.includes('/upload') && res.ok) {
            const clone = res.clone();
            clone
              .json()
              .then((data) => addBatchUrls(extractUrlsFromPayload(data)))
              .catch(() => {});
          }
        } catch (e) {}
        return res;
      };
    }

    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__insReqUrl = typeof url === 'string' ? url : '';
      return origOpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function (...args) {
      this.addEventListener('load', function () {
        try {
          if (this.__insReqUrl && this.__insReqUrl.includes('/upload') && this.status >= 200 && this.status < 300) {
            const text = this.responseType === '' || this.responseType === 'text' ? this.responseText : '';
            if (text) {
              const data = JSON.parse(text);
              addBatchUrls(extractUrlsFromPayload(data));
            } else if (this.response && typeof this.response === 'object') {
              addBatchUrls(extractUrlsFromPayload(this.response));
            }
          }
        } catch (e) {}
      });
      return origSend.apply(this, args);
    };
  }

  function scanDomForUploadedLinks() {
    if (isDashboardRoute()) return;
    const originEsc = location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(originEsc + '/file/[^\\s"\'<>\\)]+', 'g');
    const found = [];

    document.querySelectorAll('#app input[type="text"], #app textarea').forEach((el) => {
      const val = el.value || '';
      if (!val.includes('/file/')) return;
      const matches = val.match(regex);
      if (matches) found.push(...matches);
    });

    if (found.length) addBatchUrls(found);
  }

  function formatLink(url, name) {
    if (copyFormat === 'md') return `![${name || 'image'}](${url})`;
    if (copyFormat === 'html') return `<img src="${url}" alt="${name || 'image'}" />`;
    return url;
  }

  async function copyText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  async function copySelectedBatchLinks() {
    const selected = batchItems.filter((item) => item.selected);
    if (!selected.length) {
      showToast('请先勾选要复制的链接');
      return;
    }
    const text = selected.map((item) => formatLink(item.url, item.name)).join('\n');
    const ok = await copyText(text);
    if (ok) {
      showToast(`已批量复制 ${selected.length} 条链接（一行一个）`);
    } else {
      showToast('复制失败，请长按手动复制');
    }
  }

  // ==================== Aggressive Background Detection ====================
  function markOriginalBackgrounds() {
    const active = shouldApplyTheme();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;

    document.querySelectorAll('img, video').forEach((el) => {
      if (el.closest('#imgbed-viewer-overlay') || el.closest('#ins-diy-collage-layer') || el.closest('#ins-diy-studio-host')) return;
      const cls = ((el.className || '') + ' ' + (el.id || '')).toLowerCase();
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const isBgName =
        cls.includes('background') ||
        cls.includes('bg-img') ||
        cls.includes('bg_img') ||
        cls.includes('wallpaper') ||
        cls.includes('backdrop');
      const isLarge = rect.width >= vw * 0.65 && rect.height >= vh * 0.55;
      const isFixedBg = (style.position === 'fixed' || style.position === 'absolute') && (Number(style.zIndex) <= 0 || isLarge);

      if (isBgName || isLarge || isFixedBg) {
        if (active) el.setAttribute('data-ins-hidden-bg', '1');
        else el.removeAttribute('data-ins-hidden-bg');
      }
    });

    const candidates = [document.documentElement, document.body, ...document.querySelectorAll('#app, #app div, #app section, #app main')];
    candidates.forEach((el) => {
      if (!el || el.id === 'ins-diy-bg-layer' || el.id === 'ins-diy-bg-img' || el.id === 'ins-diy-bg-mask') return;
      if (el.closest && (el.closest('#ins-diy-collage-layer') || el.closest('#ins-diy-studio-host'))) return;

      const style = window.getComputedStyle(el);
      const bgImg = style.backgroundImage || '';
      if (!bgImg.includes('url(')) return;

      const cls = ((el.className || '') + ' ' + (el.id || '')).toLowerCase();
      const rect = el.getBoundingClientRect();
      const isLarge = rect.width >= vw * 0.65 && rect.height >= vh * 0.55;
      const isBgClass = cls.includes('background') || cls.includes('bg') || cls.includes('upload-home') || el === document.body || el === document.documentElement;

      if (isLarge || isBgClass) {
        if (active) el.setAttribute('data-ins-clear-bg', '1');
        else el.removeAttribute('data-ins-clear-bg');
      }
    });
  }

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      markOriginalBackgrounds();
      enforceMultiSelectUpload();
      scanDomForUploadedLinks();
      applyCustomTitle();
    }, 140);
  }

  // ==================== Layers ====================
  function ensureLayers() {
    if (!document.getElementById('ins-diy-bg-layer')) {
      const bg = document.createElement('div');
      bg.id = 'ins-diy-bg-layer';
      bg.innerHTML = '<div id="ins-diy-bg-img"></div><div id="ins-diy-bg-mask"></div>';
      document.body.prepend(bg);
    }
    if (!document.getElementById('ins-diy-collage-layer')) {
      const collage = document.createElement('div');
      collage.id = 'ins-diy-collage-layer';
      document.body.appendChild(collage);
    }
    if (!document.getElementById('ins-diy-preset-style')) {
      const st = document.createElement('style');
      st.id = 'ins-diy-preset-style';
      document.head.appendChild(st);
    }
    if (!document.getElementById('ins-diy-user-style')) {
      const st = document.createElement('style');
      st.id = 'ins-diy-user-style';
      document.head.appendChild(st);
    }
  }

  async function refreshBackgroundAsset() {
    if (bgObjectUrl) {
      URL.revokeObjectURL(bgObjectUrl);
      bgObjectUrl = null;
    }
    if (config.bgType === 'local') {
      try {
        const blob = await dbGet('bg_image');
        if (blob) bgObjectUrl = URL.createObjectURL(blob);
      } catch (e) {}
    }
    applyTheme();
  }

  async function refreshStickerAssets() {
    for (const url of stickerUrls.values()) URL.revokeObjectURL(url);
    stickerUrls.clear();
    for (const s of config.stickers) {
      try {
        const blob = await dbGet('sticker_' + s.id);
        if (blob) stickerUrls.set(s.id, URL.createObjectURL(blob));
      } catch (e) {}
    }
    renderCollageLayer();
  }

  function hexToRgb(hex) {
    const clean = (hex || '#f4f5f7').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    const num = parseInt(full, 16);
    if (isNaN(num)) return '244, 245, 247';
    return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
  }

  // ==================== Build Preset CSS ====================
  function buildPresetCSS() {
    if (!shouldApplyTheme()) {
      return `#ins-diy-bg-layer, #ins-diy-collage-layer { display: none !important; }`;
    }

    const maskRgb = hexToRgb(config.bgMaskColor);
    const maskAlpha = (config.bgMaskOpacity / 100).toFixed(2);
    const cardAlpha = (config.cardOpacity / 100).toFixed(2);
    const radius = `${config.cardRadius}px`;
    const blur = `${config.cardBlur}px`;
    const maxW = `${config.cardMaxWidth}px`;

    let bgImageCss = `
      radial-gradient(circle at 18% 20%, rgba(235, 238, 244, 0.96) 0%, transparent 52%),
      radial-gradient(circle at 82% 16%, rgba(246, 242, 236, 0.94) 0%, transparent 48%),
      radial-gradient(circle at 50% 88%, rgba(224, 229, 238, 0.92) 0%, transparent 58%),
      linear-gradient(155deg, #f8f8f6 0%, #eff1f5 52%, #e6eaf0 100%)
    `;

    if (config.bgType === 'local' && bgObjectUrl) {
      bgImageCss = `url("${bgObjectUrl}")`;
    } else if (config.bgType === 'url' && config.bgUrl.trim()) {
      bgImageCss = `url("${config.bgUrl.trim().replace(/"/g, '\\"')}")`;
    } else if (config.preset === 'studio') {
      bgImageCss = 'linear-gradient(180deg, #f5f6f8 0%, #eef0f4 100%)';
    }

    let cardBg = `rgba(251, 251, 253, ${cardAlpha})`;
    let cardBorder = '1px solid rgba(255, 255, 255, 0.88)';
    let cardShadow = '0 18px 46px rgba(31, 38, 52, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.92)';
    let innerBg = 'rgba(255, 255, 255, 0.56)';
    let innerBorder = '1px solid rgba(156, 163, 175, 0.24)';
    let extraPresetCss = '';

    if (config.preset === 'polaroid') {
      cardBg = `rgba(253, 252, 250, ${Math.max(0.9, config.cardOpacity / 100).toFixed(2)})`;
      cardBorder = '1px solid rgba(226, 224, 219, 0.95)';
      cardShadow = '0 22px 54px rgba(24, 28, 36, 0.11), 0 2px 6px rgba(24, 28, 36, 0.04)';
      innerBg = 'rgba(245, 245, 247, 0.8)';
      innerBorder = '1px solid rgba(210, 213, 219, 0.75)';
      extraPresetCss = `
        body.ins-studio-active .upload-card {
          padding-bottom: 30px !important;
          border-radius: ${Math.min(config.cardRadius, 12)}px !important;
        }
        body.ins-studio-active .upload-card::after {
          content: "ARCHIVE · MOMENTS";
          display: block;
          text-align: center;
          margin-top: 16px;
          font-size: 10px;
          letter-spacing: 0.28em;
          color: #9ca3af;
          font-weight: 500;
        }
      `;
    } else if (config.preset === 'studio') {
      cardBg = `rgba(255, 255, 255, ${Math.max(0.94, config.cardOpacity / 100).toFixed(2)})`;
      cardBorder = '1px solid rgba(226, 229, 235, 0.98)';
      cardShadow = '0 6px 24px rgba(15, 23, 42, 0.04)';
      innerBg = '#f8f9fb';
      innerBorder = '1px solid #e5e7eb';
    }

    return `
      #ins-diy-bg-layer {
        position: fixed !important;
        inset: 0 !important;
        z-index: 0 !important;
        pointer-events: none !important;
        overflow: hidden !important;
      }
      #ins-diy-bg-img {
        position: absolute;
        inset: -20px;
        background-image: ${bgImageCss};
        background-size: cover;
        background-position: center center;
        background-repeat: no-repeat;
        filter: blur(${config.bgBlur}px);
        transform: scale(${config.bgBlur > 0 ? 1.04 : 1});
        transition: filter 0.25s ease;
      }
      #ins-diy-bg-mask {
        position: absolute;
        inset: 0;
        background: rgba(${maskRgb}, ${maskAlpha});
        transition: background 0.25s ease;
      }
      #ins-diy-collage-layer {
        position: fixed !important;
        inset: 0 !important;
        z-index: 1 !important;
        pointer-events: none !important;
        overflow: hidden !important;
      }
      #ins-diy-collage-layer.editing {
        pointer-events: auto !important;
        z-index: 9990 !important;
        background: rgba(244, 245, 247, 0.16);
      }

      body.ins-studio-active [data-ins-hidden-bg="1"],
      body.ins-studio-active img[class*="background"],
      body.ins-studio-active img[class*="bg-"],
      body.ins-studio-active .background-image1,
      body.ins-studio-active .background-image2,
      body.ins-studio-active .background-image,
      body.ins-studio-active .bg-image,
      body.ins-studio-active .el-carousel.background {
        display: none !important;
        opacity: 0 !important;
        visibility: hidden !important;
        pointer-events: none !important;
      }

      /* Built-in transparent container fix (v5) */
      html.ins-studio-active,
      html[data-ins-clear-bg="1"],
      body.ins-studio-active,
      body.ins-studio-active [data-ins-clear-bg="1"],
      body.ins-studio-active #app,
      body.ins-studio-active #app > div,
      body.ins-studio-active .upload-home,
      body.ins-studio-active .el-container,
      body.ins-studio-active .el-main {
        background: transparent !important;
        background-color: transparent !important;
        background-image: none !important;
      }

      body.ins-studio-active::before,
      body.ins-studio-active::after,
      body.ins-studio-active #app::before,
      body.ins-studio-active #app::after,
      body.ins-studio-active .upload-home::before,
      body.ins-studio-active .upload-home::after {
        background-image: none !important;
        background: transparent !important;
      }

      body.ins-studio-active #app {
        position: relative;
        z-index: auto !important;
      }

      body.ins-studio-active header,
      body.ins-studio-active .header,
      body.ins-studio-active .toolbar,
      body.ins-studio-active .title,
      body.ins-studio-active .site-title,
      body.ins-studio-active .upload-card,
      body.ins-studio-active .el-card,
      body.ins-studio-active .upload-container,
      body.ins-studio-active .link-card,
      body.ins-studio-active .url-card,
      body.ins-studio-active .result-card {
        position: relative;
        z-index: 3;
      }

      body.ins-studio-active {
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Helvetica Neue", sans-serif !important;
        color: #2c3038 !important;
      }

      ${
        config.hideLogo
          ? `
        body.ins-studio-active .logo,
        body.ins-studio-active .site-logo,
        body.ins-studio-active .header-logo,
        body.ins-studio-active img[alt*="logo" i] {
          opacity: 0 !important;
          pointer-events: none !important;
          width: 0 !important;
          overflow: hidden !important;
        }
      `
          : ''
      }
      ${
        config.hideFooter
          ? `
        body.ins-studio-active footer,
        body.ins-studio-active .footer,
        body.ins-studio-active .site-footer,
        body.ins-studio-active .copyright {
          display: none !important;
        }
      `
          : ''
      }

      body.ins-studio-active .title,
      body.ins-studio-active .site-title,
      body.ins-studio-active h1.title,
      body.ins-studio-active .upload-home h1 {
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif !important;
        font-weight: 300 !important;
        letter-spacing: 0.16em !important;
        color: #2c3038 !important;
        text-shadow: 0 2px 14px rgba(255, 255, 255, 0.7) !important;
        font-size: clamp(20px, 4vw, 26px) !important;
      }

      body.ins-studio-active .upload-container,
      body.ins-studio-active .upload-form-wrapper {
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }

      body.ins-studio-active .upload-card,
      body.ins-studio-active .upload-home > .el-card,
      body.ins-studio-active .link-card,
      body.ins-studio-active .url-card,
      body.ins-studio-active .result-card,
      body.ins-studio-active .upload-result,
      body.ins-studio-active .el-card {
        background: ${cardBg} !important;
        backdrop-filter: blur(${blur}) saturate(140%) !important;
        -webkit-backdrop-filter: blur(${blur}) saturate(140%) !important;
        border: ${cardBorder} !important;
        border-radius: ${radius} !important;
        box-shadow: ${cardShadow} !important;
        max-width: min(${maxW}, 92vw) !important;
        box-sizing: border-box !important;
        margin-left: auto !important;
        margin-right: auto !important;
        transition: all 0.25s ease !important;
      }

      body.ins-studio-active .upload-card .el-card,
      body.ins-studio-active .upload-card .upload-form,
      body.ins-studio-active .upload-card .el-card__body,
      body.ins-studio-active .el-card .upload-card,
      body.ins-studio-active .el-card .upload-form,
      body.ins-studio-active .el-card .el-card {
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        max-width: 100% !important;
      }

      body.ins-studio-active .upload-card + *,
      body.ins-studio-active .el-card + .el-card {
        margin-top: 16px !important;
      }

      body.ins-studio-active .el-upload-dragger {
        background: ${innerBg} !important;
        border: 1.5px dashed rgba(148, 156, 170, 0.36) !important;
        border-radius: calc(${radius} - 6px) !important;
        transition: all 0.25s ease !important;
      }
      body.ins-studio-active .el-upload-dragger:hover {
        background: rgba(255, 255, 255, 0.72) !important;
        border-color: rgba(100, 110, 128, 0.55) !important;
      }
      body.ins-studio-active .el-textarea__inner,
      body.ins-studio-active textarea.el-textarea__inner {
        background: ${innerBg} !important;
        border: ${innerBorder} !important;
        border-radius: calc(${radius} - 8px) !important;
        box-shadow: none !important;
        color: #2c3038 !important;
        padding: 14px !important;
      }
      body.ins-studio-active .el-textarea__inner::placeholder {
        color: #9ca3af !important;
      }

      body.ins-studio-active .el-button {
        border-radius: 999px !important;
        font-weight: 450 !important;
        letter-spacing: 0.04em !important;
        transition: all 0.2s ease !important;
      }
      body.ins-studio-active .el-button--primary {
        background: rgba(48, 54, 65, 0.88) !important;
        border-color: rgba(48, 54, 65, 0.12) !important;
        color: #f9fafb !important;
        box-shadow: 0 6px 16px rgba(31, 38, 52, 0.12) !important;
      }
      body.ins-studio-active .el-button--primary:hover {
        background: rgba(34, 39, 48, 0.96) !important;
      }
      body.ins-studio-active .el-button--default,
      body.ins-studio-active .el-button--info,
      body.ins-studio-active .el-radio-button__inner {
        background: rgba(255, 255, 255, 0.68) !important;
        border-color: rgba(160, 168, 180, 0.26) !important;
        color: #4b5260 !important;
      }
      body.ins-studio-active .el-radio-button.is-active .el-radio-button__inner {
        background: #363c48 !important;
        border-color: #363c48 !important;
        color: #ffffff !important;
        box-shadow: none !important;
      }

      ${
        config.monochromeIcons
          ? `
        body.ins-studio-active .el-icon,
        body.ins-studio-active svg:not(.ins-keep-color) {
          color: #5c6472 !important;
          fill: currentColor;
        }
        body.ins-studio-active .el-button--primary .el-icon,
        body.ins-studio-active .el-button--primary svg {
          color: #ffffff !important;
        }
      `
          : ''
      }

      ${extraPresetCss}

      /* 深色模式：卡片和输入框换深底浅字 */
      html.dark body.ins-studio-active { color: #e8eaf0 !important; }
      html.dark body.ins-studio-active .upload-card,
      html.dark body.ins-studio-active .upload-home > .el-card,
      html.dark body.ins-studio-active .link-card,
      html.dark body.ins-studio-active .url-card,
      html.dark body.ins-studio-active .result-card,
      html.dark body.ins-studio-active .upload-result,
      html.dark body.ins-studio-active .el-card {
        background: rgba(30, 33, 41, ${cardAlpha}) !important;
        border-color: rgba(255, 255, 255, 0.12) !important;
        box-shadow: 0 18px 46px rgba(0, 0, 0, 0.35) !important;
      }
      html.dark body.ins-studio-active .upload-card .el-card,
      html.dark body.ins-studio-active .el-card .el-card {
        background: transparent !important;
        border: none !important;
      }
      html.dark body.ins-studio-active .el-upload-dragger,
      html.dark body.ins-studio-active .el-upload-dragger:hover,
      html.dark body.ins-studio-active .el-textarea__inner,
      html.dark body.ins-studio-active .el-button--default,
      html.dark body.ins-studio-active .el-button--info,
      html.dark body.ins-studio-active .el-radio-button:not(.is-active) .el-radio-button__inner {
        background: rgba(255, 255, 255, 0.08) !important;
        color: #e8eaf0 !important;
      }
      html.dark body.ins-studio-active .title,
      html.dark body.ins-studio-active .site-title,
      html.dark body.ins-studio-active .upload-home h1 {
        color: #f2f3f7 !important;
        text-shadow: 0 2px 14px rgba(0, 0, 0, 0.6) !important;
      }
      html.dark body.ins-studio-active .el-icon,
      html.dark body.ins-studio-active svg:not(.ins-keep-color) { color: #cfd3dd !important; }
      ${config.bgType === 'local' || config.bgType === 'url' ? '' : `
      html.dark #ins-diy-bg-img { background-image: linear-gradient(160deg, #191b22, #262a35) !important; }
      html.dark #ins-diy-bg-mask { background: transparent !important; }`}
    `;
  }

  function applyCustomTitle() {
    if (!shouldApplyTheme() || !config.customTitle.trim()) return;
    const titleEl = document.querySelector('.title, .site-title, h1.title');
    if (titleEl && titleEl.textContent !== config.customTitle.trim()) {
      titleEl.textContent = config.customTitle.trim();
    }
  }

  function applyTheme() {
    ensureLayers();
    const active = shouldApplyTheme();
    document.documentElement.classList.toggle('ins-studio-active', active);
    document.body.classList.toggle('ins-studio-active', active);
    markOriginalBackgrounds();
    enforceMultiSelectUpload();

    const presetStyle = document.getElementById('ins-diy-preset-style');
    if (presetStyle) presetStyle.textContent = buildPresetCSS();

    const userStyle = document.getElementById('ins-diy-user-style');
    if (userStyle) userStyle.textContent = active ? (config.customCss || '') : '';

    applyCustomTitle();
    renderCollageLayer();
    updateBatchUI();
  }

  // ==================== Collage Layer ====================
  function renderCollageLayer() {
    const layer = document.getElementById('ins-diy-collage-layer');
    if (!layer) return;
    layer.classList.toggle('editing', editStickersMode);
    layer.innerHTML = '';

    if (!shouldApplyTheme()) return;

    config.stickers.forEach((s) => {
      const url = stickerUrls.get(s.id);
      if (!url) return;

      const wrap = document.createElement('div');
      wrap.style.cssText = `
        position: absolute;
        left: ${s.x}%;
        top: ${s.y}%;
        width: ${s.width}px;
        transform: translate(-50%, -50%) rotate(${s.rotate}deg);
        opacity: ${(s.opacity / 100).toFixed(2)};
        border-radius: ${s.radius}px;
        overflow: hidden;
        box-shadow: 0 12px 32px rgba(24, 28, 36, 0.12);
        border: ${editStickersMode ? '1.5px dashed rgba(60, 68, 82, 0.65)' : '1px solid rgba(255,255,255,0.65)'};
        cursor: ${editStickersMode ? 'grab' : 'default'};
        touch-action: none;
        user-select: none;
      `;

      const img = document.createElement('img');
      img.src = url;
      img.draggable = false;
      img.style.cssText = 'display:block;width:100%;height:auto;pointer-events:none;';
      wrap.appendChild(img);

      if (editStickersMode) {
        let dragging = false;
        const onDown = (e) => {
          dragging = true;
          wrap.style.cursor = 'grabbing';
          e.preventDefault();
        };
        const onMove = (e) => {
          if (!dragging) return;
          const pt = e.touches ? e.touches[0] : e;
          s.x = Math.max(0, Math.min(100, (pt.clientX / window.innerWidth) * 100));
          s.y = Math.max(0, Math.min(100, (pt.clientY / window.innerHeight) * 100));
          wrap.style.left = s.x + '%';
          wrap.style.top = s.y + '%';
        };
        const onUp = () => {
          if (!dragging) return;
          dragging = false;
          wrap.style.cursor = 'grab';
          saveConfig();
        };
        wrap.addEventListener('mousedown', onDown);
        wrap.addEventListener('touchstart', onDown, { passive: false });
        window.addEventListener('mousemove', onMove);
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('mouseup', onUp);
        window.addEventListener('touchend', onUp);
      }

      layer.appendChild(wrap);
    });
  }

  // ==================== Shadow DOM Studio & Batch Copy UI ====================
  let shadowRoot = null;

  function createStudioUI() {
    const oldHost = document.getElementById('ins-diy-studio-host');
    if (oldHost) oldHost.remove();

    const host = document.createElement('div');
    host.id = 'ins-diy-studio-host';
    host.style.cssText = 'position:fixed;z-index:2147483640;inset:0;pointer-events:none;';
    document.body.appendChild(host);

    shadowRoot = host.attachShadow({ mode: 'open' });
    shadowRoot.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", sans-serif; }
        .dock {
          position: fixed;
          left: 16px;
          bottom: 20px;
          display: flex;
          align-items: center;
          gap: 8px;
          pointer-events: none;
          max-width: calc(100vw - 32px);
          flex-wrap: wrap;
        }
        .fab {
          pointer-events: auto;
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 9px 14px;
          border-radius: 999px;
          background: rgba(250, 250, 252, 0.88);
          backdrop-filter: blur(18px) saturate(140%);
          -webkit-backdrop-filter: blur(18px) saturate(140%);
          border: 1px solid rgba(255, 255, 255, 0.94);
          box-shadow: 0 10px 28px rgba(31, 38, 52, 0.12);
          color: #2f3540;
          font-size: 12px;
          font-weight: 500;
          letter-spacing: 0.06em;
          cursor: pointer;
          transition: all 0.22s ease;
          user-select: none;
        }
        .fab:hover { transform: translateY(-2px); background: rgba(255, 255, 255, 0.98); }
        .fab-dot { width: 7px; height: 7px; border-radius: 50%; background: #5c6678; }

        .batch-pill {
          pointer-events: auto;
          display: none;
          align-items: center;
          border-radius: 999px;
          background: rgba(250, 250, 252, 0.9);
          backdrop-filter: blur(18px) saturate(140%);
          -webkit-backdrop-filter: blur(18px) saturate(140%);
          border: 1px solid rgba(255, 255, 255, 0.94);
          box-shadow: 0 10px 28px rgba(31, 38, 52, 0.12);
          overflow: hidden;
        }
        .batch-pill.visible { display: flex; }
        .batch-pill button {
          border: none;
          background: transparent;
          padding: 9px 13px;
          font-size: 12px;
          font-weight: 500;
          color: #2f3540;
          cursor: pointer;
          transition: background 0.18s ease;
          white-space: nowrap;
        }
        .batch-pill button:hover { background: rgba(148, 156, 170, 0.12); }
        .batch-pill .copy-main {
          background: rgba(47, 53, 64, 0.9);
          color: #ffffff;
        }
        .batch-pill .copy-main:hover { background: #1f242d; }

        .drawer-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(28, 32, 40, 0.14);
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.22s ease;
        }
        .drawer-backdrop.open { opacity: 1; pointer-events: auto; }
        .drawer {
          position: fixed;
          left: 16px;
          bottom: 72px;
          width: min(374px, calc(100vw - 32px));
          max-height: min(76vh, 620px);
          display: flex;
          flex-direction: column;
          background: rgba(250, 250, 252, 0.93);
          backdrop-filter: blur(26px) saturate(150%);
          -webkit-backdrop-filter: blur(26px) saturate(150%);
          border: 1px solid rgba(255, 255, 255, 0.95);
          border-radius: 22px;
          box-shadow: 0 24px 60px rgba(24, 30, 42, 0.16);
          color: #2b303a;
          overflow: hidden;
          transform: translateY(14px) scale(0.98);
          opacity: 0;
          pointer-events: none;
          transition: all 0.24s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .drawer.open { transform: translateY(0) scale(1); opacity: 1; pointer-events: auto; }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px 16px 10px;
          border-bottom: 1px solid rgba(148, 156, 170, 0.16);
        }
        .header-title { font-size: 13px; font-weight: 600; letter-spacing: 0.1em; color: #262b34; }
        .header-sub { font-size: 10px; color: #8a92a0; letter-spacing: 0.06em; margin-top: 2px; }
        .close-btn {
          width: 28px; height: 28px; border-radius: 50%; border: none;
          background: rgba(148, 156, 170, 0.14); color: #4b5260; font-size: 15px;
          cursor: pointer; display: flex; align-items: center; justify-content: center;
        }
        .tabs {
          display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px;
          padding: 8px 12px; background: rgba(240, 242, 246, 0.55);
        }
        .tab {
          border: none; background: transparent; padding: 7px 4px; border-radius: 10px;
          font-size: 11.5px; color: #6b7280; cursor: pointer; transition: all 0.18s ease;
        }
        .tab.active { background: #ffffff; color: #1f242d; font-weight: 500; box-shadow: 0 2px 8px rgba(31, 38, 52, 0.06); }
        .body { padding: 14px 16px; overflow-y: auto; flex: 1; font-size: 12px; }
        .section { margin-bottom: 14px; }
        .label { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: #555e6d; margin-bottom: 6px; }
        .val { color: #8a92a0; font-variant-numeric: tabular-nums; }
        .preset-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .preset-card {
          padding: 10px 8px; border-radius: 12px; border: 1px solid rgba(160, 168, 180, 0.25);
          background: rgba(255, 255, 255, 0.65); text-align: center; cursor: pointer; transition: all 0.18s ease;
        }
        .preset-card.active { border-color: #363c48; background: #ffffff; box-shadow: 0 4px 12px rgba(31, 38, 52, 0.08); }
        .preset-name { font-size: 11.5px; font-weight: 500; color: #262b34; }
        .preset-desc { font-size: 10px; color: #8a92a0; margin-top: 3px; }
        input[type="range"] { width: 100%; accent-color: #3a414f; height: 4px; cursor: pointer; }
        input[type="text"], textarea {
          width: 100%; border: 1px solid rgba(160, 168, 180, 0.3); background: rgba(255, 255, 255, 0.8);
          border-radius: 10px; padding: 8px 10px; font-size: 12px; color: #262b34; outline: none;
        }
        textarea.css-editor {
          min-height: 190px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 11.5px; line-height: 1.5; resize: vertical;
        }
        .chips { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
        .chip {
          padding: 4px 9px; border-radius: 999px; border: 1px solid rgba(148, 156, 170, 0.28);
          background: rgba(255, 255, 255, 0.72); font-size: 10.5px; color: #4b5260; cursor: pointer;
        }
        .chip.active {
          background: #2f3540; color: #ffffff; border-color: #2f3540;
        }
        .row { display: flex; align-items: center; justify-content: space-between; padding: 7px 0; border-bottom: 1px solid rgba(148, 156, 170, 0.1); }
        .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
        .btn {
          flex: 1; min-width: 78px; padding: 8px 10px; border-radius: 10px;
          border: 1px solid rgba(148, 156, 170, 0.3); background: rgba(255, 255, 255, 0.82);
          color: #2f3540; font-size: 11.5px; font-weight: 500; cursor: pointer; text-align: center;
        }
        .btn.primary { background: #2f3540; color: #ffffff; border-color: #2f3540; }
        .btn.danger { color: #b45353; border-color: rgba(180, 83, 83, 0.3); }
        .footer-bar {
          display: flex; gap: 6px; padding: 10px 14px;
          border-top: 1px solid rgba(148, 156, 170, 0.16); background: rgba(246, 247, 250, 0.7);
        }
        .toast {
          position: fixed; left: 50%; bottom: 90px; transform: translateX(-50%);
          background: rgba(36, 40, 48, 0.9); color: #fff; padding: 8px 15px;
          border-radius: 999px; font-size: 11.5px; opacity: 0; pointer-events: none; transition: opacity 0.2s ease;
          white-space: nowrap;
        }
        .toast.show { opacity: 1; }
        .sticker-item {
          padding: 10px; border-radius: 12px; background: rgba(255,255,255,0.68);
          border: 1px solid rgba(148,156,170,0.2); margin-bottom: 8px;
        }

        .batch-item {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.76);
          border: 1px solid rgba(148, 156, 170, 0.2);
          margin-bottom: 8px;
          cursor: pointer;
          transition: all 0.16s ease;
        }
        .batch-item.selected {
          border-color: rgba(47, 53, 64, 0.55);
          background: #ffffff;
        }
        .batch-check {
          width: 16px;
          height: 16px;
          accent-color: #2f3540;
          cursor: pointer;
          flex-shrink: 0;
        }
        .batch-thumb {
          width: 40px;
          height: 40px;
          border-radius: 8px;
          object-fit: cover;
          background: #eef0f4;
          flex-shrink: 0;
          border: 1px solid rgba(148, 156, 170, 0.18);
        }
        .batch-meta {
          flex: 1;
          min-width: 0;
        }
        .batch-name {
          font-size: 11.5px;
          font-weight: 500;
          color: #262b34;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .batch-url {
          font-size: 10px;
          color: #8a92a0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          margin-top: 2px;
        }
        .batch-del {
          border: none;
          background: transparent;
          color: #9ca3af;
          font-size: 14px;
          cursor: pointer;
          padding: 4px;
          line-height: 1;
        }
        .batch-del:hover { color: #b45353; }
      </style>

      <div class="drawer-backdrop" id="backdrop"></div>

      <!-- Studio Drawer -->
      <div class="drawer" id="drawer">
        <div class="header">
          <div>
            <div class="header-title">INS STUDIO <span style="font-size:10px;font-weight:400;color:#8a92a0;">v5</span></div>
            <div class="header-sub">多选上传 · 批量复制 · CSS 调试</div>
          </div>
          <button class="close-btn" id="closeBtn" title="收起">×</button>
        </div>
        <div class="tabs" id="tabs">
          <button class="tab active" data-tab="preset">预设质感</button>
          <button class="tab" data-tab="bg">背景墙</button>
          <button class="tab" data-tab="collage">拼贴图</button>
          <button class="tab" data-tab="css">CSS 调试</button>
        </div>
        <div class="body" id="body"></div>
        <div class="footer-bar">
          <button class="btn" id="exportBtn">导出配置</button>
          <button class="btn" id="importBtn">导入</button>
          <button class="btn danger" id="resetBtn">重置</button>
          <input type="file" id="importFile" accept=".json" style="display:none" />
        </div>
      </div>

      <!-- Batch Copy Drawer -->
      <div class="drawer" id="batchDrawer">
        <div class="header">
          <div>
            <div class="header-title">批量链接</div>
            <div class="header-sub" id="batchSub">已选 0 / 0 · 默认一行一个</div>
          </div>
          <button class="close-btn" id="closeBatchBtn" title="收起">×</button>
        </div>
        <div style="padding: 8px 14px; border-bottom: 1px solid rgba(148,156,170,0.14); display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; background:rgba(244,245,248,0.65);">
          <div style="display:flex; gap:5px;" id="formatChips">
            <button class="chip active" data-fmt="url">纯直链</button>
            <button class="chip" data-fmt="md">Markdown</button>
            <button class="chip" data-fmt="html">HTML</button>
          </div>
          <div style="display:flex; gap:5px;">
            <button class="chip" id="selectAllBtn">全选</button>
            <button class="chip" id="invertSelBtn">反选</button>
          </div>
        </div>
        <div class="body" id="batchBody"></div>
        <div class="footer-bar">
          <button class="btn primary" id="batchCopyConfirmBtn">复制选中 (0)</button>
          <button class="btn danger" id="batchClearBtn" style="flex:0 0 68px;min-width:68px;">清空</button>
        </div>
      </div>

      <!-- Bottom-left Dock -->
      <div class="dock">
        <button class="fab" id="fab">
          <span class="fab-dot"></span>
          <span>STUDIO</span>
        </button>
        <div class="batch-pill" id="batchPill">
          <button class="copy-main" id="quickCopyBtn">批量复制 (0)</button>
          <button id="openBatchBtn">多选</button>
        </div>
      </div>

      <div class="toast" id="toast"></div>
    `;

    const fab = shadowRoot.getElementById('fab');
    const drawer = shadowRoot.getElementById('drawer');
    const batchDrawer = shadowRoot.getElementById('batchDrawer');
    const backdrop = shadowRoot.getElementById('backdrop');

    function syncBackdrop() {
      const anyOpen = (panelOpen && !editStickersMode) || batchOpen;
      backdrop.classList.toggle('open', anyOpen);
    }

    function togglePanel(open) {
      panelOpen = typeof open === 'boolean' ? open : !panelOpen;
      if (panelOpen) {
        batchOpen = false;
        batchDrawer.classList.remove('open');
      }
      drawer.classList.toggle('open', panelOpen);
      syncBackdrop();
      if (panelOpen) renderTab();
    }

    function toggleBatch(open) {
      batchOpen = typeof open === 'boolean' ? open : !batchOpen;
      if (batchOpen) {
        panelOpen = false;
        drawer.classList.remove('open');
      }
      batchDrawer.classList.toggle('open', batchOpen);
      syncBackdrop();
      if (batchOpen) renderBatchDrawer();
    }

    fab.addEventListener('click', () => togglePanel());
    shadowRoot.getElementById('closeBtn').addEventListener('click', () => togglePanel(false));
    shadowRoot.getElementById('openBatchBtn').addEventListener('click', () => toggleBatch());
    shadowRoot.getElementById('closeBatchBtn').addEventListener('click', () => toggleBatch(false));
    shadowRoot.getElementById('quickCopyBtn').addEventListener('click', () => copySelectedBatchLinks());
    shadowRoot.getElementById('batchCopyConfirmBtn').addEventListener('click', () => copySelectedBatchLinks());

    backdrop.addEventListener('click', () => {
      togglePanel(false);
      toggleBatch(false);
    });

    shadowRoot.getElementById('formatChips').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      copyFormat = btn.dataset.fmt;
      shadowRoot.querySelectorAll('#formatChips .chip').forEach((c) => c.classList.toggle('active', c.dataset.fmt === copyFormat));
      renderBatchDrawer();
    });

    shadowRoot.getElementById('selectAllBtn').addEventListener('click', () => {
      const allSelected = batchItems.length > 0 && batchItems.every((i) => i.selected);
      batchItems.forEach((i) => (i.selected = !allSelected));
      saveBatchItems();
      updateBatchUI();
    });

    shadowRoot.getElementById('invertSelBtn').addEventListener('click', () => {
      batchItems.forEach((i) => (i.selected = !i.selected));
      saveBatchItems();
      updateBatchUI();
    });

    shadowRoot.getElementById('batchClearBtn').addEventListener('click', () => {
      batchItems = [];
      saveBatchItems();
      updateBatchUI();
      toggleBatch(false);
      showToast('已清空本页批量记录');
    });

    shadowRoot.getElementById('tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.tab');
      if (!btn) return;
      activeTab = btn.dataset.tab;
      shadowRoot.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === activeTab));
      renderTab();
    });

    shadowRoot.getElementById('exportBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ins-imgbed-theme.json';
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('已导出配置 JSON');
    });

    const importFile = shadowRoot.getElementById('importFile');
    shadowRoot.getElementById('importBtn').addEventListener('click', () => importFile.click());
    importFile.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          config = { ...DEFAULT_CONFIG, ...parsed };
          saveConfig();
          applyTheme();
          renderTab();
          showToast('配置已导入并生效');
        } catch (err) {
          showToast('JSON 格式有误');
        }
      };
      reader.readAsText(file);
      importFile.value = '';
    });

    shadowRoot.getElementById('resetBtn').addEventListener('click', async () => {
      config = { ...DEFAULT_CONFIG, stickers: [] };
      editStickersMode = false;
      saveConfig();
      try { await dbDelete('bg_image'); } catch (e) {}
      await refreshBackgroundAsset();
      await refreshStickerAssets();
      renderTab();
      showToast('已恢复默认奶白磨砂风');
    });

    renderTab();
    updateBatchUI();
  }

  function updateBatchUI() {
    if (!shadowRoot) return;
    const pill = shadowRoot.getElementById('batchPill');
    const quickBtn = shadowRoot.getElementById('quickCopyBtn');
    const confirmBtn = shadowRoot.getElementById('batchCopyConfirmBtn');
    const sub = shadowRoot.getElementById('batchSub');

    const total = batchItems.length;
    const selCount = batchItems.filter((i) => i.selected).length;

    if (pill) pill.classList.toggle('visible', total > 0 && !isDashboardRoute());
    if (quickBtn) quickBtn.textContent = `批量复制 (${selCount})`;
    if (confirmBtn) confirmBtn.textContent = `复制选中 (${selCount})`;
    if (sub) sub.textContent = `已选 ${selCount} / ${total} · 默认一行一个`;

    if (batchOpen) renderBatchDrawer();
  }

  function renderBatchDrawer() {
    if (!shadowRoot) return;
    const body = shadowRoot.getElementById('batchBody');
    if (!batchItems.length) {
      body.innerHTML = '<div style="color:#8a92a0;text-align:center;padding:28px 0;">上传图片后，链接会自动汇总到这里供你多选批量复制</div>';
      return;
    }

    body.innerHTML = '';
    batchItems.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'batch-item' + (item.selected ? ' selected' : '');
      const previewText = formatLink(item.url, item.name);
      row.innerHTML = `
        <input type="checkbox" class="batch-check" ${item.selected ? 'checked' : ''} />
        <img class="batch-thumb" src="${item.url}" loading="lazy" alt="" />
        <div class="batch-meta">
          <div class="batch-name">${item.name.replace(/</g, '&lt;')}</div>
          <div class="batch-url">${previewText.replace(/</g, '&lt;')}</div>
        </div>
        <button class="batch-del" title="移除">×</button>
      `;

      const cb = row.querySelector('.batch-check');
      row.addEventListener('click', (e) => {
        if (e.target.closest('.batch-del')) return;
        if (e.target !== cb) cb.checked = !cb.checked;
        item.selected = cb.checked;
        row.classList.toggle('selected', item.selected);
        saveBatchItems();
        updateBatchUI();
      });

      row.querySelector('.batch-del').addEventListener('click', (e) => {
        e.stopPropagation();
        batchItems = batchItems.filter((x) => x.id !== item.id);
        saveBatchItems();
        updateBatchUI();
      });

      body.appendChild(row);
    });
  }

  function showToast(msg) {
    if (!shadowRoot) return;
    const t = shadowRoot.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2000);
  }

  function renderTab() {
    if (!shadowRoot) return;
    const body = shadowRoot.getElementById('body');

    if (activeTab === 'preset') {
      body.innerHTML = `
        <div class="section">
          <div class="label"><span>ins 风排版预设</span></div>
          <div class="preset-grid">
            <div class="preset-card ${config.preset === 'frosted' ? 'active' : ''}" data-preset="frosted">
              <div class="preset-name">奶白磨砂</div>
              <div class="preset-desc">悬浮毛玻璃</div>
            </div>
            <div class="preset-card ${config.preset === 'polaroid' ? 'active' : ''}" data-preset="polaroid">
              <div class="preset-name">拍立得</div>
              <div class="preset-desc">杂志画框留白</div>
            </div>
            <div class="preset-card ${config.preset === 'studio' ? 'active' : ''}" data-preset="studio">
              <div class="preset-name">冷灰极简</div>
              <div class="preset-desc">纯净工作室</div>
            </div>
          </div>
        </div>
        <div class="section">
          <div class="label"><span>毛玻璃模糊度</span><span class="val" id="vBlur">${config.cardBlur}px</span></div>
          <input type="range" id="rBlur" min="0" max="40" value="${config.cardBlur}" />
        </div>
        <div class="section">
          <div class="label"><span>卡片不透明度</span><span class="val" id="vOp">${config.cardOpacity}%</span></div>
          <input type="range" id="rOp" min="20" max="100" value="${config.cardOpacity}" />
        </div>
        <div class="section">
          <div class="label"><span>卡片圆角</span><span class="val" id="vRad">${config.cardRadius}px</span></div>
          <input type="range" id="rRad" min="4" max="36" value="${config.cardRadius}" />
        </div>
        <div class="section">
          <div class="label"><span>卡片最大宽度</span><span class="val" id="vWid">${config.cardMaxWidth}px</span></div>
          <input type="range" id="rWid" min="340" max="820" step="10" value="${config.cardMaxWidth}" />
        </div>
        <div class="section">
          <div class="row"><span>启用美化皮肤</span><input type="checkbox" id="cEnabled" ${config.enabled ? 'checked' : ''} /></div>
          <div class="row"><span>隐藏左上角杂乱 Logo</span><input type="checkbox" id="cLogo" ${config.hideLogo ? 'checked' : ''} /></div>
          <div class="row"><span>隐藏底部版权文字</span><input type="checkbox" id="cFooter" ${config.hideFooter ? 'checked' : ''} /></div>
          <div class="row"><span>图标统一低饱和冷灰</span><input type="checkbox" id="cMono" ${config.monochromeIcons ? 'checked' : ''} /></div>
        </div>
        <div class="section">
          <div class="label"><span>自定义页面标题（留空用原版）</span></div>
          <input type="text" id="iTitle" placeholder="例如：STUDIO / MY GALLERY" value="${(config.customTitle || '').replace(/"/g, '&quot;')}" />
        </div>
      `;

      body.querySelectorAll('.preset-card').forEach((card) => {
        card.addEventListener('click', () => {
          config.preset = card.dataset.preset;
          saveConfig();
          applyTheme();
          renderTab();
        });
      });

      const bindRange = (id, valId, key, unit) => {
        const el = body.querySelector('#' + id);
        const vEl = body.querySelector('#' + valId);
        el.addEventListener('input', () => {
          config[key] = Number(el.value);
          vEl.textContent = el.value + unit;
          saveConfig();
          applyTheme();
        });
      };
      bindRange('rBlur', 'vBlur', 'cardBlur', 'px');
      bindRange('rOp', 'vOp', 'cardOpacity', '%');
      bindRange('rRad', 'vRad', 'cardRadius', 'px');
      bindRange('rWid', 'vWid', 'cardMaxWidth', 'px');

      const bindCheck = (id, key) => {
        body.querySelector('#' + id).addEventListener('change', (e) => {
          config[key] = e.target.checked;
          saveConfig();
          applyTheme();
        });
      };
      bindCheck('cEnabled', 'enabled');
      bindCheck('cLogo', 'hideLogo');
      bindCheck('cFooter', 'hideFooter');
      bindCheck('cMono', 'monochromeIcons');

      body.querySelector('#iTitle').addEventListener('input', (e) => {
        config.customTitle = e.target.value;
        saveConfig();
        applyTheme();
      });
    } else if (activeTab === 'bg') {
      body.innerHTML = `
        <div class="section">
          <div class="label"><span>上传本地背景图（存本机，刷新不丢）</span></div>
          <div class="btn-row">
            <button class="btn primary" id="uploadBgBtn">从相册选图</button>
            <button class="btn" id="defaultBgBtn">用默认极简底</button>
          </div>
          <input type="file" id="bgFile" accept="image/*" style="display:none" />
        </div>
        <div class="section">
          <div class="label"><span>或粘贴图床图片直链</span></div>
          <div class="btn-row">
            <input type="text" id="bgUrlInput" placeholder="https://..." value="${(config.bgUrl || '').replace(/"/g, '&quot;')}" style="flex:2;" />
            <button class="btn" id="applyUrlBtn" style="flex:0 0 64px;min-width:64px;">应用</button>
          </div>
        </div>
        <div class="section">
          <div class="label"><span>背景雾面遮罩浓度</span><span class="val" id="vMask">${config.bgMaskOpacity}%</span></div>
          <input type="range" id="rMask" min="0" max="85" value="${config.bgMaskOpacity}" />
        </div>
        <div class="section">
          <div class="label"><span>背景柔焦模糊</span><span class="val" id="vBgBlur">${config.bgBlur}px</span></div>
          <input type="range" id="rBgBlur" min="0" max="24" value="${config.bgBlur}" />
        </div>
      `;

      const bgFile = body.querySelector('#bgFile');
      body.querySelector('#uploadBgBtn').addEventListener('click', () => bgFile.click());
      bgFile.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        await dbPut('bg_image', file);
        config.bgType = 'local';
        saveConfig();
        await refreshBackgroundAsset();
        showToast('本地背景已换好');
      });

      body.querySelector('#defaultBgBtn').addEventListener('click', () => {
        config.bgType = 'default';
        saveConfig();
        applyTheme();
        showToast('已切回默认奶白冷灰底');
      });

      body.querySelector('#applyUrlBtn').addEventListener('click', () => {
        const url = body.querySelector('#bgUrlInput').value.trim();
        if (!url) return;
        config.bgUrl = url;
        config.bgType = 'url';
        saveConfig();
        applyTheme();
        showToast('背景直链已应用');
      });

      body.querySelector('#rMask').addEventListener('input', (e) => {
        config.bgMaskOpacity = Number(e.target.value);
        body.querySelector('#vMask').textContent = e.target.value + '%';
        saveConfig();
        applyTheme();
      });
      body.querySelector('#rBgBlur').addEventListener('input', (e) => {
        config.bgBlur = Number(e.target.value);
        body.querySelector('#vBgBlur').textContent = e.target.value + 'px';
        saveConfig();
        applyTheme();
      });
    } else if (activeTab === 'collage') {
      body.innerHTML = `
        <div class="section">
          <div class="btn-row">
            <button class="btn primary" id="addStickerBtn">添加拼贴小图</button>
            <button class="btn" id="toggleDragBtn">${editStickersMode ? '完成拖拽摆放' : '开启拖拽摆放'}</button>
          </div>
          <input type="file" id="stickerFile" accept="image/*" style="display:none" />
        </div>
        <div id="stickerList"></div>
      `;

      const stickerFile = body.querySelector('#stickerFile');
      body.querySelector('#addStickerBtn').addEventListener('click', () => stickerFile.click());
      stickerFile.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const id = String(Date.now());
        await dbPut('sticker_' + id, file);
        config.stickers.push({
          id, x: 22 + Math.round(Math.random() * 56), y: 25 + Math.round(Math.random() * 45),
          width: 150, rotate: Math.round((Math.random() - 0.5) * 14), opacity: 92, radius: 12
        });
        saveConfig();
        await refreshStickerAssets();
        renderTab();
        showToast('已添加拼贴图，点“开启拖拽摆放”可移动');
      });

      body.querySelector('#toggleDragBtn').addEventListener('click', () => {
        editStickersMode = !editStickersMode;
        const backdrop = shadowRoot.getElementById('backdrop');
        backdrop.classList.toggle('open', panelOpen && !editStickersMode);
        renderCollageLayer();
        renderTab();
        showToast(editStickersMode ? '现在可直接拖动屏幕上的拼贴图' : '已锁定拼贴位置');
      });

      const list = body.querySelector('#stickerList');
      if (!config.stickers.length) {
        list.innerHTML = '<div style="color:#8a92a0;text-align:center;padding:24px 0;">还没有拼贴图，点上方按钮上传几张做氛围装饰吧</div>';
      } else {
        config.stickers.forEach((s, idx) => {
          const item = document.createElement('div');
          item.className = 'sticker-item';
          item.innerHTML = `
            <div class="label">
              <span>拼贴图 #${idx + 1}</span>
              <button class="chip" data-del="${s.id}" style="color:#b45353;">删除</button>
            </div>
            <div class="label"><span>大小</span><span class="val">${s.width}px</span></div>
            <input type="range" data-k="width" min="60" max="420" value="${s.width}" />
            <div class="label"><span>旋转角度</span><span class="val">${s.rotate}°</span></div>
            <input type="range" data-k="rotate" min="-45" max="45" value="${s.rotate}" />
            <div class="label"><span>透明度</span><span class="val">${s.opacity}%</span></div>
            <input type="range" data-k="opacity" min="15" max="100" value="${s.opacity}" />
          `;
          item.querySelectorAll('input[type="range"]').forEach((inp) => {
            inp.addEventListener('input', () => {
              s[inp.dataset.k] = Number(inp.value);
              saveConfig();
              renderCollageLayer();
            });
          });
          item.querySelector('[data-del]').addEventListener('click', async () => {
            config.stickers = config.stickers.filter((x) => x.id !== s.id);
            saveConfig();
            try { await dbDelete('sticker_' + s.id); } catch (e) {}
            await refreshStickerAssets();
            renderTab();
          });
          list.appendChild(item);
        });
      }
    } else if (activeTab === 'css') {
      body.innerHTML = `
        <div class="section">
          <div class="label"><span>点击快速插入常用选择器</span></div>
          <div class="chips" id="chips">
            <button class="chip" data-snip=".upload-card {\n  \n}\n">上传卡片</button>
            <button class="chip" data-snip=".el-upload-dragger {\n  \n}\n">拖拽区</button>
            <button class="chip" data-snip=".el-textarea__inner {\n  \n}\n">外链输入框</button>
            <button class="chip" data-snip=".title {\n  \n}\n">标题</button>
            <button class="chip" data-snip=".el-button--primary {\n  \n}\n">主按钮</button>
            <button class="chip" data-snip="#ins-diy-bg-mask {\n  \n}\n">背景遮罩</button>
          </div>
          <textarea class="css-editor" id="cssEditor" placeholder="在这里写任意 CSS，输入即刻生效！">${config.customCss || ''}</textarea>
        </div>
        <div class="btn-row">
          <button class="btn" id="copyCssBtn">复制 CSS</button>
          <button class="btn danger" id="clearCssBtn">清空 CSS</button>
        </div>
      `;

      const editor = body.querySelector('#cssEditor');
      editor.addEventListener('input', () => {
        config.customCss = editor.value;
        saveConfig();
        applyTheme();
      });

      body.querySelector('#chips').addEventListener('click', (e) => {
        const chip = e.target.closest('.chip');
        if (!chip) return;
        editor.value = (editor.value ? editor.value + '\n' : '') + chip.dataset.snip;
        config.customCss = editor.value;
        saveConfig();
        applyTheme();
        editor.focus();
      });

      body.querySelector('#copyCssBtn').addEventListener('click', async () => {
        const ok = await copyText(editor.value);
        showToast(ok ? '已复制自定义 CSS' : '请手动全选复制');
      });

      body.querySelector('#clearCssBtn').addEventListener('click', () => {
        editor.value = '';
        config.customCss = '';
        saveConfig();
        applyTheme();
        showToast('已清空自定义 CSS');
      });
    }
  }

  // ==================== Route & DOM Watchers ====================
  function hookHistory() {
    const wrap = (type) => {
      const orig = history[type];
      return function () {
        const rv = orig.apply(this, arguments);
        setTimeout(applyTheme, 80);
        return rv;
      };
    };
    history.pushState = wrap('pushState');
    history.replaceState = wrap('replaceState');
    window.addEventListener('popstate', () => setTimeout(applyTheme, 80));
    window.addEventListener('hashchange', () => setTimeout(applyTheme, 80));
    window.addEventListener('resize', scheduleScan);
  }

  function startObserver() {
    if (observer) observer.disconnect();
    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target && (m.target.id === 'ins-diy-studio-host' || m.target.id === 'ins-diy-collage-layer')) {
          continue;
        }
        scheduleScan();
        break;
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'src']
    });
  }

  // ==================== Init ====================
  async function init() {
    hookUploadNetwork();
    ensureLayers();
    createStudioUI();
    hookHistory();
    await refreshBackgroundAsset();
    await refreshStickerAssets();
    applyTheme();
    startObserver();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
