/**
 * solverCore.js
 * 纯 JavaScript 移植的 Kociemba 两阶段算法（来自 kociemba npm 包内附的 C 源码：
 * cubiecube.c / coordcube.c / search.c / facecube.c）。
 * 可在 Node.js（测试）与浏览器 Web Worker（求解）中运行，无任何依赖。
 *
 * 公共 API：
 *   initTables(progressCb?) —— 生成全部移动表与剪枝表
 *   solve(faceletsString, {maxDepth?, timeoutMs?}) -> {moves, error}
 */

// ---------------------------------------------------------------- 常量
export const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
export const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7,
             FR = 8, FL = 9, BL = 10, BR = 11;

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE1 = 495, N_SLICE2 = 24, N_PARITY = 2;
const N_URFtoDLF = 20160, N_FRtoBR = 11880, N_URtoUL = 1320, N_UBtoDF = 1320;
const N_URtoDF = 20160, N_MOVE = 18;
const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U,U2,U',R2,F2,D,D2,D',L2,B2

// 六个基本转动的角/棱置换表（moveCube，来自 cubiecube.c）
const mcCP = [
  [3,0,1,2,4,5,6,7], // U
  [4,1,2,0,7,5,6,3], // R
  [1,5,2,3,0,4,6,7], // F
  [0,1,2,3,5,6,7,4], // D
  [0,2,6,3,4,1,5,7], // L
  [0,1,3,7,4,5,2,6], // B
];
const mcCO = [
  [0,0,0,0,0,0,0,0],
  [2,0,0,1,1,0,0,2],
  [1,2,0,0,2,1,0,0],
  [0,0,0,0,0,0,0,0],
  [0,1,2,0,0,2,1,0],
  [0,0,1,2,0,0,2,1],
];
const mcEP = [
  [3,0,1,2,4,5,6,7,8,9,10,11],
  [8,1,2,3,11,5,6,7,4,9,10,0],
  [0,9,2,3,4,8,6,7,1,5,10,11],
  [0,1,2,3,5,6,7,4,8,9,10,11],
  [0,1,10,3,4,5,9,7,8,2,6,11],
  [0,1,2,11,4,5,6,10,8,9,3,7],
];
const mcEO = [
  [0,0,0,0,0,0,0,0,0,0,0,0],
  [0,0,0,0,0,0,0,0,0,0,0,0],
  [0,1,0,0,0,1,0,0,1,1,0,0],
  [0,0,0,0,0,0,0,0,0,0,0,0],
  [0,0,0,0,0,0,0,0,0,0,0,0],
  [0,0,0,1,0,0,0,1,0,0,1,1],
];

// facelet 表（来自 facecube.c，字符串顺序 U1..U9 R1..R9 F1..F9 D1..D9 L1..L9 B1..B9）
const U1=0,U2=1,U3=2,U4=3,U5=4,U6=5,U7=6,U8=7,U9=8,
      R1=9,R2=10,R3=11,R4=12,R5=13,R6=14,R7=15,R8=16,R9=17,
      F1=18,F2=19,F3=20,F4=21,F5=22,F6=23,F7=24,F8=25,F9=26,
      D1=27,D2=28,D3=29,D4=30,D5=31,D6=32,D7=33,D8=34,D9=35,
      L1=36,L2=37,L3=38,L4=39,L5=40,L6=41,L7=42,L8=43,L9=44,
      B1=45,B2=46,B3=47,B4=48,B5=49,B6=50,B7=51,B8=52,B9=53;

export const cornerFacelet = [
  [U9, R1, F3], [U7, F1, L3], [U1, L1, B3], [U3, B1, R3],
  [D3, F9, R7], [D1, L9, F7], [D7, B9, L7], [D9, R9, B7],
];
export const edgeFacelet = [
  [U6, R2], [U8, F2], [U4, L2], [U2, B2],
  [D6, R8], [D2, F8], [D4, L8], [D8, B8],
  [F6, R4], [F4, L6], [B6, L4], [B4, R6],
];
export const cornerColor = [
  [0,1,2],[0,2,4],[0,4,5],[0,5,1],[3,2,1],[3,4,2],[3,5,4],[3,1,5],
];
export const edgeColor = [
  [0,1],[0,2],[0,4],[0,5],[3,1],[3,2],[3,4],[3,5],[2,1],[2,4],[5,4],[5,1],
];

// ---------------------------------------------------------------- 立方体表示
export function makeCube() {
  return {
    cp: new Int8Array([0,1,2,3,4,5,6,7]),
    co: new Int8Array(8),
    ep: new Int8Array([0,1,2,3,4,5,6,7,8,9,10,11]),
    eo: new Int8Array(12),
  };
}

