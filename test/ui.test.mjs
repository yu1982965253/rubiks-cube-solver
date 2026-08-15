/**
 * ui.test.mjs — 基于 jsdom 的 UI 端到端测试
 * 用真实求解器（solverCore 直接在本进程运行）驱动页面流程：
 * 初始化 → 调色板/展开图交互 → 随机打乱 → 求解 → 逐步指引 → 完成
 *
 * 运行：node test/ui.test.mjs
 */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';

// ---------------- 收集错误
const errors = [];
process.on('uncaughtException', (e) => { console.error('UNCAUGHT:', e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error('REJECTION:', e); process.exit(1); });

// ---------------- jsdom 环境
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const dom = new JSDOM(html, {
  url: 'http://localhost:5173/',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});
const { window } = dom;
// Node 的部分全局（navigator/localStorage）是只读 getter，需用 defineProperty 覆盖
for (const [name, value] of Object.entries({
  window,
  document: window.document,
  localStorage: window.localStorage,
  navigator: window.navigator,
  // performance 保留 Node 原生实现（jsdom 的 performance.now 会无限递归）
})) {
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}
global.requestAnimationFrame = window.requestAnimationFrame.bind(window);
global.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
global.ResizeObserver = class {
  constructor(cb) { this.cb = cb; }
  observe() {}
  disconnect() {}
  unobserve() {}
};
console.log('STEP: resize observer set');

// ---------------- three 桩（Proxy 自动桩，覆盖 WebGL 渲染之外的代码路径）
const stubPath = new URL('./stubs/three-stub.mjs', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three' ||
        specifier.startsWith('three/examples/jsm/controls/') ||
        specifier.startsWith('three/examples/jsm/geometries/')) {
      return { url: stubPath, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

// ---------------- Worker 桩（用真实求解器在本进程运行）
const { initTables, solve } = await import('../src/core/solver/solverCore.js');
class FakeWorker {
  constructor() { this.handlers = {}; this._onmsg = null; }
  set onmessage(fn) { this._onmsg = fn; }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  removeEventListener() {}
  postMessage(msg) {
    if (msg.type === 'init') {
      setTimeout(() => {
        initTables(() => {});
        this._emit({ data: { type: 'ready' } });
      }, 10);
    } else if (msg.type === 'solve') {
      setTimeout(() => {
        const res = solve(msg.facelets, { maxDepth: 24, timeoutMs: 15000 });
        this._emit({ data: { type: 'solved', id: msg.id, moves: res.moves, error: res.error } });
      }, 10);
    }
  }
  _emit(evt) { if (this.handlers.message) this.handlers.message(evt); if (this._onmsg) this._onmsg(evt); }
}
global.Worker = FakeWorker;

// ---------------- 断言工具
let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; }
  else { fail++; console.error('  ✗ FAIL: ' + msg); }
}
function section(name) { console.log('\n=== ' + name + ' ==='); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
function click(el) { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }

// ---------------- 加载应用
await import('../src/main.js');
await sleep(400);

// ---------------- 测试
const qa = (sel) => Array.from(document.querySelectorAll(sel));

section('初始渲染');
{
  assert(qa('.swatch').length === 6, '调色板 6 个色块');
  assert(qa('.net-cell').length === 54, '展开图 54 个格');
  assert(document.querySelectorAll('canvas').length >= 1, '3D canvas 存在');
  assert(qa('.count-chip').length === 6, '计数 6 个');
  assert($('tab-guide').disabled === true, '指引页签初始禁用');
  // 初始状态为已还原魔方（每种颜色 9 个），求解按钮应可用
  assert($('btn-solve').disabled === false, '初始（已还原）状态下求解按钮可用');
}

section('重置（回到已还原状态）');
{
  click($('btn-clear'));
  const counts = qa('.count-chip');
  assert(counts.every((c) => c.textContent.includes('9/9')), '重置后每种颜色 9/9（已还原状态）');
  assert($('btn-solve').disabled === false, '重置后求解按钮可用');
}

section('调色板与展开图交互');
{
  // 选红色(1)，点击展开图第 0 格（U 面白格）→ 红 10/9、白 8/9
  const swatches = qa('.swatch');
  click(swatches[1]);
  assert(swatches[1].classList.contains('selected'), '红色被选中');
  const cells = qa('.net-cell');
  click(cells[0]);
  let counts = qa('.count-chip');
  assert(counts[1].textContent.includes('10/9'), '红色计数变为 10/9，实际: ' + counts[1].textContent);
  assert(counts[0].textContent.includes('8/9'), '白色计数变为 8/9，实际: ' + counts[0].textContent);
  // 涂回白色恢复
  click(swatches[0]);
  click(cells[0]);
  counts = qa('.count-chip');
  assert(counts.every((c) => c.textContent.includes('9/9')), '涂回后恢复 9/9');
}

section('随机打乱');
{
  click($('btn-scramble'));
  const counts = qa('.count-chip');
  assert(counts.every((c) => c.textContent.includes('9/9')), '打乱后每种颜色 9/9');
  assert($('btn-solve').disabled === false, '求解按钮可用');
}

section('求解与逐步指引');
await (async () => {
  // 等待求解器就绪
  let ready = false;
  for (let i = 0; i < 50; i++) {
    if ($('solver-status').textContent.includes('就绪')) { ready = true; break; }
    await sleep(200);
  }
  assert(ready, '求解器就绪（状态文本: ' + $('solver-status').textContent + '）');
  if (!ready) return;

  click($('btn-solve'));
  // 等待进入指引
  let inGuide = false;
  for (let i = 0; i < 40; i++) {
    if (!$('view-guide').classList.contains('hidden')) { inGuide = true; break; }
    await sleep(200);
  }
  assert(inGuide, '求解后切换到指引页');
  if (!inGuide) {
    console.error('  input-msg: ' + $('input-msg').textContent);
    return;
  }
  const n = qa('.move-chip').length;
  assert(n > 0 && n <= 24, '解法步数合理（' + n + ' 步）');
  assert($('step-progress').textContent.includes('第 1 /'), '步骤进度显示第 1 步');
  const firstMove = $('step-move').textContent;
  assert(/^[URFDLB][2']?$/.test(firstMove), '记号格式正确: ' + firstMove);

  // 逐步点击下一步直到完成（最多 30 秒）
  let completed = false;
  const tStart = Date.now();
  while (Date.now() - tStart < 30000) {
    if ($('step-move').textContent === '🎉') { completed = true; break; }
    click($('btn-next'));
    await sleep(120);
  }
  assert(completed, '逐步完成后显示完成态');
  assert($('step-desc').textContent.includes('还原完成'), '完成文案正确');
  assert($('step-hint').textContent.includes('复原'), '完成提示文案');
})();

section('回到录入页');
{
  click($('tab-input'));
  assert(!$('view-input').classList.contains('hidden'), '录入页可见');
  assert(qa('.count-chip').every((c) => c.textContent.includes('9/9')), '状态保留');
}

// ---------------- 汇总
await sleep(200);
console.log('\nJS 运行时错误: ' + (errors.length ? JSON.stringify(errors) : '无'));
console.log(`结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail === 0 && errors.length === 0 ? 0 : 1);
