/**
 * cubeModel.js
 * 3D 魔方状态模型：54 个贴纸（位置 + 法线 + 颜色），支持标准记号转动、
 * 生成 Kociemba 求解字符串（自动从中心色块推导颜色方案）、随机打乱与输入校验。
 */
import { faceletTable, faceletKey, FACE_NAMES } from './facelets.js';
import { cornerFacelet, edgeFacelet, cornerColor, edgeColor } from './solver/solverCore.js';

// 各轴转动方向符号（与求解器转动表交叉验证，且符合标准记号——从面外侧看顺时针）：
// U/R/F 为 -1（绕 +y/+x/+z 负向 90°），D/L/B 为 +1
export const AXIS_SIGN = [-1, -1, -1, 1, 1, 1];

export function rotationMatrix(axis, angleRad) {
  // 各轴转动的旋转轴：U/D 绕 +y，R/L 绕 +x，F/B 绕 +z
  const v = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 0, 1]][axis];
  const c = Math.cos(angleRad), s = Math.sin(angleRad), t = 1 - c;
  const [x, y, z] = v;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

export function applyMatrixToVec(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

// 该轴转动涉及的层：axis<3 时为坐标 2 的层（U/R/F），否则坐标 0 的层（D/L/B）
function layerCoord(axis) {
  return axis < 3 ? 2 : 0;
}
const COORD_INDEX = [1, 0, 2, 1, 0, 2]; // U→y, R→x, F→z, D→y, L→x, B→z

export class CubeModel {
  constructor() {
    this.facelets = []; // {pos:[x,y,z], normal:[nx,ny,nz], color:0..5}
    this.map = new Map(); // key → facelet index
    this._colors = new Int8Array(54);
    this.reset();
  }

  reset() {
    this.facelets = faceletTable.map((t) => ({
      pos: t.pos.slice(),
      normal: t.normal.slice(),
      color: (t.normal[0] !== 0 ? (t.normal[0] > 0 ? 1 : 4)
        : t.normal[1] !== 0 ? (t.normal[1] > 0 ? 0 : 3)
        : (t.normal[2] > 0 ? 2 : 5)),
    }));
    this.rebuildMap();
    this.syncColors();
  }

  rebuildMap() {
    this.map.clear();
    for (let i = 0; i < 54; i++) {
      this.map.set(faceletKey(this.facelets[i].pos, this.facelets[i].normal), i);
    }
  }

  syncColors() {
    for (let i = 0; i < 54; i++) this._colors[i] = this.facelets[i].color;
  }

  /** 读取当前 54 个贴纸颜色快照 */
  getColors() {
    this.syncColors();
    return this._colors.slice();
  }

  setColor(faceletIndex, color) {
    this.facelets[faceletIndex].color = color;
    this._colors[faceletIndex] = color;
  }

  /** 槽位 i（固定物理位置 faceletTable[i]）当前对应的 facelet 索引 */
  slotFaceletIndex(i) {
    const t = faceletTable[i];
    return this.map.get(faceletKey(t.pos, t.normal));
  }

  /** 给槽位 i 涂色（用于展开图点击） */
  setSlotColor(i, color) {
    this.setColor(this.slotFaceletIndex(i), color);
  }

  /** 按槽位读取 54 个颜色（用于展开图显示） */
  getSlotColors() {
    const out = new Array(54);
    for (let i = 0; i < 54; i++) out[i] = this.facelets[this.slotFaceletIndex(i)].color;
    return out;
  }

  /**
   * 应用转动：axis 0..5 (U,R,F,D,L,B)，power 1..3
   * 返回受影响的面片索引列表（供动画使用）
   */
  applyMove(axis, power) {
    const coordIdx = COORD_INDEX[axis];
    const layer = layerCoord(axis);
    const angle = AXIS_SIGN[axis] * power * Math.PI / 2;
    const M = rotationMatrix(axis, angle);
    const affected = [];
    const newEntries = [];
    for (let i = 0; i < 54; i++) {
      const fl = this.facelets[i];
      if (fl.pos[coordIdx] !== layer) continue;
      affected.push(i);
      const p = applyMatrixToVec(M, [fl.pos[0] - 1, fl.pos[1] - 1, fl.pos[2] - 1]).map(Math.round);
      const n = applyMatrixToVec(M, fl.normal).map((v) => Math.round(v));
      newEntries.push({ i, p: [p[0] + 1, p[1] + 1, p[2] + 1], n });
    }
    for (const { i, p, n } of newEntries) {
      this.map.delete(faceletKey(this.facelets[i].pos, this.facelets[i].normal));
      this.facelets[i].pos = p;
      this.facelets[i].normal = n;
    }
    for (const { i, p, n } of newEntries) {
      this.map.set(faceletKey(p, n), i);
    }
    return affected;
  }

  /** 按记号字符串应用一步，如 "R2" / "U'" */
  applyNotation(notation) {
    const axis = FACE_NAMES.indexOf(notation[0]);
    let power = 1;
    if (notation.length > 1) power = notation[1] === '2' ? 2 : 3;
    return this.applyMove(axis, power);
  }

  /**
   * 从中心色块推导颜色方案：centerColor[c] = 该颜色所在的面
   * （兼容任意配色方案的实体魔方）
   */
  deriveColorMap() {
    const map = new Array(6);
    for (let face = 0; face < 6; face++) {
      const centerColor = this.facelets[face * 9 + 4].color;
      map[centerColor] = face;
    }
    return map;
  }

  /** 生成 Kociemba 求解字符串（'URFDLB' 颜色标签，中心色推导方案） */
  toKociembaString() {
    const cmap = this.deriveColorMap();
    let s = '';
    for (let i = 0; i < 54; i++) {
      const idx = this.slotFaceletIndex(i);
      s += FACE_NAMES[cmap[this.facelets[idx].color]];
    }
    return s;
  }

  /** 从求解字符串设置颜色（颜色标签即面名） */
  fromKociembaString(str) {
    for (let i = 0; i < 54; i++) {
      this.facelets[i].color = FACE_NAMES.indexOf(str[i]);
    }
    this.syncColors();
  }

  /** 从颜色数组（54 个 0..5）恢复状态（仅用于输入阶段，位置为初始位置） */
  fromColors(colors) {
    for (let i = 0; i < 54; i++) this.facelets[i].color = colors[i];
    this.syncColors();
  }

  /** 各颜色数量 */
  colorCounts() {
    this.syncColors();
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 54; i++) counts[this._colors[i]]++;
    return counts;
  }

  isComplete() {
    const counts = this.colorCounts();
    return counts.every((c) => c === 9);
  }

  /**
   * 输入校验（在中心色推导下检查角块/棱块颜色组合是否合法）
   * 返回 { ok, badFacelets:Set<number>, messages:string[] }
   */
  validate() {
    this.syncColors();
    const cmap = this.deriveColorMap();
    const bad = new Set();
    const messages = [];
    const counts = this.colorCounts();
    for (let c = 0; c < 6; c++) {
      if (counts[c] !== 9) messages.push(`颜色「${'白红绿黄橙蓝'[c]}」数量为 ${counts[c]}，应为 9`);
    }
    const mapped = (i) => cmap[this._colors[i]];
    // 角块
    const validCorners = new Set(cornerColor.map((c) => [...c].sort().join(',')));
    for (let i = 0; i < 8; i++) {
      const triple = cornerFacelet[i].map((f) => mapped(f)).sort();
      if (!validCorners.has(triple.join(','))) {
        messages.push(`角块 ${['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'][i]} 的三个颜色组合不合法（${triple.map((t) => FACE_NAMES[t]).join('-')}）`);
        for (const f of cornerFacelet[i]) bad.add(f);
      }
    }
    // 棱块
    const validEdges = new Set(edgeColor.map((e) => [...e].sort().join(',')));
    for (let i = 0; i < 12; i++) {
      const pair = edgeFacelet[i].map((f) => mapped(f)).sort();
      if (!validEdges.has(pair.join(','))) {
        messages.push(`棱块 ${['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'][i]} 的两个颜色组合不合法（${pair.map((t) => FACE_NAMES[t]).join('-')}）`);
        for (const f of edgeFacelet[i]) bad.add(f);
      }
    }
    return { ok: bad.size === 0 && counts.every((c) => c === 9), badFacelets: bad, messages };
  }

  /** 随机打乱 n 步（避免同轴连续） */
  randomScramble(n = 20, rng = Math.random) {
    let last = -1;
    const moves = [];
    for (let i = 0; i < n; i++) {
      let axis;
      do { axis = (rng() * 6) | 0; } while (axis === last);
      last = axis;
      const power = 1 + ((rng() * 3) | 0);
      this.applyMove(axis, power);
      moves.push(FACE_NAMES[axis] + (power === 2 ? '2' : power === 3 ? "'" : ''));
    }
    return moves;
  }
}
