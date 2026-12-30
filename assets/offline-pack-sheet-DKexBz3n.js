const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./map-vendor-RpH4olBF.js","./rolldown-runtime-hePW80VL.js","./map-vendor-JjN1qKoW.css"])))=>i.map(i=>d[i]);
import{r as e}from"./rolldown-runtime-hePW80VL.js";import{n as t}from"./sw-register-BsZlh2MG.js";import{t as n}from"./preload-helper-HclGiUj8.js";import{t as r}from"./projector-DiuXR69K.js";import{S as i,_ as a,a as o,h as s,i as c,r as l,s as u,x as d}from"./native-offline-service-Bwr8Btvu.js";import{a as f,i as p,n as m,o as h,r as g,t as _}from"./tile-grid-DXJYTOIB.js";var v=`native-offline-pack-sheet`,y=`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`,b=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function x({map:x=null,points:S=[],onToast:C,doc:w=document,win:T=window}={}){let E=t(w);if(E.isOpen(v))return;let D=e=>{C&&C(e)},O=r();function k(){if(!x||typeof x.getBounds!=`function`)return{minLon:115.5,minLat:39.2,maxLon:117.3,maxLat:40.6};try{let e=x.getBounds(),t=e.getSouthWest(),n=e.getNorthEast(),[r,i]=O.fromMap(t.lat,t.lng,`wgs84`),[a,o]=O.fromMap(n.lat,n.lng,`wgs84`);return{minLon:Math.round(Math.min(i,o)*1e4)/1e4,minLat:Math.round(Math.min(r,a)*1e4)/1e4,maxLon:Math.round(Math.max(i,o)*1e4)/1e4,maxLat:Math.round(Math.max(r,a)*1e4)/1e4}}catch{let e=x.getCenter(),[t,n]=O.fromMap(e.lat,e.lng,`wgs84`);return{minLon:+(n-1).toFixed(4),minLat:+(t-.8).toFixed(4),maxLon:+(n+1).toFixed(4),maxLat:+(t+.8).toFixed(4)}}}let A=k(),j=h(A,`amap`),M=null,N=new Map;for(let e of S||[])e&&!e.pending&&Number.isFinite(e.lat)&&Number.isFinite(e.lon)&&e.city&&(N.has(e.city)||N.set(e.city,[]),N.get(e.city).push(e));let P=[...N.keys()].sort((e,t)=>e.localeCompare(t,`zh-CN`));function F(e){let t=N.get(e)||[];if(!t.length)return null;let n=1/0,r=-1/0,i=1/0,a=-1/0;for(let e of t)n=Math.min(n,e.lon),r=Math.max(r,e.lon),i=Math.min(i,e.lat),a=Math.max(a,e.lat);let o=Math.max(.12,(r-n)*.25),s=Math.max(.12,(a-i)*.25);return{minLon:+(n-o).toFixed(4),minLat:+(i-s).toFixed(4),maxLon:+(r+o).toFixed(4),maxLat:+(a+s).toFixed(4)}}let I=_.map(e=>`<option value="${b(e.id)}">${b(e.label)}</option>`).join(``),L=w.createElement(`div`);L.className=`noff-sheet`,L.setAttribute(`data-offline-pack-sheet`,`1`),L.innerHTML=`
    <div class="noff-head"><span class="noff-title">离线地图与缓存表盘</span><button type="button" class="noff-close" data-noff-close aria-label="关闭">${y}</button></div>
    <div class="noff-body">
      <div class="noff-card" data-noff-stats><div class="noff-tip">正在读取本地离线瓦片库状态…</div></div>
      <div class="noff-card">
        <div class="noff-card-title">新建离线地图包（下载到本机离线可看）</div>
        <div class="noff-row">
          <button type="button" class="noff-btn" data-noff-use-view${x?``:` disabled`}>取当前地图视野</button>
          <select class="noff-select" data-noff-city style="flex:1;min-width:120px"><option value="">按城市快速选范围…</option>${P.map(e=>`<option value="${b(e)}">${b(e)}</option>`).join(``)}</select>
        </div>
        <div class="noff-grid-4">
          <label class="noff-label"><span>西经/最小经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLon" value="${A.minLon}"></label>
          <label class="noff-label"><span>南纬/最小纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLat" value="${A.minLat}"></label>
          <label class="noff-label"><span>东经/最大经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLon" value="${A.maxLon}"></label>
          <label class="noff-label"><span>北纬/最大纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLat" value="${A.maxLat}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>最小缩放级别（低级别看得广）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="minZ" value="${j.minZ}"></label>
          <label class="noff-label"><span>最大缩放级别（街区细节最高 18）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="maxZ" value="${j.maxZ}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>缓存底图来源（含高德/腾讯/天地图/OSM）</span><select class="noff-select" data-noff-f="provider">${I}</select></label>
          <label class="noff-label"><span>离线包名称</span><input type="text" maxlength="40" class="noff-input" data-noff-f="name" placeholder="例如：北京核心区离线包"></label>
        </div>
        <div class="noff-est" data-noff-est></div>
        <div class="noff-row">
          <button type="button" class="noff-btn is-primary" data-noff-start>开始缓存离线包</button>
          <span class="noff-sub">已在离线包内的瓦片断点续传不重复下载</span>
        </div>
      </div>
      <div class="noff-card">
        <div class="noff-card-title">已缓存的离线包与任务</div>
        <div data-noff-packs><div class="noff-tip">正在加载离线包列表…</div></div>
      </div>
    </div>`;let R=e=>L.querySelector(e),z=()=>{let e=e=>Number(L.querySelector(`[data-noff-f="${e}"]`).value);return{minLon:e(`minLon`),minLat:e(`minLat`),maxLon:e(`maxLon`),maxLat:e(`maxLat`),minZ:Math.floor(e(`minZ`)),maxZ:Math.floor(e(`maxZ`)),provider:L.querySelector(`[data-noff-f="provider"]`).value,name:L.querySelector(`[data-noff-f="name"]`).value.trim()}},B=!1;function V(){let e=z(),t=m(e,e.provider),n=R(`[data-noff-est]`);B=!t.error&&t.totalTiles>0,n.classList.toggle(`is-bad`,!!t.error||t.totalTiles===0),n.textContent=t.error||`预计共 ${t.totalTiles.toLocaleString()} 张瓦片 · 占用约 ${g(t.estimatedBytes)}`;let r=R(`[data-noff-start]`);r&&(r.disabled=!B)}function H(e){if(!e)return;for(let t of[`minLon`,`minLat`,`maxLon`,`maxLat`]){let n=L.querySelector(`[data-noff-f="${t}"]`);n&&Number.isFinite(e[t])&&(n.value=String(e[t]))}let t=L.querySelector(`[data-noff-f="provider"]`).value||`amap`,n=h(e,t),r=L.querySelector(`[data-noff-f="minZ"]`),i=L.querySelector(`[data-noff-f="maxZ"]`);r&&i&&(r.value=String(n.minZ),i.value=String(n.maxZ)),V()}function U(e){let t=R(`[data-noff-stats]`);if(!t)return;let n=e||{};t.innerHTML=`
      <div class="noff-card-title">本机离线存储概览</div>
      <div class="noff-stat-grid">
        <div class="noff-stat"><b>${Number(n.tileCount||0).toLocaleString()}</b><span>已存瓦片张数</span></div>
        <div class="noff-stat"><b>${b(g(n.totalBytes||0))}</b><span>瓦片总占用</span></div>
        <div class="noff-stat"><b>${b(g(n.freeDiskBytes||0))}</b><span>手机剩余空间</span></div>
        <div class="noff-stat"><b>${b(g(n.packBytes||0))}</b><span>离线包占用</span></div>
        <div class="noff-stat"><b>${b(g(n.autoBytes||0))}</b><span>浏览缓存占用</span></div>
        <div class="noff-stat"><b>${b(g(n.photoCacheBytes||0))}</b><span>照片离线缓存</span></div>
      </div>
      <div class="noff-row-between">
        <label class="noff-sub" style="display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" data-noff-auto-enabled${n.autoCacheEnabled===!1?``:` checked`}>浏览地图时自动缓存看过的瓦片</label>
        <select class="noff-select" data-noff-pack-cap style="width:auto">
          ${[512,1024,2048,5120].map(e=>`<option value="${e}"${Number(n.packCacheMb||2048)===e?` selected`:``}>离线包容量上限 ${e/1024>=1?e/1024+`GB`:e+`MB`}</option>`).join(``)}
        </select>
      </div>
      <div class="noff-row">
        <button type="button" class="noff-btn" data-noff-clear-auto>清理无归属浏览缓存</button>
        <button type="button" class="noff-btn" data-noff-clear-photo>清理照片离线缓存</button>
      </div>`;let r=t.querySelector(`[data-noff-auto-enabled]`);r&&r.addEventListener(`change`,()=>{d({autoCacheEnabled:r.checked}).then(q).catch(()=>{})});let i=t.querySelector(`[data-noff-pack-cap]`);i&&i.addEventListener(`change`,()=>{d({packCacheMb:Number(i.value)}).then(q).catch(()=>{})});let a=t.querySelector(`[data-noff-clear-auto]`);a&&a.addEventListener(`click`,async()=>{try{let e=await c();D(`已清理浏览缓存（释放 ${g(e.freedBytes||0)}），离线包内瓦片不受影响`),await q()}catch(e){D(e.message||`清理失败`)}});let o=t.querySelector(`[data-noff-clear-photo]`);o&&o.addEventListener(`click`,async()=>{try{await l(),D(`照片离线缓存已清理（下次在线看图自动重新缓存，不影响服务器原图）`),await q()}catch(e){D(e.message||`清理失败`)}})}function W(e){let t=R(`[data-noff-packs]`);if(!t)return;let n=Array.isArray(e)?e:[];if(!n.length){t.innerHTML=`<div class="noff-tip">还没有离线地图包。在上方选好范围与缩放级别后点「开始缓存离线包」即可下载到手机，飞行模式也能打开。</div>`;return}t.innerHTML=n.map(e=>{let t=Number(e.total||0),n=Number(e.done||0),r=t>0?Math.min(100,Math.round(n/t*100)):0,i=String(e.status||`paused`),a=i===`paused`||i===`partial`||i===`error`,o=i===`running`||i===`queued`,s=`(${Number(e.minLat).toFixed(2)}, ${Number(e.minLon).toFixed(2)}) 至 (${Number(e.maxLat).toFixed(2)}, ${Number(e.maxLon).toFixed(2)})`;return`<div class="noff-pack-item" data-noff-pack="${b(e.id)}">
        <div class="noff-row-between" style="margin-top:0"><b>${b(e.name)}</b><span class="noff-badge${i===`done`?` is-on`:``}">${b(p(i))}</span></div>
        <div class="noff-sub" style="margin-top:var(--sp-1)">${b(f(e.provider))} · 级别 ${e.minZ}–${e.maxZ} · ${n}/${t} 张 · ${b(g(e.bytes||0))}</div>
        <div class="noff-sub">范围 ${b(s)}</div>
        <div class="noff-track"><div class="noff-fill" style="width:${r}%"></div></div>
        ${e.error&&i!==`done`?`<div class="noff-tip">${b(e.error)}</div>`:``}
        <div class="noff-row">
          ${o?`<button type="button" class="noff-btn" data-noff-act="pause">暂停</button>`:``}
          ${a?`<button type="button" class="noff-btn is-primary" data-noff-act="resume">${i===`partial`?`继续补齐`:`继续下载`}</button>`:``}
          <button type="button" class="noff-btn" data-noff-act="locate">在地图查看范围</button>
          <button type="button" class="noff-btn is-danger" data-noff-act="delete">删除</button>
        </div>
      </div>`}).join(``)}L.addEventListener(`click`,async t=>{let r=t.target;if(!(r instanceof Element))return;if(r.closest(`[data-noff-close]`)){E.close(v,`close-btn`);return}if(r.closest(`[data-noff-use-view]`)){H(k());return}let c=r.closest(`[data-noff-start]`);if(c){V();let e=z();if(!B){D(`请先调整离线范围或缩放级别`);return}e.name||=`${f(e.provider)} z${e.minZ}-${e.maxZ}`,c.disabled=!0;try{await i(e),D(`已开始后台下载离线瓦片（切到其它页面或锁屏也会继续下载）`),await q()}catch(e){D(`创建离线包失败：`+(e&&e.message?e.message:``))}finally{V()}return}let l=r.closest(`[data-noff-act]`);if(l){let t=r.closest(`[data-noff-pack]`),i=t?t.getAttribute(`data-noff-pack`):``,c=l.getAttribute(`data-noff-act`);try{if(c===`pause`)await s(i);else if(c===`resume`)await a(i);else if(c===`delete`){if(!T.confirm(`确定删除这个离线包吗？（只删除该包离线瓦片，不影响服务器地图数据）`))return;await o(i)}else if(c===`locate`){let t=(G&&G.packs?G.packs:[]).find(e=>e.id===i);if(t&&x){let r=[O.toMap(t.minLat,t.minLon),O.toMap(t.maxLat,t.maxLon)],i=await n(()=>import(`./map-vendor-RpH4olBF.js`).then(t=>e(t.a(),1)),__vite__mapDeps([0,1,2]),import.meta.url);E.close(v,`locate`),x.flyToBounds(i.latLngBounds(r),{padding:[40,40],maxZoom:t.maxZ}),D(`已定位到离线包「${t.name}」覆盖范围，可缩放浏览已缓存区域`)}return}await q()}catch(e){D(`操作失败：`+(e&&e.message?e.message:``))}}}),L.addEventListener(`input`,e=>{e.target&&e.target.closest&&e.target.closest(`[data-noff-f]`)&&V()}),L.addEventListener(`change`,e=>{if(e.target&&e.target.matches&&e.target.matches(`[data-noff-city]`)){let t=F(e.target.value);t&&H(t)}else e.target&&e.target.closest&&e.target.closest(`[data-noff-f]`)&&V()});let G=null,K=null;async function q(){if(E.isOpen(v))try{let e=await u();if(!E.isOpen(v))return;G=e,M=e.stats,U(e.stats),W(e.packs)}catch(e){let t=R(`[data-noff-stats]`);t&&!M&&(t.innerHTML=`<div class="noff-tip">离线瓦片库读取失败：${b(e&&e.message||``)}（该功能需要原生本地包 App 支持）</div>`)}}E.open({id:v,modal:!0,el:L,onClose:()=>{K&&=(clearInterval(K),null)}}),V(),q(),K=setInterval(()=>{q()},1500)}export{x as openOfflinePackSheet};