/**
 * main.js — 应用主控制器
 * 录入（调色板 + 展开图 + 3D 点击）→ Kociemba 最优求解 → 逐步指引还原
 */
import { CubeModel } from './core/cubeModel.js';
import { Cube3D } from './view/cube3d.js';
import { NetView } from './view/net.js';
import { COLOR_HEX, COLOR_CN, FACE_NAMES, FACE_AXIS_CN } from './core/facelets.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- 状态
const model = new CubeModel();
let currentColor = 0;
let solution = null;
let step = 0;
let animating = false;
let currentTab = 'input';

// ---------------------------------------------------------------- 求解 Worker
let worker = null;
let solverReady = false;
let solveReqId = 0;
const pendingSolves = new Map();

const ERROR_MESSAGES = {
  1: '每种颜色都必须恰好 9 个，请检查录入是否完整',
  '-2': '棱块有误：存在重复或缺失的棱块颜色组合',
  '-3': '翻转错误：某个棱块需要翻转（该状态在实体魔方上不可能出现）',
  '-4': '角块有误：存在重复或缺失的角块颜色组合',
  '-5': '扭转错误：某个角块需要扭转（该状态在实体魔方上不可能出现）',
  '-6': '奇偶校验错误：两个角块或两个棱块需要交换（该状态在实体魔方上不可能出现）',
  7: '未在限制深度内找到解法',
  8: '求解超时，请重试',
};

function initWorker() {
  worker = new Worker(new URL('./core/solver/solverWorker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const msg = e.data;
    if (msg.type === 'progress') {
      $('solver-status').textContent = `求解表生成中… ${msg.pct}%`;
    } else if (msg.type === 'ready') {
      solverReady = true;
      $('solver-status').textContent = '求解器就绪 ✓';
      $('solver-status').classList.add('ok');
      updateSolveButton();
    } else if (msg.type === 'solved') {
      const p = pendingSolves.get(msg.id);
      if (p) {
        pendingSolves.delete(msg.id);
        p.resolve({ moves: msg.moves, error: msg.error });
      }
    }
  };
  worker.postMessage({ type: 'init' });
}

function requestSolve(facelets, maxDepth = 24, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const id = ++solveReqId;
    pendingSolves.set(id, { resolve });
    worker.postMessage({ type: 'solve', id, facelets, maxDepth, timeoutMs });
  });
}

/** 先尝试深度 21（快速、通常 20 步内），失败再回退深度 24 */
async function requestSolveWithRetry(facelets) {
  let res = await requestSolve(facelets, 21, 3000);
  if (res.error === 7 || res.error === 8) {
    res = await requestSolve(facelets, 24, 20000);
  }
  return res;
}

// ---------------------------------------------------------------- 3D 与展开图
const cube3d = new Cube3D($('cube3d'), {
  onStickerClick: (i) => {
    if (currentTab !== 'input') return;
    paintFacelet(i);
  },
});
const net = new NetView($('net'), {
  onCellClick: (i) => {
    if (currentTab !== 'input') return;
    paintSlot(i);
  },
});

// ---------------------------------------------------------------- 输入
function invalidateGuide() {
  if (solution) {
    solution = null;
    step = 0;
    $('tab-guide').disabled = true;
    cube3d.hideArrow();
    cube3d.clearHighlight();
  }
}

function paintFacelet(i) {
  invalidateGuide();
  model.setColor(i, currentColor);
  cube3d.updateSticker(i, model.facelets[i].pos, model.facelets[i].normal, currentColor);
  refreshInputViews();
  saveState();
}

function paintSlot(i) {
  invalidateGuide();
  model.setSlotColor(i, currentColor);
  cube3d.syncFromModel(model);
  refreshInputViews();
  saveState();
}

function refreshInputViews() {
  net.update(model.getSlotColors());
  updateCounts();
  updateSolveButton();
}

function updateCounts() {
  const counts = model.colorCounts();
  $('counts').innerHTML = '';
  for (let c = 0; c < 6; c++) {
    const chip = document.createElement('span');
    chip.className = 'count-chip' + (counts[c] === 9 ? ' ok' : '');
    chip.innerHTML = `<i style="background:${COLOR_HEX[c]}"></i>${COLOR_CN[c]} ${counts[c]}/9`;
    $('counts').appendChild(chip);
  }
}