export function cornerMultiplyAxis(a, axis) {
  const cp = mcCP[axis], co = mcCO[axis];
  const cPerm = new Int8Array(8), cOri = new Int8Array(8);
  for (let corn = 0; corn < 8; corn++) {
    cPerm[corn] = a.cp[cp[corn]];
    const oriA = a.co[cp[corn]], oriB = co[corn];
    let ori = oriA + oriB;
    if (ori >= 3) ori -= 3;
    cOri[corn] = ori;
  }
  a.cp.set(cPerm); a.co.set(cOri);
}

export function edgeMultiplyAxis(a, axis) {
  const ep = mcEP[axis], eo = mcEO[axis];
  const ePerm = new Int8Array(12), eOri = new Int8Array(12);
  for (let edge = 0; edge < 12; edge++) {
    ePerm[edge] = a.ep[ep[edge]];
    eOri[edge] = (eo[edge] + a.eo[ep[edge]]) & 1;
  }
  a.ep.set(ePerm); a.eo.set(eOri);
}

export function applyMove(cube, axis, power) {
  for (let k = 0; k < power; k++) {
    cornerMultiplyAxis(cube, axis);
    edgeMultiplyAxis(cube, axis);
  }
}

// ---------------------------------------------------------------- 组合数/旋转
function Cnk(n, k) {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) s = (s * i) / j;
  return s | 0;
}

function rotateLeft(arr, l, r) {
  const temp = arr[l];
  for (let i = l; i < r; i++) arr[i] = arr[i + 1];
  arr[r] = temp;
}
function rotateRight(arr, l, r) {
  const temp = arr[r];
  for (let i = r; i > l; i--) arr[i] = arr[i - 1];
  arr[l] = temp;
}

// ---------------------------------------------------------------- 坐标
export function getTwist(cube) {
  let ret = 0;
  for (let i = URF; i < DRB; i++) ret = 3 * ret + cube.co[i];
  return ret;
}
export function setTwist(cube, twist) {
  let twistParity = 0;
  for (let i = DRB - 1; i >= URF; i--) {
    twistParity += (cube.co[i] = twist % 3);
    twist = (twist / 3) | 0;
  }
  cube.co[DRB] = (3 - twistParity % 3) % 3;
}
export function getFlip(cube) {
  let ret = 0;
  for (let i = UR; i < BR; i++) ret = 2 * ret + cube.eo[i];
  return ret;
}
export function setFlip(cube, flip) {
  let flipParity = 0;
  for (let i = BR - 1; i >= UR; i--) {
    flipParity += (cube.eo[i] = flip % 2);
    flip = (flip / 2) | 0;
  }
  cube.eo[BR] = (2 - flipParity % 2) % 2;
}
export function cornerParity(cube) {
  let s = 0;
  for (let i = DRB; i >= URF + 1; i--)
    for (let j = i - 1; j >= URF; j--)
      if (cube.cp[j] > cube.cp[i]) s++;
  return s & 1;
}
export function edgeParity(cube) {
  let s = 0;
  for (let i = BR; i >= UR + 1; i--)
    for (let j = i - 1; j >= UR; j--)
      if (cube.ep[j] > cube.ep[i]) s++;
  return s & 1;
}

export function getFRtoBR(cube) {
  let a = 0, x = 0, b = 0;
  const edge4 = new Int8Array(4);
  for (let j = BR; j >= UR; j--)
    if (FR <= cube.ep[j] && cube.ep[j] <= BR) {
      a += Cnk(11 - j, x + 1);
      edge4[3 - x++] = cube.ep[j];
    }
  for (let j = 3; j > 0; j--) {
    let k = 0;
    while (edge4[j] !== j + 8) { rotateLeft(edge4, 0, j); k++; }
    b = (j + 1) * b + k;
  }
  return 24 * a + b;
}
export function setFRtoBR(cube, idx) {
  const sliceEdge = [FR, FL, BL, BR];
  const otherEdge = [UR, UF, UL, UB, DR, DF, DL, DB];
  let b = idx % 24, a = (idx / 24) | 0;
  cube.ep.fill(DB);
  for (let j = 1; j < 4; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k-- > 0) rotateRight(sliceEdge, 0, j);
  }
  let x = 3;
  for (let j = UR; j <= BR; j++)
    if (a - Cnk(11 - j, x + 1) >= 0) {
      cube.ep[j] = sliceEdge[3 - x];
      a -= Cnk(11 - j, x-- + 1);
    }
  x = 0;
  for (let j = UR; j <= BR; j++)
    if (cube.ep[j] === DB) cube.ep[j] = otherEdge[x++];
}

