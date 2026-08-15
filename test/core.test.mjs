/**
 * core.test.mjs — 求解器移植与核心模型验证
 * 运行：node test/core.test.mjs
 */
import {
  initTables, solve, solution, verify, makeCube, applyMove,
  getTwist, getFlip, toCubieCube, toFaceCube, faceletsToString, isReady,
} from '../src/core/solver/solverCore.js';

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; }
  else { fail++; console.error('  ✗ FAIL: ' + msg); }
}
function section(name) { console.log('\n=== ' + name + ' ==='); }

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

function applyMoveString(cube, mv) {
  const axis = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 }[mv[0]];
  let power = 1;
  if (mv.length > 1) power = mv[1] === '2' ? 2 : 3;
  applyMove(cube, axis, power);
}

function randomMoves(count, rng) {
  const axes = [0, 1, 2, 3, 4, 5];
  const moves = [];
  let last = -1;
  for (let i = 0; i < count; i++) {
    let a;
    do { a = axes[(rng() * 6) | 0]; } while (a === last);
    last = a;
    moves.push(a * 3 + ((rng() * 3) | 0)); // 0..17
  }
  return moves;
}

function stateFromMoves(moves) {
  const c = makeCube();
  for (const m of moves) {
    const axis = (m / 3) | 0, power = m % 3 + 1;
    applyMove(c, axis, power);
  }
  return c;
}

// ---------------------------------------------------------------
section('表生成');
let t0 = Date.now();
initTables((stage, pct) => {
  if (pct === 0 || pct === 100) process.stdout.write(`  [${stage}] ${pct}% `);
});
console.log(`\n  表生成耗时: ${((Date.now() - t0) / 1000).toFixed(2)}s`);
assert(isReady(), 'tables ready');

// ---------------------------------------------------------------
section('基础坐标（已解状态）');
{
  const c = makeCube();
  assert(getTwist(c) === 0, 'twist=0');
  assert(getFlip(c) === 0, 'flip=0');
}

// ---------------------------------------------------------------
section('已解状态求解');
{
  const r = solve(SOLVED);
  assert(r.error === 0 && r.moves.length === 0, '已解状态应返回空解法，实际: ' + JSON.stringify(r));
}

// ---------------------------------------------------------------
section('单个转动求解（校验记号语义）');
{
  const names = ['U', 'R', 'F', 'D', 'L', 'B'];
  const expected = {};
  for (let axis = 0; axis < 6; axis++) {
    for (let power = 1; power <= 3; power++) {
      const c = makeCube();
      applyMove(c, axis, power);
      const s = faceletsToString(toFaceCube(c));
      const r = solve(s);
      assert(r.error === 0 && r.moves.length === 1, `${names[axis]}${power === 2 ? '2' : power === 3 ? "'" : ''} 应 1 步解出, 实际: ${JSON.stringify(r.moves)}`);
      if (r.error === 0) {
        // 解出的单步必须能复原该状态
        const c2 = toCubieCube(s);
        for (const mv of r.moves) applyMoveString(c2, mv);
        const back = faceletsToString(toFaceCube(c2));
        assert(back === SOLVED, `单步还原校验 ${names[axis]}${power} → ${r.moves.join(' ')}`);
        expected[`${axis},${power}`] = r.moves[0];
      }
    }
  }
  console.log('  单步解:', JSON.stringify(expected));
  assert(expected['1,1'] === 'R' || expected['1,1'] === "R'", 'R 一步应解为 R 或 R\'，实际 ' + expected['1,1']);
}

