import{t as e}from"./sw-register-BED-DMPs.js";import{t}from"./icp-footer-Crs5Jn1v.js";import{a as n,c as r,o as i,s as a}from"./local-date-Bmtrni4G.js";import{t as o}from"./repository-BZx9JvOg.js";import{t as s}from"./shortcuts-Dwg1N52X.js";import{t as c}from"./app-nav-C9IfL7-K.js";import{n as l,t as u}from"./degraded-banner-Ca3-eCDd.js";import{i as d,n as f,o as p,t as m}from"./cloud-bootstrap-1D0N3JGL.js";import{t as h}from"./data-safety-BGHcB3Z2.js";import{t as g}from"./share-B9T0n3LD.js";var _=`#546570`,v=document.getElementById(`list-app`),y=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),b=[],x={cityColors:{},cities:[]},S=null,C=null,w={query:``,collapsed:new Set,catFilter:new Set,facetFilter:new Set,tagsExpanded:!1,checked:new Set,region:``},T=null,E=()=>b.filter(e=>!e.pending),D=()=>b.filter(e=>e.pending);function O(e){return T?T.matches(e,w.catFilter,w.facetFilter):p(e,w.catFilter,w.facetFilter)}function k(){let e=w.query.trim().toLowerCase(),t=E().filter(O);return w.region&&(t=t.filter(e=>i(e,S)===w.region)),e&&(t=t.filter(t=>t.name.toLowerCase().includes(e)||t.cluster.toLowerCase().includes(e)||t.type.toLowerCase().includes(e)||(t.highlight||``).toLowerCase().includes(e)||t.city.toLowerCase().includes(e)||(t.tags||[]).some(t=>t.toLowerCase().includes(e)))),t}function A(){let e=new Map;for(let t of k()){let n=i(t,S);e.has(n)||e.set(n,new Map);let r=e.get(n);r.has(t.city)||r.set(t.city,new Map);let a=r.get(t.city);a.has(t.cluster)||a.set(t.cluster,[]),a.get(t.cluster).push(t)}let t=(S&&S.regions?S.regions:[]).map(e=>e.id),n=e=>{let t=S&&S.byId?S.byId.get(e):null;return t&&t.name||(e===S?.fallback?`其他`:e||`未分区`)};return[...e.entries()].sort((e,n)=>{let r=t.indexOf(e[0]),i=t.indexOf(n[0]);return(r<0?99:r)-(i<0?99:i)}).map(([e,t])=>({id:e,name:n(e),cities:[...t.entries()].map(([e,t])=>({city:e,clusters:[...t.entries()].map(([e,t])=>({cluster:e,points:t}))}))}))}function j(){let e=w.query.trim().toLowerCase(),t=D().filter(O);return w.region&&(t=t.filter(e=>i(e,S)===w.region)),e?t.filter(t=>t.name.toLowerCase().includes(e)||t.type.toLowerCase().includes(e)||(t.highlight||``).toLowerCase().includes(e)||t.city.toLowerCase().includes(e)||(t.tags||[]).some(t=>t.toLowerCase().includes(e))):t}function M(){let e=E().filter(e=>w.checked.has(e.id)).length,t=E().length?Math.round(e/E().length*100):0,n=`
    <div class="list-summary">
      共 ${E().length} 个点位 · 已打卡 <b>${e}</b> 个 · 完成度 ${t}%
      <span class="ls-bar"><span class="ls-fill" style="width:${t}%"></span></span>
    </div>`,r=`<input class="list-search" type="text" placeholder="搜索点位 / 类别 / 城市 / 标签…" value="${y(w.query)}">`;r+=`<div class="l-tags" style="flex-wrap:wrap;overflow-x:visible">${d({catFilter:w.catFilter,facetFilter:w.facetFilter,expanded:w.tagsExpanded,places:E(),getCategoryId:T?e=>T.categoryIdOfPoint(e):null})}</div>
    <button type="button" class="tags-toggle" data-tags-toggle style="font:inherit;font-size:12px;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:4px 10px;cursor:pointer;margin-bottom:10px">${w.tagsExpanded?`▴ 收起筛选`:`▾ 展开全部分类与标签筛选`}</button>`;let i=a(b,S,e=>w.checked.has(e));i.length>1&&(r+=`<div class="l-region-stats">${i.map(e=>`
      <button class="region-chip${w.region===e.id?` active`:``}" data-region="${y(e.id)}" title="只看该板块">
        <b>${y(e.name)}</b><span>${e.total} 个 · 已打卡 ${e.checked} · ${e.coverage}%</span>
      </button>`).join(``)}${w.region?`<button class="region-chip clear" data-region="">显示全部</button>`:``}</div>`);for(let{id:e,name:t,cities:n}of A()){let i=`region:`+e,a=w.collapsed.has(i),o=n.reduce((e,t)=>e+t.clusters.reduce((e,t)=>e+t.points.length,0),0),s=n.reduce((e,t)=>e+t.clusters.reduce((e,t)=>e+t.points.filter(e=>w.checked.has(e.id)).length,0),0);if(r+=`
      <div class="l-region" data-toggle="${y(i)}">
        <span class="head-arrow">${a?`▶`:`▼`}</span>${y(t)}
        <span class="head-count">（${s}/${o} · ${o?Math.round(s/o*100):0}%）</span>
      </div>`,!a)for(let{city:e,clusters:t}of n){let n=x.cityColors[e]||_,i=`city:`+e,a=w.collapsed.has(i),o=t.reduce((e,t)=>e+t.points.length,0),s=t.reduce((e,t)=>e+t.points.filter(e=>w.checked.has(e.id)).length,0);if(r+=`
      <div class="l-city" data-toggle="${y(i)}">
        <span class="head-arrow">${a?`▶`:`▼`}</span>
        <span class="head-dot" style="background:${n}"></span>${y(e)}
        <span class="head-count">（${s}/${o}）</span>
      </div>`,!a)for(let{cluster:n,points:i}of t){let t=e+`||`+n,a=w.collapsed.has(t),o=i.filter(e=>w.checked.has(e.id)).length;r+=`
        <div class="l-cluster" data-toggle="${y(t)}">
          <span class="head-arrow">${a?`▶`:`▼`}</span>${y(n)}
          <span class="head-count">（${o}/${i.length}）</span>
        </div>`,!a&&(r+=i.map(e=>{let t=w.checked.has(e.id);return`
        <label class="l-point${t?` done`:``}">
          <input type="checkbox" data-check="${y(e.id)}" ${t?`checked`:``}>
          <span class="lp-main">
            <span class="lp-name">${f(e,20,T?T.categoryIdOfPoint(e):null)}${y(e.name)}</span>
            <span class="lp-sub">${e.confidence!=null&&e.confidence<100?`⚠ `:``}${y(e.type)} · ${y(e.highlight||``)}${e.tags&&e.tags.length?` · `+e.tags.map(e=>`#`+y(e)).join(` `):``}</span>
          </span>
          <a class="lp-map" href="./map.html" title="打开地图页查看">🗺</a>
        </label>`}).join(``))}}}let o=j();if(o.length){let e=w.collapsed.has(`__pending`);r+=`
      <div class="l-city pending" data-toggle="__pending">
        <span class="head-arrow">${e?`▶`:`▼`}</span>
        <span class="head-dot"></span>📌 待核实坐标
        <span class="head-count">（${o.length}）</span>
      </div>`,e||(r+=o.map(e=>`
        <div class="l-point pending">
          <span class="pr-badge">待核</span>
          <span class="lp-main">
            <span class="lp-name">${f(e,20,T?T.categoryIdOfPoint(e):null)}${y(e.name)}</span>
            <span class="lp-sub">${y(e.city)} · ${y(e.type)}${e.highlight?` · `+y(e.highlight):``}</span>
          </span>
        </div>`).join(``))}v.innerHTML=`<div class="list-shell">
    <aside class="list-aside">${n}<p class="aside-note">板块统计与首页同一口径：点位数含待核坐标，已打卡按当前设备记录。</p></aside>
    <main class="list-main">${r}</main>
  </div>`}v.addEventListener(`input`,e=>{if(!e.target.classList.contains(`list-search`))return;w.query=e.target.value;let t=e.target.selectionStart;M();let n=v.querySelector(`.list-search`);n.focus(),n.setSelectionRange(t,t)}),v.addEventListener(`change`,async e=>{let t=e.target.dataset?.check;if(!t||!C)return;let n=!1;try{n=await C.toggle(t)}catch{}w.checked=new Set(Object.keys(C.getCheckins())),M(),!n&&C.undoable()&&l(`已取消该点位打卡`,()=>C.undoDelete())}),v.addEventListener(`click`,e=>{let t=e.target.closest(`[data-cat-chip]`);if(t){let e=t.dataset.catChip;w.catFilter.has(e)?w.catFilter.delete(e):w.catFilter.add(e),M();return}let n=e.target.closest(`[data-facet-chip]`);if(n){let e=n.dataset.facetChip;w.facetFilter.has(e)?w.facetFilter.delete(e):w.facetFilter.add(e),M();return}if(e.target.closest(`[data-tags-toggle]`)){w.tagsExpanded=!w.tagsExpanded,M();return}let r=e.target.closest(`[data-region]`);if(r){let e=r.dataset.region;w.region=w.region===e?``:e,M();return}if(e.target.closest(`input,a`))return;let i=e.target.closest(`[data-toggle]`);if(!i)return;let a=i.dataset.toggle;w.collapsed.has(a)?w.collapsed.delete(a):w.collapsed.add(a),M()});async function N(){[C,b,x,S]=await Promise.all([o({onChange:e=>{w.checked=new Set(Object.keys(e)),b.length&&M()}}),fetch(`./data/points.json`).then(e=>e.json()),fetch(`./data/meta.json`).then(e=>e.json()),n()]),b=r(b,S),T=m({points:b}).index,T.onChange(()=>M()),w.checked=new Set(Object.keys(C.getCheckins())),C.degraded?u(`IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限`):h({store:C.store}).catch(()=>{}),M()}var P=-1;function F(e){let t=[...v.querySelectorAll(`.l-point:not(.pending)`)];if(!t.length)return;P=(P+e+t.length)%t.length,t.forEach(e=>e.classList.remove(`is-kbd`));let n=t[P];n.classList.add(`is-kbd`),n.scrollIntoView({block:`center`})}s({search:()=>v.querySelector(`.list-search`)?.focus(),region:()=>{let e=[...v.querySelectorAll(`.l-region-stats .region-chip[data-region]`)];e.length&&e[(e.findIndex(e=>e.classList.contains(`active`))+1)%e.length].click()},nextPoint:()=>F(1),prevPoint:()=>F(-1),today:()=>{location.href=`./today.html`},plan:()=>{location.href=`./plan.html`}}),N().catch(e=>{console.error(e),v.textContent=`⚠️ 加载失败，请刷新重试`}),c(),e(),t(),g({title:`旅行打卡清单 · 牛马打工人的旅行笔记`,text:`想去的地方，一个个勾掉`});