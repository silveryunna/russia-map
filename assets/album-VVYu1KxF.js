import{o as e,t}from"./sw-register-Cyls1kUC.js";import{t as n}from"./icp-footer-Crs5Jn1v.js";import{t as r}from"./local-db-D4RzlagH.js";import{n as i,t as a}from"./http-JnVyAjNu.js";import{t as o}from"./app-nav-Bb60sUUR.js";/* empty css             */function s({fetchImpl:t,token:n}={}){let r={...t?{fetchImpl:t}:{},...n===void 0?{}:{token:n}},o=encodeURIComponent;return{listAlbums(e){return i(`/api/v1/albums${e?`?scope=${o(e)}`:``}`,{timeoutMs:15e3,...r})},getAlbum(e){return i(`/api/v1/albums/${o(e)}`,{timeoutMs:15e3,...r})},createAlbum(e){return i(`/api/v1/albums`,{method:`POST`,body:e,timeoutMs:15e3,...r})},updateAlbum(e,t){return i(`/api/v1/albums/${o(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteAlbum(e){return i(`/api/v1/albums/${o(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},updateMedia(e,t){return i(`/api/v1/media/${o(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteMedia(e){return i(`/api/v1/media/${o(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},async uploadPhoto(r,i,{timeoutMs:s=9e4}={}){let c=t||globalThis.fetch,l=n===void 0?e():n,u=typeof AbortController==`function`?new AbortController:null,d=u?setTimeout(()=>u.abort(),s):null;try{let e=await c(`${a()}/api/v1/albums/${o(r)}/photos`,{method:`POST`,headers:l?{Authorization:`Bearer ${l}`}:{},body:i,...u?{signal:u.signal}:{}}),t=await e.json().catch(()=>({}));if(!e.ok||t.error)throw Object.assign(Error(t.error||`上传失败（HTTP ${e.status}）`),{status:e.status||0});return t}catch(e){throw e&&typeof e.status==`number`&&e.status!==0?e:Object.assign(Error(e&&e.name===`AbortError`?`上传超时，请检查网络后重试`:`网络连接失败，照片未上传`),{status:0})}finally{d&&clearTimeout(d)}}}}function c(e,t,n){let r=``;for(let i=0;i<n;i++){let n=e.getUint8(t+i);if(!n)break;r+=String.fromCharCode(n)}return r.trim()}function l(e,t,n){if(t+8>n)return{};let r=e.getUint16(t,!0),i=r===18761;if(!i&&r!==19789)return{};let a=i,o=t=>e.getUint16(t,a),s=t=>e.getUint32(t,a),l=s(t+4),u=e=>{let r=t+e;return r>=t&&r+4<=n?r:-1},d=e=>{let t=u(e);if(t<0)return new Map;let r=o(t),i=new Map;for(let e=0;e<r;e++){let r=t+2+e*12;if(r+12>n)break;let a=o(r),c=o(r+2),l=s(r+4),d=s(r+8),f=r+8,p=c===2||c===7||c===1||c===6?1:c===3||c===8?2:c===5||c===10?8:4,m=p*l;m>4&&(f=u(d)),!(f<0||f+m>n)&&i.set(a,{type:c,count:l,dataPos:f,readU32:e=>s(f+e*p)})}return i},f={},p=d(l),m=``,h=p.get(34665);if(h){let t=d(h.readU32(0)).get(36867);t&&t.type===2&&(m=c(e,t.dataPos,Math.min(t.count,32)))}if(!m&&p.get(306)){let t=p.get(306);m=c(e,t.dataPos,Math.min(t.count,32))}/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/.test(m)&&(f.dateTimeOriginal=m.slice(0,19));let g=p.get(34853);if(g){let r=u(g.readU32(0));if(r>=0&&r+2<=n){let i=o(r),l={};for(let e=0;e<i;e++){let i=r+2+e*12;if(i+12>n)break;let a=o(i),c=o(i+2),u=s(i+4),d=c===5||c===10?8:c===2?1:4,f=i+8;d*u>4&&(f=t+s(i+8)),l[a]={type:c,count:u,dp:f}}let u=t=>t&&t.dp<n?c(e,t.dp,Math.min(t.count,4)).toUpperCase():``,d=t=>{if(!t||t.type!==5||t.count<3||t.dp<0||t.dp+24>n)return null;let r=[];for(let n=0;n<3;n++){let i=e.getUint32(t.dp+n*8,a),o=e.getUint32(t.dp+n*8+4,a);r.push(o===0?0:i/o)}return r[0]+r[1]/60+r[2]/3600},p=u(l[1]),m=u(l[3]),h=d(l[2]),g=d(l[4]);h!==null&&g!==null&&(p===`S`&&(h=-Math.abs(h)),m===`W`&&(g=-Math.abs(g)),Math.abs(h)<=90&&Math.abs(g)<=180&&(h!==0||g!==0)&&(f.lat=Math.round(h*1e6)/1e6,f.lon=Math.round(g*1e6)/1e6))}}return f}function u(e){let t=e instanceof Uint8Array?e:new Uint8Array(e);if(!t||t.length<32||t[0]!==255||t[1]!==216)return{lat:null,lon:null,takenAtMs:null};let n=new DataView(t.buffer,t.byteOffset,t.byteLength),r=2;for(;r+4<=t.length&&t[r]===255;){let e=r;for(;e<t.length&&t[e]===255;)e++;if(e>=t.length)break;let i=t[e];if(r=e+1,i===217||i===218||r+2>t.length)break;let a=n.getUint16(r,!1);if(a<2||r+a>t.length)break;let o=r+2,s=r+a;if(i===225&&s-o>=8&&String.fromCharCode(t[o],t[o+1],t[o+2],t[o+3])===`Exif`&&t[o+4]===0&&t[o+5]===0)try{let e=l(n,o+6,s),t=e.dateTimeOriginal?d(e.dateTimeOriginal):null;return{lat:e.lat??null,lon:e.lon??null,takenAtMs:t}}catch{return{lat:null,lon:null,takenAtMs:null}}r=s}return{lat:null,lon:null,takenAtMs:null}}function d(e){let t=e.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);if(!t)return null;let n=new Date(Number(t[1]),Number(t[2])-1,Number(t[3]),Number(t[4]),Number(t[5]),Number(t[6]));return Number.isFinite(n.getTime())?n.getTime():null}function f(e){return typeof createImageBitmap==`function`?createImageBitmap(e).then(e=>({source:e,width:e.width,height:e.height,close:()=>{try{e.close()}catch{}}})).catch(()=>p(e)):p(e)}function p(e){return new Promise((t,n)=>{let r=URL.createObjectURL(e),i=new Image;i.onload=()=>{t({source:i,width:i.naturalWidth||i.width,height:i.naturalHeight||i.height,close:()=>URL.revokeObjectURL(r)})},i.onerror=()=>{URL.revokeObjectURL(r),n(Error(`图片解码失败（若是 HEIC 格式请先在手机相册转为 JPG/JPEG 再上传）`))},i.src=r})}function m(e,t,n,r,i,a){let o=Math.min(1,r/Math.max(t,n)),s=Math.max(1,Math.round(t*o)),c=Math.max(1,Math.round(n*o)),l=document.createElement(`canvas`);l.width=s,l.height=c;let u=l.getContext(`2d`);return u.fillStyle=`white`,u.fillRect(0,0,s,c),u.drawImage(e,0,0,s,c),new Promise((e,t)=>{l.toBlob(n=>n?e({blob:n,width:s,height:c}):t(Error(`JPEG 压缩失败`)),i,a)})}async function h(e){let t=u(await e.arrayBuffer()),n=await f(e);try{let e=await m(n.source,n.width,n.height,2048,`image/jpeg`,.82),r=await m(n.source,n.width,n.height,480,`image/jpeg`,.82);return{fullBlob:e.blob,thumbBlob:r.blob,width:e.width,height:e.height,lat:t.lat,lon:t.lon,takenAtMs:t.takenAtMs}}finally{n.close()}}var g=document.getElementById(`album-app`),_=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),v=s(),y=null,b=[],x=[],S=``,C=null,w=-1,T=!1,E={done:0,total:0,current:``},D=[],O=!1,k=[],A={items:[],selected:new Set,loading:!1,importing:!1,msg:``,done:0,total:0,targetId:``,newTitle:``};function j(e){let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}var M=e=>{if(!e)return``;let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`},N=e=>{try{let t=Number(new URL(e,location.origin).searchParams.get(`exp`));return t&&t-Math.floor(Date.now()/1e3)<90}catch{return!1}};async function P(){if(!e()){y=null;return}try{y=(await i(`/api/v1/auth/me`)).user}catch{y=null}}async function F(){x=(await v.listAlbums()).albums||[]}async function I(e,{keepViewer:t=!1}={}){S=e;let n=w;t||(w=-1),C=await v.getAlbum(e),t&&(w=Math.min(n,Math.max(0,C.photos.length-1))),K()}function L(e){let t=e.coverThumbUrl?`<img class="alb-cover" src="${_(e.coverThumbUrl)}" loading="lazy" alt="${_(e.title)}">`:`<div class="alb-cover-empty">暂无照片</div>`;return`<button type="button" class="alb-card" data-open-alb="${_(e.id)}">
    ${t}
    <div class="alb-card-body">
      <div class="alb-card-title">${_(e.title)}</div>
      <div class="alb-meta">${e.visibility===`public`?`公开`:`私人`} · ${e.count} 张${e.author?` · `+_(e.author):``}</div>
    </div>
  </button>`}function R(){let e=x.filter(e=>e.mine),t=x.filter(e=>!e.mine);return`
    <div class="alb-bar">
      <div><h2 style="margin:0">相册</h2><div class="alb-tip">${y?`当前账号：${_(y.display||y.username)}`:`游客正在浏览公开相册（登录后可上传照片）`}</div></div>
      <div class="alb-actions">
        <button type="button" class="pl-btn small" id="alb-reload">刷新</button>
        ${y?`<button type="button" class="pl-btn primary small" id="alb-open-im">从 NAS / Immich 导入</button>`:`<a class="pl-btn small" href="./account.html" style="text-decoration:none">登录后上传</a>`}
      </div>
    </div>

    ${y?`
    <div class="alb-form">
      <div class="alb-actions" style="align-items:flex-end">
        <label style="flex:2;min-width:160px;margin:0">新建相册标题<input id="new-alb-title" maxlength="80" placeholder="如：2027 五一莫斯科"></label>
        <label style="flex:1;min-width:120px;margin:0">可见性
          <select id="new-alb-vis"><option value="private">私人（仅自己）</option><option value="public">公开（任何人可看）</option></select>
        </label>
        <button type="button" class="pl-btn primary" id="new-alb-btn">创建相册</button>
      </div>
    </div>`:``}

    ${O&&y?z():``}

    ${y?`${e.length?`<h3 class="alb-sec-title">我的相册（${e.length}）</h3><div class="alb-cards">${e.map(L).join(``)}</div>`:``}${t.length?`<h3 class="alb-sec-title">公开相册（伙伴分享，共 ${t.length} 个）</h3><div class="alb-cards">${t.map(L).join(``)}</div>`:``}`:`<h3 class="alb-sec-title">公开相册</h3>${t.length?`<div class="alb-cards">${t.map(L).join(``)}</div>`:``}`}
    ${x.length?``:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">还没有相册。登录后创建相册并上传旅行照片，或从 NAS Immich 导入。</div>`}
  `}function z(){let e=x.filter(e=>e.mine),t=[...e.map(e=>`<option value="${_(e.id)}" ${A.targetId===e.id?`selected`:``}>导入到已有相册：${_(e.title)}（${e.count}）</option>`),`<option value="__new" ${A.targetId===`__new`||!e.length&&!A.targetId?`selected`:``}>+ 新建相册导入</option>`].join(``),n=A.total>0?Math.round(A.done/A.total*100):0;return`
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
          <input id="im-new-title" placeholder="如：北海道 NAS 精选" value="${_(A.newTitle||``)}">
        </label>
      </div>
      <div class="alb-row" style="margin-top:var(--sp-2)">
        <label style="flex:1;min-width:130px">开始日期<input type="date" id="im-from"></label>
        <label style="flex:1;min-width:130px">结束日期<input type="date" id="im-to"></label>
        <button type="button" class="pl-btn primary" id="im-search" ${A.loading||A.importing?`disabled`:``}>${A.loading?`检索中…`:`检索照片`}</button>
        <button type="button" class="pl-btn small" id="im-load-albs">载入 NAS 相册列表</button>
      </div>
      <label class="alb-tip" style="margin-top:var(--sp-2)">或指定 Immich 相册（选了相册则按相册检索，忽略上方日期）：</label>
      <select id="im-src-alb"><option value="">（不按相册筛选，用日期范围）</option>${k.map(e=>`<option value="${_(e.id)}">${_(e.name)}（${e.assetCount} 张）</option>`).join(``)}</select>
      <div class="alb-tip" id="im-msg" style="margin-top:var(--sp-2)">${_(A.msg||`提示：选择日期范围后点「检索照片」，已自动为日期边界放宽余量防时区漏片。`)}</div>
      ${A.items.length?`
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <button type="button" class="pl-btn small" id="im-sel-all">全选</button>
          <button type="button" class="pl-btn small" id="im-sel-none">清空</button>
          <span class="alb-tip">已选 ${A.selected.size} / ${A.items.length} 张</span>
          <button type="button" class="pl-btn primary" id="im-import" ${A.importing?`disabled`:``}>${A.importing?`正在导入 ${A.done}/${A.total}…`:`导入选中（${A.selected.size} 张）`}</button>
        </div>
        ${A.importing?`<div class="alb-progress"><i style="width:${n}%"></i></div>`:``}
        <div class="alb-pick-grid">
          ${A.items.map(e=>`
            <button type="button" class="alb-pick-item ${A.selected.has(e.id)?`sel`:``}" data-im-pick="${_(e.id)}">
              <img src="/api/v1/immich/asset-thumb/${encodeURIComponent(e.id)}" loading="lazy" alt="${_(e.originalFileName)}">
              <div class="alb-pick-cap">${A.selected.has(e.id)?`已选`:`点击选`} · ${_(M(e.takenAtMs).slice(0,10))}</div>
            </button>`).join(``)}
        </div>`:``}
    </div>`}async function B(){try{let e=await(await r()).listTrips(),t=e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate&&(e.status===`active`||e.status===`planned`))||e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate);t&&setTimeout(()=>{let e=document.getElementById(`im-from`),n=document.getElementById(`im-to`);e&&!e.value&&(e.value=t.startDate),n&&!n.value&&(n.value=t.endDate)},0)}catch{}}async function V(){if(!y){location.href=`./account.html`;return}O=!0,A.targetId=A.targetId||x.find(e=>e.mine)?.id||`__new`,A.newTitle=A.newTitle||`NAS 导入 ${new Date().toISOString().slice(0,10)}`,K(),B();try{k=(await i(`/api/v1/immich/albums`,{timeoutMs:15e3})).albums||[],K()}catch(e){A.msg=e.message,K()}}async function H(){let e=document.getElementById(`im-from`)?.value||``,t=document.getElementById(`im-to`)?.value||``,n=document.getElementById(`im-src-alb`)?.value||``;A.targetId=document.getElementById(`im-target`)?.value||`__new`,A.newTitle=document.getElementById(`im-new-title`)?.value||A.newTitle,A.loading=!0,A.msg=`正在从 NAS Immich 检索…`,K();try{let r=n?{albumId:n}:{...e?{takenAfter:e}:{},...t?{takenBefore:t}:{}};A.items=(await i(`/api/v1/immich/search`,{method:`POST`,body:r,timeoutMs:4e4})).items||[],A.selected=new Set(A.items.map(e=>e.id)),A.msg=A.items.length?`检索到 ${A.items.length} 张照片，请勾选要导入的照片（默认全选，导入过程已缓存到服务器本地）。`:`该条件下没有检索到照片，可换日期范围或指定 NAS 相册再试。`}catch(e){A.items=[],A.msg=`检索失败：`+e.message+(y.role===`admin`?`（可到「我的 → 系统与备份」检查照片库连接配置）`:``)}finally{A.loading=!1,K(),A.items.length&&B()}}async function U(){let e=[...A.selected];if(!e.length)return j(`请先勾选照片`);A.importing=!0,A.total=e.length,A.done=0,A.msg=`准备导入…`;let t=A.targetId||document.getElementById(`im-target`)?.value||`__new`;A.newTitle=document.getElementById(`im-new-title`)?.value||A.newTitle;try{(t===`__new`||!t)&&(t=(await v.createAlbum({title:A.newTitle||`NAS 导入相册`,visibility:`private`})).album.id,A.targetId=t)}catch(e){A.importing=!1,A.msg=`创建目标相册失败：`+e.message,K();return}K();let n=0,r=0,a=0;for(let o=0;o<e.length;o+=20){let s=e.slice(o,o+20);try{let e=await i(`/api/v1/immich/import`,{method:`POST`,body:{localAlbumId:t,assetIds:s},timeoutMs:12e4});n+=e.imported||0,r+=e.skipped||0,a+=e.failed||0}catch(e){a+=s.length,A.msg=`部分批次导入异常：`+e.message}A.done=Math.min(e.length,o+s.length),A.msg=`正在导入：已完成 ${A.done}/${e.length}（成功 ${n}，跳过重复 ${r}，失败 ${a}）`,K()}A.importing=!1,A.msg=`导入完成：新增 ${n} 张，跳过重复 ${r} 张，失败 ${a} 张。已缓存到服务器本地，现在就可以查看。`,O=!1,await F().catch(()=>{}),await I(t),j(`Immich 导入完成：新增 ${n} 张`)}function W(){let e=C.album,t=C.photos||[];return`
    <div class="alb-bar">
      <div class="alb-actions">
        <button type="button" class="pl-btn small" id="alb-back">← 返回相册列表</button>
        <h2 style="margin:0;font-size:18px">${_(e.title)}</h2>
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
          ${T?`上传中…`:`选择照片上传`}
          <input type="file" id="up-input" accept="image/jpeg,image/png,image/webp,image/*" multiple style="display:none" ${T?`disabled`:``}>
        </label>
      </div>
      <div class="alb-tip" style="margin-top:var(--sp-2)">自动压缩为长边 2048px JPEG 并生成缩略图，上传前先从原图读取 EXIF 拍摄时间与定位。${/Android/i.test(navigator.userAgent)?`安卓浏览器可能抹去照片定位信息，上传后可在照片详情手动钉点。`:``} 当前相册为「${e.visibility===`public`?`公开`:`私人`}」，${e.visibility===`public`?`公开相册内照片对任何人可见，但精确 GPS 默认不公开。`:`私人相册只有你自己能看。`}</div>
      ${T?`<div class="alb-tip" style="margin-top:var(--sp-2)">正在处理：${E.done}/${E.total} ${_(E.current)}</div>
        <div class="alb-progress"><i style="width:${E.total?Math.round(E.done/E.total*100):0}%"></i></div>`:``}
      ${D.length?`<div class="alb-tip" style="margin-top:var(--sp-2)">有 ${D.length} 张未上传成功：${D.map(e=>`${_(e.name)}（${_(e.msg)}）`).join(`；`)}</div>`:``}
    </div>`:``}

    ${t.length?`<div class="alb-grid">${t.map((t,n)=>`
      <button type="button" class="alb-photo" data-photo-idx="${n}">
        <img src="${_(t.thumbUrl)}" loading="lazy" alt="${_(t.note||e.title)}">
        <div class="alb-photo-cap">${t.visibility===`private`&&e.mine?`仅自己 · `:``}${_(t.note||M(t.takenAtMs).slice(0,10)||`照片`)}</div>
      </button>`).join(``)}</div>`:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">这个相册还没有照片。</div>`}

    ${w>=0&&t[w]?G(t[w],t.length):``}
  `}function G(e,t){let n=C.album.mine;return`
    <div class="alb-viewer" id="alb-viewer">
      <img class="alb-viewer-img" src="${_(e.fullUrl)}" alt="${_(e.note||`照片大图`)}" id="alb-big-img">
      <div class="alb-viewer-panel">
        <div class="alb-bar" style="margin-bottom:var(--sp-2)">
          <div class="alb-actions">
            <button type="button" class="pl-btn small" id="v-prev" ${w<=0?`disabled`:``}>← 上一张</button>
            <span class="alb-meta">${w+1} / ${t}</span>
            <button type="button" class="pl-btn small" id="v-next" ${w>=t-1?`disabled`:``}>下一张 →</button>
          </div>
          <button type="button" class="pl-btn small" id="v-close">关闭</button>
        </div>
        <div class="alb-tip">${M(e.takenAtMs)?`拍摄于 `+M(e.takenAtMs):``}</div>

        ${n?`
        <label class="alb-tip" style="display:block;margin-top:var(--sp-2)">一句话说明<input id="m-note" value="${_(e.note||``)}" maxlength="200" style="width:100%;margin-top:4px"></label>
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <button type="button" class="pl-btn small" id="m-save-note">保存说明</button>
          <button type="button" class="pl-btn small" id="m-vis">${e.visibility===`public`?`设为仅自己可见`:`设为公开（随相册公开）`}</button>
          <a class="pl-btn small" href="${_(e.fullUrl)}" target="_blank" rel="noopener" style="text-decoration:none">打开原图页</a>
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
            <datalist id="m-pt-dl">${b.filter(e=>!e.pending).map(e=>`<option value="${_(e.name)}">${_(e.city)}</option>`).join(``)}</datalist>
            <button type="button" class="pl-btn small" id="m-fill-pt">填入点位坐标</button>
            <button type="button" class="pl-btn small" id="m-geo">用我的当前位置</button>
          </div>
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <label style="margin:0;display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="m-show-gps" ${e.showGpsPublic?`checked`:``} style="width:auto"> 允许公开页面看到精确坐标（默认关）</label>
            <button type="button" class="pl-btn primary small" id="m-save-loc">保存位置与开关</button>
            <button type="button" class="pl-btn small" id="m-clear-loc">清除坐标</button>
          </div>
        </div>`:e.note?`<div style="margin-top:var(--sp-2)">${_(e.note)}</div>`:``}
      </div>
    </div>`}function K(){g.innerHTML=C&&S?W():R(),q()}function q(){let e=e=>g.querySelector(`#`+e),t=e(`alb-reload`);t&&(t.onclick=async()=>{await F().catch(()=>{}),K()});let n=e(`alb-open-im`);n&&(n.onclick=V);let r=e(`new-alb-btn`);if(r&&(r.onclick=async()=>{let t=e(`new-alb-title`).value.trim(),n=e(`new-alb-vis`).value;if(!t)return j(`请填写相册标题`);try{let e=await v.createAlbum({title:t,visibility:n});await F(),await I(e.album.id),j(`相册已创建`)}catch(e){j(`创建失败：`+e.message)}}),g.querySelectorAll(`[data-open-alb]`).forEach(e=>{e.onclick=async()=>{try{await I(e.dataset.openAlb)}catch(e){j(`打开相册失败：`+e.message)}}}),e(`im-close`)&&(e(`im-close`).onclick=()=>{O=!1,K()},e(`im-search`).onclick=H,e(`im-load-albs`).onclick=async()=>{try{k=(await i(`/api/v1/immich/albums`,{timeoutMs:2e4})).albums||[],A.msg=`已载入 ${k.length} 个 NAS 相册。`}catch(e){A.msg=`载入 NAS 相册失败：`+e.message}K()},e(`im-target`).onchange=e=>{A.targetId=e.target.value},e(`im-sel-all`).onclick=()=>{A.selected=new Set(A.items.map(e=>e.id)),K()},e(`im-sel-none`).onclick=()=>{A.selected=new Set,K()},e(`im-import`).onclick=U,g.querySelectorAll(`[data-im-pick]`).forEach(e=>{e.onclick=()=>{let t=e.dataset.imPick;A.selected.has(t)?A.selected.delete(t):A.selected.add(t),K()}})),e(`alb-back`)){e(`alb-back`).onclick=async()=>{C=null,S=``,w=-1,await F().catch(()=>{}),K()},e(`alb-ren`).onclick=async()=>{let e=prompt(`新的相册标题：`,C.album.title);if(e&&e.trim())try{await v.updateAlbum(S,{title:e.trim()}),await I(S,{keepViewer:!0}),j(`已重命名`)}catch(e){j(e.message)}},e(`alb-vis`).onclick=async()=>{let e=C.album.visibility===`public`?`private`:`public`;try{await v.updateAlbum(S,{visibility:e}),await I(S,{keepViewer:!0}),await F(),j(e===`public`?`相册已公开`:`相册已转为私人`)}catch(e){j(e.message)}},e(`alb-del`).onclick=async()=>{if(confirm(`删除相册「${C.album.title}」及其内全部照片记录？磁盘上不再被引用的文件也会删除，不可恢复。`))try{await v.deleteAlbum(S),C=null,S=``,w=-1,await F(),K(),j(`相册已删除`)}catch(e){j(`删除失败：`+e.message)}};let t=e(`up-input`);t&&(t.onchange=()=>{t.files&&t.files.length&&J([...t.files])})}g.querySelectorAll(`[data-photo-idx]`).forEach(e=>{e.onclick=async()=>{let t=Number(e.dataset.photoIdx),n=C.photos||[];if(n[t]&&(N(n[t].fullUrl)||N(n[t].thumbUrl))){try{await I(S,{keepViewer:!1})}catch{}w=Math.min(t,Math.max(0,(C.photos||[]).length-1)),K();return}w=t,K()}}),e(`v-close`)&&(e(`v-close`).onclick=()=>{w=-1,K()},e(`v-prev`).onclick=()=>{w>0&&(w--,K())},e(`v-next`).onclick=()=>{w<C.photos.length-1&&(w++,K())},e(`m-save-note`).onclick=async()=>{let t=C.photos[w];try{await v.updateMedia(t.id,{note:e(`m-note`).value.trim()}),await I(S,{keepViewer:!0}),j(`说明已保存`)}catch(e){j(e.message)}},e(`m-vis`).onclick=async()=>{let e=C.photos[w],t=e.visibility===`public`?`private`:`public`;try{await v.updateMedia(e.id,{visibility:t}),await I(S,{keepViewer:!0}),j(`照片可见性已更新`)}catch(e){j(e.message)}},e(`m-del`).onclick=async()=>{let e=C.photos[w];if(confirm(`删除这张照片？不可恢复。`))try{await v.deleteMedia(e.id),await I(S,{keepViewer:!1}),w>=C.photos.length&&(w=C.photos.length-1),K(),j(`照片已删除`)}catch(e){j(e.message)}},e(`m-fill-pt`).onclick=()=>{let t=e(`m-pt-search`).value.trim(),n=b.find(e=>e.name===t);if(!n)return j(`未找到同名点位，请从下拉提示里选择`);e(`m-lat`).value=String(n.lat),e(`m-lon`).value=String(n.lon),j(`已填入点位坐标，点「保存位置与开关」生效`)},e(`m-geo`).onclick=()=>{if(!navigator.geolocation)return j(`当前浏览器不支持定位`);navigator.geolocation.getCurrentPosition(t=>{e(`m-lat`).value=t.coords.latitude.toFixed(6),e(`m-lon`).value=t.coords.longitude.toFixed(6),j(`已填入当前位置，点「保存位置与开关」生效`)},()=>j(`定位失败或权限被拒绝`),{enableHighAccuracy:!0,timeout:1e4})},e(`m-clear-loc`).onclick=async()=>{let e=C.photos[w];try{await v.updateMedia(e.id,{lat:null,lon:null,showGpsPublic:!1}),await I(S,{keepViewer:!0}),j(`坐标已清除`)}catch(e){j(e.message)}},e(`m-save-loc`).onclick=async()=>{let t=C.photos[w],n=e(`m-lat`).value.trim(),r=e(`m-lon`).value.trim(),i=n===``?null:Number(n),a=r===``?null:Number(r);if(i===null!=(a===null))return j(`纬度与经度请一起填写（或一起留空）`);if(i!==null&&(!Number.isFinite(i)||!Number.isFinite(a)||Math.abs(i)>90||Math.abs(a)>180))return j(`经纬度不合法`);try{await v.updateMedia(t.id,{lat:i,lon:a,showGpsPublic:e(`m-show-gps`).checked}),await I(S,{keepViewer:!0}),j(`位置与公开开关已保存`)}catch(e){j(e.message)}})}async function J(e){if(T||!C||!C.album.mine)return;if(!(typeof navigator>`u`||navigator.onLine!==!1))return j(`离线状态不能上传照片原图，请联网后再试`);T=!0,D=[],E={done:0,total:e.length,current:``},K();for(let t of e){E.current=t.name,K();try{let e=await h(t),n=new FormData,r=globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():``;r&&n.append(`clientId`,r),n.append(`thumb`,e.thumbBlob,`thumb.jpg`),n.append(`full`,e.fullBlob,`full.jpg`),n.append(`width`,String(e.width)),n.append(`height`,String(e.height)),n.append(`note`,t.name.replace(/\.[^.]+$/,``).slice(0,100)),e.lat!==null&&e.lon!==null&&(n.append(`lat`,String(e.lat)),n.append(`lon`,String(e.lon))),e.takenAtMs&&n.append(`takenAtMs`,String(e.takenAtMs)),n.append(`showGpsPublic`,`0`),await v.uploadPhoto(S,n)}catch(e){D.push({name:t.name,msg:e.message})}E.done++}T=!1;try{await I(S,{keepViewer:!1})}catch{K()}let t=e.length-D.length;j(D.length?`上传完成：成功 ${t} 张，失败 ${D.length} 张`:`全部 ${t} 张照片上传成功！`)}globalThis.addEventListener?.(`keydown`,e=>{w<0||!C||[`INPUT`,`TEXTAREA`,`SELECT`].includes(document.activeElement?.tagName)||(e.key===`Escape`?(w=-1,K()):e.key===`ArrowLeft`&&w>0?(w--,K()):e.key===`ArrowRight`&&w<C.photos.length-1&&(w++,K()))}),(async()=>{o();try{await Promise.all([P(),fetch(`./data/points.json`).then(e=>e.ok?e.json():[]).then(e=>{b=Array.isArray(e)?e:[]}).catch(()=>{})]),await F(),K()}catch(e){g.innerHTML=`<div class="card" style="padding:var(--sp-4)">相册加载失败：${_(e.message)}</div>`}})(),t(),n();