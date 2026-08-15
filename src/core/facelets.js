/**
 * facelets.js
 * 面片(facelet)索引(0..53, kociemba 字符串顺序 U1..U9 R1..R9 F1..F9 D1..D9 L1..L9 B1..B9)
 * 与 3D 坐标 (x,y,z ∈ 0..2, 网格坐标) + 外法线方向的映射。
 *
 * 映射表由 Kociemba 源码的 cornerFacelet / edgeFacelet 关系推导，
 * 并通过“同一角块/棱块的多个贴纸必须位于同一立方体”的约束自动校验。
 */

import { cornerFacelet, edgeFacelet } from './solver/solverCore.js';

export const FACE_NAMES = ['U', 'R', 'F', 'D', 'L', 'B'];
export const FACE_CN = ['上面 U', '右面 R', '前面 F', '下面 D', '左面 L', '后面 B'];
export const FACE_AXIS_CN = ['上', '右', '前', '下', '左', '后'];

// 贴纸颜色（标准配色：U 白 / R 红 / F 绿 / D 黄 / L 橙 / B 蓝）
export const COLOR_HEX = ['#f5f5f5', '#e03a3a', '#2fa04a', '#f6c344', '#f28c28', '#2a6fd6'];
export const COLOR_CN = ['白', '红', '绿', '黄', '橙', '蓝'];

const NORMAL = {
  U: [0, 1, 0],
  R: [1, 0, 0],
  F: [0, 0, 1],
  D: [0, -1, 0],
  L: [-1, 0, 0],
  B: [0, 0, -1],
};

// 角块位置（corner 枚举 URF=0..DRB=7），网格坐标 0..2
const cornerPos = [
  [2, 2, 2], // URF
  [0, 2, 2], // UFL
  [0, 2, 0], // ULB
  [2, 2, 0], // UBR
  [2, 0, 2], // DFR
  [0, 0, 2], // DLF
  [0, 0, 0], // DBL
  [2, 0, 0], // DRB
];
// 棱块位置（edge 枚举 UR=0..BR=11）
const edgePos = [
  [2, 2, 1], [1, 2, 2], [0, 2, 1], [1, 2, 0], // UR UF UL UB
  [2, 0, 1], [1, 0, 2], [0, 0, 1], [1, 0, 0], // DR DF DL DB
  [2, 1, 2], [0, 1, 2], [0, 1, 0], [2, 1, 0], // FR FL BL BR
];

function faceName(f) {
  return FACE_NAMES[(f / 9) | 0];
}

// 由角/棱关系推导面片表
function deriveTable() {
  const table = new Array(54);
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      const f = cornerFacelet[i][n];
      table[f] = { pos: cornerPos[i].slice(), normal: NORMAL[faceName(f)].slice() };
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      const f = edgeFacelet[i][n];
      table[f] = { pos: edgePos[i].slice(), normal: NORMAL[faceName(f)].slice() };
    }
  }
  // 中心块
  const centers = [
    [4, [1, 2, 1], 'U'], [13, [2, 1, 1], 'R'], [22, [1, 1, 2], 'F'],
    [31, [1, 0, 1], 'D'], [40, [0, 1, 1], 'L'], [49, [1, 1, 0], 'B'],
  ];
  for (const [f, pos, nm] of centers) table[f] = { pos, normal: NORMAL[nm].slice() };
  return table;
}

export const faceletTable = deriveTable();

// 自检：每个面恰好 9 个贴纸、法线一致、位置铺满 3x3
export function checkTable() {
  const errs = [];
  for (let face = 0; face < 6; face++) {
    const items = [];
    for (let i = face * 9; i < face * 9 + 9; i++) items.push(faceletTable[i]);
    const n0 = items[0].normal;
    for (const it of items) {
      if (it.normal[0] !== n0[0] || it.normal[1] !== n0[1] || it.normal[2] !== n0[2]) {
        errs.push(`face ${face}: normal mismatch`);
      }
    }
    // 法线对应的固定坐标
    const fixed = n0[0] !== 0 ? 0 : n0[1] !== 0 ? 1 : 2;
    const value = n0[fixed] > 0 ? 2 : 0;
    const seen = new Set();
    for (const it of items) {
      if (it.pos[fixed] !== value) errs.push(`face ${face}: pos ${it.pos} not on plane`);
      const key = it.pos[0] * 9 + it.pos[1] * 3 + it.pos[2];
      if (seen.has(key)) errs.push(`face ${face}: duplicate pos`);
      seen.add(key);
    }
    if (seen.size !== 9) errs.push(`face ${face}: ${seen.size} positions`);
  }
  // 角块关系：同一角块的 3 个贴纸位置相同
  for (let i = 0; i < 8; i++) {
    const p0 = faceletTable[cornerFacelet[i][0]].pos;
    for (let n = 1; n < 3; n++) {
      const pn = faceletTable[cornerFacelet[i][n]].pos;
      if (p0[0] !== pn[0] || p0[1] !== pn[1] || p0[2] !== pn[2]) errs.push(`corner ${i} pos mismatch`);
    }
  }
  // 棱块关系
  for (let i = 0; i < 12; i++) {
    const p0 = faceletTable[edgeFacelet[i][0]].pos;
    const p1 = faceletTable[edgeFacelet[i][1]].pos;
    if (p0[0] !== p1[0] || p0[1] !== p1[1] || p0[2] !== p1[2]) errs.push(`edge ${i} pos mismatch`);
  }
  return errs;
}

// facelet → 用于索引的 key（pos|normal）
export function faceletKey(pos, normal) {
  return `${pos[0]},${pos[1]},${pos[2]}|${normal[0]},${normal[1]},${normal[2]}`;
}
