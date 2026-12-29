// 公共目录分类覆盖层读取与发布（纯协调逻辑，api 可注入测试）
// 每次写入前先拉服务端最新 revision 与覆盖表再合并单点修改，带 baseRevision 乐观锁 PUT；409 冲突自动重拉重试一次。

export async function refreshPublicCatalog({ api, index, onCached = null }) {
  try {
    const res = await api.getPublicOverrides();
    if (!res || !res.overrides || typeof res.overrides !== 'object' || !Number.isInteger(res.revision)) return { ok: false };
    index.replacePublicDrafts(res.overrides);
    if (onCached) onCached({ revision: res.revision, overrides: res.overrides });
    return { ok: true, revision: res.revision };
  } catch {
    return { ok: false }; // 离线或开发态无后端时保留本地缓存的公共覆盖，不打断地图首屏
  }
}

export function createPublicCatalogPublisher({ api, index, onCached = null }) {
  async function publishChange({ placeId, draft = null }) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const cur = await api.getPublicOverrides();
        if (!cur || !cur.overrides || typeof cur.overrides !== 'object') throw Object.assign(new Error('读取公共覆盖失败'), { status: 0 });
        const next = { ...cur.overrides };
        if (draft) next[placeId] = { categoryId: draft.categoryId, facets: [...(draft.facets || [])] };
        else delete next[placeId];
        const res = await api.putPublicOverrides(next, cur.revision);
        if (!res || !res.overrides || !Number.isInteger(res.revision)) throw Object.assign(new Error('发布响应格式异常'), { status: 0 });
        index.replacePublicDrafts(res.overrides);
        if (onCached) onCached({ revision: res.revision, overrides: res.overrides });
        return { ok: true, revision: res.revision };
      } catch (err) {
        const conflict = err && (err.status === 409 || err.code === 'revision-conflict');
        if (conflict && attempt === 0) continue;
        return { ok: false, message: conflict ? '公共分类刚被其他管理员修改，请再点一次保存' : ('发布失败：' + ((err && err.message) || '网络异常')) };
      }
    }
    return { ok: false, message: '公共分类发布未完成，请重试' };
  }

  return { publishChange };
}
