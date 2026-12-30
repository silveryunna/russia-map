import{n as e}from"./sw-register-DvUrMQDr.js";import{t}from"./ui-icons-D96r9klk.js";import{t as n}from"./posts-D_lpZ0Gx.js";import{n as r,t as i}from"./markdown-C_v-2ily.js";var a=/!\[[^\]]*\]\(\s*([^)]*?)\s*\)/g;function o(e){let t=String(e||``).trim();if(!t)return``;if(t.startsWith(`<`)){let e=t.indexOf(`>`);return e>0?t.slice(1,e).trim():t}return t.split(/\s+/)[0]||``}function s(e){let t=String(e||``);if(!t)return[];let n=[],i=new Set,s;for(a.lastIndex=0;(s=a.exec(t))!==null;){let e=o(s[1]),t=r(e,{image:!0});t&&!i.has(t)&&(i.add(t),n.push(t))}return n}function c(e){return String(e||``).replace(a,``).replace(/\n{3,}/g,`

`).replace(/[ \t]+\n/g,`
`).trim()}function l(e,t=80){let n=Number.isInteger(t)&&t>0?t:80,r=c(e);return r=r.replace(/```[\s\S]*?```/g,` `).replace(/`([^`]*)`/g,`$1`).replace(/\[([^\]]*)\]\([^)]*\)/g,`$1`).replace(/^\s{0,3}#{1,6}\s+/gm,``).replace(/^\s{0,3}>\s?/gm,``).replace(/^\s*[-*+]\s+/gm,``).replace(/^\s*\d+\.\s+/gm,``).replace(/\*\*([^*]+)\*\*/g,`$1`).replace(/__([^_]+)__/g,`$1`).replace(/\*([^*]+)\*/g,`$1`).replace(/~~([^~]+)~~/g,`$1`).replace(/[#*_~]/g,``).replace(/\s+/g,` `).trim(),r.length>n?r.slice(0,Math.max(1,n-1)).trimEnd()+`…`:r}function u(e){let t=c(e).split(`
`);for(let e of t){let t=l(e,60);if(t)return t}return``}function d(e,t=28){let n=e&&typeof e.title==`string`?e.title.replace(/\s+/g,` `).trim():``;if(n)return n.slice(0,80);let r=e&&e.body;return l(u(r),t)||l(r,t)||`旅行笔记`}var f=`note.favs.v1`,p=`note-reader-page`,m=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),h=e=>{let t=new Date(e);if(Number.isNaN(t.getTime()))return``;let n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`};function g(e){return e===`private`?`仅自己可见`:e===`team`?`团队可见`:`公开`}function _(e=globalThis.localStorage){try{let t=e&&e.getItem(`note.favs.v1`),n=t?JSON.parse(t):[];return Array.isArray(n)?n.filter(e=>typeof e==`string`&&e):[]}catch{return[]}}function v(e,t=globalThis.localStorage){return _(t).includes(String(e||``))}function y(e,t=globalThis.localStorage){let n=String(e||``);if(!n)return!1;let r=_(t),i=r.includes(n),a=i?r.filter(e=>e!==n):[...r,n];try{t&&t.setItem(f,JSON.stringify(a))}catch{}return!i}function b({post:r,me:a=null,points:o=[],onChanged:l=null,onToast:u=null,onClose:d=null,doc:f=document}={}){if(!r||typeof document>`u`)return null;let _=e=>{u?u(e):globalThis.alert&&globalThis.alert(e)},b=e(f);b.isOpen(p)&&b.close(p,`switch-note`);let x={...r},S=s(x.body),C=0,w=!1,T=n(),E=new Map((o||[]).filter(e=>e&&e.id).map(e=>[e.id,e])),D=()=>x.author||a&&(a.display||a.username)||`旅行成员`,O=()=>!!a&&(x.ownerId===a.id||a.role===`admin`),k=f.createElement(`div`);k.className=`note-reader-page ov-panel-root`,k.setAttribute(`role`,`dialog`),k.setAttribute(`aria-modal`,`true`),k.setAttribute(`aria-label`,`笔记详情`),k.setAttribute(`data-note-reader`,`1`);function A(){let e=x.title&&x.title.trim()?x.title.trim():``,n=S.length?`
      <div class="nr-carousel" data-nr-carousel>
        <img class="nr-photo" src="${m(S[C]||S[0])}" alt="${m(e||`笔记照片`)}" />
        ${S.length>1?`
          <span class="nr-count">${C+1}/${S.length}</span>
          <button type="button" class="nr-nav-btn is-prev" data-nr-prev aria-label="上一张">${t(`chevL`)}</button>
          <button type="button" class="nr-nav-btn is-next" data-nr-next aria-label="下一张">${t(`chevR`)}</button>`:``}
      </div>
      ${S.length>1?`<div class="nr-dots">${S.map((e,t)=>`<button type="button" class="nr-dot${t===C?` is-on`:``}" data-nr-dot="${t}" aria-label="第 ${t+1} 张"></button>`).join(``)}</div>`:``}`:``,r=Array.isArray(x.tags)?x.tags.filter(Boolean):[],a=x.pointId?E.get(x.pointId):null,o=v(x.id);k.innerHTML=`
      <div class="nr-topbar">
        <button type="button" class="nr-icon-btn" data-nr-back aria-label="返回">${t(`chevL`)}</button>
        <span class="nr-top-title">笔记</span>
        <div class="nr-top-right">
          <button type="button" class="nr-icon-btn${o?` is-on`:``}" data-nr-fav aria-label="${o?`取消收藏`:`收藏笔记`}" aria-pressed="${o?`true`:`false`}" title="收藏到本机书签">${t(`bookmark`)}</button>
        </div>
      </div>
      <div class="nr-scroll">
        <div class="nr-author">
          <div class="nr-avatar">${m(D().slice(0,1).toUpperCase())}</div>
          <div class="nr-author-meta">
            <div class="nr-author-name">${m(D())}</div>
            <div class="nr-author-sub">
              ${x.createdAt?`<span>${m(h(x.createdAt))}</span>`:``}
              ${x.visibility?`<span class="nr-vis-chip">${m(g(x.visibility))}</span>`:``}
            </div>
          </div>
        </div>
        ${n}
        <div class="nr-content">
          ${e?`<h1 class="nr-title">${m(e)}</h1>`:``}
          <div class="nr-md" data-nr-body>${i(c(x.body||``))}</div>
          ${r.length?`<div class="nr-tags">${r.map(e=>`<span class="nr-tag">#${m(e)}</span>`).join(``)}</div>`:``}
          ${x.pointId?`
            <div class="nr-point-card">
              <div class="nr-point-ic">${t(`pin`)}</div>
              <div class="nr-point-txt">
                <div class="nr-point-name">${m(a?a.name:x.pointId)}</div>
                <div class="nr-point-city">${m(a&&a.city?a.city:`关联点位`)}</div>
              </div>
              <a class="nr-point-go" href="./map.html?pid=${encodeURIComponent(x.pointId)}">去地图查看 ›</a>
            </div>`:``}
          ${O()?`
            <div class="nr-owner-box">
              <div class="nr-vis-row" role="group" aria-label="修改笔记可见范围">
                <span class="nr-foot-meta">可见范围</span>
                ${[[`private`,`仅自己`],[`team`,`团队`],[`public`,`公开`]].map(([e,t])=>`<button type="button" class="nr-vis-btn${x.visibility===e?` is-on`:``}" data-nr-vis="${e}" aria-pressed="${x.visibility===e?`true`:`false`}"${w?` disabled`:``}>${t}</button>`).join(``)}
              </div>
              <button type="button" class="nr-del-btn" data-nr-del${w?` disabled`:``}>删除这篇笔记</button>
            </div>`:``}
          <div class="nr-foot-meta">发布于 ${m(h(x.createdAt||x.updatedAt)||`—`)} · 内容按你设定的可见范围分享</div>
        </div>
      </div>`}return k.onclick=async e=>{let t=e.target&&e.target.closest?e.target.closest(`button, a`):null;if(t&&k.contains(t)){if(t.hasAttribute(`data-nr-back`)){b.close(p,`back`);return}if(t.hasAttribute(`data-nr-fav`)){let e=y(x.id);t.classList.toggle(`is-on`,e),t.setAttribute(`aria-pressed`,e?`true`:`false`),t.setAttribute(`aria-label`,e?`取消收藏`:`收藏笔记`);return}if(t.hasAttribute(`data-nr-prev`)&&S.length>1){C=(C-1+S.length)%S.length,A();return}if(t.hasAttribute(`data-nr-next`)&&S.length>1){C=(C+1)%S.length,A();return}if(t.hasAttribute(`data-nr-dot`)){C=Number(t.getAttribute(`data-nr-dot`))||0,A();return}if(t.hasAttribute(`data-nr-vis`)){let e=t.getAttribute(`data-nr-vis`);if(w||!e||e===x.visibility)return;w=!0,A();try{await T.updatePost(x.id,{visibility:e}),x={...x,visibility:e},_(`已设为「${g(e)}」`),l&&l({type:`vis`,post:{...x}})}catch(e){_(`可见性修改失败：`+(e&&e.message||``))}finally{w=!1,k.isConnected&&A()}return}if(t.hasAttribute(`data-nr-del`)){if(w||!globalThis.confirm(`删除这篇笔记？删除后不可恢复。`))return;w=!0,A();try{await T.deletePost(x.id),l&&l({type:`delete`,id:x.id}),b.close(p,`deleted`),_(`已删除`)}catch(e){w=!1,k.isConnected&&A(),_(`删除失败：`+(e&&e.message||``))}}}},k.addEventListener(`error`,e=>{let t=e.target;t&&t.tagName===`IMG`&&t.classList&&t.classList.contains(`nr-photo`)&&(t.alt=`图片暂时未能加载（联网后重试）`,t.classList.add(`is-broken`))},!0),A(),b.open({id:p,modal:!0,className:`note-reader-ov`,el:k,onClose:e=>{d&&d(e)}}),{el:k,close:(e=`api`)=>b.close(p,e),current:()=>x}}function x(t=`api`,n=document){if(typeof document>`u`)return!1;let r=e(n);return r.isOpen(p)?r.close(p,t):!1}export{s as a,y as i,v as n,d as o,b as r,l as s,x as t};