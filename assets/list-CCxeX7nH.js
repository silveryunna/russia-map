import{t as e}from"./sw-register-bfZPRh8t.js";import{t}from"./icp-footer-Crs5Jn1v.js";import{F as n,I as r,N as i,P as a}from"./local-date-RhR6rTvx.js";import{t as o}from"./repository-BChgB3IW.js";import{t as s}from"./shortcuts-Dwg1N52X.js";import{t as c}from"./app-nav-C9IfL7-K.js";import{n as l,t as u}from"./degraded-banner-yD2S4CZo.js";import{t as d}from"./data-safety-CgN6TNvt.js";import{t as f}from"./share-B9T0n3LD.js";var p=`#546570`,m=document.getElementById(`list-app`),h=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),g=[],_={cityColors:{},cities:[]},v=null,y=null,b={query:``,collapsed:new Set,tagFilter:new Set,checked:new Set,region:``},x=()=>g.filter(e=>!e.pending),S=()=>g.filter(e=>e.pending);function C(e){return!b.tagFilter.size||e.tags&&e.tags.some(e=>b.tagFilter.has(e))}function w(){let e=b.query.trim().toLowerCase(),t=x().filter(C);return b.region&&(t=t.filter(e=>a(e,v)===b.region)),e&&(t=t.filter(t=>t.name.toLowerCase().includes(e)||t.cluster.toLowerCase().includes(e)||t.type.toLowerCase().includes(e)||(t.highlight||``).toLowerCase().includes(e)||t.city.toLowerCase().includes(e)||(t.tags||[]).some(t=>t.toLowerCase().includes(e)))),t}function T(){let e=new Map;for(let t of w()){let n=a(t,v);e.has(n)||e.set(n,new Map);let r=e.get(n);r.has(t.city)||r.set(t.city,new Map);let i=r.get(t.city);i.has(t.cluster)||i.set(t.cluster,[]),i.get(t.cluster).push(t)}let t=(v&&v.regions?v.regions:[]).map(e=>e.id),n=e=>{let t=v&&v.byId?v.byId.get(e):null;return t&&t.name||(e===v?.fallback?`其他`:e||`未分区`)};return[...e.entries()].sort((e,n)=>{let r=t.indexOf(e[0]),i=t.indexOf(n[0]);return(r<0?99:r)-(i<0?99:i)}).map(([e,t])=>({id:e,name:n(e),cities:[...t.entries()].map(([e,t])=>({city:e,clusters:[...t.entries()].map(([e,t])=>({cluster:e,points:t}))}))}))}function E(){let e=b.query.trim().toLowerCase(),t=S().filter(C);return b.region&&(t=t.filter(e=>a(e,v)===b.region)),e?t.filter(t=>t.name.toLowerCase().includes(e)||t.type.toLowerCase().includes(e)||(t.highlight||``).toLowerCase().includes(e)||t.city.toLowerCase().includes(e)||(t.tags||[]).some(t=>t.toLowerCase().includes(e))):t}function D(){let e=x().filter(e=>b.checked.has(e.id)).length,t=x().length?Math.round(e/x().length*100):0,r=`
    <div class="list-summary">
      共 ${x().length} 个点位 · 已打卡 <b>${e}</b> 个 · 完成度 ${t}%
      <span class="ls-bar"><span class="ls-fill" style="width:${t}%"></span></span>
    </div>`,i=`<input class="list-search" type="text" placeholder="搜索点位 / 类别 / 城市 / 标签…" value="${h(b.query)}">`,a=new Map;for(let e of x())for(let t of e.tags||[])a.set(t,(a.get(t)||0)+1);if(a.size){let e=[...a.entries()].sort((e,t)=>t[1]-e[1]).slice(0,12);i+=`<div class="l-tags">${e.map(([e,t])=>`<button class="tag-chip${b.tagFilter.has(e)?` active`:``}" data-tag="${h(e)}" title="筛选标签（可叠加）">#${h(e)} ${t}</button>`).join(``)}</div>`}let o=n(g,v,e=>b.checked.has(e));o.length>1&&(i+=`<div class="l-region-stats">${o.map(e=>`
      <button class="region-chip${b.region===e.id?` active`:``}" data-region="${h(e.id)}" title="只看该板块">
        <b>${h(e.name)}</b><span>${e.total} 个 · 已打卡 ${e.checked} · ${e.coverage}%</span>
      </button>`).join(``)}${b.region?`<button class="region-chip clear" data-region="">显示全部</button>`:``}</div>`);for(let{id:e,name:t,cities:n}of T()){let r=`region:`+e,a=b.collapsed.has(r),o=n.reduce((e,t)=>e+t.clusters.reduce((e,t)=>e+t.points.length,0),0),s=n.reduce((e,t)=>e+t.clusters.reduce((e,t)=>e+t.points.filter(e=>b.checked.has(e.id)).length,0),0);if(i+=`
      <div class="l-region" data-toggle="${h(r)}">
        <span class="head-arrow">${a?`▶`:`▼`}</span>${h(t)}
        <span class="head-count">（${s}/${o} · ${o?Math.round(s/o*100):0}%）</span>
      </div>`,!a)for(let{city:e,clusters:t}of n){let n=_.cityColors[e]||p,r=`city:`+e,a=b.collapsed.has(r),o=t.reduce((e,t)=>e+t.points.length,0),s=t.reduce((e,t)=>e+t.points.filter(e=>b.checked.has(e.id)).length,0);if(i+=`
      <div class="l-city" data-toggle="${h(r)}">
        <span class="head-arrow">${a?`▶`:`▼`}</span>
        <span class="head-dot" style="background:${n}"></span>${h(e)}
        <span class="head-count">（${s}/${o}）</span>
      </div>`,!a)for(let{cluster:n,points:r}of t){let t=e+`||`+n,a=b.collapsed.has(t),o=r.filter(e=>b.checked.has(e.id)).length;i+=`
        <div class="l-cluster" data-toggle="${h(t)}">
          <span class="head-arrow">${a?`▶`:`▼`}</span>${h(n)}
          <span class="head-count">（${o}/${r.length}）</span>
        </div>`,!a&&(i+=r.map(e=>{let t=b.checked.has(e.id);return`
        <label class="l-point${t?` done`:``}">
          <input type="checkbox" data-check="${h(e.id)}" ${t?`checked`:``}>
          <span class="lp-main">
            <span class="lp-name">${h(e.name)}</span>
            <span class="lp-sub">${e.confidence!=null&&e.confidence<100?`⚠ `:``}${h(e.type)} · ${h(e.highlight||``)}${e.tags&&e.tags.length?` · `+e.tags.map(e=>`#`+h(e)).join(` `):``}</span>
          </span>
          <a class="lp-map" href="./map.html" title="打开地图页查看" onclick="event.stopPropagation()">🗺</a>
        </label>`}).join(``))}}}let s=E();if(s.length){let e=b.collapsed.has(`__pending`);i+=`
      <div class="l-city pending" data-toggle="__pending">
        <span class="head-arrow">${e?`▶`:`▼`}</span>
        <span class="head-dot"></span>📌 待核实坐标
        <span class="head-count">（${s.length}）</span>
      </div>`,e||(i+=s.map(e=>`
        <div class="l-point pending">
          <span class="pr-badge">待核</span>
          <span class="lp-main">
            <span class="lp-name">${h(e.name)}</span>
            <span class="lp-sub">${h(e.city)} · ${h(e.type)}${e.highlight?` · `+h(e.highlight):``}</span>
          </span>
        </div>`).join(``))}m.innerHTML=`<div class="list-shell">
    <aside class="list-aside">${r}<p class="aside-note">板块统计与首页同一口径：点位数含待核坐标，已打卡按当前设备记录。</p></aside>
    <main class="list-main">${i}</main>
  </div>`}m.addEventListener(`input`,e=>{if(!e.target.classList.contains(`list-search`))return;b.query=e.target.value;let t=e.target.selectionStart;D();let n=m.querySelector(`.list-search`);n.focus(),n.setSelectionRange(t,t)}),m.addEventListener(`change`,async e=>{let t=e.target.dataset?.check;if(!t||!y)return;let n=!1;try{n=await y.toggle(t)}catch{}b.checked=new Set(Object.keys(y.getCheckins())),D(),!n&&y.undoable()&&l(`已取消该点位打卡`,()=>y.undoDelete())}),m.addEventListener(`click`,e=>{let t=e.target.closest(`[data-tag]`);if(t){let e=t.dataset.tag;b.tagFilter.has(e)?b.tagFilter.delete(e):b.tagFilter.add(e),D();return}let n=e.target.closest(`[data-region]`);if(n){let e=n.dataset.region;b.region=b.region===e?``:e,D();return}if(e.target.closest(`input,a`))return;let r=e.target.closest(`[data-toggle]`);if(!r)return;let i=r.dataset.toggle;b.collapsed.has(i)?b.collapsed.delete(i):b.collapsed.add(i),D()});async function O(){[y,g,_,v]=await Promise.all([o({onChange:e=>{b.checked=new Set(Object.keys(e)),g.length&&D()}}),fetch(`./data/points.json`).then(e=>e.json()),fetch(`./data/meta.json`).then(e=>e.json()),i()]),g=r(g,v),b.checked=new Set(Object.keys(y.getCheckins())),y.degraded?u(`IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限`):d({store:y.store}).catch(()=>{}),D()}var k=-1;function A(e){let t=[...m.querySelectorAll(`.l-point:not(.pending)`)];if(!t.length)return;k=(k+e+t.length)%t.length,t.forEach(e=>e.classList.remove(`is-kbd`));let n=t[k];n.classList.add(`is-kbd`),n.scrollIntoView({block:`center`})}s({search:()=>m.querySelector(`.list-search`)?.focus(),region:()=>{let e=[...m.querySelectorAll(`.l-region-stats .region-chip[data-region]`)];e.length&&e[(e.findIndex(e=>e.classList.contains(`active`))+1)%e.length].click()},nextPoint:()=>A(1),prevPoint:()=>A(-1),today:()=>{location.href=`./today.html`},plan:()=>{location.href=`./plan.html`}}),O().catch(e=>{console.error(e),m.textContent=`⚠️ 加载失败，请刷新重试`}),c(),e(),t(),f({title:`旅行打卡清单 · 牛马打工人的旅行笔记`,text:`想去的地方，一个个勾掉`});