export function getURFtoDLF(cube) {
  let a = 0, x = 0, b = 0;
  const corner6 = new Int8Array(6);
  for (let j = URF; j <= DRB; j++)
    if (cube.cp[j] <= DLF) {
      a += Cnk(j, x + 1);
      corner6[x++] = cube.cp[j];
    }
  for (let j = 5; j > 0; j--) {
    let k = 0;
    while (corner6[j] !== j) { rotateLeft(corner6, 0, j); k++; }
    b = (j + 1) * b + k;
  }
  return 720 * a + b;
}
export function setURFtoDLF(cube, idx) {
  const corner6 = [URF, UFL, ULB, UBR, DFR, DLF];
  const otherCorner = [DBL, DRB];
  let b = idx % 720, a = (idx / 720) | 0;
  cube.cp.fill(DRB);
  for (let j = 1; j < 6; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k-- > 0) rotateRight(corner6, 0, j);
  }
  let x = 5;
  for (let j = DRB; j >= 0; j--)
    if (a - Cnk(j, x + 1) >= 0) {
      cube.cp[j] = corner6[x];
      a -= Cnk(j, x-- + 1);
    }
  x = 0;
  for (let j = URF; j <= DRB; j++)
    if (cube.cp[j] === DRB) cube.cp[j] = otherCorner[x++];
}

export function getURtoDF(cube) {
  let a = 0, x = 0, b = 0;
  const edge6 = new Int8Array(6);
  for (let j = UR; j <= BR; j++)
    if (cube.ep[j] <= DF) {
      a += Cnk(j, x + 1);
      edge6[x++] = cube.ep[j];
    }
  for (let j = 5; j > 0; j--) {
    let k = 0;
    while (edge6[j] !== j) { rotateLeft(edge6, 0, j); k++; }
    b = (j + 1) * b + k;
  }
  return 720 * a + b;
}
export function setURtoDF(cube, idx) {
  const edge6 = [UR, UF, UL, UB, DR, DF];
  const otherEdge = [DL, DB, FR, FL, BL, BR];
  let b = idx % 720, a = (idx / 720) | 0;
  cube.ep.fill(BR);
  for (let j = 1; j < 6; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k-- > 0) rotateRight(edge6, 0, j);
  }
  let x = 5;
  for (let j = BR; j >= 0; j--)
    if (a - Cnk(j, x + 1) >= 0) {
      cube.ep[j] = edge6[x];
      a -= Cnk(j, x-- + 1);
    }
  x = 0;
  for (let j = UR; j <= BR; j++)
    if (cube.ep[j] === BR) cube.ep[j] = otherEdge[x++];
}

export function getURtoUL(cube) {
  let a = 0, b = 0, x = 0;
  const edge3 = new Int8Array(3);
  for (let j = UR; j <= BR; j++)
    if (cube.ep[j] <= UL) {
      a += Cnk(j, x + 1);
      edge3[x++] = cube.ep[j];
    }
  for (let j = 2; j > 0; j--) {
    let k = 0;
    while (edge3[j] !== j) { rotateLeft(edge3, 0, j); k++; }
    b = (j + 1) * b + k;
  }
  return 6 * a + b;
}
export function setURtoUL(cube, idx) {
  const edge3 = [UR, UF, UL];
  let b = idx % 6, a = (idx / 6) | 0;
  cube.ep.fill(BR);
  for (let j = 1; j < 3; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k-- > 0) rotateRight(edge3, 0, j);
  }
  let x = 2;
  for (let j = BR; j >= 0; j--)
    if (a - Cnk(j, x + 1) >= 0) {
      cube.ep[j] = edge3[x];
      a -= Cnk(j, x-- + 1);
    }
}

export function getUBtoDF(cube) {
  let a = 0, x = 0, b = 0;
  const edge3 = new Int8Array(3);
  for (let j = UR; j <= BR; j++)
    if (UB <= cube.ep[j] && cube.ep[j] <= DF) {
      a += Cnk(j, x + 1);
      edge3[x++] = cube.ep[j];
    }
  for (let j = 2; j > 0; j--) {
    let k = 0;
    while (edge3[j] !== UB + j) { rotateLeft(edge3, 0, j); k++; }
    b = (j + 1) * b + k;
  }
  return 6 * a + b;
}
export function setUBtoDF(cube, idx) {
  const edge3 = [UB, DR, DF];
  let b = idx % 6, a = (idx / 6) | 0;
  cube.ep.fill(BR);
  for (let j = 1; j < 3; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k-- > 0) rotateRight(edge3, 0, j);
  }
  let x = 2;
  for (let j = BR; j >= 0; j--)
    if (a - Cnk(j, x + 1) >= 0) {
      cube.ep[j] = edge3[x];
      a -= Cnk(j, x-- + 1);
    }
}

