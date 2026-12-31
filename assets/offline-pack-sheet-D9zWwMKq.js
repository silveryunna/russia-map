const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./map-vendor-rxe7kdOb.js","./rolldown-runtime-hePW80VL.js","./map-vendor-vh-t_kPv.css","./place-directory-3taUgUJX.js","./place-schema-DndSJGjU.js","./place-validator-C8mbEhGF.js","./coords-BQvKtewE.js"])))=>i.map(i=>d[i]);
import{r as e}from"./rolldown-runtime-hePW80VL.js";import{h as t,l as n,p as r}from"./app-chrome-DKibF7HC.js";import{t as i}from"./projector-DiuXR69K.js";import{S as a,a as o,c as s,g as c,i as l,o as u,r as d,v as f,x as p}from"./native-offline-service-B624iut4.js";import{a as m,c as h,i as g,l as _,n as v,t as y,u as b}from"./tile-grid-BsD3xyf1.js";var x=`native-offline-pack-sheet`,S=`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`,C=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function w({map:w=null,points:T=[],onToast:E,doc:D=document,win:O=window}={}){let k=n(D);if(k.isOpen(x))return;let A=e=>{E&&E(e)},j=i();function M(){if(!w||typeof w.getBounds!=`function`)return{minLon:115.5,minLat:39.2,maxLon:117.3,maxLat:40.6};try{let e=w.getBounds(),t=e.getSouthWest(),n=e.getNorthEast(),[r,i]=j.fromMap(t.lat,t.lng,`wgs84`),[a,o]=j.fromMap(n.lat,n.lng,`wgs84`);return{minLon:Math.round(Math.min(i,o)*1e4)/1e4,minLat:Math.round(Math.min(r,a)*1e4)/1e4,maxLon:Math.round(Math.max(i,o)*1e4)/1e4,maxLat:Math.round(Math.max(r,a)*1e4)/1e4}}catch{let e=w.getCenter(),[t,n]=j.fromMap(e.lat,e.lng,`wgs84`);return{minLon:+(n-1).toFixed(4),minLat:+(t-.8).toFixed(4),maxLon:+(n+1).toFixed(4),maxLat:+(t+.8).toFixed(4)}}}let N=M(),P=b(N,`amap`),F=null,I=new Map;function L(e){I.clear();for(let t of e||[])t&&!t.pending&&Number.isFinite(t.lat)&&Number.isFinite(t.lon)&&t.city&&(I.has(t.city)||I.set(t.city,[]),I.get(t.city).push(t))}L(T);function R(){return[...I.keys()].sort((e,t)=>e.localeCompare(t,`zh-CN`))}function z(e){let t=I.get(e)||[];if(!t.length)return null;let n=1/0,r=-1/0,i=1/0,a=-1/0;for(let e of t)n=Math.min(n,e.lon),r=Math.max(r,e.lon),i=Math.min(i,e.lat),a=Math.max(a,e.lat);let o=Math.max(.12,(r-n)*.25),s=Math.max(.12,(a-i)*.25);return{minLon:+(n-o).toFixed(4),minLat:+(i-s).toFixed(4),maxLon:+(r+o).toFixed(4),maxLat:+(a+s).toFixed(4)}}let B=y.map(e=>`<option value="${C(e.id)}">${C(e.label)}</option>`).join(``),V=D.createElement(`div`);V.className=`noff-sheet`,V.setAttribute(`data-offline-pack-sheet`,`1`),V.innerHTML=`
    <div class="noff-head"><span class="noff-title">离线地图与缓存表盘</span><button type="button" class="noff-close" data-noff-close aria-label="关闭">${S}</button></div>
    <div class="noff-body">
      <div class="noff-card" data-noff-stats><div class="noff-tip">正在读取本地离线瓦片库状态…</div></div>
      <div class="noff-card">
        <div class="noff-card-title">新建离线地图包（下载到本机离线可看）</div>
        <div class="noff-row">
          <button type="button" class="noff-btn" data-noff-use-view${w?``:` disabled`}>取当前地图视野</button>
          <select class="noff-select" data-noff-city style="flex:1;min-width:120px"><option value="">按城市快速选范围…</option>${R().map(e=>`<option value="${C(e)}">${C(e)}</option>`).join(``)}</select>
        </div>
        <div class="noff-grid-4">
          <label class="noff-label"><span>西经/最小经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLon" value="${N.minLon}"></label>
          <label class="noff-label"><span>南纬/最小纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLat" value="${N.minLat}"></label>
          <label class="noff-label"><span>东经/最大经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLon" value="${N.maxLon}"></label>
          <label class="noff-label"><span>北纬/最大纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLat" value="${N.maxLat}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>最小缩放级别（低级别看得广）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="minZ" value="${P.minZ}"></label>
          <label class="noff-label"><span>最大缩放级别（自动夹紧底图原生上限）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="maxZ" value="${P.maxZ}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>缓存底图来源（含高德/腾讯/天地图/OSM）</span><select class="noff-select" data-noff-f="provider">${B}</select></label>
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
    </div>`;let H=e=>V.querySelector(e),U=()=>{let e=e=>Number(V.querySelector(`[data-noff-f="${e}"]`).value);return{minLon:e(`minLon`),minLat:e(`minLat`),maxLon:e(`maxLon`),maxLat:e(`maxLat`),minZ:Math.floor(e(`minZ`)),maxZ:Math.floor(e(`maxZ`)),provider:V.querySelector(`[data-noff-f="provider"]`).value,name:V.querySelector(`[data-noff-f="name"]`).value.trim()}},W=!1;function G(){let e=U(),t=g(e,e.provider),n=H(`[data-noff-est]`);W=!t.error&&t.totalTiles>0,n.classList.toggle(`is-bad`,!!t.error||t.totalTiles===0);let r=t.maxZAdjusted?`（底图原生最高 z${t.maxZ}，已自动调整）`:``;n.textContent=t.error||`预计共 ${t.totalTiles.toLocaleString()} 张瓦片${r} · 占用约 ${m(t.estimatedBytes)}`;let i=H(`[data-noff-start]`);i&&(i.disabled=!W)}function K(e){if(!e)return;for(let t of[`minLon`,`minLat`,`maxLon`,`maxLat`]){let n=V.querySelector(`[data-noff-f="${t}"]`);n&&Number.isFinite(e[t])&&(n.value=String(e[t]))}let t=V.querySelector(`[data-noff-f="provider"]`).value||`amap`,n=b(e,t),r=V.querySelector(`[data-noff-f="minZ"]`),i=V.querySelector(`[data-noff-f="maxZ"]`);r&&i&&(r.value=String(n.minZ),i.value=String(n.maxZ)),G()}function q(e){let t=H(`[data-noff-stats]`);if(!t)return;let n=e||{};t.innerHTML=`
      <div class="noff-card-title">本机离线存储概览</div>
      <div class="noff-stat-grid">
        <div class="noff-stat"><b>${Number(n.tileCount||0).toLocaleString()}</b><span>已存瓦片张数</span></div>
        <div class="noff-stat"><b>${C(m(n.totalBytes||0))}</b><span>瓦片总占用</span></div>
        <div class="noff-stat"><b>${C(m(n.freeDiskBytes||0))}</b><span>手机剩余空间</span></div>
        <div class="noff-stat"><b>${C(m(n.packBytes||0))}</b><span>离线包占用</span></div>
        <div class="noff-stat"><b>${C(m(n.autoBytes||0))}</b><span>浏览缓存占用</span></div>
        <div class="noff-stat"><b>${C(m(n.photoCacheBytes||0))}</b><span>照片离线缓存</span></div>
      </div>
      <div class="noff-row-between">
        <label class="noff-sub" style="display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" data-noff-auto-enabled${n.autoCacheEnabled===!1?``:` checked`}>浏览地图时自动缓存看过的瓦片</label>
        <select class="noff-select" data-noff-pack-cap style="width:auto">
          ${[512,1024,2048,5120].map(e=>`<option value="${e}"${Number(n.packCacheMb||2048)===e?` selected`:``}>瓦片存储总预算 ${e/1024>=1?e/1024+`GB`:e+`MB`}</option>`).join(``)}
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
      </div>`;let r=t.querySelector(`[data-noff-auto-enabled]`);r&&r.addEventListener(`change`,()=>{try{localStorage.setItem(`nm-tile-autocache-v1`,r.checked?`1`:`0`)}catch{}p({autoCacheEnabled:r.checked}).then(Z).catch(()=>{})});let i=t.querySelector(`[data-noff-pack-cap]`);i&&i.addEventListener(`change`,()=>{p({packCacheMb:Number(i.value)}).then(Z).catch(()=>{})});let a=t.querySelector(`[data-noff-clear-auto]`);a&&a.addEventListener(`click`,async()=>{try{localStorage.setItem(`nm-tile-autocache-v1`,r&&r.checked===!1?`0`:`1`)}catch{}try{let e=await o();A(`已清理浏览缓存（释放 ${m(e.freedBytes||0)}），离线包内瓦片不受影响`),await Z()}catch(e){A(e.message||`清理失败`)}});let s=t.querySelector(`[data-noff-clear-layer]`),c=t.querySelector(`[data-noff-layer-sel]`);s&&s.addEventListener(`click`,async()=>{let e=c?c.value:``;try{let t=await d(e);A(`已清理该图层缓存（释放 ${m(t&&t.freedBytes||0)}），下次浏览自动重拉真图`),await Z()}catch(e){A(e.message||`清理该层缓存失败`)}});let u=t.querySelector(`[data-noff-clear-photo]`);u&&u.addEventListener(`click`,async()=>{try{await l(),A(`照片离线缓存已清理（下次在线看图自动重新缓存，不影响服务器原图）`),await Z()}catch(e){A(e.message||`清理失败`)}})}function J(e){let t=H(`[data-noff-packs]`);if(!t)return;let n=Array.isArray(e)?e:[];if(!n.length){t.innerHTML=`<div class="noff-tip">还没有离线地图包。在上方选好范围与缩放级别后点「开始缓存离线包」即可下载到手机，飞行模式也能打开。</div>`;return}t.innerHTML=n.map(e=>{let t=Number(e.total||0),n=Number(e.done||0),r=t>0?Math.min(100,Math.round(n/t*100)):0,i=String(e.status||`paused`),a=i===`paused`||i===`partial`||i===`error`||i===`outdated`,o=i===`running`||i===`queued`,s=i===`queued`&&Number(e.queuePosition||0)>0?`排队第 ${e.queuePosition} 位`:h(i),c=`(${Number(e.minLat).toFixed(2)}, ${Number(e.minLon).toFixed(2)}) 至 (${Number(e.maxLat).toFixed(2)}, ${Number(e.maxLon).toFixed(2)})`;return`<div class="noff-pack-item" data-noff-pack="${C(e.id)}">
        <div class="noff-row-between" style="margin-top:0"><b>${C(e.name)}</b><span class="noff-badge${i===`done`?` is-on`:``}">${C(s)}</span></div>
        <div class="noff-sub" style="margin-top:var(--sp-1)">${C(_(e.provider))} · 级别 ${e.minZ}–${e.maxZ} · ${n}/${t} 张 · ${C(m(e.bytes||0))}</div>
        <div class="noff-sub">范围 ${C(c)}</div>
        <div class="noff-track"><div class="noff-fill" style="width:${r}%"></div></div>
        ${e.error&&i!==`done`?`<div class="noff-tip">${C(e.error)}</div>`:``}
        <div class="noff-row">
          ${o?`<button type="button" class="noff-btn" data-noff-act="pause">暂停</button>`:``}
          ${a?`<button type="button" class="noff-btn is-primary" data-noff-act="resume">${i===`outdated`?`重新下载`:i===`partial`?`继续补齐`:`继续下载`}</button>`:``}
          <button type="button" class="noff-btn" data-noff-act="locate">在地图查看范围</button>
          <button type="button" class="noff-btn is-danger" data-noff-act="delete">删除</button>
        </div>
      </div>`}).join(``)}V.addEventListener(`click`,async n=>{let i=n.target;if(!(i instanceof Element))return;if(i.closest(`[data-noff-close]`)){k.close(x,`close-btn`);return}if(i.closest(`[data-noff-use-view]`)){K(M());return}let o=i.closest(`[data-noff-start]`);if(o){G();let e=U();if(!W){A(`请先调整离线范围或缩放级别`);return}let n=v(e,e.provider,{serverOrigin:t()});if(n.error){A(`创建离线包失败：`+n.error),o.disabled=!1;return}e.name=e.name||`${_(e.provider)} z${n.minZ}-${n.maxZ}`,o.disabled=!0;try{await a({...n,name:e.name,provider:e.provider,kind:`bbox`}),A(`已开始后台下载离线瓦片（切到其它页面或锁屏也会继续下载）`),await Z()}catch(e){A(`创建离线包失败：`+(e&&e.message?e.message:``))}finally{G()}return}let s=i.closest(`[data-noff-act]`);if(s){let n=i.closest(`[data-noff-pack]`),a=n?n.getAttribute(`data-noff-pack`):``,o=s.getAttribute(`data-noff-act`);try{if(o===`pause`)await c(a);else if(o===`resume`){let e=(Y&&Y.packs?Y.packs:[]).find(e=>e.id===a),n=e?v({minLon:e.minLon,minLat:e.minLat,maxLon:e.maxLon,maxLat:e.maxLat,minZ:e.minZ,maxZ:e.maxZ},e.provider,{serverOrigin:t()}):null;n&&!n.error?await f(a,{...n,provider:e.provider,kind:e.kind||`bbox`}):await f(a)}else if(o===`delete`){if(!O.confirm(`删除该离线包会同时删除其中未被其它离线包共享的瓦片文件并释放手机存储空间（其它共享包与浏览缓存不受影响）。确定删除吗？`))return;await u(a)}else if(o===`locate`){let t=(Y&&Y.packs?Y.packs:[]).find(e=>e.id===a);if(t){if(k.close(x,`locate`),w){let n=[j.toMap(t.minLat,t.minLon),j.toMap(t.maxLat,t.maxLon)],i=await r(()=>import(`./map-vendor-rxe7kdOb.js`).then(t=>e(t.i(),1)),__vite__mapDeps([0,1,2]),import.meta.url);w.flyToBounds(i.latLngBounds(n),{padding:[40,40],maxZoom:t.maxZ}),A(`已定位到离线包「${t.name}」覆盖范围，可缩放浏览已缓存区域`)}else{let e=[t.minLat,t.minLon,t.maxLat,t.maxLon].map(e=>Number(e).toFixed(4)).join(`,`);O.location.href=`./map.html?viewBounds=`+encodeURIComponent(e)}}return}await Z()}catch(e){A(`操作失败：`+(e&&e.message?e.message:``))}}}),V.addEventListener(`input`,e=>{e.target&&e.target.closest&&e.target.closest(`[data-noff-f]`)&&G()}),V.addEventListener(`change`,e=>{if(e.target&&e.target.matches&&e.target.matches(`[data-noff-city]`)){let t=z(e.target.value);t&&K(t)}else e.target&&e.target.closest&&e.target.closest(`[data-noff-f]`)&&G()});let Y=null,X=null;async function Z(){if(k.isOpen(x))try{let e=await s();if(!k.isOpen(x))return;Y=e,F=e.stats,q(e.stats),J(e.packs)}catch(e){let t=H(`[data-noff-stats]`);t&&!F&&(t.innerHTML=`<div class="noff-tip">离线瓦片库读取失败：${C(e&&e.message||``)}（该功能需要原生本地包 App 支持）</div>`)}}k.open({id:x,modal:!0,el:V,onClose:()=>{X&&=(clearInterval(X),null)}}),G(),Z(),R().length||r(()=>import(`./place-directory-3taUgUJX.js`).then(e=>e.n).then(e=>e.getPlaceDirectory().getAll()),__vite__mapDeps([3,1,4,5,6]),import.meta.url).then(e=>{if(!k.isOpen(x))return;L(e||[]);let t=V.querySelector(`[data-noff-city]`);t&&(t.innerHTML=`<option value="">按城市快速选范围…</option>${R().map(e=>`<option value="${C(e)}">${C(e)}</option>`).join(``)}`)}).catch(()=>{}),X=setInterval(()=>{Z()},1500)}export{w as openOfflinePackSheet};