function updateSolveButton() {
  const complete = model.isComplete();
  $('btn-solve').disabled = !complete || !solverReady;
  if (complete && !solverReady) $('btn-solve').title = '求解表仍在生成中';
}

function showInputMsg(text, isError = true) {
  const el = $('input-msg');
  el.textContent = text;
  el.className = 'msg' + (isError ? ' error' : ' ok');
}

function resetInput() {
  cube3d.clearBad();
  cube3d.clearHighlight();
  cube3d.hideArrow();
  model.reset();
  cube3d.syncFromModel(model);
  refreshInputViews();
  solution = null;
  step = 0;
  $('tab-guide').disabled = true;
  showInputMsg('');
  saveState();
}

function onScramble() {
  model.randomScramble(20);
  cube3d.syncFromModel(model);
  refreshInputViews();
  solution = null;
  step = 0;
  $('tab-guide').disabled = true;
  cube3d.clearBad();
  saveState();
}

// ---------------------------------------------------------------- 求解
async function onSolve() {
  const counts = model.colorCounts();
  if (!counts.every((c) => c === 9)) {
    showInputMsg('请先录入完整状态：每种颜色需要恰好 9 个');
    return;
  }
  const v = model.validate();
  if (!v.ok) {
    showInputMsg(v.messages.join('；'));
    cube3d.setModelForBad(model);
    cube3d.markBad([...v.badFacelets]);
    return;
  }
  cube3d.clearBad();
  if (!solverReady) {
    showInputMsg('求解表仍在生成中，请稍候…');
    return;
  }
  showOverlay('正在求解最优还原步骤…', '');
  let res;
  try {
    res = await requestSolveWithRetry(model.toKociembaString());
  } finally {
    hideOverlay();
  }
  if (res.error !== 0) {
    showInputMsg(ERROR_MESSAGES[res.error] || '求解失败，请检查输入');
    return;
  }
  solution = res.moves;
  if (solution.length === 0) {
    showInputMsg('魔方已经是还原状态！🎉', false);
    return;
  }
  startGuide();
}

// ---------------------------------------------------------------- 指引
function moveParts(mv) {
  const axis = FACE_NAMES.indexOf(mv[0]);
  const power = mv.length > 1 ? (mv[1] === '2' ? 2 : 3) : 1;
  return { axis, power };
}

function invertMove(mv) {
  const { axis, power } = moveParts(mv);
  const p = power === 1 ? 3 : power === 3 ? 1 : 2;
  return FACE_NAMES[axis] + (p === 1 ? '' : p === 2 ? '2' : "'");
}

function moveText(mv) {
  const { axis, power } = moveParts(mv);
  const dir = power === 1 ? '顺时针 90°' : power === 3 ? '逆时针 90°' : '旋转 180°';
  return `${FACE_AXIS_CN[axis]}面 ${dir}`;
}

function startGuide() {
  step = 0;
  $('tab-guide').disabled = false;
  switchTab('guide');
  renderMoveList();
  enterStep(0);
}

function enterStep(k) {
  if (k >= solution.length) return;
  const mv = solution[k];
  const { axis, power } = moveParts(mv);
  updateStepDisplay(k);
  animating = true;
  setGuideButtonsDisabled(true);
  cube3d.highlightFace(axis);
  cube3d.showArrow(axis, power);
  cube3d.animateMove(model, axis, power).then(() => {
    animating = false;
    setGuideButtonsDisabled(false);
    $('step-hint').textContent = '请在实体魔方上执行这一步，完成后点击「下一步」';
  });
}

function updateStepDisplay(k) {
  const mv = solution[k];
  $('step-progress').textContent = `第 ${k + 1} / ${solution.length} 步`;
  $('step-move').textContent = mv;
  $('step-desc').textContent = moveText(mv);
  $('step-hint').textContent = '演示中…';
  const chips = $('moves-list').children;
  for (let i = 0; i < chips.length; i++) {
    chips[i].className = 'move-chip' + (i < k ? ' done' : i === k ? ' current' : '');
  }
}

function renderMoveList() {
  const wrap = $('moves-list');
  wrap.innerHTML = '';
  solution.forEach((mv) => {
    const chip = document.createElement('span');
    chip.className = 'move-chip';
    chip.textContent = mv;
    wrap.appendChild(chip);
  });
}

