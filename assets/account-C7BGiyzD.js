const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./note-fav-store-B-eAUkmi.js","./rolldown-runtime-hePW80VL.js","./http-DTsrTd-B.js","./app-chrome-Cqdlsg88.js","./local-db-DITV5ZAL.js","./place-schema-DDjN-RYf.js","./auth-session-CJzJMdg2.js","./facets-CIutFg6y.js","./place-validator-DFjr3E5s.js","./coords-BQvKtewE.js","./place-directory-Bcq1qneP.js","./app-chrome-C0_Zea5c.css","./ui-bundle-sheet-BLiUZBoV.js","./native-offline-service-C-qSnS40.js","./tile-grid-BsD3xyf1.js","./basemap-catalog-BgNjKOfO.js"])))=>i.map(i=>d[i]);
import{c as e,l as t,p as n,r,t as i}from"./app-chrome-Cqdlsg88.js";import{a,c as o,i as s,o as c,s as l}from"./auth-session-CJzJMdg2.js";import{t as u}from"./visit-repository-C13m8658.js";import{t as d}from"./place-directory-Bcq1qneP.js";import{a as f,r as p,t as m}from"./place-tile-CKhCOSUp.js";import{t as h}from"./ui-icons-D96r9klk.js";import{t as g}from"./runtime-vDgAcs9I.js";import{n as _}from"./http-DTsrTd-B.js";import{o as v}from"./photo-viewer-UtW1xgfO.js";import{d as y,f as b,h as x}from"./native-offline-service-C-qSnS40.js";import{t as S}from"./download-N_G8_O6T.js";import{t as C}from"./place-detail-opener-B-AoeNyd.js";/* empty css                  *//* empty css             */import{r as w,t as T}from"./note-card-ld2WJz70.js";import{d as E,s as D}from"./note-fav-store-B-eAUkmi.js";import{t as O}from"./ai-CcmBQXqX.js";import{n as k}from"./track-store-DUMgaaTp.js";import{t as A}from"./panel-DL9b8qcD.js";var j=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),M=e=>e===`public`?`公开`:e===`team`?`团队`:`私人`,N=e=>e===`private`?`team`:e===`team`?`public`:`private`;function P(e){if(!e)return``;if(typeof e==`number`&&Number.isFinite(e)){let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}.${String(t.getMonth()+1).padStart(2,`0`)}.${String(t.getDate()).padStart(2,`0`)}`}return String(e).slice(0,10).replace(/-/g,`.`)}function F(e,t,n){let r=[`private`,`team`,`public`].includes(e)?e:`private`,i=r===`public`?`globe`:r===`team`?`users`:`lock`;return`<button type="button" class="vis-badge is-${r}" ${t}="${j(n)}" data-cur-vis="${r}" title="当前：${M(r)}可见 · 点击切换私有/团队/公开" aria-label="可见性：${M(r)}，点击切换">${h(i,`vis-badge-ic`)}</button>`}function I({doc:e,appEl:t,stack:r,getMe:i,ensureVisitRepo:a,getVisitRepo:o,openDetailById:s,onToast:c}){let l=!1,u=D(()=>{!l&&d.tab===`note`&&W()}),d={tab:`note`,visFilter:`all`},g={note:`—`,album:`—`,track:0,visit:0},_={status:`idle`,items:[],total:0,err:``},y={status:`idle`,items:[],err:``},b={},x=new Map,S=[],C=new Map;async function O(){let e=o();try{b=(e||await a()).getCheckins()||{}}catch{b={}}g.visit=Object.keys(b).length;try{let e=i();S=(await(await k({userId:e&&e.id?e.id:null})).listSessions()).slice().reverse()}catch{S=[]}g.track=S.length;try{let e=o();if(e&&e.store&&typeof e.store.listPlaceRatings==`function`){let t=await e.store.listPlaceRatings();x=new Map((t||[]).map(e=>[e.placeId,e]))}}catch{x=new Map}l||(H(),W())}async function A(e=!1){if(i()&&_.status!==`loading`&&(e||_.status!==`ready`)){_.status=`loading`,d.tab===`note`&&W();try{let e=await E().listPosts({mine:1,limit:100});if(l)return;_.items=Array.isArray(e.posts)?e.posts:[],_.total=Number(e.total==null?_.items.length:e.total),_.status=`ready`,_.err=``,g.note=_.total,H(),d.tab===`note`&&W()}catch(e){if(l)return;_.status=_.items.length?`ready`:`error`,_.err=e&&e.message||`网络不可用`,H(),d.tab===`note`&&W()}}}let I=new Map,L=new Set;function R(n){let r=I.get(n);r&&r.thumbUrl&&t&&t.querySelectorAll(`[data-testid="works-visit"] [data-card-pid="${CSS.escape(n)}"] .pt-cover`).forEach(t=>{if(t.querySelector(`.pt-photo`))return;let n=e.createElement(`img`);n.className=`pt-photo is-ready`,n.src=r.thumbUrl,n.alt=``,n.loading=`lazy`,t.insertBefore(n,t.querySelector(`.pt-cat-chip`))})}function z(e){for(let t of e)I.has(t)&&R(t);let t=e.filter(e=>!L.has(e)).slice(0,200);t.length&&(t.forEach(e=>L.add(e)),v().placeSummaries(t).then(e=>{if(!l&&e&&e.covers)for(let[t,n]of Object.entries(e.covers))n&&n.thumbUrl&&(I.set(t,n),R(t))}).catch(()=>{}))}async function B(e=!1){if(i()&&y.status!==`loading`&&(e||y.status!==`ready`)){y.status=`loading`,d.tab===`album`&&W();try{let e=v(),t=[];try{t=(await e.listAlbums(`mine`)).albums||[]}catch{t=((await e.listAlbums()).albums||[]).filter(e=>e.mine!==!1)}if(l)return;y.items=t.filter(e=>e.mine!==!1),y.status=`ready`,y.err=``,g.album=y.items.length,H(),d.tab===`album`&&W()}catch(e){if(l)return;y.status=y.items.length?`ready`:`error`,y.err=e&&e.message||`网络不可用`,H(),d.tab===`album`&&W()}}}function V(){if(l||!t)return;let e=i(),n=e?e.display||e.username||`测绘员`:`本地测绘员`,r=(Array.from(String(n))[0]||`N`).toUpperCase();g.checkins=Object.keys(b||{}).length,g.track=S.length,e||(g.note=`—`,g.album=`—`);let a=(e,t)=>`<button type="button" class="ef-ds-stat${d.tab===e?` is-on`:``}" data-work-tab="${e}"><b data-stat="${e}">${g[e]}</b><span>${t}</span></button>`;t.innerHTML=`<div class="ac-page">
      <section class="ef-dossier">
        <span class="ef-ds-water" aria-hidden="true">FIELD</span>
        <div class="ef-ds-top">
          <span class="ef-ds-sync">${e?`云端档案 // 已登录`:`本机模式 // 离线可用`}</span>
          <div class="ef-ds-top-btns">
            ${e?`<button type="button" class="ef-ds-btn" id="ac-out">退出</button>`:`<button type="button" class="ef-ds-btn is-pri" data-open-login>登录</button>`}
            <button type="button" class="ef-ds-btn" data-open-settings="appearance" aria-label="打开设置">${h(`settings`)}<span>设置</span></button>
          </div>
        </div>
        <div class="ef-ds-idrow">
          <div class="ef-ds-avatar"><span>${j(r)}</span><i aria-hidden="true"></i></div>
          <div>
            <div class="ef-ds-name">${j(n)}<span class="ef-ds-role">${e?e.role===`admin`?`管理员`:`成员`:`游客`}</span></div>
            <div class="ef-ds-idline">${e?`ID // ${j(e.username)} · 作品默认私有，分享由你决定`:`数据仅保存在本机浏览器 · 登录后同步团队作品`}</div>
          </div>
        </div>
        <div class="ef-ds-stats" role="group" aria-label="个人作品统计">
          ${a(`note`,`笔记`)}${a(`visit`,`打卡`)}${a(`track`,`轨迹`)}${a(`album`,`相册`)}
        </div>
      </section>
      <div class="ac-quick3">
        ${e?`<button type="button" class="ac-q3" data-open-settings="mine">${h(`edit`)}<span>编辑资料</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${h(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${h(`db`)}<span>数据与备份</span></button>`:`<button type="button" class="ac-q3" data-open-login>${h(`user`)}<span>登录团队</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${h(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${h(`db`)}<span>本地备份</span></button>`}
      </div>
      <div class="ac-works-bar">
        <div class="text-tabs" role="group" aria-label="我的作品内容类型">
          ${[[`note`,`笔记`],[`album`,`相册`],[`track`,`轨迹`],[`visit`,`打卡`]].map(([e,t])=>`<button type="button" class="text-tab${d.tab===e?` is-on`:``}" data-work-tab="${e}" aria-pressed="${d.tab===e}">${t}</button>`).join(``)}
        </div>
        ${e&&(d.tab===`note`||d.tab===`album`)?`<select class="ac-vis-filter" id="ac-vis-filter" aria-label="按可见性筛选作品">
          <option value="all"${d.visFilter===`all`?` selected`:``}>全部可见性</option>
          <option value="public"${d.visFilter===`public`?` selected`:``}>仅公开</option>
          <option value="team"${d.visFilter===`team`?` selected`:``}>仅团队</option>
          <option value="private"${d.visFilter===`private`?` selected`:``}>仅私有</option>
        </select>`:``}
      </div>
      <div id="ac-works"></div>
    </div>`,m(t),W()}function H(){if(t){for(let e of[`note`,`visit`,`track`,`album`]){let n=t.querySelector(`[data-stat="${e}"]`);n&&(n.textContent=String(g[e]))}t.querySelectorAll(`.ef-ds-stat`).forEach(e=>e.classList.toggle(`is-on`,e.dataset.workTab===d.tab))}}function U(e){let t=e===`note`;return`<div class="ac-empty">
      <div class="ac-empty-title">${t?`登录后查看你的云端笔记与心得`:`登录后同步你的团队相册`}</div>
      <p>不会自动弹出登录框。你本机的打卡与轨迹已保存在这台设备上，可直接查看；点下方按钮由你主动登录。</p>
      <div class="ac-btn-row">
        <button type="button" class="pl-btn primary" data-open-login>登录团队账号</button>
        <button type="button" class="pl-btn" data-work-tab="${t?`visit`:`track`}">查看本机${t?`打卡`:`轨迹`}</button>
      </div>
    </div>`}function W(){let e=t&&t.querySelector(`#ac-works`);if(!e)return;H();let n=i();if(d.tab===`track`){if(!S.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">本机还没有轨迹记录</div><p>可在地图页「GPX 工具箱」导入 GPX，或在 App 内用原生跑步记录。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去导入 GPX</a></div></div>`;return}e.innerHTML=`<div class="feed-2col" data-testid="works-track">${S.map(e=>{let t=e.summary&&Number.isFinite(e.summary.distanceM)?(e.summary.distanceM/1e3).toFixed(2)+` km`:`里程未知`,n=P(e.startMs||e.createdAtMs);return`<article class="place-tile" data-track-open="${j(e.id)}" style="cursor:pointer">
          ${f(e)}
          <div class="pt-body"><div class="pt-name">${j(e.title||`未命名轨迹`)}</div><div class="pt-foot"><span>${t}</span><span>${j(n)}</span></div></div>
        </article>`}).join(``)}</div>`;return}if(d.tab===`visit`){let n=Object.keys(b||{});if(!n.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">还没有打卡记录</div><p>去地图点点圆针，或在「点位」库里勾选你的足迹。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html" style="text-decoration:none;display:inline-flex;align-items:center">去地图打卡</a></div></div>`;return}let r=n.map(e=>({id:e,info:b[e]||{},p:C.get(e)})).filter(e=>e.p);e.innerHTML=`<div class="feed-2col" data-testid="works-visit">${r.map(({id:e,info:t,p:n})=>{let r=x.get(e),i=r&&(r.overall!=null||r.dims&&Object.keys(r.dims).length)?`我的评分 ${r.overall==null?``:r.overall}`:`未评米其林`;return p({...n,done:!0,highlight:t.note||n.highlight||n.type},{coverThumbUrl:``,badgeText:r&&r.overall!=null?`我的评分 ${r.overall}`:n.type||`打卡`,footLeft:`打卡 ${P(t.last||t.date||t.createdAt)}`,footRightHtml:`<span class="stamp">${j(i.slice(0,10))}</span>`})}).join(``)}</div><div class="ac-work-tip">点击打卡卡片可原地打开点位详情（含平台分与我的私人米其林翻页卡）。</div>`,m(t),z(r.map(e=>e.id));return}if(!n){e.innerHTML=U(d.tab);return}if(d.tab===`note`){_.status===`idle`&&A();let t=_.items.filter(e=>d.visFilter===`all`||e.visibility===d.visFilter),n=_.err?`<div class="ac-banner">云端笔记暂未刷新（${j(_.err)}）。当前为已缓存内容，联网后可点重试。</div>`:``;if(!t.length){e.innerHTML=n+`<div class="ac-empty"><div class="ac-empty-title">${_.status===`loading`?`正在加载你的笔记…`:`当前筛选下没有笔记`}</div><p>在地图点位详情或「笔记与心得」页写下的心得会出现在这里。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-posts>重新加载</button><a class="pl-btn primary" href="./notes.html" style="text-decoration:none;display:inline-flex;align-items:center">去写心得</a></div></div>`;return}let r=[[],[]];t.forEach((e,t)=>r[t%2].push(e));let a=e=>{let t=e.pointId?C.get(e.pointId):null;return T(e,{extraClass:`ac-memo-card`,rootAttrs:`data-note-open="${j(e.id)}" data-note-card="${j(e.id)}" data-point-id="${j(e.pointId||``)}"`,badgeHtml:F(e.visibility,`data-note-vis`,e.id),pointName:t?t.name:``,pointLink:!1,showFav:!0,authorName:e.author||i()&&(i().display||i().username)||`我`})};e.innerHTML=n+`<div class="xhs-waterfall" data-testid="works-note"><div class="xhs-col">${r[0].map(a).join(``)}</div><div class="xhs-col">${r[1].map(a).join(``)}</div></div><div class="ac-work-tip">右上角角标可直接切换 私有 → 团队 → 公开；点卡片全屏阅读与编辑笔记全文。</div>`;return}y.status===`idle`&&B();let r=y.items.filter(e=>d.visFilter===`all`||(e.visibility||`private`)===d.visFilter),a=y.err?`<div class="ac-banner">相册列表暂未刷新（${j(y.err)}）。联网后可点重试。</div>`:``;if(!r.length){e.innerHTML=a+`<div class="ac-empty"><div class="ac-empty-title">${y.status===`loading`?`正在加载你的相册…`:`还没有你的相册`}</div><p>去相册页上传旅行照片或创建相册，回来这里就是你的作品墙。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-albums>重新加载</button><a class="pl-btn primary" href="./album.html" style="text-decoration:none;display:inline-flex;align-items:center">去相册页</a></div></div>`;return}e.innerHTML=a+`<div class="feed-2col" data-testid="works-album">${r.map(e=>`
      <article class="ac-album-card" data-album-open="${j(e.id)}">
        <div class="ac-album-cover" data-coat="culture-memorial">
          <div class="pt-cover" style="position:absolute;inset:0;border:0">
            <svg class="pt-draft-svg" viewBox="0 0 180 112" aria-hidden="true"><rect class="pt-bg" width="180" height="112"/><path class="pt-grid" d="M30 0V112M60 0V112M90 0V112M120 0V112M150 0V112M0 28H180M0 56H180M0 84H180"/><rect class="pt-topbar" width="180" height="5"/></svg>
            ${e.coverThumbUrl?`<img class="pt-photo" src="${j(e.coverThumbUrl)}" alt="${j(e.title)}" loading="lazy" />`:``}
          </div>
          <span class="ac-memo-vis">${F(e.visibility||`private`,`data-album-vis`,e.id)}</span>
        </div>
        <div class="pt-body">
          <div class="pt-name">${j(e.title)}</div>
          <div class="pt-foot"><span>${e.count||0} 张照片</span><span>${M(e.visibility)}</span></div>
        </div>
      </article>`).join(``)}</div><div class="ac-work-tip">按「相册封面」成卡，不按单张照片刷屏；点右上角角标可直接切换相册可见性。</div>`,m(e)}function G(e){w({post:e,me:i(),points:[...C.values()],onToast:c,onChanged:e=>{if(e){if(e.type===`delete`)_.items=_.items.filter(t=>t.id!==e.id),_.total=Math.max(0,(_.total||_.items.length)-1),g.note=_.items.length,H(),W();else if(e.type===`vis`||e.type===`update`){let t=_.items.findIndex(t=>t.id===e.post.id);t>=0&&(_.items[t]={..._.items[t],...e.post}),W()}}}})}function K(t){let n=S.find(e=>e.id===t);if(!n)return;let i=n.summary&&Number.isFinite(n.summary.distanceM)?(n.summary.distanceM/1e3).toFixed(2)+` km`:`—`,a=e.createElement(`div`);a.className=`mc-sheet-box`,a.innerHTML=`<div class="mc-sheet-band"><span>轨迹详情</span><button type="button" data-tr-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div style="font-size:16px;font-weight:800">${j(n.title||`未命名轨迹`)}</div>
        <div class="fr-note">里程 ${i} · 日期 ${j(P(n.startMs||n.createdAtMs))} · 来源 ${j(n.source||`gpx`)}</div>
        <a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去地图 GPX 工具箱回放/管理</a>
      </div>`,a.querySelector(`[data-tr-close]`).onclick=()=>r.close(`account-track-sheet`,`x`),r.open({id:`account-track-sheet`,modal:!0,el:a})}async function q(e){let t=e.target,r=t&&t.closest?t.closest(`[data-fav-note]`):null;if(r)return e&&e.stopPropagation&&e.stopPropagation(),n(()=>import(`./note-fav-store-B-eAUkmi.js`).then(e=>e.i).then(e=>e.toggleFavoriteNote(r.getAttribute(`data-fav-note`))),__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11]),import.meta.url).catch(()=>{}),!0;let a=t.closest(`[data-note-vis]`);if(a){e.stopPropagation();let t=a.dataset.noteVis,n=_.items.find(e=>e.id===t);if(!n)return!0;let r=N(n.visibility),i=n.visibility;n.visibility=r,W();try{await E().updatePost(t,{visibility:r}),c(`笔记已设为「${M(r)}」`)}catch(e){n.visibility=i,W(),c(`可见性修改失败：`+e.message)}return!0}let o=t.closest(`[data-album-vis]`);if(o){e.stopPropagation();let t=o.dataset.albumVis,n=y.items.find(e=>e.id===t);if(!n)return!0;let r=N(n.visibility||`private`);if(r===`public`&&!confirm(`公开后任何人无需登录即可查看该相册内公开照片（精确 GPS 默认仍隐藏），确认设为公开？`))return!0;let i=n.visibility;n.visibility=r,W();try{await v().updateAlbum(t,{visibility:r}),c(`相册已设为「${M(r)}」`)}catch(e){n.visibility=i,W(),c(`相册可见性修改失败：`+e.message)}return!0}let l=t.closest(`[data-work-tab]`);if(l)return d.tab=l.dataset.workTab,d.visFilter=`all`,V(),i()&&d.tab===`note`&&A(),i()&&d.tab===`album`&&B(),!0;if(t.closest(`[data-retry-posts]`))return A(!0),!0;if(t.closest(`[data-retry-albums]`))return B(!0),!0;let u=t.closest(`[data-note-open]`);if(u){let e=_.items.find(e=>e.id===u.dataset.noteOpen);return e&&G(e),!0}let f=t.closest(`[data-album-open]`);if(f)return window.location.href=`./album.html?open=`+encodeURIComponent(f.dataset.albumOpen),!0;let p=t.closest(`[data-track-open]`);if(p)return K(p.dataset.trackOpen),!0;let m=t.closest(`#ac-works .place-tile`);if(m&&s&&d.tab===`visit`){let e=m.getAttribute(`data-card-pid`);return e&&s(e),!0}return!1}function J(e){return e.target&&e.target.id===`ac-vis-filter`?(d.visFilter=e.target.value,W(),!0):!1}return{loadLocalData:O,ensurePostsLoaded:A,ensureAlbumsLoaded:B,renderShell:V,renderWorks:W,handleClick:q,handleChange:J,setPoints(e){C=new Map((e||[]).map(e=>[e.id,e])),l||W()},resetRemoteCaches(){_.items=[],_.total=0,_.status=`idle`,_.err=``,y.items=[],y.status=`idle`,y.err=``},closeSheets(){r.isOpen(`account-text-sheet`)&&r.close(`account-text-sheet`,`dispose`),r.isOpen(`account-track-sheet`)&&r.close(`account-track-sheet`,`dispose`)},destroy(){l=!0;try{u()}catch{}}}}var L=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function R(e=12){let t=new Uint8Array(e);return crypto.getRandomValues(t),[...t].map(e=>`abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789`[e%55]).join(``)}async function z(e,{getMe:t,onToast:n,onCredentials:r}){if(e){t(),e.innerHTML=`<div class="pl-empty">加载成员中…</div>`;try{(await _(`/api/v1/users`)).users}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${L(t.message)}</div>`;return}e.isConnected&&t()&&(i=>{let a=t();a&&(e.innerHTML=`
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
              <b>${L(e.username)}</b> <span class="fr-note">${L(e.display&&e.display!==e.username?`· `+e.display:``)}</span>
              <div class="fr-note">${e.role===`admin`?`管理员`:`成员`} · ${e.disabled?`已停用`:`正常`} · 帖子 ${e.postCount||0}</div>
            </div>
            <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
              <button class="pl-btn small" type="button" data-reset="${L(e.id)}" data-name="${L(e.username)}">重置密码</button>
              <button class="pl-btn small" type="button" data-role="${L(e.id)}" data-next="${e.role===`admin`?`member`:`admin`}">${e.role===`admin`?`取消管理员`:`设为管理员`}</button>
              ${e.id===a.id?``:`<button class="pl-btn small" type="button" data-dis="${L(e.id)}" data-next="${+!e.disabled}">${e.disabled?`启用`:`停用`}</button>`}
              ${e.id===a.id?``:`<button class="pl-btn small danger" type="button" data-del="${L(e.id)}" data-name="${L(e.username)}">删除</button>`}
            </div>
          </div>`).join(``)}
      </div>`,e.querySelector(`#nw-gen`).onclick=()=>{e.querySelector(`#nw-pass`).value=R(12)},e.querySelector(`#nw-create`).onclick=async()=>{let t=e.querySelector(`#nw-user`).value.trim(),i=e.querySelector(`#nw-pass`).value,a=e.querySelector(`#nw-display`).value.trim(),o=e.querySelector(`#nw-role`).value;try{await _(`/api/v1/users`,{method:`POST`,body:{username:t,password:i,display:a,role:o}}),r(`已创建成员 <b>${L(t)}</b>，初始密码 <b>${L(i)}</b>（请复制发给同伴，首次登录后建议改密）`)}catch(e){n(`创建失败：`+e.message)}},e.querySelectorAll(`[data-reset]`).forEach(e=>{e.onclick=async()=>{let t=prompt(`为 ${e.dataset.name} 设置新密码（至少 8 位）：`,R(12));if(t)try{await _(`/api/v1/users/${e.dataset.reset}`,{method:`PATCH`,body:{password:t}}),r(`<b>${L(e.dataset.name)}</b> 的密码已重置为：<b>${L(t)}</b>（请复制发给本人）`)}catch(e){n(`重置失败：`+e.message)}}}),e.querySelectorAll(`[data-role]`).forEach(i=>{i.onclick=async()=>{let a=i.dataset.next;if(a!==`member`||confirm(`取消该账号的管理员权限？`))try{await _(`/api/v1/users/${i.dataset.role}`,{method:`PATCH`,body:{role:a}}),await z(e,{getMe:t,onToast:n,onCredentials:r}),n(`角色已更新`)}catch(e){n(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-dis]`).forEach(i=>{i.onclick=async()=>{let a=i.dataset.next===`1`;if(!a||confirm(`停用该成员？其当前登录会立即失效。`))try{await _(`/api/v1/users/${i.dataset.dis}`,{method:`PATCH`,body:{disabled:a}}),await z(e,{getMe:t,onToast:n,onCredentials:r}),n(a?`已停用`:`已启用`)}catch(e){n(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-del]`).forEach(i=>{i.onclick=async()=>{if(confirm(`确定删除成员「${i.dataset.name}」？其发布的所有帖子也会一并删除，不可恢复。`))try{await _(`/api/v1/users/${i.dataset.del}`,{method:`DELETE`}),await z(e,{getMe:t,onToast:n,onCredentials:r}),n(`成员及其帖子已删除`)}catch(e){n(`删除失败：`+e.message)}}}))})(list)}}async function B(e,{onToast:t}){if(!e)return;e.innerHTML=`<div class="pl-empty">加载照片库存储状态中…</div>`;let n=null;try{n=await _(`/api/v1/admin/photo-storage`)}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${L(t.message)}</div>`;return}if(!e.isConnected)return;let r=e=>(Number(e||0)/1073741824).toFixed(1)+` GB`,i=e=>(Number(e||0)/1048576).toFixed(0)+` MB`,a=n.diskFreeBytes&&n.diskFreeBytes<n.diskWarnBytes;e.innerHTML=`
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
    </div>`,e.querySelector(`#photo-gc-btn`).onclick=async()=>{let n=e.querySelector(`#photo-gc-msg`);n.textContent=`正在清理…`;try{n.textContent=`清理完成：本次回收无引用残留文件 ${(await _(`/api/v1/admin/photo-gc`,{method:`POST`,body:{}})).removedFiles} 个。`,t(`残留文件清理完成`)}catch(e){n.textContent=`清理失败：`+e.message}},e.querySelector(`#bk-now-btn`).onclick=async()=>{let n=e.querySelector(`#bk-now-msg`);n.textContent=`正在生成一致性备份…`;try{let e=await _(`/api/v1/admin/backup`,{method:`POST`,body:{}});n.textContent=`已生成备份文件 ${e.file}（${(e.sizeBytes/1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`,t(`手动备份完成`)}catch(e){n.textContent=`备份失败：`+e.message}}}var V=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function H({doc:e,stack:t,sheetId:i,aiClient:a,getMe:s,setMe:c,getToken:u,ensureVisitRepo:d,onProfileSaved:f,onToast:p}){let m=null,h=`appearance`,g=``;function v(){return t.isOpen(i)}function C(){return m?m.querySelector(`#ac-body`):null}function w(){let e=s();if(!e)return[[`appearance`,`外观`],[`ai`,`AI`],[`data`,`数据`]];let t=[[`mine`,`资料`],[`appearance`,`外观`],[`ai`,`AI`],[`data`,`数据`]];return e.role===`admin`&&(t.push([`members`,`成员`]),t.push([`system`,`系统`])),t}function T(e){if(!m)return;let t=w();t.some(([t])=>t===e)||(e=t[0][0]),h=e;let n=m.querySelector(`.ac-set-tabs`);n&&(n.innerHTML=`<div class="text-tabs" style="border-bottom:0">${t.map(([t,n])=>`<button type="button" class="text-tab${e===t?` is-on`:``}" data-set-tab="${t}">${n}</button>`).join(``)}</div>`);let r=C();r&&(e===`mine`?k():e===`appearance`?O():e===`ai`?j():e===`data`?P():e===`members`?z(r,{getMe:s,onToast:p,onCredentials:e=>{g=e,v()&&T(`members`)}}).then(()=>{if(!g)return;let e=C();e&&e.insertAdjacentHTML(`afterbegin`,`<div class="ac-banner">${g}</div>`),g=``}):e===`system`&&B(r,{onToast:p}))}function E(n=null){if(v()){n&&T(n);return}let r=e.createElement(`div`);r.className=`ac-set-sheet`,m=r,h=n||w()[0][0],r.innerHTML=`<div class="ac-set-band">
        <button type="button" class="ac-set-back" data-set-close aria-label="返回我的" title="返回"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 5 8 12 15 19"/></svg></button>
        <span class="ac-set-title">设置</span>
        <button type="button" class="ac-set-back ac-set-x" data-set-close aria-label="关闭设置" title="关闭"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>
      </div>
      <div class="ac-set-tabs"></div>
      <div id="ac-body" class="ac-set-body"></div>`,t.open({id:i,modal:!0,el:r,onClose:()=>{m===r&&(m=null)}}),r.addEventListener(`click`,e=>{if(e.target.closest(`[data-set-close]`)){t.close(i,`back`);return}let n=e.target.closest(`[data-set-tab]`);n&&T(n.dataset.setTab)}),T(h)}function D(e=`close`){t.isOpen(i)&&t.close(i,e)}function O(){let e=C();e&&(e.innerHTML=`<div class="ef-account-panel" id="ac-theme-host"></div>`,A(e.querySelector(`#ac-theme-host`)))}function k(){let e=C(),t=s();e&&t&&(e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${V(t.username)}</b> · 角色：${t.role===`admin`?`管理员`:`成员`}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${V(t.display||``)}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save" type="button">保存昵称</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save" type="button">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>`,e.querySelector(`#pf-save`).onclick=async()=>{let t=e.querySelector(`#pf-display`).value.trim();if(!t)return p(`昵称不能为空`);try{let e=await _(`/api/v1/auth/me`,{method:`PATCH`,body:{display:t}});c(e.user),l(u(),e.user),p(`昵称已更新`),f&&f(),k()}catch(e){p(`保存失败：`+e.message)}},e.querySelector(`#pw-save`).onclick=async()=>{let t=e.querySelector(`#pw-old`).value,n=e.querySelector(`#pw-new`).value;if(n.length<8)return p(`新密码至少 8 位`);try{await _(`/api/v1/auth/password`,{method:`POST`,body:{oldPassword:t,newPassword:n}}),e.querySelector(`#pw-old`).value=``,e.querySelector(`#pw-new`).value=``,p(`密码已修改，其他设备已退出登录`)}catch(e){p(`修改失败：`+e.message)}})}function j(){let e=C();if(!e)return;let t=a.custom;e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions" value="${V(t.endpoint||``)}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${V(t.model||``)}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${V(t.key||``)}"></label>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save" type="button">保存到本机</button>
          <button class="pl-btn small" id="ai-test" type="button">测试连接</button>
          <button class="pl-btn small danger" id="ai-clear" type="button">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>`,e.querySelector(`#ai-save`).onclick=()=>{let t=e.querySelector(`#ai-ep`).value.trim();if(t&&!/^https?:\/\//i.test(t))return p(`Endpoint 需以 https:// 开头`);a.custom={endpoint:t,model:e.querySelector(`#ai-model`).value.trim(),key:e.querySelector(`#ai-key`).value.trim()},p(t?`已保存到本机浏览器`:`已清空自定义配置`)},e.querySelector(`#ai-clear`).onclick=()=>{confirm(`清除本机浏览器里保存的自定义 AI 配置与 Key？`)&&(a.clearCustom(),p(`已清除本机已存 Key`),j())},e.querySelector(`#ai-test`).onclick=async()=>{let t=e.querySelector(`#ai-test`),n=e.querySelector(`#ai-msg`),r=e.querySelector(`#ai-ep`).value.trim(),i=e.querySelector(`#ai-key`).value.trim(),a=e.querySelector(`#ai-model`).value.trim();if(!r||!/^https?:\/\//i.test(r)){n.textContent=`请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）`;return}if(!a){n.textContent=`请填写模型名`;return}t.disabled=!0,n.textContent=`测试中（浏览器直连你的接口）…`;let o=Date.now();try{let e=await fetch(r,{method:`POST`,headers:{"Content-Type":`application/json`,...i?{Authorization:`Bearer ${i}`}:{}},body:JSON.stringify({model:a,max_tokens:16,messages:[{role:`user`,content:`请只回复两个字：正常`}]})}),t=await e.json().catch(()=>({}));if(!e.ok)throw Error(t&&t.error&&t.error.message||t&&t.error||`HTTP ${e.status}`);let s=t&&t.choices&&t.choices[0]&&t.choices[0].message&&t.choices[0].message.content||`（无文本输出）`;n.textContent=`连接正常 · 耗时 ${((Date.now()-o)/1e3).toFixed(1)}s · 回复：${String(s).slice(0,60)}`}catch(e){n.textContent=`测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`}finally{t.disabled=!1}}}async function M(){try{let e=await d(),t=await e.store.exportAll(),n=new Date().toISOString().slice(0,10);await S(`niuma-backup-${n}.json`,JSON.stringify(t,null,2),`application/json`),e.store.setMeta&&await e.store.setMeta(`backup:lastExportAt`,Date.now()).catch(()=>{}),p(`已导出全量备份 JSON（含打卡、行程、轨迹、偏好）`)}catch(e){p(`导出失败：`+(e.message||`未知错误`))}}async function N(e){if(e)try{let t=await e.text(),n=JSON.parse(t);if(!n||!Array.isArray(n.trips)||!Array.isArray(n.visits)){p(`备份文件格式不正确（缺少 trips / visits 数据）`);return}if(!globalThis.confirm(`将把备份中的行程、打卡、轨迹与评分合并恢复到本机（本机已有较新记录不会被覆盖，已登录成员会自动排队上云同步）。是否继续？`))return;let r=await(await d()).store.importAll(n,{mode:`merge`});if(!r||r.ok===!1){p(`恢复失败：`+(r&&r.error||`备份校验未通过`));return}p(`恢复完成：新增行程 ${r.added||0}、打卡 ${r.visitsAdded||0}、轨迹 ${r.tracksImported||0}（重复与冲突项已保留不覆盖）`)}catch(e){p(`备份导入失败：`+(e.message||`文件不是有效 JSON`))}}function P(){let e=C();if(!e)return;let t=y(),i=b();e.innerHTML=`
      ${t||i?`<div class="card fr-form">
        <div class="ad-sec-title">App 离线与界面</div>
        <div class="fr-note">本机版 App 前端已内置在安装包中，飞行模式也能打开地图。离线瓦片包支持高德/腾讯/天地图/OSM/Esri 自选范围缓存；界面更新包可手动下载新界面并带回滚保护。</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          ${t?`<button class="pl-btn primary" id="ac-open-offline-packs" type="button">离线地图与缓存表盘</button>`:``}
          ${i?`<button class="pl-btn" id="ac-open-ui-bundle" type="button">界面资源更新包</button>`:``}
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
      </div>
      <details class="card fr-form" id="ac-about-details">
        <summary class="ad-sec-title" data-about-summary>关于与备案</summary>
        <div style="margin-top:var(--sp-2);display:flex;flex-direction:column;gap:var(--sp-2)">
          <div class="fr-note" data-about-version>版本信息读取中…</div>
          <div class="fr-note">代码许可 MIT · 数据许可 CC BY-NC-SA 4.0 · 内容许可 CC BY 4.0；照片版权归上传者所有。</div>
          <div class="fr-note" data-about-icp-row style="display:none">ICP 备案号：<a data-about-icp href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer"></a></div>
        </div>
      </details>`;let a=e.querySelector(`[data-about-version]`);o(`NativeShell`,`getRuntimeInfo`,{}).then(e=>{a&&e&&e.versionName?a.textContent=`App 版本：v${e.versionName}（build ${e.versionCode}）· 本地包内置界面`:a&&(a.textContent=`牛马打工人的旅行笔记 · 网页版`)}).catch(()=>{a&&(a.textContent=`牛马打工人的旅行笔记`)}),r().then(t=>{let n=e.querySelector(`[data-about-icp-row]`),r=e.querySelector(`[data-about-icp]`);t&&t.icp&&n&&r&&(r.textContent=t.icp,n.style.display=``)}),e.querySelector(`#ac-export-json`).onclick=()=>void M();let s=e.querySelector(`#ac-import-json`),c=e.querySelector(`#ac-import-file`);s&&c&&(s.onclick=()=>c.click(),c.onchange=()=>{let e=c.files&&c.files[0];c.value=``,N(e)});let l=e.querySelector(`#ac-open-offline-packs`);l&&(l.onclick=()=>{x({map:null,points:[],onToast:p})});let u=e.querySelector(`#ac-open-ui-bundle`);u&&(u.onclick=()=>{n(()=>import(`./ui-bundle-sheet-BLiUZBoV.js`).then(e=>e.openUiBundleSheet({onToast:p})),__vite__mapDeps([12,3,1,4,5,6,7,8,9,10,11,13,14,15]),import.meta.url).catch(e=>p(`界面更新面板打开失败：`+(e.message||``)))})}return{open:E,close:D,isOpen:v,selectTab:T}}function U({doc:e,stack:t,sheetId:n,onSubmit:r,onSuccess:i}){if(t.isOpen(n))return;let a=e.createElement(`div`);a.className=`mc-sheet-box`,a.innerHTML=`<div class="mc-sheet-band"><span>登录牛马旅行（团队账号）</span><button type="button" data-lg-close aria-label="关闭">×</button></div>
    <div class="mc-sheet-body">
      <div class="card fr-form" style="margin:0">
        <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
        <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
        <button class="pl-btn primary big" id="ad-login" type="button">登录</button>
        <div class="fr-err" id="ad-err"></div>
        <div class="fr-note">还没有账号？请联系组长在「设置 → 成员管理」里开通（本站不开放公开注册）。</div>
      </div>
    </div>`,t.open({id:n,modal:!0,el:a}),a.querySelector(`[data-lg-close]`).onclick=()=>t.close(n,`x`);let o=async()=>{let e=a.querySelector(`#ad-err`);e.textContent=``;let o=a.querySelector(`#ad-login`);o.disabled=!0;try{await r(a.querySelector(`#ad-user`).value.trim(),a.querySelector(`#ad-pass`).value),t.close(n,`ok`),await i()}catch(t){e.textContent=t.message,o.disabled=!1}};a.querySelector(`#ad-login`).onclick=o,a.querySelector(`#ad-pass`).onkeydown=e=>{e.key===`Enter`&&o()}}var W=`account-settings-sheet`,G=`account-login-sheet`;function K(e=null,n={}){let r=!1,i=[],o=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),i.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},f=e||document.getElementById(`account-app`),p=t(document),m=O();g();let h=a(),v=h?c():null,y=null,b,x=null,S=new URLSearchParams(window.location.search);async function w(){let e=(c()||{}).id||null;return(!y||b!==e)&&(y=await u(),b=e),y}function T(e){if(r)return;let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3200)}async function E(e,t){let n=await _(`/api/v1/auth/login`,{method:`POST`,body:{username:e,password:t},token:``});h=n.token,v=n.user,l(h,v),g()}async function D(){try{await _(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}h=``,v=null,s(),g(),j.close(`logout`),A.resetRemoteCaches(),A.renderShell(),A.loadLocalData()}function k(){U({doc:document,stack:p,sheetId:G,onSubmit:E,onSuccess:async()=>{await A.loadLocalData(),A.renderShell(),A.ensurePostsLoaded(!0),A.ensureAlbumsLoaded(!0)}})}let A=I({doc:document,appEl:f,stack:p,getMe:()=>v,ensureVisitRepo:w,getVisitRepo:()=>y,openDetailById:e=>x&&x.openById(e),onToast:T}),j=H({doc:document,stack:p,sheetId:W,aiClient:m,getMe:()=>v,setMe:e=>{v=e},getToken:()=>h,ensureVisitRepo:w,onProfileSaved:()=>A.renderShell(),onToast:T});o(f,`click`,async e=>{let t=e.target;if(t.closest(`#ac-out`)){await D();return}if(t.closest(`[data-open-login]`)){k();return}let n=t.closest(`[data-open-settings]`);if(n){j.open(n.dataset.openSettings);return}await A.handleClick(e)}),o(f,`change`,e=>{A.handleChange(e)});let M=(async()=>{if(h)try{v=(await _(`/api/v1/auth/me`)).user,l(h,v)}catch{s(),h=``,v=null}if(d().getAll().then(e=>{r||A.setPoints(e)}).catch(()=>{}),await w().catch(()=>{}),await A.loadLocalData(),x=C({visitRepo:y,isVisited:e=>{try{return!!(y&&y.getCheckins()&&y.getCheckins()[e.id])}catch{return!1}},onToggleVisit:async e=>{await(await w()).toggle(e),await A.loadLocalData()},onAfterSave:async()=>{await A.loadLocalData()}}),A.renderShell(),v&&(A.ensurePostsLoaded(),A.ensureAlbumsLoaded()),S.get(`view`)===`settings`||S.get(`tab`)===`appearance`){try{let e=new URL(window.location.href);e.searchParams.delete(`view`),e.searchParams.delete(`tab`),window.history.replaceState(null,``,e.pathname+e.search)}catch{}j.open(S.get(`tab`)===`appearance`?`appearance`:null)}})();return{ready:Promise.resolve(M),dispose(){if(!r){if(r=!0,j.close(`dispose`),p.isOpen(G)&&p.close(G,`dispose`),A.closeSheets(),A.destroy(),x){try{x.destroy()}catch{}x=null}for(let e of i.splice(0))try{e()}catch{}}}}}var q=K();i({nav:!0,icp:!0,ready:q.ready,containerSelector:`#account-app`}),e();