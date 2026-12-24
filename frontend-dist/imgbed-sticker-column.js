/*!
 * 图床表情包专栏 v1.1 (适配 CloudFlare-ImgBed / Sanyue-ImgHub)
 * 独立注入脚本，不依赖站点前端源码：
 * - 悬浮按钮（右下角）打开面板
 * - 支持多选图片直接上传到本站 /upload 接口（可选 uploadFolder 分组目录）
 * - 也支持粘贴已有图片直链，手动补充名称与描述
 * - 每条记录可编辑「名称」「画面描述/情绪」
 * - 一键复制 / 下载 为 `名称 | 描述 | 链接`（或 `名称 | 链接`）格式的 txt，
 *   可直接用「小手机表情包管理器」的「导入 TXT」功能导入对应分组
 * v1.1: 已登录管理员时自动用登录会话上传，不用再填密码/Token（带 credentials:'include'，
 *   命中后台 admin session 即可直接通过鉴权），密码/Token 收进「高级设置」仅作兜底
 */
(function () {
  'use strict';

  if (window.__IMGBED_STICKER_COLUMN_VERSION__ === '1.3') return;
  window.__IMGBED_STICKER_COLUMN_VERSION__ = '1.3';

  const CFG_KEY = 'imgbed_sticker_column_cfg_v1';

  function loadCfg() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      return raw ? JSON.parse(raw) : { authType: 'authCode', token: '', folder: '' };
    } catch (e) {
      return { authType: 'authCode', token: '', folder: '' };
    }
  }
  function saveCfg(cfg) {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {}
  }
  let cfg = loadCfg();

  // 行数据：{ id, name, desc, url, thumb }
  let rows = [];
  let rowSeq = 1;

  function sanitizeFolderSeg(name) {
    return String(name || '').replace(/[\\/:*?"<>|]+/g, '_').trim();
  }

  async function uploadOne(file) {
    let uploadUrl = location.origin + '/upload';
    const headers = {};
    const qs = [];
    // 优先靠已登录的管理员会话鉴权（随 fetch 自动带上登录 cookie，不用填密码/Token）；
    // 只有手动填了密码/Token 时才额外带上，作为会话失效时的兜底。
    if (cfg.authType === 'authCode' && cfg.token) qs.push(`authCode=${encodeURIComponent(cfg.token)}`);
    else if (cfg.authType === 'bearer' && cfg.token) headers['Authorization'] = `Bearer ${cfg.token}`;
    const folder = sanitizeFolderSeg(cfg.folder);
    if (folder) qs.push(`uploadFolder=${encodeURIComponent(folder)}`);
    if (qs.length) uploadUrl += `?${qs.join('&')}`;

    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(uploadUrl, { method: 'POST', headers, body: fd, credentials: 'include' });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`未授权 (${res.status})，请确认已登录管理员账号，或在「高级设置」里填一次上传密码/Token`);
    }
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`上传失败 (${res.status}): ${t.slice(0, 80)}`);
    }
    const data = await res.json();
    let src = (Array.isArray(data) && data[0]?.src) || data?.src || data?.url || data?.data?.url || '';
    if (!src) throw new Error('上传成功但未解析到图片地址');
    return /^https?:\/\//i.test(src) ? src : location.origin + (src.startsWith('/') ? src : '/' + src);
  }

  function addRow(name, url, desc) {
    rows.push({ id: 'r' + (rowSeq++), name: name || '', url: url || '', desc: desc || '' });
  }

  function buildLines(withDesc) {
    return rows
      .filter(r => r.name.trim() && r.url.trim())
      .map(r => {
        const name = r.name.trim();
        const url = r.url.trim();
        const desc = (r.desc || '').trim();
        if (withDesc && desc) return `${name} | ${desc} | ${url}`;
        return `${name} | ${url}`;
      })
      .join('\n');
  }

  // ==================== UI ====================
  let shadowRoot = null;
  let panelOpen = false;

  // 跟随图床当前主题；独立 Shadow DOM 不受站点皮肤 CSS 影响，因此在宿主节点同步主题状态。
  function detectDarkTheme() {
    const roots = [document.documentElement, document.body].filter(Boolean);
    for (const el of roots) {
      const marker = [el.className, el.getAttribute('data-theme'), el.getAttribute('data-color-scheme'), el.getAttribute('theme'), el.getAttribute('class')]
        .filter(Boolean).join(' ').toLowerCase();
      if (/(^|[\s_-])(dark|night)([\s_-]|$)/.test(marker) || marker.includes('theme-dark')) return true;
      if (/(^|[\s_-])(light|day)([\s_-]|$)/.test(marker) || marker.includes('theme-light')) return false;
    }
    const candidates = [document.querySelector('#app'), document.querySelector('main'), document.body].filter(Boolean);
    for (const el of candidates) {
      const bg = getComputedStyle(el).backgroundColor;
      const m = bg.match(/rgba?\((\d+)[, ]+([\d.]+)[, ]+([\d.]+)/i);
      if (!m || (bg.startsWith('rgba') && Number(m[4] || 1) === 0)) continue;
      const [r,g,b] = [Number(m[1]),Number(m[2]),Number(m[3])];
      if (r+g+b < 330) return true;
      if (r+g+b > 570) return false;
    }
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function syncStickerTheme() {
    const host = document.getElementById('imgbed-sticker-column-host');
    if (host) host.dataset.theme = detectDarkTheme() ? 'dark' : 'light';
  }
  let stickerThemeObserver = null;
  function watchStickerTheme() {
    syncStickerTheme();
    if (stickerThemeObserver) stickerThemeObserver.disconnect();
    stickerThemeObserver = new MutationObserver(syncStickerTheme);
    [document.documentElement, document.body].filter(Boolean).forEach(el => {
      stickerThemeObserver.observe(el, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-scheme', 'theme', 'style'] });
    });
    if (window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      if (media.addEventListener) media.addEventListener('change', syncStickerTheme);
      else if (media.addListener) media.addListener(syncStickerTheme);
    }
  }

  function createUI() {
    const host = document.createElement('div');
    host.id = 'imgbed-sticker-column-host';
    host.style.cssText = 'position:fixed;z-index:2147483640;inset:0;pointer-events:none;';
    document.body.appendChild(host);
    watchStickerTheme();
    shadowRoot = host.attachShadow({ mode: 'open' });

    shadowRoot.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; }
        .fab {
          position: fixed; right: 16px; bottom: 20px; pointer-events: auto;
          display: flex; align-items: center; gap: 7px; padding: 9px 15px; border-radius: 999px;
          background: rgba(36,41,47,0.92); color: #fff; font-size: 12px; font-weight: 500;
          letter-spacing: 0.04em; cursor: pointer; box-shadow: 0 10px 28px rgba(0,0,0,0.22);
        }
        .panel {
          position: fixed; right: 16px; bottom: 70px; width: min(480px, calc(100vw - 32px));
          max-height: min(78vh, 640px); display: none; flex-direction: column;
          background: #fff; color: #1f2328; border-radius: 14px; overflow: hidden;
          box-shadow: 0 20px 56px rgba(0,0,0,0.28); pointer-events: auto;
          border: 1px solid #e4e6ea;
        }
        .fab { border:1px solid rgba(255,255,255,.22); transition:background .18s ease,color .18s ease,border-color .18s ease,box-shadow .18s ease,transform .18s ease; }
        .fab:hover { background:#343b46; box-shadow:0 12px 32px rgba(0,0,0,.28); }
        .fab:active { transform:translateY(1px) scale(.97); }
        .fab:focus-visible { outline:2px solid #8caeff; outline-offset:3px; }
        .panel.open { display: flex; }
        .hd { display:flex; align-items:center; justify-content:space-between; padding:12px 14px; background:#f7f8fa; border-bottom:1px solid #e4e6ea; }
        .hd b { font-size: 13px; }
        .x { border:none; background:transparent; font-size:16px; cursor:pointer; color:#555; }
        .body { padding: 12px 14px; overflow-y: auto; flex:1; font-size: 12.5px; }
        .row { display:flex; gap:6px; align-items:center; margin-bottom: 8px; flex-wrap: wrap; }
        input[type=text], input[type=password] {
          border:1px solid #d7dae0; border-radius:6px; padding:6px 8px; font-size:12.5px; outline:none;
        }
        .btn { border:1px solid #d7dae0; background:#fff; border-radius:6px; padding:6px 10px; font-size:12px; cursor:pointer; }
        .btn.primary { background:#24292f; color:#fff; border-color:#24292f; }
        .list { margin-top: 8px; }
        .item { display:flex; gap:8px; align-items:flex-start; padding:8px; border:1px solid #eceff3; border-radius:8px; margin-bottom:6px; }
        .item img { width:48px; height:48px; object-fit:contain; border-radius:6px; background:#f3f4f6; flex-shrink:0; }
        .item .fields { flex:1; display:flex; flex-direction:column; gap:4px; }
        .item .fields input { width:100%; }
        .item .del { border:none; background:transparent; color:#999; cursor:pointer; font-size:14px; }
        .hint { font-size: 11.5px; color:#8a92a0; line-height:1.5; }
        .foot { display:flex; gap:6px; flex-wrap:wrap; padding:10px 14px; border-top:1px solid #e4e6ea; background:#fafbfc; }
        .status { font-size:11.5px; color:#555; width:100%; }

        :host([data-theme="dark"]) .panel { background:#171a20; color:#e7eaf0; border-color:#343a46; }
        :host([data-theme="dark"]) .hd { background:#202530; border-color:#343a46; color:#eef1f6; }
        :host([data-theme="dark"]) .hd b,
        :host([data-theme="dark"]) .body,
        :host([data-theme="dark"]) .status { color:#e2e6ed; }
        :host([data-theme="dark"]) .x { color:#c4cad4; }
        :host([data-theme="dark"]) input,
        :host([data-theme="dark"]) select,
        :host([data-theme="dark"]) textarea { background:#222833; color:#edf0f5; border-color:#414958; color-scheme:dark; }
        :host([data-theme="dark"]) input::placeholder,
        :host([data-theme="dark"]) textarea::placeholder { color:#8993a3; }
        :host([data-theme="dark"]) .btn { background:#252c37; color:#e5e9f0; border-color:#414958; }
        :host([data-theme="dark"]) .btn.primary { background:#e6eaf0; color:#171b22; border-color:#e6eaf0; }
        :host([data-theme="dark"]) .item { background:#202630; border-color:#394250; }
        :host([data-theme="dark"]) .item img { background:#171c24; }
        :host([data-theme="dark"]) .item .del { color:#aeb7c5; }
        :host([data-theme="dark"]) .hint { color:#a4adbb; }
        :host([data-theme="dark"]) .foot { background:#1d232d; border-color:#343c49; }
        :host([data-theme="dark"]) .fab { background:rgba(225,231,240,.94); color:#171b22; border-color:rgba(255,255,255,.5); box-shadow:0 8px 24px rgba(0,0,0,.42); }
        :host([data-theme="dark"]) .fab:hover { background:#fff; color:#10141a; box-shadow:0 12px 30px rgba(0,0,0,.5); }
        :host([data-theme="dark"]) .fab:active { background:#d4dce8; }
        :host([data-theme="dark"]) .fab:focus-visible { outline-color:#a9c5ff; }
      </style>
      <button class="fab" id="fab">🏷️ 表情包专栏</button>
      <div class="panel" id="panel">
        <div class="hd"><b>表情包专栏 · 批量编辑</b><button class="x" id="closeBtn">×</button></div>
        <div class="body">
          <div class="row">
            <input type="text" id="folder" placeholder="上传目录(可选，如 柴犬)" style="flex:1;min-width:120px;">
            <button class="btn" id="pickBtn">📁 选图上传</button>
            <input type="file" id="fileInput" multiple style="display:none;">
            <button class="btn" id="pasteBtn">＋ 粘贴已有链接</button>
          </div>
          <div class="hint">已登录管理员的话直接传就行，不用填密码/Token。</div>
          <details style="margin:4px 0 8px;">
            <summary style="cursor:pointer;font-size:11.5px;color:#8a92a0;">高级设置（会话失效时的兜底，通常不用管）</summary>
            <div class="row" style="margin-top:6px;">
              <select id="authType" class="btn">
                <option value="authCode">上传密码</option>
                <option value="bearer">API Token</option>
              </select>
              <input type="password" id="token" placeholder="上传密码 / Token（留空=用登录会话）" style="flex:1;min-width:160px;">
            </div>
          </details>
          <div class="hint">多选上传或粘贴链接后，在下面填写「名称」与「画面描述/情绪」，即可一键导出成 小手机表情包管理器 可直接导入的格式。</div>
          <div class="list" id="list"></div>
        </div>
        <div class="foot">
          <button class="btn primary" id="copyWithDesc">复制 名称|描述|链接</button>
          <button class="btn" id="copyNoDesc">复制 名称|链接</button>
          <button class="btn" id="downloadTxt">下载 TXT</button>
          <button class="btn" id="clearAll">清空列表</button>
          <div class="status" id="status"></div>
        </div>
      </div>
    `;

    const fab = shadowRoot.getElementById('fab');
    const panel = shadowRoot.getElementById('panel');
    fab.onclick = () => { panelOpen = !panelOpen; panel.classList.toggle('open', panelOpen); if (panelOpen) renderList(); };
    shadowRoot.getElementById('closeBtn').onclick = () => { panelOpen = false; panel.classList.remove('open'); };

    const authTypeSel = shadowRoot.getElementById('authType');
    const tokenInput = shadowRoot.getElementById('token');
    const folderInput = shadowRoot.getElementById('folder');
    authTypeSel.value = cfg.authType || 'authCode';
    tokenInput.value = cfg.token || '';
    folderInput.value = cfg.folder || '';
    const persistCfg = () => {
      cfg = { authType: authTypeSel.value, token: tokenInput.value.trim(), folder: folderInput.value.trim() };
      saveCfg(cfg);
    };
    authTypeSel.addEventListener('change', persistCfg);
    tokenInput.addEventListener('change', persistCfg);
    folderInput.addEventListener('change', persistCfg);

    const statusEl = shadowRoot.getElementById('status');
    const setStatus = (msg) => { statusEl.textContent = msg || ''; };

    const fileInput = shadowRoot.getElementById('fileInput');
    shadowRoot.getElementById('pickBtn').onclick = () => fileInput.click();
    fileInput.onchange = async (e) => {
      const files = Array.from(e.target.files || []).filter(f => f.type.startsWith('image/') || !f.type || /\.(gif|png|jpe?g|webp|bmp)$/i.test(f.name));
      fileInput.value = '';
      if (!files.length) return;
      let ok = 0, fail = 0;
      for (const file of files) {
        setStatus(`正在上传 ${ok + fail + 1}/${files.length}: ${file.name}`);
        try {
          const url = await uploadOne(file);
          const baseName = file.name.replace(/\.[^.]+$/, '').trim() || ('表情_' + Date.now());
          addRow(baseName, url, '');
          ok++;
        } catch (err) {
          fail++;
          setStatus(`「${file.name}」上传失败：${err.message}`);
        }
        renderList();
      }
      setStatus(`上传完成：成功 ${ok}，失败 ${fail}`);
    };

    shadowRoot.getElementById('pasteBtn').onclick = () => {
      const text = prompt('粘贴图片直链，每行一个（已有图片，不会重新上传）：', '');
      if (!text) return;
      const urls = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      urls.forEach((u, i) => addRow(`表情_${Date.now()}_${i}`, u, ''));
      renderList();
    };

    shadowRoot.getElementById('copyWithDesc').onclick = () => copyLines(true);
    shadowRoot.getElementById('copyNoDesc').onclick = () => copyLines(false);
    shadowRoot.getElementById('downloadTxt').onclick = () => {
      const content = buildLines(true);
      if (!content) { setStatus('列表为空，没有可导出的内容'); return; }
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `表情包专栏_${new Date().toISOString().slice(0, 10)}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    shadowRoot.getElementById('clearAll').onclick = () => {
      if (rows.length && !confirm('确定清空当前列表吗？（不会删除图床里已上传的图片）')) return;
      rows = []; renderList();
    };

    function copyLines(withDesc) {
      const content = buildLines(withDesc);
      if (!content) { setStatus('列表为空，没有可复制的内容'); return; }
      navigator.clipboard.writeText(content).then(
        () => setStatus('已复制，可直接粘贴进「小手机表情包管理器」的批量导入框'),
        () => setStatus('复制失败，请手动选中文本复制')
      );
    }

    function renderList() {
      const list = shadowRoot.getElementById('list');
      list.innerHTML = '';
      if (!rows.length) {
        list.innerHTML = '<div class="hint">还没有条目，点上方「选图上传」或「粘贴已有链接」添加。</div>';
        return;
      }
      rows.forEach(r => {
        const item = document.createElement('div');
        item.className = 'item';
        item.innerHTML = `
          <img src="${r.url}" referrerpolicy="no-referrer" loading="lazy">
          <div class="fields">
            <input type="text" data-k="name" value="${r.name.replace(/"/g, '&quot;')}" placeholder="名称">
            <input type="text" data-k="desc" value="${(r.desc || '').replace(/"/g, '&quot;')}" placeholder="画面描述 / 情绪">
            <input type="text" data-k="url" value="${r.url.replace(/"/g, '&quot;')}" placeholder="链接">
          </div>
          <button class="del" title="删除">×</button>
        `;
        item.querySelectorAll('input').forEach(inp => {
          inp.addEventListener('input', () => { r[inp.dataset.k] = inp.value; });
        });
        item.querySelector('.del').onclick = () => { rows = rows.filter(x => x.id !== r.id); renderList(); };
        list.appendChild(item);
      });
    }

    renderList();
  }

  function init() {
    createUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
