/*
  The MIT License

  Copyright (c) 2017-2019 EclipseSource Munich
  https://github.com/eclipsesource/jsonforms

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in
  all copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
  THE SOFTWARE.
*/
// 改编自 @jsonforms/core packages/core/src/util/{runtime,resolvers,path,uischema}.ts（MIT，原版保留上方许可证头）：
// 1) TS 转为纯 JS；2) 去除 lodash（has/isEmpty）与 ajv 外部依赖，改为零依赖确定性 JSON Pointer 解析与轻量 schema 断言，
//    使本模块可在浏览器与 Node 直接 import 而不增加打包负担；3) 支持 LEAF / AND / OR / schema / validate 五种条件。

export const RuleEffect = {
  SHOW: 'SHOW',
  HIDE: 'HIDE',
  ENABLE: 'ENABLE',
  DISABLE: 'DISABLE',
  READONLY: 'READONLY',
  WRITABLE: 'WRITABLE',
};

const has = (obj, key) => !!obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
const isEmpty = (s) => s === undefined || s === null || s === '';

export function composePaths(path1, path2) {
  let p1 = path1;
  if (!isEmpty(path1) && !isEmpty(path2) && !path2.startsWith('[')) p1 = path1 + '.';
  if (isEmpty(p1)) return path2;
  if (isEmpty(path2)) return p1;
  return `${p1}${path2}`;
}

function decodePointerSegment(seg) {
  try { return decodeURIComponent(String(seg).replace(/~1/g, '/').replace(/~0/g, '~')); } catch { return String(seg); }
}

export function toDataPathSegments(schemaPath) {
  const segments = String(schemaPath || '').split('/').map(decodePointerSegment);
  const startFromRoot = segments[0] === '#' || segments[0] === '';
  const dataSegments = [];
  let i = startFromRoot ? 1 : 0;
  while (i < segments.length) {
    const segment = segments[i];
    if ((segment === 'anyOf' || segment === 'allOf' || segment === 'oneOf') && /^\d+$/.test(segments[i + 1] || '')) {
      i += 2;
    } else if (segment === 'then' || segment === 'else') {
      i += 1;
    } else if (segment === 'properties' || segment === 'items') {
      if (segment === 'properties' && i + 1 < segments.length) { dataSegments.push(segments[i + 1]); i += 2; }
      else { i += 1; }
    } else {
      if (segment !== '') dataSegments.push(segment);
      i += 1;
    }
  }
  return dataSegments;
}

export const isScopable = (obj) => !!obj && typeof obj === 'object';
export const isScoped = (obj) => isScopable(obj) && typeof obj.scope === 'string';

export const composeWithUi = (scopableUi, path) => {
  if (!isScoped(scopableUi)) return path ?? '';
  const segments = toDataPathSegments(scopableUi.scope);
  if (!segments.length) return path ?? '';
  return composePaths(path, segments.join('.'));
};

export const resolveData = (instance, dataPath) => {
  if (isEmpty(dataPath)) return instance;
  const dataPathSegments = String(dataPath).split('.');
  return dataPathSegments.reduce((curInstance, decodedSegment) => {
    if (!curInstance || !has(curInstance, decodedSegment)) return undefined;
    return curInstance[decodedSegment];
  }, instance);
};

// 轻量确定性 schema 子集断言（覆盖点位表单条件常用的 const/enum/type/范围/长度/required/not；未知关键字默认放行）
export function matchSchemaSubset(value, schema) {
  if (!schema || typeof schema !== 'object') return true;
  if (has(schema, 'const') && value !== schema.const) return false;
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => e === value)) return false;
  if (schema.type) {
    const t = schema.type;
    const okType = t === 'string' ? typeof value === 'string'
      : t === 'number' ? (typeof value === 'number' && Number.isFinite(value))
        : t === 'integer' ? Number.isInteger(value)
          : t === 'boolean' ? typeof value === 'boolean'
            : t === 'array' ? Array.isArray(value)
              : t === 'object' ? (!!value && typeof value === 'object' && !Array.isArray(value))
                : t === 'null' ? value === null : true;
    if (!okType) return false;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (typeof schema.minimum === 'number' && value < schema.minimum) return false;
    if (typeof schema.maximum === 'number' && value > schema.maximum) return false;
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) return false;
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) return false;
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) return false;
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) return false;
  }
  if (schema.required && typeof value === 'object' && value !== null) {
    for (const k of schema.required) if (!has(value, k)) return false;
  }
  if (schema.not && matchSchemaSubset(value, schema.not)) return false;
  return true;
}

