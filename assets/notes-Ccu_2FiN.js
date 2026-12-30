const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./runtime-sync-MjS7hEi7.js","./rolldown-runtime-hePW80VL.js","./sw-register-DvUrMQDr.js","./sw-register-DzXTO2lt.css","./local-date-BVI5VoZW.js","./place-directory-Demu3NWU.js","./legacy-import-Chd6W9t5.js","./service-BjSqqmSE.js","./callout-CDw7bZvg.js","./http-CeXbkS3w.js","./posts-D_lpZ0Gx.js","./track-store-CVRKYnpg.js"])))=>i.map(i=>d[i]);
import{d as e,f as t,p as n,t as r,u as i}from"./sw-register-DvUrMQDr.js";import{a,n as o}from"./regions-B1YHvA7W.js";import{a as s,t as c}from"./local-date-BVI5VoZW.js";import{t as l}from"./rating-summary-BsTJvWee.js";import{t as u}from"./place-directory-Demu3NWU.js";import{n as d,r as f,t as p}from"./visit-repository-SAaWwUGl.js";import{t as m}from"./preload-helper-HclGiUj8.js";import{t as h}from"./ui-icons-D96r9klk.js";import{n as g,t as _}from"./degraded-banner-hzSLYqFK.js";import{t as v}from"./app-nav-Z1gkgXUV.js";import{n as y}from"./http-CeXbkS3w.js";import{t as b}from"./photos-C6vjRtTV.js";import{n as x}from"./photo-url-kE8HWde9.js";import{t as S}from"./data-safety-DjiCY0xo.js";/* empty css                  *//* empty css             */import{a as C,i as w,n as T,o as E,r as D,t as O}from"./note-reader-CoRMY_V1.js";import{t as k}from"./posts-D_lpZ0Gx.js";import{t as A}from"./photo-picker-sheet-QrRlk888.js";function j(){return m(()=>import(`./runtime-sync-MjS7hEi7.js`).then(e=>e.r).then(e=>e.getUserSyncEngine()),__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11]),import.meta.url)}function M(e){if(!e||typeof e!=`object`)return null;let t=e.engine&&typeof e.engine==`object`?e.engine:e;return!t||typeof t!=`object`||typeof t.subscribe!=`function`&&typeof t.enqueueOfflineMoment!=`function`?null:t}var N=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function P(t,{points:r=[],initialPointId:a=``,onToast:o,onAuthChange:c}={}){let l=e=>{let t=e.target;t&&t.tagName===`IMG`&&t.closest&&t.closest(`.xhs-card-cover`)&&t.classList.add(`is-broken`)};t.addEventListener(`error`,l,!0);let u=o||(e=>globalThis.alert?.(e)),d=k(),f=new Map(r.map(e=>[e.id,e])),p=null,m=[],g=0,_=`all`,v=a||``,S=!1,P=!1,F=[],I=null,L=!1;async function R(e=!1){e&&(m=[],g=0);let t=e?0:m.length,n=new URLSearchParams({limit:`50`,offset:String(t)});(_===`moment`||_===`note`)&&n.set(`kind`,_),_===`mine`&&n.set(`mine`,`1`),v&&n.set(`pointId`,v);let r=await y(`/api/v1/posts?${n.toString()}`,{timeoutMs:15e3});m=e?r.posts||[]:[...m,...r.posts||[]],g=Number(r.total||m.length)}async function z(){if(!p){F=[];return}try{let e=M(await j().catch(()=>null));if(!e||typeof e.subscribe!=`function`||typeof e.getPendingMoments!=`function`)return;I||=e.subscribe(t=>{try{F=(e.getPendingMoments()||[]).map(e=>({id:`ob-${e.id}`,raw:e,pointId:e.data?.pointId||``})),L&&t&&t.pendingCount===0&&(L=!1,R(!0).then(G).catch(()=>{})),t&&t.pendingCount>0&&(L=!0),V()}catch{}}),F=(e.getPendingMoments()||[]).map(e=>({id:`ob-${e.id}`,raw:e,pointId:e.data?.pointId||``})),V()}catch{}}function B(e){e.innerHTML=`
      <div class="card fr-login">
        <h3 style="margin:0 0 8px">登录后发布笔记与心得</h3>
        <label>账号 <input id="ps-user" autocomplete="username"></label>
        <label>密码 <input id="ps-pass" type="password" autocomplete="current-password"></label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="pl-btn primary" id="ps-login-go">登录</button>
          <button class="pl-btn small" id="ps-login-cancel">取消</button>
        </div>
        <div class="fr-err" id="ps-login-err"></div>
      </div>`,t.querySelector(`#ps-login-cancel`).onclick=()=>{S=!1,H()};let r=async()=>{let e=t.querySelector(`#ps-login-err`);e.textContent=``;try{let e=await y(`/api/v1/auth/login`,{method:`POST`,body:{username:t.querySelector(`#ps-user`).value.trim(),password:t.querySelector(`#ps-pass`).value},token:``});n(e.token,e.user),p=e.user,S=!1,await R(!0).catch(()=>{}),H(),c&&c(p),u(`登录成功`)}catch(t){e.textContent=t.message}};t.querySelector(`#ps-login-go`).onclick=r,t.querySelector(`#ps-pass`).onkeydown=e=>{e.key===`Enter`&&r()}}function V(){let e=t.querySelector(`#ps-pending-strip`);if(e){if(!p||!F.length){e.innerHTML=``;return}e.innerHTML=`<div class="card" style="margin-bottom:10px"><b>待同步心得（${F.length}）</b><div class="fr-note">以下心得已保存在本机队列，联网后自动上传（客户端幂等，不会重复发帖）：</div>`+F.map(e=>`<div style="margin-top:6px;font-size:13px">[待同步] ${N(e.raw.data?.body||``)}</div>`).join(``)+`</div>`}}function H(){let e=v?f.get(v):null;t.innerHTML=`
      <div class="fr-top" style="margin-bottom:var(--sp-2)">
        <span class="fr-note">${p?`你好，<b>${N(p.display||p.username)}</b>`:`<b>公开广场</b> · 不登录也能看`}</span>
        <span style="display:flex;gap:var(--sp-2);align-items:center">
          ${p?`<a class="pl-btn small" href="./account.html" style="text-decoration:none">我的</a>`:``}
          ${p?`<button type="button" class="pl-btn small" id="ps-out">退出</button>`:`<button type="button" class="pl-btn small" id="ps-show-login">${S?`收起登录`:`登录`}</button>`}
        </span>
      </div>
      <div id="ps-top-slot"></div>

      <div class="xhs-toolbar">
        <div class="xhs-tabs" role="group" aria-label="心得列表筛选">
          ${[[`all`,`推荐`],[`moment`,`实况`],[`note`,`笔记`],...p?[[`mine`,`我的`]]:[]].map(([e,t])=>`<button type="button" class="xhs-tab${_===e?` is-on`:``}" data-f="${e}" aria-pressed="${_===e}">${t}</button>`).join(``)}
        </div>
        <div class="xhs-toolbar-right">
          ${p?`<button type="button" class="xhs-compose-btn" data-ps-compose-toggle>${P?`收起`:`+ 发布`}</button>`:`<button type="button" class="xhs-compose-btn" data-ps-login-pub>${S?`收起登录`:`登录发布`}</button>`}
        </div>
      </div>

      ${p?`
      <div id="ps-compose-panel" class="xhs-compose-panel"${P?``:` hidden`}>
      <div class="card fr-form" style="margin-bottom:var(--sp-3)">
        <div class="xhs-compose-head">
          <span class="xhs-compose-title">发布新笔记 / 心得（即发即见）</span>
          <button type="button" class="xhs-compose-close" data-ps-compose-close>收起</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <select id="ps-kind" style="flex:1;min-width:130px">
            <option value="moment">点位心得 / 实况</option>
            <option value="note">旅行笔记（支持 Markdown）</option>
          </select>
          <select id="ps-vis" style="flex:1;min-width:190px">
            <option value="private" selected>仅自己可见（默认 · 连管理员也不读正文）</option>
            <option value="team">团队可见（仅登录成员可读）</option>
            <option value="public">公开（任何人含游客可看，需显式选择）</option>
          </select>
        </div>
        <div class="fr-note" id="ps-vis-hint" style="margin-top:4px">私人内容只有你自己能读到——即使管理员也看不到正文。</div>
        <input id="ps-point" list="ps-dl" placeholder="关联点位（可选，输入名称选择，如 红场）" value="${N(e?e.name:``)}" autocomplete="off">
        <datalist id="ps-dl">${r.filter(e=>!e.pending).map(e=>`<option value="${N(e.name)}">${N(e.city)}</option>`).join(``)}</datalist>
        <input id="ps-title" maxlength="120" placeholder="标题（笔记建议填，心得可留空）">
        <textarea id="ps-body" rows="4" placeholder="正文…支持 Markdown 标题、加粗与图片（点位心得可离线暂存自动上传）"></textarea>
        <div class="fr-note" style="display:flex;justify-content:flex-end;margin-top:4px"><button type="button" class="pl-btn small" id="ps-insert-photo">插入照片</button></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="ps-rating" type="number" min="1" max="5" step="0.5" placeholder="我的评分 1–5（可选，存私人米其林）" style="flex:1;min-width:120px">
          <input id="ps-tags" placeholder="标签逗号分隔（可选）" style="flex:2;min-width:160px">
        </div>
        <button class="pl-btn primary big" id="ps-pub">发布</button>
      </div>
      </div>`:``}

      ${v?`<div style="margin:var(--sp-2) 0"><button class="pl-btn small" id="ps-clear-pt">点位筛选：${N(e?e.name:v)} 取消</button></div>`:``}
      <div id="ps-pending-strip"></div>
      <div id="ps-list"></div>`,S&&B(t.querySelector(`#ps-top-slot`)),V();let n=t.querySelector(`#ps-out`);n&&(n.onclick=async()=>{try{await y(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}i(),p=null,F=[],_=`all`,O(`logout`),await R(!0).catch(()=>{}),H(),c&&c(null)});let a=t.querySelector(`#ps-show-login`);a&&(a.onclick=()=>{S=!S,H()});let o=t.querySelector(`[data-ps-login-pub]`);o&&(o.onclick=()=>{S=!S,H()});let s=t.querySelector(`[data-ps-compose-toggle]`);s&&(s.onclick=()=>{if(P=!P,H(),P){let e=t.querySelector(`#ps-title`);e&&e.focus()}});let l=t.querySelector(`[data-ps-compose-close]`);l&&(l.onclick=()=>{P=!1,H()}),t.querySelectorAll(`[data-f]`).forEach(e=>{e.onclick=async()=>{_=e.dataset.f,O(`filter`),await R(!0).catch(e=>u(e.message)),H()}});let d=t.querySelector(`#ps-clear-pt`);d&&(d.onclick=async()=>{v=``,await R(!0).catch(()=>{}),H()}),p&&U(),G()}function U(){let e=t.querySelector(`#ps-kind`),n=t.querySelector(`#ps-vis`),i=t.querySelector(`#ps-vis-hint`),a=()=>{i.textContent=n.value===`public`?`公开后任何人（含未登录游客）都能看到这条内容。`:n.value===`team`?`团队可见：仅登录的小团队成员可读，游客与外部公开页看不到。`:`私人内容只有你自己能读到——即使管理员也看不到正文。`};n.onchange=a,a();let o=t.querySelector(`#ps-insert-photo`);o&&(o.onclick=()=>{A({api:b(),multi:!0,title:`插入照片到正文`,onPick:n=>{let r=t.querySelector(`#ps-body`);if(!r||!n.length)return;let i=n.map(e=>x(e.id,e.note||`照片`)).join(`

`),a=typeof r.selectionStart==`number`?r.selectionStart:r.value.length,o=typeof r.selectionEnd==`number`?r.selectionEnd:r.value.length,s=r.value.slice(0,a),c=r.value.slice(o),l=s&&!s.endsWith(`
`)?`

`:``,d=c&&!c.startsWith(`
`)?`

`:``;r.value=s+l+i+d+c,r.focus(),e&&e.value===`moment`&&(e.value=`note`,u(`已切换为「笔记」格式以显示插入的照片`))}})}),t.querySelector(`#ps-pub`).onclick=async()=>{let i=t.querySelector(`#ps-pub`),a=e.value,o=t.querySelector(`#ps-title`).value.trim(),c=t.querySelector(`#ps-body`).value.trim(),l=t.querySelector(`#ps-point`).value.trim(),f=r.find(e=>e.name===l),p=t.querySelector(`#ps-rating`).value.trim(),m=p===``?null:Number(p),h=t.querySelector(`#ps-tags`).value.split(/[,，]/).map(e=>e.trim()).filter(Boolean).slice(0,10),g=n.value,y=typeof navigator>`u`||navigator.onLine!==!1;if(a===`moment`&&!c)return u(`心得正文不能为空`);if(a===`note`&&!c&&!o)return u(`请填写标题或正文`);if(m!==null&&(!Number.isFinite(m)||m<1||m>5))return u(`评分需在 1–5 之间（0.5 步进）`);if(m!==null&&!f)return u(`填写评分时需先从下拉列表选择关联点位（评分独立存入私人米其林）`);if(l&&!f)return u(`请从下拉列表中选择有效点位名（或留空不关联点位）`);if(!y&&a===`note`)return u(`当前离线：长文笔记请联网后发布；点位心得可离线暂存自动同步`);let b={kind:a,visibility:g,title:o,body:c,pointId:f?f.id:``,tags:h};i.disabled=!0;try{if(m!==null&&f){let e=await(await s()).savePlaceRating({placeId:f.id,overall:m,visibility:g});if(!e.ok)throw Error(e.error||`评分保存失败`);y&&j().then(e=>e&&e.engine?e.engine.syncNow():null).catch(()=>{})}if(a===`moment`&&!y){let e=M(await j());if(!e||typeof e.enqueueOfflineMoment!=`function`)throw Error(`离线同步队列不可用`);await e.enqueueOfflineMoment(b),u(`当前离线：心得已存入本机待同步队列，联网后自动发布`),P=!1,await z(),H();return}await d.createPost(b),u(`已发布`),P=!1,_=`all`,v=``,await R(!0),H()}catch(e){if(a===`moment`&&e.status===0)try{let e=M(await j());if(!e||typeof e.enqueueOfflineMoment!=`function`)throw Error(`离线同步队列不可用`);await e.enqueueOfflineMoment(b),u(`网络不稳定：心得已存入本机待同步队列，联网后自动补发`),P=!1,await z(),H();return}catch{}u(`发布失败：`+e.message),i.disabled=!1}}}function W(e){let t=m.find(t=>t.id===e);t&&D({post:t,me:p,points:r,onToast:u,onChanged:e=>{if(e){if(e.type===`delete`)m=m.filter(t=>t.id!==e.id),g=Math.max(0,g-1),G();else if(e.type===`vis`){let t=m.findIndex(t=>t.id===e.post.id);t>=0&&(m=[...m.slice(0,t),{...m[t],visibility:e.post.visibility},...m.slice(t+1)]),G()}}}})}function G(){let e=t.querySelector(`#ps-list`);if(!e)return;let n=m.map(e=>{let t=C(e.body||``),n=t[0]||``,r=E(e,36),i=e.author||(p&&e.ownerId===p.id?p.display||p.username:`旅行成员`),a=e.pointId?f.get(e.pointId)?.name||e.pointId:``,o=T(e.id),s=E(e,40),c=e.visibility===`private`?`仅自己`:e.visibility===`team`?`团队可见`:``;return`
        <article class="xhs-note-card" data-note-card="${N(e.id)}">
          ${n?`<div class="xhs-card-cover"><img src="${N(n)}" alt="${N(r)}" loading="lazy" />${t.length>1?`<span class="xhs-photo-count">${t.length} 图</span>`:``}</div>`:`<div class="xhs-card-cover xhs-text-cover"><span class="xhs-kind-chip">${e.kind===`note`?`笔记`:`实况`}</span><div class="xhs-text-cover-line">${N(s)}</div></div>`}
          <div class="xhs-card-body">
            ${n?`<div class="xhs-card-title">${N(r)}</div>`:``}
            ${a||c?`<div class="xhs-card-loc">${[a,c].filter(Boolean).map(N).join(` · `)}</div>`:``}
            <div class="xhs-card-foot">
              <span class="xhs-card-author">${N(i)}</span>
              <button type="button" class="xhs-fav-btn${o?` is-on`:``}" data-fav-note="${N(e.id)}" aria-label="${o?`取消收藏`:`收藏笔记`}" aria-pressed="${o?`true`:`false`}">${h(`bookmark`)}</button>
            </div>
          </div>
        </article>`}).join(``);e.innerHTML=(n?`<div class="xhs-waterfall" data-testid="notes-waterfall">${n}</div>`:`<div class="pl-empty">还没有内容，来写第一条笔记或心得吧</div>`)+(m.length<g?`<button class="pl-btn big" id="ps-more" style="width:100%;margin-bottom:16px">加载更多（已看 ${m.length}/${g}）</button>`:``);let r=t.querySelector(`#ps-more`);r&&(r.onclick=async()=>{r.disabled=!0;try{await R(!1),G()}catch(e){u(e.message),r.disabled=!1}}),e.querySelectorAll(`[data-fav-note]`).forEach(e=>{e.onclick=t=>{t.stopPropagation();let n=w(e.getAttribute(`data-fav-note`));e.classList.toggle(`is-on`,n),e.setAttribute(`aria-pressed`,n?`true`:`false`),e.setAttribute(`aria-label`,n?`取消收藏`:`收藏笔记`)}}),e.querySelectorAll(`[data-note-card]`).forEach(e=>{e.onclick=()=>W(e.getAttribute(`data-note-card`))})}async function K(){if(e())try{p=(await y(`/api/v1/auth/me`)).user,n(e(),p)}catch{i(),p=null}await R(!0).catch(()=>{}),H(),p&&await z().catch(()=>{})}return{mount:K,async reload(){await R(!0),H(),p&&await z()},setPointFilter(e){v=e||``,_=`all`},destroy(){O(`destroy`);try{t.removeEventListener(`error`,l,!0)}catch{}if(I){try{I()}catch{}I=null}}}}function F(e=null,n={}){let r=!1,i=[],s=new Set,h=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),i.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},v=(e,t,...n)=>{if(!e||typeof e[t]!=`function`)return null;let r=e[t](...n);return typeof r==`function`&&i.push(r),r},y=e||document.getElementById(`notes-app`),b=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),x=e=>({莫斯科:`俄罗斯`,"莫斯科州/近郊":`俄罗斯`,圣彼得堡:`俄罗斯`,叶卡捷琳堡:`俄罗斯`,阿拉木图:`哈萨克斯坦`,哈尔滨:`中国`,伊宁:`中国`,三亚:`中国`})[e]||`其他`,C={中国:0,俄罗斯:1,哈萨克斯坦:2,其他:3},w=new URLSearchParams(location.search),T=w.get(`tab`)===`footprint`||w.get(`view`)===`checkins`||w.get(`place`)?`footprint`:`posts`,E=w.get(`pointId`)||``,D=w.get(`place`)||``,O=[],A={cities:[],cityColors:{}},N=null,F={},I=new Map;async function L(){let e=N&&N.store;if(!e||typeof e.listPlaceRatings!=`function`)return;let t=await e.listPlaceRatings();I=new Map((t||[]).map(e=>[e.placeId||e.id,e]))}let R=new Set,z=``,B=w.get(`place`)||null,V=null,H=null;function U(e){document.querySelectorAll(`.notes-toast`).forEach(e=>e.remove());let t=document.createElement(`div`);t.className=`plan-toast notes-toast show`,t.textContent=e,document.body.appendChild(t),clearTimeout(H),H=setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}let W=()=>O.filter(e=>!e.pending),G=e=>d(F,e);function K(){let e=W(),t=e.filter(e=>G(e.id)),n=O.length-e.length,r=f(F),i={};for(let t of e){let e=x(t.city);i[e]=i[e]||{total:0,done:0},i[e].total++,G(t.id)&&i[e].done++}let a=Object.keys(i).sort((e,t)=>(C[e]??9)-(C[t]??9));return`<section class="dash card">
      <div class="dash-top">
        <div class="ring-lbl">完成度 ${e.length?Math.round(t.length/e.length*100):0}%</div>
        <div class="dash-nums">
          <div class="dn-row"><b>${e.length}</b><span>点位</span></div>
          <div class="dn-row"><b class="dn-done">${t.length}</b><span>已打卡</span></div>
          <div class="dn-row"><b>${r}</b><span>累计次数</span></div>
          <div class="dn-row"><b>${n}</b><span>待核</span></div>
        </div>
      </div>
      <div class="dash-countries">${a.map(e=>`<span class="cc-chip">${b(e)} <b>${i[e].done}</b>/${i[e].total}</span>`).join(``)}</div>
      <div class="dash-cities">
        ${[...A.cities].filter(t=>e.some(e=>e.city===t)).map(t=>{let n=e.filter(e=>e.city===t),r=n.filter(e=>G(e.id)).length;return`<div class="dc-row"><span class="dc-name">${b(t)}</span><span class="dc-bar"><i style="width:${n.length?Math.round(r/n.length*100):0}%"></i></span><span class="dc-num">${r}/${n.length}</span></div>`}).join(``)}
      </div>
    </section>`}function q(e,t){let n=l(e),r=t&&t.dims||{},i=t&&t.overall!=null?`<div class="fr-note">已存综合分：${b(t.overall)}（选择下方维度分保存后按维度计）</div>`:``,a=t?`<div class="fr-note">当前评分可见性：${t.visibility===`public`?`公开（计入公开均分）`:t.visibility===`team`?`团队可见`:`仅自己可见`}</div>`:``;return`<div style="margin-top:6px">
      <div class="fr-note">我的私人米其林维度分（5 为最好，全部正向；默认仅自己可见，点「公开为心得」同步公开评分）：</div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:4px">
        ${n.map(e=>`<label style="display:flex;justify-content:space-between;align-items:center;gap:6px">${b(e)}
          <select data-rdim="${b(e)}" style="min-width:76px">
            <option value="">未评</option>
            ${[5,4,3,2,1].map(t=>`<option value="${t}" ${Number(r[e])===t?`selected`:``}>${t}</option>`).join(``)}
          </select>
        </label>`).join(``)}
      </div>
      ${i}${a}
    </div>`}function J(){let e=z.toLowerCase(),t=W().filter(t=>!e||t.name.toLowerCase().includes(e)||(t.name_en||``).toLowerCase().includes(e)||t.type.includes(e)),n=new Map;for(let e of t)n.has(e.city)||n.set(e.city,[]),n.get(e.city).push(e);let r=[...n.keys()].sort((e,t)=>{let n=C[x(e)],r=C[x(t)];return n===r?A.cities.indexOf(e)-A.cities.indexOf(t):n-r}),i=`<section class="card">
      <div class="card-head"><h2>打卡清单与私人米其林</h2>
        <input id="cl-search" class="cl-search" type="text" placeholder="搜索点位 / 类型…" value="${b(z)}">
      </div>
      <div class="fr-note" style="padding:0 12px 8px">勾选即打卡（取消打卡为软删可撤销，历史记录保留）；点「评分」记录日期/次数/感想/私人米其林维度分，并可公开为点位心得。</div>`;t.length||(i+=`<div class="empty">无匹配点位</div>`);for(let e of r){let t=n.get(e),r=t.filter(e=>G(e.id)).length,a=R.has(e);if(i+=`<div class="cl-city" data-toggle="${b(e)}">
        <span class="cl-arrow">${a?`▶`:`▼`}</span>
        <span class="cl-name">${b(x(e))} · ${b(e)}</span>
        <span class="cl-count">${r}/${t.length}</span>
      </div>`,!a)for(let e of t){let t=G(e.id),n=F[e.id]||{},r=t?[n.last,n.n>1?`第 ${n.n} 次`:``,n.note].filter(Boolean).join(` · `):``;i+=`<div class="cl-row${t?` done`:``}">
          <input type="checkbox" data-check="${b(e.id)}" ${t?`checked`:``} aria-label="打卡 ${b(e.name)}">
          <span class="cl-pname">${b(e.name)}${r?`<span class="cl-ckinfo">${b(r)}</span>`:``}</span>
          <span class="cl-ptype">${b(e.type)}</span>
          <button type="button" class="pl-btn small" data-edit="${b(e.id)}">评分/记录</button>
        </div>`,B===e.id&&(i+=`<div class="cl-editor card" data-editor="${b(e.id)}">
            <div class="fr-note">点位：<b>${b(e.name)}</b>（${b(e.city)}）</div>
            <label>日期 <input type="date" data-f="last" value="${b(n.last||c())}"></label>
            <label>第几次 <input type="number" data-f="n" min="1" max="99" value="${n.n||1}"></label>
            <label>一句话感想 <input type="text" data-f="note" maxlength="200" placeholder="如：傍晚人很少，出片率高" value="${b(n.note||``)}"></label>
            ${q(e,I.get(e.id))}
            <div class="cl-editor-ops" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="pl-btn primary small" data-save="${b(e.id)}">保存到打卡与评分</button>
              <button type="button" class="pl-btn small" data-share-moment="${b(e.id)}">公开为心得</button>
              <button type="button" class="pl-btn small" data-cancel>收起</button>
            </div>
            <div class="fr-note">评分独立保存在「我的私人米其林」（一人一点位一行，自动同步到账号）；「保存到打卡与评分」默认仅自己可见；点「公开为心得」会把感想文字发到公开心得流并把本次评分设为公开计入均分。</div>
          </div>`)}}return i+`</section>`}function Y(){let e=document.getElementById(`notes-foot-pane`);if(!e)return;e.innerHTML=K()+J();let t=e.querySelector(`#cl-search`);t&&h(t,`input`,()=>{z=t.value,Y();let e=document.getElementById(`cl-search`);e&&(e.focus(),e.setSelectionRange(e.value.length,e.value.length))}),B&&D===B&&e.querySelector(`[data-editor="${CSS.escape(B)}"]`)?.scrollIntoView({behavior:`smooth`,block:`center`})}async function X(e,{share:t=!1}={}){let n=document.getElementById(`notes-foot-pane`)?.querySelector(`[data-editor="${CSS.escape(e)}"]`);if(!n)return null;let r=e=>n.querySelector(`[data-f="${e}"]`)?.value??``,i={};n.querySelectorAll(`[data-rdim]`).forEach(e=>{e.value!==``&&(i[e.dataset.rdim]=Number(e.value))});let a=Object.keys(i).length>0;G(e)||await N.toggle(e),await N.update(e,{last:r(`last`),n:r(`n`),note:r(`note`)});let o=N.store,s=typeof o.getPlaceRating==`function`?await o.getPlaceRating(e):null;if(a){let n=t?`public`:s?.visibility||`private`,r=await o.savePlaceRating({placeId:e,overall:null,dims:i,visibility:n});if(!r.ok)throw Error(r.error||`评分保存失败`)}else s&&Object.keys(s.dims||{}).length>0&&await o.deletePlaceRating(e);await L(),F=N.getCheckins();let c=F[e]||{};if(t){let t=r(`note`).trim()||(a?`私人米其林评分：${Object.entries(i).map(([e,t])=>`${e} ${t}`).join(`、`)}`:``);if(!t)return U(`请先填评分或一句感想，再公开为心得`),c;let n=k(),o=typeof navigator>`u`||navigator.onLine!==!1;try{if(!o)throw Object.assign(Error(`offline`),{status:0});await n.createPost({kind:`moment`,visibility:`public`,title:``,body:t,pointId:e}),await j().then(e=>e&&e.engine?e.engine.syncNow():null).catch(()=>{}),U(`已公开为心得！评分已设为公开并计入点位评分`)}catch(n){if(n.status===401||n.status===403)return U(`公开心得需要先登录，请先到「我的」或「笔记与心得」登录`),c;if(n.status===0){let n=M(await j().catch(()=>null));n&&typeof n.enqueueOfflineMoment==`function`?(await n.enqueueOfflineMoment({kind:`moment`,visibility:`public`,title:``,body:t,pointId:e}),U(`当前离线：评分与心得已存入本机队列，联网后自动同步发布`)):U(`离线且未登录，请联网并登录后再公开`)}else U(`公开失败：`+n.message)}}return c}function Z(e){T=e;let t=document.getElementById(`notes-foot-pane`),n=document.getElementById(`notes-posts-pane`);t&&(t.style.display=T===`footprint`?``:`none`),n&&(n.style.display=T===`posts`?``:`none`),y.querySelectorAll(`[data-main-tab]`).forEach(e=>{e.classList.toggle(`is-on`,e.dataset.mainTab===T),e.setAttribute(`aria-pressed`,String(e.dataset.mainTab===T))})}function Q(){y.innerHTML=`
      <div class="text-tabs" role="group" aria-label="笔记页主视图" style="margin-bottom:var(--sp-3)">
        <button type="button" class="text-tab${T===`posts`?` is-on`:``}" data-main-tab="posts" aria-pressed="${T===`posts`}">笔记与心得</button>
        <button type="button" class="text-tab${T===`footprint`?` is-on`:``}" data-main-tab="footprint" aria-pressed="${T===`footprint`}">打卡足迹与私人米其林</button>
      </div>
      <div id="notes-posts-pane"></div>
      <div id="notes-foot-pane"></div>`,y.querySelectorAll(`[data-main-tab]`).forEach(e=>{e.onclick=()=>Z(e.dataset.mainTab)}),Z(T)}h(y,`click`,async e=>{if(!e.target.closest(`#notes-foot-pane`))return;let t=e.target.closest(`[data-edit]`);if(t){e.preventDefault();let n=t.dataset.edit;if(!G(n))try{await N.toggle(n),F=N.getCheckins()}catch{return U(`打卡失败`)}B=B===n?null:n,Y();return}if(e.target.closest(`[data-cancel]`)){B=null,Y();return}let n=e.target.closest(`[data-save]`);if(n){await X(n.dataset.save).catch(e=>(U(`保存失败：`+e.message),null))&&(B=null,Y(),U(`已保存`));return}let r=e.target.closest(`[data-share-moment]`);if(r){r.disabled=!0,await X(r.dataset.shareMoment,{share:!0})&&Y();return}let i=e.target.closest(`[data-toggle]`);if(i){let e=i.dataset.toggle;R.has(e)?R.delete(e):R.add(e),Y()}}),h(y,`change`,async e=>{let t=e.target.closest(`input[data-check]`);if(!t||!N)return;let n=!1;try{n=await N.toggle(t.dataset.check)}catch{}F=N.getCheckins(),Y(),!n&&N.undoable()&&g(`已取消该点位打卡（历史记录保留）`,()=>N.undoDelete())});let $=(async()=>{Q();let[e,n,i,s]=await Promise.all([p({onChange:e=>{F=e,O.length&&T===`footprint`&&Y()}}),u().getAll(),u().getMeta(),o()]);if(N=e,F=e.getCheckins(),O=a(n,s||null),A=i,await L(),e.store&&typeof e.store.subscribe==`function`&&v(e.store,`subscribe`,e=>{e&&(e.area===`placeRatings`||e.area===`sync-remote`)&&L().then(()=>{T===`footprint`&&Y()}).catch(()=>{})}),D){let e=O.find(e=>e.id===D);e&&R.delete(e.city)}Y();let c=(t()||{}).id||null;V=P(document.getElementById(`notes-posts-pane`),{points:O,initialPointId:E,onToast:U,onAuthChange:e=>{m(()=>import(`./runtime-sync-MjS7hEi7.js`).then(e=>e.r).then(()=>{(e&&e.id||(t()||{}).id||null)!==c&&!r&&window.location.reload()}),__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11]),import.meta.url).catch(()=>{})}});try{await V.mount()}catch(e){console.warn(`心得发布区局部加载失败（打卡足迹保留）`,e);let t=document.getElementById(`notes-posts-pane`);if(t){t.innerHTML=`<div class="notes-posts-fallback" role="status"><b>心得发布区暂时未能加载</b><p>上方打卡足迹与本机数据不受影响，请稍后重试。</p><button type="button" id="notes-posts-retry">重新加载心得区</button></div>`;let e=document.getElementById(`notes-posts-retry`);e&&(e.onclick=()=>window.location.reload())}}e.degraded?_(`IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限`):S({store:e.store}).catch(()=>{})})().catch(e=>{y.innerHTML=`<div class="empty">加载失败：${b(e.message)}</div>`});return{ready:Promise.resolve($===void 0?void 0:$),dispose(){if(!r){r=!0;for(let e of s)try{clearInterval(e)}catch{}s.clear();for(let e of i.splice(0))try{e()}catch{}}}}}F(),v(),r();