import{_ as e,f as t,g as n,h as r,n as i,t as a}from"./sw-register-DvUrMQDr.js";import{n as o,t as s}from"./regions-B1YHvA7W.js";import{B as c,F as l,K as u,L as d,a as f,k as p,o as m,s as h}from"./local-date-BVI5VoZW.js";import{t as g}from"./place-directory-Demu3NWU.js";import{n as _}from"./icp-footer-jw3a6b1o.js";import{t as v}from"./app-nav-Z1gkgXUV.js";import{t as y}from"./download-qyLBwfEN.js";import{t as b}from"./data-safety-DjiCY0xo.js";import{A as x,B as S,D as C,E as w,G as ee,H as te,K as ne,M as re,P as ie,R as T,T as ae,U as oe,a as E,j as se,k as ce,n as D,q as le,w as ue,z as O}from"./edit-CQsf7XER.js";var k=e=>String(e??``).replace(/[<>&'"]/g,e=>({"<":`&lt;`,">":`&gt;`,"&":`&amp;`,"'":`&apos;`,'"':`&quot;`})[e]),A=e=>String(e??``).replace(/\|/g,`\\|`),de=(e,t)=>(e instanceof Map?e.get(t):(e||{})[t])||null,j=e=>e&&Number.isFinite(e.lat)&&Number.isFinite(e.lon),M=(e,t)=>e?.name||t?.placeNameSnapshot||t?.refId||`未命名`;function N(e,t,{options:n={}}={}){return(e?.days||[]).map((e,r)=>{let i=C(e),a=T({day:e,items:i,places:t||null,options:n}),o=new Map(a.timeline.map(e=>[e.itemId,e]));return{day:e,dayIndex:r,rows:i.map(e=>{let n=e.refId?de(t,e.refId):null,r=o.get(e.id);return r?{...r,item:e,point:n}:{itemId:e.id,placeId:n?.id||null,name:n?.name||e.placeNameSnapshot||e.id,arrive:null,start:null,end:null,duration:Number.isFinite(e.estimatedDuration)?e.estimatedDuration:n?.estimatedDuration??null,transitMinutes:0,mode:`none`,transitSource:`none`,transitSourceKind:`none`,calendar:`unknown`,unscheduled:!0,item:e,point:n}}),result:a}})}function fe(e,t,{options:n={}}={}){let r=[];return N(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let i=[];n.forEach(n=>{if(!j(n.point))return;let a=[n.point.lon,n.point.lat];i.push(a),r.push({type:`Feature`,geometry:{type:`Point`,coordinates:a},properties:{kind:`visit`,day:t+1,date:e.date||``,name:M(n.point,n.item),arrive:Number.isFinite(n.arrive)?O(n.arrive):``,duration:n.duration??null,status:n.item?.plannedStatus||`planned`}})}),i.length>=2&&r.push({type:`Feature`,geometry:{type:`LineString`,coordinates:i},properties:{kind:`day-route`,day:t+1,date:e.date||``}})}),{type:`FeatureCollection`,features:r}}function pe(e,t,{options:n={},now:r=()=>Date.now()}={}){let i=[],a=[];return N(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let r=[];n.forEach(n=>{if(!j(n.point))return;let a=k(M(n.point,n.item)),o=k(`第 ${t+1} 天${e.date?` ${e.date}`:``}${Number.isFinite(n.arrive)?` · 计划 ${O(n.arrive)} 到达`:``}`);i.push(`  <wpt lat="${n.point.lat}" lon="${n.point.lon}"><name>${a}</name><desc>${o}</desc></wpt>`),r.push(`    <trkpt lat="${n.point.lat}" lon="${n.point.lon}"><name>${a}</name></trkpt>`)}),r.length&&a.push(`  <trk><name>${k(`第 ${t+1} 天${e.date?` ${e.date}`:``}`)}</name>\n  <trkseg>\n${r.join(`
`)}\n  </trkseg></trk>`)}),`<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="niuma-travel" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${k(e?.title||`行程`)}</name><time>${new Date(r()).toISOString()}</time></metadata>
${i.join(`
`)}
${a.join(`
`)}
</gpx>
`}function me(e,t,{options:n={}}={}){let r=[];return N(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let i=[];n.forEach(e=>{j(e.point)&&(i.push(`${e.point.lon},${e.point.lat},0`),r.push(`    <Placemark><name>${k(M(e.point,e.item))}</name><description>${k(`第 ${t+1} 天 · ${Number.isFinite(e.arrive)?O(e.arrive):``}`)}</description><Point><coordinates>${e.point.lon},${e.point.lat},0</coordinates></Point></Placemark>`))}),i.length>=2&&r.push(`    <Placemark><name>${k(`第 ${t+1} 天动线`)}</name><LineString><coordinates>${i.join(` `)}</coordinates></LineString></Placemark>`)}),`<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${k(e?.title||`行程`)}</name>
${r.join(`
`)}
  </Document>
</kml>
`}function he(e,t,{options:n={}}={}){let r=[`# ${e?.title||`行程`} · 点位摘要`,``];return N(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{r.push(`## 第 ${t+1} 天${e.date?`（${e.date}）`:``}`),n.forEach(e=>{if(!e.item)return;let t=M(e.point,e.item),n=Number.isFinite(e.arrive)?`${O(e.arrive)}–${O(e.end)}`:`待定`,i=[`**${t}**`,n,`停留 ${e.duration} 分钟`];e.point?.openCalendar===`unknown`&&i.push(`⚠️ 开放时间待核`),e.point?.ticket===`unknown`&&i.push(`⚠️ 门票待核`),e.point?.note&&i.push(`备注：${e.point.note}`),e.item.notes&&i.push(`我的备注：${e.item.notes}`),r.push(`- `+i.map(A).join(` · `))}),e.note&&r.push(`> 💡 ${e.note}`),r.push(``)}),r.join(`
`)}function ge(e,t,{options:n={},tasks:r=[],emergency:i=``}={}){let a=[`# ${e?.title||`行程`} · 离线核验清单`,``];if(a.push(`导出时间：${new Date().toISOString().slice(0,16).replace(`T`,` `)}（离线可用）`,``),N(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n,result:r})=>{a.push(`## 第 ${t+1} 天${e.date?`（${e.date}）`:``}`),n.length||a.push(`（空）`),n.forEach(e=>{if(!e.item)return;let t=e.item.plannedStatus===`done`?`[x]`:e.item.plannedStatus===`skipped`?`[-]`:`[ ]`,n=Number.isFinite(e.arrive)?`${O(e.arrive)}–${O(e.end)}`:`—`,r=[];e.calendar===`unknown`&&r.push(`开放时间待核`),e.transitSourceKind===`model-estimate`&&r.push(`交通为估算`),a.push(`- ${t} ${n} ${A(M(e.point,e.item))}${r.length?`（${r.join(`，`)}）`:``}`)}),r?.stats&&a.push(`> 预计停留 ${(r.stats.dwellMinutes/60).toFixed(1)}h · 通行 ${r.stats.transitMinutes}m${r.stats.unknownHours?` · ${r.stats.unknownHours} 处开放时间待核`:``}`),e.note&&a.push(`> 💡 ${e.note}`),a.push(``)}),r.length){a.push(`## 出发前核验任务（按影响排序）`,``);let e={high:`🔴 高`,medium:`🟡 中`,low:`⚪ 低`};r.forEach(t=>a.push(`- [ ] ${e[t.impact]||t.impact} ${A(t.question)}`)),a.push(``)}let o=[e?.notes,i].filter(e=>typeof e==`string`&&e.trim());return o.length&&(a.push(`## 紧急与备注`,``),o.forEach(e=>a.push(e.trim(),``))),a.join(`
`)}var P=1500,_e=[`tdt`,`osm-de`],ve={tdt:`天地图（国内推荐）`,"osm-de":`OSM DE 世界底图（境外推荐）`},F=6371.0088,I=e=>e*Math.PI/180;function L(e,t){let n=I(t.lat-e.lat),r=I(t.lon-e.lon),i=Math.sin(n/2)**2+Math.cos(I(e.lat))*Math.cos(I(t.lat))*Math.sin(r/2)**2;return 2*F*Math.asin(Math.min(1,Math.sqrt(i)))}function ye(e){return e&&(e.granted||e.persisted)?{budget:P,maxZoom:14,warning:``}:{budget:300,maxZoom:12,warning:`未获浏览器持久化存储授权，已自动降级为小包（最多 300 块、最高 12 级）；清理浏览数据或空间不足时可能被回收`}}function R(e,t,n){let r=2**Math.max(0,Math.min(20,Math.floor(Number(n)||0))),i=Math.max(-180,Math.min(180,Number(e))),a=Math.max(-85.05112878,Math.min(85.05112878,Number(t))),o=(i+180)/360*r,s=Math.sin(I(a)),c=(.5-Math.log((1+s)/(1-s))/(4*Math.PI))*r;return{x:Math.floor(o),y:Math.floor(c),fx:o,fy:c}}function z(e,t,n,r){return e===`tdt`?`/tdt/DataServer?T=vec_w&x=${n}&y=${r}&l=${t}`:`https://tile.openstreetmap.de/${t}/${n}/${r}.png`}function B(e){if(!e||typeof e!=`object`)return null;let t=Number(e.lat),n=Number(e.lon===void 0?e.lng:e.lon);return!Number.isFinite(t)||!Number.isFinite(n)||Math.abs(t)>90||Math.abs(n)>180?null:{lat:t,lon:n,group:e.group===void 0?``:String(e.group)}}function be(e=[],{minZoom:t=6,maxZoom:n=14,budget:r=P,source:i=`osm-de`}={}){let a=_e.includes(i)?i:`osm-de`,o=Math.max(0,Math.min(16,Math.floor(Number(t)||0))),s=Math.max(o,Math.min(16,Math.floor(Number(n)||o))),c=Math.max(0,Math.min(P,Math.floor(Number(r)||0))),l=(Array.isArray(e)?e:[]).map(B).filter(Boolean),u=[],d=c,f=!1,p=0,m=0;for(let e=o;e<=s;e++){let t=new Set;for(let n of l){let{x:r,y:i}=R(n.lon,n.lat,e);for(let e=-1;e<=1;e++)for(let n=-1;n<=1;n++)t.add(`${r+e},${i+n}`)}let n=[],r=new Set(t),i=(e,t)=>{let i=`${e},${t}`;r.has(i)||(r.add(i),n.push([e,t]))},o=l.map(t=>R(t.lon,t.lat,e));for(let e=1;e<l.length;e++){let t=l[e-1],n=l[e],r=t.group&&n.group&&t.group===n.group;if(!r&&(!t.group||!n.group)&&L(t,n)>150||!r&&t.group!==n.group)continue;let a=o[e-1],s=o[e],c=Math.hypot(s.fx-a.fx,s.fy-a.fy),u=Math.min(300,Math.max(1,Math.ceil(c/.5)));for(let e=1;e<=u;e++){let t=e/u;i(Math.floor(a.fx+(s.fx-a.fx)*t),Math.floor(a.fy+(s.fy-a.fy)*t))}}let s=[],c=new Set(r);for(let[e,t]of n)for(let n=-1;n<=1;n++)for(let r=-1;r<=1;r++){let i=`${e+n},${t+r}`;c.has(i)||(c.add(i),s.push([e+n,t+r]))}let h=[...t].map(e=>e.split(`,`).map(Number)).concat(n,s);m+=h.length;let g=0;for(let[t,n]of h){if(d<=0)break;u.push(z(a,e,t,n)),--d,g+=1}g>0&&(p=e),g<h.length&&(f=!0)}return{urls:u,tiles:u.length,budget:c,source:a,truncated:f,maxZoomIncluded:p,totalCandidateCount:m,minZoomUsed:p>0?o:0}}var V=`today-trip-create-sheet`,H=`today-trip-manage-sheet`,U=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),W=e=>{let t=parseInt(String(e&&e.day!=null?e.day:``).replace(/\D/g,``),10);return Number.isFinite(t)?t:0};function xe({store:e,points:t=[],routes:n=[],getCurrent:r=()=>null,onPickTrip:a,onRefreshCurrent:o,onToast:s,doc:f=document}={}){let p=i(f),m=e=>{s&&s(e)},h=(t||[]).filter(e=>e&&e.id&&!e.pending&&Number.isFinite(e.lat)),g=new Map(h.map(e=>[e.id,e])),_=(()=>{let e=new Set;for(let t of n||[])t&&t.city&&e.add(t.city);let t=[...e];for(let t of h)t.city&&e.add(t.city);return[...t,...[...e].filter(e=>!t.includes(e)).sort()]})(),v=e=>(n||[]).filter(t=>t&&t.city===e&&Array.isArray(t.steps)&&t.steps.length).slice().sort((e,t)=>W(e)-W(t));function y({title:e,city:t,nDays:n,startDate:r,mode:i}){let a=!!r,o=[];for(let e=0;e<n;e+=1)o.push(d({index:e+1,date:a?l(r,e):``,city:t,note:``}));let s=c({title:e||`我的旅行`,status:`planned`,startDate:a?r:``,endDate:a?l(r,n-1):``,dateMode:a?`fixed`:`relative`,days:o,cities:t?[t]:[]});if(i===`auto`&&t){let e=v(t);if(e.length)for(let t=0;t<n;t+=1){let n=e[t%e.length],r=n.name?`参考动线：${n.name}${t>=e.length?`（循环参考）`:``}`:``;s={...s,days:s.days.map((e,n)=>n===t?{...e,note:r}:e)};for(let e of n.steps){let n=e&&e.pointId?g.get(e.pointId):null;n&&(s=D(s,n,{dayIndex:t}))}}else{let e=h.filter(e=>e.city===t);for(let t=0;t<n;t+=1){for(let n of e.slice(t*4,t*4+4))s=D(s,n,{dayIndex:t});s={...s,days:s.days.map((e,n)=>n===t&&e.items.length?{...e,note:`按同城点位自动分配`}:e)}}}}return s}function b(e,t){let n=f.createElement(`div`);return n.className=`tdm-sheet ov-panel-root`,n.setAttribute(`role`,`dialog`),n.setAttribute(`aria-modal`,`true`),n.setAttribute(`aria-label`,t),n.innerHTML=`
      <div class="tdm-head">
        <strong class="tdm-title">${U(t)}</strong>
        <button type="button" class="tdm-close" data-tdm-close aria-label="关闭">×</button>
      </div>
      <div class="tdm-body"></div>`,n.querySelector(`[data-tdm-close]`).onclick=()=>p.close(e,`close`),n}function x({city:t=``,title:n=``}={}){p.isOpen(V)&&p.close(V,`replace`),p.isOpen(H)&&p.close(H,`open-create`);let r=b(V,`新建行程`),i=t||_[0]||``;r.querySelector(`.tdm-body`).innerHTML=`
      <label class="tdm-label">行程名称
        <input id="tdm-title" class="tdm-input" type="text" maxlength="60" value="${U(n||(i?`${i}之旅`:`我的旅行`))}">
      </label>
      <div class="tdm-grid-2">
        <label class="tdm-label">主城市
          <select id="tdm-city" class="tdm-input">${_.map(e=>`<option value="${U(e)}"${e===i?` selected`:``}>${U(e)}</option>`).join(``)}</select>
        </label>
        <label class="tdm-label">天数（1–14）
          <input id="tdm-days" class="tdm-input" type="number" min="1" max="14" value="3">
        </label>
      </div>
      <label class="tdm-label">开始日期（可不填）
        <input id="tdm-date" class="tdm-input" type="date">
      </label>
      <div class="tdm-hint">不填日期则生成「第 1 天、第 2 天…」相对天数行程，适合还没订票的草案。</div>
      <label class="tdm-label">排程方式
        <select id="tdm-mode" class="tdm-input">
          <option value="auto">按城市推荐动线自动排入每天（推荐）</option>
          <option value="blank">先建空白行程，稍后在这里手动加点位</option>
        </select>
      </label>
      <div id="tdm-city-tip" class="tdm-hint"></div>
      <div class="tdm-actions">
        <button type="button" class="td-btn primary" data-tdm-submit>生成并开始执行</button>
      </div>`;let o=r.querySelector(`#tdm-city`),s=r.querySelector(`#tdm-city-tip`),c=()=>{let e=o.value,t=v(e);s.textContent=t.length?`该城市有 ${t.length} 条推荐动线可参考排入。`:`该城市暂无策展动线，选自动排程时会按同城点位每天 4 个分配。`,r.querySelector(`#tdm-title`)&&!r.querySelector(`#tdm-title`).dataset.touched&&(r.querySelector(`#tdm-title`).value=e?`${e}之旅`:`我的旅行`)};r.querySelector(`#tdm-title`).oninput=e=>{e.target.dataset.touched=`1`},o.onchange=c,c();let l=r.querySelector(`[data-tdm-submit]`);return l.onclick=async()=>{let t=r.querySelector(`#tdm-title`).value.trim()||`我的旅行`,n=o.value,i=Math.max(1,Math.min(14,Number(r.querySelector(`#tdm-days`).value)||1)),s=r.querySelector(`#tdm-date`).value||``,c=r.querySelector(`#tdm-mode`).value;l.disabled=!0;try{let r=y({title:t,city:n,nDays:i,startDate:s,mode:c}),o=u(r);if(!o.ok){m(`行程校验未通过：`+(o.errors&&o.errors[0]&&(o.errors[0].message||o.errors[0].path)||`请检查日期与天数`)),l.disabled=!1;return}let d=await e.saveTrip(r);if(!d||d.ok===!1){m(`保存失败：`+(d&&d.errors&&d.errors[0]&&(d.errors[0].message||d.errors[0].code)||`存储不可用`)),l.disabled=!1;return}p.close(V,`created`),m(`已生成行程，开始执行`),a&&await a(r.id)}catch(e){m(`新建失败：`+(e&&e.message||`未知错误`)),l.disabled=!1}},p.open({id:V,modal:!0,el:r}),r}async function S(){if(p.isOpen(V)&&p.close(V,`open-manage`),p.isOpen(H))return p.close(H,`toggle`);let e=b(H,`行程管理`);return p.open({id:H,modal:!0,el:e}),await C(e),e}async function C(t){if(!t||!t.isConnected)return;let n=t.querySelector(`.tdm-body`);if(!n)return;let i=await e.listTrips().catch(()=>[]),s=r(),c=(s?await e.getTrip(s.id).catch(()=>s):null)||s,l=`tdm-pt-dl-shared`;n.innerHTML=`
      <div class="tdm-actions tdm-top-actions">
        <button type="button" class="td-btn primary" data-tdm-new>新建行程</button>
        <a class="td-btn tdm-link-btn" href="./plan.html">时间轴高级编辑 ›</a>
      </div>
      ${c?`
      <div class="tdm-card">
        <div class="tdm-card-title">给当前行程「${U(c.title)}」加点位</div>
        <div class="tdm-grid-add">
          <select id="tdm-add-day" class="tdm-input" aria-label="选择第几天">
            ${c.days.map((e,n)=>`<option value="${n}"${n===(Number(t.dataset.lastAddDay)||0)?` selected`:``}>第 ${n+1} 天${e.date?` ${U(e.date)}`:``}</option>`).join(``)}
          </select>
          <input id="tdm-pt-input" class="tdm-input" list="${l}" placeholder="输入点位名称，如 红场" autocomplete="off">
          <datalist id="${l}">${h.map(e=>`<option value="${U(e.name)}">${U(e.city)}</option>`).join(``)}</datalist>
          <button type="button" class="td-btn primary" data-tdm-add-place>加入</button>
        </div>
        <div class="tdm-hint">同一天同一个点位不会重复加入；加完立即在今日执行里生效。</div>
      </div>`:``}
      <div class="tdm-card">
        <div class="tdm-card-title">全部行程（${i.length}）</div>
        ${i.length?i.map(e=>`
          <div class="tdm-trip-row">
            <div class="tdm-trip-info">
              <strong>${U(e.title)}</strong>
              <span class="tdm-hint">${e.days.length} 天 · ${e.dateMode===`fixed`&&e.startDate?`${U(e.startDate)} 至 ${U(e.endDate)}`:`无固定日期`}${c&&c.id===e.id?` · 当前执行中`:``}</span>
            </div>
            <div class="tdm-row-btns">
              <button type="button" class="td-btn primary" data-tdm-exec="${U(e.id)}">执行</button>
              <button type="button" class="td-btn" data-tdm-dup="${U(e.id)}">复制</button>
              <button type="button" class="td-btn" data-tdm-del="${U(e.id)}">删除</button>
            </div>
            <div class="tdm-rename-row">
              <input class="tdm-input" type="text" maxlength="60" value="${U(e.title)}" data-tdm-rename-val="${U(e.id)}" aria-label="行程新名称">
              <button type="button" class="td-btn" data-tdm-rename="${U(e.id)}">改名</button>
            </div>
          </div>`).join(``):`<div class="tdm-hint">还没有行程，点上方「新建行程」一键生成。</div>`}
      </div>`;let u=n.querySelector(`#tdm-add-day`);u&&(u.onchange=()=>{t.dataset.lastAddDay=u.value}),n.querySelector(`[data-tdm-new]`).onclick=()=>x({});let d=n.querySelector(`[data-tdm-add-place]`);d&&(d.onclick=async()=>{let r=n.querySelector(`#tdm-pt-input`).value.trim(),i=h.find(e=>e.name===r)||h.find(e=>e.id===r);if(!i){m(`请从下拉列表中选择有效点位名称`);return}let a=Number(n.querySelector(`#tdm-add-day`).value)||0;d.disabled=!0;try{let n=await e.getTrip(c.id);if(!n){m(`当前行程已被删除`),await C(t);return}let r=D(n,i,{dayIndex:a});if(r===n||r.days[a].items.length===n.days[a].items.length){m(`这一天已经有该点位了`),d.disabled=!1;return}let s=await e.saveTrip(r);if(!s||s.ok===!1){m(`加入失败：行程已在别处更新，请重试`),d.disabled=!1,await C(t);return}o&&await o(),m(`已把「${i.name}」加入第 ${a+1} 天`),await C(t)}catch(e){m(`加入失败：`+(e&&e.message||``)),d.disabled=!1}}),n.querySelectorAll(`[data-tdm-exec]`).forEach(e=>{e.onclick=async()=>{let t=e.getAttribute(`data-tdm-exec`);p.close(H,`pick`),a&&await a(t)}}),n.querySelectorAll(`[data-tdm-dup]`).forEach(n=>{n.onclick=async()=>{n.disabled=!0;let r=await e.getTrip(n.getAttribute(`data-tdm-dup`));if(!r){m(`行程不存在`),await C(t);return}let i=E(r);delete i.serverRevision;let a=await e.saveTrip(i);!a||a.ok===!1?m(`复制失败`):m(`已复制为新行程`),await C(t)}}),n.querySelectorAll(`[data-tdm-rename]`).forEach(r=>{r.onclick=async()=>{let i=r.getAttribute(`data-tdm-rename`),a=n.querySelector(`[data-tdm-rename-val="${i}"]`),s=a?a.value.trim():``;if(!s){m(`名称不能为空`);return}r.disabled=!0;let c=await e.getTrip(i);if(!c){m(`行程不存在`),await C(t);return}let l=await e.saveTrip(ue(c,{title:s}));!l||l.ok===!1?m(`改名失败：请重试`):m(`已改名`),o&&await o(),await C(t)}}),n.querySelectorAll(`[data-tdm-del]`).forEach(n=>{n.onclick=async()=>{let s=n.getAttribute(`data-tdm-del`),c=i.find(e=>e.id===s);if(!globalThis.confirm(`删除行程「${c?c.title:``}」？已产生的打卡记录会保留。`))return;n.disabled=!0,await e.deleteTrip(s);let l=r();l&&l.id===s&&a?await a(null):o&&await o(),m(`已删除行程`),await C(t)}})}function w(){p.isOpen(V)&&p.close(V,`dispose`),p.isOpen(H)&&p.close(H,`dispose`)}return{openCreate:x,openManage:S,closeAll:w,dispose:w}}function G(i=null,a={}){let c=!1,l=[],u=new Set,d=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),l.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},_=(e,t)=>{let n=setInterval(e,t);return u.add(n),n},v=(e,t,...n)=>{if(!e||typeof e[t]!=`function`)return null;let r=e[t](...n);return typeof r==`function`&&l.push(r),r},C=i||document.getElementById(`today-app`),T=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),E=e=>String(e).padStart(2,`0`),D=()=>{let e=new Date;return`${e.getFullYear()}-${E(e.getMonth()+1)}-${E(e.getDate())}`},ue=()=>{let e=new Date;return e.getHours()*60+e.getMinutes()},O=()=>{let e=new Date;return`${E(e.getHours())}:${E(e.getMinutes())}`},k=e=>{let t=new Date(e);return`${E(t.getMonth()+1)}-${E(t.getDate())} ${E(t.getHours())}:${E(t.getMinutes())}`},A=e=>{let t=e<0?`−`:``,n=Math.abs(e);return n>=60?`${t}${Math.floor(n/60)}h${n%60?E(n%60):``}`:`${t}${n}m`},de={empty:`今天没有排程条目`,feasible:`✅ 结构可行，证据充分`,conditional:`⚠️ 条件式可排（仍有待核事实或估算段）`,unmodeled:`⚠️ 含长途未建模段（需自行安排航班/长距离交通）`,infeasible:`⛔ 存在硬冲突，建议回编辑器调整`},j={generate:`🛠`,edit:`✏️`,reorder:`🔀`,move:`📦`,resize:`⏱`,trim:`✂️`,repair:`🧰`,replace:`🔁`,complete:`✅`,skip:`⏭`,arrive:`📍`,undo:`↶`,import:`📥`,note:`📝`},M=null,N=[],P=null,F=``,I=new Map,L=null,R=null,z=[],B=null,V=0,H=[],U=[],W=[],G=null;function K(e){let t=document.querySelector(`.td-toast`);t||(t=document.createElement(`div`),t.className=`td-toast`,document.body.appendChild(t)),t.textContent=e,t.classList.add(`show`),clearTimeout(K._t),K._t=setTimeout(()=>t.classList.remove(`show`),2200)}function Se(e){if(!e)return``;for(let t of e.items){if(t.type===`note`||t.type===`task`||t.plannedStatus===`skipped`)continue;let e=t.refId?I.get(t.refId):null;if(e&&typeof e.region==`string`&&e.region)return e.region}return``}function Ce(e){let t=Se(B.days[e]);if(!t)return``;for(let n=e-1;n>=0;--n){let e=Se(B.days[n]);if(e)return e===t?``:e}return``}let we=new Map,Te=new Map;async function Ee(){if(!M){Te=new Map;return}let e=await M.listLegs().catch(()=>[]);Te=te(e,{userId:(t()||{}).id||`guest`,allowUntaggedUser:!0})}function De(e){return{start:e.startTime,end:e.endTime,transportMode:e.transportMode||`transit`,matrix:R,prior:Te,entryRegion:Ce(V),regionNames:Oe()}}function Oe(){let e={};if(L&&L.byId)for(let[t,n]of L.byId)e[t]=n.name||t;return e}function q(){let e=B.days[V];return{day:e,state:w({trip:B,day:e,visits:H,places:I,options:De(e),nowMinutes:ue()})}}function J(e){return e.item&&e.item.refId?I.get(e.item.refId):null}function Y(e){return!e||!Number.isFinite(e.lat)?``:`https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lon}#map=18/${e.lat}/${e.lon}`}let X=e=>J(e)?.name||e.item?.placeNameSnapshot||e.name||`未命名`;function ke(e){let t=[];e.calendar===`unknown`&&e.placeId&&t.push(`<span class="td-flag unknown">开放时间待核</span>`),e.unmodeled&&t.push(`<span class="td-flag estimate">✈️ 长途未建模（需自行安排航班/长距离交通）</span>`),e.transitSourceKind===`model-estimate`&&e.transitMinutes>0&&t.push(`<span class="td-flag estimate">交通为估算</span>`),e.transitSourceKind===`third-party-route`&&t.push(`<span class="td-flag">第三方路线</span>`),e.legAdjustment&&t.push(`<span class="td-flag">${T(oe({active:!0,effective:e.legAdjustment.ratio,n:e.legAdjustment.sampleCount}))}</span>`);let n=e.placeId?I.get(e.placeId):null;return n&&!s(n,L)&&t.push(`<span class="td-flag">⛔ 该点位所在板块已隐藏</span>`),t.join(``)}function Z(){if(!B){ze();return}let{day:e,state:t}=q(),{rows:n,current:r,next:i,bufferMinutes:a,progress:o,result:s}=t,c=s.structural,l=c===`infeasible`?`is-bad`:c===`conditional`||c===`unmodeled`?`is-warn`:``,u=r||i||(o.pending>0?n.find(e=>e.status===`pending`):null),d=Number.isFinite(a)?`<span class="td-buffer ${a<10?`tight`:`ok`}">${a<0?`已吃紧 ${A(a)}`:`还可缓冲 ${A(a)}`}</span>`:``;C.innerHTML=`
      ${F?`<div class="td-card td-emergency">⚠️ ${T(F)}</div>`:``}
      <div class="td-toolbar">
        <select id="td-trip">${z.map(e=>`<option value="${T(e.id)}" ${e.id===B.id?`selected`:``}>${T(e.title)}</option>`).join(``)}</select>
        <select id="td-day">${B.days.map((e,t)=>`<option value="${t}" ${t===V?`selected`:``}>第 ${t+1} 天${e.date?` ${e.date}`:``}</option>`).join(``)}</select>
        <button type="button" class="td-btn" id="td-new-trip">新建</button>
        <button type="button" class="td-btn" id="td-manage-trip">管理</button>
      </div>

      <div class="td-card">
        <div class="td-progress">
          <span>✅ 完成 ${o.done}</span>
          <span>⏭ 跳过 ${o.skipped}</span>
          <span>⏳ 待办 ${o.pending}</span>
          ${d}
        </div>
        <div class="td-verdict ${l}">${T(de[c]||c)}</div>
        ${s.stats&&s.stats.unknownHours?`<div class="td-muted">${s.stats.unknownHours} 处开放时间待核</div>`:``}
      </div>

      ${u?`
      <div class="td-card td-now">
        <div class="td-label">${r?`正在进行`:i?`下一项`:`计划时间已过 · 可补完成`}</div>
        <div class="td-name">${T(X(u))}</div>
        <div class="td-time">${Number.isFinite(u.arrive)?`${S(u.arrive)}–${S(u.end)}`:`时间待定`} · 停留 ${u.duration??`—`} 分钟${u.transitMinutes?` · 路上约 ${u.transitMinutes} 分钟`:``}</div>
        <div>${ke(u)}</div>
        <div class="td-actions">
          <button class="td-btn primary" data-act="done" data-id="${T(u.itemId)}">✅ 完成</button>
          ${r?``:`<button class="td-btn" data-act="arrive" data-id="${T(u.itemId)}">📍 到达打卡</button>`}
          <button class="td-btn warn" data-act="skip" data-id="${T(u.itemId)}">⏭ 跳过</button>
          ${Y(J(u))?`<a class="td-btn" href="${Y(J(u))}" target="_blank" rel="noopener">🧭 导航</a>`:``}
        </div>
      </div>`:`
      <div class="td-card"><h2>今天全部完成</h2><div class="td-muted">没有待办项了，好好休息。</div></div>`}

      <div class="td-card">
        <h2>📋 今天的时间表</h2>
        ${n.length?n.map(e=>Ae(e,r)).join(``):`<div class="td-muted">（空）</div>`}
      </div>

      ${e.note?`<div class="td-card td-emergency">💡 ${T(e.note)}</div>`:``}
      ${B.notes?`<div class="td-card td-emergency">🚨 ${T(B.notes)}</div>`:``}

      ${je()}
      ${Me()}
      ${Ne()}
      ${Pe()}
    `,qe()}function Ae(e,t){let n=e.status===`done`?`is-done`:e.status===`skipped`?`is-skipped`:``,r=t&&t.itemId===e.itemId?`is-current`:``,i=e.unscheduled?`is-unscheduled`:``,a=Number.isFinite(e.arrive)?`${S(e.arrive)}<br>${S(e.end)}`:`待定`,o=e.status===`done`?`✅`:e.status===`skipped`?`⏭`:e.item?.type===`meal`?`🍽`:e.item?.type===`break`?`☕`:`📍`,s=J(e),c=e.status===`pending`&&e.item&&(e.item.type===`visit`||e.item.type===`reservation`||e.item.type===`meal`||e.item.type===`break`);return`
      <div class="td-row ${n} ${r} ${i}">
        <div class="td-time">${a}</div>
        <div class="td-body">
          <div class="td-name">${o} ${T(X(e))}</div>
          <div class="td-sub">${e.transitMinutes?`路上约 ${e.transitMinutes} 分钟 · `:``}停留 ${e.duration??`—`} 分钟 ${ke(e)}</div>
        </div>
        <div class="td-row-actions">
          ${c?`<button class="td-btn" data-act="done" data-id="${T(e.itemId)}">✅</button>
          <button class="td-btn" data-act="skip" data-id="${T(e.itemId)}">⏭</button>`:``}
          ${Y(s)?`<a class="td-btn" href="${Y(s)}" target="_blank" rel="noopener">🧭</a>`:``}
        </div>
      </div>`}function je(){let e=ie(B,I,{today:D(),facts:we});if(!e.length)return``;let t={high:`🔴`,medium:`🟡`,low:`⚪`};return`
      <div class="td-card">
        <h2>🧾 出发前核验（${e.length}）</h2>
        ${e.slice(0,12).map(e=>`<div class="td-task"><span class="td-impact">${t[e.impact]||``}</span>${T(e.question)}</div>`).join(``)}
        ${e.length>12?`<div class="td-muted">…共 ${e.length} 条，完整清单见离线包</div>`:``}
      </div>`}function Me(){return U.length?`
      <div class="td-card">
        <h2>🕘 变更日志（最近 ${Math.min(U.length,20)} 条）</h2>
        ${U.slice(0,20).map(e=>`
          <div class="td-event"><span class="td-event-time">${k(e.at)}</span>${j[e.kind]||`•`} ${T(e.summary||e.kind)}</div>`).join(``)}
      </div>`:``}function Ne(){let e=ce(B,{visits:H,legs:W}),t=e.visits.filter(e=>e.status===`visited`),n=e.legs.filter(e=>Number.isFinite(e.errorMinutes));if(!t.length&&!n.length)return``;let r=e=>{let t=Number.isFinite(e.plannedDuration)?e.plannedDuration:null;return`<div class="td-event"><span class="td-event-time">${T(e.actualStart||`—`)}–${T(e.actualEnd||`—`)}</span>✅ ${T(e.name)}${t===null?``:` · 计划停留 ${t} 分钟`}</div>`},i=e=>{for(let t of B.days){let n=(t.items||[]).find(t=>t.id===e);if(n)return n.placeNameSnapshot||n.type||`条目`}return``};return`
      <div class="td-card">
        <h2>📊 实际 vs 计划</h2>
        ${t.length?t.map(r).join(``):`<div class="td-muted">（还没有完成记录）</div>`}
        ${n.length?`<div class="td-muted" style="margin-top:6px">通行偏差</div>${n.map(e=>{let t=e.errorMinutes,n=t>5?`is-bad`:``,r=i(e.toItemId);return`<div class="td-event ${n}"><span class="td-event-time">${t>0?`+`:``}${t} 分钟</span>🧭 ${r?`去「${T(r)}」`:`路上`}实际 ${e.actualMinutes} 分钟（计划 ${e.plannedMinutes??`—`}）${e.mode?` · ${T(e.mode)}`:``}</div>`}).join(``)}`:``}
        <div class="td-muted" style="margin-top:6px">只报告、不改写原始记录；这些偏差将来会用于校准通行估算。</div>
      </div>`}function Pe(){return`
      <div class="td-card" id="td-offline-pack">
        <h2>📦 离线包</h2>
        <div class="td-muted" style="margin-bottom:8px">全部在本机生成，飞行模式可用；数据不出这台设备。</div>
        <div class="td-actions">
          <button class="td-btn" data-dl="json">行程 JSON</button>
          <button class="td-btn" data-dl="gpx">GPX 轨迹</button>
          <button class="td-btn" data-dl="kml">KML</button>
          <button class="td-btn" data-dl="geojson">GeoJSON</button>
          <button class="td-btn" data-dl="checklist">核验清单 MD</button>
          <button class="td-btn" data-dl="digest">点位摘要 MD</button>
          ${r()?`<button class="td-btn" id="td-native-remind">开启今日本地提醒</button>`:``}
        </div>
        ${r()?`<div id="td-remind-status" class="td-muted" style="margin-top:6px">App 内排程提醒直接存在本机系统通知，无需联网推送服务。</div>`:``}
        <div class="td-muted" style="margin-top:10px">行程离线地图瓦片（跨版本保留，不用 OSM 官方源批量下载）：</div>
        <div class="td-actions" style="margin-top:6px">
          <select id="td-tile-src" class="td-btn" aria-label="离线瓦片来源">${_e.map(e=>`<option value="${e}"${e===Fe()?` selected`:``}>${T(ve[e])}</option>`).join(``)}</select>
          <button class="td-btn" id="td-pack-tiles">打包行程离线地图</button>
        </div>
        <div id="td-tile-status" class="td-muted" style="margin-top:6px">点位周边与当日行程走廊一并打包；断网后在地图页切到对应底图即可离线查看。</div>
      </div>`}function Fe(){let e=Ie();return e.length?e.filter(e=>e.lon>=73&&e.lon<=135&&e.lat>=18&&e.lat<=54).length*2>=e.length?`tdt`:`osm-de`:`tdt`}function Ie(){if(!B||!Array.isArray(B.days))return[];let e=[];for(let t of B.days){let n=t.id||t.date||String(t.index||``);for(let r of t.items||[]){if(r.type!==`visit`||!r.refId||r.plannedStatus===`skipped`)continue;let t=I.get(r.refId);t&&Number.isFinite(t.lat)&&Number.isFinite(t.lon)&&e.push({lat:t.lat,lon:t.lon,group:n})}}return e}let Le=!1;async function Re(){if(Le)return;let e=document.getElementById(`td-tile-status`),t=document.getElementById(`td-pack-tiles`),n=document.getElementById(`td-tile-src`),r=t=>{e&&(e.textContent=t)};if(!B){r(`请先打开一份行程再打包。`);return}let i=Ie();if(!i.length){r(`当前行程没有带坐标的点位，无法打包离线地图。`);return}if(!(`serviceWorker`in navigator)){r(`当前浏览器不支持 Service Worker，无法后台预下载离线瓦片（iPhone 请把网站添加到主屏幕后再试）。`);return}Le=!0,t&&(t.disabled=!0);try{let e=n&&_e.includes(n.value)?n.value:Fe();r(`正在申请持久化存储并计算瓦片清单…`);let t=ye(await p()),a=be(i,{source:e,budget:t.budget,maxZoom:t.maxZoom,minZoom:6});if(!a.urls.length){r(`未计算出可打包的瓦片。`);return}let o=await navigator.serviceWorker.ready,s=navigator.serviceWorker.controller||o.active;if(!s){r(`Service Worker 尚未接管本页，请刷新一次页面后再点打包。`);return}let c=`tp-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;await new Promise(e=>{let n=i=>{let o=i.data;if(!o||o.type!==`trip-tile-progress`||o.requestId!==c)return;let s=o.failed?`，失败 ${o.failed} 块（重打包会自动补缺口）`:``;if(r(`${o.finished?`离线瓦片打包完成`:`正在打包离线瓦片`}：已处理 ${o.done}/${o.total} 块（复用已缓存 ${o.cached} 块）${s}。`),o.finished){navigator.serviceWorker.removeEventListener(`message`,n);let i=`${a.truncated?` 候选共 ${a.totalCandidateCount} 块，已达预算上限（覆盖至 ${a.maxZoomIncluded} 级），已截断。`:``}${t.warning?` ${t.warning}`:``}`;r(`离线瓦片打包完成：${a.urls.length} 块瓦片已就绪（最高 ${a.maxZoomIncluded} 级）。${o.failed?`其中 ${o.failed} 块下载失败，联网后重打包可自动补齐。`:`全部成功或命中已有缓存。`}${i}`),K(`行程离线地图已打包`),e()}};d(navigator.serviceWorker,`message`,n),s.postMessage({type:`trip-tile-precache`,requestId:c,urls:a.urls})})}catch(e){r(`打包中断：`+(e&&e.message||`网络或服务不可用`)+`（已下载部分保留，可重试续传）`)}finally{Le=!1,t&&(t.disabled=!1)}}function ze(){C.innerHTML=`
      ${F?`<div class="td-card td-emergency">⚠️ ${T(F)}</div>`:``}
      <div class="td-card">
        <h2>选择要执行的行程</h2>
        ${z.length?`
          <div class="td-toolbar"><select id="td-trip">${z.map(e=>`<option value="${T(e.id)}">${T(e.title)}（${e.days.length} 天）</option>`).join(``)}</select>
          <button class="td-btn primary" id="td-open">打开</button></div>
          <div class="td-actions td-picker-actions">
            <button type="button" class="td-btn" data-td-new-trip>新建行程</button>
            <button type="button" class="td-btn" data-td-manage-trip>管理行程</button>
            <a class="td-btn" href="./plan.html">时间轴高级编辑</a>
          </div>`:`<div class="td-muted">还没有行程。可以直接在本页一键生成第一份行程，不用跳走。</div>
          <div class="td-actions td-picker-actions">
            <button type="button" class="td-btn primary" data-td-new-trip>新建行程（可选动线自动排天）</button>
            <a class="td-btn" href="./plan.html">去时间轴高级编辑</a>
          </div>`}
      </div>`;let e=document.getElementById(`td-open`);e&&(e.onclick=()=>{let e=document.getElementById(`td-trip`),t=z.find(t=>t.id===e.value);t&&$(t.id)}),C.querySelectorAll(`[data-td-new-trip]`).forEach(e=>{e.onclick=()=>P&&P.openCreate()}),C.querySelectorAll(`[data-td-manage-trip]`).forEach(e=>{e.onclick=()=>P&&P.openManage()})}async function Q(){z=await M.listTrips()}async function $(e){let t=await M.getTrip(e);if(!t){K(`行程不存在`),await Q(),B=null,Z();return}B=t;let n=x(t,D());V=n?n.dayIndex:0,await Be(),Z()}async function Be(){if(!B){H=[],U=[],W=[];return}[H,U,W]=await Promise.all([M.listVisits({tripId:B.id}),M.listEvents({tripId:B.id}),M.listLegs({tripId:B.id})]),await Ee()}async function Ve(){if(!B)return;let e=await M.getTrip(B.id);e&&(B=e),await Be(),Z()}async function He(e,t){if(!e.ok)return K(e.error||`操作失败`),!1;let n;try{n=await M.applyExecution({trip:e.trip,visit:e.visit||null,event:e.event||null,leg:e.leg||null})}catch(e){return K(`保存失败：`+(e&&e.message||`浏览器存储不可用`)),!1}return n.ok?(n.trip&&(B=n.trip),await Be(),Z(),t&&K(t),!0):(n.code===`revision-conflict`?(K(`行程已在别处更新，已刷新`),await Ve()):K(`保存失败：`+(n.errors&&n.errors[0]&&n.errors[0].message||`未知错误`)),!1)}async function Ue(e){let t=q().state.rows.find(t=>t.itemId===e);await He(ae(B,e,{at:Date.now(),actualEnd:O(),existingVisits:H}),`已完成「${t?X(t):``}」`)}async function We(e){let t=prompt(`跳过原因（可留空）：`,``);if(t===null)return;let n=q().state.rows.find(t=>t.itemId===e);await He(re(B,e,{reason:t,at:Date.now(),existingVisits:H}),`已跳过「${n?X(n):``}」`)}async function Ge(e){let{day:n,state:r}=q(),i=r.rows.find(t=>t.itemId===e);if(!i)return;let a=Number.isFinite(i.transitMinutes)?i.transitMinutes:null,o=prompt(`到达「${X(i)}」。这段路实际走了几分钟？`,a===null?`15`:String(a));if(o===null)return;let s=Number(o);if(!Number.isFinite(s)||s<0){K(`分钟数无效`);return}let c=r.rows||[],l=c.findIndex(e=>e.itemId===i.itemId),u=l>0?[...c.slice(0,l)].reverse().find(e=>e.placeId):null,d=se(B,n,i.item,{plannedMinutes:a,mode:i.mode,actualMinutes:s,at:Date.now(),fromPlaceId:u?u.placeId:``,toPlaceId:i.placeId||``,fromItemId:u?u.itemId:``,planBasis:i.transitSourceKind===`third-party-route`?`third-party-route`:`model-estimate`,userId:(t()||{}).id||`guest`});await He({ok:!0,trip:null,leg:d.leg,event:d.event},`已记录：路上 ${Math.round(s)} 分钟`),await Ee(),Z()}async function Ke(e){if(!B)return;let t=D(),n={options:De(B.days[V]||{})},r=ie(B,I,{today:t,facts:we});if(e===`json`){let e=await M.exportAll();y(`trip-backup-${t}.json`,JSON.stringify(e,null,2),`application/json`)}else e===`gpx`?y(`trip-${t}.gpx`,pe(B,I,n),`application/gpx+xml`):e===`kml`?y(`trip-${t}.kml`,me(B,I,n),`application/vnd.google-earth.kml+xml`):e===`geojson`?y(`trip-${t}.geojson`,JSON.stringify(fe(B,I,n),null,2),`application/geo+json`):e===`checklist`?y(`checklist-${t}.md`,ge(B,I,{...n,tasks:r}),`text/markdown;charset=utf-8`):e===`digest`&&y(`digest-${t}.md`,he(B,I,n),`text/markdown;charset=utf-8`);K(`已导出`)}function qe(){let e=document.getElementById(`td-trip`);e&&(e.onchange=()=>$(e.value));let t=document.getElementById(`td-day`);t&&(t.onchange=()=>{V=Number(t.value)||0,Z()});let n=document.getElementById(`td-new-trip`);n&&(n.onclick=()=>P&&P.openCreate());let r=document.getElementById(`td-manage-trip`);r&&(r.onclick=()=>P&&P.openManage()),C.querySelectorAll(`[data-act]`).forEach(e=>{e.onclick=()=>{let t=e.getAttribute(`data-id`),n=e.getAttribute(`data-act`);n===`done`?Ue(t):n===`skip`?We(t):n===`arrive`&&Ge(t)}}),C.querySelectorAll(`[data-dl]`).forEach(e=>{e.onclick=()=>Ke(e.getAttribute(`data-dl`))});let i=document.getElementById(`td-pack-tiles`);i&&(i.onclick=()=>{Re()});let a=document.getElementById(`td-native-remind`);a&&(a.onclick=()=>{Je()})}async function Je(){let t=document.getElementById(`td-remind-status`);if(!B){K(`请先打开一份行程`);return}let{day:r,state:i}=q(),a=(i.rows||[]).filter(e=>e.status!==`skipped`&&Number.isFinite(e.start)).map(e=>({itemId:e.itemId,title:X(e),timeHHMM:n(e.start),body:`${r.date||D()} ${n(e.start)} · ${B.title||`今日行程`}`})),o=await e(a,{dateISO:r&&r.date||D()});t&&(t.textContent=o.message),K(o.message)}async function Ye(){if(await Q(),!z.length){B=null,Z();return}let e=D();await $((z.find(e=>e.status===`active`)||z.find(t=>t.startDate&&t.endDate&&t.startDate<=e&&e<=t.endDate)||z[0]).id)}let Xe=(async()=>{let[e,t,n,r]=await Promise.all([g().getAll(),fetch(`./data/transit-matrix.json`).then(e=>e.ok?e.json():null).catch(()=>null),o(),g().getRoutes().catch(()=>[])]);N=Array.isArray(r)?r:r&&r.routes||[],L=n;let i=Array.isArray(e)?e:e.points||[];I=new Map(i.map(e=>[e.id,e])),R=le(t);try{M=await f(),await M.getMeta(`__probe`)}catch{M=await h({driver:m()}),F=`IndexedDB 不可用，本次会话的改动不会被保存`}F||b({store:M}).catch(()=>{}),P=xe({store:M,points:i,routes:N,getCurrent:()=>B,onPickTrip:async e=>{if(await Q(),!e){B=null,Z();return}await $(e)},onRefreshCurrent:async()=>{await Q(),await Ve()},onToast:K}),l.push(()=>{P&&=(P.dispose(),null)}),v(M,`subscribe`,e=>{e.origin!==M.clientId&&(e.area===`trips`||e.area===`visits`||e.area===`events`||e.area===`legs`||e.area===`execution`||e.area===`import`)&&Ve()}),ne().then(e=>{e&&(we=ee(e),Z())}).catch(()=>{}),await Ye(),(location.hash===`#offline-pack`||new URLSearchParams(location.search).get(`focus`)===`offline`)&&document.getElementById(`td-offline-pack`)?.scrollIntoView({block:`start`}),G=_(()=>{B&&Z()},3e4)})().catch(e=>{C.innerHTML=`<div class="td-card">⚠️ 加载失败：${T(e.message)}</div>`});return d(window,`beforeunload`,()=>{G&&clearInterval(G)}),{ready:Promise.resolve(Xe===void 0?void 0:Xe),dispose(){if(!c){c=!0;for(let e of u)try{clearInterval(e)}catch{}u.clear();for(let e of l.splice(0))try{e()}catch{}}}}}G(),v(),_(),a();