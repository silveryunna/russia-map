import{i as e,t}from"./callout-CDw7bZvg.js";import{n,r}from"./runtime-B3ZJvgvU.js";import{C as i,E as a,F as o,M as s,N as c,O as l,P as u,g as d,j as f,k as p}from"./track-store-D5ud0pSq.js";var m=0,h=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),g={name:`分界洲岛 · 观测点`,type:`海岸景观`,highlight:`临海栈道尽头平台，日落前四十分钟光线最好`,tags:[`日落观景`,`礁石栈道`]};function _(_,{onClose:v=null,showClose:y=!1,doneLabel:b=`完成`}={}){if(!_)return{destroy(){}};let x=++m,S=n();_.innerHTML=`
    <div class="ef-tp" role="region" aria-label="外观与点位小卡设置">
      <div class="ef-tp-head">
        <div>
          <div class="ef-tp-over">SURVEY APPEARANCE // 配色与小卡</div>
          <div class="ef-tp-title">外观与点位小卡</div>
          <div class="ef-tp-note">柠檬黄与纯黄随选随换；外观与副行偏好对登录成员自动云端漫游，小卡开关与游客偏好只存本机。</div>
        </div>
        ${y?`<button type="button" class="ef-tp-close" data-role="close" aria-label="关闭外观设置">×</button>`:``}
      </div>

      <div class="ef-tp-sec-label"><span>配色方案</span><span>选择预设自动复位冷暖滑块</span></div>
      <div class="ef-preset-grid">
        ${f.map(e=>`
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
          <defs><pattern id="ef-grid-${x}" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="var(--ef-grid-ink)" stroke-width="1"/></pattern></defs>
          <rect width="100%" height="100%" fill="url(#ef-grid-${x})" data-role="grid-rect"/>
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
        ${v?`<button type="button" class="ef-tp-btn" data-role="reset">恢复默认</button><button type="button" class="ef-tp-btn is-primary" data-role="done">${h(b)}</button>`:`<span class="ef-tp-saved">所有改动已实时保存到本机</span><button type="button" class="ef-tp-btn" data-role="reset">恢复默认</button>`}
      </div>
    </div>`;let C=e=>_.querySelector(e),w=e=>Array.from(_.querySelectorAll(e));function T(){S=n(),w(`.ef-preset`).forEach(e=>{let t=S.preset===e.dataset.preset;e.classList.toggle(`is-active`,t),e.setAttribute(`aria-pressed`,String(t))}),C(`[data-role="mark-lemon"]`).textContent=S.preset===`lemon`?`当前`:``,C(`[data-role="mark-pure"]`).textContent=S.preset===`pure`?`当前`:``;let t=S.dialFinish===`silver`?`silver`:`black`;w(`[data-finish]`).forEach(e=>{let n=e.dataset.finish===t;e.classList.toggle(`is-active`,n),e.setAttribute(`aria-checked`,String(n))}),C(`[data-role="finish-mark-black"]`).textContent=t===`black`?`当前`:``,C(`[data-role="finish-mark-silver"]`).textContent=t===`silver`?`当前`:``;for(let e of w(`input[data-param]`)){let t=e.dataset.param;e.value=String(S.params[t])}C(`[data-role="val-warmth"]`).textContent=S.params.yellowWarmth===0?`柠檬端`:S.params.yellowWarmth===100?`纯黄端`:`冷暖 ${S.params.yellowWarmth}`,C(`[data-role="val-paper"]`).textContent=`暖冷 ${S.params.paperTone}`,C(`[data-role="val-grid"]`).textContent=`${S.params.gridStrength}%`,C(`[data-role="card-top"]`).setAttribute(`aria-checked`,String(S.params.cardTopBand)),C(`[data-role="card-top-pill"]`).textContent=S.params.cardTopBand?`开启`:`关闭`;let r=d();C(`[data-role="cluster-summary"]`).setAttribute(`aria-checked`,String(r)),C(`[data-role="cluster-pill"]`).textContent=r?`开启`:`关闭`;for(let e of w(`.ef-mode-btn`)){let t=S.sublineMode===e.dataset.mode;e.classList.toggle(`is-active`,t),e.setAttribute(`aria-checked`,String(t))}C(`[data-role="grid-rect"]`).style.opacity=String(c(S));let i=S.sublineMode===`tags`?null:4.8,a=u(S);C(`[data-role="sample-sub"]`).textContent=e(g,S.sublineMode,{rating:i,distanceMeters:1800,categoryLabel:`海岸景观`}),C(`[data-role="val-warmth"]`).title=`当前信号色黑字对比度 ${a.contrast.toFixed(2)}:1`}let E=e=>{let t=e.target.closest(`[data-preset]`);if(t){S=r(o(t.dataset.preset));return}let n=e.target.closest(`[data-finish]`);if(n){S=r({...S,dialFinish:n.dataset.finish});return}if(e.target.closest(`[data-role="card-top"]`)){S=r({...S,params:{...S.params,cardTopBand:!S.params.cardTopBand}});return}let c=e.target.closest(`[data-mode]`);if(c){a(c.dataset.mode);return}if(e.target.closest(`[data-role="cluster-summary"]`)){i(!d());return}let l=e.target.closest(`[data-role]`);l&&(l.dataset.role===`reset`?S=r(s()):(l.dataset.role===`close`||l.dataset.role===`done`)&&v&&v())},D=e=>{let t=e.target.closest(`input[data-param]`);if(!t)return;let n=t.dataset.param;S=r({...S,preset:`custom`,params:{...S.params,[n]:Number(t.value)}})};_.addEventListener(`click`,E),_.addEventListener(`input`,D);let O=p(()=>T()),k=l(()=>T());return T(),{destroy(){_.removeEventListener(`click`,E),_.removeEventListener(`input`,D),O(),k(),_.innerHTML=``}}}export{_ as t};