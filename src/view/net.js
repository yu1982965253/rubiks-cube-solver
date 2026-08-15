/**
 * net.js — 展开图（2D）快速录入视图
 * 布局：U 在上，L-F-R-B 一行，D 在下（与 Kociemba 面片编号一致）
 */
import { COLOR_HEX } from '../core/facelets.js';

const FACE_ORDER = [0, 1, 2, 3, 4, 5]; // U R F D L B
const NET_POS = {
  0: { col: 1, row: 0 }, // U
  1: { col: 0, row: 1 }, // L
  2: { col: 1, row: 1 }, // F
  3: { col: 2, row: 1 }, // R
  4: { col: 3, row: 1 }, // B
  5: { col: 1, row: 2 }, // D
};

export class NetView {
  constructor(container, { onCellClick }) {
    this.container = container;
    this.onCellClick = onCellClick;
    this.cells = []; // face*9+idx → element
    this._build();
  }

  _build() {
    this.container.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'net-grid';
    grid.style.gridTemplateColumns = 'repeat(4, auto)';
    grid.style.gridTemplateRows = 'repeat(3, auto)';

    for (const face of FACE_ORDER) {
      const { col, row } = NET_POS[face];
      const block = document.createElement('div');
      block.className = 'net-face';
      block.style.gridColumn = col + 1;
      block.style.gridRow = row + 1;

      const label = document.createElement('div');
      label.className = 'net-label';
      label.textContent = ['U', 'R', 'F', 'D', 'L', 'B'][face];
      block.appendChild(label);

      const cellsWrap = document.createElement('div');
      cellsWrap.className = 'net-cells';
      for (let i = 0; i < 9; i++) {
        const cell = document.createElement('div');
        cell.className = 'net-cell';
        const idx = face * 9 + i;
        cell.dataset.index = idx;
        cell.addEventListener('click', () => {
          if (this.onCellClick) this.onCellClick(idx);
        });
        cellsWrap.appendChild(cell);
        this.cells[idx] = cell;
      }
      block.appendChild(cellsWrap);
      grid.appendChild(block);
    }
    this.container.appendChild(grid);
  }

  /** 按槽位颜色数组更新（54 长度） */
  update(slotColors) {
    for (let i = 0; i < 54; i++) {
      const cell = this.cells[i];
      if (cell) {
        cell.style.background = COLOR_HEX[slotColors[i]];
        cell.style.borderColor = 'rgba(255,255,255,0.15)';
      }
    }
  }
}
