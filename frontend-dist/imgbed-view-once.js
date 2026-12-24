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
        html.dark #imgbed-view-once-panel{color:#edf0f5}html.dark #imgbed-view-once-panel .vo-card{background:#20242c;color:#edf0f5}html.dark #imgbed-view-once-panel input,html.dark #imgbed-view-once-panel select{background:#171a20;color:#eee;border-color:#454b57}html.dark #imgbed-view-once-panel .vo-result{background:#171a20;color:#edf0f5}html.dark #imgbed-view-once-panel label,html.dark #imgbed-view-once-panel .vo-hint{color:#aeb4c0}html.dark #imgbed-view-once-panel .vo-actions .vo-secondary{background:#3a414d;color:#eee}
      </style>
      <section class="vo-card" role="dialog" aria-modal="true" aria-label="阅图">
        <div class="vo-head"><span>◉ 阅图</span><button class="vo-close" type="button" aria-label="关闭">×</button></div>
        <label>选择图片上传（也可以直接粘贴已有图片链接）</label><input id="vo-file" type="file" accept="image/*"><input id="vo-url" type="url" placeholder="已有图片链接，可留空使用上方文件">
        <label>分享标题（可留空）</label><input id="vo-title" type="text" maxlength="60" placeholder="给这次分享起个名字">
        <label style="display:flex;align-items:center;gap:8px"><input id="vo-disguise-enabled" type="checkbox" style="width:auto"> 使用伪装封面</label>
        <div id="vo-disguise-fields" style="display:none">
          <label>伪装封面图片（上传或粘贴图片链接）</label><input id="vo-cover-file" type="file" accept="image/*"><input id="vo-cover-url" type="url" placeholder="伪装封面图片链接">
          <label>伪装封面模糊程度</label><select id="vo-cover-blur"><option value="light">轻度模糊</option><option value="medium">中度模糊</option><option value="heavy" selected>重度模糊</option><option value="solid">完全遮蔽（纯色）</option></select>
        </div>
        <label>可查看次数</label><select id="vo-count"><option value="1" selected>1 次</option><option value="3">3 次</option><option value="5">5 次</option><option value="10">10 次</option><option value="unlimited">不限次数</option></select>
        <label>显示方式</label><select id="vo-mode"><option value="hold">长按显示，松手隐藏</option><option value="timer" selected>点击显示 3 秒</option></select>
        <div class="vo-actions"><button class="vo-secondary" id="vo-cancel" type="button">取消</button><button id="vo-create" type="button">生成分享链接</button></div>
        <div class="vo-result" id="vo-result"></div>
        <div class="vo-hint">限次分享按浏览器计数；不限次数分享不扣减名额。链接有效期 30 天。</div>
      </section>`;
    document.body.appendChild(host);
    const close = () => host.classList.remove('open');
    const disguiseToggle = host.querySelector('#vo-disguise-enabled');
    disguiseToggle.onchange = () => { host.querySelector('#vo-disguise-fields').style.display = disguiseToggle.checked ? 'block' : 'none'; };
    host.querySelector('.vo-close').onclick = close;
    host.querySelector('#vo-cancel').onclick = close;
    host.addEventListener('click', e => { if (e.target === host) close(); });
    host.querySelector('#vo-create').onclick = async () => {
      let imageUrl = host.querySelector('#vo-url').value.trim();
      const file = host.querySelector('#vo-file').files[0];
      const result = host.querySelector('#vo-result');
      if (file) {
        result.style.display = 'block'; result.textContent = '正在上传图片…';
        try {
          const form = new FormData(); form.append('file', file, file.name);
          const uploadResponse = await fetch('/upload?responseFormat=object', { method:'POST', body:form, credentials:'same-origin' });
          const uploaded = await uploadResponse.json();
          if (!uploadResponse.ok) throw new Error(uploaded.error || uploaded.message || '图片上传失败');
          const src = uploaded.publicUrl || uploaded.src;
          if (!src) throw new Error('上传成功，但服务器没有返回图片地址');
          imageUrl = new URL(src, location.origin).href;
          host.querySelector('#vo-url').value = imageUrl;
        } catch (error) { result.textContent = '上传失败：' + error.message; return; }
      }
      try { const parsed = new URL(imageUrl); if (!/^https?:$/.test(parsed.protocol)) throw new Error(); }
      catch (_) { alert('请选择图片或填写有效的图片链接'); return; }
      let coverUrl = '';
      const disguiseEnabled = host.querySelector('#vo-disguise-enabled').checked;
      if (disguiseEnabled) {
        coverUrl = host.querySelector('#vo-cover-url').value.trim();
        const coverFile = host.querySelector('#vo-cover-file').files[0];
        if (coverFile) {
          result.style.display = 'block'; result.textContent = '正在上传伪装封面…';
          try {
            const form = new FormData(); form.append('file', coverFile, coverFile.name);
            const uploadResponse = await fetch('/upload?responseFormat=object', { method:'POST', body:form, credentials:'same-origin' });
            const uploaded = await uploadResponse.json();
            if (!uploadResponse.ok) throw new Error(uploaded.error || uploaded.message || '封面上传失败');
            const src = uploaded.publicUrl || uploaded.src;
            if (!src) throw new Error('封面上传成功，但服务器没有返回图片地址');
            coverUrl = new URL(src, location.origin).href;
          } catch (error) { result.textContent = '封面上传失败：' + error.message; return; }
        }
        try { const parsed = new URL(coverUrl); if (!/^https?:$/.test(parsed.protocol)) throw new Error(); }
        catch (_) { alert('启用伪装封面后，请上传封面或填写有效图片链接'); return; }
      }
      result.style.display = 'block';
      result.textContent = '正在创建阅图链接…';
      try {
        const response = await fetch('/api/view-once', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action:'create', url:imageUrl, title:host.querySelector('#vo-title').value.trim(), coverUrl:disguiseEnabled ? coverUrl : '', coverBlur:host.querySelector('#vo-cover-blur').value, max:host.querySelector('#vo-count').value === 'unlimited' ? 'unlimited' : Number(host.querySelector('#vo-count').value || 1), mode:host.querySelector('#vo-mode').value })
        });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || '创建失败');
        const link = location.origin + location.pathname + '#view-once=' + payload.id;
        result.textContent = '分享链接已生成：' + link;
        const copy = document.createElement('button');
        copy.type='button'; copy.textContent='复制链接'; copy.style.cssText='display:block;margin-top:9px;padding:7px 12px;border:0;border-radius:8px;background:#252a33;color:white';
        copy.onclick = async () => { try { await navigator.clipboard.writeText(link); copy.textContent='已复制'; } catch (_) { prompt('复制阅图链接',link); } };
        result.appendChild(copy);
      } catch (error) { result.textContent = '创建失败：' + error.message; }
    };
    return host;
  }

  function openComposer() {
    const panel = makePanel();
    panel.classList.add('open');
  }
  window.addEventListener('imgbed:open-view-once', openComposer);

  function renderViewer(id) {
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id)) return;
    const host = document.createElement('div');
    host.id = 'imgbed-viewer-overlay';
    host.innerHTML = `
      <style>
        #imgbed-viewer-overlay{position:fixed;inset:0;z-index:2147483647;background:#101116;color:#f4f5f7;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;font:14px system-ui,sans-serif}
        #imgbed-viewer-overlay .vo-stage{display:grid;grid-template-columns:minmax(0,1fr);width:min(100%,1100px);max-height:78vh;place-items:center}#imgbed-viewer-overlay .vo-image,#imgbed-viewer-overlay .vo-cover-image{grid-area:1/1;display:block;max-width:100%;max-height:78vh;object-fit:contain;opacity:1;transition:filter .12s,opacity .12s,transform .12s;user-select:none;-webkit-user-select:none;-webkit-user-drag:none}#imgbed-viewer-overlay .vo-image{filter:none!important;z-index:2}#imgbed-viewer-overlay .vo-cover-image{filter:blur(var(--vo-cover-blur,48px));transform:scale(1.04);visibility:visible!important;opacity:1!important;z-index:1}#imgbed-viewer-overlay .vo-image.vo-solid{visibility:hidden}#imgbed-viewer-overlay .vo-cover-image.vo-solid{filter:none;transform:none;background:#242833}
        #imgbed-viewer-overlay .vo-image.revealed{filter:none;opacity:1;visibility:visible}
        #imgbed-viewer-overlay,#imgbed-viewer-overlay *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important;-webkit-tap-highlight-color:transparent}#imgbed-viewer-overlay .vo-trigger{margin-top:22px;border:1px solid #697080;background:#252a34;color:#fff;border-radius:999px;padding:12px 24px;touch-action:none;overscroll-behavior:contain;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
        #imgbed-viewer-overlay .vo-message{margin-top:12px;color:#aeb4c0;text-align:center}
        html:not(.dark) #imgbed-viewer-overlay{background:#f4f5f7;color:#242833}html:not(.dark) #imgbed-viewer-overlay .vo-trigger{background:#fff;color:#242833;border-color:#c8cdd6}html:not(.dark) #imgbed-viewer-overlay .vo-message{color:#626a78}html.dark #imgbed-viewer-overlay{background:#101116;color:#f4f5f7}html.dark #imgbed-viewer-overlay .vo-trigger{background:#252a34;color:#fff;border-color:#697080}html.dark #imgbed-viewer-overlay .vo-message{color:#aeb4c0}
      </style>
      <div class="vo-title" style="font-size:18px;margin-bottom:18px">阅图</div>
      <div class="vo-message">正在检查分享状态…</div>
      <div class="vo-stage">
        <img class="vo-cover-image" alt="伪装封面" draggable="false" style="display:none">
        <img class="vo-image" alt="阅后即隐图片" draggable="false" style="display:none">
      </div>
      <button class="vo-trigger" type="button" style="display:none"></button>`;
    document.body.appendChild(host);

    const img=host.querySelector('.vo-image');
    const coverImg=host.querySelector('.vo-cover-image');
    const button=host.querySelector('button');
    const message=host.querySelector('.vo-message');
    const titleNode=host.querySelector('.vo-title');
    const showMessage=text=>{message.textContent=text;};
    let coverUrl='';
    let coverBlur='heavy';
    let realUrl='';
    const blurPixels={light:8,medium:24,heavy:48,solid:0};
    const applyBlur=value=>{coverImg.style.setProperty('--vo-cover-blur',blurPixels[value]+'px'); if(value==='solid')coverImg.classList.add('vo-solid');else coverImg.classList.remove('vo-solid');};
    const viewerKey='imgbed_viewer_'+id;
    let viewerId=localStorage.getItem(viewerKey);
    if(!viewerId){
      viewerId=(crypto.randomUUID?crypto.randomUUID().replace(/-/g,''):Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2));
      localStorage.setItem(viewerKey,viewerId);
    }

    let mode='hold';
    let unlimited=false;
    let active=false;
    let pressed=false;
    let busy=false;
    let consumed=false;
    let timer=null;
    let activePointerId=null;

    const hide=()=>{
      active=false;
      img.classList.remove('revealed');
      img.style.display='none';
      // 封面始终留在底层；只撤下原图，不切换封面节点的显示状态。
      if(coverUrl){
        coverImg.style.display='block';
        coverImg.style.visibility='visible';
        coverImg.style.opacity='1';
      }else{
        coverImg.style.display='none';
      }
      if(timer){clearTimeout(timer);timer=null;}
      if(consumed){
        button.disabled=true;
        button.textContent='已查看';
        showMessage('本浏览器已查看，图片已隐藏。');
      }else if(unlimited){
        button.disabled=false;
        button.textContent=mode==='hold'?'按住查看':'再次查看';
        showMessage('按住按钮查看图片，松开后自动隐藏。');
      }
    };

    const reveal=async()=>{
      if(active||busy||consumed||button.disabled)return;
      busy=true;
      if(mode==='timer')button.disabled=true;
      try{
        const response=await fetch('/api/view-once',{
          method:'POST',
          credentials:'same-origin',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({action:'reveal',id,viewerId})
        });
        const payload=await response.json();
        if(!response.ok||!payload.ok)throw new Error(payload.error||'无法查看');
        unlimited=payload.unlimited===true;
        consumed=!unlimited;
        realUrl=payload.url;
        // 先在后台加载原图，伪装封面保持可见；加载成功后再切换，避免中途黑屏。
        const originalImage=new Image();
        const originalLoaded=new Promise((resolve,reject)=>{
          originalImage.onload=resolve;
          originalImage.onerror=()=>reject(new Error('原图加载失败，请检查原图链接'));
        });
        originalImage.src=realUrl;
        if(originalImage.complete){
          if(!originalImage.naturalWidth)throw new Error('原图加载失败，请检查原图链接');
        }else{
          await originalLoaded;
        }
        img.onload=null;
        img.onerror=null;
        const displayLoaded=new Promise((resolve,reject)=>{
          img.onload=resolve;
          img.onerror=()=>reject(new Error('原图显示失败'));
        });
        img.src=originalImage.src;
        if(!(img.complete&&img.naturalWidth>0))await displayLoaded;
        // 长按过程中若用户已松手（例如原图仍在加载），保持封面，不短暂闪出原图。
        if(mode==='hold'&&!pressed){
          img.style.display='none';
          img.classList.remove('revealed');
          if(coverUrl){
            coverImg.style.display='block';
            coverImg.style.visibility='visible';
          }
          if(consumed){
            button.disabled=true;
            button.textContent='已查看';
            showMessage('本浏览器已查看，伪装封面仍会保留。');
          }
          return;
        }
        // 只有确认进入查看状态后才隐藏伪装封面。
        // 不隐藏封面：原图在同一 grid 层叠容器中覆盖显示。
        img.classList.remove('vo-solid');
        img.style.display='block';
        active=true;
        img.classList.add('revealed');
        if(mode==='hold'){
          showMessage('松开手指即可隐藏图片。');
        }else{
          button.textContent='已显示';
          showMessage('图片将在 3 秒后自动隐藏。');
          timer=setTimeout(hide,3000);
        }
      }catch(error){
        if(coverUrl){
          img.style.display='none';
          coverImg.style.display='block';
        }
        if(!consumed){
          button.disabled=false;
          showMessage(error.message);
        }else{
          hide();
          showMessage(error.message+'；本次查看名额已使用。');
        }
      }finally{
        busy=false;
      }
    };

    fetch('/api/view-once?id='+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store'})
      .then(async response=>{
        const payload=await response.json();
        if(!response.ok||!payload.ok)throw new Error(payload.error||'分享已失效');
        if(!payload.unlimited && payload.used>=payload.max)throw new Error('这条阅图分享暂时无法查看');
        unlimited=payload.unlimited===true;
        mode=payload.mode==='timer'?'timer':'hold';
        coverUrl=typeof payload.coverUrl==='string'?payload.coverUrl:'';
        coverBlur=['light','medium','heavy','solid'].includes(payload.coverBlur)?payload.coverBlur:'heavy';
        titleNode.textContent=payload.title || '阅图';
        if(coverUrl){
          coverImg.src=coverUrl;
          applyBlur(coverBlur);
          coverImg.style.display='block';
          coverImg.style.visibility='visible';
          coverImg.style.opacity='1';
          img.style.display='none';
        }else{
          img.style.display='none';
          coverImg.style.display='none';
        }
        button.textContent=mode==='hold'?'按住查看':'点击查看 3 秒';
        button.style.display='inline-block';
        showMessage(mode==='hold'?'按住按钮查看图片，松开后自动隐藏。':'点击按钮查看图片，图片会自动隐藏。');

        if(mode==='hold'){
          button.addEventListener('pointerdown',e=>{
            if(e.pointerType==='mouse'&&e.button!==0)return;
            if(consumed||busy||button.disabled)return;
            e.preventDefault();
            pressed=true;
            activePointerId=e.pointerId;
            try{button.setPointerCapture(e.pointerId);}catch(_){}
            reveal();
          });
          const release=e=>{
            if(activePointerId!==null&&e.pointerId!==activePointerId)return;
            if(!pressed)return;
            pressed=false;
            activePointerId=null;
            if(active)hide();
          };
          window.addEventListener('pointerup',release,true);
          window.addEventListener('pointercancel',release,true);
          button.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
          button.addEventListener('contextmenu',e=>e.preventDefault());
          button.addEventListener('selectstart',e=>e.preventDefault());
          button.addEventListener('dragstart',e=>e.preventDefault());
        }else{
          button.addEventListener('click',reveal);
        }
      })
      .catch(error=>{
        button.disabled=true;
        showMessage(error.message);
      });

    img.addEventListener('contextmenu',e=>e.preventDefault());
    img.addEventListener('dragstart',e=>e.preventDefault());
  }
  function checkShare() {
    const match=location.hash.match(/^#view-once=([a-zA-Z0-9_-]+)$/);
    if(!match)return;
    try{renderViewer(match[1]);}
    catch(_){alert('阅图链接无效或已损坏');}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',checkShare);else checkShare();
})();