export function getURtoDF_standalone(idx1, idx2) {
  const a = makeCube(), b = makeCube();
  setURtoUL(a, idx1);
  setUBtoDF(b, idx2);
  for (let i = 0; i < 8; i++) {
    if (a.ep[i] !== BR) {
      if (b.ep[i] !== BR) return -1;
      b.ep[i] = a.ep[i];
    }
  }
  return getURtoDF(b);
}

// ---------------------------------------------------------------- 校验
export function verify(cube) {
  const edgeCount = new Int8Array(12);
  for (let e = 0; e < 12; e++) edgeCount[cube.ep[e]]++;
  for (let i = 0; i < 12; i++) if (edgeCount[i] !== 1) return -2;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += cube.eo[i];
  if (sum % 2 !== 0) return -3;
  const cornerCount = new Int8Array(8);
  for (let c = 0; c < 8; c++) cornerCount[cube.cp[c]]++;
  for (let i = 0; i < 8; i++) if (cornerCount[i] !== 1) return -4;
  sum = 0;
  for (let i = 0; i < 8; i++) sum += cube.co[i];
  if (sum % 3 !== 0) return -5;
  if ((edgeParity(cube) ^ cornerParity(cube)) !== 0) return -6;
  return 0;
}

// ---------------------------------------------------------------- 面片 ↔ 立方体
export function toCubieCube(facelets) {
  const cc = makeCube();
  cc.cp.fill(URF); cc.ep.fill(UR);
  const f = new Int8Array(54);
  for (let i = 0; i < 54; i++) f[i] = charToColor(facelets[i]);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (ori = 0; ori < 3; ori++)
      if (f[cornerFacelet[i][ori]] === 0 || f[cornerFacelet[i][ori]] === 3) break;
    const col1 = f[cornerFacelet[i][(ori + 1) % 3]];
    const col2 = f[cornerFacelet[i][(ori + 2) % 3]];
    for (let j = 0; j < 8; j++) {
      if (col1 === cornerColor[j][1] && col2 === cornerColor[j][2]) {
        cc.cp[i] = j;
        cc.co[i] = ori % 3;
        break;
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      if (f[edgeFacelet[i][0]] === edgeColor[j][0] && f[edgeFacelet[i][1]] === edgeColor[j][1]) {
        cc.ep[i] = j; cc.eo[i] = 0; break;
      }
      if (f[edgeFacelet[i][0]] === edgeColor[j][1] && f[edgeFacelet[i][1]] === edgeColor[j][0]) {
        cc.ep[i] = j; cc.eo[i] = 1; break;
      }
    }
  }
  return cc;
}

export function toFaceCube(cube) {
  const f = new Int8Array(54);
  // 先初始化为已解状态（中心色块保持各自面颜色），对应 C 源码的 get_facecube()
  for (let i = 0; i < 54; i++) f[i] = (i / 9) | 0;
  for (let i = 0; i < 8; i++) {
    const j = cube.cp[i], ori = cube.co[i];
    for (let n = 0; n < 3; n++)
      f[cornerFacelet[i][(n + ori) % 3]] = cornerColor[j][n];
  }
  for (let i = 0; i < 12; i++) {
    const j = cube.ep[i], ori = cube.eo[i];
    for (let n = 0; n < 2; n++)
      f[edgeFacelet[i][(n + ori) % 2]] = edgeColor[j][n];
  }
  return f;
}

export function faceletsToString(f) {
  const chars = 'URFDLB';
  let s = '';
  for (let i = 0; i < 54; i++) s += chars[f[i]];
  return s;
}

function charToColor(ch) {
  switch (ch) {
    case 'U': return 0; case 'R': return 1; case 'F': return 2;
    case 'D': return 3; case 'L': return 4; case 'B': return 5;
  }
  throw new Error('invalid facelet char: ' + ch);
}

// ---------------------------------------------------------------- 全局表
let tablesReady = false;
let twistMove, flipMove, parityMove, FRtoBR_Move, URFtoDLF_Move, URtoDF_Move,
    URtoUL_Move, UBtoDF_Move, MergeURtoULandUBtoDF,
    Slice_Twist_Prun, Slice_Flip_Prun, Slice_URFtoDLF_Parity_Prun, Slice_URtoDF_Parity_Prun;

