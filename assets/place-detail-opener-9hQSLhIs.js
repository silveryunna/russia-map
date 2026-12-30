import{o as e}from"./sw-register-Cyls1kUC.js";import{t}from"./place-directory-C8sMF2CP.js";import{c as n,n as r,o as i,r as a,s as o}from"./ui-icons-DntJGi3i.js";import{i as s}from"./app-nav-tgPg3nuj.js";var c=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function l(e,t=null){return t||e?.categoryId||i(e)}function u(e,{categoryId:t=null}={}){let r=l(e,t),i=o(r)||{id:`culture.memorial`,label:e?.type||`点位`,coatKey:`culture-memorial`};return`<svg class="cat-mini-badge pt-draft-svg" data-coat="${c(i.coatKey||String(i.id).replace(/\./g,`-`))}" viewBox="0 0 180 112" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect class="pt-bg" width="180" height="112"/>
    <path class="pt-grid" d="M20 0V112M40 0V112M60 0V112M80 0V112M100 0V112M120 0V112M140 0V112M160 0V112M0 22H180M0 44H180M0 66H180M0 88H180"/>
    <rect class="pt-topbar" width="180" height="5"/>
    <line class="pt-cross" x1="36" y1="16" x2="36" y2="98"/>
    <circle class="pt-ring" cx="94" cy="56" r="27"/>
    <circle class="pt-ring-outer" cx="94" cy="56" r="32"/>
    <g class="pt-stencil" transform="translate(81 43) scale(1.08)">${n(i.id)}</g>
    <path class="pt-reg" d="M164 16v10M159 21h10"/>
  </svg>`}function d(e,t={}){let n=l(e,t.categoryId||null),i=o(n)||{label:e?.type||`点位`},a=t.badgeText===void 0?i.label:t.badgeText,s=t.coverThumbUrl&&typeof t.coverThumbUrl==`string`?t.coverThumbUrl:``,d=t.vis?`<span class="pt-vis-slot">${r(t.vis,{interactiveAttr:t.interactiveVisAttr||``})}</span>`:``,f=t.cardAttr===void 0?`data-card-pid="${c(e?.id||``)}"`:t.cardAttr,p=t.footLeft===void 0?c(e?.city||``):c(t.footLeft),m=t.footRightHtml===void 0?``:t.footRightHtml;return`<article class="place-tile${e?.done?` is-done`:``}" ${f}>
    <div class="pt-cover">
      ${u(e,{categoryId:n})}
      ${s?`<img class="pt-photo" src="${c(s)}" alt="${c(e?.name||``)}" loading="lazy" decoding="async" />`:``}
      <span class="pt-cat-chip"><i class="pt-cat-dot"></i>${c(a)}</span>
      ${t.mineCover?`<span class="pt-mine-flag">我的实拍</span>`:``}
      ${d}
    </div>
    <div class="pt-body">
      <div class="pt-name">${e?.done?`<i class="pt-done-dot" aria-hidden="true"></i>`:``}${c(e?.name||`未命名点位`)}</div>
      <div class="pt-hl">${c(e?.highlight||t.fallbackText||``)}</div>
      ${p||m?`<div class="pt-foot"><span class="pt-foot-l">${p}</span><span class="pt-foot-r">${m}</span></div>`:``}
    </div>
  </article>`}function f(e,t=null){if(!e||typeof e.addEventListener!=`function`)return()=>{};let n=e=>{let t=e.target;t&&t.classList&&t.classList.contains(`pt-photo`)&&t.classList.add(`is-ready`)},r=e=>{let t=e.target;if(t&&t.classList&&t.classList.contains(`pt-photo`)){t.classList.remove(`is-ready`);try{t.remove()}catch{}}};e.addEventListener(`load`,n,!0),e.addEventListener(`error`,r,!0);let i=()=>{e.removeEventListener(`load`,n,!0),e.removeEventListener(`error`,r,!0)};return Array.isArray(t)&&t.push(i),i}function p(e){e&&typeof e.querySelectorAll==`function`&&e.querySelectorAll(`img.pt-photo`).forEach(e=>{if(e.complete&&e.naturalWidth>0)e.classList.add(`is-ready`);else if(e.complete&&e.naturalWidth===0&&e.getAttribute(`src`))try{e.remove()}catch{}})}function m(e){let t=e&&Array.isArray(e.segments)?e.segments:[],n=[];for(let e of t)for(let t of e&&e.points||[])t&&Number.isFinite(t.lat)&&Number.isFinite(t.lon)&&n.push(t);let r=n.length>80?Math.ceil(n.length/80):1,i=n.filter((e,t)=>t%r===0||t===n.length-1),a=``;if(i.length>=2){let e=i.map(e=>e.lat),t=i.map(e=>e.lon),n=Math.min(...e),r=Math.max(...e),o=Math.min(...t),s=Math.max(...t);r-n<1e-5&&(n-=.001,r+=.001),s-o<1e-5&&(o-=.001,s+=.001);let c=Math.min(144/(s-o),76/(r-n)),l=18+(144-(s-o)*c)/2,u=18+(76-(r-n)*c)/2;a=i.map(e=>`${(l+(e.lon-o)*c).toFixed(1)},${(u+(r-e.lat)*c).toFixed(1)}`)}let o=a.length?a[0].split(`,`):[`28`,`88`],s=a.length?a[a.length-1].split(`,`):[`150`,`28`];return`<svg class="trk-cover" viewBox="0 0 180 112" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect class="trk-bg" width="180" height="112"/>
    <path class="trk-grid" d="M20 0V112M40 0V112M60 0V112M80 0V112M100 0V112M120 0V112M140 0V112M160 0V112M0 22H180M0 44H180M0 66H180M0 88H180"/>
    ${a?`<polyline class="trk-line" points="${a.join(` `)}" fill="none"/>`:`<line class="trk-line" x1="24" y1="88" x2="156" y2="26"/>`}
    <circle class="trk-start" cx="${o[0]}" cy="${o[1]}" r="4"/>
    <rect class="trk-end" x="${Number(s[0])-3.5}" y="${Number(s[1])-3.5}" width="7" height="7"/>
  </svg>`}function h({visitRepo:n,isVisited:r,onToggleVisit:i,onAfterSave:o}={}){let c=null,l=null,u=e=>c&&c.items?c.items[e.id]:null;c?Promise.resolve(c):l||=t().getRatings().then(e=>(c=e||{items:{}},c)).catch(()=>({items:{}}));let d=a({map:null,overlayStack:s(),getNavTarget:e=>({href:`./map.html?pid=`+encodeURIComponent(e.id),label:`在地图查看 ›`,blank:!1}),onOpenLegacyPopup:null,isVisited:e=>r?!!r(e):!1,onToggleVisit:e=>i?Promise.resolve(i(e)):Promise.resolve(),getStore:()=>n?n.store:null,getPlatformEntry:u,getLoggedIn:()=>!!e(),onAfterSave:o,onDetailClosed:null}),f=()=>{let e=document.querySelector(`[data-place-detail]`);e&&e.classList.add(`is-nonmap-page`)};return{open:e=>{e&&(d.open(e),f())},openById:async e=>{if(!e)return!1;let n=await t().getById(e).catch(()=>null);return n?(d.open(n),f(),!0):!1},close:e=>d.close(e||`close`),isOpen:d.isOpen,destroy:()=>d.destroy()}}export{m as a,p as i,f as n,d as r,h as t};