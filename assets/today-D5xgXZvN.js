import{c as e,l as t,t as n}from"./app-chrome-DKibF7HC.js";import{n as r,t as i}from"./regions-B1YHvA7W.js";import{A as a,N as o,O as s,S as c,T as l,i as u,k as d,n as f,r as p,z as m}from"./local-db-Cj95DDxP.js";import{d as h,l as g,o as _,u as v}from"./auth-session-CJzJMdg2.js";import{n as y}from"./coords-BQvKtewE.js";import{t as b}from"./place-directory-3taUgUJX.js";import{t as x}from"./basemap-catalog-BgNjKOfO.js";import{i as ee,n as S}from"./tile-store-hiVDa53Z.js";import{C as te,h as C,u as w}from"./native-offline-service-DtU3olp9.js";import{t as T}from"./download-N_G8_O6T.js";import{t as ne}from"./data-safety-CqSD_NnH.js";import{E as re,S as ie,T as ae,_ as E,a as oe,c as D,m as se,n as ce,o as le,r as ue,s as de,t as fe,u as pe,v as O,w as me,x as he,y as k}from"./execution-AhjAAex-.js";import{T as A,d as ge,f as _e,n as j,o as ve,p as M,r as N,t as P,u as F}from"./sync-rules-BrXvsRnK.js";import{o as ye,r as I,s as L}from"./tile-grid-BsD3xyf1.js";import{n as be,t as R}from"./today-pick-DFcPyAy9.js";var z=e=>String(e??``).replace(/[<>&'"]/g,e=>({"<":`&lt;`,">":`&gt;`,"&":`&amp;`,"'":`&apos;`,'"':`&quot;`})[e]),B=e=>String(e??``).replace(/\|/g,`\\|`),xe=(e,t)=>(e instanceof Map?e.get(t):(e||{})[t])||null,V=e=>e&&Number.isFinite(e.lat)&&Number.isFinite(e.lon),H=(e,t)=>e?.name||t?.placeNameSnapshot||t?.refId||`未命名`;function U(e,t,{options:n={}}={}){return(e?.days||[]).map((e,r)=>{let i=ue(e),a=E({day:e,items:i,places:t||null,options:n}),o=new Map(a.timeline.map(e=>[e.itemId,e]));return{day:e,dayIndex:r,rows:i.map(e=>{let n=e.refId?xe(t,e.refId):null,r=o.get(e.id);return r?{...r,item:e,point:n}:{itemId:e.id,placeId:n?.id||null,name:n?.name||e.placeNameSnapshot||e.id,arrive:null,start:null,end:null,duration:Number.isFinite(e.estimatedDuration)?e.estimatedDuration:n?.estimatedDuration??null,transitMinutes:0,mode:`none`,transitSource:`none`,transitSourceKind:`none`,calendar:`unknown`,unscheduled:!0,item:e,point:n}}),result:a}})}function Se(e,t,{options:n={}}={}){let r=[];return U(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let i=[];n.forEach(n=>{if(!V(n.point))return;let a=[n.point.lon,n.point.lat];i.push(a),r.push({type:`Feature`,geometry:{type:`Point`,coordinates:a},properties:{kind:`visit`,day:t+1,date:e.date||``,name:H(n.point,n.item),arrive:Number.isFinite(n.arrive)?O(n.arrive):``,duration:n.duration??null,status:n.item?.plannedStatus||`planned`}})}),i.length>=2&&r.push({type:`Feature`,geometry:{type:`LineString`,coordinates:i},properties:{kind:`day-route`,day:t+1,date:e.date||``}})}),{type:`FeatureCollection`,features:r}}function Ce(e,t,{options:n={},now:r=()=>Date.now()}={}){let i=[],a=[];return U(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let r=[];n.forEach(n=>{if(!V(n.point))return;let a=z(H(n.point,n.item)),o=z(`第 ${t+1} 天${e.date?` ${e.date}`:``}${Number.isFinite(n.arrive)?` · 计划 ${O(n.arrive)} 到达`:``}`);i.push(`  <wpt lat="${n.point.lat}" lon="${n.point.lon}"><name>${a}</name><desc>${o}</desc></wpt>`),r.push(`    <trkpt lat="${n.point.lat}" lon="${n.point.lon}"><name>${a}</name></trkpt>`)}),r.length&&a.push(`  <trk><name>${z(`第 ${t+1} 天${e.date?` ${e.date}`:``}`)}</name>\n  <trkseg>\n${r.join(`
`)}\n  </trkseg></trk>`)}),`<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="niuma-travel" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${z(e?.title||`行程`)}</name><time>${new Date(r()).toISOString()}</time></metadata>
${i.join(`
`)}
${a.join(`
`)}
</gpx>
`}function we(e,t,{options:n={}}={}){let r=[];return U(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{let i=[];n.forEach(e=>{V(e.point)&&(i.push(`${e.point.lon},${e.point.lat},0`),r.push(`    <Placemark><name>${z(H(e.point,e.item))}</name><description>${z(`第 ${t+1} 天 · ${Number.isFinite(e.arrive)?O(e.arrive):``}`)}</description><Point><coordinates>${e.point.lon},${e.point.lat},0</coordinates></Point></Placemark>`))}),i.length>=2&&r.push(`    <Placemark><name>${z(`第 ${t+1} 天动线`)}</name><LineString><coordinates>${i.join(` `)}</coordinates></LineString></Placemark>`)}),`<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${z(e?.title||`行程`)}</name>
${r.join(`
`)}
  </Document>
</kml>
`}function Te(e,t,{options:n={}}={}){let r=[`# ${e?.title||`行程`} · 点位摘要`,``];return U(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n})=>{r.push(`## 第 ${t+1} 天${e.date?`（${e.date}）`:``}`),n.forEach(e=>{if(!e.item)return;let t=H(e.point,e.item),n=Number.isFinite(e.arrive)?`${O(e.arrive)}–${O(e.end)}`:`待定`,i=[`**${t}**`,n,`停留 ${e.duration} 分钟`];e.point?.openCalendar===`unknown`&&i.push(`⚠️ 开放时间待核`),e.point?.ticket===`unknown`&&i.push(`⚠️ 门票待核`),e.point?.note&&i.push(`备注：${e.point.note}`),e.item.notes&&i.push(`我的备注：${e.item.notes}`),r.push(`- `+i.map(B).join(` · `))}),e.note&&r.push(`> 💡 ${e.note}`),r.push(``)}),r.join(`
`)}function Ee(e,t,{options:n={},tasks:r=[],emergency:i=``}={}){let a=[`# ${e?.title||`行程`} · 离线核验清单`,``];if(a.push(`导出时间：${new Date().toISOString().slice(0,16).replace(`T`,` `)}（离线可用）`,``),U(e,t,{options:n}).forEach(({day:e,dayIndex:t,rows:n,result:r})=>{a.push(`## 第 ${t+1} 天${e.date?`（${e.date}）`:``}`),n.length||a.push(`（空）`),n.forEach(e=>{if(!e.item)return;let t=e.item.plannedStatus===`done`?`[x]`:e.item.plannedStatus===`skipped`?`[-]`:`[ ]`,n=Number.isFinite(e.arrive)?`${O(e.arrive)}–${O(e.end)}`:`—`,r=[];e.calendar===`unknown`&&r.push(`开放时间待核`),e.transitSourceKind===`model-estimate`&&r.push(`交通为估算`),a.push(`- ${t} ${n} ${B(H(e.point,e.item))}${r.length?`（${r.join(`，`)}）`:``}`)}),r?.stats&&a.push(`> 预计停留 ${(r.stats.dwellMinutes/60).toFixed(1)}h · 通行 ${r.stats.transitMinutes}m${r.stats.unknownHours?` · ${r.stats.unknownHours} 处开放时间待核`:``}`),e.note&&a.push(`> 💡 ${e.note}`),a.push(``)}),r.length){a.push(`## 出发前核验任务（按影响排序）`,``);let e={high:`🔴 高`,medium:`🟡 中`,low:`⚪ 低`};r.forEach(t=>a.push(`- [ ] ${e[t.impact]||t.impact} ${B(t.question)}`)),a.push(``)}let o=[e?.notes,i].filter(e=>typeof e==`string`&&e.trim());return o.length&&(a.push(`## 紧急与备注`,``),o.forEach(e=>a.push(e.trim(),``))),a.join(`
`)}var De=1500,W=6371.0088,G=e=>e*Math.PI/180;function Oe(e,t){let n=G(t.lat-e.lat),r=G(t.lon-e.lon),i=Math.sin(n/2)**2+Math.cos(G(e.lat))*Math.cos(G(t.lat))*Math.sin(r/2)**2;return 2*W*Math.asin(Math.min(1,Math.sqrt(i)))}function ke(e){return e&&(e.granted||e.persisted)?{budget:De,maxZoom:14,warning:``}:{budget:300,maxZoom:12,warning:`未获浏览器持久化存储授权，已自动降级为小包（最多 300 块、最高 12 级）；清理浏览数据或空间不足时可能被回收`}}function Ae(e,t,n){let r=2**Math.max(0,Math.min(20,Math.floor(Number(n)||0))),i=Math.max(-180,Math.min(180,Number(e))),a=Math.max(-85.05112878,Math.min(85.05112878,Number(t))),o=(i+180)/360*r,s=Math.sin(G(a)),c=(.5-Math.log((1+s)/(1-s))/(4*Math.PI))*r;return{x:Math.floor(o),y:Math.floor(c),fx:o,fy:c}}function je(e){if(!e||typeof e!=`object`)return null;let t=Number(e.lat),n=Number(e.lon===void 0?e.lng:e.lon);return!Number.isFinite(t)||!Number.isFinite(n)||Math.abs(t)>90||Math.abs(n)>180?null:{lat:t,lon:n,group:e.group===void 0?``:String(e.group)}}var K=[`tdt`,`osm-de`,`amap`,`tencent`],Me={tdt:`天地图（含中文注记双层）`,"osm-de":`OpenStreetMap（OSM-DE）`,amap:`高德地图（中文）`,tencent:`腾讯地图（中文）`},q={tdt:`tianditu`,"osm-de":`osm`,amap:`amap`,tencent:`tencent`};function Ne(e=[],{source:t=`tdt`,minZoom:n=6,maxZoom:r=14,budget:i=1200}={}){let a=K.includes(t)?t:`tdt`,o=q[a],s=x(o),c=Math.max(0,Math.min(18,Math.floor(Number(n)||0))),l=Math.max(c,Math.min(s.maxNativeZoom||16,Math.floor(Number(r)||c))),u=Math.max(s.layers.length,Math.floor(Number(i)||0)),d=(Array.isArray(e)?e:[]).map(je).filter(Boolean).map(e=>{let[t,n]=s.datum===`gcj02`?y(e.lat,e.lon):[e.lat,e.lon];return{lat:t,lon:n,group:e.group}}),f=[];for(let e=c;e<=l;e++){let t=new Set;for(let n of d){let{x:r,y:i}=Ae(n.lon,n.lat,e);for(let e=-1;e<=1;e++)for(let n=-1;n<=1;n++)t.add(`${r+e},${i+n}`)}let n=[],r=new Set(t),i=(e,t)=>{let i=`${e},${t}`;r.has(i)||(r.add(i),n.push([e,t]))},a=d.map(t=>Ae(t.lon,t.lat,e));for(let e=1;e<d.length;e++){let t=d[e-1],n=d[e],r=t.group&&n.group&&t.group===n.group;if(!r&&(!t.group||!n.group)&&Oe(t,n)>150||!r&&t.group!==n.group)continue;let o=a[e-1],s=a[e],c=Math.hypot(s.fx-o.fx,s.fy-o.fy),l=Math.min(300,Math.max(1,Math.ceil(c/.5)));for(let e=1;e<=l;e++){let t=e/l;i(Math.floor(o.fx+(s.fx-o.fx)*t),Math.floor(o.fy+(s.fy-o.fy)*t))}}for(let[e,t]of n)for(let i=-1;i<=1;i++)for(let a=-1;a<=1;a++){let o=`${e+i},${t+a}`;r.has(o)||(r.add(o),n.push([e+i,t+a]))}let o=[...t].map(e=>e.split(`,`).map(Number)).concat(n);for(let[t,n]of o)f.push({z:e,x:t,y:n})}let p=Math.max(1,Math.floor(u/s.layers.length)),m=f.slice(0,p),h=new Set(m.map(e=>`${e.z}:${e.x}:${e.y}`)),g=m.filter((e,t)=>{let n=`${e.z}:${e.x}:${e.y}`;return h.has(n)?(h.delete(n),!0):!1}),_=s.layers.map(e=>({layerKey:e.layerKey,tms:!!e.tms,subdomains:e.subdomains||null,downloadTemplate:L(e)})),v=[],b=0;for(let e of g)for(let t of _){let n=ye(t.downloadTemplate,{layerKey:t.layerKey,subdomains:t.subdomains,z:e.z,x:e.x,yXyz:e.y,seq:b++});v.push({layerKey:t.layerKey,z:e.z,x:e.x,y:e.y,url:n})}let ee=I(g),S=0;for(let e of g)e.z>S&&(S=e.z);return{source:a,providerId:s.providerId,provider:s.providerId,datum:s.datum,minZ:c,maxZ:l,maxZoomIncluded:S,cells:g.length,layers:_.map(e=>e.layerKey),packLayers:_,runs:ee,items:v,totalTiles:v.length,totalCandidateCount:f.length,truncated:g.length<f.length}}var J=`today-trip-create-sheet`,Y=`today-trip-manage-sheet`,X=`tdm-pt-dl-shared`,Z=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),Q=e=>JSON.parse(JSON.stringify(e));function Pe({store:e,points:n=[],routes:r=[],getCurrent:i=()=>null,getMatrix:c=()=>null,getFacts:u=()=>null,onPickTrip:f,onRefreshCurrent:p,onToast:h,doc:g=document}={}){let v=t(g),y=e=>{h&&h(e)},b=(n||[]).filter(e=>e&&e.id&&!e.pending&&Number.isFinite(e.lat)),x=b.filter(e=>!R(e)),ee=new Map(b.map(e=>[e.id,e])),S=new Map(x.map(e=>[e.name,e])),te=(()=>{let e=[];for(let t of r||[])t&&t.city&&!e.includes(t.city)&&e.push(t.city);let t=new Set(e);for(let e of x)e.city&&t.add(e.city);return[...e,...[...t].filter(t=>!e.includes(t)).sort()]})(),C=[],w=null;function T(){let e=typeof navigator>`u`||navigator.onLine!==!1;return P({online:e,loggedIn:!!_()})}function ne({title:e,city:t,nDays:n,startDate:i,mode:d}){if(d===`rule`){let a=se({city:t,date:i||``,days:n,interests:[]},{pts:x,rts:r||[],matrix:c&&c()||null,facts:u&&u()||null}),o=l({plans:[a],points:b}),s=o.trips&&o.trips[0];if(s&&Array.isArray(s.days)&&s.days.length)return A({...s,status:`planned`},{title:e||s.title})}let f=!!i,p=[];for(let e=0;e<n;e+=1)p.push(a({index:e+1,date:f?s(i,e):``,city:t,note:``}));return o({title:e||`我的旅行`,status:`planned`,startDate:f?i:``,endDate:f?s(i,n-1):``,dateMode:f?`fixed`:`relative`,days:p,cities:t?[t]:[]})}async function re(t,n){let r=T();if(!r.allowed)return y(r.reason),null;let i=m(t);if(!i.ok)return y(`行程校验未通过：`+(i.errors&&i.errors[0]&&(i.errors[0].message||i.errors[0].code)||`请检查参数`)),null;let a=d({tripId:t.id,kind:n.kind||`generate`,summary:n.text||`新建行程`}),o=await e.applyExecution({trip:t,event:a});return!o||!o.ok?(y(`保存失败：`+(o&&o.errors&&o.errors[0]&&(o.errors[0].message||o.errors[0].code)||`存储冲突或不可用`)),null):o.trip||t}function ie(e,t){let n=g.createElement(`div`);return n.className=`tdm-sheet ov-panel-root`,n.setAttribute(`role`,`dialog`),n.setAttribute(`aria-modal`,`true`),n.setAttribute(`aria-label`,t),n.innerHTML=`
      <div class="tdm-head">
        <strong class="tdm-title">${Z(t)}</strong>
        <button type="button" class="tdm-close" data-tdm-close aria-label="关闭">×</button>
      </div>
      <div class="tdm-body"></div>`,n.querySelector(`[data-tdm-close]`).onclick=()=>v.close(e,`close`),n}function ae({city:e=``,title:t=``}={}){v.isOpen(J)&&v.close(J,`replace`),v.isOpen(Y)&&v.close(Y,`open-create`);let n=ie(J,`新建行程`),r=e||te[0]||``,i=T();n.querySelector(`.tdm-body`).innerHTML=`
      ${i.allowed?``:`<div class="tdm-offline-note">${Z(i.reason)}</div>`}
      <label class="tdm-label">行程名称
        <input id="tdm-title" class="tdm-input" type="text" maxlength="60" value="${Z(t||(r?`${r}之旅`:`我的旅行`))}">
      </label>
      <div class="tdm-grid-2">
        <label class="tdm-label">主城市
          <select id="tdm-city" class="tdm-input">${te.map(e=>`<option value="${Z(e)}"${e===r?` selected`:``}>${Z(e)}</option>`).join(``)}</select>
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
      </div>`;let a=n.querySelector(`#tdm-city`),o=()=>{let e=a.value,t=x.filter(t=>t.city===e).length;n.querySelector(`#tdm-pool-hint`).textContent=`候选游览点位 ${t} 个（已自动排除纯地铁/火车站与住宿节点）。`;let r=n.querySelector(`#tdm-title`);r&&!r.dataset.touched&&(r.value=e?`${e}之旅`:`我的旅行`)};n.querySelector(`#tdm-title`).oninput=e=>{e.target.dataset.touched=`1`},a.onchange=o,o();let s=n.querySelector(`[data-tdm-submit]`);return s.onclick=async()=>{if(s.disabled)return;let e=n.querySelector(`#tdm-title`).value.trim()||`我的旅行`,t=a.value,r=Math.max(1,Math.min(7,Number(n.querySelector(`#tdm-days`).value)||1)),i=n.querySelector(`#tdm-date`).value||``,o=n.querySelector(`#tdm-mode`).value;s.disabled=!0;try{y(`正在按规则引擎生成可行行程…`);let n=ne({title:e,city:t,nDays:r,startDate:i,mode:o}),a=await re(n,{kind:`generate`,text:`今日页新建行程「${n.title}」（${o===`rule`?`规则排程`:`空白框架`}）`});if(!a){s.disabled=!1;return}v.close(J,`created`),y(`已生成「${a.title}」（${a.days.length} 天），开始执行`),f&&await f(a.id)}catch(e){y(`新建失败：`+(e&&e.message||`未知错误`)),s.disabled=!1}},v.open({id:J,modal:!0,el:n}),n}async function E(t,n,r,i){let a=await e.getTrip(t).catch(()=>null);if(!a)return y(`该行程已不存在`),null;let o=n(a);if(!m(o).ok)return y(`修改未通过校验，已保持原样`),null;let s=e=>{let{revision:t,updatedAt:n,serverRevision:r,...i}=e;return i};if(JSON.stringify(s(o))===JSON.stringify(s(a)))return a;C.push({tripId:t,snapshot:Q(a)}),C.length>20&&C.shift();let c=d({tripId:t,kind:r||`edit`,summary:i||`编辑行程`}),l=await e.applyExecution({trip:o,event:c}).catch(e=>({ok:!1,errors:[{message:e&&e.message}]}));return!l||!l.ok?(C.pop(),y(`保存失败：`+(l&&l.errors&&l.errors[0]&&(l.errors[0].message||l.errors[0].code)||`已在别处更新，请重试`)),null):(p&&await p(),l.trip||o)}function oe(){if(v.isOpen(J)&&v.close(J,`open-manage`),v.isOpen(Y))return v.close(Y,`toggle`),Promise.resolve();let t=ie(Y,`行程管理`),n=i();w=n?n.id:w,v.open({id:Y,modal:!0,el:t});let r=t.querySelector(`.tdm-body`);return r.onclick=async n=>{let a=n.target&&n.target.closest?n.target.closest(`[data-tdm-act]`):null;if(!a||a.disabled)return;let o=a.getAttribute(`data-tdm-act`),s=a.getAttribute(`data-id`)||``,c=Number(a.getAttribute(`data-day`))||0,l=a.getAttribute(`data-item`)||``;if(o===`new`){ae({});return}if(o===`undo`){let n=C.pop();if(!n){y(`没有可撤销的操作`);return}a.disabled=!0;let r=await e.getTrip(n.tripId);if(r){let t={...n.snapshot,revision:r.revision},i=d({tripId:n.tripId,kind:`undo`,summary:`撤销上一次行程修改`});(await e.applyExecution({trip:t,event:i})).ok?(p&&await p(),y(`已撤销上一步`)):y(`撤销失败：行程已在别处更新`)}await D(t);return}if(o===`expand`){w=w===s?``:s,await D(t);return}if(o===`exec`){v.close(Y,`pick`),f&&await f(s);return}if(o===`rename`){let e=r.querySelector(`[data-tdm-rename-val="${s}"]`),n=e?e.value.trim():``;if(!n){y(`名称不能为空`);return}a.disabled=!0,await E(s,e=>A(e,{title:n}),`edit`,`行程改名为「${n}」`),await D(t);return}if(o===`dup`){let n=T();if(!n.allowed){y(n.reason);return}a.disabled=!0;let r=await e.getTrip(s);if(r){let e=ve(r);delete e.serverRevision;let t=await re(e,{kind:`edit`,text:`复制行程「${r.title}」`});t&&(w=t.id,p&&await p(),y(`已复制为新行程`))}await D(t);return}if(o===`del`){let n=await e.getTrip(s);if(!globalThis.confirm(`删除行程「${n?n.title:``}」？已产生的打卡记录会保留。`))return;a.disabled=!0,await e.deleteTrip(s),w===s&&(w=``);let r=i();r&&r.id===s&&f?await f(null):p&&await p(),y(`已删除行程`),await D(t);return}if(o===`add-place`){let e=r.querySelector(`[data-tdm-pt-input="${s}"]`)?.value.trim()||``,n=S.get(e)||b.find(t=>t.name===e)||b.find(t=>t.id===e);if(!n){y(`请从下拉列表选择有效点位名称`);return}let i=Number(r.querySelector(`[data-tdm-add-day="${s}"]`)?.value||0)||0;a.disabled=!0,await E(s,e=>N(e,n,{dayIndex:Math.min(i,e.days.length-1)}),`edit`,`加入点位「${n.name}」`)&&y(`已加入「${n.name}」（可在对应天明细查看）`),await D(t);return}if(o===`del-item`){await E(s,e=>M(e,l),`edit`,`移除行程中的一个条目`),await D(t);return}if(o===`up-item`||o===`down-item`){await E(s,e=>ge(e,l,o===`up-item`?-1:1),`reorder`,`调整当天条目顺序`),await D(t);return}if(o===`add-day`){await E(s,e=>j(e),`move`,`行程末尾增加一天`),await D(t);return}if(o===`del-day`){if(!globalThis.confirm(`删掉这一天？（这一天的点位会自动并入相邻天，不会丢失点位）`))return;await E(s,e=>_e(e,c),`move`,`删除第 ${c+1} 天并合并点位`),await D(t);return}},r.onchange=async e=>{let n=e.target&&e.target.closest?e.target.closest(`[data-tdm-move-day]`):null;if(!n)return;let r=n.getAttribute(`data-tdm-move-day`),i=n.getAttribute(`data-item`)||``,a=Number(n.value)||0;await E(r,e=>F(e,i,a),`move`,`将条目移到第 ${a+1} 天`),await D(t)},D(t),Promise.resolve(t)}async function D(t){if(!t||!t.isConnected)return;let n=t.querySelector(`.tdm-body`);if(!n)return;let r=await e.listTrips().catch(()=>[]),a=i();(w===null||w&&!r.some(e=>e.id===w))&&(w=a?a.id:r[0]?r[0].id:``);let o=T(),s=typeof navigator>`u`||navigator.onLine!==!1,c=r.map(e=>{let t=e.id===w,n=a&&a.id===e.id,r=`<div class="tdm-trip-head">
          <div class="tdm-trip-info">
            <strong>${Z(e.title)}</strong>
            <span class="tdm-hint">${e.days.length} 天 · ${e.dateMode===`fixed`&&e.startDate?`${Z(e.startDate)} 至 ${Z(e.endDate)}`:`无固定日期`}${n?` · 当前执行中`:``}</span>
          </div>
          <div class="tdm-row-btns">
            <button type="button" class="td-btn" data-tdm-act="expand" data-id="${Z(e.id)}">${t?`收起`:`编辑内容`}</button>
            <button type="button" class="td-btn primary" data-tdm-act="exec" data-id="${Z(e.id)}">执行</button>
          </div>
        </div>`;if(!t)return`<div class="tdm-card tdm-trip-block">${r}
          <div class="tdm-row-btns tdm-sub-btns">
            <button type="button" class="td-btn" data-tdm-act="dup" data-id="${Z(e.id)}"${o.allowed?``:` disabled`}>复制</button>
            <button type="button" class="td-btn" data-tdm-act="del" data-id="${Z(e.id)}">删除</button>
          </div></div>`;let i=e.days.map((t,n)=>`<div class="tdm-day-box">
          <div class="tdm-day-head">
            <span class="tdm-day-title">第 ${n+1} 天${t.date?` · ${Z(t.date)}`:``}（${t.items.length} 项）</span>
            <div class="tdm-mini-btns">
              ${e.days.length>1?`<button type="button" class="tdm-mini-btn" data-tdm-act="del-day" data-id="${Z(e.id)}" data-day="${n}" title="删除此天（点位并入相邻天）">删天</button>`:``}
            </div>
          </div>
          ${t.items.length?t.items.map((r,i)=>{let a=r.refId?ee.get(r.refId):null,o=a&&a.name||r.placeNameSnapshot||r.type||`条目`;return`<div class="tdm-item-row">
              <div class="tdm-item-name"><span class="tdm-item-idx">${i+1}.</span> ${Z(o)}<span class="tdm-hint">${r.estimatedDuration?` · ${r.estimatedDuration}分`:``}</span></div>
              <div class="tdm-item-ops">
                <button type="button" class="tdm-mini-btn" data-tdm-act="up-item" data-id="${Z(e.id)}" data-item="${Z(r.id)}" aria-label="上移" title="上移"${i===0?` disabled`:``}>↑</button>
                <button type="button" class="tdm-mini-btn" data-tdm-act="down-item" data-id="${Z(e.id)}" data-item="${Z(r.id)}" aria-label="下移" title="下移"${i===t.items.length-1?` disabled`:``}>↓</button>
                <select class="tdm-mini-sel" data-tdm-move-day="${Z(e.id)}" data-item="${Z(r.id)}" aria-label="移到第几天">
                  ${e.days.map((e,t)=>`<option value="${t}"${t===n?` selected`:``}>到第${t+1}天</option>`).join(``)}
                </select>
                <button type="button" class="tdm-mini-btn is-del" data-tdm-act="del-item" data-id="${Z(e.id)}" data-item="${Z(r.id)}" aria-label="删除条目">删</button>
              </div>
            </div>`}).join(``):`<div class="tdm-hint">这一天还没有点位，可在下方「加入」里添加。</div>`}
        </div>`).join(``);return`<div class="tdm-card tdm-trip-block">
        ${r}
        <div class="tdm-detail">
          <div class="tdm-rename-row">
            <input class="tdm-input" type="text" maxlength="60" value="${Z(e.title)}" data-tdm-rename-val="${Z(e.id)}" aria-label="行程新名称">
            <button type="button" class="td-btn" data-tdm-act="rename" data-id="${Z(e.id)}">改名</button>
          </div>
          <div class="tdm-add-box">
            <div class="tdm-sub-title">加入点位到这一天</div>
            <div class="tdm-grid-add">
              <select class="tdm-input" data-tdm-add-day="${Z(e.id)}" aria-label="选择第几天">
                ${e.days.map((e,t)=>`<option value="${t}">第 ${t+1} 天</option>`).join(``)}
              </select>
              <input class="tdm-input" type="text" list="${X}" data-tdm-pt-input="${Z(e.id)}" placeholder="输入点位名称，如 红场" autocomplete="off">
              <button type="button" class="td-btn primary" data-tdm-act="add-place" data-id="${Z(e.id)}">加入</button>
            </div>
          </div>
          ${i}
          <div class="tdm-row-btns">
            <button type="button" class="td-btn" data-tdm-act="add-day" data-id="${Z(e.id)}">末尾加一天</button>
            <button type="button" class="td-btn" data-tdm-act="dup" data-id="${Z(e.id)}"${o.allowed?``:` disabled`}>复制行程</button>
            <button type="button" class="td-btn" data-tdm-act="del" data-id="${Z(e.id)}">删除行程</button>
          </div>
        </div>
      </div>`}).join(``);n.innerHTML=`
      <datalist id="${X}">${x.map(e=>`<option value="${Z(e.name)}">${Z(e.city)}</option>`).join(``)}</datalist>
      <div class="tdm-top-bar">
        <button type="button" class="td-btn primary" data-tdm-act="new"${o.allowed?``:` disabled`}>+ 新建行程</button>
        <button type="button" class="td-btn" data-tdm-act="undo"${C.length?``:` disabled`}>撤销${C.length?`(${C.length})`:``}</button>
        <a class="td-btn tdm-link-btn" href="./plan.html">时间轴高级编辑 ›</a>
      </div>
      ${!o.allowed&&!s?`<div class="tdm-hint">当前离线：可继续微调已有行程内容（加/删点位、改顺序），新建与复制联网后可用。</div>`:``}
      <div class="tdm-hint">点任意行程右侧「编辑内容」可直接加/删点位、调顺序、跨天移动；每次修改自动记录到下方变更日志，可撤销。</div>
      <div class="tdm-list-col">${c||`<div class="tdm-card tdm-hint">还没有行程，点上方「+ 新建行程」一键生成。</div>`}</div>`}function ce(){v.isOpen(J)&&v.close(J,`dispose`),v.isOpen(Y)&&v.close(Y,`dispose`)}return{openCreate:ae,openManage:oe,closeAll:ce,dispose:ce}}function Fe(e=null,t={}){let n=!1,a=[],o=new Set,s=(e,t,n,r)=>{e&&typeof e.addEventListener==`function`&&(e.addEventListener(t,n,r),a.push(()=>{try{e.removeEventListener(t,n,r)}catch{}}))},l=(e,t)=>{let n=setInterval(e,t);return o.add(n),n},d=(e,t,...n)=>{if(!e||typeof e[t]!=`function`)return null;let r=e[t](...n);return typeof r==`function`&&a.push(r),r},m=e||document.getElementById(`today-app`),y=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),x=e=>String(e).padStart(2,`0`),E=()=>{let e=new Date;return`${e.getFullYear()}-${x(e.getMonth()+1)}-${x(e.getDate())}`},se=()=>{let e=new Date;return e.getHours()*60+e.getMinutes()},ue=()=>{let e=new Date;return`${x(e.getHours())}:${x(e.getMinutes())}`},O=e=>{let t=new Date(e);return`${x(t.getMonth()+1)}-${x(t.getDate())} ${x(t.getHours())}:${x(t.getMinutes())}`},A=e=>{let t=e<0?`−`:``,n=Math.abs(e);return n>=60?`${t}${Math.floor(n/60)}h${n%60?x(n%60):``}`:`${t}${n}m`},ge={empty:`今天没有排程条目`,feasible:`✅ 结构可行，证据充分`,conditional:`⚠️ 条件式可排（仍有待核事实或估算段）`,unmodeled:`⚠️ 含长途未建模段（需自行安排航班/长距离交通）`,infeasible:`⛔ 存在硬冲突，建议回编辑器调整`},_e={generate:`🛠`,edit:`✏️`,reorder:`🔀`,move:`📦`,resize:`⏱`,trim:`✂️`,repair:`🧰`,replace:`🔁`,complete:`✅`,skip:`⏭`,arrive:`📍`,undo:`↶`,import:`📥`,note:`📝`},j=null,ve=[],M=null,N=``,P=new Map,F=null,ye=null,I=[],L=null,R=0,z=[],B=[],xe=[],V=null;function H(e){let t=document.querySelector(`.td-toast`);t||(t=document.createElement(`div`),t.className=`td-toast`,document.body.appendChild(t)),t.textContent=e,t.classList.add(`show`),clearTimeout(H._t),H._t=setTimeout(()=>t.classList.remove(`show`),2200)}function U(e){if(!e)return``;for(let t of e.items){if(t.type===`note`||t.type===`task`||t.plannedStatus===`skipped`)continue;let e=t.refId?P.get(t.refId):null;if(e&&typeof e.region==`string`&&e.region)return e.region}return``}function De(e){let t=U(L.days[e]);if(!t)return``;for(let n=e-1;n>=0;--n){let e=U(L.days[n]);if(e)return e===t?``:e}return``}let W=new Map,G=new Map;async function Oe(){if(!j){G=new Map;return}let e=await j.listLegs().catch(()=>[]);G=he(e,{userId:(_()||{}).id||`guest`,allowUntaggedUser:!0})}function Ae(e){return{start:e.startTime,end:e.endTime,transportMode:e.transportMode||`transit`,matrix:ye,prior:G,entryRegion:De(R),regionNames:je()}}function je(){let e={};if(F&&F.byId)for(let[t,n]of F.byId)e[t]=n.name||t;return e}function q(){let e=L.days[R];return{day:e,state:ce({trip:L,day:e,visits:z,places:P,options:Ae(e),nowMinutes:se()})}}function J(e){return e.item&&e.item.refId?P.get(e.item.refId):null}function Y(e){return!e||!Number.isFinite(e.lat)?``:`https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lon}#map=18/${e.lat}/${e.lon}`}let X=e=>J(e)?.name||e.item?.placeNameSnapshot||e.name||`未命名`;function Z(e){let t=[];e.calendar===`unknown`&&e.placeId&&t.push(`<span class="td-flag unknown">开放时间待核</span>`),e.unmodeled&&t.push(`<span class="td-flag estimate">✈️ 长途未建模（需自行安排航班/长距离交通）</span>`),e.transitSourceKind===`model-estimate`&&e.transitMinutes>0&&t.push(`<span class="td-flag estimate">交通为估算</span>`),e.transitSourceKind===`third-party-route`&&t.push(`<span class="td-flag">第三方路线</span>`),e.legAdjustment&&t.push(`<span class="td-flag">${y(ie({active:!0,effective:e.legAdjustment.ratio,n:e.legAdjustment.sampleCount}))}</span>`);let n=e.placeId?P.get(e.placeId):null;return n&&!i(n,F)&&t.push(`<span class="td-flag">⛔ 该点位所在板块已隐藏</span>`),t.join(``)}function Q(){if(!L){Ge();return}let{day:e,state:t}=q(),{rows:n,current:r,next:i,bufferMinutes:a,progress:o,result:s}=t,c=s.structural,l=c===`infeasible`?`is-bad`:c===`conditional`||c===`unmodeled`?`is-warn`:``,u=r||i||(o.pending>0?n.find(e=>e.status===`pending`):null),d=Number.isFinite(a)?`<span class="td-buffer ${a<10?`tight`:`ok`}">${a<0?`已吃紧 ${A(a)}`:`还可缓冲 ${A(a)}`}</span>`:``;m.innerHTML=`
      ${N?`<div class="td-card td-emergency">⚠️ ${y(N)}</div>`:``}
      <div class="td-toolbar">
        <select id="td-trip">${I.map(e=>`<option value="${y(e.id)}" ${e.id===L.id?`selected`:``}>${y(e.title)}</option>`).join(``)}</select>
        <select id="td-day">${L.days.map((e,t)=>`<option value="${t}" ${t===R?`selected`:``}>第 ${t+1} 天${e.date?` ${e.date}`:``}</option>`).join(``)}</select>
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
        <div class="td-verdict ${l}">${y(ge[c]||c)}</div>
        ${s.stats&&s.stats.unknownHours?`<div class="td-muted">${s.stats.unknownHours} 处开放时间待核</div>`:``}
      </div>

      ${u?`
      <div class="td-card td-now">
        <div class="td-label">${r?`正在进行`:i?`下一项`:`计划时间已过 · 可补完成`}</div>
        <div class="td-name">${y(X(u))}</div>
        <div class="td-time">${Number.isFinite(u.arrive)?`${k(u.arrive)}–${k(u.end)}`:`时间待定`} · 停留 ${u.duration??`—`} 分钟${u.transitMinutes?` · 路上约 ${u.transitMinutes} 分钟`:``}</div>
        <div>${Z(u)}</div>
        <div class="td-actions">
          <button class="td-btn primary" data-act="done" data-id="${y(u.itemId)}">✅ 完成</button>
          ${r?``:`<button class="td-btn" data-act="arrive" data-id="${y(u.itemId)}">📍 到达打卡</button>`}
          <button class="td-btn warn" data-act="skip" data-id="${y(u.itemId)}">⏭ 跳过</button>
          ${Y(J(u))?`<a class="td-btn" href="${Y(J(u))}" target="_blank" rel="noopener">🧭 导航</a>`:``}
        </div>
      </div>`:`
      <div class="td-card"><h2>今天全部完成</h2><div class="td-muted">没有待办项了，好好休息。</div></div>`}

      <div class="td-card">
        <h2>📋 今天的时间表</h2>
        ${n.length?n.map(e=>Fe(e,r)).join(``):`<div class="td-muted">（空）</div>`}
      </div>

      ${e.note?`<div class="td-card td-emergency">💡 ${y(e.note)}</div>`:``}
      ${L.notes?`<div class="td-card td-emergency">🚨 ${y(L.notes)}</div>`:``}

      ${Ie()}
      ${Le()}
      ${Re()}
      ${ze()}
    `,et()}function Fe(e,t){let n=e.status===`done`?`is-done`:e.status===`skipped`?`is-skipped`:``,r=t&&t.itemId===e.itemId?`is-current`:``,i=e.unscheduled?`is-unscheduled`:``,a=Number.isFinite(e.arrive)?`${k(e.arrive)}<br>${k(e.end)}`:`待定`,o=e.status===`done`?`✅`:e.status===`skipped`?`⏭`:e.item?.type===`meal`?`🍽`:e.item?.type===`break`?`☕`:`📍`,s=J(e),c=e.status===`pending`&&e.item&&(e.item.type===`visit`||e.item.type===`reservation`||e.item.type===`meal`||e.item.type===`break`);return`
      <div class="td-row ${n} ${r} ${i}">
        <div class="td-time">${a}</div>
        <div class="td-body">
          <div class="td-name">${o} ${y(X(e))}</div>
          <div class="td-sub">${e.transitMinutes?`路上约 ${e.transitMinutes} 分钟 · `:``}停留 ${e.duration??`—`} 分钟 ${Z(e)}</div>
        </div>
        <div class="td-row-actions">
          ${c?`<button class="td-btn" data-act="done" data-id="${y(e.itemId)}">✅</button>
          <button class="td-btn" data-act="skip" data-id="${y(e.itemId)}">⏭</button>`:``}
          ${Y(s)?`<a class="td-btn" href="${Y(s)}" target="_blank" rel="noopener">🧭</a>`:``}
        </div>
      </div>`}function Ie(){let e=pe(L,P,{today:E(),facts:W});if(!e.length)return``;let t={high:`🔴`,medium:`🟡`,low:`⚪`};return`
      <div class="td-card">
        <h2>🧾 出发前核验（${e.length}）</h2>
        ${e.slice(0,12).map(e=>`<div class="td-task"><span class="td-impact">${t[e.impact]||``}</span>${y(e.question)}</div>`).join(``)}
        ${e.length>12?`<div class="td-muted">…共 ${e.length} 条，完整清单见离线包</div>`:``}
      </div>`}function Le(){return B.length?`
      <div class="td-card">
        <h2>🕘 变更日志（最近 ${Math.min(B.length,20)} 条）</h2>
        ${B.slice(0,20).map(e=>`
          <div class="td-event"><span class="td-event-time">${O(e.at)}</span>${_e[e.kind]||`•`} ${y(e.summary||e.kind)}</div>`).join(``)}
      </div>`:``}function Re(){let e=oe(L,{visits:z,legs:xe}),t=e.visits.filter(e=>e.status===`visited`),n=e.legs.filter(e=>Number.isFinite(e.errorMinutes));if(!t.length&&!n.length)return``;let r=e=>{let t=Number.isFinite(e.plannedDuration)?e.plannedDuration:null;return`<div class="td-event"><span class="td-event-time">${y(e.actualStart||`—`)}–${y(e.actualEnd||`—`)}</span>✅ ${y(e.name)}${t===null?``:` · 计划停留 ${t} 分钟`}</div>`},i=e=>{for(let t of L.days){let n=(t.items||[]).find(t=>t.id===e);if(n)return n.placeNameSnapshot||n.type||`条目`}return``};return`
      <div class="td-card">
        <h2>📊 实际 vs 计划</h2>
        ${t.length?t.map(r).join(``):`<div class="td-muted">（还没有完成记录）</div>`}
        ${n.length?`<div class="td-muted" style="margin-top:6px">通行偏差</div>${n.map(e=>{let t=e.errorMinutes,n=t>5?`is-bad`:``,r=i(e.toItemId);return`<div class="td-event ${n}"><span class="td-event-time">${t>0?`+`:``}${t} 分钟</span>🧭 ${r?`去「${y(r)}」`:`路上`}实际 ${e.actualMinutes} 分钟（计划 ${e.plannedMinutes??`—`}）${e.mode?` · ${y(e.mode)}`:``}</div>`}).join(``)}`:``}
        <div class="td-muted" style="margin-top:6px">只报告、不改写原始记录；这些偏差将来会用于校准通行估算。</div>
      </div>`}function ze(){return`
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
        ${w()?`
          <div class="td-muted" style="margin-top:10px">App 离线地图（原生统一瓦片库，支持高德/腾讯/天地图/OSM/Esri 自选范围离线缓存，锁屏继续下载）：</div>
          <div class="td-actions" style="margin-top:6px">
            <button class="td-btn primary" type="button" id="td-open-native-tiles">打开离线地图与缓存表盘</button>
          </div>
          <div class="td-muted" style="margin-top:10px">一键把当前行程走廊打包进同一个原生离线库（含底图与注记，可在上方表盘查看进度与暂停）：</div>
          <div class="td-actions" style="margin-top:6px">
            <select id="td-native-tile-src" class="td-btn" aria-label="行程离线瓦片来源">${K.map(e=>`<option value="${e}"${e===Be()?` selected`:``}>${y(Me[e])}</option>`).join(``)}</select>
            <button class="td-btn" id="td-native-pack-tiles" type="button">打包当前行程瓦片</button>
          </div>
        `:`
          <div class="td-muted" style="margin-top:10px">行程离线地图瓦片（写入本机统一离线瓦片库 IndexedDB，天地图含中文注记层，断网后地图图层直接读取）：</div>
          <div class="td-actions" style="margin-top:6px">
            <select id="td-tile-src" class="td-btn" aria-label="离线瓦片来源">${K.map(e=>`<option value="${e}"${e===Be()?` selected`:``}>${y(Me[e])}</option>`).join(``)}</select>
            <button class="td-btn" id="td-pack-tiles" type="button">打包行程离线地图</button>
          </div>
          <div id="td-tile-status" class="td-muted" style="margin-top:6px">点位周边与当日行程走廊一并打包入本机离线库；断网后在地图页切到对应底图即可离线查看。</div>`}
      </div>`}function Be(){let e=Ve();return e.length?e.filter(e=>e.lon>=73&&e.lon<=135&&e.lat>=18&&e.lat<=54).length*2>=e.length?`tdt`:`osm-de`:`tdt`}function Ve(){if(!L||!Array.isArray(L.days))return[];let e=[];for(let t of L.days){let n=t.id||t.date||String(t.index||``);for(let r of t.items||[]){if(r.type!==`visit`||!r.refId||r.plannedStatus===`skipped`)continue;let t=P.get(r.refId);t&&Number.isFinite(t.lat)&&Number.isFinite(t.lon)&&e.push({lat:t.lat,lon:t.lon,group:n})}}return e}let He=!1;async function Ue(){if(He)return;let e=document.getElementById(`td-tile-status`),t=document.getElementById(`td-pack-tiles`),r=document.getElementById(`td-tile-src`),i=t=>{e&&(e.textContent=t)};if(!L){i(`请先打开一份行程再打包。`);return}let a=Ve();if(!a.length){i(`当前行程没有带坐标的点位，无法打包离线地图。`);return}let o=S();if(!o||o.backendKind===`memory`){i(`当前环境不支持持久化离线存储（IndexedDB 不可用）。`);return}He=!0,t&&(t.disabled=!0);try{let e=r&&K.includes(r.value)?r.value:Be();i(`正在申请持久化存储并计算瓦片清单（含注记层）…`);let t=ke(await c().catch(()=>null)),s=Ne(a,{source:e,budget:t.budget*2,minZoom:6,maxZoom:t.maxZoom});if(!s.items.length){i(`未计算出可打包的瓦片。`);return}let l=s.items.length,u=0,d=0,f=0,p=e=>new Promise(t=>setTimeout(t,e)),m=async()=>{for(;f<l;){if(n)return;let e=s.items[f++];try{let t=await fetch(e.url,{mode:`cors`});if(t&&t.ok){let n=new Uint8Array(await t.arrayBuffer());await o.saveTileBytes(ee(e.layerKey,e.z,e.x,e.y),n)||(d+=1)}else d+=1}catch{d+=1}u+=1,(u%6==0||u===l)&&i(`正在打包离线瓦片：已完成 ${u}/${l} 张${d?`（失败 ${d} 张，重打包可补缺口）`:``}…`),await p(60)}};await Promise.all(Array.from({length:Math.min(4,l)||1},()=>m()));let h=d?`其中 ${d} 张失败，联网后再次打包会自动补齐（已入库的会跳过）。`:`全部成功或已命中本地缓存。`;i(`离线瓦片打包完成：共 ${l} 张（${s.cells} 个网格含注记层，最高 z${s.maxZoomIncluded}）已写入本机离线库。${h}${s.truncated?` 已达预算上限部分低级别已覆盖。`:``}`),H(`行程离线地图已打包入本机瓦片库`)}catch(e){i(`打包中断：`+(e&&e.message||`网络或服务不可用`)+`（已下载部分保留，可重试续传）`)}finally{He=!1,t&&(t.disabled=!1)}}async function We(){if(!L){H(`请先打开一份行程再打包`);return}let e=Ve();if(!e.length){H(`当前行程没有带坐标的点位，无法打包离线地图`);return}let t=document.getElementById(`td-native-tile-src`),n=Ne(e,{source:t&&K.includes(t.value)?t.value:Be(),budget:12e3,minZoom:6,maxZoom:16});if(!n.runs.length||n.error){H(`未计算出可打包的行程瓦片`);return}let r=e.map(e=>e.lon),i=e.map(e=>e.lat),a={name:`行程离线·${(L.title||`当前行程`).slice(0,20)}`,provider:n.providerId,kind:`trip`,minZ:n.minZ,maxZ:n.maxZ,minLon:Math.min(...r),minLat:Math.min(...i),maxLon:Math.max(...r),maxLat:Math.max(...i),runs:n.runs,layers:n.packLayers};try{await te(a),H(`已创建行程离线瓦片包（${n.totalTiles} 张含注记），后台开始下载`),C({map:null,points:[...P.values()],onToast:H})}catch(e){H(`创建行程离线包失败：`+(e&&e.message||``))}}function Ge(){m.innerHTML=`
      ${N?`<div class="td-card td-emergency">⚠️ ${y(N)}</div>`:``}
      <div class="td-card">
        <h2>选择要执行的行程</h2>
        ${I.length?`
          <div class="td-toolbar"><select id="td-trip">${I.map(e=>`<option value="${y(e.id)}">${y(e.title)}（${e.days.length} 天）</option>`).join(``)}</select>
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
      </div>`;let e=document.getElementById(`td-open`);e&&(e.onclick=()=>{let e=document.getElementById(`td-trip`),t=I.find(t=>t.id===e.value);t&&$(t.id)}),m.querySelectorAll(`[data-td-new-trip]`).forEach(e=>{e.onclick=()=>M&&M.openCreate()}),m.querySelectorAll(`[data-td-manage-trip]`).forEach(e=>{e.onclick=()=>M&&M.openManage()})}async function Ke(){I=await j.listTrips()}async function $(e){let t=await j.getTrip(e);if(!t){H(`行程不存在`),await Ke(),L=null,Q();return}L=t,j&&typeof j.setMeta==`function`&&j.setMeta(`today.activeTripId`,e).catch(()=>{});let n=le(t,E());R=n?n.dayIndex:0,await qe(),Q()}async function qe(){if(!L){z=[],B=[],xe=[];return}[z,B,xe]=await Promise.all([j.listVisits({tripId:L.id}),j.listEvents({tripId:L.id}),j.listLegs({tripId:L.id})]),await Oe()}async function Je(){if(!L)return;let e=await j.getTrip(L.id);e&&(L=e),await qe(),Q()}async function Ye(e,t){if(!e.ok)return H(e.error||`操作失败`),!1;let n;try{n=await j.applyExecution({trip:e.trip,visit:e.visit||null,event:e.event||null,leg:e.leg||null})}catch(e){return H(`保存失败：`+(e&&e.message||`浏览器存储不可用`)),!1}return n.ok?(n.trip&&(L=n.trip),await qe(),Q(),t&&H(t),!0):(n.code===`revision-conflict`?(H(`行程已在别处更新，已刷新`),await Je()):H(`保存失败：`+(n.errors&&n.errors[0]&&n.errors[0].message||`未知错误`)),!1)}async function Xe(e){let t=q().state.rows.find(t=>t.itemId===e);await Ye(fe(L,e,{at:Date.now(),actualEnd:ue(),existingVisits:z}),`已完成「${t?X(t):``}」`)}async function Ze(e){let t=prompt(`跳过原因（可留空）：`,``);if(t===null)return;let n=q().state.rows.find(t=>t.itemId===e);await Ye(D(L,e,{reason:t,at:Date.now(),existingVisits:z}),`已跳过「${n?X(n):``}」`)}async function Qe(e){let{day:t,state:n}=q(),r=n.rows.find(t=>t.itemId===e);if(!r)return;let i=Number.isFinite(r.transitMinutes)?r.transitMinutes:null,a=prompt(`到达「${X(r)}」。这段路实际走了几分钟？`,i===null?`15`:String(i));if(a===null)return;let o=Number(a);if(!Number.isFinite(o)||o<0){H(`分钟数无效`);return}let s=n.rows||[],c=s.findIndex(e=>e.itemId===r.itemId),l=c>0?[...s.slice(0,c)].reverse().find(e=>e.placeId):null,u=de(L,t,r.item,{plannedMinutes:i,mode:r.mode,actualMinutes:o,at:Date.now(),fromPlaceId:l?l.placeId:``,toPlaceId:r.placeId||``,fromItemId:l?l.itemId:``,planBasis:r.transitSourceKind===`third-party-route`?`third-party-route`:`model-estimate`,userId:(_()||{}).id||`guest`});await Ye({ok:!0,trip:null,leg:u.leg,event:u.event},`已记录：路上 ${Math.round(o)} 分钟`),await Oe(),Q()}async function $e(e){if(!L)return;let t=E(),n={options:Ae(L.days[R]||{})},r=pe(L,P,{today:t,facts:W});if(e===`json`){let e=await j.exportAll();T(`trip-backup-${t}.json`,JSON.stringify(e,null,2),`application/json`)}else e===`gpx`?T(`trip-${t}.gpx`,Ce(L,P,n),`application/gpx+xml`):e===`kml`?T(`trip-${t}.kml`,we(L,P,n),`application/vnd.google-earth.kml+xml`):e===`geojson`?T(`trip-${t}.geojson`,JSON.stringify(Se(L,P,n),null,2),`application/geo+json`):e===`checklist`?T(`checklist-${t}.md`,Ee(L,P,{...n,tasks:r}),`text/markdown;charset=utf-8`):e===`digest`&&T(`digest-${t}.md`,Te(L,P,n),`text/markdown;charset=utf-8`);H(`已导出`)}function et(){let e=document.getElementById(`td-trip`);e&&(e.onchange=()=>$(e.value));let t=document.getElementById(`td-day`);t&&(t.onchange=()=>{R=Number(t.value)||0,Q()});let n=document.getElementById(`td-new-trip`);n&&(n.onclick=()=>M&&M.openCreate());let r=document.getElementById(`td-manage-trip`);r&&(r.onclick=()=>M&&M.openManage()),m.querySelectorAll(`[data-act]`).forEach(e=>{e.onclick=()=>{let t=e.getAttribute(`data-id`),n=e.getAttribute(`data-act`);n===`done`?Xe(t):n===`skip`?Ze(t):n===`arrive`&&Qe(t)}}),m.querySelectorAll(`[data-dl]`).forEach(e=>{e.onclick=()=>$e(e.getAttribute(`data-dl`))});let i=document.getElementById(`td-pack-tiles`);i&&(i.onclick=()=>{Ue()});let a=document.getElementById(`td-native-pack-tiles`);a&&(a.onclick=()=>{We()});let o=document.getElementById(`td-open-native-tiles`);o&&(o.onclick=()=>{C({map:null,points:[...P.values()],onToast:H})});let s=document.getElementById(`td-native-remind`);s&&(s.onclick=()=>{tt()})}async function tt(){let e=document.getElementById(`td-remind-status`);if(!L){H(`请先打开一份行程`);return}let{day:t,state:n}=q(),r=(n.rows||[]).filter(e=>e.status!==`skipped`&&Number.isFinite(e.start)).map(e=>({itemId:e.itemId,title:X(e),timeHHMM:v(e.start),body:`${t.date||E()} ${v(e.start)} · ${L.title||`今日行程`}`})),i=await h(r,{dateISO:t&&t.date||E()});e&&(e.textContent=i.message),H(i.message)}async function nt(){if(await Ke(),!I.length){L=null,Q();return}let e=j&&typeof j.getMeta==`function`?await j.getMeta(`today.activeTripId`).catch(()=>null):null,t=be(I,e,E());t&&await $(t.id)}let rt=(async()=>{let[e,t,n,i]=await Promise.all([b().getAll(),fetch(`./data/transit-matrix.json`).then(e=>e.ok?e.json():null).catch(()=>null),r(),b().getRoutes().catch(()=>[])]);ve=Array.isArray(i)?i:i&&i.routes||[],F=n;let o=Array.isArray(e)?e:e.points||[];P=new Map(o.map(e=>[e.id,e])),ye=re(t);try{j=await f(),await j.getMeta(`__probe`)}catch{j=await u({driver:p()}),N=`IndexedDB 不可用，本次会话的改动不会被保存`}N||ne({store:j}).catch(()=>{}),M=Pe({store:j,points:o,routes:ve,getCurrent:()=>L,onPickTrip:async e=>{if(await Ke(),!e){L=null,j&&typeof j.setMeta==`function`&&j.setMeta(`today.activeTripId`,null).catch(()=>{}),Q();return}await $(e)},onRefreshCurrent:async()=>{if(await Ke(),!L){Q();return}if(!I.some(e=>e.id===L.id)){L=null,Q();return}await Je()},getMatrix:()=>ye,getFacts:()=>W,onToast:H}),a.push(()=>{M&&=(M.dispose(),null)}),d(j,`subscribe`,e=>{e.origin!==j.clientId&&(e.area===`trips`||e.area===`visits`||e.area===`events`||e.area===`legs`||e.area===`execution`||e.area===`import`)&&Je()}),ae().then(e=>{e&&(W=me(e),Q())}).catch(()=>{}),await nt(),(location.hash===`#offline-pack`||new URLSearchParams(location.search).get(`focus`)===`offline`)&&document.getElementById(`td-offline-pack`)?.scrollIntoView({block:`start`}),V=l(()=>{L&&Q()},3e4)})().catch(e=>{m.innerHTML=`<div class="td-card">⚠️ 加载失败：${y(e.message)}</div>`});return s(window,`beforeunload`,()=>{V&&clearInterval(V)}),{ready:Promise.resolve(rt===void 0?void 0:rt),dispose(){if(!n){n=!0;for(let e of o)try{clearInterval(e)}catch{}o.clear();for(let e of a.splice(0))try{e()}catch{}}}}}var Ie=Fe();n({nav:!0,icp:!0,ready:Ie.ready,containerSelector:`#today-app`}),e();