const scratch = new Int32Array(18);

function generatePruning(size, expand, progressCb, stage) {
  const bytes = (size >> 1) + 1;
  const table = new Int8Array(bytes).fill(-1);
  const set = (idx, val) => {
    if (idx & 1) table[idx >> 1] = (table[idx >> 1] & 0x0f) | (val << 4);
    else table[idx >> 1] = (table[idx >> 1] & 0xf0) | val;
  };
  const get = (idx) => (idx & 1) ? ((table[idx >> 1] >> 4) & 0x0f) : (table[idx >> 1] & 0x0f);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  set(0, 0);
  queue[tail++] = 0;
  let lastPct = -1;
  while (head < tail) {
    const idx = queue[head++];
    const d = get(idx);
    const cnt = expand(idx, d);
    for (let i = 0; i < cnt; i++) {
      const nIdx = scratch[i];
      if (get(nIdx) === 0x0f) {
        set(nIdx, d + 1);
        queue[tail++] = nIdx;
      }
    }
    if (progressCb) {
      const pct = Math.floor((head / size) * 100);
      if (pct !== lastPct && pct % 5 === 0) { lastPct = pct; progressCb(stage, pct); }
    }
  }
  return table;
}

export function initTables(progressCb) {
  if (tablesReady) return;
  const report = (stage, pct) => { if (progressCb) progressCb(stage, pct); };

  report('twistMove', 0);
  {
    const a = makeCube();
    twistMove = new Int16Array(N_TWIST * N_MOVE);
    for (let i = 0; i < N_TWIST; i++) {
      setTwist(a, i);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 3; k++) {
          cornerMultiplyAxis(a, j);
          twistMove[i * N_MOVE + 3 * j + k] = getTwist(a);
        }
        cornerMultiplyAxis(a, j);
      }
    }
  }
  report('flipMove', 0);
  {
    const a = makeCube();
    flipMove = new Int16Array(N_FLIP * N_MOVE);
    for (let i = 0; i < N_FLIP; i++) {
      setFlip(a, i);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 3; k++) {
          edgeMultiplyAxis(a, j);
          flipMove[i * N_MOVE + 3 * j + k] = getFlip(a);
        }
        edgeMultiplyAxis(a, j);
      }
    }
  }
  parityMove = [
    [1,0,1,1,0,1,1,0,1,1,0,1,1,0,1,1,0,1],
    [0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0],
  ];
  report('FRtoBR_Move', 0);
  {
    const a = makeCube();
    FRtoBR_Move = new Int16Array(N_FRtoBR * N_MOVE);
    for (let i = 0; i < N_FRtoBR; i++) {
      setFRtoBR(a, i);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 3; k++) {
          edgeMultiplyAxis(a, j);
          FRtoBR_Move[i * N_MOVE + 3 * j + k] = getFRtoBR(a);
        }
        edgeMultiplyAxis(a, j);
      }
    }
  }
  report('URFtoDLF_Move', 0);
  {
    const a = makeCube();
    URFtoDLF_Move = new Int16Array(N_URFtoDLF * N_MOVE);
    for (let i = 0; i < N_URFtoDLF; i++) {
      setURFtoDLF(a, i);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 3; k++) {
          cornerMultiplyAxis(a, j);
          URFtoDLF_Move[i * N_MOVE + 3 * j + k] = getURFtoDLF(a);
        }
        cornerMultiplyAxis(a, j);
      }
    }
  }
  report('URtoDF_Move', 0);
  {
    const a = makeCube();
    URtoDF_Move = new Int16Array(N_URtoDF * N_MOVE);
    for (let i = 0; i < N_URtoDF; i++) {
      setURtoDF(a, i);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 3; k++) {
          edgeMultiplyAxis(a, j);
          URtoDF_Move[i * N_MOVE + 3 * j + k] = getURtoDF(a);
        }
        edgeMultiplyAxis(a, j);
      }
    }
  }
  report('URtoUL_Move', 0);
  {
    const a = makeCube();
    URtoUL_Move = new Int16Array(N_URtoUL * N_MOVE);
    for (let i = 0; i < N_URtoUL; i++) {
      setURtoUL(a, i);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 3; k++) {
          edgeMultiplyAxis(a, j);
          URtoUL_Move[i * N_MOVE + 3 * j + k] = getURtoUL(a);
        }
        edgeMultiplyAxis(a, j);
      }
    }
  }
  report('UBtoDF_Move', 0);
  {
    const a = makeCube();
    UBtoDF_Move = new Int16Array(N_UBtoDF * N_MOVE);
    for (let i = 0; i < N_UBtoDF; i++) {
      setUBtoDF(a, i);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 3; k++) {
          edgeMultiplyAxis(a, j);
          UBtoDF_Move[i * N_MOVE + 3 * j + k] = getUBtoDF(a);
        }
        edgeMultiplyAxis(a, j);
      }
    }
  }
  report('MergeURtoULandUBtoDF', 0);
  {
    MergeURtoULandUBtoDF = new Int16Array(336 * 336);
    for (let uRtoUL = 0; uRtoUL < 336; uRtoUL++)
      for (let uBtoDF = 0; uBtoDF < 336; uBtoDF++)
        MergeURtoULandUBtoDF[uRtoUL * 336 + uBtoDF] = getURtoDF_standalone(uRtoUL, uBtoDF);
  }
  report('Slice_URFtoDLF_Parity_Prun', 0);
  {
    const size = N_SLICE2 * N_URFtoDLF * N_PARITY;
    Slice_URFtoDLF_Parity_Prun = generatePruning(size, (idx) => {
      const parity = idx % 2;
      const URFtoDLF = (((idx / 2) | 0) / N_SLICE2) | 0;
      const slice = ((idx / 2) | 0) % N_SLICE2;
      for (let m = 0; m < PHASE2_MOVES.length; m++) {
        const j = PHASE2_MOVES[m];
        const newSlice = FRtoBR_Move[slice * N_MOVE + j];
        const newURFtoDLF = URFtoDLF_Move[URFtoDLF * N_MOVE + j];
        const newParity = parityMove[parity][j];
        scratch[m] = (N_SLICE2 * newURFtoDLF + newSlice) * 2 + newParity;
      }
      return PHASE2_MOVES.length;
    }, progressCb, 'Slice_URFtoDLF_Parity_Prun');
  }
  report('Slice_URtoDF_Parity_Prun', 0);
  {
    const size = N_SLICE2 * N_URtoDF * N_PARITY;
    Slice_URtoDF_Parity_Prun = generatePruning(size, (idx) => {
      const parity = idx % 2;
      const URtoDF = (((idx / 2) | 0) / N_SLICE2) | 0;
      const slice = ((idx / 2) | 0) % N_SLICE2;
      for (let m = 0; m < PHASE2_MOVES.length; m++) {
        const j = PHASE2_MOVES[m];
        const newSlice = FRtoBR_Move[slice * N_MOVE + j];
        const newURtoDF = URtoDF_Move[URtoDF * N_MOVE + j];
        const newParity = parityMove[parity][j];
        scratch[m] = (N_SLICE2 * newURtoDF + newSlice) * 2 + newParity;
      }
      return PHASE2_MOVES.length;
    }, progressCb, 'Slice_URtoDF_Parity_Prun');
  }
  report('Slice_Twist_Prun', 0);
  {
    const size = N_SLICE1 * N_TWIST;
    Slice_Twist_Prun = generatePruning(size, (idx) => {
      const twist = (idx / N_SLICE1) | 0;
      const slice = idx % N_SLICE1;
      for (let j = 0; j < 18; j++) {
        const newSlice = (FRtoBR_Move[slice * 24 * N_MOVE + j] / 24) | 0;
        const newTwist = twistMove[twist * N_MOVE + j];
        scratch[j] = N_SLICE1 * newTwist + newSlice;
      }
      return 18;
    }, progressCb, 'Slice_Twist_Prun');
  }
  report('Slice_Flip_Prun', 0);
  {
    const size = N_SLICE1 * N_FLIP;
    Slice_Flip_Prun = generatePruning(size, (idx) => {
      const flip = (idx / N_SLICE1) | 0;
      const slice = idx % N_SLICE1;
      for (let j = 0; j < 18; j++) {
        const newSlice = (FRtoBR_Move[slice * 24 * N_MOVE + j] / 24) | 0;
        const newFlip = flipMove[flip * N_MOVE + j];
        scratch[j] = N_SLICE1 * newFlip + newSlice;
      }
      return 18;
    }, progressCb, 'Slice_Flip_Prun');
  }
  tablesReady = true;
  if (progressCb) progressCb('done', 100);
}

