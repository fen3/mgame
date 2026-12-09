/* 俄罗斯方块 · Phaser 场景与界面 */
(function () {
  'use strict';

  const Core = window.TetrisCore;
  const COLORS = Core.COLORS;
  const COLS = Core.COLS;
  const ROWS = Core.ROWS;

  const CELL = 30;
  const BOARD_W = COLS * CELL;
  const BOARD_H = ROWS * CELL;
  const BOARD_X = 205;
  const BOARD_Y = 90;
  const GAME_W = 720;
  const GAME_H = 720;

  const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

  const LOCK_DELAY = 500;      // 落底后锁定的缓冲时间
  const LOCK_RESET_MAX = 15;   // 落底后允许重置缓冲的最大次数
  const DAS = 160;             // 长按左右移动的首次延迟
  const ARR = 40;              // 长按后的连发间隔
  const SOFT_DROP_INTERVAL = 35;
  const CLEAR_DURATION = 180;  // 消行动画时长

  function gravityInterval(level) {
    return Math.max(45, 900 * Math.pow(0.85, level - 1));
  }

  function lighten(color, amount) {
    const r = (color >> 16) & 0xff;
    const g = (color >> 8) & 0xff;
    const b = color & 0xff;
    const nr = Math.round(r + (255 - r) * amount);
    const ng = Math.round(g + (255 - g) * amount);
    const nb = Math.round(b + (255 - b) * amount);
    return (nr << 16) | (ng << 8) | nb;
  }

  /* ---------------- 音效：用 WebAudio 合成，无需外部资源 ---------------- */
  const Sfx = {
    ctx: null,
    on: true,

    load() {
      try {
        this.on = localStorage.getItem('mgame.tetris.muted') !== '1';
      } catch (e) {
        this.on = true;
      }
    },

    init() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
          this.ctx = new AC();
        } catch (e) {
          return;
        }
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    },

    toggle() {
      this.on = !this.on;
      try {
        localStorage.setItem('mgame.tetris.muted', this.on ? '0' : '1');
      } catch (e) {
        /* 忽略隐私模式下的写入失败 */
      }
      return this.on;
    },

    tone(freq, duration, type, volume, slideTo) {
      if (!this.on || !this.ctx) return;
      try {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type || 'square';
        osc.frequency.setValueAtTime(freq, t);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(volume || 0.04, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + duration + 0.03);
      } catch (e) {
        /* 音效失败不影响游戏 */
      }
    },

    move() { this.tone(200, 0.04, 'square', 0.018); },
    rotate() { this.tone(360, 0.05, 'square', 0.02); },
    hold() { this.tone(300, 0.08, 'triangle', 0.025, 420); },
    lock() { this.tone(140, 0.06, 'triangle', 0.03); },
    hardDrop() { this.tone(110, 0.09, 'sawtooth', 0.03, 55); },
    levelUp() { this.tone(660, 0.12, 'square', 0.035, 990); },
    over() { this.tone(240, 0.5, 'sawtooth', 0.04, 70); },
    clear(n) {
      this.tone(520, 0.1, 'square', 0.035, 880);
      if (n === 4) this.tone(780, 0.22, 'square', 0.045, 1240);
    },
  };

  Sfx.load();

  function matrixBounds(matrix) {
    let minX = 99;
    let maxX = -1;
    let minY = 99;
    let maxY = -1;
    for (let y = 0; y < matrix.length; y++) {
      for (let x = 0; x < matrix.length; x++) {
        if (!matrix[y][x]) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
  }

  function drawBlock(g, px, py, size, color, alpha) {
    const a = alpha === undefined ? 1 : alpha;
    const radius = Math.max(3, size * 0.16);
    g.fillStyle(0x02060d, 0.5 * a);
    g.fillRoundedRect(px + 1, py + 3, size - 2, size - 3, radius);
    g.fillStyle(color, a);
    g.fillRoundedRect(px + 1, py + 1, size - 2, size - 2, radius);
    g.fillStyle(0xffffff, 0.2 * a);
    g.fillRoundedRect(px + 3, py + 3, size - 6, (size - 3) * 0.4, radius * 0.7);
    g.lineStyle(1, lighten(color, 0.55), 0.5 * a);
    g.strokeRoundedRect(px + 1.5, py + 1.5, size - 3, size - 3, radius);
  }

  function drawGhost(g, px, py, size, color) {
    const radius = Math.max(3, size * 0.16);
    g.fillStyle(color, 0.07);
    g.fillRoundedRect(px + 3, py + 3, size - 6, size - 6, radius);
    g.lineStyle(2, color, 0.42);
    g.strokeRoundedRect(px + 3, py + 3, size - 6, size - 6, radius);
  }

  function panel(g, x, y, w, h) {
    g.fillStyle(0x0d1626, 0.92);
    g.fillRoundedRect(x, y, w, h, 12);
    g.lineStyle(1, 0x243653, 1);
    g.strokeRoundedRect(x, y, w, h, 12);
  }

  class TetrisScene extends Phaser.Scene {
    constructor() {
      super('TetrisScene');
    }

    create() {
      this.cameras.main.setBackgroundColor('#070b13');
      this.drawBackground();
      this.drawStaticBoard();
      this.drawPanels();

      this.makeSparkTexture();
      this.sparks = this.add
        .particles(0, 0, 'spark', {
          speed: { min: 40, max: 260 },
          angle: { min: 0, max: 360 },
          gravityY: 760,
          lifespan: { min: 280, max: 680 },
          scale: { start: 0.9, end: 0 },
          alpha: { start: 1, end: 0 },
          blendMode: 'ADD',
          emitting: false,
        })
        .setDepth(6);

      this.buildHud();

      this.previewGfx = this.add.graphics().setDepth(1);
      this.boardGfx = this.add.graphics().setDepth(2);

      this.overLayer = this.buildOverlay('GAME OVER', '#ff6b81', '点击画面或按 R 重新开始');
      this.pauseLayer = this.buildOverlay('PAUSED', '#8ecbff', '按 P 或「暂停」继续');

      this.keys = this.input.keyboard.addKeys({
        left: Phaser.Input.Keyboard.KeyCodes.LEFT,
        right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
        down: Phaser.Input.Keyboard.KeyCodes.DOWN,
        up: Phaser.Input.Keyboard.KeyCodes.UP,
        space: Phaser.Input.Keyboard.KeyCodes.SPACE,
        z: Phaser.Input.Keyboard.KeyCodes.Z,
        x: Phaser.Input.Keyboard.KeyCodes.X,
        c: Phaser.Input.Keyboard.KeyCodes.C,
        p: Phaser.Input.Keyboard.KeyCodes.P,
        r: Phaser.Input.Keyboard.KeyCodes.R,
        m: Phaser.Input.Keyboard.KeyCodes.M,
        shift: Phaser.Input.Keyboard.KeyCodes.SHIFT,
      });
      this.input.keyboard.addCapture('UP,DOWN,LEFT,RIGHT,SPACE');
      this.prevDown = {};

      // 触控状态：与键盘并行生效
      this.touchLeft = false;
      this.touchRight = false;
      this.touchDown = false;
      this.bindTouchControls();

      this.input.keyboard.on('keydown', function () {
        Sfx.init();
      });
      this.input.on('pointerdown', () => {
        Sfx.init();
        if (this.state === 'over') this.restart();
      });

      this.restart();
    }

    /* ---------------- 场景绘制 ---------------- */

    drawBackground() {
      const g = this.add.graphics().setDepth(-10);
      const top = Phaser.Display.Color.ValueToColor(0x121e36);
      const bottom = Phaser.Display.Color.ValueToColor(0x05070d);
      const steps = 36;
      for (let i = 0; i < steps; i++) {
        const c = Phaser.Display.Color.Interpolate.ColorWithColor(top, bottom, steps, i);
        g.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b), 1);
        g.fillRect(0, (i * GAME_H) / steps, GAME_W, GAME_H / steps + 1);
      }
      g.fillStyle(0x1d3a6b, 0.14);
      g.fillCircle(360, 400, 340);
      g.fillStyle(0x223a66, 0.1);
      g.fillCircle(360, 300, 220);
    }

    drawStaticBoard() {
      const g = this.add.graphics().setDepth(0);
      g.fillStyle(0x0a1322, 1);
      g.fillRoundedRect(BOARD_X - 10, BOARD_Y - 10, BOARD_W + 20, BOARD_H + 20, 14);
      g.lineStyle(2, 0x2a3d60, 1);
      g.strokeRoundedRect(BOARD_X - 10, BOARD_Y - 10, BOARD_W + 20, BOARD_H + 20, 14);

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          g.fillStyle((x + y) % 2 === 0 ? 0x0e1a2d : 0x0f1c31, 1);
          g.fillRect(BOARD_X + x * CELL + 1, BOARD_Y + y * CELL + 1, CELL - 2, CELL - 2);
        }
      }
    }

    drawPanels() {
      const g = this.add.graphics().setDepth(0);
      panel(g, 30, 120, 145, 120);
      panel(g, 525, 118, 165, 118);
      panel(g, 525, 252, 165, 118);
      panel(g, 525, 386, 165, 118);
    }

    buildHud() {
      const title = this.add
        .text(360, 38, 'TETRIS', {
          fontFamily: FONT,
          fontSize: '32px',
          fontStyle: 'bold',
          color: '#eaf3ff',
        })
        .setOrigin(0.5)
        .setDepth(3);
      title.setLetterSpacing(14);
      title.setShadow(0, 4, 'rgba(0,0,0,0.55)', 8);

      const sub = this.add
        .text(360, 65, 'PHASER EDITION', {
          fontFamily: FONT,
          fontSize: '10px',
          color: '#54688a',
        })
        .setOrigin(0.5)
        .setDepth(3);
      sub.setLetterSpacing(4);

      this.label(32, 100, 'HOLD');
      this.label(32, 268, 'SCORE');
      this.label(32, 350, 'LEVEL');
      this.label(32, 432, 'LINES');
      this.label(527, 100, 'NEXT');

      this.scoreText = this.valueText(32, 288);
      this.levelText = this.valueText(32, 370);
      this.linesText = this.valueText(32, 452);

      this.muteText = this.add
        .text(32, 572, 'M 声音：' + (Sfx.on ? '开' : '关'), {
          fontFamily: FONT,
          fontSize: '11px',
          color: '#54688a',
        })
        .setDepth(3);

      this.add
        .text(527, 528, 'P 暂停 · R 重开', {
          fontFamily: FONT,
          fontSize: '11px',
          color: '#54688a',
        })
        .setDepth(3);
    }

    label(x, y, text) {
      const t = this.add
        .text(x, y, text, { fontFamily: FONT, fontSize: '12px', color: '#6f86ab' })
        .setDepth(3);
      t.setLetterSpacing(3);
      return t;
    }

    valueText(x, y) {
      const t = this.add
        .text(x, y, '0', {
          fontFamily: FONT,
          fontSize: '30px',
          fontStyle: 'bold',
          color: '#e9f2ff',
        })
        .setDepth(3);
      t.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6);
      return t;
    }

    buildOverlay(titleText, color, tipText) {
      const layer = this.add.container(0, 0).setDepth(20).setVisible(false);
      const dim = this.add.rectangle(0, 0, GAME_W, GAME_H, 0x04070f, 0.72).setOrigin(0);
      const title = this.add
        .text(360, 292, titleText, {
          fontFamily: FONT,
          fontSize: '46px',
          fontStyle: 'bold',
          color: color,
        })
        .setOrigin(0.5);
      title.setShadow(0, 0, 'rgba(120,170,255,0.45)', 22);
      const sub = this.add
        .text(360, 352, '', {
          fontFamily: FONT,
          fontSize: '16px',
          color: '#b7c8e6',
        })
        .setOrigin(0.5);
      const tip = this.add
        .text(360, 400, tipText, {
          fontFamily: FONT,
          fontSize: '14px',
          color: '#7d92b5',
        })
        .setOrigin(0.5);
      layer.add([dim, title, sub, tip]);
      layer.subText = sub;
      return layer;
    }

    makeSparkTexture() {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0xffffff, 1);
      g.fillCircle(4, 4, 4);
      g.generateTexture('spark', 8, 8);
      g.destroy();
    }

    /* ---------------- 游戏流程 ---------------- */

    restart() {
      this.board = Core.createBoard();
      this.bag = new Core.Bag();
      this.score = 0;
      this.lines = 0;
      this.level = 1;
      this.combo = 0;
      this.dropTimer = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.moveDir = 0;
      this.clearRows = [];
      this.clearTimer = 0;
      this.holdType = null;
      this.holdUsed = false;
      this.piece = null;
      this.state = 'playing';
      this.overLayer.setVisible(false);
      this.pauseLayer.setVisible(false);
      this.spawnNext();
      this.updateHud();
    }

    spawnNext() {
      this.holdUsed = false;
      this.spawnPiece(this.bag.take());
      this.drawPreviews();
    }

    spawnPiece(type) {
      this.piece = new Core.Piece(type);
      this.dropTimer = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.moveDir = 0;
      if (Core.collides(this.board, this.piece.matrix, this.piece.x, this.piece.y)) {
        this.piece = null;
        this.endGame();
      }
    }

    endGame() {
      this.state = 'over';
      this.piece = null;
      this.overLayer.subText.setText('得分 ' + this.score + '   ·   等级 ' + this.level);
      this.overLayer.setVisible(true);
      Sfx.over();
    }

    togglePause() {
      if (this.state === 'playing') {
        this.state = 'paused';
        this.pauseLayer.setVisible(true);
      } else if (this.state === 'paused') {
        this.state = 'playing';
        this.pauseLayer.setVisible(false);
      }
    }

    updateHud() {
      this.scoreText.setText(String(this.score));
      this.levelText.setText(String(this.level));
      this.linesText.setText(String(this.lines));
    }

    /* ---------------- 操作 ---------------- */

    pressed(name) {
      const down = this.keys[name].isDown;
      const was = !!this.prevDown[name];
      this.prevDown[name] = down;
      return down && !was;
    }

    /* 触控按钮：长按方向复用 DAS 逻辑，点按动作立即触发 */
    bindTouchControls() {
      const buttons = document.querySelectorAll('#touch-controls [data-action]');
      for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        const action = btn.getAttribute('data-action');
        const press = (e) => {
          e.preventDefault();
          Sfx.init();
          btn.classList.add('active');
          this.touchPress(action);
        };
        const release = (e) => {
          if (e) e.preventDefault();
          btn.classList.remove('active');
          this.touchRelease(action);
        };
        btn.addEventListener('pointerdown', press);
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('pointerleave', (e) => {
          if (e.pointerType === 'touch') release(e);
        });
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
      }
    }

    touchPress(action) {
      if (action === 'left') {
        this.touchLeft = true;
      } else if (action === 'right') {
        this.touchRight = true;
      } else if (action === 'down') {
        this.touchDown = true;
      } else if (action === 'rotate-cw') {
        if (this.state === 'playing') this.rotate(1);
      } else if (action === 'rotate-ccw') {
        if (this.state === 'playing') this.rotate(-1);
      } else if (action === 'hard') {
        if (this.state === 'playing') this.hardDrop();
      } else if (action === 'hold') {
        if (this.state === 'playing') this.holdPiece();
      } else if (action === 'pause') {
        this.togglePause();
      }
    }

    touchRelease(action) {
      if (action === 'left') this.touchLeft = false;
      else if (action === 'right') this.touchRight = false;
      else if (action === 'down') this.touchDown = false;
    }

    handleHorizontal(delta) {
      const left = this.keys.left.isDown || this.touchLeft;
      const right = this.keys.right.isDown || this.touchRight;
      let dir = 0;
      if (left && !right) dir = -1;
      else if (right && !left) dir = 1;

      if (dir !== this.moveDir) {
        this.moveDir = dir;
        if (dir !== 0) {
          this.tryMove(dir);
          this.dasTimer = DAS;
          this.arrTimer = ARR;
        }
        return;
      }
      if (dir === 0) return;

      this.dasTimer -= delta;
      if (this.dasTimer <= 0) {
        this.arrTimer -= delta;
        while (this.arrTimer <= 0) {
          if (!this.tryMove(dir)) break;
          this.arrTimer += ARR;
        }
      }
    }

    handleDrop(delta) {
      const soft = this.keys.down.isDown || this.touchDown;
      const interval = soft ? SOFT_DROP_INTERVAL : gravityInterval(this.level);
      this.dropTimer = Math.min(this.dropTimer + delta, interval);
      while (this.dropTimer >= interval) {
        this.dropTimer -= interval;
        if (!this.stepDown(soft)) continue;
        this.dropTimer = 0;
        break;
      }
      if (this.isGrounded()) {
        this.lockTimer += delta;
        if (this.lockTimer >= LOCK_DELAY) this.lockPiece();
      } else {
        this.lockTimer = 0;
      }
    }

    stepDown(soft) {
      if (this.piece && this.canMove(0, 1)) {
        this.piece.y += 1;
        if (soft) this.score += 1;
        return true;
      }
      return false;
    }

    canMove(dx, dy) {
      return (
        this.piece &&
        !Core.collides(this.board, this.piece.matrix, this.piece.x + dx, this.piece.y + dy)
      );
    }

    isGrounded() {
      return this.piece ? !this.canMove(0, 1) : false;
    }

    bumpLock() {
      if (this.isGrounded() && this.lockResets < LOCK_RESET_MAX) {
        this.lockTimer = 0;
        this.lockResets += 1;
      }
    }

    tryMove(dir) {
      if (!this.piece) return false;
      if (Core.collides(this.board, this.piece.matrix, this.piece.x + dir, this.piece.y)) {
        return false;
      }
      this.piece.x += dir;
      this.bumpLock();
      Sfx.move();
      return true;
    }

    rotate(dir) {
      if (!this.piece) return;
      if (Core.tryRotate(this.board, this.piece, dir)) {
        this.bumpLock();
        Sfx.rotate();
      }
    }

    hardDrop() {
      if (!this.piece) return;
      let dist = 0;
      while (!Core.collides(this.board, this.piece.matrix, this.piece.x, this.piece.y + 1)) {
        this.piece.y += 1;
        dist += 1;
      }
      this.score += dist * 2;
      if (dist > 0) Sfx.hardDrop();
      this.lockPiece();
    }

    holdPiece() {
      if (!this.piece || this.holdUsed) return;
      const current = this.piece.type;
      if (this.holdType) {
        const swap = this.holdType;
        this.holdType = current;
        this.spawnPiece(swap);
      } else {
        this.holdType = current;
        this.spawnPiece(this.bag.take());
      }
      this.holdUsed = true;
      this.drawPreviews();
      Sfx.hold();
    }

    lockPiece() {
      const piece = this.piece;
      if (!piece) return;
      const matrix = piece.matrix;
      let aboveBoard = false;

      for (let y = 0; y < matrix.length; y++) {
        for (let x = 0; x < matrix.length; x++) {
          if (!matrix[y][x]) continue;
          const by = piece.y + y;
          const bx = piece.x + x;
          if (by < 0) {
            aboveBoard = true;
            continue;
          }
          this.board[by][bx] = piece.type;
        }
      }

      this.piece = null;
      this.lockTimer = 0;
      this.lockResets = 0;
      Sfx.lock();

      if (aboveBoard) {
        this.endGame();
        this.updateHud();
        return;
      }

      this.clearRows = [];
      for (let y = 0; y < ROWS; y++) {
        let full = true;
        for (let x = 0; x < COLS; x++) {
          if (!this.board[y][x]) {
            full = false;
            break;
          }
        }
        if (full) this.clearRows.push(y);
      }

      if (this.clearRows.length > 0) {
        this.state = 'clearing';
        this.clearTimer = 0;
        this.applyClearScore(this.clearRows.length);
        this.emitClearParticles();
        Sfx.clear(this.clearRows.length);
        if (this.clearRows.length === 4) this.cameras.main.shake(150, 0.006);
      } else {
        this.combo = 0;
        this.spawnNext();
      }
      this.updateHud();
    }

    applyClearScore(count) {
      const table = [0, 100, 300, 500, 800];
      let gained = table[count] * this.level;
      if (this.combo > 0) gained += 50 * this.combo * this.level;
      this.combo += 1;
      this.score += gained;
      this.lines += count;

      const nextLevel = Math.floor(this.lines / 10) + 1;
      if (nextLevel > this.level) {
        this.level = nextLevel;
        Sfx.levelUp();
        this.cameras.main.flash(130, 80, 130, 255);
      }
    }

    finishClear() {
      const rows = this.clearRows.slice().sort(function (a, b) {
        return a - b;
      });
      // 先全部删除，再统一在顶部补空行，避免边删边插导致索引错位
      for (let i = rows.length - 1; i >= 0; i--) {
        this.board.splice(rows[i], 1);
      }
      for (let i = 0; i < rows.length; i++) {
        this.board.unshift(new Array(COLS).fill(null));
      }
      this.clearRows = [];
      this.clearTimer = 0;
      this.state = 'playing';
      this.spawnNext();
      this.updateHud();
    }

    emitClearParticles() {
      for (let i = 0; i < this.clearRows.length; i++) {
        const row = this.clearRows[i];
        const cy = BOARD_Y + row * CELL + CELL / 2;
        for (let x = 0; x < COLS; x += 2) {
          this.sparks.explode(3, BOARD_X + x * CELL + CELL / 2, cy);
        }
      }
    }

    toggleMute() {
      const on = Sfx.toggle();
      this.muteText.setText('M 声音：' + (on ? '开' : '关'));
    }

    /* ---------------- 渲染 ---------------- */

    drawPreviews() {
      const g = this.previewGfx;
      g.clear();

      if (this.holdType) {
        this.drawMini(g, this.holdType, 30, 120, 145, 120, 22, this.holdUsed ? 0.35 : 1);
      }

      const nextThree = this.bag.peek(3);
      const boxes = [118, 252, 386];
      for (let i = 0; i < nextThree.length; i++) {
        this.drawMini(g, nextThree[i], 525, boxes[i], 165, 118, 24, 1);
      }
    }

    drawMini(g, type, x, y, w, h, cell, alpha) {
      const matrix = Core.ROTATIONS[type][0];
      const b = matrixBounds(matrix);
      const pw = (b.maxX - b.minX + 1) * cell;
      const ph = (b.maxY - b.minY + 1) * cell;
      const ox = x + (w - pw) / 2 - b.minX * cell;
      const oy = y + (h - ph) / 2 - b.minY * cell - 1;
      for (let my = 0; my < matrix.length; my++) {
        for (let mx = 0; mx < matrix.length; mx++) {
          if (!matrix[my][mx]) continue;
          drawBlock(g, ox + mx * cell, oy + my * cell, cell, COLORS[type], alpha);
        }
      }
    }

    renderBoard() {
      const g = this.boardGfx;
      g.clear();

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const type = this.board[y][x];
          if (type) {
            drawBlock(g, BOARD_X + x * CELL, BOARD_Y + y * CELL, CELL, COLORS[type], 1);
          }
        }
      }

      if (this.piece) {
        const ghost = this.piece.clone();
        while (!Core.collides(this.board, ghost.matrix, ghost.x, ghost.y + 1)) {
          ghost.y += 1;
        }
        const color = COLORS[this.piece.type];

        if (ghost.y !== this.piece.y) {
          for (let y = 0; y < ghost.matrix.length; y++) {
            for (let x = 0; x < ghost.matrix.length; x++) {
              if (!ghost.matrix[y][x]) continue;
              const by = ghost.y + y;
              if (by < 0) continue;
              drawGhost(g, BOARD_X + (ghost.x + x) * CELL, BOARD_Y + by * CELL, CELL, color);
            }
          }
        }

        for (let y = 0; y < this.piece.matrix.length; y++) {
          for (let x = 0; x < this.piece.matrix.length; x++) {
            if (!this.piece.matrix[y][x]) continue;
            const by = this.piece.y + y;
            if (by < 0) continue;
            drawBlock(
              g,
              BOARD_X + (this.piece.x + x) * CELL,
              BOARD_Y + by * CELL,
              CELL,
              color,
              1
            );
          }
        }
      }

      if (this.state === 'clearing' && this.clearRows.length > 0) {
        const progress = this.clearTimer / CLEAR_DURATION;
        const alpha = 0.85 * (1 - progress);
        g.fillStyle(0xffffff, alpha);
        for (let i = 0; i < this.clearRows.length; i++) {
          g.fillRect(BOARD_X, BOARD_Y + this.clearRows[i] * CELL + 1, BOARD_W, CELL - 2);
        }
      }
    }

    /* ---------------- 主循环 ---------------- */

    update(time, delta) {
      delta = Math.min(delta, 50);

      const pressed = {};
      const names = Object.keys(this.keys);
      for (let i = 0; i < names.length; i++) {
        pressed[names[i]] = this.pressed(names[i]);
      }

      if (pressed.r) this.restart();
      if (pressed.m) this.toggleMute();
      if (pressed.p) this.togglePause();

      if (this.state === 'playing') {
        if (pressed.up || pressed.x) this.rotate(1);
        if (pressed.z) this.rotate(-1);
        if (pressed.space) this.hardDrop();
        if (pressed.c || pressed.shift) this.holdPiece();
        this.handleHorizontal(delta);
        this.handleDrop(delta);
      } else if (this.state === 'clearing') {
        this.clearTimer += delta;
        if (this.clearTimer >= CLEAR_DURATION) this.finishClear();
      }

      this.renderBoard();
    }
  }

  new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: GAME_W,
    height: GAME_H,
    backgroundColor: '#070b13',
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [TetrisScene],
  });
})();
