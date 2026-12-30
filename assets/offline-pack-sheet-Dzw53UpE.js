const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./map-vendor-rxe7kdOb.js","./rolldown-runtime-hePW80VL.js","./map-vendor-vh-t_kPv.css"])))=>i.map(i=>d[i]);
import{r as e}from"./rolldown-runtime-hePW80VL.js";import{d as t,s as n}from"./app-chrome-Dz5KTApj.js";import{t as r}from"./projector-DiuXR69K.js";import{C as i,S as a,a as o,c as s,g as c,i as l,o as u,r as d,v as f}from"./native-offline-service-ybjfGzAx.js";import{a as p,i as m,n as h,o as g,r as _,t as v}from"./tile-grid-DZ-r0Mza.js";var y=`native-offline-pack-sheet`,b=`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`,x=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function S({map:S=null,points:C=[],onToast:w,doc:T=document,win:E=window}={}){let D=n(T);if(D.isOpen(y))return;let O=e=>{w&&w(e)},k=r();function A(){if(!S||typeof S.getBounds!=`function`)return{minLon:115.5,minLat:39.2,maxLon:117.3,maxLat:40.6};try{let e=S.getBounds(),t=e.getSouthWest(),n=e.getNorthEast(),[r,i]=k.fromMap(t.lat,t.lng,`wgs84`),[a,o]=k.fromMap(n.lat,n.lng,`wgs84`);return{minLon:Math.round(Math.min(i,o)*1e4)/1e4,minLat:Math.round(Math.min(r,a)*1e4)/1e4,maxLon:Math.round(Math.max(i,o)*1e4)/1e4,maxLat:Math.round(Math.max(r,a)*1e4)/1e4}}catch{let e=S.getCenter(),[t,n]=k.fromMap(e.lat,e.lng,`wgs84`);return{minLon:+(n-1).toFixed(4),minLat:+(t-.8).toFixed(4),maxLon:+(n+1).toFixed(4),maxLat:+(t+.8).toFixed(4)}}}let j=A(),M=g(j,`amap`),N=null,P=new Map;for(let e of C||[])e&&!e.pending&&Number.isFinite(e.lat)&&Number.isFinite(e.lon)&&e.city&&(P.has(e.city)||P.set(e.city,[]),P.get(e.city).push(e));let F=[...P.keys()].sort((e,t)=>e.localeCompare(t,`zh-CN`));function I(e){let t=P.get(e)||[];if(!t.length)return null;let n=1/0,r=-1/0,i=1/0,a=-1/0;for(let e of t)n=Math.min(n,e.lon),r=Math.max(r,e.lon),i=Math.min(i,e.lat),a=Math.max(a,e.lat);let o=Math.max(.12,(r-n)*.25),s=Math.max(.12,(a-i)*.25);return{minLon:+(n-o).toFixed(4),minLat:+(i-s).toFixed(4),maxLon:+(r+o).toFixed(4),maxLat:+(a+s).toFixed(4)}}let L=v.map(e=>`<option value="${x(e.id)}">${x(e.label)}</option>`).join(``),R=T.createElement(`div`);R.className=`noff-sheet`,R.setAttribute(`data-offline-pack-sheet`,`1`),R.innerHTML=`
    <div class="noff-head"><span class="noff-title">离线地图与缓存表盘</span><button type="button" class="noff-close" data-noff-close aria-label="关闭">${b}</button></div>
    <div class="noff-body">
      <div class="noff-card" data-noff-stats><div class="noff-tip">正在读取本地离线瓦片库状态…</div></div>
      <div class="noff-card">
        <div class="noff-card-title">新建离线地图包（下载到本机离线可看）</div>
        <div class="noff-row">
          <button type="button" class="noff-btn" data-noff-use-view${S?``:` disabled`}>取当前地图视野</button>
          <select class="noff-select" data-noff-city style="flex:1;min-width:120px"><option value="">按城市快速选范围…</option>${F.map(e=>`<option value="${x(e)}">${x(e)}</option>`).join(``)}</select>
        </div>
        <div class="noff-grid-4">
          <label class="noff-label"><span>西经/最小经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLon" value="${j.minLon}"></label>
          <label class="noff-label"><span>南纬/最小纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLat" value="${j.minLat}"></label>
          <label class="noff-label"><span>东经/最大经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLon" value="${j.maxLon}"></label>
          <label class="noff-label"><span>北纬/最大纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLat" value="${j.maxLat}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>最小缩放级别（低级别看得广）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="minZ" value="${M.minZ}"></label>
          <label class="noff-label"><span>最大缩放级别（街区细节最高 18）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="maxZ" value="${M.maxZ}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>缓存底图来源（含高德/腾讯/天地图/OSM）</span><select class="noff-select" data-noff-f="provider">${L}</select></label>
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
    </div>`;let z=e=>R.querySelector(e),B=()=>{let e=e=>Number(R.querySelector(`[data-noff-f="${e}"]`).value);return{minLon:e(`minLon`),minLat:e(`minLat`),maxLon:e(`maxLon`),maxLat:e(`maxLat`),minZ:Math.floor(e(`minZ`)),maxZ:Math.floor(e(`maxZ`)),provider:R.querySelector(`[data-noff-f="provider"]`).value,name:R.querySelector(`[data-noff-f="name"]`).value.trim()}},V=!1;function H(){let e=B(),t=h(e,e.provider),n=z(`[data-noff-est]`);V=!t.error&&t.totalTiles>0,n.classList.toggle(`is-bad`,!!t.error||t.totalTiles===0),n.textContent=t.error||`预计共 ${t.totalTiles.toLocaleString()} 张瓦片 · 占用约 ${_(t.estimatedBytes)}`;let r=z(`[data-noff-start]`);r&&(r.disabled=!V)}function U(e){if(!e)return;for(let t of[`minLon`,`minLat`,`maxLon`,`maxLat`]){let n=R.querySelector(`[data-noff-f="${t}"]`);n&&Number.isFinite(e[t])&&(n.value=String(e[t]))}let t=R.querySelector(`[data-noff-f="provider"]`).value||`amap`,n=g(e,t),r=R.querySelector(`[data-noff-f="minZ"]`),i=R.querySelector(`[data-noff-f="maxZ"]`);r&&i&&(r.value=String(n.minZ),i.value=String(n.maxZ)),H()}function W(e){let t=z(`[data-noff-stats]`);if(!t)return;let n=e||{};t.innerHTML=`
      <div class="noff-card-title">本机离线存储概览</div>
      <div class="noff-stat-grid">
        <div class="noff-stat"><b>${Number(n.tileCount||0).toLocaleString()}</b><span>已存瓦片张数</span></div>
        <div class="noff-stat"><b>${x(_(n.totalBytes||0))}</b><span>瓦片总占用</span></div>
        <div class="noff-stat"><b>${x(_(n.freeDiskBytes||0))}</b><span>手机剩余空间</span></div>
        <div class="noff-stat"><b>${x(_(n.packBytes||0))}</b><span>离线包占用</span></div>
        <div class="noff-stat"><b>${x(_(n.autoBytes||0))}</b><span>浏览缓存占用</span></div>
        <div class="noff-stat"><b>${x(_(n.photoCacheBytes||0))}</b><span>照片离线缓存</span></div>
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
      </div>
      <div class="noff-row">
        <select class="noff-select" data-noff-layer-sel style="flex:1" aria-label="选择要清理缓存的底图图层">
          <option value="tdt:vec_w">天地图底图（vec_w）</option>
          <option value="tdt:cva_w">天地图注记（cva_w）</option>
          <option value="amap:s7">高德地图（s7）</option>
          <option value="tencent">腾讯地图</option>
          <option value="osm">OSM 瓦片</option>
          <option value="esri-street">Esri 街道</option>
          <option value="esri-topo">Esri 地形</option>
        </select>
        <button type="button" class="noff-btn" data-noff-clear-layer>清理该层缓存</button>
      </div>`;let r=t.querySelector(`[data-noff-auto-enabled]`);r&&r.addEventListener(`change`,()=>{a({autoCacheEnabled:r.checked}).then(J).catch(()=>{})});let i=t.querySelector(`[data-noff-pack-cap]`);i&&i.addEventListener(`change`,()=>{a({packCacheMb:Number(i.value)}).then(J).catch(()=>{})});let s=t.querySelector(`[data-noff-clear-auto]`);s&&s.addEventListener(`click`,async()=>{try{let e=await o();O(`已清理浏览缓存（释放 ${_(e.freedBytes||0)}），离线包内瓦片不受影响`),await J()}catch(e){O(e.message||`清理失败`)}});let c=t.querySelector(`[data-noff-clear-layer]`),u=t.querySelector(`[data-noff-layer-sel]`);c&&c.addEventListener(`click`,async()=>{let e=u?u.value:``;try{let t=await d(e);O(`已清理该图层缓存（释放 ${_(t&&t.freedBytes||0)}），下次浏览自动重拉真图`),await J()}catch(e){O(e.message||`清理该层缓存失败`)}});let f=t.querySelector(`[data-noff-clear-photo]`);f&&f.addEventListener(`click`,async()=>{try{await l(),O(`照片离线缓存已清理（下次在线看图自动重新缓存，不影响服务器原图）`),await J()}catch(e){O(e.message||`清理失败`)}})}function G(e){let t=z(`[data-noff-packs]`);if(!t)return;let n=Array.isArray(e)?e:[];if(!n.length){t.innerHTML=`<div class="noff-tip">还没有离线地图包。在上方选好范围与缩放级别后点「开始缓存离线包」即可下载到手机，飞行模式也能打开。</div>`;return}t.innerHTML=n.map(e=>{let t=Number(e.total||0),n=Number(e.done||0),r=t>0?Math.min(100,Math.round(n/t*100)):0,i=String(e.status||`paused`),a=i===`paused`||i===`partial`||i===`error`||i===`outdated`,o=i===`running`||i===`queued`,s=`(${Number(e.minLat).toFixed(2)}, ${Number(e.minLon).toFixed(2)}) 至 (${Number(e.maxLat).toFixed(2)}, ${Number(e.maxLon).toFixed(2)})`;return`<div class="noff-pack-item" data-noff-pack="${x(e.id)}">
        <div class="noff-row-between" style="margin-top:0"><b>${x(e.name)}</b><span class="noff-badge${i===`done`?` is-on`:``}">${x(m(i))}</span></div>
        <div class="noff-sub" style="margin-top:var(--sp-1)">${x(p(e.provider))} · 级别 ${e.minZ}–${e.maxZ} · ${n}/${t} 张 · ${x(_(e.bytes||0))}</div>
        <div class="noff-sub">范围 ${x(s)}</div>
        <div class="noff-track"><div class="noff-fill" style="width:${r}%"></div></div>
        ${e.error&&i!==`done`?`<div class="noff-tip">${x(e.error)}</div>`:``}
        <div class="noff-row">
          ${o?`<button type="button" class="noff-btn" data-noff-act="pause">暂停</button>`:``}
          ${a?`<button type="button" class="noff-btn is-primary" data-noff-act="resume">${i===`outdated`?`重新缓存新版底图`:i===`partial`?`继续补齐`:`继续下载`}</button>`:``}
          <button type="button" class="noff-btn" data-noff-act="locate">在地图查看范围</button>
          <button type="button" class="noff-btn is-danger" data-noff-act="delete">删除</button>
        </div>
      </div>`}).join(``)}R.addEventListener(`click`,async n=>{let r=n.target;if(!(r instanceof Element))return;if(r.closest(`[data-noff-close]`)){D.close(y,`close-btn`);return}if(r.closest(`[data-noff-use-view]`)){U(A());return}let a=r.closest(`[data-noff-start]`);if(a){H();let e=B();if(!V){O(`请先调整离线范围或缩放级别`);return}e.name||=`${p(e.provider)} z${e.minZ}-${e.maxZ}`,a.disabled=!0;try{await i(e),O(`已开始后台下载离线瓦片（切到其它页面或锁屏也会继续下载）`),await J()}catch(e){O(`创建离线包失败：`+(e&&e.message?e.message:``))}finally{H()}return}let o=r.closest(`[data-noff-act]`);if(o){let n=r.closest(`[data-noff-pack]`),i=n?n.getAttribute(`data-noff-pack`):``,a=o.getAttribute(`data-noff-act`);try{if(a===`pause`)await c(i);else if(a===`resume`)await f(i);else if(a===`delete`){if(!E.confirm(`确定删除这个离线包吗？（只删除该包离线瓦片，不影响服务器地图数据）`))return;await u(i)}else if(a===`locate`){let n=(K&&K.packs?K.packs:[]).find(e=>e.id===i);if(n&&S){let r=[k.toMap(n.minLat,n.minLon),k.toMap(n.maxLat,n.maxLon)],i=await t(()=>import(`./map-vendor-rxe7kdOb.js`).then(t=>e(t.i(),1)),__vite__mapDeps([0,1,2]),import.meta.url);D.close(y,`locate`),S.flyToBounds(i.latLngBounds(r),{padding:[40,40],maxZoom:n.maxZ}),O(`已定位到离线包「${n.name}」覆盖范围，可缩放浏览已缓存区域`)}return}await J()}catch(e){O(`操作失败：`+(e&&e.message?e.message:``))}}}),R.addEventListener(`input`,e=>{e.target&&e.target.closest&&e.target.closest(`[data-noff-f]`)&&H()}),R.addEventListener(`change`,e=>{if(e.target&&e.target.matches&&e.target.matches(`[data-noff-city]`)){let t=I(e.target.value);t&&U(t)}else e.target&&e.target.closest&&e.target.closest(`[data-noff-f]`)&&H()});let K=null,q=null;async function J(){if(D.isOpen(y))try{let e=await s();if(!D.isOpen(y))return;K=e,N=e.stats,W(e.stats),G(e.packs)}catch(e){let t=z(`[data-noff-stats]`);t&&!N&&(t.innerHTML=`<div class="noff-tip">离线瓦片库读取失败：${x(e&&e.message||``)}（该功能需要原生本地包 App 支持）</div>`)}}D.open({id:y,modal:!0,el:R,onClose:()=>{q&&=(clearInterval(q),null)}}),H(),J(),q=setInterval(()=>{J()},1500)}export{S as openOfflinePackSheet};