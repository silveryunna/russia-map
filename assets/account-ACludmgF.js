const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./runtime-sync-DqK46bfV.js","./rolldown-runtime-hePW80VL.js","./sw-register-Cyls1kUC.js","./sw-register-BGLbEife.css","./local-db-BJAaCKm2.js","./legacy-import-BX6qH9Gz.js","./track-store-D5ud0pSq.js","./callout-CDw7bZvg.js","./http-JnVyAjNu.js","./entity-extensions-74jbz5UZ.js","./taxonomy-sync-controller-CDmdQjaN.js","./posts-Cvo9RnGa.js"])))=>i.map(i=>d[i]);
import{a as e,c as t,o as n,s as r,t as i}from"./sw-register-Cyls1kUC.js";import{t as a}from"./repository-DB2iY98k.js";import{t as o}from"./preload-helper-HclGiUj8.js";import{t as s}from"./place-directory-ir3A55CC.js";import{a as c,i as l,n as ee,t as u}from"./place-tile-Dqk2xpdr.js";import{t as d}from"./runtime-B3ZJvgvU.js";import{n as te}from"./track-store-D5ud0pSq.js";import{n as f}from"./http-JnVyAjNu.js";import{i as ne,t as re}from"./app-nav-BWg2Xtf5.js";import{n as ie,r as ae,t as oe}from"./download-CQKI2-55.js";import{t as se}from"./place-detail-opener-6mUCjwDi.js";/* empty css             *//* empty css               */import{t as p}from"./posts-Cvo9RnGa.js";import{t as m}from"./albums-Dd4dHjGq.js";import{t as ce}from"./ai-sZ8C2u1m.js";import{t as le}from"./panel-DDoWZ4Kx.js";var h=`account-settings-sheet`,g=`account-login-sheet`,_=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),v=e=>e===`public`?`公开`:e===`team`?`团队`:`私人`,ue=e=>e===`private`?`team`:e===`team`?`public`:`private`;function y(e){if(!e)return``;if(typeof e==`number`&&Number.isFinite(e)){let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}.${String(t.getMonth()+1).padStart(2,`0`)}.${String(t.getDate()).padStart(2,`0`)}`}return String(e).slice(0,10).replace(/-/g,`.`)}function de(e,t,n){let r=[`private`,`team`,`public`].includes(e)?e:`private`,i=r===`public`?`globe`:r===`team`?`users`:`lock`;return`<button type="button" class="vis-badge is-${r}" ${t}="${_(n)}" data-cur-vis="${r}" title="当前：${v(r)}可见 · 点击切换私有/团队/公开" aria-label="可见性：${v(r)}，点击切换">${c(i,`vis-badge-ic`)}</button>`}function b(i=null,re={}){let b=!1,x=[],S=new Set,C=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),x.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},w=i||document.getElementById(`account-app`),T=ne(document),E=ce();d();let D=n(),O=D?r():null,k=[],A=``,j=new URLSearchParams(window.location.search),M=null,N=new Map,P={},F=new Map,I=[],L=null,R={tab:`note`,visFilter:`all`},z={note:`—`,album:`—`,track:0,visit:0},B={status:`idle`,items:[],total:0,err:``},V={status:`idle`,items:[],err:``};function H(e){if(b)return;let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3200)}function fe(e=12){let t=new Uint8Array(e);return crypto.getRandomValues(t),[...t].map(e=>`abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789`[e%55]).join(``)}async function pe(e,n){let r=await f(`/api/v1/auth/login`,{method:`POST`,body:{username:e,password:n},token:``});D=r.token,O=r.user,t(D,O),d(),o(()=>import(`./runtime-sync-DqK46bfV.js`).then(e=>e.r).then(e=>e.getUserSyncEngine()),__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11]),import.meta.url).catch(()=>{})}async function me(){try{await f(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}D=``,O=null,e(),d(),o(()=>import(`./runtime-sync-DqK46bfV.js`).then(e=>e.r).then(e=>e.stopUserSyncEngine()),__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11]),import.meta.url).catch(()=>{}),k=[],T.isOpen(h)&&T.close(h,`logout`),B.items=[],B.total=0,B.status=`idle`,V.items=[],V.status=`idle`,K(),U()}async function U(){try{M||=await a(),P=M.getCheckins()||{}}catch{P={}}z.visit=Object.keys(P).length;try{I=(await(await te({userId:O&&O.id?O.id:null})).listSessions()).slice().reverse()}catch{I=[]}z.track=I.length;try{if(M&&M.store&&typeof M.store.listPlaceRatings==`function`){let e=await M.store.listPlaceRatings();F=new Map((e||[]).map(e=>[e.placeId,e]))}}catch{F=new Map}b||(q(),J())}async function W(e=!1){if(O&&B.status!==`loading`&&(e||B.status!==`ready`)){B.status=`loading`,R.tab===`note`&&J();try{let e=await p().listPosts({mine:1,limit:100});if(b)return;B.items=Array.isArray(e.posts)?e.posts:[],B.total=Number(e.total==null?B.items.length:e.total),B.status=`ready`,B.err=``,z.note=B.total,q(),R.tab===`note`&&J()}catch(e){if(b)return;B.status=B.items.length?`ready`:`error`,B.err=e&&e.message||`网络不可用`,q(),R.tab===`note`&&J()}}}async function G(e=!1){if(O&&V.status!==`loading`&&(e||V.status!==`ready`)){V.status=`loading`,R.tab===`album`&&J();try{let e=m(),t=[];try{t=(await e.listAlbums(`mine`)).albums||[]}catch{t=((await e.listAlbums()).albums||[]).filter(e=>e.mine!==!1)}if(b)return;V.items=t.filter(e=>e.mine!==!1),V.status=`ready`,V.err=``,z.album=V.items.length,q(),R.tab===`album`&&J()}catch(e){if(b)return;V.status=V.items.length?`ready`:`error`,V.err=e&&e.message||`网络不可用`,q(),R.tab===`album`&&J()}}}function K(){if(b||!w)return;let e=O?O.display||O.username||`测绘员`:`本地测绘员`,t=(Array.from(String(e))[0]||`N`).toUpperCase();z.checkins=Object.keys(P||{}).length,z.track=I.length,O||(z.note=`—`,z.album=`—`);let n=(e,t)=>`<button type="button" class="ef-ds-stat${R.tab===e?` is-on`:``}" data-work-tab="${e}"><b data-stat="${e}">${z[e]}</b><span>${t}</span></button>`;w.innerHTML=`<div class="ac-page">
      <section class="ef-dossier">
        <span class="ef-ds-water" aria-hidden="true">FIELD</span>
        <div class="ef-ds-top">
          <span class="ef-ds-sync">${O?`云端档案 // 已登录`:`本机模式 // 离线可用`}</span>
          <div class="ef-ds-top-btns">
            ${O?`<button type="button" class="ef-ds-btn" id="ac-out">退出</button>`:`<button type="button" class="ef-ds-btn is-pri" data-open-login>登录</button>`}
            <button type="button" class="ef-ds-btn" data-open-settings="appearance" aria-label="打开设置">${c(`settings`)}<span>设置</span></button>
          </div>
        </div>
        <div class="ef-ds-idrow">
          <div class="ef-ds-avatar"><span>${_(t)}</span><i aria-hidden="true"></i></div>
          <div>
            <div class="ef-ds-name">${_(e)}<span class="ef-ds-role">${O?O.role===`admin`?`管理员`:`成员`:`游客`}</span></div>
            <div class="ef-ds-idline">${O?`ID // ${_(O.username)} · 作品默认私有，分享由你决定`:`数据仅保存在本机浏览器 · 登录后同步团队作品`}</div>
          </div>
        </div>
        <div class="ef-ds-stats" role="group" aria-label="个人作品统计">
          ${n(`note`,`笔记`)}${n(`visit`,`打卡`)}${n(`track`,`轨迹`)}${n(`album`,`相册`)}
        </div>
      </section>
      <div class="ac-quick3">
        ${O?`<button type="button" class="ac-q3" data-open-settings="mine">${c(`edit`)}<span>编辑资料</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${c(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${c(`db`)}<span>数据与备份</span></button>`:`<button type="button" class="ac-q3" data-open-login>${c(`user`)}<span>登录团队</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${c(`palette`)}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${c(`db`)}<span>本地备份</span></button>`}
      </div>
      <div class="ac-works-bar">
        <div class="text-tabs" role="group" aria-label="我的作品内容类型">
          ${[[`note`,`笔记`],[`album`,`相册`],[`track`,`轨迹`],[`visit`,`打卡`]].map(([e,t])=>`<button type="button" class="text-tab${R.tab===e?` is-on`:``}" data-work-tab="${e}" aria-pressed="${R.tab===e}">${t}</button>`).join(``)}
        </div>
        ${O&&(R.tab===`note`||R.tab===`album`)?`<select class="ac-vis-filter" id="ac-vis-filter" aria-label="按可见性筛选作品">
          <option value="all"${R.visFilter===`all`?` selected`:``}>全部可见性</option>
          <option value="public"${R.visFilter===`public`?` selected`:``}>仅公开</option>
          <option value="team"${R.visFilter===`team`?` selected`:``}>仅团队</option>
          <option value="private"${R.visFilter===`private`?` selected`:``}>仅私有</option>
        </select>`:``}
      </div>
      <div id="ac-works"></div>
    </div>`,u(w),J()}function q(){if(w){for(let e of[`note`,`visit`,`track`,`album`]){let t=w.querySelector(`[data-stat="${e}"]`);t&&(t.textContent=String(z[e]))}w.querySelectorAll(`.ef-ds-stat`).forEach(e=>e.classList.toggle(`is-on`,e.dataset.workTab===R.tab))}}function he(e){let t=e===`note`;return`<div class="ac-empty">
      <div class="ac-empty-title">${t?`登录后查看你的云端笔记与心得`:`登录后同步你的团队相册`}</div>
      <p>不会自动弹出登录框。你本机的打卡与轨迹已保存在这台设备上，可直接查看；点下方按钮由你主动登录。</p>
      <div class="ac-btn-row">
        <button type="button" class="pl-btn primary" data-open-login>登录团队账号</button>
        <button type="button" class="pl-btn" data-work-tab="${t?`visit`:`track`}">查看本机${t?`打卡`:`轨迹`}</button>
      </div>
    </div>`}function J(){let e=w&&w.querySelector(`#ac-works`);if(!e)return;if(q(),R.tab===`track`){if(!I.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">本机还没有轨迹记录</div><p>可在地图页「GPX 工具箱」导入 GPX，或在 App 内用原生跑步记录。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去导入 GPX</a></div></div>`;return}e.innerHTML=`<div class="feed-2col" data-testid="works-track">${I.map(e=>{let t=e.summary&&Number.isFinite(e.summary.distanceM)?(e.summary.distanceM/1e3).toFixed(2)+` km`:`里程未知`,n=y(e.startMs||e.createdAtMs);return`<article class="place-tile" data-track-open="${_(e.id)}" style="cursor:pointer">
          ${l(e)}
          <div class="pt-body"><div class="pt-name">${_(e.title||`未命名轨迹`)}</div><div class="pt-foot"><span>${t}</span><span>${_(n)}</span></div></div>
        </article>`}).join(``)}</div>`;return}if(R.tab===`visit`){let t=Object.keys(P||{});if(!t.length){e.innerHTML=`<div class="ac-empty"><div class="ac-empty-title">还没有打卡记录</div><p>去地图点点圆针，或在「点位」库里勾选你的足迹。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html" style="text-decoration:none;display:inline-flex;align-items:center">去地图打卡</a></div></div>`;return}e.innerHTML=`<div class="feed-2col" data-testid="works-visit">${t.map(e=>({id:e,info:P[e]||{},p:N.get(e)})).filter(e=>e.p).map(({id:e,info:t,p:n})=>{let r=F.get(e),i=r&&(r.overall!=null||r.dims&&Object.keys(r.dims).length)?`我的评分 ${r.overall==null?``:r.overall}`:`未评米其林`;return ee({...n,done:!0,highlight:t.note||n.highlight||n.type},{coverThumbUrl:``,badgeText:r&&r.overall!=null?`我的评分 ${r.overall}`:n.type||`打卡`,footLeft:`打卡 ${y(t.last||t.date||t.createdAt)}`,footRightHtml:`<span class="stamp">${_(i.slice(0,10))}</span>`})}).join(``)}</div><div class="ac-work-tip">点击打卡卡片可原地打开点位详情（含平台分与我的私人米其林翻页卡）。</div>`,u(w);return}if(!O){e.innerHTML=he(R.tab);return}if(R.tab===`note`){B.status===`idle`&&W();let t=B.items.filter(e=>R.visFilter===`all`||e.visibility===R.visFilter),n=B.err?`<div class="ac-banner">云端笔记暂未刷新（${_(B.err)}）。当前为已缓存内容，联网后可点重试。</div>`:``;if(!t.length){e.innerHTML=n+`<div class="ac-empty"><div class="ac-empty-title">${B.status===`loading`?`正在加载你的笔记…`:`当前筛选下没有笔记`}</div><p>在地图点位详情或「笔记与心得」页写下的心得会出现在这里。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-posts>重新加载</button><a class="pl-btn primary" href="./notes.html" style="text-decoration:none;display:inline-flex;align-items:center">去写心得</a></div></div>`;return}e.innerHTML=n+`<div class="feed-2col" data-testid="works-note">${t.map(e=>{let t=e.pointId?N.get(e.pointId):null,n=(e.title&&e.title.trim()?e.title.trim()+` — `:``)+(e.body||``);return`<article class="ac-memo-card" data-note-open="${_(e.id)}" data-point-id="${_(e.pointId||``)}">
          <div class="ac-memo-top">
            <span class="ac-memo-vis">${de(e.visibility,`data-note-vis`,e.id)}</span>
            <div class="ac-memo-q" aria-hidden="true">“</div>
            <div class="ac-memo-txt">${_(n||`（空白笔记）`)}</div>
          </div>
          <div class="pt-body">
            <div class="pt-name">${_(t?t.name:e.title||`心得笔记`)}</div>
            <div class="pt-foot"><span>${_(y(e.createdAt||e.updatedAt))}</span><span>${v(e.visibility)}</span></div>
          </div>
        </article>`}).join(``)}</div><div class="ac-work-tip">右上角角标可直接切换 私有 → 团队 → 公开；点卡片打开关联点位详情或全文。</div>`;return}V.status===`idle`&&G();let t=V.items.filter(e=>R.visFilter===`all`||(e.visibility||`private`)===R.visFilter),n=V.err?`<div class="ac-banner">相册列表暂未刷新（${_(V.err)}）。联网后可点重试。</div>`:``;if(!t.length){e.innerHTML=n+`<div class="ac-empty"><div class="ac-empty-title">${V.status===`loading`?`正在加载你的相册…`:`还没有你的相册`}</div><p>去相册页新建相册或从 NAS 导入照片，回来这里就是你的作品墙。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-albums>重新加载</button><a class="pl-btn primary" href="./album.html" style="text-decoration:none;display:inline-flex;align-items:center">去相册页</a></div></div>`;return}e.innerHTML=n+`<div class="feed-2col" data-testid="works-album">${t.map(e=>`
      <article class="ac-album-card" data-album-open="${_(e.id)}">
        <div class="ac-album-cover" data-coat="culture-memorial">
          <div class="pt-cover" style="position:absolute;inset:0;border:0">
            <svg class="pt-draft-svg" viewBox="0 0 180 112" aria-hidden="true"><rect class="pt-bg" width="180" height="112"/><path class="pt-grid" d="M30 0V112M60 0V112M90 0V112M120 0V112M150 0V112M0 28H180M0 56H180M0 84H180"/><rect class="pt-topbar" width="180" height="5"/></svg>
            ${e.coverThumbUrl?`<img class="pt-photo" src="${_(e.coverThumbUrl)}" alt="${_(e.title)}" loading="lazy" />`:``}
          </div>
          <span class="ac-memo-vis">${de(e.visibility||`private`,`data-album-vis`,e.id)}</span>
        </div>
        <div class="pt-body">
          <div class="pt-name">${_(e.title)}</div>
          <div class="pt-foot"><span>${e.count||0} 张照片</span><span>${v(e.visibility)}</span></div>
        </div>
      </article>`).join(``)}</div><div class="ac-work-tip">按「相册封面」成卡，不按单张照片刷屏；点右上角角标可直接切换相册可见性。</div>`,u(e)}function ge(){if(T.isOpen(g))return;let e=document.createElement(`div`);e.className=`mc-sheet-box`,e.innerHTML=`<div class="mc-sheet-band"><span>登录牛马旅行（团队账号）</span><button type="button" data-lg-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div class="card fr-form" style="margin:0">
          <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
          <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
          <button class="pl-btn primary big" id="ad-login" type="button">登录</button>
          <div class="fr-err" id="ad-err"></div>
          <div class="fr-note">还没有账号？请联系组长在「设置 → 成员管理」里开通（本站不开放公开注册）。</div>
        </div>
      </div>`,T.open({id:g,modal:!0,el:e}),e.querySelector(`[data-lg-close]`).onclick=()=>T.close(g,`x`);let t=async()=>{let t=e.querySelector(`#ad-err`);t.textContent=``;let n=e.querySelector(`#ad-login`);n.disabled=!0;try{await pe(e.querySelector(`#ad-user`).value.trim(),e.querySelector(`#ad-pass`).value),T.close(g,`ok`),await U(),K(),W(!0),G(!0)}catch(e){t.textContent=e.message,n.disabled=!1}};e.querySelector(`#ad-login`).onclick=t,e.querySelector(`#ad-pass`).onkeydown=e=>{e.key===`Enter`&&t()}}function _e(){return T.isOpen(h)}function Y(){return document.getElementById(`ac-body`)}function ve(){if(!O)return[[`appearance`,`外观与小卡`],[`ai`,`AI 接入`],[`data`,`数据与备份`]];let e=[[`mine`,`资料与密码`],[`appearance`,`外观与小卡`],[`ai`,`AI 接入`],[`data`,`数据与备份`]];return O.role===`admin`&&(e.push([`members`,`成员管理`]),e.push([`system`,`系统与备份`])),e}function X(e){if(!Z)return;let t=ve();t.some(([t])=>t===e)||(e=t[0][0]),Q=e;let n=Z.querySelector(`.ac-set-tabs`);n&&(n.innerHTML=`<div class="text-tabs" style="border-bottom:0">${t.map(([t,n])=>`<button type="button" class="text-tab${e===t?` is-on`:``}" data-set-tab="${t}">${n}</button>`).join(``)}</div>`),Y()&&(e===`mine`?xe():e===`appearance`?be():e===`ai`?Se():e===`data`?we():e===`members`?$().then(()=>{if(A){let e=Y();e&&e.insertAdjacentHTML(`afterbegin`,`<div class="ac-banner">${A}</div>`),A=``}}):e===`system`&&Ee())}let Z=null,Q=`appearance`;function ye(e=null){if(_e()){e&&X(e);return}let t=document.createElement(`div`);t.className=`ac-set-sheet`,Z=t,Q=e||ve()[0][0],t.innerHTML=`<div class="ac-set-band">
        <button type="button" class="ac-set-back" data-set-close>‹ 返回我的</button>
        <span>设置与资料</span>
        <button type="button" class="ac-set-back" data-set-close aria-label="关闭设置">×</button>
      </div>
      <div class="ac-set-tabs"></div>
      <div id="ac-body" class="ac-set-body"></div>`,T.open({id:h,modal:!0,el:t,onClose:()=>{Z===t&&(Z=null)}}),t.addEventListener(`click`,e=>{if(e.target.closest(`[data-set-close]`)){T.close(h,`back`);return}let t=e.target.closest(`[data-set-tab]`);t&&X(t.dataset.setTab)}),X(Q)}function be(){let e=Y();e&&(e.innerHTML=`<div class="ef-account-panel" id="ac-theme-host"></div>`,le(document.getElementById(`ac-theme-host`)))}function xe(){let e=Y();e&&O&&(e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${_(O.username)}</b> · 角色：${O.role===`admin`?`管理员`:`成员`}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${_(O.display||``)}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save" type="button">保存昵称</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save" type="button">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>`,document.getElementById(`pf-save`).onclick=async()=>{let e=document.getElementById(`pf-display`).value.trim();if(!e)return H(`昵称不能为空`);try{O=(await f(`/api/v1/auth/me`,{method:`PATCH`,body:{display:e}})).user,t(D,O),H(`昵称已更新`),K(),xe()}catch(e){H(`保存失败：`+e.message)}},document.getElementById(`pw-save`).onclick=async()=>{let e=document.getElementById(`pw-old`).value,t=document.getElementById(`pw-new`).value;if(t.length<8)return H(`新密码至少 8 位`);try{await f(`/api/v1/auth/password`,{method:`POST`,body:{oldPassword:e,newPassword:t}}),document.getElementById(`pw-old`).value=``,document.getElementById(`pw-new`).value=``,H(`密码已修改，其他设备已退出登录`)}catch(e){H(`修改失败：`+e.message)}})}function Se(){let e=Y();if(!e)return;let t=E.custom;e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions" value="${_(t.endpoint||``)}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${_(t.model||``)}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${_(t.key||``)}"></label>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save" type="button">保存到本机</button>
          <button class="pl-btn small" id="ai-test" type="button">测试连接</button>
          <button class="pl-btn small danger" id="ai-clear" type="button">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>`,document.getElementById(`ai-save`).onclick=()=>{let e=document.getElementById(`ai-ep`).value.trim();if(e&&!/^https?:\/\//i.test(e))return H(`Endpoint 需以 https:// 开头`);E.custom={endpoint:e,model:document.getElementById(`ai-model`).value.trim(),key:document.getElementById(`ai-key`).value.trim()},H(e?`已保存到本机浏览器`:`已清空自定义配置`)},document.getElementById(`ai-clear`).onclick=()=>{confirm(`清除本机浏览器里保存的自定义 AI 配置与 Key？`)&&(E.clearCustom(),H(`已清除本机已存 Key`),Se())},document.getElementById(`ai-test`).onclick=async()=>{let e=document.getElementById(`ai-test`),t=document.getElementById(`ai-msg`),n=document.getElementById(`ai-ep`).value.trim(),r=document.getElementById(`ai-key`).value.trim(),i=document.getElementById(`ai-model`).value.trim();if(!n||!/^https?:\/\//i.test(n)){t.textContent=`请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）`;return}if(!i){t.textContent=`请填写模型名`;return}e.disabled=!0,t.textContent=`测试中（浏览器直连你的接口）…`;let a=Date.now();try{let e=await fetch(n,{method:`POST`,headers:{"Content-Type":`application/json`,...r?{Authorization:`Bearer ${r}`}:{}},body:JSON.stringify({model:i,max_tokens:16,messages:[{role:`user`,content:`请只回复两个字：正常`}]})}),o=await e.json().catch(()=>({}));if(!e.ok)throw Error(o&&o.error&&o.error.message||o&&o.error||`HTTP ${e.status}`);let s=o&&o.choices&&o.choices[0]&&o.choices[0].message&&o.choices[0].message.content||`（无文本输出）`;t.textContent=`连接正常 · 耗时 ${((Date.now()-a)/1e3).toFixed(1)}s · 回复：${String(s).slice(0,60)}`}catch(e){t.textContent=`测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`}finally{e.disabled=!1}}}async function Ce(){try{M||=await a();let e=await M.store.exportAll(),t=new Date().toISOString().slice(0,10);await oe(`niuma-backup-${t}.json`,JSON.stringify(e,null,2),`application/json`),M.store.setMeta&&await M.store.setMeta(`backup:lastExportAt`,Date.now()).catch(()=>{}),H(`已导出全量备份 JSON（含打卡、行程、轨迹、偏好）`)}catch(e){H(`导出失败：`+(e.message||`未知错误`))}}function we(){let e=Y();if(!e)return;e.innerHTML=`
      ${ae()?`<div class="card fr-form">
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
      </div>`;let t=document.getElementById(`ac-open-shell`);t&&(t.onclick=()=>{ie(`NativeShell`,`openShell`).catch(e=>H(`打开失败：`+(e.message||e)))}),document.getElementById(`ac-export-json`).onclick=()=>void Ce()}async function $(){let e=Y();if(e){e.innerHTML=`<div class="pl-empty">加载成员中…</div>`;try{k=(await f(`/api/v1/users`)).users||[]}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${_(t.message)}</div>`;return}Te()}}function Te(){let e=Y();if(!e||!O)return;e.innerHTML=`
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
        <div class="ad-sec-title">全部成员（${k.length}）</div>
        ${k.map(e=>`
          <div class="fr-ckrow" style="flex-wrap:wrap">
            <div>
              <b>${_(e.username)}</b> <span class="fr-note">${_(e.display&&e.display!==e.username?`· `+e.display:``)}</span>
              <div class="fr-note">${e.role===`admin`?`管理员`:`成员`} · ${e.disabled?`已停用`:`正常`} · 帖子 ${e.postCount||0}</div>
            </div>
            <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
              <button class="pl-btn small" type="button" data-reset="${_(e.id)}" data-name="${_(e.username)}">重置密码</button>
              <button class="pl-btn small" type="button" data-role="${_(e.id)}" data-next="${e.role===`admin`?`member`:`admin`}">${e.role===`admin`?`取消管理员`:`设为管理员`}</button>
              ${e.id===O.id?``:`<button class="pl-btn small" type="button" data-dis="${_(e.id)}" data-next="${+!e.disabled}">${e.disabled?`启用`:`停用`}</button>`}
              ${e.id===O.id?``:`<button class="pl-btn small danger" type="button" data-del="${_(e.id)}" data-name="${_(e.username)}">删除</button>`}
            </div>
          </div>`).join(``)}
      </div>`;let t=e=>{A=e,_e()?X(`members`):K()};document.getElementById(`nw-gen`).onclick=()=>{document.getElementById(`nw-pass`).value=fe(12)},document.getElementById(`nw-create`).onclick=async()=>{let e=document.getElementById(`nw-user`).value.trim(),n=document.getElementById(`nw-pass`).value,r=document.getElementById(`nw-display`).value.trim(),i=document.getElementById(`nw-role`).value;try{await f(`/api/v1/users`,{method:`POST`,body:{username:e,password:n,display:r,role:i}}),t(`已创建成员 <b>${_(e)}</b>，初始密码 <b>${_(n)}</b>（请复制发给同伴，首次登录后建议改密）`)}catch(e){H(`创建失败：`+e.message)}},e.querySelectorAll(`[data-reset]`).forEach(e=>{e.onclick=async()=>{let n=prompt(`为 ${e.dataset.name} 设置新密码（至少 8 位）：`,fe(12));if(n)try{await f(`/api/v1/users/${e.dataset.reset}`,{method:`PATCH`,body:{password:n}}),t(`<b>${_(e.dataset.name)}</b> 的密码已重置为：<b>${_(n)}</b>（请复制发给本人）`)}catch(e){H(`重置失败：`+e.message)}}}),e.querySelectorAll(`[data-role]`).forEach(e=>{e.onclick=async()=>{let t=e.dataset.next;if(t!==`member`||confirm(`取消该账号的管理员权限？`))try{await f(`/api/v1/users/${e.dataset.role}`,{method:`PATCH`,body:{role:t}}),await $(),H(`角色已更新`)}catch(e){H(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-dis]`).forEach(e=>{e.onclick=async()=>{let t=e.dataset.next===`1`;if(!t||confirm(`停用该成员？其当前登录会立即失效。`))try{await f(`/api/v1/users/${e.dataset.dis}`,{method:`PATCH`,body:{disabled:t}}),await $(),H(t?`已停用`:`已启用`)}catch(e){H(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-del]`).forEach(e=>{e.onclick=async()=>{if(confirm(`确定删除成员「${e.dataset.name}」？其发布的所有帖子也会一并删除，不可恢复。`))try{await f(`/api/v1/users/${e.dataset.del}`,{method:`DELETE`}),await $(),H(`成员及其帖子已删除`)}catch(e){H(`删除失败：`+e.message)}}})}async function Ee(){let e=Y();if(!e)return;e.innerHTML=`<div class="pl-empty">加载照片库配置中…</div>`;let t={url:``,hasKey:!1,allowedHosts:[]};try{t=await f(`/api/v1/admin/immich/config`)}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${_(t.message)}</div>`;return}let n=Y();n&&n===e&&(e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">照片库连接（NAS Immich）</div>
        <div class="fr-note">用于相册页「从 NAS / Immich 导入」。Key 以 AES-256-GCM 加密保存在服务器数据目录，接口与页面均不回显明文。当前状态：<b>${t.hasKey?`已保存 Key`:`尚未配置 Key`}</b>。</div>
        <label>Immich 服务地址 <input id="im-cfg-url" value="${_(t.url||``)}" placeholder="https://nas.julyyunna.art:2283 或内网地址" autocomplete="off"></label>
        <label>Immich API Key <input id="im-cfg-key" type="password" autocomplete="new-password" placeholder="${t.hasKey?`已保存（留空保持不变）`:`粘贴 Immich 后台生成的 API Key`}"></label>
        <label class="fr-note" style="display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="im-cfg-clear" style="width:auto"> 清除服务器上已保存的 Immich Key</label>
        <div class="fr-note">服务端 SSRF 域名白名单（当前允许）：${_((t.allowedHosts||[]).join(`, `))}。如需其它域名请加入服务器 /etc/niuma-api.env 的 IMMICH_ALLOWED_HOSTS 后重启 niuma-api。</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="im-cfg-save" type="button">保存连接配置</button>
          <button class="pl-btn small" id="im-cfg-test" type="button">测试已保存的连接</button>
        </div>
        <div class="fr-note" id="im-cfg-msg"></div>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">目录导入（备选：服务器本地目录批量导入）</div>
        <div class="fr-note">把 JPG 照片先上传到服务器 <code>/srv/niuma/media-import/</code> 下的子目录，再填该子目录完整路径导入（默认私有，防止批量公开）。</div>
        <label>服务器目录路径 <input id="dir-imp-path" placeholder="/srv/niuma/media-import/批次名" autocomplete="off"></label>
        <label>导入到相册（留空自动新建）<input id="dir-imp-title" placeholder="目录导入相册"></label>
        <label>可见性 <select id="dir-imp-vis"><option value="private">私有（仅自己）</option><option value="team">团队可见</option><option value="public">公开（任何人）</option></select></label>
        <div style="margin-top:var(--sp-2)"><button class="pl-btn primary" id="dir-imp-btn" type="button">执行目录导入</button></div>
        <div class="fr-note" id="dir-imp-msg"></div>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">数据库手动备份</div>
        <div class="fr-note">自动备份：每天 03:53 备份到服务器 <code>/srv/niuma/backups/</code>（保留 14 天）。也可随时手动生成一份一致性备份快照。</div>
        <button class="pl-btn primary" id="bk-now-btn" type="button">立即手动备份数据库</button>
        <div class="fr-note" id="bk-now-msg"></div>
      </div>`,document.getElementById(`im-cfg-save`).onclick=async()=>{let e=document.getElementById(`im-cfg-url`).value.trim(),t=document.getElementById(`im-cfg-key`).value.trim(),n=document.getElementById(`im-cfg-clear`).checked,r=document.getElementById(`im-cfg-msg`);try{await f(`/api/v1/admin/immich/config`,{method:`PUT`,body:{url:e,...t?{apiKey:t}:{},...n?{clearKey:!0}:{}}}),H(`照片库连接已保存`),Ee()}catch(e){r.textContent=`保存失败：`+e.message}},document.getElementById(`im-cfg-test`).onclick=async()=>{let e=document.getElementById(`im-cfg-msg`);e.textContent=`正在测试连接…`;try{let t=await f(`/api/v1/admin/immich/test`,{method:`POST`,body:{}});e.textContent=t.ok?`连接正常（Immich ping 成功）`:`连接失败：`+(t.error||`未知错误`)}catch(t){e.textContent=`测试失败：`+t.message}},document.getElementById(`dir-imp-btn`).onclick=async()=>{let e=document.getElementById(`dir-imp-msg`);e.textContent=`正在导入目录…`;try{let t=document.getElementById(`dir-imp-path`).value.trim(),n=document.getElementById(`dir-imp-title`).value.trim(),r=document.getElementById(`dir-imp-vis`).value,i=await f(`/api/v1/admin/import-directory`,{method:`POST`,body:{dirPath:t,...n?{albumTitle:n}:{},visibility:r}});e.textContent=`导入完成：成功 ${i.imported} 张，跳过重复 ${i.skipped} 张，失败 ${i.failed} 张。可到「相册」页查看。`,H(`目录导入完成`)}catch(t){e.textContent=`导入失败：`+t.message}},document.getElementById(`bk-now-btn`).onclick=async()=>{let e=document.getElementById(`bk-now-msg`);e.textContent=`正在生成一致性备份…`;try{let t=await f(`/api/v1/admin/backup`,{method:`POST`,body:{}});e.textContent=`已生成备份文件 ${t.file}（${(t.sizeBytes/1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`,H(`手动备份完成`)}catch(t){e.textContent=`备份失败：`+t.message}})}C(w,`click`,async e=>{let t=e.target;if(t.closest(`#ac-out`)){await me();return}if(t.closest(`[data-open-login]`)){ge();return}let n=t.closest(`[data-open-settings]`);if(n){ye(n.dataset.openSettings);return}let r=t.closest(`[data-note-vis]`);if(r){e.stopPropagation();let t=r.dataset.noteVis,n=B.items.find(e=>e.id===t);if(!n)return;let i=ue(n.visibility),a=n.visibility;n.visibility=i,J();try{await p().updatePost(t,{visibility:i}),H(`笔记已设为「${v(i)}」`)}catch(e){n.visibility=a,J(),H(`可见性修改失败：`+e.message)}return}let i=t.closest(`[data-album-vis]`);if(i){e.stopPropagation();let t=i.dataset.albumVis,n=V.items.find(e=>e.id===t);if(!n)return;let r=ue(n.visibility||`private`);if(r===`public`&&!confirm(`公开后任何人无需登录即可查看该相册内公开照片（精确 GPS 默认仍隐藏），确认设为公开？`))return;let a=n.visibility;n.visibility=r,J();try{await m().updateAlbum(t,{visibility:r}),H(`相册已设为「${v(r)}」`)}catch(e){n.visibility=a,J(),H(`相册可见性修改失败：`+e.message)}return}let a=t.closest(`[data-work-tab]`);if(a){R.tab=a.dataset.workTab,R.visFilter=`all`,K(),O&&R.tab===`note`&&W(),O&&R.tab===`album`&&G();return}if(t.closest(`[data-retry-posts]`)){W(!0);return}if(t.closest(`[data-retry-albums]`)){G(!0);return}let o=t.closest(`[data-note-open]`);if(o){let e=o.dataset.pointId;if(e&&L){L.openById(e);return}let t=B.items.find(e=>e.id===o.dataset.noteOpen);t&&De(t);return}let s=t.closest(`[data-album-open]`);if(s){window.location.href=`./album.html?open=`+encodeURIComponent(s.dataset.albumOpen);return}let c=t.closest(`[data-track-open]`);if(c){Oe(c.dataset.trackOpen);return}let l=t.closest(`#ac-works .place-tile`);if(l&&L&&R.tab===`visit`){let e=l.getAttribute(`data-card-pid`);e&&L.openById(e)}}),C(w,`change`,e=>{e.target&&e.target.id===`ac-vis-filter`&&(R.visFilter=e.target.value,J())});function De(e){let t=document.createElement(`div`);t.className=`mc-sheet-box`,t.innerHTML=`<div class="mc-sheet-band"><span>笔记全文 · ${v(e.visibility)}</span><button type="button" data-nt-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body"><div style="font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word"></div><div style="font-size:12px;color:var(--ef-mut);margin-top:var(--sp-2)">发布于 ${_(y(e.createdAt||e.updatedAt))}</div></div>`,t.querySelector(`.mc-sheet-body div`).textContent=(e.title?e.title+`

`:``)+(e.body||``),t.querySelector(`[data-nt-close]`).onclick=()=>T.close(`account-text-sheet`,`x`),T.open({id:`account-text-sheet`,modal:!0,el:t})}function Oe(e){let t=I.find(t=>t.id===e);if(!t)return;let n=t.summary&&Number.isFinite(t.summary.distanceM)?(t.summary.distanceM/1e3).toFixed(2)+` km`:`—`,r=document.createElement(`div`);r.className=`mc-sheet-box`,r.innerHTML=`<div class="mc-sheet-band"><span>轨迹详情</span><button type="button" data-tr-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div style="font-size:16px;font-weight:800">${_(t.title||`未命名轨迹`)}</div>
        <div class="fr-note">里程 ${n} · 日期 ${_(y(t.startMs||t.createdAtMs))} · 来源 ${_(t.source||`gpx`)}</div>
        <a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去地图 GPX 工具箱回放/管理</a>
      </div>`,r.querySelector(`[data-tr-close]`).onclick=()=>T.close(`account-track-sheet`,`x`),T.open({id:`account-track-sheet`,modal:!0,el:r})}let ke=(async()=>{if(D)try{O=(await f(`/api/v1/auth/me`)).user,t(D,O)}catch{e(),D=``,O=null}if(s().getAll().then(e=>{N=new Map((e||[]).map(e=>[e.id,e])),b||J()}).catch(()=>{}),await U(),L=se({visitRepo:M,isVisited:e=>!!(P&&P[e.id]),onToggleVisit:async e=>{M||=await a(),await M.toggle(e),P=M.getCheckins()||{},J()},onAfterSave:async()=>{await U()}}),K(),O&&(W(),G()),j.get(`view`)===`settings`||j.get(`tab`)===`appearance`){try{let e=new URL(window.location.href);e.searchParams.delete(`view`),e.searchParams.delete(`tab`),window.history.replaceState(null,``,e.pathname+e.search)}catch{}ye(j.get(`tab`)===`appearance`?`appearance`:null)}})();return{ready:Promise.resolve(ke),dispose(){if(!b){b=!0;for(let e of S)try{clearInterval(e)}catch{}if(S.clear(),T.isOpen(h)&&T.close(h,`dispose`),T.isOpen(g)&&T.close(g,`dispose`),T.isOpen(`account-text-sheet`)&&T.close(`account-text-sheet`,`dispose`),T.isOpen(`account-track-sheet`)&&T.close(`account-track-sheet`,`dispose`),L){try{L.destroy()}catch{}L=null}for(let e of x.splice(0))try{e()}catch{}}}}}b(),re(),i();