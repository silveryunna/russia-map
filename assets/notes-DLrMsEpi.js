const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./runtime-sync-DAItR-7L.js","./rolldown-runtime-hePW80VL.js","./sw-register-DsMDlwX0.js","./sw-register-BGLbEife.css","./local-db-BZX-_7ko.js","./legacy-import-BSRJqiQC.js","./service-BjSqqmSE.js","./callout-CDw7bZvg.js","./http-CsvF-Reh.js","./posts-Cpyoi07H.js","./track-store-CxsC6spq.js"])))=>i.map(i=>d[i]);
import{c as e,l as t,o as n,s as r,t as i}from"./sw-register-DsMDlwX0.js";import{a,n as o}from"./regions-B1YHvA7W.js";import{n as s}from"./local-db-BZX-_7ko.js";import{t as c}from"./rating-summary-BsTJvWee.js";import{t as l}from"./local-date-DMb6oAfl.js";import{n as u,r as d,t as f}from"./visit-repository-D0boPWno.js";import{t as p}from"./preload-helper-HclGiUj8.js";import{t as m}from"./place-directory-ir3A55CC.js";import{n as h}from"./http-CsvF-Reh.js";import{n as g,t as _}from"./degraded-banner-BQO1V-hN.js";import{t as v}from"./app-nav-CCScskl0.js";import{t as y}from"./data-safety-CRwNjVQ2.js";/* empty css                    *//* empty css             */import{t as b}from"./markdown-DRaKq2fB.js";import{t as x}from"./posts-Cpyoi07H.js";function S(){return p(()=>import(`./runtime-sync-DAItR-7L.js`).then(e=>e.r).then(e=>e.getUserSyncEngine()),__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10]),import.meta.url)}function C(e){if(!e||typeof e!=`object`)return null;let t=e.engine&&typeof e.engine==`object`?e.engine:e;return!t||typeof t!=`object`||typeof t.subscribe!=`function`&&typeof t.enqueueOfflineMoment!=`function`?null:t}var w=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),T=e=>{let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`};function E(e,{points:i=[],initialPointId:a=``,onToast:o,onAuthChange:c}={}){let l=o||(e=>globalThis.alert?.(e)),u=x(),d=new Map(i.map(e=>[e.id,e])),f=null,p=[],m=0,g=`all`,_=a||``,v=!1,y=[],E=null,D=!1;async function O(e=!1){e&&(p=[],m=0);let t=e?0:p.length,n=new URLSearchParams({limit:`50`,offset:String(t)});(g===`moment`||g===`note`)&&n.set(`kind`,g),g===`mine`&&n.set(`mine`,`1`),_&&n.set(`pointId`,_);let r=await h(`/api/v1/posts?${n.toString()}`,{timeoutMs:15e3});p=e?r.posts||[]:[...p,...r.posts||[]],m=Number(r.total||p.length)}async function k(){if(!f){y=[];return}try{let e=C(await S().catch(()=>null));if(!e||typeof e.subscribe!=`function`||typeof e.getPendingMoments!=`function`)return;E||=e.subscribe(t=>{try{y=(e.getPendingMoments()||[]).map(e=>({id:`ob-${e.id}`,raw:e,pointId:e.data?.pointId||``})),D&&t&&t.pendingCount===0&&(D=!1,O(!0).then(P).catch(()=>{})),t&&t.pendingCount>0&&(D=!0),j()}catch{}}),y=(e.getPendingMoments()||[]).map(e=>({id:`ob-${e.id}`,raw:e,pointId:e.data?.pointId||``})),j()}catch{}}function A(n){n.innerHTML=`
      <div class="card fr-login">
        <h3 style="margin:0 0 8px">登录后发布笔记与心得</h3>
        <label>账号 <input id="ps-user" autocomplete="username"></label>
        <label>密码 <input id="ps-pass" type="password" autocomplete="current-password"></label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="pl-btn primary" id="ps-login-go">登录</button>
          <button class="pl-btn small" id="ps-login-cancel">取消</button>
        </div>
        <div class="fr-err" id="ps-login-err"></div>
      </div>`,e.querySelector(`#ps-login-cancel`).onclick=()=>{v=!1,M()};let r=async()=>{let n=e.querySelector(`#ps-login-err`);n.textContent=``;try{let n=await h(`/api/v1/auth/login`,{method:`POST`,body:{username:e.querySelector(`#ps-user`).value.trim(),password:e.querySelector(`#ps-pass`).value},token:``});t(n.token,n.user),f=n.user,v=!1,await O(!0).catch(()=>{}),M(),c&&c(f),l(`登录成功`)}catch(e){n.textContent=e.message}};e.querySelector(`#ps-login-go`).onclick=r,e.querySelector(`#ps-pass`).onkeydown=e=>{e.key===`Enter`&&r()}}function j(){let t=e.querySelector(`#ps-pending-strip`);if(t){if(!f||!y.length){t.innerHTML=``;return}t.innerHTML=`<div class="card" style="margin-bottom:10px"><b>待同步心得（${y.length}）</b><div class="fr-note">以下心得已保存在本机队列，联网后自动上传（客户端幂等，不会重复发帖）：</div>`+y.map(e=>`<div style="margin-top:6px;font-size:13px">[待同步] ${w(e.raw.data?.body||``)}</div>`).join(``)+`</div>`}}function M(){let t=_?d.get(_):null;e.innerHTML=`
      <div class="fr-top">
        <span>${f?`你好，<b>${w(f.display||f.username)}</b>`:`<b>公开广场</b>（不登录也能看公开内容）`}</span>
        ${f?`<span style="display:flex;gap:8px"><a class="pl-btn small" href="./account.html" style="text-decoration:none">我的账号</a><button class="pl-btn small" id="ps-out">退出</button></span>`:`<button class="pl-btn small primary" id="ps-show-login">${v?`收起登录`:`登录 / 发布`}</button>`}
      </div>
      <div id="ps-top-slot"></div>

      ${f?`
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
        <input id="ps-point" list="ps-dl" placeholder="关联点位（可选，输入名称选择，如 红场）" value="${w(t?t.name:``)}" autocomplete="off">
        <datalist id="ps-dl">${i.filter(e=>!e.pending).map(e=>`<option value="${w(e.name)}">${w(e.city)}</option>`).join(``)}</datalist>
        <input id="ps-title" maxlength="120" placeholder="标题（笔记建议填，心得可留空）">
        <textarea id="ps-body" rows="4" placeholder="正文…（点位心得支持离线暂存，联网自动上传）"></textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="ps-rating" type="number" min="1" max="5" step="0.5" placeholder="我的评分 1–5（可选，存私人米其林）" style="flex:1;min-width:120px">
          <input id="ps-tags" placeholder="标签逗号分隔（可选）" style="flex:2;min-width:160px">
        </div>
        <button class="pl-btn primary big" id="ps-pub">发布</button>
      </div>`:``}

      <div class="text-tabs" role="group" aria-label="心得列表筛选">
        ${[[`all`,`全部`],[`moment`,`实况心得`],[`note`,`笔记`],...f?[[`mine`,`只看我的`]]:[]].map(([e,t])=>`<button type="button" class="text-tab${g===e?` is-on`:``}" data-f="${e}" aria-pressed="${g===e}">${t}</button>`).join(``)}
      </div>
      ${_?`<div style="margin:8px 0"><button class="pl-btn small" id="ps-clear-pt">点位筛选：${w(t?t.name:_)} ✕ 取消</button></div>`:``}
      <div id="ps-pending-strip"></div>
      <div id="ps-list"></div>`,v&&A(e.querySelector(`#ps-top-slot`)),j();let r=e.querySelector(`#ps-out`);r&&(r.onclick=async()=>{try{await h(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}n(),f=null,y=[],g=`all`,await O(!0).catch(()=>{}),M(),c&&c(null)});let a=e.querySelector(`#ps-show-login`);a&&(a.onclick=()=>{v=!v,M()}),e.querySelectorAll(`[data-f]`).forEach(e=>{e.onclick=async()=>{g=e.dataset.f,await O(!0).catch(e=>l(e.message)),M()}});let o=e.querySelector(`#ps-clear-pt`);o&&(o.onclick=async()=>{_=``,await O(!0).catch(()=>{}),M()}),f&&N(),P()}function N(){let t=e.querySelector(`#ps-kind`),n=e.querySelector(`#ps-vis`),r=e.querySelector(`#ps-vis-hint`),a=()=>{r.textContent=n.value===`public`?`公开后任何人（含未登录游客）都能看到这条内容。`:n.value===`team`?`团队可见：仅登录的小团队成员可读，游客与外部公开页看不到。`:`私人内容只有你自己能读到——即使管理员也看不到正文。`};n.onchange=a,a(),e.querySelector(`#ps-pub`).onclick=async()=>{let r=e.querySelector(`#ps-pub`),a=t.value,o=e.querySelector(`#ps-title`).value.trim(),c=e.querySelector(`#ps-body`).value.trim(),d=e.querySelector(`#ps-point`).value.trim(),f=i.find(e=>e.name===d),p=e.querySelector(`#ps-rating`).value.trim(),m=p===``?null:Number(p),h=e.querySelector(`#ps-tags`).value.split(/[,，]/).map(e=>e.trim()).filter(Boolean).slice(0,10),v=n.value,y=typeof navigator>`u`||navigator.onLine!==!1;if(a===`moment`&&!c)return l(`心得正文不能为空`);if(a===`note`&&!c&&!o)return l(`请填写标题或正文`);if(m!==null&&(!Number.isFinite(m)||m<1||m>5))return l(`评分需在 1–5 之间（0.5 步进）`);if(m!==null&&!f)return l(`填写评分时需先从下拉列表选择关联点位（评分独立存入私人米其林）`);if(d&&!f)return l(`请从下拉列表中选择有效点位名（或留空不关联点位）`);if(!y&&a===`note`)return l(`当前离线：长文笔记请联网后发布；点位心得可离线暂存自动同步`);let b={kind:a,visibility:v,title:o,body:c,pointId:f?f.id:``,tags:h};r.disabled=!0;try{if(m!==null&&f){let e=await(await s()).savePlaceRating({placeId:f.id,overall:m,visibility:v});if(!e.ok)throw Error(e.error||`评分保存失败`);y&&S().then(e=>e&&e.engine?e.engine.syncNow():null).catch(()=>{})}if(a===`moment`&&!y){let e=C(await S());if(!e||typeof e.enqueueOfflineMoment!=`function`)throw Error(`离线同步队列不可用`);await e.enqueueOfflineMoment(b),l(`当前离线：心得已存入本机待同步队列，联网后自动发布`),await k(),M();return}await u.createPost(b),l(`已发布`),g=`all`,_=``,await O(!0),M()}catch(e){if(a===`moment`&&e.status===0)try{let e=C(await S());if(!e||typeof e.enqueueOfflineMoment!=`function`)throw Error(`离线同步队列不可用`);await e.enqueueOfflineMoment(b),l(`网络不稳定：心得已存入本机待同步队列，联网后自动补发`),await k(),M();return}catch{}l(`发布失败：`+e.message),r.disabled=!1}}}function P(){let t=e.querySelector(`#ps-list`);if(!t)return;t.innerHTML=(p.map(e=>{let t=!!f&&e.ownerId===f.id,n=t||f&&f.role===`admin`,r=e.visibility===`private`?`[仅自己]`:e.visibility===`team`?`[团队可见]`:`[公开]`,i=e.pointId?d.get(e.pointId)?.name||e.pointId:``,a=e.kind===`note`?`<div class="fr-post-md">${b(e.body||``)}</div>`:`<div style="white-space:pre-wrap;line-height:1.6">${w(e.body)}</div>`;return`
        <div class="card" style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
            <b>${e.kind===`note`?`笔记`:`心得`} · ${w(e.title||(e.kind===`moment`?``:`无标题`))}</b>
            <span class="fr-note">${r} ${w(e.author)} · ${T(e.createdAt)}</span>
          </div>
          <div style="margin-top:8px">${a}</div>
          ${e.tags&&e.tags.length||i?`
            <div class="fr-note" style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${(e.tags||[]).map(e=>`<span>#${w(e)}</span>`).join(``)}
              ${i?`<button class="pl-btn small" data-pt="${w(e.pointId)}">${w(i)}</button>`:``}
            </div>`:``}
          ${t||n?`
            <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">
              ${t?`<label class="fr-note" style="display:flex;gap:4px;align-items:center">可见范围
                <select data-vis-id="${w(e.id)}" style="min-height:32px;padding:2px 6px">
                  <option value="private" ${e.visibility===`private`?`selected`:``}>仅自己可见</option>
                  <option value="team" ${e.visibility===`team`?`selected`:``}>团队可见（登录成员）</option>
                  <option value="public" ${e.visibility===`public`?`selected`:``}>公开（任何人含游客）</option>
                </select>
              </label>`:``}
              ${n?`<button class="pl-btn small danger" data-dp="${w(e.id)}">删除</button>`:``}
            </div>`:``}
        </div>`}).join(``)||`<div class="pl-empty">还没有内容，来写第一条笔记或心得吧</div>`)+(p.length<m?`<button class="pl-btn big" id="ps-more" style="width:100%;margin-bottom:16px">加载更多（已看 ${p.length}/${m}）</button>`:``);let n=e.querySelector(`#ps-more`);n&&(n.onclick=async()=>{n.disabled=!0;try{await O(!1),P()}catch(e){l(e.message),n.disabled=!1}}),t.querySelectorAll(`[data-pt]`).forEach(e=>{e.onclick=async()=>{_=e.dataset.pt,await O(!0).catch(()=>{}),M()}}),t.querySelectorAll(`[data-vis-id]`).forEach(e=>{e.onchange=async()=>{e.disabled=!0;try{await u.updatePost(e.dataset.visId,{visibility:e.value}),await O(!0),P(),l(e.value===`public`?`已设为互联网公开（任何人可看）`:e.value===`team`?`已设为团队可见`:`已设为仅自己可见`)}catch(e){l(`修改失败：`+e.message),P()}}}),t.querySelectorAll(`[data-dp]`).forEach(e=>{e.onclick=async()=>{if(globalThis.confirm(`删除这条内容？删除后不可恢复。`))try{await u.deletePost(e.dataset.dp),p=p.filter(t=>t.id!==e.dataset.dp),m=Math.max(0,m-1),P(),l(`已删除`)}catch(e){l(`删除失败：`+e.message)}}})}async function F(){if(r())try{f=(await h(`/api/v1/auth/me`)).user,t(r(),f)}catch{n(),f=null}await O(!0).catch(()=>{}),M(),f&&await k().catch(()=>{})}return{mount:F,async reload(){await O(!0),M(),f&&await k()},setPointFilter(e){_=e||``,g=`all`},destroy(){if(E){try{E()}catch{}E=null}}}}function D(t=null,n={}){let r=!1,i=[],s=new Set,h=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),i.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},v=(e,t,...n)=>{if(!e||typeof e[t]!=`function`)return null;let r=e[t](...n);return typeof r==`function`&&i.push(r),r},b=t||document.getElementById(`notes-app`),w=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),T=e=>({莫斯科:`俄罗斯`,"莫斯科州/近郊":`俄罗斯`,圣彼得堡:`俄罗斯`,叶卡捷琳堡:`俄罗斯`,阿拉木图:`哈萨克斯坦`,哈尔滨:`中国`,伊宁:`中国`,三亚:`中国`})[e]||`其他`,D={中国:0,俄罗斯:1,哈萨克斯坦:2,其他:3},O=new URLSearchParams(location.search),k=O.get(`tab`)===`footprint`||O.get(`view`)===`checkins`||O.get(`place`)?`footprint`:`posts`,A=O.get(`pointId`)||``,j=O.get(`place`)||``,M=[],N={cities:[],cityColors:{}},P=null,F={},I=new Map;async function L(){let e=P&&P.store;if(!e||typeof e.listPlaceRatings!=`function`)return;let t=await e.listPlaceRatings();I=new Map((t||[]).map(e=>[e.placeId||e.id,e]))}let R=new Set,z=``,B=O.get(`place`)||null,V=null,H=null;function U(e){document.querySelectorAll(`.notes-toast`).forEach(e=>e.remove());let t=document.createElement(`div`);t.className=`plan-toast notes-toast show`,t.textContent=e,document.body.appendChild(t),clearTimeout(H),H=setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}let W=()=>M.filter(e=>!e.pending),G=e=>u(F,e);function K(){let e=W(),t=e.filter(e=>G(e.id)),n=M.length-e.length,r=d(F),i={};for(let t of e){let e=T(t.city);i[e]=i[e]||{total:0,done:0},i[e].total++,G(t.id)&&i[e].done++}let a=Object.keys(i).sort((e,t)=>(D[e]??9)-(D[t]??9));return`<section class="dash card">
      <div class="dash-top">
        <div class="ring-lbl">完成度 ${e.length?Math.round(t.length/e.length*100):0}%</div>
        <div class="dash-nums">
          <div class="dn-row"><b>${e.length}</b><span>点位</span></div>
          <div class="dn-row"><b class="dn-done">${t.length}</b><span>已打卡</span></div>
          <div class="dn-row"><b>${r}</b><span>累计次数</span></div>
          <div class="dn-row"><b>${n}</b><span>待核</span></div>
        </div>
      </div>
      <div class="dash-countries">${a.map(e=>`<span class="cc-chip">${w(e)} <b>${i[e].done}</b>/${i[e].total}</span>`).join(``)}</div>
      <div class="dash-cities">
        ${[...N.cities].filter(t=>e.some(e=>e.city===t)).map(t=>{let n=e.filter(e=>e.city===t),r=n.filter(e=>G(e.id)).length;return`<div class="dc-row"><span class="dc-name">${w(t)}</span><span class="dc-bar"><i style="width:${n.length?Math.round(r/n.length*100):0}%"></i></span><span class="dc-num">${r}/${n.length}</span></div>`}).join(``)}
      </div>
    </section>`}function q(e,t){let n=c(e),r=t&&t.dims||{},i=t&&t.overall!=null?`<div class="fr-note">已存综合分：${w(t.overall)}（选择下方维度分保存后按维度计）</div>`:``,a=t?`<div class="fr-note">当前评分可见性：${t.visibility===`public`?`公开（计入公开均分）`:t.visibility===`team`?`团队可见`:`仅自己可见`}</div>`:``;return`<div style="margin-top:6px">
      <div class="fr-note">我的私人米其林维度分（5 为最好，全部正向；默认仅自己可见，点「公开为心得」同步公开评分）：</div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:4px">
        ${n.map(e=>`<label style="display:flex;justify-content:space-between;align-items:center;gap:6px">${w(e)}
          <select data-rdim="${w(e)}" style="min-width:76px">
            <option value="">未评</option>
            ${[5,4,3,2,1].map(t=>`<option value="${t}" ${Number(r[e])===t?`selected`:``}>${t}</option>`).join(``)}
          </select>
        </label>`).join(``)}
      </div>
      ${i}${a}
    </div>`}function J(){let e=z.toLowerCase(),t=W().filter(t=>!e||t.name.toLowerCase().includes(e)||(t.name_en||``).toLowerCase().includes(e)||t.type.includes(e)),n=new Map;for(let e of t)n.has(e.city)||n.set(e.city,[]),n.get(e.city).push(e);let r=[...n.keys()].sort((e,t)=>{let n=D[T(e)],r=D[T(t)];return n===r?N.cities.indexOf(e)-N.cities.indexOf(t):n-r}),i=`<section class="card">
      <div class="card-head"><h2>打卡清单与私人米其林</h2>
        <input id="cl-search" class="cl-search" type="text" placeholder="搜索点位 / 类型…" value="${w(z)}">
      </div>
      <div class="fr-note" style="padding:0 12px 8px">勾选即打卡（取消打卡为软删可撤销，历史记录保留）；点「评分」记录日期/次数/感想/私人米其林维度分，并可公开为点位心得。</div>`;t.length||(i+=`<div class="empty">无匹配点位</div>`);for(let e of r){let t=n.get(e),r=t.filter(e=>G(e.id)).length,a=R.has(e);if(i+=`<div class="cl-city" data-toggle="${w(e)}">
        <span class="cl-arrow">${a?`▶`:`▼`}</span>
        <span class="cl-name">${w(T(e))} · ${w(e)}</span>
        <span class="cl-count">${r}/${t.length}</span>
      </div>`,!a)for(let e of t){let t=G(e.id),n=F[e.id]||{},r=t?[n.last,n.n>1?`第 ${n.n} 次`:``,n.note].filter(Boolean).join(` · `):``;i+=`<div class="cl-row${t?` done`:``}">
          <input type="checkbox" data-check="${w(e.id)}" ${t?`checked`:``} aria-label="打卡 ${w(e.name)}">
          <span class="cl-pname">${w(e.name)}${r?`<span class="cl-ckinfo">${w(r)}</span>`:``}</span>
          <span class="cl-ptype">${w(e.type)}</span>
          <button type="button" class="pl-btn small" data-edit="${w(e.id)}">评分/记录</button>
        </div>`,B===e.id&&(i+=`<div class="cl-editor card" data-editor="${w(e.id)}">
            <div class="fr-note">点位：<b>${w(e.name)}</b>（${w(e.city)}）</div>
            <label>日期 <input type="date" data-f="last" value="${w(n.last||l())}"></label>
            <label>第几次 <input type="number" data-f="n" min="1" max="99" value="${n.n||1}"></label>
            <label>一句话感想 <input type="text" data-f="note" maxlength="200" placeholder="如：傍晚人很少，出片率高" value="${w(n.note||``)}"></label>
            ${q(e,I.get(e.id))}
            <div class="cl-editor-ops" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="pl-btn primary small" data-save="${w(e.id)}">保存到打卡与评分</button>
              <button type="button" class="pl-btn small" data-share-moment="${w(e.id)}">公开为心得</button>
              <button type="button" class="pl-btn small" data-cancel>收起</button>
            </div>
            <div class="fr-note">评分独立保存在「我的私人米其林」（一人一点位一行，自动同步到账号）；「保存到打卡与评分」默认仅自己可见；点「公开为心得」会把感想文字发到公开心得流并把本次评分设为公开计入均分。</div>
          </div>`)}}return i+`</section>`}function Y(){let e=document.getElementById(`notes-foot-pane`);if(!e)return;e.innerHTML=K()+J();let t=e.querySelector(`#cl-search`);t&&h(t,`input`,()=>{z=t.value,Y();let e=document.getElementById(`cl-search`);e&&(e.focus(),e.setSelectionRange(e.value.length,e.value.length))}),B&&j===B&&e.querySelector(`[data-editor="${CSS.escape(B)}"]`)?.scrollIntoView({behavior:`smooth`,block:`center`})}async function X(e,{share:t=!1}={}){let n=document.getElementById(`notes-foot-pane`)?.querySelector(`[data-editor="${CSS.escape(e)}"]`);if(!n)return null;let r=e=>n.querySelector(`[data-f="${e}"]`)?.value??``,i={};n.querySelectorAll(`[data-rdim]`).forEach(e=>{e.value!==``&&(i[e.dataset.rdim]=Number(e.value))});let a=Object.keys(i).length>0;G(e)||await P.toggle(e),await P.update(e,{last:r(`last`),n:r(`n`),note:r(`note`)});let o=P.store,s=typeof o.getPlaceRating==`function`?await o.getPlaceRating(e):null;if(a){let n=t?`public`:s?.visibility||`private`,r=await o.savePlaceRating({placeId:e,overall:null,dims:i,visibility:n});if(!r.ok)throw Error(r.error||`评分保存失败`)}else s&&Object.keys(s.dims||{}).length>0&&await o.deletePlaceRating(e);await L(),F=P.getCheckins();let c=F[e]||{};if(t){let t=r(`note`).trim()||(a?`私人米其林评分：${Object.entries(i).map(([e,t])=>`${e} ${t}`).join(`、`)}`:``);if(!t)return U(`请先填评分或一句感想，再公开为心得`),c;let n=x(),o=typeof navigator>`u`||navigator.onLine!==!1;try{if(!o)throw Object.assign(Error(`offline`),{status:0});await n.createPost({kind:`moment`,visibility:`public`,title:``,body:t,pointId:e}),await S().then(e=>e&&e.engine?e.engine.syncNow():null).catch(()=>{}),U(`已公开为心得！评分已设为公开并计入点位评分`)}catch(n){if(n.status===401||n.status===403)return U(`公开心得需要先登录，请先到「我的」或「笔记与心得」登录`),c;if(n.status===0){let n=C(await S().catch(()=>null));n&&typeof n.enqueueOfflineMoment==`function`?(await n.enqueueOfflineMoment({kind:`moment`,visibility:`public`,title:``,body:t,pointId:e}),U(`当前离线：评分与心得已存入本机队列，联网后自动同步发布`)):U(`离线且未登录，请联网并登录后再公开`)}else U(`公开失败：`+n.message)}}return c}function Z(e){k=e;let t=document.getElementById(`notes-foot-pane`),n=document.getElementById(`notes-posts-pane`);t&&(t.style.display=k===`footprint`?``:`none`),n&&(n.style.display=k===`posts`?``:`none`),b.querySelectorAll(`[data-main-tab]`).forEach(e=>{e.classList.toggle(`is-on`,e.dataset.mainTab===k),e.setAttribute(`aria-pressed`,String(e.dataset.mainTab===k))})}function Q(){b.innerHTML=`
      <div class="text-tabs" role="group" aria-label="笔记页主视图" style="margin-bottom:var(--sp-3)">
        <button type="button" class="text-tab${k===`posts`?` is-on`:``}" data-main-tab="posts" aria-pressed="${k===`posts`}">笔记与心得</button>
        <button type="button" class="text-tab${k===`footprint`?` is-on`:``}" data-main-tab="footprint" aria-pressed="${k===`footprint`}">打卡足迹与私人米其林</button>
      </div>
      <div id="notes-posts-pane"></div>
      <div id="notes-foot-pane"></div>`,b.querySelectorAll(`[data-main-tab]`).forEach(e=>{e.onclick=()=>Z(e.dataset.mainTab)}),Z(k)}h(b,`click`,async e=>{if(!e.target.closest(`#notes-foot-pane`))return;let t=e.target.closest(`[data-edit]`);if(t){e.preventDefault();let n=t.dataset.edit;if(!G(n))try{await P.toggle(n),F=P.getCheckins()}catch{return U(`打卡失败`)}B=B===n?null:n,Y();return}if(e.target.closest(`[data-cancel]`)){B=null,Y();return}let n=e.target.closest(`[data-save]`);if(n){await X(n.dataset.save).catch(e=>(U(`保存失败：`+e.message),null))&&(B=null,Y(),U(`已保存`));return}let r=e.target.closest(`[data-share-moment]`);if(r){r.disabled=!0,await X(r.dataset.shareMoment,{share:!0})&&Y();return}let i=e.target.closest(`[data-toggle]`);if(i){let e=i.dataset.toggle;R.has(e)?R.delete(e):R.add(e),Y()}}),h(b,`change`,async e=>{let t=e.target.closest(`input[data-check]`);if(!t||!P)return;let n=!1;try{n=await P.toggle(t.dataset.check)}catch{}F=P.getCheckins(),Y(),!n&&P.undoable()&&g(`已取消该点位打卡（历史记录保留）`,()=>P.undoDelete())});let $=(async()=>{Q();let[t,n,i,s]=await Promise.all([f({onChange:e=>{F=e,M.length&&k===`footprint`&&Y()}}),m().getAll(),m().getMeta(),o()]);if(P=t,F=t.getCheckins(),M=a(n,s||null),N=i,await L(),t.store&&typeof t.store.subscribe==`function`&&v(t.store,`subscribe`,e=>{e&&(e.area===`placeRatings`||e.area===`sync-remote`)&&L().then(()=>{k===`footprint`&&Y()}).catch(()=>{})}),j){let e=M.find(e=>e.id===j);e&&R.delete(e.city)}Y();let c=(e()||{}).id||null;V=E(document.getElementById(`notes-posts-pane`),{points:M,initialPointId:A,onToast:U,onAuthChange:t=>{p(()=>import(`./runtime-sync-DAItR-7L.js`).then(e=>e.r).then(()=>{(t&&t.id||(e()||{}).id||null)!==c&&!r&&window.location.reload()}),__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10]),import.meta.url).catch(()=>{})}});try{await V.mount()}catch(e){console.warn(`心得发布区局部加载失败（打卡足迹保留）`,e);let t=document.getElementById(`notes-posts-pane`);if(t){t.innerHTML=`<div class="notes-posts-fallback" role="status"><b>心得发布区暂时未能加载</b><p>上方打卡足迹与本机数据不受影响，请稍后重试。</p><button type="button" id="notes-posts-retry">重新加载心得区</button></div>`;let e=document.getElementById(`notes-posts-retry`);e&&(e.onclick=()=>window.location.reload())}}t.degraded?_(`IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限`):y({store:t.store}).catch(()=>{})})().catch(e=>{b.innerHTML=`<div class="empty">加载失败：${w(e.message)}</div>`});return{ready:Promise.resolve($===void 0?void 0:$),dispose(){if(!r){r=!0;for(let e of s)try{clearInterval(e)}catch{}s.clear();for(let e of i.splice(0))try{e()}catch{}}}}}D(),v(),i();