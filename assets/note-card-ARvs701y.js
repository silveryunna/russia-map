const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./photo-viewer-Dw4OlDg_.js","./rolldown-runtime-hePW80VL.js","./app-chrome-DKibF7HC.js","./local-db-Cj95DDxP.js","./place-schema-DndSJGjU.js","./auth-session-CJzJMdg2.js","./facets-DfYjnX6W.js","./place-validator-C8mbEhGF.js","./coords-BQvKtewE.js","./place-directory-3taUgUJX.js","./app-chrome-C0_Zea5c.css","./http-CuoK27pR.js","./photo-picker-sheet-J75TldF5.js"])))=>i.map(i=>d[i]);
import{l as e,p as t}from"./app-chrome-DKibF7HC.js";import{t as n}from"./ui-icons-D96r9klk.js";import{n as r}from"./photo-viewer-Dw4OlDg_.js";import{c as i,d as a,r as o,s}from"./note-fav-store-BOw2lgoj.js";import{n as c,t as l}from"./markdown-C_v-2ily.js";var u=/!\[[^\]]*\]\(\s*([^)]*?)\s*\)/g,d=/https?:\/\/(?:www\.)?julyyunna\.art\/api\/v1\/photos\//gi;function f(e){return String(e||``).replace(d,`/api/v1/photos/`)}function p(e){let t=String(e||``).trim();if(!t)return``;if(t.startsWith(`<`)){let e=t.indexOf(`>`);return e>0?t.slice(1,e).trim():t}return t.split(/\s+/)[0]||``}function m(e){let t=f(e);if(!t)return[];let n=[],r=new Set,i;for(u.lastIndex=0;(i=u.exec(t))!==null;){let e=p(i[1]),t=c(e,{image:!0});t&&!r.has(t)&&(r.add(t),n.push(t))}return n}function h(e){return f(e).replace(u,``).replace(/\n{3,}/g,`

