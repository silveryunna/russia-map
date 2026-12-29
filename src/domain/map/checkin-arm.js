// 「一次选点打卡模式」纯状态机（零 DOM）：进入后下一次点选图针执行打卡即自动退出，支持取消/返回键。
export function createCheckinArmMachine() {
  let armed = false;
  const subs = new Set();
  function emit(reason) { for (const fn of subs) { try { fn(armed, reason); } catch { /* 隔离订阅异常 */ } } }
  return {
    isArmed: () => armed,
    arm() { if (armed) return false; armed = true; emit('arm'); return true; },
    disarm(reason = 'manual') { if (!armed) return false; armed = false; emit(reason); return true; },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
