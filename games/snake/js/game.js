/* 贪吃蛇 · Phaser 场景与界面 */
(function () {
  'use strict';

  const COLS = 20;
  const ROWS = 20;
  const CELL = 30;
  const BOARD_X = 60;
  const BOARD_Y = 100;
  const BOARD_W = COLS * CELL;
  const BOARD_H = ROWS * CELL;
  const GAME_W = 720;
  const GAME_H = 720;

  const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

  const SNAKE_HEAD = 0x7dffa8;
  const SNAKE_BODY = 0x2ecc71;
  const SNAKE_TAIL = 0x147a4c;
  const FOOD_COLOR = 0xff4d6d;

  const START_STEP = 150; // 初始每步毫秒数
  const MIN_STEP = 70;    // 最快速度

  function lighten(color, amount) {
    const r = (color >> 16) & 0xff;
    const g = (color >> 8) & 0xff;
    const b = color & 0xff;
    return (
      (Math.round(r + (255 - r) * amount) << 16) |
      (Math.round(g + (255 - g) * amount) << 8) |
      Math.round(b + (255 - b) * amount)
    );
  }

  function mixColor(a, b, t) {
    const ar = (a >> 16) & 0xff;
    const ag = (a >> 8) & 0xff;
    const ab = a & 0xff;
    const br = (b >> 16) & 0xff;
    const bg = (b >> 8) & 0xff;
    const bb = b & 0xff;
    return (
      (Math.round(ar + (br - ar) * t) << 16) |
      (Math.round(ag + (bg - ag) * t) << 8) |
      Math.round(ab + (bb - ab) * t)
    );
  }

  /* ---------------- 音效：WebAudio 合成，无外部资源 ---------------- */
  const Sfx = {
    ctx: null,
    on: true,

    load() {
      try {
        this.on = localStorage.getItem('mgame.snake.muted') !== '1';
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
        localStorage.setItem('mgame.snake.muted', this.on ? '0' : '1');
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
        gain.gain.exponentialRampToValueAtTime(volume || 0.03, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + duration + 0.03);
      } catch (e) {
        /* 音效失败不影响游戏 */
      }
    },

    start() { this.tone(440, 0.08, 'triangle', 0.03, 660); },
    eat() { this.tone(680, 0.07, 'square', 0.028, 920); },
    die() { this.tone(320, 0.42, 'sawtooth', 0.04, 70); },
  };

  Sfx.load();

  function drawBlock(g, px, py, size, color, alpha) {
    const a = alpha === undefined ? 1 : alpha;
    const radius = Math.max(3, size * 0.18);
    g.fillStyle(0x02060d, 0.45 * a);
    g.fillRoundedRect(px + 1, py + 3, size - 2, size - 3, radius);
    g.fillStyle(color, a);
    g.fillRoundedRect(px + 1, py + 1, size - 2, size - 2, radius);
    g.fillStyle(0xffffff, 0.18 * a);
    g.fillRoundedRect(px + 3, py + 3, size - 6, (size - 3) * 0.38, radius * 0.7);
    g.lineStyle(1, lighten(color, 0.5), 0.45 * a);
    g.strokeRoundedRect(px + 1.5, py + 1.5, size - 3, size - 3, radius);
  }

  class SnakeScene extends Phaser.Scene {
    constructor() {
      super('SnakeScene');
    }

    create() {
      this.cameras.main.setBackgroundColor('#070b13');
      this.drawBackground();
      this.drawStaticBoard();
      this.buildHud();

      this.makeSparkTexture();
      this.sparks = this.add
        .particles(0, 0, 'spark', {
          tint: 0xff8fa0,
          speed: { min: 40, max: 220 },
          angle: { min: 0, max: 360 },
          gravityY: 520,
          lifespan: { min: 260, max: 560 },
          scale: { start: 0.85, end: 0 },
          alpha: { start: 1, end: 0 },
          blendMode: 'ADD',
          emitting: false,
        })
        .setDepth(6);

      this.readyHint = this.buildReadyHint();
      this.overLayer = this.buildOverlay('GAME OVER', '#ff6b81', '点击画面或按 R 重新开始');
      this.pauseLayer = this.buildOverlay('PAUSED', '#8ecbff', '按 P 或「暂停」继续');

      this.keys = this.input.keyboard.addKeys({
        up: Phaser.Input.Keyboard.KeyCodes.UP,
        down: Phaser.Input.Keyboard.KeyCodes.DOWN,
        left: Phaser.Input.Keyboard.KeyCodes.LEFT,
        right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
        w: Phaser.Input.Keyboard.KeyCodes.W,
        a: Phaser.Input.Keyboard.KeyCodes.A,
        s: Phaser.Input.Keyboard.KeyCodes.S,
        d: Phaser.Input.Keyboard.KeyCodes.D,
        p: Phaser.Input.Keyboard.KeyCodes.P,
        r: Phaser.Input.Keyboard.KeyCodes.R,
        m: Phaser.Input.Keyboard.KeyCodes.M,
      });
      this.input.keyboard.addCapture('UP,DOWN,LEFT,RIGHT');
      this.prevDown = {};

      this.bindTouchControls();

      this.input.keyboard.on('keydown', function () {
        Sfx.init();
      });
      this.input.on('pointerdown', () => {
        Sfx.init();
        if (this.state === 'over') this.restart();
      });

      this.best = this.loadBest();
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
      g.fillStyle(0x1c3f2e, 0.12);
      g.fillCircle(360, 320, 220);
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

    buildHud() {
      const title = this.add
        .text(360, 34, 'SNAKE', {
          fontFamily: FONT,
          fontSize: '26px',
          fontStyle: 'bold',
          color: '#eaf3ff',
        })
        .setOrigin(0.5)
        .setDepth(3);
      title.setLetterSpacing(12);
      title.setShadow(0, 4, 'rgba(0,0,0,0.55)', 8);

      const scoreLabel = this.add
        .text(60, 28, '得分', { fontFamily: FONT, fontSize: '11px', color: '#6f86ab' })
        .setDepth(3);
      scoreLabel.setLetterSpacing(2);

      this.scoreText = this.add
        .text(60, 44, '0', {
          fontFamily: FONT,
          fontSize: '24px',
          fontStyle: 'bold',
          color: '#e9f2ff',
        })
        .setDepth(3);
      this.scoreText.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6);

      const bestLabel = this.add
        .text(660, 28, '最高', { fontFamily: FONT, fontSize: '11px', color: '#6f86ab' })
        .setOrigin(1, 0)
        .setDepth(3);
      bestLabel.setLetterSpacing(2);

      this.bestText = this.add
        .text(660, 44, '0', {
          fontFamily: FONT,
          fontSize: '24px',
          fontStyle: 'bold',
          color: '#9db9e6',
        })
        .setOrigin(1, 0)
        .setDepth(3);
      this.bestText.setShadow(0, 3, 'rgba(0,0,0,0.6)', 6);

      this.boardGfx = this.add.graphics().setDepth(2);
    }

    buildReadyHint() {
      const layer = this.add.container(360, 618).setDepth(5);
      const panel = this.add.graphics();
      panel.fillStyle(0x0a1424, 0.88);
      panel.fillRoundedRect(-145, -44, 290, 88, 14);
      panel.lineStyle(1, 0x2c4568, 1);
      panel.strokeRoundedRect(-145, -44, 290, 88, 14);

      const t1 = this.add
        .text(0, -15, '按方向键开始', {
          fontFamily: FONT,
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#dbe9ff',
        })
        .setOrigin(0.5);
      const t2 = this.add
        .text(0, 16, '↑ ↓ ← → 或 WASD', {
          fontFamily: FONT,
          fontSize: '12px',
          color: '#7d92b5',
        })
        .setOrigin(0.5);

      layer.add([panel, t1, t2]);
      return layer;
    }

    buildOverlay(titleText, color, tipText) {
      const layer = this.add.container(0, 0).setDepth(20).setVisible(false);
      const dim = this.add.rectangle(0, 0, GAME_W, GAME_H, 0x04070f, 0.72).setOrigin(0);
      const title = this.add
        .text(360, 308, titleText, {
          fontFamily: FONT,
          fontSize: '46px',
          fontStyle: 'bold',
          color: color,
        })
        .setOrigin(0.5);
      title.setShadow(0, 0, 'rgba(120,170,255,0.45)', 22);
      const sub = this.add
        .text(360, 366, '', { fontFamily: FONT, fontSize: '16px', color: '#b7c8e6' })
        .setOrigin(0.5);
      const tip = this.add
        .text(360, 410, tipText, { fontFamily: FONT, fontSize: '14px', color: '#7d92b5' })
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
      this.snake = [
        { x: 8, y: 10 },
        { x: 7, y: 10 },
        { x: 6, y: 10 },
      ];
      this.prevSnake = this.snake.map(function (s) {
        return { x: s.x, y: s.y };
      });
      this.dir = { x: 1, y: 0 };
      this.dirQueue = [];
      this.score = 0;
      this.stepAcc = 0;
      this.moveAlpha = 1;
      this.food = null;
      this.state = 'ready';
      this.spawnFood();
      this.overLayer.setVisible(false);
      this.pauseLayer.setVisible(false);
      this.readyHint.setVisible(true);
      this.updateHud();
    }

    updateHud() {
      this.scoreText.setText(String(this.score));
      this.bestText.setText(String(this.best));
    }

    stepInterval() {
      return Math.max(MIN_STEP, START_STEP - Math.floor(this.score / 10) * 4);
    }

    spawnFood() {
      const occupied = {};
      for (let i = 0; i < this.snake.length; i++) {
        occupied[this.snake[i].y * COLS + this.snake[i].x] = true;
      }
      const free = [];
      for (let i = 0; i < COLS * ROWS; i++) {
        if (!occupied[i]) free.push(i);
      }
      if (free.length === 0) {
        this.food = null;
        return;
      }
      const idx = free[Math.floor(Math.random() * free.length)];
      this.food = { x: idx % COLS, y: Math.floor(idx / COLS) };
    }

    setDirection(dx, dy) {
      if (this.state === 'over' || this.state === 'paused') return;

      if (this.state === 'ready') {
        if (dx === -this.dir.x && dy === -this.dir.y) return;
        this.state = 'playing';
        this.readyHint.setVisible(false);
        Sfx.start();
        if (dx !== this.dir.x || dy !== this.dir.y) {
          this.dirQueue.push({ x: dx, y: dy });
        }
        return;
      }

      const last = this.dirQueue.length
        ? this.dirQueue[this.dirQueue.length - 1]
        : this.dir;
      if (dx === -last.x && dy === -last.y) return;
      if (dx === last.x && dy === last.y) return;
      if (this.dirQueue.length < 2) this.dirQueue.push({ x: dx, y: dy });
    }

    step() {
      this.prevSnake = this.snake.map(function (s) {
        return { x: s.x, y: s.y };
      });
      if (this.dirQueue.length) this.dir = this.dirQueue.shift();

      const head = { x: this.snake[0].x + this.dir.x, y: this.snake[0].y + this.dir.y };

      if (head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS) {
        this.die();
        return;
      }

      const willGrow = this.food && head.x === this.food.x && head.y === this.food.y;
      const limit = willGrow ? this.snake.length : this.snake.length - 1;
      for (let i = 0; i < limit; i++) {
        if (this.snake[i].x === head.x && this.snake[i].y === head.y) {
          this.die();
          return;
        }
      }

      this.snake.unshift(head);
      if (willGrow) {
        this.score += 10;
        this.spawnFood();
        Sfx.eat();
        this.sparks.explode(
          10,
          BOARD_X + head.x * CELL + CELL / 2,
          BOARD_Y + head.y * CELL + CELL / 2
        );
        this.updateHud();
      } else {
        this.snake.pop();
      }
    }

    die() {
      this.state = 'over';
      this.readyHint.setVisible(false);
      if (this.score > this.best) {
        this.best = this.score;
        this.saveBest(this.best);
      }
      this.overLayer.subText.setText('得分 ' + this.score + '   ·   最高 ' + this.best);
      this.overLayer.setVisible(true);
      this.updateHud();
      Sfx.die();
      this.cameras.main.shake(180, 0.007);
      this.cameras.main.flash(160, 255, 80, 90);
      const head = this.snake[0];
      this.sparks.explode(
        24,
        BOARD_X + head.x * CELL + CELL / 2,
        BOARD_Y + head.y * CELL + CELL / 2
      );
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

    toggleMute() {
      Sfx.toggle();
    }

    loadBest() {
      try {
        return parseInt(localStorage.getItem('mgame.snake.best'), 10) || 0;
      } catch (e) {
        return 0;
      }
    }

    saveBest(value) {
      try {
        localStorage.setItem('mgame.snake.best', String(value));
      } catch (e) {
        /* 忽略写入失败 */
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
          btn.classList.add('active');
          this.touchPress(action);
        };
        const release = (e) => {
          if (e) e.preventDefault();
          btn.classList.remove('active');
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
      if (action === 'up') this.setDirection(0, -1);
      else if (action === 'down') this.setDirection(0, 1);
      else if (action === 'left') this.setDirection(-1, 0);
      else if (action === 'right') this.setDirection(1, 0);
      else if (action === 'pause') this.togglePause();
    }

    /* ---------------- 渲染 ---------------- */

    renderBoard(time) {
      const g = this.boardGfx;
      g.clear();

      if (this.food) {
        const fx = BOARD_X + this.food.x * CELL + CELL / 2;
        const fy = BOARD_Y + this.food.y * CELL + CELL / 2;
        const pulse = 1 + Math.sin(time * 0.006) * 0.08;
        g.fillStyle(FOOD_COLOR, 0.14);
        g.fillCircle(fx, fy, 15 * pulse);
        g.fillStyle(FOOD_COLOR, 0.24);
        g.fillCircle(fx, fy, 10.5 * pulse);
        g.fillStyle(FOOD_COLOR, 1);
        g.fillCircle(fx, fy, 8.2 * pulse);
        g.fillStyle(0xffffff, 0.55);
        g.fillCircle(fx - 2.5, fy - 3, 2.1);
        g.fillStyle(0x3ddc84, 1);
        g.fillEllipse(fx + 3, fy - 10, 7, 3.4);
      }

      const alpha = this.moveAlpha;
      for (let i = this.snake.length - 1; i >= 0; i--) {
        const cur = this.snake[i];
        const prev = this.prevSnake[i] || cur;
        const gx = prev.x + (cur.x - prev.x) * alpha;
        const gy = prev.y + (cur.y - prev.y) * alpha;
        const px = BOARD_X + gx * CELL;
        const py = BOARD_Y + gy * CELL;
        const t = this.snake.length > 1 ? i / (this.snake.length - 1) : 0;
        const color = i === 0 ? SNAKE_HEAD : mixColor(SNAKE_BODY, SNAKE_TAIL, t);
        drawBlock(g, px, py, CELL, color, 1);
      }

      // 蛇头上的眼睛，随方向变化
      const head = this.snake[0];
      if (head) {
        const prev = this.prevSnake[0] || head;
        const cx = BOARD_X + (prev.x + (head.x - prev.x) * alpha) * CELL + CELL / 2;
        const cy = BOARD_Y + (prev.y + (head.y - prev.y) * alpha) * CELL + CELL / 2;
        const d = this.dir;
        const eye1X = cx + d.x * 6 + (d.x ? 0 : -5);
        const eye1Y = cy + d.y * 6 + (d.x ? -5 : 0);
        const eye2X = cx + d.x * 6 + (d.x ? 0 : 5);
        const eye2Y = cy + d.y * 6 + (d.x ? 5 : 0);
        g.fillStyle(0x08301f, 0.9);
        g.fillCircle(eye1X, eye1Y, 2.2);
        g.fillCircle(eye2X, eye2Y, 2.2);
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

      if (this.state === 'ready' || this.state === 'playing') {
        if (pressed.up || pressed.w) this.setDirection(0, -1);
        if (pressed.down || pressed.s) this.setDirection(0, 1);
        if (pressed.left || pressed.a) this.setDirection(-1, 0);
        if (pressed.right || pressed.d) this.setDirection(1, 0);
      }

      if (this.state === 'playing') {
        const interval = this.stepInterval();
        this.stepAcc += delta;
        this.moveAlpha = Math.min(this.stepAcc / interval, 1);
        let guard = 0;
        while (this.stepAcc >= interval && this.state === 'playing' && guard < 4) {
          this.stepAcc -= interval;
          this.step();
          guard += 1;
        }
        if (this.state === 'playing') this.moveAlpha = Math.min(this.stepAcc / interval, 1);
      }

      this.renderBoard(time);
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
    scene: [SnakeScene],
  });
})();
