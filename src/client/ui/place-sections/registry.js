// PlaceCard Section 插件注册表与声明式布局预设（即插即用：新增 Section 只需在此注册并在 CARD_PRESETS 引用）
import { headerSection, introSection, metaSection, navSection, quickSection } from './sections-core.js';
import { ratingsSection, taxonomySection, mediaSection, momentsSection } from './sections-panels.js';

export const SECTION_REGISTRY = new Map([
  ['header', headerSection],
  ['intro', introSection],
  ['meta', metaSection],
  ['nav', navSection],
  ['quick', quickSection],
  ['ratings', ratingsSection],
  ['taxonomy', taxonomySection],
  ['media', mediaSection],
  ['moments', momentsSection],
]);

export const CARD_PRESETS = {
  // 唯一详情卡默认版式（以「完整档案」紧凑骨架为底）：
  // 标题/外文/标签+分类管理 → 分类面板(默认收) → 正文+备注 → 两列档案格 → 荧光黄主导航+轻文字链接 → 打卡/打分/分享 → 评分手风琴 → 实拍照片 → 朋友心得
  detail: ['header', 'taxonomy', 'intro', 'meta', 'nav', 'quick', 'ratings', 'media', 'moments'],
};

/** 纯校验：Preset 引用的 Section 必须全部注册且顺序无重复（供质量门调用） */
export function validatePresets(registry = SECTION_REGISTRY, presets = CARD_PRESETS) {
  const errors = [];
  for (const [name, list] of Object.entries(presets || {})) {
    if (!Array.isArray(list) || !list.length) { errors.push(`Preset ${name} 为空`); continue; }
    const seen = new Set();
    for (const id of list) {
      if (!registry.has(id)) errors.push(`Preset ${name} 引用了未注册的 Section：${id}`);
      if (seen.has(id)) errors.push(`Preset ${name} 重复引用 Section：${id}`);
      seen.add(id);
    }
  }
  return errors;
}
