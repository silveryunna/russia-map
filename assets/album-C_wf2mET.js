import{o as e,t}from"./sw-register-Cyls1kUC.js";import{t as n}from"./icp-footer-Crs5Jn1v.js";import{n as r,t as i}from"./place-directory-C8sMF2CP.js";import{a,i as o,t as s}from"./app-nav-DC2On7z1.js";import{n as c,t as l}from"./http-JnVyAjNu.js";/* empty css             */function u({fetchImpl:t,token:n}={}){let r={...t?{fetchImpl:t}:{},...n===void 0?{}:{token:n}},i=encodeURIComponent;return{listAlbums(e){return c(`/api/v1/albums${e?`?scope=${i(e)}`:``}`,{timeoutMs:15e3,...r})},getAlbum(e){return c(`/api/v1/albums/${i(e)}`,{timeoutMs:15e3,...r})},createAlbum(e){return c(`/api/v1/albums`,{method:`POST`,body:e,timeoutMs:15e3,...r})},updateAlbum(e,t){return c(`/api/v1/albums/${i(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteAlbum(e){return c(`/api/v1/albums/${i(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},updateMedia(e,t){return c(`/api/v1/media/${i(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteMedia(e){return c(`/api/v1/media/${i(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},async uploadPhoto(r,a,{timeoutMs:o=9e4}={}){let s=t||globalThis.fetch,c=n===void 0?e():n,u=typeof AbortController==`function`?new AbortController:null,d=u?setTimeout(()=>u.abort(),o):null;try{let e=await s(`${l()}/api/v1/albums/${i(r)}/photos`,{method:`POST`,headers:c?{Authorization:`Bearer ${c}`}:{},body:a,...u?{signal:u.signal}:{}}),t=await e.json().catch(()=>({}));if(!e.ok||t.error)throw Object.assign(Error(t.error||`上传失败（HTTP ${e.status}）`),{status:e.status||0});return t}catch(e){throw e&&typeof e.status==`number`&&e.status!==0?e:Object.assign(Error(e&&e.name===`AbortError`?`上传超时，请检查网络后重试`:`网络连接失败，照片未上传`),{status:0})}finally{d&&clearTimeout(d)}}}}function d(e,t,n){let r=``;for(let i=0;i<n;i++){let n=e.getUint8(t+i);if(!n)break;r+=String.fromCharCode(n)}return r.trim()}function f(e,t,n){if(t+8>n)return{};let r=e.getUint16(t,!0),i=r===18761;if(!i&&r!==19789)return{};let a=i,o=t=>e.getUint16(t,a),s=t=>e.getUint32(t,a),c=s(t+4),l=e=>{let r=t+e;return r>=t&&r+4<=n?r:-1},u=e=>{let t=l(e);if(t<0)return new Map;let r=o(t),i=new Map;for(let e=0;e<r;e++){let r=t+2+e*12;if(r+12>n)break;let a=o(r),c=o(r+2),u=s(r+4),d=s(r+8),f=r+8,p=c===2||c===7||c===1||c===6?1:c===3||c===8?2:c===5||c===10?8:4,m=p*u;m>4&&(f=l(d)),!(f<0||f+m>n)&&i.set(a,{type:c,count:u,dataPos:f,readU32:e=>s(f+e*p)})}return i},f={},p=u(c),m=``,h=p.get(34665);if(h){let t=u(h.readU32(0)).get(36867);t&&t.type===2&&(m=d(e,t.dataPos,Math.min(t.count,32)))}if(!m&&p.get(306)){let t=p.get(306);m=d(e,t.dataPos,Math.min(t.count,32))}/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/.test(m)&&(f.dateTimeOriginal=m.slice(0,19));let g=p.get(34853);if(g){let r=l(g.readU32(0));if(r>=0&&r+2<=n){let i=o(r),c={};for(let e=0;e<i;e++){let i=r+2+e*12;if(i+12>n)break;let a=o(i),l=o(i+2),u=s(i+4),d=l===5||l===10?8:l===2?1:4,f=i+8;d*u>4&&(f=t+s(i+8)),c[a]={type:l,count:u,dp:f}}let l=t=>t&&t.dp<n?d(e,t.dp,Math.min(t.count,4)).toUpperCase():``,u=t=>{if(!t||t.type!==5||t.count<3||t.dp<0||t.dp+24>n)return null;let r=[];for(let n=0;n<3;n++){let i=e.getUint32(t.dp+n*8,a),o=e.getUint32(t.dp+n*8+4,a);r.push(o===0?0:i/o)}return r[0]+r[1]/60+r[2]/3600},p=l(c[1]),m=l(c[3]),h=u(c[2]),g=u(c[4]);h!==null&&g!==null&&(p===`S`&&(h=-Math.abs(h)),m===`W`&&(g=-Math.abs(g)),Math.abs(h)<=90&&Math.abs(g)<=180&&(h!==0||g!==0)&&(f.lat=Math.round(h*1e6)/1e6,f.lon=Math.round(g*1e6)/1e6))}}return f}function p(e){let t=e instanceof Uint8Array?e:new Uint8Array(e);if(!t||t.length<32||t[0]!==255||t[1]!==216)return{lat:null,lon:null,takenAtMs:null};let n=new DataView(t.buffer,t.byteOffset,t.byteLength),r=2;for(;r+4<=t.length&&t[r]===255;){let e=r;for(;e<t.length&&t[e]===255;)e++;if(e>=t.length)break;let i=t[e];if(r=e+1,i===217||i===218||r+2>t.length)break;let a=n.getUint16(r,!1);if(a<2||r+a>t.length)break;let o=r+2,s=r+a;if(i===225&&s-o>=8&&String.fromCharCode(t[o],t[o+1],t[o+2],t[o+3])===`Exif`&&t[o+4]===0&&t[o+5]===0)try{let e=f(n,o+6,s),t=e.dateTimeOriginal?m(e.dateTimeOriginal):null;return{lat:e.lat??null,lon:e.lon??null,takenAtMs:t}}catch{return{lat:null,lon:null,takenAtMs:null}}r=s}return{lat:null,lon:null,takenAtMs:null}}function m(e){let t=e.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);if(!t)return null;let n=new Date(Number(t[1]),Number(t[2])-1,Number(t[3]),Number(t[4]),Number(t[5]),Number(t[6]));return Number.isFinite(n.getTime())?n.getTime():null}function h(e){return typeof createImageBitmap==`function`?createImageBitmap(e).then(e=>({source:e,width:e.width,height:e.height,close:()=>{try{e.close()}catch{}}})).catch(()=>g(e)):g(e)}function g(e){return new Promise((t,n)=>{let r=URL.createObjectURL(e),i=new Image;i.onload=()=>{t({source:i,width:i.naturalWidth||i.width,height:i.naturalHeight||i.height,close:()=>URL.revokeObjectURL(r)})},i.onerror=()=>{URL.revokeObjectURL(r),n(Error(`图片解码失败（若是 HEIC 格式请先在手机相册转为 JPG/JPEG 再上传）`))},i.src=r})}function _(e,t,n,r,i,a){let o=Math.min(1,r/Math.max(t,n)),s=Math.max(1,Math.round(t*o)),c=Math.max(1,Math.round(n*o)),l=document.createElement(`canvas`);l.width=s,l.height=c;let u=l.getContext(`2d`);return u.fillStyle=`white`,u.fillRect(0,0,s,c),u.drawImage(e,0,0,s,c),new Promise((e,t)=>{l.toBlob(n=>n?e({blob:n,width:s,height:c}):t(Error(`JPEG 压缩失败`)),i,a)})}async function v(e){let t=p(await e.arrayBuffer()),n=await h(e);try{let e=await _(n.source,n.width,n.height,2048,`image/jpeg`,.82),r=await _(n.source,n.width,n.height,480,`image/jpeg`,.82);return{fullBlob:e.blob,thumbBlob:r.blob,width:e.width,height:e.height,lat:t.lat,lon:t.lon,takenAtMs:t.takenAtMs}}finally{n.close()}}var y=document.getElementById(`album-app`),b=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),x=u(),S=null,C=[],w=[],T=``,E=null,D=-1,O=!1,k={done:0,total:0,current:``},A=[],j=!1,M=[],N={items:[],selected:new Set,loading:!1,importing:!1,msg:``,done:0,total:0,targetId:``,newTitle:``};function P(e){let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}var F=e=>{if(!e)return``;let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`},I=e=>{try{let t=Number(new URL(e,location.origin).searchParams.get(`exp`));return t&&t-Math.floor(Date.now()/1e3)<90}catch{return!1}};async function L(){if(!e()){S=null;return}try{S=(await c(`/api/v1/auth/me`)).user}catch{S=null}}async function R(){w=(await x.listAlbums()).albums||[]}async function z(e,{keepViewer:t=!1}={}){T=e;let n=D;t||(D=-1),E=await x.getAlbum(e),t&&(D=Math.min(n,Math.max(0,E.photos.length-1))),Z()}function B(e){let t=e.coverThumbUrl?`<img class="alb-cover" src="${b(e.coverThumbUrl)}" loading="lazy" alt="${b(e.title)}">`:`<div class="alb-cover-empty">暂无照片</div>`;return`<button type="button" class="alb-card" data-open-alb="${b(e.id)}">
    ${t}
    <div class="alb-card-body">
      <div class="alb-card-title">${b(e.title)}</div>
      <div class="alb-meta">${e.visibility===`public`?`公开`:`私人`} · ${e.count} 张${e.author?` · `+b(e.author):``}</div>
    </div>
  </button>`}function V(){let e=w.filter(e=>e.mine),t=w.filter(e=>!e.mine);return`
    <div class="alb-bar">
      <div><h2 style="margin:0">相册</h2><div class="alb-tip">${S?`当前账号：${b(S.display||S.username)}`:`游客正在浏览公开相册（登录后可上传照片）`}</div></div>
      <div class="alb-actions">
        <button type="button" class="pl-btn small" id="alb-reload">刷新</button>
        ${S?`<button type="button" class="pl-btn primary small" id="alb-open-im">从 NAS / Immich 导入</button>`:`<a class="pl-btn small" href="./account.html" style="text-decoration:none">登录后上传</a>`}
      </div>
    </div>

    ${S?`
    <div class="alb-form">
      <div class="alb-actions" style="align-items:flex-end">
        <label style="flex:2;min-width:160px;margin:0">新建相册标题<input id="new-alb-title" maxlength="80" placeholder="如：2027 五一莫斯科"></label>
        <label style="flex:1;min-width:120px;margin:0">可见性
          <select id="new-alb-vis"><option value="private">私人（仅自己）</option><option value="public">公开（任何人可看）</option></select>
        </label>
        <button type="button" class="pl-btn primary" id="new-alb-btn">创建相册</button>
      </div>
    </div>`:``}

    ${j&&S?H():``}

    ${S?`${e.length?`<h3 class="alb-sec-title">我的相册（${e.length}）</h3><div class="alb-cards">${e.map(B).join(``)}</div>`:``}${t.length?`<h3 class="alb-sec-title">公开相册（伙伴分享，共 ${t.length} 个）</h3><div class="alb-cards">${t.map(B).join(``)}</div>`:``}`:`<h3 class="alb-sec-title">公开相册</h3>${t.length?`<div class="alb-cards">${t.map(B).join(``)}</div>`:``}`}
    ${w.length?``:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">还没有相册。登录后创建相册并上传旅行照片，或从 NAS Immich 导入。</div>`}
  `}function H(){let e=w.filter(e=>e.mine),t=[...e.map(e=>`<option value="${b(e.id)}" ${N.targetId===e.id?`selected`:``}>导入到已有相册：${b(e.title)}（${e.count}）</option>`),`<option value="__new" ${N.targetId===`__new`||!e.length&&!N.targetId?`selected`:``}>+ 新建相册导入</option>`].join(``),n=N.total>0?Math.round(N.done/N.total*100):0;return`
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
          <input id="im-new-title" placeholder="如：北海道 NAS 精选" value="${b(N.newTitle||``)}">
        </label>
      </div>
      <div class="alb-row" style="margin-top:var(--sp-2)">
        <label style="flex:1;min-width:130px">开始日期<input type="date" id="im-from"></label>
        <label style="flex:1;min-width:130px">结束日期<input type="date" id="im-to"></label>
        <button type="button" class="pl-btn primary" id="im-search" ${N.loading||N.importing?`disabled`:``}>${N.loading?`检索中…`:`检索照片`}</button>
        <button type="button" class="pl-btn small" id="im-load-albs">载入 NAS 相册列表</button>
      </div>
      <label class="alb-tip" style="margin-top:var(--sp-2)">或指定 Immich 相册（选了相册则按相册检索，忽略上方日期）：</label>
      <select id="im-src-alb"><option value="">（不按相册筛选，用日期范围）</option>${M.map(e=>`<option value="${b(e.id)}">${b(e.name)}（${e.assetCount} 张）</option>`).join(``)}</select>
      <div class="alb-tip" id="im-msg" style="margin-top:var(--sp-2)">${b(N.msg||`提示：选择日期范围后点「检索照片」，已自动为日期边界放宽余量防时区漏片。`)}</div>
      ${N.items.length?`
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <button type="button" class="pl-btn small" id="im-sel-all">全选</button>
          <button type="button" class="pl-btn small" id="im-sel-none">清空</button>
          <span class="alb-tip">已选 ${N.selected.size} / ${N.items.length} 张</span>
          <button type="button" class="pl-btn primary" id="im-import" ${N.importing?`disabled`:``}>${N.importing?`正在导入 ${N.done}/${N.total}…`:`导入选中（${N.selected.size} 张）`}</button>
        </div>
        ${N.importing?`<div class="alb-progress"><i style="width:${n}%"></i></div>`:``}
        <div class="alb-pick-grid">
          ${N.items.map(e=>`
            <button type="button" class="alb-pick-item ${N.selected.has(e.id)?`sel`:``}" data-im-pick="${b(e.id)}">
              <img src="/api/v1/immich/asset-thumb/${encodeURIComponent(e.id)}" loading="lazy" alt="${b(e.originalFileName)}">
              <div class="alb-pick-cap">${N.selected.has(e.id)?`已选`:`点击选`} · ${b(F(e.takenAtMs).slice(0,10))}</div>
            </button>`).join(``)}
        </div>`:``}
    </div>`}async function U(){try{let e=await(await r()).listTrips(),t=e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate&&(e.status===`active`||e.status===`planned`))||e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate);t&&setTimeout(()=>{let e=document.getElementById(`im-from`),n=document.getElementById(`im-to`);e&&!e.value&&(e.value=t.startDate),n&&!n.value&&(n.value=t.endDate)},0)}catch{}}async function W(){if(!S){location.href=`./account.html`;return}j=!0,N.targetId=N.targetId||w.find(e=>e.mine)?.id||`__new`,N.newTitle=N.newTitle||`NAS 导入 ${new Date().toISOString().slice(0,10)}`,Z(),U();try{M=(await c(`/api/v1/immich/albums`,{timeoutMs:15e3})).albums||[],Z()}catch(e){N.msg=e.message,Z()}}async function G(){let e=document.getElementById(`im-from`)?.value||``,t=document.getElementById(`im-to`)?.value||``,n=document.getElementById(`im-src-alb`)?.value||``;N.targetId=document.getElementById(`im-target`)?.value||`__new`,N.newTitle=document.getElementById(`im-new-title`)?.value||N.newTitle,N.loading=!0,N.msg=`正在从 NAS Immich 检索…`,Z();try{let r=n?{albumId:n}:{...e?{takenAfter:e}:{},...t?{takenBefore:t}:{}};N.items=(await c(`/api/v1/immich/search`,{method:`POST`,body:r,timeoutMs:4e4})).items||[],N.selected=new Set(N.items.map(e=>e.id)),N.msg=N.items.length?`检索到 ${N.items.length} 张照片，请勾选要导入的照片（默认全选，导入过程已缓存到服务器本地）。`:`该条件下没有检索到照片，可换日期范围或指定 NAS 相册再试。`}catch(e){N.items=[],N.msg=`检索失败：`+e.message+(S.role===`admin`?`（可到「我的 → 系统与备份」检查照片库连接配置）`:``)}finally{N.loading=!1,Z(),N.items.length&&U()}}async function K(){let e=[...N.selected];if(!e.length)return P(`请先勾选照片`);N.importing=!0,N.total=e.length,N.done=0,N.msg=`准备导入…`;let t=N.targetId||document.getElementById(`im-target`)?.value||`__new`;N.newTitle=document.getElementById(`im-new-title`)?.value||N.newTitle;try{(t===`__new`||!t)&&(t=(await x.createAlbum({title:N.newTitle||`NAS 导入相册`,visibility:`private`})).album.id,N.targetId=t)}catch(e){N.importing=!1,N.msg=`创建目标相册失败：`+e.message,Z();return}Z();let n=0,r=0,i=0;for(let a=0;a<e.length;a+=20){let o=e.slice(a,a+20);try{let e=await c(`/api/v1/immich/import`,{method:`POST`,body:{localAlbumId:t,assetIds:o},timeoutMs:12e4});n+=e.imported||0,r+=e.skipped||0,i+=e.failed||0}catch(e){i+=o.length,N.msg=`部分批次导入异常：`+e.message}N.done=Math.min(e.length,a+o.length),N.msg=`正在导入：已完成 ${N.done}/${e.length}（成功 ${n}，跳过重复 ${r}，失败 ${i}）`,Z()}N.importing=!1,N.msg=`导入完成：新增 ${n} 张，跳过重复 ${r} 张，失败 ${i} 张。已缓存到服务器本地，现在就可以查看。`,j=!1,await R().catch(()=>{}),await z(t),P(`Immich 导入完成：新增 ${n} 张`)}function q(){let e=E.album,t=E.photos||[];return`
    <div class="alb-bar">
      <div class="alb-actions">
        <button type="button" class="pl-btn small" id="alb-back">← 返回相册列表</button>
        <h2 style="margin:0;font-size:18px">${b(e.title)}</h2>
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
          ${O?`上传中…`:`选择照片上传`}
          <input type="file" id="up-input" accept="image/jpeg,image/png,image/webp,image/*" multiple style="display:none" ${O?`disabled`:``}>
        </label>
      </div>
      <div class="alb-tip" style="margin-top:var(--sp-2)">自动压缩为长边 2048px JPEG 并生成缩略图，上传前先从原图读取 EXIF 拍摄时间与定位。${/Android/i.test(navigator.userAgent)?`安卓浏览器可能抹去照片定位信息，上传后可在照片详情手动钉点。`:``} 当前相册为「${e.visibility===`public`?`公开`:`私人`}」，${e.visibility===`public`?`公开相册内照片对任何人可见，但精确 GPS 默认不公开。`:`私人相册只有你自己能看。`}</div>
      ${O?`<div class="alb-tip" style="margin-top:var(--sp-2)">正在处理：${k.done}/${k.total} ${b(k.current)}</div>
        <div class="alb-progress"><i style="width:${k.total?Math.round(k.done/k.total*100):0}%"></i></div>`:``}
      ${A.length?`<div class="alb-tip" style="margin-top:var(--sp-2)">有 ${A.length} 张未上传成功：${A.map(e=>`${b(e.name)}（${b(e.msg)}）`).join(`；`)}</div>`:``}
    </div>`:``}

    ${t.length?`<div class="alb-grid">${t.map((t,n)=>`
      <button type="button" class="alb-photo" data-photo-idx="${n}">
        <img src="${b(t.thumbUrl)}" loading="lazy" alt="${b(t.note||e.title)}">
        <div class="alb-photo-cap">${t.visibility===`private`&&e.mine?`仅自己 · `:``}${b(t.note||F(t.takenAtMs).slice(0,10)||`照片`)}</div>
      </button>`).join(``)}</div>`:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">这个相册还没有照片。</div>`}

    ${D>=0&&t[D]?J(t[D],t.length):``}
  `}function J(e,t){let n=E.album.mine;return`
    <div class="alb-viewer" id="alb-viewer">
      <img class="alb-viewer-img" src="${b(e.fullUrl)}" alt="${b(e.note||`照片大图`)}" id="alb-big-img">
      <div class="alb-viewer-panel">
        <div class="alb-bar" style="margin-bottom:var(--sp-2)">
          <div class="alb-actions">
            <button type="button" class="pl-btn small" id="v-prev" ${D<=0?`disabled`:``}>← 上一张</button>
            <span class="alb-meta">${D+1} / ${t}</span>
            <button type="button" class="pl-btn small" id="v-next" ${D>=t-1?`disabled`:``}>下一张 →</button>
          </div>
          <button type="button" class="pl-btn small" id="v-close">关闭</button>
        </div>
        <div class="alb-tip">${F(e.takenAtMs)?`拍摄于 `+F(e.takenAtMs):``}</div>

        ${n?`
        <label class="alb-tip" style="display:block;margin-top:var(--sp-2)">一句话说明<input id="m-note" value="${b(e.note||``)}" maxlength="200" style="width:100%;margin-top:4px"></label>
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <button type="button" class="pl-btn small" id="m-save-note">保存说明</button>
          <button type="button" class="pl-btn small" id="m-vis">${e.visibility===`public`?`设为仅自己可见`:`设为公开（随相册公开）`}</button>
          <a class="pl-btn small" href="${b(e.fullUrl)}" target="_blank" rel="noopener" style="text-decoration:none">打开原图页</a>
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
            <datalist id="m-pt-dl">${C.filter(e=>!e.pending).map(e=>`<option value="${b(e.name)}">${b(e.city)}</option>`).join(``)}</datalist>
            <button type="button" class="pl-btn small" id="m-fill-pt">填入点位坐标</button>
            <button type="button" class="pl-btn small" id="m-geo">用我的当前位置</button>
          </div>
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <label style="margin:0;display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="m-show-gps" ${e.showGpsPublic?`checked`:``} style="width:auto"> 允许公开页面看到精确坐标（默认关）</label>
            <button type="button" class="pl-btn primary small" id="m-save-loc">保存位置与开关</button>
            <button type="button" class="pl-btn small" id="m-clear-loc">清除坐标</button>
          </div>
        </div>`:e.note?`<div style="margin-top:var(--sp-2)">${b(e.note)}</div>`:``}
      </div>
    </div>`}var Y=null;function X(){let e=o();if(Y){try{Y.untrack()}catch{}Y=null}if(D>=0&&E&&E.photos&&E.photos[D]){let t=document.getElementById(`alb-viewer`);if(!t)return;a(),Y=e.open({id:`album-viewer`,modal:!1,inPlace:!0,el:t,onClose:()=>{Y=null,D>=0&&(D=-1,Z())}})}}function Z(){y.innerHTML=E&&T?q():V(),Q(),X()}function Q(){let e=e=>y.querySelector(`#`+e),t=e(`alb-reload`);t&&(t.onclick=async()=>{await R().catch(()=>{}),Z()});let n=e(`alb-open-im`);n&&(n.onclick=W);let r=e(`new-alb-btn`);if(r&&(r.onclick=async()=>{let t=e(`new-alb-title`).value.trim(),n=e(`new-alb-vis`).value;if(!t)return P(`请填写相册标题`);try{let e=await x.createAlbum({title:t,visibility:n});await R(),await z(e.album.id),P(`相册已创建`)}catch(e){P(`创建失败：`+e.message)}}),y.querySelectorAll(`[data-open-alb]`).forEach(e=>{e.onclick=async()=>{try{await z(e.dataset.openAlb)}catch(e){P(`打开相册失败：`+e.message)}}}),e(`im-close`)&&(e(`im-close`).onclick=()=>{j=!1,Z()},e(`im-search`).onclick=G,e(`im-load-albs`).onclick=async()=>{try{M=(await c(`/api/v1/immich/albums`,{timeoutMs:2e4})).albums||[],N.msg=`已载入 ${M.length} 个 NAS 相册。`}catch(e){N.msg=`载入 NAS 相册失败：`+e.message}Z()},e(`im-target`).onchange=e=>{N.targetId=e.target.value},e(`im-sel-all`).onclick=()=>{N.selected=new Set(N.items.map(e=>e.id)),Z()},e(`im-sel-none`).onclick=()=>{N.selected=new Set,Z()},e(`im-import`).onclick=K,y.querySelectorAll(`[data-im-pick]`).forEach(e=>{e.onclick=()=>{let t=e.dataset.imPick;N.selected.has(t)?N.selected.delete(t):N.selected.add(t),Z()}})),e(`alb-back`)){e(`alb-back`).onclick=async()=>{E=null,T=``,D=-1,await R().catch(()=>{}),Z()},e(`alb-ren`).onclick=async()=>{let e=prompt(`新的相册标题：`,E.album.title);if(e&&e.trim())try{await x.updateAlbum(T,{title:e.trim()}),await z(T,{keepViewer:!0}),P(`已重命名`)}catch(e){P(e.message)}},e(`alb-vis`).onclick=async()=>{let e=E.album.visibility===`public`?`private`:`public`;try{await x.updateAlbum(T,{visibility:e}),await z(T,{keepViewer:!0}),await R(),P(e===`public`?`相册已公开`:`相册已转为私人`)}catch(e){P(e.message)}},e(`alb-del`).onclick=async()=>{if(confirm(`删除相册「${E.album.title}」及其内全部照片记录？磁盘上不再被引用的文件也会删除，不可恢复。`))try{await x.deleteAlbum(T),E=null,T=``,D=-1,await R(),Z(),P(`相册已删除`)}catch(e){P(`删除失败：`+e.message)}};let t=e(`up-input`);t&&(t.onchange=()=>{t.files&&t.files.length&&$([...t.files])})}y.querySelectorAll(`[data-photo-idx]`).forEach(e=>{e.onclick=async()=>{let t=Number(e.dataset.photoIdx),n=E.photos||[];if(n[t]&&(I(n[t].fullUrl)||I(n[t].thumbUrl))){try{await z(T,{keepViewer:!1})}catch{}D=Math.min(t,Math.max(0,(E.photos||[]).length-1)),Z();return}D=t,Z()}}),e(`v-close`)&&(e(`v-close`).onclick=()=>{D=-1,Z()},e(`v-prev`).onclick=()=>{D>0&&(D--,Z())},e(`v-next`).onclick=()=>{D<E.photos.length-1&&(D++,Z())},e(`m-save-note`).onclick=async()=>{let t=E.photos[D];try{await x.updateMedia(t.id,{note:e(`m-note`).value.trim()}),await z(T,{keepViewer:!0}),P(`说明已保存`)}catch(e){P(e.message)}},e(`m-vis`).onclick=async()=>{let e=E.photos[D],t=e.visibility===`public`?`private`:`public`;try{await x.updateMedia(e.id,{visibility:t}),await z(T,{keepViewer:!0}),P(`照片可见性已更新`)}catch(e){P(e.message)}},e(`m-del`).onclick=async()=>{let e=E.photos[D];if(confirm(`删除这张照片？不可恢复。`))try{await x.deleteMedia(e.id),await z(T,{keepViewer:!1}),D>=E.photos.length&&(D=E.photos.length-1),Z(),P(`照片已删除`)}catch(e){P(e.message)}},e(`m-fill-pt`).onclick=()=>{let t=e(`m-pt-search`).value.trim(),n=C.find(e=>e.name===t);if(!n)return P(`未找到同名点位，请从下拉提示里选择`);e(`m-lat`).value=String(n.lat),e(`m-lon`).value=String(n.lon),P(`已填入点位坐标，点「保存位置与开关」生效`)},e(`m-geo`).onclick=()=>{if(!navigator.geolocation)return P(`当前浏览器不支持定位`);navigator.geolocation.getCurrentPosition(t=>{e(`m-lat`).value=t.coords.latitude.toFixed(6),e(`m-lon`).value=t.coords.longitude.toFixed(6),P(`已填入当前位置，点「保存位置与开关」生效`)},()=>P(`定位失败或权限被拒绝`),{enableHighAccuracy:!0,timeout:1e4})},e(`m-clear-loc`).onclick=async()=>{let e=E.photos[D];try{await x.updateMedia(e.id,{lat:null,lon:null,showGpsPublic:!1}),await z(T,{keepViewer:!0}),P(`坐标已清除`)}catch(e){P(e.message)}},e(`m-save-loc`).onclick=async()=>{let t=E.photos[D],n=e(`m-lat`).value.trim(),r=e(`m-lon`).value.trim(),i=n===``?null:Number(n),a=r===``?null:Number(r);if(i===null!=(a===null))return P(`纬度与经度请一起填写（或一起留空）`);if(i!==null&&(!Number.isFinite(i)||!Number.isFinite(a)||Math.abs(i)>90||Math.abs(a)>180))return P(`经纬度不合法`);try{await x.updateMedia(t.id,{lat:i,lon:a,showGpsPublic:e(`m-show-gps`).checked}),await z(T,{keepViewer:!0}),P(`位置与公开开关已保存`)}catch(e){P(e.message)}})}async function $(e){if(O||!E||!E.album.mine)return;if(!(typeof navigator>`u`||navigator.onLine!==!1))return P(`离线状态不能上传照片原图，请联网后再试`);O=!0,A=[],k={done:0,total:e.length,current:``},Z();for(let t of e){k.current=t.name,Z();try{let e=await v(t),n=new FormData,r=globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():``;r&&n.append(`clientId`,r),n.append(`thumb`,e.thumbBlob,`thumb.jpg`),n.append(`full`,e.fullBlob,`full.jpg`),n.append(`width`,String(e.width)),n.append(`height`,String(e.height)),n.append(`note`,t.name.replace(/\.[^.]+$/,``).slice(0,100)),e.lat!==null&&e.lon!==null&&(n.append(`lat`,String(e.lat)),n.append(`lon`,String(e.lon))),e.takenAtMs&&n.append(`takenAtMs`,String(e.takenAtMs)),n.append(`showGpsPublic`,`0`),await x.uploadPhoto(T,n)}catch(e){A.push({name:t.name,msg:e.message})}k.done++}O=!1;try{await z(T,{keepViewer:!1})}catch{Z()}let t=e.length-A.length;P(A.length?`上传完成：成功 ${t} 张，失败 ${A.length} 张`:`全部 ${t} 张照片上传成功！`)}globalThis.addEventListener?.(`keydown`,e=>{D<0||!E||[`INPUT`,`TEXTAREA`,`SELECT`].includes(document.activeElement?.tagName)||(e.key===`ArrowLeft`&&D>0?(D--,Z()):e.key===`ArrowRight`&&D<E.photos.length-1&&(D++,Z()))}),(async()=>{s();try{await Promise.all([L(),i().getAll().then(e=>{C=Array.isArray(e)?e:[]}).catch(()=>{})]),await R(),Z()}catch(e){y.innerHTML=`<div class="card" style="padding:var(--sp-4)">相册加载失败：${b(e.message)}</div>`}})(),t(),n();