import{l as e}from"./app-chrome-z_iS7qO7.js";import{b as t,l as n,n as r,p as i}from"./native-offline-service-DJkfa8rX.js";import{a}from"./tile-grid-BsD3xyf1.js";var o=`ui-bundle-sheet`,s=`<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`,c=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]);function l({onToast:l,doc:u=document,win:d=window}={}){let f=e(u);if(f.isOpen(o))return;let p=e=>{l&&l(e)},m=u.createElement(`div`);m.className=`noff-sheet`,m.setAttribute(`data-ui-bundle-sheet`,`1`),m.innerHTML=`
    <div class="noff-head"><span class="noff-title">界面资源更新包</span><button type="button" class="noff-close" data-uib-close aria-label="关闭">${s}</button></div>
    <div class="noff-body">
      <div class="noff-card" data-uib-current><div class="noff-tip">正在读取当前界面版本信息…</div></div>
      <div class="noff-card">
        <div class="noff-card-title">从服务器手动获取新界面</div>
        <p class="noff-tip" style="margin-top:0">本地包 App 的界面与公共点位库都打包在本机安装目录里，网页版更新不会自动同步进来。若服务器发布了新界面更新包，在这里手动安装即可【同时更新界面与最新公共点位数据】，无需重装 APK；安装过程会逐文件校验 SHA-256 并原子切换。</p>
        <div class="noff-row"><button type="button" class="noff-btn is-primary" data-uib-check>检查界面更新</button></div>
        <div data-uib-latest style="margin-top:var(--sp-2)"></div>
      </div>
      <div class="noff-card">
        <div class="noff-card-title">安全与回滚说明</div>
        <p class="noff-tip" style="margin-top:0">· 更新前后界面共享同一个本地应用存储空间，你的打卡、行程、登录状态不会因为切换界面而丢失。<br>· 若新界面包安装后未能正常启动（如白屏），下次打开 App 时原生安全网会自动回退到内置稳定界面。<br>· 若更新包需要更高版本的原生能力（minNativeApi），App 会拒绝安装并提示你先升级 APK，不会强行装上不兼容界面。</p>
      </div>
    </div>`;let h=null,g=!1;function _(e){let n=m.querySelector(`[data-uib-current]`);if(!n||!e)return;let r=e.mode===`external`;n.innerHTML=`
      <div class="noff-row-between" style="margin-top:0"><b>当前运行界面</b><span class="noff-badge is-on">${r?`手动更新界面`:`APK 内置界面`}</span></div>
      <div class="noff-tip">运行版本：<b>${c(e.activeVersion||`—`)}</b><br>内置基线版本：<b>${c(e.bundledVersion||`—`)}</b> · 原生接口级别 ${c(e.nativeApi||2)}</div>
      ${e.lastRollbackFrom?`<div class="noff-tip" style="color:var(--text-1)">提示：上次安装的界面（${c(e.lastRollbackFrom)}）未完成启动确认，App 已自动回退到内置稳定界面，可重新下载安装。</div>`:``}
      ${r?`<div class="noff-row"><button type="button" class="noff-btn" data-uib-rollback>回退到 APK 内置界面</button></div>`:``}`;let i=n.querySelector(`[data-uib-rollback]`);i&&i.addEventListener(`click`,async()=>{if(d.confirm(`确定回退到 APK 安装包内置的稳定界面吗？当前页面会自动刷新。`)){i.disabled=!0;try{await t(),p(`正在回退到内置界面并刷新…`)}catch(e){p(`回退失败：`+(e&&e.message||``)),i.disabled=!1}}})}let v=null;function y(){let e=m.querySelector(`[data-uib-latest]`);if(!e||!h)return;let t=!!(v&&h.version&&v.activeVersion===h.version);e.innerHTML=`
      <div class="noff-sub">服务器最新界面包版本：<b>${c(h.version)}</b> · 大小 ${c(a(h.sizeBytes||0))}</div>
      ${h.notes?`<div class="noff-sub">说明：${c(h.notes)}</div>`:``}
      ${t?`<div class="noff-tip">当前运行的已经是此版本界面，无需重复下载安装。</div>`:`<div class="noff-row"><button type="button" class="noff-btn is-primary" data-uib-install ${g?` disabled`:``}>${g?`正在下载校验安装…`:`下载并安装此界面更新包`}</button></div>`}`;let n=e.querySelector(`[data-uib-install]`);n&&n.addEventListener(`click`,async()=>{if(h&&!g&&d.confirm(`确定下载并安装界面更新包 v${h.version} 吗？\n安装后会自动刷新当前页面加载新界面。已保存的打卡、行程和自动保存在本机的未发布笔记草稿不会丢失；其它表单正在输入未保存的内容建议先保存。`)){g=!0,y();try{p(`开始下载界面更新包并逐文件校验…`),await i(h),p(`界面更新包已安装并通过校验，正在刷新界面…`)}catch(e){g=!1,p(`安装失败（未切换现有界面）：`+(e&&e.message||``)),y()}}})}m.addEventListener(`click`,async e=>{let t=e.target;if(!(t instanceof Element))return;if(t.closest(`[data-uib-close]`)){f.close(o,`close-btn`);return}let i=t.closest(`[data-uib-check]`);if(i){i.disabled=!0,i.textContent=`正在检查…`;try{v=await n().catch(()=>v),h=await r(),y(),p(`已获取服务器最新界面更新包信息`)}catch(e){p(e&&e.message?e.message:`检查更新失败`)}finally{i.disabled=!1,i.textContent=`检查界面更新`}}}),f.open({id:o,modal:!0,el:m,onClose:()=>{}}),n().then(e=>{v=e,_(e)}).catch(e=>{let t=m.querySelector(`[data-uib-current]`);t&&(t.innerHTML=`<div class="noff-tip">读取界面版本失败：${c(e&&e.message||``)}</div>`)})}export{l as openUiBundleSheet};