import{o as e,t}from"./sw-register-Cyls1kUC.js";import{n,t as r}from"./place-directory-C8sMF2CP.js";import{t as i}from"./icp-footer-Crs5Jn1v.js";import{n as a,t as o}from"./http-JnVyAjNu.js";import{a as s,i as c,t as l}from"./app-nav-DC2On7z1.js";/* empty css             */function u({fetchImpl:t,token:n}={}){let r={...t?{fetchImpl:t}:{},...n===void 0?{}:{token:n}},i=encodeURIComponent;return{listAlbums(e){return a(`/api/v1/albums${e?`?scope=${i(e)}`:``}`,{timeoutMs:15e3,...r})},getAlbum(e){return a(`/api/v1/albums/${i(e)}`,{timeoutMs:15e3,...r})},createAlbum(e){return a(`/api/v1/albums`,{method:`POST`,body:e,timeoutMs:15e3,...r})},updateAlbum(e,t){return a(`/api/v1/albums/${i(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteAlbum(e){return a(`/api/v1/albums/${i(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},updateMedia(e,t){return a(`/api/v1/media/${i(e)}`,{method:`PATCH`,body:t,timeoutMs:15e3,...r})},deleteMedia(e){return a(`/api/v1/media/${i(e)}`,{method:`DELETE`,timeoutMs:15e3,...r})},async uploadPhoto(r,a,{timeoutMs:s=9e4}={}){let c=t||globalThis.fetch,l=n===void 0?e():n,u=typeof AbortController==`function`?new AbortController:null,d=u?setTimeout(()=>u.abort(),s):null;try{let e=await c(`${o()}/api/v1/albums/${i(r)}/photos`,{method:`POST`,headers:l?{Authorization:`Bearer ${l}`}:{},body:a,...u?{signal:u.signal}:{}}),t=await e.json().catch(()=>({}));if(!e.ok||t.error)throw Object.assign(Error(t.error||`上传失败（HTTP ${e.status}）`),{status:e.status||0});return t}catch(e){throw e&&typeof e.status==`number`&&e.status!==0?e:Object.assign(Error(e&&e.name===`AbortError`?`上传超时，请检查网络后重试`:`网络连接失败，照片未上传`),{status:0})}finally{d&&clearTimeout(d)}}}}function d(e,t,n){let r=``;for(let i=0;i<n;i++){let n=e.getUint8(t+i);if(!n)break;r+=String.fromCharCode(n)}return r.trim()}function f(e,t,n){if(t+8>n)return{};let r=e.getUint16(t,!0),i=r===18761;if(!i&&r!==19789)return{};let a=i,o=t=>e.getUint16(t,a),s=t=>e.getUint32(t,a),c=s(t+4),l=e=>{let r=t+e;return r>=t&&r+4<=n?r:-1},u=e=>{let t=l(e);if(t<0)return new Map;let r=o(t),i=new Map;for(let e=0;e<r;e++){let r=t+2+e*12;if(r+12>n)break;let a=o(r),c=o(r+2),u=s(r+4),d=s(r+8),f=r+8,p=c===2||c===7||c===1||c===6?1:c===3||c===8?2:c===5||c===10?8:4,m=p*u;m>4&&(f=l(d)),!(f<0||f+m>n)&&i.set(a,{type:c,count:u,dataPos:f,readU32:e=>s(f+e*p)})}return i},f={},p=u(c),m=``,h=p.get(34665);if(h){let t=u(h.readU32(0)).get(36867);t&&t.type===2&&(m=d(e,t.dataPos,Math.min(t.count,32)))}if(!m&&p.get(306)){let t=p.get(306);m=d(e,t.dataPos,Math.min(t.count,32))}/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/.test(m)&&(f.dateTimeOriginal=m.slice(0,19));let g=p.get(34853);if(g){let r=l(g.readU32(0));if(r>=0&&r+2<=n){let i=o(r),c={};for(let e=0;e<i;e++){let i=r+2+e*12;if(i+12>n)break;let a=o(i),l=o(i+2),u=s(i+4),d=l===5||l===10?8:l===2?1:4,f=i+8;d*u>4&&(f=t+s(i+8)),c[a]={type:l,count:u,dp:f}}let l=t=>t&&t.dp<n?d(e,t.dp,Math.min(t.count,4)).toUpperCase():``,u=t=>{if(!t||t.type!==5||t.count<3||t.dp<0||t.dp+24>n)return null;let r=[];for(let n=0;n<3;n++){let i=e.getUint32(t.dp+n*8,a),o=e.getUint32(t.dp+n*8+4,a);r.push(o===0?0:i/o)}return r[0]+r[1]/60+r[2]/3600},p=l(c[1]),m=l(c[3]),h=u(c[2]),g=u(c[4]);h!==null&&g!==null&&(p===`S`&&(h=-Math.abs(h)),m===`W`&&(g=-Math.abs(g)),Math.abs(h)<=90&&Math.abs(g)<=180&&(h!==0||g!==0)&&(f.lat=Math.round(h*1e6)/1e6,f.lon=Math.round(g*1e6)/1e6))}}return f}function p(e){let t=e instanceof Uint8Array?e:new Uint8Array(e);if(!t||t.length<32||t[0]!==255||t[1]!==216)return{lat:null,lon:null,takenAtMs:null};let n=new DataView(t.buffer,t.byteOffset,t.byteLength),r=2;for(;r+4<=t.length&&t[r]===255;){let e=r;for(;e<t.length&&t[e]===255;)e++;if(e>=t.length)break;let i=t[e];if(r=e+1,i===217||i===218||r+2>t.length)break;let a=n.getUint16(r,!1);if(a<2||r+a>t.length)break;let o=r+2,s=r+a;if(i===225&&s-o>=8&&String.fromCharCode(t[o],t[o+1],t[o+2],t[o+3])===`Exif`&&t[o+4]===0&&t[o+5]===0)try{let e=f(n,o+6,s),t=e.dateTimeOriginal?m(e.dateTimeOriginal):null;return{lat:e.lat??null,lon:e.lon??null,takenAtMs:t}}catch{return{lat:null,lon:null,takenAtMs:null}}r=s}return{lat:null,lon:null,takenAtMs:null}}function m(e){let t=e.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);if(!t)return null;let n=new Date(Number(t[1]),Number(t[2])-1,Number(t[3]),Number(t[4]),Number(t[5]),Number(t[6]));return Number.isFinite(n.getTime())?n.getTime():null}function h(e){return typeof createImageBitmap==`function`?createImageBitmap(e).then(e=>({source:e,width:e.width,height:e.height,close:()=>{try{e.close()}catch{}}})).catch(()=>g(e)):g(e)}function g(e){return new Promise((t,n)=>{let r=URL.createObjectURL(e),i=new Image;i.onload=()=>{t({source:i,width:i.naturalWidth||i.width,height:i.naturalHeight||i.height,close:()=>URL.revokeObjectURL(r)})},i.onerror=()=>{URL.revokeObjectURL(r),n(Error(`图片解码失败（若是 HEIC 格式请先在手机相册转为 JPG/JPEG 再上传）`))},i.src=r})}function _(e,t,n,r,i,a){let o=Math.min(1,r/Math.max(t,n)),s=Math.max(1,Math.round(t*o)),c=Math.max(1,Math.round(n*o)),l=document.createElement(`canvas`);l.width=s,l.height=c;let u=l.getContext(`2d`);return u.fillStyle=`white`,u.fillRect(0,0,s,c),u.drawImage(e,0,0,s,c),new Promise((e,t)=>{l.toBlob(n=>n?e({blob:n,width:s,height:c}):t(Error(`JPEG 压缩失败`)),i,a)})}async function v(e){let t=p(await e.arrayBuffer()),n=await h(e);try{let e=await _(n.source,n.width,n.height,2048,`image/jpeg`,.82),r=await _(n.source,n.width,n.height,480,`image/jpeg`,.82);return{fullBlob:e.blob,thumbBlob:r.blob,width:e.width,height:e.height,lat:t.lat,lon:t.lon,takenAtMs:t.takenAtMs}}finally{n.close()}}function y(t=null,i={}){let o=!1,l=[],d=new Set,f=t||document.getElementById(`album-app`),p=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),m=u(),h=null,g=[],_=[],y=``,b=null,x=-1,S=!1,C={done:0,total:0,current:``},w=[],T=!1,E=[],D={items:[],selected:new Set,loading:!1,importing:!1,msg:``,done:0,total:0,targetId:``,newTitle:``};function O(e){let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}let k=e=>{if(!e)return``;let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`},A=e=>{try{let t=Number(new URL(e,location.origin).searchParams.get(`exp`));return t&&t-Math.floor(Date.now()/1e3)<90}catch{return!1}};async function j(){if(!e()){h=null;return}try{h=(await a(`/api/v1/auth/me`)).user}catch{h=null}}async function M(){_=(await m.listAlbums()).albums||[]}async function N(e,{keepViewer:t=!1}={}){y=e;let n=x;t||(x=-1),b=await m.getAlbum(e),t&&(x=Math.min(n,Math.max(0,b.photos.length-1))),G()}function P(e){let t=e.coverThumbUrl?`<img class="alb-cover" src="${p(e.coverThumbUrl)}" loading="lazy" alt="${p(e.title)}">`:`<div class="alb-cover-empty">暂无照片</div>`;return`<button type="button" class="alb-card" data-open-alb="${p(e.id)}">
      ${t}
      <div class="alb-card-body">
        <div class="alb-card-title">${p(e.title)}</div>
        <div class="alb-meta">${e.visibility===`public`?`公开`:`私人`} · ${e.count} 张${e.author?` · `+p(e.author):``}</div>
      </div>
    </button>`}function F(){let e=_.filter(e=>e.mine),t=_.filter(e=>!e.mine);return`
      <div class="alb-bar">
        <div><h2 style="margin:0">相册</h2><div class="alb-tip">${h?`当前账号：${p(h.display||h.username)}`:`游客正在浏览公开相册（登录后可上传照片）`}</div></div>
        <div class="alb-actions">
          <button type="button" class="pl-btn small" id="alb-reload">刷新</button>
          ${h?`<button type="button" class="pl-btn primary small" id="alb-open-im">从 NAS / Immich 导入</button>`:`<a class="pl-btn small" href="./account.html" style="text-decoration:none">登录后上传</a>`}
        </div>
      </div>

      ${h?`
      <div class="alb-form">
        <div class="alb-actions" style="align-items:flex-end">
          <label style="flex:2;min-width:160px;margin:0">新建相册标题<input id="new-alb-title" maxlength="80" placeholder="如：2027 五一莫斯科"></label>
          <label style="flex:1;min-width:120px;margin:0">可见性
            <select id="new-alb-vis"><option value="private">私人（仅自己）</option><option value="public">公开（任何人可看）</option></select>
          </label>
          <button type="button" class="pl-btn primary" id="new-alb-btn">创建相册</button>
        </div>
      </div>`:``}

      ${T&&h?I():``}

      ${h?`${e.length?`<h3 class="alb-sec-title">我的相册（${e.length}）</h3><div class="alb-cards">${e.map(P).join(``)}</div>`:``}${t.length?`<h3 class="alb-sec-title">公开相册（伙伴分享，共 ${t.length} 个）</h3><div class="alb-cards">${t.map(P).join(``)}</div>`:``}`:`<h3 class="alb-sec-title">公开相册</h3>${t.length?`<div class="alb-cards">${t.map(P).join(``)}</div>`:``}`}
      ${_.length?``:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">还没有相册。登录后创建相册并上传旅行照片，或从 NAS Immich 导入。</div>`}
    `}function I(){let e=_.filter(e=>e.mine),t=[...e.map(e=>`<option value="${p(e.id)}" ${D.targetId===e.id?`selected`:``}>导入到已有相册：${p(e.title)}（${e.count}）</option>`),`<option value="__new" ${D.targetId===`__new`||!e.length&&!D.targetId?`selected`:``}>+ 新建相册导入</option>`].join(``),n=D.total>0?Math.round(D.done/D.total*100):0;return`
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
            <input id="im-new-title" placeholder="如：北海道 NAS 精选" value="${p(D.newTitle||``)}">
          </label>
        </div>
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <label style="flex:1;min-width:130px">开始日期<input type="date" id="im-from"></label>
          <label style="flex:1;min-width:130px">结束日期<input type="date" id="im-to"></label>
          <button type="button" class="pl-btn primary" id="im-search" ${D.loading||D.importing?`disabled`:``}>${D.loading?`检索中…`:`检索照片`}</button>
          <button type="button" class="pl-btn small" id="im-load-albs">载入 NAS 相册列表</button>
        </div>
        <label class="alb-tip" style="margin-top:var(--sp-2)">或指定 Immich 相册（选了相册则按相册检索，忽略上方日期）：</label>
        <select id="im-src-alb"><option value="">（不按相册筛选，用日期范围）</option>${E.map(e=>`<option value="${p(e.id)}">${p(e.name)}（${e.assetCount} 张）</option>`).join(``)}</select>
        <div class="alb-tip" id="im-msg" style="margin-top:var(--sp-2)">${p(D.msg||`提示：选择日期范围后点「检索照片」，已自动为日期边界放宽余量防时区漏片。`)}</div>
        ${D.items.length?`
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <button type="button" class="pl-btn small" id="im-sel-all">全选</button>
            <button type="button" class="pl-btn small" id="im-sel-none">清空</button>
            <span class="alb-tip">已选 ${D.selected.size} / ${D.items.length} 张</span>
            <button type="button" class="pl-btn primary" id="im-import" ${D.importing?`disabled`:``}>${D.importing?`正在导入 ${D.done}/${D.total}…`:`导入选中（${D.selected.size} 张）`}</button>
          </div>
          ${D.importing?`<div class="alb-progress"><i style="width:${n}%"></i></div>`:``}
          <div class="alb-pick-grid">
            ${D.items.map(e=>`
              <button type="button" class="alb-pick-item ${D.selected.has(e.id)?`sel`:``}" data-im-pick="${p(e.id)}">
                <img src="/api/v1/immich/asset-thumb/${encodeURIComponent(e.id)}" loading="lazy" alt="${p(e.originalFileName)}">
                <div class="alb-pick-cap">${D.selected.has(e.id)?`已选`:`点击选`} · ${p(k(e.takenAtMs).slice(0,10))}</div>
              </button>`).join(``)}
          </div>`:``}
      </div>`}async function L(){try{let e=await(await n()).listTrips(),t=e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate&&(e.status===`active`||e.status===`planned`))||e.find(e=>e.dateMode===`fixed`&&e.startDate&&e.endDate);t&&setTimeout(()=>{let e=document.getElementById(`im-from`),n=document.getElementById(`im-to`);e&&!e.value&&(e.value=t.startDate),n&&!n.value&&(n.value=t.endDate)},0)}catch{}}async function R(){if(!h){location.href=`./account.html`;return}T=!0,D.targetId=D.targetId||_.find(e=>e.mine)?.id||`__new`,D.newTitle=D.newTitle||`NAS 导入 ${new Date().toISOString().slice(0,10)}`,G(),L();try{E=(await a(`/api/v1/immich/albums`,{timeoutMs:15e3})).albums||[],G()}catch(e){D.msg=e.message,G()}}async function z(){let e=document.getElementById(`im-from`)?.value||``,t=document.getElementById(`im-to`)?.value||``,n=document.getElementById(`im-src-alb`)?.value||``;D.targetId=document.getElementById(`im-target`)?.value||`__new`,D.newTitle=document.getElementById(`im-new-title`)?.value||D.newTitle,D.loading=!0,D.msg=`正在从 NAS Immich 检索…`,G();try{let r=n?{albumId:n}:{...e?{takenAfter:e}:{},...t?{takenBefore:t}:{}},i=await a(`/api/v1/immich/search`,{method:`POST`,body:r,timeoutMs:4e4});D.items=i.items||[],D.selected=new Set(D.items.map(e=>e.id)),D.msg=D.items.length?`检索到 ${D.items.length} 张照片，请勾选要导入的照片（默认全选，导入过程已缓存到服务器本地）。`:`该条件下没有检索到照片，可换日期范围或指定 NAS 相册再试。`}catch(e){D.items=[],D.msg=`检索失败：`+e.message+(h.role===`admin`?`（可到「我的 → 系统与备份」检查照片库连接配置）`:``)}finally{D.loading=!1,G(),D.items.length&&L()}}async function B(){let e=[...D.selected];if(!e.length)return O(`请先勾选照片`);D.importing=!0,D.total=e.length,D.done=0,D.msg=`准备导入…`;let t=D.targetId||document.getElementById(`im-target`)?.value||`__new`;D.newTitle=document.getElementById(`im-new-title`)?.value||D.newTitle;try{(t===`__new`||!t)&&(t=(await m.createAlbum({title:D.newTitle||`NAS 导入相册`,visibility:`private`})).album.id,D.targetId=t)}catch(e){D.importing=!1,D.msg=`创建目标相册失败：`+e.message,G();return}G();let n=0,r=0,i=0;for(let o=0;o<e.length;o+=20){let s=e.slice(o,o+20);try{let e=await a(`/api/v1/immich/import`,{method:`POST`,body:{localAlbumId:t,assetIds:s},timeoutMs:12e4});n+=e.imported||0,r+=e.skipped||0,i+=e.failed||0}catch(e){i+=s.length,D.msg=`部分批次导入异常：`+e.message}D.done=Math.min(e.length,o+s.length),D.msg=`正在导入：已完成 ${D.done}/${e.length}（成功 ${n}，跳过重复 ${r}，失败 ${i}）`,G()}D.importing=!1,D.msg=`导入完成：新增 ${n} 张，跳过重复 ${r} 张，失败 ${i} 张。已缓存到服务器本地，现在就可以查看。`,T=!1,await M().catch(()=>{}),await N(t),O(`Immich 导入完成：新增 ${n} 张`)}function V(){let e=b.album,t=b.photos||[];return`
      <div class="alb-bar">
        <div class="alb-actions">
          <button type="button" class="pl-btn small" id="alb-back">← 返回相册列表</button>
          <h2 style="margin:0;font-size:18px">${p(e.title)}</h2>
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
            ${S?`上传中…`:`选择照片上传`}
            <input type="file" id="up-input" accept="image/jpeg,image/png,image/webp,image/*" multiple style="display:none" ${S?`disabled`:``}>
          </label>
        </div>
        <div class="alb-tip" style="margin-top:var(--sp-2)">自动压缩为长边 2048px JPEG 并生成缩略图，上传前先从原图读取 EXIF 拍摄时间与定位。${/Android/i.test(navigator.userAgent)?`安卓浏览器可能抹去照片定位信息，上传后可在照片详情手动钉点。`:``} 当前相册为「${e.visibility===`public`?`公开`:`私人`}」，${e.visibility===`public`?`公开相册内照片对任何人可见，但精确 GPS 默认不公开。`:`私人相册只有你自己能看。`}</div>
        ${S?`<div class="alb-tip" style="margin-top:var(--sp-2)">正在处理：${C.done}/${C.total} ${p(C.current)}</div>
          <div class="alb-progress"><i style="width:${C.total?Math.round(C.done/C.total*100):0}%"></i></div>`:``}
        ${w.length?`<div class="alb-tip" style="margin-top:var(--sp-2)">有 ${w.length} 张未上传成功：${w.map(e=>`${p(e.name)}（${p(e.msg)}）`).join(`；`)}</div>`:``}
      </div>`:``}

      ${t.length?`<div class="alb-grid">${t.map((t,n)=>`
        <button type="button" class="alb-photo" data-photo-idx="${n}">
          <img src="${p(t.thumbUrl)}" loading="lazy" alt="${p(t.note||e.title)}">
          <div class="alb-photo-cap">${t.visibility===`private`&&e.mine?`仅自己 · `:``}${p(t.note||k(t.takenAtMs).slice(0,10)||`照片`)}</div>
        </button>`).join(``)}</div>`:`<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">这个相册还没有照片。</div>`}

      ${x>=0&&t[x]?H(t[x],t.length):``}
    `}function H(e,t){let n=b.album.mine;return`
      <div class="alb-viewer" id="alb-viewer">
        <img class="alb-viewer-img" src="${p(e.fullUrl)}" alt="${p(e.note||`照片大图`)}" id="alb-big-img">
        <div class="alb-viewer-panel">
          <div class="alb-bar" style="margin-bottom:var(--sp-2)">
            <div class="alb-actions">
              <button type="button" class="pl-btn small" id="v-prev" ${x<=0?`disabled`:``}>← 上一张</button>
              <span class="alb-meta">${x+1} / ${t}</span>
              <button type="button" class="pl-btn small" id="v-next" ${x>=t-1?`disabled`:``}>下一张 →</button>
            </div>
            <button type="button" class="pl-btn small" id="v-close">关闭</button>
          </div>
          <div class="alb-tip">${k(e.takenAtMs)?`拍摄于 `+k(e.takenAtMs):``}</div>

          ${n?`
          <label class="alb-tip" style="display:block;margin-top:var(--sp-2)">一句话说明<input id="m-note" value="${p(e.note||``)}" maxlength="200" style="width:100%;margin-top:4px"></label>
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <button type="button" class="pl-btn small" id="m-save-note">保存说明</button>
            <button type="button" class="pl-btn small" id="m-vis">${e.visibility===`public`?`设为仅自己可见`:`设为公开（随相册公开）`}</button>
            <a class="pl-btn small" href="${p(e.fullUrl)}" target="_blank" rel="noopener" style="text-decoration:none">打开原图页</a>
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
              <datalist id="m-pt-dl">${g.filter(e=>!e.pending).map(e=>`<option value="${p(e.name)}">${p(e.city)}</option>`).join(``)}</datalist>
              <button type="button" class="pl-btn small" id="m-fill-pt">填入点位坐标</button>
              <button type="button" class="pl-btn small" id="m-geo">用我的当前位置</button>
            </div>
            <div class="alb-row" style="margin-top:var(--sp-2)">
              <label style="margin:0;display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="m-show-gps" ${e.showGpsPublic?`checked`:``} style="width:auto"> 允许公开页面看到精确坐标（默认关）</label>
              <button type="button" class="pl-btn primary small" id="m-save-loc">保存位置与开关</button>
              <button type="button" class="pl-btn small" id="m-clear-loc">清除坐标</button>
            </div>
          </div>`:e.note?`<div style="margin-top:var(--sp-2)">${p(e.note)}</div>`:``}
        </div>
      </div>`}let U=null;function W(){let e=c();if(U){try{U.untrack()}catch{}U=null}if(x>=0&&b&&b.photos&&b.photos[x]){let t=document.getElementById(`alb-viewer`);if(!t)return;s(),U=e.open({id:`album-viewer`,modal:!1,inPlace:!0,el:t,onClose:()=>{U=null,x>=0&&(x=-1,G())}})}}function G(){b&&y?f.innerHTML=V():f.innerHTML=F(),K(),W()}function K(){let e=e=>f.querySelector(`#`+e),t=e(`alb-reload`);t&&(t.onclick=async()=>{await M().catch(()=>{}),G()});let n=e(`alb-open-im`);n&&(n.onclick=R);let r=e(`new-alb-btn`);if(r&&(r.onclick=async()=>{let t=e(`new-alb-title`).value.trim(),n=e(`new-alb-vis`).value;if(!t)return O(`请填写相册标题`);try{let e=await m.createAlbum({title:t,visibility:n});await M(),await N(e.album.id),O(`相册已创建`)}catch(e){O(`创建失败：`+e.message)}}),f.querySelectorAll(`[data-open-alb]`).forEach(e=>{e.onclick=async()=>{try{await N(e.dataset.openAlb)}catch(e){O(`打开相册失败：`+e.message)}}}),e(`im-close`)&&(e(`im-close`).onclick=()=>{T=!1,G()},e(`im-search`).onclick=z,e(`im-load-albs`).onclick=async()=>{try{E=(await a(`/api/v1/immich/albums`,{timeoutMs:2e4})).albums||[],D.msg=`已载入 ${E.length} 个 NAS 相册。`}catch(e){D.msg=`载入 NAS 相册失败：`+e.message}G()},e(`im-target`).onchange=e=>{D.targetId=e.target.value},e(`im-sel-all`).onclick=()=>{D.selected=new Set(D.items.map(e=>e.id)),G()},e(`im-sel-none`).onclick=()=>{D.selected=new Set,G()},e(`im-import`).onclick=B,f.querySelectorAll(`[data-im-pick]`).forEach(e=>{e.onclick=()=>{let t=e.dataset.imPick;D.selected.has(t)?D.selected.delete(t):D.selected.add(t),G()}})),e(`alb-back`)){e(`alb-back`).onclick=async()=>{b=null,y=``,x=-1,await M().catch(()=>{}),G()},e(`alb-ren`).onclick=async()=>{let e=prompt(`新的相册标题：`,b.album.title);if(e&&e.trim())try{await m.updateAlbum(y,{title:e.trim()}),await N(y,{keepViewer:!0}),O(`已重命名`)}catch(e){O(e.message)}},e(`alb-vis`).onclick=async()=>{let e=b.album.visibility===`public`?`private`:`public`;try{await m.updateAlbum(y,{visibility:e}),await N(y,{keepViewer:!0}),await M(),O(e===`public`?`相册已公开`:`相册已转为私人`)}catch(e){O(e.message)}},e(`alb-del`).onclick=async()=>{if(confirm(`删除相册「${b.album.title}」及其内全部照片记录？磁盘上不再被引用的文件也会删除，不可恢复。`))try{await m.deleteAlbum(y),b=null,y=``,x=-1,await M(),G(),O(`相册已删除`)}catch(e){O(`删除失败：`+e.message)}};let t=e(`up-input`);t&&(t.onchange=()=>{t.files&&t.files.length&&q([...t.files])})}f.querySelectorAll(`[data-photo-idx]`).forEach(e=>{e.onclick=async()=>{let t=Number(e.dataset.photoIdx),n=b.photos||[];if(n[t]&&(A(n[t].fullUrl)||A(n[t].thumbUrl))){try{await N(y,{keepViewer:!1})}catch{}x=Math.min(t,Math.max(0,(b.photos||[]).length-1)),G();return}x=t,G()}}),e(`v-close`)&&(e(`v-close`).onclick=()=>{x=-1,G()},e(`v-prev`).onclick=()=>{x>0&&(x--,G())},e(`v-next`).onclick=()=>{x<b.photos.length-1&&(x++,G())},e(`m-save-note`).onclick=async()=>{let t=b.photos[x];try{await m.updateMedia(t.id,{note:e(`m-note`).value.trim()}),await N(y,{keepViewer:!0}),O(`说明已保存`)}catch(e){O(e.message)}},e(`m-vis`).onclick=async()=>{let e=b.photos[x],t=e.visibility===`public`?`private`:`public`;try{await m.updateMedia(e.id,{visibility:t}),await N(y,{keepViewer:!0}),O(`照片可见性已更新`)}catch(e){O(e.message)}},e(`m-del`).onclick=async()=>{let e=b.photos[x];if(confirm(`删除这张照片？不可恢复。`))try{await m.deleteMedia(e.id),await N(y,{keepViewer:!1}),x>=b.photos.length&&(x=b.photos.length-1),G(),O(`照片已删除`)}catch(e){O(e.message)}},e(`m-fill-pt`).onclick=()=>{let t=e(`m-pt-search`).value.trim(),n=g.find(e=>e.name===t);if(!n)return O(`未找到同名点位，请从下拉提示里选择`);e(`m-lat`).value=String(n.lat),e(`m-lon`).value=String(n.lon),O(`已填入点位坐标，点「保存位置与开关」生效`)},e(`m-geo`).onclick=()=>{if(!navigator.geolocation)return O(`当前浏览器不支持定位`);navigator.geolocation.getCurrentPosition(t=>{e(`m-lat`).value=t.coords.latitude.toFixed(6),e(`m-lon`).value=t.coords.longitude.toFixed(6),O(`已填入当前位置，点「保存位置与开关」生效`)},()=>O(`定位失败或权限被拒绝`),{enableHighAccuracy:!0,timeout:1e4})},e(`m-clear-loc`).onclick=async()=>{let e=b.photos[x];try{await m.updateMedia(e.id,{lat:null,lon:null,showGpsPublic:!1}),await N(y,{keepViewer:!0}),O(`坐标已清除`)}catch(e){O(e.message)}},e(`m-save-loc`).onclick=async()=>{let t=b.photos[x],n=e(`m-lat`).value.trim(),r=e(`m-lon`).value.trim(),i=n===``?null:Number(n),a=r===``?null:Number(r);if(i===null!=(a===null))return O(`纬度与经度请一起填写（或一起留空）`);if(i!==null&&(!Number.isFinite(i)||!Number.isFinite(a)||Math.abs(i)>90||Math.abs(a)>180))return O(`经纬度不合法`);try{await m.updateMedia(t.id,{lat:i,lon:a,showGpsPublic:e(`m-show-gps`).checked}),await N(y,{keepViewer:!0}),O(`位置与公开开关已保存`)}catch(e){O(e.message)}})}async function q(e){if(S||!b||!b.album.mine)return;if(!(typeof navigator>`u`||navigator.onLine!==!1))return O(`离线状态不能上传照片原图，请联网后再试`);S=!0,w=[],C={done:0,total:e.length,current:``},G();for(let t of e){C.current=t.name,G();try{let e=await v(t),n=new FormData,r=globalThis.crypto?.randomUUID?globalThis.crypto.randomUUID():``;r&&n.append(`clientId`,r),n.append(`thumb`,e.thumbBlob,`thumb.jpg`),n.append(`full`,e.fullBlob,`full.jpg`),n.append(`width`,String(e.width)),n.append(`height`,String(e.height)),n.append(`note`,t.name.replace(/\.[^.]+$/,``).slice(0,100)),e.lat!==null&&e.lon!==null&&(n.append(`lat`,String(e.lat)),n.append(`lon`,String(e.lon))),e.takenAtMs&&n.append(`takenAtMs`,String(e.takenAtMs)),n.append(`showGpsPublic`,`0`),await m.uploadPhoto(y,n)}catch(e){w.push({name:t.name,msg:e.message})}C.done++}S=!1;try{await N(y,{keepViewer:!1})}catch{G()}let t=e.length-w.length;O(w.length?`上传完成：成功 ${t} 张，失败 ${w.length} 张`:`全部 ${t} 张照片上传成功！`)}globalThis.addEventListener?.(`keydown`,e=>{x<0||!b||[`INPUT`,`TEXTAREA`,`SELECT`].includes(document.activeElement?.tagName)||(e.key===`ArrowLeft`&&x>0?(x--,G()):e.key===`ArrowRight`&&x<b.photos.length-1&&(x++,G()))});let J=(async()=>{try{await Promise.all([j(),r().getAll().then(e=>{g=Array.isArray(e)?e:[]}).catch(()=>{})]),await M(),G()}catch(e){f.innerHTML=`<div class="card" style="padding:var(--sp-4)">相册加载失败：${p(e.message)}</div>`}})();return{ready:Promise.resolve(J===void 0?void 0:J),dispose(){if(!o){o=!0;for(let e of d)try{clearInterval(e)}catch{}d.clear();for(let e of l.splice(0))try{e()}catch{}}}}}y(),l(),i(),t();