import{t as e}from"./sw-register-slL7fN2v.js";import{a as t,i as n,n as r,r as i}from"./auth-session--TsTiIFw.js";import{t as a}from"./http-C5lVn7ro.js";/* empty css               *//* empty css             */import{t as o}from"./ai-CgPjmXgu.js";var s=document.getElementById(`account-app`),c=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),l=i(),u=l?n():null,d=`mine`,f=[],p=``,m=o();function h(e){let t=document.createElement(`div`);t.className=`plan-toast`,t.textContent=e,document.body.appendChild(t),setTimeout(()=>t.classList.add(`show`),20),setTimeout(()=>{t.classList.remove(`show`),setTimeout(()=>t.remove(),400)},3600)}function g(e=12){let t=new Uint8Array(e);return crypto.getRandomValues(t),[...t].map(e=>`abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789`[e%55]).join(``)}async function _(e,n){let r=await a(`/api/v1/auth/login`,{method:`POST`,body:{username:e,password:n},token:``});l=r.token,u=r.user,t(l,u)}async function v(){try{await a(`/api/v1/auth/logout`,{method:`POST`,body:{}})}catch{}l=``,u=null,r(),f=[],d=`mine`,y()}function y(){s.innerHTML=`
    <div class="fr-login card">
      <h2>🔐 登录牛马旅行</h2>
      <p class="fr-tip">登录后可发布笔记/心得、使用站内 AI；组长可在此管理小团队成员。</p>
      <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
      <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
      <button class="pl-btn primary big" id="ad-login">登录</button>
      <div class="fr-err" id="ad-err"></div>
      <div class="fr-note">还没有账号？请联系组长在「成员」里开通（本站不开放公开注册）。</div>
    </div>`;let e=async()=>{let e=document.getElementById(`ad-err`);e.textContent=``;let t=document.getElementById(`ad-login`);t.disabled=!0;try{await _(document.getElementById(`ad-user`).value.trim(),document.getElementById(`ad-pass`).value),p=``,await b()}catch(n){e.textContent=n.message,t.disabled=!1}};document.getElementById(`ad-login`).onclick=e,document.getElementById(`ad-pass`).onkeydown=t=>{t.key===`Enter`&&e()}}async function b(){if(l&&!u)try{u=(await a(`/api/v1/auth/me`)).user,t(l,u)}catch{r(),l=``,y();return}x()}function x(){(!u||d===`members`&&u.role!==`admin`)&&(d=`mine`);let e=[[`mine`,`👤 我的`],...u.role===`admin`?[[`members`,`👥 成员管理`]]:[]];s.innerHTML=`
    <div class="fr-top">
      <span>你好，<b>${c(u.display||u.username)}</b> <span class="fr-note">${u.role===`admin`?`（管理员）`:``}</span></span>
      <button class="pl-btn small" id="ac-out">退出登录</button>
    </div>
    ${p?`<div class="card" style="margin-bottom:10px"><div class="fr-note" style="margin-top:0">${p}</div></div>`:``}
    <div class="fr-tabs">
      ${e.map(([e,t])=>`<button class="fr-tab ${d===e?`on`:``}" data-tab="${e}">${t}</button>`).join(``)}
    </div>
    <div id="ac-body"></div>`,document.getElementById(`ac-out`).onclick=v,s.querySelectorAll(`[data-tab]`).forEach(e=>{e.onclick=()=>{d=e.dataset.tab,x()}}),d===`mine`?S():C()}function S(){let e=document.getElementById(`ac-body`),n=m.custom;e.innerHTML=`
    <div class="card fr-form">
      <div class="ad-sec-title">个人资料</div>
      <div class="fr-note">登录账号：<b>${c(u.username)}</b> · 角色：${u.role===`admin`?`管理员`:`成员`}</div>
      <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${c(u.display||``)}" placeholder="你的昵称"></label>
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
      <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions 或 https://api.openai.com/v1/chat/completions" value="${c(n.endpoint||``)}"></label>
      <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${c(n.model||``)}"></label>
      <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${c(n.key||``)}"></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="pl-btn primary" id="ai-save">保存到本机</button>
        <button class="pl-btn small" id="ai-test">⚡ 测试连接</button>
        <button class="pl-btn small danger" id="ai-clear">清除本机已存 Key</button>
      </div>
      <div class="fr-note" id="ai-msg"></div>
    </div>

    <div class="card" style="margin-top:12px">
      <div class="ad-sec-title">数据与隐私说明</div>
      <div class="fr-note">· 打卡与行程保存在你本机浏览器 IndexedDB，换设备前请在行程页导出备份 JSON。</div>
      <div class="fr-note">· 帖子可见性只有两级：公开（含游客任何人可看）与私人（仅你自己可读，连管理员也不读正文）。</div>
      <div class="fr-note">· 站长后端密钥配置在服务器环境变量中；前端仓库与静态目录不存放任何密钥。</div>
    </div>`,document.getElementById(`pf-save`).onclick=async()=>{let e=document.getElementById(`pf-display`).value.trim();if(!e)return h(`昵称不能为空`);try{u=(await a(`/api/v1/auth/me`,{method:`PATCH`,body:{display:e}})).user,t(l,u),h(`昵称已更新 ✓`),x()}catch(e){h(`保存失败：`+e.message)}},document.getElementById(`pw-save`).onclick=async()=>{let e=document.getElementById(`pw-old`).value,t=document.getElementById(`pw-new`).value;if(t.length<8)return h(`新密码至少 8 位`);try{await a(`/api/v1/auth/password`,{method:`POST`,body:{oldPassword:e,newPassword:t}}),document.getElementById(`pw-old`).value=``,document.getElementById(`pw-new`).value=``,h(`密码已修改 ✓ 其他设备已退出登录`)}catch(e){h(`修改失败：`+e.message)}},document.getElementById(`ai-save`).onclick=()=>{let e=document.getElementById(`ai-ep`).value.trim();if(e&&!/^https?:\/\//i.test(e))return h(`Endpoint 需以 https:// 开头`);m.custom={endpoint:e,model:document.getElementById(`ai-model`).value.trim(),key:document.getElementById(`ai-key`).value.trim()},h(e?`已保存到本机浏览器 ✓`:`已清空自定义配置`),S()},document.getElementById(`ai-clear`).onclick=()=>{confirm(`清除本机浏览器里保存的自定义 AI 配置与 Key？`)&&(m.clearCustom(),h(`已清除本机已存 Key`),S())},document.getElementById(`ai-test`).onclick=async()=>{let e=document.getElementById(`ai-test`),t=document.getElementById(`ai-msg`),n=document.getElementById(`ai-ep`).value.trim(),r=document.getElementById(`ai-key`).value.trim(),i=document.getElementById(`ai-model`).value.trim();if(!n||!/^https?:\/\//i.test(n)){t.textContent=`请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）`;return}if(!i){t.textContent=`请填写模型名`;return}e.disabled=!0,t.textContent=`测试中（浏览器直连你的接口）…`;let a=Date.now();try{let e=await fetch(n,{method:`POST`,headers:{"Content-Type":`application/json`,...r?{Authorization:`Bearer ${r}`}:{}},body:JSON.stringify({model:i,max_tokens:16,messages:[{role:`user`,content:`请只回复两个字：正常`}]})}),o=await e.json().catch(()=>({}));if(!e.ok)throw Error(o?.error?.message||o?.error||`HTTP ${e.status}`);let s=o?.choices?.[0]?.message?.content||`（无文本输出）`;t.textContent=`✓ 连接正常 · 耗时 ${((Date.now()-a)/1e3).toFixed(1)}s · 回复：${String(s).slice(0,60)}`}catch(e){t.textContent=`✗ 测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`}finally{e.disabled=!1}}}async function C(){let e=document.getElementById(`ac-body`);e.innerHTML=`<div class="pl-empty">加载成员中…</div>`;try{f=(await a(`/api/v1/users`)).users||[]}catch(t){e.innerHTML=`<div class="pl-empty">加载失败：${c(t.message)}</div>`;return}w()}function w(){let e=document.getElementById(`ac-body`);e.innerHTML=`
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
      <div class="ad-sec-title">全部成员（${f.length}）</div>
      ${f.map(e=>`
        <div class="fr-ckrow" style="flex-wrap:wrap">
          <div>
            <b>${c(e.username)}</b> <span class="fr-note">${c(e.display&&e.display!==e.username?`· `+e.display:``)}</span>
            <div class="fr-note">${e.role===`admin`?`🛠 管理员`:`成员`} · ${e.disabled?`🚫 已停用`:`正常`} · 帖子 ${e.postCount||0}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="pl-btn small" data-reset="${c(e.id)}" data-name="${c(e.username)}">重置密码</button>
            <button class="pl-btn small" data-role="${c(e.id)}" data-next="${e.role===`admin`?`member`:`admin`}">${e.role===`admin`?`取消管理员`:`设为管理员`}</button>
            ${e.id===u.id?``:`<button class="pl-btn small" data-dis="${c(e.id)}" data-next="${+!e.disabled}">${e.disabled?`启用`:`停用`}</button>`}
            ${e.id===u.id?``:`<button class="pl-btn small danger" data-del="${c(e.id)}" data-name="${c(e.username)}">删除</button>`}
          </div>
        </div>`).join(``)}
    </div>`;let t=e=>{p=e,x()};document.getElementById(`nw-gen`).onclick=()=>{document.getElementById(`nw-pass`).value=g(12)},document.getElementById(`nw-create`).onclick=async()=>{let e=document.getElementById(`nw-user`).value.trim(),n=document.getElementById(`nw-pass`).value,r=document.getElementById(`nw-display`).value.trim(),i=document.getElementById(`nw-role`).value;try{await a(`/api/v1/users`,{method:`POST`,body:{username:e,password:n,display:r,role:i}}),t(`✅ 已创建成员 <b>${c(e)}</b>，初始密码 <b>${c(n)}</b>（请复制发给同伴，首次登录后建议改密）`),h(`成员已创建 ✓`)}catch(e){h(`创建失败：`+e.message)}},e.querySelectorAll(`[data-reset]`).forEach(e=>{e.onclick=async()=>{let n=prompt(`为 ${e.dataset.name} 设置新密码（至少 8 位）：`,g(12));if(n)try{await a(`/api/v1/users/${e.dataset.reset}`,{method:`PATCH`,body:{password:n}}),t(`✅ <b>${c(e.dataset.name)}</b> 的密码已重置为：<b>${c(n)}</b>（请复制发给本人）`)}catch(e){h(`重置失败：`+e.message)}}}),e.querySelectorAll(`[data-role]`).forEach(e=>{e.onclick=async()=>{let t=e.dataset.next;if(t!==`member`||confirm(`取消该账号的管理员权限？`))try{await a(`/api/v1/users/${e.dataset.role}`,{method:`PATCH`,body:{role:t}}),await C(),h(`角色已更新`)}catch(e){h(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-dis]`).forEach(e=>{e.onclick=async()=>{let t=e.dataset.next===`1`;if(!t||confirm(`停用该成员？其当前登录会立即失效。`))try{await a(`/api/v1/users/${e.dataset.dis}`,{method:`PATCH`,body:{disabled:t}}),await C(),h(t?`已停用`:`已启用`)}catch(e){h(`操作失败：`+e.message)}}}),e.querySelectorAll(`[data-del]`).forEach(e=>{e.onclick=async()=>{if(confirm(`确定删除成员「${e.dataset.name}」？其发布的所有公开/私人帖子也会一并删除，不可恢复。`))try{await a(`/api/v1/users/${e.dataset.del}`,{method:`DELETE`}),await C(),h(`成员及其帖子已删除`)}catch(e){h(`删除失败：`+e.message)}}})}(async()=>{if(l)try{u=(await a(`/api/v1/auth/me`)).user,t(l,u),await b();return}catch{r(),l=``,u=null}y()})(),e();