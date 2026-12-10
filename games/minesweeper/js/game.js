/* 扫雷 · Phaser 场景与界面 */
(function () {
  'use strict';

  const COLS = 9;
  const ROWS = 9;
  const MINES = 10;
  const CELL = 60;
  const BOARD_X = 90;
  const BOARD_Y = 148;
  const BOARD_W = COLS * CELL;
  const BOARD_H = ROWS * CELL;
  const GAME_W = 720;
  const GAME_H = 720;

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
      this.cameras.main.setBackgroundColor('#070b13');
      this.drawBackground();
      this.buildHud();

      this.boardGfx = this.add.graphics().setDepth(2);
      this.buildCellTexts();

      this.makeSparkTexture();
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
      });
      this.prevDown = {};

      this.bindTouchControls();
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
      g.fillCircle(360, 420, 330);
    }

    buildHud() {
      const title = this.add
        .text(360, 36, 'MINESWEEPER', {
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
        .text(360, 66, '9 × 9 · 10 颗地雷', {
          fontFamily: FONT,
          fontSize: '12px',
          color: '#6f86ab',
        })
        .setOrigin(0.5)
        .setDepth(3);

      const mineLabel = this.add
        .text(90, 100, '剩余雷数', { fontFamily: FONT, fontSize: '11px', color: '#6f86ab' })
        .setDepth(3);
      mineLabel.setLetterSpacing(2);
      this.mineText = this.add
        .text(90, 116, String(MINES), {
          fontFamily: FONT,
          fontSize: '22px',
          fontStyle: 'bold',
          color: '#e9f2ff',
        })
        .setDepth(3);
      this.mineText.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6);

      const timeLabel = this.add
        .text(630, 100, '用时', { fontFamily: FONT, fontSize: '11px', color: '#6f86ab' })
        .setOrigin(1, 0)
        .setDepth(3);
      timeLabel.setLetterSpacing(2);
      this.timeText = this.add
        .text(630, 116, '0s', {
          fontFamily: FONT,
          fontSize: '22px',
          fontStyle: 'bold',
          color: '#9db9e6',
        })
        .setOrigin(1, 0)
        .setDepth(3);
      this.timeText.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6);

      this.hintText = this.add
        .text(360, 706, '', {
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
              fontSize: '26px',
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
        .text(360, 306, '', {
          fontFamily: FONT,
          fontSize: '44px',
          fontStyle: 'bold',
          color: '#ff8a7a',
        })
        .setOrigin(0.5);
      title.setShadow(0, 0, 'rgba(120,170,255,0.4)', 20);
      const sub = this.add
        .text(360, 362, '', { fontFamily: FONT, fontSize: '16px', color: '#b7c8e6' })
        .setOrigin(0.5);
      const tip = this.add
        .text(360, 408, '点击画面或按 R 重新开始', {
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
        btn.addEventListener('pointerdown', press);
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
      }
      this.flagButton = document.querySelector('#touch-controls [data-action="flag"]');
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
      g.fillStyle(0xd9e3f5, 1);
      g.fillRect(cx - 1, cy - 13, 3, 24);
      g.fillStyle(0xff5a6e, 1);
      g.fillTriangle(cx + 2, cy - 14, cx + 2, cy - 2, cx + 14, cy - 8);
      g.fillStyle(0x7f93b5, 1);
      g.fillRoundedRect(cx - 8, cy + 10, 17, 4, 2);
    }

    drawMine(g, cx, cy) {
      g.fillStyle(0x04070c, 1);
      g.fillCircle(cx, cy, 11);
      g.lineStyle(2, 0x0a1220, 1);
      for (let i = 0; i < 4; i++) {
        const angle = (Math.PI / 4) * (i * 2 + 1);
        g.lineBetween(
          cx + Math.cos(angle) * 7,
          cy + Math.sin(angle) * 7,
          cx + Math.cos(angle) * 16,
          cy + Math.sin(angle) * 16
        );
      }
      g.fillStyle(0x9fb3d1, 0.85);
      g.fillCircle(cx - 3, cy - 3, 2.2);
    }

    render() {
      const g = this.boardGfx;
      g.clear();

      g.fillStyle(0x0a1322, 1);
      g.fillRoundedRect(BOARD_X - 10, BOARD_Y - 10, BOARD_W + 20, BOARD_H + 20, 14);
      g.lineStyle(2, 0x2a3d60, 1);
      g.strokeRoundedRect(BOARD_X - 10, BOARD_Y - 10, BOARD_W + 20, BOARD_H + 20, 14);

      const showMines = this.state === 'lost';

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const px = BOARD_X + x * CELL;
          const py = BOARD_Y + y * CELL;
          const isRevealed = this.revealed[y][x];
          const isMine = this.mines[y][x];

          if (isRevealed) {
            g.fillStyle(0x0a1320, 1);
            g.fillRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 6);
            g.lineStyle(1, 0x172a44, 1);
            g.strokeRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 6);
          } else {
            g.fillStyle(0x24395c, 1);
            g.fillRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 8);
            g.fillStyle(0xffffff, 0.1);
            g.fillRoundedRect(px + 5, py + 5, CELL - 10, (CELL - 10) * 0.36, 5);
            g.lineStyle(1, 0x3b5b8c, 0.9);
            g.strokeRoundedRect(px + 2.5, py + 2.5, CELL - 5, CELL - 5, 8);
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
              g.fillRoundedRect(px + 2, py + 2, CELL - 4, CELL - 4, 7);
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