function onNext() {
  if (animating) return;
  if (!solution) return;
  if (step >= solution.length - 1) {
    step++;
    complete();
    return;
  }
  step++;
  enterStep(step);
}

function onPrev() {
  if (animating) return;
  if (!solution || step <= 0) return;
  step--;
  const mv = solution[step];
  const { axis, power } = moveParts(invertMove(mv));
  animating = true;
  setGuideButtonsDisabled(true);
  cube3d.hideArrow();
  cube3d.clearHighlight();
  cube3d.animateMove(model, axis, power, { duration: 300 }).then(() => {
    animating = false;
    enterStep(step);
  });
}

function onReplay() {
  if (animating) return;
  if (!solution || step >= solution.length) return;
  const mv = solution[step];
  const { axis, power } = moveParts(invertMove(mv));
  // 瞬时撤销演示，再重播
  cube3d.hideArrow();
  cube3d.clearHighlight();
  model.applyMove(axis, power);
  cube3d.snapFromModel(model);
  enterStep(step);
}

function complete() {
  animating = false;
  setGuideButtonsDisabled(true);
  cube3d.hideArrow();
  cube3d.clearHighlight();
  $('step-progress').textContent = `第 ${solution.length} / ${solution.length} 步`;
  $('step-move').textContent = '🎉';
  $('step-desc').textContent = '还原完成！';
  $('step-hint').textContent = `共 ${solution.length} 步，你的魔方已经复原！`;
  renderMoveList();
  const chips = $('moves-list').children;
  for (const chip of chips) chip.className = 'move-chip done';
}

function setGuideButtonsDisabled(disabled) {
  $('btn-prev').disabled = disabled || step <= 0;
  $('btn-replay').disabled = disabled;
  $('btn-next').disabled = disabled;
}

// ---------------------------------------------------------------- 页签
function switchTab(tab) {
  if (tab === 'guide' && !solution) return;
  currentTab = tab;
  const isInput = tab === 'input';
  $('tab-input').classList.toggle('active', isInput);
  $('tab-guide').classList.toggle('active', !isInput);
  $('view-input').classList.toggle('hidden', !isInput);
  $('view-guide').classList.toggle('hidden', isInput);
  cube3d.paintingEnabled = isInput;
  if (isInput) {
    cube3d.hideArrow();
    cube3d.clearHighlight();
    cube3d.syncFromModel(model);
    refreshInputViews();
  }
}

// ---------------------------------------------------------------- 遮罩
function showOverlay(title, detail) {
  $('overlay-title').textContent = title;
  $('overlay-detail').textContent = detail;
  $('overlay-bar').style.width = '100%';
  $('overlay').classList.remove('hidden');
}

function hideOverlay() {
  $('overlay').classList.add('hidden');
}

// ---------------------------------------------------------------- 持久化
const STORAGE_KEY = 'rubiks-cube-state-v1';
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(model.getColors())));
  } catch (e) { /* ignore */ }
}
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length === 54 && arr.every((x) => Number.isInteger(x) && x >= 0 && x <= 5)) {
      model.fromColors(arr);
    }
  } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------- 初始化
function buildPalette() {
  const wrap = $('palette');
  wrap.innerHTML = '';
  for (let c = 0; c < 6; c++) {
    const sw = document.createElement('button');
    sw.className = 'swatch' + (c === currentColor ? ' selected' : '');
    sw.style.background = COLOR_HEX[c];
    sw.title = COLOR_CN[c];
    sw.dataset.color = c;
    sw.addEventListener('click', () => {
      currentColor = c;
      for (const child of wrap.children) child.classList.toggle('selected', +child.dataset.color === c);
    });
    wrap.appendChild(sw);
  }
}

function wireEvents() {
  $('btn-clear').addEventListener('click', resetInput);
  $('btn-scramble').addEventListener('click', onScramble);
  $('btn-solve').addEventListener('click', onSolve);
  $('btn-next').addEventListener('click', onNext);
  $('btn-prev').addEventListener('click', onPrev);
  $('btn-replay').addEventListener('click', onReplay);
  $('tab-input').addEventListener('click', () => switchTab('input'));
  $('tab-guide').addEventListener('click', () => switchTab('guide'));
}

function init() {
  buildPalette();
  wireEvents();
  loadState();
  cube3d.setModelForBad(model);
  cube3d.syncFromModel(model);
  refreshInputViews();
  initWorker();
}

init();