`).replace(/[ \t]+\n/g,`
`).trim()}function g(e,t=80){let n=Number.isInteger(t)&&t>0?t:80,r=h(e);return r=r.replace(/```[\s\S]*?```/g,` `).replace(/`([^`]*)`/g,`$1`).replace(/\[([^\]]*)\]\([^)]*\)/g,`$1`).replace(/^\s{0,3}#{1,6}\s+/gm,``).replace(/^\s{0,3}>\s?/gm,``).replace(/^\s*[-*+]\s+/gm,``).replace(/^\s*\d+\.\s+/gm,``).replace(/\*\*([^*]+)\*\*/g,`$1`).replace(/__([^_]+)__/g,`$1`).replace(/\*([^*]+)\*/g,`$1`).replace(/~~([^~]+)~~/g,`$1`).replace(/[#*_~]/g,``).replace(/\s+/g,` `).trim(),r.length>n?r.slice(0,Math.max(1,n-1)).trimEnd()+`…`:r}function _(e){let t=h(e).split(`
`);for(let e of t){let t=g(e,60);if(t)return t}return``}function v(e,t=28){let n=e&&typeof e.title==`string`?e.title.replace(/\s+/g,` `).trim():``;if(n)return n.slice(0,80);let r=e&&e.body;return g(_(r),t)||g(r,t)||`旅行笔记`}var y=`note-reader-page`,b=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),x=e=>{let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`};function S(e){return e===`private`?`仅自己可见`:e===`team`?`团队可见`:`公开`}function C({post:c,me:u=null,points:d=[],onChanged:p=null,onToast:h=null,onClose:g=null,doc:_=document}={}){if(!c||typeof document>`u`)return null;let C=e=>{h?h(e):globalThis.alert&&globalThis.alert(e)},w=e(_);w.isOpen(y)&&w.close(y,`switch-note`);let T={...c},E=`read`,D=!1,O=a(),k=new Map((d||[]).filter(e=>e&&e.id).map(e=>[e.id,e])),A=()=>!!u&&T.ownerId===u.id,j=()=>A()||!!(u&&u.role===`admin`),M=()=>T.author||A()&&(u.display||u.username)||`旅行成员`,N=_.createElement(`div`);N.className=`note-reader-page ov-panel-root`,N.setAttribute(`role`,`dialog`),N.setAttribute(`aria-modal`,`true`),N.setAttribute(`aria-label`,`笔记详情`),N.setAttribute(`data-note-reader`,`1`);let P=()=>{let e=o(T.id);return`<button type="button" class="nr-icon-btn${e?` is-on`:``}" data-nr-fav aria-label="${e?`取消收藏`:`收藏笔记`}" aria-pressed="${e?`true`:`false`}" title="收藏（多端同步）">${n(`bookmark`)}</button>`};function F(){let e=T.title&&T.title.trim()?T.title.trim():``,t=f(T.body||``),r=m(t).length,i=Array.isArray(T.tags)?T.tags.filter(Boolean):[],a=T.pointId?k.get(T.pointId):null;return`
      <div class="nr-scroll">
        <div class="nr-author">
          <div class="nr-avatar">${b(M().slice(0,1).toUpperCase())}</div>
          <div class="nr-author-meta">
            <div class="nr-author-name">${b(M())}</div>
            <div class="nr-author-sub">
              ${T.createdAt?`<span>${b(x(T.createdAt))}</span>`:``}
              ${T.visibility?`<span class="nr-vis-chip">${b(S(T.visibility))}</span>`:``}
            </div>
          </div>
        </div>
        <div class="nr-content">
          ${e?`<h1 class="nr-title">${b(e)}</h1>`:``}
          ${r>0?`<div class="nr-img-hint">${r} 张图 · 点击正文图片可放大、左右滑浏览</div>`:``}
          <div class="nr-md" data-nr-body>${t.trim()?l(t):`<p class="nr-empty-body">这篇笔记还没有正文。</p>`}</div>
          ${i.length?`<div class="nr-tags">${i.map(e=>`<span class="nr-tag">#${b(e)}</span>`).join(``)}</div>`:``}
          ${T.pointId?`
            <div class="nr-point-card">
              <div class="nr-point-ic">${n(`pin`)}</div>
              <div class="nr-point-txt">
                <div class="nr-point-name">${b(a?a.name:T.pointId)}</div>
                <div class="nr-point-city">${b(a&&a.city?a.city:`关联点位`)}</div>
              </div>
              <a class="nr-point-go" href="./map.html?pid=${encodeURIComponent(T.pointId)}">去地图查看 ›</a>
            </div>`:``}
          ${A()||j()?`
            <div class="nr-owner-box">
              ${A()?`
                <div class="nr-vis-row" role="group" aria-label="修改笔记可见范围">
                  <span class="nr-meta-label">可见范围</span>
                  ${[[`private`,`仅自己`],[`team`,`团队`],[`public`,`公开`]].map(([e,t])=>`<button type="button" class="nr-vis-btn${T.visibility===e?` is-on`:``}" data-nr-vis="${e}" aria-pressed="${T.visibility===e?`true`:`false`}"${D?` disabled`:``}>${t}</button>`).join(``)}
                </div>`:`<div class="nr-foot-meta">管理员内容处置（不修改他人正文）</div>`}
              <div class="nr-owner-actions">
                ${A()?`<button type="button" class="nr-edit-btn" data-nr-edit${D?` disabled`:``}>编辑笔记</button>`:``}
                ${j()?`<button type="button" class="nr-del-btn" data-nr-del${D?` disabled`:``}>删除</button>`:``}
              </div>
            </div>`:``}
          <div class="nr-foot-meta">发布于 ${b(x(T.createdAt||T.updatedAt)||`—`)}${T.updatedAt&&T.updatedAt!==T.createdAt?` · 编辑于 ${b(x(T.updatedAt))}`:``} · 内容按你设定的可见范围分享</div>
        </div>
      </div>`}function I(){let e=T.pointId?k.get(T.pointId):null;return`
      <div class="nr-scroll">
        <div class="nr-edit-form" data-nr-edit-form>
          <label class="nr-field">标题
            <input id="nr-edit-title" class="nr-input" type="text" maxlength="120" value="${b(T.title||``)}" placeholder="给笔记起个标题（可选）" />
          </label>
          <label class="nr-field">正文（支持 Markdown，插图可放任意段落）
            <textarea id="nr-edit-body" class="nr-input nr-textarea" rows="11" placeholder="记录你的路线、机位、避坑与心情…">${b(T.body||``)}</textarea>
          </label>
          <div class="nr-edit-row">
            <button type="button" class="pl-btn small" data-nr-edit-insert-photo>插入照片</button>
            <span class="nr-foot-meta">插入图片写在光标位置，支持图文混排</span>
          </div>
          <div class="nr-grid-2">
            <label class="nr-field">关联点位（可选）
              <input id="nr-edit-point" class="nr-input" list="nr-edit-dl" value="${b(e?e.name:``)}" placeholder="输入名称选择" autocomplete="off" />
              <datalist id="nr-edit-dl">${(d||[]).filter(e=>e&&!e.pending).map(e=>`<option value="${b(e.name)}">${b(e.city)}</option>`).join(``)}</datalist>
            </label>
            <label class="nr-field">标签（逗号分隔）
              <input id="nr-edit-tags" class="nr-input" type="text" value="${b((T.tags||[]).join(`, `))}" placeholder="如 莫斯科, 攻略" />
            </label>
          </div>
          <label class="nr-field">可见范围
            <select id="nr-edit-vis" class="nr-input">
              <option value="private"${T.visibility===`private`?` selected`:``}>仅自己可见</option>
              <option value="team"${T.visibility===`team`?` selected`:``}>团队可见</option>
              <option value="public"${T.visibility===`public`?` selected`:``}>公开（任何人含游客可见）</option>
            </select>
          </label>
          <div class="nr-edit-actions">
            <button type="button" class="nr-save-btn" data-nr-save-edit${D?` disabled`:``}>${D?`保存中…`:`保存修改`}</button>
            <button type="button" class="nr-cancel-btn" data-nr-cancel-edit${D?` disabled`:``}>放弃修改</button>
          </div>
        </div>
      </div>`}function L(){N.innerHTML=`
      <div class="nr-topbar">
        <button type="button" class="nr-icon-btn" data-nr-back aria-label="返回" title="返回">${n(`chevL`)}</button>
        <span class="nr-top-title">${E===`edit`?`编辑笔记`:`笔记`}</span>
        <div class="nr-top-right">
          ${E===`read`?P():``}
          <button type="button" class="nr-icon-btn" data-nr-close aria-label="关闭笔记" title="关闭">${n(`x`)}</button>
        </div>
      </div>
      ${E===`edit`?I():F()}`}function R(e=`close`){w.close(y,e)}function z(){t(async()=>{let{createPhotosApi:e}=await import(`./photo-viewer-Dw4OlDg_.js`).then(e=>e.s);return{createPhotosApi:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11]),import.meta.url).then(({createPhotosApi:e})=>t(async()=>{let{openPhotoPicker:e}=await import(`./photo-picker-sheet-J75TldF5.js`).then(e=>e.n);return{openPhotoPicker:e}},__vite__mapDeps([12,1,2,3,4,5,6,7,8,9,10,0,11]),import.meta.url).then(({openPhotoPicker:n})=>{t(async()=>{let{photoImageUrl:e}=await import(`./photo-viewer-Dw4OlDg_.js`).then(e=>e.a);return{photoImageUrl:e}},__vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11]),import.meta.url).then(({photoImageUrl:t})=>{n({api:e(),multi:!0,title:`插入照片到笔记`,onPick:e=>{let n=N.querySelector(`#nr-edit-body`);if(!n||!e.length)return;let r=e.map(e=>`![${(e.note||`照片`).replace(/[\[\]]/g,``)}](${t(e.id,`view`)})`).join(`

`),i=typeof n.selectionStart==`number`?n.selectionStart:n.value.length,a=typeof n.selectionEnd==`number`?n.selectionEnd:n.value.length,o=n.value.slice(0,i),s=n.value.slice(a),c=o&&!o.endsWith(`
`)?`

`:``,l=s&&!s.startsWith(`
`)?`

`:``;n.value=o+c+r+l+s,n.focus()}})})})).catch(()=>C(`照片选择器加载失败`))}async function B(){if(D)return;let e=(N.querySelector(`#nr-edit-title`)?.value||``).trim(),t=(N.querySelector(`#nr-edit-body`)?.value||``).trim(),n=(N.querySelector(`#nr-edit-point`)?.value||``).trim(),r=N.querySelector(`#nr-edit-vis`)?.value||T.visibility||`private`,i=(N.querySelector(`#nr-edit-tags`)?.value||``).split(/[,，]/).map(e=>e.trim()).filter(Boolean).slice(0,10);if(!t&&!e){C(`标题与正文至少填写一项`);return}let a=``;if(n){let e=(d||[]).find(e=>e.name===n)||(d||[]).find(e=>e.id===n);if(!e){C(`请从下拉列表选择有效点位名称，或留空不关联点位`);return}a=e.id}D=!0,L();try{let n=await O.updatePost(T.id,{visibility:r,title:e,body:t,pointId:a,tags:i}),o={...T,visibility:r,title:e,body:t,pointId:a,tags:i,...n&&n.post||{}};(!n||!n.post||n.post.title===void 0)&&(o.title=e),(!n||!n.post||n.post.body===void 0)&&(o.body=t),(!n||!n.post||n.post.tags===void 0)&&(o.tags=i),o.author=o.author||T.author,T=o,D=!1,E=`read`,N.isConnected&&L(),C(`笔记已保存`),p&&p({type:`update`,post:{...T}})}catch(e){D=!1,N.isConnected&&L(),C(`保存失败：`+(e&&e.message||``))}}N.onclick=async e=>{let t=e.target&&e.target.closest&&e.target.closest(`.nr-md img`);if(t){e.preventDefault();let n=m(f(T.body||``)),i=t.getAttribute(`src`)||t.src,a=n.indexOf(i);if(a<0){let e=f(i);a=Math.max(0,n.indexOf(e))}n.length&&r({items:n.map((e,t)=>({id:`note_img_${t}`,directUrl:e,note:T.title||v(T,30),visibility:T.visibility})),index:Math.max(0,a),title:`笔记照片`,actions:[]});return}let n=e.target&&e.target.closest?e.target.closest(`button, a`):null;if(n&&N.contains(n)){if(n.hasAttribute(`data-nr-back`)){if(E===`edit`){globalThis.confirm(`放弃本次未保存的修改，返回阅读？`)&&(E=`read`,L());return}R(`back`);return}if(n.hasAttribute(`data-nr-close`)){R(`x`);return}if(n.hasAttribute(`data-nr-fav`)){let e=i(T.id);n.classList.toggle(`is-on`,e),n.setAttribute(`aria-pressed`,e?`true`:`false`),n.setAttribute(`aria-label`,e?`取消收藏`:`收藏笔记`);return}if(n.hasAttribute(`data-nr-edit`)){D||(E=`edit`,L());return}if(n.hasAttribute(`data-nr-cancel-edit`)){if(D)return;globalThis.confirm(`放弃本次未保存的修改？`)&&(E=`read`,L());return}if(n.hasAttribute(`data-nr-edit-insert-photo`)){z();return}if(n.hasAttribute(`data-nr-save-edit`)){await B();return}if(n.hasAttribute(`data-nr-vis`)){let e=n.getAttribute(`data-nr-vis`);if(D||!e||e===T.visibility||!A())return;D=!0,L();try{let t=await O.updatePost(T.id,{visibility:e});T={...T,visibility:e,...t&&t.post||{}},C(`已设为「${S(e)}」`),p&&p({type:`vis`,post:{...T}})}catch(e){C(`可见性修改失败：`+(e&&e.message||``))}finally{D=!1,N.isConnected&&L()}return}if(n.hasAttribute(`data-nr-del`)){if(D||!globalThis.confirm(`删除这篇笔记？删除后不可恢复。`))return;D=!0,L();try{await O.deletePost(T.id),p&&p({type:`delete`,id:T.id}),R(`deleted`),C(`已删除`)}catch(e){D=!1,N.isConnected&&L(),C(`删除失败：`+(e&&e.message||``))}}}};let V=s(()=>{if(!N.isConnected)return;let e=N.querySelector(`[data-nr-fav]`);if(e){let t=o(T.id);e.classList.toggle(`is-on`,t),e.setAttribute(`aria-pressed`,t?`true`:`false`)}});return L(),w.open({id:y,modal:!0,className:`note-reader-ov`,el:N,onClose:e=>{V(),g&&g(e)}}),{el:N,close:(e=`api`)=>R(e),current:()=>T}}function w(t=`api`,n=document){if(typeof document>`u`)return!1;let r=e(n);return r.isOpen(y)?r.close(y,t):!1}var T=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function E(e,t={}){if(!e||!e.id)return``;let r=m(e.body||``),i=r[0]||``,a=v(e,32),s=t.authorName||e.author||`旅行成员`,c=t.pointName===void 0?``:t.pointName,l=o(e.id),u=t.extraClass?` `+t.extraClass:``,d=t.rootAttrs||`data-note-card="${T(e.id)}"`,f=e.visibility===`private`?`仅自己`:e.visibility===`team`?`团队可见`:``,p=``;return c&&t.pointLink!==!1?p=`<button type="button" class="xhs-loc-btn" data-pt="${T(e.pointId)}" title="筛选该点位的全部笔记">${T(c)}</button>`:c&&(p=`<span class="xhs-loc-text">${T(c)}</span>`),`
    <article class="xhs-note-card${u}" ${d}>
      ${t.badgeHtml?`<div class="xhs-top-badge">${t.badgeHtml}</div>`:``}
      ${i?`<div class="xhs-card-cover"><img src="${T(i)}" alt="${T(a)}" loading="lazy" />${r.length>1?`<span class="xhs-photo-count">${r.length} 图</span>`:``}</div>`:`<div class="xhs-card-cover xhs-text-cover"><span class="xhs-kind-chip">${e.kind===`note`?`笔记`:`实况`}</span><div class="xhs-text-cover-line">${T(a)}</div></div>`}
      <div class="xhs-card-body">
        ${i?`<div class="xhs-card-title">${T(a)}</div>`:``}
        ${p||f?`<div class="xhs-card-loc">${p}${p&&f?`<span class="xhs-dot-sep">·</span>`:``}${f?`<span class="xhs-vis-tag">${T(f)}</span>`:``}</div>`:``}
        <div class="xhs-card-foot">
          <span class="xhs-card-author">${T(s)}</span>
          ${t.showFav===!1?``:`<button type="button" class="xhs-fav-btn${l?` is-on`:``}" data-fav-note="${T(e.id)}" aria-label="${l?`取消收藏`:`收藏笔记`}" aria-pressed="${l?`true`:`false`}">${n(`bookmark`)}</button>`}
        </div>
      </div>
    </article>`}export{m as i,w as n,C as r,E as t};