// ---------------------------------------------------------------- 剪枝读写
function getPruning(table, index) {
  return (index & 1) ? ((table[index >> 1] >> 4) & 0x0f) : (table[index >> 1] & 0x0f);
}

// ---------------------------------------------------------------- 求解
const AXIS_NAMES = ['U', 'R', 'F', 'D', 'L', 'B'];

function solutionToString(ax, po, length) {
  const moves = [];
  for (let i = 0; i < length; i++) {
    let s = AXIS_NAMES[ax[i]];
    if (po[i] === 2) s += '2';
    else if (po[i] === 3) s += "'";
    moves.push(s);
  }
  return moves;
}

/**
 * 求解。facelets 为 54 字符字符串（URFDLB 颜色标签）。
 * 返回 { moves: string[] }，或抛出带 code 的错误
 * （1=颜色数量不对，-2..-6=非法状态，7=超深，8=超时）。
 */
export function solution(facelets, maxDepth = 24, timeoutMs = 15000) {
  if (!tablesReady) initTables(null);
  const count = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 54; i++) count[charToColor(facelets[i])]++;
  for (let i = 0; i < 6; i++) if (count[i] !== 9) {
    const err = new Error('There is not exactly one facelet of each colour');
    err.code = 1; throw err;
  }
  const cc = toCubieCube(facelets);
  const ver = verify(cc);
  if (ver !== 0) {
    const err = new Error('Invalid cube: ' + ver);
    err.code = ver; throw err;
  }

  const twist = getTwist(cc), flip = getFlip(cc), parity = cornerParity(cc);
  const FRtoBR = getFRtoBR(cc), URFtoDLF = getURFtoDLF(cc);
  const URtoUL = getURtoUL(cc), UBtoDF = getUBtoDF(cc);

  // 已解状态直接返回空解法
  if (twist === 0 && flip === 0 && FRtoBR === 0 && URFtoDLF === 0 && parity === 0) {
    return { moves: [], depthPhase1: 0 };
  }

  const ax = new Int8Array(31), po = new Int8Array(31);
  const fl = new Int32Array(31), tw = new Int32Array(31), sl = new Int32Array(31);
  const pa = new Int8Array(31), uf = new Int32Array(31), fb = new Int32Array(31);
  const ul = new Int32Array(31), bd = new Int32Array(31), ud = new Int32Array(31);
  const md1 = new Int32Array(31), md2 = new Int32Array(31);

  po[0] = 0; ax[0] = 0;
  fl[0] = flip; tw[0] = twist; pa[0] = parity; sl[0] = (FRtoBR / 24) | 0;
  uf[0] = URFtoDLF; fb[0] = FRtoBR; ul[0] = URtoUL; bd[0] = UBtoDF;
  md1[1] = 1;

  let mv = 0, n = 0, busy = 0, depthPhase1 = 1;
  const t0 = Date.now();

  for (;;) {
    do {
      if ((depthPhase1 - n > md1[n + 1]) && !busy) {
        if (ax[n] === 0 || ax[n] === 3) ax[++n] = 1;
        else ax[++n] = 0;
        po[n] = 1;
      } else if (++po[n] > 3) {
        do {
          if (++ax[n] > 5) {
            if (Date.now() - t0 > timeoutMs) {
              const err = new Error('Timeout');
              err.code = 8; throw err;
            }
            if (n === 0) {
              if (depthPhase1 >= maxDepth) {
                const err = new Error('No solution for maxDepth');
                err.code = 7; throw err;
              } else {
                depthPhase1++;
                ax[n] = 0; po[n] = 1; busy = 0;
                break;
              }
            } else { n--; busy = 1; break; }
          } else {
            po[n] = 1; busy = 0;
          }
        } while (n !== 0 && (ax[n - 1] === ax[n] || ax[n - 1] - 3 === ax[n]));
      } else busy = 0;
    } while (busy);

    mv = 3 * ax[n] + po[n] - 1;
    fl[n + 1] = flipMove[fl[n] * N_MOVE + mv];
    tw[n + 1] = twistMove[tw[n] * N_MOVE + mv];
    sl[n + 1] = (FRtoBR_Move[sl[n] * 24 * N_MOVE + mv] / 24) | 0;
    md1[n + 1] = Math.max(
      getPruning(Slice_Flip_Prun, N_SLICE1 * fl[n + 1] + sl[n + 1]),
      getPruning(Slice_Twist_Prun, N_SLICE1 * tw[n + 1] + sl[n + 1])
    );
    if (md1[n + 1] === 0 && n >= depthPhase1 - 5) {
      md1[n + 1] = 10;
      if (n === depthPhase1 - 1) {
        const s = totalDepth(ax, po, uf, fb, pa, ul, bd, ud, md2, depthPhase1, maxDepth);
        if (s >= 0 && (s === depthPhase1 ||
            (ax[depthPhase1 - 1] !== ax[depthPhase1] && ax[depthPhase1 - 1] !== ax[depthPhase1] + 3))) {
          return { moves: solutionToString(ax, po, s), depthPhase1 };
        }
      }
    }
  }
}

