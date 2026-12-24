/* 阅图：轻量分享预览。浏览器本地记录查看状态；链接不提供服务端级防下载/全局限次。 */
(function () {
  'use strict';
  if (window.__IMGBED_VIEW_ONCE__) return;
  window.__IMGBED_VIEW_ONCE__ = true;

  const STORE = 'imgbed_view_once_v1';
  const encode = value => btoa(unescape(encodeURIComponent(JSON.stringify(value)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const decode = value => JSON.parse(decodeURIComponent(escape(atob(value.replace(/-/g,'+').replace(/_/g,'/')))));
  const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (_) { return {}; } };
  const saveStore = value => { try { localStorage.setItem(STORE, JSON.stringify(value)); } catch (_) {} };
  const svg = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';

  function makePanel() {
    if (document.getElementById('imgbed-view-once-panel')) return document.getElementById('imgbed-view-once-panel');
    const host = document.createElement('div');
    host.id = 'imgbed-view-once-panel';
    host.innerHTML = `
      <style>
        #imgbed-view-once-panel{position:fixed;inset:0;z-index:2147483647;display:none;align-items:center;justify-content:center;padding:18px;background:rgba(0,0,0,.48);font:14px/1.5 system-ui,-apple-system,sans-serif;color:#242833}
        #imgbed-view-once-panel.open{display:flex}
        #imgbed-view-once-panel .vo-card{width:min(420px,100%);padding:22px;border-radius:18px;background:#fff;box-shadow:0 18px 60px #0003}
        #imgbed-view-once-panel .vo-head{display:flex;align-items:center;justify-content:space-between;font-size:18px;font-weight:650;margin-bottom:16px}
        #imgbed-view-once-panel button,#imgbed-view-once-panel input,#imgbed-view-once-panel select{font:inherit}
        #imgbed-view-once-panel input,#imgbed-view-once-panel select{box-sizing:border-box;width:100%;padding:11px 12px;border:1px solid #d7dbe2;border-radius:10px;background:#fff;color:#222}
        #imgbed-view-once-panel label{display:block;margin:12px 0 6px;font-size:13px;color:#5e6572}
        #imgbed-view-once-panel .vo-actions{display:flex;gap:8px;margin-top:18px}
        #imgbed-view-once-panel .vo-actions button{flex:1;padding:11px;border:0;border-radius:10px;background:#20242d;color:white}
        #imgbed-view-once-panel .vo-actions .vo-secondary{background:#edf0f4;color:#343a46}
        #imgbed-view-once-panel .vo-result{display:none;margin-top:14px;overflow-wrap:anywhere;padding:10px;border-radius:9px;background:#f1f3f6;font-size:12px}
        #imgbed-view-once-panel .vo-close{border:0;background:transparent;font-size:22px;color:inherit}
        #imgbed-view-once-panel .vo-hint{font-size:12px;color:#7a8290;margin-top:10px}
        @media(prefers-color-scheme:dark){#imgbed-view-once-panel .vo-card{background:#20242c;color:#edf0f5}#imgbed-view-once-panel input,#imgbed-view-once-panel select{background:#171a20;color:#eee;border-color:#454b57}#imgbed-view-once-panel .vo-result{background:#171a20}#imgbed-view-once-panel .vo-actions .vo-secondary{background:#3a414d;color:#eee}}
      </style>
      <section class="vo-card" role="dialog" aria-modal="true" aria-label="阅图">
        <div class="vo-head"><span>◉ 阅图</span><button class="vo-close" type="button" aria-label="关闭">×</button></div>
        <label>图片链接</label><input id="vo-url" type="url" placeholder="粘贴已上传图片的链接">
        <label>允许查看次数（本浏览器）</label><select id="vo-count"><option value="1">1 次</option><option value="3" selected>3 次</option><option value="5">5 次</option><option value="10">10 次</option></select>
        <label>显示方式</label><select id="vo-mode"><option value="hold">长按显示，松手隐藏</option><option value="timer">点击显示 3 秒</option></select>
        <div class="vo-actions"><button class="vo-secondary" id="vo-cancel" type="button">取消</button><button id="vo-create" type="button">生成分享链接</button></div>
        <div class="vo-result" id="vo-result"></div>
        <div class="vo-hint">轻量体验版：查看记录保存在打开链接的浏览器中，不同设备之间不共享次数。</div>
      </section>`;
    document.body.appendChild(host);
    const close = () => host.classList.remove('open');
    host.querySelector('.vo-close').onclick = close;
    host.querySelector('#vo-cancel').onclick = close;
    host.addEventListener('click', e => { if (e.target === host) close(); });
    host.querySelector('#vo-create').onclick = () => {
      const imageUrl = host.querySelector('#vo-url').value.trim();
      try { const parsed = new URL(imageUrl); if (!/^https?:$/.test(parsed.protocol)) throw new Error(); }
      catch (_) { alert('请填写有效的图片链接'); return; }
      const data = { v:1, id: Math.random().toString(36).slice(2,10), url:imageUrl, max:Number(host.querySelector('#vo-count').value), mode:host.querySelector('#vo-mode').value };
      const link = location.origin + location.pathname + '#view-once=' + encode(data);
      const result = host.querySelector('#vo-result');
      result.style.display = 'block';
      result.textContent = link;
      const copy = document.createElement('button');
      copy.type='button'; copy.textContent='复制链接'; copy.style.cssText='display:block;margin-top:9px;padding:7px 12px;border:0;border-radius:8px;background:#252a33;color:white';
      copy.onclick = async () => { try { await navigator.clipboard.writeText(link); copy.textContent='已复制'; } catch (_) { prompt('复制阅图链接',link); } };
      result.appendChild(copy);
    };
    return host;
  }

  function openComposer() {
    const panel = makePanel();
    panel.classList.add('open');
  }
  window.addEventListener('imgbed:open-view-once', openComposer);

  function renderViewer(data) {
    if (!data || data.v !== 1 || !/^https?:$/.test(new URL(data.url).protocol)) return;
    const prior = readStore();
    const used = Number(prior[data.id] || 0);
    const host = document.createElement('div');
    host.id = 'imgbed-viewer-overlay';
    host.innerHTML = `
      <style>
        #imgbed-viewer-overlay{position:fixed;inset:0;z-index:2147483647;background:#101116;color:#f4f5f7;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;font:14px system-ui,sans-serif}
        #imgbed-viewer-overlay .vo-image{max-width:100%;max-height:78vh;object-fit:contain;filter:blur(22px);opacity:.3;transition:filter .12s,opacity .12s;user-select:none;-webkit-user-drag:none}
        #imgbed-viewer-overlay .vo-image.revealed{filter:none;opacity:1}
        #imgbed-viewer-overlay .vo-trigger{margin-top:22px;border:1px solid #697080;background:#252a34;color:#fff;border-radius:999px;padding:12px 24px;touch-action:none}
        #imgbed-viewer-overlay .vo-message{margin-top:12px;color:#aeb4c0;text-align:center}
      </style>
      <div style="font-size:18px;margin-bottom:18px">阅图</div>
      <img class="vo-image" alt="阅后即隐图片" draggable="false">
      <button class="vo-trigger" type="button"></button>
      <div class="vo-message"></div>`;
    document.body.appendChild(host);
    const img=host.querySelector('img'), button=host.querySelector('button'), message=host.querySelector('.vo-message');
    const showMessage = text => { message.textContent=text; };
    if (used >= data.max) { button.disabled=true; button.textContent='查看次数已用完'; showMessage('这个浏览器已经看过这张图片了。'); return; }
    img.src=data.url;
    let active=false,timer=null,counted=false;
    const hide=()=>{active=false;img.classList.remove('revealed');if(timer)clearTimeout(timer);if(counted){button.disabled=true;button.textContent='已查看';showMessage('本浏览器已记录查看，不能再次打开。');}};
    const reveal=()=>{
      if(active)return;
      active=true;img.classList.add('revealed');
      if(!counted){const s=readStore();s[data.id]=Math.min(data.max,Number(s[data.id]||0)+1);saveStore(s);counted=true;}
      if(data.mode==='timer'){button.textContent='已显示';timer=setTimeout(hide,3000);}
    };
    if(data.mode==='hold'){
      button.textContent='按住查看';
      button.addEventListener('pointerdown',e=>{e.preventDefault();reveal();});
      ['pointerup','pointercancel','pointerleave','lostpointercapture'].forEach(type=>button.addEventListener(type,hide));
      showMessage('长按图片按钮显示，松开立即隐藏；每个浏览器只能查看一次。');
    }else{
      button.textContent='点击查看 3 秒';
      button.addEventListener('click',()=>{if(!active)reveal();});
      showMessage('点击后显示 3 秒，时间到自动隐藏；每个浏览器只能查看一次。');
    }
    img.addEventListener('contextmenu',e=>e.preventDefault());
    img.addEventListener('dragstart',e=>e.preventDefault());
  }

  function checkShare() {
    const match=location.hash.match(/^#view-once=(.+)$/);
    if(!match)return;
    try{renderViewer(decode(match[1]));}
    catch(_){alert('阅图链接无效或已损坏');}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',checkShare);else checkShare();
})();
