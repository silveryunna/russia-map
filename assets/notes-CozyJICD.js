import{a as e,c as t,o as n,t as r}from"./sw-register-Cyls1kUC.js";import{a as i,n as a}from"./regions-B1YHvA7W.js";import{t as o}from"./local-db-Ec_yZcC6.js";import{t as s}from"./local-date-DMb6oAfl.js";import{n as c,r as l,t as u}from"./repository-6GretoQi.js";import{n as d}from"./http-JnVyAjNu.js";import{t as f}from"./app-nav-Bb60sUUR.js";import{n as p,t as m}from"./degraded-banner-mONFk3RN.js";import{t as h}from"./data-safety-BAh_mG1_.js";/* empty css             *//* empty css               */import{t as g}from"./markdown-DRaKq2fB.js";import{i as _,n as v}from"./runtime-sync-Bs6ZPj1Z.js";function y(e={}){let t=`${String(e.type||``)} ${Array.isArray(e.tags)?e.tags.join(` `):String(e.tags||``)}`;return/餐|咖啡|茶|酒吧|美食|食品|夜宵|烘焙|甜|饭|面|火锅|烤/.test(t)?[`口味`,`性价比`,`等位`,`环境`]:/酒店|旅馆|住宿|民宿|客栈|青旅|宾馆/.test(t)?[`位置`,`景观`,`服务`,`性价比`]:[`出片`,`清净`,`可达`,`票价`]}function b(e){if(!e||typeof e!=`object`)return null;let t=e.engine&&typeof e.engine==`object`?e.engine:e;return!t||typeof t!=`object`||typeof t.subscribe!=`function`&&typeof t.enqueueOfflineMoment!=`function`?null:t}var x=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),S=e=>{let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`};function C(r,{points:i=[],initialPointId:a=``,onToast:s,onAuthChange:c}={}){let l=s||(e=>globalThis.alert?.(e)),u=_(),f=new Map(i.map(e=>[e.id,e])),p=null,m=[],h=0,y=`all`,C=a||``,w=!1,T=[],E=null,D=!1;async function O(e=!1){e&&(m=[],h=0);let t=e?0:m.length,n=new URLSearchParams({limit:`50`,offset:String(t)});(y===`moment`||y===`note`)&&n.set(`kind`,y),y===`mine`&&n.set(`mine`,`1`),C&&n.set(`pointId`,C);let r=await d(`/api/v1/posts?${n.toString()}`,{timeoutMs:15e3});m=e?r.posts||[]:[...m,...r.posts||[]],h=Number(r.total||m.length)}async function k(){if(!p){T=[];return}try{let e=b(await v().catch(()=>null));if(!e||typeof e.subscribe!=`function`||typeof e.getPendingMoments!=`function`)return;E||=e.subscribe(t=>{try{T=(e.getPendingMoments()||[]).map(e=>({id:`ob-${e.id}`,raw:e,pointId:e.data?.pointId||``})),D&&t&&t.pendingCount===0&&(D=!1,O(!0).then(P).catch(()=>{})),t&&t.pendingCount>0&&(D=!0),j()}catch{}}),T=(e.getPendingMoments()||[]).map(e=>({id:`ob-${e.id}`,raw:e,pointId:e.data?.pointId||``})),j()}catch{}}function A(e){e.innerHTML=`
      <div class="card fr-login">
        <h3 style="margin:0 0 8px">登录后发布笔记与心得</h3>
        <label>账号 <input id="ps-user" autocomplete="username"></label>
        <label>密码 <input id="ps-pass" type="password" autocomplete="current-password"></label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="pl-btn primary" id="ps-login-go">登录</button>
          <button class="pl-btn small" id="ps-login-cancel">取消</button>
        </div>
        <div class="fr-err" id="ps-login-err"></div>
      </div>`,r.querySelector(`#ps-login-cancel`).onclick=()=>{w=!1,M()};let n=async()=>{let e=r.querySelector(`#ps-login-err`);e.textContent=``;try{let e=await d(`/api/v1/auth/login`,{method:`POST`,body:{username:r.querySelector(`#ps-user`).value.trim(),password:r.querySelector(`#ps-pass`).value},token:``});t(e.token,e.user),p=e.user,w=!1,await O(!0).catch(()=>{}),M(),c&&c(p),l(`登录成功`)}catch(t){e.textContent=t.message}};r.querySelector(`#ps-login-go`).onclick=n,r.querySelector(`#ps-pass`).onkeydown=e=>{e.key===`Enter`&&n()}}function j(){let e=r.querySelector(`#ps-pending-strip`);if(e){if(!p||!T.length){e.innerHTML=``;return}e.innerHTML=`<div class="card" style="margin-bottom:10px"><b>待同步心得（${T.length}）</b><div class="fr-note">以下心得已保存在本机队列，联网后自动上传（客户端幂等，不会重复发帖）：</div>`+T.map(e=>`<div style="margin-top:6px;font-size:13px">[待同步] ${x(e.raw.data?.body||``)}</div>`).join(``)+`</div>`}}function M(){let t=C?f.get(C):null;r.innerHTML=`
      <div class="fr-top">
        <span>${p?`你好，<b>${x(p.display||p.username)}</b>`:`<b>公开广场</b>（不登录也能看公开内容）`}</span>
        ${p?`<span style="display:flex;gap:8px"><a class="pl-btn small" href="./account.html" style="text-decoration:none">我的账号</a><button class="pl-btn small" id="ps-out">退出</button></span>`:`<button class="pl-btn small primary" id="ps-show-login">${w?`收起登录`:`登录 / 发布`}</button>`}
      </div>
      <div id="ps-top-slot"></div>

      ${p?`
      <div class="card fr-form" style="margin-bottom:12px">
        <div class="ad-sec-title">发布新内容（即发即见，无需审核）</div>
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
        <input id="ps-point" list="ps-dl" placeholder="关联点位（可选，输入名称选择，如 红场）" value="${x(t?t.name:``)}" autocomplete="off">
        <datalist id="ps-dl">${i.filter(e=>!e.pending).map(e=>`<option value="${x(e.name)}">${x(e.city)}</option>`).join(``)}</datalist>
        <input id="ps-title" maxlength="120" placeholder="标题（笔记建议填，心得可留空）">
        <textarea id="ps-body" rows="4" placeholder="正文…（点位心得支持离线暂存，联网自动上传）"></textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="ps-rating" type="number" min="1" max="5" step="0.5" placeholder="我的评分 1–5（可选，存私人米其林）" style="flex:1;min-width:120px">
          <input id="ps-tags" placeholder="标签逗号分隔（可选）" style="flex:2;min-width:160px">
        </div>
        <button class="pl-btn primary big" id="ps-pub">发布</button>
      </div>`:``}

      <div class="fr-tabs" style="flex-wrap:wrap">
        ${[[`all`,`全部`],[`moment`,`实况心得`],[`note`,`笔记`],...p?[[`mine`,`只看我的`]]:[]].map(([e,t])=>`<button class="fr-tab ${y===e?`on`:``}" data-f="${e}">${t}</button>`).join(``)}
      </div>
      ${C?`<div style="margin:8px 0"><button class="pl-btn small" id="ps-clear-pt">点位筛选：${x(t?t.name:C)} ✕ 取消</button></div>`:``}
      <div id="ps-pending-strip"></div>
      <div id="ps-list"></div>`,w&&A(r.querySelector(`#ps-top-slot`)),j();let n=r.querySelector(`#ps-out`);n&&(n.onclick=async()=>{try{await d(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}e(),p=null,T=[],y=`all`,await O(!0).catch(()=>{}),M(),c&&c(null)});let a=r.querySelector(`#ps-show-login`);a&&(a.onclick=()=>{w=!w,M()}),r.querySelectorAll(`[data-f]`).forEach(e=>{e.onclick=async()=>{y=e.dataset.f,await O(!0).catch(e=>l(e.message)),M()}});let o=r.querySelector(`#ps-clear-pt`);o&&(o.onclick=async()=>{C=``,await O(!0).catch(()=>{}),M()}),p&&N(),P()}function N(){let e=r.querySelector(`#ps-kind`),t=r.querySelector(`#ps-vis`),n=r.querySelector(`#ps-vis-hint`),a=()=>{n.textContent=t.value===`public`?`公开后任何人（含未登录游客）都能看到这条内容。`:t.value===`team`?`团队可见：仅登录的小团队成员可读，游客与外部公开页看不到。`:`私人内容只有你自己能读到——即使管理员也看不到正文。`};t.onchange=a,a(),r.querySelector(`#ps-pub`).onclick=async()=>{let n=r.querySelector(`#ps-pub`),a=e.value,s=r.querySelector(`#ps-title`).value.trim(),c=r.querySelector(`#ps-body`).value.trim(),d=r.querySelector(`#ps-point`).value.trim(),f=i.find(e=>e.name===d),p=r.querySelector(`#ps-rating`).value.trim(),m=p===``?null:Number(p),h=r.querySelector(`#ps-tags`).value.split(/[,，]/).map(e=>e.trim()).filter(Boolean).slice(0,10),g=t.value,_=typeof navigator>`u`||navigator.onLine!==!1;if(a===`moment`&&!c)return l(`心得正文不能为空`);if(a===`note`&&!c&&!s)return l(`请填写标题或正文`);if(m!==null&&(!Number.isFinite(m)||m<1||m>5))return l(`评分需在 1–5 之间（0.5 步进）`);if(m!==null&&!f)return l(`填写评分时需先从下拉列表选择关联点位（评分独立存入私人米其林）`);if(d&&!f)return l(`请从下拉列表中选择有效点位名（或留空不关联点位）`);if(!_&&a===`note`)return l(`当前离线：长文笔记请联网后发布；点位心得可离线暂存自动同步`);let x={kind:a,visibility:g,title:s,body:c,pointId:f?f.id:``,tags:h};n.disabled=!0;try{if(m!==null&&f){let e=await(await o()).savePlaceRating({placeId:f.id,overall:m,visibility:g});if(!e.ok)throw Error(e.error||`评分保存失败`);_&&v().then(e=>e&&e.engine?e.engine.syncNow():null).catch(()=>{})}if(a===`moment`&&!_){let e=b(await v());if(!e||typeof e.enqueueOfflineMoment!=`function`)throw Error(`离线同步队列不可用`);await e.enqueueOfflineMoment(x),l(`当前离线：心得已存入本机待同步队列，联网后自动发布`),await k(),M();return}await u.createPost(x),l(`已发布`),y=`all`,C=``,await O(!0),M()}catch(e){if(a===`moment`&&e.status===0)try{let e=b(await v());if(!e||typeof e.enqueueOfflineMoment!=`function`)throw Error(`离线同步队列不可用`);await e.enqueueOfflineMoment(x),l(`网络不稳定：心得已存入本机待同步队列，联网后自动补发`),await k(),M();return}catch{}l(`发布失败：`+e.message),n.disabled=!1}}}function P(){let e=r.querySelector(`#ps-list`);if(!e)return;e.innerHTML=(m.map(e=>{let t=!!p&&e.ownerId===p.id,n=t||p&&p.role===`admin`,r=e.visibility===`private`?`[仅自己]`:e.visibility===`team`?`[团队可见]`:`[公开]`,i=e.pointId?f.get(e.pointId)?.name||e.pointId:``,a=e.kind===`note`?`<div class="fr-post-md">${g(e.body||``)}</div>`:`<div style="white-space:pre-wrap;line-height:1.6">${x(e.body)}</div>`;return`
        <div class="card" style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
            <b>${e.kind===`note`?`笔记`:`心得`} · ${x(e.title||(e.kind===`moment`?``:`无标题`))}</b>
            <span class="fr-note">${r} ${x(e.author)} · ${S(e.createdAt)}</span>
          </div>
          <div style="margin-top:8px">${a}</div>
          ${e.tags&&e.tags.length||i?`
            <div class="fr-note" style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${(e.tags||[]).map(e=>`<span>#${x(e)}</span>`).join(``)}
              ${i?`<button class="pl-btn small" data-pt="${x(e.pointId)}">${x(i)}</button>`:``}
            </div>`:``}
          ${t||n?`
            <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">
              ${t?`<label class="fr-note" style="display:flex;gap:4px;align-items:center">可见范围
                <select data-vis-id="${x(e.id)}" style="min-height:32px;padding:2px 6px">
                  <option value="private" ${e.visibility===`private`?`selected`:``}>仅自己可见</option>
                  <option value="team" ${e.visibility===`team`?`selected`:``}>团队可见（登录成员）</option>
                  <option value="public" ${e.visibility===`public`?`selected`:``}>公开（任何人含游客）</option>
                </select>
              </label>`:``}
              ${n?`<button class="pl-btn small danger" data-dp="${x(e.id)}">删除</button>`:``}
            </div>`:``}
        </div>`}).join(``)||`<div class="pl-empty">还没有内容，来写第一条笔记或心得吧</div>`)+(m.length<h?`<button class="pl-btn big" id="ps-more" style="width:100%;margin-bottom:16px">加载更多（已看 ${m.length}/${h}）</button>`:``);let t=r.querySelector(`#ps-more`);t&&(t.onclick=async()=>{t.disabled=!0;try{await O(!1),P()}catch(e){l(e.message),t.disabled=!1}}),e.querySelectorAll(`[data-pt]`).forEach(e=>{e.onclick=async()=>{C=e.dataset.pt,await O(!0).catch(()=>{}),M()}}),e.querySelectorAll(`[data-vis-id]`).forEach(e=>{e.onchange=async()=>{e.disabled=!0;try{await u.updatePost(e.dataset.visId,{visibility:e.value}),await O(!0),P(),l(e.value===`public`?`已设为互联网公开（任何人可看）`:e.value===`team`?`已设为团队可见`:`已设为仅自己可见`)}catch(e){l(`修改失败：`+e.message),P()}}}),e.querySelectorAll(`[data-dp]`).forEach(e=>{e.onclick=async()=>{if(globalThis.confirm(`删除这条内容？删除后不可恢复。`))try{await u.deletePost(e.dataset.dp),m=m.filter(t=>t.id!==e.dataset.dp),h=Math.max(0,h-1),P(),l(`已删除`)}catch(e){l(`删除失败：`+e.message)}}})}async function F(){if(n())try{p=(await d(`/api/v1/auth/me`)).user,t(n(),p)}catch{e(),p=null}await O(!0).catch(()=>{}),M(),p&&await k().catch(()=>{})}return{mount:F,async reload(){await O(!0),M(),p&&await k()},setPointFilter(e){C=e||``,y=`all`},destroy(){if(E){try{E()}catch{}E=null}}}}var w=document.getElementById(`notes-app`),T=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),E=e=>({莫斯科:`俄罗斯`,"莫斯科州/近郊":`俄罗斯`,圣彼得堡:`俄罗斯`,叶卡捷琳堡:`俄罗斯`,阿拉木图:`哈萨克斯坦`,哈尔滨:`中国`,伊宁:`中国`,三亚:`中国`})[e]||`其他`,D={中国:0,俄罗斯:1,哈萨克斯坦:2,其他:3},O=new URLSearchParams(location.search),k=O.get(`tab`)===`footprint`||O.get(`view`)===`checkins`||O.get(`place`)?`footprint`:`posts`,A=O.get(`pointId`)||``,j=O.get(`place`)||``,M=[],N={cities:[],cityColors:{}},P=null,F={},I=new Map;async function L(){let e=P&&P.store;if(!e||typeof e.listPlaceRatings!=`function`)return;let t=await e.listPlaceRatings();I=new Map((t||[]).map(e=>[e.placeId||e.id,e]))}var R=new Set,z=``,B=O.get(`place`)||null,V=null,H=null;function U(e){document.querySelectorAll(`.notes-toast`).forEach(e=>e.remove());let t=document.createElement(`div`);t.className=`plan-toast notes-toast show`,t.textContent=e,document.body.appendChild(t),clearTimeout(H),H=setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}var W=()=>M.filter(e=>!e.pending),G=e=>c(F,e);function K(){let e=W(),t=e.filter(e=>G(e.id)),n=M.length-e.length,r=l(F),i={};for(let t of e){let e=E(t.city);i[e]=i[e]||{total:0,done:0},i[e].total++,G(t.id)&&i[e].done++}let a=Object.keys(i).sort((e,t)=>(D[e]??9)-(D[t]??9));return`<section class="dash card">
    <div class="dash-top">
      <div class="ring-lbl">完成度 ${e.length?Math.round(t.length/e.length*100):0}%</div>
      <div class="dash-nums">
        <div class="dn-row"><b>${e.length}</b><span>点位</span></div>
        <div class="dn-row"><b class="dn-done">${t.length}</b><span>已打卡</span></div>
        <div class="dn-row"><b>${r}</b><span>累计次数</span></div>
        <div class="dn-row"><b>${n}</b><span>待核</span></div>
      </div>
    </div>
    <div class="dash-countries">${a.map(e=>`<span class="cc-chip">${T(e)} <b>${i[e].done}</b>/${i[e].total}</span>`).join(``)}</div>
    <div class="dash-cities">
      ${[...N.cities].filter(t=>e.some(e=>e.city===t)).map(t=>{let n=e.filter(e=>e.city===t),r=n.filter(e=>G(e.id)).length;return`<div class="dc-row"><span class="dc-name">${T(t)}</span><span class="dc-bar"><i style="width:${n.length?Math.round(r/n.length*100):0}%"></i></span><span class="dc-num">${r}/${n.length}</span></div>`}).join(``)}
    </div>
  </section>`}function q(e,t){let n=y(e),r=t&&t.dims||{},i=t&&t.overall!=null?`<div class="fr-note">已存综合分：${T(t.overall)}（选择下方维度分保存后按维度计）</div>`:``,a=t?`<div class="fr-note">当前评分可见性：${t.visibility===`public`?`公开（计入公开均分）`:t.visibility===`team`?`团队可见`:`仅自己可见`}</div>`:``;return`<div style="margin-top:6px">
    <div class="fr-note">我的私人米其林维度分（5 为最好，全部正向；默认仅自己可见，点「公开为心得」同步公开评分）：</div>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:4px">
      ${n.map(e=>`<label style="display:flex;justify-content:space-between;align-items:center;gap:6px">${T(e)}
        <select data-rdim="${T(e)}" style="min-width:76px">
          <option value="">未评</option>
          ${[5,4,3,2,1].map(t=>`<option value="${t}" ${Number(r[e])===t?`selected`:``}>${t}</option>`).join(``)}
        </select>
      </label>`).join(``)}
    </div>
    ${i}${a}
  </div>`}function J(){let e=z.toLowerCase(),t=W().filter(t=>!e||t.name.toLowerCase().includes(e)||(t.name_en||``).toLowerCase().includes(e)||t.type.includes(e)),n=new Map;for(let e of t)n.has(e.city)||n.set(e.city,[]),n.get(e.city).push(e);let r=[...n.keys()].sort((e,t)=>{let n=D[E(e)],r=D[E(t)];return n===r?N.cities.indexOf(e)-N.cities.indexOf(t):n-r}),i=`<section class="card">
    <div class="card-head"><h2>打卡清单与私人米其林</h2>
      <input id="cl-search" class="cl-search" type="text" placeholder="搜索点位 / 类型…" value="${T(z)}">
    </div>
    <div class="fr-note" style="padding:0 12px 8px">勾选即打卡（取消打卡为软删可撤销，历史记录保留）；点「评分」记录日期/次数/感想/私人米其林维度分，并可公开为点位心得。</div>`;t.length||(i+=`<div class="empty">无匹配点位</div>`);for(let e of r){let t=n.get(e),r=t.filter(e=>G(e.id)).length,a=R.has(e);if(i+=`<div class="cl-city" data-toggle="${T(e)}">
      <span class="cl-arrow">${a?`▶`:`▼`}</span>
      <span class="cl-name">${T(E(e))} · ${T(e)}</span>
      <span class="cl-count">${r}/${t.length}</span>
    </div>`,!a)for(let e of t){let t=G(e.id),n=F[e.id]||{},r=t?[n.last,n.n>1?`第 ${n.n} 次`:``,n.note].filter(Boolean).join(` · `):``;i+=`<div class="cl-row${t?` done`:``}">
        <input type="checkbox" data-check="${T(e.id)}" ${t?`checked`:``} aria-label="打卡 ${T(e.name)}">
        <span class="cl-pname">${T(e.name)}${r?`<span class="cl-ckinfo">${T(r)}</span>`:``}</span>
        <span class="cl-ptype">${T(e.type)}</span>
        <button type="button" class="pl-btn small" data-edit="${T(e.id)}">评分/记录</button>
      </div>`,B===e.id&&(i+=`<div class="cl-editor card" data-editor="${T(e.id)}">
          <div class="fr-note">点位：<b>${T(e.name)}</b>（${T(e.city)}）</div>
          <label>日期 <input type="date" data-f="last" value="${T(n.last||s())}"></label>
          <label>第几次 <input type="number" data-f="n" min="1" max="99" value="${n.n||1}"></label>
          <label>一句话感想 <input type="text" data-f="note" maxlength="200" placeholder="如：傍晚人很少，出片率高" value="${T(n.note||``)}"></label>
          ${q(e,I.get(e.id))}
          <div class="cl-editor-ops" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="pl-btn primary small" data-save="${T(e.id)}">保存到打卡与评分</button>
            <button type="button" class="pl-btn small" data-share-moment="${T(e.id)}">公开为心得</button>
            <button type="button" class="pl-btn small" data-cancel>收起</button>
          </div>
          <div class="fr-note">评分独立保存在「我的私人米其林」（一人一点位一行，自动同步到账号）；「保存到打卡与评分」默认仅自己可见；点「公开为心得」会把感想文字发到公开心得流并把本次评分设为公开计入均分。</div>
        </div>`)}}return i+`</section>`}function Y(){let e=document.getElementById(`notes-foot-pane`);if(!e)return;e.innerHTML=K()+J();let t=e.querySelector(`#cl-search`);t&&t.addEventListener(`input`,()=>{z=t.value,Y();let e=document.getElementById(`cl-search`);e&&(e.focus(),e.setSelectionRange(e.value.length,e.value.length))}),B&&j===B&&e.querySelector(`[data-editor="${CSS.escape(B)}"]`)?.scrollIntoView({behavior:`smooth`,block:`center`})}async function X(e,{share:t=!1}={}){let n=document.getElementById(`notes-foot-pane`)?.querySelector(`[data-editor="${CSS.escape(e)}"]`);if(!n)return null;let r=e=>n.querySelector(`[data-f="${e}"]`)?.value??``,i={};n.querySelectorAll(`[data-rdim]`).forEach(e=>{e.value!==``&&(i[e.dataset.rdim]=Number(e.value))});let a=Object.keys(i).length>0;G(e)||await P.toggle(e),await P.update(e,{last:r(`last`),n:r(`n`),note:r(`note`)});let o=P.store,s=typeof o.getPlaceRating==`function`?await o.getPlaceRating(e):null;if(a){let n=t?`public`:s?.visibility||`private`,r=await o.savePlaceRating({placeId:e,overall:null,dims:i,visibility:n});if(!r.ok)throw Error(r.error||`评分保存失败`)}else s&&Object.keys(s.dims||{}).length>0&&await o.deletePlaceRating(e);await L(),F=P.getCheckins();let c=F[e]||{};if(t){let t=r(`note`).trim()||(a?`私人米其林评分：${Object.entries(i).map(([e,t])=>`${e} ${t}`).join(`、`)}`:``);if(!t)return U(`请先填评分或一句感想，再公开为心得`),c;let n=_(),o=typeof navigator>`u`||navigator.onLine!==!1;try{if(!o)throw Object.assign(Error(`offline`),{status:0});await n.createPost({kind:`moment`,visibility:`public`,title:``,body:t,pointId:e}),await v().then(e=>e&&e.engine?e.engine.syncNow():null).catch(()=>{}),U(`已公开为心得！评分已设为公开并计入点位评分`)}catch(n){if(n.status===401||n.status===403)return U(`公开心得需要先登录，请先到「我的」或「笔记与心得」登录`),c;if(n.status===0){let n=b(await v().catch(()=>null));n&&typeof n.enqueueOfflineMoment==`function`?(await n.enqueueOfflineMoment({kind:`moment`,visibility:`public`,title:``,body:t,pointId:e}),U(`当前离线：评分与心得已存入本机队列，联网后自动同步发布`)):U(`离线且未登录，请联网并登录后再公开`)}else U(`公开失败：`+n.message)}}return c}function Z(e){k=e;let t=document.getElementById(`notes-foot-pane`),n=document.getElementById(`notes-posts-pane`);t&&(t.style.display=k===`footprint`?``:`none`),n&&(n.style.display=k===`posts`?``:`none`),w.querySelectorAll(`[data-main-tab]`).forEach(e=>e.classList.toggle(`on`,e.dataset.mainTab===k))}function Q(){w.innerHTML=`
    <div class="fr-tabs" style="margin-bottom:12px">
      <button type="button" class="fr-tab ${k===`posts`?`on`:``}" data-main-tab="posts">笔记与心得</button>
      <button type="button" class="fr-tab ${k===`footprint`?`on`:``}" data-main-tab="footprint">打卡足迹与私人米其林</button>
    </div>
    <div id="notes-posts-pane"></div>
    <div id="notes-foot-pane"></div>`,w.querySelectorAll(`[data-main-tab]`).forEach(e=>{e.onclick=()=>Z(e.dataset.mainTab)}),Z(k)}w.addEventListener(`click`,async e=>{if(!e.target.closest(`#notes-foot-pane`))return;let t=e.target.closest(`[data-edit]`);if(t){e.preventDefault();let n=t.dataset.edit;if(!G(n))try{await P.toggle(n),F=P.getCheckins()}catch{return U(`打卡失败`)}B=B===n?null:n,Y();return}if(e.target.closest(`[data-cancel]`)){B=null,Y();return}let n=e.target.closest(`[data-save]`);if(n){await X(n.dataset.save).catch(e=>(U(`保存失败：`+e.message),null))&&(B=null,Y(),U(`已保存`));return}let r=e.target.closest(`[data-share-moment]`);if(r){r.disabled=!0,await X(r.dataset.shareMoment,{share:!0})&&Y();return}let i=e.target.closest(`[data-toggle]`);if(i){let e=i.dataset.toggle;R.has(e)?R.delete(e):R.add(e),Y()}}),w.addEventListener(`change`,async e=>{let t=e.target.closest(`input[data-check]`);if(!t||!P)return;let n=!1;try{n=await P.toggle(t.dataset.check)}catch{}F=P.getCheckins(),Y(),!n&&P.undoable()&&p(`已取消该点位打卡（历史记录保留）`,()=>P.undoDelete())}),(async()=>{f(),Q();let[e,t,n,r]=await Promise.all([u({onChange:e=>{F=e,M.length&&k===`footprint`&&Y()}}),fetch(`./data/points.json`).then(e=>e.json()),fetch(`./data/meta.json`).then(e=>e.json()),a()]);if(P=e,F=e.getCheckins(),M=i(t,r||null),N=n,await L(),e.store&&typeof e.store.subscribe==`function`&&e.store.subscribe(e=>{e&&(e.area===`placeRatings`||e.area===`sync-remote`)&&L().then(()=>{k===`footprint`&&Y()}).catch(()=>{})}),j){let e=M.find(e=>e.id===j);e&&R.delete(e.city)}Y(),V=C(document.getElementById(`notes-posts-pane`),{points:M,initialPointId:A,onToast:U});try{await V.mount()}catch(e){console.warn(`心得发布区局部加载失败（打卡足迹保留）`,e);let t=document.getElementById(`notes-posts-pane`);if(t){t.innerHTML=`<div class="notes-posts-fallback" role="status"><b>心得发布区暂时未能加载</b><p>上方打卡足迹与本机数据不受影响，请稍后重试。</p><button type="button" id="notes-posts-retry">重新加载心得区</button></div>`;let e=document.getElementById(`notes-posts-retry`);e&&(e.onclick=()=>window.location.reload())}}e.degraded?m(`IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限`):h({store:e.store}).catch(()=>{})})().catch(e=>{w.innerHTML=`<div class="empty">加载失败：${T(e.message)}</div>`}),r();