const isAndCondition = (condition) => condition && condition.type === 'AND';
const isOrCondition = (condition) => condition && condition.type === 'OR';
const isLeafCondition = (condition) => condition && condition.type === 'LEAF';
const isSchemaCondition = (condition) => has(condition, 'schema');
const isValidateFunctionCondition = (condition) => has(condition, 'validate') && typeof condition.validate === 'function';

const evaluateCondition = (data, uischema, condition, path = '', config = {}) => {
  if (!condition) return true;
  if (isAndCondition(condition)) {
    return (condition.conditions || []).every((c) => evaluateCondition(data, uischema, c, path, config));
  }
  if (isOrCondition(condition)) {
    return (condition.conditions || []).some((c) => evaluateCondition(data, uischema, c, path, config));
  }
  if (isLeafCondition(condition)) {
    const value = resolveData(data, composeWithUi(condition, path));
    return value === condition.expectedValue;
  }
  if (isSchemaCondition(condition)) {
    const value = resolveData(data, composeWithUi(condition, path));
    if (condition.failWhenUndefined && value === undefined) return false;
    return matchSchemaSubset(value, condition.schema);
  }
  if (isValidateFunctionCondition(condition)) {
    const value = resolveData(data, composeWithUi(condition, path));
    return !!condition.validate({ data: value, fullData: data, path, uischemaElement: uischema, config });
  }
  return true;
};

export const isRuleFulfilled = (uischema, data, path = '', config = {}) =>
  !!(uischema && uischema.rule) && evaluateCondition(data, uischema, uischema.rule.condition, path, config);

export const evalVisibility = (uischema, data, path = '', config = {}) => {
  if (!uischema || !uischema.rule) return true;
  const fulfilled = isRuleFulfilled(uischema, data, path, config);
  switch (uischema.rule.effect) {
    case RuleEffect.HIDE: return !fulfilled;
    case RuleEffect.SHOW: return fulfilled;
    default: return true;
  }
};

export const evalEnablement = (uischema, data, path = '', config = {}) => {
  if (!uischema || !uischema.rule) return true;
  const fulfilled = isRuleFulfilled(uischema, data, path, config);
  switch (uischema.rule.effect) {
    case RuleEffect.DISABLE: return !fulfilled;
    case RuleEffect.ENABLE: return fulfilled;
    default: return true;
  }
};

export const evalReadonly = (uischema, data, path = '', config = {}) => {
  if (!uischema || !uischema.rule) return false;
  const fulfilled = isRuleFulfilled(uischema, data, path, config);
  switch (uischema.rule.effect) {
    case RuleEffect.WRITABLE: return !fulfilled;
    case RuleEffect.READONLY: return fulfilled;
    default: return false;
  }
};

export const hasShowRule = (uischema) =>
  !!(uischema && uischema.rule && (uischema.rule.effect === RuleEffect.SHOW || uischema.rule.effect === RuleEffect.HIDE));

export const hasEnableRule = (uischema) =>
  !!(uischema && uischema.rule && (uischema.rule.effect === RuleEffect.ENABLE || uischema.rule.effect === RuleEffect.DISABLE));

export const hasReadonlyRule = (uischema) =>
  !!(uischema && uischema.rule && (uischema.rule.effect === RuleEffect.READONLY || uischema.rule.effect === RuleEffect.WRITABLE));
