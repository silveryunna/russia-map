// 私人米其林维度与成员公开评分汇总（纯函数，前后端共用）
// 维度口径与 AGENTS 一致（全部正向，5=最好）：
// 餐饮：口味/性价比/等位/环境；酒店：位置/景观/服务/性价比；景点与其它：出片/清净/可达/票价。

export function michelinDimsForPoint(point = {}) {
  const type = String(point.type || '');
  const tags = Array.isArray(point.tags) ? point.tags.join(' ') : String(point.tags || '');
  const s = `${type} ${tags}`;
  if (/餐|咖啡|茶|酒吧|美食|食品|夜宵|烘焙|甜|饭|面|火锅|烤/.test(s)) return ['口味', '性价比', '等位', '环境'];
  if (/酒店|旅馆|住宿|民宿|客栈|青旅|宾馆/.test(s)) return ['位置', '景观', '服务', '性价比'];
  return ['出片', '清净', '可达', '票价'];
}

const round1 = (n) => Math.round(n * 10) / 10;

/** 从一组公开心得的 rating（数值总分或维度分字典）聚合成员评分。只应传 visibility='public' 的 rating。 */
export function summarizeMemberRatings(ratings = []) {
  const valid = [];
  const dimSums = new Map(); // dim -> { sum, n }

  for (const r of Array.isArray(ratings) ? ratings : []) {
    if (typeof r === 'number' && Number.isFinite(r) && r >= 0 && r <= 5) {
      valid.push(r);
      continue;
    }
    if (r && typeof r === 'object' && !Array.isArray(r)) {
      const vals = [];
      for (const [k, v] of Object.entries(r)) {
        const num = Number(v);
        if (typeof v === 'number' && Number.isFinite(num) && num >= 0 && num <= 5) {
          vals.push(num);
          const cur = dimSums.get(k) || { sum: 0, n: 0 };
          cur.sum += num;
          cur.n += 1;
          dimSums.set(k, cur);
        }
      }
      if (vals.length) valid.push(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
  }

  if (!valid.length) return { count: 0, overall: null, dims: {} };
  const overall = round1(valid.reduce((a, b) => a + b, 0) / valid.length);
  const dims = {};
  for (const [k, v] of [...dimSums.entries()].sort()) dims[k] = round1(v.sum / v.n);
  return { count: valid.length, overall, dims };
}
