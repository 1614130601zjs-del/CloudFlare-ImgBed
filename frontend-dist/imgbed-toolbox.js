/* 工具箱：把散落的悬浮按钮收成一个入口。不改原功能和已保存数据，只隐藏原按钮并代为点击。 */
(function () {
  'use strict';
  if (window.__IMGBED_TOOLBOX__) return;
  window.__IMGBED_TOOLBOX__ = true;

  const svg = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const shadow = id => document.getElementById(id)?.shadowRoot?.getElementById('fab');
  const tools = [
    { name: '表情', find: () => shadow('imgbed-sticker-column-host'),
      icon: svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5q3.5 3 7 0M9 9.5h.01M15 9.5h.01"/>') },
    { name: '画师', find: () => document.getElementById('nai-artist-lib-fab'),
      icon: svg('<path d="M12 3a9 9 0 100 18c2 0 2-1.5 1.5-2.5s0-2.500 2-2.500H18a3 3 0 003-3c0-5.500-4-10-9-10z"/><path d="M7.5 11h.01M10 7.500h.01M15 7.500h.01"/>') },
    { name: '皮肤', find: () => shadow('ins-diy-studio-host'),
      icon: svg('<path d="M8 4L3 7.500l2.500 4L7 10.500V20h10v-9.500l1.500 1 2.500-4L16 4c-1 3-7 3-8 0z"/>') },
  ];

  const host = document.createElement('div');
  host.id = 'imgbed-toolbox-host';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host{position:fixed;right:16px;bottom:16px;z-index:2147483641}
    button{border:1px solid #d9dce3;background:rgba(255,255,255,.94);color:#4a5263;cursor:pointer;font:12px sans-serif;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
    #main{width:46px;height:46px;border-radius:50%;margin-left:auto}
    #menu{display:flex;gap:6px;margin-bottom:8px}
    #menu[hidden]{display:none}
    #menu button{width:56px;height:56px;border-radius:14px}
  </style><div id="menu" hidden></div>
  <button id="main" title="工具箱" aria-label="工具箱">${svg('<rect x="4" y="4" width="6" height="6" rx="1.500"/><rect x="14" y="4" width="6" height="6" rx="1.500"/><rect x="4" y="14" width="6" height="6" rx="1.500"/><rect x="14" y="14" width="6" height="6" rx="1.500"/>')}</button>`;
  const menu = root.getElementById('menu');
  root.getElementById('main').onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; };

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
    hide();
    new MutationObserver(hide).observe(document.body, { childList: true });
    let n = 0;
    const timer = setInterval(() => { hide(); if (++n > 40) clearInterval(timer); }, 500);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
