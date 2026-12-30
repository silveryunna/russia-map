// 「我的」主动登录弹层（用户点击登录才弹出，绝不自动强弹）

export function openAccountLoginSheet({ doc, stack, sheetId, onSubmit, onSuccess }) {
  if (stack.isOpen(sheetId)) return;
  const box = doc.createElement('div');
  box.className = 'mc-sheet-box';
  box.innerHTML = `<div class="mc-sheet-band"><span>登录牛马旅行（团队账号）</span><button type="button" data-lg-close aria-label="关闭">×</button></div>
    <div class="mc-sheet-body">
      <div class="card fr-form" style="margin:0">
        <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
        <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
        <button class="pl-btn primary big" id="ad-login" type="button">登录</button>
        <div class="fr-err" id="ad-err"></div>
        <div class="fr-note">还没有账号？请联系组长在「设置 → 成员管理」里开通（本站不开放公开注册）。</div>
      </div>
    </div>`;
  stack.open({ id: sheetId, modal: true, el: box });
  box.querySelector('[data-lg-close]').onclick = () => stack.close(sheetId, 'x');
  const submit = async () => {
    const err = box.querySelector('#ad-err');
    err.textContent = '';
    const btn = box.querySelector('#ad-login');
    btn.disabled = true;
    try {
      await onSubmit(box.querySelector('#ad-user').value.trim(), box.querySelector('#ad-pass').value);
      stack.close(sheetId, 'ok');
      await onSuccess();
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false;
    }
  };
  box.querySelector('#ad-login').onclick = submit;
  box.querySelector('#ad-pass').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}
