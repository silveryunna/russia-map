// type 受控词表 —— 单源派生自分类注册表 legacyTypes（src/domain/taxonomy/registry.js）
// 消费方：tools/check-data.mjs、tools/check-route-contract.mjs、tools/check-sample-data.mjs、tools/migrate-types.mjs。
// 修改分类与受控 type 映射只改分类注册表，本文件只做数组投影，不再维护第二份词表。
import { CONTROLLED_TYPES } from '../src/domain/taxonomy/registry.js';

export const TYPE_VOCAB = [...CONTROLLED_TYPES];
