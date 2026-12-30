import{c as e,l as t,s as n,t as r,u as i}from"./sw-register-C2LFjkNu.js";import{t as a}from"./place-directory-Demu3NWU.js";import{t as o}from"./visit-repository-D_z1pVkp.js";import{a as s,o as c,r as l,t as u}from"./place-tile-DVZ3ihwJ.js";import{t as d}from"./runtime-CMT8ZOn1.js";import{i as f,t as p}from"./app-nav-DBl3eOQB.js";import{n as m}from"./http-1mM5ztdN.js";import{t as h}from"./photos-B-wyvFAe.js";import{n as g,r as _,t as v}from"./download-CQKI2-55.js";import{t as y}from"./place-detail-opener-r_S2h7j8.js";/* empty css                  *//* empty css             *//* empty css                    */import{t as b}from"./posts-CIyMDZbz.js";import{t as x}from"./ai-CTGkifbz.js";import{n as S}from"./track-store-DoXEqbIs.js";import{t as C}from"./panel-OdfFNI2d.js";var w=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),T=e=>e===`public`?`公开`:e===`team`?`团队`:`私人`,E=e=>e===`private`?`team`:e===`team`?`public`:`private`;function D(e){if(!e)return``;if(typeof e==`number`&&Number.isFinite(e)){let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}.${String(t.getMonth()+1).padStart(2,`0`)}.${String(t.getDate()).padStart(2,`0`)}`}return String(e).slice(0,10).replace(/-/g,`.`)}function O(e,t,n){let r=[`private`,`team`,`public`].includes(e)?e:`private`,i=r===`public`?`globe`:r===`team`?`users`:`lock`;return`<button type="button" class="vis-badge is-${r}" ${t}="${w(n)}" data-cur-vis="${r}" title="当前：${T(r)}可见 · 点击切换私有/团队/公开" aria-label="可见性：${T(r)}，点击切换">${c(i,`vis-badge-ic`)}</button>`}function k({doc:e,appEl:t,stack:n,getMe:r,ensureVisitRepo:i,getVisitRepo:a,openDetailById:o,onToast:d}){let f=!1,p={tab:`note`,visFilter:`all`},m={note:`—`,album:`—`,track:0,visit:0},g={status:`idle`,items:[],total:0,err:``},_={status:`idle`,items:[],err:``},v={},y=new Map,x=[],C=new Map;async function k(){let e=a();try{v=(e||await i()).getCheckins()||{}}catch{v={}}m.visit=Object.keys(v).length;try{let e=r();x=(await(await S({userId:e&&e.id?e.id:null})).listSessions()).slice().reverse()}catch{x=[]}m.track=x.length;try{let e=a();if(e&&e.store&&typeof e.store.listPlaceRatings==`function`){let t=await e.store.listPlaceRatings();y=new Map((t||[]).map(e=>[e.placeId,e]))}}catch{y=new Map}f||(L(),z())}async function A(e=!1){if(r()&&g.status!==`loading`&&(e||g.status!==`ready`)){g.status=`loading`,p.tab===`note`&&z();try{let e=await b().listPosts({mine:1,limit:100});if(f)return;g.items=Array.isArray(e.posts)?e.posts:[],g.total=Number(e.total==null?g.items.length:e.total),g.status=`ready`,g.err=``,m.note=g.total,L(),p.tab===`note`&&z()}catch(e){if(f)return;g.status=g.items.length?`ready`:`error`,g.err=e&&e.message||`网络不可用`,L(),p.tab===`note`&&z()}}}let j=new Map,M=new Set;function N(n){let r=j.get(n);r&&r.thumbUrl&&t&&t.querySelectorAll(`[data-testid="works-visit"] [data-card-pid="${CSS.escape(n)}"] .pt-cover`).forEach(t=>{if(t.querySelector(`.pt-photo`))return;let n=e.createElement(`img`);n.className=`pt-photo is-ready`,n.src=r.thumbUrl,n.alt=``,n.loading=`lazy`,t.insertBefore(n,t.querySelector(`.pt-cat-chip`))})}function P(e){for(let t of e)j.has(t)&&N(t);let t=e.filter(e=>!M.has(e)).slice(0,200);t.length&&(t.forEach(e=>M.add(e)),h().placeSummaries(t).then(e=>{if(!f&&e&&e.covers)for(let[t,n]of Object.entries(e.covers))n&&n.thumbUrl&&(j.set(t,n),N(t))}).catch(()=>{}))}async function F(e=!1){if(r()&&_.status!==`loading`&&(e||_.status!==`ready`)){_.status=`loading`,p.tab===`album`&&z();try{let e=h(),t=[];try{t=(await e.listAlbums(`mine`)).albums||[]}catch{t=((await e.listAlbums()).albums||[]).filter(e=>e.mine!==!1)}if(f)return;_.items=t.filter(e=>e.mine!==!1),_.status=`ready`,_.err=``,m.album=_.items.length,L(),p.tab===`album`&&z()}catch(e){if(f)return;_.status=_.items.length?`ready`:`error`,_.err=e&&e.message||`网络不可用`,L(),p.tab===`album`&&z()}}}function I(){if(f||!t)return;let e=r(),n=e?e.display||e.username||`测绘员`:`本地测绘员`,i=(Array.from(String(n))[0]||`N`).toUpperCase();m.checkins=Object.keys(v||{}).length,m.track=x.length,e||(m.note=`—`,m.album=`—`);let a=(e,t)=>`<button type="button" class="ef-ds-stat${p.tab===e?` is-on`:``}" data-work-tab="${e}"><b data-stat="${e}">${m[e]}</b><span>${t}</span></button>`;t.innerHTML=`<div class="ac-page">
      <section class="ef-dossier">
        <span class="ef-ds-water" aria-hidden="true">FIELD</span>
        <div class="ef-ds-top">
          <span class="ef-ds-sync">${e?`云端档案 // 已登录`:`本机模式 // 离线可用`}</span>
          <div class="ef-ds-top-btns">
            ${e?`<button type="button" class="ef-ds-btn" id="ac-out">退出</button>`:`<button type="button" class="ef-ds-btn is-pri" data-open-login>登录</button>`}
            <button type="button" class="ef-ds-btn" data-open-settings="appearance" aria-label="打开设置">${c(`settings`)}<span>设置</span></button>
          </div>
        </div>
        <div class="ef-ds-idrow">
          <div class="ef-ds-avatar"><span>${w(i)}</span><i aria-hidden="true"></i></div>
          <div>
            <div class="ef-ds-name">${w(n)}<span class="ef-ds-role">${e?e.role===`admin`?`管理员`:`成员`:`游客`}</span></div>
            <div class="ef-ds-idline">${e?`ID // ${w(e.username)} · 作品默认私有，分享由你决定`:`数据仅保存在本机浏览器 · 登录后同步团队作品`}</div>
          </div>
        </div>
        <div class="ef-ds-stats" role="group" aria-label="个人作品统计">
          ${a(`note`,`笔记`)}${a(`visit`,`打卡`)}${a(`track`,`轨迹`)}${a(`album`,`相册`)}
        </div>
      </section>
      <div class="ac-quick3">
        ${e?`<button type="button" class="ac-q3" data-open-settings="mine">${c(`edit`)}<span>编辑资料</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${c(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${c(`db`)}<span>数据与备份</span></button>`:`<button type="button" class="ac-q3" data-open-login>${c(`user`)}<span>登录团队</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${c(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${c(`db`)}<span>本地备份</span></button>`}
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
    </div>`,u(t),z()}function L(){if(t){for(let e of[`note`,`visit`,`track`,`album`]){let n=t.querySelector(`[data-stat="${e}"]`);n&&(n.textContent=String(m[e]))}t.querySelectorAll(`.ef-ds-stat`).forEach(e=>e.classList.toggle(`is-on`,e.dataset.workTab===p.tab))}}function R(e){let t=e===`note`;return`<div class="ac-empty">
      <div class="ac-empty-title">${t?`登录后查看你的云端笔记与心得`:`登录后同步你的团队相册`}</div>
      <p>不会自动弹出登录框。你本机的打卡与轨迹已保存在这台设备上，可直接查看；点下方按钮由你主动登录。</p>
      <div class="ac-btn-row">
        <button type="button" class="pl-btn primary" data-open-login>登录团队账号</button>
        <button type="button" class="pl-btn" data-work-tab="${t?`visit`:`track`}">查看本机${t?`打卡`:`轨迹`}</button>
      </div>
    </div>`}function z(){let e=t&&t.querySelector(`#ac-works`);if(!e)return;L();let n=r();if(p.tab===`track`){if(!x.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">本机还没有轨迹记录</div><p>可在地图页「GPX 工具箱」导入 GPX，或在 App 内用原生跑步记录。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去导入 GPX</a></div></div>`;return}e.innerHTML=`<div class="feed-2col" data-testid="works-track">${x.map(e=>{let t=e.summary&&Number.isFinite(e.summary.distanceM)?(e.summary.distanceM/1e3).toFixed(2)+` km`:`里程未知`,n=D(e.startMs||e.createdAtMs);return`<article class="place-tile" data-track-open="${w(e.id)}" style="cursor:pointer">
          ${s(e)}
          <div class="pt-body"><div class="pt-name">${w(e.title||`未命名轨迹`)}</div><div class="pt-foot"><span>${t}</span><span>${w(n)}</span></div></div>
        </article>`}).join(``)}</div>`;return}if(p.tab===`visit`){let n=Object.keys(v||{});if(!n.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">还没有打卡记录</div><p>去地图点点圆针，或在「点位」库里勾选你的足迹。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html" style="text-decoration:none;display:inline-flex;align-items:center">去地图打卡</a></div></div>`;return}let r=n.map(e=>({id:e,info:v[e]||{},p:C.get(e)})).filter(e=>e.p);e.innerHTML=`<div class="feed-2col" data-testid="works-visit">${r.map(({id:e,info:t,p:n})=>{let r=y.get(e),i=r&&(r.overall!=null||r.dims&&Object.keys(r.dims).length)?`我的评分 ${r.overall==null?``:r.overall}`:`未评米其林`;return l({...n,done:!0,highlight:t.note||n.highlight||n.type},{coverThumbUrl:``,badgeText:r&&r.overall!=null?`我的评分 ${r.overall}`:n.type||`打卡`,footLeft:`打卡 ${D(t.last||t.date||t.createdAt)}`,footRightHtml:`<span class="stamp">${w(i.slice(0,10))}</span>`})}).join(``)}</div><div class="ac-work-tip">点击打卡卡片可原地打开点位详情（含平台分与我的私人米其林翻页卡）。</div>`,u(t),P(r.map(e=>e.id));return}if(!n){e.innerHTML=R(p.tab);return}if(p.tab===`note`){g.status===`idle`&&A();let t=g.items.filter(e=>p.visFilter===`all`||e.visibility===p.visFilter),n=g.err?`<div class="ac-banner">云端笔记暂未刷新（${w(g.err)}）。当前为已缓存内容，联网后可点重试。</div>`:``;if(!t.length){e.innerHTML=n+`<div class="ac-empty"><div class="ac-empty-title">${g.status===`loading`?`正在加载你的笔记…`:`当前筛选下没有笔记`}</div><p>在地图点位详情或「笔记与心得」页写下的心得会出现在这里。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-posts>重新加载</button><a class="pl-btn primary" href="./notes.html" style="text-decoration:none;display:inline-flex;align-items:center">去写心得</a></div></div>`;return}e.innerHTML=n+`<div class="feed-2col" data-testid="works-note">${t.map(e=>{let t=e.pointId?C.get(e.pointId):null,n=(e.title&&e.title.trim()?e.title.trim()+` — `:``)+(e.body||``);return`<article class="ac-memo-card" data-note-open="${w(e.id)}" data-point-id="${w(e.pointId||``)}">
          <div class="ac-memo-top">
            <span class="ac-memo-vis">${O(e.visibility,`data-note-vis`,e.id)}</span>
            <div class="ac-memo-q" aria-hidden="true">“</div>
            <div class="ac-memo-txt">${w(n||`（空白笔记）`)}</div>
          </div>
          <div class="pt-body">
            <div class="pt-name">${w(t?t.name:e.title||`心得笔记`)}</div>
            <div class="pt-foot"><span>${w(D(e.createdAt||e.updatedAt))}</span><span>${T(e.visibility)}</span></div>
          </div>
        </article>`}).join(``)}</div><div class="ac-work-tip">右上角角标可直接切换 私有 → 团队 → 公开；点卡片打开关联点位详情或全文。</div>`;return}_.status===`idle`&&F();let i=_.items.filter(e=>p.visFilter===`all`||(e.visibility||`private`)===p.visFilter),a=_.err?`<div class="ac-banner">相册列表暂未刷新（${w(_.err)}）。联网后可点重试。</div>`:``;if(!i.length){e.innerHTML=a+`<div class="ac-empty"><div class="ac-empty-title">${_.status===`loading`?`正在加载你的相册…`:`还没有你的相册`}</div><p>去相册页上传旅行照片或创建相册，回来这里就是你的作品墙。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-albums>重新加载</button><a class="pl-btn primary" href="./album.html" style="text-decoration:none;display:inline-flex;align-items:center">去相册页</a></div></div>`;return}e.innerHTML=a+`<div class="feed-2col" data-testid="works-album">${i.map(e=>`
      <article class="ac-album-card" data-album-open="${w(e.id)}">
        <div class="ac-album-cover" data-coat="culture-memorial">
          <div class="pt-cover" style="position:absolute;inset:0;border:0">
            <svg class="pt-draft-svg" viewBox="0 0 180 112" aria-hidden="true"><rect class="pt-bg" width="180" height="112"/><path class="pt-grid" d="M30 0V112M60 0V112M90 0V112M120 0V112M150 0V112M0 28H180M0 56H180M0 84H180"/><rect class="pt-topbar" width="180" height="5"/></svg>
            ${e.coverThumbUrl?`<img class="pt-photo" src="${w(e.coverThumbUrl)}" alt="${w(e.title)}" loading="lazy" />`:``}
          </div>
          <span class="ac-memo-vis">${O(e.visibility||`private`,`data-album-vis`,e.id)}</span>
        </div>
        <div class="pt-body">
          <div class="pt-name">${w(e.title)}</div>
          <div class="pt-foot"><span>${e.count||0} 张照片</span><span>${T(e.visibility)}</span></div>
        </div>
      </article>`).join(``)}</div><div class="ac-work-tip">按「相册封面」成卡，不按单张照片刷屏；点右上角角标可直接切换相册可见性。</div>`,u(e)}function B(t){let r=e.createElement(`div`);r.className=`mc-sheet-box`,r.innerHTML=`<div class="mc-sheet-band"><span>笔记全文 · ${T(t.visibility)}</span><button type="button" data-nt-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body"><div style="font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word"></div><div style="font-size:12px;color:var(--ef-mut);margin-top:var(--sp-2)">发布于 ${w(D(t.createdAt||t.updatedAt))}</div></div>`,r.querySelector(`.mc-sheet-body div`).textContent=(t.title?t.title+`

`:``)+(t.body||``),r.querySelector(`[data-nt-close]`).onclick=()=>n.close(`account-text-sheet`,`x`),n.open({id:`account-text-sheet`,modal:!0,el:r})}function V(t){let r=x.find(e=>e.id===t);if(!r)return;let i=r.summary&&Number.isFinite(r.summary.distanceM)?(r.summary.distanceM/1e3).toFixed(2)+` km`:`—`,a=e.createElement(`div`);a.className=`mc-sheet-box`,a.innerHTML=`<div class="mc-sheet-band"><span>轨迹详情</span><button type="button" data-tr-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div style="font-size:16px;font-weight:800">${w(r.title||`未命名轨迹`)}</div>
        <div class="fr-note">里程 ${i} · 日期 ${w(D(r.startMs||r.createdAtMs))} · 来源 ${w(r.source||`gpx`)}</div>
        <a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去地图 GPX 工具箱回放/管理</a>
      </div>`,a.querySelector(`[data-tr-close]`).onclick=()=>n.close(`account-track-sheet`,`x`),n.open({id:`account-track-sheet`,modal:!0,el:a})}async function H(e){let t=e.target,n=t.closest(`[data-note-vis]`);if(n){e.stopPropagation();let t=n.dataset.noteVis,r=g.items.find(e=>e.id===t);if(!r)return!0;let i=E(r.visibility),a=r.visibility;r.visibility=i,z();try{await b().updatePost(t,{visibility:i}),d(`笔记已设为「${T(i)}」`)}catch(e){r.visibility=a,z(),d(`可见性修改失败：`+e.message)}return!0}let i=t.closest(`[data-album-vis]`);if(i){e.stopPropagation();let t=i.dataset.albumVis,n=_.items.find(e=>e.id===t);if(!n)return!0;let r=E(n.visibility||`private`);if(r===`public`&&!confirm(`公开后任何人无需登录即可查看该相册内公开照片（精确 GPS 默认仍隐藏），确认设为公开？`))return!0;let a=n.visibility;n.visibility=r,z();try{await h().updateAlbum(t,{visibility:r}),d(`相册已设为「${T(r)}」`)}catch(e){n.visibility=a,z(),d(`相册可见性修改失败：`+e.message)}return!0}let a=t.closest(`[data-work-tab]`);if(a)return p.tab=a.dataset.workTab,p.visFilter=`all`,I(),r()&&p.tab===`note`&&A(),r()&&p.tab===`album`&&F(),!0;if(t.closest(`[data-retry-posts]`))return A(!0),!0;if(t.closest(`[data-retry-albums]`))return F(!0),!0;let s=t.closest(`[data-note-open]`);if(s){let e=s.dataset.pointId;if(e&&o)return o(e),!0;let t=g.items.find(e=>e.id===s.dataset.noteOpen);return t&&B(t),!0}let c=t.closest(`[data-album-open]`);if(c)return window.location.href=`./album.html?open=`+encodeURIComponent(c.dataset.albumOpen),!0;let l=t.closest(`[data-track-open]`);if(l)return V(l.dataset.trackOpen),!0;let u=t.closest(`#ac-works .place-tile`);if(u&&o&&p.tab===`visit`){let e=u.getAttribute(`data-card-pid`);return e&&o(e),!0}return!1}function U(e){return e.target&&e.target.id===`ac-vis-filter`?(p.visFilter=e.target.value,z(),!0):!1}return{loadLocalData:k,ensurePostsLoaded:A,ensureAlbumsLoaded:F,renderShell:I,renderWorks:z,handleClick:H,handleChange:U,setPoints(e){C=new Map((e||[]).map(e=>[e.id,e])),f||z()},resetRemoteCaches(){g.items=[],g.total=0,g.status=`idle`,g.err=``,_.items=[],_.status=`idle`,_.err=``},closeSheets(){n.isOpen(`account-text-sheet`)&&n.close(`account-text-sheet`,`dispose`),n.isOpen(`account-track-sheet`)&&n.close(`account-track-sheet`,`dispose`)},destroy(){f=!0}}}var A=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function j(e=12){let t=new Uint8Array(e);return crypto.getRandomValues(t),[...t].map(e=>`abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789`[e%55]).join(``)}async function M(e,{getMe:t,onToast:n,onCredentials:r}){if(e){t(),e.innerHTML=`<div class="pl-empty">加载成员中…</div>`;try{(await m(`/api/v1/users`)).users}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${A(t.message)}</div>`;return}e.isConnected&&t()&&(i=>{let a=t();a&&(e.innerHTML=`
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
              <b>${A(e.username)}</b> <span class="fr-note">${A(e.display&&e.display!==e.username?`· `+e.display:``)}</span>
              <div class="fr-note">${e.role===`admin`?`管理员`:`成员`} · ${e.disabled?`已停用`:`正常`} · 帖子 ${e.postCount||0}</div>
            </div>
            <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
              <button class="pl-btn small" type="button" data-reset="${A(e.id)}" data-name="${A(e.username)}">重置密码</button>
              <button class="pl-btn small" type="button" data-role="${A(e.id)}" data-next="${e.role===`admin`?`member`:`admin`}">${e.role===`admin`?`取消管理员`:`设为管理员`}</button>
              ${e.id===a.id?``:`<button class="pl-btn small" type="button" data-dis="${A(e.id)}" data-next="${+!e.disabled}">${e.disabled?`启用`:`停用`}</button>`}
              ${e.id===a.id?``:`<button class="pl-btn small danger" type="button" data-del="${A(e.id)}" data-name="${A(e.username)}">删除</button>`}
            </div>
          </div>`).join(``)}
      </div>`,e.querySelector(`#nw-gen`).onclick=()=>{e.querySelector(`#nw-pass`).value=j(12)},e.querySelector(`#nw-create`).onclick=async()=>{let t=e.querySelector(`#nw-user`).value.trim(),i=e.querySelector(`#nw-pass`).value,a=e.querySelector(`#nw-display`).value.trim(),o=e.querySelector(`#nw-role`).value;try{await m(`/api/v1/users`,{method:`POST`,body:{username:t,password:i,display:a,role:o}}),r(`已创建成员 <b>${A(t)}</b>，初始密码 <b>${A(i)}</b>（请复制发给同伴，首次登录后建议改密）`)}catch(e){n(`创建失败：`+e.message)}},e.querySelectorAll(`[data-reset]`).forEach(e=>{e.onclick=async()=>{let t=prompt(`为 ${e.dataset.name} 设置新密码（至少 8 位）：`,j(12));if(t)try{await m(`/api/v1/users/${e.dataset.reset}`,{method:`PATCH`,body:{password:t}}),r(`<b>${A(e.dataset.name)}</b> 的密码已重置为：<b>${A(t)}</b>（请复制发给本人）`)}catch(e){n(`重置失败：`+e.message)}}}),e.querySelectorAll(`[data-role]`).forEach(i=>{i.onclick=async()=>{let a=i.dataset.next;if(a!==`member`||confirm(`取消该账号的管理员权限？`))try{await m(`/api/v1/users/${i.dataset.role}`,{method:`PATCH`,body:{role:a}}),await M(e,{getMe:t,onToast:n,onCredentials:r}),n(`角色已更新`)}catch(e){n(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-dis]`).forEach(i=>{i.onclick=async()=>{let a=i.dataset.next===`1`;if(!a||confirm(`停用该成员？其当前登录会立即失效。`))try{await m(`/api/v1/users/${i.dataset.dis}`,{method:`PATCH`,body:{disabled:a}}),await M(e,{getMe:t,onToast:n,onCredentials:r}),n(a?`已停用`:`已启用`)}catch(e){n(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-del]`).forEach(i=>{i.onclick=async()=>{if(confirm(`确定删除成员「${i.dataset.name}」？其发布的所有帖子也会一并删除，不可恢复。`))try{await m(`/api/v1/users/${i.dataset.del}`,{method:`DELETE`}),await M(e,{getMe:t,onToast:n,onCredentials:r}),n(`成员及其帖子已删除`)}catch(e){n(`删除失败：`+e.message)}}}))})(list)}}async function N(e,{onToast:t}){if(!e)return;e.innerHTML=`<div class="pl-empty">加载照片库存储状态中…</div>`;let n=null;try{n=await m(`/api/v1/admin/photo-storage`)}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${A(t.message)}</div>`;return}if(!e.isConnected)return;let r=e=>(Number(e||0)/1073741824).toFixed(1)+` GB`,i=e=>(Number(e||0)/1048576).toFixed(0)+` MB`,a=n.diskFreeBytes&&n.diskFreeBytes<n.diskWarnBytes;e.innerHTML=`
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
    </div>`,e.querySelector(`#photo-gc-btn`).onclick=async()=>{let n=e.querySelector(`#photo-gc-msg`);n.textContent=`正在清理…`;try{n.textContent=`清理完成：本次回收无引用残留文件 ${(await m(`/api/v1/admin/photo-gc`,{method:`POST`,body:{}})).removedFiles} 个。`,t(`残留文件清理完成`)}catch(e){n.textContent=`清理失败：`+e.message}},e.querySelector(`#bk-now-btn`).onclick=async()=>{let n=e.querySelector(`#bk-now-msg`);n.textContent=`正在生成一致性备份…`;try{let e=await m(`/api/v1/admin/backup`,{method:`POST`,body:{}});n.textContent=`已生成备份文件 ${e.file}（${(e.sizeBytes/1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`,t(`手动备份完成`)}catch(e){n.textContent=`备份失败：`+e.message}}}var P=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function F({doc:e,stack:t,sheetId:n,aiClient:r,getMe:a,setMe:o,getToken:s,ensureVisitRepo:c,onProfileSaved:l,onToast:u}){let d=null,f=`appearance`,p=``;function h(){return t.isOpen(n)}function y(){return d?d.querySelector(`#ac-body`):null}function b(){let e=a();if(!e)return[[`appearance`,`外观`],[`ai`,`AI`],[`data`,`数据`]];let t=[[`mine`,`资料`],[`appearance`,`外观`],[`ai`,`AI`],[`data`,`数据`]];return e.role===`admin`&&(t.push([`members`,`成员`]),t.push([`system`,`系统`])),t}function x(e){if(!d)return;let t=b();t.some(([t])=>t===e)||(e=t[0][0]),f=e;let n=d.querySelector(`.ac-set-tabs`);n&&(n.innerHTML=`<div class="text-tabs" style="border-bottom:0">${t.map(([t,n])=>`<button type="button" class="text-tab${e===t?` is-on`:``}" data-set-tab="${t}">${n}</button>`).join(``)}</div>`);let r=y();r&&(e===`mine`?E():e===`appearance`?T():e===`ai`?D():e===`data`?k():e===`members`?M(r,{getMe:a,onToast:u,onCredentials:e=>{p=e,h()&&x(`members`)}}).then(()=>{if(!p)return;let e=y();e&&e.insertAdjacentHTML(`afterbegin`,`<div class="ac-banner">${p}</div>`),p=``}):e===`system`&&N(r,{onToast:u}))}function S(r=null){if(h()){r&&x(r);return}let i=e.createElement(`div`);i.className=`ac-set-sheet`,d=i,f=r||b()[0][0],i.innerHTML=`<div class="ac-set-band">
        <button type="button" class="ac-set-back" data-set-close aria-label="返回我的" title="返回"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 5 8 12 15 19"/></svg></button>
        <span class="ac-set-title">设置</span>
        <button type="button" class="ac-set-back ac-set-x" data-set-close aria-label="关闭设置" title="关闭"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>
      </div>
      <div class="ac-set-tabs"></div>
      <div id="ac-body" class="ac-set-body"></div>`,t.open({id:n,modal:!0,el:i,onClose:()=>{d===i&&(d=null)}}),i.addEventListener(`click`,e=>{if(e.target.closest(`[data-set-close]`)){t.close(n,`back`);return}let r=e.target.closest(`[data-set-tab]`);r&&x(r.dataset.setTab)}),x(f)}function w(e=`close`){t.isOpen(n)&&t.close(n,e)}function T(){let e=y();e&&(e.innerHTML=`<div class="ef-account-panel" id="ac-theme-host"></div>`,C(e.querySelector(`#ac-theme-host`)))}function E(){let e=y(),t=a();e&&t&&(e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${P(t.username)}</b> · 角色：${t.role===`admin`?`管理员`:`成员`}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${P(t.display||``)}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save" type="button">保存昵称</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save" type="button">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>`,e.querySelector(`#pf-save`).onclick=async()=>{let t=e.querySelector(`#pf-display`).value.trim();if(!t)return u(`昵称不能为空`);try{let e=await m(`/api/v1/auth/me`,{method:`PATCH`,body:{display:t}});o(e.user),i(s(),e.user),u(`昵称已更新`),l&&l(),E()}catch(e){u(`保存失败：`+e.message)}},e.querySelector(`#pw-save`).onclick=async()=>{let t=e.querySelector(`#pw-old`).value,n=e.querySelector(`#pw-new`).value;if(n.length<8)return u(`新密码至少 8 位`);try{await m(`/api/v1/auth/password`,{method:`POST`,body:{oldPassword:t,newPassword:n}}),e.querySelector(`#pw-old`).value=``,e.querySelector(`#pw-new`).value=``,u(`密码已修改，其他设备已退出登录`)}catch(e){u(`修改失败：`+e.message)}})}function D(){let e=y();if(!e)return;let t=r.custom;e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions" value="${P(t.endpoint||``)}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${P(t.model||``)}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${P(t.key||``)}"></label>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save" type="button">保存到本机</button>
          <button class="pl-btn small" id="ai-test" type="button">测试连接</button>
          <button class="pl-btn small danger" id="ai-clear" type="button">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>`,e.querySelector(`#ai-save`).onclick=()=>{let t=e.querySelector(`#ai-ep`).value.trim();if(t&&!/^https?:\/\//i.test(t))return u(`Endpoint 需以 https:// 开头`);r.custom={endpoint:t,model:e.querySelector(`#ai-model`).value.trim(),key:e.querySelector(`#ai-key`).value.trim()},u(t?`已保存到本机浏览器`:`已清空自定义配置`)},e.querySelector(`#ai-clear`).onclick=()=>{confirm(`清除本机浏览器里保存的自定义 AI 配置与 Key？`)&&(r.clearCustom(),u(`已清除本机已存 Key`),D())},e.querySelector(`#ai-test`).onclick=async()=>{let t=e.querySelector(`#ai-test`),n=e.querySelector(`#ai-msg`),r=e.querySelector(`#ai-ep`).value.trim(),i=e.querySelector(`#ai-key`).value.trim(),a=e.querySelector(`#ai-model`).value.trim();if(!r||!/^https?:\/\//i.test(r)){n.textContent=`请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）`;return}if(!a){n.textContent=`请填写模型名`;return}t.disabled=!0,n.textContent=`测试中（浏览器直连你的接口）…`;let o=Date.now();try{let e=await fetch(r,{method:`POST`,headers:{"Content-Type":`application/json`,...i?{Authorization:`Bearer ${i}`}:{}},body:JSON.stringify({model:a,max_tokens:16,messages:[{role:`user`,content:`请只回复两个字：正常`}]})}),t=await e.json().catch(()=>({}));if(!e.ok)throw Error(t&&t.error&&t.error.message||t&&t.error||`HTTP ${e.status}`);let s=t&&t.choices&&t.choices[0]&&t.choices[0].message&&t.choices[0].message.content||`（无文本输出）`;n.textContent=`连接正常 · 耗时 ${((Date.now()-o)/1e3).toFixed(1)}s · 回复：${String(s).slice(0,60)}`}catch(e){n.textContent=`测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`}finally{t.disabled=!1}}}async function O(){try{let e=await c(),t=await e.store.exportAll(),n=new Date().toISOString().slice(0,10);await v(`niuma-backup-${n}.json`,JSON.stringify(t,null,2),`application/json`),e.store.setMeta&&await e.store.setMeta(`backup:lastExportAt`,Date.now()).catch(()=>{}),u(`已导出全量备份 JSON（含打卡、行程、轨迹、偏好）`)}catch(e){u(`导出失败：`+(e.message||`未知错误`))}}function k(){let e=y();if(!e)return;e.innerHTML=`
      ${_()?`<div class="card fr-form">
        <div class="ad-sec-title">安卓 App 设置</div>
        <div class="fr-note">平时打开 App 直接进入本站，不再弹出服务器连接卡片。需要更换服务器地址或断网时手动打开本机离线缓存页时用下面按钮。</div>
        <button class="pl-btn" id="ac-open-shell" type="button">服务器设置与离线缓存页</button>
      </div>`:``}
      <div class="card fr-form">
        <div class="ad-sec-title">本机数据备份</div>
        <div class="fr-note">打卡、行程与未上云轨迹保存在本机 IndexedDB（按身份分区）。换设备或清理浏览器前建议导出一份全量备份。</div>
        <button class="pl-btn primary" id="ac-export-json" type="button">导出全量备份 JSON</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">数据与隐私说明</div>
        <div class="fr-note">· 内容可见性统一为三态：私有（默认，仅本人可读，连管理员也不读正文）、团队（登录团队成员可读）、公开（须显式设置，互联网任何人可读）。</div>
        <div class="fr-note">· 相册与照片取「相册 × 照片」中更严格的可见级别；照片精确 GPS 默认不向他人公开，除非你显式开启「公开显示坐标」。</div>
        <div class="fr-note">· 照片挂到点位（placeId）后，仅你本人可见你自己挂的私有照片封面；对外展示的公共封面只取双重公开照片。</div>
      </div>`;let t=e.querySelector(`#ac-open-shell`);t&&(t.onclick=()=>{g(`NativeShell`,`openShell`).catch(e=>u(`打开失败：`+(e.message||e)))}),e.querySelector(`#ac-export-json`).onclick=()=>void O()}return{open:S,close:w,isOpen:h,selectTab:x}}function I({doc:e,stack:t,sheetId:n,onSubmit:r,onSuccess:i}){if(t.isOpen(n))return;let a=e.createElement(`div`);a.className=`mc-sheet-box`,a.innerHTML=`<div class="mc-sheet-band"><span>登录牛马旅行（团队账号）</span><button type="button" data-lg-close aria-label="关闭">×</button></div>
    <div class="mc-sheet-body">
      <div class="card fr-form" style="margin:0">
        <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
        <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
        <button class="pl-btn primary big" id="ad-login" type="button">登录</button>
        <div class="fr-err" id="ad-err"></div>
        <div class="fr-note">还没有账号？请联系组长在「设置 → 成员管理」里开通（本站不开放公开注册）。</div>
      </div>
    </div>`,t.open({id:n,modal:!0,el:a}),a.querySelector(`[data-lg-close]`).onclick=()=>t.close(n,`x`);let o=async()=>{let e=a.querySelector(`#ad-err`);e.textContent=``;let o=a.querySelector(`#ad-login`);o.disabled=!0;try{await r(a.querySelector(`#ad-user`).value.trim(),a.querySelector(`#ad-pass`).value),t.close(n,`ok`),await i()}catch(t){e.textContent=t.message,o.disabled=!1}};a.querySelector(`#ad-login`).onclick=o,a.querySelector(`#ad-pass`).onkeydown=e=>{e.key===`Enter`&&o()}}var L=`account-settings-sheet`,R=`account-login-sheet`;function z(r=null,s={}){let c=!1,l=[],u=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),l.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},p=r||document.getElementById(`account-app`),h=f(document),g=x();d();let _=e(),v=_?t():null,b=null,S,C=null,w=new URLSearchParams(window.location.search);async function T(){let e=(t()||{}).id||null;return(!b||S!==e)&&(b=await o(),S=e),b}function E(e){if(c)return;let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3200)}async function D(e,t){let n=await m(`/api/v1/auth/login`,{method:`POST`,body:{username:e,password:t},token:``});_=n.token,v=n.user,i(_,v),d()}async function O(){try{await m(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}_=``,v=null,n(),d(),M.close(`logout`),j.resetRemoteCaches(),j.renderShell(),j.loadLocalData()}function A(){I({doc:document,stack:h,sheetId:R,onSubmit:D,onSuccess:async()=>{await j.loadLocalData(),j.renderShell(),j.ensurePostsLoaded(!0),j.ensureAlbumsLoaded(!0)}})}let j=k({doc:document,appEl:p,stack:h,getMe:()=>v,ensureVisitRepo:T,getVisitRepo:()=>b,openDetailById:e=>C&&C.openById(e),onToast:E}),M=F({doc:document,stack:h,sheetId:L,aiClient:g,getMe:()=>v,setMe:e=>{v=e},getToken:()=>_,ensureVisitRepo:T,onProfileSaved:()=>j.renderShell(),onToast:E});u(p,`click`,async e=>{let t=e.target;if(t.closest(`#ac-out`)){await O();return}if(t.closest(`[data-open-login]`)){A();return}let n=t.closest(`[data-open-settings]`);if(n){M.open(n.dataset.openSettings);return}await j.handleClick(e)}),u(p,`change`,e=>{j.handleChange(e)});let N=(async()=>{if(_)try{v=(await m(`/api/v1/auth/me`)).user,i(_,v)}catch{n(),_=``,v=null}if(a().getAll().then(e=>{c||j.setPoints(e)}).catch(()=>{}),await T().catch(()=>{}),await j.loadLocalData(),C=y({visitRepo:b,isVisited:e=>{try{return!!(b&&b.getCheckins()&&b.getCheckins()[e.id])}catch{return!1}},onToggleVisit:async e=>{await(await T()).toggle(e),await j.loadLocalData()},onAfterSave:async()=>{await j.loadLocalData()}}),j.renderShell(),v&&(j.ensurePostsLoaded(),j.ensureAlbumsLoaded()),w.get(`view`)===`settings`||w.get(`tab`)===`appearance`){try{let e=new URL(window.location.href);e.searchParams.delete(`view`),e.searchParams.delete(`tab`),window.history.replaceState(null,``,e.pathname+e.search)}catch{}M.open(w.get(`tab`)===`appearance`?`appearance`:null)}})();return{ready:Promise.resolve(N),dispose(){if(!c){if(c=!0,M.close(`dispose`),h.isOpen(R)&&h.close(R,`dispose`),j.closeSheets(),j.destroy(),C){try{C.destroy()}catch{}C=null}for(let e of l.splice(0))try{e()}catch{}}}}}z(),p(),r();