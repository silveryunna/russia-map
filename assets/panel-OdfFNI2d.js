import{i as e,t}from"./callout-CDw7bZvg.js";import{n,r}from"./runtime-CMT8ZOn1.js";import{_ as i,b as a,f as o,h as s,l as c,m as l,n as u,v as d,x as f,y as p}from"./service-BjSqqmSE.js";var m=0,h=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),g={name:`分界洲岛 · 观测点`,type:`海岸景观`,highlight:`临海栈道尽头平台，日落前四十分钟光线最好`,tags:[`日落观景`,`礁石栈道`]},_=[{id:`category`,label:`多彩分类信标`,hint:`按点位主分类着色，与分类图例一致`},{id:`titanium`,label:`深钛黑信标`,hint:`低干扰深灰黑针体，不抢地图底色`},{id:`city`,label:`按城市色信标`,hint:`同城市同色，一眼区分目的地组团`}];function v(){try{return localStorage.getItem(`map.pinCoating.v1`)||`category`}catch{return`category`}}function y(y,{onClose:b=null,showClose:x=!1,doneLabel:S=`完成`}={}){if(!y)return{destroy(){}};let C=++m,w=n();y.innerHTML=`
    <div class="ef-tp" role="region" aria-label="外观与点位小卡设置">
      <div class="ef-tp-head">
        <div>
          <div class="ef-tp-over">SURVEY APPEARANCE // 配色与小卡</div>
          <div class="ef-tp-title">外观与点位小卡</div>
          <div class="ef-tp-note">柠檬黄与纯黄随选随换；外观与副行偏好对登录成员自动云端漫游，小卡开关与游客偏好只存本机。</div>
        </div>
        ${x?`<button type="button" class="ef-tp-close" data-role="close" aria-label="关闭外观设置">×</button>`:``}
      </div>

      <div class="ef-tp-sec-label"><span>配色方案</span><span>选择预设自动复位冷暖滑块</span></div>
      <div class="ef-preset-grid">
        ${i.map(e=>`
          <button type="button" class="ef-preset" data-preset="${e.id}" aria-pressed="false">
            <span class="ef-preset-sw ${e.id}"><span>Aa</span><span data-role="mark-${e.id}"></span></span>
            <span class="ef-preset-body">
              <span class="ef-preset-name">${e.label}</span>
              <span class="ef-preset-meta">黑字对比度 ${e.contrast.toFixed(2)}:1</span>
            </span>
          </button>`).join(``)}
      </div>

      <div class="ef-tp-sec-label"><span>机械波轮涂装</span><span>地图双鼓轮仪表材质</span></div>
      <div class="ef-preset-grid" role="radiogroup" aria-label="机械波轮涂装">
        <button type="button" class="ef-preset" data-finish="black" role="radio" aria-checked="false">
          <span class="ef-preset-sw obsidian"><span>AN</span><span data-role="finish-mark-black"></span></span>
          <span class="ef-preset-body"><span class="ef-preset-name">曜石黑版</span><span class="ef-preset-meta">黑阳极壳 · 黑窗白刻度</span></span>
        </button>
        <button type="button" class="ef-preset" data-finish="silver" role="radio" aria-checked="false">
          <span class="ef-preset-sw titanium"><span>Ti</span><span data-role="finish-mark-silver"></span></span>
          <span class="ef-preset-body"><span class="ef-preset-name">银灰钛版</span><span class="ef-preset-meta">银铬顶盖 · 银盘黑刻度</span></span>
        </button>
      </div>

      <div class="ef-tp-params">
        <div class="ef-range-row">
          <div class="ef-range-label"><span>信号黄冷暖</span><span data-role="val-warmth"></span></div>
          <input type="range" min="0" max="100" step="1" data-param="yellowWarmth" aria-label="信号黄冷暖（左柠檬右纯黄）">
        </div>
        <div class="ef-range-row">
          <div class="ef-range-label"><span>纸灰冷暖</span><span data-role="val-paper"></span></div>
          <input type="range" min="0" max="100" step="1" data-param="paperTone" aria-label="纸灰冷暖（左暖纸右冷灰）">
        </div>
        <div class="ef-range-row" style="margin-bottom:0">
          <div class="ef-range-label"><span>预览网格底纹</span><span data-role="val-grid"></span></div>
          <input type="range" min="0" max="100" step="1" data-param="gridStrength" aria-label="预览网格底纹强度">
        </div>
        <button type="button" class="ef-switch-row" role="switch" data-role="card-top" aria-checked="true">
          <span><span class="ef-switch-title">卡片顶部黄横带</span><span class="ef-switch-hint">关闭后改为浅灰横带，主行动按钮仍用信号黄</span></span>
          <span class="ef-switch-pill" data-role="card-top-pill">开启</span>
        </button>
        <button type="button" class="ef-switch-row" role="switch" data-role="cluster-summary" aria-checked="true">
          <span><span class="ef-switch-title">低缩放显示聚合摘要卡</span><span class="ef-switch-hint">全球视角点开开关也能看到城市/分组摘要，放大自动切换单点小卡</span></span>
          <span class="ef-switch-pill" data-role="cluster-pill">开启</span>
        </button>
      </div>

      <div class="ef-tp-sec-label"><span>信标配色</span><span>只存本机，刷新后保持</span></div>
      <div class="ef-mode-list" role="radiogroup" aria-label="信标配色">
        ${_.map(e=>`
          <button type="button" class="ef-mode-btn" role="radio" data-pin-coat="${e.id}" aria-checked="false">
            <span class="ef-mode-name">${h(e.label)}</span>
            <span class="ef-mode-hint">${h(e.hint)}</span>
          </button>`).join(``)}
      </div>

      <div class="ef-tp-sec-label"><span>点位小卡副行内容</span><span>无评分不硬凑假星</span></div>
      <div class="ef-mode-list" role="radiogroup" aria-label="点位小卡副行内容模式">
        ${t.map(e=>`
          <button type="button" class="ef-mode-btn" role="radio" data-mode="${e.id}" aria-checked="false">
            <span class="ef-mode-name">${h(e.label)}</span>
            <span class="ef-mode-hint">${h(e.hint)}</span>
          </button>`).join(``)}
      </div>

      <div class="ef-tp-preview">
        <svg class="ef-tp-grid" aria-hidden="true">
          <defs><pattern id="ef-grid-${C}" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="var(--ef-grid-ink)" stroke-width="1"/></pattern></defs>
          <rect width="100%" height="100%" fill="url(#ef-grid-${C})" data-role="grid-rect"/>
        </svg>
        <div class="ef-tp-sample-wrap">
          <div class="ef-tp-sample">
            <span class="ef-mc-ic"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" style="fill:var(--ef-signal);stroke:var(--ef-signal-ink)" stroke-width="2"/></svg></span>
            <span class="ef-mc-txt"><span class="ef-mc-title">${h(g.name)}</span><span class="ef-mc-sub" data-role="sample-sub"></span></span>
          </div>
          <div class="ef-tp-actions"><div class="ef-tp-act-g">查看档案</div><div class="ef-tp-act-y">导航前往 →</div></div>
        </div>
      </div>

      <div class="ef-tp-foot">
        ${b?`<button type="button" class="ef-tp-btn" data-role="reset">恢复默认</button><button type="button" class="ef-tp-btn is-primary" data-role="done">${h(S)}</button>`:`<span class="ef-tp-saved">所有改动已实时保存到本机</span><button type="button" class="ef-tp-btn" data-role="reset">恢复默认</button>`}
      </div>
    </div>`;let T=e=>y.querySelector(e),E=e=>Array.from(y.querySelectorAll(e));function D(){w=n(),E(`.ef-preset`).forEach(e=>{let t=w.preset===e.dataset.preset;e.classList.toggle(`is-active`,t),e.setAttribute(`aria-pressed`,String(t))}),T(`[data-role="mark-lemon"]`).textContent=w.preset===`lemon`?`当前`:``,T(`[data-role="mark-pure"]`).textContent=w.preset===`pure`?`当前`:``;let t=w.dialFinish===`silver`?`silver`:`black`;E(`[data-finish]`).forEach(e=>{let n=e.dataset.finish===t;e.classList.toggle(`is-active`,n),e.setAttribute(`aria-checked`,String(n))}),T(`[data-role="finish-mark-black"]`).textContent=t===`black`?`当前`:``,T(`[data-role="finish-mark-silver"]`).textContent=t===`silver`?`当前`:``;for(let e of E(`input[data-param]`)){let t=e.dataset.param;e.value=String(w.params[t])}T(`[data-role="val-warmth"]`).textContent=w.params.yellowWarmth===0?`柠檬端`:w.params.yellowWarmth===100?`纯黄端`:`冷暖 ${w.params.yellowWarmth}`,T(`[data-role="val-paper"]`).textContent=`暖冷 ${w.params.paperTone}`,T(`[data-role="val-grid"]`).textContent=`${w.params.gridStrength}%`,T(`[data-role="card-top"]`).setAttribute(`aria-checked`,String(w.params.cardTopBand)),T(`[data-role="card-top-pill"]`).textContent=w.params.cardTopBand?`开启`:`关闭`;let r=u();T(`[data-role="cluster-summary"]`).setAttribute(`aria-checked`,String(r)),T(`[data-role="cluster-pill"]`).textContent=r?`开启`:`关闭`;let i=v();for(let e of E(`[data-pin-coat]`)){let t=i===e.dataset.pinCoat;e.classList.toggle(`is-active`,t),e.setAttribute(`aria-checked`,String(t))}for(let e of E(`[data-mode]`)){let t=w.sublineMode===e.dataset.mode;e.classList.toggle(`is-active`,t),e.setAttribute(`aria-checked`,String(t))}T(`[data-role="grid-rect"]`).style.opacity=String(p(w));let o=w.sublineMode===`tags`?null:4.8,s=a(w);T(`[data-role="sample-sub"]`).textContent=e(g,w.sublineMode,{rating:o,distanceMeters:1800,categoryLabel:`海岸景观`}),T(`[data-role="val-warmth"]`).title=`当前信号色黑字对比度 ${s.contrast.toFixed(2)}:1`}let O=e=>{let t=e.target.closest(`[data-preset]`);if(t){w=r(f(t.dataset.preset));return}let n=e.target.closest(`[data-finish]`);if(n){w=r({...w,dialFinish:n.dataset.finish});return}if(e.target.closest(`[data-role="card-top"]`)){w=r({...w,params:{...w.params,cardTopBand:!w.params.cardTopBand}});return}let i=e.target.closest(`[data-pin-coat]`);if(i){try{localStorage.setItem(`map.pinCoating.v1`,i.dataset.pinCoat)}catch{}try{window.dispatchEvent(new CustomEvent(`niuma-pin-coating-change`,{detail:{mode:i.dataset.pinCoat}}))}catch{}D();return}let a=e.target.closest(`[data-mode]`);if(a){o(a.dataset.mode);return}if(e.target.closest(`[data-role="cluster-summary"]`)){c(!u());return}let s=e.target.closest(`[data-role]`);s&&(s.dataset.role===`reset`?w=r(d()):(s.dataset.role===`close`||s.dataset.role===`done`)&&b&&b())},k=e=>{let t=e.target.closest(`input[data-param]`);if(!t)return;let n=t.dataset.param;w=r({...w,preset:`custom`,params:{...w.params,[n]:Number(t.value)}})};y.addEventListener(`click`,O),y.addEventListener(`input`,k);let A=s(()=>D()),j=l(()=>D());return D(),{destroy(){y.removeEventListener(`click`,O),y.removeEventListener(`input`,k),A(),j(),y.innerHTML=``}}}export{y as t};