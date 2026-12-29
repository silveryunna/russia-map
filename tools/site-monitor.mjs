// 双节点站外探针（GitHub Actions runner 在境外，天然覆盖境外视角）
// 检查：首页/地图页/点位数据 200 且可解析、API 存活、TLS 证书剩余天数
// 输出 markdown 报告到 stdout；有任何 FAIL 时退出码 1
import tls from 'node:tls';

let fail = 0;
const lines = [];
const report = (name, pass, extra = '') => {
  lines.push(`${pass ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  if (!pass) fail++;
};

async function fetchWithTimeout(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { signal: ctl.signal, redirect: 'follow' }); }
  finally { clearTimeout(t); }
}

async function probeHttp(name, url, expect) {
  try {
    const r = await fetchWithTimeout(url);
    report(name, await expect(r), `HTTP ${r.status}`);
  } catch (e) {
    report(name, false, e.name === 'AbortError' ? '超时15s' : e.message);
  }
}

const checkPoints = async (r) => {
  if (r.status !== 200) return false;
  const j = await r.json().catch(() => null);
  return Array.isArray(j) && j.length > 600;
};

await probeHttp('腾讯云 首页', 'https://julyyunna.art/', r => r.status === 200);
await probeHttp('腾讯云 地图页', 'https://julyyunna.art/map.html', r => r.status === 200);
await probeHttp('腾讯云 点位数据', 'https://julyyunna.art/data/points.json', checkPoints);
// Node 健康端点：200 且 { ok: true, app: 'niuma-travel' }；PHP 旧轨不再纳入监控
await probeHttp('腾讯云 Node API 健康', 'https://julyyunna.art/api/v1/health', async (r) => {
  if (r.status !== 200) return false;
  const j = await r.json().catch(() => null);
  return !!(j && j.ok === true && j.app === 'niuma-travel');
});
// 前后端版本一致性：nginx 静态 version.json 的 sha 必须等于 Node /health 的 version（防静态切了而后端没重启）
await (async () => {
  try {
    const [r1, r2] = await Promise.all([
      fetchWithTimeout('https://julyyunna.art/version.json?mon=' + Date.now()),
      fetchWithTimeout('https://julyyunna.art/api/v1/health?mon=' + Date.now()),
    ]);
    const v = await r1.json(), h = await r2.json();
    report('腾讯云前后端同版本', v.sha && v.sha === h.version, `web=${String(v.sha || '').slice(0, 7)} api=${String(h.version || '').slice(0, 7)}`);
  } catch (e) { report('腾讯云前后端同版本', false, e.message); }
})();
// Pages 备节点已放弃维护（2026-10-26 站长决议），不再探测
// NAS（DSM 经 VPS frp 隧道）：附属设施只记录观察项，不阻断主站监控结论（NAS 关机/维护不应触发主站宕机误报）
await (async () => {
  try {
    const r = await fetchWithTimeout('https://nas.julyyunna.art/');
    lines.push(`INFO | NAS DSM（观察项不影响退出码） | HTTP ${r.status}`);
  } catch (e) { lines.push(`INFO | NAS DSM（观察项） | 不可达：${e.message}`); }
})();

// TLS 证书剩余天数（Let's Encrypt 90 天，<14 天视为告警——自动续签可能已失效）
await new Promise((resolve) => {
  const sock = tls.connect(443, 'julyyunna.art', { servername: 'julyyunna.art', timeout: 10000 }, () => {
    const validTo = sock.getPeerCertificate()?.valid_to;
    sock.end();
    const days = validTo ? Math.floor((new Date(validTo) - Date.now()) / 86400000) : -1;
    report('腾讯云 TLS 证书', days >= 14, `剩 ${days} 天（${validTo}）`);
    resolve();
  });
  sock.on('error', (e) => { report('腾讯云 TLS 证书', false, e.message); resolve(); });
  sock.on('timeout', () => { report('腾讯云 TLS 证书', false, '连接超时'); sock.destroy(); resolve(); });
});

console.log(`# 站点监控报告 ${new Date().toISOString()}\n`);
console.log('检查项 | 结果\n--- | ---');
for (const l of lines) console.log(l);
console.log(fail ? `\n**${fail} 项 FAIL**` : '\n全部通过');
process.exit(fail ? 1 : 0);
