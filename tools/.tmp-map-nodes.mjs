import { readFileSync } from 'node:fs';

const src = readFileSync('src/pages/map.js', 'utf8');

// 1) 把源码切成 [start, end) 区间的顶层语句节点（利用逐行括号深度 + 跳过字符串/模板/注释）
// 简单可靠方式：先做「括号深度掩码」——每个字符位置标记是否在字符串/模板/注释/正则内部，仅对代码区字符做深度计数
function maskNonCode(s) {
  const arr = s.split('');
  let i = 0;
  const n = s.length;
  let prevMeaningful = '';
  const stack = [];
  const blank = (from, to) => { for (let k = from; k < to; k++) if (arr[k] !== '\n') arr[k] = ' '; };
  while (i < n) {
    const c = s[i], nx = s[i + 1], top = stack[stack.length - 1];
    if (top === 'template') {
      if (c === '\\') { blank(i, i + 2); i += 2; continue; }
      if (c === '`') { blank(i, i + 1); stack.pop(); i++; continue; }
      if (c === '$' && nx === '{') { blank(i, i + 2); stack.push('expr'); prevMeaningful = '{'; i += 2; continue; }
      blank(i, i + 1); i++; continue;
    }
    if (c === '/' && nx === '/') { while (i < n && s[i] !== '\n') { blank(i, i + 1); i++; } continue; }
    if (c === '/' && nx === '*') { blank(i, i + 2); i += 2; while (i < n && !(s[i] === '*' && s[i + 1] === '/')) { blank(i, i + 1); i++; } blank(i, i + 2); i += 2; continue; }
    if (c === "'" || c === '"') { const q = c; blank(i, i + 1); i++; while (i < n && s[i] !== q) { if (s[i] === '\\') blank(i, i + 1), i++; blank(i, i + 1); i++; } blank(i, i + 1); i++; prevMeaningful = 'str'; continue; }
    if (c === '`') { blank(i, i + 1); stack.push('template'); i++; prevMeaningful = 'str'; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '}') {
      if (top === 'expr') stack.pop();
    }
    if (c === '/') {
      const canRegex = !prevMeaningful || /[({[,=:!?&|;]/.test(prevMeaningful) || ['return', 'typeof', 'case', 'in', 'of'].includes(prevMeaningful);
      if (canRegex) {
        blank(i, i + 1); i++;
        let inCls = false;
        while (i < n && s[i] !== '\n') {
          if (s[i] === '\\') { blank(i, i + 2); i += 2; continue; }
          if (s[i] === '[') inCls = true; else if (s[i] === ']') inCls = false;
          else if (s[i] === '/' && !inCls) break;
          blank(i, i + 1); i++;
        }
        blank(i, i + 1); i++;
        while (i < n && /[a-z]/i.test(s[i])) { blank(i, i + 1); i++; }
        prevMeaningful = 're';
        continue;
      }
    }
    prevMeaningful = c;
    i++;
  }
  return arr.join('');
}

const masked = maskNonCode(src);
const nodes = [];
let start = 0;
let brace = 0, paren = 0, bracket = 0;
let i = 0;
const n = masked.length;

function nameOfStatement(text) {
  const t = text.trim();
  let m = t.match(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/);
  if (m) return { kind: 'function', names: [m[1]] };
  m = t.match(/^(?:export\s+)?class\s+(\w+)/);
  if (m) return { kind: 'class', names: [m[1]] };
  m = t.match(/^(let|const)\s+([\s\S]+)$/);
  if (m) {
    // 解析顶层逗号分隔的变量名（忽略括号内逗号）
    const left = m[2];
    const names = [];
    let d = 0, cur = '';
    const mm = maskNonCode(left);
    for (let k = 0; k < left.length; k++) {
      const ch = mm[k];
      if (ch === '(' || ch === '[' || ch === '{') d++;
      if (ch === ')' || ch === ']' || ch === '}') d--;
      if (ch === ',' && d === 0) { const id = cur.trim().match(/^([A-Za-z_$][\w$]*)/); if (id) names.push(id[1]); cur = ''; }
      else cur += ch;
    }
    const id = cur.trim().match(/^([A-Za-z_$][\w$]*)/); if (id) names.push(id[1]);
    return { kind: 'var', names };
  }
  if (/^import\b/.test(t)) return { kind: 'import', names: [] };
  return { kind: 'stmt', names: [] };
}

// 顶层语句切分规则：在 brace/paren/bracket 都为 0 时：
// - 行首（或当前语句起始）为 import → 到分号或行尾闭合引号处结束；
// - function/class 声明 → 当遇到函数体大括号闭合使 brace 回到 0 且后面无 `;` 或立即闭合后结束（类/函数声明不需要分号，但若紧跟 `(` IIFE 处理成 expr）；
// - const/let/var 或表达式语句 → 直到 brace/paren/bracket 均 0 且遇到 `;`（或行尾且下一非空行不是运算符延续）。
while (i < n) {
  // 跳过纯空白区间（留给前导注释：回溯注释归属到下一条）
  while (i < n && /\s/.test(masked[i])) i++;
  if (i >= n) break;
  const stmtStart = i;
  brace = 0; paren = 0; bracket = 0;
  let started = false, isFuncOrClass = false, isImport = false;
  // 跳过前导注释（注释已被 mask 成空格，这里不需要处理）
  const restHead = src.slice(i, i + 40).trimStart();
  isImport = /^import\b/.test(restHead);
  isFuncOrClass = /^(?:export\s+)?(?:async\s+)?(?:function|class)\b/.test(restHead);

  let end = -1;
  for (; i < n; i++) {
    const ch = masked[i];
    if (ch === '{') { brace++; started = true; }
    else if (ch === '}') {
      brace--;
      if (isFuncOrClass && brace === 0 && paren === 0 && bracket === 0) {
        // 函数/类体闭合：看后面紧跟的非空字符是否是 `;`（表达式）或直接结束
        let j = i + 1; while (j < n && /\s/.test(src[j]) && src[j] !== '\n') j++;
        if (src[j] === ';') { i = j + 1; end = i; } else { end = i + 1; }
        break;
      }
    } else if (ch === '(') paren++;
    else if (ch === ')') paren--;
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket--;

    if (brace === 0 && paren === 0 && bracket === 0) {
      if (isImport) {
        // import 结束条件：分号 或 当前行闭合引号后下一字符是换行
        if (ch === ';') { end = i + 1; break; }
      } else if (ch === ';') { end = i + 1; break; }
      else if (ch === '\n' && started && brace === 0 && paren === 0 && bracket === 0) {
        // 没有分号的多行语句只有在非延续行才断；检查下一非空行是否以 . / ( / , / : / ? 等延续符开头
        let j = i + 1; while (j < n && /\s/.test(src[j])) j++;
        const nextCh = src[j] || '';
        if (!/[.(,:?&|+*/=]/.test(nextCh) || nextCh === '') {
          // 若当前语句无 {} 块（如纯 let 多变量无分号），在换行处结束
          end = i + 1; break;
        }
      }
    }
  }
  if (end < 0) end = n;
  const text = src.slice(stmtStart, end);
  const info = nameOfStatement(text);
  nodes.push({ ...info, text, lineStart: src.slice(0, stmtStart).split('\n').length, lineEnd: src.slice(0, end).split('\n').length });
  i = end;
}

// 校验：节点拼接与原文非空白一致（不能丢任何非空白代码）
const nonWs = (s) => s.replace(/\s/g, '').length;
const sumLen = nodes.reduce((a, nd) => a + nonWs(nd.text), 0);
console.log('total non-ws:', nonWs(src), 'sum nodes non-ws:', sumLen, 'nodes:', nodes.length);
for (const nd of nodes) {
  if (nd.kind === 'stmt') console.log('STMT node:', JSON.stringify(nd.text.slice(0, 100)));
}
console.log(nodes.map((nd, idx) => `${idx} [${nd.lineStart}-${nd.lineEnd}] ${nd.kind} (${nd.names.join(',') || '-'})`).join('\n'));

export { nodes, maskNonCode };
