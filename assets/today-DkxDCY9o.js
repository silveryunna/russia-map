import{c as e,s as t,t as n}from"./app-chrome-CNuw1lvT.js";import{n as r,t as i}from"./regions-B1YHvA7W.js";import{A as a,N as o,O as s,S as c,T as l,i as u,k as d,n as f,r as p,z as m}from"./local-db-Cj95DDxP.js";import{d as h,l as g,o as ee,u as _}from"./auth-session-CJzJMdg2.js";import{t as v}from"./place-directory-3taUgUJX.js";import{h as y,u as b}from"./native-offline-service-Ct91okH6.js";import{t as x}from"./download-N_G8_O6T.js";import{t as te}from"./data-safety-0aHffZhL.js";import{E as ne,S,T as C,_ as w,a as re,c as ie,m as T,n as ae,o as oe,r as E,s as se,t as D,u as O,v as k,w as ce,x as le,y as A}from"./execution-AhjAAex-.js";import{T as ue,d as de,f as fe,n as pe,o as me,p as j,r as he,t as M,u as N}from"./sync-rules-BrXvsRnK.js";import{n as ge,t as P}from"./today-pick-DFcPyAy9.js";var F=e=>String(e??``).replace(/[<>&'"]/g,e=>({"<":`&lt;`,">":`&gt;`,"&":`&amp;`,"'":`&apos;`,'"':`&quot;`})[e]),I=e=>String(e??``).replace(/\|/g,`\\|`),L=(e,t)=>(e instanceof Map?e.get(t):(e||{})[t])||null,R=e=>e&&Number.isFinite(e.lat)&&Number.isFinite(e.lon),z=(e,t)=>e?.name||t?.placeNameSnapshot||t?.refId||`未命名`;function B(e,t,{options:n={}}={}){return(e?.days||[]).map((e,r)=>{let i=E(e),a=w({day:e,items:i,places:t||null,options:n}),o=new Map(a.timeline.map(e=>[e.itemId,e]));return{day:e,dayIndex:r,rows:i.map(e=>{let n=e.refId?L(t,e.refId):null,r=o.get(e.id);return r?{...r,item:e,point:n}:{itemId:e.id,placeId:n?.id||null,name:n?.name||e.placeNameSnapshot||e.id,arrive:null,start:null,end:null,duration:Number.isFinite(e.estimatedDuration)?e.estimatedDuration:n?.estimatedDuration??null,transitMinutes:0,mode:`none`,transitSource:`none`,transitSourceKind:`none`,calendar:`unknown`,unscheduled:!0,item:e,point:n}}),result:a}})}function _e(e,t,{options:n={}}={}){let r=[];return B(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let i=[];n.forEach(n=>{if(!R(n.point))return;let a=[n.point.lon,n.point.lat];i.push(a),r.push({type:`Feature`,geometry:{type:`Point`,coordinates:a},properties:{kind:`visit`,day:t+1,date:e.date||``,name:z(n.point,n.item),arrive:Number.isFinite(n.arrive)?k(n.arrive):``,duration:n.duration??null,status:n.item?.plannedStatus||`planned`}})}),i.length>=2&&r.push({type:`Feature`,geometry:{type:`LineString`,coordinates:i},properties:{kind:`day-route`,day:t+1,date:e.date||``}})}),{type:`FeatureCollection`,features:r}}function ve(e,t,{options:n={},now:r=()=>Date.now()}={}){let i=[],a=[];return B(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let r=[];n.forEach(n=>{if(!R(n.point))return;let a=F(z(n.point,n.item)),o=F(`第 ${t+1} 天${e.date?` ${e.date}`:``}${Number.isFinite(n.arrive)?` · 计划 ${k(n.arrive)} 到达`:``}`);i.push(`  <wpt lat="${n.point.lat}" lon="${n.point.lon}"><name>${a}</name><desc>${o}</desc></wpt>`),r.push(`    <trkpt lat="${n.point.lat}" lon="${n.point.lon}"><name>${a}</name></trkpt>`)}),r.length&&a.push(`  <trk><name>${F(`第 ${t+1} 天${e.date?` ${e.date}`:``}`)}</name>\n  <trkseg>\n${r.join(`
`)}\n  </trkseg></trk>`)}),`<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="niuma-travel" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${F(e?.title||`行程`)}</name><time>${new Date(r()).toISOString()}</time></metadata>
${i.join(`
`)}
${a.join(`
`)}
</gpx>
`}function ye(e,t,{options:n={}}={}){let r=[];return B(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let i=[];n.forEach(e=>{R(e.point)&&(i.push(`${e.point.lon},${e.point.lat},0`),r.push(`    <Placemark><name>${F(z(e.point,e.item))}</name><description>${F(`第 ${t+1} 天 · ${Number.isFinite(e.arrive)?k(e.arrive):``}`)}</description><Point><coordinates>${e.point.lon},${e.point.lat},0</coordinates></Point></Placemark>`))}),i.length>=2&&r.push(`    <Placemark><name>${F(`第 ${t+1} 天动线`)}</name><LineString><coordinates>${i.join(` `)}</coordinates></LineString></Placemark>`)}),`<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${F(e?.title||`行程`)}</name>
${r.join(`
`)}
  </Document>
</kml>
`}function be(e,t,{options:n={}}={}){let r=[`# ${e?.title||`行程`} · 点位摘要`,``];return B(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{r.push(`## 第 ${t+1} 天${e.date?`（${e.date}）`:``}`),n.forEach(e=>{if(!e.item)return;let t=z(e.point,e.item),n=Number.isFinite(e.arrive)?`${k(e.arrive)}–${k(e.end)}`:`待定`,i=[`**${t}**`,n,`停留 ${e.duration} 分钟`];e.point?.openCalendar===`unknown`&&i.push(`⚠️ 开放时间待核`),e.point?.ticket===`unknown`&&i.push(`⚠️ 门票待核`),e.point?.note&&i.push(`备注：${e.point.note}`),e.item.notes&&i.push(`我的备注：${e.item.notes}`),r.push(`- `+i.map(I).join(` · `))}),e.note&&r.push(`> 💡 ${e.note}`),r.push(``)}),r.join(`
`)}function xe(e,t,{options:n={},tasks:r=[],emergency:i=``}={}){let a=[`# ${e?.title||`行程`} · 离线核验清单`,``];if(a.push(`导出时间：${new Date().toISOString().slice(0,16).replace(`T`,` `)}（离线可用）`,``),B(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n,result:r})=>{a.push(`## 第 ${t+1} 天${e.date?`（${e.date}）`:``}`),n.length||a.push(`（空）`),n.forEach(e=>{if(!e.item)return;let t=e.item.plannedStatus===`done`?`[x]`:e.item.plannedStatus===`skipped`?`[-]`:`[ ]`,n=Number.isFinite(e.arrive)?`${k(e.arrive)}–${k(e.end)}`:`—`,r=[];e.calendar===`unknown`&&r.push(`开放时间待核`),e.transitSourceKind===`model-estimate`&&r.push(`交通为估算`),a.push(`- ${t} ${n} ${I(z(e.point,e.item))}${r.length?`（${r.join(`，`)}）`:``}`)}),r?.stats&&a.push(`> 预计停留 ${(r.stats.dwellMinutes/60).toFixed(1)}h · 通行 ${r.stats.transitMinutes}m${r.stats.unknownHours?` · ${r.stats.unknownHours} 处开放时间待核`:``}`),e.note&&a.push(`> 💡 ${e.note}`),a.push(``)}),r.length){a.push(`## 出发前核验任务（按影响排序）`,``);let e={high:`🔴 高`,medium:`🟡 中`,low:`⚪ 低`};r.forEach(t=>a.push(`- [ ] ${e[t.impact]||t.impact} ${I(t.question)}`)),a.push(``)}let o=[e?.notes,i].filter(e=>typeof e==`string`&&e.trim());return o.length&&(a.push(`## 紧急与备注`,``),o.forEach(e=>a.push(e.trim(),``))),a.join(`
`)}var V=1500,Se=[`tdt`,`osm-de`],Ce={tdt:`天地图（国内推荐）`,"osm-de":`OSM DE 世界底图（境外推荐）`},H=6371.0088,U=e=>e*Math.PI/180;function W(e,t){let n=U(t.lat-e.lat),r=U(t.lon-e.lon),i=Math.sin(n/2)**2+Math.cos(U(e.lat))*Math.cos(U(t.lat))*Math.sin(r/2)**2;return 2*H*Math.asin(Math.min(1,Math.sqrt(i)))}function we(e){return e&&(e.granted||e.persisted)?{budget:V,maxZoom:14,warning:``}:{budget:300,maxZoom:12,warning:`未获浏览器持久化存储授权，已自动降级为小包（最多 300 块、最高 12 级）；清理浏览数据或空间不足时可能被回收`}}function Te(e,t,n){let r=2**Math.max(0,Math.min(20,Math.floor(Number(n)||0))),i=Math.max(-180,Math.min(180,Number(e))),a=Math.max(-85.05112878,Math.min(85.05112878,Number(t))),o=(i+180)/360*r,s=Math.sin(U(a)),c=(.5-Math.log((1+s)/(1-s))/(4*Math.PI))*r;return{x:Math.floor(o),y:Math.floor(c),fx:o,fy:c}}function Ee(e,t,n,r){return e===`tdt`?`/tdt/DataServer?T=vec_w&x=${n}&y=${r}&l=${t}`:`https://tile.openstreetmap.de/${t}/${n}/${r}.png`}function G(e){if(!e||typeof e!=`object`)return null;let t=Number(e.lat),n=Number(e.lon===void 0?e.lng:e.lon);return!Number.isFinite(t)||!Number.isFinite(n)||Math.abs(t)>90||Math.abs(n)>180?null:{lat:t,lon:n,group:e.group===void 0?``:String(e.group)}}function De(e=[],{minZoom:t=6,maxZoom:n=14,budget:r=V,source:i=`osm-de`}={}){let a=Se.includes(i)?i:`osm-de`,o=Math.max(0,Math.min(16,Math.floor(Number(t)||0))),s=Math.max(o,Math.min(16,Math.floor(Number(n)||o))),c=Math.max(0,Math.min(V,Math.floor(Number(r)||0))),l=(Array.isArray(e)?e:[]).map(G).filter(Boolean),u=[],d=c,f=!1,p=0,m=0;for(let e=o;e<=s;e++){let t=new Set;for(let n of l){let{x:r,y:i}=Te(n.lon,n.lat,e);for(let e=-1;e<=1;e++)for(let n=-1;n<=1;n++)t.add(`${r+e},${i+n}`)}let n=[],r=new Set(t),i=(e,t)=>{let i=`${e},${t}`;r.has(i)||(r.add(i),n.push([e,t]))},o=l.map(t=>Te(t.lon,t.lat,e));for(let e=1;e<l.length;e++){let t=l[e-1],n=l[e],r=t.group&&n.group&&t.group===n.group;if(!r&&(!t.group||!n.group)&&W(t,n)>150||!r&&t.group!==n.group)continue;let a=o[e-1],s=o[e],c=Math.hypot(s.fx-a.fx,s.fy-a.fy),u=Math.min(300,Math.max(1,Math.ceil(c/.5)));for(let e=1;e<=u;e++){let t=e/u;i(Math.floor(a.fx+(s.fx-a.fx)*t),Math.floor(a.fy+(s.fy-a.fy)*t))}}let s=[],c=new Set(r);for(let[e,t]of n)for(let n=-1;n<=1;n++)for(let r=-1;r<=1;r++){let i=`${e+n},${t+r}`;c.has(i)||(c.add(i),s.push([e+n,t+r]))}let h=[...t].map(e=>e.split(`,`).map(Number)).concat(n,s);m+=h.length;let g=0;for(let[t,n]of h){if(d<=0)break;u.push(Ee(a,e,t,n)),--d,g+=1}g>0&&(p=e),g<h.length&&(f=!0)}return{urls:u,tiles:u.length,budget:c,source:a,truncated:f,maxZoomIncluded:p,totalCandidateCount:m,minZoomUsed:p>0?o:0}}var K=`today-trip-create-sheet`,q=`today-trip-manage-sheet`,Oe=`tdm-pt-dl-shared`,J=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),Y=e=>JSON.parse(JSON.stringify(e));function ke({store:t,points:n=[],routes:r=[],getCurrent:i=()=>null,getMatrix:c=()=>null,getFacts:u=()=>null,onPickTrip:f,onRefreshCurrent:p,onToast:h,doc:g=document}={}){let _=e(g),v=e=>{h&&h(e)},y=(n||[]).filter(e=>e&&e.id&&!e.pending&&Number.isFinite(e.lat)),b=y.filter(e=>!P(e)),x=new Map(y.map(e=>[e.id,e])),te=new Map(b.map(e=>[e.name,e])),ne=(()=>{let e=[];for(let t of r||[])t&&t.city&&!e.includes(t.city)&&e.push(t.city);let t=new Set(e);for(let e of b)e.city&&t.add(e.city);return[...e,...[...t].filter(t=>!e.includes(t)).sort()]})(),S=[],C=null;function w(){let e=typeof navigator>`u`||navigator.onLine!==!1;return M({online:e,loggedIn:!!ee()})}function re({title:e,city:t,nDays:n,startDate:i,mode:d}){if(d===`rule`){let a=T({city:t,date:i||``,days:n,interests:[]},{pts:b,rts:r||[],matrix:c&&c()||null,facts:u&&u()||null}),o=l({plans:[a],points:y}),s=o.trips&&o.trips[0];if(s&&Array.isArray(s.days)&&s.days.length)return ue({...s,status:`planned`},{title:e||s.title})}let f=!!i,p=[];for(let e=0;e<n;e+=1)p.push(a({index:e+1,date:f?s(i,e):``,city:t,note:``}));return o({title:e||`我的旅行`,status:`planned`,startDate:f?i:``,endDate:f?s(i,n-1):``,dateMode:f?`fixed`:`relative`,days:p,cities:t?[t]:[]})}async function ie(e,n){let r=w();if(!r.allowed)return v(r.reason),null;let i=m(e);if(!i.ok)return v(`行程校验未通过：`+(i.errors&&i.errors[0]&&(i.errors[0].message||i.errors[0].code)||`请检查参数`)),null;let a=d({tripId:e.id,kind:n.kind||`generate`,summary:n.text||`新建行程`}),o=await t.applyExecution({trip:e,event:a});return!o||!o.ok?(v(`保存失败：`+(o&&o.errors&&o.errors[0]&&(o.errors[0].message||o.errors[0].code)||`存储冲突或不可用`)),null):o.trip||e}function ae(e,t){let n=g.createElement(`div`);return n.className=`tdm-sheet ov-panel-root`,n.setAttribute(`role`,`dialog`),n.setAttribute(`aria-modal`,`true`),n.setAttribute(`aria-label`,t),n.innerHTML=`
      <div class="tdm-head">
        <strong class="tdm-title">${J(t)}</strong>
        <button type="button" class="tdm-close" data-tdm-close aria-label="关闭">×</button>
      </div>
      <div class="tdm-body"></div>`,n.querySelector(`[data-tdm-close]`).onclick=()=>_.close(e,`close`),n}function oe({city:e=``,title:t=``}={}){_.isOpen(K)&&_.close(K,`replace`),_.isOpen(q)&&_.close(q,`open-create`);let n=ae(K,`新建行程`),r=e||ne[0]||``,i=w();n.querySelector(`.tdm-body`).innerHTML=`
      ${i.allowed?``:`<div class="tdm-offline-note">${J(i.reason)}</div>`}
      <label class="tdm-label">行程名称
        <input id="tdm-title" class="tdm-input" type="text" maxlength="60" value="${J(t||(r?`${r}之旅`:`我的旅行`))}">
      </label>
      <div class="tdm-grid-2">
        <label class="tdm-label">主城市
          <select id="tdm-city" class="tdm-input">${ne.map(e=>`<option value="${J(e)}"${e===r?` selected`:``}>${J(e)}</option>`).join(``)}</select>
        </label>
        <label class="tdm-label">天数（1–7）
          <input id="tdm-days" class="tdm-input" type="number" min="1" max="7" value="3">
        </label>
      </div>
      <label class="tdm-label">开始日期（可不填）
        <input id="tdm-date" class="tdm-input" type="date">
      </label>
      <div class="tdm-hint">填写日期会按当天星期自动避开闭馆场馆；不填则生成「第 1 天、第 2 天…」相对天数行程。</div>
      <label class="tdm-label">排程方式
        <select id="tdm-mode" class="tdm-input">
          <option value="rule">智能规则排程（考虑闭馆日历、通行与收工时间，推荐）</option>
          <option value="blank">先建空白行程框架，稍后在这里手动加点位</option>
        </select>
      </label>
      <div class="tdm-hint" id="tdm-pool-hint"></div>
      <div class="tdm-actions">
        <button type="button" class="td-btn primary" data-tdm-submit${i.allowed?``:` disabled`}>生成并开始执行</button>
      </div>`;let a=n.querySelector(`#tdm-city`),o=()=>{let e=a.value,t=b.filter(t=>t.city===e).length;n.querySelector(`#tdm-pool-hint`).textContent=`候选游览点位 ${t} 个（已自动排除纯地铁/火车站与住宿节点）。`;let r=n.querySelector(`#tdm-title`);r&&!r.dataset.touched&&(r.value=e?`${e}之旅`:`我的旅行`)};n.querySelector(`#tdm-title`).oninput=e=>{e.target.dataset.touched=`1`},a.onchange=o,o();let s=n.querySelector(`[data-tdm-submit]`);return s.onclick=async()=>{if(s.disabled)return;let e=n.querySelector(`#tdm-title`).value.trim()||`我的旅行`,t=a.value,r=Math.max(1,Math.min(7,Number(n.querySelector(`#tdm-days`).value)||1)),i=n.querySelector(`#tdm-date`).value||``,o=n.querySelector(`#tdm-mode`).value;s.disabled=!0;try{v(`正在按规则引擎生成可行行程…`);let n=re({title:e,city:t,nDays:r,startDate:i,mode:o}),a=await ie(n,{kind:`generate`,text:`今日页新建行程「${n.title}」（${o===`rule`?`规则排程`:`空白框架`}）`});if(!a){s.disabled=!1;return}_.close(K,`created`),v(`已生成「${a.title}」（${a.days.length} 天），开始执行`),f&&await f(a.id)}catch(e){v(`新建失败：`+(e&&e.message||`未知错误`)),s.disabled=!1}},_.open({id:K,modal:!0,el:n}),n}async function E(e,n,r,i){let a=await t.getTrip(e).catch(()=>null);if(!a)return v(`该行程已不存在`),null;let o=n(a);if(!m(o).ok)return v(`修改未通过校验，已保持原样`),null;let s=e=>{let{revision:t,updatedAt:n,serverRevision:r,...i}=e;return i};if(JSON.stringify(s(o))===JSON.stringify(s(a)))return a;S.push({tripId:e,snapshot:Y(a)}),S.length>20&&S.shift();let c=d({tripId:e,kind:r||`edit`,summary:i||`编辑行程`}),l=await t.applyExecution({trip:o,event:c}).catch(e=>({ok:!1,errors:[{message:e&&e.message}]}));return!l||!l.ok?(S.pop(),v(`保存失败：`+(l&&l.errors&&l.errors[0]&&(l.errors[0].message||l.errors[0].code)||`已在别处更新，请重试`)),null):(p&&await p(),l.trip||o)}function se(){if(_.isOpen(K)&&_.close(K,`open-manage`),_.isOpen(q))return _.close(q,`toggle`),Promise.resolve();let e=ae(q,`行程管理`),n=i();C=n?n.id:C,_.open({id:q,modal:!0,el:e});let r=e.querySelector(`.tdm-body`);return r.onclick=async n=>{let a=n.target&&n.target.closest?n.target.closest(`[data-tdm-act]`):null;if(!a||a.disabled)return;let o=a.getAttribute(`data-tdm-act`),s=a.getAttribute(`data-id`)||``,c=Number(a.getAttribute(`data-day`))||0,l=a.getAttribute(`data-item`)||``;if(o===`new`){oe({});return}if(o===`undo`){let n=S.pop();if(!n){v(`没有可撤销的操作`);return}a.disabled=!0;let r=await t.getTrip(n.tripId);if(r){let e={...n.snapshot,revision:r.revision},i=d({tripId:n.tripId,kind:`undo`,summary:`撤销上一次行程修改`});(await t.applyExecution({trip:e,event:i})).ok?(p&&await p(),v(`已撤销上一步`)):v(`撤销失败：行程已在别处更新`)}await D(e);return}if(o===`expand`){C=C===s?``:s,await D(e);return}if(o===`exec`){_.close(q,`pick`),f&&await f(s);return}if(o===`rename`){let t=r.querySelector(`[data-tdm-rename-val="${s}"]`),n=t?t.value.trim():``;if(!n){v(`名称不能为空`);return}a.disabled=!0,await E(s,e=>ue(e,{title:n}),`edit`,`行程改名为「${n}」`),await D(e);return}if(o===`dup`){let n=w();if(!n.allowed){v(n.reason);return}a.disabled=!0;let r=await t.getTrip(s);if(r){let e=me(r);delete e.serverRevision;let t=await ie(e,{kind:`edit`,text:`复制行程「${r.title}」`});t&&(C=t.id,p&&await p(),v(`已复制为新行程`))}await D(e);return}if(o===`del`){let n=await t.getTrip(s);if(!globalThis.confirm(`删除行程「${n?n.title:``}」？已产生的打卡记录会保留。`))return;a.disabled=!0,await t.deleteTrip(s),C===s&&(C=``);let r=i();r&&r.id===s&&f?await f(null):p&&await p(),v(`已删除行程`),await D(e);return}if(o===`add-place`){let t=r.querySelector(`[data-tdm-pt-input="${s}"]`)?.value.trim()||``,n=te.get(t)||y.find(e=>e.name===t)||y.find(e=>e.id===t);if(!n){v(`请从下拉列表选择有效点位名称`);return}let i=Number(r.querySelector(`[data-tdm-add-day="${s}"]`)?.value||0)||0;a.disabled=!0,await E(s,e=>he(e,n,{dayIndex:Math.min(i,e.days.length-1)}),`edit`,`加入点位「${n.name}」`)&&v(`已加入「${n.name}」（可在对应天明细查看）`),await D(e);return}if(o===`del-item`){await E(s,e=>j(e,l),`edit`,`移除行程中的一个条目`),await D(e);return}if(o===`up-item`||o===`down-item`){await E(s,e=>de(e,l,o===`up-item`?-1:1),`reorder`,`调整当天条目顺序`),await D(e);return}if(o===`add-day`){await E(s,e=>pe(e),`move`,`行程末尾增加一天`),await D(e);return}if(o===`del-day`){if(!globalThis.confirm(`删掉这一天？（这一天的点位会自动并入相邻天，不会丢失点位）`))return;await E(s,e=>fe(e,c),`move`,`删除第 ${c+1} 天并合并点位`),await D(e);return}},r.onchange=async t=>{let n=t.target&&t.target.closest?t.target.closest(`[data-tdm-move-day]`):null;if(!n)return;let r=n.getAttribute(`data-tdm-move-day`),i=n.getAttribute(`data-item`)||``,a=Number(n.value)||0;await E(r,e=>N(e,i,a),`move`,`将条目移到第 ${a+1} 天`),await D(e)},D(e),Promise.resolve(e)}async function D(e){if(!e||!e.isConnected)return;let n=e.querySelector(`.tdm-body`);if(!n)return;let r=await t.listTrips().catch(()=>[]),a=i();(C===null||C&&!r.some(e=>e.id===C))&&(C=a?a.id:r[0]?r[0].id:``);let o=w(),s=typeof navigator>`u`||navigator.onLine!==!1,c=r.map(e=>{let t=e.id===C,n=a&&a.id===e.id,r=`<div class="tdm-trip-head">
          <div class="tdm-trip-info">
            <strong>${J(e.title)}</strong>
            <span class="tdm-hint">${e.days.length} 天 · ${e.dateMode===`fixed`&&e.startDate?`${J(e.startDate)} 至 ${J(e.endDate)}`:`无固定日期`}${n?` · 当前执行中`:``}</span>
          </div>
          <div class="tdm-row-btns">
            <button type="button" class="td-btn" data-tdm-act="expand" data-id="${J(e.id)}">${t?`收起`:`编辑内容`}</button>
            <button type="button" class="td-btn primary" data-tdm-act="exec" data-id="${J(e.id)}">执行</button>
          </div>
        </div>`;if(!t)return`<div class="tdm-card tdm-trip-block">${r}
          <div class="tdm-row-btns tdm-sub-btns">
            <button type="button" class="td-btn" data-tdm-act="dup" data-id="${J(e.id)}"${o.allowed?``:` disabled`}>复制</button>
            <button type="button" class="td-btn" data-tdm-act="del" data-id="${J(e.id)}">删除</button>
          </div></div>`;let i=e.days.map((t,n)=>`<div class="tdm-day-box">
          <div class="tdm-day-head">
            <span class="tdm-day-title">第 ${n+1} 天${t.date?` · ${J(t.date)}`:``}（${t.items.length} 项）</span>
            <div class="tdm-mini-btns">
              ${e.days.length>1?`<button type="button" class="tdm-mini-btn" data-tdm-act="del-day" data-id="${J(e.id)}" data-day="${n}" title="删除此天（点位并入相邻天）">删天</button>`:``}
            </div>
          </div>
          ${t.items.length?t.items.map((r,i)=>{let a=r.refId?x.get(r.refId):null,o=a&&a.name||r.placeNameSnapshot||r.type||`条目`;return`<div class="tdm-item-row">
              <div class="tdm-item-name"><span class="tdm-item-idx">${i+1}.</span> ${J(o)}<span class="tdm-hint">${r.estimatedDuration?` · ${r.estimatedDuration}分`:``}</span></div>
              <div class="tdm-item-ops">
                <button type="button" class="tdm-mini-btn" data-tdm-act="up-item" data-id="${J(e.id)}" data-item="${J(r.id)}" aria-label="上移" title="上移"${i===0?` disabled`:``}>↑</button>
                <button type="button" class="tdm-mini-btn" data-tdm-act="down-item" data-id="${J(e.id)}" data-item="${J(r.id)}" aria-label="下移" title="下移"${i===t.items.length-1?` disabled`:``}>↓</button>
                <select class="tdm-mini-sel" data-tdm-move-day="${J(e.id)}" data-item="${J(r.id)}" aria-label="移到第几天">
                  ${e.days.map((e,t)=>`<option value="${t}"${t===n?` selected`:``}>到第${t+1}天</option>`).join(``)}
                </select>
                <button type="button" class="tdm-mini-btn is-del" data-tdm-act="del-item" data-id="${J(e.id)}" data-item="${J(r.id)}" aria-label="删除条目">删</button>
              </div>
            </div>`}).join(``):`<div class="tdm-hint">这一天还没有点位，可在下方「加入」里添加。</div>`}
        </div>`).join(``);return`<div class="tdm-card tdm-trip-block">
        ${r}
        <div class="tdm-detail">
          <div class="tdm-rename-row">
            <input class="tdm-input" type="text" maxlength="60" value="${J(e.title)}" data-tdm-rename-val="${J(e.id)}" aria-label="行程新名称">
            <button type="button" class="td-btn" data-tdm-act="rename" data-id="${J(e.id)}">改名</button>
          </div>
          <div class="tdm-add-box">
            <div class="tdm-sub-title">加入点位到这一天</div>
            <div class="tdm-grid-add">
              <select class="tdm-input" data-tdm-add-day="${J(e.id)}" aria-label="选择第几天">
                ${e.days.map((e,t)=>`<option value="${t}">第 ${t+1} 天</option>`).join(``)}
              </select>
              <input class="tdm-input" type="text" list="${Oe}" data-tdm-pt-input="${J(e.id)}" placeholder="输入点位名称，如 红场" autocomplete="off">
              <button type="button" class="td-btn primary" data-tdm-act="add-place" data-id="${J(e.id)}">加入</button>
            </div>
          </div>
          ${i}
          <div class="tdm-row-btns">
            <button type="button" class="td-btn" data-tdm-act="add-day" data-id="${J(e.id)}">末尾加一天</button>
            <button type="button" class="td-btn" data-tdm-act="dup" data-id="${J(e.id)}"${o.allowed?``:` disabled`}>复制行程</button>
            <button type="button" class="td-btn" data-tdm-act="del" data-id="${J(e.id)}">删除行程</button>
          </div>
        </div>
      </div>`}).join(``);n.innerHTML=`
      <datalist id="${Oe}">${b.map(e=>`<option value="${J(e.name)}">${J(e.city)}</option>`).join(``)}</datalist>
      <div class="tdm-top-bar">
        <button type="button" class="td-btn primary" data-tdm-act="new"${o.allowed?``:` disabled`}>+ 新建行程</button>
        <button type="button" class="td-btn" data-tdm-act="undo"${S.length?``:` disabled`}>撤销${S.length?`(${S.length})`:``}</button>
        <a class="td-btn tdm-link-btn" href="./plan.html">时间轴高级编辑 ›</a>
      </div>
      ${!o.allowed&&!s?`<div class="tdm-hint">当前离线：可继续微调已有行程内容（加/删点位、改顺序），新建与复制联网后可用。</div>`:``}
      <div class="tdm-hint">点任意行程右侧「编辑内容」可直接加/删点位、调顺序、跨天移动；每次修改自动记录到下方变更日志，可撤销。</div>
      <div class="tdm-list-col">${c||`<div class="tdm-card tdm-hint">还没有行程，点上方「+ 新建行程」一键生成。</div>`}</div>`}function O(){_.isOpen(K)&&_.close(K,`dispose`),_.isOpen(q)&&_.close(q,`dispose`)}return{openCreate:oe,openManage:se,closeAll:O,dispose:O}}function X(e=null,t={}){let n=!1,a=[],o=new Set,s=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),a.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},l=(e,t)=>{let n=setInterval(e,t);return o.add(n),n},d=(e,t,...n)=>{if(!e||typeof e[t]!=`function`)return null;let r=e[t](...n);return typeof r==`function`&&a.push(r),r},m=e||document.getElementById(`today-app`),w=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),T=e=>String(e).padStart(2,`0`),E=()=>{let e=new Date;return`${e.getFullYear()}-${T(e.getMonth()+1)}-${T(e.getDate())}`},k=()=>{let e=new Date;return e.getHours()*60+e.getMinutes()},ue=()=>{let e=new Date;return`${T(e.getHours())}:${T(e.getMinutes())}`},de=e=>{let t=new Date(e);return`${T(t.getMonth()+1)}-${T(t.getDate())} ${T(t.getHours())}:${T(t.getMinutes())}`},fe=e=>{let t=e<0?`−`:``,n=Math.abs(e);return n>=60?`${t}${Math.floor(n/60)}h${n%60?T(n%60):``}`:`${t}${n}m`},pe={empty:`今天没有排程条目`,feasible:`✅ 结构可行，证据充分`,conditional:`⚠️ 条件式可排（仍有待核事实或估算段）`,unmodeled:`⚠️ 含长途未建模段（需自行安排航班/长距离交通）`,infeasible:`⛔ 存在硬冲突，建议回编辑器调整`},me={generate:`🛠`,edit:`✏️`,reorder:`🔀`,move:`📦`,resize:`⏱`,trim:`✂️`,repair:`🧰`,replace:`🔁`,complete:`✅`,skip:`⏭`,arrive:`📍`,undo:`↶`,import:`📥`,note:`📝`},j=null,he=[],M=null,N=``,P=new Map,F=null,I=null,L=[],R=null,z=0,B=[],V=[],H=[],U=null;function W(e){let t=document.querySelector(`.td-toast`);t||(t=document.createElement(`div`),t.className=`td-toast`,document.body.appendChild(t)),t.textContent=e,t.classList.add(`show`),clearTimeout(W._t),W._t=setTimeout(()=>t.classList.remove(`show`),2200)}function Te(e){if(!e)return``;for(let t of e.items){if(t.type===`note`||t.type===`task`||t.plannedStatus===`skipped`)continue;let e=t.refId?P.get(t.refId):null;if(e&&typeof e.region==`string`&&e.region)return e.region}return``}function Ee(e){let t=Te(R.days[e]);if(!t)return``;for(let n=e-1;n>=0;--n){let e=Te(R.days[n]);if(e)return e===t?``:e}return``}let G=new Map,K=new Map;async function q(){if(!j){K=new Map;return}let e=await j.listLegs().catch(()=>[]);K=le(e,{userId:(ee()||{}).id||`guest`,allowUntaggedUser:!0})}function Oe(e){return{start:e.startTime,end:e.endTime,transportMode:e.transportMode||`transit`,matrix:I,prior:K,entryRegion:Ee(z),regionNames:J()}}function J(){let e={};if(F&&F.byId)for(let[t,n]of F.byId)e[t]=n.name||t;return e}function Y(){let e=R.days[z];return{day:e,state:ae({trip:R,day:e,visits:B,places:P,options:Oe(e),nowMinutes:k()})}}function X(e){return e.item&&e.item.refId?P.get(e.item.refId):null}function Z(e){return!e||!Number.isFinite(e.lat)?``:`https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lon}#map=18/${e.lat}/${e.lon}`}let Q=e=>X(e)?.name||e.item?.placeNameSnapshot||e.name||`未命名`;function Ae(e){let t=[];e.calendar===`unknown`&&e.placeId&&t.push(`<span class="td-flag unknown">开放时间待核</span>`),e.unmodeled&&t.push(`<span class="td-flag estimate">✈️ 长途未建模（需自行安排航班/长距离交通）</span>`),e.transitSourceKind===`model-estimate`&&e.transitMinutes>0&&t.push(`<span class="td-flag estimate">交通为估算</span>`),e.transitSourceKind===`third-party-route`&&t.push(`<span class="td-flag">第三方路线</span>`),e.legAdjustment&&t.push(`<span class="td-flag">${w(S({active:!0,effective:e.legAdjustment.ratio,n:e.legAdjustment.sampleCount}))}</span>`);let n=e.placeId?P.get(e.placeId):null;return n&&!i(n,F)&&t.push(`<span class="td-flag">⛔ 该点位所在板块已隐藏</span>`),t.join(``)}function $(){if(!R){Be();return}let{day:e,state:t}=Y(),{rows:n,current:r,next:i,bufferMinutes:a,progress:o,result:s}=t,c=s.structural,l=c===`infeasible`?`is-bad`:c===`conditional`||c===`unmodeled`?`is-warn`:``,u=r||i||(o.pending>0?n.find(e=>e.status===`pending`):null),d=Number.isFinite(a)?`<span class="td-buffer ${a<10?`tight`:`ok`}">${a<0?`已吃紧 ${fe(a)}`:`还可缓冲 ${fe(a)}`}</span>`:``;m.innerHTML=`
      ${N?`<div class="td-card td-emergency">⚠️ ${w(N)}</div>`:``}
      <div class="td-toolbar">
        <select id="td-trip">${L.map(e=>`<option value="${w(e.id)}" ${e.id===R.id?`selected`:``}>${w(e.title)}</option>`).join(``)}</select>
        <select id="td-day">${R.days.map((e,t)=>`<option value="${t}" ${t===z?`selected`:``}>第 ${t+1} 天${e.date?` ${e.date}`:``}</option>`).join(``)}</select>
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
        <div class="td-verdict ${l}">${w(pe[c]||c)}</div>
        ${s.stats&&s.stats.unknownHours?`<div class="td-muted">${s.stats.unknownHours} 处开放时间待核</div>`:``}
      </div>

      ${u?`
      <div class="td-card td-now">
        <div class="td-label">${r?`正在进行`:i?`下一项`:`计划时间已过 · 可补完成`}</div>
        <div class="td-name">${w(Q(u))}</div>
        <div class="td-time">${Number.isFinite(u.arrive)?`${A(u.arrive)}–${A(u.end)}`:`时间待定`} · 停留 ${u.duration??`—`} 分钟${u.transitMinutes?` · 路上约 ${u.transitMinutes} 分钟`:``}</div>
        <div>${Ae(u)}</div>
        <div class="td-actions">
          <button class="td-btn primary" data-act="done" data-id="${w(u.itemId)}">✅ 完成</button>
          ${r?``:`<button class="td-btn" data-act="arrive" data-id="${w(u.itemId)}">📍 到达打卡</button>`}
          <button class="td-btn warn" data-act="skip" data-id="${w(u.itemId)}">⏭ 跳过</button>
          ${Z(X(u))?`<a class="td-btn" href="${Z(X(u))}" target="_blank" rel="noopener">🧭 导航</a>`:``}
        </div>
      </div>`:`
      <div class="td-card"><h2>今天全部完成</h2><div class="td-muted">没有待办项了，好好休息。</div></div>`}

      <div class="td-card">
        <h2>📋 今天的时间表</h2>
        ${n.length?n.map(e=>je(e,r)).join(``):`<div class="td-muted">（空）</div>`}
      </div>

      ${e.note?`<div class="td-card td-emergency">💡 ${w(e.note)}</div>`:``}
      ${R.notes?`<div class="td-card td-emergency">🚨 ${w(R.notes)}</div>`:``}

      ${Me()}
      ${Ne()}
      ${Pe()}
      ${Fe()}
    `,Xe()}function je(e,t){let n=e.status===`done`?`is-done`:e.status===`skipped`?`is-skipped`:``,r=t&&t.itemId===e.itemId?`is-current`:``,i=e.unscheduled?`is-unscheduled`:``,a=Number.isFinite(e.arrive)?`${A(e.arrive)}<br>${A(e.end)}`:`待定`,o=e.status===`done`?`✅`:e.status===`skipped`?`⏭`:e.item?.type===`meal`?`🍽`:e.item?.type===`break`?`☕`:`📍`,s=X(e),c=e.status===`pending`&&e.item&&(e.item.type===`visit`||e.item.type===`reservation`||e.item.type===`meal`||e.item.type===`break`);return`
      <div class="td-row ${n} ${r} ${i}">
        <div class="td-time">${a}</div>
        <div class="td-body">
          <div class="td-name">${o} ${w(Q(e))}</div>
          <div class="td-sub">${e.transitMinutes?`路上约 ${e.transitMinutes} 分钟 · `:``}停留 ${e.duration??`—`} 分钟 ${Ae(e)}</div>
        </div>
        <div class="td-row-actions">
          ${c?`<button class="td-btn" data-act="done" data-id="${w(e.itemId)}">✅</button>
          <button class="td-btn" data-act="skip" data-id="${w(e.itemId)}">⏭</button>`:``}
          ${Z(s)?`<a class="td-btn" href="${Z(s)}" target="_blank" rel="noopener">🧭</a>`:``}
        </div>
      </div>`}function Me(){let e=O(R,P,{today:E(),facts:G});if(!e.length)return``;let t={high:`🔴`,medium:`🟡`,low:`⚪`};return`
      <div class="td-card">
        <h2>🧾 出发前核验（${e.length}）</h2>
        ${e.slice(0,12).map(e=>`<div class="td-task"><span class="td-impact">${t[e.impact]||``}</span>${w(e.question)}</div>`).join(``)}
        ${e.length>12?`<div class="td-muted">…共 ${e.length} 条，完整清单见离线包</div>`:``}
      </div>`}function Ne(){return V.length?`
      <div class="td-card">
        <h2>🕘 变更日志（最近 ${Math.min(V.length,20)} 条）</h2>
        ${V.slice(0,20).map(e=>`
          <div class="td-event"><span class="td-event-time">${de(e.at)}</span>${me[e.kind]||`•`} ${w(e.summary||e.kind)}</div>`).join(``)}
      </div>`:``}function Pe(){let e=re(R,{visits:B,legs:H}),t=e.visits.filter(e=>e.status===`visited`),n=e.legs.filter(e=>Number.isFinite(e.errorMinutes));if(!t.length&&!n.length)return``;let r=e=>{let t=Number.isFinite(e.plannedDuration)?e.plannedDuration:null;return`<div class="td-event"><span class="td-event-time">${w(e.actualStart||`—`)}–${w(e.actualEnd||`—`)}</span>✅ ${w(e.name)}${t===null?``:` · 计划停留 ${t} 分钟`}</div>`},i=e=>{for(let t of R.days){let n=(t.items||[]).find(t=>t.id===e);if(n)return n.placeNameSnapshot||n.type||`条目`}return``};return`
      <div class="td-card">
        <h2>📊 实际 vs 计划</h2>
        ${t.length?t.map(r).join(``):`<div class="td-muted">（还没有完成记录）</div>`}
        ${n.length?`<div class="td-muted" style="margin-top:6px">通行偏差</div>${n.map(e=>{let t=e.errorMinutes,n=t>5?`is-bad`:``,r=i(e.toItemId);return`<div class="td-event ${n}"><span class="td-event-time">${t>0?`+`:``}${t} 分钟</span>🧭 ${r?`去「${w(r)}」`:`路上`}实际 ${e.actualMinutes} 分钟（计划 ${e.plannedMinutes??`—`}）${e.mode?` · ${w(e.mode)}`:``}</div>`}).join(``)}`:``}
        <div class="td-muted" style="margin-top:6px">只报告、不改写原始记录；这些偏差将来会用于校准通行估算。</div>
      </div>`}function Fe(){return`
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
          ${g()?`<button class="td-btn" id="td-native-remind">开启今日本地提醒</button>`:``}
        </div>
        ${g()?`<div id="td-remind-status" class="td-muted" style="margin-top:6px">App 内排程提醒直接存在本机系统通知，无需联网推送服务。</div>`:``}
        ${b()?`
          <div class="td-muted" style="margin-top:10px">App 离线地图（原生瓦片库，支持高德/腾讯/天地图/OSM/Esri 自选范围离线缓存，不受飞行模式限制）：</div>
          <div class="td-actions" style="margin-top:6px">
            <button class="td-btn primary" type="button" id="td-open-native-tiles">打开离线地图与缓存表盘</button>
          </div>
        `:`
          <div class="td-muted" style="margin-top:10px">行程离线地图瓦片（网页离线缓存，跨版本保留）：</div>
          <div class="td-actions" style="margin-top:6px">
            <select id="td-tile-src" class="td-btn" aria-label="离线瓦片来源">${Se.map(e=>`<option value="${e}"${e===Ie()?` selected`:``}>${w(Ce[e])}</option>`).join(``)}</select>
            <button class="td-btn" id="td-pack-tiles">打包行程离线地图</button>
          </div>
          <div id="td-tile-status" class="td-muted" style="margin-top:6px">点位周边与当日行程走廊一并打包；断网后在地图页切到对应底图即可离线查看。</div>`}
      </div>`}function Ie(){let e=Le();return e.length?e.filter(e=>e.lon>=73&&e.lon<=135&&e.lat>=18&&e.lat<=54).length*2>=e.length?`tdt`:`osm-de`:`tdt`}function Le(){if(!R||!Array.isArray(R.days))return[];let e=[];for(let t of R.days){let n=t.id||t.date||String(t.index||``);for(let r of t.items||[]){if(r.type!==`visit`||!r.refId||r.plannedStatus===`skipped`)continue;let t=P.get(r.refId);t&&Number.isFinite(t.lat)&&Number.isFinite(t.lon)&&e.push({lat:t.lat,lon:t.lon,group:n})}}return e}let Re=!1;async function ze(){if(Re)return;let e=document.getElementById(`td-tile-status`),t=document.getElementById(`td-pack-tiles`),n=document.getElementById(`td-tile-src`),r=t=>{e&&(e.textContent=t)};if(!R){r(`请先打开一份行程再打包。`);return}let i=Le();if(!i.length){r(`当前行程没有带坐标的点位，无法打包离线地图。`);return}if(!(`serviceWorker`in navigator)){r(`当前浏览器不支持 Service Worker，无法后台预下载离线瓦片（iPhone 请把网站添加到主屏幕后再试）。`);return}Re=!0,t&&(t.disabled=!0);try{let e=n&&Se.includes(n.value)?n.value:Ie();r(`正在申请持久化存储并计算瓦片清单…`);let t=we(await c()),a=De(i,{source:e,budget:t.budget,maxZoom:t.maxZoom,minZoom:6});if(!a.urls.length){r(`未计算出可打包的瓦片。`);return}let o=await navigator.serviceWorker.ready,l=navigator.serviceWorker.controller||o.active;if(!l){r(`Service Worker 尚未接管本页，请刷新一次页面后再点打包。`);return}let u=`tp-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;await new Promise(e=>{let n=i=>{let o=i.data;if(!o||o.type!==`trip-tile-progress`||o.requestId!==u)return;let s=o.failed?`，失败 ${o.failed} 块（重打包会自动补缺口）`:``;if(r(`${o.finished?`离线瓦片打包完成`:`正在打包离线瓦片`}：已处理 ${o.done}/${o.total} 块（复用已缓存 ${o.cached} 块）${s}。`),o.finished){navigator.serviceWorker.removeEventListener(`message`,n);let i=`${a.truncated?` 候选共 ${a.totalCandidateCount} 块，已达预算上限（覆盖至 ${a.maxZoomIncluded} 级），已截断。`:``}${t.warning?` ${t.warning}`:``}`;r(`离线瓦片打包完成：${a.urls.length} 块瓦片已就绪（最高 ${a.maxZoomIncluded} 级）。${o.failed?`其中 ${o.failed} 块下载失败，联网后重打包可自动补齐。`:`全部成功或命中已有缓存。`}${i}`),W(`行程离线地图已打包`),e()}};s(navigator.serviceWorker,`message`,n),l.postMessage({type:`trip-tile-precache`,requestId:u,urls:a.urls})})}catch(e){r(`打包中断：`+(e&&e.message||`网络或服务不可用`)+`（已下载部分保留，可重试续传）`)}finally{Re=!1,t&&(t.disabled=!1)}}function Be(){m.innerHTML=`
      ${N?`<div class="td-card td-emergency">⚠️ ${w(N)}</div>`:``}
      <div class="td-card">
        <h2>选择要执行的行程</h2>
        ${L.length?`
          <div class="td-toolbar"><select id="td-trip">${L.map(e=>`<option value="${w(e.id)}">${w(e.title)}（${e.days.length} 天）</option>`).join(``)}</select>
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
      </div>`;let e=document.getElementById(`td-open`);e&&(e.onclick=()=>{let e=document.getElementById(`td-trip`),t=L.find(t=>t.id===e.value);t&&He(t.id)}),m.querySelectorAll(`[data-td-new-trip]`).forEach(e=>{e.onclick=()=>M&&M.openCreate()}),m.querySelectorAll(`[data-td-manage-trip]`).forEach(e=>{e.onclick=()=>M&&M.openManage()})}async function Ve(){L=await j.listTrips()}async function He(e){let t=await j.getTrip(e);if(!t){W(`行程不存在`),await Ve(),R=null,$();return}R=t,j&&typeof j.setMeta==`function`&&j.setMeta(`today.activeTripId`,e).catch(()=>{});let n=oe(t,E());z=n?n.dayIndex:0,await Ue(),$()}async function Ue(){if(!R){B=[],V=[],H=[];return}[B,V,H]=await Promise.all([j.listVisits({tripId:R.id}),j.listEvents({tripId:R.id}),j.listLegs({tripId:R.id})]),await q()}async function We(){if(!R)return;let e=await j.getTrip(R.id);e&&(R=e),await Ue(),$()}async function Ge(e,t){if(!e.ok)return W(e.error||`操作失败`),!1;let n;try{n=await j.applyExecution({trip:e.trip,visit:e.visit||null,event:e.event||null,leg:e.leg||null})}catch(e){return W(`保存失败：`+(e&&e.message||`浏览器存储不可用`)),!1}return n.ok?(n.trip&&(R=n.trip),await Ue(),$(),t&&W(t),!0):(n.code===`revision-conflict`?(W(`行程已在别处更新，已刷新`),await We()):W(`保存失败：`+(n.errors&&n.errors[0]&&n.errors[0].message||`未知错误`)),!1)}async function Ke(e){let t=Y().state.rows.find(t=>t.itemId===e);await Ge(D(R,e,{at:Date.now(),actualEnd:ue(),existingVisits:B}),`已完成「${t?Q(t):``}」`)}async function qe(e){let t=prompt(`跳过原因（可留空）：`,``);if(t===null)return;let n=Y().state.rows.find(t=>t.itemId===e);await Ge(ie(R,e,{reason:t,at:Date.now(),existingVisits:B}),`已跳过「${n?Q(n):``}」`)}async function Je(e){let{day:t,state:n}=Y(),r=n.rows.find(t=>t.itemId===e);if(!r)return;let i=Number.isFinite(r.transitMinutes)?r.transitMinutes:null,a=prompt(`到达「${Q(r)}」。这段路实际走了几分钟？`,i===null?`15`:String(i));if(a===null)return;let o=Number(a);if(!Number.isFinite(o)||o<0){W(`分钟数无效`);return}let s=n.rows||[],c=s.findIndex(e=>e.itemId===r.itemId),l=c>0?[...s.slice(0,c)].reverse().find(e=>e.placeId):null,u=se(R,t,r.item,{plannedMinutes:i,mode:r.mode,actualMinutes:o,at:Date.now(),fromPlaceId:l?l.placeId:``,toPlaceId:r.placeId||``,fromItemId:l?l.itemId:``,planBasis:r.transitSourceKind===`third-party-route`?`third-party-route`:`model-estimate`,userId:(ee()||{}).id||`guest`});await Ge({ok:!0,trip:null,leg:u.leg,event:u.event},`已记录：路上 ${Math.round(o)} 分钟`),await q(),$()}async function Ye(e){if(!R)return;let t=E(),n={options:Oe(R.days[z]||{})},r=O(R,P,{today:t,facts:G});if(e===`json`){let e=await j.exportAll();x(`trip-backup-${t}.json`,JSON.stringify(e,null,2),`application/json`)}else e===`gpx`?x(`trip-${t}.gpx`,ve(R,P,n),`application/gpx+xml`):e===`kml`?x(`trip-${t}.kml`,ye(R,P,n),`application/vnd.google-earth.kml+xml`):e===`geojson`?x(`trip-${t}.geojson`,JSON.stringify(_e(R,P,n),null,2),`application/geo+json`):e===`checklist`?x(`checklist-${t}.md`,xe(R,P,{...n,tasks:r}),`text/markdown;charset=utf-8`):e===`digest`&&x(`digest-${t}.md`,be(R,P,n),`text/markdown;charset=utf-8`);W(`已导出`)}function Xe(){let e=document.getElementById(`td-trip`);e&&(e.onchange=()=>He(e.value));let t=document.getElementById(`td-day`);t&&(t.onchange=()=>{z=Number(t.value)||0,$()});let n=document.getElementById(`td-new-trip`);n&&(n.onclick=()=>M&&M.openCreate());let r=document.getElementById(`td-manage-trip`);r&&(r.onclick=()=>M&&M.openManage()),m.querySelectorAll(`[data-act]`).forEach(e=>{e.onclick=()=>{let t=e.getAttribute(`data-id`),n=e.getAttribute(`data-act`);n===`done`?Ke(t):n===`skip`?qe(t):n===`arrive`&&Je(t)}}),m.querySelectorAll(`[data-dl]`).forEach(e=>{e.onclick=()=>Ye(e.getAttribute(`data-dl`))});let i=document.getElementById(`td-pack-tiles`);i&&(i.onclick=()=>{ze()});let a=document.getElementById(`td-open-native-tiles`);a&&(a.onclick=()=>{y({map:null,points:[...P.values()],onToast:W})});let o=document.getElementById(`td-native-remind`);o&&(o.onclick=()=>{Ze()})}async function Ze(){let e=document.getElementById(`td-remind-status`);if(!R){W(`请先打开一份行程`);return}let{day:t,state:n}=Y(),r=(n.rows||[]).filter(e=>e.status!==`skipped`&&Number.isFinite(e.start)).map(e=>({itemId:e.itemId,title:Q(e),timeHHMM:_(e.start),body:`${t.date||E()} ${_(e.start)} · ${R.title||`今日行程`}`})),i=await h(r,{dateISO:t&&t.date||E()});e&&(e.textContent=i.message),W(i.message)}async function Qe(){if(await Ve(),!L.length){R=null,$();return}let e=j&&typeof j.getMeta==`function`?await j.getMeta(`today.activeTripId`).catch(()=>null):null,t=ge(L,e,E());t&&await He(t.id)}let $e=(async()=>{let[e,t,n,i]=await Promise.all([v().getAll(),fetch(`./data/transit-matrix.json`).then(e=>e.ok?e.json():null).catch(()=>null),r(),v().getRoutes().catch(()=>[])]);he=Array.isArray(i)?i:i&&i.routes||[],F=n;let o=Array.isArray(e)?e:e.points||[];P=new Map(o.map(e=>[e.id,e])),I=ne(t);try{j=await f(),await j.getMeta(`__probe`)}catch{j=await u({driver:p()}),N=`IndexedDB 不可用，本次会话的改动不会被保存`}N||te({store:j}).catch(()=>{}),M=ke({store:j,points:o,routes:he,getCurrent:()=>R,onPickTrip:async e=>{if(await Ve(),!e){R=null,j&&typeof j.setMeta==`function`&&j.setMeta(`today.activeTripId`,null).catch(()=>{}),$();return}await He(e)},onRefreshCurrent:async()=>{if(await Ve(),!R){$();return}if(!L.some(e=>e.id===R.id)){R=null,$();return}await We()},getMatrix:()=>I,getFacts:()=>G,onToast:W}),a.push(()=>{M&&=(M.dispose(),null)}),d(j,`subscribe`,e=>{e.origin!==j.clientId&&(e.area===`trips`||e.area===`visits`||e.area===`events`||e.area===`legs`||e.area===`execution`||e.area===`import`)&&We()}),C().then(e=>{e&&(G=ce(e),$())}).catch(()=>{}),await Qe(),(location.hash===`#offline-pack`||new URLSearchParams(location.search).get(`focus`)===`offline`)&&document.getElementById(`td-offline-pack`)?.scrollIntoView({block:`start`}),U=l(()=>{R&&$()},3e4)})().catch(e=>{m.innerHTML=`<div class="td-card">⚠️ 加载失败：${w(e.message)}</div>`});return s(window,`beforeunload`,()=>{U&&clearInterval(U)}),{ready:Promise.resolve($e===void 0?void 0:$e),dispose(){if(!n){n=!0;for(let e of o)try{clearInterval(e)}catch{}o.clear();for(let e of a.splice(0))try{e()}catch{}}}}}var Z=X();n({nav:!0,icp:!0,ready:Z.ready,containerSelector:`#today-app`}),t();