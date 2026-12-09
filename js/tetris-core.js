/* 俄罗斯方块核心逻辑：形状、旋转踢墙、碰撞、7-bag 随机序列 */
(function (global) {
  'use strict';

  const COLS = 10;
  const ROWS = 20;
  const TYPES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];

  const COLORS = {
    I: 0x2ee6e6,
    J: 0x4f7cff,
    L: 0xff9f1c,
    O: 0xffd43b,
    S: 0x2ecc71,
    T: 0xb06bff,
    Z: 0xff4d6d,
  };

  // 四个方块的初始朝向，旋转状态由此顺时针推导
  const BASE = {
    I: [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    J: [
      [1, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    L: [
      [0, 0, 1],
      [1, 1, 1],
      [0, 0, 0],
    ],
    O: [
      [1, 1],
      [1, 1],
    ],
    S: [
      [0, 1, 1],
      [1, 1, 0],
      [0, 0, 0],
    ],
    T: [
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 0],
    ],
    Z: [
      [1, 1, 0],
      [0, 1, 1],
      [0, 0, 0],
    ],
  };

  function rotateCW(matrix) {
    const n = matrix.length;
    const out = [];
    for (let y = 0; y < n; y++) {
      const row = [];
      for (let x = 0; x < n; x++) {
        row.push(matrix[n - 1 - x][y]);
      }
      out.push(row);
    }
    return out;
  }

  const ROTATIONS = {};
  TYPES.forEach(function (type) {
    const states = [BASE[type]];
    for (let i = 1; i < 4; i++) {
      states.push(rotateCW(states[i - 1]));
    }
    ROTATIONS[type] = states;
  });

  // SRS 踢墙表，y 轴向上；实际使用时转换为屏幕坐标（y 向下）
  const KICKS_JLSTZ = {
    '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  };

  const KICKS_I = {
    '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  };

  function collides(board, matrix, px, py) {
    const n = matrix.length;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!matrix[y][x]) continue;
        const bx = px + x;
        const by = py + y;
        if (bx < 0 || bx >= COLS || by >= ROWS) return true;
        if (by >= 0 && board[by][bx]) return true;
      }
    }
    return false;
  }

  class Piece {
    constructor(type) {
      this.type = type;
      this.rotation = 0;
      this.matrix = ROTATIONS[type][0];
      this.x = Math.floor((COLS - this.matrix.length) / 2);
      this.y = type === 'O' ? 0 : -1;
    }

    clone() {
      const p = Object.create(Piece.prototype);
      p.type = this.type;
      p.rotation = this.rotation;
      p.matrix = this.matrix;
      p.x = this.x;
      p.y = this.y;
      return p;
    }
  }

  function tryRotate(board, piece, dir) {
    const from = piece.rotation;
    const to = (from + (dir > 0 ? 1 : 3)) % 4;
    const matrix = ROTATIONS[piece.type][to];
    if (piece.type === 'O') {
      piece.rotation = to;
      piece.matrix = matrix;
      return true;
    }
    const table = piece.type === 'I' ? KICKS_I : KICKS_JLSTZ;
    const tests = table[from + '>' + to] || [[0, 0]];
    for (let i = 0; i < tests.length; i++) {
      const dx = tests[i][0];
      const dy = -tests[i][1]; // 转换为 y 向下
      const nx = piece.x + dx;
      const ny = piece.y + dy;
      if (!collides(board, matrix, nx, ny)) {
        piece.rotation = to;
        piece.matrix = matrix;
        piece.x = nx;
        piece.y = ny;
        return true;
      }
    }
    return false;
  }

  function createBoard() {
    const board = [];
    for (let y = 0; y < ROWS; y++) {
      board.push(new Array(COLS).fill(null));
    }
    return board;
  }

  // 7-bag：每七块为一轮随机排列，保证出块均匀
  class Bag {
    constructor() {
      this.queue = [];
      this.refill();
    }

    refill() {
      const pool = TYPES.slice();
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = pool[i];
        pool[i] = pool[j];
        pool[j] = tmp;
      }
      this.queue = this.queue.concat(pool);
    }

    take() {
      while (this.queue.length < 5) this.refill();
      return this.queue.shift();
    }

    peek(count) {
      while (this.queue.length < count) this.refill();
      return this.queue.slice(0, count);
    }
  }

  global.TetrisCore = {
    COLS: COLS,
    ROWS: ROWS,
    TYPES: TYPES,
    COLORS: COLORS,
    ROTATIONS: ROTATIONS,
    Piece: Piece,
    Bag: Bag,
    collides: collides,
    tryRotate: tryRotate,
    createBoard: createBoard,
  };
})(window);
