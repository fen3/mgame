/* 扫雷 · Phaser 场景与界面 */
(function () {
  'use strict';

  /* 画布尺寸随难度变化：高级棋盘更宽，画布随之变宽，避免两侧留白 */
  let GAME_W = 720;
  let GAME_H = 720;

  /* 经典三档难度：初级 9×9 / 10 雷，中级 16×16 / 40 雷，高级 30×16 / 99 雷 */
  const LEVELS = {
    easy: { label: '低', cols: 9, rows: 9, mines: 10, width: 720, height: 720 },
    medium: { label: '中', cols: 16, rows: 16, mines: 40, width: 720, height: 720 },
    hard: { label: '高', cols: 30, rows: 16, mines: 99, width: 1080, height: 720 },
  };
  const LEVEL_ORDER = ['easy', 'medium', 'hard'];
  const LEVEL_KEY = 'mgame.minesweeper.level';

  /* 棋盘留白：HUD 之下、底部提示之上、左右贴边 */
  const PAD = { top: 132, bottom: 26, side: 14 };

  let COLS = 9;
  let ROWS = 9;
  let MINES = 10;
  let CELL = 60;
  let BOARD_X = 90;
  let BOARD_Y = 148;
  let BOARD_W = COLS * CELL;
  let BOARD_H = ROWS * CELL;

  let currentLevel = 'easy';
  try {
    const saved = localStorage.getItem(LEVEL_KEY);
    if (saved && LEVELS[saved]) currentLevel = saved;
  } catch (e) {
    /* 忽略读取失败，退回默认难度 */
  }

  function applyGeometry() {
    const cfg = LEVELS[currentLevel];
    COLS = cfg.cols;
    ROWS = cfg.rows;
    MINES = cfg.mines;
    GAME_W = cfg.width;
    GAME_H = cfg.height;
    const availW = GAME_W - PAD.side * 2;
    const availH = GAME_H - PAD.top - PAD.bottom;
    CELL = Math.floor(Math.min(availW / COLS, availH / ROWS));
    BOARD_W = COLS * CELL;
    BOARD_H = ROWS * CELL;
    BOARD_X = Math.round(PAD.side + (availW - BOARD_W) / 2);
    BOARD_Y = Math.round(PAD.top + (availH - BOARD_H) / 2);
  }

  applyGeometry();

  const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

  const NUMBER_COLORS = {
    1: '#7cc4ff',
    2: '#5ee08a',
    3: '#ff8a7a',
    4: '#b78bff',
    5: '#ffb36b',
    6: '#4fd8d0',
    7: '#c9d6ea',
    8: '#8fa2bd',
  };

  /* ---------------- 音效：WebAudio 合成 ---------------- */
  const Sfx = {
    ctx: null,
    on: true,

    load() {
      try {
        this.on = localStorage.getItem('mgame.minesweeper.muted') !== '1';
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
        localStorage.setItem('mgame.minesweeper.muted', this.on ? '0' : '1');
      } catch (e) {
        /* 忽略写入失败 */
      }
      return this.on;
    },

    tone(freq, duration, type, volume, slideTo, delay) {
      if (!this.on || !this.ctx) return;
      try {
        const start = this.ctx.currentTime + (delay || 0);
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type || 'square';
        osc.frequency.setValueAtTime(freq, start);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume || 0.03, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(start);
        osc.stop(start + duration + 0.03);
      } catch (e) {
        /* 音效失败不影响游戏 */
      }
    },

    reveal() { this.tone(520, 0.04, 'triangle', 0.018); },
    flag() { this.tone(760, 0.05, 'square', 0.02, 900); },
    boom() { this.tone(240, 0.5, 'sawtooth', 0.05, 50); },
    win() {
      this.tone(660, 0.1, 'triangle', 0.03);
      this.tone(830, 0.1, 'triangle', 0.03, null, 0.12);
      this.tone(990, 0.16, 'triangle', 0.03, null, 0.24);
    },
  };

  Sfx.load();

  class MineScene extends Phaser.Scene {
    constructor() {
      super('MineScene');
    }

    create() {
      applyGeometry();
      if (this.scale.width !== GAME_W || this.scale.height !== GAME_H) {
        this.scale.resize(GAME_W, GAME_H);
      }
      this.syncLayout();
      this.cameras.main.setBackgroundColor('#070b13');
      this.drawBackground();
      this.buildHud();

      this.boardGfx = this.add.graphics().setDepth(2);
      this.buildCellTexts();

      if (!this.textures.exists('spark')) this.makeSparkTexture();
      this.sparks = this.add
        .particles(0, 0, 'spark', {
          tint: 0xffa14d,
          speed: { min: 60, max: 260 },
          angle: { min: 0, max: 360 },
          gravityY: 480,
          lifespan: { min: 260, max: 620 },
          scale: { start: 0.9, end: 0 },
          alpha: { start: 1, end: 0 },
          blendMode: 'ADD',
          emitting: false,
        })
        .setDepth(6);

      this.overLayer = this.buildOverlay();

      this.keys = this.input.keyboard.addKeys({
        r: Phaser.Input.Keyboard.KeyCodes.R,
        m: Phaser.Input.Keyboard.KeyCodes.M,
        one: Phaser.Input.Keyboard.KeyCodes.ONE,
        two: Phaser.Input.Keyboard.KeyCodes.TWO,
        three: Phaser.Input.Keyboard.KeyCodes.THREE,
      });
      this.prevDown = {};

      this.bindTouchControls();
      this.bindDifficulty();
      this.input.mouse.disableContextMenu();

      this.input.keyboard.on('keydown', function () {
        Sfx.init();
      });
      this.input.on('pointerdown', (pointer) => {
        Sfx.init();
        if (this.state === 'won' || this.state === 'lost') {
          this.restart();
          return;
        }
        const cell = this.cellAt(pointer.x, pointer.y);
        if (!cell) return;
        if (pointer.rightButtonDown() || this.flagMode) {
          this.toggleFlag(cell.x, cell.y);
        } else {
          this.handleLeft(cell.x, cell.y);
        }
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
      g.fillStyle(0x1d3a6b, 0.13);
      g.fillCircle(GAME_W / 2, GAME_H * 0.58, Math.min(GAME_W, GAME_H) * 0.46);
    }

    buildHud() {
      const title = this.add
        .text(GAME_W / 2, 36, 'MINESWEEPER', {
          fontFamily: FONT,
          fontSize: '24px',
          fontStyle: 'bold',
          color: '#eaf3ff',
        })
        .setOrigin(0.5)
        .setDepth(3);
      title.setLetterSpacing(7);
      title.setShadow(0, 4, 'rgba(0,0,0,0.55)', 8);

      this.add
        .text(
          GAME_W / 2,
          66,
          COLS + ' × ' + ROWS + ' · ' + MINES + ' 颗地雷 · ' + LEVELS[currentLevel].label + '难度',
          {
            fontFamily: FONT,
            fontSize: '12px',
            color: '#6f86ab',
          }
        )
        .setOrigin(0.5)
        .setDepth(3);

      const mineLabel = this.add
        .text(BOARD_X, 100, '剩余雷数', { fontFamily: FONT, fontSize: '11px', color: '#6f86ab' })
        .setDepth(3);
      mineLabel.setLetterSpacing(2);
      this.mineText = this.add
        .text(BOARD_X, 116, String(MINES), {
          fontFamily: FONT,
          fontSize: '22px',
          fontStyle: 'bold',
          color: '#e9f2ff',
        })
        .setDepth(3);
      this.mineText.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6);

      const timeLabel = this.add
        .text(BOARD_X + BOARD_W, 100, '用时', { fontFamily: FONT, fontSize: '11px', color: '#6f86ab' })
        .setOrigin(1, 0)
        .setDepth(3);
      timeLabel.setLetterSpacing(2);
      this.timeText = this.add
        .text(BOARD_X + BOARD_W, 116, '0s', {
          fontFamily: FONT,
          fontSize: '22px',
          fontStyle: 'bold',
          color: '#9db9e6',
        })
        .setOrigin(1, 0)
        .setDepth(3);
      this.timeText.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6);

      this.hintText = this.add
        .text(GAME_W / 2, GAME_H - 14, '', {
          fontFamily: FONT,
          fontSize: '12px',
          color: '#5f7496',
        })
        .setOrigin(0.5)
        .setDepth(3);
    }

    buildCellTexts() {
      this.cellTexts = [];
      for (let y = 0; y < ROWS; y++) {
        const row = [];
        for (let x = 0; x < COLS; x++) {
          const t = this.add
            .text(BOARD_X + x * CELL + CELL / 2, BOARD_Y + y * CELL + CELL / 2, '', {
              fontFamily: FONT,
              fontSize: Math.max(11, Math.round(CELL * 0.44)) + 'px',
              fontStyle: 'bold',
              color: '#ffffff',
            })
            .setOrigin(0.5)
            .setDepth(3);
          row.push(t);
        }
        this.cellTexts.push(row);
      }
    }

    buildOverlay() {
      const layer = this.add.container(0, 0).setDepth(20).setVisible(false);
      const dim = this.add.rectangle(0, 0, GAME_W, GAME_H, 0x04070f, 0.74).setOrigin(0);
      const title = this.add
        .text(GAME_W / 2, GAME_H * 0.42, '', {
          fontFamily: FONT,
          fontSize: '44px',
          fontStyle: 'bold',
          color: '#ff8a7a',
        })
        .setOrigin(0.5);
      title.setShadow(0, 0, 'rgba(120,170,255,0.4)', 20);
      const sub = this.add
        .text(GAME_W / 2, GAME_H * 0.42 + 56, '', {
          fontFamily: FONT,
          fontSize: '16px',
          color: '#b7c8e6',
        })
        .setOrigin(0.5);
      const tip = this.add
        .text(GAME_W / 2, GAME_H * 0.42 + 102, '点击画面或按 R 重新开始', {
          fontFamily: FONT,
          fontSize: '14px',
          color: '#7d92b5',
        })
        .setOrigin(0.5);
      layer.add([dim, title, sub, tip]);
      layer.titleText = title;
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
      this.mines = [];
      this.counts = [];
      this.revealed = [];
      this.flagged = [];
      for (let y = 0; y < ROWS; y++) {
        this.mines.push(new Array(COLS).fill(false));
        this.counts.push(new Array(COLS).fill(0));
        this.revealed.push(new Array(COLS).fill(false));
        this.flagged.push(new Array(COLS).fill(false));
      }
      this.revealedCount = 0;
      this.flagCount = 0;
      this.state = 'ready';
      this.elapsed = 0;
      this.hitCell = null;
      this.dirty = true;
      this.flagMode = false;
      this.updateModeButton();
      this.overLayer.setVisible(false);
      this.sparks.killAll();
      this.updateStats();
      this.updateHint();
    }

    placeMines(safeX, safeY) {
      let placed = 0;
      while (placed < MINES) {
        const x = Math.floor(Math.random() * COLS);
        const y = Math.floor(Math.random() * ROWS);
        if (this.mines[y][x]) continue;
        if (Math.abs(x - safeX) <= 1 && Math.abs(y - safeY) <= 1) continue;
        this.mines[y][x] = true;
        placed += 1;
      }
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          let count = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
              if (this.mines[ny][nx]) count += 1;
            }
          }
          this.counts[y][x] = count;
        }
      }
    }

    cellAt(px, py) {
      const x = Math.floor((px - BOARD_X) / CELL);
      const y = Math.floor((py - BOARD_Y) / CELL);
      if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return null;
      return { x: x, y: y };
    }

    handleLeft(x, y) {
      if (this.revealed[y][x]) {
        if (this.counts[y][x] > 0) this.chord(x, y);
        return;
      }
      if (this.flagged[y][x]) return;
      if (this.state === 'ready') {
        this.placeMines(x, y);
        this.state = 'playing';
        this.updateHint();
      }
      this.revealCell(x, y);
      this.checkWin();
    }

    revealCell(x, y) {
      if (this.revealed[y][x] || this.flagged[y][x]) return;
      if (this.mines[y][x]) {
        this.lose(x, y);
        return;
      }
      const stack = [{ x: x, y: y }];
      while (stack.length) {
        const c = stack.pop();
        if (c.x < 0 || c.x >= COLS || c.y < 0 || c.y >= ROWS) continue;
        if (this.revealed[c.y][c.x] || this.flagged[c.y][c.x] || this.mines[c.y][c.x]) continue;
        this.revealed[c.y][c.x] = true;
        this.revealedCount += 1;
        if (this.counts[c.y][c.x] === 0) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              stack.push({ x: c.x + dx, y: c.y + dy });
            }
          }
        }
      }
      this.dirty = true;
      this.updateStats();
      Sfx.reveal();
    }

    chord(x, y) {
      if (this.counts[y][x] <= 0) return;
      let flagged = 0;
      const targets = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;
          if (this.flagged[ny][nx]) flagged += 1;
          else if (!this.revealed[ny][nx]) targets.push({ x: nx, y: ny });
        }
      }
      if (flagged !== this.counts[y][x]) return;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (this.mines[t.y][t.x]) {
          this.lose(t.x, t.y);
          return;
        }
        this.revealCell(t.x, t.y);
        if (this.state === 'lost') return;
      }
      this.checkWin();
    }

    toggleFlag(x, y) {
      if (this.state !== 'ready' && this.state !== 'playing') return;
      if (this.revealed[y][x]) return;
      this.flagged[y][x] = !this.flagged[y][x];
      this.flagCount += this.flagged[y][x] ? 1 : -1;
      this.dirty = true;
      this.updateStats();
      Sfx.flag();
    }

    checkWin() {
      if (this.state !== 'playing') return;
      if (this.revealedCount !== COLS * ROWS - MINES) return;
      this.state = 'won';
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          if (this.mines[y][x] && !this.flagged[y][x]) {
            this.flagged[y][x] = true;
            this.flagCount += 1;
          }
        }
      }
      this.dirty = true;
      this.updateStats();
      this.updateHint();
      this.overLayer.titleText.setText('全部清除').setColor('#7dffa8');
      this.overLayer.subText.setText('用时 ' + Math.floor(this.elapsed) + ' 秒');
      this.overLayer.setVisible(true);
      Sfx.win();
    }

    lose(hitX, hitY) {
      if (this.state === 'lost' || this.state === 'won') return;
      this.state = 'lost';
      this.hitCell = { x: hitX, y: hitY };
      this.dirty = true;
      this.updateHint();
      this.overLayer.titleText.setText('BOOM').setColor('#ff8a7a');
      this.overLayer.subText.setText('踩到地雷了 · 用时 ' + Math.floor(this.elapsed) + ' 秒');
      this.overLayer.setVisible(true);
      Sfx.boom();
      this.cameras.main.shake(200, 0.008);
      this.cameras.main.flash(180, 255, 90, 80);
      this.sparks.explode(
        26,
        BOARD_X + hitX * CELL + CELL / 2,
        BOARD_Y + hitY * CELL + CELL / 2
      );
    }

    updateStats() {
      this.mineText.setText(String(MINES - this.flagCount));
      this.timeText.setText(Math.floor(this.elapsed) + 's');
    }

    updateHint() {
      if (this.state === 'ready') {
        this.hintText.setText('点击任意格子开始').setColor('#8fb4e6');
      } else if (this.state === 'playing') {
        this.hintText.setText('点击翻开 · 右键 / 插旗模式标记 · 点数字快速展开').setColor('#5f7496');
      } else {
        this.hintText.setText('点击画面或按 R 重新开始').setColor('#5f7496');
      }
    }

    /* ---------------- 操作 ---------------- */

    pressed(name) {
      const down = this.keys[name].isDown;
      const was = !!this.prevDown[name];
      this.prevDown[name] = down;
      return down && !was;
    }

    bindTouchControls() {
      const buttons = document.querySelectorAll('#touch-controls [data-action]');
      for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        const action = btn.getAttribute('data-action');
        const press = (e) => {
          e.preventDefault();
          Sfx.init();
          if (action === 'flag') {
            this.flagMode = !this.flagMode;
            this.updateModeButton();
          } else if (action === 'restart') {
            this.restart();
          }
        };
        btn.onpointerdown = press;
        btn.oncontextmenu = (e) => e.preventDefault();
      }
      this.flagButton = document.querySelector('#touch-controls [data-action="flag"]');
    }

    bindDifficulty() {
      const buttons = document.querySelectorAll('#difficulty [data-level]');
      for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        const lv = btn.getAttribute('data-level');
        btn.onpointerdown = (e) => {
          e.preventDefault();
          Sfx.init();
          this.setLevel(lv);
        };
        btn.oncontextmenu = (e) => e.preventDefault();
      }
      this.syncDifficultyButtons();
    }

    syncDifficultyButtons() {
      const buttons = document.querySelectorAll('#difficulty [data-level]');
      for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        const active = btn.getAttribute('data-level') === currentLevel;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }

    setLevel(lv) {
      if (!LEVELS[lv] || lv === currentLevel) return;
      currentLevel = lv;
      try {
        localStorage.setItem(LEVEL_KEY, lv);
      } catch (e) {
        /* 忽略写入失败 */
      }
      applyGeometry();
      if (this.scale.width !== GAME_W || this.scale.height !== GAME_H) {
        this.scale.resize(GAME_W, GAME_H);
      }
      this.scene.restart();
    }

    /* 画布尺寸随难度变化，外层容器同步调整比例，避免画面被裁或留白 */
    syncLayout() {
      const gameEl = document.getElementById('game');
      const shell = document.getElementById('shell');
      if (gameEl) {
        gameEl.style.maxWidth = GAME_W + 'px';
        gameEl.style.aspectRatio = GAME_W + ' / ' + GAME_H;
      }
      if (shell) {
        shell.style.maxWidth = Math.max(780, GAME_W + 60) + 'px';
      }
    }

    updateModeButton() {
      if (!this.flagButton) return;
      if (this.flagMode) {
        this.flagButton.classList.add('active');
        this.flagButton.textContent = '插旗 ✓';
      } else {
        this.flagButton.classList.remove('active');
        this.flagButton.textContent = '插旗';
      }
    }

    /* ---------------- 渲染 ---------------- */

    drawFlag(g, cx, cy) {
      const s = CELL / 60;
      g.fillStyle(0xd9e3f5, 1);
      g.fillRect(cx - 1 * s, cy - 13 * s, Math.max(2, 3 * s), 24 * s);
      g.fillStyle(0xff5a6e, 1);
      g.fillTriangle(cx + 2 * s, cy - 14 * s, cx + 2 * s, cy - 2 * s, cx + 14 * s, cy - 8 * s);
      g.fillStyle(0x7f93b5, 1);
      g.fillRoundedRect(cx - 8 * s, cy + 10 * s, 17 * s, 4 * s, 2 * s);
    }

    drawMine(g, cx, cy) {
      const s = CELL / 60;
      g.fillStyle(0x04070c, 1);
      g.fillCircle(cx, cy, 11 * s);
      g.lineStyle(Math.max(1, 2 * s), 0x0a1220, 1);
      for (let i = 0; i < 4; i++) {
        const angle = (Math.PI / 4) * (i * 2 + 1);
        g.lineBetween(
          cx + Math.cos(angle) * 7 * s,
          cy + Math.sin(angle) * 7 * s,
          cx + Math.cos(angle) * 16 * s,
          cy + Math.sin(angle) * 16 * s
        );
      }
      g.fillStyle(0x9fb3d1, 0.85);
      g.fillCircle(cx - 3 * s, cy - 3 * s, 2.2 * s);
    }

    render() {
      const g = this.boardGfx;
      g.clear();

      g.fillStyle(0x0a1322, 1);
      g.fillRoundedRect(BOARD_X - 10, BOARD_Y - 10, BOARD_W + 20, BOARD_H + 20, 14);
      g.lineStyle(2, 0x2a3d60, 1);
      g.strokeRoundedRect(BOARD_X - 10, BOARD_Y - 10, BOARD_W + 20, BOARD_H + 20, 14);

      const showMines = this.state === 'lost';
      const pad = Math.max(1, Math.round(CELL * 0.035));
      const rad = Math.max(2, Math.round(CELL * 0.13));

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const px = BOARD_X + x * CELL;
          const py = BOARD_Y + y * CELL;
          const isRevealed = this.revealed[y][x];
          const isMine = this.mines[y][x];

          if (isRevealed) {
            g.fillStyle(0x0a1320, 1);
            g.fillRoundedRect(px + pad, py + pad, CELL - pad * 2, CELL - pad * 2, rad);
            g.lineStyle(1, 0x172a44, 1);
            g.strokeRoundedRect(px + pad, py + pad, CELL - pad * 2, CELL - pad * 2, rad);
          } else {
            g.fillStyle(0x24395c, 1);
            g.fillRoundedRect(px + pad, py + pad, CELL - pad * 2, CELL - pad * 2, rad);
            g.fillStyle(0xffffff, 0.1);
            g.fillRoundedRect(
              px + pad * 2,
              py + pad * 2,
              CELL - pad * 4,
              (CELL - pad * 4) * 0.36,
              Math.max(2, rad * 0.7)
            );
            g.lineStyle(1, 0x3b5b8c, 0.9);
            g.strokeRoundedRect(
              px + pad + 0.5,
              py + pad + 0.5,
              CELL - pad * 2 - 1,
              CELL - pad * 2 - 1,
              rad
            );
          }

          const cx = px + CELL / 2;
          const cy = py + CELL / 2;

          if (!isRevealed && this.flagged[y][x]) {
            if (showMines && !isMine) {
              this.drawFlag(g, cx, cy);
              g.lineStyle(3, 0xff5a6e, 0.9);
              g.lineBetween(px + 12, py + 12, px + CELL - 12, py + CELL - 12);
              g.lineBetween(px + CELL - 12, py + 12, px + 12, py + CELL - 12);
            } else {
              this.drawFlag(g, cx, cy);
            }
          } else if (showMines && isMine) {
            const isHit = this.hitCell && this.hitCell.x === x && this.hitCell.y === y;
            if (!isRevealed && isHit) {
              g.fillStyle(0x5a1a26, 1);
              g.fillRoundedRect(px + pad, py + pad, CELL - pad * 2, CELL - pad * 2, rad);
            }
            this.drawMine(g, cx, cy);
          }
        }
      }

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const t = this.cellTexts[y][x];
          if (this.revealed[y][x]) {
            const n = this.counts[y][x];
            if (n > 0) {
              t.setText(String(n));
              t.setColor(NUMBER_COLORS[n]);
            } else {
              t.setText('');
            }
          } else {
            t.setText('');
          }
        }
      }
    }

    /* ---------------- 主循环 ---------------- */

    update(time, delta) {
      const pressed = {};
      Object.keys(this.keys).forEach((name) => {
        pressed[name] = this.pressed(name);
      });
      if (pressed.r) this.restart();
      if (pressed.m) Sfx.toggle();
      if (pressed.one) this.setLevel('easy');
      if (pressed.two) this.setLevel('medium');
      if (pressed.three) this.setLevel('hard');

      if (this.state === 'playing') {
        const before = Math.floor(this.elapsed);
        this.elapsed += Math.min(delta, 100) / 1000;
        if (Math.floor(this.elapsed) !== before) this.updateStats();
      }

      if (this.dirty) {
        this.render();
        this.dirty = false;
      }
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
    scene: [MineScene],
  });
})();