function totalDepth(ax, po, uf, fb, pa, ul, bd, ud, md2, depthPhase1, maxDepth) {
  const maxDepthPhase2 = Math.min(10, maxDepth - depthPhase1);
  let mv = 0, d1 = 0, d2 = 0;
  for (let i = 0; i < depthPhase1; i++) {
    mv = 3 * ax[i] + po[i] - 1;
    uf[i + 1] = URFtoDLF_Move[uf[i] * N_MOVE + mv];
    fb[i + 1] = FRtoBR_Move[fb[i] * N_MOVE + mv];
    pa[i + 1] = parityMove[pa[i]][mv];
  }
  d1 = getPruning(Slice_URFtoDLF_Parity_Prun,
    (N_SLICE2 * uf[depthPhase1] + fb[depthPhase1]) * 2 + pa[depthPhase1]);
  if (d1 > maxDepthPhase2) return -1;
  for (let i = 0; i < depthPhase1; i++) {
    mv = 3 * ax[i] + po[i] - 1;
    ul[i + 1] = URtoUL_Move[ul[i] * N_MOVE + mv];
    bd[i + 1] = UBtoDF_Move[bd[i] * N_MOVE + mv];
  }
  ud[depthPhase1] = MergeURtoULandUBtoDF[ul[depthPhase1] * 336 + bd[depthPhase1]];
  d2 = getPruning(Slice_URtoDF_Parity_Prun,
    (N_SLICE2 * ud[depthPhase1] + fb[depthPhase1]) * 2 + pa[depthPhase1]);
  if (d2 > maxDepthPhase2) return -1;
  md2[depthPhase1] = Math.max(d1, d2);
  if (md2[depthPhase1] === 0) return depthPhase1;

  let depthPhase2 = 1;
  let n = depthPhase1;
  let busy = 0;
  po[depthPhase1] = 0;
  ax[depthPhase1] = 0;
  md2[n + 1] = 1;
  for (;;) {
    do {
      if ((depthPhase1 + depthPhase2 - n > md2[n + 1]) && !busy) {
        if (ax[n] === 0 || ax[n] === 3) {
          ax[++n] = 1; po[n] = 2;
        } else {
          ax[++n] = 0; po[n] = 1;
        }
      } else if ((ax[n] === 0 || ax[n] === 3) ? (++po[n] > 3) : ((po[n] = po[n] + 2) > 3)) {
        do {
          if (++ax[n] > 5) {
            if (n === depthPhase1) {
              if (depthPhase2 >= maxDepthPhase2) return -1;
              else {
                depthPhase2++;
                ax[n] = 0; po[n] = 1; busy = 0;
                break;
              }
            } else { n--; busy = 1; break; }
          } else {
            if (ax[n] === 0 || ax[n] === 3) po[n] = 1;
            else po[n] = 2;
            busy = 0;
          }
        } while (n !== depthPhase1 && (ax[n - 1] === ax[n] || ax[n - 1] - 3 === ax[n]));
      } else busy = 0;
    } while (busy);
    mv = 3 * ax[n] + po[n] - 1;
    uf[n + 1] = URFtoDLF_Move[uf[n] * N_MOVE + mv];
    fb[n + 1] = FRtoBR_Move[fb[n] * N_MOVE + mv];
    pa[n + 1] = parityMove[pa[n]][mv];
    ud[n + 1] = URtoDF_Move[ud[n] * N_MOVE + mv];
    md2[n + 1] = Math.max(
      getPruning(Slice_URtoDF_Parity_Prun, (N_SLICE2 * ud[n + 1] + fb[n + 1]) * 2 + pa[n + 1]),
      getPruning(Slice_URFtoDLF_Parity_Prun, (N_SLICE2 * uf[n + 1] + fb[n + 1]) * 2 + pa[n + 1])
    );
    if (md2[n + 1] === 0) return depthPhase1 + depthPhase2;
  }
}

/** 便捷入口：solve('URFDLB...') → { moves } 或 { error } */
export function solve(facelets, opts = {}) {
  const maxDepth = opts.maxDepth ?? 24;
  const timeoutMs = opts.timeoutMs ?? 15000;
  try {
    const res = solution(facelets, maxDepth, timeoutMs);
    return { moves: res.moves, depthPhase1: res.depthPhase1, error: 0 };
  } catch (e) {
    return { moves: null, error: e.code || -1 };
  }
}

export function isReady() { return tablesReady; }
