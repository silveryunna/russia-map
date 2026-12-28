import{o as e,t}from"./sw-register-CzDJlKdK.js";import{t as n}from"./icp-footer-Crs5Jn1v.js";import{a as r,n as i}from"./store-BKGzyE8K.js";import{n as a,t as o}from"./http-BTANaY2n.js";import{t as s}from"./app-nav-C9IfL7-K.js";/* empty css             */function c({fetchImpl:t,token:n}={}){let r={...t?{fetchImpl:t}:{},...n===void 0?{}:{token:n}},i=encodeURIComponent;return{listAlbums(e){return a(`/api/v1/albums${e?`?scope=${i(e)}`:``}`,{timeoutMs:15e3,...r})},getAlbum(e){return a(`/api/v1/albums/${i(e)}`,{timeoutMs:15e3,...r})},createAlbum(e){return a(`/api/v1/albums`,{method:`POST`,body:e,timeoutMs:15e3,...r})},updateAlbum(e,t){return a(`/api/v1/albums/${i(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteAlbum(e){return a(`/api/v1/albums/${i(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},updateMedia(e,t){return a(`/api/v1/media/${i(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteMedia(e){return a(`/api/v1/media/${i(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},async uploadPhoto(r,a,{timeoutMs:s=9e4}={}){let c=t||globalThis.fetch,l=n===void 0?e():n,u=typeof AbortController==`function`?new AbortController:null,d=u?setTimeout(()=>u.abort(),s):null;try{let e=await c(`${o()}/api/v1/albums/${i(r)}/photos`,{method:`POST`,headers:l?{Authorization:`Bearer ${l}`}:{},body:a,...u?{signal:u.signal}:{}}),t=await e.json().catch(()=>({}));if(!e.ok||t.error)throw Object.assign(Error(t.error||`上传失败（HTTP ${e.status}）`),{status:e.status||0});return t}catch(e){throw e&&typeof e.status==`number`&&e.status!==0?e:Object.assign(Error(e&&e.name===`AbortError`?`上传超时，请检查网络后重试`:`网络连接失败，照片未上传`),{status:0})}finally{d&&clearTimeout(d)}}}}function l(e,t,n){let r=``;for(let i=0;i<n;i++){let n=e.getUint8(t+i);if(!n)break;r+=String.fromCharCode(n)}return r.trim()}function u(e,t,n){if(t+8>n)return{};let r=e.getUint16(t,!0),i=r===18761;if(!i&&r!==19789)return{};let a=i,o=t=>e.getUint16(t,a),s=t=>e.getUint32(t,a),c=s(t+4),u=e=>{let r=t+e;return r>=t&&r+4<=n?r:-1},d=e=>{let t=u(e);if(t<0)return new Map;let r=o(t),i=new Map;for(let e=0;e<r;e++){let r=t+2+e*12;if(r+12>n)break;let a=o(r),c=o(r+2),l=s(r+4),d=s(r+8),f=r+8,p=c===2||c===7||c===1||c===6?1:c===3||c===8?2:c===5||c===10?8:4,m=p*l;m>4&&(f=u(d)),!(f<0||f+m>n)&&i.set(a,{type:c,count:l,dataPos:f,readU32:e=>s(f+e*p)})}return i},f={},p=d(c),m=``,h=p.get(34665);if(h){let t=d(h.readU32(0)).get(36867);t&&t.type===2&&(m=l(e,t.dataPos,Math.min(t.count,32)))}if(!m&&p.get(306)){let t=p.get(306);m=l(e,t.dataPos,Math.min(t.count,32))}/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/.test(m)&&(f.dateTimeOriginal=m.slice(0,19));let g=p.get(34853);if(g){let r=u(g.readU32(0));if(r>=0&&r+2<=n){let i=o(r),c={};for(let e=0;e<i;e++){let i=r+2+e*12;if(i+12>n)break;let a=o(i),l=o(i+2),u=s(i+4),d=l===5||l===10?8:l===2?1:4,f=i+8;d*u>4&&(f=t+s(i+8)),c[a]={type:l,count:u,dp:f}}let u=t=>t&&t.dp<n?l(e,t.dp,Math.min(t.count,4)).toUpperCase():``,d=t=>{if(!t||t.type!==5||t.count<3||t.dp<0||t.dp+24>n)return null;let r=[];for(let n=0;n<3;n++){let i=e.getUint32(t.dp+n*8,a),o=e.getUint32(t.dp+n*8+4,a);r.push(o===0?0:i/o)}return r[0]+r[1]/60+r[2]/3600},p=u(c[1]),m=u(c[3]),h=d(c[2]),g=d(c[4]);h!==null&&g!==null&&(p===`S`&&(h=-Math.abs(h)),m===`W`&&(g=-Math.abs(g)),Math.abs(h)<=90&&Math.abs(g)<=180&&(h!==0||g!==0)&&(f.lat=Math.round(h*1e6)/1e6,f.lon=Math.round(g*1e6)/1e6))}}return f}function d(e){let t=e instanceof Uint8Array?e:new Uint8Array(e);if(!t||t.length<32||t[0]!==255||t[1]!==216)return{lat:null,lon:null,takenAtMs:null};let n=new DataView(t.buffer,t.byteOffset,t.byteLength),r=2;for(;r+4<=t.length&&t[r]===255;){let e=r;for(;e<t.length&&t[e]===255;)e++;if(e>=t.length)break;let i=t[e];if(r=e+1,i===217||i===218||r+2>t.length)break;let a=n.getUint16(r,!1);if(a<2||r+a>t.length)break;let o=r+2,s=r+a;if(i===225&&s-o>=8&&String.fromCharCode(t[o],t[o+1],t[o+2],t[o+3])===`Exif`&&t[o+4]===0&&t[o+5]===0)try{let e=u(n,o+6,s),t=e.dateTimeOriginal?f(e.dateTimeOriginal):null;return{lat:e.lat??null,lon:e.lon??null,takenAtMs:t}}catch{return{lat:null,lon:null,takenAtMs:null}}r=s}return{lat:null,lon:null,takenAtMs:null}}function f(e){let t=e.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);if(!t)return null;let n=new Date(Number(t[1]),Number(t[2])-1,Number(t[3]),Number(t[4]),Number(t[5]),Number(t[6]));return Number.isFinite(n.getTime())?n.getTime():null}function p(e){return typeof createImageBitmap==`function`?createImageBitmap(e).then(e=>({source:e,width:e.width,height:e.height,close:()=>{try{e.close()}catch{}}})).catch(()=>m(e)):m(e)}function m(e){return new Promise((t,n)=>{let r=URL.createObjectURL(e),i=new Image;i.onload=()=>{t({source:i,width:i.naturalWidth||i.width,height:i.naturalHeight||i.height,close:()=>URL.revokeObjectURL(r)})},i.onerror=()=>{URL.revokeObjectURL(r),n(Error(`图片解码失败（若是 HEIC 格式请先在手机相册转为 JPG/JPEG 再上传）`))},i.src=r})}function h(e,t,n,r,i,a){let o=Math.min(1,r/Math.max(t,n)),s=Math.max(1,Math.round(t*o)),c=Math.max(1,Math.round(n*o)),l=document.createElement(`canvas`);l.width=s,l.height=c;let u=l.getContext(`2d`);return u.fillStyle=`white`,u.fillRect(0,0,s,c),u.drawImage(e,0,0,s,c),new Promise((e,t)=>{l.toBlob(n=>n?e({blob:n,width:s,height:c}):t(Error(`JPEG 压缩失败`)),i,a)})}async function g(e){let t=d(await e.arrayBuffer()),n=await p(e);try{let e=await h(n.source,n.width,n.height,2048,`image/jpeg`,.82),r=await h(n.source,n.width,n.height,480,`image/jpeg`,.82);return{fullBlob:e.blob,thumbBlob:r.blob,width:e.width,height:e.height,lat:t.lat,lon:t.lon,takenAtMs:t.takenAtMs}}finally{n.close()}}var _=document.getElementById(`album-app`),v=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),y=c(),b=null,x=[],S=[],C=``,w=null,T=-1,E=!1,D={done:0,total:0,current:``},O=[],k=!1,A=[],j={items:[],selected:new Set,loading:!1,importing:!1,msg:``,done:0,total:0,targetId:``,newTitle:``};function M(e){let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}var N=e=>{if(!e)return``;let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`},P=e=>{try{let t=Number(new URL(e,location.origin).searchParams.get(`exp`));return t&&t-Math.floor(Date.now()/1e3)<90}catch{return!1}};async function F(){if(!e()){b=null;return}try{b=(await a(`/api/v1/auth/me`)).user}catch{b=null}}async function I(){S=(await y.listAlbums()).albums||[]}async function L(e,{keepViewer:t=!1}={}){C=e;let n=T;t||(T=-1),w=await y.getAlbum(e),t&&(T=Math.min(n,Math.max(0,w.photos.length-1))),q()}function R(e){let t=e.coverThumbUrl?`<img class="alb-cover" src="${v(e.coverThumbUrl)}" loading="lazy" alt="${v(e.title)}">`:`<div class="alb-cover-empty">暂无照片</div>`;return`<button type="button" class="alb-card" data-open-alb="${v(e.id)}">
    ${t}
    <div class="alb-card-body">
      <div class="alb-card-title">${v(e.title)}</div>
      <div class="alb-meta">${e.visibility===`public`?`公开`:`私人`} · ${e.count} 张${e.author?` · `+v(e.author):``}</div>
    </div>
  </button>`}function z(){let e=S.filter(e=>e.mine),t=S.filter(e=>!e.mine);return`
    <div class="alb-bar">
      <div><h2 style="margin:0">相册</h2><div class="alb-tip">${b?`当前账号：${v(b.display||b.username)}`:`游客正在浏览公开相册（登录后可上传照片）`}</div></div>
      <div class="alb-actions">
        <button type="button" class="pl-btn small" id="alb-reload">刷新</button>
        ${b?`<button type="button" class="pl-btn primary small" id="alb-open-im">从 NAS / Immich 导入</button>`:`<a class="pl-btn small" href="./account.html" style="text-decoration:none">登录后上传</a>`}
      </div>
    </div>

    ${b?`
    <div class="alb-form">
      <div class="alb-actions" style="align-items:flex-end">
        <label style="flex:2;min-width:160px;margin:0">新建相册标题<input id="new-alb-title" maxlength="80" placeholder="如：2027 五一莫斯科"></label>
        <label style="flex:1;min-width:120px;margin:0">可见性
          <select id="new-alb-vis"><option value="private">私人（仅自己）</option><option value="public">公开（任何人可看）</option></select>
        </label>
        <button type="button" class="pl-btn primary" id="new-alb-btn">创建相册</button>
      </div>
    </div>`:``}

    ${k&&b?B():``}

    ${b?`${e.length?`<h3 class="alb-sec-title">我的相册（${e.length}）</h3><div class="alb-cards">${e.map(R).join(``)}</div>`:``}${t.length?`<h3 class="alb-sec-title">公开相册（伙伴分享，共 ${t.length} 个）</h3><div class="alb-cards">${t.map(R).join(``)}</div>`:``}`:`<h3 class="alb-sec-title">公开相册</h3>${t.length?`<div class="alb-cards">${t.map(R).join(``)}</div>`:``}`}
    ${S.length?``:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">还没有相册。登录后创建相册并上传旅行照片，或从 NAS Immich 导入。</div>`}
  `}function B(){let e=S.filter(e=>e.mine),t=[...e.map(e=>`<option value="${v(e.id)}" ${j.targetId===e.id?`selected`:``}>导入到已有相册：${v(e.title)}（${e.count}）</option>`),`<option value="__new" ${j.targetId===`__new`||!e.length&&!j.targetId?`selected`:``}>+ 新建相册导入</option>`].join(``),n=j.total>0?Math.round(j.done/j.total*100):0;return`
    <div class="alb-form" id="im-panel">
      <div class="alb-bar">
        <b>从 NAS / Immich 导入照片</b>
        <button type="button" class="pl-btn small" id="im-close">收起</button>
      </div>
      <div class="alb-tip">导入时会把缩略图与大图缓存到服务器本地，<b>以后浏览相册不再依赖 NAS 是否在线</b>。图片保留 EXIF 拍摄时间与 GPS（公开相册默认不公开精确坐标）。</div>
      <div class="alb-row" style="margin-top:var(--sp-2)">
        <label style="flex:2;min-width:200px">目标本地相册
          <select id="im-target">${t}</select>
        </label>
        <label style="flex:1;min-width:160px">新相册名称
          <input id="im-new-title" placeholder="如：北海道 NAS 精选" value="${v(j.newTitle||``)}">
        </label>
      </div>
      <div class="alb-row" style="margin-top:var(--sp-2)">
        <label style="flex:1;min-width:130px">开始日期<input type="date" id="im-from"></label>
        <label style="flex:1;min-width:130px">结束日期<input type="date" id="im-to"></label>
        <button type="button" class="pl-btn primary" id="im-search" ${j.loading||j.importing?`disabled`:``}>${j.loading?`检索中…`:`检索照片`}</button>
        <button type="button" class="pl-btn small" id="im-load-albs">载入 NAS 相册列表</button>
      </div>
      <label class="alb-tip" style="margin-top:var(--sp-2)">或指定 Immich 相册（选了相册则按相册检索，忽略上方日期）：</label>
      <select id="im-src-alb"><option value="">（不按相册筛选，用日期范围）</option>${A.map(e=>`<option value="${v(e.id)}">${v(e.name)}（${e.assetCount} 张）</option>`).join(``)}</select>
      <div class="alb-tip" id="im-msg" style="margin-top:var(--sp-2)">${v(j.msg||`提示：选择日期范围后点「检索照片」，已自动为日期边界放宽余量防时区漏片。`)}</div>
      ${j.items.length?`
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <button type="button" class="pl-btn small" id="im-sel-all">全选</button>
          <button type="button" class="pl-btn small" id="im-sel-none">清空</button>
          <span class="alb-tip">已选 ${j.selected.size} / ${j.items.length} 张</span>
          <button type="button" class="pl-btn primary" id="im-import" ${j.importing?`disabled`:``}>${j.importing?`正在导入 ${j.done}/${j.total}…`:`导入选中（${j.selected.size} 张）`}</button>
        </div>
        ${j.importing?`<div class="alb-progress"><i style="width:${n}%"></i></div>`:``}
        <div class="alb-pick-grid">
          ${j.items.map(e=>`
            <button type="button" class="alb-pick-item ${j.selected.has(e.id)?`sel`:``}" data-im-pick="${v(e.id)}">
              <img src="/api/v1/immich/asset-thumb/${encodeURIComponent(e.id)}" loading="lazy" alt="${v(e.originalFileName)}">
              <div class="alb-pick-cap">${j.selected.has(e.id)?`已选`:`点击选`} · ${v(N(e.takenAtMs).slice(0,10))}</div>
            </button>`).join(``)}
        </div>`:``}
    </div>`}async function V(){try{let e=await(await r({driver:i()})).listTrips(),t=e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate&&(e.status===`active`||e.status===`planned`))||e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate);t&&setTimeout(()=>{let e=document.getElementById(`im-from`),n=document.getElementById(`im-to`);e&&!e.value&&(e.value=t.startDate),n&&!n.value&&(n.value=t.endDate)},0)}catch{}}async function H(){if(!b){location.href=`./account.html`;return}k=!0,j.targetId=j.targetId||S.find(e=>e.mine)?.id||`__new`,j.newTitle=j.newTitle||`NAS 导入 ${new Date().toISOString().slice(0,10)}`,q(),V();try{A=(await a(`/api/v1/immich/albums`,{timeoutMs:15e3})).albums||[],q()}catch(e){j.msg=e.message,q()}}async function U(){let e=document.getElementById(`im-from`)?.value||``,t=document.getElementById(`im-to`)?.value||``,n=document.getElementById(`im-src-alb`)?.value||``;j.targetId=document.getElementById(`im-target`)?.value||`__new`,j.newTitle=document.getElementById(`im-new-title`)?.value||j.newTitle,j.loading=!0,j.msg=`正在从 NAS Immich 检索…`,q();try{let r=n?{albumId:n}:{...e?{takenAfter:e}:{},...t?{takenBefore:t}:{}};j.items=(await a(`/api/v1/immich/search`,{method:`POST`,body:r,timeoutMs:4e4})).items||[],j.selected=new Set(j.items.map(e=>e.id)),j.msg=j.items.length?`检索到 ${j.items.length} 张照片，请勾选要导入的照片（默认全选，导入过程已缓存到服务器本地）。`:`该条件下没有检索到照片，可换日期范围或指定 NAS 相册再试。`}catch(e){j.items=[],j.msg=`检索失败：`+e.message+(b.role===`admin`?`（可到「我的 → 系统与备份」检查照片库连接配置）`:``)}finally{j.loading=!1,q(),j.items.length&&V()}}async function W(){let e=[...j.selected];if(!e.length)return M(`请先勾选照片`);j.importing=!0,j.total=e.length,j.done=0,j.msg=`准备导入…`;let t=j.targetId||document.getElementById(`im-target`)?.value||`__new`;j.newTitle=document.getElementById(`im-new-title`)?.value||j.newTitle;try{(t===`__new`||!t)&&(t=(await y.createAlbum({title:j.newTitle||`NAS 导入相册`,visibility:`private`})).album.id,j.targetId=t)}catch(e){j.importing=!1,j.msg=`创建目标相册失败：`+e.message,q();return}q();let n=0,r=0,i=0;for(let o=0;o<e.length;o+=20){let s=e.slice(o,o+20);try{let e=await a(`/api/v1/immich/import`,{method:`POST`,body:{localAlbumId:t,assetIds:s},timeoutMs:12e4});n+=e.imported||0,r+=e.skipped||0,i+=e.failed||0}catch(e){i+=s.length,j.msg=`部分批次导入异常：`+e.message}j.done=Math.min(e.length,o+s.length),j.msg=`正在导入：已完成 ${j.done}/${e.length}（成功 ${n}，跳过重复 ${r}，失败 ${i}）`,q()}j.importing=!1,j.msg=`导入完成：新增 ${n} 张，跳过重复 ${r} 张，失败 ${i} 张。已缓存到服务器本地，现在就可以查看。`,k=!1,await I().catch(()=>{}),await L(t),M(`Immich 导入完成：新增 ${n} 张`)}function G(){let e=w.album,t=w.photos||[];return`
    <div class="alb-bar">
      <div class="alb-actions">
        <button type="button" class="pl-btn small" id="alb-back">← 返回相册列表</button>
        <h2 style="margin:0;font-size:18px">${v(e.title)}</h2>
        <span class="alb-meta">${e.visibility===`public`?`公开相册`:`私人相册`} · ${t.length} 张</span>
      </div>
      ${e.mine?`
      <div class="alb-actions">
        <button type="button" class="pl-btn small" id="alb-ren">重命名</button>
        <button type="button" class="pl-btn small" id="alb-vis">${e.visibility===`public`?`转为私人`:`转为公开`}</button>
        <button type="button" class="pl-btn small danger" id="alb-del">删除相册</button>
      </div>`:``}
    </div>

    ${e.mine?`
    <div class="alb-form">
      <div class="alb-row" style="justify-content:space-between">
        <b>上传照片到这个相册</b>
        <label class="pl-btn primary" style="cursor:pointer;margin:0">
          ${E?`上传中…`:`选择照片上传`}
          <input type="file" id="up-input" accept="image/jpeg,image/png,image/webp,image/*" multiple style="display:none" ${E?`disabled`:``}>
        </label>
      </div>
      <div class="alb-tip" style="margin-top:var(--sp-2)">自动压缩为长边 2048px JPEG 并生成缩略图，上传前先从原图读取 EXIF 拍摄时间与定位。${/Android/i.test(navigator.userAgent)?`安卓浏览器可能抹去照片定位信息，上传后可在照片详情手动钉点。`:``} 当前相册为「${e.visibility===`public`?`公开`:`私人`}」，${e.visibility===`public`?`公开相册内照片对任何人可见，但精确 GPS 默认不公开。`:`私人相册只有你自己能看。`}</div>
      ${E?`<div class="alb-tip" style="margin-top:var(--sp-2)">正在处理：${D.done}/${D.total} ${v(D.current)}</div>
        <div class="alb-progress"><i style="width:${D.total?Math.round(D.done/D.total*100):0}%"></i></div>`:``}
      ${O.length?`<div class="alb-tip" style="margin-top:var(--sp-2)">有 ${O.length} 张未上传成功：${O.map(e=>`${v(e.name)}（${v(e.msg)}）`).join(`；`)}</div>`:``}
    </div>`:``}

    ${t.length?`<div class="alb-grid">${t.map((t,n)=>`
      <button type="button" class="alb-photo" data-photo-idx="${n}">
        <img src="${v(t.thumbUrl)}" loading="lazy" alt="${v(t.note||e.title)}">
        <div class="alb-photo-cap">${t.visibility===`private`&&e.mine?`仅自己 · `:``}${v(t.note||N(t.takenAtMs).slice(0,10)||`照片`)}</div>
      </button>`).join(``)}</div>`:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">这个相册还没有照片。</div>`}

    ${T>=0&&t[T]?K(t[T],t.length):``}
  `}function K(e,t){let n=w.album.mine;return`
    <div class="alb-viewer" id="alb-viewer">
      <img class="alb-viewer-img" src="${v(e.fullUrl)}" alt="${v(e.note||`照片大图`)}" id="alb-big-img">
      <div class="alb-viewer-panel">
        <div class="alb-bar" style="margin-bottom:var(--sp-2)">
          <div class="alb-actions">
            <button type="button" class="pl-btn small" id="v-prev" ${T<=0?`disabled`:``}>← 上一张</button>
            <span class="alb-meta">${T+1} / ${t}</span>
            <button type="button" class="pl-btn small" id="v-next" ${T>=t-1?`disabled`:``}>下一张 →</button>
          </div>
          <button type="button" class="pl-btn small" id="v-close">关闭</button>
        </div>
        <div class="alb-tip">${N(e.takenAtMs)?`拍摄于 `+N(e.takenAtMs):``}</div>

        ${n?`
        <label class="alb-tip" style="display:block;margin-top:var(--sp-2)">一句话说明<input id="m-note" value="${v(e.note||``)}" maxlength="200" style="width:100%;margin-top:4px"></label>
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <button type="button" class="pl-btn small" id="m-save-note">保存说明</button>
          <button type="button" class="pl-btn small" id="m-vis">${e.visibility===`public`?`设为仅自己可见`:`设为公开（随相册公开）`}</button>
          <a class="pl-btn small" href="${v(e.fullUrl)}" target="_blank" rel="noopener" style="text-decoration:none">打开原图页</a>
          <button type="button" class="pl-btn small danger" id="m-del">删除照片</button>
        </div>

        <div style="border-top:1px solid var(--line);margin-top:var(--sp-3);padding-top:var(--sp-2)">
          <b style="font-size:13px">位置与精确坐标公开开关</b>
          <div class="alb-tip" style="margin:var(--sp-1) 0">
            ${e.lat!==null&&e.lon!==null?`当前坐标：${e.lat.toFixed(5)}, ${e.lon.toFixed(5)}`:`当前没有坐标（可在下方钉点）`} · 当前「公开显示坐标」开关：${e.showGpsPublic?`开`:`关`}
          </div>
          <div class="alb-row">
            <label style="margin:0;flex:1;min-width:110px">纬度<input id="m-lat" type="number" step="any" value="${e.lat??``}" placeholder="如 55.75359"></label>
            <label style="margin:0;flex:1;min-width:110px">经度<input id="m-lon" type="number" step="any" value="${e.lon??``}" placeholder="如 37.62150"></label>
          </div>
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <input id="m-pt-search" list="m-pt-dl" placeholder="输入点位名填入坐标（如 红场）" style="flex:2;min-width:150px;padding:var(--sp-2)">
            <datalist id="m-pt-dl">${x.filter(e=>!e.pending).map(e=>`<option value="${v(e.name)}">${v(e.city)}</option>`).join(``)}</datalist>
            <button type="button" class="pl-btn small" id="m-fill-pt">填入点位坐标</button>
            <button type="button" class="pl-btn small" id="m-geo">用我的当前位置</button>
          </div>
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <label style="margin:0;display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="m-show-gps" ${e.showGpsPublic?`checked`:``} style="width:auto"> 允许公开页面看到精确坐标（默认关）</label>
            <button type="button" class="pl-btn primary small" id="m-save-loc">保存位置与开关</button>
            <button type="button" class="pl-btn small" id="m-clear-loc">清除坐标</button>
          </div>
        </div>`:e.note?`<div style="margin-top:var(--sp-2)">${v(e.note)}</div>`:``}
      </div>
    </div>`}function q(){_.innerHTML=w&&C?G():z(),J()}function J(){let e=e=>_.querySelector(`#`+e),t=e(`alb-reload`);t&&(t.onclick=async()=>{await I().catch(()=>{}),q()});let n=e(`alb-open-im`);n&&(n.onclick=H);let r=e(`new-alb-btn`);if(r&&(r.onclick=async()=>{let t=e(`new-alb-title`).value.trim(),n=e(`new-alb-vis`).value;if(!t)return M(`请填写相册标题`);try{let e=await y.createAlbum({title:t,visibility:n});await I(),await L(e.album.id),M(`相册已创建`)}catch(e){M(`创建失败：`+e.message)}}),_.querySelectorAll(`[data-open-alb]`).forEach(e=>{e.onclick=async()=>{try{await L(e.dataset.openAlb)}catch(e){M(`打开相册失败：`+e.message)}}}),e(`im-close`)&&(e(`im-close`).onclick=()=>{k=!1,q()},e(`im-search`).onclick=U,e(`im-load-albs`).onclick=async()=>{try{A=(await a(`/api/v1/immich/albums`,{timeoutMs:2e4})).albums||[],j.msg=`已载入 ${A.length} 个 NAS 相册。`}catch(e){j.msg=`载入 NAS 相册失败：`+e.message}q()},e(`im-target`).onchange=e=>{j.targetId=e.target.value},e(`im-sel-all`).onclick=()=>{j.selected=new Set(j.items.map(e=>e.id)),q()},e(`im-sel-none`).onclick=()=>{j.selected=new Set,q()},e(`im-import`).onclick=W,_.querySelectorAll(`[data-im-pick]`).forEach(e=>{e.onclick=()=>{let t=e.dataset.imPick;j.selected.has(t)?j.selected.delete(t):j.selected.add(t),q()}})),e(`alb-back`)){e(`alb-back`).onclick=async()=>{w=null,C=``,T=-1,await I().catch(()=>{}),q()},e(`alb-ren`).onclick=async()=>{let e=prompt(`新的相册标题：`,w.album.title);if(e&&e.trim())try{await y.updateAlbum(C,{title:e.trim()}),await L(C,{keepViewer:!0}),M(`已重命名`)}catch(e){M(e.message)}},e(`alb-vis`).onclick=async()=>{let e=w.album.visibility===`public`?`private`:`public`;try{await y.updateAlbum(C,{visibility:e}),await L(C,{keepViewer:!0}),await I(),M(e===`public`?`相册已公开`:`相册已转为私人`)}catch(e){M(e.message)}},e(`alb-del`).onclick=async()=>{if(confirm(`删除相册「${w.album.title}」及其内全部照片记录？磁盘上不再被引用的文件也会删除，不可恢复。`))try{await y.deleteAlbum(C),w=null,C=``,T=-1,await I(),q(),M(`相册已删除`)}catch(e){M(`删除失败：`+e.message)}};let t=e(`up-input`);t&&(t.onchange=()=>{t.files&&t.files.length&&Y([...t.files])})}_.querySelectorAll(`[data-photo-idx]`).forEach(e=>{e.onclick=async()=>{let t=Number(e.dataset.photoIdx),n=w.photos||[];if(n[t]&&(P(n[t].fullUrl)||P(n[t].thumbUrl))){try{await L(C,{keepViewer:!1})}catch{}T=Math.min(t,Math.max(0,(w.photos||[]).length-1)),q();return}T=t,q()}}),e(`v-close`)&&(e(`v-close`).onclick=()=>{T=-1,q()},e(`v-prev`).onclick=()=>{T>0&&(T--,q())},e(`v-next`).onclick=()=>{T<w.photos.length-1&&(T++,q())},e(`m-save-note`).onclick=async()=>{let t=w.photos[T];try{await y.updateMedia(t.id,{note:e(`m-note`).value.trim()}),await L(C,{keepViewer:!0}),M(`说明已保存`)}catch(e){M(e.message)}},e(`m-vis`).onclick=async()=>{let e=w.photos[T],t=e.visibility===`public`?`private`:`public`;try{await y.updateMedia(e.id,{visibility:t}),await L(C,{keepViewer:!0}),M(`照片可见性已更新`)}catch(e){M(e.message)}},e(`m-del`).onclick=async()=>{let e=w.photos[T];if(confirm(`删除这张照片？不可恢复。`))try{await y.deleteMedia(e.id),await L(C,{keepViewer:!1}),T>=w.photos.length&&(T=w.photos.length-1),q(),M(`照片已删除`)}catch(e){M(e.message)}},e(`m-fill-pt`).onclick=()=>{let t=e(`m-pt-search`).value.trim(),n=x.find(e=>e.name===t);if(!n)return M(`未找到同名点位，请从下拉提示里选择`);e(`m-lat`).value=String(n.lat),e(`m-lon`).value=String(n.lon),M(`已填入点位坐标，点「保存位置与开关」生效`)},e(`m-geo`).onclick=()=>{if(!navigator.geolocation)return M(`当前浏览器不支持定位`);navigator.geolocation.getCurrentPosition(t=>{e(`m-lat`).value=t.coords.latitude.toFixed(6),e(`m-lon`).value=t.coords.longitude.toFixed(6),M(`已填入当前位置，点「保存位置与开关」生效`)},()=>M(`定位失败或权限被拒绝`),{enableHighAccuracy:!0,timeout:1e4})},e(`m-clear-loc`).onclick=async()=>{let e=w.photos[T];try{await y.updateMedia(e.id,{lat:null,lon:null,showGpsPublic:!1}),await L(C,{keepViewer:!0}),M(`坐标已清除`)}catch(e){M(e.message)}},e(`m-save-loc`).onclick=async()=>{let t=w.photos[T],n=e(`m-lat`).value.trim(),r=e(`m-lon`).value.trim(),i=n===``?null:Number(n),a=r===``?null:Number(r);if(i===null!=(a===null))return M(`纬度与经度请一起填写（或一起留空）`);if(i!==null&&(!Number.isFinite(i)||!Number.isFinite(a)||Math.abs(i)>90||Math.abs(a)>180))return M(`经纬度不合法`);try{await y.updateMedia(t.id,{lat:i,lon:a,showGpsPublic:e(`m-show-gps`).checked}),await L(C,{keepViewer:!0}),M(`位置与公开开关已保存`)}catch(e){M(e.message)}})}async function Y(e){if(E||!w||!w.album.mine)return;if(!(typeof navigator>`u`||navigator.onLine!==!1))return M(`离线状态不能上传照片原图，请联网后再试`);E=!0,O=[],D={done:0,total:e.length,current:``},q();for(let t of e){D.current=t.name,q();try{let e=await g(t),n=new FormData,r=globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():``;r&&n.append(`clientId`,r),n.append(`thumb`,e.thumbBlob,`thumb.jpg`),n.append(`full`,e.fullBlob,`full.jpg`),n.append(`width`,String(e.width)),n.append(`height`,String(e.height)),n.append(`note`,t.name.replace(/\.[^.]+$/,``).slice(0,100)),e.lat!==null&&e.lon!==null&&(n.append(`lat`,String(e.lat)),n.append(`lon`,String(e.lon))),e.takenAtMs&&n.append(`takenAtMs`,String(e.takenAtMs)),n.append(`showGpsPublic`,`0`),await y.uploadPhoto(C,n)}catch(e){O.push({name:t.name,msg:e.message})}D.done++}E=!1;try{await L(C,{keepViewer:!1})}catch{q()}let t=e.length-O.length;M(O.length?`上传完成：成功 ${t} 张，失败 ${O.length} 张`:`全部 ${t} 张照片上传成功！`)}globalThis.addEventListener?.(`keydown`,e=>{T<0||!w||[`INPUT`,`TEXTAREA`,`SELECT`].includes(document.activeElement?.tagName)||(e.key===`Escape`?(T=-1,q()):e.key===`ArrowLeft`&&T>0?(T--,q()):e.key===`ArrowRight`&&T<w.photos.length-1&&(T++,q()))}),(async()=>{s();try{await Promise.all([F(),fetch(`./data/points.json`).then(e=>e.ok?e.json():[]).then(e=>{x=Array.isArray(e)?e:[]}).catch(()=>{})]),await I(),q()}catch(e){_.innerHTML=`<div class="card" style="padding:var(--sp-4)">相册加载失败：${v(e.message)}</div>`}})(),t(),n();