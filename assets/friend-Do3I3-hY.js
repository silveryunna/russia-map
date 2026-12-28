import{t as e}from"./sw-register-slL7fN2v.js";import{a as t,n}from"./regions-B1YHvA7W.js";import{i as r,o as i,r as a}from"./auth-session-rqOj0Cpe.js";import{t as o}from"./http-BE90q_cW.js";import{t as s}from"./markdown-DRaKq2fB.js";/* empty css               *//* empty css             */var c=document.getElementById(`friend-app`),l=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),u=null,d=[],f=new Map,p=[],m=0,h=`all`,g=new URLSearchParams(location.search).get(`pointId`)||``,_=!1,v=50;function y(e){let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3200)}var b=e=>{let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`};function x(e){if(typeof e==`number`)return`⭐ ${e}`;if(e&&typeof e==`object`){let t=Object.entries(e).map(([e,t])=>`${e} ${t}`);if(t.length)return`⭐ ${t.join(` · `)}`}return``}function S(e){let t=document.createElement(`div`);t.className=`card fr-login`,t.style.marginBottom=`12px`,t.innerHTML=`
    <h3 style="margin:0 0 8px">登录后发布</h3>
    <label>账号 <input id="fl-user" autocomplete="username"></label>
    <label>密码 <input id="fl-pass" type="password" autocomplete="current-password"></label>
    <div style="display:flex;gap:8px;margin-top:8px">
      <button class="pl-btn primary" id="fl-go">登录</button>
      <button class="pl-btn small" id="fl-cancel">取消</button>
    </div>
    <div class="fr-err" id="fl-err"></div>`,e.appendChild(t),document.getElementById(`fl-cancel`).onclick=()=>{_=!1,w()};let n=async()=>{let e=document.getElementById(`fl-err`);e.textContent=``;try{let e=await o(`/api/v1/auth/login`,{method:`POST`,body:{username:document.getElementById(`fl-user`).value.trim(),password:document.getElementById(`fl-pass`).value},token:``});i(e.token,e.user),u=e.user,_=!1,await C(!0),w(),y(`登录成功 ✓`)}catch(t){e.textContent=t.message}};document.getElementById(`fl-go`).onclick=n,document.getElementById(`fl-pass`).onkeydown=e=>{e.key===`Enter`&&n()}}async function C(e=!1){e&&(p=[],m=0);let t=e?0:p.length,n=new URLSearchParams({limit:String(v),offset:String(t)});(h===`moment`||h===`note`)&&n.set(`kind`,h),h===`mine`&&n.set(`mine`,`1`),g&&n.set(`pointId`,g);let r=await o(`/api/v1/posts?${n.toString()}`,{timeoutMs:15e3}),i=r.posts||[];p=e?i:[...p,...i],m=Number(r.total||p.length)}function w(){let e=g?f.get(g):null;c.innerHTML=`
    <div class="fr-top">
      <span>${u?`你好，<b>${l(u.display||u.username)}</b>`:`<b>公开广场</b>（游客可见全部公开帖子）`}</span>
      ${u?`<span style="display:flex;gap:8px"><a class="pl-btn small" href="./account.html" style="text-decoration:none">我的账号</a><button class="pl-btn small" id="fp-out">退出</button></span>`:`<button class="pl-btn small primary" id="fp-show-login">${_?`收起登录`:`登录 / 发布`}</button>`}
    </div>

    <div id="fp-top-slot"></div>

    ${u?`
    <div class="card fr-form" style="margin-bottom:12px">
      <div class="ad-sec-title">发布新内容（即发即见，无需审核）</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <select id="fp-kind" style="flex:1;min-width:130px">
          <option value="moment">📍 点位心得 / 实况</option>
          <option value="note">📝 旅行笔记（支持 Markdown）</option>
        </select>
        <select id="fp-vis" style="flex:1;min-width:180px">
          <option value="public">🌐 公开（任何人含游客可看）</option>
          <option value="private">🔒 私人（仅我自己可看）</option>
        </select>
      </div>
      <div class="fr-note" id="fp-vis-hint" style="margin-top:4px">公开后任何人（含未登录游客）都能看到这条内容。</div>
      <input id="fp-point" list="fp-dl" placeholder="关联点位（可选，输入名称选择，如 红场）" autocomplete="off">
      <datalist id="fp-dl">${d.filter(e=>!e.pending).map(e=>`<option value="${l(e.name)}">${l(e.city)}</option>`).join(``)}</datalist>
      <input id="fp-title" maxlength="120" placeholder="标题（笔记建议填，心得可留空）">
      <textarea id="fp-body" rows="4" placeholder="正文…"></textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="fp-rating" type="number" min="0" max="5" step="0.1" placeholder="评分 0–5（可选）" style="flex:1;min-width:120px">
        <input id="fp-tags" placeholder="标签逗号分隔（可选）" style="flex:2;min-width:160px">
      </div>
      <button class="pl-btn primary big" id="fp-pub">发布</button>
    </div>`:``}

    <div class="fr-tabs" style="flex-wrap:wrap">
      ${[[`all`,`全部`],[`moment`,`📍 实况心得`],[`note`,`📝 笔记`],...u?[[`mine`,`只看我的`]]:[]].map(([e,t])=>`<button class="fr-tab ${h===e?`on`:``}" data-f="${e}">${t}</button>`).join(``)}
    </div>
    ${g?`<div style="margin:8px 0"><button class="pl-btn small" id="fp-clear-pt">📍 点位：${l(e?e.name:g)} ✕ 取消筛选</button></div>`:``}
    <div id="fp-list"></div>`,_&&S(document.getElementById(`fp-top-slot`));let t=document.getElementById(`fp-out`);t&&(t.onclick=async()=>{try{await o(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}a(),u=null,h=`all`,await C(!0),w()});let n=document.getElementById(`fp-show-login`);n&&(n.onclick=()=>{_=!_,w()}),c.querySelectorAll(`[data-f]`).forEach(e=>{e.onclick=async()=>{(e.dataset.f!==`mine`||u)&&(h=e.dataset.f,await C(!0).catch(e=>y(e.message)),w())}});let r=document.getElementById(`fp-clear-pt`);r&&(r.onclick=async()=>{g=``,await C(!0).catch(()=>{}),w()}),u&&T(),E()}function T(){let e=document.getElementById(`fp-kind`),t=document.getElementById(`fp-vis`),n=document.getElementById(`fp-vis-hint`),r=()=>{n.textContent=t.value===`public`?`⚠️ 公开后任何人（含未登录游客）都能看到这条内容。`:`🔒 私人内容只有你自己能读到——即使管理员也看不到正文。`};t.onchange=r,r(),document.getElementById(`fp-pub`).onclick=async()=>{let n=document.getElementById(`fp-pub`),r=e.value,i=document.getElementById(`fp-title`).value.trim(),a=document.getElementById(`fp-body`).value.trim(),s=document.getElementById(`fp-point`).value.trim(),c=d.find(e=>e.name===s),l=document.getElementById(`fp-rating`).value.trim(),u=l===``?null:Number(l),f=document.getElementById(`fp-tags`).value.split(/[,，]/).map(e=>e.trim()).filter(Boolean).slice(0,10);if(r===`moment`&&!a)return y(`心得正文不能为空`);if(r===`note`&&!a&&!i)return y(`请填写标题或正文`);if(u!==null&&(!Number.isFinite(u)||u<0||u>5))return y(`评分需在 0–5 之间`);if(s&&!c)return y(`请从下拉列表中选择有效点位名（或留空不关联点位）`);n.disabled=!0;try{await o(`/api/v1/posts`,{method:`POST`,body:{kind:r,visibility:t.value,title:i,body:a,pointId:c?c.id:``,rating:u,tags:f}}),y(`已发布 ✓`),h=`all`,g=``,await C(!0),w()}catch(e){y(`发布失败：`+e.message),n.disabled=!1}}}function E(){let e=document.getElementById(`fp-list`);if(!e)return;e.innerHTML=(p.map(e=>{let t=!!u&&e.ownerId===u.id,n=t||u&&u.role===`admin`,r=e.visibility===`private`?`🔒 仅自己`:`🌐 公开`,i=e.pointId?f.get(e.pointId)?.name||e.pointId:``,a=e.kind===`note`?`<div class="fr-post-md">${s(e.body||``)}</div>`:`<div style="white-space:pre-wrap;line-height:1.6">${l(e.body)}</div>`;return`
      <div class="card" style="margin-bottom:10px" data-pid="${l(e.id)}">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
          <b>${e.kind===`note`?`📝`:`📍`} ${l(e.title||(e.kind===`moment`?`心得`:`无标题笔记`))}</b>
          <span class="fr-note">${r} · ${l(e.author)} · ${b(e.createdAt)}</span>
        </div>
        <div style="margin-top:8px">${a}</div>
        ${e.rating!==null&&e.rating!==void 0||e.tags&&e.tags.length||i?`
          <div class="fr-note" style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            ${e.rating!==null&&e.rating!==void 0?`<span>${l(x(e.rating))}</span>`:``}
            ${(e.tags||[]).map(e=>`<span>#${l(e)}</span>`).join(``)}
            ${i?`<button class="pl-btn small" data-pt="${l(e.pointId)}">📍 ${l(i)}</button>`:``}
          </div>`:``}
        ${t||n?`
          <div style="display:flex;gap:8px;margin-top:8px">
            ${t?`<button class="pl-btn small" data-toggle-vis="${l(e.id)}" data-next="${e.visibility===`public`?`private`:`public`}">${e.visibility===`public`?`转为私人`:`转为公开`}</button>`:``}
            ${n?`<button class="pl-btn small danger" data-del-post="${l(e.id)}">删除</button>`:``}
          </div>`:``}
      </div>`}).join(``)||`<div class="pl-empty">还没有内容，来写第一条心得吧</div>`)+(p.length<m?`<button class="pl-btn big" id="fp-more" style="width:100%;margin-bottom:16px">加载更多（已看 ${p.length}/${m}）</button>`:``);let t=document.getElementById(`fp-more`);t&&(t.onclick=async()=>{t.disabled=!0;try{await C(!1),E()}catch(e){y(e.message),t.disabled=!1}}),e.querySelectorAll(`[data-pt]`).forEach(e=>{e.onclick=async()=>{g=e.dataset.pt,await C(!0).catch(()=>{}),w()}}),e.querySelectorAll(`[data-toggle-vis]`).forEach(e=>{e.onclick=async()=>{try{await o(`/api/v1/posts/${e.dataset.toggleVis}`,{method:`PATCH`,body:{visibility:e.dataset.next}}),await C(!0),E(),y(`可见性已更新 ✓`)}catch(e){y(`修改失败：`+e.message)}}}),e.querySelectorAll(`[data-del-post]`).forEach(e=>{e.onclick=async()=>{if(confirm(`删除这条帖子？删除后不可恢复。`))try{await o(`/api/v1/posts/${e.dataset.delPost}`,{method:`DELETE`}),p=p.filter(t=>t.id!==e.dataset.delPost),m=Math.max(0,m-1),E(),y(`已删除`)}catch(e){y(`删除失败：`+e.message)}}})}(async()=>{try{let[e]=await Promise.all([fetch(`./data/points.json`).then(e=>e.json())]),r=await n().catch(()=>null);d=r?t(e,r):e,f=new Map(d.map(e=>[e.id,e]))}catch{d=[]}if(r())try{u=(await o(`/api/v1/auth/me`)).user,i(r(),u)}catch{a(),u=null}try{await C(!0)}catch(e){y(`加载帖子失败：`+e.message)}w()})(),e();