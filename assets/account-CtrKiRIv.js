const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./ui-bundle-sheet-B03g_9ii.js","./sw-register-BsZlh2MG.js","./sw-register-Bgc2-k6_.css","./native-offline-service-Bwr8Btvu.js","./preload-helper-HclGiUj8.js","./tile-grid-DXJYTOIB.js"])))=>i.map(i=>d[i]);
import{d as e,f as t,l as n,n as r,t as i,u as a}from"./sw-register-BsZlh2MG.js";import{t as o}from"./place-directory-Demu3NWU.js";import{t as s}from"./visit-repository-C-5lu0Ay.js";import{t as c}from"./preload-helper-HclGiUj8.js";import{a as l,o as u,r as d,t as f}from"./place-tile-DVZ3ihwJ.js";import{t as p}from"./runtime-CMT8ZOn1.js";import{t as m}from"./app-nav-DvLIJ40b.js";import{n as h}from"./http-DKxfH1P3.js";import{t as g}from"./photos-BO9uvocx.js";import{l as _,m as v,u as y}from"./native-offline-service-Bwr8Btvu.js";import{t as b}from"./download-8qFavCxA.js";import{t as x}from"./place-detail-opener-DoOmbZAH.js";/* empty css                  *//* empty css             *//* empty css                    */import{t as S}from"./posts-BmOCaFwk.js";import{t as C}from"./ai-CGwYuBq-.js";import{n as w}from"./track-store-Ds6RlXze.js";import{t as T}from"./panel-OdfFNI2d.js";var E=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),D=e=>e===`public`?`公开`:e===`team`?`团队`:`私人`,O=e=>e===`private`?`team`:e===`team`?`public`:`private`;function k(e){if(!e)return``;if(typeof e==`number`&&Number.isFinite(e)){let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}.${String(t.getMonth()+1).padStart(2,`0`)}.${String(t.getDate()).padStart(2,`0`)}`}return String(e).slice(0,10).replace(/-/g,`.`)}function A(e,t,n){let r=[`private`,`team`,`public`].includes(e)?e:`private`,i=r===`public`?`globe`:r===`team`?`users`:`lock`;return`<button type="button" class="vis-badge is-${r}" ${t}="${E(n)}" data-cur-vis="${r}" title="当前：${D(r)}可见 · 点击切换私有/团队/公开" aria-label="可见性：${D(r)}，点击切换">${u(i,`vis-badge-ic`)}</button>`}function j({doc:e,appEl:t,stack:n,getMe:r,ensureVisitRepo:i,getVisitRepo:a,openDetailById:o,onToast:s}){let c=!1,p={tab:`note`,visFilter:`all`},m={note:`—`,album:`—`,track:0,visit:0},h={status:`idle`,items:[],total:0,err:``},_={status:`idle`,items:[],err:``},v={},y=new Map,b=[],x=new Map;async function C(){let e=a();try{v=(e||await i()).getCheckins()||{}}catch{v={}}m.visit=Object.keys(v).length;try{let e=r();b=(await(await w({userId:e&&e.id?e.id:null})).listSessions()).slice().reverse()}catch{b=[]}m.track=b.length;try{let e=a();if(e&&e.store&&typeof e.store.listPlaceRatings==`function`){let t=await e.store.listPlaceRatings();y=new Map((t||[]).map(e=>[e.placeId,e]))}}catch{y=new Map}c||(L(),z())}async function T(e=!1){if(r()&&h.status!==`loading`&&(e||h.status!==`ready`)){h.status=`loading`,p.tab===`note`&&z();try{let e=await S().listPosts({mine:1,limit:100});if(c)return;h.items=Array.isArray(e.posts)?e.posts:[],h.total=Number(e.total==null?h.items.length:e.total),h.status=`ready`,h.err=``,m.note=h.total,L(),p.tab===`note`&&z()}catch(e){if(c)return;h.status=h.items.length?`ready`:`error`,h.err=e&&e.message||`网络不可用`,L(),p.tab===`note`&&z()}}}let j=new Map,M=new Set;function N(n){let r=j.get(n);r&&r.thumbUrl&&t&&t.querySelectorAll(`[data-testid="works-visit"] [data-card-pid="${CSS.escape(n)}"] .pt-cover`).forEach(t=>{if(t.querySelector(`.pt-photo`))return;let n=e.createElement(`img`);n.className=`pt-photo is-ready`,n.src=r.thumbUrl,n.alt=``,n.loading=`lazy`,t.insertBefore(n,t.querySelector(`.pt-cat-chip`))})}function P(e){for(let t of e)j.has(t)&&N(t);let t=e.filter(e=>!M.has(e)).slice(0,200);t.length&&(t.forEach(e=>M.add(e)),g().placeSummaries(t).then(e=>{if(!c&&e&&e.covers)for(let[t,n]of Object.entries(e.covers))n&&n.thumbUrl&&(j.set(t,n),N(t))}).catch(()=>{}))}async function F(e=!1){if(r()&&_.status!==`loading`&&(e||_.status!==`ready`)){_.status=`loading`,p.tab===`album`&&z();try{let e=g(),t=[];try{t=(await e.listAlbums(`mine`)).albums||[]}catch{t=((await e.listAlbums()).albums||[]).filter(e=>e.mine!==!1)}if(c)return;_.items=t.filter(e=>e.mine!==!1),_.status=`ready`,_.err=``,m.album=_.items.length,L(),p.tab===`album`&&z()}catch(e){if(c)return;_.status=_.items.length?`ready`:`error`,_.err=e&&e.message||`网络不可用`,L(),p.tab===`album`&&z()}}}function I(){if(c||!t)return;let e=r(),n=e?e.display||e.username||`测绘员`:`本地测绘员`,i=(Array.from(String(n))[0]||`N`).toUpperCase();m.checkins=Object.keys(v||{}).length,m.track=b.length,e||(m.note=`—`,m.album=`—`);let a=(e,t)=>`<button type="button" class="ef-ds-stat${p.tab===e?` is-on`:``}" data-work-tab="${e}"><b data-stat="${e}">${m[e]}</b><span>${t}</span></button>`;t.innerHTML=`<div class="ac-page">
      <section class="ef-dossier">
        <span class="ef-ds-water" aria-hidden="true">FIELD</span>
        <div class="ef-ds-top">
          <span class="ef-ds-sync">${e?`云端档案 // 已登录`:`本机模式 // 离线可用`}</span>
          <div class="ef-ds-top-btns">
            ${e?`<button type="button" class="ef-ds-btn" id="ac-out">退出</button>`:`<button type="button" class="ef-ds-btn is-pri" data-open-login>登录</button>`}
            <button type="button" class="ef-ds-btn" data-open-settings="appearance" aria-label="打开设置">${u(`settings`)}<span>设置</span></button>
          </div>
        </div>
        <div class="ef-ds-idrow">
          <div class="ef-ds-avatar"><span>${E(i)}</span><i aria-hidden="true"></i></div>
          <div>
            <div class="ef-ds-name">${E(n)}<span class="ef-ds-role">${e?e.role===`admin`?`管理员`:`成员`:`游客`}</span></div>
            <div class="ef-ds-idline">${e?`ID // ${E(e.username)} · 作品默认私有，分享由你决定`:`数据仅保存在本机浏览器 · 登录后同步团队作品`}</div>
          </div>
        </div>
        <div class="ef-ds-stats" role="group" aria-label="个人作品统计">
          ${a(`note`,`笔记`)}${a(`visit`,`打卡`)}${a(`track`,`轨迹`)}${a(`album`,`相册`)}
        </div>
      </section>
      <div class="ac-quick3">
        ${e?`<button type="button" class="ac-q3" data-open-settings="mine">${u(`edit`)}<span>编辑资料</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${u(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${u(`db`)}<span>数据与备份</span></button>`:`<button type="button" class="ac-q3" data-open-login>${u(`user`)}<span>登录团队</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${u(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${u(`db`)}<span>本地备份</span></button>`}
      </div>
      <div class="ac-works-bar">
        <div class="text-tabs" role="group" aria-label="我的作品内容类型">
          ${[[`note`,`笔记`],[`album`,`相册`],[`track`,`轨迹`],[`visit`,`打卡`]].map(([e,t])=>`<button type="button" class="text-tab${p.tab===e?` is-on`:``}" data-work-tab="${e}" aria-pressed="${p.tab===e}">${t}</button>`).join(``)}
        </div>
        ${e&&(p.tab===`note`||p.tab===`album`)?`<select class="ac-vis-filter" id="ac-vis-filter" aria-label="按可见性筛选作品">
          <option value="all"${p.visFilter===`all`?` selected`:``}>全部可见性</option>
          <option value="public"${p.visFilter===`public`?` selected`:``}>仅公开</option>
          <option value="team"${p.visFilter===`team`?` selected`:``}>仅团队</option>
          <option value="private"${p.visFilter===`private`?` selected`:``}>仅私有</option>
        </select>`:``}
      </div>
      <div id="ac-works"></div>
    </div>`,f(t),z()}function L(){if(t){for(let e of[`note`,`visit`,`track`,`album`]){let n=t.querySelector(`[data-stat="${e}"]`);n&&(n.textContent=String(m[e]))}t.querySelectorAll(`.ef-ds-stat`).forEach(e=>e.classList.toggle(`is-on`,e.dataset.workTab===p.tab))}}function R(e){let t=e===`note`;return`<div class="ac-empty">
      <div class="ac-empty-title">${t?`登录后查看你的云端笔记与心得`:`登录后同步你的团队相册`}</div>
      <p>不会自动弹出登录框。你本机的打卡与轨迹已保存在这台设备上，可直接查看；点下方按钮由你主动登录。</p>
      <div class="ac-btn-row">
        <button type="button" class="pl-btn primary" data-open-login>登录团队账号</button>
        <button type="button" class="pl-btn" data-work-tab="${t?`visit`:`track`}">查看本机${t?`打卡`:`轨迹`}</button>
      </div>
    </div>`}function z(){let e=t&&t.querySelector(`#ac-works`);if(!e)return;L();let n=r();if(p.tab===`track`){if(!b.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">本机还没有轨迹记录</div><p>可在地图页「GPX 工具箱」导入 GPX，或在 App 内用原生跑步记录。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去导入 GPX</a></div></div>`;return}e.innerHTML=`<div class="feed-2col" data-testid="works-track">${b.map(e=>{let t=e.summary&&Number.isFinite(e.summary.distanceM)?(e.summary.distanceM/1e3).toFixed(2)+` km`:`里程未知`,n=k(e.startMs||e.createdAtMs);return`<article class="place-tile" data-track-open="${E(e.id)}" style="cursor:pointer">
          ${l(e)}
          <div class="pt-body"><div class="pt-name">${E(e.title||`未命名轨迹`)}</div><div class="pt-foot"><span>${t}</span><span>${E(n)}</span></div></div>
        </article>`}).join(``)}</div>`;return}if(p.tab===`visit`){let n=Object.keys(v||{});if(!n.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">还没有打卡记录</div><p>去地图点点圆针，或在「点位」库里勾选你的足迹。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html" style="text-decoration:none;display:inline-flex;align-items:center">去地图打卡</a></div></div>`;return}let r=n.map(e=>({id:e,info:v[e]||{},p:x.get(e)})).filter(e=>e.p);e.innerHTML=`<div class="feed-2col" data-testid="works-visit">${r.map(({id:e,info:t,p:n})=>{let r=y.get(e),i=r&&(r.overall!=null||r.dims&&Object.keys(r.dims).length)?`我的评分 ${r.overall==null?``:r.overall}`:`未评米其林`;return d({...n,done:!0,highlight:t.note||n.highlight||n.type},{coverThumbUrl:``,badgeText:r&&r.overall!=null?`我的评分 ${r.overall}`:n.type||`打卡`,footLeft:`打卡 ${k(t.last||t.date||t.createdAt)}`,footRightHtml:`<span class="stamp">${E(i.slice(0,10))}</span>`})}).join(``)}</div><div class="ac-work-tip">点击打卡卡片可原地打开点位详情（含平台分与我的私人米其林翻页卡）。</div>`,f(t),P(r.map(e=>e.id));return}if(!n){e.innerHTML=R(p.tab);return}if(p.tab===`note`){h.status===`idle`&&T();let t=h.items.filter(e=>p.visFilter===`all`||e.visibility===p.visFilter),n=h.err?`<div class="ac-banner">云端笔记暂未刷新（${E(h.err)}）。当前为已缓存内容，联网后可点重试。</div>`:``;if(!t.length){e.innerHTML=n+`<div class="ac-empty"><div class="ac-empty-title">${h.status===`loading`?`正在加载你的笔记…`:`当前筛选下没有笔记`}</div><p>在地图点位详情或「笔记与心得」页写下的心得会出现在这里。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-posts>重新加载</button><a class="pl-btn primary" href="./notes.html" style="text-decoration:none;display:inline-flex;align-items:center">去写心得</a></div></div>`;return}e.innerHTML=n+`<div class="feed-2col" data-testid="works-note">${t.map(e=>{let t=e.pointId?x.get(e.pointId):null,n=(e.title&&e.title.trim()?e.title.trim()+` — `:``)+(e.body||``);return`<article class="ac-memo-card" data-note-open="${E(e.id)}" data-point-id="${E(e.pointId||``)}">
          <div class="ac-memo-top">
            <span class="ac-memo-vis">${A(e.visibility,`data-note-vis`,e.id)}</span>
            <div class="ac-memo-q" aria-hidden="true">“</div>
            <div class="ac-memo-txt">${E(n||`（空白笔记）`)}</div>
          </div>
          <div class="pt-body">
            <div class="pt-name">${E(t?t.name:e.title||`心得笔记`)}</div>
            <div class="pt-foot"><span>${E(k(e.createdAt||e.updatedAt))}</span><span>${D(e.visibility)}</span></div>
          </div>
        </article>`}).join(``)}</div><div class="ac-work-tip">右上角角标可直接切换 私有 → 团队 → 公开；点卡片打开关联点位详情或全文。</div>`;return}_.status===`idle`&&F();let i=_.items.filter(e=>p.visFilter===`all`||(e.visibility||`private`)===p.visFilter),a=_.err?`<div class="ac-banner">相册列表暂未刷新（${E(_.err)}）。联网后可点重试。</div>`:``;if(!i.length){e.innerHTML=a+`<div class="ac-empty"><div class="ac-empty-title">${_.status===`loading`?`正在加载你的相册…`:`还没有你的相册`}</div><p>去相册页上传旅行照片或创建相册，回来这里就是你的作品墙。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-albums>重新加载</button><a class="pl-btn primary" href="./album.html" style="text-decoration:none;display:inline-flex;align-items:center">去相册页</a></div></div>`;return}e.innerHTML=a+`<div class="feed-2col" data-testid="works-album">${i.map(e=>`
      <article class="ac-album-card" data-album-open="${E(e.id)}">
        <div class="ac-album-cover" data-coat="culture-memorial">
          <div class="pt-cover" style="position:absolute;inset:0;border:0">
            <svg class="pt-draft-svg" viewBox="0 0 180 112" aria-hidden="true"><rect class="pt-bg" width="180" height="112"/><path class="pt-grid" d="M30 0V112M60 0V112M90 0V112M120 0V112M150 0V112M0 28H180M0 56H180M0 84H180"/><rect class="pt-topbar" width="180" height="5"/></svg>
            ${e.coverThumbUrl?`<img class="pt-photo" src="${E(e.coverThumbUrl)}" alt="${E(e.title)}" loading="lazy" />`:``}
          </div>
          <span class="ac-memo-vis">${A(e.visibility||`private`,`data-album-vis`,e.id)}</span>
        </div>
        <div class="pt-body">
          <div class="pt-name">${E(e.title)}</div>
          <div class="pt-foot"><span>${e.count||0} 张照片</span><span>${D(e.visibility)}</span></div>
        </div>
      </article>`).join(``)}</div><div class="ac-work-tip">按「相册封面」成卡，不按单张照片刷屏；点右上角角标可直接切换相册可见性。</div>`,f(e)}function B(t){let r=e.createElement(`div`);r.className=`mc-sheet-box`,r.innerHTML=`<div class="mc-sheet-band"><span>笔记全文 · ${D(t.visibility)}</span><button type="button" data-nt-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body"><div style="font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word"></div><div style="font-size:12px;color:var(--ef-mut);margin-top:var(--sp-2)">发布于 ${E(k(t.createdAt||t.updatedAt))}</div></div>`,r.querySelector(`.mc-sheet-body div`).textContent=(t.title?t.title+`

`:``)+(t.body||``),r.querySelector(`[data-nt-close]`).onclick=()=>n.close(`account-text-sheet`,`x`),n.open({id:`account-text-sheet`,modal:!0,el:r})}function V(t){let r=b.find(e=>e.id===t);if(!r)return;let i=r.summary&&Number.isFinite(r.summary.distanceM)?(r.summary.distanceM/1e3).toFixed(2)+` km`:`—`,a=e.createElement(`div`);a.className=`mc-sheet-box`,a.innerHTML=`<div class="mc-sheet-band"><span>轨迹详情</span><button type="button" data-tr-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div style="font-size:16px;font-weight:800">${E(r.title||`未命名轨迹`)}</div>
        <div class="fr-note">里程 ${i} · 日期 ${E(k(r.startMs||r.createdAtMs))} · 来源 ${E(r.source||`gpx`)}</div>
        <a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去地图 GPX 工具箱回放/管理</a>
      </div>`,a.querySelector(`[data-tr-close]`).onclick=()=>n.close(`account-track-sheet`,`x`),n.open({id:`account-track-sheet`,modal:!0,el:a})}async function H(e){let t=e.target,n=t.closest(`[data-note-vis]`);if(n){e.stopPropagation();let t=n.dataset.noteVis,r=h.items.find(e=>e.id===t);if(!r)return!0;let i=O(r.visibility),a=r.visibility;r.visibility=i,z();try{await S().updatePost(t,{visibility:i}),s(`笔记已设为「${D(i)}」`)}catch(e){r.visibility=a,z(),s(`可见性修改失败：`+e.message)}return!0}let i=t.closest(`[data-album-vis]`);if(i){e.stopPropagation();let t=i.dataset.albumVis,n=_.items.find(e=>e.id===t);if(!n)return!0;let r=O(n.visibility||`private`);if(r===`public`&&!confirm(`公开后任何人无需登录即可查看该相册内公开照片（精确 GPS 默认仍隐藏），确认设为公开？`))return!0;let a=n.visibility;n.visibility=r,z();try{await g().updateAlbum(t,{visibility:r}),s(`相册已设为「${D(r)}」`)}catch(e){n.visibility=a,z(),s(`相册可见性修改失败：`+e.message)}return!0}let a=t.closest(`[data-work-tab]`);if(a)return p.tab=a.dataset.workTab,p.visFilter=`all`,I(),r()&&p.tab===`note`&&T(),r()&&p.tab===`album`&&F(),!0;if(t.closest(`[data-retry-posts]`))return T(!0),!0;if(t.closest(`[data-retry-albums]`))return F(!0),!0;let c=t.closest(`[data-note-open]`);if(c){let e=c.dataset.pointId;if(e&&o)return o(e),!0;let t=h.items.find(e=>e.id===c.dataset.noteOpen);return t&&B(t),!0}let l=t.closest(`[data-album-open]`);if(l)return window.location.href=`./album.html?open=`+encodeURIComponent(l.dataset.albumOpen),!0;let u=t.closest(`[data-track-open]`);if(u)return V(u.dataset.trackOpen),!0;let d=t.closest(`#ac-works .place-tile`);if(d&&o&&p.tab===`visit`){let e=d.getAttribute(`data-card-pid`);return e&&o(e),!0}return!1}function U(e){return e.target&&e.target.id===`ac-vis-filter`?(p.visFilter=e.target.value,z(),!0):!1}return{loadLocalData:C,ensurePostsLoaded:T,ensureAlbumsLoaded:F,renderShell:I,renderWorks:z,handleClick:H,handleChange:U,setPoints(e){x=new Map((e||[]).map(e=>[e.id,e])),c||z()},resetRemoteCaches(){h.items=[],h.total=0,h.status=`idle`,h.err=``,_.items=[],_.status=`idle`,_.err=``},closeSheets(){n.isOpen(`account-text-sheet`)&&n.close(`account-text-sheet`,`dispose`),n.isOpen(`account-track-sheet`)&&n.close(`account-track-sheet`,`dispose`)},destroy(){c=!0}}}var M=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function N(e=12){let t=new Uint8Array(e);return crypto.getRandomValues(t),[...t].map(e=>`abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789`[e%55]).join(``)}async function P(e,{getMe:t,onToast:n,onCredentials:r}){if(e){t(),e.innerHTML=`<div class="pl-empty">加载成员中…</div>`;try{(await h(`/api/v1/users`)).users}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${M(t.message)}</div>`;return}e.isConnected&&t()&&(i=>{let a=t();a&&(e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">开通新成员（小团队内部使用）</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <input id="nw-user" placeholder="账号（2-20字）" style="flex:1;min-width:120px" autocomplete="off">
          <input id="nw-pass" placeholder="初始密码（至少8位）" style="flex:1;min-width:140px" autocomplete="off">
          <button class="pl-btn small" id="nw-gen" type="button">随机密码</button>
        </div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-2)">
          <input id="nw-display" placeholder="昵称（可选，如 小李）" style="flex:1;min-width:120px">
          <select id="nw-role" style="flex:1;min-width:120px">
            <option value="member">普通成员</option>
            <option value="admin">管理员</option>
          </select>
        </div>
        <button class="pl-btn primary" id="nw-create" type="button" style="margin-top:var(--sp-2)">创建成员</button>
        <div class="fr-note">成员默认发私有帖、可自选团队或公开；删除成员会连同其发布的帖子一并删除。</div>
      </div>
      <div class="card">
        <div class="ad-sec-title">全部成员（${i.length}）</div>
        ${i.map(e=>`
          <div class="fr-ckrow" style="flex-wrap:wrap">
            <div>
              <b>${M(e.username)}</b> <span class="fr-note">${M(e.display&&e.display!==e.username?`· `+e.display:``)}</span>
              <div class="fr-note">${e.role===`admin`?`管理员`:`成员`} · ${e.disabled?`已停用`:`正常`} · 帖子 ${e.postCount||0}</div>
            </div>
            <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
              <button class="pl-btn small" type="button" data-reset="${M(e.id)}" data-name="${M(e.username)}">重置密码</button>
              <button class="pl-btn small" type="button" data-role="${M(e.id)}" data-next="${e.role===`admin`?`member`:`admin`}">${e.role===`admin`?`取消管理员`:`设为管理员`}</button>
              ${e.id===a.id?``:`<button class="pl-btn small" type="button" data-dis="${M(e.id)}" data-next="${+!e.disabled}">${e.disabled?`启用`:`停用`}</button>`}
              ${e.id===a.id?``:`<button class="pl-btn small danger" type="button" data-del="${M(e.id)}" data-name="${M(e.username)}">删除</button>`}
            </div>
          </div>`).join(``)}
      </div>`,e.querySelector(`#nw-gen`).onclick=()=>{e.querySelector(`#nw-pass`).value=N(12)},e.querySelector(`#nw-create`).onclick=async()=>{let t=e.querySelector(`#nw-user`).value.trim(),i=e.querySelector(`#nw-pass`).value,a=e.querySelector(`#nw-display`).value.trim(),o=e.querySelector(`#nw-role`).value;try{await h(`/api/v1/users`,{method:`POST`,body:{username:t,password:i,display:a,role:o}}),r(`已创建成员 <b>${M(t)}</b>，初始密码 <b>${M(i)}</b>（请复制发给同伴，首次登录后建议改密）`)}catch(e){n(`创建失败：`+e.message)}},e.querySelectorAll(`[data-reset]`).forEach(e=>{e.onclick=async()=>{let t=prompt(`为 ${e.dataset.name} 设置新密码（至少 8 位）：`,N(12));if(t)try{await h(`/api/v1/users/${e.dataset.reset}`,{method:`PATCH`,body:{password:t}}),r(`<b>${M(e.dataset.name)}</b> 的密码已重置为：<b>${M(t)}</b>（请复制发给本人）`)}catch(e){n(`重置失败：`+e.message)}}}),e.querySelectorAll(`[data-role]`).forEach(i=>{i.onclick=async()=>{let a=i.dataset.next;if(a!==`member`||confirm(`取消该账号的管理员权限？`))try{await h(`/api/v1/users/${i.dataset.role}`,{method:`PATCH`,body:{role:a}}),await P(e,{getMe:t,onToast:n,onCredentials:r}),n(`角色已更新`)}catch(e){n(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-dis]`).forEach(i=>{i.onclick=async()=>{let a=i.dataset.next===`1`;if(!a||confirm(`停用该成员？其当前登录会立即失效。`))try{await h(`/api/v1/users/${i.dataset.dis}`,{method:`PATCH`,body:{disabled:a}}),await P(e,{getMe:t,onToast:n,onCredentials:r}),n(a?`已停用`:`已启用`)}catch(e){n(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-del]`).forEach(i=>{i.onclick=async()=>{if(confirm(`确定删除成员「${i.dataset.name}」？其发布的所有帖子也会一并删除，不可恢复。`))try{await h(`/api/v1/users/${i.dataset.del}`,{method:`DELETE`}),await P(e,{getMe:t,onToast:n,onCredentials:r}),n(`成员及其帖子已删除`)}catch(e){n(`删除失败：`+e.message)}}}))})(list)}}async function F(e,{onToast:t}){if(!e)return;e.innerHTML=`<div class="pl-empty">加载照片库存储状态中…</div>`;let n=null;try{n=await h(`/api/v1/admin/photo-storage`)}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${M(t.message)}</div>`;return}if(!e.isConnected)return;let r=e=>(Number(e||0)/1073741824).toFixed(1)+` GB`,i=e=>(Number(e||0)/1048576).toFixed(0)+` MB`,a=n.diskFreeBytes&&n.diskFreeBytes<n.diskWarnBytes;e.innerHTML=`
    <div class="card fr-form">
      <div class="ad-sec-title">照片库存储状态</div>
      <div class="fr-note">在库照片 <b>${n.activePhotos}</b> 张 · 回收站 <b>${n.trashPhotos}</b> 张 · 相册 <b>${n.albums}</b> 个</div>
      <div class="fr-note">照片文件磁盘占用：${i(n.photoBytesOnDisk)}；服务器剩余磁盘：${r(n.diskFreeBytes)} / 共 ${r(n.diskTotalBytes)}</div>
      ${a?`<div class="fr-err">磁盘剩余空间已接近保护线，照片上传会被自动保护性暂停，请先清理存储。</div>`:`<div class="fr-note">磁盘保护闸：剩余空间低于阈值时自动暂停新上传，保护数据库安全。</div>`}
      <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-2)">
        <button class="pl-btn small" id="photo-gc-btn" type="button">清理无引用残留文件</button>
      </div>
      <div class="fr-note" id="photo-gc-msg"></div>
    </div>
    <div class="card fr-form">
      <div class="ad-sec-title">NAS 异地备份说明</div>
      <div class="fr-note">NAS 只作异地备份目的地，网站运行不实时连接 NAS。在 NAS 上配置定时执行仓库母本 <code>tools/deploy/nas-pull-backup.sh</code>（建议每天 04:30），NAS 会主动从服务器拉取照片与数据库快照（只增不删）。如需在 NAS 的 Immich 里浏览备份，把备份目录只读挂载并设为 Immich「外部图库」即可。</div>
    </div>
    <div class="card fr-form">
      <div class="ad-sec-title">数据库手动备份</div>
      <div class="fr-note">自动备份：每天 03:53 在服务器生成 SQLite 一致性快照与照片/轨迹目录的硬链接快照（保留 14 天快照目录，不重复占用媒体空间）。</div>
      <button class="pl-btn primary" id="bk-now-btn" type="button">立即手动备份数据库</button>
      <div class="fr-note" id="bk-now-msg"></div>
    </div>`,e.querySelector(`#photo-gc-btn`).onclick=async()=>{let n=e.querySelector(`#photo-gc-msg`);n.textContent=`正在清理…`;try{n.textContent=`清理完成：本次回收无引用残留文件 ${(await h(`/api/v1/admin/photo-gc`,{method:`POST`,body:{}})).removedFiles} 个。`,t(`残留文件清理完成`)}catch(e){n.textContent=`清理失败：`+e.message}},e.querySelector(`#bk-now-btn`).onclick=async()=>{let n=e.querySelector(`#bk-now-msg`);n.textContent=`正在生成一致性备份…`;try{let e=await h(`/api/v1/admin/backup`,{method:`POST`,body:{}});n.textContent=`已生成备份文件 ${e.file}（${(e.sizeBytes/1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`,t(`手动备份完成`)}catch(e){n.textContent=`备份失败：`+e.message}}}var I=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function L({doc:e,stack:n,sheetId:r,aiClient:i,getMe:a,setMe:o,getToken:s,ensureVisitRepo:l,onProfileSaved:u,onToast:d}){let f=null,p=`appearance`,m=``;function g(){return n.isOpen(r)}function x(){return f?f.querySelector(`#ac-body`):null}function S(){let e=a();if(!e)return[[`appearance`,`外观`],[`ai`,`AI`],[`data`,`数据`]];let t=[[`mine`,`资料`],[`appearance`,`外观`],[`ai`,`AI`],[`data`,`数据`]];return e.role===`admin`&&(t.push([`members`,`成员`]),t.push([`system`,`系统`])),t}function C(e){if(!f)return;let t=S();t.some(([t])=>t===e)||(e=t[0][0]),p=e;let n=f.querySelector(`.ac-set-tabs`);n&&(n.innerHTML=`<div class="text-tabs" style="border-bottom:0">${t.map(([t,n])=>`<button type="button" class="text-tab${e===t?` is-on`:``}" data-set-tab="${t}">${n}</button>`).join(``)}</div>`);let r=x();r&&(e===`mine`?O():e===`appearance`?D():e===`ai`?k():e===`data`?M():e===`members`?P(r,{getMe:a,onToast:d,onCredentials:e=>{m=e,g()&&C(`members`)}}).then(()=>{if(!m)return;let e=x();e&&e.insertAdjacentHTML(`afterbegin`,`<div class="ac-banner">${m}</div>`),m=``}):e===`system`&&F(r,{onToast:d}))}function w(t=null){if(g()){t&&C(t);return}let i=e.createElement(`div`);i.className=`ac-set-sheet`,f=i,p=t||S()[0][0],i.innerHTML=`<div class="ac-set-band">
        <button type="button" class="ac-set-back" data-set-close aria-label="返回我的" title="返回"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 5 8 12 15 19"/></svg></button>
        <span class="ac-set-title">设置</span>
        <button type="button" class="ac-set-back ac-set-x" data-set-close aria-label="关闭设置" title="关闭"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>
      </div>
      <div class="ac-set-tabs"></div>
      <div id="ac-body" class="ac-set-body"></div>`,n.open({id:r,modal:!0,el:i,onClose:()=>{f===i&&(f=null)}}),i.addEventListener(`click`,e=>{if(e.target.closest(`[data-set-close]`)){n.close(r,`back`);return}let t=e.target.closest(`[data-set-tab]`);t&&C(t.dataset.setTab)}),C(p)}function E(e=`close`){n.isOpen(r)&&n.close(r,e)}function D(){let e=x();e&&(e.innerHTML=`<div class="ef-account-panel" id="ac-theme-host"></div>`,T(e.querySelector(`#ac-theme-host`)))}function O(){let e=x(),n=a();e&&n&&(e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${I(n.username)}</b> · 角色：${n.role===`admin`?`管理员`:`成员`}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${I(n.display||``)}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save" type="button">保存昵称</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save" type="button">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>`,e.querySelector(`#pf-save`).onclick=async()=>{let n=e.querySelector(`#pf-display`).value.trim();if(!n)return d(`昵称不能为空`);try{let e=await h(`/api/v1/auth/me`,{method:`PATCH`,body:{display:n}});o(e.user),t(s(),e.user),d(`昵称已更新`),u&&u(),O()}catch(e){d(`保存失败：`+e.message)}},e.querySelector(`#pw-save`).onclick=async()=>{let t=e.querySelector(`#pw-old`).value,n=e.querySelector(`#pw-new`).value;if(n.length<8)return d(`新密码至少 8 位`);try{await h(`/api/v1/auth/password`,{method:`POST`,body:{oldPassword:t,newPassword:n}}),e.querySelector(`#pw-old`).value=``,e.querySelector(`#pw-new`).value=``,d(`密码已修改，其他设备已退出登录`)}catch(e){d(`修改失败：`+e.message)}})}function k(){let e=x();if(!e)return;let t=i.custom;e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions" value="${I(t.endpoint||``)}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${I(t.model||``)}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${I(t.key||``)}"></label>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save" type="button">保存到本机</button>
          <button class="pl-btn small" id="ai-test" type="button">测试连接</button>
          <button class="pl-btn small danger" id="ai-clear" type="button">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>`,e.querySelector(`#ai-save`).onclick=()=>{let t=e.querySelector(`#ai-ep`).value.trim();if(t&&!/^https?:\/\//i.test(t))return d(`Endpoint 需以 https:// 开头`);i.custom={endpoint:t,model:e.querySelector(`#ai-model`).value.trim(),key:e.querySelector(`#ai-key`).value.trim()},d(t?`已保存到本机浏览器`:`已清空自定义配置`)},e.querySelector(`#ai-clear`).onclick=()=>{confirm(`清除本机浏览器里保存的自定义 AI 配置与 Key？`)&&(i.clearCustom(),d(`已清除本机已存 Key`),k())},e.querySelector(`#ai-test`).onclick=async()=>{let t=e.querySelector(`#ai-test`),n=e.querySelector(`#ai-msg`),r=e.querySelector(`#ai-ep`).value.trim(),i=e.querySelector(`#ai-key`).value.trim(),a=e.querySelector(`#ai-model`).value.trim();if(!r||!/^https?:\/\//i.test(r)){n.textContent=`请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）`;return}if(!a){n.textContent=`请填写模型名`;return}t.disabled=!0,n.textContent=`测试中（浏览器直连你的接口）…`;let o=Date.now();try{let e=await fetch(r,{method:`POST`,headers:{"Content-Type":`application/json`,...i?{Authorization:`Bearer ${i}`}:{}},body:JSON.stringify({model:a,max_tokens:16,messages:[{role:`user`,content:`请只回复两个字：正常`}]})}),t=await e.json().catch(()=>({}));if(!e.ok)throw Error(t&&t.error&&t.error.message||t&&t.error||`HTTP ${e.status}`);let s=t&&t.choices&&t.choices[0]&&t.choices[0].message&&t.choices[0].message.content||`（无文本输出）`;n.textContent=`连接正常 · 耗时 ${((Date.now()-o)/1e3).toFixed(1)}s · 回复：${String(s).slice(0,60)}`}catch(e){n.textContent=`测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`}finally{t.disabled=!1}}}async function A(){try{let e=await l(),t=await e.store.exportAll(),n=new Date().toISOString().slice(0,10);await b(`niuma-backup-${n}.json`,JSON.stringify(t,null,2),`application/json`),e.store.setMeta&&await e.store.setMeta(`backup:lastExportAt`,Date.now()).catch(()=>{}),d(`已导出全量备份 JSON（含打卡、行程、轨迹、偏好）`)}catch(e){d(`导出失败：`+(e.message||`未知错误`))}}async function j(e){if(e)try{let t=await e.text(),n=JSON.parse(t);if(!n||!Array.isArray(n.trips)||!Array.isArray(n.visits)){d(`备份文件格式不正确（缺少 trips / visits 数据）`);return}if(!globalThis.confirm(`将把备份中的行程、打卡、轨迹与评分合并恢复到本机（本机已有较新记录不会被覆盖，已登录成员会自动排队上云同步）。是否继续？`))return;let r=await(await l()).store.importAll(n,{mode:`merge`});if(!r||r.ok===!1){d(`恢复失败：`+(r&&r.error||`备份校验未通过`));return}d(`恢复完成：新增行程 ${r.added||0}、打卡 ${r.visitsAdded||0}、轨迹 ${r.tracksImported||0}（重复与冲突项已保留不覆盖）`)}catch(e){d(`备份导入失败：`+(e.message||`文件不是有效 JSON`))}}function M(){let e=x();if(!e)return;let t=_(),n=y();e.innerHTML=`
      ${t||n?`<div class="card fr-form">
        <div class="ad-sec-title">App 离线与界面</div>
        <div class="fr-note">本机版 App 前端已内置在安装包中，飞行模式也能打开地图。离线瓦片包支持高德/腾讯/天地图/OSM/Esri 自选范围缓存；界面更新包可手动下载新界面并带回滚保护。</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          ${t?`<button class="pl-btn primary" id="ac-open-offline-packs" type="button">离线地图与缓存表盘</button>`:``}
          ${n?`<button class="pl-btn" id="ac-open-ui-bundle" type="button">界面资源更新包</button>`:``}
        </div>
      </div>`:``}
      <div class="card fr-form">
        <div class="ad-sec-title">本机数据备份与恢复</div>
        <div class="fr-note">打卡、行程与未上云轨迹保存在本机 IndexedDB。从旧版 App 换新本地包 App 时，先在旧 App 点「导出全量备份 JSON」，再到新 App 这里点「从备份恢复」即可合并迁回；换设备或清理数据前也建议先导出备份。</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ac-export-json" type="button">导出全量备份 JSON</button>
          <button class="pl-btn" id="ac-import-json" type="button">从备份 JSON 恢复</button>
          <input type="file" id="ac-import-file" accept=".json,application/json" hidden>
        </div>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">数据与隐私说明</div>
        <div class="fr-note">· 内容可见性统一为三态：私有（默认，仅本人可读，连管理员也不读正文）、团队（登录团队成员可读）、公开（须显式设置，互联网任何人可读）。</div>
        <div class="fr-note">· 照片是否可见只看照片自身的可见级别（与是否放进公开相册无关）；照片精确 GPS 默认不公开，除非你显式开启「公开显示坐标」。</div>
        <div class="fr-note">· 删除相册只会解除照片与相册的收录关系，绝不会删除照片本身；回收站删除的照片保留 30 天可恢复。</div>
      </div>`,e.querySelector(`#ac-export-json`).onclick=()=>void A();let r=e.querySelector(`#ac-import-json`),i=e.querySelector(`#ac-import-file`);r&&i&&(r.onclick=()=>i.click(),i.onchange=()=>{let e=i.files&&i.files[0];i.value=``,j(e)});let a=e.querySelector(`#ac-open-offline-packs`);a&&(a.onclick=()=>{v({map:null,points:[],onToast:d})});let o=e.querySelector(`#ac-open-ui-bundle`);o&&(o.onclick=()=>{c(()=>import(`./ui-bundle-sheet-B03g_9ii.js`).then(e=>e.openUiBundleSheet({onToast:d})),__vite__mapDeps([0,1,2,3,4,5]),import.meta.url).catch(e=>d(`界面更新面板打开失败：`+(e.message||``)))})}return{open:w,close:E,isOpen:g,selectTab:C}}function R({doc:e,stack:t,sheetId:n,onSubmit:r,onSuccess:i}){if(t.isOpen(n))return;let a=e.createElement(`div`);a.className=`mc-sheet-box`,a.innerHTML=`<div class="mc-sheet-band"><span>登录牛马旅行（团队账号）</span><button type="button" data-lg-close aria-label="关闭">×</button></div>
    <div class="mc-sheet-body">
      <div class="card fr-form" style="margin:0">
        <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
        <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
        <button class="pl-btn primary big" id="ad-login" type="button">登录</button>
        <div class="fr-err" id="ad-err"></div>
        <div class="fr-note">还没有账号？请联系组长在「设置 → 成员管理」里开通（本站不开放公开注册）。</div>
      </div>
    </div>`,t.open({id:n,modal:!0,el:a}),a.querySelector(`[data-lg-close]`).onclick=()=>t.close(n,`x`);let o=async()=>{let e=a.querySelector(`#ad-err`);e.textContent=``;let o=a.querySelector(`#ad-login`);o.disabled=!0;try{await r(a.querySelector(`#ad-user`).value.trim(),a.querySelector(`#ad-pass`).value),t.close(n,`ok`),await i()}catch(t){e.textContent=t.message,o.disabled=!1}};a.querySelector(`#ad-login`).onclick=o,a.querySelector(`#ad-pass`).onkeydown=e=>{e.key===`Enter`&&o()}}var z=`account-settings-sheet`,B=`account-login-sheet`;function V(i=null,c={}){let l=!1,u=[],d=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),u.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},f=i||document.getElementById(`account-app`),m=r(document),g=C();p();let _=a(),v=_?e():null,y=null,b,S=null,w=new URLSearchParams(window.location.search);async function T(){let t=(e()||{}).id||null;return(!y||b!==t)&&(y=await s(),b=t),y}function E(e){if(l)return;let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3200)}async function D(e,n){let r=await h(`/api/v1/auth/login`,{method:`POST`,body:{username:e,password:n},token:``});_=r.token,v=r.user,t(_,v),p()}async function O(){try{await h(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}_=``,v=null,n(),p(),M.close(`logout`),A.resetRemoteCaches(),A.renderShell(),A.loadLocalData()}function k(){R({doc:document,stack:m,sheetId:B,onSubmit:D,onSuccess:async()=>{await A.loadLocalData(),A.renderShell(),A.ensurePostsLoaded(!0),A.ensureAlbumsLoaded(!0)}})}let A=j({doc:document,appEl:f,stack:m,getMe:()=>v,ensureVisitRepo:T,getVisitRepo:()=>y,openDetailById:e=>S&&S.openById(e),onToast:E}),M=L({doc:document,stack:m,sheetId:z,aiClient:g,getMe:()=>v,setMe:e=>{v=e},getToken:()=>_,ensureVisitRepo:T,onProfileSaved:()=>A.renderShell(),onToast:E});d(f,`click`,async e=>{let t=e.target;if(t.closest(`#ac-out`)){await O();return}if(t.closest(`[data-open-login]`)){k();return}let n=t.closest(`[data-open-settings]`);if(n){M.open(n.dataset.openSettings);return}await A.handleClick(e)}),d(f,`change`,e=>{A.handleChange(e)});let N=(async()=>{if(_)try{v=(await h(`/api/v1/auth/me`)).user,t(_,v)}catch{n(),_=``,v=null}if(o().getAll().then(e=>{l||A.setPoints(e)}).catch(()=>{}),await T().catch(()=>{}),await A.loadLocalData(),S=x({visitRepo:y,isVisited:e=>{try{return!!(y&&y.getCheckins()&&y.getCheckins()[e.id])}catch{return!1}},onToggleVisit:async e=>{await(await T()).toggle(e),await A.loadLocalData()},onAfterSave:async()=>{await A.loadLocalData()}}),A.renderShell(),v&&(A.ensurePostsLoaded(),A.ensureAlbumsLoaded()),w.get(`view`)===`settings`||w.get(`tab`)===`appearance`){try{let e=new URL(window.location.href);e.searchParams.delete(`view`),e.searchParams.delete(`tab`),window.history.replaceState(null,``,e.pathname+e.search)}catch{}M.open(w.get(`tab`)===`appearance`?`appearance`:null)}})();return{ready:Promise.resolve(N),dispose(){if(!l){if(l=!0,M.close(`dispose`),m.isOpen(B)&&m.close(B,`dispose`),A.closeSheets(),A.destroy(),S){try{S.destroy()}catch{}S=null}for(let e of u.splice(0))try{e()}catch{}}}}}V(),m(),i();