// ---------------------------------------------------------------
section('随机打乱 → 求解 → 复原（黑盒验证）');
{
  let seed = 12345;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let maxLen = 0, total = 0, solvedCount = 0;
  const N = 40;
  for (let t = 0; t < N; t++) {
    const moves = randomMoves(20 + ((rng() * 6) | 0), rng);
    const c = stateFromMoves(moves);
    const s = faceletsToString(toFaceCube(c));
    assert(verify(toCubieCube(s)) === 0, `随机状态合法 (t=${t})`);
    const t1 = Date.now();
    const r = solve(s, { timeoutMs: 20000 });
    const dt = Date.now() - t1;
    if (r.error !== 0) { console.error(`  求解失败 t=${t}: error=${r.error}`); continue; }
    total += r.moves.length; maxLen = Math.max(maxLen, r.moves.length);
    const c2 = toCubieCube(s);
    for (const mv of r.moves) applyMoveString(c2, mv);
    const back = faceletsToString(toFaceCube(c2));
    if (back === SOLVED) solvedCount++;
    else console.error(`  复原失败 t=${t}: 解=${r.moves.join(' ')}`);
    if (dt > 2000) console.log(`  t=${t} 步数=${r.moves.length} 耗时=${dt}ms`);
  }
  assert(solvedCount === N, `全部随机状态均成功复原 (${solvedCount}/${N})`);
  console.log(`  平均步数=${(total / Math.max(1, solvedCount)).toFixed(1)}, 最大步数=${maxLen}`);
}

// ---------------------------------------------------------------
section('非法状态检测');
{
  // 交换两个相邻贴纸 → 边缘颜色重复
  const bad = SOLVED.split('');
  bad[7] = 'F'; // U8 变 F
  bad[19] = 'U'; // F2 变 U
  const r = solve(bad.join(''));
  assert(r.error !== 0, '非法状态应报错, 实际 error=' + r.error);
  // 颜色数量不对
  const bad2 = SOLVED.split('');
  bad2[0] = 'R';
  const r2 = solve(bad2.join(''));
  assert(r2.error === 1, '颜色数量错误应报 code=1, 实际 ' + r2.error);
}

// ---------------------------------------------------------------
section('toCubieCube / toFaceCube 往返');
{
  let seed = 999;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let t = 0; t < 20; t++) {
    const c = stateFromMoves(randomMoves(15, rng));
    const s = faceletsToString(toFaceCube(c));
    const c2 = toCubieCube(s);
    const s2 = faceletsToString(toFaceCube(c2));
    assert(s === s2, `往返一致 (t=${t})`);
  }
}

// ---------------------------------------------------------------
section('3D 模型转动与求解器转动表交叉验证');
{
  const { CubeModel } = await import('../src/core/cubeModel.js');
  const names = ['U', 'R', 'F', 'D', 'L', 'B'];
  let allMatch = true;
  for (let axis = 0; axis < 6; axis++) {
    for (let power = 1; power <= 3; power++) {
      // 求解器侧
      const c = makeCube();
      applyMove(c, axis, power);
      const expected = faceletsToString(toFaceCube(c));
      // 3D 模型侧
      const model = new CubeModel();
      model.applyMove(axis, power);
      const actual = model.toKociembaString();
      if (actual !== expected) {
        allMatch = false;
        console.error(`  ✗ ${names[axis]}${power} 不匹配:\n    model:  ${actual}\n    solver: ${expected}`);
      }
    }
  }
  assert(allMatch, '18 种转动的 3D 模型与求解器转动表完全一致');

  // 记号应用 + 求解闭环
  let seed = 424242;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const model = new CubeModel();
  model.randomScramble(20, rng);
  const s = model.toKociembaString();
  const r = solve(s);
  assert(r.error === 0, '3D 模型随机状态可求解');
  if (r.error === 0) {
    for (const mv of r.moves) model.applyNotation(mv);
    assert(model.toKociembaString() === SOLVED, '3D 模型按解逐步应用后回到已解');
  }
}

// ---------------------------------------------------------------
section('深度限制与超时');
{
  let seed = 777;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const c = stateFromMoves(randomMoves(16, rng));
  const s = faceletsToString(toFaceCube(c));
  const r = solve(s, { maxDepth: 2, timeoutMs: 1000 });
  assert(r.error === 7, 'maxDepth 过小应报错 code=7, 实际 ' + r.error);
}

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
