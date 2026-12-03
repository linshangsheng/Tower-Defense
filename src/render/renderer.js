// 战斗画面渲染：背景、城墙、英雄、怪物、弹道与特效（设计书 4.3、10.4）
(function (TD) {
  'use strict';

  const C = TD.config;
  const S = TD.sprites;
  // 减少动效是否生效（设计书 240）：玩家在设置里选过就按设置；没选过就跟随系统的"减少动态效果"偏好
  // 手机紧凑模式（界面层带 compact）：顶栏更高，画布上贴近顶部的东西要让开（设计书 243）
  TD.compactHud = function () {
    // 顶栏比普通模式高（手机紧凑模式、大字号）：按界面层量出的顶栏底边判断（设计书 252）
    return (TD.hudBottom || 0) > 66;
  };
  TD.reduceMotionOn = function () {
    const st = TD.game && TD.game.save && TD.game.save.settings;
    if (st && st.reduceMotion === true) return true;
    if (st && st.reduceMotion === false) return false;
    try {
      return !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  };
  const DOT_SRC = { vortex: 1, firewall: 1, burn: 1, poison: 1, arrowRain: 1 };
  const DRAW_SCALE = 1.25; // 怪物绘制放大倍数（不影响判定）
  // 战场提示文字的统一样式（苹果 HIG 字阶 17 / 20 / 24，半粗，1px 暗描边，上浮 + ease-out 淡出）。
  // 连击、晋升、集结、战意等飘字、横幅都从这里取字号，别在别处硬编码。
  const FLOAT = {
    size: { sm: 17, md: 20, lg: 24 },
    weight: 600,
    font: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Segoe UI", "Noto Sans CJK SC", system-ui, sans-serif',
    stroke: 'rgba(12,14,22,0.7)', // 1px 暗描边（线宽 2，画在字外侧的那 1px 可见）
    rise: 36, // 上浮的距离（减少动效时为 0，只淡入淡出）
    accent: '#ffb340', // 强调色，只给 Boss 波次的细线
  };
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const CHEAP_FX = { spark: 1, rock: 1, glow: 1, poof: 1, spirit: 1, scorch: 1, deathPop: 1 };
  const OUTLINE_C = '#3b2a1e';
  // 颜色混合，永远返回 #rrggbb（设计书 271）：S.lighten / S.darken 返回 rgb(...)，再交给 TD.art.rgba 或再 lighten 一次会被当成 0 → 变黑。
  // amt > 0 往白色混，amt < 0 往黑色混；输入可以是 #rgb / #rrggbb / rgb(...)
  const hexMix = (c, amt) => {
    let r = 0, g = 0, b = 0;
    if (c[0] === '#') {
      const h = c.length === 4 ? c.slice(1).split('').map((x) => x + x).join('') : c.slice(1, 7);
      const n = parseInt(h, 16);
      r = (n >> 16) & 255;
      g = (n >> 8) & 255;
      b = n & 255;
    } else {
      const m = c.match(/\d+(\.\d+)?/g) || [];
      r = +m[0] || 0;
      g = +m[1] || 0;
      b = +m[2] || 0;
    }
    const f = (v) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
    return '#' + [f(r), f(g), f(b)].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
  };

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.t = 0;
      this.fx = []; // 粒子、飘字等
      this.vfx = TD.Vfx ? new TD.Vfx() : null; // 技能特效（设计书 60.4）
      this.shake = 0;
      this.battle = null;
      this.flashes = []; // 车道预警等
      this.critAge = 9;
      this.theme = TD.data.chapters[0].theme;
      this.highlightLanes = false;
      this.hoverLane = -1;
      this.mood = 'idle';
      this.bgCache = null;
      this.k = 1; // 画布分辨率比例（自适应画质，设计书 111）
      this._ql = -1;
    }

    // 自适应画质：按当前档位设置画布分辨率和各层光影开关
    applyQuality() {
      const Q = TD.quality;
      // 高清屏（设计书 228）：最高画质档时，画布分辨率按"舞台缩放 × 设备像素比"提高，最多 2 倍；降档后回到原来的分辨率
      const hd = Q && Q.level === 0 && Q.hd !== false ? (TD.game && TD.game.hdScale) || 1 : 1;
      if (!Q || (this._ql === Q.level && this._hd === hd)) return;
      this._ql = Q.level;
      this._hd = hd;
      const p = Q.params();
      const w = Math.round(C.width * p.scale * hd);
      const h = Math.round(C.height * p.scale * hd);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.k = w / C.width;
      if (TD.art) Object.assign(TD.art.opts, { shafts: p.shafts, motes: p.motes, glow: p.glow, front: p.front });
    }

    setChapter(ch) {
      if (this.theme !== ch.theme) {
        this.theme = ch.theme;
        this.bgCache = null;
      }
    }

    attach(battle) {
      this.battle = battle;
      this.vfx = TD.Vfx ? new TD.Vfx() : null;
      this.setChapter(TD.data.chapterOf(battle.stage));
      this.sandUntil = 0;
      this.fogUntil = 0;
      this.blizzardUntil = 0;
      this.sealUntil = 0;
      this.collapse = null;
      this.wallStage = undefined;
      this.fx = [];
      this.flashes = [];
      this.shake = 0;
      this.mood = 'focus';
      this.bgCache = null;
      const on = (type, fn) => battle.on(type, fn.bind(this));
      on('hit', this.onHit);
      // 武器的特效颜色跟武器品质走：绿 / 蓝 / 紫 / 红 / 金（设计书 78.4）；开火时枪口一团光和几点火花
      on('shoot', () => {
        if (!this.scene || this.scene.none || this.fx.length > 200) return;
        const col = this.wcolor();
        const mx = C.heroX + 38;
        const my = battle.heroY - 26;
        this.fx.push({ kind: 'glow', x: mx, y: my, r: 26, color: col, life: 0.14, age: 0 });
        if (this.vfx) {
          this.vfx.spawn(3, () => {
            const a = -0.5 + Math.random();
            const v = 90 + Math.random() * 120;
            return { kind: 'spark', x: mx, y: my, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 60, life: 0.2, r: 1.8, color: col };
          });
        }
      });
      on('death', this.onDeath);
      on('wallHit', this.onWallHit);
      // 城墙血条归零：开始坍塌（设计书 61.6）
      on('end', (res) => {
        if (!res.win && battle.wall.hp <= 0) this.collapse = { t0: this.t };
        // 胜利：夜空 / 战场上空绽放一串彩色烟花（设计书 96）
        if (res.win) this.fireworks = { until: this.t + 4, next: 0 };
        if (res.win) this.bark('win', 0.8);
      });
      // 回归的小 Boss 登场：入场处炸开一圈红光，屏幕轻轻一震（它是排在波末尾从最右边走进来的）
      on('bossReturn', (e) => {
        const V = this.vfx;
        const x = Math.min(C.width - 60, e.m.x);
        const y = e.m.y + e.m.yOffset;
        if (V) {
          V.fx.push({ kind: 'flare', x, y, r: 120, color: '#ff6a5a', life: 0.45, age: 0 });
          V.fx.push({ kind: 'ring', x, y, r0: 10, r1: 110, color: '#ff8a6a', w: 4, life: 0.6, age: 0 });
          V.fx.push({ kind: 'ring', x, y, r0: 6, r1: 60, color: '#ffffff', w: 2, life: 0.4, age: 0 });
        }
        this.shake = Math.max(this.shake, 10);
      });
      // 回归的小 Boss 被击败：银币飞出来
      on('silver', (e) => {
        this.text(e.x, e.y - 30, '+' + e.amount + ' ●', '#dfe8f5', 30);
        this.burst(e.x, e.y, '#e6eefc', 24, 260);
      });
      on('wallHeal', (e) => {
        if (e.amount > 0) this.text(C.wallX - 70, C.fieldTop + 40, '+' + Math.round(e.amount), '#4fd36a', 26);
        this.burst(C.wallX - 60, (C.fieldTop + C.fieldBottom) / 2, '#7dff9a', 18, 220);
        // 修复：整面墙从下到上亮起一道绿光，绿色光点沿着墙升起（设计书 96）
        const V2 = this.vfx;
        if (V2 && e.amount > 0 && this.fx.length < 200) {
          const mid = (C.fieldTop + C.fieldBottom) / 2;
          V2.fx.push({ kind: 'flare', x: C.wallX - 30, y: mid, r: (C.fieldBottom - C.fieldTop) * 0.62, color: '#7dff9a', life: 0.5, age: 0 });
          V2.spawn(16, () => ({ kind: 'spark', x: C.wallX - 50 + Math.random() * 40, y: C.fieldBottom - Math.random() * 40, vx: (Math.random() - 0.5) * 20, vy: -90 - Math.random() * 160, g: -20, life: 0.7 + Math.random() * 0.5, r: 1.8 + Math.random() * 1.8, color: Math.random() < 0.3 ? '#ffffff' : '#9dffb0' }));
        }
      });
      on('spore', (e) => this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: e.radius, color: 'rgba(196,90,210,', life: 0.6, age: 0 }));
      // 技能和道具特效（设计书 60.4）
      const V = this.vfx;
      const laneBox = (lane) => {
        const h = (C.fieldBottom - C.fieldTop) / battle.lanes;
        return { y0: C.fieldTop + lane * h, h };
      };
      // mass：全场一起结冰（暴风雪、时停）时每条车道都调一次。五条车道的闪光、冰雾和冰刺叠在一起会把整个战场刷成一片白，
      // 怪都看不见了：这时不闪车道（全场的扫光 / 时钟圈已经交代了"冻住了"），冰雾、冰刺都只留三分之一左右
      const iceLane = (lane, n, mass) => {
        const { y0, h } = laneBox(lane);
        if (!mass) V.laneFlash(C.wallX, C.width, y0, h);
        V.shards(C.wallX + 40, Math.min(C.width - 20, C.wallX + battle.range + 80), y0 + h * 0.7, mass ? Math.round(n * 0.5) : n);
        V.iceSpikes(C.wallX + 60, Math.min(C.width - 40, C.wallX + battle.range + 40), y0 + h * 0.8, Math.round(n * (mass ? 0.3 : 0.6)), mass ? 4 : 14);
      };
      const wallHeal = (big) => V.heal(C.wallX - 30, C.fieldTop + 20, C.fieldBottom - 20, big);
      on('rainArrow', (e) => (V ? V.rainArrow(e.x, e.y) : this.fx.push({ kind: 'fallArrow', x: e.x, y: e.y, life: 0.18, age: 0 })));
      on('thunderChain', (e) => {
        // e.small = 武器自己的闪电（雷电法球、风暴法球……）：用武器品质的颜色；技能「雷霆一击」仍是紫白色
        this.fx.push({ kind: 'chain', x0: e.x0, y0: e.y0, x: e.x, y: e.y, life: 0.3, age: 0, color: e.small ? e.color : null });
        // 每一跳落点溅出几粒电火花
        this.burst(e.x, e.y, e.small && e.color ? e.color : '#e2c8ff', 4, 110);
        if (V) V.fx.push({ kind: 'flare', x: e.x, y: e.y, r: 50, color: e.small && e.color ? e.color : '#d8c0ff', life: 0.3, age: 0 });
      });
      on('laneFreeze', (e) => {
        this.shake = Math.max(this.shake, 3);
        if (V && e && e.lane !== undefined) iceLane(e.lane, 30);
      });
      // 雷鸣箭袋的小闪电（设计书 58.3）
      on('gearZap', (e) => (V ? V.zap(e.x, e.y) : this.fx.push({ kind: 'bolt', x: e.x, y: e.y, life: 0.22, age: 0, seed: Math.random(), small: true })));
      on('thunder', (e) => {
        if (V) {
          V.thunder(e.x, e.y, 1);
          // 连劈多道雷时只有第 1 道（和每隔几道）全屏闪一下，免得几道雷连着闪得晃眼
          if (!e.idx || e.idx % 4 === 0) this.fx.push({ kind: 'flash', color: '#b090ff', life: 0.25, age: 0 });
        } else this.fx.push({ kind: 'bolt', x: e.x, y: e.y, life: 0.35, age: 0, seed: Math.random() });
        this.shake = Math.max(this.shake, e.idx ? 5 : 9);
      });
      // 终极技能「万箭天降」（设计书 133）：那一箭射向天空、漫天箭雨、结束提示
      on('ultStart', (e) => {
        if (V) V.ultShot(e.x, e.y);
        this.fx.push({ kind: 'flash', color: '#e8f6ff', life: 0.35, age: 0 });
        this.shake = Math.max(this.shake, 8);
        this.banner('万箭天降！');
        if (TD.audio) TD.audio.play('ult_release');
      });
      on('ultVolley', (e) => {
        if (V) V.ultVolley(e.hits, C.wallX + 30, C.width - 10, C.fieldTop + 10, C.fieldBottom - 6, this.fx.length > 200 || (TD.quality && TD.quality.params().fx < 0.5));
      });
      on('ultEnd', () => this.banner('万箭天降结束了'));
      on('skill', (e) => {
        if (!V) {
          if (e.id === 'drum') this.burst(C.heroX, battle.heroY - 40, '#ffb347', 20, 200);
          return;
        }
        if (e.id === 'drum') V.shockwave(C.heroX + 10, battle.heroY - 10, '#ffcf6a', 3);
        else if (e.id === 'arrowRain') V.sigil(C.wallX + battle.range * 0.55, C.fieldTop + 4, Math.min(170, battle.range * 0.3), '#ffd27a', 2.4);
        else if (e.id === 'repair') wallHeal(true);
        else if (e.id === 'frost' && e.lane !== undefined) iceLane(e.lane, 22);
        else if (e.id === 'clones') V.bloom(C.heroX + 6, battle.heroY - 40, '#7fe0ff', 110);
        else if (e.id === 'mark') V.shockwave(C.heroX + 10, battle.heroY - 10, '#ff6a5a', 2);
        if (e.id === 'frost') this.shake = Math.max(this.shake, 2);
      });
      // ---- 新主动技能的特效（设计书 103） ----
      const laneX1 = () => Math.min(C.width - 20, C.wallX + battle.range + 140);
      on('pierceBeam', (e) => {
        if (!V) return;
        const ys = [battle.laneY(e.lane)].concat((e.sides || []).map((l) => battle.laneY(l)));
        V.lance(C.heroX + 30, C.width - 10, ys);
        const { y0, h } = laneBox(e.lane);
        V.laneFlash(C.wallX, C.width, y0, h, '#fff0b0');
        this.fx.push({ kind: 'flash', color: '#fff2c4', life: 0.2, age: 0 });
        this.shake = Math.max(this.shake, 8);
      });
      on('pierceHit', (e) => V && V.lanceHit(e.x, e.y));
      on('vortexOpen', (e) => {
        if (!V) return;
        V.vortexOpen(e.x, e.y, e.r, e.dur);
        this.shake = Math.max(this.shake, 4);
      });
      on('vortexBurst', (e) => {
        if (!V) return;
        V.vortexBurst(e.x, e.y, e.r, e.soft);
        if (!e.soft) {
          this.shake = Math.max(this.shake, 12);
          this.fx.push({ kind: 'flash', color: '#d8b8ff', life: 0.25, age: 0 });
        }
      });
      on('firewall', (e) => {
        if (!V) return;
        const { y0, h } = laneBox(e.lane);
        V.flameLane(C.wallX, laneX1(), y0, h, e.dur);
        this.shake = Math.max(this.shake, 4);
      });
      on('firewallPulse', (e) => {
        if (!V) return;
        const { y0, h } = laneBox(e.lane);
        V.flamePulse(C.wallX, laneX1(), y0, h);
      });
      on('mark', (e) => {
        if (!V) return;
        V.star(e.x, e.y - 20, '#ff6a5a', 50, 8, 0.45);
        V.fx.push({ kind: 'ring', x: e.x, y: e.y - 20, r0: 70, r1: 14, color: '#ff4a4a', w: 3, life: 0.35, age: 0 });
      });
      on('clonesOn', () => V && V.shockwave(C.heroX + 10, battle.heroY - 10, '#7fe0ff', 2));
      // ---- 外放型被动的特效 ----
      on('procLightning', (e) => V && V.thunder(e.x, e.y, 0.6));
      on('procFrost', (e) => V && V.frostNova(e.x, e.y, e.r));
      on('procFireball', (e) => V && V.comet(e.x0, e.y0, e.x, e.y, e.fly, '#ff8a2a', 15));
      on('procFireballHit', (e) => {
        if (!V) return;
        V.fireballBoom(e.x, e.y, e.r);
        this.shake = Math.max(this.shake, 3);
      });
      on('procSpirit', (e) => V && V.wisp(e.x0, e.y0, e.x, e.y, e.fly, '#7fe0ff', e.i));
      on('procSpiritHit', (e) => V && V.spiritHit(e.x, e.y));
      on('procWave', (e) => {
        if (!V) return;
        V.crescent(C.heroX + 20, laneX1() + 40, battle.laneY(e.lane), e.dur);
      });
      on('procWaveHit', (e) => V && V.crescentHit(e.x, e.y));
      on('procHeal', () => V && V.heal(C.wallX - 30, C.fieldTop + 20, C.fieldBottom - 20, false));
      on('item', (e) => {
        if (e.id === 'bomb') {
          const y = battle.laneY(e.lane);
          for (let i = 0; i < 6; i++) {
            const x = C.wallX + 120 + Math.random() * (battle.range - 120);
            const yy = y + (Math.random() - 0.5) * 40;
            if (V) setTimeout(() => V.boom(x, yy, 1), i * 50);
            else this.fx.push({ kind: 'boom', x, y: yy, life: 0.5, age: -i * 0.05 });
          }
          this.fx.push({ kind: 'flash', color: '#ffb060', life: 0.2, age: 0 });
          this.shake = Math.max(this.shake, 12);
        }
        if (!V) return;
        if (e.id === 'patch') wallHeal(false);
        else if (e.id === 'freeze') iceLane(e.lane, 34);
        else if (e.id === 'haste') V.shockwave(C.heroX + 10, battle.heroY - 10, '#8affd8', 2);
        else if (e.id === 'firebomb') {
          const { y0, h } = laneBox(e.lane);
          V.fireWall(C.wallX, C.width - 30, y0, h);
          this.shake = Math.max(this.shake, 5);
        } else if (e.id === 'bigBomb') {
          for (let l = Math.max(0, e.lane - 1); l <= Math.min(battle.lanes - 1, e.lane + 1); l++) {
            const y = battle.laneY(l);
            for (let i = 0; i < 5; i++) {
              const x = C.wallX + 140 + Math.random() * (battle.range - 140);
              setTimeout(() => V.boom(x, y + (Math.random() - 0.5) * 30, 1.35), i * 55 + (l - e.lane + 1) * 40);
            }
          }
          this.fx.push({ kind: 'flash', color: '#ffb060', life: 0.3, age: 0 });
          this.shake = Math.max(this.shake, 16);
        } else if (e.id === 'barrier') V.barrier(C.wallX - 20, C.fieldTop, C.fieldBottom);
        else if (e.id === 'warBanner') V.bannerRaise(C.heroX + 10, battle.heroY - 10);
        else if (e.id === 'quake') {
          V.quake(C.wallX + 40, C.width - 20, C.fieldTop, C.fieldBottom);
          this.shake = Math.max(this.shake, 22);
        } else if (e.id === 'blizzard') {
          V.frostSweep(C.width, C.height);
          for (let l = 0; l < battle.lanes; l++) iceLane(l, 14, true);
          this.fx.push({ kind: 'flash', color: '#dff4ff', life: 0.3, age: -0.5 });
        } else if (e.id === 'flood') {
          V.flood(C.wallX - 30, C.width, C.fieldTop - 10, C.fieldBottom + 10);
          this.shake = Math.max(this.shake, 12);
        } else if (e.id === 'holyLight') {
          V.holyBeam(C.wallX - 30, C.fieldTop, C.fieldBottom);
          wallHeal(true);
          this.fx.push({ kind: 'flash', color: '#fff2c4', life: 0.4, age: 0 });
        } else if (e.id === 'chrono') {
          V.chronoRings(C.heroX + 10, battle.heroY, C.width, C.height);
          for (let l = 0; l < battle.lanes; l++) iceLane(l, 10, true);
        } else itemFx(e);
      });
      // v1.05 新增道具的特效（设计书 107）：大多是现成特效换颜色 / 组合，少数用 vfx3 里新做的石刺 / 雾 / 渔网
      const heroPt = () => [C.heroX + 10, battle.heroY - 10];
      const itemFx = (e) => {
        const lane = e.lane;
        const lb = lane !== undefined ? laneBox(lane) : null;
        const x1 = Math.min(C.width - 20, C.wallX + battle.range + 140);
        const field = [C.wallX, C.width, C.fieldTop, C.fieldBottom];
        switch (e.id) {
          case 'spikeTrap':
            V.spikeRow(C.wallX + 90, x1, lb.y0 + lb.h * 0.7, 14, '#b8c4d6');
            V.laneFlash(C.wallX, C.width, lb.y0, lb.h, '#cdd8ea');
            this.shake = Math.max(this.shake, 5);
            break;
          case 'smokeBomb':
            V.fogCloud(field[0], field[1], field[2], field[3], 3.5, '#b8bec8', 26);
            V.smokeVeil(field[0], field[1], field[2], field[3], 6);
            break;
          case 'bandage':
            wallHeal(false);
            break;
          case 'whetstone':
            V.shockwave(...heroPt(), '#ffd27a', 2);
            V.star(C.heroX + 40, battle.heroY - 40, '#fff2c0', 40, 8, 0.4);
            break;
          case 'luckyCoin':
            V.bloom(C.heroX + 10, battle.heroY - 40, '#ffd23f', 90);
            V.spawn(20, () => ({ kind: 'mote', x: C.heroX + 10 + (Math.random() - 0.5) * 60, y: battle.heroY - 20, vx: (Math.random() - 0.5) * 60, vy: -80 - Math.random() * 90, g: 160, life: 1, r: 2.4, color: '#ffd23f' }));
            break;
          case 'ropeNet':
            V.netCast(C.wallX + 40, x1, lb.y0, lb.h);
            break;
          case 'oilFlask':
            V.laneFlash(C.wallX, C.width, lb.y0, lb.h, '#7a5a20');
            V.fogCloud(C.wallX + 60, x1, lb.y0, lb.y0 + lb.h, 2.5, '#6a4a20', 10);
            V.oilPuddle(C.wallX + 40, Math.min(C.width - 10, x1 + 60), lb.y0, lb.h, 6);
            break;
          case 'woodShield':
            V.barrier(C.wallX - 20, C.fieldTop, C.fieldBottom);
            break;
          case 'farsightPotion':
            V.shockwave(...heroPt(), '#7fe0ff', 3);
            break;
          case 'poisonFlask':
            V.fogCloud(C.wallX + 40, x1, lb.y0 - 10, lb.y0 + lb.h + 10, 3, '#6fdc4a', 16);
            V.laneFlash(C.wallX, C.width, lb.y0, lb.h, '#7fe05a');
            break;
          case 'mirrorShield':
            V.barrier(C.wallX - 20, C.fieldTop, C.fieldBottom);
            V.shockwave(C.wallX - 10, (C.fieldTop + C.fieldBottom) / 2, '#bfe6ff', 2);
            break;
          case 'vampDraught':
            V.shockwave(...heroPt(), '#ff5a7a', 2);
            wallHeal(false);
            break;
          case 'earthSpike':
            V.quake(C.wallX + 40, C.wallX + 520, C.fieldTop, C.fieldBottom);
            this.shake = Math.max(this.shake, 14);
            break;
          case 'glueTrap': {
            V.fogCloud(field[0], field[1], field[2], field[3], 3.5, '#d9a84a', 24);
            // 每只被粘住的怪脚下一滩琥珀色的胶，拉着几根丝（原来只有一层很淡的黄雾，看不出谁被粘住了）
            const gd = TD.data.items.glueTrap;
            const dur = (gd && gd.duration) || 4;
            for (const m of battle.monsters) if (!m.dead && !m.def.boss && !m.def.bossPart) m._glueUntil = battle.time + dur;
            break;
          }
          case 'rageDraught':
            V.shockwave(...heroPt(), '#ff5a3a', 3);
            V.bloom(C.heroX + 10, battle.heroY - 40, '#ff6a3a', 100);
            break;
          case 'thunderStorm':
          case 'stormCall':
            this.fx.push({ kind: 'flash', color: '#8aa0d8', life: 0.4, age: 0 });
            break;
          case 'steelArrows':
            V.shockwave(...heroPt(), '#cfd8e6', 2);
            break;
          case 'dragonBreath':
            for (let l = 0; l < battle.lanes; l++) {
              const b = laneBox(l);
              setTimeout(() => V.fireWall(C.wallX, C.width - 30, b.y0, b.h), l * 90);
            }
            this.fx.push({ kind: 'flash', color: '#ff9a4a', life: 0.4, age: 0 });
            this.shake = Math.max(this.shake, 16);
            break;
          case 'blackHole':
            this.fx.push({ kind: 'flash', color: '#4a2a8a', life: 0.4, age: 0 });
            this.shake = Math.max(this.shake, 8);
            break;
          case 'sanctuary':
            V.holyBeam(C.wallX - 30, C.fieldTop, C.fieldBottom);
            V.barrier(C.wallX - 20, C.fieldTop, C.fieldBottom);
            this.fx.push({ kind: 'flash', color: '#fff2c4', life: 0.4, age: 0 });
            break;
          case 'phoenixFeather':
            wallHeal(true);
            V.bloom(C.wallX - 10, (C.fieldTop + C.fieldBottom) / 2, '#ff8a2a', 180);
            V.spawn(26, () => ({ kind: 'ember', x: C.wallX + (Math.random() - 0.5) * 80, y: C.fieldTop + Math.random() * (C.fieldBottom - C.fieldTop), vx: (Math.random() - 0.5) * 40, vy: -60 - Math.random() * 100, g: -20, life: 1.4, r: 2.4, color: Math.random() < 0.5 ? '#ffd27a' : '#ff7a3a' }));
            this.fx.push({ kind: 'flash', color: '#ffb060', life: 0.35, age: 0 });
            break;
          case 'timeLoop':
            V.chronoRings(C.heroX + 10, battle.heroY, C.width, C.height);
            wallHeal(true);
            break;
          case 'godWrath':
            this.fx.push({ kind: 'flash', color: '#ffffff', life: 0.5, age: 0 });
            this.shake = Math.max(this.shake, 20);
            break;
          case 'goldenArrow':
            V.bloom(C.heroX + 30, battle.heroY - 40, '#ffd23f', 110);
            V.star(C.heroX + 30, battle.heroY - 40, '#fff2c0', 60, 8, 0.5);
            break;
          case 'plague':
            V.fogCloud(field[0], field[1], field[2], field[3], 4.5, '#6fdc4a', 28);
            break;
          default:
        }
      };
      on('popHit', (e) => {
        if (!V) return;
        V.boom(e.x, e.y, 0.55);
        V.star(e.x, e.y - 10, e.color || '#ffb060', 34, 6, 0.3);
      });
      on('spikeHit', (e) => V && V.spikeRow(e.x - 24, e.x + 24, e.y + 14, 3, '#a89478'));
      on('stormBolt', (e) => V && V.thunder(e.x, e.y, 0.6));
      on('scrollBolt', (e) => {
        if (!V) return;
        V.thunder(e.x, e.y, 0.75);
        this.fx.push({ kind: 'flash', color: '#b090ff', life: 0.2, age: 0 });
        this.shake = Math.max(this.shake, 8);
      });
      on('meteor', (e) => V && V.meteorFall(e.x, e.y, e.fall));
      on('meteorHit', (e) => {
        if (!V) return;
        V.meteorLand(e.x, e.y, e.radius);
        this.shake = Math.max(this.shake, 9);
      });
      on('barrierBreak', () => V && V.barrierBreak(C.wallX - 20, C.fieldTop, C.fieldBottom));
      // Boss 登场：屏幕上亮出名牌（巨龙的名牌更红更久）
      on('spawn', (m) => {
        if (m.elite) this.bark('elite', 0.4);
        if (!V || !m.def || (m.def.boss !== 'major' && m.def.boss !== 'mini')) return;
        if (m.summoned || m.fromBoss) return;
        // 名牌下面带一句这个 Boss 在战前对话里的第一句台词（有的话）
        const sc = TD.data.story && TD.data.story['pre' + battle.levelNo];
        const quote = sc && (sc.lines.find((l) => l[0] === m.type) || [])[1];
        this.bark('boss', 1.2);
        V.bossCard(m.def.name, m.def.boss === 'major', m.type === 'abyssDragon' ? '#ff4a2a' : m.def.boss === 'major' ? '#ff6a4a' : '#ffb04a', quote && TD.i18n ? TD.i18n.t(quote) : quote);
        this.shake = Math.max(this.shake, m.def.boss === 'major' ? 9 : 4);
      });
      on('bossWarn', (e) => this.flashes.push({ lane: e.lane, until: battle.time + e.duration, color: '255,60,60', m: e.m }));
      on('bossInterrupt', (e) => {
        this.text(e.m.x, e.m.y - 90, '打断！', '#ffd23f', 34, 1.2);
        this.burst(e.m.x, e.m.y - 30, '#ffd23f', 24, 300);
        this.shake = Math.max(this.shake, 8);
      });
      on('chargeHit', () => (this.shake = Math.max(this.shake, 18)));
      on('bossPhase', (e) => {
        this.banner(e.text);
        // Boss 换阶段：身上一圈冲击环 + 强光 + 震屏（设计书 96）
        if (V && e.m) {
          const y = e.m.y + e.m.yOffset - e.m.def.size * (e.m.def.hitH === undefined ? 0.6 : e.m.def.hitH);
          for (let i = 0; i < 3; i++) V.fx.push({ kind: 'ring', x: e.m.x, y, r0: 10, r1: e.m.def.size * (3 + i * 1.4), color: i % 2 ? '#ffffff' : '#ff6a4a', w: 3, life: 0.45 + i * 0.15, age: 0 });
          V.fx.push({ kind: 'flare', x: e.m.x, y, r: e.m.def.size * 4, color: '#ff8a5a', life: 0.4, age: 0 });
          this.burst(e.m.x, y, '#ff8a5a', 24, 260);
        }
        this.shake = Math.max(this.shake, 12);
      });
      // 焚天巨龙（设计书 114、118）：嘴尖的位置由 creatures/abyss.js 按技能姿势算出，再乘绘制放大倍数
      const dragonMouth = (m, kind) => {
        const p = TD.creatures.dragonMouthAt(kind);
        return { x: m.x + p.x * DRAW_SCALE * m.def.size, y: m.y + m.yOffset + p.y * DRAW_SCALE * m.def.size };
      };
      on('dragonCast', (e) => {
        const txt = { fire: '焚天巨龙在蓄力喷火！集中火力打断它！', shock: '焚天巨龙飞向了高空——它要俯冲撞墙了！', bolt: '焚天巨龙召来了雷云——雷击要来了！', ice: '焚天巨龙吸足了寒气——寒冰要来了！' }[e.kind];
        if (txt) this.banner(txt);
        if (V) {
          const p = dragonMouth(e.m);
          V.fx.push({ kind: 'ring', x: p.x, y: p.y, r0: 6, r1: 120, color: e.kind === 'bolt' ? '#bfe4ff' : e.kind === 'ice' ? '#9fe0ff' : '#ffb060', w: 3, life: Math.min(1.2, e.duration), age: 0 });
        }
        this.shake = Math.max(this.shake, 6);
      });
      on('dragonFire', (e) => {
        const m = e.m;
        const p = dragonMouth(m, 'fire');
        const lanes = battle.lanes;
        const lh = (C.fieldBottom - C.fieldTop) / lanes;
        const lanesHit = e.twin && lanes > 1 ? [e.lane, e.lane + 1 < lanes ? e.lane + 1 : e.lane - 1] : [e.lane];
        if (V) {
          for (const ln of lanesHit) {
            const ty = battle.laneY(ln);
            // 一条火龙从嘴里喷向城墙：几十道火舌 + 车道上烧起来的火 + 墙上的爆炸
            for (let i = 0; i < 12; i++) V.comet(p.x - Math.random() * 30, p.y + (Math.random() - 0.5) * 24, C.wallX + 10 + Math.random() * 60, ty + (Math.random() - 0.5) * lh * 0.8, 0.35 + Math.random() * 0.4, i % 3 ? '#ff8a2a' : '#ffd070', 18 + Math.random() * 22);
            V.flameLane(C.wallX, p.x - 40, ty - lh / 2, lh, 1.8);
            V.fireballBoom(C.wallX + 30, ty, 150);
          }
          V.fx.push({ kind: 'flare', x: p.x, y: p.y, r: 220, color: '#ffd070', life: 0.4, age: 0 });
        }
        this.shake = Math.max(this.shake, 24);
        this.fx.push({ kind: 'flash', color: '#ff9a4a', life: 0.45, age: 0 });
      });
      // 冲撞：巨龙扑过去，撞到城墙那一刻（约 0.65 秒后）冲击环炸开
      // 冲撞开始：龙从高处俯冲下来——先给一道破空的光和一声震动，撞上城墙那一刻（dragonShock）才炸开
      on('dragonRamStart', () => {
        this.fx.push({ kind: 'flash', color: '#ffe8c8', life: 0.18, age: 0 });
        this.shake = Math.max(this.shake, 5);
      });
      on('dragonShock', () => {
        const cy = (C.fieldTop + C.fieldBottom) / 2;
        if (V) {
          for (let i = 0; i < 5; i++) V.fx.push({ kind: 'ring', x: C.wallX + 60, y: cy, r0: 20, r1: 900, color: i % 2 ? '#ffffff' : '#ffd8a0', w: 6 - i, life: 0.7 + i * 0.12, age: -i * 0.07 });
          V.fx.push({ kind: 'flare', x: C.wallX + 40, y: cy, r: 340, color: '#ffe0b0', life: 0.5, age: 0 });
          // 碎石和尘土：从撞击点向右、向上炸开
          V.spawn(36, () => {
            const a = -Math.PI * 0.95 + Math.random() * Math.PI * 0.9;
            const v = 140 + Math.random() * 420;
            return { kind: 'ember', x: C.wallX + 30, y: cy + (Math.random() - 0.5) * 220, vx: Math.cos(a) * v * 0.7 + 60, vy: Math.sin(a) * v, g: 520, life: 0.7 + Math.random() * 0.7, r: 2 + Math.random() * 3, color: Math.random() < 0.5 ? '#ffb060' : '#d8c8a8' };
          });
          V.spawn(14, () => ({ kind: 'smoke', x: C.wallX + 30 + Math.random() * 80, y: cy + (Math.random() - 0.5) * 240, vx: 20 + Math.random() * 80, vy: -30 - Math.random() * 40, life: 1.0 + Math.random() * 0.8, r: 26 + Math.random() * 30, color: '#8a7a6a' }));
        }
        for (let i = 0; i < 18; i++) this.fx.push({ kind: 'rock', x: C.wallX + 10, y: cy + (Math.random() - 0.5) * 240, vx: 60 + Math.random() * 220, vy: -200 - Math.random() * 260, life: 1.0, age: 0, r: 3 + Math.random() * 5 });
        this.shake = Math.max(this.shake, 34);
        this.fx.push({ kind: 'flash', color: '#fff0d8', life: 0.35, age: 0 });
      });
      // 寒冰：冰晶从嘴里射向城墙，主角被冻住（冰块画在 drawHeroStun 里）
      on('dragonIce', (e) => {
        const p = dragonMouth(e.m, 'ice');
        const hy = battle.heroY;
        if (V) {
          for (let i = 0; i < 14; i++) V.comet(p.x - Math.random() * 30, p.y + (Math.random() - 0.5) * 26, C.wallX + Math.random() * 90, hy - 60 + (Math.random() - 0.5) * 160, 0.35 + Math.random() * 0.4, i % 3 ? '#bfe8ff' : '#ffffff', 14 + Math.random() * 18);
          for (let i = 0; i < 3; i++) V.fx.push({ kind: 'ring', x: C.heroX, y: hy - 60, r0: 10, r1: 160 + i * 50, color: i % 2 ? '#ffffff' : '#7fd0ff', w: 5 - i, life: 0.6 + i * 0.12, age: -i * 0.08 });
          V.fx.push({ kind: 'flare', x: C.heroX, y: hy - 60, r: 200, color: '#bfe8ff', life: 0.5, age: 0 });
        }
        this.burst(C.heroX, hy - 60, '#bfe8ff', 24, 260);
        this.shake = Math.max(this.shake, 14);
        this.fx.push({ kind: 'flash', color: '#cfeaff', life: 0.4, age: 0 });
      });
      // 第一条命倒下：火焰熄灭、碎石 / 火星四溅；重生：黑色的冲击环向外炸开
      on('dragonFall', (e) => {
        const y = e.m.y + e.m.yOffset;
        if (V) {
          for (let i = 0; i < 3; i++) V.fx.push({ kind: 'ring', x: e.m.x, y, r0: 20, r1: 700 + i * 150, color: i % 2 ? '#ffd8a0' : '#ff6a2a', w: 5, life: 0.8 + i * 0.2, age: -i * 0.12 });
          V.fx.push({ kind: 'flare', x: e.m.x, y, r: 420, color: '#ffb060', life: 0.6, age: 0 });
        }
        this.burst(e.m.x, y, '#ff8a2a', 40, 420);
        this.shake = Math.max(this.shake, 40);
        this.fx.push({ kind: 'flash', color: '#ffe0b0', life: 0.5, age: 0 });
      });
      on('dragonRebirth', (e) => {
        const y = e.m.y + e.m.yOffset;
        if (V) {
          for (let i = 0; i < 5; i++) V.fx.push({ kind: 'ring', x: e.m.x, y, r0: 20, r1: 1000, color: i % 2 ? '#ff2a4a' : '#6a1a8a', w: 7 - i, life: 0.9 + i * 0.12, age: -i * 0.1 });
          V.fx.push({ kind: 'flare', x: e.m.x, y, r: 600, color: '#ff3a5a', life: 0.7, age: 0 });
          V.thunder(e.m.x - 200, y - 150, 1.2);
          V.thunder(e.m.x + 200, y - 120, 1.2);
        }
        this.burst(e.m.x, y, '#ff3a5a', 50, 480);
        this.shake = Math.max(this.shake, 48);
        this.fx.push({ kind: 'flash', color: '#c01840', life: 0.6, age: 0 });
      });
      on('dragonBoltStart', () => this.fx.push({ kind: 'flash', color: '#bfe4ff', life: 0.3, age: 0 }));
      on('dragonBolt', (e) => {
        if (V) V.thunder(e.x, e.y, 0.9);
        this.burst(e.x, e.y, '#bfe4ff', 12, 220);
        this.shake = Math.max(this.shake, 12);
      });
      on('split', (e) => this.burst(e.m.x, e.m.y - 20, '#7fd0ff', 14, 200));
      on('waveStart', (e) => {
        if (e.chapter) this.setChapter(TD.data.chapters.find((c) => c.id === e.chapter));
        const last = !battle.level.endless && e.index === battle.totalWaves - 1;
        const wv = battle.level.waves && battle.level.waves[e.index];
        const bossWave = !!(wv && wv.groups.some(([type]) => TD.data.monsters[type] && TD.data.monsters[type].boss));
        this.banner(battle.level.endless ? `第 ${e.index + 1} 波` : last ? '最后一波！' : `第 ${e.index + 1} 波`, { boss: bossWave });
        // 深渊篇：第一波和打到一半时，飘过一句回声低语
        const wh = battle.level.abyss && !battle.mode && TD.data.whispers && TD.data.whispers[TD.data.chapterOf(battle.levelNo).id];
        if (wh && V && (e.index === 0 || e.index === Math.floor(battle.totalWaves / 2))) V.whisper(wh[e.index === 0 ? 0 : 1], 2.2);
        // 战场见闻（第 1–10 章）：开场和战到一半各一句，按关卡号轮换，同一章里每关听到的不一样
        const fn = !battle.level.abyss && !battle.mode && TD.data.fieldNotes && TD.data.fieldNotes[TD.data.chapterOf(battle.levelNo).id];
        if (fn && V && (e.index === 0 || e.index === Math.floor(battle.totalWaves / 2))) V.whisper(fn[(battle.levelNo + (e.index === 0 ? 0 : 2)) % fn.length], 2.2);
        // 无尽模式：打到几个整数波的时候飘过一句话
        const ew = battle.level.endless && TD.data.endlessWhispers && TD.data.endlessWhispers[e.index + 1];
        if (ew && V) V.whisper(ew, 1.6);
        // 九层妖塔：每一层开场一句
        const tw = battle.mode && battle.mode.kind === 'tower' && TD.data.towerWhispers && TD.data.towerWhispers[(battle.level.floor || 1) - 1];
        if (tw && V && e.index === 0) V.whisper(tw, 2.2);
        // 一道光带从右向左扫过战场（最后一波是红色的，并震一下）
        this.fx.push({ kind: 'waveSweep', last, life: 0.9, age: 0 });
        if (last) this.shake = Math.max(this.shake, 6);
      });
      on('earlyCall', (e) => {
        if (e.bonus > 0) this.text(C.width - 160, 90, `提前召唤 +${e.bonus} 铜`, '#ffb347', 24, 1.4);
      });
      on('comboShot', () => this.text(C.heroX + 30, battle.heroY - 100, '连珠!', '#ffd23f', 18, 0.6));
      // 第二章
      on('splash', (e) => {
        this.fx.push({ kind: 'splash', x: e.x, y: e.y, r: e.radius, magic: e.magic, color: e.color, life: 0.35, age: 0 });
        // 爆炸再加冲击环、强光和飞溅的火花（设计书 96）
        if (V && this.fx.length < 220) {
          const col = e.color || (e.magic ? '#c58cff' : '#ffb347');
          const r = e.radius || 60;
          V.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: r * 0.2, r1: r * 1.15, color: col, w: 3, life: 0.4, age: 0 });
          V.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: r * 0.1, r1: r * 0.7, color: '#ffffff', w: 1.5, life: 0.26, age: 0 });
          V.fx.push({ kind: 'flare', x: e.x, y: e.y, r: r * 1.1, color: col, life: 0.25, age: 0 });
          if (e.magic) V.bloom(e.x, e.y, col, r * 0.9);
          else if (V.fx.length < 120) V.boom(e.x, e.y + 6, Math.max(0.5, Math.min(1.6, r / 85)));
          this.fx.push({ kind: 'scorch', x: e.x, y: e.y + 8, r: r * 0.7, life: 2.2, age: 0 });
          V.spawn(Math.min(14, 4 + Math.round(r / 12)), () => {
            const a = Math.random() * Math.PI * 2;
            const v = 90 + Math.random() * (140 + r);
            return { kind: 'spark', x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 40, g: 240, life: 0.3 + Math.random() * 0.3, r: 1.5 + Math.random() * 1.8, color: Math.random() < 0.4 ? '#ffffff' : col };
          });
        }
      });
      // 满级专精（设计书 53）
      on('pierce', (e) => this.fx.push({ kind: 'chain', x0: e.x0, y0: e.y, x: e.x1 + 20, y: e.y, life: 0.15, age: 0, straight: true, color: e.color }));
      on('knock', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: e.r + 20, color: 'rgba(255,200,120,', life: 0.3, age: 0 });
        this.shake = Math.max(this.shake, 4);
      });
      on('burrow', (e) => this.burst(e.m.x, e.m.y + 4, '#d9b26a', e.boss ? 20 : 8, 140));
      on('surface', (e) => {
        this.burst(e.m.x, e.m.y, '#d9b26a', e.boss ? 30 : 10, e.boss ? 260 : 160);
        if (e.boss) this.shake = Math.max(this.shake, 10);
      });
      on('surfaceWarn', (e) => this.fx.push({ kind: 'dustWarn', x: e.x, y: e.y, life: e.duration, age: 0 }));
      on('sandstorm', (e) => {
        this.sandUntil = battle.time + e.duration;
        this.banner('沙暴来袭！攻速降低');
      });
      on('shieldHit', (e) => {
        if (Math.random() < 0.5) this.text(e.x + (Math.random() - 0.5) * 30, e.y - (e.m && e.m.eliteShield ? 50 : 120), Math.round(e.dmg), e.magic ? '#c58cff' : '#bbb08a', e.magic ? 22 : 15, 0.6);
      });
      on('eliteShieldBreak', (e) => {
        this.burst(e.m.x, e.m.y + e.m.yOffset - 30, '#ffd27a', 24, 260);
        this.text(e.m.x, e.m.y + e.m.yOffset - 70, '护盾破碎！', '#ffd27a', 20, 0.8);
      });
      on('eliteSummon', (e) => this.fx.push({ kind: 'ring', x: e.c.x, y: e.c.y + e.c.yOffset, r0: 6, r1: 50, color: '#c79bff', w: 3, life: 0.45, age: 0, flat: 0.6 }));
      on('shieldUp', (e) => this.burst(e.m.x, e.m.y - 60, '#ffe58a', 30, 260));
      on('shieldBreak', (e) => {
        this.burst(e.m.x, e.m.y - 60, '#ffe58a', 50, 380);
        this.text(e.m.x, e.m.y - 150, '护盾破碎！', '#ffd23f', 34, 1.3);
        this.shake = Math.max(this.shake, 12);
      });
      on('healPulse', (e) => {
        if (e.any) this.fx.push({ kind: 'ring', x: e.m.x, y: e.m.y - 10, r0: 10, r1: e.radius, color: 'rgba(110,230,130,', life: 0.6, age: 0 });
      });
      on('explode', (e) => {
        if (V) V.boom(e.m.x, e.m.y, 0.8);
        else this.fx.push({ kind: 'boom', x: e.m.x, y: e.m.y, life: 0.5, age: 0 });
        this.text(e.m.x + 20, e.m.y - 50, '轰！', '#ff8a3d', 30, 0.8);
      });
      on('claw', (e) => this.text(e.m.x + 10, e.m.y - 80, '钳击！', '#ff5050', 30, 0.9));
      on('miss', (e) => this.text(e.x, e.y - 30, '落空', '#d9c9a8', 15, 0.5));
      // 第四章
      on('slam', (e) => {
        this.text(e.m.x + 20, e.m.y - 50, '砰！', '#5aa8e0', 28, 0.8);
        this.shake = Math.max(this.shake, 6);
      });
      on('blizzard', (e) => {
        this.blizzardUntil = battle.time + e.duration;
        this.banner('暴风雪！攻速降低');
      });
      on('wallSeal', (e) => {
        this.sealUntil = battle.time + e.duration;
        this.banner('城墙被冰封了！暂时无法修复');
      });
      on('healBlocked', () => this.text(C.wallX - 60, C.fieldTop + 60, '冰封中，无法修复', '#9fe3ff', 20, 1));
      on('skillFrozen', (e) => {
        this.text(C.heroX + 40, battle.heroY - 110, '技能被冻住了！', '#9fe3ff', 22, 1.2);
        this.burst(e.m.x, e.m.y - 60, '#bfe9ff', 16, 200);
      });
      // 第五章
      on('stompWarn', (e) => this.text(e.m.x, e.m.y - 120, '要跺脚了！', '#ff8a3d', 24, 0.9));
      on('stomp', () => {
        this.shake = Math.max(this.shake, 14);
        this.text(C.heroX + 40, battle.heroY - 110, '被震晕了！', '#ffd23f', 24, 1);
      });
      on('golemBoom', (e) => {
        for (let i = 0; i < 6; i++) {
          const x = e.m.x + (Math.random() - 0.5) * 80;
          const y = e.m.y - 20 + (Math.random() - 0.5) * 40;
          if (V) setTimeout(() => V.boom(x, y, 1.1), i * 60);
          else this.fx.push({ kind: 'boom', x, y, life: 0.6, age: -i * 0.06 });
        }
        this.shake = Math.max(this.shake, 18);
        this.banner(e.near ? '岩岩在城墙边爆炸了！' : '岩岩爆炸了！车道变成熔岩');
      });
      on('fireZone', (e) => this.burst(e.x, e.y - 10, '#ff8a3d', 10, 140));
      on('reveal', (e) => this.fx.push({ kind: 'poof', x: e.m.x, y: e.m.y - 20, r: 20, life: 0.3, age: 0 }));
      on('inkSplit', (e) => {
        this.burst(e.m.x, e.m.y - 40, '#7a5aa8', 40, 300);
        this.shake = Math.max(this.shake, 10);
      });
      on('inkReform', (e) => {
        this.burst(e.m.x, e.m.y - 40, '#c58cff', 40, 300);
        this.text(e.m.x, e.m.y - 140, '本体现身！伤害 +50%', '#ffd23f', 28, 1.5);
      });
      on('inkSlam', () => (this.shake = Math.max(this.shake, 20)));
      // 助战伙伴（设计书 51）
      on('buddyShot', (e) => {
        const p = this.buddyPos(battle);
        this.fx.push({ kind: 'chain', x0: p.x, y0: p.y - 30, x: e.x, y: e.y, life: 0.35, age: 0 });
        this.text(p.x, p.y - 60, e.name + '！', '#ff8ab4', 18, 0.8);
        this.burst(e.x, e.y, e.buddy === 'inkBoss' ? '#2a2438' : '#fff36b', 14, 220);
      });
      // 技能协同（设计书 45）
      on('combo', (e) => {
        this.text(e.x, e.y, e.name, '#7ad0ff', 26, 1.1);
        this.burst(e.x, e.y + 20, '#bfe8ff', 18, 260);
      });
      // Lyra的铃声（设计书 42.2）
      on('bell', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: e.radius, color: 'rgba(255,210,63,', life: 0.45, age: 0 });
        this.text(e.x, e.y - 40, '叮！', '#ffd23f', 20, 0.6);
      });
      // 连击（设计书 38.2）
      on('streak', (e) => {
        this.floatText(C.heroX + 60, battle.heroY - 130, e.text, e.count >= 30 ? '#ff5a4f' : '#ffd23f', e.count >= 30 ? 'lg' : 'md', 1.1);
        this.burst(C.heroX + 40, battle.heroY - 100, '#ffd23f', 10 + Math.min(20, e.count / 2), 240);
      });
      // 怪物的独特技能（设计书 165）：每种技能一个小特效，文字限量，别在大波怪里刷屏
      on('trait', (e) => {
        const V = this.vfx;
        const calm = this.fx.length < 200;
        const say = (str, color, size) => { if (calm) this.text(e.x, e.y - 34, str, color, size || 17, 0.8); };
        switch (e.id) {
          case 'sprint': this.burst(e.x + 14, e.y + 8, '#e8d9b0', 5, 120); break;
          case 'petrify': this.burst(e.x, e.y, '#b8b8c0', 8, 130); say('石化', '#c8c8d0'); break;
          case 'frostBreath':
            this.fx.push({ kind: 'spit', x0: e.x - 10, y0: e.y - 8, x1: C.heroX + 10, y1: battle.heroY - 50, life: 0.4, age: 0, ice: true });
            this.text(C.heroX + 50, battle.heroY - 110, '冰息！', '#9fdcff', 22, 1.0);
            break;
          case 'echo_curse': case 'echo_gale': case 'echo_frostbite':
            this.fx.push({ kind: 'spit', x0: e.x - 10, y0: e.y - 20, x1: C.heroX + 10, y1: battle.heroY - 50, life: 0.5, age: 0, ice: e.id !== 'echo_curse' });
            say(e.id === 'echo_curse' ? '诅咒！' : e.id === 'echo_gale' ? '逆风！' : '冰封！', e.id === 'echo_curse' ? '#c9a0ff' : '#9fdcff', 24);
            break;
          case 'echo_sandrush':
            this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: 420, color: '#f0d890', w: 5, life: 0.8, age: 0, flat: 0.5 });
            say('沙暴加速！', '#f0d890', 24);
            break;
          case 'echo_quake':
            this.shake = Math.max(this.shake, 6);
            this.burst(C.wallX, battle.heroY, '#b8a890', 12, 160);
            say('墙裂了！', '#e0c8a0', 24);
            break;
          case 'echo_inkblot':
            this.fx.push({ kind: 'spit', x0: e.x - 10, y0: e.y - 20, x1: C.wallX + 20, y1: battle.heroY, life: 0.5, age: 0 });
            say('墨汁！', '#8a6fd0', 24);
            break;
          case 'roar':
            this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: e.radius || 240, color: '#ffe0b0', w: 4, life: 0.6, age: 0, flat: 0.5 });
            say('咆哮！', '#ffe0b0', 22);
            this.shake = Math.max(this.shake, 3);
            break;
          case 'bounce': this.burst(e.x, e.y, '#9fe8ff', 5, 140); break;
          case 'rewrap': say('缠紧！', '#efe4c8'); this.burst(e.x, e.y, '#efe4c8', 6, 100); break;
          case 'pilfer': say('偷！', '#ffd23f'); if (calm) this.text(e.x, e.y - 14, '-' + e.amount, '#ffd23f', 14, 0.8); break;
          case 'sting': this.burst(e.x, e.y, '#8aff6a', 5, 110); say('毒刺', '#8aff6a'); break;
          case 'scavenge': this.burst(e.x, e.y, '#ff8a6a', 4, 100); break;
          case 'volley': say('齐射！', '#ffd870', 18); break;
          case 'crack': this.burst(C.wallX + 8, e.y, '#b8a890', 8, 150); say('裂缝！', '#d8c8a8'); break;
          case 'chillShot': this.text(C.heroX + 50, battle.heroY - 110, '寒气！', '#9fdcff', 18, 0.8); break;
          case 'stormStun': this.fx.push({ kind: 'chain', x0: e.x, y0: e.y - 10, x: C.heroX, y: battle.heroY - 60, life: 0.3, age: 0 }); this.text(C.heroX + 50, battle.heroY - 110, '雷击！', '#c58cff', 22, 0.9); break;
          case 'blaze': this.burst(C.wallX + 8, e.y, '#ff8a3d', 6, 130); break;
          case 'ram': this.shake = Math.max(this.shake, 4); this.text(C.heroX + 50, battle.heroY - 110, '震动！', '#e8d8b0', 20, 0.8); break;
          case 'cleanse': this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 8, r1: e.radius || 170, color: '#fff2b0', w: 3, life: 0.5, age: 0, flat: 0.5 }); say('驱散', '#fff2b0'); break;
          case 'seedBurst':
            this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 6, r1: e.radius || 130, color: '#ffc060', w: 3, life: 0.45, age: 0, flat: 0.5 });
            say('籽爆！', '#ffc060');
            break;
          default:
        }
        void V;
      });
      // 冲阵：大块头把前排的兵撞飞——冲击环 + 尘土 + 轻微震屏，被撞的兵头上转几颗星星（drawMercs）
      on('trample', (e) => {
        const hx = e.x - e.m.def.size * 0.5;
        this.fx.push({ kind: 'ring', x: hx, y: e.y, r0: 10, r1: 86, color: '#ffe0b0', w: 5, life: 0.35, age: 0, flat: 0.5 });
        this.fx.push({ kind: 'ring', x: hx, y: e.y, r0: 4, r1: 54, color: '#ffffff', w: 3, life: 0.22, age: 0, flat: 0.5 });
        this.burst(hx, e.y + 6, '#cdb892', 9, 170);
        this.shake = Math.max(this.shake, 3);
        if (this.fx.length < 200) this.text(hx, e.y - 46, '冲阵！', '#ffe0b0', 20, 0.7);
        if (this.vfx) for (const h of e.hits) this.vfx.spawn(4, () => ({ kind: 'spark', x: h.u.x + h.dist, y: h.u.y - 12, vx: -60 - Math.random() * 120, vy: -40 - Math.random() * 60, g: 260, life: 0.3, r: 2, color: '#fff2c8' }));
      });
      on('weakSpot', (e) => {
        if (!this._weakTold) {
          this._weakTold = true;
          const p = battle.weakPos(e.m);
          this.text(p.x, p.y - 44, '点弱点！', '#ffd07a', 22, 1.4);
        }
      });
      on('weakHit', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: 110, color: '#ffb340', w: 6, life: 0.45, age: 0, flat: 0.7 });
        this.fx.push({ kind: 'glow', x: e.x, y: e.y, r: 70, color: '#ffd07a', life: 0.35, age: 0, a: 0.75, soft: true });
        this.text(e.x, e.y - 40, '破绽！', '#ffd07a', 26, 1.0);
        this.shake = Math.max(this.shake, 6);
        if (this.vfx) this.vfx.spawn(14, () => ({ kind: 'spark', x: e.x, y: e.y, vx: (Math.random() - 0.5) * 320, vy: -60 - Math.random() * 200, g: 260, life: 0.6, r: 2.4, color: '#ffd07a' }));
      });
      // 契约（设计书 208）
      on('pact', (e) => {
        const cu = TD.data.pactCurses[e.curse];
        this.bark('pact', 0.8);
        this.text(C.width / 2, C.fieldTop + 110, cu.name, '#d08cff', 30, 2.0);
        this.text(C.width / 2, C.fieldTop + 146, cu.desc, '#f0d8ff', 18, 2.0);
        this.shake = Math.max(this.shake, 8);
        this.fx.push({ kind: 'ring', x: C.width / 2, y: (C.fieldTop + C.fieldBottom) / 2, r0: 30, r1: 520, color: '#9b4dff', w: 8, life: 0.9, age: 0, flat: 0.45 });
      });
      // 补给羁绊（设计书 206）
      on('supplySet', (e) => {
        this.text(C.width / 2, C.fieldTop + 150, `羁绊「${e.set.name}」`, '#ffd23f', 30, 2.0);
        this.bark('synergy', 0.8);
        this.text(C.width / 2, C.fieldTop + 186, e.set.desc, '#fff1c9', 18, 2.0);
        this.fx.push({ kind: 'ring', x: C.heroX + 40, y: battle.heroY, r0: 20, r1: 260, color: '#ffd23f', w: 6, life: 0.8, age: 0, flat: 0.5 });
      });
      // 完美防守（设计书 199）
      on('perfectWave', (e) => {
        if (e.streak === 3) this.bark('perfect3', 0.6);
        const y = C.fieldTop + 70;
        const label = e.streak > 1 ? `完美防守 ×${e.streak}` : '完美防守';
        this.text(C.width / 2, y, label, e.streak >= 3 ? '#ffd23f' : '#9fe7ff', e.streak >= 3 ? 30 : 26, 1.6);
        if (e.bonus > 0) this.text(C.width / 2, y + 34, `+${e.bonus} 铜`, '#ffb347', 20, 1.4);
        this.fx.push({ kind: 'ring', x: C.heroX + 60, y: battle.heroY, r0: 20, r1: 220, color: e.streak >= 3 ? '#ffd23f' : '#9fe7ff', w: 5, life: 0.6, age: 0, flat: 0.5 });
      });
      on('perfectStack', (e) => this.text(C.heroX + 40, battle.heroY - 110, `攻击 +${e.stacks * 4}%`, '#ffd23f', 20, 1.2));
      on('perfectBreak', (e) => {
        if (e.streak >= 2) this.text(C.width / 2, C.fieldTop + 70, `完美连击中断（${e.streak}）`, '#cfcfcf', 18, 1.2);
      });
      // Boss 蓄力（设计书 219）
      on('bossRage', (e) => {
        const m = e.m;
        this.text(m.x, m.y + m.yOffset - m.def.size - 30, '蓄力！点弱点打断', '#ff6b5e', 24, 1.6);
        this.shake = Math.max(this.shake, 4);
        this.bark('rage', 0.2);
      });
      on('rageBroken', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 16, r1: 170, color: '#ffffff', w: 8, life: 0.5, age: 0, flat: 0.7 });
        this.fx.push({ kind: 'glow', x: e.x, y: e.y, r: 110, color: '#ffd07a', life: 0.4, age: 0, a: 0.7, soft: true });
        this.text(e.x, e.y - 50, '打断！', '#ffffff', 34, 1.2);
        this.bark('rageBroken', 0.4);
        this.shake = Math.max(this.shake, 10);
        if (this.vfx) this.vfx.spawn(22, () => ({ kind: 'spark', x: e.x, y: e.y, vx: (Math.random() - 0.5) * 420, vy: -80 - Math.random() * 260, g: 260, life: 0.7, r: 2.6, color: '#ffd07a' }));
      });
      on('rageLand', (e) => {
        const m = e.m;
        this.text(m.x, m.y + m.yOffset - m.def.size - 30, '狂暴！', '#ff3b30', 28, 1.4);
      });
      on('treasureEscape', (e) => this.text(e.x + 20, e.y - 30, '跑掉了……', '#cfcfcf', 20, 1.0));
      on('treasure', () => {
        this.text(C.width - 220, C.fieldTop + 40, '宝箱哥布林！', '#ffd23f', 26, 1.6);
        this.bark('treasure', 0.3);
      });
      // 雇佣兵（设计书 184）
      on('mercDeploy', (e) => {
        this.fx.push({ kind: 'ring', x: e.u.x, y: e.u.y, r0: 8, r1: 64, color: e.u.def.color, w: 4, life: 0.5, age: 0, flat: 0.5 });
        this.fx.push({ kind: 'glow', x: e.u.x, y: e.u.y - 14, r: 40, color: e.u.def.color, life: 0.4, age: 0 });
        this.text(e.u.x + 10, e.u.y - 54, e.u.def.name, e.u.def.color, 18, 0.9);
        this.mercSay('deploy', e.u, 80);
      });
      on('mercSwing', (e) => {
        this.fx.push({ kind: 'ring', x: e.x - 6, y: e.y, r0: 6, r1: 34, color: '#ffffff', w: 3, life: 0.2, age: 0, flat: 0.6 });
        if (this.vfx) this.vfx.spawn(3, () => ({ kind: 'spark', x: e.x - 6, y: e.y, vx: (Math.random() - 0.2) * 160, vy: -30 - Math.random() * 80, g: 240, life: 0.3, r: 2, color: '#ffe9a8' }));
      });
      on('trapTrigger', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y + 6, r0: 8, r1: e.r + 10, color: '#ffc857', w: 4, life: 0.3, age: 0, flat: 0.5 });
        if (this.vfx) this.vfx.spawn(6, () => ({ kind: 'spark', x: e.x, y: e.y + 4, vx: (Math.random() - 0.5) * 200, vy: -60 - Math.random() * 120, g: 360, life: 0.35, r: 2, color: '#dfe6f2' }));
      });
      on('mercShot', (e) => {
        const u = e.u;
        this.fx.push({ kind: 'spit', x0: u.x + 12, y0: u.y - 16, x1: e.x, y1: e.y, life: 0.22, age: 0, ice: !!e.magic && false });
        if (e.magic) this.fx.push({ kind: 'glow', x: u.x + 14, y: u.y - 20, r: 22, color: '#c49bff', life: 0.25, age: 0 });
      });
      on('mercBlast', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 10, r1: e.r, color: '#c49bff', w: 4, life: 0.35, age: 0, flat: 0.6 });
        this.fx.push({ kind: 'glow', x: e.x, y: e.y, r: e.r * 0.8, color: '#c49bff', life: 0.3, age: 0 });
      });
      on('mercCharge', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 12, r1: 90, color: '#ffb36b', w: 6, life: 0.4, age: 0, flat: 0.5 });
        this.text(e.x, e.y - 40, '冲锋！', '#ffb36b', 24, 0.9);
        this.shake = Math.max(this.shake, 4);
      });
      on('mercHeal', (e) => {
        const t = e.to || { x: C.wallX - 10, y: battle.heroY };
        this.fx.push({ kind: 'ring', x: t.x, y: t.y - 10, r0: 6, r1: 44, color: '#8cf0a0', w: 3, life: 0.45, age: 0, flat: 0.5 });
        this.text(t.x, t.y - 36, '+', '#8cf0a0', 20, 0.7);
      });
      // 英雄与兵的联动提示（设计书 195）：飘字短而克制
      on('mercLink', (e) => {
        const alive = (battle.mercs || []).filter((u) => !u.dead);
        if (e.kind === 'cover') this.text(e.x, e.y - 60, '掩护射击', '#ffd07a', 18, 0.7);
        else if (e.kind === 'ult') {
          for (const u of alive) this.fx.push({ kind: 'ring', x: u.x, y: u.y - 10, r0: 8, r1: 46, color: '#fff2b0', w: 3, life: 0.6, age: 0, flat: 0.5 });
          this.text(C.heroX + 70, battle.heroY - 90, '箭雨护阵：兵无敌', '#fff2b0', 20, 1.2);
        } else if (e.kind === 'drum') {
          for (const u of alive) this.fx.push({ kind: 'ring', x: u.x, y: u.y - 10, r0: 6, r1: 40, color: '#ffb347', w: 3, life: 0.5, age: 0, flat: 0.5 });
          this.text(C.heroX + 70, battle.heroY - 80, '战鼓：兵团同振', '#ffb347', 18, 1);
        } else if (e.kind === 'repair') {
          for (const u of alive) this.fx.push({ kind: 'ring', x: u.x, y: u.y - 10, r0: 6, r1: 40, color: '#8cf0a0', w: 3, life: 0.5, age: 0, flat: 0.5 });
          this.text(C.heroX + 70, battle.heroY - 80, '修缮：兵同回血', '#8cf0a0', 18, 1);
        }
      });
      on('mercRally', (e) => {
        this.fx.push({ kind: 'ring', x: 330, y: e.y, r0: 20, r1: 260, color: '#ffc54d', w: 5, life: 0.6, age: 0, flat: 0.35 });
        this.floatText(330, e.y - 40, '集结！', '#ffc54d', 'lg', 1.0);
      });
      on('mercRank', (e) => {
        this.fx.push({ kind: 'ring', x: e.u.x, y: e.u.y - 10, r0: 8, r1: 70, color: '#ffc54d', w: 4, life: 0.55, age: 0, flat: 0.5 });
        this.fx.push({ kind: 'glow', x: e.u.x, y: e.u.y - 16, r: 44, color: '#ffc54d', life: 0.45, age: 0 });
        this.floatText(e.u.x, e.u.y - 66, '晋升！', '#ffc54d', 'md', 0.9);
        this.mercSay('rank', e.u, 92);
      });
      on('mercDie', (e) => {
        this.burst(e.u.x, e.u.y - 10, e.u.def.color, 10, 150);
        this.text(e.u.x, e.u.y - 40, '阵亡……', '#d0d0d0', 18, 0.9);
        this.mercSay('die', e.u, 66);
      });
      // 战地修补（设计书 176）
      on('repair', (e) => {
        this.fx.push({ kind: 'ring', x: C.wallX - 20, y: battle.heroY, r0: 10, r1: 120, color: '#7fe08a', w: 5, life: 0.6, age: 0, flat: 0.5 });
        this.text(C.wallX + 30, battle.heroY - 40, '修补！', '#7fe08a', 24, 1.0);
        this.text(C.wallX + 30, battle.heroY - 16, '+' + e.amount, '#ffffff', 16, 1.0);
      });
      on('repairCd', (e) => this.text(C.wallX + 30, battle.heroY - 40, Math.ceil(e.left) + ' s', '#aab', 18, 0.7));
      // 战利品（设计书 169）：掉出光球 / 被拾取
      on('drop', (e) => {
        const df = TD.data.drops[e.d.kind];
        this.fx.push({ kind: 'ring', x: e.d.x, y: e.d.y, r0: 8, r1: 46, color: df.color, w: 3, life: 0.45, age: 0, flat: 0.6 });
      });
      on('dropGet', (e) => {
        const df = TD.data.drops[e.kind];
        const x = e.d.x;
        const y = e.d.y;
        this.fx.push({ kind: 'ring', x, y, r0: 10, r1: 90, color: df.color, w: 4, life: 0.5, age: 0, flat: 0.6 });
        this.fx.push({ kind: 'glow', x, y, r: 50, color: df.color, life: 0.4, age: 0, soft: true });
        this.bark('loot', 0.2);
        if (e.kind === 'frost') this.fx.push({ kind: 'ring', x: C.width / 2, y: (C.fieldTop + C.fieldBottom) / 2, r0: 40, r1: 900, color: '#b8f0ff', w: 6, life: 0.7, age: 0, flat: 0.5 });
        this.text(x, y - 26, df.name, df.color, 22, 1.0);
        if (e.amount) this.text(x, y - 4, '+' + e.amount, '#ffffff', 16, 1.0);
        if (this.vfx) this.vfx.spawn(10, () => ({ kind: 'spark', x, y, vx: (Math.random() - 0.5) * 200, vy: -50 - Math.random() * 120, g: 200, life: 0.6, r: 2.2, color: df.color }));
      });
      // 战意（设计书 163）：连击档位触发，英雄身上一圈金光、头顶飘出档位名和加成
      on('fervor', (e) => {
        const x = C.heroX + 20;
        const y = battle.heroY - 60;
        const col = e.count >= 50 ? '#ff5a4f' : e.count >= 30 ? '#ff9a3c' : '#ffd23f';
        this.fx.push({ kind: 'ring', x, y, r0: 10, r1: 150 + e.count, color: col, w: 5, life: 0.6, age: 0, flat: 0.5 });
        // 原来是带白热核心、满透明度的光晕直接叠在英雄身上，加法混合饱和成一块实心圆盘把英雄盖住（设计书 236）：
        // 改成没有核心、较淡、更大的光晕，再加一圈从脚下扩散的扁光环
        this.fx.push({ kind: 'glow', x, y: y + 20, r: 90, color: col, life: 0.6, age: 0, a: 0.38, soft: true });
        this.fx.push({ kind: 'ring', x: C.heroX, y: battle.heroY + 4, r0: 14, r1: 90, color: col, w: 4, life: 0.5, age: 0, flat: 0.32 });
        const bits = [];
        if (e.aspd) bits.push(`攻速 +${Math.round(e.aspd * 100)}%`);
        if (e.atk) bits.push(`攻击 +${Math.round(e.atk * 100)}%`);
        if (e.crit) bits.push(`暴击 +${Math.round(e.crit * 100)}%`);
        this.floatText(x + 40, y - 80, e.name, col, 'lg', 1.4);
        bits.forEach((t, i) => this.floatText(x + 40, y - 52 + i * 22, t, '#ffffff', 'sm', 1.4)); // 一行一条，各自能被翻译
        if (this.vfx) this.vfx.spawn(18, () => ({ kind: 'spark', x, y, vx: (Math.random() - 0.5) * 240, vy: -60 - Math.random() * 160, g: 220, life: 0.7, r: 2.4, color: col }));
      });
      // 第六章（设计书 33）
      on('dodge', (e) => this.text(e.x, e.y - 30, '闪避', '#9fb6cc', 16, 0.5));
      on('woolHit', (e) => {
        if (Math.random() < 0.35) this.burst(e.x, e.y - 10, '#ffffff', 3, 90);
      });
      on('shear', (e) => {
        this.burst(e.m.x, e.m.y - 14, '#ffffff', 14, 220);
        this.text(e.m.x, e.m.y - 46, '剃光啦！', '#ff8ab4', 18, 0.7);
      });
      on('staticShock', (e) => {
        this.fx.push({ kind: 'chain', x0: e.m.x, y0: e.m.y - 10, x: C.heroX, y: battle.heroY - 60, life: 0.3, age: 0 });
        this.text(C.heroX + 40, battle.heroY - 110, '被电麻了！', '#ffd23f', 22, 0.9);
      });
      on('stunBlocked', () => this.text(C.heroX + 40, battle.heroY - 110, '避雷针！', '#7ab8ff', 20, 0.7));
      on('gustWarn', (e) => this.text(e.m.x, e.m.y - 130, '要刮大风了！', '#7ab8ff', 26, 1.2));
      on('gust', () => {
        this.shake = Math.max(this.shake, 10);
        this.fx.push({ kind: 'flash', color: '#dff1ff', life: 0.4, age: 0 });
        this.banner('呼——大风把怪物吹向了城墙！');
      });
      on('thunderBolt', () => {
        this.shake = Math.max(this.shake, 22);
        if (V) V.thunder(C.wallX + 20, battle.heroY, 1.2);
        else this.fx.push({ kind: 'bolt', x: C.wallX + 20, y: battle.heroY, life: 0.4, age: 0, seed: Math.random() });
        this.fx.push({ kind: 'flash', color: '#fff6b0', life: 0.5, age: 0 });
      });
      on('riftStrike', () => {
        this.shake = Math.max(this.shake, 26);
        this.fx.push({ kind: 'flash', color: '#7a5aa8', life: 0.6, age: 0 });
        this.banner('裂隙打击！');
      });
      // 第三章
      on('spit', (e) => {
        const shot = e.m.def.ranged && e.m.def.ranged.shot;
        const life = { arrow: 0.26, rock: 0.75, ice: 0.4, lightning: 0.32, bomb: 0.8 }[shot] || 0.5;
        this.fx.push({ kind: 'spit', x0: e.x - 10, y0: e.y - 20 + (e.m.def.flying ? e.m.yOffset : 0), x1: C.wallX - 10, y1: e.y - 30, life, age: 0, fire: e.m.type === 'imp' || e.m.type === 'forgeImp', shot, seed: Math.random() });
        // 出手的一瞬间：弓手 / 法师身上冒一团光点
        const burstColor = { arrow: '#ffe9a0', rock: '#b8a080', ice: '#bfeaff', lightning: '#d8b8ff', bomb: '#ffb060' }[shot];
        if (burstColor) this.burst(e.x - 8, e.y - 24 + (e.m.def.flying ? e.m.yOffset : 0), burstColor, 5, 70);
      });
      on('poisonFog', (e) => {
        this.fogUntil = battle.time + e.duration;
        this.banner('毒雾！城墙持续受损');
      });
      on('cook', (e) => {
        this.banner(`煮汤！${e.count} 只怪物被强化`);
        for (const m of battle.monsters) if (m.cooked && !m.dead) this.burst(m.x, m.y - 20, '#9df58a', 6, 120);
      });
      on('pour', () => (this.shake = Math.max(this.shake, 6)));
      on('boneDown', (e) => {
        this.burst(e.m.x, e.m.y - 30, '#f2efe6', 30, 260);
        this.text(e.m.x, e.m.y - 110, '还没完呢…', '#c58cff', 26, 1.5);
      });
      // 第七章（设计书 52.6）
      on('shell', (e) => this.text(e.m.x, e.m.y - 46, '缩壳', '#f2d2a8', 15, 0.5));
      on('leap', (e) => this.burst(e.m.x, e.m.y + 2, '#bfe8ff', 6, 120));
      on('bubble', (e) => this.fx.push({ kind: 'spit', x0: e.from.x - 14, y0: e.from.y - 40, x1: e.m.x, y1: e.m.y + e.m.yOffset - 20, life: 0.4, age: 0, bubble: true }));
      on('bubblePop', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y - 18, r0: 14, r1: 30, color: 'rgba(122,208,255,', life: 0.25, age: 0 });
        this.text(e.x, e.y - 40, '啵', '#7ad0ff', 16, 0.45);
      });
      on('spikes', (e) => {
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r0: 8, r1: e.radius, color: 'rgba(138,90,200,', life: 0.35, age: 0 });
        this.burst(e.x, e.y - 10, '#8a5ac8', 10, 220);
      });
      on('slap', (e) => {
        this.fx.push({ kind: 'spit', x0: e.x - 10, y0: e.y - 50, x1: C.wallX - 10, y1: e.y - 30, life: 0.35, age: 0, ink: true });
        this.shake = Math.max(this.shake, 3);
      });
      on('clamOpen', (e) => this.text(e.m.x, e.m.y - 110, '张壳了！快打！', '#ff8ab4', 24, 0.9));
      on('clamClose', (e) => this.burst(e.m.x, e.m.y - 30, '#ffb3d1', 8, 140));
      on('pearl', (e) => this.fx.push({ kind: 'spit', x0: e.m.x - 20, y0: e.m.y - 50, x1: C.wallX - 10, y1: e.m.y - 30, life: 0.45, age: 0, pearl: true }));
      on('tentacleGrow', (e) => this.burst(e.m.x, e.m.y + 4, '#d9c08a', 10, 160));
      on('tentacleRetract', () => this.banner('触手都缩回海里去了！'));
      on('wallBubblePop', () => this.text(C.wallX + 10, C.fieldTop + 40, '泡泡护盾破了', '#7ad0ff', 18, 0.8));
    }

    // ---------- 特效工具 ----------
    // 主角喊一句话（设计书 158）：浮在他头上，淡蓝色，比伤害数字停得久；同一场战斗里同一类只喊一次
    bark(kind, delay) {
      const b = this.battle;
      const pool = TD.data.heroBarks && TD.data.heroBarks[kind];
      if (!b || !pool || b.mode && b.mode.kind === 'tower') return;
      this._barked = this._barked || {};
      if (this._barked[kind] === b) return;
      this._barked[kind] = b;
      // 头盔的梗是 Kael（默认英雄）的口头禅，换了别的英雄就不说这几句
      const mine = TD.game && TD.game.save && TD.game.save.hero && TD.game.save.hero !== 'dang' ? pool.filter((x) => !x.includes('头盔')) : pool;
      const str = mine[Math.floor(Math.random() * mine.length)];
      // 台词气泡（设计书 267）：原来是一行描边白字直接飘在城墙上，看不出是谁说的；现在是一个从英雄头顶冒出来的小气泡，尾巴指向英雄
      this.fx = this.fx.filter((f) => f.kind !== 'speech');
      this.fx.push({ kind: 'speech', x: C.heroX + 26, y: (b.heroY || 320) - 78, str, life: 2.6, age: -(delay || 0) });
    }
    // 雇佣兵的台词（设计书 195）：到场 / 阵亡 / 晋升时冒一句，每个兵种每类一场只说一次
    mercSay(kind, u, dy) {
      const b = this.battle;
      const pool = TD.data.mercLore && TD.data.mercLore[u.type] && TD.data.mercLore[u.type][kind];
      if (!b || !pool || !pool.length) return;
      if (!this._mercSaid || this._mercSaid.b !== b) this._mercSaid = { b };
      const k = kind + ':' + u.type;
      if (this._mercSaid[k]) return;
      this._mercSaid[k] = 1;
      this.text(u.x + 10, u.y - dy, pool[Math.floor(Math.random() * pool.length)], kind === 'die' ? '#e4e4e4' : u.def.color, 17, 1.6);
    }
    // 统一风格的提示飘字：字阶取 FLOAT.size（sm / md / lg），不走伤害数字那套回弹
    floatText(x, y, str, color, tier, life) {
      this.text(x, y, str, color, FLOAT.size[tier] || FLOAT.size.md, life || 1, false, true);
    }
    reduceMotion() {
      return TD.reduceMotionOn();
    }
    text(x, y, str, color, size, life, crit, ui) {
      if (typeof str !== 'string' || !str) return; // 事件没带文字（比如事件名被两个功能共用）时别抛异常，直接不画
      if (this.fx.length > 300 && !crit) return;
      size = size || 20;
      // 飘字不叠在一起：新的飘字和刚出现的飘字撞了，就往上摞一层（最多 4 层，普通伤害摞不下就不显示）
      const wOf = (s, z) => Array.from(s).reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 1 : 0.58), 0) * z;
      const w = wOf(str, size);
      let stacked = 0;
      for (; stacked < 4; stacked++) {
        const hit = this.fx.find((f) => f.kind === 'text' && f.age < 0.5 && Math.abs(f.x - x) < (w + wOf(f.str, f.size)) / 2 && Math.abs(f.y - y) < (size + f.size) * 0.55);
        if (!hit) break;
        y = hit.y - (size + hit.size) * 0.55;
      }
      if ((stacked >= 4 && !crit) || y < 70) return;
      if (stacked >= 4) x += (Math.random() - 0.5) * w * 1.2; // 暴击摞满了：在旁边散开一点
      this.fx.push({ kind: 'text', x, y, str, color, size, life: life || 0.8, age: 0, vy: -50, crit, ui: !!ui });
    }
    burst(x, y, color, n, speed) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = (0.3 + Math.random() * 0.7) * (speed || 150);
        this.fx.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, color, life: 0.4 + Math.random() * 0.3, age: 0, r: 2 + Math.random() * 3 });
      }
    }
    // 横幅排队显示，避免互相重叠
    banner(text, opts) {
      // 只保留正在显示的一条，排队中的旧横幅直接丢弃
      this.fx = this.fx.filter((f) => !(f.kind === 'banner' && f.age < 0));
      const showing = this.fx.find((f) => f.kind === 'banner' && f.age < f.life);
      // 正在显示的那条最多再留 0.8 秒（期间照常淡出），新的等它完全消失再出来——原来只等 0.8 秒、旧的却要显示满 1.8 秒，两条叠在同一位置（设计书 243）
      let delay = 0;
      if (showing) {
        showing.life = Math.min(showing.life, Math.max(showing.age, 0) + 0.8);
        delay = showing.life - Math.max(showing.age, 0);
      }
      this.fx.push({ kind: 'banner', str: text, life: 1.8, age: -delay, boss: !!(opts && opts.boss) });
    }

    // 当前武器的特效颜色 = 武器品质色
    wcolor() {
      const b = this.battle;
      if (!b) return '#fff0c0';
      const w = b.stats.weaponDef || TD.data.weapons[b.stats.weapon];
      return TD.data.weaponRarity[(w && w.rarity) || 1].color;
    }

    onHit(e) {
      if (e.source === 'thorns') return;
      const big = e.crit;
      const color = e.source === 'burn' ? '#ff8a3d' : e.source === 'thunder' ? '#c58cff' : big ? '#ffd23f' : '#ffffff';
      const size = e.source === 'burn' ? 15 : big ? 30 : e.dmg >= 100 ? 24 : 19;
      // 合并飘字：同一只怪 0.25 秒内连续挨打（连射、多重箭、技能和灼烧叠在一起），伤害累加到同一个数字上并重新弹一下，
      // 不再每一下都冒一个新数字（密集战斗里会叠成一长串，设计书 148）
      const prev = e.m._hitText;
      // 持续伤害（漩涡、火墙、灼烧、中毒、箭雨）一跳一跳地打，间隔比连射长：合并窗口放宽到 0.7 秒，数字一路往上涨
      const dot = DOT_SRC[e.source];
      if (prev && prev.kind === 'text' && prev.age < (dot ? 0.7 : 0.25) && prev.age >= 0 && !!prev.crit === !!big && prev.src === e.source && this.fx.includes(prev)) {
        prev.sum += e.dmg;
        prev.str = (big ? '暴击 ' : '') + Math.round(prev.sum);
        prev.age = Math.min(prev.age, 0.08);
        prev.size = Math.min(prev.size * 1.06, size * 1.5);
        prev.life = Math.max(prev.life, big ? 0.9 : 0.6);
      } else {
        // 暴击飘字太多时降级：超过 6 个就去掉"暴击"二字、字号缩小；超过 12 个不再新增（范围技能一次打中一大片时）
        let wordy = big;
        let sz = size;
        let skipText = false;
        if (dot && !big) {
          // 范围持续伤害一次罩住一大片：同一来源同时最多 6 个数字，其余的怪不另冒数字（伤害照算）
          let n = 0;
          for (const f of this.fx) if (f.kind === 'text' && f.src === e.source && f.age < f.life) n++;
          if (n >= 6) skipText = true;
        }
        if (big) {
          let alive = 0;
          for (const f of this.fx) if (f.kind === 'text' && f.crit && f.age < 0.9) alive++;
          if (alive > 12) skipText = true;
          if (alive > 6) {
            wordy = false;
            sz = size * 0.78;
          }
        }
        const before = this.fx.length;
        if (!skipText) this.text(e.x + (Math.random() - 0.5) * 16, e.y - e.m.def.size * (e.m.def.hitH === undefined ? 1.4 : e.m.def.hitH + 0.5), (wordy ? '暴击 ' : '') + Math.round(e.dmg), color, sz, big ? 0.9 : 0.6, big);
        const made = this.fx.length > before ? this.fx[this.fx.length - 1] : null;
        if (made && made.kind === 'text') {
          made.sum = e.dmg;
          made.src = e.source;
          e.m._hitText = made;
        }
      }
      // 武器打出的命中光和火花用武器品质的颜色（技能、灼烧等仍用原来的颜色）
      const wsrc = e.source === 'weapon' || e.source === 'splash' || e.source === 'chain';
      const wcol = wsrc ? this.wcolor() : null;
      if (this.scene && !this.scene.none && e.source !== 'burn') this.fx.push({ kind: 'glow', x: e.x, y: e.y - e.m.def.size * (e.m.def.hitH === undefined ? 0.6 : e.m.def.hitH), r: big ? 46 : 26, color: wcol || (big ? '#ffd970' : '#fff2cc'), life: big ? 0.28 : 0.16, age: 0 });
      if (wcol && this.vfx && !big && this.fx.length < 240) {
        const yy = e.y - e.m.def.size * (e.m.def.hitH === undefined ? 0.6 : e.m.def.hitH);
        this.vfx.spawn(3, () => {
          const a = Math.random() * Math.PI * 2;
          const v = 70 + Math.random() * 120;
          return { kind: 'spark', x: e.x, y: yy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 160, life: 0.22, r: 1.5, color: wcol };
        });
      }
      // 武器专属的命中效果（设计书 96）：冰晶、火焰、闪电、虚空等按武器外观的 accent 各不相同
      if (wsrc && this.battle && this.fx.length < 200) {
        const wd = this.battle.stats.weaponDef;
        const acc = wd && wd.look && wd.look.accent;
        if (acc) this.accentHit(acc, e.x, e.y - e.m.def.size * (e.m.def.hitH === undefined ? 0.6 : e.m.def.hitH), wcol, big);
      }
      // 按武器造型和品质追加命中的华丽效果（设计书 97）
      if (wsrc && this.vfx && this.battle && this.fx.length < 220) {
        const wd = this.battle.stats.weaponDef;
        const base = wd && wd.look ? wd.look.base : this.battle.stats.weapon;
        const rar = (wd && wd.rarity) || 1;
        const hx = e.x;
        const hy = e.y - e.m.def.size * (e.m.def.hitH === undefined ? 0.6 : e.m.def.hitH);
        const V = this.vfx;
        const col = wcol || '#fff0c0';
        if (base === 'bow' || base === 'crossbow' || base === 'boomerang') V.slashes(hx, hy, col, big ? 6 : 3 + (rar >= 3 ? 1 : 0), big ? 66 : 46);
        else if (base === 'staff' || base === 'orb') V.bloom(hx, hy, col, big ? 92 : 56);
        if (rar >= 3 && (big || Math.random() < 0.5)) V.star(hx, hy, col, 40 + rar * 12 + (big ? 30 : 0), rar >= 5 ? 12 : 8, 0.45);
        if (rar >= 5 && (big || Math.random() < 0.3)) V.prism(hx, hy, big ? 92 : 62);
        // 红 / 金武器：五彩的光屑向四周喷出（金色最多）
        if (rar >= 4 && V.parts.length < 300 && (big || Math.random() < 0.6)) {
          const PAL = rar >= 5 ? ['#ff6a6a', '#ffd23f', '#6affc8', '#6ab8ff', '#d28aff'] : [col, '#ffffff', col];
          V.spawn(rar >= 5 ? 10 : 6, (i) => {
            const q = Math.random() * Math.PI * 2;
            const v = 90 + Math.random() * 170;
            return { kind: 'mote', x: hx, y: hy, vx: Math.cos(q) * v, vy: Math.sin(q) * v - 30, g: 120, life: 0.5 + Math.random() * 0.4, r: 1.6 + Math.random() * 1.6, color: PAL[i % PAL.length], drag: 0.9 };
          });
        }
      }
      if (e.blocked) this.fx.push({ kind: 'clang', x: e.x - e.m.def.size * 0.8, y: e.y - e.m.def.size * 0.7, life: 0.25, age: 0 });
      if (big) {
        this.critAge = 0;
        this.shake = Math.max(this.shake, 3);
        // 暴击：主角身上也闪一下金光
        if (this.vfx && this.battle) this.vfx.fx.push({ kind: 'flare', x: C.heroX + 10, y: this.battle.heroY - 30, r: 60, color: '#ffe080', life: 0.2, age: 0 });
        // 暴击：一圈金光 + 几道火花（设计书 60.4）
        if (this.vfx && e.source !== 'burn') {
          const y = e.y - e.m.def.size * (e.m.def.hitH === undefined ? 0.6 : e.m.def.hitH);
          this.vfx.fx.push({ kind: 'ring', x: e.x, y, r0: 6, r1: 44, color: wcol || '#ffd970', w: 2.5, life: 0.28, age: 0 });
          this.vfx.spawn(5, () => {
            const a = Math.random() * Math.PI * 2;
            const v = 120 + Math.random() * 160;
            return { kind: 'spark', x: e.x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 200, life: 0.25, r: 1.6, color: wcol || '#ffe6a0' };
          });
        }
        if (TD.audio) TD.audio.play('crit');
      } else if (TD.audio && e.source === 'weapon') TD.audio.play('hit');
    }

    // 武器专属的命中效果：冰晶 / 火焰 / 闪电 / 虚空 / 龙息等
    accentHit(acc, x, y, col, big) {
      const V = this.vfx;
      if (!V || V.parts.length > 280) return;
      const spark = (n, make) => V.spawn(n, (i) => Object.assign({ kind: 'spark', x, y, g: 0, life: 0.4, r: 1.6 }, make(i)));
      const rnd = Math.random;
      switch (acc) {
        case 'frost':
          // 冰屑向四周飞溅，几片雪花慢慢飘落
          spark(big ? 8 : 4, () => ({ vx: (rnd() - 0.5) * 220, vy: -rnd() * 140, g: 260, color: '#d8f4ff', r: 2 + rnd() * 1.6 }));
          spark(2, () => ({ vx: (rnd() - 0.5) * 30, vy: 10 + rnd() * 20, life: 0.8, color: '#ffffff', r: 1.4 }));
          break;
        case 'flame':
        case 'inferno':
        case 'meteor':
          // 火星和热气往上冒
          spark(big ? 8 : 4, () => ({ vx: (rnd() - 0.5) * 100, vy: -60 - rnd() * 140, g: -60, color: rnd() < 0.5 ? '#ff9a3c' : '#ffd070', life: 0.5 + rnd() * 0.3, r: 1.8 + rnd() * 1.6 }));
          break;
        case 'thunder':
        case 'storm':
        case 'arcane':
        case 'starfall':
          // 一道很短的电弧从命中点劈开
          this.fx.push({ kind: 'chain', x0: x - 16 + rnd() * 8, y0: y - 14, x: x + 16 - rnd() * 8, y: y + 14, life: 0.14, age: 0, color: col });
          if (big) this.fx.push({ kind: 'chain', x0: x + 18, y0: y - 12, x: x - 18, y: y + 12, life: 0.14, age: 0, color: col });
          break;
        case 'void':
        case 'judgement':
        case 'genesis':
        case 'chrono':
          // 一圈向内收缩又散开的光环
          V.fx.push({ kind: 'ring', x, y, r0: big ? 50 : 34, r1: 6, color: col || '#d8b8ff', w: 2, life: 0.22, age: 0 });
          break;
        case 'dragon':
        case 'world':
        case 'lance':
          spark(big ? 7 : 3, () => ({ vx: 80 + rnd() * 160, vy: (rnd() - 0.5) * 120, g: 80, color: acc === 'dragon' ? '#ff6a4a' : '#ffe9a0', life: 0.3, r: 2 }));
          if (acc === 'world') V.fx.push({ kind: 'ring', x, y, r0: 8, r1: 60, color: col, w: 2.4, life: 0.3, age: 0 });
          break;
        case 'gale':
        case 'twin':
          spark(3, () => ({ vx: -120 - rnd() * 100, vy: (rnd() - 0.5) * 60, color: '#e8ffe8', life: 0.25, r: 1.4 }));
          break;
      }
    }

    onDeath(e) {
      const m = e.m;
      // 同一帧大量死亡（天罚、陨石、暴风雪一下清场，设计书 239）：几十个加色光晕叠在一起会把整屏加到饱和、什么都看不见。
      // 同一帧前 6 只照常，之后的不再加大光晕，升起的光点也减到 2 个
      if (this._deathT !== this.t) {
        this._deathT = this.t;
        this._deathN = 0;
      }
      const crowdDeath = ++this._deathN > 6 && !m.def.boss;
      // 消散（设计书 250）：用最后一帧的贴图放大、变亮、淡出 0.2 秒，而不是当帧直接消失。同一帧死太多的不做
      if (!crowdDeath && m._lit && m._lit.litCache && !this.crowd && !(this.battle && this.battle.level.dark)) this.fx.push({ kind: 'deathPop', c: m._lit.litCache, x: m.x, y: m._ly, life: 0.2, age: 0 });
      if (this.scene && !this.scene.none) {
        // 化作一团光点慢慢升起（设计书 54.5）
        const n = m.def.boss ? 30 : crowdDeath ? 2 : 7;
        for (let i = 0; i < n; i++) {
          this.fx.push({ kind: 'spirit', x: m.x + (Math.random() - 0.5) * m.def.size, y: m.y + m.yOffset - m.def.size * (m.def.hitH === undefined ? 0.6 : m.def.hitH), vx: (Math.random() - 0.5) * 50, vy: -40 - Math.random() * 70, r: 6 + Math.random() * 8, color: this.scene.palette.mote, life: 0.8 + Math.random() * 0.6, age: 0 });
        }
        if (!crowdDeath) this.fx.push({ kind: 'glow', x: m.x, y: m.y + m.yOffset - m.def.size * (m.def.hitH === undefined ? 0.6 : m.def.hitH), r: m.def.size * 2.6, color: this.scene.palette.rim, life: 0.3, age: 0, soft: true });
      }
      this.burst(m.x, m.y + m.yOffset - m.def.size * (m.def.hitH === undefined ? 0.5 : m.def.hitH), '#ffe28a', m.def.boss ? 40 : 10, m.def.boss ? 320 : 160);
      // 按章节主题多溅一点"这个地方的东西"（叶子 / 沙尘 / 冰晶 / 火星 …）
      if (this.vfx && this.theme && this.theme.art && this.fx.length < 220) this.vfx.deathFlavor(this.theme.art, m.x, m.y + m.yOffset - m.def.size * (m.def.hitH === undefined ? 0.5 : m.def.hitH), m.def.size, !!m.def.boss);
      // 死亡的冲击环（Boss 三圈 + 震屏）
      if (this.vfx && this.fx.length < 220) {
        const dy = m.y + m.yOffset - m.def.size * (m.def.hitH === undefined ? 0.5 : m.def.hitH);
        for (let i = 0; i < (m.def.boss ? 3 : 1); i++) this.vfx.fx.push({ kind: 'ring', x: m.x, y: dy, r0: 4, r1: m.def.size * (m.def.boss ? 3 + i : 1.8), color: i % 2 ? '#ffffff' : '#ffe28a', w: 2.4, life: 0.35 + i * 0.18, age: 0 });
        if (m.def.boss) {
          this.shake = Math.max(this.shake, 18);
          // 击杀 Boss 的慢镜头（设计书 156）：约 0.9 秒、0.3 倍速；妖塔里 Boss 很多不触发，开了"减少动效"也不触发
          const bm = this.battle && this.battle.mode;
          if (TD.game && !(bm && bm.kind === 'tower') && !TD.reduceMotionOn() && !m.def.bossPart) TD.game.slowUntil = (typeof performance !== 'undefined' ? performance.now() : 0) + 900;
          // Boss 倒下：全屏一闪、四散的彩色火花、一团大光（设计书 96）
          this.fx.push({ kind: 'flash', color: '#fff2d0', life: 0.35, age: 0 });
          this.vfx.fx.push({ kind: 'flare', x: m.x, y: dy, r: Math.min(900, m.def.size * 6), color: '#ffe28a', life: 0.5, age: 0 });
          const PAL = ['#ffd23f', '#ff8a5a', '#ffffff', '#8affc8', '#b08aff'];
          this.vfx.spawn(36, (i) => {
            const a = Math.random() * Math.PI * 2;
            const v = 140 + Math.random() * 300;
            return { kind: 'spark', x: m.x, y: dy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, g: 260, life: 0.7 + Math.random() * 0.6, r: 2 + Math.random() * 2, color: PAL[i % PAL.length] };
          });
        }
      }
      this.fx.push({ kind: 'poof', x: m.x, y: m.y + m.yOffset - m.def.size * (m.def.hitH === undefined ? 0.5 : m.def.hitH), r: m.def.size, life: 0.35, age: 0 });
      if (e.copper > 0) {
        for (let i = 0; i < Math.min(6, e.copper); i++) {
          this.fx.push({
            kind: 'coin',
            x: m.x,
            y: m.y + m.yOffset - 10,
            vx: (Math.random() - 0.5) * 120,
            vy: -160 - Math.random() * 80,
            life: 0.9,
            age: -i * 0.04,
          });
        }
      }
      if (m.def.boss) this.shake = Math.max(this.shake, 14);
      // Boss 倒下：几圈冲击波和一大团光（设计书 60.4）
      if (m.def.boss && this.vfx) {
        this.vfx.shockwave(m.x, m.y + m.yOffset, '#fff2c4', 3);
        this.vfx.fx.push({ kind: 'flare', x: m.x, y: m.y + m.yOffset - m.def.size, r: 280, color: '#fff2c4', life: 0.7, age: 0 });
      }
      if (TD.audio) TD.audio.play(m.def.boss ? 'bossDie' : 'pop');
    }

    onWallHit(e) {
      if (e.kind === 'dot') {
        // 中毒：城墙上冒绿泡
        for (let i = 0; i < 2; i++) {
          this.fx.push({ kind: 'spark', x: C.wallX - 30 - Math.random() * 30, y: C.fieldTop + Math.random() * (C.fieldBottom - C.fieldTop), vx: 0, vy: -40, color: '#7dff9a', life: 0.6, age: 0, r: 3 + Math.random() * 3 });
        }
        return;
      }
      if (this.battle && this.battle.wall.hp > 0 && this.battle.wall.hp / this.battle.wall.max < 0.3) this.bark('low', 0);
      const y = e.m ? e.m.y + e.m.yOffset - 10 : (C.fieldTop + C.fieldBottom) / 2;
      // 妖塔里几百只怪同时啃城墙：碎石特效超过上限就不再加（设计书 74.5）
      for (let i = 0; i < (this.fx.length > 160 ? 0 : e.big ? 16 : 3); i++) {
        this.fx.push({
          kind: 'rock',
          x: C.wallX - 6,
          y: y + (Math.random() - 0.5) * 20,
          vx: -40 - Math.random() * 120,
          vy: -120 - Math.random() * 120,
          life: 0.7,
          age: 0,
          r: 2 + Math.random() * 3,
        });
      }
      // 城墙被击中：一团冲击光和几粒火星
      if (this.vfx && this.fx.length < 200) {
        this.vfx.fx.push({ kind: 'flare', x: C.wallX - 4, y, r: e.big ? 80 : 34, color: '#ffc890', life: 0.18, age: 0 });
        this.vfx.spawn(e.big ? 8 : 2, () => ({ kind: 'spark', x: C.wallX - 4, y, vx: -60 - Math.random() * 160, vy: -80 - Math.random() * 120, g: 300, life: 0.3, r: 1.6, color: '#ffd9a0' }));
      }
      // 远程怪的弹种决定打在墙上的样子：冰锥冻出一片白霜和冰屑，石块溅起尘土，箭扎出一圈小环（设计书 96）
      const shot = e.m && e.m.def.ranged && e.m.def.ranged.shot;
      if (shot && this.vfx && this.fx.length < 200) {
        if (shot === 'ice') {
          this.vfx.fx.push({ kind: 'flare', x: C.wallX - 8, y, r: 56, color: '#9fe0ff', life: 0.35, age: 0 });
          this.vfx.spawn(6, () => ({ kind: 'spark', x: C.wallX - 6, y, vx: -40 - Math.random() * 120, vy: -60 - Math.random() * 120, g: 280, life: 0.45, r: 1.6 + Math.random() * 1.6, color: '#e4f8ff' }));
        } else if (shot === 'rock') {
          this.vfx.spawn(3, () => ({ kind: 'smoke', x: C.wallX - 8, y, vx: -20 - Math.random() * 30, vy: -10 - Math.random() * 20, life: 0.6, r: 8 + Math.random() * 6, color: '#9a9288' }));
        } else if (shot === 'arrow') {
          this.vfx.fx.push({ kind: 'ring', x: C.wallX - 6, y, r0: 3, r1: 18, color: '#ffe9a0', w: 1.6, life: 0.2, age: 0 });
        }
      }
      if (e.big) {
        this.shake = Math.max(this.shake, 16);
        this.text(C.wallX + 20, y - 40, '-' + Math.round(e.amount), '#ff5050', 32, 1);
      }
      if (TD.audio) TD.audio.play(e.big ? 'bigWall' : 'wall');
    }

    // ---------- 主渲染 ----------
    render(dt) {
      // 体积渐变只用在进缓存的精灵上（设计书 55.3）；每帧直接画的东西保持纯色，省性能
      const vol = S.volume;
      S.volume = false;
      this.renderFrame(dt);
      S.volume = vol;
    }

    // 胜利烟花：每隔 0.3 秒左右在高处绽放一朵——彩色的冲击环、强光、四散的火花和稍后落下的金色碎光
    updateFireworks(dt) {
      const F = this.fireworks;
      const V = this.vfx;
      if (!V || this.t > F.until) {
        this.fireworks = null;
        return;
      }
      F.next -= dt;
      if (F.next > 0 || V.parts.length > 260) return;
      F.next = 0.22 + Math.random() * 0.22;
      const PAL = ['#ff6a6a', '#ffd23f', '#6affc8', '#6ab8ff', '#d28aff', '#ff9ad0', '#ffffff'];
      const col = PAL[Math.floor(Math.random() * PAL.length)];
      const col2 = PAL[Math.floor(Math.random() * PAL.length)];
      const x = 260 + Math.random() * (C.width - 460);
      const y = C.fieldTop + 30 + Math.random() * 190;
      V.fx.push({ kind: 'flare', x, y, r: 110, color: col, life: 0.35, age: 0 });
      V.fx.push({ kind: 'ring', x, y, r0: 6, r1: 80, color: col, w: 3, life: 0.5, age: 0 });
      V.fx.push({ kind: 'ring', x, y, r0: 4, r1: 46, color: '#ffffff', w: 1.6, life: 0.35, age: 0 });
      const N = 30;
      V.spawn(N, (i) => {
        const a = (i / N) * Math.PI * 2 + Math.random() * 0.1;
        const v = 120 + Math.random() * 90;
        return { kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 90, life: 0.8 + Math.random() * 0.5, r: 2 + Math.random() * 1.6, color: i % 3 ? col : col2, drag: 0.93 };
      });
      if (TD.audio) TD.audio.play('crit');
    }

    renderFrame(dt) {
      const ctx = this.ctx;
      const b = this.battle;
      this.t += dt;
      this.lastDt = dt;
      this.critAge += dt;
      this.applyQuality();
      ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
      // 角色光影缓存跟画布同样的分辨率（按 0.25 取整，免得窗口一动就整批重画）
      if (TD.art) TD.art.RES = Math.max(0.5, Math.min(2, Math.round(this.k * 4) / 4));
      const qp = TD.quality ? TD.quality.params() : { fx: 1, lit: 1 };
      if (this.fireworks) this.updateFireworks(dt);
      ctx.save();
      const reduceMotion = TD.reduceMotionOn();
      if (TD.art) TD.art.opts.reduceMotion = reduceMotion; // 减少动效（设计书 155）：不震屏，也不画环境里飘动的小东西
      if (reduceMotion) this.shake = 0;
      if (this.shake > 0.2) {
        ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
        this.shake *= Math.pow(0.001, dt);
      } else this.shake = 0;

      const lanes = b ? b.lanes : 3;
      this.drawBackground(lanes);
      // 深渊回响（第 101–200 关）：整个战场罩一层紫光，四角更暗（只多画两次填充，很便宜）
      if (this.theme.abyss) this.drawAbyssTint();
      if (b && b.ult && b.ult.state === 'active') this.drawUltTint(b);
      if (b) this.drawLaneEffects(b);
      if (b && b.traps && b.traps.length) this.drawTraps(b);
      this.drawWall(b ? b.wall.hp / b.wall.max : 1);
      if (b) {
        this.drawRangeMarker(b);
        // 先画地面怪，再画飞行怪；同层按 y 排序
        const alive = b.monsters.filter((m) => !m.dead);
        // 怪物很多时降低光影缓存的刷新率（设计书 55.3）
        // 怪物很多时降低光影缓存的刷新率、合并动画相位（妖塔里同屏几百只，设计书 74.5）
        const tower = !!b.level.tower;
        if (TD.art) TD.art.LIT_FPS = Math.max(2, Math.round((tower ? (alive.length > 150 ? 2 : 4) : alive.length > 60 ? 8 : 12) * qp.lit));
        this.litGroups = tower ? 1 : alive.length > 100 ? 2 : 4;
        this.crowd = alive.length > 400 ? 0.62 : alive.length > 250 ? 0.72 : alive.length > 150 ? 0.82 : alive.length > 80 ? 1 : 0;
        this.crowdBars = alive.length <= (qp.fx < 0.5 ? 120 : 250); // 同屏很多时，小妖不画血条（妖王照画）
        if (TD.Vfx && TD.Vfx.setCap) TD.Vfx.setCap(Math.max(40, Math.round((alive.length > 40 ? 240 : 520) * qp.fx)));
        alive.sort((a, c) => (a.def.flying ? 1 : 0) - (c.def.flying ? 1 : 0) || a.y - c.y);
        this.darkEyes = [];
        this.litSpent = 0;
        this.litBudget = 3 * (qp.lit || 1); // 毫秒
        for (const m of alive) this.drawMonster(m, b);
        this.drawProjectiles(b);
      }
      if (b && b.mercs && b.mercs.length) this.drawMercs(b);
      if (b && b.drops && b.drops.length) this.drawDrops(b);
      if (b) this.drawWeakSpots(b);
      if (b && b.focus && !b.focus.dead && b.time < b.focusUntil) this.drawFocus(b);
      if (b && !b.over && b.wall.hp < b.wall.max * 0.8) this.drawRepairHint(b);
      if (b) this.drawHeroAura(b, dt);
      this.drawHero(b);
      if (b && b.buddy) this.drawBuddy(b);
      if (this.vfx) this.vfx.draw(ctx, dt);
      // 漂浮光点、景深雾、前景剪影、暗角（设计书 54.3）
      const sc = this.sceneFor(lanes);
      if (sc) {
        if (TD.art.opts.motes) TD.art.drawMotes(ctx, this.motes, sc.palette.mote, dt, this.t);
        if (TD.art.opts.front) ctx.drawImage(sc.front, 0, 0);
      }
      if (b && b.time < this.sandUntil) this.drawSandstorm(b);
      if (b && b.time < this.fogUntil) this.drawFog(b);
      if (b && b.level.dark) this.drawDarkness(b);
      else if (this.theme.swamp || this.theme.moon8) this.drawMist();
      // 暗夜里不画雪和飘浮的火星（它们会在黑暗里发亮，破坏全黑，设计书 69.2）
      const night = !!(b && b.level.dark);
      if (this.theme.snow && !night) this.drawSnowfall(b && b.time < this.blizzardUntil);
      if ((this.theme.lava || this.theme.forge9) && !night) this.drawEmbers();
      if (b && b.storm) this.drawStormRain();
      if (b && b.whirl) this.drawWhirl();
      if (b && b.wallShield > 0) {
        // 贝贝的泡泡护盾（助战伙伴，设计书 52.7）
        ctx.save();
        ctx.globalAlpha = 0.22 + Math.sin(this.t * 3) * 0.05;
        S.ellipse(ctx, C.wallX - 20, (C.fieldTop + C.fieldBottom) / 2, 60, (C.fieldBottom - C.fieldTop) / 2 + 10, '#bfe8ff', '#7ad0ff', 3);
        ctx.restore();
      }
      if (b && b.itemShield > 0) this.drawBarrier(b);
      if (b && b.time < b.heroStunUntil) this.drawHeroStun(b);
      if (b) this.drawRiftTimer(b);
      if (b && b.time < this.sealUntil) this.drawWallSeal(b);
      if (b && b.chillStacks > 0) this.drawChill(b);
      this.drawFx(dt);
      if (b) this.drawBossBar(b);
      if (b) this.drawWallWarning(b);
      ctx.restore();
    }

    // 万箭天降进行中：整个战场罩一层冰蓝的冷光，四周更暗，上方有一圈缓缓流动的光（设计书 133）
    drawUltTint(b) {
      const ctx = this.ctx;
      const u = b.ult;
      const k = Math.min(1, (b.time - u.start) / 0.8) * Math.min(1, Math.max(0, u.until - b.time) / 1.5);
      ctx.save();
      ctx.fillStyle = `rgba(120,190,255,${0.1 * k})`;
      ctx.fillRect(0, 0, C.width, C.height);
      if (!this._ultVig) {
        const g = ctx.createRadialGradient(C.width / 2, C.height / 2, C.height * 0.4, C.width / 2, C.height / 2, C.width * 0.62);
        g.addColorStop(0, 'rgba(10,30,70,0)');
        g.addColorStop(1, 'rgba(10,30,70,0.45)');
        this._ultVig = g;
        const t = ctx.createLinearGradient(0, 0, 0, 260);
        t.addColorStop(0, 'rgba(190,230,255,0.38)');
        t.addColorStop(1, 'rgba(190,230,255,0)');
        this._ultTop = t;
      }
      ctx.globalAlpha = k;
      ctx.fillStyle = this._ultVig;
      ctx.fillRect(0, 0, C.width, C.height);
      ctx.globalAlpha = k * (0.7 + 0.3 * Math.sin(this.t * 3));
      ctx.fillStyle = this._ultTop;
      ctx.fillRect(0, 0, C.width, 260);
      ctx.restore();
    }

    drawAbyssTint() {
      const ctx = this.ctx;
      ctx.fillStyle = 'rgba(110,50,180,0.13)';
      ctx.fillRect(0, 0, C.width, C.height);
      if (!this._abyssVig) {
        const g = ctx.createRadialGradient(C.width / 2, C.height / 2, C.height * 0.35, C.width / 2, C.height / 2, C.width * 0.62);
        g.addColorStop(0, 'rgba(40,10,80,0)');
        g.addColorStop(1, 'rgba(40,10,80,0.5)');
        this._abyssVig = g;
      }
      ctx.fillStyle = this._abyssVig;
      ctx.fillRect(0, 0, C.width, C.height);
      // 深渊的"回声"：一粒粒紫色的光从地面慢慢升起、飘散（画质降档时不画）
      if (!TD.quality || TD.quality.params().lit > 0.5) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 26; i++) {
          const ph = (this.t * (0.05 + (i % 5) * 0.012) + i * 0.137) % 1;
          const x = (i * 173.7 + Math.sin(this.t * 0.6 + i) * 24) % C.width;
          const y = C.fieldBottom + 10 - ph * (C.fieldBottom - C.fieldTop + 40);
          ctx.fillStyle = `rgba(${200 + (i % 3) * 18},${150 + (i % 4) * 20},255,${0.5 * Math.sin(ph * Math.PI)})`;
          ctx.beginPath();
          ctx.arc(x, y, 1.6 + (i % 3) * 0.9, 0, 6.283);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 雷雷的暴风雨：斜着落下的雨丝 + 偶尔的闪光（设计书 33.3）
    drawStormRain() {
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = 'rgba(40,50,80,0.18)';
      ctx.fillRect(0, 0, C.width, C.height);
      ctx.strokeStyle = 'rgba(200,220,255,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 90; i++) {
        const x = (i * 97 + this.t * 900) % (C.width + 200) - 100;
        const y = (i * 53 + this.t * 1300) % C.height;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 8, y + 22);
      }
      ctx.stroke();
      if (Math.sin(this.t * 1.7) > 0.985) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(0, 0, C.width, C.height);
      }
      ctx.restore();
    }

    // 波波的大漩涡：画面右侧旋转的水纹（设计书 52.3）
    drawWhirl() {
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = 'rgba(40,120,170,0.12)';
      ctx.fillRect(0, 0, C.width, C.height);
      ctx.strokeStyle = 'rgba(190,235,255,0.5)';
      ctx.lineWidth = 3;
      const cx = 1000;
      const cy = (C.fieldTop + C.fieldBottom) / 2;
      for (let i = 0; i < 5; i++) {
        const r = 60 + i * 55;
        const a0 = this.t * (1.6 - i * 0.2) + i;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.55, 0, a0, a0 + Math.PI * 1.2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 光影手绘场景（设计书 54）：有章节光影设定时用新的分层场景
    sceneFor(lanes) {
      if (!TD.art || typeof document === 'undefined') return null;
      const key = lanes + ':' + (this.theme.art || '');
      if (!this.scene || this.scene.key !== key) {
        const sc = this.paintScene(this.theme, lanes, key);
        this.scene = sc || { key, none: true };
        if (sc) this.motes = TD.art.makeMotes(28, this.theme.art);
      }
      return this.scene.none ? null : this.scene;
    }

    // 画好的场景留几张在缓存里，来回切换章节时不用重画
    paintScene(theme, lanes, key) {
      this.sceneCache = this.sceneCache || new Map();
      if (this.sceneCache.has(key)) return this.sceneCache.get(key);
      const sc = TD.art.paintScene(theme, lanes);
      if (!sc) return null;
      Object.assign(sc, { key });
      this.sceneCache.set(key, sc);
      if (this.sceneCache.size > 3) this.sceneCache.delete(this.sceneCache.keys().next().value);
      return sc;
    }

    // 预先画好第 n 关的战场背景（设计书 57.4，启动动画期间调用）
    prewarm(n) {
      const D = TD.data;
      const lv = D.levels[n] || D.levels[1];
      if (!TD.art || typeof document === 'undefined' || !lv.lanes) return;
      const theme = D.chapterOf(D.levels[n] ? n : 1).theme;
      this.paintScene(theme, lv.lanes, lv.lanes + ':' + (theme.art || ''));
    }

    drawBackground(lanes) {
      const sc = this.sceneFor(lanes);
      if (sc) {
        const ctx = this.ctx;
        ctx.drawImage(sc.back, 0, 0);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.6 + Math.sin(this.t * 0.6) * 0.25;
        if (TD.art.opts.shafts) ctx.drawImage(sc.shafts, 0, 0);
        ctx.restore();
        return;
      }
      const key = lanes + (this.theme.desert ? 'd' : this.theme.swamp ? 's' : this.theme.snow ? 'w' : this.theme.lava ? 'l' : this.theme.sky6 ? 'c' : this.theme.sea7 ? 'o' : 'g');
      if (!this.bgCache || this.bgCache.key !== key) {
        const c = document.createElement('canvas');
        c.width = C.width;
        c.height = C.height;
        this.paintBackground(c.getContext('2d'), lanes);
        this.bgCache = { key, canvas: c };
      }
      this.ctx.drawImage(this.bgCache.canvas, 0, 0);
      // 飘动的云
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = 0.85;
      for (let i = 0; i < 4; i++) {
        const x = ((this.t * (8 + i * 3) + i * 380) % (C.width + 300)) - 150;
        const y = 22 + (i % 2) * 26;
        S.ellipse(ctx, x, y, 46, 16, '#fff');
        S.ellipse(ctx, x + 30, y - 8, 30, 16, '#fff');
        S.ellipse(ctx, x - 28, y - 4, 26, 12, '#fff');
      }
      ctx.restore();
    }

    paintBackground(ctx, lanes) {
      const th = this.theme;
      const sky = ctx.createLinearGradient(0, 0, 0, C.fieldTop);
      sky.addColorStop(0, th.desert ? '#ffd38a' : th.swamp ? '#8f87a8' : th.snow ? '#b9dcf5' : th.lava ? '#2a1420' : th.sky6 ? '#ffd6ea' : th.sea7 ? '#7fd0f0' : '#9fdcff');
      sky.addColorStop(1, th.sky);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, C.width, C.fieldTop);
      const desert = !!th.desert;
      const swamp = !!th.swamp;
      const snow = !!th.snow;
      const lava = !!th.lava;
      const cloud = !!th.sky6;
      const sea = !!th.sea7;
      if (sea) {
        // 海平面、灯塔和小帆船（设计书 52.6）
        ctx.fillStyle = '#4ab0d8';
        ctx.fillRect(0, C.fieldTop - 46, C.width, 46);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 2;
        for (let k = 0; k < 18; k++) {
          const wx = (k * 173) % C.width;
          const wy = C.fieldTop - 40 + ((k * 37) % 26);
          ctx.beginPath();
          ctx.moveTo(wx, wy);
          ctx.quadraticCurveTo(wx + 9, wy - 4, wx + 18, wy);
          ctx.stroke();
        }
        // 灯塔
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(1040, C.fieldTop - 30);
        ctx.lineTo(1048, C.fieldTop - 96);
        ctx.lineTo(1064, C.fieldTop - 96);
        ctx.lineTo(1072, C.fieldTop - 30);
        ctx.fill();
        ctx.fillStyle = '#ff5a5a';
        ctx.fillRect(1045, C.fieldTop - 76, 22, 10);
        ctx.fillRect(1042, C.fieldTop - 52, 28, 10);
        ctx.fillStyle = '#ffe28a';
        ctx.fillRect(1049, C.fieldTop - 108, 14, 12);
        ctx.fillStyle = '#ff5a5a';
        ctx.beginPath();
        ctx.moveTo(1044, C.fieldTop - 108);
        ctx.lineTo(1056, C.fieldTop - 120);
        ctx.lineTo(1068, C.fieldTop - 108);
        ctx.fill();
        // 小帆船
        ctx.fillStyle = '#a07a52';
        ctx.beginPath();
        ctx.moveTo(560, C.fieldTop - 34);
        ctx.lineTo(620, C.fieldTop - 34);
        ctx.lineTo(608, C.fieldTop - 24);
        ctx.lineTo(572, C.fieldTop - 24);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(590, C.fieldTop - 36);
        ctx.lineTo(590, C.fieldTop - 76);
        ctx.lineTo(616, C.fieldTop - 38);
        ctx.fill();
      }
      if (cloud) {
        // 彩虹与浮空岛（设计书 33.6）
        const cols = ['#ff7a7a', '#ffb347', '#ffe066', '#7fd67a', '#7ab8ff', '#b48aff'];
        ctx.lineWidth = 7;
        cols.forEach((c, i) => {
          ctx.strokeStyle = c;
          ctx.globalAlpha = 0.55;
          ctx.beginPath();
          ctx.arc(860, C.fieldTop + 40, 150 - i * 7, Math.PI * 1.08, Math.PI * 1.92);
          ctx.stroke();
        });
        ctx.globalAlpha = 1;
        for (const [ix, iy, iw] of [
          [420, 46, 70],
          [1120, 36, 56],
        ]) {
          ctx.fillStyle = '#a07a52';
          ctx.beginPath();
          ctx.moveTo(ix - iw, iy);
          ctx.lineTo(ix + iw, iy);
          ctx.lineTo(ix + iw * 0.2, iy + 30);
          ctx.lineTo(ix - iw * 0.3, iy + 24);
          ctx.fill();
          ctx.fillStyle = '#8fd17a';
          S.roundRect(ctx, ix - iw - 4, iy - 8, iw * 2 + 8, 12, 6);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.fillRect(ix - 8, iy - 26, 16, 18);
          ctx.fillStyle = '#ff8ab4';
          ctx.beginPath();
          ctx.moveTo(ix - 12, iy - 24);
          ctx.lineTo(ix, iy - 36);
          ctx.lineTo(ix + 12, iy - 24);
          ctx.fill();
        }
      }
      if (desert) {
        // 远处的金字塔
        for (const [px, ph] of [
          [520, 70],
          [640, 50],
          [1010, 60],
        ]) {
          ctx.fillStyle = '#e8b866';
          ctx.beginPath();
          ctx.moveTo(px - ph, C.fieldTop);
          ctx.lineTo(px, C.fieldTop - ph);
          ctx.lineTo(px + ph, C.fieldTop);
          ctx.fill();
          ctx.fillStyle = '#d29a4a';
          ctx.beginPath();
          ctx.moveTo(px, C.fieldTop - ph);
          ctx.lineTo(px + ph, C.fieldTop);
          ctx.lineTo(px + ph * 0.25, C.fieldTop);
          ctx.fill();
        }
      }
      // 远山 / 沙丘
      if (lava) {
        // 冒烟的火山
        ctx.fillStyle = '#3a2a30';
        ctx.beginPath();
        ctx.moveTo(620, C.fieldTop);
        ctx.lineTo(780, C.fieldTop - 85);
        ctx.lineTo(860, C.fieldTop - 85);
        ctx.lineTo(1020, C.fieldTop);
        ctx.fill();
        ctx.fillStyle = '#ff7a3d';
        ctx.fillRect(785, C.fieldTop - 88, 70, 6);
        ctx.fillStyle = 'rgba(80,60,70,0.6)';
        for (let i = 0; i < 4; i++) S.ellipse(ctx, 820 + i * 18, C.fieldTop - 100 - i * 14, 22 + i * 6, 12 + i * 3, 'rgba(90,70,80,0.55)');
      }
      if (snow) {
        // 远处的雪山
        for (const [px, ph] of [
          [380, 90],
          [600, 120],
          [900, 100],
          [1180, 80],
        ]) {
          ctx.fillStyle = '#a8c4e0';
          ctx.beginPath();
          ctx.moveTo(px - ph * 1.3, C.fieldTop);
          ctx.lineTo(px, C.fieldTop - ph);
          ctx.lineTo(px + ph * 1.3, C.fieldTop);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(px - ph * 0.35, C.fieldTop - ph * 0.72);
          ctx.lineTo(px, C.fieldTop - ph);
          ctx.lineTo(px + ph * 0.35, C.fieldTop - ph * 0.72);
          ctx.lineTo(px + ph * 0.15, C.fieldTop - ph * 0.62);
          ctx.lineTo(px - ph * 0.1, C.fieldTop - ph * 0.7);
          ctx.fill();
        }
      }
      if (swamp) {
        // 远处的枯树
        ctx.strokeStyle = '#4a4458';
        ctx.lineWidth = 5;
        for (const tx of [430, 610, 880, 1150]) {
          ctx.beginPath();
          ctx.moveTo(tx, C.fieldTop);
          ctx.lineTo(tx + 4, C.fieldTop - 60);
          ctx.lineTo(tx - 14, C.fieldTop - 80);
          ctx.moveTo(tx + 4, C.fieldTop - 60);
          ctx.lineTo(tx + 22, C.fieldTop - 76);
          ctx.moveTo(tx + 2, C.fieldTop - 35);
          ctx.lineTo(tx + 18, C.fieldTop - 42);
          ctx.stroke();
        }
      }
      ctx.fillStyle = desert ? '#f0c878' : swamp ? '#5f7a5d' : snow ? '#dbe9f6' : lava ? '#4a3438' : cloud ? '#ffffff' : sea ? '#f6e8c0' : '#8fd17a';
      ctx.beginPath();
      ctx.moveTo(0, C.fieldTop);
      for (let x = 0; x <= C.width; x += 80) ctx.lineTo(x, C.fieldTop - 18 - Math.sin(x * 0.012) * 14 - Math.sin(x * 0.031) * 8);
      ctx.lineTo(C.width, C.fieldTop);
      ctx.fill();
      ctx.fillStyle = th.ground;
      ctx.fillRect(0, C.fieldTop, C.width, C.height - C.fieldTop);
      const h = (C.fieldBottom - C.fieldTop) / lanes;
      for (let i = 0; i < lanes; i++) {
        const y0 = C.fieldTop + i * h;
        ctx.fillStyle = i % 2 ? th.ground2 : th.ground;
        ctx.fillRect(C.wallX, y0, C.width - C.wallX, h);
        // 小路
        const cy = y0 + h * 0.5 + 8;
        const ph = Math.min(52, h * 0.38);
        ctx.fillStyle = desert ? '#e9c27a' : swamp ? '#8a7a5a' : snow ? '#cfdcea' : lava ? '#6a4a44' : cloud ? '#f7faff' : sea ? '#fbf1d4' : '#e3c992';
        S.roundRect(ctx, C.wallX - 10, cy - ph / 2, C.width - C.wallX + 20, ph, ph / 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(160,120,70,0.18)';
        for (let x = C.wallX + 30; x < C.width; x += 57) {
          S.ellipse(ctx, x + ((i * 37) % 20), cy + ((x * 7) % 9) - 4, 4, 2.5, 'rgba(150,110,60,0.35)');
        }
        // 车道分隔：小花丛（熔岩裂隙是岩浆河）
        if (i > 0 && lava) {
          ctx.fillStyle = '#ff7a3d';
          ctx.fillRect(C.wallX, y0 - 4, C.width - C.wallX, 8);
          ctx.fillStyle = '#ffd23f';
          for (let x = C.wallX; x < C.width; x += 40) ctx.fillRect(x + ((i * 13) % 20), y0 - 1, 14, 2);
        } else if (i > 0 && sea) {
          // 车道之间是退潮留下的小水沟
          ctx.fillStyle = 'rgba(90,180,220,0.45)';
          ctx.fillRect(C.wallX, y0 - 3, C.width - C.wallX, 6);
        } else if (i > 0 && cloud) {
          // 云朵铺成的路之间是蓝天的缝隙
          ctx.fillStyle = 'rgba(150,200,250,0.55)';
          ctx.fillRect(C.wallX, y0 - 3, C.width - C.wallX, 6);
        } else if (i > 0) {
          ctx.fillStyle = 'rgba(70,140,60,0.35)';
          ctx.fillRect(C.wallX, y0 - 2, C.width - C.wallX, 4);
        }
        for (let k = 0; k < 9; k++) {
          const fx = C.wallX + 60 + ((k * 137 + i * 61) % (C.width - C.wallX - 80));
          const fy = y0 + 10 + ((k * 53 + i * 29) % 16);
          if (cloud) {
            // 小云朵 / 星星糖
            if (k % 3 === 0) {
              S.ellipse(ctx, fx, fy, 10, 5, 'rgba(255,255,255,0.95)');
              S.ellipse(ctx, fx + 7, fy - 3, 7, 5, 'rgba(255,255,255,0.95)');
            } else S.ellipse(ctx, fx, fy, 2.6, 2.6, ['#ff8ab4', '#ffd23f', '#7ab8ff'][(k + i) % 3]);
            continue;
          }
          if (sea) {
            if (k % 3 === 0) {
              // 小珊瑚
              ctx.strokeStyle = '#ff8a9a';
              ctx.lineWidth = 3;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(fx, fy + 2);
              ctx.lineTo(fx, fy - 12);
              ctx.moveTo(fx, fy - 5);
              ctx.lineTo(fx - 6, fy - 11);
              ctx.moveTo(fx, fy - 8);
              ctx.lineTo(fx + 6, fy - 15);
              ctx.stroke();
            } else if (k % 3 === 1) {
              // 小海星
              ctx.fillStyle = '#ffb347';
              ctx.beginPath();
              for (let a = 0; a < 10; a++) {
                const r = a % 2 ? 2.5 : 6;
                const ang = -Math.PI / 2 + (a * Math.PI) / 5;
                ctx.lineTo(fx + Math.cos(ang) * r, fy + Math.sin(ang) * r);
              }
              ctx.fill();
            } else S.ellipse(ctx, fx, fy, 4, 3, '#fff3e6', 'rgba(200,150,120,0.6)', 1);
            continue;
          }
          if (lava) {
            // 黑曜石
            ctx.fillStyle = '#2a2026';
            ctx.beginPath();
            ctx.moveTo(fx - 6, fy + 2);
            ctx.lineTo(fx - 2, fy - 9);
            ctx.lineTo(fx + 5, fy - 4);
            ctx.lineTo(fx + 6, fy + 2);
            ctx.fill();
            continue;
          }
          if (snow) {
            if (k % 3 === 0) {
              // 小松树
              ctx.fillStyle = '#4f8a6a';
              ctx.beginPath();
              ctx.moveTo(fx, fy - 18);
              ctx.lineTo(fx - 8, fy);
              ctx.lineTo(fx + 8, fy);
              ctx.fill();
              ctx.fillStyle = '#fff';
              ctx.beginPath();
              ctx.moveTo(fx, fy - 18);
              ctx.lineTo(fx - 4, fy - 9);
              ctx.lineTo(fx + 4, fy - 9);
              ctx.fill();
            } else S.ellipse(ctx, fx, fy, 6, 2, 'rgba(160,200,235,0.6)');
            continue;
          }
          if (swamp) {
            if (k % 2 === 0) {
              // 浅水与睡莲叶
              S.ellipse(ctx, fx, fy + 4, 16, 5, 'rgba(90,130,150,0.45)');
              S.ellipse(ctx, fx + 2, fy + 2, 6, 3, '#4f9a4a');
            } else S.ellipse(ctx, fx, fy, 3, 3, '#c9b0f0');
            continue;
          }
          if (desert) {
            if (k % 3 === 0) {
              // 小仙人掌
              ctx.fillStyle = '#5fb85a';
              S.roundRect(ctx, fx - 3, fy - 14, 6, 16, 3);
              ctx.fill();
              S.roundRect(ctx, fx - 9, fy - 9, 5, 8, 2.5);
              ctx.fill();
            } else S.ellipse(ctx, fx, fy, 4, 2, 'rgba(160,110,50,0.35)');
            continue;
          }
          const colors = ['#ffffff', '#ffd23f', '#ff9ec4'];
          S.ellipse(ctx, fx, fy, 3.2, 3.2, colors[(k + i) % 3]);
          S.ellipse(ctx, fx, fy, 1.3, 1.3, '#f08a24');
        }
      }
      // 草丛点缀
      ctx.fillStyle = desert ? 'rgba(170,120,60,0.35)' : swamp ? 'rgba(40,70,40,0.5)' : snow ? 'rgba(150,180,210,0.35)' : lava ? 'rgba(255,120,60,0.25)' : cloud ? 'rgba(170,200,240,0.3)' : sea ? 'rgba(190,160,100,0.3)' : 'rgba(60,130,50,0.5)';
      for (let k = 0; k < 40; k++) {
        const x = C.wallX + ((k * 211) % (C.width - C.wallX));
        const y = C.fieldTop + ((k * 97) % (C.fieldBottom - C.fieldTop));
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 3, y - 8);
        ctx.lineTo(x + 6, y);
        ctx.fill();
      }
      // 底部地面
      ctx.fillStyle = desert ? '#e0b766' : swamp ? '#566f52' : snow ? '#d6e4f2' : lava ? '#3a2a2e' : cloud ? '#dce9fb' : sea ? '#ecd7a6' : '#7cbf5e';
      ctx.fillRect(0, C.fieldBottom, C.width, C.height - C.fieldBottom);
      // 城墙后方的家园（沙漠里是帐篷，沼泽里是高脚屋）
      ctx.fillStyle = desert ? '#f5dc9c' : swamp ? '#7f9a74' : snow ? '#eef6fc' : lava ? '#5a4448' : cloud ? '#f0f6ff' : sea ? '#f3e3b8' : '#b6e3a0';
      ctx.fillRect(0, C.fieldTop, C.wallX - 60, C.fieldBottom - C.fieldTop);
      for (let i = 0; i < 4; i++) {
        const y = C.fieldTop + 70 + i * 130;
        const color = ['#e46a5a', '#5b8fd5', '#e6a34a', '#9a6bd5'][i];
        if (lava) {
          // 石屋
          ctx.fillStyle = '#7a6a66';
          ctx.fillRect(14, y + 4, 54, 36);
          ctx.strokeStyle = '#4a3a38';
          ctx.lineWidth = 2;
          ctx.strokeRect(14, y + 4, 54, 36);
          ctx.fillStyle = color;
          ctx.fillRect(10, y - 4, 62, 10);
          ctx.fillStyle = '#ffd23f';
          ctx.fillRect(34, y + 16, 12, 12);
          continue;
        }
        if (sea) {
          // 渔村小屋：木头墙、蓝屋顶、晾着的渔网
          ctx.fillStyle = '#c99a6a';
          ctx.fillRect(18, y + 8, 46, 30);
          ctx.strokeStyle = '#8a6a4a';
          ctx.lineWidth = 2;
          ctx.strokeRect(18, y + 8, 46, 30);
          for (let r = 1; r < 3; r++) {
            ctx.beginPath();
            ctx.moveTo(18, y + 8 + r * 10);
            ctx.lineTo(64, y + 8 + r * 10);
            ctx.stroke();
          }
          ctx.fillStyle = ['#4a8ad8', '#2a5a9a', '#5ab8c8', '#4a8ad8'][i];
          ctx.beginPath();
          ctx.moveTo(12, y + 10);
          ctx.lineTo(41, y - 12);
          ctx.lineTo(70, y + 10);
          ctx.fill();
          ctx.fillStyle = '#ffe28a';
          ctx.fillRect(35, y + 16, 12, 10);
          ctx.strokeStyle = 'rgba(120,90,60,0.6)';
          ctx.lineWidth = 1;
          for (let r = 0; r < 4; r++) {
            ctx.beginPath();
            ctx.moveTo(70 + r * 4, y + 12);
            ctx.lineTo(70 + r * 4, y + 36);
            ctx.moveTo(70, y + 14 + r * 6);
            ctx.lineTo(84, y + 14 + r * 6);
            ctx.stroke();
          }
          continue;
        }
        if (cloud) {
          // 云上小屋：坐在一朵云上
          S.ellipse(ctx, 41, y + 42, 34, 10, '#ffffff');
          S.ellipse(ctx, 22, y + 38, 14, 9, '#ffffff');
          S.ellipse(ctx, 60, y + 38, 14, 9, '#ffffff');
          ctx.fillStyle = '#fff6e6';
          ctx.fillRect(20, y + 8, 42, 28);
          ctx.strokeStyle = '#c9b8a0';
          ctx.lineWidth = 2;
          ctx.strokeRect(20, y + 8, 42, 28);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(14, y + 10);
          ctx.lineTo(41, y - 14);
          ctx.lineTo(68, y + 10);
          ctx.fill();
          ctx.fillStyle = '#7ab8ff';
          ctx.fillRect(35, y + 16, 12, 10);
          continue;
        }
        if (snow) {
          // 冰屋
          ctx.fillStyle = '#f7fbff';
          ctx.beginPath();
          ctx.ellipse(41, y + 36, 32, 30, 0, Math.PI, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#9fb6cc';
          ctx.lineWidth = 2;
          ctx.stroke();
          for (let r = 0; r < 3; r++) {
            ctx.beginPath();
            ctx.moveTo(14 + r * 4, y + 26 - r * 9);
            ctx.lineTo(68 - r * 4, y + 26 - r * 9);
            ctx.stroke();
          }
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.ellipse(41, y + 36, 9, 12, 0, Math.PI, Math.PI * 2);
          ctx.fill();
          continue;
        }
        if (swamp) {
          ctx.strokeStyle = '#5b3c2a';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(20, y + 30);
          ctx.lineTo(20, y + 48);
          ctx.moveTo(62, y + 30);
          ctx.lineTo(62, y + 48);
          ctx.stroke();
          ctx.fillStyle = '#a07a52';
          ctx.fillRect(14, y + 4, 54, 28);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(8, y + 6);
          ctx.lineTo(41, y - 18);
          ctx.lineTo(74, y + 6);
          ctx.fill();
          ctx.fillStyle = '#ffe28a';
          ctx.fillRect(34, y + 12, 12, 10);
          continue;
        }
        if (desert) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(8, y + 40);
          ctx.lineTo(41, y - 18);
          ctx.lineTo(74, y + 40);
          ctx.fill();
          ctx.fillStyle = '#fff2dc';
          ctx.beginPath();
          ctx.moveTo(34, y + 40);
          ctx.lineTo(41, y + 12);
          ctx.lineTo(48, y + 40);
          ctx.fill();
          continue;
        }
        ctx.fillStyle = '#f6e7c8';
        ctx.fillRect(14, y, 54, 40);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(8, y);
        ctx.lineTo(41, y - 26);
        ctx.lineTo(74, y);
        ctx.fill();
        ctx.fillStyle = '#8a5a3c';
        ctx.fillRect(34, y + 18, 12, 22);
      }
    }

    drawWall(ratio) {
      if (this.scene && !this.scene.none) return this.drawWallArt(ratio);
      const ctx = this.ctx;
      const x0 = C.wallX - 64;
      const top = C.fieldTop - 28;
      const bottom = C.fieldBottom + 10;
      const stone = ratio > 0.4 ? '#c9c2b5' : '#b9b0a2';
      // 墙体
      ctx.fillStyle = stone;
      ctx.fillRect(x0, top, 64, bottom - top);
      ctx.strokeStyle = '#8f8676';
      ctx.lineWidth = 2;
      for (let y = top; y < bottom; y += 22) {
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + 64, y);
        ctx.stroke();
        const off = ((y - top) / 22) % 2 ? 0 : 16;
        for (let x = x0 + off; x < x0 + 64; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + 22);
          ctx.stroke();
        }
      }
      // 垛口
      for (let y = top - 4; y < bottom; y += 44) {
        ctx.fillStyle = stone;
        ctx.fillRect(x0 + 50, y, 22, 26);
        ctx.strokeRect(x0 + 50, y, 22, 26);
      }
      ctx.strokeStyle = '#4d463c';
      ctx.lineWidth = 3;
      ctx.strokeRect(x0, top, 64, bottom - top);
      // 裂纹与缺口（设计书 4.3）
      ctx.strokeStyle = '#4d463c';
      ctx.lineWidth = 2;
      const cracks = ratio < 0.7 ? (ratio < 0.4 ? 9 : 5) : 0;
      for (let i = 0; i < cracks; i++) {
        const cx = x0 + 10 + ((i * 23) % 44);
        const cy = top + 40 + ((i * 97) % (bottom - top - 80));
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + 8, cy + 10);
        ctx.lineTo(cx + 2, cy + 20);
        ctx.lineTo(cx + 10, cy + 30);
        ctx.stroke();
      }
      if (ratio < 0.4) {
        ctx.fillStyle = '#7cbf5e';
        for (let i = 0; i < 3; i++) {
          const cy = top + 100 + i * 170;
          ctx.beginPath();
          ctx.moveTo(x0 + 64, cy);
          ctx.lineTo(x0 + 44, cy + 10);
          ctx.lineTo(x0 + 50, cy + 26);
          ctx.lineTo(x0 + 64, cy + 34);
          ctx.fill();
        }
      }
      // 旗帜
      const fx = x0 + 12;
      const fy = top - 50;
      ctx.strokeStyle = '#5b3c2a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx, top);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      const wave = Math.sin(this.t * 4) * 4;
      ctx.fillStyle = ratio < 0.4 ? '#a33' : '#e04848';
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(fx + 20, fy + wave, fx + 38, fy + 6);
      if (ratio < 0.4) ctx.lineTo(fx + 26, fy + 14);
      ctx.quadraticCurveTo(fx + 20, fy + 20 + wave, fx, fy + 22);
      ctx.fill();
      // 城墙的表情（设计书 1.4：城墙会"说话"）
      const ex = x0 + 30;
      const ey = (top + bottom) / 2 + 40;
      ctx.fillStyle = '#4d463c';
      if (ratio > 0.7) {
        S.ellipse(ctx, ex - 9, ey, 3, 4, '#4d463c');
        S.ellipse(ctx, ex + 9, ey, 3, 4, '#4d463c');
        ctx.beginPath();
        ctx.lineWidth = 2;
        ctx.arc(ex, ey + 8, 6, 0.2, Math.PI - 0.2);
        ctx.stroke();
      } else if (ratio > 0.4) {
        S.ellipse(ctx, ex - 9, ey, 3, 3, '#4d463c');
        S.ellipse(ctx, ex + 9, ey, 3, 3, '#4d463c');
        ctx.fillRect(ex - 6, ey + 10, 12, 2.5);
      } else {
        ctx.lineWidth = 2;
        for (const dx of [-9, 9]) {
          ctx.beginPath();
          ctx.moveTo(ex + dx - 3, ey - 3);
          ctx.lineTo(ex + dx + 3, ey + 3);
          ctx.moveTo(ex + dx + 3, ey - 3);
          ctx.lineTo(ex + dx - 3, ey + 3);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(ex, ey + 15, 6, Math.PI + 0.3, -0.3);
        ctx.stroke();
        S.ellipse(ctx, ex + 16, ey - 6, 2.5, 4, '#7fd0ff');
      }
    }

    // 光影手绘的城墙（设计书 54.5）：一块块石头，右侧被夕阳照亮，墙头长着苔藓，挂一盏灯
    // ---------- 城墙（设计书 61.6）：七档破损 + 坍塌 ----------
    wallStageOf(ratio) {
      const cuts = [0.85, 0.7, 0.55, 0.4, 0.25, 0.1];
      let st = 0;
      for (const c of cuts) if (ratio <= c) st++;
      return st;
    }

    // 灯笼挂在墙上的高度（占墙高的比例）：基础墙图画铁架，drawWallDeco 画会晃的灯火
    wallLampYs(h) {
      return [0.1, 0.34, 0.66, 0.9].map((k) => Math.round(h * k));
    }

    // 基础墙图（按场景缓存）：石砌城墙（设计书 102.2）
    //   墙面：一块块大小颜色不同的条石，受光的上沿和右沿有亮边，下沿有暗缝，石面有细小的凿痕和斑点；
    //   墙头：右边一条铺着石板的巡逻道，上面立着带箭孔、压顶石的垛口，垛口在巡逻道上投下影子；
    //   墙脚：加宽的基座；墙头一圈压顶石；几处挂灯笼的铁架；苔藓只长在背光的缝里。
    // 砖格（行高 22、块宽 32、隔行错开半块）和垛口位置（每 44 一个，x 50~72）不变——破损（wallStageArt）沿用同一套。
    wallRes() {
      return Math.max(1, (TD.art && TD.art.RES) || 1);
    }

    wallBase(h) {
      // 城墙缓存也按高清倍率画（设计书 228）：画布物理尺寸 = 逻辑尺寸 × R，贴的时候按逻辑尺寸贴
      const R = this.wallRes();
      const key = this.scene.key + '@' + R;
      if (this.wallBaseArt && this.wallBaseArt.key === key) return this.wallBaseArt.canvas;
      const P = this.scene.palette;
      const A = TD.art;
      const c = document.createElement('canvas');
      c.width = Math.ceil(110 * R);
      c.height = Math.ceil((h + 40) * R);
      const g = c.getContext('2d');
      g.scale(R, R);
      g.translate(0, 30);
      const ox = 20;
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const RR = TD.sprites.roundRect;
      // 1) 墙体底色：左边背光偏冷偏暗，右边受光偏暖
      const body = g.createLinearGradient(ox, 0, ox + 64, 0);
      body.addColorStop(0, '#1d242e');
      body.addColorStop(0.6, '#34404c');
      body.addColorStop(1, '#4a5663');
      g.fillStyle = body;
      g.fillRect(ox, 0, 64, h);
      // 2) 条石
      for (let y = 0, r = 0; y < h; y += 22, r++) {
        const off = r % 2 ? 0 : 16;
        for (let x = ox - 16 + off; x < ox + 64; x += 32) {
          const bx = Math.max(ox, x) + 1.5;
          const bw = Math.min(ox + 64, x + 32) - bx - 1.5;
          if (bw <= 2) continue;
          const lit = (bx - ox) / 64;
          const v = 40 + Math.floor(rnd() * 24) + lit * 26;
          const warm = rnd() < 0.3 ? 5 : 0;
          const bg = g.createLinearGradient(0, y, 0, y + 20);
          bg.addColorStop(0, `rgb(${v + warm + 6},${v + 8},${v + 17})`);
          bg.addColorStop(1, `rgb(${v + warm - 8},${v - 2},${v + 6})`);
          g.fillStyle = bg;
          RR(g, bx, y + 1.5, bw, 19, 3.5);
          g.fill();
          // 下沿的暗缝和左沿的暗边（背光）
          g.strokeStyle = 'rgba(4,7,12,0.5)';
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(bx + 2, y + 20.2);
          g.lineTo(bx + bw - 2, y + 20.2);
          g.stroke();
          // 上沿和右沿的亮边（光从右上来）
          g.strokeStyle = A.rgba(P.rim, 0.3 + lit * 0.32);
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(bx + 3, y + 2.4);
          g.lineTo(bx + bw - 2, y + 2.4);
          g.lineTo(bx + bw - 1, y + 13);
          g.stroke();
          // 凿痕和斑点
          for (let k = 0; k < 4; k++) {
            g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.16)';
            g.fillRect(bx + 3 + rnd() * (bw - 7), y + 4 + rnd() * 13, 1 + rnd() * 1.6, 1 + rnd() * 1.2);
          }
          if (rnd() < 0.22) {
            g.strokeStyle = 'rgba(0,0,0,0.16)';
            g.lineWidth = 0.9;
            g.beginPath();
            const sx = bx + 4 + rnd() * (bw - 10);
            g.moveTo(sx, y + 5);
            g.lineTo(sx + 3 + rnd() * 3, y + 10 + rnd() * 3);
            g.stroke();
          }
        }
      }
      // 3) 墙头巡逻道（右边一条）：石板 + 靠墙面一侧的暗沟（女墙的内侧阴影）
      const bandX = ox + 42;
      const bg2 = g.createLinearGradient(bandX, 0, ox + 64, 0);
      bg2.addColorStop(0, '#3a4450');
      bg2.addColorStop(0.5, '#5a6672');
      bg2.addColorStop(1, '#6c7986');
      g.fillStyle = bg2;
      g.fillRect(bandX, 0, 22, h);
      g.strokeStyle = 'rgba(8,12,18,0.4)';
      g.lineWidth = 1;
      for (let y = 8; y < h; y += 15) {
        g.beginPath();
        g.moveTo(bandX, y);
        g.lineTo(ox + 64, y);
        g.stroke();
        g.beginPath();
        const jx = bandX + 5 + ((y * 7) % 11);
        g.moveTo(jx, y);
        g.lineTo(jx, y + 15);
        g.stroke();
      }
      const gut = g.createLinearGradient(bandX - 5, 0, bandX + 6, 0);
      gut.addColorStop(0, 'rgba(0,0,0,0)');
      gut.addColorStop(0.5, 'rgba(2,4,8,0.55)');
      gut.addColorStop(1, 'rgba(2,4,8,0)');
      g.fillStyle = gut;
      g.fillRect(bandX - 5, 0, 11, h);
      g.strokeStyle = A.rgba(P.rim, 0.5);
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(ox + 63.5, 0);
      g.lineTo(ox + 63.5, h);
      g.stroke();
      // 4) 垛口：投影 → 本体 → 压顶石 → 箭孔 → 受光的右沿
      for (let y = -4; y < h; y += 44) {
        const sh = g.createLinearGradient(ox + 34, 0, ox + 52, 0);
        sh.addColorStop(0, 'rgba(0,0,0,0)');
        sh.addColorStop(1, 'rgba(0,0,0,0.42)');
        g.fillStyle = sh;
        g.fillRect(ox + 34, y + 6, 18, 24);
        const mg = g.createLinearGradient(ox + 50, 0, ox + 72, 0);
        mg.addColorStop(0, '#3a4550');
        mg.addColorStop(0.6, '#59656f');
        mg.addColorStop(1, '#75828f');
        g.fillStyle = mg;
        RR(g, ox + 50, y, 22, 26, 3);
        g.fill();
        g.strokeStyle = 'rgba(5,8,14,0.55)';
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(ox + 52, y + 25.4);
        g.lineTo(ox + 70, y + 25.4);
        g.stroke();
        // 压顶石：比垛口宽一点的一整块
        const cg = g.createLinearGradient(0, y - 3, 0, y + 5);
        cg.addColorStop(0, '#8c99a6');
        cg.addColorStop(1, '#5e6a76');
        g.fillStyle = cg;
        RR(g, ox + 48.5, y - 3, 25, 7, 2.5);
        g.fill();
        g.strokeStyle = A.rgba(P.rim, 0.7);
        g.lineWidth = 1.3;
        g.beginPath();
        g.moveTo(ox + 51, y - 2.4);
        g.lineTo(ox + 71, y - 2.4);
        g.stroke();
        // 箭孔
        g.fillStyle = 'rgba(3,5,10,0.9)';
        RR(g, ox + 59, y + 9, 4, 12, 2);
        g.fill();
        g.fillStyle = 'rgba(255,200,120,0.12)';
        g.fillRect(ox + 61.5, y + 10, 1, 10);
        // 受光的右沿
        g.strokeStyle = A.rgba(P.rim, 0.55);
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(ox + 71.4, y + 4);
        g.lineTo(ox + 71.4, y + 22);
        g.stroke();
        // 压顶石上的一小撮苔藓
        if (rnd() < 0.55) {
          g.fillStyle = '#2d5a2c';
          g.beginPath();
          g.ellipse(ox + 54 + rnd() * 10, y - 2, 6, 2.6, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = 'rgba(160,215,110,0.5)';
          g.beginPath();
          g.ellipse(ox + 56 + rnd() * 10, y - 3, 3.2, 1.2, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      // 5) 外沿（最左边）的收边：一道深色的线 + 细细的亮边，让墙有个干净的轮廓
      g.strokeStyle = 'rgba(2,4,8,0.75)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(ox + 0.5, 0);
      g.lineTo(ox + 0.5, h);
      g.stroke();
      g.strokeStyle = 'rgba(190,205,225,0.18)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(ox + 2.5, 0);
      g.lineTo(ox + 2.5, h);
      g.stroke();
      // 6) 墙头的一圈压顶石（顶端）和墙脚的基座（底端）
      const top = g.createLinearGradient(0, -14, 0, 0);
      top.addColorStop(0, '#7b8895');
      top.addColorStop(1, '#4c5763');
      g.fillStyle = top;
      RR(g, ox - 5, -13, 82, 12, 3);
      g.fill();
      g.strokeStyle = A.rgba(P.rim, 0.6);
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(ox - 2, -12.4);
      g.lineTo(ox + 74, -12.4);
      g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(ox - 5, -2, 82, 3);
      const foot = g.createLinearGradient(0, h - 18, 0, h);
      foot.addColorStop(0, '#2a323c');
      foot.addColorStop(1, '#12171e');
      g.fillStyle = foot;
      RR(g, ox - 5, h - 18, 82, 18, 3);
      g.fill();
      g.strokeStyle = 'rgba(190,205,225,0.28)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(ox - 3, h - 17);
      g.lineTo(ox + 74, h - 17);
      g.stroke();
      for (let x = ox - 5 + 14; x < ox + 77; x += 20 + ((x * 3) % 7)) {
        g.strokeStyle = 'rgba(0,0,0,0.4)';
        g.beginPath();
        g.moveTo(x, h - 17);
        g.lineTo(x, h);
        g.stroke();
      }
      // 7) 灯笼的铁架（灯本身是会晃的，由 drawWallDeco 画）
      for (const ly of this.wallLampYs(h)) {
        g.strokeStyle = '#1a1d24';
        g.lineWidth = 2.6;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(ox + 40, ly);
        g.lineTo(ox + 52, ly);
        g.lineTo(ox + 52, ly + 5);
        g.stroke();
        g.strokeStyle = 'rgba(190,205,225,0.35)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(ox + 40, ly - 1);
        g.lineTo(ox + 52, ly - 1);
        g.stroke();
      }
      // 8) 苔藓：只长在背光的石缝里，一小团一小团
      g.fillStyle = 'rgba(36,74,38,0.85)';
      for (let y = 30; y < h; y += 56 + rnd() * 50) {
        const mx = ox + 3 + rnd() * 30;
        g.beginPath();
        g.ellipse(mx, y, 8 + rnd() * 7, 3.6, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(120,180,90,0.35)';
        g.beginPath();
        g.ellipse(mx + 2, y - 1.5, 4 + rnd() * 3, 1.5, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(36,74,38,0.85)';
      }
      this.wallBaseArt = { key, canvas: c };
      return c;
    }

    // 某一档的城墙：基础墙图 + 这一档累计的破损（按场景 + 档缓存）
    wallStageArt(stage, h) {
      this.wallStages = this.wallStages || new Map();
      const R = this.wallRes();
      const key = this.scene.key + ':' + stage + '@' + R;
      const hit = this.wallStages.get(key);
      if (hit) return hit;
      const base = this.wallBase(h);
      const c = document.createElement('canvas');
      c.width = base.width;
      c.height = base.height;
      const g = c.getContext('2d');
      g.drawImage(base, 0, 0);
      g.scale(R, R);
      g.translate(0, 30);
      const ox = 20;
      let seed = 4242;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const holes = [];
      const crenels = [];
      for (let y = -4, k = 0; y < h; y += 44, k++) crenels.push(y);
      // 每档累计多少：裂纹 / 缺砖 / 崩角的砖 / 烧焦的撞击痕 / 缺角垛口 / 塌掉的垛口 / 大洞（几块砖掉光）
      const CRACKS = [0, 4, 9, 15, 22, 30, 40][stage];
      const BRICKS = 0; // 不画掉砖的洞：破得越厉害，裂纹越多越密
      const CHIPB = [0, 3, 6, 10, 15, 20, 28][stage];
      const SCARS = [0, 0, 2, 3, 4, 5, 6][stage];
      const CHIPS = [0, 2, 4, 5, 6, 6, 6][stage];
      const GONE = [0, 0, 0, 1, 3, 5, 7][stage];
      const BREACH = 0;
      const order = crenels.map((_, i) => i).sort((p, q) => ((p * 7919) % 31) - ((q * 7919) % 31));
      // 砖格（和基础墙图里画的一致）：破损都沿着砖和砖缝来，看起来才是砖墙被打坏
      const bricks = [];
      for (let y = 0, r = 0; y < h; y += 22, r++) {
        const off = r % 2 ? 0 : 16;
        for (let x = ox - 16 + off; x < ox + 64; x += 32) {
          const bx = Math.max(ox, x) + 1.5;
          const bw = Math.min(ox + 64, x + 32) - bx - 1.5;
          if (bw > 6) bricks.push({ x: bx, y: y + 1.5, w: bw, h: 19, r });
        }
      }
      const pickBricks = (n, seedOffset) => {
        const idx = bricks.map((_, i) => i).sort((p, q) => ((p * 7919 + seedOffset) % 97) - ((q * 7919 + seedOffset) % 97));
        return idx.slice(0, n).map((i) => bricks[i]);
      };
      const gone = new Set();
      const jit = (v) => (rnd() - 0.5) * v;
      // 一块砖的凹坑（砖掉了）：边缘参差，顶部和右侧有阴影（光从右上来），底边一道亮的砖沿
      const socketPath = (b) => {
        // 十二个点沿砖的边走一圈，每个点往外 / 往里抖一抖：边缘参差不齐，不像一个整整齐齐的框
        const pts = [];
        const P0 = [[0, 0], [0.33, 0], [0.66, 0], [1, 0], [1, 0.5], [1, 1], [0.66, 1], [0.33, 1], [0, 1], [0, 0.5]];
        for (const [u, v] of P0) {
          const edge = u === 0 || u === 1 || v === 0 || v === 1;
          const corner = (u === 0 || u === 1) && (v === 0 || v === 1);
          const k = corner ? 3.6 : 2.2;
          pts.push([b.x + u * b.w + (u === 0 ? 1 : u === 1 ? -1 : 0) * rnd() * k + (edge && !corner ? jit(1.5) : 0), b.y + v * b.h + (v === 0 ? 1 : v === 1 ? -1 : 0) * rnd() * k + jit(1.6)]);
        }
        return () => {
          g.beginPath();
          pts.forEach(([px, py], j) => (j ? g.lineTo(px, py) : g.moveTo(px, py)));
          g.closePath();
        };
      };
      const paintSocket = (b, depth, tint) => {
        const path = socketPath(b);
        path();
        const sg = g.createLinearGradient(0, b.y, 0, b.y + b.h);
        sg.addColorStop(0, tint ? '#120a0c' : '#1a212a');
        sg.addColorStop(1, tint ? '#24141a' : '#2c3541');
        g.fillStyle = sg;
        g.fill();
        g.save();
        path();
        g.clip();
        // 里面的内墙：一道浅浅的砖缝，越深越暗
        g.strokeStyle = 'rgba(120,135,160,0.07)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(b.x, b.y + b.h * 0.55);
        g.lineTo(b.x + b.w, b.y + b.h * 0.5);
        g.stroke();
        // 顶部和右侧挡住了光：往里投下的阴影
        g.translate(-2.8, 2.8);
        g.beginPath();
        g.rect(b.x - 20, b.y - 20, b.w + 40, b.h + 40);
        path();
        g.fillStyle = `rgba(2,4,8,${0.5 + depth * 0.2})`;
        g.fill('evenodd');
        g.restore();
        // 底边：被光照到的砖沿
        g.strokeStyle = 'rgba(165,180,205,0.38)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(b.x + 1, b.y + b.h + 0.8);
        g.lineTo(b.x + b.w - 1, b.y + b.h + 0.8);
        g.stroke();
        return path;
      };
      // 散落的碎砖块：四边形 + 受光的一条亮边
      const shard = (sx, sy, sz) => {
        const v = 52 + Math.floor(rnd() * 24);
        const pts = [[sx, sy], [sx + sz * (0.8 + rnd() * 0.5), sy - sz * 0.15 * rnd()], [sx + sz * (0.7 + rnd() * 0.5), sy + sz * (0.5 + rnd() * 0.3)], [sx + sz * 0.1, sy + sz * (0.6 + rnd() * 0.3)]];
        g.fillStyle = `rgb(${v - 6},${v + 2},${v + 12})`;
        g.beginPath();
        pts.forEach(([px, py], j) => (j ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(190,205,225,0.45)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        g.lineTo(pts[1][0], pts[1][1]);
        g.lineTo(pts[2][0], pts[2][1]);
        g.stroke();
        g.fillStyle = 'rgba(0,0,0,0.28)';
        g.beginPath();
        g.ellipse(sx + sz * 0.5, sy + sz * 0.85, sz * 0.7, sz * 0.18, 0, 0, Math.PI * 2);
        g.fill();
      };

      // 1) 撞击痕：烧焦的一团烟灰，周围几道放射状的细裂纹
      for (const b of pickBricks(SCARS, 11)) {
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        const sg = g.createRadialGradient(cx, cy, 1, cx, cy, 22);
        sg.addColorStop(0, 'rgba(6,8,12,0.55)');
        sg.addColorStop(0.6, 'rgba(6,8,12,0.22)');
        sg.addColorStop(1, 'rgba(6,8,12,0)');
        g.fillStyle = sg;
        g.fillRect(cx - 24, cy - 24, 48, 48);
        g.lineCap = 'round';
        for (let k = 0; k < 5; k++) {
          const q = rnd() * Math.PI * 2;
          const l = 5 + rnd() * 8;
          g.strokeStyle = 'rgba(8,11,18,0.7)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(cx + Math.cos(q) * 3, cy + Math.sin(q) * 3);
          g.lineTo(cx + Math.cos(q) * (3 + l * 0.5) + jit(2), cy + Math.sin(q) * (3 + l * 0.5) + jit(2));
          g.lineTo(cx + Math.cos(q) * (3 + l) + jit(3), cy + Math.sin(q) * (3 + l) + jit(3));
          g.stroke();
        }
      }
      // 2) 崩了角的砖：角上缺一小块，露出里面的暗处和一道新鲜的断面
      for (const b of pickBricks(CHIPB, 29)) {
        const right = rnd() < 0.5;
        const top = rnd() < 0.55;
        const sz = 3 + rnd() * 4;
        const x0 = right ? b.x + b.w : b.x;
        const y0 = top ? b.y : b.y + b.h;
        const dx = right ? -1 : 1;
        const dy = top ? 1 : -1;
        g.fillStyle = '#10151c';
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x0 + dx * sz * (1 + rnd() * 0.5), y0);
        g.lineTo(x0 + dx * sz * 0.4, y0 + dy * sz * 0.5);
        g.lineTo(x0, y0 + dy * sz * (1 + rnd() * 0.5));
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(180,195,215,0.4)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x0 + dx * sz * 1.1, y0 + dy * 0.5);
        g.lineTo(x0 + dx * sz * 0.4, y0 + dy * sz * 0.5);
        g.lineTo(x0 + dx * 0.5, y0 + dy * sz * 1.1);
        g.stroke();
      }
      // 3) 缺砖：整块掉了，留下一个有深度的凹坑，坑口下面散着碎砖
      for (const b of pickBricks(BRICKS, 53)) {
        gone.add(b);
        paintSocket(b, 0, false);
        if (rnd() < 0.5) shard(b.x + rnd() * b.w * 0.5, b.y + b.h + 1, 4 + rnd() * 3);
      }
      // 4) 裂纹：顺着砖缝走（横一段、竖一段），偶尔斜着劈穿一块砖；越往下越细，旁边有一道受光的亮边
      const crack = (x, y, steps, w0) => {
        const pts = [[x, y]];
        let q = Math.PI / 2 + jit(0.8);
        for (let k = 0; k < steps; k++) {
          // 大体向下，一路左右折；偶尔顺着砖缝横着走一小段
          q += jit(1.3);
          q = Math.max(0.35, Math.min(Math.PI - 0.35, q));
          const l = 5 + rnd() * 9;
          x += Math.cos(q) * l;
          y += Math.sin(q) * l;
          if (rnd() < 0.2) x += (rnd() < 0.5 ? -1 : 1) * (3 + rnd() * 6);
          x = Math.max(ox + 2, Math.min(ox + 62, x));
          pts.push([x, y]);
        }
        for (const [col, dx, dy, ww] of [['rgba(175,190,212,0.28)', 1, 0.8, 1], ['rgba(9,12,19,0.78)', 0, 0, 1.3]]) {
          g.strokeStyle = col;
          g.lineJoin = 'round';
          g.lineCap = 'round';
          for (let k = 1; k < pts.length; k++) {
            g.lineWidth = Math.max(0.6, w0 * ww * (1 - k / (pts.length + 1)));
            g.beginPath();
            g.moveTo(pts[k - 1][0] + dx, pts[k - 1][1] + dy);
            g.lineTo(pts[k][0] + dx, pts[k][1] + dy);
            g.stroke();
          }
        }
        // 裂缝尽头的水渍 / 灰
        const [ex, ey] = pts[pts.length - 1];
        const wg = g.createRadialGradient(ex, ey + 4, 0, ex, ey + 4, 9);
        wg.addColorStop(0, 'rgba(5,8,12,0.22)');
        wg.addColorStop(1, 'rgba(5,8,12,0)');
        g.fillStyle = wg;
        g.fillRect(ex - 10, ey - 6, 20, 22);
        return pts;
      };
      // 裂纹的起点沿墙高均匀撒开（黄金比例错开），越破裂纹越多越长、越粗，还会分叉；最后两档裂缝里透出暗红的光
      const cracks = [];
      for (let i = 0; i < CRACKS; i++) {
        const y = 10 + ((i * 0.6180339 + 0.13) % 1) * (h - 50);
        const steps = 3 + Math.floor(rnd() * (3 + stage));
        cracks.push(crack(ox + 4 + rnd() * 56, y, steps, 1.3 + stage * 0.22));
      }
      for (const pts of cracks) {
        if (pts.length > 2 && rnd() < 0.35 + stage * 0.08) crack(pts[1][0], pts[1][1], 2 + Math.floor(rnd() * 3), 1 + stage * 0.12);
        if (pts.length > 3 && stage >= 3 && rnd() < 0.5) crack(pts[2][0], pts[2][1], 2 + Math.floor(rnd() * 2), 0.9 + stage * 0.1);
      }
      if (stage >= 5) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.lineCap = 'round';
        g.lineJoin = 'round';
        for (const pts of cracks) {
          g.strokeStyle = stage >= 6 ? 'rgba(255,90,40,0.13)' : 'rgba(255,90,40,0.07)';
          g.lineWidth = 3.2;
          g.beginPath();
          pts.forEach(([px, py], j) => (j ? g.lineTo(px, py) : g.moveTo(px, py)));
          g.stroke();
        }
        g.restore();
      }
      // 5) 大洞：一簇砖掉光，里面是深处的暗红；洞口参差，洞口下面堆着碎砖
      for (let i = 0; i < BREACH; i++) {
        const row = 3 + ((i * 5 + 2) % Math.max(4, Math.floor(h / 22) - 6));
        const anchor = bricks.filter((b) => b.r === row)[i % 2];
        if (!anchor) continue;
        const cluster = [anchor];
        for (const b of bricks) {
          if (b === anchor || cluster.length >= 4 + (stage >= 5 ? 1 : 0)) continue;
          const sameRowNext = b.r === anchor.r && Math.abs(b.x - (anchor.x + anchor.w)) < 6;
          const adj = Math.abs(b.r - anchor.r) === 1 && b.x < anchor.x + anchor.w && b.x + b.w > anchor.x;
          if ((sameRowNext || adj) && rnd() < 0.8) cluster.push(b);
        }
        const paths = cluster.map((b) => paintSocket(b, 1, true));
        const cx = cluster.reduce((a, b) => a + b.x + b.w / 2, 0) / cluster.length;
        const cy = cluster.reduce((a, b) => a + b.y + b.h / 2, 0) / cluster.length;
        const r = 16 + cluster.length * 3;
        // 洞里透出的暗红光（只画在洞里）
        g.save();
        g.beginPath();
        for (const b of cluster) g.rect(b.x, b.y, b.w, b.h);
        g.clip();
        const hg = g.createRadialGradient(cx, cy, 1, cx, cy, r);
        hg.addColorStop(0, 'rgba(120,34,22,0.65)');
        hg.addColorStop(0.6, 'rgba(60,16,14,0.35)');
        hg.addColorStop(1, 'rgba(20,8,10,0)');
        g.fillStyle = hg;
        g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.restore();
        for (const b of cluster) gone.add(b);
        // 洞口的碎砖
        const lowest = Math.max(...cluster.map((b) => b.y + b.h));
        for (let k = 0; k < 3 + cluster.length; k++) shard(cx - 18 + rnd() * 36, lowest + 1 + rnd() * 6, 4 + rnd() * 4);
        holes.push([cx, cy, r]);
      }
      // 6) 垛口：先崩角（边缘参差、露出断面），再整块塌掉只剩一截参差的断茬
      for (let i = 0; i < CHIPS; i++) {
        const y = crenels[order[i % crenels.length]];
        const w1 = 7 + rnd() * 6;
        const h1 = 8 + rnd() * 8;
        g.save();
        g.globalCompositeOperation = 'destination-out';
        g.beginPath();
        g.moveTo(ox + 73, y + 1);
        g.lineTo(ox + 72 - w1, y + 1);
        g.lineTo(ox + 72 - w1 * 0.6, y + 2 + h1 * 0.4);
        g.lineTo(ox + 72 - w1 * 0.25, y + 3 + h1 * 0.55);
        g.lineTo(ox + 72, y + 4 + h1);
        g.closePath();
        g.fill();
        g.restore();
        g.strokeStyle = 'rgba(185,200,222,0.5)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(ox + 72 - w1, y + 2);
        g.lineTo(ox + 72 - w1 * 0.6, y + 3 + h1 * 0.4);
        g.lineTo(ox + 72 - w1 * 0.25, y + 4 + h1 * 0.55);
        g.lineTo(ox + 71.5, y + 5 + h1);
        g.stroke();
      }
      for (let i = 0; i < GONE; i++) {
        const y = crenels[order[i % crenels.length]];
        g.save();
        g.globalCompositeOperation = 'destination-out';
        g.fillRect(ox + 54, y - 8, 22, 28);
        g.restore();
        // 断茬：参差的几块石头，顶面受光
        const sg = g.createLinearGradient(0, y + 12, 0, y + 27);
        sg.addColorStop(0, '#4a5560');
        sg.addColorStop(1, '#2c353f');
        g.fillStyle = sg;
        g.beginPath();
        g.moveTo(ox + 52, y + 27);
        g.lineTo(ox + 52, y + 19);
        g.lineTo(ox + 56, y + 16 + rnd() * 3);
        g.lineTo(ox + 60, y + 20);
        g.lineTo(ox + 64, y + 14 + rnd() * 3);
        g.lineTo(ox + 68, y + 18);
        g.lineTo(ox + 72, y + 16 + rnd() * 4);
        g.lineTo(ox + 72, y + 27);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(190,205,225,0.45)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(ox + 52, y + 19);
        g.lineTo(ox + 56, y + 17);
        g.lineTo(ox + 60, y + 20.5);
        g.lineTo(ox + 64, y + 15);
        g.lineTo(ox + 68, y + 18.5);
        g.stroke();
        shard(ox + 70 + rnd() * 3, y + 24, 3 + rnd() * 2);
      }
      // 7) 洞口上方的烟熏：柔和的黑色烟痕，往上渐渐散开
      for (const [hx, hy, r] of holes) {
        g.save();
        g.translate(hx, hy - r * 1.1);
        g.scale(0.55, 1);
        const sg = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.7);
        sg.addColorStop(0, 'rgba(0,0,0,0.38)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = sg;
        g.beginPath();
        g.arc(0, 0, r * 1.7, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      // 8) 墙脚的碎石堆：碎砖块，越破越多
      const pile = [0, 0, 2, 5, 8, 12, 16][stage];
      for (let i = 0; i < pile; i++) shard(ox - 10 + rnd() * 88, h + 2 - rnd() * 5, 4 + rnd() * 6);
      const art = { canvas: c, holes, w: c.width / R, h: c.height / R, res: R };
      if (this.wallStages.size > 16) this.wallStages.clear();
      this.wallStages.set(key, art);
      return art;
    }

    drawWallArt(ratio) {
      const ctx = this.ctx;
      const x0 = C.wallX - 64;
      const top = C.fieldTop - 28;
      const bottom = C.fieldBottom + 10;
      const h = bottom - top;
      const stage = this.wallStageOf(ratio);
      // 升档：一块墙皮砸下来（设计书 61.6）
      if (this.wallStage !== undefined && stage > this.wallStage && !this.collapse) this.wallBreak(stage, h, top);
      this.wallStage = stage;
      if (this.collapse) return this.drawWallCollapse(stage, h, top, x0);
      const art = this.wallStageArt(stage, h);
      ctx.save();
      // 摇摇欲坠：最后两档墙体微微歪斜、颤抖
      if (stage >= 5) {
        const tilt = (stage === 5 ? 0.012 : 0.024) + Math.sin(this.t * 17) * 0.0016;
        ctx.translate(x0 + 30, bottom);
        ctx.rotate(tilt);
        ctx.translate(-(x0 + 30), -bottom);
      }
      ctx.drawImage(art.canvas, x0 - 20, top - 30, art.w, art.h);
      ctx.restore();
      // 大洞里的暗红光会闪，往外冒烟和火星
      const dt = this.lastDt || 0.016;
      art.holes.forEach(([hx, hy, r], i) => {
        const fl = 0.55 + Math.sin(this.t * 7 + i * 2.1) * 0.25 + Math.sin(this.t * 19 + i) * 0.1;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        TD.art.drawGlow(ctx, x0 - 20 + hx, top - 30 + 30 + hy, r * 1.6, '#ff5a2a', 0.38 * fl);
        ctx.restore();
        if (stage >= 5 && this.vfx && Math.random() < dt * 5) {
          const wx = x0 - 20 + hx + 20;
          const wy = top + hy;
          this.vfx.spawn(1, () => ({ kind: 'smoke', x: wx, y: wy, vx: -8 + Math.random() * 6, vy: -28 - Math.random() * 18, life: 1.4, r: 10 + Math.random() * 8, color: '#5a5a62' }));
          if (stage >= 6) this.vfx.spawn(1, () => ({ kind: 'ember', x: wx, y: wy, vx: Math.random() * 50, vy: -50 - Math.random() * 60, g: 120, life: 0.8, r: 1.6, color: '#ff9a4a' }));
        }
      });
      // 破损的墙一直在掉灰和小石子
      if (stage >= 2 && this.vfx && Math.random() < dt * (stage - 1) * 1.6) {
        const wx = x0 + 6 + Math.random() * 56;
        const wy = top + 20 + Math.random() * (h - 60);
        this.vfx.spawn(1, () => ({ kind: 'smoke', x: wx, y: wy, vx: (Math.random() - 0.5) * 6, vy: 18 + Math.random() * 20, life: 0.9, r: 3 + Math.random() * 3, color: '#8a8a92' }));
      }
      this.drawWallDeco(ratio, stage, x0, top, h);
      this.drawWallFace(ratio, x0, top, bottom);
      this.drawWallBastion(x0, top, bottom, stage);
    }

    // 英雄站立的突出箭楼平台：石砌挑梁 + 橡木甲板 + 箭筒桶，让英雄稳稳站在城垛战台上而非贴在垂直砖墙侧边
    drawWallBastion(x0, top, bottom, stage) {
      const ctx = this.ctx;
      const P = this.scene && this.scene.palette;
      const A = TD.art;
      const hy = (this.battle ? this.battle.heroY : (C.fieldTop + C.fieldBottom) / 2) - 6;
      const px = C.heroX - 30;
      const pw = 68;
      const py = hy + 1;
      ctx.save();
      // 平台下方的墙面投影
      const sh = ctx.createLinearGradient(0, py + 12, 0, py + 44);
      sh.addColorStop(0, 'rgba(2,5,12,0.62)');
      sh.addColorStop(1, 'rgba(2,5,12,0)');
      ctx.fillStyle = sh;
      ctx.fillRect(px + 2, py + 12, pw - 2, 32);
      // 石砌挑梁（三个厚重托架，承托箭楼台面）
      for (const bx of [px + 7, px + pw * 0.5 - 5, px + pw - 17]) {
        const bg = ctx.createLinearGradient(bx, py + 10, bx + 11, py + 28);
        bg.addColorStop(0, '#5a6674');
        bg.addColorStop(0.55, '#3a4452');
        bg.addColorStop(1, '#1c222c');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(bx, py + 9);
        ctx.lineTo(bx + 11, py + 9);
        ctx.lineTo(bx + 9, py + 23);
        ctx.quadraticCurveTo(bx + 5, py + 28, bx + 2, py + 27);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(8,10,18,0.65)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      // 石质基座横梁
      const stG = ctx.createLinearGradient(px, py + 4, px, py + 14);
      stG.addColorStop(0, '#788696');
      stG.addColorStop(0.5, '#4b5664');
      stG.addColorStop(1, '#262d38');
      ctx.fillStyle = stG;
      S.roundRect(ctx, px - 2, py + 4, pw + 4, 10, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(6,8,16,0.75)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // 铁箍装饰与铆钉
      ctx.fillStyle = '#1b1f29';
      for (const rx of [px + 4, px + pw - 9]) {
        ctx.fillRect(rx, py + 4, 5, 10);
        ctx.fillStyle = '#9aa6b6';
        ctx.fillRect(rx + 1.5, py + 6.5, 2, 2);
        ctx.fillStyle = '#1b1f29';
      }
      // 橡木踏板（带微弱透视感，英雄双脚正好踩在这块板上）
      const dkG = ctx.createLinearGradient(px, py - 4, px, py + 6);
      dkG.addColorStop(0, '#8d623b');
      dkG.addColorStop(0.55, '#684528');
      dkG.addColorStop(1, '#3d2614');
      ctx.fillStyle = dkG;
      ctx.beginPath();
      ctx.moveTo(px + 3, py - 4);
      ctx.lineTo(px + pw - 1, py - 4);
      ctx.lineTo(px + pw + 3, py + 5);
      ctx.lineTo(px - 3, py + 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(18,10,6,0.8)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      // 木板拼缝与受光前沿
      ctx.strokeStyle = 'rgba(28,16,8,0.5)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const sx = px + (pw * i) / 4;
        ctx.beginPath();
        ctx.moveTo(sx, py - 3.5);
        ctx.lineTo(sx + (i - 2) * 0.8, py + 4.5);
        ctx.stroke();
      }
      if (P) {
        ctx.strokeStyle = A.rgba(P.rim, 0.55);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px + 4, py - 3.2);
        ctx.lineTo(px + pw - 2, py - 3.2);
        ctx.stroke();
      }
      // 平台后侧放一只装满羽箭的木箭桶（增加故事感与立体层次）
      if (stage < 5) {
        const bx = px + 6;
        const by = py - 3;
        // 露出的几支箭羽
        for (let i = 0; i < 3; i++) {
          const ax = bx + 2 + i * 3.5;
          ctx.strokeStyle = '#c8a878';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(ax, by - 10);
          ctx.lineTo(ax - 2 + i, by - 21 - (i % 2) * 3);
          ctx.stroke();
          ctx.fillStyle = i === 1 ? '#e85848' : '#f2ece0';
          ctx.beginPath();
          ctx.ellipse(ax - 2 + i, by - 21 - (i % 2) * 3, 1.8, 3.2, -0.15 + i * 0.12, 0, Math.PI * 2);
          ctx.fill();
        }
        const brG = ctx.createLinearGradient(bx, by - 14, bx + 13, by - 14);
        brG.addColorStop(0, '#5a3a20');
        brG.addColorStop(0.5, '#8a5c36');
        brG.addColorStop(1, '#3e2614');
        ctx.fillStyle = brG;
        S.roundRect(ctx, bx, by - 13, 12, 13, 2.5);
        ctx.fill();
        ctx.strokeStyle = '#1d120a';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.fillStyle = '#3a404c';
        ctx.fillRect(bx, by - 10, 12, 2);
        ctx.fillRect(bx, by - 4, 12, 2);
      }
      ctx.restore();
    }

    // 城墙上会动的东西（设计书 102.2）：挂在铁架上的灯笼（火苗晃动、墙越破越闪）和墙头的旗
    drawWallDeco(ratio, stage, x0, top, h) {
      const ctx = this.ctx;
      const A = TD.art;
      const t = this.t;
      this.wallLampYs(h).forEach((ly, i) => {
        // 墙破得厉害时灯火不稳，偶尔熄一下
        let fl = 0.82 + Math.sin(t * 9 + i * 1.7) * 0.12 + Math.sin(t * 23 + i * 3.1) * 0.06;
        if (stage >= 4) fl *= 0.7 + Math.sin(t * 31 + i * 5) * 0.25 + (Math.sin(t * 2.3 + i * 4) > 0.93 ? -0.5 : 0);
        fl = Math.max(0.12, fl);
        const lx = x0 + 52 + Math.sin(t * 1.6 + i) * 0.8;
        const lyy = top + ly + 14;
        // 墙面上一圈暖光
        A.drawGlow(ctx, lx - 8, lyy, 62, '#ffb860', 0.34 * fl);
        A.drawGlow(ctx, lx, lyy, 22, '#ffe2a0', 0.55 * fl, true);
        ctx.save();
        // 吊环
        ctx.strokeStyle = '#1a1d24';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(lx, lyy - 9);
        ctx.lineTo(lx, lyy - 5);
        ctx.stroke();
        // 灯身：铁框 + 玻璃里的火
        S.roundRect(ctx, lx - 5, lyy - 6, 10, 13, 3);
        ctx.fillStyle = `rgba(255,${190 + Math.floor(fl * 40)},110,${0.55 + fl * 0.35})`;
        ctx.fill();
        ctx.strokeStyle = '#1a1d24';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        S.ellipse(ctx, lx, lyy + 1 + Math.sin(t * 14 + i) * 0.6, 2.2, 3.6 * fl, '#fff2c0');
        ctx.fillStyle = '#1a1d24';
        ctx.fillRect(lx - 6, lyy - 8, 12, 2.4);
        ctx.fillRect(lx - 5, lyy + 6.5, 10, 2);
        ctx.restore();
      });
      // 墙面上的两条垂旗（吊在横杆上，随风轻摆）：越破颜色越暗、下摆撕得越碎
      const hurt = ratio < 0.4;
      for (const [k, bx] of [[0.2, x0 + 18], [0.8, x0 + 18]]) {
        const by = top + Math.round(h * k);
        const sway = Math.sin(t * 1.9 + k * 7) * 2.4;
        const BW = 15;
        const BH = 50 - stage * 2;
        ctx.save();
        // 横杆和杆头
        ctx.strokeStyle = '#1a1d24';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx - BW / 2 - 4, by);
        ctx.lineTo(bx + BW / 2 + 4, by);
        ctx.stroke();
        S.ellipse(ctx, bx - BW / 2 - 4, by, 2.2, 2.2, '#e8c050');
        S.ellipse(ctx, bx + BW / 2 + 4, by, 2.2, 2.2, '#e8c050');
        // 旗面：燕尾下摆，下半截摆幅更大
        const x = (u) => sway * u * u;
        ctx.beginPath();
        ctx.moveTo(bx - BW / 2, by + 1);
        ctx.lineTo(bx + BW / 2, by + 1);
        ctx.lineTo(bx + BW / 2 + x(1) * 0.9, by + BH);
        ctx.lineTo(bx + x(1) * 0.9, by + BH - 9 - stage);
        ctx.lineTo(bx - BW / 2 + x(1) * 0.9, by + BH);
        ctx.closePath();
        const fg = ctx.createLinearGradient(bx - BW / 2, 0, bx + BW / 2, 0);
        fg.addColorStop(0, hurt ? '#6a2020' : '#c83a40');
        fg.addColorStop(1, hurt ? '#4a1616' : '#e65a58');
        ctx.fillStyle = fg;
        ctx.fill();
        ctx.strokeStyle = '#3a1414';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // 金边和塔徽
        ctx.strokeStyle = hurt ? '#a8873c' : '#f0cc66';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(bx - BW / 2 + 2, by + 4);
        ctx.lineTo(bx + BW / 2 - 2, by + 4);
        ctx.stroke();
        const ex = bx + x(0.5) * 0.9;
        const ey = by + BH * 0.42;
        ctx.fillStyle = hurt ? '#c9a24a' : '#ffd86a';
        ctx.fillRect(ex - 4.5, ey - 1, 9, 7);
        for (let q = 0; q < 3; q++) ctx.fillRect(ex - 4.5 + q * 3.6, ey - 4, 2.2, 3);
        ctx.restore();
      }
    }

    // 升档的那一下：几块墙皮砸下来，扬起灰尘
    wallBreak(stage, h, top) {
      const x0 = C.wallX - 64;
      this.shake = Math.max(this.shake, 6 + stage);
      for (let i = 0; i < 6 + stage * 2; i++) {
        this.fx.push({ kind: 'rock', x: x0 + 40 + Math.random() * 30, y: top + 40 + Math.random() * (h - 100), vx: 20 + Math.random() * 90, vy: -80 - Math.random() * 100, life: 0.8, age: 0 });
      }
      if (this.vfx) {
        const y = top + 80 + Math.random() * (h - 200);
        this.vfx.spawn(8, () => ({ kind: 'smoke', x: x0 + 40 + Math.random() * 50, y: y + Math.random() * 40, vx: 10 + Math.random() * 30, vy: -20 - Math.random() * 30, life: 1.1, r: 12 + Math.random() * 12, color: '#8a8a92' }));
        this.vfx.fx.push({ kind: 'flare', x: x0 + 50, y, r: 90, color: '#ffb890', life: 0.3, age: 0 });
      }
      if (TD.audio) TD.audio.play('wallBreak');
    }

    // 城墙的脸（设计书 1.4）：暗处发光的一双小眼睛，越破越难过
    drawWallFace(ratio, x0, top, bottom) {
      // 重新建模（设计书 266）：原来是贴在石墙上的一张发光平面笑脸，跟写实的条石不搭。
      // 现在是石头上凿出来的：两个凹进去的眼窝（暗色 + 上沿阴影、下沿受光），窝里亮着一点暖光的眼珠，偶尔眨一下、慢慢左右看；
      // 嘴是刻在石面上的一道槽（暗线 + 下面一条细亮边），不再发光。墙越破，眼珠越红、眼窝越大越歪。
      const ctx = this.ctx;
      const ex = x0 + 30;
      const ey = (top + bottom) / 2 + 40;
      const hurt = ratio <= 0.4;
      const eyeC = hurt ? '#ff9a7a' : '#ffe7a8';
      const t = this.t || 0;
      const rm = this.reduceMotion && this.reduceMotion();
      // 眨眼：每 4.3 秒左右一次，0.14 秒
      const bp = (t + 1.7) % 4.3;
      const blink = rm ? 1 : bp < 0.14 ? Math.abs(bp / 0.07 - 1) : 1;
      const look = rm ? 0 : Math.sin(t * 0.45) * 1.2;
      TD.art.drawGlow(ctx, ex, ey + 1, 20, eyeC, hurt ? 0.22 : 0.16);
      for (const dx of [-9, 9]) {
        const sx = ex + dx;
        const rw = hurt ? 5.2 : 4.6;
        const rh = (ratio > 0.7 ? 5.4 : 4.6) + (hurt && dx > 0 ? 0.8 : 0);
        // 眼窝：暗、上沿更暗（石头挡光）、下沿一条亮边
        const g = ctx.createLinearGradient(sx, ey - rh, sx, ey + rh);
        g.addColorStop(0, 'rgba(12,10,8,0.95)');
        g.addColorStop(1, 'rgba(40,34,28,0.85)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(sx, ey, rw, rh, hurt ? dx * 0.012 : 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,215,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(sx, ey, rw + 0.6, rh + 0.6, 0, 0.25, Math.PI - 0.25);
        ctx.stroke();
        // 眼珠：中心更亮的一点暖光
        const px = sx + look;
        const py = ey + 0.6;
        const pr = 2.4;
        const ph = pr * (ratio > 0.7 ? 1.25 : 1) * blink;
        if (ph > 0.3) {
          const pg = ctx.createRadialGradient(px - 0.5, py - 0.6, 0, px, py, pr * 1.4);
          pg.addColorStop(0, '#fffbe9');
          pg.addColorStop(0.45, eyeC);
          pg.addColorStop(1, TD.art.rgba(eyeC, 0));
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.ellipse(px, py, pr * 1.4, ph * 1.4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // 嘴：刻出来的槽（暗线在上，亮边在下错开 1px）
      const groove = (off, col, w) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (ratio > 0.7) ctx.arc(ex, ey + 8 + off, 6.5, 0.25, Math.PI - 0.25);
        else if (!hurt) {
          ctx.moveTo(ex - 6, ey + 12 + off);
          ctx.quadraticCurveTo(ex, ey + 11 + off, ex + 6, ey + 12.5 + off);
        } else ctx.arc(ex, ey + 17 + off, 6.5, Math.PI + 0.35, -0.35);
        ctx.stroke();
      };
      groove(1, 'rgba(255,240,215,0.22)', 1.4);
      groove(0, 'rgba(18,14,10,0.85)', 2.2);
      ctx.lineCap = 'butt';
    }

    // 坍塌（设计书 61.6）：从中间向两头，一段一段塌下去，扬起尘土，墙脚留下一堆碎石
    drawWallCollapse(stage, h, top, x0) {
      const ctx = this.ctx;
      const c = this.collapse;
      const t = this.t - c.t0;
      const art = this.wallStageArt(Math.max(stage, 5), h);
      const N = 12;
      const bandH = (h + 40) / N;
      const dt = this.lastDt || 0.016;
      // 几次大的震动
      for (const [at, amt] of [[0.45, 14], [0.9, 18], [1.4, 10]]) {
        if (t >= at && !c['s' + at]) {
          c['s' + at] = true;
          if (at === 0.45 && TD.audio) TD.audio.play('wallCollapse');
          this.shake = Math.max(this.shake, amt);
          if (this.vfx) this.vfx.fx.push({ kind: 'flare', x: x0 + 40, y: top + h * (at < 1 ? 0.5 : 0.8), r: 160, color: '#ffc8a0', life: 0.35, age: 0 });
        }
      }
      ctx.save();
      for (let i = 0; i < N; i++) {
        const d = Math.abs(i - (N - 1) / 2) / ((N - 1) / 2);
        const delay = d * 0.55 + ((i * 37) % 7) * 0.012;
        const tau = Math.max(0, t - delay);
        if (tau > 1.8) continue;
        const dir = i % 2 ? 1 : -1;
        const drop = 0.5 * 900 * tau * tau;
        const alpha = tau < 0.9 ? 1 : Math.max(0, 1 - (tau - 0.9) / 0.9);
        const sy = i * bandH;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x0 - 20 + 55, top - 30 + sy + bandH / 2 + drop);
        ctx.rotate(dir * Math.min(0.6, tau * 0.45) * (0.4 + d));
        ctx.translate(dir * tau * 22, 0);
        ctx.drawImage(art.canvas, 0, sy * art.res, art.canvas.width, bandH * art.res, -55, -bandH / 2, art.w, bandH);
        ctx.restore();
        // 每一段刚松动的时候喷一团灰
        if (this.vfx && tau > 0 && tau < 0.12 && Math.random() < 0.7) {
          const wx = x0 + 20 + Math.random() * 60;
          const wy = top + sy + bandH / 2;
          this.vfx.spawn(2, () => ({ kind: 'smoke', x: wx, y: wy, vx: 30 + Math.random() * 90, vy: -30 - Math.random() * 40, life: 1.5, r: 16 + Math.random() * 16, color: '#9a9aa2' }));
          this.fx.push({ kind: 'rock', x: wx, y: wy, vx: 30 + Math.random() * 160, vy: -80 - Math.random() * 140, life: 1.0, age: 0 });
        }
      }
      ctx.restore();
      // 墙脚的碎石堆：随着坍塌越堆越高
      const k = Math.min(1, t / 1.6);
      let seed = 99;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 46; i++) {
        const px = x0 - 14 + rnd() * 120;
        const lift = rnd() * 38 * Math.sin((Math.min(1, (px - x0 + 14) / 120)) * Math.PI);
        const pr = 4 + rnd() * 9;
        if (i / 46 > k) continue;
        ctx.fillStyle = `rgb(${40 + Math.floor(rnd() * 30)},${48 + Math.floor(rnd() * 30)},${58 + Math.floor(rnd() * 30)})`;
        ctx.beginPath();
        ctx.ellipse(px, C.fieldBottom + 12 - lift * k, pr * 1.3, pr * 0.85, rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      // 持续的烟尘
      if (this.vfx && t < 2.4 && Math.random() < dt * 22) {
        const wx = x0 + Math.random() * 110;
        const wy = C.fieldBottom - Math.random() * 90;
        this.vfx.spawn(1, () => ({ kind: 'smoke', x: wx, y: wy, vx: 10 + Math.random() * 40, vy: -20 - Math.random() * 30, life: 1.8, r: 20 + Math.random() * 20, color: '#8a8a92' }));
      }
    }

    drawRangeMarker(b) {
      const ctx = this.ctx;
      const x = C.wallX + b.range;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([8, 10]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, C.fieldTop + 4);
      ctx.lineTo(x, C.fieldBottom - 4);
      ctx.stroke();
      ctx.restore();
    }

    // 冰冻领域 / 冰冻瓶（设计书 60.4）：冷光车道 + 一排长出来的冰晶 + 流动的冷雾 + 飘雪
    drawIceLane(e, y0, h, fade, b) {
      const ctx = this.ctx;
      const freeze = e.type === 'freeze';
      const age = b.time - (e.start || 0);
      const x0 = C.wallX;
      const x1 = C.width;
      ctx.save();
      // 冷光：降低过曝白底，用清透冰蓝渐变保持战场和怪物可读性
      const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
      const ia = (freeze ? 0.24 : 0.16) * fade * (0.55 + 0.45 * (this._iceDense || 1));
      g.addColorStop(0, 'rgba(110,195,255,0)');
      g.addColorStop(0.28, `rgba(120,205,255,${ia * 0.48})`);
      g.addColorStop(0.75, `rgba(155,222,255,${ia})`);
      g.addColorStop(1, 'rgba(140,210,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, x1 - x0, h);
      // 冰面上的裂纹高光
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(195,236,255,${0.28 * fade})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const cx = x0 + 60 + k * 105;
        const cy = y0 + h * (0.72 + ((k * 37) % 20) / 100);
        ctx.moveTo(cx - 30, cy);
        ctx.lineTo(cx, cy - 4);
        ctx.lineTo(cx + 26, cy + 3);
        ctx.moveTo(cx, cy - 4);
        ctx.lineTo(cx + 8, cy - 14);
      }
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      // 冰晶：从城墙往外一根根长出来（更清晰的暗蓝/亮青双切面）
      const n = 14;
      for (let k = 0; k < n; k++) {
        const cx = x0 + 40 + k * ((x1 - x0 - 60) / n) + ((k * 53) % 23);
        const grow = Math.max(0, Math.min(1, (age - k * 0.025) / 0.3)) * fade;
        if (grow <= 0) continue;
        const ch = (freeze ? 32 : 20) * (0.7 + ((k * 29) % 10) / 22) * grow;
        const cw = ch * 0.3;
        const by = y0 + h - 6;
        for (const [dx, sc, lean] of [[0, 1, -0.08], [-cw * 0.9, 0.6, -0.4], [cw * 0.9, 0.55, 0.35]]) {
          ctx.save();
          ctx.translate(cx + dx, by);
          ctx.rotate(lean);
          const hh = ch * sc;
          const ww = cw * sc;
          ctx.fillStyle = `rgba(74,142,208,${0.78 * fade})`;
          ctx.beginPath();
          ctx.moveTo(-ww / 2, 0);
          ctx.lineTo(-ww / 2, -hh * 0.72);
          ctx.lineTo(0, -hh);
          ctx.lineTo(0, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = `rgba(215,244,255,${0.84 * fade})`;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -hh);
          ctx.lineTo(ww / 2, -hh * 0.72);
          ctx.lineTo(ww / 2, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        TD.art.drawGlow(ctx, cx, by - ch * 0.8, ch * 0.65, '#8cd6ff', 0.16 * fade * (this._iceDense || 1), true);
      }
      // 轻柔冷雾（避免多条车道叠加时变成纯白糊块）
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 4; k++) {
        const mx = x0 + ((k * 290 + this.t * (18 + k * 6)) % (x1 - x0 + 200)) - 100;
        TD.art.drawGlow(ctx, mx, y0 + h * 0.65, h * 0.55, '#9ed8ff', 0.08 * fade * (this._iceDense || 1), true);
      }
      // 飘雪
      ctx.fillStyle = `rgba(255,255,255,${0.75 * fade})`;
      for (let k = 0; k < 16; k++) {
        const fx = x0 + ((k * 89 + this.t * (20 + (k % 5) * 6)) % (x1 - x0));
        const fy = y0 + ((k * 41 + this.t * (30 + (k % 3) * 10)) % h);
        ctx.beginPath();
        ctx.arc(fx, fy, 1 + (k % 3) * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawLaneEffects(b) {
      const ctx = this.ctx;
      const h = (C.fieldBottom - C.fieldTop) / b.lanes;
      // 同时结冰的车道数：三条以上（暴风雪、时停）时每条车道的冷光、冰晶光晕和冷雾都减弱，避免战场泛白
      let iceN = 0;
      for (const e of b.laneEffects) if ((e.type === 'frost' || e.type === 'freeze') && b.time < e.until) iceN++;
      this._iceDense = iceN >= 3 ? 0.35 : 0.85;
      for (const e of b.laneEffects) {
        const y0 = C.fieldTop + e.lane * h;
        const fade = Math.min(1, (e.until - b.time) * 2);
        ctx.save();
        ctx.globalAlpha = (e.type === 'frost' || e.type === 'freeze' ? 0.14 * (0.5 + 0.5 * this._iceDense) : 0.28) * fade;
        // 车道效果的底色（设计书 238）：上下边缘羽化的渐变带
        const lc = e.type === 'freeze' ? '#88d2ff' : e.type === 'poison' ? '#6fd36a' : e.type === 'lava' ? '#ff7a3d' : '#6ec4ff';
        const lg = ctx.createLinearGradient(0, y0, 0, y0 + h);
        lg.addColorStop(0, TD.art.rgba(lc, 0));
        lg.addColorStop(0.28, TD.art.rgba(lc, 1));
        lg.addColorStop(0.72, TD.art.rgba(lc, 1));
        lg.addColorStop(1, TD.art.rgba(lc, 0));
        ctx.fillStyle = lg;
        ctx.fillRect(C.wallX, y0, C.width - C.wallX, h);
        if (e.type === 'poison') {
          ctx.globalAlpha = 0.6 * fade;
          for (let k = 0; k < 10; k++) {
            const bx = C.wallX + ((k * 113 + this.t * 15) % (C.width - C.wallX));
            const by = y0 + h * 0.3 + ((k * 37) % (h * 0.5));
            S.ellipse(ctx, bx, by, 4 + (k % 3), 4 + (k % 3), '#9df58a', '#3d7a2f', 1);
          }
          ctx.restore();
          continue;
        }
        if (e.type === 'frost' || e.type === 'freeze') {
          ctx.restore();
          this.drawIceLane(e, y0, h, fade, b);
          continue;
        }
        ctx.globalAlpha = 0.7 * fade;
        ctx.fillStyle = '#ffffff';
        for (let k = 0; k < 14; k++) {
          const x = C.wallX + ((k * 89 + this.t * 30) % (C.width - C.wallX));
          const y = y0 + ((k * 41 + this.t * 20) % h);
          S.star(ctx, x, y, 4);
        }
        ctx.restore();
      }
      // 火焰地带
      for (const z of b.zones) {
        if (b.time > z.until) continue;
        const fade = Math.min(1, (z.until - b.time) * 2);
        ctx.save();
        ctx.globalAlpha = 0.45 * fade;
        S.ellipse(ctx, z.x, z.y + 8, z.r, z.r * 0.45, '#ff7a3d');
        ctx.globalAlpha = 0.8 * fade;
        for (let i = 0; i < 4; i++) {
          const fx = z.x - z.r * 0.6 + i * z.r * 0.4;
          const fh = 10 + Math.sin(this.t * 12 + i * 2) * 5;
          ctx.fillStyle = i % 2 ? '#ffd23f' : '#ff8a3d';
          ctx.beginPath();
          ctx.moveTo(fx - 5, z.y + 8);
          ctx.lineTo(fx, z.y + 8 - fh);
          ctx.lineTo(fx + 5, z.y + 8);
          ctx.fill();
        }
        ctx.restore();
      }
      // Boss 冲锋预警：醒目的危险边界导轨 + 向城墙推进的流动尖头（色弱友好：形状 + 动效 + 颜色）
      for (const f of this.flashes) {
        if (b.time > f.until && !(f.m && f.m.ai && f.m.ai.mode === 'charge')) continue;
        const y0 = C.fieldTop + f.m.lane * h;
        const pulse = 0.16 + Math.abs(Math.sin(this.t * 10)) * 0.16;
        ctx.save();
        const lg = ctx.createLinearGradient(C.wallX, 0, Math.max(C.wallX + 80, f.m.x), 0);
        lg.addColorStop(0, `rgba(${f.color},${pulse * 1.15})`);
        lg.addColorStop(0.85, `rgba(${f.color},${pulse * 0.65})`);
        lg.addColorStop(1, `rgba(${f.color},0)`);
        ctx.fillStyle = lg;
        ctx.fillRect(C.wallX, y0 + 2, C.width - C.wallX, h - 4);
        // 上下危险边界警戒线
        ctx.strokeStyle = `rgba(${f.color},${0.55 + Math.abs(Math.sin(this.t * 12)) * 0.35})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(C.wallX, y0 + 3);
        ctx.lineTo(Math.min(C.width, f.m.x), y0 + 3);
        ctx.moveTo(C.wallX, y0 + h - 3);
        ctx.lineTo(Math.min(C.width, f.m.x), y0 + h - 3);
        ctx.stroke();
        // 流动的双层折线箭头（朝城墙方向推进）
        const cy = y0 + h / 2;
        const shift = (this.t * 110) % 68;
        ctx.strokeStyle = `rgba(255,230,220,${0.72 + Math.abs(Math.sin(this.t * 10)) * 0.25})`;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let x = C.wallX + 36 - shift; x < f.m.x - 44; x += 68) {
          if (x < C.wallX + 12) continue;
          ctx.beginPath();
          ctx.moveTo(x + 18, cy - 13);
          ctx.lineTo(x, cy);
          ctx.lineTo(x + 18, cy + 13);
          ctx.stroke();
        }
        ctx.restore();
      }
      this.flashes = this.flashes.filter((f) => b.time <= f.until || (f.m.ai && f.m.ai.mode === 'charge'));
      // 选择车道时的高亮
      if (this.highlightLanes) {
        for (let i = 0; i < b.lanes; i++) {
          const y0 = C.fieldTop + i * h;
          ctx.save();
          ctx.fillStyle = i === this.hoverLane ? 'rgba(255,230,120,0.38)' : 'rgba(255,255,255,0.16)';
          ctx.fillRect(C.wallX, y0 + 3, C.width - C.wallX, h - 6);
          ctx.strokeStyle = i === this.hoverLane ? '#ffd23f' : 'rgba(255,255,255,0.7)';
          ctx.lineWidth = 3;
          ctx.setLineDash([12, 8]);
          ctx.strokeRect(C.wallX + 2, y0 + 4, C.width - C.wallX - 4, h - 8);
          ctx.restore();
        }
      }
    }

    drawMonster(m, b) {
      const ctx = this.ctx;
      const def = m.def;
      const x = m.x;
      if (x > C.width + def.size * 3) return; // 还没走进画面
      const y = m.y + m.yOffset + (def.flying ? 0 : 6);
      const frozen = b.time < m.frozenUntil;
      const t = frozen ? 0 : this.t + m.id * 0.37;
      if (m.treasure) {
        // 宝箱哥布林：背上一个会晃的金钱袋 + 金色光点
        TD.icons.draw(ctx, 'coinbag', x + 6, y - def.size * 1.5 + Math.sin(this.t * 10 + m.id) * 3, 26, '#ffd23f', 1.7);
      }
      if (m._glueUntil && b.time < m._glueUntil && !def.flying) {
        // 胶水陷阱：脚下一滩琥珀色的胶 + 一点高光，脚和胶之间拉着几根丝；最后 0.6 秒慢慢变淡
        const left = m._glueUntil - b.time;
        const ga = Math.min(1, left / 0.6);
        const gr = def.size * 0.95;
        ctx.save();
        ctx.globalAlpha = 0.75 * ga;
        ctx.fillStyle = 'rgba(196,140,48,0.85)';
        ctx.beginPath();
        ctx.ellipse(x, y + 2, gr, gr * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,214,130,0.55)';
        ctx.beginPath();
        ctx.ellipse(x - gr * 0.3, y, gr * 0.35, gr * 0.09, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(220,170,80,0.7)';
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const sx = x + (i - 1) * gr * 0.45;
          const st = Math.sin(this.t * 3 + m.id + i * 2) * 0.5 + 0.5;
          ctx.moveTo(sx, y + 1);
          ctx.quadraticCurveTo(sx + 2, y - def.size * (0.18 + st * 0.12), sx + 1, y - def.size * (0.3 + st * 0.15));
        }
        if (!/ghost|wraith/i.test(m.type)) ctx.stroke(); // 飘着的幽灵只有脚下一滩胶，不拉丝
        ctx.restore();
      }
      if (m.elite) {
        // 精英怪：脚下一圈跳动的词缀色光环（贴着脚、内部柔光），名字标在血条上方
        ctx.save();
        const af = C.eliteAffixes[m.affix];
        const col = af ? af.color : '#ffd23f';
        const pulse = Math.sin(this.t * 5 + m.id);
        const rx = def.size * 1.05;
        const ry = def.size * 0.36;
        const fy = def.flying ? y + def.size * 0.45 : y + 2;
        ctx.save();
        ctx.translate(x, fy);
        ctx.scale(1, ry / rx);
        const g = ctx.createRadialGradient(0, 0, rx * 0.2, 0, 0, rx);
        g.addColorStop(0, TD.art.rgba(col, 0));
        g.addColorStop(0.75, TD.art.rgba(col, 0.16 + pulse * 0.05));
        g.addColorStop(1, TD.art.rgba(col, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.globalAlpha = 0.55 + pulse * 0.15;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(x, fy, rx * 0.9, ry * 0.9, 0, 0, Math.PI * 2);
        ctx.stroke();
        if (af && this.crowd < 1) {
          ctx.globalAlpha = 0.95;
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.lineWidth = 3;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          const lab = TD.i18n ? TD.i18n.t(af.name) : af.name;
          const ly = y - def.size * DRAW_SCALE * 1.22 * (def.flying ? 1.7 : 2.0) - (m.eliteShield && m.shield > 0 ? 20 : 12);
          ctx.strokeText(lab, x, ly);
          ctx.fillStyle = col;
          ctx.fillText(lab, x, ly);
        }
        ctx.restore();
      }
      ctx.save();
      // 刚分裂出来的小果冻有个弹出动画
      let scale = 1;
      const age = b.time - m.bornAt;
      if (m.splitFrom && age < 0.3) scale = 0.4 + age * 2;
      if (m.elite) scale *= 1.22;
      if (m.treasure) scale *= 1.15;
      if (m.burrowed) {
        // 地下移动：只露出一个移动的沙包
        const bump = Math.sin(this.t * 20 + m.id) * 2;
        S.ellipse(ctx, x, y - 4 + bump, def.size * 0.9, def.size * 0.4, '#d9b26a', '#a8844a', 2);
        if (Math.random() < 0.3) this.fx.push({ kind: 'spark', x: x + def.size, y: y - 4, vx: 40 + Math.random() * 40, vy: -60 - Math.random() * 40, color: '#e3c992', life: 0.4, age: 0, r: 2 });
        ctx.restore();
        return;
      }
      if (m.cooked) {
        ctx.save();
        ctx.globalAlpha = 0.35 + Math.sin(this.t * 8 + m.id) * 0.15;
        S.ellipse(ctx, x, y - def.size * 0.8, def.size * 1.5, def.size * 1.3, '#7dff9a');
        ctx.restore();
      }
      const regen = def.regen && b.time - m.lastHit >= def.regen.delay && m.hp < m.maxHp;
      // 暗夜（设计书 57.2）：火把照不到的怪照常画（被箭光、爆炸照亮时看得见），黑幕盖住后只露出眼睛
      const dark = b.level.dark && x > this.torchEdge(b) - 30;
      if (m.hidden) ctx.globalAlpha = 0.18;
      if (m.stealthed) ctx.globalAlpha = 0.22 + Math.sin(this.t * 6 + m.id) * 0.06;
      if (m.shade) {
        // 剪影：墨影（深紫色）
        const sil = S.silhouette(m.type, def.size, '#231a33');
        if (sil) {
          const sc = scale * DRAW_SCALE;
          const bob = Math.sin(this.t * 6 + m.id) * 1.5;
          ctx.drawImage(sil.canvas, x - sil.ox * sc, y - sil.oy * sc + bob, sil.canvas.width * sc, sil.canvas.height * sc);
          ctx.globalAlpha = 1;
        }
      } else {
        // 飞鱼跳跃：画一条弧线（设计书 52.6）
        let leap = 0;
        let ly = y;
        if (m.leapUntil > b.time) {
          leap = 1 - (m.leapUntil - b.time) / def.leap.time;
          ly = y - Math.sin(leap * Math.PI) * 46;
        }
        if (def.guard) {
          // 盾龟的护卫圈
          ctx.save();
          ctx.globalAlpha = 0.18 + Math.sin(this.t * 3 + m.id) * 0.05;
          S.ellipse(ctx, x, y - 6, def.guard.radius, def.guard.radius * 0.45, null, '#5aa86a', 3);
          ctx.restore();
        }
        const mo = { flash: m.hitFlash, attack: m.state === 'attack' || m.state === 'hold', seed: m.id, ai: m.ai, shield: m.shield, regen, wool: m.woolMax ? m.wool / m.woolMax : null, shellIn: m.shellUntil > b.time, leap, scale: scale * DRAW_SCALE };
        if (this.scene && !this.scene.none && TD.art.opts.lit && ctx.globalAlpha === 1 && !def.noLit) {
          // 光影缓存（设计书 54.5）：动画约 12 帧/秒。
          // 普通小怪按"类型 + 4 个动画相位 + 状态"共用缓存，几十只同种怪只需要重画几次；
          // 受击闪白的怪、Boss 用自己的缓存
          const flags = (mo.shellIn ? 's' : '') + (mo.wool !== null ? 'w' + Math.round(mo.wool * 8) : '') + (scale !== 1 ? 'k' + Math.round(scale * 10) : '') + (frozen ? 'z' : '') + (mo.attack ? 'a' : '');
          let holder = m;
          let tt = t;
          const flash = m.hitFlash;
          mo.flash = 0; // 受击闪白不进缓存，画完后再叠一层（省掉单独重画）
          if ((!def.boss || def.towerOf) && !m.ai) {
            const group = m.id % (this.litGroups || 4);
            tt = frozen ? 0 : this.t + group * 0.37;
            mo.seed = group + 1;
            const hk = m.type + '|' + group + '|' + flags;
            this.litShared = this.litShared || new Map();
            holder = this.litShared.get(hk);
            if (!holder) {
              // 高清时每张缓存是原来的 R² 倍内存：组数上限同比例缩小（设计书 228）
              const R = TD.art.RES || 1;
              if (this.litShared.size > Math.round(400 / Math.max(1, R * R))) this.litShared.clear();
              this.litShared.set(hk, (holder = {}));
            }
          }
          const frame = frozen ? -1 : Math.floor(tt * TD.art.LIT_FPS);
          const key = frame + flags;
          // 重画预算（设计书 226）：这一帧光影缓存已经重画了 litBudget 毫秒以上时，共享缓存的小怪先沿用上一帧的画面
          // （最多落后 4 个动画帧，免得排在后面的那组一直等不到）；Boss、带 AI 的怪用自己的缓存，不受限
          let c = null;
          const old = holder.litCache;
          // 按这种怪平时重画一次要多久来预估：放不下就先不画（毛茸茸的羊、雪人一次就要 2 毫秒）
          this.litCost = this.litCost || {};
          const est = this.litCost[m.type] || 0.5;
          if (holder !== m && old && old.key !== key && this.litSpent + est > this.litBudget && frame >= 0 && Math.abs(frame - (holder.litFrame || 0)) < 4 && String(old.key).endsWith(flags)) c = old;
          if (!c) {
            const t0 = performance.now();
            c = TD.art.litSprite(holder, key, def.size * DRAW_SCALE, this.scene.palette.rim, TD.art.opts.glow ? 0.32 : 0, (g) => ((S.volume = true), S.monster(g, m.type, 0, 0, def.size, tt, mo), (S.volume = false)));
            const d = performance.now() - t0;
            if (d > 0.05) {
              // 命中缓存几乎不花时间，不计
              this.litSpent += d;
              this.litCost[m.type] = est * 0.7 + d * 0.3;
            }
            holder.litFrame = frame;
          }
          // 死亡消散用（设计书 250）：记下这只怪最后一次用的光影缓存和画的位置
          m._lit = holder;
          m._ly = ly;
          if (this.crowd && !def.boss) {
            // 妖王（towerOf）不裁：它们又高又大，裁剪框只有 3 倍尺寸，会被切成带直边的方块（设计书 245）
            // 妖塔里同屏几百只：只贴精灵画布中间有内容的那一块（约一半面积），再按人数缩小一点（设计书 74.5）
            const sz = def.size * DRAW_SCALE;
            const cx = Math.max(0, Math.round(c.ox - sz * 1.5));
            const cy = Math.max(0, Math.round(c.oy - sz * 2.6));
            const cw = Math.min(c.w - cx, Math.round(sz * 3));
            const ch = Math.min(c.h - cy, Math.round(sz * 3));
            const k = this.crowd;
            const r = c.res || 1; // 缓存可能是高分辨率的：源矩形按物理像素取
            ctx.drawImage(c.canvas, cx * r, cy * r, cw * r, ch * r, Math.round(x - (c.ox - cx) * k), Math.round(ly - (c.oy - cy) * k), Math.round(cw * k), Math.round(ch * k));
          } else if (flash > 0 && !this.reduceMotion() && (!def.boss || def.towerOf)) {
            // 受击压扁 + 轻微向右受击后仰冲击（打击感更扎实，0.1 秒内回弹）
            const q = Math.min(1, flash / 0.08);
            const sx = 1 + 0.08 * q;
            const sy = 1 - 0.1 * q;
            const kick = 3.2 * q;
            ctx.drawImage(c.canvas, Math.round(x + kick - c.ox * sx), Math.round(ly - c.oy * sy), c.w * sx, c.h * sy);
          } else TD.art.drawLit(ctx, c, Math.round(x - c.ox), Math.round(ly - c.oy));
          if (flash > 0) {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = Math.min(1, flash * 7) * 0.55;
            const q = !this.reduceMotion() && (!def.boss || def.towerOf) && !this.crowd ? Math.min(1, flash / 0.08) : 0;
            ctx.drawImage(c.canvas, Math.round(x + 3.2 * q - c.ox * (1 + 0.08 * q)), Math.round(ly - c.oy * (1 - 0.1 * q)), c.w * (1 + 0.08 * q), c.h * (1 - 0.1 * q));
            ctx.restore();
          }
        } else S.monster(ctx, m.type, x, ly, def.size, t, mo);
        if (m.bubble) {
          // 海马的泡泡
          const r = def.size * DRAW_SCALE * 1.15;
          ctx.save();
          ctx.globalAlpha = 0.35;
          S.ellipse(ctx, x, ly - r * 0.9, r, r, '#bfe8ff');
          ctx.globalAlpha = 0.9;
          S.ellipse(ctx, x, ly - r * 0.9, r, r, null, '#7ad0ff', 2);
          S.ellipse(ctx, x - r * 0.4, ly - r * 1.3, r * 0.18, r * 0.12, '#fff');
          ctx.restore();
        }
        if (def.ai === 'octoKing' && m.ai.guarded) {
          // 触手护身：粉色的护罩
          ctx.save();
          ctx.globalAlpha = 0.25 + Math.sin(this.t * 4) * 0.08;
          S.ellipse(ctx, x, y - def.size * 1.3, def.size * 1.5, def.size * 1.6, null, '#ff8ac0', 5);
          ctx.restore();
        }
      }
      if (m.shade && !dark) {
        // 墨影：紫色的眼睛
        S.ellipse(ctx, x - def.size * 0.35, y - def.size * 1.05, 2.5, 2.5, '#c58cff');
        S.ellipse(ctx, x, y - def.size * 1.05, 2.5, 2.5, '#c58cff');
      }
      if (dark) {
        // 黑暗中只看得见一双发光的眼睛（在黑幕之后画）
        if (!m.hidden && !m.stealthed && this.showDarkEyes()) this.darkEyes.push({ x, y, size: def.size, id: m.id, flying: def.flying });
        ctx.restore();
        return;
      }
      // 状态效果：冰封雕琢多面体冰晶牢笼（替代扁平圆角方框）
      if (frozen) {
        const fw = def.size * 1.25;
        const fh = def.size * 2.15;
        ctx.save();
        const ig = ctx.createLinearGradient(x + fw, y - fh, x - fw, y);
        ig.addColorStop(0, 'rgba(225,248,255,0.52)');
        ig.addColorStop(0.5, 'rgba(130,208,255,0.34)');
        ig.addColorStop(1, 'rgba(55,125,198,0.48)');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.moveTo(x - fw * 0.88, y + 2);
        ctx.lineTo(x - fw * 1.04, y - fh * 0.56);
        ctx.lineTo(x - fw * 0.42, y - fh * 1.04);
        ctx.lineTo(x + fw * 0.36, y - fh * 0.96);
        ctx.lineTo(x + fw * 1.02, y - fh * 0.52);
        ctx.lineTo(x + fw * 0.84, y + 2);
        ctx.closePath();
        ctx.fill();
        // 晶面折射亮棱与斜切高光
        ctx.fillStyle = 'rgba(255,255,255,0.24)';
        ctx.beginPath();
        ctx.moveTo(x - fw * 0.42, y - fh * 1.04);
        ctx.lineTo(x + fw * 0.36, y - fh * 0.96);
        ctx.lineTo(x + fw * 0.08, y - fh * 0.44);
        ctx.lineTo(x - fw * 0.62, y - fh * 0.56);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(232,250,255,0.82)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x - fw * 0.88, y + 2);
        ctx.lineTo(x - fw * 1.04, y - fh * 0.56);
        ctx.lineTo(x - fw * 0.42, y - fh * 1.04);
        ctx.lineTo(x + fw * 0.36, y - fh * 0.96);
        ctx.lineTo(x + fw * 1.02, y - fh * 0.52);
        ctx.lineTo(x + fw * 0.84, y + 2);
        ctx.closePath();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x - fw * 0.42, y - fh * 1.02);
        ctx.lineTo(x - fw * 0.14, y - fh * 0.35);
        ctx.lineTo(x + fw * 0.72, y - fh * 0.52);
        ctx.stroke();
        ctx.restore();
      }
      if (b.time < m.burnUntil) {
        for (let i = 0; i < 3; i++) {
          const fy = y - def.size * 1.2 - ((this.t * 40 + i * 9) % 22);
          S.ellipse(ctx, x - 8 + i * 8, fy, 3, 5, i % 2 ? '#ff8a3d' : '#ffd23f');
        }
      }
      // 猎杀标记：怪身上一圈缓缓转动的红色瞄准环（最后 1.5 秒闪烁提醒快消失）
      if (m.markUntil && b.time < m.markUntil) {
        const left = m.markUntil - b.time;
        const blink = left < 1.5 ? 0.5 + 0.5 * Math.sin(this.t * 18) : 1;
        const cy = y - def.size * 0.9;
        const rr = def.size * 1.25 + 8;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        TD.art.drawGlow(ctx, x, cy, rr * 1.4, '#ff4a4a', 0.28 * blink);
        ctx.strokeStyle = `rgba(255,90,80,${0.9 * blink})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(x, cy, rr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.translate(x, cy);
        ctx.rotate(this.t * 1.8);
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        for (let q = 0; q < 4; q++) {
          const a = (q * Math.PI) / 2;
          ctx.moveTo(Math.cos(a) * (rr - 6), Math.sin(a) * (rr - 6));
          ctx.lineTo(Math.cos(a) * (rr + 8), Math.sin(a) * (rr + 8));
        }
        ctx.stroke();
        ctx.restore();
      }
      if (b.time < m.hasteUntil) {
        ctx.strokeStyle = 'rgba(196,90,210,0.8)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(x + def.size + 4, y - 8 - i * 8);
          ctx.lineTo(x + def.size + 16, y - 8 - i * 8);
          ctx.stroke();
        }
      }
      // 远程怪出手前 0.5 秒：武器 / 手上聚起一团越来越亮的光（先兆，也让玩家看得出谁要开火）（设计书 96）
      if (def.ranged && m.state === 'hold' && m.rangedTimer > 0 && m.rangedTimer < 0.5 && !def.bossPart) {
        const k = 1 - m.rangedTimer / 0.5;
        const sc = { arrow: '#ffe9a0', rock: '#c8b090', ice: '#9fe0ff', lightning: '#d8b8ff', bomb: '#ffb060' }[def.ranged.shot] || (def.ranged.poison ? '#9dff8a' : '#ff9a4a');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        TD.art.drawGlow(ctx, x - def.size * 0.7, y - def.size * 1.1 + (def.flying ? 0 : 0), 10 + k * 26, sc, 0.3 + k * 0.6, true);
        ctx.restore();
      }
      // 精英护盾：一圈金色光罩 + 血条上方一条金色护盾条
      if (m.eliteShield && m.shield > 0) {
        ctx.save();
        const k = DRAW_SCALE * 1.22;
        const br = def.size * k * 0.95;
        const bcy = y - def.size * k * (def.flying ? 0.35 : 0.7);
        const pul = 0.85 + Math.sin(this.t * 6 + m.id) * 0.15;
        ctx.translate(x, bcy);
        ctx.scale(1.22, 1);
        const bg = ctx.createRadialGradient(0, 0, br * 0.55, 0, 0, br);
        bg.addColorStop(0, 'rgba(255,210,122,0)');
        bg.addColorStop(0.8, `rgba(255,210,122,${0.12 * pul})`);
        bg.addColorStop(0.97, `rgba(255,226,160,${0.42 * pul})`);
        bg.addColorStop(1, 'rgba(255,226,160,0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(0, 0, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.55 * pul;
        ctx.strokeStyle = '#fff1c8';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, br * 0.8, Math.PI * 1.08, Math.PI * 1.42);
        ctx.stroke();
        ctx.restore();
        const sw = Math.max(26, def.size * 1.8);
        const sby = y - def.size * DRAW_SCALE * 1.22 * (def.flying ? 1.7 : 2.0) - 14;
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(x - sw / 2 - 1, sby - 1, sw + 2, 5);
        ctx.fillStyle = '#ffd27a';
        ctx.fillRect(x - sw / 2, sby, (sw * m.shield) / m.shieldMax, 3);
      }
      // 血条（满血不显示，Boss 用顶部大血条；带平滑白金扣血残影条强化爆发打击感）
      if ((!def.boss || def.towerOf) && m.hp < m.maxHp && (def.boss || this.crowdBars !== false)) {
        const w = Math.max(28, def.size * 1.85);
        const by = y - def.size * DRAW_SCALE * (m.elite ? 1.22 : 1) * (def.flying ? 1.7 : 2.0) - 8;
        const hpRatio = Math.max(0, Math.min(1, m.hp / m.maxHp));
        if (m._hpLag === undefined || m._hpLag < hpRatio) m._hpLag = hpRatio;
        else m._hpLag += (hpRatio - m._hpLag) * 0.14;
        ctx.fillStyle = 'rgba(10,12,20,0.72)';
        S.roundRect(ctx, x - w / 2 - 1.5, by - 1.5, w + 3, 7.5, 3.5);
        ctx.fill();
        if (m._hpLag > hpRatio + 0.01) {
          ctx.fillStyle = 'rgba(255,240,185,0.85)';
          ctx.fillRect(x - w / 2, by, w * m._hpLag, 4.5);
        }
        ctx.fillStyle = hpRatio > 0.5 ? '#6be06b' : hpRatio > 0.25 ? '#ffd23f' : '#ff5a4f';
        ctx.fillRect(x - w / 2, by, w * hpRatio, 4.5);
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(x - w / 2, by, w * hpRatio, 1.5);
      }
      ctx.restore();
    }

    // 雇佣兵：每个兵种一套造型（mercart.js）+ 血条（设计书 184 / 186）
    drawMercs(b) {
      const ctx = this.ctx;
      const list = b.mercs.filter((u) => !u.dead || b.time - u.diedAt < 0.5).sort((p, q) => p.y - q.y);
      const barY = { mage: 78, knight: 72, guard: 70, swordsman: 66, archer: 66, cleric: 72, engineer: 74 };
      for (const u of list) {
        // 被撞飞：逻辑位置已经退到位，画面上从原位置滑过去，中途腾空一小段（冲阵）
        const kp = u.knockAt === undefined ? 1 : Math.min(1, (b.time - u.knockAt) / 0.28);
        const x = u.x + (kp < 1 ? (u.knockDist || 0) * (1 - kp) * (1 - kp) : 0);
        const hop = kp < 1 ? Math.sin(Math.PI * kp) * 16 : 0;
        const y = u.y + 8 - hop;
        // 接触阴影：和怪物同一套（TD.sprites.shadow），脚下一小块柔和的暗区
        if (!u.dead) TD.sprites.shadow(ctx, x, y + 1, u.type === 'knight' ? 30 : 18);
        const st = {
          t: this.t + u.id * 0.7,
          state: u.state,
          age: b.time - (u.atkAt === undefined ? -9 : u.atkAt),
          wind: u.def.every ? Math.max(0, Math.min(1, 1 - u.cool / 0.35)) : 0,
          flash: u.hitFlash > 0,
          dead: u.dead ? Math.min(1, (b.time - u.diedAt) / 0.5) : 0,
          charging: !!u.charging,
          level: u.level,
          healAge: u.healAt === undefined ? 9 : b.time - u.healAt,
          trapAge: u.trapAt === undefined ? 9 : b.time - u.trapAt,
        };
        if (!TD.mercArt || !TD.mercArt.has(u.type)) continue;
        // 和英雄、怪物同一套场景光：右上受光、左下背光、受光侧一道轮廓光（TD.art.litSprite，设计书 189）
        if (this.scene && !this.scene.none && TD.art.opts.lit && b.mercs.length <= 8) {
          // 缓存键：动画按 LIT_FPS 取整帧 + 会改变造型的状态量化；以前每帧用 Math.random() 当键、每帧重画（软件渲染下 drawMercs 是大头）
          const lkey = Math.floor(st.t * TD.art.LIT_FPS) + '|' + u.state + (st.flash ? 'f' : '') + (st.charging ? 'c' : '') + Math.round(st.wind * 4) + (u.dead ? 'd' + Math.round(st.dead * 8) : '');
          const c = TD.art.litSprite(u, lkey, 40, this.scene.palette.rim, 0, (g) => ((S.volume = true), TD.mercArt.draw(g, u.type, 0, 0, st, u.face || 1), (S.volume = false)));
          TD.art.drawLit(ctx, c, Math.round(x - c.ox), Math.round(y - c.oy));
        } else TD.mercArt.draw(ctx, u.type, x, y, st, u.face || 1);
        // 眩晕星星：血条上方绕圈转的三颗小星（TD.icons）
        if (!u.dead && b.time < (u.stunUntil || 0)) {
          const hy = y - (barY[u.type] || 58) - 20;
          for (let i = 0; i < 3; i++) {
            const ang = this.t * 7 + (i * Math.PI * 2) / 3;
            TD.icons.draw(ctx, 'star', x + Math.cos(ang) * 14, hy + Math.sin(ang) * 4, 12, '#ffd23f', 2.2);
          }
        }
        if (!u.dead) {
          const w = 32;
          const ry = y - (barY[u.type] || 58);
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(x - w / 2 - 1, ry - 1, w + 2, 6);
          const r = Math.max(0, u.hp / u.maxHp);
          ctx.fillStyle = u.covered ? '#7fb8ff' : r > 0.5 ? '#7fe08a' : r > 0.25 ? '#ffd23f' : '#ff6a5a';
          ctx.fillRect(x - w / 2, ry, w * r, 4);
          // 刺客锁定（设计书 195）：头顶一个会脉动的红色准星
          if (b.time - (u.markT === undefined ? -9 : u.markT) < 0.2) {
            const pr = 1 + Math.sin(this.t * 10) * 0.12;
            ctx.save();
            ctx.fillStyle = 'rgba(40,0,0,0.55)';
            ctx.beginPath();
            ctx.arc(x, ry - 24, 13 * pr, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            TD.icons.draw(ctx, 'target', x, ry - 24, 22 * pr, '#ff4d4d', 2);
          }
          // 老兵星：每级一颗小星星
          for (let i = 0; i < (u.rank || 0); i++) TD.icons.draw(ctx, 'star', x - ((u.rank - 1) * 11) / 2 + i * 11, ry - 8, 11, '#ffc54d', 2.2);
          if (u.level > 1) {
            ctx.font = 'bold 10px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#ffe08a';
            ctx.fillText('Lv' + u.level, x, ry - 3);
          }
        }
      }
    }

    // 工程兵的陷阱（地面层，画在怪物下面）：刚放下时刺弹出来，快到期时警示灯闪烁
    drawTraps(b) {
      const ctx = this.ctx;
      for (const t of b.traps) {
        const born = Math.min(1, (b.time - t.born) / 0.25);
        const left = t.until - b.time;
        const pulse = left < 4 ? (Math.sin(this.t * 18) > 0 ? 1 : 0) : Math.sin(this.t * 3 + t.id) > 0.3 ? 1 : 0;
        TD.mercArt.drawTrap(ctx, t.x, t.y + 10, born, pulse);
      }
    }

    // 战地修补提示：城墙受损时，墙边一个会呼吸的扳手；冷却中显示进度圈
    drawRepairHint(b) {
      const ctx = this.ctx;
      const x = C.wallX + 8;
      const y = (C.fieldTop + C.fieldBottom) / 2 + 120;
      const ready = b.time >= (b.repairReadyAt || 0);
      const frac = ready ? 1 : 1 - (b.repairReadyAt - b.time) / TD.config.repair.cd;
      ctx.save();
      ctx.globalAlpha = ready ? 0.75 + Math.sin(this.t * 4) * 0.2 : 0.5;
      ctx.fillStyle = 'rgba(20,30,20,0.65)';
      ctx.beginPath();
      ctx.arc(x, y, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ready ? '#7fe08a' : '#8a9a8a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
      ctx.restore();
      TD.icons.draw(ctx, 'wrench', x, y + 0.5, 20, ready ? '#b8f5c0' : '#9aa89a', 1.9);
    }

    // 手动集火标记：目标身上一个旋转的准星
    drawFocus(b) {
      const m = b.focus;
      const ctx = this.ctx;
      const x = m.x;
      const y = m.y + m.yOffset - (m.def.flying ? 0 : 4);
      const r = Math.max(24, m.def.size * 0.95);
      const left = b.focusUntil - b.time;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.t * 1.6);
      ctx.globalAlpha = left < 1 ? 0.4 + Math.sin(this.t * 20) * 0.3 : 0.9;
      ctx.strokeStyle = '#ff5a4f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(r + 4, 0);
        ctx.lineTo(r + 14, 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Boss 弱点（设计书 198）：会呼吸的金红色靶心 + 外圈倒计时
    drawWeakSpots(b) {
      const ctx = this.ctx;
      for (const m of b.monsters) {
        if (!m.weak || m.dead) continue;
        const p = b.weakPos(m);
        const left = Math.max(0, m.weak.until - b.time);
        const rage = !!m.weak.rage; // Boss 蓄力的弱点（设计书 219）：更大、红色、跳得更快
        const life = rage ? TD.config.bossRage.windup : TD.config.weakSpot.life;
        const pulse = 1 + Math.sin(this.t * (rage ? 16 : 10)) * (rage ? 0.18 : 0.12);
        const pop = Math.min(1, (b.time - m.weak.born) / 0.18);
        const r = (rage ? 28 : 20) * pulse * (0.4 + 0.6 * pop);
        if (!rage && left < 0.8 && Math.floor(left * 10) % 2 === 0) continue;
        ctx.save();
        if (rage) {
          // 蓄力：Boss 脚下一圈越收越紧的红环
          const k = left / life;
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = '#ff3b30';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(m.x, m.y + m.yOffset + m.def.size * 0.25, m.def.size * (0.7 + k * 0.9), m.def.size * (0.25 + k * 0.3), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = rage ? '#ff3b30' : '#ffb340';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(20,12,8,0.6)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (left / life));
        ctx.stroke();
        ctx.strokeStyle = rage ? '#ff8a80' : '#ffd07a';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
        TD.icons.draw(ctx, 'target', p.x, p.y, r * 1.6, rage ? '#ffffff' : '#ff6a4f', 2.2);
      }
    }

    // 战利品光球：上下漂浮、外圈是剩余时间，快消失时闪烁
    drawDrops(b) {
      const ctx = this.ctx;
      for (const d of b.drops) {
        const df = TD.data.drops[d.kind];
        const left = d.until - b.time;
        if (left < 2 && Math.floor(left * 8) % 2 === 0) continue;
        const y = d.y + Math.sin(this.t * 4 + d.id) * 5;
        ctx.save();
        ctx.globalAlpha = 0.35 + Math.sin(this.t * 6 + d.id) * 0.08;
        ctx.fillStyle = df.color;
        ctx.beginPath();
        ctx.arc(d.x, y, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(20,20,30,0.7)';
        ctx.beginPath();
        ctx.arc(d.x, y, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = df.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(d.x, y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, left / 8));
        ctx.stroke();
        ctx.restore();
        TD.icons.draw(ctx, df.ico, d.x, y + 0.5, 24, '#ffffff', 1.9);
      }
    }

    drawProjectiles(b) {
      const ctx = this.ctx;
      // 光尾（设计书 54.5）：每支弹道身后一条加色的光
      if (this.scene && !this.scene.none) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const p of b.projectiles) {
          if (p.done || p.kind === 'boomerang' || p.kind === 'firefly') continue;
          const col = p.tint || (p.kind === 'zap' ? '#9fd0ff' : p.kind === 'orb' ? '#d9b8ff' : p.kind === 'shell' ? '#ffb070' : p.crit ? '#ffe680' : '#fff0c0');
          const tx = p.x - Math.cos(p.angle) * 46;
          const ty = p.y - Math.sin(p.angle) * 46;
          const lg = ctx.createLinearGradient(tx, ty, p.x, p.y);
          lg.addColorStop(0, TD.art.rgba(col, 0));
          lg.addColorStop(1, TD.art.rgba(col, 0.7));
          ctx.strokeStyle = lg;
          ctx.lineWidth = p.crit ? 5 : 3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          TD.art.drawGlow(ctx, p.x, p.y, p.crit ? 16 : 11, col, 0.7);
          // 弹道身后掉落的火花（炮弹还会拖一缕烟），法球身上多一圈跳动的光（设计书 96）
          if (this.vfx && this.vfx.parts.length < 300 && Math.random() < (p.crit ? 0.9 : 0.45)) {
            this.vfx.spawn(1, () => ({ kind: 'spark', x: p.x - Math.cos(p.angle) * 6, y: p.y - Math.sin(p.angle) * 6, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40, g: 0, life: 0.22 + Math.random() * 0.15, r: 1 + Math.random() * 1.4, color: col }));
            if (p.kind === 'shell' && Math.random() < 0.5) this.vfx.spawn(1, () => ({ kind: 'smoke', x: p.x, y: p.y, vx: -10, vy: -14, life: 0.5, r: 5 + Math.random() * 4, color: '#8a8a92' }));
          }
          if (p.kind === 'orb' || p.kind === 'zap') TD.art.drawGlow(ctx, p.x, p.y, 20 + Math.sin(this.t * 22 + p.x) * 5, col, 0.35);
        }
        ctx.restore();
      }
      let T0 = null;
      for (const p of b.projectiles) {
        if (p.done) continue;
        if (T0 && p.kind !== 'arrow' && p.kind !== 'bolt') {
          ctx.setTransform(T0);
          T0 = null;
        }
        if (p.kind === 'boomerang') {
          ctx.save();
          ctx.translate(p.x, p.y - 10);
          (TD.creatures ? TD.creatures.boomerang : S.boomerang)(ctx, 16, p.spin, p.tint);
          ctx.restore();
          continue;
        }
        if (p.kind === 'zap') {
          ctx.save();
          const zCol = p.tint || '#5aa8ff';
          const bx = p.x - Math.cos(p.angle) * 60;
          const by = p.y - Math.sin(p.angle) * 60;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, by);
          for (let i = 1; i < 4; i++) ctx.lineTo(bx + (p.x - bx) * (i / 4) + (Math.random() - 0.5) * 12, by + (p.y - by) * (i / 4) + (Math.random() - 0.5) * 12);
          ctx.lineTo(p.x, p.y);
          ctx.strokeStyle = TD.art.rgba(zCol, 0.42);
          ctx.lineWidth = 8;
          ctx.stroke();
          ctx.strokeStyle = p.tint ? S.lighten(p.tint, 0.55) : '#bfe3ff';
          ctx.lineWidth = 3.2;
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (p.kind === 'firefly') {
          // Nova的萤火虫（设计书 59.2）：弯弯绕绕地飞，一闪一闪
          const wob = Math.sin(p.travel * 0.05 + p.wobble) * 14;
          const fx = p.x - Math.sin(p.angle) * wob;
          const fy = p.y + Math.cos(p.angle) * wob;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          TD.art.drawGlow(ctx, fx, fy, 16, '#c8ffb0', 0.75);
          ctx.restore();
          S.ellipse(ctx, fx, fy, 2.6, 2.6, '#f4ffe0');
          continue;
        }
        if (p.kind === 'orb') {
          ctx.save();
          // 法球重新建模（设计书 271）：原来是粗描边的平面圆 + 一个灰色残影；
          // 现在是一颗发光的球：中心近白、往外过渡到品质色、边缘压暗，身后一个边缘柔和的残影，球里两道旋转的光弧，外圈一条细亮边
          const oc = p.tint || '#b07aff';
          // 身后的残影：缓存的柔光贴图；球体：缓存的高清小图（设计书 281）；只有两道旋转光弧每帧现画
          TD.art.drawGlow(ctx, p.x - Math.cos(p.angle) * 9, p.y - Math.sin(p.angle) * 9, 10, oc, 0.4);
          const spr = this.projSprite('orb', p.tint || '', false);
          ctx.drawImage(spr.c, p.x - spr.ox, p.y - spr.oy, spr.w, spr.h);
          const sp = this.t * 9 + p.x * 0.05;
          ctx.strokeStyle = 'rgba(255,255,255,0.7)';
          ctx.lineWidth = 1.1;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.3, sp, sp + 1.3);
          ctx.moveTo(p.x + Math.cos(sp + Math.PI) * 4.3, p.y + Math.sin(sp + Math.PI) * 4.3);
          ctx.arc(p.x, p.y, 4.3, sp + Math.PI, sp + Math.PI + 1.3);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (p.kind === 'shell') {
          const prog = TD.util.clamp(p.travel / Math.max(1, p.dist0), 0, 1);
          const lift = Math.sin(prog * Math.PI) * Math.min(160, p.dist0 * 0.35);
          const sy = p.y - lift;
          ctx.save();
          ctx.globalAlpha = Math.max(0.1, 0.24 - (lift / 160) * 0.12);
          S.ellipse(ctx, p.x, p.y + 4, Math.max(4, 8.5 - lift * 0.02), Math.max(1.8, 3.2 - lift * 0.008), '#000');
          ctx.globalAlpha = 1;
          if (p.tint) TD.art.drawGlow(ctx, p.x, sy, 17, p.tint, 0.45);
          const spr = this.projSprite('shell', p.tint || '', false);
          ctx.drawImage(spr.c, p.x - spr.ox, sy - spr.oy, spr.w, spr.h);
          // 跳动的引信火星
          const spk = 0.75 + Math.sin(this.t * 36 + p.x) * 0.25;
          const fx = p.x + 5.5;
          const fy = sy - 9.2;
          TD.art.drawGlow(ctx, fx, fy, 7.5 * spk, '#ff9c38', 0.75);
          S.ellipse(ctx, fx, fy, 2.2 * spk, 2.2 * spk, '#fff6c8');
          ctx.restore();
          continue;
        }
        // 箭 / 弩箭（设计书 270）：每种外观（种类 + 品质色 + 是否暴击）只画一次到高清缓存，之后每支箭只贴一次图（设计书 281）
        // 不用 save / rotate / restore：直接由基础变换算出这支箭的变换矩阵（几百支时省下大量状态切换）
        const spr = this.projSprite(p.kind === 'bolt' ? 'bolt' : 'arrow', p.tint || '', !!p.crit);
        if (!T0) T0 = ctx.getTransform();
        const co = Math.cos(p.angle);
        const si = Math.sin(p.angle);
        ctx.setTransform(T0.a * co + T0.c * si, T0.b * co + T0.d * si, T0.c * co - T0.a * si, T0.d * co - T0.b * si, T0.a * p.x + T0.c * p.y + T0.e, T0.b * p.x + T0.d * p.y + T0.f);
        ctx.drawImage(spr.c, -spr.ox, -spr.oy, spr.w, spr.h);
      }
      if (T0) ctx.setTransform(T0);
    }

    // 弹道缓存（设计书 281）：箭、法球、炮弹的建模用了多个渐变，同屏很多时每帧现画太慢；按外观缓存成高清小图
    projSprite(kind, tint, crit) {
      const key = kind + '|' + tint + '|' + (crit ? 1 : 0);
      const R = Math.max(1, (TD.art && TD.art.RES) || 1);
      this._projCache = this._projCache && this._projCache.res === R ? this._projCache : { res: R, map: new Map() };
      let spr = this._projCache.map.get(key);
      if (spr) return spr;
      const ox = kind === 'orb' || kind === 'shell' ? 14 : 23;
      const oy = kind === 'orb' || kind === 'shell' ? 14 : 8;
      const w = kind === 'orb' || kind === 'shell' ? 28 : 43;
      const h = kind === 'orb' || kind === 'shell' ? 28 : 16;
      const c = document.createElement('canvas');
      c.width = Math.ceil(w * R);
      c.height = Math.ceil(h * R);
      const cx = c.getContext('2d');
      cx.scale(R, R);
      cx.translate(ox, oy);
      const p = { kind, tint: tint || undefined, crit, x: 0, y: 0 };
      if (kind === 'orb') this.paintOrb(cx, p);
      else if (kind === 'shell') this.paintShell(cx, p);
      else this.paintArrow(cx, p);
      spr = { c, ox, oy, w, h };
      this._projCache.map.set(key, spr);
      return spr;
    }

    paintArrow(ctx, p) {
      const steel = p.tint ? hexMix(p.tint, 0.35) : '#cfd6de';
      const isBolt = p.kind === 'bolt';
      const L = isBolt ? 13 : 20; // 杆往后伸多长
      const H = isBolt ? 6 : 8; // 箭头根部的位置
      const tip = isBolt ? 12.5 : 16;
      // 木杆
      ctx.lineCap = 'butt';
      ctx.strokeStyle = p.crit ? '#e0a92a' : isBolt ? '#5b3c2a' : '#8a5a3c';
      ctx.lineWidth = p.crit ? 3.2 : isBolt ? 3 : 2.4;
      ctx.beginPath();
      ctx.moveTo(-L, 0);
      ctx.lineTo(H + 1, 0);
      ctx.stroke();
      ctx.strokeStyle = p.crit ? 'rgba(255,240,170,0.9)' : 'rgba(225,180,130,0.75)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-L + 3, -0.7);
      ctx.lineTo(H, -0.7);
      ctx.stroke();
      // 箭头：倒钩形，竖直渐变（上亮下暗）+ 中脊
      const hg = ctx.createLinearGradient(0, -4.5, 0, 4.5);
      hg.addColorStop(0, hexMix(steel, 0.45));
      hg.addColorStop(0.5, steel);
      hg.addColorStop(1, hexMix(steel, -0.35));
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(tip, 0);
      ctx.lineTo(H - 1, -4.4);
      ctx.lineTo(H + 1.2, -1.3);
      ctx.lineTo(H - 1.5, -1.3);
      ctx.lineTo(H - 1.5, 1.3);
      ctx.lineTo(H + 1.2, 1.3);
      ctx.lineTo(H - 1, 4.4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(H + 0.5, 0);
      ctx.lineTo(tip - 1.2, 0);
      ctx.stroke();
      // 尾羽：上下两片
      const fc = p.tint || '#e04848';
      const fl = isBolt ? 6 : 9; // 羽长
      const fw = isBolt ? 3.6 : 4.6; // 羽宽
      const fx0 = -L + 1.5;
      for (const sgn of [-1, 1]) {
        const fg = ctx.createLinearGradient(fx0, 0, fx0, sgn * fw);
        fg.addColorStop(0, hexMix(fc, -0.2));
        fg.addColorStop(1, hexMix(fc, 0.25));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(fx0 + fl, sgn * 1);
        if (isBolt) {
          ctx.lineTo(fx0 + 1, sgn * fw);
          ctx.lineTo(fx0 - 0.5, sgn * fw);
          ctx.lineTo(fx0, sgn * 1);
        } else {
          ctx.quadraticCurveTo(fx0 + fl * 0.45, sgn * (fw + 0.6), fx0 - 1, sgn * fw);
          ctx.lineTo(fx0 + 1.2, sgn * 1);
        }
        ctx.closePath();
        ctx.fill();
        // 羽轴的细亮线
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(fx0 + fl - 1, sgn * 1.4);
        ctx.lineTo(fx0 + 0.5, sgn * (fw - 0.8));
        ctx.stroke();
      }
      // 箭尾槽
      ctx.fillStyle = '#e8dcc4';
      ctx.fillRect(-L - 1.6, -1.4, 2, 2.8);
    }

    // 法球本体（不含身后的残影和旋转光弧，那两样每帧现画）
    paintOrb(ctx, p) {
      const oc = p.tint || '#b07aff';
      const og = ctx.createRadialGradient(-1.6, -1.8, 0.5, 0, 0, 7.2);
      og.addColorStop(0, '#ffffff');
      og.addColorStop(0.35, hexMix(oc, 0.55));
      og.addColorStop(0.8, oc);
      og.addColorStop(1, hexMix(oc, -0.35));
      ctx.fillStyle = og;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = TD.art.rgba(hexMix(oc, 0.6), 0.85);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 炮弹本体：深铁球体 + 高光 + 铆钉腰带 + 黄铜引信座与引信绳（跳动火星每帧现画）
    paintShell(ctx, p) {
      const r = 8.2;
      if (p.tint) {
        ctx.strokeStyle = TD.art.rgba(p.tint, 0.65);
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, r + 1.8, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 黄铜引信座 + 弯引信绳
      ctx.fillStyle = '#c89b48';
      ctx.strokeStyle = '#3a2a18';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(1.2, -r - 2.2, 4.4, 3.6, 1) : ctx.rect(1.2, -r - 2.2, 4.4, 3.6);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#c8a878';
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(3.4, -r - 2.2);
      ctx.quadraticCurveTo(4.6, -r - 3.6, 5.5, -9.2);
      ctx.stroke();
      // 铸铁球体（受光渐变）
      const sg = ctx.createRadialGradient(-2.8, -3.0, 0.8, 0, 0, r + 0.5);
      sg.addColorStop(0, '#8d92a4');
      sg.addColorStop(0.32, '#4c5060');
      sg.addColorStop(0.78, '#262934');
      sg.addColorStop(1, '#14161e');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      // 铁箍腰带与小高光
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(20,22,30,0.65)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 0.6, r + 1, 3.0, -0.35, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(205,215,235,0.28)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(0, -0.4, r + 1, 3.0, -0.35, Math.PI * 0.95, Math.PI * 1.95);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#181a24';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      // 金属高光点
      ctx.fillStyle = 'rgba(255,255,255,0.58)';
      ctx.beginPath();
      ctx.ellipse(-2.8, -2.9, 2.4, 1.5, -0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 助战伙伴站在城墙后面、英雄下方（设计书 51）
    buddyPos(b) {
      return { x: C.wallX - 72, y: b.heroY + 120 };
    }

    drawBuddy(b) {
      const { x, y } = this.buddyPos(b);
      const def = TD.data.monsters[b.buddy.boss];
      S.monster(this.ctx, b.buddy.boss, x, y, def.size * 0.42, this.t, { seed: 7 });
    }

    // 守护符文的金色泡泡（设计书 62.4）：越被打越淡，快破的时候闪
    drawBarrier(b) {
      const ctx = this.ctx;
      const D_BARRIER = TD.data.items.barrier.shieldRatio;
      const ratio = Math.min(1, b.itemShield / (b.wall.max * D_BARRIER));
      const cy = (C.fieldTop + C.fieldBottom) / 2;
      const ry = (C.fieldBottom - C.fieldTop) / 2 + 14;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const blink = ratio < 0.25 ? 0.5 + Math.sin(this.t * 18) * 0.5 : 1;
      const g = ctx.createRadialGradient(C.wallX - 28, cy, ry * 0.2, C.wallX - 28, cy, ry);
      g.addColorStop(0, `rgba(255,226,150,0)`);
      g.addColorStop(0.8, `rgba(255,214,120,${0.1 * ratio * blink})`);
      g.addColorStop(1, `rgba(255,238,190,${0.45 * ratio * blink})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(C.wallX - 28, cy, 70, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,240,200,${(0.5 + Math.sin(this.t * 3) * 0.1) * ratio * blink})`;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // 泡泡表面的六边形光纹
      ctx.strokeStyle = `rgba(255,226,150,${0.2 * ratio * blink})`;
      ctx.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        const yy = C.fieldTop + 20 + i * ((C.fieldBottom - C.fieldTop - 40) / 5);
        ctx.beginPath();
        ctx.ellipse(C.wallX - 28, yy, 62 * Math.sqrt(Math.max(0, 1 - Math.pow((yy - cy) / ry, 2))), 10, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 英雄脚下的光环：战鼓（金色）、加速药水（青绿色的上升光线）（设计书 60.4）
    drawHeroAura(b, dt) {
      const drum = b.buffs.some((x) => x.src === 'drum' && b.time < x.until);
      const haste = b.buffs.some((x) => x.src === 'haste' && b.time < x.until);
      const banner = b.buffs.some((x) => x.src === 'banner' && b.time < x.until);
      const chrono = b.buffs.some((x) => x.src === 'chrono' && b.time < x.until);
      if (banner) this.drawBannerAura(b);
      if (chrono) this.drawChronoAura(b, dt);
      // 城墙减伤（修复 3 级、结界等）生效期间：整面墙罩着一层蓝色流光的护盾（设计书 96）
      if (b.time < b.tempDr.until) {
        const ctx = this.ctx;
        const left = b.tempDr.until - b.time;
        const fade = Math.min(1, left / 0.8);
        const x0 = C.wallX - 70;
        const w = 110;
        const y0 = C.fieldTop - 28;
        const h = C.fieldBottom - C.fieldTop + 38;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createLinearGradient(x0, 0, x0 + w, 0);
        g.addColorStop(0, 'rgba(110,190,255,0)');
        g.addColorStop(0.55, `rgba(110,190,255,${0.2 * fade})`);
        g.addColorStop(1, `rgba(190,235,255,${0.34 * fade})`);
        ctx.fillStyle = g;
        ctx.fillRect(x0, y0, w, h);
        // 从下往上流动的几道亮线
        ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          const yy = y0 + h - ((this.t * 90 + i * (h / 5)) % h);
          const lg = ctx.createLinearGradient(x0, 0, x0 + w, 0);
          lg.addColorStop(0, 'rgba(200,240,255,0)');
          lg.addColorStop(1, `rgba(220,245,255,${0.55 * fade})`);
          ctx.strokeStyle = lg;
          ctx.beginPath();
          ctx.moveTo(x0, yy);
          ctx.lineTo(x0 + w, yy - 6);
          ctx.stroke();
        }
        // 边缘一道亮边
        ctx.strokeStyle = `rgba(210,240,255,${0.5 * fade})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x0 + w, y0);
        ctx.lineTo(x0 + w, y0 + h);
        ctx.stroke();
        ctx.restore();
      }
      if (!drum && !haste) return;
      const ctx = this.ctx;
      const x = C.heroX + 4;
      const y = b.heroY + 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (drum) {
        const col = '#ffcf6a';
        TD.art.drawGlow(ctx, x, y - 40, 90, col, 0.28 + Math.sin(this.t * 6) * 0.08, true);
        ctx.translate(x, y);
        ctx.scale(1, 0.32);
        ctx.strokeStyle = TD.art.rgba(col, 0.75);
        ctx.lineWidth = 3;
        ctx.setLineDash([14, 10]);
        ctx.lineDashOffset = -this.t * 60;
        ctx.beginPath();
        ctx.arc(0, 0, 54, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 42 + Math.sin(this.t * 8) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
        if (this.vfx && Math.random() < dt * 14) this.vfx.spawn(1, () => ({ kind: 'mote', x: x + (Math.random() - 0.5) * 80, y: y - Math.random() * 20, vx: 0, vy: -60 - Math.random() * 50, life: 0.9, r: 2, color: '#ffe6a0' }));
      }
      if (haste) {
        ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
        ctx.strokeStyle = 'rgba(140,255,216,0.5)';
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
          const ph = (this.t * 1.6 + i / 6) % 1;
          const lx = x - 30 + i * 12;
          const ly = y - ph * 110;
          ctx.globalAlpha = Math.sin(ph * Math.PI);
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx, ly - 22);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 战旗：英雄身后立着一面发光的红金旗（设计书 62.4）
    drawBannerAura(b) {
      const ctx = this.ctx;
      const x = C.heroX - 46;
      const y = b.heroY + 6;
      ctx.save();
      ctx.strokeStyle = '#3a2418';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - 128);
      ctx.stroke();
      const wave = Math.sin(this.t * 5) * 7;
      const grad = ctx.createLinearGradient(x, 0, x + 70, 0);
      grad.addColorStop(0, '#a82434');
      grad.addColorStop(1, '#e8553a');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x, y - 126);
      ctx.bezierCurveTo(x + 24, y - 126 + wave, x + 46, y - 112 - wave, x + 72, y - 118 + wave * 0.6);
      ctx.lineTo(x + 58, y - 98 + wave * 0.3);
      ctx.lineTo(x + 72, y - 80 + wave * 0.5);
      ctx.bezierCurveTo(x + 46, y - 90 - wave, x + 24, y - 72 + wave, x, y - 80);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,226,150,0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      TD.art.drawGlow(ctx, x + 36, y - 100, 70, '#ff8a3a', 0.4 + Math.sin(this.t * 6) * 0.1, true);
      TD.art.drawGlow(ctx, x, y - 130, 18, '#ffe6a0', 0.8, true);
      ctx.restore();
    }

    // 时间静止期间：英雄脚下一圈慢慢转的时钟刻度，空中悬浮的光尘
    drawChronoAura(b, dt) {
      const ctx = this.ctx;
      const x = C.heroX + 4;
      const y = b.heroY + 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(x, y);
      ctx.scale(1, 0.3);
      ctx.strokeStyle = 'rgba(200,184,255,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(this.t * 0.6);
      ctx.lineWidth = 2;
      for (let i = 0; i < 24; i++) {
        const q = (i / 24) * Math.PI * 2;
        const l = i % 6 === 0 ? 14 : 7;
        ctx.beginPath();
        ctx.moveTo(Math.cos(q) * 58, Math.sin(q) * 58);
        ctx.lineTo(Math.cos(q) * (58 - l), Math.sin(q) * (58 - l));
        ctx.stroke();
      }
      ctx.restore();
      if (this.vfx && Math.random() < dt * 20) {
        this.vfx.spawn(1, () => ({ kind: 'mote', x: 100 + Math.random() * (C.width - 140), y: C.fieldTop + Math.random() * (C.fieldBottom - C.fieldTop), vx: 0, vy: -4, life: 1.6, r: 1.6 + Math.random() * 1.6, color: '#d8ccff' }));
      }
    }

    drawHero(b) {
      const heroY = b ? b.heroY - 6 : (C.fieldTop + C.fieldBottom) / 2 - 6;
      let mood = this.mood;
      let aim = -0.15;
      let shotAge;
      let readyIn;
      let castId;
      let castAge;
      let castAim;
      let castStrikes;
      let castEvery;
      let weapon = this.idleWeapon || 'bow';
      if (b) {
        weapon = b.stats.weapon;
        const ratio = b.wall.hp / b.wall.max;
        if (!b.over) mood = ratio < 0.3 ? 'worried' : 'focus';
        aim = Math.atan2(b.hero.aimY - (heroY - 18), b.hero.aimX - (C.heroX + 10));
        aim = TD.util.clamp(aim, -1.2, 1.2);
        shotAge = b.time - b.hero.shotAt;
        // 离下一次出手还有多久（用来做蓄力动作；被眩晕时不蓄力）
        if (b.time >= b.heroStunUntil) readyIn = b.hero.cooldown;
        // 技能施法动作（设计书 92）；冰冻领域朝选定的车道横扫
        if (b.hero.castId) {
          castId = b.hero.castId;
          castAge = b.time - b.hero.castAt;
          castStrikes = b.hero.castStrikes;
          castEvery = b.hero.castEvery;
          if (b.hero.castLane !== undefined) castAim = TD.util.clamp(Math.atan2(b.laneY(b.hero.castLane) - (heroY - 18), 380), -1.2, 1.2);
        }
      }
      // 英雄身边的暖光（城墙上挂着的灯，设计书 54.5）
      if (this.scene && !this.scene.none) TD.art.drawGlow(this.ctx, C.heroX + 6, heroY - 30, 110, '#ffc977', 0.42);
      // 英雄脚下的城墙平台
      const ascended = !!(b && b.stats.weaponDef && b.stats.weaponDef.ascended);
      const ho = { t: this.t, weapon, aimAngle: aim, shotAge, readyIn, castId, castAge, castAim, castStrikes, castEvery, mood, critAge: this.critAge, ascended, outfit: TD.game && TD.game.save && TD.game.save.outfit, hero: b ? b.stats.heroId : TD.game && TD.game.save && TD.progression.heroId(TD.game.save) };
      const fx = TD.heroAnim && castId && castAge !== undefined && castAge < TD.heroAnim.castDur(castId, castStrikes, castEvery);
      if (fx) TD.heroAnim.fx(this.ctx, C.heroX, heroY, castId, castAge, this.t, 'back', { strikes: castStrikes, every: castEvery });
      if (this.scene && !this.scene.none && TD.art.opts.lit) {
        // 英雄也加明暗和轮廓光。缓存键按 30 帧/秒量化动画状态（设计书 226）：60Hz 屏幕上一半的帧直接贴缓存，高刷屏省得更多
        this.heroArt = this.heroArt || {};
        // 统一时钟：键 = 30 帧/秒的帧号 + 离散状态；瞄准、出手、蓄力这些连续量在重画的那一刻采样（各自量化会此起彼伏，几乎每帧都变）
        // 低帧率设备上 30 帧的时钟等于每帧都重画：时钟跟着画质档位降（高 30 / 中 21 / 低 15 / 最低 12 帧）
        const heroFps = Math.max(12, Math.round(30 * ((TD.quality && TD.quality.params().lit) || 1)));
        const hk = Math.floor(performance.now() / (1000 / heroFps)) + '|' + (castId || '') + '|' + mood + '|' + weapon + (ascended ? 'A' : '') + '|' + ho.outfit + '|' + ho.hero + '|' + this.scene.palette.rim;
        const c = TD.art.litSprite(this.heroArt, hk, 40, this.scene.palette.rim, 0, (g) => ((S.volume = true), S.hero(g, 0, 0, ho), (S.volume = false)));
        TD.art.drawLit(this.ctx, c, Math.round(C.heroX - c.ox), Math.round(heroY - c.oy));
      } else S.hero(this.ctx, C.heroX, heroY, ho);
      if (fx) TD.heroAnim.fx(this.ctx, C.heroX, heroY, castId, castAge, this.t, 'front', { strikes: castStrikes, every: castEvery });
      // 幻影连射：几个淡青色的幻影并肩站在城墙上，跟着主角一起射击（设计书 103）
      if (b) {
        let nGhost = 0;
        for (const bb of b.buffs) if (bb.phantoms && b.time < bb.until) nGhost += bb.phantoms;
        nGhost = Math.min(nGhost, 4);
        for (let gi = 1; gi <= nGhost; gi++) {
          const gy = heroY + (gi % 2 ? -1 : 1) * Math.ceil(gi / 2) * 80;
          const gx = C.heroX - 5 + Math.sin(this.t * 3 + gi) * 2;
          const ctx2 = this.ctx;
          ctx2.save();
          TD.art.drawGlow(ctx2, gx, gy - 32, 60, '#7fe0ff', 0.4 + Math.sin(this.t * 6 + gi) * 0.1);
          ctx2.globalAlpha = 0.42;
          try {
            ctx2.filter = 'hue-rotate(185deg) saturate(1.5) brightness(1.5)';
          } catch (err) {
            /* 个别浏览器没有 canvas 滤镜，直接用半透明 */
          }
          S.hero(ctx2, gx, gy, ho);
          ctx2.restore();
        }
      }
      // 战鼓等增益光环
      if (b && b.buffs.some((x) => b.time < x.until)) {
        const ctx = this.ctx;
        ctx.save();
        ctx.globalAlpha = 0.5 + Math.sin(this.t * 10) * 0.2;
        ctx.strokeStyle = '#ffb347';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(C.heroX, heroY - 2, 34, 10, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        // 战鼓生效期间：金橙色的火星不断从主角脚下升起，光环外再套一圈慢慢转的淡环（设计书 96）
        if (this.vfx && this.vfx.parts.length < 260 && Math.random() < (this.lastDt || 0.016) * 16) {
          this.vfx.spawn(1, () => ({ kind: 'spark', x: C.heroX - 24 + Math.random() * 48, y: heroY, vx: (Math.random() - 0.5) * 16, vy: -50 - Math.random() * 70, g: -10, life: 0.8 + Math.random() * 0.5, r: 1.6 + Math.random() * 1.4, color: Math.random() < 0.4 ? '#ffe0a0' : '#ffb347' }));
        }
        ctx.save();
        ctx.globalAlpha = 0.22 + Math.sin(this.t * 6) * 0.08;
        ctx.strokeStyle = '#ffd890';
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.lineDashOffset = -this.t * 30;
        ctx.beginPath();
        ctx.ellipse(C.heroX, heroY - 2, 48, 15, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawBossBar(b) {
      // 精英挑战会同时出现两个 Boss（设计书 29.2）：并排画两条短血条
      const bosses = b.monsters.filter((m) => m.def.boss && !m.def.towerOf && !m.dead).slice(0, 2);
      if (bosses.length === 2) {
        this.drawOneBossBar(bosses[0], C.width / 2 - 170, 300);
        this.drawOneBossBar(bosses[1], C.width / 2 + 170, 300);
      } else if (bosses.length) this.drawOneBossBar(bosses[0], C.width / 2, 460);
    }

    drawOneBossBar(boss, cx, w) {
      const ctx = this.ctx;
      const x = cx - w / 2;
      // 手机紧凑模式的顶栏更高（到 y≈90），血条挪到顶栏下面（设计书 243）
      const y = Math.max(C.fieldTop - 26, (TD.hudBottom || 0) + 8);
      ctx.save();
      // 深色玻璃底 + 圆角血槽 + 拖尾掉血白金残影 + 顶光高光（去除了每帧高开销的 shadowBlur）
      const frame = ctx.createLinearGradient(0, y - 6, 0, y + 20);
      frame.addColorStop(0, 'rgba(30,40,56,0.88)');
      frame.addColorStop(1, 'rgba(10,14,24,0.92)');
      ctx.fillStyle = frame;
      S.roundRect(ctx, x - 6, y - 6, w + 12, 26, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,214,150,0.52)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const hpRatio = TD.util.clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1);
      if (boss._hpLag === undefined || boss._hpLag < hpRatio) boss._hpLag = hpRatio;
      else boss._hpLag += (hpRatio - boss._hpLag) * Math.min(1, 0.085);
      ctx.save();
      S.roundRect(ctx, x, y, w, 14, 5);
      ctx.fillStyle = 'rgba(56,12,20,0.92)';
      ctx.fill();
      ctx.clip();
      if (boss._hpLag > hpRatio + 0.002) {
        ctx.fillStyle = 'rgba(255,226,154,0.85)';
        ctx.fillRect(x, y, w * boss._hpLag, 14);
      }
      const hpG = ctx.createLinearGradient(0, y, 0, y + 14);
      hpG.addColorStop(0, '#ffa494');
      hpG.addColorStop(0.45, '#ef4248');
      hpG.addColorStop(1, '#9e1924');
      ctx.fillStyle = hpG;
      ctx.fillRect(x, y, w * hpRatio, 14);
      // 玻璃顶光高光条
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x, y, w * hpRatio, 4.5);
      ctx.restore();
      // Boss 蓄力的血量档位（设计书 220）：还没触发的档位画成金色小刻度
      if (this.battle && !this.battle.autoSupply && !boss.def.towerOf && TD.config.bossRage) {
        ctx.fillStyle = '#ffd23f';
        TD.config.bossRage.marks.forEach((r, i) => {
          if ((boss.rageMark || 0) <= i) ctx.fillRect(x + w * r - 1.5, y - 3, 3, 20);
        });
      }
      // 阶段刻度
      if (boss.def.ai === 'boarKing') {
        ctx.fillStyle = '#fff';
        for (const r of [TD.data.boarKing.chargeBelow, TD.data.boarKing.enrageBelow]) ctx.fillRect(x + w * r - 1, y - 2, 2, 18);
      }
      if (boss.shieldMax > 0 && boss.shield > 0) {
        ctx.fillStyle = 'rgba(255,229,138,0.92)';
        S.roundRect(ctx, x, y - 6, (w * boss.shield) / boss.shieldMax, 5, 2.5);
        ctx.fill();
      }
      if (boss.def.ai === 'inkBoss') {
        ctx.fillStyle = '#fff';
        for (const r of [TD.data.inkBoss.phase2Below, TD.data.inkBoss.phase3Below, TD.data.inkBoss.phase4Below]) ctx.fillRect(x + w * r - 1, y - 2, 2, 18);
      }
      if (boss.def.ai === 'thunderKing') {
        ctx.fillStyle = '#fff';
        for (const r of [TD.data.thunderKing.phase2Below, TD.data.thunderKing.phase3Below]) ctx.fillRect(x + w * r - 1, y - 2, 2, 18);
      }
      if (boss.def.ai === 'pharaoh') {
        ctx.fillStyle = '#fff';
        for (const r of [TD.data.pharaoh.phase2Below, TD.data.pharaoh.phase3Below]) ctx.fillRect(x + w * r - 1, y - 2, 2, 18);
      }
      const bossLbl = `${boss.def.name}  ${Math.ceil(boss.hp)} / ${boss.maxHp}${boss.shield > 0 ? '  · ' + Math.ceil(boss.shield) : ''}`;
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(18,8,12,0.75)';
      ctx.fillText(bossLbl, cx, y + 13);
      ctx.fillStyle = '#fff';
      ctx.fillText(bossLbl, cx, y + 12);
      if (boss.def.ai === 'octoKing') {
        ctx.fillStyle = '#fff';
        for (const r of [TD.data.octoKing.phase2Below, TD.data.octoKing.phase3Below]) ctx.fillRect(x + w * r - 1, y - 2, 2, 18);
      }
      // 贝贝的开合倒计时、波波的触手护身（设计书 52.3）
      const ai = boss.ai || {};
      let sub = null;
      if (boss.def.ai === 'pearlClam' && ai.mode === 'hold') sub = { text: ai.open ? `张壳中！快打 ${ai.cycleTimer.toFixed(1)} 秒` : `合壳中… ${ai.cycleTimer.toFixed(1)} 秒后张开`, color: ai.open ? '#ff8ab4' : '#c9b8d6', pr: ai.cycleMax ? ai.cycleTimer / ai.cycleMax : 0 };
      if (boss.def.ai === 'octoKing' && ai.slots) sub = { text: ai.guarded ? `触手护身：还剩 ${ai.alive} 条，先打触手！` : `触手只剩 ${ai.alive} 条，快打波波！`, color: ai.guarded ? '#c9b8d6' : '#ff8ab4', pr: ai.slots.length ? ai.alive / ai.slots.length : 0 };
      if (sub) {
        ctx.fillStyle = 'rgba(40,20,10,0.65)';
        S.roundRect(ctx, x + w / 2 - 130, y + 22, 260, 22, 8);
        ctx.fill();
        ctx.fillStyle = sub.color;
        ctx.fillRect(x + w / 2 - 124, y + 36, 248 * Math.max(0, Math.min(1, sub.pr)), 5);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(sub.text, cx, y + 34);
      }
      const INT = { boarKing: ['集中火力打断冲锋！'], inkBoss: ['集中火力打断重击！'], windGiant: ['集中火力打断大风！'], thunderKing: ['集中火力打断落雷！'] };
      if (boss.ai && (boss.ai.mode === 'warn' || boss.ai.mode === 'charge') && INT[boss.def.ai]) {
        const need = boss.maxHp * TD.data[boss.def.ai].interruptRatio;
        const pr = Math.min(1, boss.ai.chargeDmg / need);
        ctx.fillStyle = 'rgba(40,20,10,0.65)';
        S.roundRect(ctx, x + w / 2 - 130, y + 22, 260, 22, 8);
        ctx.fill();
        ctx.fillStyle = '#ffd23f';
        ctx.fillRect(x + w / 2 - 124, y + 36, 248 * pr, 5);
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(INT[boss.def.ai][0], cx, y + 34);
      }
      ctx.restore();
    }

    drawSandstorm(b) {
      const ctx = this.ctx;
      const left = this.sandUntil - b.time;
      const a = Math.min(1, left, 6 - left) * 0.28;
      ctx.save();
      ctx.fillStyle = `rgba(230,190,110,${a})`;
      ctx.fillRect(0, 0, C.width, C.height);
      ctx.strokeStyle = `rgba(255,240,200,${a * 2})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 40; i++) {
        const x = (i * 97 + this.t * 600) % (C.width + 100) - 50;
        const y = (i * 53) % C.height;
        ctx.beginPath();
        ctx.moveTo(C.width - x, y);
        ctx.lineTo(C.width - x - 40, y + 4);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawSnowfall(blizzard) {
      const ctx = this.ctx;
      ctx.save();
      const n = blizzard ? 120 : 40;
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < n; i++) {
        const sp = blizzard ? 320 : 40;
        const x = (i * 131 + this.t * (blizzard ? -420 : 12) + Math.sin(this.t + i) * 10) % C.width;
        const y = (i * 71 + this.t * sp) % C.height;
        ctx.globalAlpha = blizzard ? 0.8 : 0.7;
        S.ellipse(ctx, x < 0 ? x + C.width : x, y, blizzard ? 2.5 : 2, blizzard ? 2.5 : 2, '#fff');
      }
      if (blizzard) {
        ctx.globalAlpha = 0.12; // 暴风雪时全场所有车道都结冰，白幕再厚就看不见怪了（设计书 239）
        ctx.fillRect(0, 0, C.width, C.height);
      }
      ctx.restore();
    }

    // 远程怪的弹道（设计书 95）：arrow 快箭 · rock 抛物线石块 · ice 冰锥 · lightning 瞬发闪电 · bomb 会爆炸的炸弹
    drawMonsterShot(ctx, f, k) {
      const dx = f.x1 - f.x0;
      const dy = f.y1 - f.y0;
      const TAU = Math.PI * 2;
      const hit = k > 0.93 && !f.burst;
      if (hit) f.burst = true;
      ctx.save();
      switch (f.shot) {
        case 'arrow': {
          // 箭：几乎走直线，后面拖一道亮尾，箭头朝着前进的方向
          const x = f.x0 + dx * k;
          const y = f.y0 + dy * k - Math.sin(k * Math.PI) * 14;
          const ang = Math.atan2(dy - Math.cos(k * Math.PI) * 14 * Math.PI, dx);
          const g = ctx.createLinearGradient(x, y, x - Math.cos(ang) * 46, y - Math.sin(ang) * 46);
          g.addColorStop(0, 'rgba(255,240,170,0.9)');
          g.addColorStop(1, 'rgba(255,240,170,0)');
          ctx.strokeStyle = g;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - Math.cos(ang) * 46, y - Math.sin(ang) * 46);
          ctx.stroke();
          ctx.translate(x, y);
          ctx.rotate(ang);
          ctx.fillStyle = '#6a4a2a';
          ctx.fillRect(-16, -1, 16, 2);
          ctx.fillStyle = '#e8e8f0';
          ctx.beginPath();
          ctx.moveTo(5, 0);
          ctx.lineTo(-2, -3.2);
          ctx.lineTo(-2, 3.2);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#d04a3a';
          ctx.beginPath();
          ctx.moveTo(-16, 0);
          ctx.lineTo(-20, -3);
          ctx.lineTo(-12, 0);
          ctx.lineTo(-20, 3);
          ctx.closePath();
          ctx.fill();
          if (hit) this.burst(f.x1, f.y1, '#ffe9a0', 5, 90);
          break;
        }
        case 'rock': {
          // 大石头：高高抛起，一路翻滚，落地扬起尘土碎石
          const x = f.x0 + dx * k;
          const y = f.y0 + dy * k - Math.sin(k * Math.PI) * 110;
          // 落点的影子
          ctx.fillStyle = `rgba(0,0,0,${0.12 + k * 0.2})`;
          ctx.beginPath();
          ctx.ellipse(f.x0 + dx * k, f.y0 + dy * k + 16, 10 + k * 6, 3 + k * 2, 0, 0, TAU);
          ctx.fill();
          ctx.translate(x, y);
          ctx.rotate(k * 9);
          const rg = ctx.createRadialGradient(-3, -3, 1, 0, 0, 13);
          rg.addColorStop(0, '#b4aa9a');
          rg.addColorStop(1, '#5a5248');
          ctx.fillStyle = rg;
          ctx.beginPath();
          for (let i = 0; i < 7; i++) {
            const q = (i / 7) * TAU;
            const r = 10 + ((f.seed * 97 + i * 31) % 5);
            ctx[i ? 'lineTo' : 'moveTo'](Math.cos(q) * r, Math.sin(q) * r * 0.9);
          }
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.35)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          if (hit) {
            this.burst(f.x1, f.y1, '#b8a888', 10, 150);
            this.shake = Math.max(this.shake, 4);
          }
          break;
        }
        case 'ice': {
          // 冰锥：蓝白色的尖晶，拖着一串冰屑
          const x = f.x0 + dx * k;
          const y = f.y0 + dy * k - Math.sin(k * Math.PI) * 24;
          const ang = Math.atan2(dy, dx);
          for (let i = 1; i <= 5; i++) {
            const kk = Math.max(0, k - i * 0.04);
            ctx.fillStyle = `rgba(190,235,255,${0.5 - i * 0.09})`;
            ctx.beginPath();
            ctx.arc(f.x0 + dx * kk + Math.sin(i * 7 + f.seed * 9) * 3, f.y0 + dy * kk - Math.sin(kk * Math.PI) * 24 + Math.cos(i * 5) * 3, 3.2 - i * 0.4, 0, TAU);
            ctx.fill();
          }
          TD.art.drawGlow(ctx, x, y, 22, '#8fe0ff', 0.6);
          ctx.translate(x, y);
          ctx.rotate(ang);
          const ig = ctx.createLinearGradient(-12, 0, 12, 0);
          ig.addColorStop(0, '#6ac4ee');
          ig.addColorStop(1, '#f4fcff');
          ctx.fillStyle = ig;
          ctx.beginPath();
          ctx.moveTo(14, 0);
          ctx.lineTo(-6, -4.5);
          ctx.lineTo(-12, 0);
          ctx.lineTo(-6, 4.5);
          ctx.closePath();
          ctx.fill();
          if (hit) this.burst(f.x1, f.y1, '#cfeeff', 9, 130);
          break;
        }
        case 'lightning': {
          // 闪电：没有弹道，一瞬间从怪物劈到城墙，几道分叉，持续一小会儿然后闪烁着消失
          const flick = k < 0.7 ? 1 : Math.random() < 0.6 ? 1 : 0.2;
          ctx.globalAlpha = (1 - k * 0.6) * flick;
          ctx.globalCompositeOperation = 'lighter';
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const seed = Math.floor(k * 6) + f.seed * 100;
          const rnd = (i) => {
            const v = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
            return v - Math.floor(v);
          };
          const pts = [[f.x0, f.y0 - 20]];
          const N = 9;
          for (let i = 1; i < N; i++) pts.push([f.x0 + (dx * i) / N + (rnd(i) - 0.5) * 34, f.y0 - 20 + ((f.y1 - f.y0 + 20) * i) / N + (rnd(i + 20) - 0.5) * 34]);
          pts.push([f.x1, f.y1]);
          for (const [col, w] of [['rgba(150,100,255,0.45)', 9], ['rgba(200,170,255,0.85)', 4], ['#ffffff', 1.8]]) {
            ctx.strokeStyle = col;
            ctx.lineWidth = w;
            ctx.beginPath();
            pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
            ctx.stroke();
          }
          // 分叉
          ctx.strokeStyle = 'rgba(220,200,255,0.8)';
          ctx.lineWidth = 1.6;
          for (let b = 2; b < N - 1; b += 3) {
            ctx.beginPath();
            ctx.moveTo(pts[b][0], pts[b][1]);
            ctx.lineTo(pts[b][0] + (rnd(b + 50) - 0.3) * 50, pts[b][1] + (rnd(b + 60) - 0.2) * 44);
            ctx.stroke();
          }
          TD.art.drawGlow(ctx, f.x1, f.y1, 46, '#d8b8ff', 0.7 * (1 - k));
          if (!f.burst) {
            f.burst = true;
            this.burst(f.x1, f.y1, '#e2d0ff', 10, 170);
          }
          break;
        }
        case 'bomb': {
          // 炸弹：高高抛起，冒着火星的引线，落下后一团爆炸的火球
          const x = f.x0 + dx * k;
          const y = f.y0 + dy * k - Math.sin(k * Math.PI) * 130;
          ctx.translate(x, y);
          ctx.rotate(k * 5);
          ctx.fillStyle = '#26262e';
          ctx.beginPath();
          ctx.arc(0, 0, 9, 0, TAU);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.beginPath();
          ctx.arc(-3, -3, 3, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = '#b8a070';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -9);
          ctx.quadraticCurveTo(5, -15, 9, -13);
          ctx.stroke();
          const spark = 0.6 + Math.sin(k * 90) * 0.4;
          TD.art.drawGlow(ctx, 9, -13, 14, '#ffb347', spark);
          if (hit) {
            this.burst(f.x1, f.y1, '#ff9a3c', 14, 190);
            this.fx.push({ kind: 'boom', x: f.x1, y: f.y1 + 6, life: 0.4, age: 0 });
            this.shake = Math.max(this.shake, 6);
          }
          break;
        }
      }
      ctx.restore();
    }

    drawWallSeal(b) {
      const ctx = this.ctx;
      const left = this.sealUntil - b.time;
      ctx.save();
      ctx.globalAlpha = Math.min(1, left) * 0.65;
      ctx.fillStyle = '#bfe9ff';
      ctx.fillRect(C.wallX - 68, C.fieldTop - 30, 72, C.fieldBottom - C.fieldTop + 42);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const y = C.fieldTop + i * 70;
        ctx.beginPath();
        ctx.moveTo(C.wallX - 60, y);
        ctx.lineTo(C.wallX - 20, y + 30);
        ctx.lineTo(C.wallX - 40, y + 55);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#e8f8ff';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`冰封 ${Math.ceil(left)}`, C.wallX - 32, C.fieldTop - 36);
      ctx.restore();
    }

    // 冰晶精灵的光环：英雄头上显示减速层数
    drawChill(b) {
      const ctx = this.ctx;
      const n = Math.min(3, b.chillStacks);
      ctx.save();
      for (let i = 0; i < n; i++) {
        ctx.globalAlpha = 0.85;
        S.icon(ctx, 'frost', C.heroX - 24 + i * 24, b.heroY - 118, 10);
      }
      ctx.fillStyle = '#e8f8ff';
      ctx.strokeStyle = 'rgba(30,40,70,0.8)';
      ctx.lineWidth = 3;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      const pct = Math.round(b.aspdMalus() * 100);
      ctx.strokeText(`攻速 −${pct}%`, C.heroX, b.heroY - 136);
      ctx.fillText(`攻速 −${pct}%`, C.heroX, b.heroY - 136);
      ctx.restore();
    }

    drawEmbers() {
      const ctx = this.ctx;
      ctx.save();
      for (let i = 0; i < 30; i++) {
        const x = (i * 157 + Math.sin(this.t * 0.8 + i) * 30) % C.width;
        const y = C.height - ((i * 89 + this.t * (30 + (i % 5) * 10)) % C.height);
        ctx.globalAlpha = 0.5 + Math.sin(this.t * 4 + i) * 0.3;
        S.ellipse(ctx, x, y, 2, 2, i % 3 ? '#ff8a3d' : '#ffd23f');
      }
      ctx.restore();
    }

    // 主角被控制时头顶 / 身上的表现：眩晕 = 转圈的星星；电麻 = 乱窜的电弧；冻结 = 一整块冰（设计书 119）
    drawHeroStun(b) {
      const ctx = this.ctx;
      const kind = b.heroStunKind || 'stun';
      const x = C.heroX;
      const y = b.heroY;
      ctx.save();
      if (kind === 'freeze') {
        // 冰块：半透明的浅蓝多边形 + 高光 + 底部的霜
        const w = 38;
        const top = y - 150;
        ctx.beginPath();
        ctx.moveTo(x - w, y + 8);
        ctx.lineTo(x - w - 6, y - 60);
        ctx.lineTo(x - w + 10, top + 18);
        ctx.lineTo(x - 8, top);
        ctx.lineTo(x + 14, top + 10);
        ctx.lineTo(x + w + 4, top + 34);
        ctx.lineTo(x + w + 8, y - 50);
        ctx.lineTo(x + w, y + 8);
        ctx.closePath();
        const g = ctx.createLinearGradient(x - w, top, x + w, y);
        g.addColorStop(0, 'rgba(220,245,255,0.7)');
        g.addColorStop(0.5, 'rgba(120,200,255,0.5)');
        g.addColorStop(1, 'rgba(60,140,230,0.6)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(235,250,255,0.9)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - w + 6, top + 30);
        ctx.lineTo(x - 6, top + 8);
        ctx.moveTo(x - w + 10, y - 40);
        ctx.lineTo(x - w + 8, y - 90);
        ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(160,220,255,0.25)';
        ctx.fillRect(x - w, y - 4, w * 2, 12);
      } else if (kind === 'shock') {
        // 电麻：身边乱窜的电弧，一闪一闪
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(190,225,255,0.95)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        const f = Math.floor(this.t * 16);
        for (let i = 0; i < 4; i++) {
          let px = x + Math.sin((f + i) * 12.9) * 30;
          let py = y - 20 - i * 30 - (f % 3) * 4;
          ctx.beginPath();
          ctx.moveTo(px, py);
          for (let k = 0; k < 4; k++) {
            px += Math.sin((f * 7 + i * 3 + k) * 4.1) * 16;
            py -= 14;
            ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(190,225,255,0.18)';
        ctx.beginPath();
        ctx.arc(x, y - 60, 44 + Math.sin(this.t * 30) * 4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#ffd23f';
        for (let i = 0; i < 3; i++) {
          const a = this.t * 6 + (i * Math.PI * 2) / 3;
          S.star(ctx, x + Math.cos(a) * 26, y - 100 + Math.sin(a) * 8, 6);
        }
      }
      ctx.restore();
    }

    drawRiftTimer(b) {
      const boss = b.monsters.find((m) => m.def.ai === 'inkBoss' && !m.dead);
      if (!boss || boss.ai.phase !== 4) return;
      const ctx = this.ctx;
      const tLeft = Math.max(0, boss.ai.rageTimer);
      ctx.save();
      ctx.font = 'bold 44px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(30,10,40,0.85)';
      const urgent = tLeft < 5;
      ctx.fillStyle = urgent && Math.sin(this.t * 12) > 0 ? '#ff5050' : '#e2c8ff';
      const txt = `裂隙打击 ${tLeft.toFixed(1)}`;
      ctx.strokeText(txt, C.width / 2, C.fieldTop + 70);
      ctx.fillText(txt, C.width / 2, C.fieldTop + 70);
      ctx.restore();
    }

    drawFog(b) {
      const ctx = this.ctx;
      const left = this.fogUntil - b.time;
      const a = Math.min(1, left, 5 - left) * 0.35;
      ctx.save();
      const g = ctx.createLinearGradient(0, 0, 520, 0);
      g.addColorStop(0, `rgba(110,210,100,${a})`);
      g.addColorStop(1, 'rgba(110,210,100,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 520, C.height);
      ctx.restore();
    }

    drawMist() {
      // 沼泽 / 月夜的低雾（设计书 229）：原来是实心椭圆，还被自动加了"立体渐变"，看起来是几块边缘生硬的灰色圆盘。
      // 改成一张边缘完全柔和的雾团贴图（只生成一次），拉伸着慢慢飘，大小和透明度各不相同
      if (!this.mistTex) {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 96;
        const g = c.getContext('2d');
        g.translate(128, 48);
        g.scale(1, 96 / 256);
        const rg = g.createRadialGradient(0, 0, 0, 0, 0, 128);
        rg.addColorStop(0, 'rgba(255,255,255,0.9)');
        rg.addColorStop(0.45, 'rgba(255,255,255,0.45)');
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg;
        g.fillRect(-128, -128, 256, 256);
        this.mistTex = c;
      }
      const ctx = this.ctx;
      ctx.save();
      for (let i = 0; i < 8; i++) {
        const w = 300 + ((i * 53) % 4) * 70;
        const x = ((this.t * (8 + i * 3) + i * 230) % (C.width + w * 2)) - w;
        const y = C.fieldTop + 30 + ((i * 97) % (C.fieldBottom - C.fieldTop - 40));
        ctx.globalAlpha = 0.14 + ((i * 37) % 5) * 0.025 + Math.sin(this.t * 0.4 + i) * 0.03;
        ctx.drawImage(this.mistTex, x - w / 2, y - w * 0.1, w, w * 0.2);
      }
      ctx.restore();
    }

    // 火把照亮的范围：正好是英雄在暗夜里的射程
    torchEdge(b) {
      return C.wallX + b.range;
    }

    // 暗夜（设计书 57.2）：一块几乎全黑的幕布，只有火把、飞行中的箭、命中火花、爆炸和闪电能在上面"挖"出光
    // 暗夜里是否显示怪物的眼睛：默认不显示（真正的全黑，设计书 69），设置里可以打开
    showDarkEyes() {
      const g = TD.game;
      return !!(g && g.save && g.save.settings && g.save.settings.darkEyes);
    }

    drawDarkness(b) {
      const ctx = this.ctx;
      const K = 0.5; // 半分辨率画遮罩，放大后边缘本来就是柔的
      if (!this.darkCanvas) {
        this.darkCanvas = document.createElement('canvas');
        this.darkCanvas.width = C.width * K;
        this.darkCanvas.height = C.height * K;
      }
      const dc = this.darkCanvas.getContext('2d');
      dc.setTransform(1, 0, 0, 1, 0, 0);
      dc.globalCompositeOperation = 'source-over';
      dc.clearRect(0, 0, C.width * K, C.height * K);
      // 全屏闪光（雷霆等）会让黑幕整体变薄
      let flash = 0;
      for (const f of this.fx) if (f.kind === 'flash' && f.age >= 0) flash = Math.max(flash, (1 - f.age / f.life) * 0.55);
      dc.fillStyle = `rgba(0,0,0,${1 - flash})`;
      dc.fillRect(0, 0, C.width * K, C.height * K);
      dc.scale(K, K);
      dc.globalCompositeOperation = 'destination-out';
      const hole = (x, y, r, a) => {
        if (r <= 0 || a <= 0) return;
        const g = dc.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(0,0,0,${a})`);
        g.addColorStop(0.55, `rgba(0,0,0,${a * 0.7})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        dc.fillStyle = g;
        dc.fillRect(x - r, y - r, r * 2, r * 2);
      };
      // 城墙上的火把：照到射程边缘为止，会轻轻摇晃
      const midY = (C.fieldTop + C.fieldBottom) / 2;
      const flick = Math.sin(this.t * 9) * 6 + Math.sin(this.t * 23) * 3;
      const reach = b.range + 40 + flick;
      dc.save();
      dc.translate(C.wallX - 40, midY);
      dc.scale(1, 0.95);
      const tg = dc.createRadialGradient(0, 0, 0, 0, 0, reach);
      tg.addColorStop(0, 'rgba(0,0,0,1)');
      tg.addColorStop(0.72, 'rgba(0,0,0,0.92)');
      tg.addColorStop(0.9, 'rgba(0,0,0,0.45)');
      tg.addColorStop(1, 'rgba(0,0,0,0)');
      dc.fillStyle = tg;
      dc.fillRect(-reach, -reach, reach * 2, reach * 2);
      dc.restore();
      // 冰冻 / 毒雾等车道效果发着微光
      const lh = (C.fieldBottom - C.fieldTop) / b.lanes;
      for (const e of b.laneEffects) {
        const fade = Math.min(1, (e.until - b.time) * 2);
        dc.fillStyle = `rgba(0,0,0,${0.18 * fade})`;
        dc.fillRect(C.wallX, C.fieldTop + e.lane * lh, C.width - C.wallX, lh);
      }
      // 飞行中的箭和法球各带一团小光
      for (const p of b.projectiles) if (!p.done) hole(p.x, p.y, p.crit ? 80 : 60, 0.9);
      // 命中火花、爆炸、闪电
      for (const f of this.fx) {
        if (f.age < 0) continue;
        const k = 1 - f.age / f.life;
        if (f.kind === 'glow') hole(f.x, f.y, f.r * 2.6, k);
        else if (f.kind === 'boom') hole(f.x, f.y - 10, 150, k);
        else if (f.kind === 'bolt') hole(f.x, f.y, 190, k);
        else if (f.kind === 'fallArrow') hole(f.x, f.y, 50, k * 0.7);
        else if (f.kind === 'ring') hole(f.x, f.y, (f.r0 + (f.r1 - f.r0) * (1 - k)) * 1.4, k * 0.8);
      }
      if (this.vfx) for (const [x, y, r, a] of this.vfx.lights()) hole(x, y, r, a);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.darkCanvas, 0, 0, C.width, C.height);
      // 黑暗里的眼睛：偶尔眨一下
      const edge = this.torchEdge(b);
      ctx.globalCompositeOperation = 'lighter';
      for (const e of this.darkEyes || []) {
        const ph = (this.t * 0.7 + e.id * 0.61) % 4;
        if (ph < 0.12) continue;
        const a = Math.min(1, (e.x - edge + 30) / 60);
        const ey = e.y - e.size * (e.flying ? 0.75 : 1.0);
        const ex = e.x - e.size * 0.3;
        TD.art.drawGlow(ctx, ex + e.size * 0.17, ey, 10 + e.size * 0.25, '#ffd84a', 0.35 * a);
        S.ellipse(ctx, ex, ey, 2.6, 1.9, `rgba(255,236,120,${a})`);
        S.ellipse(ctx, ex + e.size * 0.35, ey, 2.6, 1.9, `rgba(255,236,120,${a})`);
      }
      ctx.restore();
    }

    drawWallWarning(b) {
      const ratio = b.wall.hp / b.wall.max;
      if (ratio >= 0.1 || b.over) return;
      const ctx = this.ctx;
      const a = 0.25 + Math.abs(Math.sin(this.t * 5)) * 0.25;
      if (!this._wallWarnGrad) {
        const g = ctx.createRadialGradient(C.width / 2, C.height / 2, C.height * 0.35, C.width / 2, C.height / 2, C.width * 0.7);
        g.addColorStop(0, 'rgba(255,0,0,0)');
        g.addColorStop(1, 'rgba(255,0,0,1)');
        this._wallWarnGrad = g;
      }
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = this._wallWarnGrad;
      ctx.fillRect(0, 0, C.width, C.height);
      ctx.restore();
    }

    drawFx(dt) {
      const ctx = this.ctx;
      const keep = [];
      // 怪物很多时特效太多会拖慢画面：每帧最多画 120 个小特效（火花、碎石、光晕、烟）和 24 个飘字，多出来的只计时不画（设计书 74.5）
      let cheap = 0;
      let texts = 0;
      // 全屏闪光不叠加（设计书 239）：一次清场会同时触发几十个（天罚对每只怪各劈一道雷、每道雷都闪一下），
      // 几十层半透明叠起来就成了不透明，整屏什么都看不见。每帧只画最强的那一个
      let flashTop = null;
      let flashA = 0;
      for (const f of this.fx) {
        if (f.kind !== 'flash' || f.age + dt < 0 || f.age + dt > f.life) continue;
        const a = 1 - (f.age + dt) / f.life;
        if (a > flashA) {
          flashA = a;
          flashTop = f;
        }
      }
      for (const f of this.fx) {
        f.age += dt;
        if (f.age < 0) {
          keep.push(f);
          continue;
        }
        if (f.age > f.life) continue;
        keep.push(f);
        if (f.kind === 'text') {
          if (++texts > 24 && !f.crit) continue;
        } else if (CHEAP_FX[f.kind] && ++cheap > 120) continue;
        const k = f.age / f.life;
        ctx.save();
        switch (f.kind) {
          case 'speech': {
            // 英雄台词气泡：弹出（0.18 秒放大回弹）→ 停留 → 最后 0.35 秒淡出并微微上浮；跟着英雄的高度走
            const rm = this.reduceMotion();
            const inK = Math.min(1, f.age / 0.18);
            const pop = rm ? 1 : inK < 1 ? 0.6 + 0.4 * easeOut(inK) + Math.sin(inK * Math.PI) * 0.08 : 1;
            const outK = Math.max(0, (f.age - f.life + 0.35) / 0.35);
            ctx.globalAlpha = Math.min(1, f.age / 0.12) * (1 - outK);
            const hy = this.battle && this.battle.heroY ? this.battle.heroY - 78 : f.y;
            const ax = f.x;
            const ay = Math.max(C.fieldTop + 52, hy) - (rm ? 0 : outK * 8);
            ctx.font = `600 17px ${FLOAT.font}`;
            const tw = ctx.measureText(f.str).width;
            const pw = tw + 26;
            const ph = 34;
            ctx.translate(ax, ay);
            ctx.scale(pop, pop);
            // 气泡左下角对着英雄，尾巴从左下伸出
            const bx = -10;
            const by = -ph - 9;
            ctx.shadowColor = 'rgba(0,0,0,0.35)';
            ctx.shadowBlur = 8;
            ctx.shadowOffsetY = 2;
            ctx.fillStyle = 'rgba(250,247,240,0.96)';
            S.roundRect(ctx, bx, by, pw, ph, 12);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(bx + 12, by + ph - 1);
            ctx.quadraticCurveTo(bx + 10, by + ph + 6, bx + 2, by + ph + 10);
            ctx.quadraticCurveTo(bx + 16, by + ph + 6, bx + 24, by + ph - 1);
            ctx.closePath();
            ctx.fill();
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;
            ctx.fillStyle = '#2a2433';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(f.str, bx + 13, by + ph / 2 + 1);
            break;
          }
          case 'text': {
            if (f.ui) {
              // 提示飘字：淡入 → 上浮（ease-out）→ 淡出；减少动效时只淡入淡出
              const rise = this.reduceMotion() ? 0 : FLOAT.rise;
              ctx.globalAlpha = Math.min(1, k / 0.12) * (1 - easeOut(Math.max(0, (k - 0.6) / 0.4)));
              ctx.font = `${FLOAT.weight} ${f.size}px ${FLOAT.font}`;
              ctx.textAlign = 'center';
              ctx.lineJoin = 'round';
              ctx.lineWidth = 2;
              ctx.strokeStyle = FLOAT.stroke;
              const ty = f.y - rise * easeOut(k);
              ctx.strokeText(f.str, f.x, ty);
              ctx.fillStyle = f.color;
              ctx.fillText(f.str, f.x, ty);
              break;
            }
            f.y += f.vy * dt;
            f.vy *= Math.pow(0.1, dt);
            const pop = f.crit ? 1 + Math.max(0, 0.45 - f.age * 2.4) : 1;
            ctx.globalAlpha = 1 - Math.max(0, k - 0.6) / 0.4;
            ctx.font = `bold ${Math.round(f.size * pop)}px "Trebuchet MS", sans-serif`;
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            // 长句子（英文台词）别被屏幕边缘裁掉：第一次画时量一下宽度，把中心挪进屏幕（设计书 226）
            if (f.fitted === undefined) {
              const tw = ctx.measureText(f.str).width;
              f.fitted = true;
              if (tw > 60) f.x = Math.max(tw / 2 + 10, Math.min(C.width - tw / 2 - 10, f.x));
            }
            if (f.crit) {
              ctx.lineWidth = 7.5;
              ctx.strokeStyle = 'rgba(255,150,20,0.45)';
              ctx.strokeText(f.str, f.x, f.y);
            }
            ctx.lineWidth = f.crit ? 4.4 : 3.8;
            ctx.strokeStyle = f.crit ? 'rgba(54,22,8,0.92)' : 'rgba(34,22,14,0.86)';
            ctx.strokeText(f.str, f.x, f.y);
            ctx.fillStyle = f.color;
            ctx.fillText(f.str, f.x, f.y);
            break;
          }
          case 'glow':
            TD.art.drawGlow(ctx, f.x, f.y, f.r * (0.7 + k * 0.6), f.color, (1 - k) * (f.a || 1), !f.soft);
            break;
          case 'spirit':
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.vx *= Math.pow(0.3, dt);
            TD.art.drawGlow(ctx, f.x, f.y, f.r * (1 - k * 0.5), f.color, (1 - k) * 0.9, true);
            break;
          case 'spark':
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.vy += 400 * dt;
            ctx.globalAlpha = 1 - k;
            S.ellipse(ctx, f.x, f.y, f.r, f.r, f.color);
            break;
          case 'rock':
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.vy += 600 * dt;
            ctx.globalAlpha = 1 - k;
            ctx.fillStyle = '#8f8676';
            ctx.fillRect(f.x, f.y, f.r * 2, f.r * 2);
            break;
          case 'coin':
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.vy += 500 * dt;
            ctx.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3;
            S.coin(ctx, f.x, f.y, 6, 'copper');
            break;
          case 'poof':
            ctx.globalAlpha = 1 - k;
            S.ellipse(ctx, f.x, f.y, f.r * (0.6 + k), f.r * (0.6 + k), 'rgba(255,255,255,0.8)');
            ctx.fillStyle = '#ffe28a';
            S.star(ctx, f.x, f.y - k * 30, 8 * (1 - k) + 2);
            break;
          case 'ring':
            if (typeof f.color === 'string' && f.color[0] === '#') {
              // 十六进制色 + 线宽 w + 压扁 flat：扩散的描边光环（和 vfx.js 的 ring 一样，设计书 236）。
              // 以前这种写法也走下面的"前缀色 + 透明度"分支，拼出无效颜色，结果画成一块沿用上一次填充色的实心圆盘
              const a = 1 - k;
              const r = f.r0 + (f.r1 - f.r0) * (1 - Math.pow(1 - k, 2.2));
              ctx.globalCompositeOperation = 'lighter';
              ctx.translate(f.x, f.y);
              if (f.flat) ctx.scale(1, f.flat);
              ctx.strokeStyle = TD.art.rgba(f.color, 0.25 * a);
              ctx.lineWidth = (f.w || 3) * 3;
              ctx.beginPath();
              ctx.arc(0, 0, r, 0, Math.PI * 2);
              ctx.stroke();
              ctx.strokeStyle = TD.art.rgba(f.color, 0.9 * a);
              ctx.lineWidth = f.w || 3;
              ctx.stroke();
              break;
            }
            ctx.globalAlpha = 1 - k;
            ctx.fillStyle = f.color + (0.35 * (1 - k)).toFixed(2) + ')';
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r0 + (f.r1 - f.r0) * k, 0, Math.PI * 2);
            ctx.fill();
            break;
          case 'fallArrow': {
            const yy = f.y - 140 * (1 - k);
            ctx.strokeStyle = '#8a5a3c';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(f.x + 10 * (1 - k), yy - 26);
            ctx.lineTo(f.x, yy);
            ctx.stroke();
            if (k > 0.8 && !f.burst) {
              f.burst = true;
              this.burst(f.x, f.y, '#fff3c4', 3, 80);
            }
            break;
          }
          case 'bolt': {
            ctx.globalAlpha = 1 - k;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            // 小闪电（雷鸣箭袋）只从目标头顶 200 像素处落下
            const top = f.small ? Math.max(0, f.y - 200) : 0;
            let x = f.x + 30;
            ctx.moveTo(x, top);
            for (let y = top; y < f.y; y += f.small ? 25 : 40) {
              x = f.x + (Math.sin(y * 0.3 + f.seed * 10) * (f.small ? 14 : 26) * (1 - (y - top) / (f.y - top)));
              ctx.lineTo(x, y);
            }
            ctx.lineTo(f.x, f.y);
            ctx.strokeStyle = 'rgba(176,122,255,0.34)';
            ctx.lineWidth = f.small ? 11 : 18;
            ctx.stroke();
            ctx.strokeStyle = '#d9b8ff';
            ctx.lineWidth = f.small ? 3.5 : 6.5;
            ctx.stroke();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = f.small ? 1.5 : 2.4;
            ctx.stroke();
            TD.art.drawGlow(ctx, f.x, f.y, (f.small ? 32 : 52) * (1 - k * 0.4), '#c58cff', 0.72 * (1 - k));
            S.ellipse(ctx, f.x, f.y, 40 * (1 - k) + 10, 18 * (1 - k) + 4, 'rgba(235,215,255,0.62)');
            break;
          }
          case 'boom':
            ctx.globalAlpha = 1 - k;
            S.ellipse(ctx, f.x, f.y - 10, 20 + k * 40, 16 + k * 30, '#ffb347');
            S.ellipse(ctx, f.x, f.y - 10, 10 + k * 26, 8 + k * 20, '#fff3c4');
            break;
          case 'spit': {
            const x = f.x0 + (f.x1 - f.x0) * k;
            const y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * 60;
            if (f.shot) {
              this.drawMonsterShot(ctx, f, k);
              break;
            }
            if (f.fire) S.ellipse(ctx, x, y, 8, 8, '#ffb347', '#e04848', 2);
            else if (f.bubble) S.ellipse(ctx, x, y, 7, 7, 'rgba(190,235,255,0.5)', '#7ad0ff', 1.5);
            else if (f.pearl) S.ellipse(ctx, x, y, 8, 8, '#fff6fb', '#c9a0c0', 2);
            else if (f.ink) S.ellipse(ctx, x, y, 7, 7, '#e48ac0', '#9a3a78', 2);
            else S.ellipse(ctx, x, y, 6, 6, '#9df58a', '#3d7a2f', 1.5);
            if (k > 0.9 && !f.burst && !f.bubble) {
              f.burst = true;
              this.burst(f.x1, f.y1, f.fire ? '#ff8a3d' : f.pearl ? '#ffe6f2' : f.ink ? '#e48ac0' : '#7dff9a', 6, 100);
            }
            break;
          }
          case 'chain': {
            ctx.globalAlpha = 1 - k;
            if (f.straight) {
              // 穿云箭：一道白色的直线
              ctx.strokeStyle = f.color ? S.lighten(f.color, 0.5) : 'rgba(255,250,220,0.9)';
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.moveTo(f.x0, f.y0);
              ctx.lineTo(f.x, f.y);
              ctx.stroke();
              break;
            }
            const cCol = f.color || '#b07aff';
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(f.x0, f.y0);
            const segs = 5;
            for (let i = 1; i < segs; i++) {
              const tt = i / segs;
              ctx.lineTo(f.x0 + (f.x - f.x0) * tt + (Math.random() - 0.5) * 18, f.y0 + (f.y - f.y0) * tt + (Math.random() - 0.5) * 18);
            }
            ctx.lineTo(f.x, f.y);
            ctx.strokeStyle = TD.art.rgba(cCol, 0.36);
            ctx.lineWidth = 10;
            ctx.stroke();
            ctx.strokeStyle = f.color ? S.lighten(f.color, 0.45) : '#e2c8ff';
            ctx.lineWidth = 3.8;
            ctx.stroke();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            break;
          }
          case 'splash':
            ctx.globalAlpha = 1 - k;
            if (f.color) {
              // 爆炸的颜色跟武器品质走（设计书 78.4）
              const rg = TD.art.rgba;
              if (f.magic) S.ellipse(ctx, f.x, f.y, f.r * (0.4 + k * 0.6), f.r * (0.3 + k * 0.45), rg(f.color, 0.45), f.color, 3);
              else {
                S.ellipse(ctx, f.x, f.y, f.r * (0.4 + k * 0.6), f.r * (0.3 + k * 0.45), rg(f.color, 0.55));
                S.ellipse(ctx, f.x, f.y, f.r * (0.2 + k * 0.4), f.r * (0.15 + k * 0.3), rg(S.lighten(f.color, 0.65), 0.85));
              }
            } else if (f.magic) {
              S.ellipse(ctx, f.x, f.y, f.r * (0.4 + k * 0.6), f.r * (0.3 + k * 0.45), 'rgba(197,140,255,0.45)', '#b07aff', 3);
            } else {
              S.ellipse(ctx, f.x, f.y, f.r * (0.4 + k * 0.6), f.r * (0.3 + k * 0.45), 'rgba(255,179,71,0.55)');
              S.ellipse(ctx, f.x, f.y, f.r * (0.2 + k * 0.4), f.r * (0.15 + k * 0.3), 'rgba(255,243,196,0.8)');
            }
            break;
          case 'dustWarn': {
            const pulse = 0.5 + Math.abs(Math.sin(f.age * 12)) * 0.5;
            ctx.globalAlpha = pulse;
            S.ellipse(ctx, f.x, f.y + 6, 46, 16, 'rgba(217,130,43,0.35)', '#d9822b', 3);
            ctx.fillStyle = '#d9822b';
            ctx.font = 'bold 26px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('!', f.x, f.y - 14);
            break;
          }
          case 'scorch': {
            // 爆炸留在地上的焦痕：一块深色的椭圆，边缘一圈暗红的余烬，慢慢淡去
            const a = (1 - k) * 0.5;
            const rg = ctx.createRadialGradient(f.x, f.y, 1, f.x, f.y, f.r);
            rg.addColorStop(0, `rgba(10,8,8,${a})`);
            rg.addColorStop(0.7, `rgba(20,12,10,${a * 0.6})`);
            rg.addColorStop(1, 'rgba(20,12,10,0)');
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.ellipse(f.x, f.y, f.r, f.r * 0.45, 0, 0, Math.PI * 2);
            ctx.fill();
            if (k < 0.5) {
              ctx.strokeStyle = `rgba(255,110,40,${(0.5 - k) * 0.7})`;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.ellipse(f.x, f.y, f.r * 0.8, f.r * 0.35, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
            break;
          }
          case 'waveSweep': {
            const sx = C.width * (1.15 - k * 1.3);
            const g = ctx.createLinearGradient(sx - 140, 0, sx + 140, 0);
            const c = f.last ? '255,90,70' : '255,226,150';
            g.addColorStop(0, `rgba(${c},0)`);
            g.addColorStop(0.5, `rgba(${c},${(f.last ? 0.38 : 0.28) * Math.sin(k * Math.PI)})`);
            g.addColorStop(1, `rgba(${c},0)`);
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = g;
            ctx.fillRect(sx - 140, C.fieldTop - 30, 280, C.fieldBottom - C.fieldTop + 60);
            break;
          }
          case 'deathPop': {
            const c = f.c;
            if (!c || !c.canvas) break;
            const sc = 1 + 0.22 * k;
            ctx.globalAlpha = (1 - k) * 0.85;
            ctx.drawImage(c.canvas, f.x - c.ox * sc, f.y - c.oy * sc, c.w * sc, c.h * sc);
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = (1 - k) * 0.4;
            ctx.drawImage(c.canvas, f.x - c.ox * sc, f.y - c.oy * sc, c.w * sc, c.h * sc);
            break;
          }
          case 'flash':
            if (f !== flashTop) break;
            // 减少动效（光敏感的玩家）：全屏闪光只剩四分之一的强度
            ctx.globalAlpha = (1 - k) * 0.5 * (this.reduceMotion() ? 0.25 : 1);
            ctx.fillStyle = f.color;
            ctx.fillRect(0, 0, C.width, C.height);
            break;
          case 'clang':
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            for (let i = 0; i < 4; i++) {
              const a = (i * Math.PI) / 2 + 0.6;
              ctx.beginPath();
              ctx.moveTo(f.x + Math.cos(a) * 4, f.y + Math.sin(a) * 4);
              ctx.lineTo(f.x + Math.cos(a) * (8 + k * 10), f.y + Math.sin(a) * (8 + k * 10));
              ctx.stroke();
            }
            break;
          case 'banner': {
            // 波次横幅：细字，淡入淡出，不再有暗带；Boss 波次下面一条强调色细线
            const inK = easeOut(Math.min(1, f.age / 0.3));
            const outK = 1 - easeOut(Math.max(0, (f.age - f.life + 0.45) / 0.45));
            ctx.globalAlpha = Math.min(inK, outK);
            const rm = this.reduceMotion();
            const dy = rm ? 0 : (1 - inK) * 10;
            // Boss 登场的标题卡还在（中心 150 / 170、高 74～138）：横幅挪到卡片下面，不压在 Boss 的台词上（设计书 241）
            let by = 235;
            const card = this.vfx && this.vfx.fx.find((c) => c.kind === 'bossCard' && c.age < c.life);
            if (card) by = (card.major ? 170 : 150) + (TD.compactHud() ? 20 : 0) + ((card.major ? 112 : 74) + (card.quote ? 26 : 0)) / 2 + 44;
            ctx.font = `300 34px ${FLOAT.font}`;
            if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
            ctx.textAlign = 'center';
            // 文字后面一团很柔的椭圆暗影（边缘完全透明、不成带）：亮色关卡（云端、雪原）和密集怪群前，细体白字也能读清（设计书 266）
            {
              const tw = ctx.measureText(f.str).width;
              const cx = C.width / 2;
              const cy = by + dy - 11;
              const rx = tw / 2 + 90;
              ctx.save();
              ctx.translate(cx, cy);
              ctx.scale(1, 46 / rx);
              const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
              g.addColorStop(0, 'rgba(10,12,28,0.42)');
              g.addColorStop(0.55, 'rgba(10,12,28,0.26)');
              g.addColorStop(1, 'rgba(10,12,28,0)');
              ctx.fillStyle = g;
              ctx.beginPath();
              ctx.arc(0, 0, rx, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
            ctx.shadowColor = 'rgba(8,12,24,0.8)';
            ctx.shadowBlur = 10;
            ctx.fillStyle = 'rgba(255,255,255,0.97)';
            ctx.fillText(f.str, C.width / 2, by + dy);
            ctx.shadowBlur = 0;
            if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
            if (f.boss) {
              const w = Math.min(220, ctx.measureText(f.str).width + 40) * (rm ? 1 : easeOut(Math.min(1, f.age / 0.5)));
              ctx.fillStyle = FLOAT.accent;
              ctx.fillRect(C.width / 2 - w / 2, by + 15, w, 2);
            }
            break;
          }
        }
        ctx.restore();
      }
      this.fx = keep.length > 600 ? keep.slice(-600) : keep;
      // Boss 标题卡显示期间，给界面层加一个标记：顶部的提示胶囊暂时淡出，不盖住标题卡（设计书 242）
      const cardOn = !!(this.vfx && this.vfx.fx.some((c) => c.kind === 'bossCard' && c.age < c.life));
      if (cardOn !== this._cardOn && typeof document !== 'undefined') {
        this._cardOn = cardOn;
        const ui = document.getElementById('ui');
        if (ui) ui.classList.toggle('boss-card-on', cardOn);
      }
    }

    laneAt(y) {
      if (!this.battle) return -1;
      if (y < C.fieldTop || y > C.fieldBottom) return -1;
      const h = (C.fieldBottom - C.fieldTop) / this.battle.lanes;
      return Math.floor((y - C.fieldTop) / h);
    }
  }

  TD.Renderer = Renderer;
})((globalThis.TD = globalThis.TD || {}));
