/* 工具箱：把散落的悬浮按钮收成一个入口。不改原功能和已保存数据，只隐藏原按钮并代为点击。 */
(function () {
  'use strict';
  if (window.__IMGBED_TOOLBOX_VERSION__ === '1.4') return;
  window.__IMGBED_TOOLBOX_VERSION__ = '1.4';

  const svg = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const shadow = id => document.getElementById(id)?.shadowRoot?.getElementById('fab');
  const tools = [
    { name: '表情', find: () => shadow('imgbed-sticker-column-host'),
      icon: svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5q3.5 3 7 0M9 9.5h.01M15 9.5h.01"/>') },
    { name: '画师', find: () => document.getElementById('nai-artist-lib-fab'),
      icon: svg('<path d="M12 3a9 9 0 100 18c2 0 2-1.5 1.5-2.5s0-2.500 2-2.500H18a3 3 0 003-3c0-5.500-4-10-9-10z"/><path d="M7.5 11h.01M10 7.500h.01M15 7.500h.01"/>') },
    { name: '皮肤', find: () => shadow('ins-diy-studio-host'),
      icon: svg('<path d="M8 4L3 7.500l2.500 4L7 10.500V20h10v-9.500l1.500 1 2.500-4L16 4c-1 3-7 3-8 0z"/>') },
    { name: '阅图', action: () => window.dispatchEvent(new Event('imgbed:open-view-once')),
      icon: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>') },
  ];

  function detectDarkTheme() {
    for (const el of [document.documentElement, document.body].filter(Boolean)) {
      const marker = [el.className, el.getAttribute('data-theme'), el.getAttribute('data-color-scheme'), el.getAttribute('theme')].filter(Boolean).join(' ').toLowerCase();
      if (/(^|[\s_-])(dark|night)([\s_-]|$)/.test(marker) || marker.includes('theme-dark')) return true;
      if (/(^|[\s_-])(light|day)([\s_-]|$)/.test(marker) || marker.includes('theme-light')) return false;
    }
    for (const el of [document.querySelector('#app'), document.querySelector('main'), document.body].filter(Boolean)) {
      const parts = getComputedStyle(el).backgroundColor.replace('rgba(','').replace('rgb(','').replace(')','').split(',');
      if (parts.length < 3) continue;
      const total = Number(parts[0]) + Number(parts[1]) + Number(parts[2]);
      if (total < 330) return true;
      if (total > 570) return false;
    }
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  const host = document.createElement('div');
  host.id = 'imgbed-toolbox-host';
  const syncTheme = () => { host.dataset.theme = detectDarkTheme() ? 'dark' : 'light'; };
  syncTheme();
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host{position:fixed;right:16px;bottom:16px;z-index:2147483641;
      --toolbox-bg:var(--imgbed-toolbox-bg,rgba(255,255,255,.94));
      --toolbox-color:var(--imgbed-toolbox-color,#424b5b);
      --toolbox-border:var(--imgbed-toolbox-border,rgba(145,153,168,.42));
      --toolbox-shadow:var(--imgbed-toolbox-shadow,0 5px 20px rgba(25,32,45,.18));
      --toolbox-hover-bg:var(--imgbed-toolbox-hover-bg,#fff);
      --toolbox-hover-color:var(--imgbed-toolbox-hover-color,#202735);
      --toolbox-active-bg:var(--imgbed-toolbox-active-bg,#e9edf3)}
    button{border:1px solid var(--toolbox-border);background:var(--toolbox-bg);color:var(--toolbox-color);
      box-shadow:var(--toolbox-shadow);cursor:pointer;font:12px sans-serif;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
      backdrop-filter:blur(16px) saturate(150%);-webkit-backdrop-filter:blur(16px) saturate(150%);
      transition:background .18s ease,color .18s ease,border-color .18s ease,box-shadow .18s ease,transform .18s ease}
    button:hover{background:var(--toolbox-hover-bg);color:var(--toolbox-hover-color)}
    button:active{background:var(--toolbox-active-bg);transform:scale(.96)}
    button:focus-visible{outline:2px solid var(--imgbed-toolbox-focus,#86aaff);outline-offset:3px}
    #main{width:46px;height:46px;border-radius:50%;margin-left:auto;touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab}#main.dragging{cursor:grabbing;transition:none;}
    #menu{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;margin-bottom:8px;width:118px}
    #menu[hidden]{display:none}
    #menu button{box-sizing:border-box;flex:0 0 56px;width:56px;height:56px;border-radius:14px}
    :host([data-theme='dark']){--toolbox-bg:var(--imgbed-toolbox-bg,rgba(35,42,53,.94));
      --toolbox-color:var(--imgbed-toolbox-color,#e8edf5);
      --toolbox-border:var(--imgbed-toolbox-border,rgba(145,158,180,.38));
      --toolbox-shadow:var(--imgbed-toolbox-shadow,0 7px 24px rgba(0,0,0,.42));
      --toolbox-hover-bg:var(--imgbed-toolbox-hover-bg,#465267);
      --toolbox-hover-color:var(--imgbed-toolbox-hover-color,#fff);
      --toolbox-active-bg:var(--imgbed-toolbox-active-bg,#303a4a)}
  </style><button id="main" type="button" aria-label="工具箱"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg></button><div id="menu" hidden style="display:none"></div>`;
  const menu = root.getElementById('menu');
  const main = root.getElementById('main');
  const positionKey = 'imgbed-toolbox-position-v1';
  let moved = false, pointerStart = null, dragOrigin = null;
  try {
    const saved = JSON.parse(localStorage.getItem(positionKey) || 'null');
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      host.style.left = saved.x + 'px'; host.style.top = saved.y + 'px';
      host.style.right = 'auto'; host.style.bottom = 'auto';
    }
  } catch {}
  const clampPosition = (x, y) => ({
    x: Math.max(8, Math.min(x, window.innerWidth - 54)),
    y: Math.max(8, Math.min(y, window.innerHeight - 54))
  });
  main.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = host.getBoundingClientRect();
    pointerStart = { id:e.pointerId, x:e.clientX, y:e.clientY };
    dragOrigin = { x:rect.left, y:rect.top };
    moved = false;
    main.setPointerCapture?.(e.pointerId);
  });
  main.addEventListener('pointermove', e => {
    if (!pointerStart || e.pointerId !== pointerStart.id) return;
    const dx=e.clientX-pointerStart.x, dy=e.clientY-pointerStart.y;
    if (!moved && Math.hypot(dx,dy) < 7) return;
    moved = true; main.classList.add('dragging');
    const p=clampPosition(dragOrigin.x+dx,dragOrigin.y+dy);
    host.style.left=p.x+'px'; host.style.top=p.y+'px';
    host.style.right='auto'; host.style.bottom='auto';
  });
  const endDrag = e => {
    if (!pointerStart || e.pointerId !== pointerStart.id) return;
    if (moved) {
      const r=host.getBoundingClientRect();
      try { localStorage.setItem(positionKey, JSON.stringify({x:r.left,y:r.top})); } catch {}
    }
    pointerStart=null; dragOrigin=null;
    main.classList.remove('dragging');
  };
  main.addEventListener('pointerup',endDrag);
  main.addEventListener('pointercancel',endDrag);
  main.addEventListener('click', e => {
    e.stopPropagation();
    if (moved) { moved=false; return; }
    menu.hidden = !menu.hidden; menu.style.display = menu.hidden ? 'none' : 'flex';
  });
  window.addEventListener('resize', () => {
    const r=host.getBoundingClientRect(), p=clampPosition(r.left,r.top);
    if (host.style.left) { host.style.left=p.x+'px'; host.style.top=p.y+'px'; }
  });

  // 按面板的实际状态收起，用户自己点过关闭也不会错位
  const closeAll = () => {
    document.getElementById('ins-diy-studio-host')?.shadowRoot?.getElementById('closeBtn')?.click();
    if (document.getElementById('imgbed-sticker-column-host')?.shadowRoot?.querySelector('.open')) tools[0].find()?.click();
    if (document.getElementById('nai-artist-lib-panel')) tools[1].find()?.click();
  };
  tools.forEach(t => {
    const b = document.createElement('button');
    b.innerHTML = t.icon + `<span>${t.name}</span>`;
    b.onclick = e => {
      e.stopPropagation();
      menu.hidden = true;
      menu.style.display = 'none';
      if (t.action) { t.action(); return; }
      closeAll();
      t.find()?.click();
    };
    menu.appendChild(b);
  });

  // 原按钮出现后隐藏（三个脚本加载时机不同）
  const hide = () => tools.forEach(t => {
    const f = t.find();
    if (f && f.style.display !== 'none') f.style.setProperty('display', 'none', 'important');
  });
  const start = () => {
    document.body.appendChild(host);
    syncTheme();
    const themeObserver = new MutationObserver(syncTheme);
    [document.documentElement, document.body].filter(Boolean).forEach(el => themeObserver.observe(el, { attributes:true, attributeFilter:['class','data-theme','data-color-scheme','theme','style'] }));
    if (window.matchMedia) { const mq = window.matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', syncTheme); else if (mq.addListener) mq.addListener(syncTheme); }
    hide();
    new MutationObserver(hide).observe(document.body, { childList: true });
    let n = 0;
    const timer = setInterval(() => { hide(); if (++n > 40) clearInterval(timer); }, 500);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
