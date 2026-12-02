/*!
 * NAI 画师串解析 & 管理器 (独立挂件)
 * 跟 diy-studio.js 一样的路子：不碰图床自带的 Vue 代码，自己起一个悬浮面板。
 *
 * 功能：
 *  1. 解析一张图(图床链接 / 本地上传)里 NAI 写进 PNG 的生成参数(Comment 等文本块)
 *  2. 展示：画师串(自动按已保存的预设匹配切分，可手动改)/ 负向提示词 / 画面提示词(仅复制，不保存) / 基本参数(只读)
 *  3. 画师串预设库：以这张图为封面，保存 正向(画师串) + 负向 文本；之后随时翻出来复制
 *
 * 用法：跟 diy-studio.js 一样扔进部署好的静态文件里，再在 index.html 加一行：
 *   <script src="/nai-artist-lib.js?v=1" defer></script>
 */
(function () {
  'use strict';

  if (window.__NAI_ARTIST_LIB_VERSION__ === '1.0') return;
  window.__NAI_ARTIST_LIB_VERSION__ = '1.0';

  const LS_KEY = 'nai_artist_lib_presets_v1';
  const DB_NAME = 'NaiArtistLibDB';
  const DB_STORE = 'covers';
  const DB_VERSION = 1;
  const THUMB_SIZE = 200;

  /* ===================== IndexedDB (封面图存储) ===================== */

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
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

  /* ===================== 预设库 (localStorage 存元数据) ===================== */

  function loadPresets() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function savePresets(list) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(list));
    } catch (e) {
      console.warn('[NaiArtistLib] 预设列表保存失败(可能超出 localStorage 容量):', e);
    }
  }

  async function addPreset({ name, positive, negative, coverBlob }) {
    const list = loadPresets();
    const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    let coverKey = '';
    if (coverBlob) {
      coverKey = id + '_cover';
      try {
        await dbPut(coverKey, coverBlob);
      } catch (e) {
        console.warn('[NaiArtistLib] 封面存储失败:', e);
        coverKey = '';
      }
    }
    list.unshift({
      id,
      name: name || '',
      positive: positive || '',
      negative: negative || '',
      coverKey,
      createdAt: Date.now(),
    });
    savePresets(list);
    return id;
  }

  async function deletePreset(id) {
    const list = loadPresets();
    const idx = list.findIndex(p => p.id === id);
    if (idx === -1) return;
    const [removed] = list.splice(idx, 1);
    savePresets(list);
    if (removed.coverKey) {
      try {
        await dbDelete(removed.coverKey);
      } catch (e) {}
    }
  }

  function updatePreset(id, patch) {
    const list = loadPresets();
    const idx = list.findIndex(p => p.id === id);
    if (idx === -1) return;
    Object.assign(list[idx], patch);
    savePresets(list);
  }

  // 找出已保存预设里，跟给定正向 prompt 开头能对上的那条（取匹配最长的一条）
  function findMatchingPreset(fullPositive) {
    const norm = s => String(s || '').trim().replace(/\s+/g, ' ');
    const text = norm(fullPositive);
    if (!text) return null;
    const list = loadPresets();
    let best = null;
    for (const p of list) {
      const prefix = norm(p.positive);
      if (prefix && text.toLowerCase().startsWith(prefix.toLowerCase())) {
        if (!best || prefix.length > norm(best.positive).length) best = p;
      }
    }
    return best;
  }

  /* ===================== PNG 分块解析 ===================== */

  function readPngChunks(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    for (let i = 0; i < 8; i++) {
      if (bytes[i] !== sig[i]) throw new Error('不是一个合法的 PNG 文件(文件头不对，图床那边可能把它转码/压缩过了)');
    }
    const view = new DataView(arrayBuffer);
    const chunks = [];
    let offset = 8;
    while (offset + 8 <= bytes.length) {
      const length = view.getUint32(offset);
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd > bytes.length) break;
      chunks.push({ type, data: bytes.subarray(dataStart, dataEnd) });
      offset = dataEnd + 4; // 跳过 4 字节 CRC
      if (type === 'IEND') break;
    }
    return chunks;
  }

  function decodeLatinOrUtf8(bytes) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return text;
    } catch (e) {
      // 不是合法 UTF-8，按 PNG 规范应该是 Latin-1
      return new TextDecoder('latin1').decode(bytes);
    }
  }

  async function inflateZlib(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前浏览器不支持解压缮缩的文本块(DecompressionStream 不可用)');
    }
    const ds = new DecompressionStream('deflate'); // PNG 用的是 zlib 包装的 deflate，对应这里的 'deflate'
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function decodeTextChunks(chunks) {
    const out = {}; // { keyword: text }
    for (const chunk of chunks) {
      try {
        if (chunk.type === 'tEXt') {
          const nul = chunk.data.indexOf(0);
          if (nul < 0) continue;
          const keyword = decodeLatinOrUtf8(chunk.data.subarray(0, nul));
          const text = decodeLatinOrUtf8(chunk.data.subarray(nul + 1));
          out[keyword] = text;
        } else if (chunk.type === 'zTXt') {
          const nul = chunk.data.indexOf(0);
          if (nul < 0) continue;
          const keyword = decodeLatinOrUtf8(chunk.data.subarray(0, nul));
          const compressed = chunk.data.subarray(nul + 2); // 跳过 keyword\0 + 1字节压缩方式
          const inflated = await inflateZlib(compressed);
          out[keyword] = decodeLatinOrUtf8(inflated);
        } else if (chunk.type === 'iTXt') {
          let p = 0;
          const d = chunk.data;
          const nul1 = d.indexOf(0, p);
          if (nul1 < 0) continue;
          const keyword = decodeLatinOrUtf8(d.subarray(p, nul1));
          p = nul1 + 1;
          const compressedFlag = d[p]; p += 1;
          p += 1; // compression method，固定跳过
          const nul2 = d.indexOf(0, p);
          if (nul2 < 0) continue;
          p = nul2 + 1; // 跳过 language tag
          const nul3 = d.indexOf(0, p);
          if (nul3 < 0) continue;
          p = nul3 + 1; // 跳过 translated keyword
          const payload = d.subarray(p);
          const text = compressedFlag ? decodeLatinOrUtf8(await inflateZlib(payload)) : decodeLatinOrUtf8(payload);
          out[keyword] = text;
        }
      } catch (e) {
        console.warn('[NaiArtistLib] 文本块解码失败(' + chunk.type + '):', e);
      }
    }
    return out;
  }

  // 常见字段的展示顺序 & 中文标签；没列到的字段会原样追加在后面，不会丢
  const PARAM_LABELS = [
    ['steps', '步数'],
    ['scale', 'CFG/Scale'],
    ['cfg_rescale', 'CFG Rescale'],
    ['sampler', '采样器'],
    ['noise_schedule', '调度器(Schedule)'],
    ['seed', '种子'],
    ['width', '宽'],
    ['height', '高'],
    ['strength', 'Strength(图生图强度)'],
    ['noise', 'Noise'],
    ['uncond_scale', 'Uncond Scale'],
    ['dynamic_thresholding', '动态阈值'],
    ['legacy', 'Legacy'],
    ['legacy_v3_extend', 'Legacy V3 Extend'],
    ['request_type', '生成模式(request_type)'],
  ];

  function buildParsedResult(textChunks) {
    const result = {
      software: textChunks['Software'] || '',
      source: textChunks['Source'] || '',
      title: textChunks['Title'] || '',
      rawComment: textChunks['Comment'] || '',
      positive: '',
      negative: '',
      params: [],
      hasAnyMetadata: Object.keys(textChunks).length > 0,
      charCaptions: null,
    };

    let json = null;
    if (textChunks['Comment']) {
      try {
        json = JSON.parse(textChunks['Comment']);
      } catch (e) {
        console.warn('[NaiArtistLib] Comment 块不是合法 JSON，原样展示:', e);
      }
    }

    if (json) {
      result.positive = typeof json.prompt === 'string' ? json.prompt : '';
      result.negative = typeof json.uc === 'string' ? json.uc : '';

      // V4/V5 可能带了按角色拆开的结构化描述，这里只是附带展示，不影响上面两个主字段
      const v4p = json.v4_prompt && json.v4_prompt.caption;
      const v4n = json.v4_negative_prompt && json.v4_negative_prompt.caption;
      if (v4p || v4n) {
        result.charCaptions = { positive: v4p || null, negative: v4n || null };
      }

      const usedKeys = new Set(['prompt', 'uc', 'v4_prompt', 'v4_negative_prompt']);
      for (const [key, label] of PARAM_LABELS) {
        if (key in json) {
          result.params.push({ key, label, value: json[key] });
          usedKeys.add(key);
        }
      }
      // 没在上面列表里的字段，原样追加在后面，防止漏掉以后 NAI 新加的字段(比如 V5 的精细参考/Vibe 相关字段)
      for (const key of Object.keys(json)) {
        if (!usedKeys.has(key)) {
          result.params.push({ key, label: key, value: json[key] });
        }
      }
    } else if (textChunks['Description']) {
      // 没有 Comment 或解析失败时，Description 里通常也存了一份正向提示词，兜底用一下
      result.positive = textChunks['Description'];
    }

    return result;
  }

  async function parseNaiPng(arrayBuffer) {
    const chunks = readPngChunks(arrayBuffer);
    const textChunks = await decodeTextChunks(chunks);
    const parsed = buildParsedResult(textChunks);
    if (!parsed.hasAnyMetadata) {
      throw new Error('这张图里没读到任何文本元数据块——要么本来就不是 NAI 直接出的图，要么在存进图床之前已经被压缩/转码过，元数据被抹掉了');
    }
    return parsed;
  }

  /* ===================== 取图 ===================== */

  async function fetchImageBytes(url) {
    const res = await fetch(url, { credentials: 'omit', cache: 'no-store' });
    if (!res.ok) throw new Error('图片没取到(HTTP ' + res.status + ')，检查一下链接对不对、或者图床那边有没有限制跨域访问');
    return await res.arrayBuffer();
  }

  function fileToArrayBuffer(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }

  // 把图(bytes/Blob/File)画到 canvas 上存一份小尺寸缩略图，当封面用(节省存储空间，且顺手转成好读的格式)
  function makeThumbnailBlob(source) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(source instanceof Blob ? source : new Blob([source]));
      img.onload = () => {
        const scale = Math.min(1, THUMB_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        canvas.toBlob(blob => {
          URL.revokeObjectURL(url);
          blob ? resolve(blob) : reject(new Error('缩略图生成失败'));
        }, 'image/webp', 0.85);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('图片预览失败，可能不是图片文件'));
      };
      img.src = url;
    });
  }

  /* ===================== 复制到剪贴板 ===================== */

  async function copyText(text, btn) {
    const ok = async () => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          return true;
        } catch (e2) {
          return false;
        }
      }
    };
    const success = await ok();
    if (btn) {
      const old = btn.textContent;
      btn.textContent = success ? '已复制 ✓' : '复制失败';
      setTimeout(() => { btn.textContent = old; }, 1200);
    }
  }

  /* ===================== UI ===================== */

  let panelOpen = false;
  let currentParsed = null; // 当前解析结果
  let currentThumbBlob = null; // 当前这张图生成的缩略图 blob，待存为封面用
  let activeTab = 'parse'; // 'parse' | 'library'

  function injectStyle() {
    if (document.getElementById('nai-artist-lib-style')) return;
    const style = document.createElement('style');
    style.id = 'nai-artist-lib-style';
    style.textContent = `
      #nai-artist-lib-fab{position:fixed;right:16px;bottom:16px;z-index:2147483000;width:48px;height:48px;border-radius:50%;background:#2f6fed;color:#fff;border:none;box-shadow:0 2px 10px rgba(0,0,0,.25);font-size:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;}
      #nai-artist-lib-panel{position:fixed;right:16px;bottom:76px;z-index:2147483000;width:min(380px,calc(100vw - 32px));max-height:min(640px,calc(100vh - 110px));background:#fff;color:#222;border-radius:14px;box-shadow:0 6px 28px rgba(0,0,0,.3);display:flex;flex-direction:column;overflow:hidden;font-size:13px;}
      #nai-artist-lib-panel *{box-sizing:border-box;}
      .nal-header{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#2f6fed;color:#fff;font-weight:600;}
      .nal-close{cursor:pointer;background:none;border:none;color:#fff;font-size:16px;}
      .nal-tabs{display:flex;border-bottom:1px solid #eee;}
      .nal-tab{flex:1;padding:8px;text-align:center;cursor:pointer;color:#666;}
      .nal-tab.active{color:#2f6fed;font-weight:600;border-bottom:2px solid #2f6fed;}
      .nal-body{overflow-y:auto;padding:10px 12px;flex:1;}
      .nal-row{margin-bottom:10px;}
      .nal-label{display:flex;align-items:center;justify-content:space-between;font-weight:600;margin-bottom:4px;color:#444;}
      .nal-copy-btn{font-size:11px;padding:2px 8px;border-radius:6px;border:1px solid #2f6fed;background:#eef3ff;color:#2f6fed;cursor:pointer;}
      .nal-ta{width:100%;min-height:52px;border:1px solid #ddd;border-radius:8px;padding:6px 8px;font-size:12px;resize:vertical;font-family:inherit;}
      .nal-input{width:100%;border:1px solid #ddd;border-radius:8px;padding:6px 8px;font-size:12px;}
      .nal-btn{padding:6px 12px;border-radius:8px;border:none;background:#2f6fed;color:#fff;cursor:pointer;font-size:12px;}
      .nal-btn.secondary{background:#eee;color:#333;}
      .nal-btn-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;}
      .nal-params{font-size:12px;color:#555;max-height:140px;overflow-y:auto;border:1px solid #eee;border-radius:8px;padding:6px 8px;}
      .nal-params div{display:flex;justify-content:space-between;gap:8px;padding:2px 0;border-bottom:1px dashed #eee;word-break:break-all;}
      .nal-hint{color:#999;font-size:11px;line-height:1.5;}
      .nal-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
      .nal-card{border:1px solid #eee;border-radius:10px;overflow:hidden;cursor:pointer;}
      .nal-card img{width:100%;height:80px;object-fit:cover;display:block;background:#f2f2f2;}
      .nal-card .nal-card-name{font-size:11px;padding:4px;text-align:center;color:#555;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .nal-detail{border:1px solid #eee;border-radius:10px;padding:8px;margin-top:8px;}
      .nal-error{color:#c0392b;font-size:12px;white-space:pre-wrap;}
      .nal-loading{color:#2f6fed;font-size:12px;}
    `;
    document.head.appendChild(style);
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.startsWith('on') && typeof attrs[k] === 'function') node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(c => c && node.appendChild(c));
    return node;
  }

  function renderPanel() {
    let panel = document.getElementById('nai-artist-lib-panel');
    if (!panel) {
      panel = el('div', { id: 'nai-artist-lib-panel' });
      document.body.appendChild(panel);
    }
    panel.innerHTML = '';
    panel.appendChild(el('div', { class: 'nal-header' }, [
      el('span', { text: 'NAI 画师串解析 & 管理器' }),
      el('button', { class: 'nal-close', text: '✕', onclick: () => { panelOpen = false; panel.remove(); } }),
    ]));
    const tabs = el('div', { class: 'nal-tabs' }, [
      el('div', { class: 'nal-tab' + (activeTab === 'parse' ? ' active' : ''), text: '解析图片', onclick: () => { activeTab = 'parse'; renderPanel(); } }),
      el('div', { class: 'nal-tab' + (activeTab === 'library' ? ' active' : ''), text: '画师串库', onclick: () => { activeTab = 'library'; renderPanel(); } }),
    ]);
    panel.appendChild(tabs);
    const body = el('div', { class: 'nal-body' });
    panel.appendChild(body);
    if (activeTab === 'parse') renderParseTab(body);
    else renderLibraryTab(body);
  }

  function renderParseTab(body) {
    const urlInput = el('input', { class: 'nal-input', placeholder: '粘贴图片链接(从图床复制链接过来)' });
    const fileInput = el('input', { type: 'file', accept: 'image/png', style: 'display:none' });
    const status = el('div', { class: 'nal-hint' });

    const triggerParse = async source => {
      status.className = 'nal-loading';
      status.textContent = '解析中…';
      currentParsed = null;
      currentThumbBlob = null;
      try {
        let bytes, blobForThumb;
        if (typeof source === 'string') {
          bytes = await fetchImageBytes(source);
          blobForThumb = new Blob([bytes]);
        } else {
          bytes = await fileToArrayBuffer(source);
          blobForThumb = source;
        }
        const parsed = await parseNaiPng(bytes);
        currentParsed = parsed;
        try { currentThumbBlob = await makeThumbnailBlob(blobForThumb); } catch (e) { currentThumbBlob = null; }
        status.className = 'nal-hint';
        status.textContent = '解析完成。';
        renderParseResult(body, parsed);
      } catch (e) {
        status.className = 'nal-error';
        status.textContent = '解析失败：' + (e && e.message ? e.message : e);
      }
    };

    body.appendChild(el('div', { class: 'nal-row' }, [
      el('div', { class: 'nal-label', text: '① 选一张图' }),
      urlInput,
      el('div', { class: 'nal-btn-row' }, [
        el('button', { class: 'nal-btn', text: '解析链接', onclick: () => urlInput.value.trim() && triggerParse(urlInput.value.trim()) }),
        el('button', { class: 'nal-btn secondary', text: '本地上传', onclick: () => fileInput.click() }),
      ]),
      fileInput,
    ]));
    fileInput.addEventListener('change', () => fileInput.files[0] && triggerParse(fileInput.files[0]));
    body.appendChild(status);

    if (currentParsed) renderParseResult(body, currentParsed);
  }

  function renderParseResult(body, parsed) {
    const old = body.querySelector('.nal-result');
    if (old) old.remove();
    const wrap = el('div', { class: 'nal-result' });

    const matched = findMatchingPreset(parsed.positive);
    const norm = s => String(s || '').trim().replace(/\s+/g, ' ');
    let artistText = '';
    let sceneText = parsed.positive;
    if (matched) {
      artistText = matched.positive;
      const idx = norm(parsed.positive).toLowerCase().indexOf(norm(matched.positive).toLowerCase());
      sceneText = idx === 0 ? parsed.positive.slice(matched.positive.trim().length).replace(/^[,，\s]+/, '') : parsed.positive;
    }

    const artistTa = el('textarea', { class: 'nal-ta', rows: 2 });
    artistTa.value = artistText;
    const negTa = el('textarea', { class: 'nal-ta', rows: 3 });
    negTa.value = parsed.negative;
    const sceneTa = el('textarea', { class: 'nal-ta', rows: 4 });
    sceneTa.value = sceneText;

    wrap.appendChild(el('div', { class: 'nal-row' }, [
      el('div', { class: 'nal-label' }, [
        el('span', { text: '画师串' + (matched ? '（自动匹配到预设：' + (matched.name || '未命名') + '）' : '（没匹配到已存的预设，自己从下面画面提示词里剪一段过来）') }),
      ]),
      artistTa,
      el('div', { class: 'nal-btn-row' }, [
        el('button', { class: 'nal-copy-btn', text: '复制', onclick: e => copyText(artistTa.value, e.target) }),
      ]),
    ]));

    wrap.appendChild(el('div', { class: 'nal-row' }, [
      el('div', { class: 'nal-label', text: '负向提示词' }),
      negTa,
      el('div', { class: 'nal-btn-row' }, [
        el('button', { class: 'nal-copy-btn', text: '复制', onclick: e => copyText(negTa.value, e.target) }),
      ]),
    ]));

    wrap.appendChild(el('div', { class: 'nal-row' }, [
      el('div', { class: 'nal-label', text: '画面提示词（只复制用，不会存进预设库）' }),
      sceneTa,
      el('div', { class: 'nal-btn-row' }, [
        el('button', { class: 'nal-copy-btn', text: '复制', onclick: e => copyText(sceneTa.value, e.target) }),
      ]),
    ]));

    if (parsed.params.length) {
      const paramsBox = el('div', { class: 'nal-params' });
      parsed.params.forEach(p => {
        const v = typeof p.value === 'object' ? JSON.stringify(p.value) : String(p.value);
        paramsBox.appendChild(el('div', {}, [el('span', { text: p.label }), el('span', { text: v })]));
      });
      wrap.appendChild(el('div', { class: 'nal-row' }, [
        el('div', { class: 'nal-label', text: '基本参数（只读，知道这张图怎么跑出来的就行）' }),
        paramsBox,
      ]));
    }

    const nameInput = el('input', { class: 'nal-input', placeholder: '给这套画师串起个名字(可不填)' });
    wrap.appendChild(el('div', { class: 'nal-row' }, [
      el('div', { class: 'nal-label', text: '存进画师串库' }),
      nameInput,
      el('div', { class: 'nal-btn-row' }, [
        el('button', {
          class: 'nal-btn', text: matched ? '更新这条预设' : '保存为新预设', onclick: async e => {
            const btn = e.target;
            btn.disabled = true;
            try {
              if (matched) {
                updatePreset(matched.id, { positive: artistTa.value, negative: negTa.value, name: nameInput.value || matched.name });
              } else {
                await addPreset({ name: nameInput.value, positive: artistTa.value, negative: negTa.value, coverBlob: currentThumbBlob });
              }
              btn.textContent = '已保存 ✓';
              setTimeout(() => { btn.textContent = matched ? '更新这条预设' : '保存为新预设'; btn.disabled = false; }, 1200);
            } catch (err) {
              btn.textContent = '保存失败';
              btn.disabled = false;
            }
          }
        }),
      ]),
    ]));

    body.appendChild(wrap);
  }

  async function renderLibraryTab(body) {
    const list = loadPresets();
    if (!list.length) {
      body.appendChild(el('div', { class: 'nal-hint', text: '还没存过画师串，去"解析图片"那边解析一张图之后保存一个吧。' }));
      return;
    }
    const grid = el('div', { class: 'nal-grid' });
    body.appendChild(grid);
    const detailHost = el('div');
    body.appendChild(detailHost);

    for (const p of list) {
      const img = el('img', {});
      if (p.coverKey) {
        dbGet(p.coverKey).then(blob => { if (blob) img.src = URL.createObjectURL(blob); });
      }
      const card = el('div', { class: 'nal-card' }, [
        img,
        el('div', { class: 'nal-card-name', text: p.name || '(未命名)' }),
      ]);
      card.addEventListener('click', () => renderPresetDetail(detailHost, p));
      grid.appendChild(card);
    }
  }

  function renderPresetDetail(host, p) {
    host.innerHTML = '';
    const posTa = el('textarea', { class: 'nal-ta', rows: 3 });
    posTa.value = p.positive;
    const negTa = el('textarea', { class: 'nal-ta', rows: 3 });
    negTa.value = p.negative;
    host.appendChild(el('div', { class: 'nal-detail' }, [
      el('div', { class: 'nal-label', text: '正向(画师串)' }),
      posTa,
      el('div', { class: 'nal-btn-row' }, [el('button', { class: 'nal-copy-btn', text: '复制', onclick: e => copyText(posTa.value, e.target) })]),
      el('div', { class: 'nal-label', style: 'margin-top:8px', text: '负向' }),
      negTa,
      el('div', { class: 'nal-btn-row' }, [el('button', { class: 'nal-copy-btn', text: '复制', onclick: e => copyText(negTa.value, e.target) })]),
      el('div', { class: 'nal-btn-row', style: 'margin-top:8px' }, [
        el('button', {
          class: 'nal-btn secondary', text: '删除这条', onclick: async e => {
            if (!confirm('确定删除这条画师串预设吗？')) return;
            await deletePreset(p.id);
            host.innerHTML = '';
            renderPanel();
          }
        }),
      ]),
    ]));
  }

  function togglePanel() {
    panelOpen = !panelOpen;
    if (panelOpen) renderPanel();
    else { const p = document.getElementById('nai-artist-lib-panel'); if (p) p.remove(); }
  }

  function mountFab() {
    if (document.getElementById('nai-artist-lib-fab')) return;
    const fab = el('button', { id: 'nai-artist-lib-fab', title: 'NAI 画师串解析 & 管理器', text: '🎨', onclick: togglePanel });
    document.body.appendChild(fab);
  }

  function init() {
    injectStyle();
    if (document.body) mountFab();
    else document.addEventListener('DOMContentLoaded', mountFab);
  }

  init();
})();
