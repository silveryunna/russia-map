const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./runtime-sync-Mqa4cmgq.js","./rolldown-runtime-hePW80VL.js","./sw-register-Cyls1kUC.js","./sw-register-BGLbEife.css","./place-directory-C8sMF2CP.js","./legacy-import-BQCJbbiW.js","./http-JnVyAjNu.js","./track-store-CVNgd5Fk.js","./entity-extensions-Ba3y49xn.js"])))=>i.map(i=>d[i]);
import{a as e,c as t,o as n,s as r,t as i}from"./sw-register-Cyls1kUC.js";import{t as a}from"./place-directory-C8sMF2CP.js";import{t as o}from"./repository-BJvOjAUy.js";import{t as s}from"./preload-helper-HclGiUj8.js";import{t as c}from"./app-nav-DC2On7z1.js";import{n as l}from"./http-JnVyAjNu.js";import{n as u}from"./track-store-CVNgd5Fk.js";import{n as d,t as f}from"./native-bridge-DjxCqTEn.js";import{t as p}from"./runtime-DzMQOOZ2.js";/* empty css             *//* empty css               */import{t as m}from"./ai-sZ8C2u1m.js";import{t as h}from"./panel-BxEDH4Ox.js";function g(i=null,c={}){let g=!1,_=[],v=new Set,y=i||document.getElementById(`account-app`),b=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),x=n(),S=x?r():null,C=new URLSearchParams(location.search).get(`tab`)||`mine`,w=[],T=``,E=m();p();function D(e){let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}function O(e=12){let t=new Uint8Array(e);return crypto.getRandomValues(t),[...t].map(e=>`abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789`[e%55]).join(``)}async function k(e,n){let r=await l(`/api/v1/auth/login`,{method:`POST`,body:{username:e,password:n},token:``});x=r.token,S=r.user,t(x,S),p(),s(()=>import(`./runtime-sync-Mqa4cmgq.js`).then(e=>e.r).then(e=>e.getUserSyncEngine()),__vite__mapDeps([0,1,2,3,4,5,6,7,8]),import.meta.url).catch(()=>{})}async function A(){try{await l(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}x=``,S=null,e(),p(),s(()=>import(`./runtime-sync-Mqa4cmgq.js`).then(e=>e.r).then(e=>e.stopUserSyncEngine()),__vite__mapDeps([0,1,2,3,4,5,6,7,8]),import.meta.url).catch(()=>{}),w=[],C=`mine`,j()}function j(){y.innerHTML=`
      <div class="fr-login card">
        <h2>🔐 登录牛马旅行</h2>
        <p class="fr-tip">登录后可发布笔记/心得、使用站内 AI；组长可在此管理小团队成员。</p>
        <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
        <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
        <button class="pl-btn primary big" id="ad-login">登录</button>
        <div class="fr-err" id="ad-err"></div>
        <div class="fr-note">还没有账号？请联系组长在「成员」里开通（本站不开放公开注册）。</div>
      </div>
      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">外观与点位小卡（无需登录）</div>
        <div class="fr-note">柠檬黄 / 纯黄配色与副行偏好：登录成员自动云端同步，游客仅保存在本机；小卡开关始终只存本机。</div>
        <button type="button" class="pl-btn" id="ac-open-public-theme">打开外观与小卡设置</button>
      </div>`,document.getElementById(`ac-open-public-theme`).onclick=()=>N();let e=async()=>{let e=document.getElementById(`ad-err`);e.textContent=``;let t=document.getElementById(`ad-login`);t.disabled=!0;try{await k(document.getElementById(`ad-user`).value.trim(),document.getElementById(`ad-pass`).value),T=``,await M()}catch(n){e.textContent=n.message,t.disabled=!1}};document.getElementById(`ad-login`).onclick=e,document.getElementById(`ad-pass`).onkeydown=t=>{t.key===`Enter`&&e()}}async function M(){if(x&&!S)try{S=(await l(`/api/v1/auth/me`)).user,t(x,S)}catch{e(),x=``,j();return}F()}function N(){y.innerHTML=`
      <div class="card fr-form ef-account-public">
        <button type="button" class="pl-btn small" id="ap-back">← 返回登录与账号</button>
        <div id="ap-host" class="ef-account-panel"></div>
      </div>`,document.getElementById(`ap-back`).onclick=()=>j(),h(document.getElementById(`ap-host`))}function P(){let e=document.getElementById(`ac-body`);e.innerHTML=`<div class="ef-account-panel" id="ac-theme-host"></div>`,h(document.getElementById(`ac-theme-host`))}function F(){(!S||(C===`members`||C===`system`)&&S.role!==`admin`)&&(C=`mine`);let e=[[`mine`,`我的档案`],[`appearance`,`外观与小卡`],...S.role===`admin`?[[`members`,`成员管理`],[`system`,`系统与备份`]]:[]],t=S.display||S.username||`测绘员`,n=(Array.from(String(t))[0]||`N`).toUpperCase();y.innerHTML=`
      <section class="ef-dossier" id="ac-dossier">
        <span class="ef-ds-water" aria-hidden="true">FIELD</span>
        <div class="ef-ds-top">
          <a class="ef-ds-back" href="./index.html" aria-label="返回首页">←</a>
          <div class="ef-ds-top-right"><span class="ef-ds-sync">云端档案 // SYNC</span><button type="button" class="ef-ds-out" id="ac-out">退出登录</button></div>
        </div>
        <div class="ef-ds-idrow">
          <div class="ef-ds-avatar"><span>${b(n)}</span><i aria-hidden="true"></i></div>
          <div class="ef-ds-idmeta">
            <div class="ef-ds-name">${b(t)}<span class="ef-ds-role">${S.role===`admin`?`管理员`:`成员`}</span></div>
            <div class="ef-ds-idline">ID // ${b(S.username)} · 成员内容已上云同步</div>
          </div>
        </div>
        <div class="ef-ds-stats">
          <div><b data-ds-stat="checkins">—</b><span>收录打卡</span></div>
          <div><b data-ds-stat="points">—</b><span>信标库点位</span></div>
          <div><b data-ds-stat="tracks">—</b><span>本机轨迹</span></div>
        </div>
      </section>
      ${T?`<div class="card" style="margin-bottom:10px"><div class="fr-note" style="margin-top:0">${T}</div></div>`:``}
      <div class="fr-tabs">
        ${e.map(([e,t])=>`<button class="fr-tab ${C===e?`on`:``}" data-tab="${e}">${t}</button>`).join(``)}
      </div>
      <div id="ac-body"></div>`,document.getElementById(`ac-out`).onclick=A,I(S),y.querySelectorAll(`[data-tab]`).forEach(e=>{e.onclick=()=>{C=e.dataset.tab,F()}}),C===`mine`?L():C===`appearance`?P():C===`system`?B():R()}async function I(e){let t=e=>document.querySelector(`[data-ds-stat="${e}"]`),n=(e,n)=>{let r=t(e);r&&n!=null&&(r.textContent=String(n))};try{let e=await(await o()).getCheckins();n(`checkins`,Object.keys(e||{}).length)}catch{n(`checkins`,0)}try{let e=await a().getAll();n(`points`,Array.isArray(e)?e.length:0)}catch{n(`points`,null)}try{let t=await(await u({userId:e&&e.id?e.id:null})).listSessions();n(`tracks`,Array.isArray(t)?t.length:0)}catch{n(`tracks`,0)}}function L(){let e=document.getElementById(`ac-body`),n=E.custom;e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${b(S.username)}</b> · 角色：${S.role===`admin`?`管理员`:`成员`}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${b(S.display||``)}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save">保存昵称</button>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">🤖 本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions 或 https://api.openai.com/v1/chat/completions" value="${b(n.endpoint||``)}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${b(n.model||``)}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${b(n.key||``)}"></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save">保存到本机</button>
          <button class="pl-btn small" id="ai-test">⚡ 测试连接</button>
          <button class="pl-btn small danger" id="ai-clear">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>

      ${d()?`
      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">安卓 App 设置</div>
        <div class="fr-note">平时打开 App 会直接进入本站，不再弹出服务器连接卡片。只有需要更换服务器地址，或断网时想手动打开本机离线缓存页时，才需要点下面的按钮。</div>
        <button class="pl-btn" id="ac-open-shell">服务器设置与离线缓存页</button>
      </div>`:``}

      <div class="card" style="margin-top:12px">
        <div class="ad-sec-title">数据与隐私说明</div>
        <div class="fr-note">· 打卡与行程保存在你本机浏览器 IndexedDB，换设备前请在行程页导出备份 JSON。</div>
        <div class="fr-note">· 帖子可见性只有两级：公开（含游客任何人可看）与私人（仅你自己可读，连管理员也不读正文）。</div>
        <div class="fr-note">· 站长后端密钥配置在服务器环境变量中；前端仓库与静态目录不存放任何密钥。</div>
      </div>`,document.getElementById(`pf-save`).onclick=async()=>{let e=document.getElementById(`pf-display`).value.trim();if(!e)return D(`昵称不能为空`);try{S=(await l(`/api/v1/auth/me`,{method:`PATCH`,body:{display:e}})).user,t(x,S),D(`昵称已更新 ✓`),F()}catch(e){D(`保存失败：`+e.message)}},document.getElementById(`pw-save`).onclick=async()=>{let e=document.getElementById(`pw-old`).value,t=document.getElementById(`pw-new`).value;if(t.length<8)return D(`新密码至少 8 位`);try{await l(`/api/v1/auth/password`,{method:`POST`,body:{oldPassword:e,newPassword:t}}),document.getElementById(`pw-old`).value=``,document.getElementById(`pw-new`).value=``,D(`密码已修改 ✓ 其他设备已退出登录`)}catch(e){D(`修改失败：`+e.message)}};let r=document.getElementById(`ac-open-shell`);r&&(r.onclick=()=>{f(`NativeShell`,`openShell`).catch(e=>D(`打开失败：`+(e.message||e)))}),document.getElementById(`ai-save`).onclick=()=>{let e=document.getElementById(`ai-ep`).value.trim();if(e&&!/^https?:\/\//i.test(e))return D(`Endpoint 需以 https:// 开头`);E.custom={endpoint:e,model:document.getElementById(`ai-model`).value.trim(),key:document.getElementById(`ai-key`).value.trim()},D(e?`已保存到本机浏览器 ✓`:`已清空自定义配置`),L()},document.getElementById(`ai-clear`).onclick=()=>{confirm(`清除本机浏览器里保存的自定义 AI 配置与 Key？`)&&(E.clearCustom(),D(`已清除本机已存 Key`),L())},document.getElementById(`ai-test`).onclick=async()=>{let e=document.getElementById(`ai-test`),t=document.getElementById(`ai-msg`),n=document.getElementById(`ai-ep`).value.trim(),r=document.getElementById(`ai-key`).value.trim(),i=document.getElementById(`ai-model`).value.trim();if(!n||!/^https?:\/\//i.test(n)){t.textContent=`请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）`;return}if(!i){t.textContent=`请填写模型名`;return}e.disabled=!0,t.textContent=`测试中（浏览器直连你的接口）…`;let a=Date.now();try{let e=await fetch(n,{method:`POST`,headers:{"Content-Type":`application/json`,...r?{Authorization:`Bearer ${r}`}:{}},body:JSON.stringify({model:i,max_tokens:16,messages:[{role:`user`,content:`请只回复两个字：正常`}]})}),o=await e.json().catch(()=>({}));if(!e.ok)throw Error(o?.error?.message||o?.error||`HTTP ${e.status}`);let s=o?.choices?.[0]?.message?.content||`（无文本输出）`;t.textContent=`✓ 连接正常 · 耗时 ${((Date.now()-a)/1e3).toFixed(1)}s · 回复：${String(s).slice(0,60)}`}catch(e){t.textContent=`✗ 测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`}finally{e.disabled=!1}}}async function R(){let e=document.getElementById(`ac-body`);e.innerHTML=`<div class="pl-empty">加载成员中…</div>`;try{w=(await l(`/api/v1/users`)).users||[]}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${b(t.message)}</div>`;return}z()}function z(){let e=document.getElementById(`ac-body`);e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">开通新成员（小团队内部使用）</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="nw-user" placeholder="账号（2-20字）" style="flex:1;min-width:120px" autocomplete="off">
          <input id="nw-pass" placeholder="初始密码（至少8位）" style="flex:1;min-width:140px" autocomplete="off">
          <button class="pl-btn small" id="nw-gen" type="button">🎲 随机</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
          <input id="nw-display" placeholder="昵称（可选，如 小李）" style="flex:1;min-width:120px">
          <select id="nw-role" style="flex:1;min-width:120px">
            <option value="member">普通成员</option>
            <option value="admin">管理员</option>
          </select>
        </div>
        <button class="pl-btn primary" id="nw-create" style="margin-top:10px">创建成员</button>
        <div class="fr-note">成员可发布公开/私人帖子、改自己密码；删除成员会连同其发布的帖子一并删除。</div>
      </div>

      <div class="card" style="margin-top:12px">
        <div class="ad-sec-title">全部成员（${w.length}）</div>
        ${w.map(e=>`
          <div class="fr-ckrow" style="flex-wrap:wrap">
            <div>
              <b>${b(e.username)}</b> <span class="fr-note">${b(e.display&&e.display!==e.username?`· `+e.display:``)}</span>
              <div class="fr-note">${e.role===`admin`?`🛠 管理员`:`成员`} · ${e.disabled?`🚫 已停用`:`正常`} · 帖子 ${e.postCount||0}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="pl-btn small" data-reset="${b(e.id)}" data-name="${b(e.username)}">重置密码</button>
              <button class="pl-btn small" data-role="${b(e.id)}" data-next="${e.role===`admin`?`member`:`admin`}">${e.role===`admin`?`取消管理员`:`设为管理员`}</button>
              ${e.id===S.id?``:`<button class="pl-btn small" data-dis="${b(e.id)}" data-next="${+!e.disabled}">${e.disabled?`启用`:`停用`}</button>`}
              ${e.id===S.id?``:`<button class="pl-btn small danger" data-del="${b(e.id)}" data-name="${b(e.username)}">删除</button>`}
            </div>
          </div>`).join(``)}
      </div>`;let t=e=>{T=e,F()};document.getElementById(`nw-gen`).onclick=()=>{document.getElementById(`nw-pass`).value=O(12)},document.getElementById(`nw-create`).onclick=async()=>{let e=document.getElementById(`nw-user`).value.trim(),n=document.getElementById(`nw-pass`).value,r=document.getElementById(`nw-display`).value.trim(),i=document.getElementById(`nw-role`).value;try{await l(`/api/v1/users`,{method:`POST`,body:{username:e,password:n,display:r,role:i}}),t(`✅ 已创建成员 <b>${b(e)}</b>，初始密码 <b>${b(n)}</b>（请复制发给同伴，首次登录后建议改密）`),D(`成员已创建 ✓`)}catch(e){D(`创建失败：`+e.message)}},e.querySelectorAll(`[data-reset]`).forEach(e=>{e.onclick=async()=>{let n=prompt(`为 ${e.dataset.name} 设置新密码（至少 8 位）：`,O(12));if(n)try{await l(`/api/v1/users/${e.dataset.reset}`,{method:`PATCH`,body:{password:n}}),t(`✅ <b>${b(e.dataset.name)}</b> 的密码已重置为：<b>${b(n)}</b>（请复制发给本人）`)}catch(e){D(`重置失败：`+e.message)}}}),e.querySelectorAll(`[data-role]`).forEach(e=>{e.onclick=async()=>{let t=e.dataset.next;if(t!==`member`||confirm(`取消该账号的管理员权限？`))try{await l(`/api/v1/users/${e.dataset.role}`,{method:`PATCH`,body:{role:t}}),await R(),D(`角色已更新`)}catch(e){D(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-dis]`).forEach(e=>{e.onclick=async()=>{let t=e.dataset.next===`1`;if(!t||confirm(`停用该成员？其当前登录会立即失效。`))try{await l(`/api/v1/users/${e.dataset.dis}`,{method:`PATCH`,body:{disabled:t}}),await R(),D(t?`已停用`:`已启用`)}catch(e){D(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-del]`).forEach(e=>{e.onclick=async()=>{if(confirm(`确定删除成员「${e.dataset.name}」？其发布的所有公开/私人帖子也会一并删除，不可恢复。`))try{await l(`/api/v1/users/${e.dataset.del}`,{method:`DELETE`}),await R(),D(`成员及其帖子已删除`)}catch(e){D(`删除失败：`+e.message)}}})}async function B(){let e=document.getElementById(`ac-body`);e.innerHTML=`<div class="pl-empty">加载照片库配置中…</div>`;let t={url:``,hasKey:!1,allowedHosts:[]};try{t=await l(`/api/v1/admin/immich/config`)}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${b(t.message)}</div>`;return}e.innerHTML=`
      <div class="card fr-form">
        <div class="ad-sec-title">照片库连接（NAS Immich）</div>
        <div class="fr-note">用于相册页「从 NAS / Immich 导入」。Key 以 AES-256-GCM 加密保存在服务器数据目录，接口与页面均不回显明文。当前状态：<b>${t.hasKey?`已保存 Key`:`尚未配置 Key`}</b>。</div>
        <label>Immich 服务地址 <input id="im-cfg-url" value="${b(t.url||``)}" placeholder="https://nas.julyyunna.art:2283 或内网地址（不要填成 NAS DSM 登录页）" autocomplete="off"></label>
        <label>Immich API Key <input id="im-cfg-key" type="password" autocomplete="new-password" placeholder="${t.hasKey?`已保存（留空保持不变）`:`粘贴 Immich 后台生成的 API Key`}"></label>
        <label class="fr-note" style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="im-cfg-clear" style="width:auto"> 清除服务器上已保存的 Immich Key</label>
        <div class="fr-note">服务端 SSRF 域名白名单（当前允许）：${b((t.allowedHosts||[]).join(`, `))}。如果你的 Immich 使用其它域名，需要把域名加进服务器 /etc/niuma-api.env 的 IMMICH_ALLOWED_HOSTS 后重启 niuma-api。</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="pl-btn primary" id="im-cfg-save">保存连接配置</button>
          <button class="pl-btn small" id="im-cfg-test">测试已保存的连接</button>
        </div>
        <div class="fr-note" id="im-cfg-msg"></div>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">目录导入（备选：服务器本地目录批量导入）</div>
        <div class="fr-note">把 JPG 照片先上传到服务器 <code>${b(`/srv/niuma/media-import/`)}</code> 下的子目录，再在此填该子目录完整路径导入。仅允许该根目录内的目录（符号链接越界会被拒绝）。</div>
        <label>服务器目录路径 <input id="dir-imp-path" placeholder="/srv/niuma/media-import/批次名" autocomplete="off"></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label style="flex:2">导入到相册（留空自动新建）<input id="dir-imp-title" placeholder="目录导入相册"></label>
          <label style="flex:1">可见性 <select id="dir-imp-vis"><option value="private">私人</option><option value="public">公开</option></select></label>
        </div>
        <div style="margin-top:8px"><button class="pl-btn primary" id="dir-imp-btn">执行目录导入</button></div>
        <div class="fr-note" id="dir-imp-msg"></div>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">数据库手动备份</div>
        <div class="fr-note">自动备份：每天 03:53 备份到服务器 <code>/srv/niuma/backups/</code>（保留 14 天）。也可在这里随时手动生成一份一致性备份快照。</div>
        <button class="pl-btn primary" id="bk-now-btn">立即手动备份数据库</button>
        <div class="fr-note" id="bk-now-msg"></div>
      </div>`,document.getElementById(`im-cfg-save`).onclick=async()=>{let e=document.getElementById(`im-cfg-url`).value.trim(),t=document.getElementById(`im-cfg-key`).value.trim(),n=document.getElementById(`im-cfg-clear`).checked,r=document.getElementById(`im-cfg-msg`);try{await l(`/api/v1/admin/immich/config`,{method:`PUT`,body:{url:e,...t?{apiKey:t}:{},...n?{clearKey:!0}:{}}}),D(`照片库连接已保存`),B()}catch(e){r.textContent=`保存失败：`+e.message}},document.getElementById(`im-cfg-test`).onclick=async()=>{let e=document.getElementById(`im-cfg-msg`);e.textContent=`正在测试连接…`;try{let t=await l(`/api/v1/admin/immich/test`,{method:`POST`,body:{}});e.textContent=t.ok?`连接正常（Immich ping 成功）`:`连接失败：`+(t.error||`未知错误`)}catch(t){e.textContent=`测试失败：`+t.message}},document.getElementById(`dir-imp-btn`).onclick=async()=>{let e=document.getElementById(`dir-imp-msg`);e.textContent=`正在导入目录…`;try{let t=document.getElementById(`dir-imp-path`).value.trim(),n=document.getElementById(`dir-imp-title`).value.trim(),r=document.getElementById(`dir-imp-vis`).value,i=await l(`/api/v1/admin/import-directory`,{method:`POST`,body:{dirPath:t,...n?{albumTitle:n}:{},visibility:r}});e.textContent=`导入完成：成功 ${i.imported} 张，跳过重复 ${i.skipped} 张，失败 ${i.failed} 张。可到「相册」页查看。`,D(`目录导入完成`)}catch(t){e.textContent=`导入失败：`+t.message}},document.getElementById(`bk-now-btn`).onclick=async()=>{let e=document.getElementById(`bk-now-msg`);e.textContent=`正在生成一致性备份…`;try{let t=await l(`/api/v1/admin/backup`,{method:`POST`,body:{}});e.textContent=`已生成备份文件 ${t.file}（${(t.sizeBytes/1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`,D(`手动备份完成`)}catch(t){e.textContent=`备份失败：`+t.message}}}let V=(async()=>{if(x)try{S=(await l(`/api/v1/auth/me`)).user,t(x,S),await M();return}catch{e(),x=``,S=null}C===`appearance`?N():j()})();return{ready:Promise.resolve(V===void 0?void 0:V),dispose(){if(!g){g=!0;for(let e of v)try{clearInterval(e)}catch{}v.clear();for(let e of _.splice(0))try{e()}catch{}}}}}g(),c(),i();