// 光影手绘场景（设计书第 54 章）：景深分层、主光源、光束、漂浮光点、景深雾、前景剪影、暗角
// 静态的层全部预渲染成画布，每帧只做少量 drawImage；不使用 canvas filter（模糊用"小画布画、放大显示"）
(function (TD) {
  'use strict';

  const C = TD.config;
  const A = (TD.art = {});
  // 开关（性能排查 / 低画质用）
  A.opts = { lit: true, motes: true, front: true, shafts: true, glow: true };
  const W = C.width;
  const H = C.height;

  // 可复现的伪随机（同一章节每次画出来一样）
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function rgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  A.rgba = rgba;

  // ---------- 光晕贴图（加色混合用） ----------
  const glowCache = {};
  // 白色核心 + 指定颜色外圈 + 透明边缘
  A.glow = function (color, core) {
    const key = color + (core ? 'c' : '');
    if (glowCache[key]) return glowCache[key];
    const c = canvas(64, 64);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    if (core) grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(core ? 0.18 : 0, rgba(color, 0.9));
    grd.addColorStop(0.45, rgba(color, 0.32));
    grd.addColorStop(1, rgba(color, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return (glowCache[key] = c);
  };

  // 在 (x, y) 画一个半径 r 的加色光晕
  A.drawGlow = function (ctx, x, y, r, color, alpha, core) {
    const prevOp = ctx.globalCompositeOperation;
    const prevA = ctx.globalAlpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = prevA * (alpha === undefined ? 1 : alpha);
    ctx.drawImage(A.glow(color, core), x - r, y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = prevOp;
    ctx.globalAlpha = prevA;
  };

  // ---------- 章节光影设定（设计书 54.4） ----------
  const PALETTES = {
    meadow: {
      sky: ['#0f2a44', '#2d6577', '#f0ad68'],
      sun: { x: 1060, y: 40, r: 330, color: '#ffd28a' },
      far: ['#2c5d6c', '#356b62'],
      haze: '#f6c58a',
      ground: ['#123238', '#18402a', '#10301d'],
      lane: '#ffd98e',
      laneEdge: '#a8c86a',
      tuft: '#163824',
      tuftTip: '#bde07a',
      flowers: ['#ffe9a0', '#9fe8ff', '#ffb0d0'],
      fore: '#08160f',
      rim: '#ffcf7a',
      mote: '#ffe7a8',
      fog: '#9fd0d8',
      shafts: '#ffe0a0',
      window: '#ffcf6a',
      shape: 'forest',
    },
    desert: {
      sky: ['#2a1f4a', '#9a5a6a', '#ffc98a'],
      sun: { x: 1000, y: 70, r: 360, color: '#ffd59a' },
      far: ['#7a4a52', '#9a5e4a'],
      haze: '#ffc88a',
      ground: ['#4a3036', '#5e3f2c', '#4a3020'],
      lane: '#ffe2a6',
      laneEdge: '#e0b070',
      tuft: '#2e1c14',
      tuftTip: '#ffcf80',
      flowers: ['#ffe6a0', '#ffd27a'],
      fore: '#140c0a',
      rim: '#ffcc88',
      mote: '#ffe2a8',
      fog: '#f0b88a',
      shafts: '#ffe2b0',
      window: '#ffcf6a',
      shape: 'dunes',
    },
    swamp: {
      sky: ['#070a1c', '#22285a', '#5f6a9a'],
      sun: { x: 1080, y: 46, r: 260, color: '#d8ecff' },
      far: ['#2a3150', '#323c58'],
      haze: '#9fb0d8',
      ground: ['#0f1824', '#13241e', '#0c1812'],
      lane: '#c8f0e8',
      laneEdge: '#6fa89a',
      tuft: '#08120e',
      tuftTip: '#8fd8b8',
      flowers: ['#7affd0', '#b08aff', '#7ad8ff'],
      fore: '#04080a',
      rim: '#bfe0ff',
      mote: '#9fffe0',
      fog: '#8aa0c8',
      shafts: '#cfe4ff',
      window: '#9fffd0',
      shape: 'deadtrees',
    },
    snow: {
      sky: ['#040c22', '#10305a', '#3a6a8a'],
      sun: { x: 300, y: 30, r: 240, color: '#bfffe8' },
      far: ['#2a4668', '#3a5a80'],
      haze: '#a8d8f0',
      ground: ['#16263e', '#1c3352', '#15253c'],
      lane: '#cfe8ff',
      laneAlpha: 0.5,
      laneEdge: '#9fd0ee',
      tuft: '#0c1a2a',
      tuftTip: '#dff4ff',
      flowers: ['#bff4ff', '#9fe8ff', '#d8f0ff'],
      fore: '#040a14',
      rim: '#bfeaff',
      mote: '#e0f8ff',
      fog: '#a8d0f0',
      shafts: null,
      window: '#ffd27a',
      shape: 'mountains',
    },
    lava: {
      sky: ['#06030a', '#24080e', '#6a1a12'],
      sun: { x: 820, y: 96, r: 380, color: '#ff7a3a' },
      far: ['#2a1216', '#341418'],
      haze: '#ff6a2a',
      ground: ['#24141a', '#2e1820', '#1c0f12'],
      lane: '#ffb47a',
      laneEdge: '#ff7a3d',
      tuft: '#08040a',
      tuftTip: '#ff8a4a',
      flowers: ['#ff8a3d', '#ffcf6a', '#ff5a3a'],
      fore: '#040204',
      rim: '#ff9a5a',
      mote: '#ffb060',
      fog: '#7a2a2a',
      shafts: null,
      window: '#ff9a4a',
      shape: 'volcano',
    },
    cloud: {
      sky: ['#2e3a7a', '#b080b0', '#ffd8c4'],
      sun: { x: 1020, y: 60, r: 340, color: '#ffe2c8' },
      far: ['#7a76b0', '#9a90c8'],
      haze: '#ffd8e0',
      ground: ['#4a5690', '#5c68a8', '#4a5490'],
      lane: '#ffe8f0',
      laneAlpha: 0.55,
      laneEdge: '#ffd8e8',
      tuft: '#3c467c',
      tuftTip: '#ffffff',
      flowers: ['#ffb0d0', '#ffe9a0', '#a0e0ff'],
      fore: '#1a1c3a',
      rim: '#ffe0c8',
      mote: '#ffffff',
      fog: '#d8c8f0',
      shafts: '#fff0e0',
      window: '#ffe6a0',
      shape: 'clouds',
    },
    sea: {
      sky: ['#10203e', '#3a5a8a', '#ff9a7a'],
      sun: { x: 960, y: 84, r: 360, color: '#ffc08a' },
      far: ['#2a4a6a', '#3a5a78'],
      haze: '#ffb08a',
      ground: ['#2a2a3a', '#3e3540', '#2a2430'],
      lane: '#ffdcb6',
      laneEdge: '#e0a080',
      tuft: '#18161e',
      tuftTip: '#ffc890',
      flowers: ['#9fe8ff', '#ffb0d0', '#ffe0a0'],
      fore: '#08080e',
      rim: '#ffb890',
      mote: '#ffe0c8',
      fog: '#c8a0b0',
      shafts: '#ffd8b0',
      window: '#ffd27a',
      shape: 'sea',
    },
    // 第八至十章（设计书 75）
    moon: {
      sky: ['#05060f', '#1c2050', '#6a6ab0'],
      sun: { x: 300, y: 56, r: 300, color: '#cfd8ff' },
      far: ['#1a1e3c', '#242a4a'],
      haze: '#8a90d0',
      ground: ['#0c1020', '#121830', '#0a0e1c'],
      lane: '#b8c4f0',
      laneEdge: '#6a78b8',
      tuft: '#080a16',
      tuftTip: '#9aa8e8',
      flowers: ['#b8a0ff', '#8ad0ff', '#e0e8ff'],
      fore: '#03040a',
      rim: '#bcc8ff',
      mote: '#c8d0ff',
      fog: '#7a82c0',
      shafts: '#c8d4ff',
      window: '#ffe08a',
      shape: 'castle',
    },
    forge: {
      sky: ['#0a0406', '#2a1018', '#8a3a22'],
      sun: { x: 700, y: 110, r: 400, color: '#ff8a3a' },
      far: ['#1c0e12', '#2a1418'],
      haze: '#ff7a3a',
      ground: ['#241618', '#30201c', '#1c1214'],
      lane: '#ffc08a',
      laneEdge: '#c06a3a',
      tuft: '#0c0608',
      tuftTip: '#ff9a5a',
      flowers: ['#ff8a3d', '#ffd070', '#ff5a3a'],
      fore: '#050204',
      rim: '#ffa060',
      mote: '#ffb878',
      fog: '#8a3a2a',
      shafts: null,
      window: '#ffa04a',
      shape: 'forge',
    },
    void: {
      sky: ['#07031a', '#2a1060', '#a050c8'],
      sun: { x: 860, y: 70, r: 380, color: '#e0a0ff' },
      far: ['#2a1a58', '#3a2470'],
      haze: '#c080f0',
      ground: ['#1c1240', '#281a56', '#1a1038'],
      lane: '#e8c8ff',
      laneAlpha: 0.55,
      laneEdge: '#b080e8',
      tuft: '#140c30',
      tuftTip: '#e0b0ff',
      flowers: ['#ff9ae8', '#9ae0ff', '#f0e0ff'],
      fore: '#08041a',
      rim: '#e0b0ff',
      mote: '#f0d0ff',
      fog: '#9a6ad8',
      shafts: '#e8c8ff',
      window: '#ffe6a0',
      shape: 'shards',
    },
  };
  A.palettes = PALETTES;

  A.paletteFor = function (theme) {
    if (theme && theme.art && PALETTES[theme.art]) return PALETTES[theme.art];
    return null;
  };

  // ---------- 远景形状 ----------
  // 一排圆冠树林的剪影：用很多重叠的椭圆拼出起伏的树冠线
  function treeLine(g, r, base, height, color, step) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-50, H);
    g.lineTo(-50, base);
    for (let x = -50; x <= W + 60; x += step) {
      const h = height * (0.6 + r() * 0.5);
      g.moveTo(x + step, base);
      g.ellipse(x + step / 2, base - h * 0.55, step * (0.6 + r() * 0.3), h * 0.6, 0, 0, Math.PI * 2);
    }
    g.fill();
    g.fillRect(-50, base - 4, W + 120, H);
  }

  // ---------- 场景预渲染 ----------
  // 返回 { back, shafts, front }：back 画在最底下，shafts 每帧加色叠加，front 盖在所有战斗物体之上
  // ---------- 各章专属的地面细节（设计书 166） ----------
  // 以前所有章节的地面都是同一套"渐变 + 斑块 + 小石子 + 发光小花"，只换颜色。这里按远景的 shape 给每个地貌画一套自己的东西。
  // 全部画在静态的场景画布上（一次性），运行时没有额外开销；r 是带种子的随机数，同一章每次画出来一样。
  function groundDetail(g, P, r, W, top, bottom, lanes) {
    const x0 = C.wallX + 30;
    const rx = () => x0 + r() * (W - x0 - 20);
    const ry = () => top + 12 + r() * (bottom - top - 24);
    const ell = (x, y, a, b, col, al, rot) => {
      g.fillStyle = rgba(col, al);
      g.beginPath();
      g.ellipse(x, y, a, b, rot || 0, 0, Math.PI * 2);
      g.fill();
    };
    // 柔边椭圆（设计书 233）：中心 col / al，往外渐隐到全透明，没有硬边（背景只画一次，贵一点没关系）
    const softEll = (x, y, a, b, col, al, core) => {
      g.save();
      g.translate(x, y);
      g.scale(1, b / a);
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, a);
      rg.addColorStop(0, rgba(col, al));
      rg.addColorStop(core === undefined ? 0.55 : core, rgba(col, al * 0.85));
      rg.addColorStop(1, rgba(col, 0));
      g.fillStyle = rg;
      g.beginPath();
      g.arc(0, 0, a, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    const line = (pts, col, al, lw) => {
      g.strokeStyle = rgba(col, al);
      g.lineWidth = lw || 1.5;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    };
    // 一道弯弯曲曲的折线（裂缝 / 冰裂）
    const crack = (x, y, len, ang, col, al, lw, branch) => {
      const pts = [[x, y]];
      let a = ang;
      for (let i = 0; i < len; i++) {
        a += (r() - 0.5) * 1.1;
        x += Math.cos(a) * (8 + r() * 10);
        y += Math.sin(a) * (5 + r() * 7);
        pts.push([x, y]);
        if (branch && r() < 0.22 && i > 1) crack(x, y, 2 + (r() * 3) | 0, a + (r() < 0.5 ? 1 : -1) * 0.9, col, al * 0.8, lw * 0.7, false);
      }
      line(pts, col, al, lw);
      return pts;
    };
    const star4 = (x, y, rr, col, al) => {
      g.fillStyle = rgba(col, al);
      g.beginPath();
      g.moveTo(x, y - rr);
      g.quadraticCurveTo(x, y, x + rr, y);
      g.quadraticCurveTo(x, y, x, y + rr);
      g.quadraticCurveTo(x, y, x - rr, y);
      g.quadraticCurveTo(x, y, x, y - rr);
      g.fill();
    };
    const poly = (cx, cy, n, rad, jit, col, al, rot) => {
      g.fillStyle = rgba(col, al);
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + (rot || 0);
        const rr = rad * (1 - jit + r() * jit * 2);
        const px = cx + Math.cos(a) * rr;
        const py = cy + Math.sin(a) * rr * 0.7;
        i ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath();
      g.fill();
    };
    const shape = P.shape;
    if (shape === 'forest') {
      // 一条被踩出来的土路（弯弯的一条浅色带 + 车辙），苔石、三叶草、小雏菊
      const trail = [];
      for (let i = 0; i <= 12; i++) trail.push([x0 + ((W - x0) * i) / 12, (top + bottom) / 2 + Math.sin(i * 0.8) * 70 + (r() - 0.5) * 20]);
      g.save();
      g.globalAlpha = 1;
      line(trail, '#c8a46a', 0.1, 70);
      line(trail.map(([x, y]) => [x, y - 9]), '#6b4a2a', 0.18, 2);
      line(trail.map(([x, y]) => [x, y + 9]), '#6b4a2a', 0.18, 2);
      g.restore();
      for (let k = 0; k < 16; k++) {
        const x = rx();
        const y = ry();
        const s = 5 + r() * 9;
        ell(x + 2, y + 3, s * 1.2, s * 0.5, '#000000', 0.22);
        ell(x, y, s, s * 0.62, '#8a8f88', 0.9);
        ell(x - s * 0.25, y - s * 0.22, s * 0.55, s * 0.28, '#c4c9c0', 0.55);
        ell(x + s * 0.1, y - s * 0.38, s * 0.8, s * 0.22, '#5f9a4a', 0.85); // 顶上的苔
      }
      for (let k = 0; k < 26; k++) {
        const x = rx();
        const y = ry();
        for (let j = 0; j < 3; j++) ell(x + Math.cos(j * 2.1) * 4, y + Math.sin(j * 2.1) * 3, 3.4, 3.4, '#4f9a48', 0.55);
      }
      for (let k = 0; k < 34; k++) {
        const x = rx();
        const y = ry();
        for (let j = 0; j < 5; j++) ell(x + Math.cos(j * 1.26) * 3, y + Math.sin(j * 1.26) * 2.2, 1.9, 1.9, '#ffffff', 0.85);
        ell(x, y, 1.6, 1.6, '#ffd24a', 0.95);
      }
    } else if (shape === 'dunes') {
      // 沙丘的明暗大块、风吹出来的沙纹、风化的白骨、龟裂的地面
      for (let k = 0; k < 9; k++) {
        const x = rx();
        const y = ry();
        const w = 80 + r() * 120;
        ell(x - w * 0.22, y + 8, w * 0.8, w * 0.17, '#3a2418', 0.15, -0.06); // 背光的一面
        ell(x + w * 0.28, y - 4, w * 0.62, w * 0.12, '#ffd9a0', 0.14, -0.06); // 迎光的一面
      }
      for (let k = 0; k < 70; k++) {
        const x = rx();
        const y = ry();
        const pts = [];
        for (let i = 0; i < 6; i++) pts.push([x + i * 9, y + Math.sin(i * 1.1 + k) * 2.2]);
        line(pts, k % 2 ? '#fff0d0' : '#5a3a22', 0.16, 1.1);
      }
      for (let k = 0; k < 4; k++) {
        const x = rx();
        const y = ry();
        // 骷髅：头骨 + 眼窝 + 一串肋骨
        ell(x, y, 8, 6.5, '#efe6d2', 0.92);
        ell(x - 3, y - 1, 1.9, 2.3, '#2a1c12', 0.9);
        ell(x + 3, y - 1, 1.9, 2.3, '#2a1c12', 0.9);
        ell(x, y + 5, 5, 2.5, '#d8cdb4', 0.9);
        for (let j = 0; j < 4; j++) line([[x + 14 + j * 7, y - 6], [x + 18 + j * 7, y], [x + 14 + j * 7, y + 6]], '#efe6d2', 0.85, 2);
      }
      for (let k = 0; k < 3; k++) {
        const x = rx();
        const y = ry();
        for (let j = 0; j < 4; j++) crack(x, y, 3 + (r() * 3) | 0, r() * 6.28, '#2a1a10', 0.35, 1.3, true);
      }
      for (let k = 0; k < 14; k++) poly(rx(), ry(), 7, 4 + r() * 6, 0.3, '#6b4a30', 0.8, r() * 3);
    } else if (shape === 'deadtrees') {
      // 沼泽：浑浊的水洼（带涟漪和睡莲）、腐木、香蒲、冒泡
      for (let k = 0; k < 13; k++) {
        const x = rx();
        const y = ry();
        const w = 26 + r() * 54;
        ell(x, y, w, w * 0.34, '#050d0c', 0.5);
        ell(x, y - 1, w * 0.92, w * 0.28, '#1c4a44', 0.62);
        ell(x - w * 0.2, y - w * 0.08, w * 0.4, w * 0.08, '#8fe8d0', 0.25);
        g.strokeStyle = rgba('#9fe8d8', 0.22);
        g.lineWidth = 1;
        g.beginPath();
        g.ellipse(x + w * 0.25, y + 1, w * 0.3, w * 0.09, 0, 0, Math.PI * 2);
        g.stroke();
        if (r() < 0.6) {
          const lx = x + (r() - 0.5) * w * 0.8;
          ell(lx, y, 7, 3.6, '#3f8a46', 0.95);
          g.fillStyle = rgba('#1c4a44', 1);
          g.beginPath();
          g.moveTo(lx, y);
          g.lineTo(lx + 8, y - 2);
          g.lineTo(lx + 8, y + 2);
          g.fill();
          if (r() < 0.4) ell(lx - 1, y - 2, 1.8, 1.4, '#ffb0d0', 0.95);
        }
      }
      for (let k = 0; k < 5; k++) {
        const x = rx();
        const y = ry();
        g.save();
        g.translate(x, y);
        g.rotate((r() - 0.5) * 0.5);
        g.fillStyle = rgba('#4a3524', 0.95);
        g.beginPath();
        g.roundRect(-26, -5, 52, 10, 5);
        g.fill();
        ell(26, 0, 4, 5, '#6b4f36', 0.95);
        ell(0, -3, 22, 2.2, '#5f9a4a', 0.7);
        g.restore();
      }
      for (let k = 0; k < 26; k++) {
        const x = rx();
        const y = ry();
        line([[x, y], [x + (r() - 0.5) * 3, y - 14 - r() * 8]], '#3a5a2a', 0.9, 1.4);
        ell(x, y - 18, 1.8, 4.2, '#6a4328', 0.95);
      }
      for (let k = 0; k < 40; k++) {
        const x = rx();
        const y = ry();
        g.strokeStyle = rgba('#b8f0e0', 0.35);
        g.lineWidth = 0.9;
        g.beginPath();
        g.arc(x, y, 1.5 + r() * 3, 0, Math.PI * 2);
        g.stroke();
      }
    } else if (shape === 'mountains') {
      // 雪原：成片的雪堆（受光面亮、背光面蓝）、冰面的裂纹、冻住的小水洼、脚印
      for (let k = 0; k < 26; k++) {
        const x = rx();
        const y = ry();
        const w = 26 + r() * 62;
        // 雪堆：背光一侧一抹蓝影，受光面一团白，顶上一道亮——全部柔边
        softEll(x - w * 0.14, y + w * 0.14, w * 1.0, w * 0.3, '#4a6a9c', 0.26, 0.3);
        softEll(x + w * 0.06, y - w * 0.02, w * 0.95, w * 0.28, '#ffffff', 0.42, 0.3);
        softEll(x + w * 0.2, y - w * 0.1, w * 0.45, w * 0.11, '#ffffff', 0.45, 0.3);
      }
      for (let k = 0; k < 7; k++) {
        const x = rx();
        const y = ry();
        const w = 30 + r() * 50;
        // 冻住的小水洼：冰面中间更清透，边缘融进雪里
        softEll(x, y, w * 1.05, w * 0.32, '#7ab8e0', 0.36, 0.7);
        softEll(x - w * 0.2, y - w * 0.07, w * 0.5, w * 0.08, '#ffffff', 0.55);
        for (let j = 0; j < 3; j++) crack(x - w * 0.5, y, 4, (r() - 0.5) * 0.8, '#e8f8ff', 0.7, 1.1, true);
      }
      for (let k = 0; k < 5; k++) crack(rx(), ry(), 7, r() * 6.28, '#dff4ff', 0.5, 1.2, true);
      for (let k = 0; k < 8; k++) {
        const x = rx();
        const y = ry();
        for (let j = 0; j < 5; j++) {
          ell(x + j * 14, y + (j % 2) * 6, 3, 1.8, '#46628c', 0.35, 0.3);
        }
      }
      for (let k = 0; k < 14; k++) {
        const x = rx();
        const y = ry();
        poly(x, y, 5, 3 + r() * 4, 0.2, '#bff4ff', 0.75, r() * 3);
        A.drawGlow(g, x, y, 9, '#9fe8ff', 0.3);
      }
    } else if (shape === 'volcano') {
      // 熔岩：发光的裂缝、玄武岩、冒光的小熔池、灰烬
      for (let k = 0; k < 9; k++) {
        const pts = crack(rx(), ry(), 8 + (r() * 5) | 0, r() * 6.28, '#0a0406', 0.8, 5, true);
        g.save();
        g.globalCompositeOperation = 'lighter';
        line(pts, '#ff7a2a', 0.8, 2.2);
        line(pts, '#ffd070', 0.7, 0.9);
        for (let i = 0; i < pts.length; i += 2) A.drawGlow(g, pts[i][0], pts[i][1], 14, '#ff6a2a', 0.35);
        g.restore();
      }
      for (let k = 0; k < 6; k++) {
        const x = rx();
        const y = ry();
        const w = 14 + r() * 22;
        ell(x, y, w, w * 0.34, '#2a0a04', 0.75);
        g.save();
        g.globalCompositeOperation = 'lighter';
        ell(x, y, w * 0.8, w * 0.24, '#ff7a2a', 0.65);
        ell(x, y, w * 0.4, w * 0.12, '#ffe08a', 0.7);
        A.drawGlow(g, x, y, w * 1.6, '#ff5a1a', 0.35);
        g.restore();
      }
      for (let k = 0; k < 20; k++) {
        const x = rx();
        const y = ry();
        const s = 5 + r() * 11;
        poly(x + 2, y + 3, 6, s, 0.25, '#000000', 0.3, r() * 3);
        poly(x, y, 6, s, 0.25, '#2a2224', 0.95, r() * 3);
        poly(x - s * 0.15, y - s * 0.2, 5, s * 0.45, 0.2, '#5a4a4c', 0.7, r() * 3);
        g.strokeStyle = rgba('#ff8a3d', 0.55);
        g.lineWidth = 1;
        g.beginPath();
        g.arc(x, y, s * 0.82, 3.6, 5.2);
        g.stroke();
      }
      for (let k = 0; k < 22; k++) ell(rx(), ry(), 14 + r() * 26, 4 + r() * 6, '#8a8a90', 0.1 + r() * 0.08, r());
    } else if (shape === 'clouds') {
      // 云端：脚下是一层层软软的云团，金色的星屑，彩虹色的光环
      for (let k = 0; k < 34; k++) {
        const x = rx();
        const y = ry();
        const n = 3 + ((r() * 4) | 0);
        // 云团（设计书 233）：一团团柔边的白，叠在一起像棉花，不再是一圈圈硬边
        for (let j = 0; j < n; j++) softEll(x + (j - n / 2) * 16 + (r() - 0.5) * 8, y + (r() - 0.5) * 10, 16 + r() * 18, 10 + r() * 10, '#ffffff', 0.32, 0.35);
        softEll(x, y + 10, 46 + r() * 20, 7, '#8aa0e8', 0.16);
      }
      for (let k = 0; k < 40; k++) {
        const x = rx();
        const y = ry();
        star4(x, y, 3 + r() * 5, k % 3 ? '#fff0b0' : '#ffd0e8', 0.75);
        A.drawGlow(g, x, y, 10, '#ffe9a0', 0.3);
      }
      for (let k = 0; k < 4; k++) {
        const x = rx();
        const y = ry();
        const cols = ['#ff9ab8', '#ffd07a', '#9affc8', '#8ad0ff'];
        for (let j = 0; j < 4; j++) {
          g.strokeStyle = rgba(cols[j], 0.22);
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(x, y, 30 + j * 4, 9 + j * 1.2, 0, 3.3, 6.1);
          g.stroke();
        }
      }
    } else if (shape === 'sea') {
      // 海湾：湿沙的反光、潮汐留下的波纹和泡沫、贝壳、海星、珊瑚枝
      for (let k = 0; k < 14; k++) {
        const x = rx();
        const y = ry();
        ell(x, y, 40 + r() * 70, 8 + r() * 10, '#9fd8f0', 0.1, (r() - 0.5) * 0.2);
      }
      for (let k = 0; k < 24; k++) {
        const x = rx();
        const y = ry();
        const pts = [];
        for (let i = 0; i < 14; i++) pts.push([x + i * 9, y + Math.sin(i * 0.8 + k) * 3]);
        line(pts, '#ffffff', 0.2, 1.8);
        line(pts.map(([px, py]) => [px, py + 4]), '#5a8aa8', 0.15, 1.2);
      }
      for (let k = 0; k < 14; k++) {
        const x = rx();
        const y = ry();
        const sz = 5 + r() * 6;
        ell(x, y, sz, sz * 0.8, k % 2 ? '#f6d2c0' : '#e8c8e8', 0.95, r());
        g.strokeStyle = rgba('#8a5a60', 0.55);
        g.lineWidth = 0.9;
        for (let j = 1; j <= 3; j++) {
          g.beginPath();
          g.arc(x, y, sz * 0.25 * j, 0, Math.PI * 1.6);
          g.stroke();
        }
      }
      for (let k = 0; k < 7; k++) {
        const x = rx();
        const y = ry();
        const s = 8 + r() * 5;
        g.fillStyle = rgba(k % 2 ? '#ff9a5a' : '#ff7aa0', 0.95);
        g.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
          const rr = i % 2 ? s * 0.45 : s;
          g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8);
        }
        g.closePath();
        g.fill();
      }
      for (let k = 0; k < 9; k++) {
        const x = rx();
        const y = ry();
        const col = k % 2 ? '#ff8aa8' : '#ffb06a';
        for (let j = 0; j < 4; j++) {
          const a = -1.2 + j * 0.8;
          line([[x, y], [x + Math.cos(a) * 12, y + Math.sin(a) * 12 - 6]], col, 0.9, 2.4);
          ell(x + Math.cos(a) * 12, y + Math.sin(a) * 12 - 6, 2, 2, col, 0.95);
        }
      }
    } else if (shape === 'castle') {
      // 月影古堡：长了苔的石板路、裂缝、墓碑、飘着的薄雾、落叶
      const gap = 52;
      for (let yy = top + 14; yy < bottom - 6; yy += gap * 0.7) {
        const off = (((yy - top) / (gap * 0.7)) | 0) % 2 ? gap / 2 : 0;
        for (let xx = x0 - off; xx < W - 10; xx += gap) {
          if (r() < 0.12) continue;
          g.strokeStyle = rgba('#0a0814', 0.3);
          g.lineWidth = 1.2;
          g.strokeRect(xx + (r() - 0.5) * 2, yy + (r() - 0.5) * 2, gap - 4, gap * 0.7 - 4);
          if (r() < 0.2) ell(xx + gap / 2, yy + gap * 0.35, gap * 0.28, gap * 0.12, '#4a6a4a', 0.28);
          if (r() < 0.12) ell(xx + gap / 2, yy + gap * 0.3, gap * 0.4, gap * 0.2, '#b8c0ff', 0.06);
        }
      }
      for (let k = 0; k < 5; k++) crack(rx(), ry(), 5, r() * 6.28, '#05040c', 0.5, 1.3, true);
      for (let k = 0; k < 7; k++) {
        const x = rx();
        const y = ry();
        ell(x + 4, y + 4, 12, 4, '#000000', 0.3);
        g.fillStyle = rgba('#6a7088', 0.97);
        g.beginPath();
        g.moveTo(x - 8, y + 2);
        g.lineTo(x - 8, y - 16);
        g.quadraticCurveTo(x, y - 24, x + 8, y - 16);
        g.lineTo(x + 8, y + 2);
        g.fill();
        g.fillStyle = rgba('#aab0cc', 0.6);
        g.fillRect(x - 8, y - 16, 3, 18);
        line([[x, y - 15], [x, y - 6]], '#2a2a3c', 0.85, 1.6);
        line([[x - 4, y - 11], [x + 4, y - 11]], '#2a2a3c', 0.85, 1.6);
      }
      for (let k = 0; k < 11; k++) ell(rx(), ry(), 40 + r() * 70, 9 + r() * 10, '#c8d0ff', 0.06);
      for (let k = 0; k < 22; k++) ell(rx(), ry(), 3.5, 1.8, k % 2 ? '#3a2a22' : '#5a3a2a', 0.8, r() * 3);
    } else if (shape === 'forge') {
      // 赤铁熔炉：铆接的铁板、半埋的齿轮、油污、迸出的火星
      const gap = 64;
      for (let yy = top + 10; yy < bottom - 6; yy += gap) {
        for (let xx = x0; xx < W - 10; xx += gap) {
          if (r() < 0.1) continue;
          g.fillStyle = rgba(r() < 0.5 ? '#2a2630' : '#322c36', 0.38);
          g.fillRect(xx, yy, gap - 3, gap - 3);
          g.strokeStyle = rgba('#000000', 0.35);
          g.lineWidth = 1.4;
          g.strokeRect(xx, yy, gap - 3, gap - 3);
          for (const [dx, dy] of [[5, 5], [gap - 10, 5], [5, gap - 10], [gap - 10, gap - 10]]) ell(xx + dx, yy + dy, 1.8, 1.8, '#8a8890', 0.7);
        }
      }
      for (let k = 0; k < 5; k++) {
        const x = rx();
        const y = ry();
        const rr = 18 + r() * 18;
        g.fillStyle = rgba('#4a4650', 0.85);
        g.beginPath();
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          const rad = i % 2 ? rr * 0.82 : rr;
          g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad * 0.62);
        }
        g.closePath();
        g.fill();
        ell(x, y, rr * 0.35, rr * 0.22, '#1a181e', 0.95);
        ell(x - rr * 0.2, y - rr * 0.18, rr * 0.5, rr * 0.12, '#9a96a0', 0.35);
      }
      for (let k = 0; k < 7; k++) {
        const x = rx();
        const y = ry();
        const w = 20 + r() * 34;
        ell(x, y, w, w * 0.3, '#0a080a', 0.65);
        ell(x - w * 0.25, y - w * 0.07, w * 0.4, w * 0.07, '#ff9a5a', 0.3);
      }
      for (let k = 0; k < 24; k++) {
        const x = rx();
        const y = ry();
        g.save();
        g.globalCompositeOperation = 'lighter';
        A.drawGlow(g, x, y, 8 + r() * 6, '#ff8a3a', 0.55, true);
        g.restore();
      }
    } else if (shape === 'shards') {
      // 虚空天域：发光的裂隙、水晶簇、淡淡的符文圈、星屑
      for (let k = 0; k < 8; k++) {
        const pts = crack(rx(), ry(), 7 + (r() * 5) | 0, r() * 6.28, '#05020c', 0.8, 5, true);
        g.save();
        g.globalCompositeOperation = 'lighter';
        line(pts, '#c070ff', 0.75, 2.2);
        line(pts, '#f0d0ff', 0.7, 0.9);
        for (let i = 0; i < pts.length; i += 2) A.drawGlow(g, pts[i][0], pts[i][1], 14, '#b060ff', 0.32);
        g.restore();
      }
      for (let k = 0; k < 10; k++) {
        const x = rx();
        const y = ry();
        for (let j = 0; j < 3 + ((r() * 3) | 0); j++) {
          const hh = 10 + r() * 22;
          const wx = x + (j - 1.5) * 6 + (r() - 0.5) * 4;
          g.fillStyle = rgba(j % 2 ? '#c8a0ff' : '#8a70e8', 0.9);
          g.beginPath();
          g.moveTo(wx - 3.5, y);
          g.lineTo(wx, y - hh);
          g.lineTo(wx + 3.5, y);
          g.closePath();
          g.fill();
          g.fillStyle = rgba('#ffffff', 0.45);
          g.beginPath();
          g.moveTo(wx - 3.5, y);
          g.lineTo(wx, y - hh);
          g.lineTo(wx - 0.5, y);
          g.fill();
        }
        g.save();
        g.globalCompositeOperation = 'lighter';
        A.drawGlow(g, x, y - 6, 22, '#a070ff', 0.3);
        g.restore();
      }
      for (let k = 0; k < 3; k++) {
        const x = rx();
        const y = ry();
        g.strokeStyle = rgba('#d0a0ff', 0.2);
        g.lineWidth = 1.4;
        for (const [ra, rb] of [[52, 15], [38, 11]]) {
          g.beginPath();
          g.ellipse(x, y, ra, rb, 0, 0, Math.PI * 2);
          g.stroke();
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          line([[x + Math.cos(a) * 38, y + Math.sin(a) * 11], [x + Math.cos(a + 2.1) * 38, y + Math.sin(a + 2.1) * 11]], '#d0a0ff', 0.16, 1);
        }
      }
      for (let k = 0; k < 46; k++) star4(rx(), ry(), 2 + r() * 4, k % 2 ? '#f0d8ff' : '#a0d8ff', 0.8);
    }
  }

  A.paintScene = function (theme, lanes) {
    const P = A.paletteFor(theme);
    if (!P) return null;
    const r = rng(theme.sky.length * 977 + lanes * 31);
    const top = C.fieldTop;
    const bottom = C.fieldBottom;
    const laneH = (bottom - top) / lanes;

    // ===== 1. 天空 + 主光源 =====
    const back = canvas(W, H);
    const g = back.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, top + 30);
    sky.addColorStop(0, P.sky[0]);
    sky.addColorStop(0.55, P.sky[1]);
    sky.addColorStop(1, P.sky[2]);
    g.fillStyle = sky;
    g.fillRect(0, 0, W, top + 40);
    // 太阳的大光晕
    g.globalCompositeOperation = 'lighter';
    const sun = g.createRadialGradient(P.sun.x, P.sun.y, 0, P.sun.x, P.sun.y, P.sun.r);
    sun.addColorStop(0, rgba(P.sun.color, 0.95));
    sun.addColorStop(0.08, rgba(P.sun.color, 0.6));
    sun.addColorStop(0.35, rgba(P.sun.color, 0.18));
    sun.addColorStop(1, rgba(P.sun.color, 0));
    g.fillStyle = sun;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';

    // ===== 2. 远景（1/4 分辨率画，再放大 → 柔和的模糊） =====
    const q = 4;
    const far = canvas(W / q, H / q);
    const fg = far.getContext('2d');
    fg.scale(1 / q, 1 / q);
    if (P.shape === 'forest') {
      treeLine(fg, r, top - 22, 70, P.far[0], 46);
      // 远处树林的受光一侧更亮（太阳在右上）
      fg.globalCompositeOperation = 'lighter';
      const lit = fg.createLinearGradient(W * 0.45, 0, W, 0);
      lit.addColorStop(0, 'rgba(0,0,0,0)');
      lit.addColorStop(1, rgba(P.haze, 0.25));
      fg.fillStyle = lit;
      fg.fillRect(0, 0, W, top + 10);
      fg.globalCompositeOperation = 'source-over';
      treeLine(fg, r, top + 2, 54, P.far[1], 38);
    }
    else if (P.shape === 'dunes') {
      // 远处的金字塔和沙丘
      fg.fillStyle = P.far[0];
      for (const [px, ph] of [[460, 70], [580, 48], [980, 62]]) {
        fg.beginPath();
        fg.moveTo(px - ph * 1.1, top);
        fg.lineTo(px, top - ph);
        fg.lineTo(px + ph * 1.1, top);
        fg.fill();
      }
      for (const [col, base, amp, f] of [[P.far[0], top - 12, 16, 0.006], [P.far[1], top + 6, 12, 0.01]]) {
        fg.fillStyle = col;
        fg.beginPath();
        fg.moveTo(0, H);
        for (let x = 0; x <= W; x += 20) fg.lineTo(x, base - Math.sin(x * f + base) * amp - Math.sin(x * f * 2.7) * amp * 0.4);
        fg.lineTo(W, H);
        fg.fill();
      }
    } else if (P.shape === 'deadtrees') {
      // 月光下的枯树林
      for (const [col, base, n] of [[P.far[0], top - 4, 9], [P.far[1], top + 8, 6]]) {
        fg.strokeStyle = col;
        fg.fillStyle = col;
        for (let k = 0; k < n; k++) {
          const tx = (k + r()) * (W / n);
          const th = 50 + r() * 50;
          fg.lineWidth = 7;
          fg.beginPath();
          fg.moveTo(tx, base);
          fg.lineTo(tx + (r() - 0.5) * 10, base - th);
          fg.stroke();
          fg.lineWidth = 3.5;
          for (let b = 0; b < 4; b++) {
            const by = base - th * (0.45 + b * 0.15);
            const dir = b % 2 ? 1 : -1;
            fg.beginPath();
            fg.moveTo(tx, by);
            fg.quadraticCurveTo(tx + dir * 14, by - 8, tx + dir * (20 + r() * 16), by - 18 - r() * 10);
            fg.stroke();
          }
        }
        fg.fillRect(0, base - 2, W, H);
      }
    } else if (P.shape === 'mountains') {
      // 极光
      fg.globalCompositeOperation = 'lighter';
      for (const [col, y0, amp] of [['#3affb0', 18, 16], ['#5ad0ff', 34, 12], ['#b07aff', 10, 10]]) {
        const ag = fg.createLinearGradient(0, y0 - 20, 0, y0 + 40);
        ag.addColorStop(0, rgba(col, 0));
        ag.addColorStop(0.4, rgba(col, 0.35));
        ag.addColorStop(1, rgba(col, 0));
        fg.fillStyle = ag;
        fg.beginPath();
        fg.moveTo(0, y0 + 40);
        for (let x = 0; x <= W; x += 30) fg.lineTo(x, y0 + Math.sin(x * 0.008 + y0) * amp);
        for (let x = W; x >= 0; x -= 30) fg.lineTo(x, y0 + 40 + Math.sin(x * 0.006) * amp);
        fg.fill();
      }
      fg.globalCompositeOperation = 'source-over';
      // 雪山：受光的一侧发亮
      for (const [col, base, hmax] of [[P.far[0], top - 4, 90], [P.far[1], top + 8, 60]]) {
        let x = -40;
        while (x < W + 40) {
          const w = 120 + r() * 160;
          const ph = hmax * (0.55 + r() * 0.45);
          fg.fillStyle = col;
          fg.beginPath();
          fg.moveTo(x, base);
          fg.lineTo(x + w / 2, base - ph);
          fg.lineTo(x + w, base);
          fg.fill();
          fg.fillStyle = 'rgba(230,246,255,0.75)';
          fg.beginPath();
          fg.moveTo(x + w / 2 - ph * 0.22, base - ph * 0.72);
          fg.lineTo(x + w / 2, base - ph);
          fg.lineTo(x + w / 2 + ph * 0.25, base - ph * 0.7);
          fg.lineTo(x + w / 2 + ph * 0.05, base - ph * 0.62);
          fg.fill();
          x += w * 0.7;
        }
        fg.fillRect(0, base - 2, W, H);
      }
    } else if (P.shape === 'volcano') {
      // 火山与岩柱，火山口发光
      fg.fillStyle = P.far[0];
      fg.beginPath();
      fg.moveTo(600, top);
      fg.lineTo(780, top - 90);
      fg.lineTo(860, top - 90);
      fg.lineTo(1040, top);
      fg.fill();
      for (let k = 0; k < 12; k++) {
        const sx = r() * W;
        const sh = 30 + r() * 60;
        fg.beginPath();
        fg.moveTo(sx - 12, top + 4);
        fg.lineTo(sx - 4, top - sh);
        fg.lineTo(sx + 6, top - sh * 0.8);
        fg.lineTo(sx + 14, top + 4);
        fg.fill();
      }
      fg.fillStyle = P.far[1];
      fg.fillRect(0, top - 6, W, H);
      fg.globalCompositeOperation = 'lighter';
      const crater = fg.createRadialGradient(820, top - 90, 4, 820, top - 90, 90);
      crater.addColorStop(0, 'rgba(255,190,90,0.9)');
      crater.addColorStop(1, 'rgba(255,90,30,0)');
      fg.fillStyle = crater;
      fg.fillRect(700, top - 180, 240, 200);
      fg.globalCompositeOperation = 'source-over';
    } else if (P.shape === 'clouds') {
      // 云海和浮空岛
      for (const [col, base, rad] of [[P.far[0], top - 18, 46], [P.far[1], top + 4, 36]]) {
        fg.fillStyle = col;
        for (let x = -40; x < W + 60; x += rad * 1.1) {
          fg.beginPath();
          fg.ellipse(x, base - r() * 16, rad * (0.9 + r() * 0.5), rad * 0.6, 0, 0, Math.PI * 2);
          fg.fill();
        }
        fg.fillRect(0, base, W, H);
      }
      for (const [ix, iy, iw] of [[400, top - 60, 70], [1120, top - 74, 50]]) {
        fg.fillStyle = '#5a4a6a';
        fg.beginPath();
        fg.moveTo(ix - iw, iy);
        fg.lineTo(ix + iw, iy);
        fg.lineTo(ix + iw * 0.2, iy + 34);
        fg.lineTo(ix - iw * 0.3, iy + 26);
        fg.fill();
        fg.fillStyle = '#7ab88a';
        fg.fillRect(ix - iw - 4, iy - 8, iw * 2 + 8, 10);
      }
    } else if (P.shape === 'sea') {
      // 海平面、太阳的倒影、灯塔
      fg.fillStyle = P.far[0];
      fg.fillRect(0, top - 40, W, H);
      fg.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 26; k++) {
        const yy = top - 36 + k * 1.8;
        const ww = 30 + k * 6 + r() * 30;
        fg.fillStyle = rgba(P.sun.color, 0.35 - k * 0.011);
        fg.fillRect(P.sun.x - ww / 2 + (r() - 0.5) * 20, yy, ww, 1.2);
      }
      fg.globalCompositeOperation = 'source-over';
      fg.fillStyle = '#1a2a3a';
      fg.beginPath();
      fg.moveTo(1040, top - 30);
      fg.lineTo(1048, top - 96);
      fg.lineTo(1064, top - 96);
      fg.lineTo(1072, top - 30);
      fg.fill();
      fg.fillRect(1044, top - 112, 24, 16);
      fg.fillStyle = P.far[1];
      fg.fillRect(0, top - 6, W, H);
    } else if (P.shape === 'castle') {
      // 月夜下的古堡：一排带垛口的塔楼和尖顶
      fg.fillStyle = P.far[0];
      fg.fillRect(0, top - 8, W, H);
      for (let k = 0; k < 9; k++) {
        const cx = 80 + k * 140 + r() * 40;
        const tw = 26 + r() * 22;
        const th = 50 + r() * 70;
        fg.fillRect(cx - tw, top - th, tw * 2, th + 10);
        for (let m = -tw; m < tw - 4; m += 10) fg.fillRect(cx + m, top - th - 8, 6, 8);
        if (k % 2 === 0) {
          fg.beginPath();
          fg.moveTo(cx - tw - 4, top - th - 8);
          fg.lineTo(cx, top - th - 44);
          fg.lineTo(cx + tw + 4, top - th - 8);
          fg.fill();
        }
      }
      fg.fillStyle = P.far[1];
      fg.fillRect(0, top - 6, W, H);
    } else if (P.shape === 'forge') {
      // 熔炉：一排烟囱，冒着暗红的烟，炉口发光
      fg.fillStyle = P.far[0];
      fg.fillRect(0, top - 14, W, H);
      for (let k = 0; k < 8; k++) {
        const cx = 60 + k * 150 + r() * 50;
        const ch = 60 + r() * 80;
        fg.fillRect(cx - 14, top - ch, 28, ch + 10);
        fg.fillRect(cx - 18, top - ch - 6, 36, 8);
        fg.globalAlpha = 0.5;
        fg.beginPath();
        fg.ellipse(cx + 16, top - ch - 24, 26, 14, 0, 0, Math.PI * 2);
        fg.fill();
        fg.globalAlpha = 1;
      }
      fg.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 6; k++) {
        const gx = 100 + r() * (W - 200);
        const gl = fg.createRadialGradient(gx, top - 4, 2, gx, top - 4, 56);
        gl.addColorStop(0, 'rgba(255,170,80,0.8)');
        gl.addColorStop(1, 'rgba(255,80,30,0)');
        fg.fillStyle = gl;
        fg.fillRect(gx - 60, top - 64, 120, 80);
      }
      fg.globalCompositeOperation = 'source-over';
      fg.fillStyle = P.far[1];
      fg.fillRect(0, top - 6, W, H);
    } else if (P.shape === 'shards') {
      // 虚空：漂浮的碎岩和一道裂缝里透出的光
      fg.fillStyle = P.far[0];
      fg.fillRect(0, top - 10, W, H);
      for (let k = 0; k < 14; k++) {
        const sx = r() * W;
        const sy = top - 110 + r() * 100;
        const sw = 10 + r() * 26;
        fg.fillStyle = k % 3 === 0 ? P.far[1] : P.far[0];
        fg.beginPath();
        fg.moveTo(sx, sy - sw);
        fg.lineTo(sx + sw * 0.7, sy);
        fg.lineTo(sx + sw * 0.2, sy + sw * 1.4);
        fg.lineTo(sx - sw * 0.6, sy + sw * 0.2);
        fg.fill();
      }
      fg.globalCompositeOperation = 'lighter';
      const rift = fg.createLinearGradient(0, top - 120, 0, top);
      rift.addColorStop(0, 'rgba(224,160,255,0)');
      rift.addColorStop(1, 'rgba(224,160,255,0.35)');
      fg.fillStyle = rift;
      fg.fillRect(P.sun.x - 14, top - 120, 28, 120);
      fg.globalCompositeOperation = 'source-over';
      fg.fillStyle = P.far[1];
      fg.fillRect(0, top - 6, W, H);
    }
    // 雾带：地平线附近一层暖色的雾
    const haze = fg.createLinearGradient(0, top - 70, 0, top + 20);
    haze.addColorStop(0, rgba(P.haze, 0));
    haze.addColorStop(0.7, rgba(P.haze, 0.35));
    haze.addColorStop(1, rgba(P.haze, 0.1));
    fg.fillStyle = haze;
    fg.fillRect(0, top - 70, W, 90);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(far, 0, 0, W, H);

    // ===== 3. 地面：远处（上方车道）偏冷偏暗，近处（下方车道）偏暖 =====
    const gr = g.createLinearGradient(0, top, 0, bottom);
    gr.addColorStop(0, P.ground[0]);
    gr.addColorStop(0.5, P.ground[1]);
    gr.addColorStop(1, P.ground[2]);
    g.fillStyle = gr;
    g.fillRect(0, top + 6, W, H - top);
    // 地平线的柔和过渡（远景树林脚下）
    const edge = g.createLinearGradient(0, top - 6, 0, top + 40);
    edge.addColorStop(0, rgba(P.far[1], 1));
    edge.addColorStop(1, rgba(P.far[1], 0));
    g.fillStyle = edge;
    g.fillRect(0, top - 6, W, 46);

    // 地面的深浅斑块（像手绘的笔触）：在 1/4 画布上画，放大后边缘是柔的
    const blot = canvas(W / q, H / q);
    const bg2 = blot.getContext('2d');
    bg2.scale(1 / q, 1 / q);
    for (let k = 0; k < 160; k++) {
      const bx = C.wallX + r() * (W - C.wallX);
      const by = top + 10 + r() * (bottom - top);
      const dark = r() < 0.6;
      // 真正的渐隐笔触（设计书 233）：原来是实心椭圆靠放大变柔，高清屏上边缘还是一圈一圈的
      const rx0 = 20 + r() * 70;
      const ry0 = 8 + r() * 16;
      const rot = (r() - 0.5) * 0.4;
      bg2.save();
      bg2.translate(bx, by);
      bg2.rotate(rot);
      bg2.scale(1, ry0 / rx0);
      const a0 = dark ? 0.26 : 0.09;
      const bg = bg2.createRadialGradient(0, 0, 0, 0, 0, rx0);
      bg.addColorStop(0, dark ? 'rgba(4,14,12,' + a0 + ')' : rgba(P.tuftTip, a0));
      bg.addColorStop(0.5, dark ? 'rgba(4,14,12,' + a0 * 0.8 + ')' : rgba(P.tuftTip, a0 * 0.8));
      bg.addColorStop(1, dark ? 'rgba(4,14,12,0)' : rgba(P.tuftTip, 0));
      bg2.fillStyle = bg;
      bg2.beginPath();
      bg2.arc(0, 0, rx0, 0, Math.PI * 2);
      bg2.fill();
      bg2.restore();
    }
    g.drawImage(blot, 0, 0, W, H);
    // 地面上被阳光照亮的一大片区域
    g.globalCompositeOperation = 'lighter';
    const pool = g.createRadialGradient(W * 0.72, top + 40, 20, W * 0.72, top + 40, W * 0.7);
    pool.addColorStop(0, rgba(P.sun.color, 0.16));
    pool.addColorStop(0.5, rgba(P.sun.color, 0.05));
    pool.addColorStop(1, rgba(P.sun.color, 0));
    g.fillStyle = pool;
    g.fillRect(0, top, W, bottom - top);
    g.globalCompositeOperation = 'source-over';

    // ===== 4. 战场地面：整片连续的地面 =====
    // 车道只存在于逻辑里（怪物沿着各自的车道走），画面上看不出一条一条的路：不画分道的光带、不在车道之间画草丛 / 花带，
    // 整个战场是一块被阳光照亮的完整地面，边缘柔和地融进周围
    const fieldH = bottom - top;
    const la = P.laneAlpha || 1;
    const ground = g.createLinearGradient(0, top, 0, bottom);
    ground.addColorStop(0, rgba(P.lane, 0));
    ground.addColorStop(0.1, rgba(P.lane, 0.34 * la));
    ground.addColorStop(0.5, rgba(P.lane, 0.52 * la));
    ground.addColorStop(0.9, rgba(P.lane, 0.34 * la));
    ground.addColorStop(1, rgba(P.lane, 0));
    g.fillStyle = ground;
    g.fillRect(C.wallX - 10, top, W - C.wallX + 20, fieldH);
    // 地面上的小石子（暗）和光斑（亮），在整个战场里随机撒开
    const specks = Math.round(((W - C.wallX) / 33) * Math.max(3, lanes));
    for (let k = 0; k < specks; k++) {
      const x = C.wallX + 20 + r() * (W - C.wallX - 20);
      const y = top + 14 + r() * (fieldH - 28);
      g.fillStyle = 'rgba(60,45,30,0.22)';
      g.beginPath();
      g.ellipse(x, y, 2 + r() * 3, 1.2 + r() * 1.5, 0, 0, Math.PI * 2);
      g.fill();
      if (r() < 0.35) {
        g.fillStyle = rgba(P.rim, 0.35);
        g.beginPath();
        g.ellipse(x + 3, y - 2, 1.5, 1, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    // 发光的小花，同样在整个战场里随机分布（地上不画尖尖的草叶 / 草丛，v0.78）
    for (let k = 0; k < 7 * (Math.max(3, lanes) + 1); k++) {
      const fx = C.wallX + 40 + r() * (W - C.wallX - 60);
      const fy = top + 8 + r() * (fieldH - 16);
      const col = P.flowers[Math.floor(r() * P.flowers.length)];
      A.drawGlow(g, fx, fy, 10 + r() * 6, col, 0.55);
      g.fillStyle = col;
      g.beginPath();
      g.arc(fx, fy, 1.8, 0, Math.PI * 2);
      g.fill();
    }

    // 各章专属的地面细节（设计书 166）
    groundDetail(g, P, r, W, top, bottom, lanes);

    // ===== 5. 城墙后的村子：多层次中世纪小镇剪影（木骨房屋、斜坡瓦顶、烟囱炊烟、暖光窗格、远方塔楼与石道） =====
    const vW = C.wallX - 58;
    const vBg = g.createLinearGradient(0, 0, vW, 0);
    vBg.addColorStop(0, rgba(P.fore, 0.72));
    vBg.addColorStop(1, rgba(P.fore, 0.32));
    g.fillStyle = vBg;
    g.fillRect(0, top, vW, bottom - top);
    // 村内微弱的石板小路与院墙层次
    g.fillStyle = 'rgba(255,240,210,0.035)';
    g.fillRect(vW - 22, top, 20, bottom - top);
    const houses = [
      { y: top + 56, w: 54, h: 36, roofH: 26, style: 'gable', ch: true },
      { y: top + 188, w: 48, h: 42, roofH: 30, style: 'tower', ch: false },
      { y: top + 332, w: 58, h: 38, roofH: 24, style: 'cottage', ch: true },
      { y: top + 468, w: 52, h: 34, roofH: 25, style: 'gable', ch: true },
    ];
    for (let i = 0; i < houses.length; i++) {
      const hs = houses[i];
      const hx = 12 + (i % 2 ? 6 : 0);
      const hy = hs.y;
      const hw = hs.w;
      const hh = hs.h;
      const rh = hs.roofH;
      // 屋后投影
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.beginPath();
      g.ellipse(hx + hw * 0.5, hy + hh + 5, hw * 0.62, 6, 0, 0, Math.PI * 2);
      g.fill();
      // 烟囱与淡淡炊烟
      if (hs.ch) {
        const cx = hx + hw * 0.72;
        g.fillStyle = '#181c26';
        g.fillRect(cx, hy - rh * 0.85, 8, rh * 0.7);
        g.fillStyle = '#2a303e';
        g.fillRect(cx - 1.5, hy - rh * 0.88, 11, 3);
        for (let sm = 0; sm < 3; sm++) {
          g.fillStyle = `rgba(210,220,235,${0.08 - sm * 0.022})`;
          g.beginPath();
          g.ellipse(cx + 4 - sm * 5, hy - rh * 0.98 - sm * 9, 5 + sm * 4, 3 + sm * 2, -0.2, 0, Math.PI * 2);
          g.fill();
        }
      }
      // 墙体（暖灰石墙/灰泥，右上微微受光）
      const wg = g.createLinearGradient(hx, hy, hx + hw, hy + hh);
      wg.addColorStop(0, '#1e2734');
      wg.addColorStop(0.55, '#2b3544');
      wg.addColorStop(1, '#151b26');
      g.fillStyle = wg;
      g.fillRect(hx, hy + 4, hw, hh);
      // 木骨架构（横梁与斜撑）
      g.strokeStyle = 'rgba(10,12,18,0.65)';
      g.lineWidth = 1.6;
      g.strokeRect(hx + 0.5, hy + 4.5, hw - 1, hh - 1);
      g.beginPath();
      g.moveTo(hx, hy + hh * 0.55);
      g.lineTo(hx + hw, hy + hh * 0.55);
      g.moveTo(hx + hw * 0.22, hy + 5);
      g.lineTo(hx + hw * 0.22, hy + hh + 3);
      g.moveTo(hx + hw * 0.78, hy + 5);
      g.lineTo(hx + hw * 0.78, hy + hh + 3);
      g.stroke();
      // 石砌屋基
      g.fillStyle = 'rgba(12,16,24,0.6)';
      g.fillRect(hx - 1, hy + hh - 3, hw + 2, 7);
      // 屋顶（斜瓦顶 + 屋檐阴影 + 受光屋脊）
      const roofG = g.createLinearGradient(hx, hy - rh, hx + hw, hy + 8);
      roofG.addColorStop(0, hs.style === 'tower' ? '#36445e' : '#3a2c38');
      roofG.addColorStop(1, '#141724');
      g.fillStyle = roofG;
      g.beginPath();
      if (hs.style === 'tower') {
        g.moveTo(hx - 6, hy + 7);
        g.quadraticCurveTo(hx + hw * 0.22, hy - rh * 0.35, hx + hw * 0.5, hy - rh);
        g.quadraticCurveTo(hx + hw * 0.78, hy - rh * 0.35, hx + hw + 6, hy + 7);
      } else {
        g.moveTo(hx - 8, hy + 8);
        g.lineTo(hx + hw * 0.5, hy - rh);
        g.lineTo(hx + hw + 8, hy + 8);
      }
      g.closePath();
      g.fill();
      // 瓦片层纹
      g.strokeStyle = 'rgba(255,235,210,0.08)';
      g.lineWidth = 1;
      for (let t = 1; t <= 3; t++) {
        const u = t / 4;
        g.beginPath();
        g.moveTo(hx + hw * 0.5 - (hw * 0.5 + 6) * u, hy - rh + (rh + 8) * u);
        g.lineTo(hx + hw * 0.5 + (hw * 0.5 + 6) * u, hy - rh + (rh + 8) * u);
        g.stroke();
      }
      // 屋顶右斜边受光高光
      g.strokeStyle = rgba(P.rim, 0.32);
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(hx + hw * 0.5, hy - rh + 1);
      g.lineTo(hx + hw + 6, hy + 7);
      g.stroke();
      // 檐下阴影
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(hx, hy + 6, hw, 4);
      // 暖光拱窗 + 窗棂 + 外溢暖光
      const wx = hx + hw * 0.5;
      const wy = hy + hh * 0.56;
      A.drawGlow(g, wx, wy, 30, P.window, 0.48);
      g.fillStyle = P.window;
      g.beginPath();
      g.arc(wx, wy - 2, 5.5, Math.PI, 0);
      g.lineTo(wx + 5.5, wy + 6);
      g.lineTo(wx - 5.5, wy + 6);
      g.closePath();
      g.fill();
      // 窗框与十字窗棂
      g.strokeStyle = '#1b1614';
      g.lineWidth = 1.3;
      g.stroke();
      g.beginPath();
      g.moveTo(wx, wy - 7.5);
      g.lineTo(wx, wy + 6);
      g.moveTo(wx - 5.5, wy);
      g.lineTo(wx + 5.5, wy);
      g.stroke();
      // 窗台小石条
      g.fillStyle = '#3c4252';
      g.fillRect(wx - 7, wy + 6, 14, 2.2);
      // 阁楼小圆窗（奇数屋）
      if (i % 2 === 0) {
        g.fillStyle = rgba(P.window, 0.78);
        g.beginPath();
        g.arc(wx, hy - rh * 0.25, 2.8, 0, Math.PI * 2);
        g.fill();
      }
    }

    // ===== 6. 光束（单独一张，每帧加色叠加、缓慢明暗） =====
    const shafts = canvas(W, H);
    const sg = shafts.getContext('2d');
    for (let k = 0; k < (P.shafts ? 4 : 0); k++) {
      const x0 = P.sun.x - 160 + k * 90 + r() * 30;
      const w0 = 10 + r() * 18;
      const len = 700 + r() * 200;
      const ang = 2.25 + r() * 0.12; // 指向左下
      const x1 = x0 + Math.cos(ang) * len;
      const y1 = P.sun.y + Math.sin(ang) * len;
      const lg = sg.createLinearGradient(x0, P.sun.y, x1, y1);
      lg.addColorStop(0, rgba(P.shafts, 0.2));
      lg.addColorStop(0.6, rgba(P.shafts, 0.05));
      lg.addColorStop(1, rgba(P.shafts, 0));
      sg.fillStyle = lg;
      sg.beginPath();
      sg.moveTo(x0 - w0 * 0.3, P.sun.y);
      sg.lineTo(x0 + w0 * 0.3, P.sun.y);
      sg.lineTo(x1 + w0 * 1.1, y1);
      sg.lineTo(x1 - w0 * 1.1, y1);
      sg.fill();
    }

    // ===== 7. 前景：景深雾 + 分层草叶岩石剪影 + 暗角 =====
    const front = canvas(W, H);
    const ft = front.getContext('2d');
    // 远处（右侧怪物出生的地方）淡淡的雾
    const depth = ft.createLinearGradient(W * 0.62, 0, W, 0);
    depth.addColorStop(0, rgba(P.fog, 0));
    depth.addColorStop(1, rgba(P.fog, 0.14));
    ft.fillStyle = depth;
    ft.fillRect(0, top, W, bottom - top);
    // 上方的车道更远：一层很淡的冷雾
    const vf = ft.createLinearGradient(0, top, 0, top + laneH * 1.4);
    vf.addColorStop(0, rgba(P.fog, 0.14));
    vf.addColorStop(1, rgba(P.fog, 0));
    ft.fillStyle = vf;
    ft.fillRect(0, top, W, laneH * 1.4);
    // 底部前景：两层自然曲线草丛 + 岩石剪影（外层略亮带极细轮廓光，内层纯深色压底）
    ft.fillStyle = rgba(P.tuft || P.fore, 0.72);
    ft.beginPath();
    ft.moveTo(0, H);
    for (let x = -10; x <= W + 20; x += 22 + r() * 20) {
      const h = 18 + r() * 34;
      const lean = (r() - 0.5) * 16;
      ft.lineTo(x, bottom + 36);
      ft.quadraticCurveTo(x + lean * 0.4, bottom + 32 - h * 0.65, x + lean, bottom + 32 - h);
      ft.quadraticCurveTo(x + 8 + lean * 0.4, bottom + 32 - h * 0.55, x + 14, bottom + 36);
    }
    ft.lineTo(W, H);
    ft.closePath();
    ft.fill();
    // 几块柔和的前景石头剪影
    ft.fillStyle = P.fore;
    for (let k = 0; k < 11; k++) {
      const rx2 = k * 125 + r() * 70;
      const rw = 28 + r() * 38;
      const rh = 12 + r() * 14;
      ft.beginPath();
      ft.ellipse(rx2, bottom + 32, rw, rh, (r() - 0.5) * 0.2, Math.PI, Math.PI * 2);
      ft.fill();
    }
    // 近层大草叶
    ft.fillStyle = P.fore;
    ft.beginPath();
    ft.moveTo(0, H);
    for (let x = 0; x <= W; x += 18 + r() * 20) {
      const h = 16 + r() * 32;
      ft.lineTo(x, bottom + 38 - h * 0.2);
      ft.quadraticCurveTo(x + 5 + r() * 8, bottom + 34 - h, x + 13 + r() * 8, bottom + 28 - h * 0.5);
    }
    ft.lineTo(W, H);
    ft.closePath();
    ft.fill();
    ft.fillRect(0, bottom + 34, W, H);
    // 极淡的轮廓光点缀底部草尖
    ft.strokeStyle = rgba(P.rim, 0.16);
    ft.lineWidth = 1.1;
    for (let x = 24; x < W - 24; x += 48 + r() * 36) {
      const h = 14 + r() * 18;
      ft.beginPath();
      ft.moveTo(x, bottom + 34);
      ft.quadraticCurveTo(x + 4, bottom + 30 - h * 0.6, x + 9, bottom + 28 - h);
      ft.stroke();
    }
    // 左上、右上：柔和的垂枝剪影
    for (const [cx, dir] of [
      [0, 1],
      [W, -1],
    ]) {
      for (let k = 0; k < 8; k++) {
        const x = cx + dir * (k * 24 + r() * 18);
        const len = 24 + r() * 48 - k * 2.5;
        ft.fillStyle = P.fore;
        ft.beginPath();
        ft.moveTo(x - 6, -4);
        ft.quadraticCurveTo(x + dir * 9, len * 0.6, x + dir * 3, len);
        ft.quadraticCurveTo(x - dir * 5, len * 0.5, x + 6, -4);
        ft.fill();
      }
    }
    // 暗角
    const vg = ft.createRadialGradient(W / 2, H * 0.55, H * 0.44, W / 2, H * 0.55, W * 0.74);
    vg.addColorStop(0, 'rgba(4,8,16,0)');
    vg.addColorStop(1, 'rgba(4,8,16,0.48)');
    ft.fillStyle = vg;
    ft.fillRect(0, 0, W, H);

    return { back, shafts, front, palette: P };
  };

  // ---------- 角色光影（设计书 54.5） ----------
  // 每只怪物有自己的小缓存画布：背光光晕 + 精灵 + 明暗 + 轮廓光
  // 动画按约 15 帧/秒更新缓存（不同怪物的更新时刻自然错开），每帧只 drawImage 一次——没有显卡加速时也够快
  let tmp = null;
  A.LIT_FPS = 12;
  // 光影缓存的分辨率倍率（设计书 228）：高清屏上画布提了分辨率，角色缓存也要按同样的倍率画，否则贴上去还是糊的。
  // 渲染器每帧设置；画廊等工具不设置就是 1
  A.RES = 1;
  A.litSprite = function (holder, key, s, light, glowAlpha, draw, resIn) {
    const res = resIn || A.RES || 1;
    const w = Math.ceil(s * 4.4);
    const h = Math.ceil(s * 4.2);
    const OX = Math.round(w / 2);
    const OY = Math.round(h - s * 0.9);
    const pw = Math.ceil(w * res);
    const ph = Math.ceil(h * res);
    let c = holder.litCache;
    if (c && c.key === key && c.canvas.width === pw && c.canvas.height === ph) return c;
    if (!c || c.canvas.width !== pw || c.canvas.height !== ph) c = holder.litCache = { canvas: canvas(pw, ph), ox: OX, oy: OY, w, h, res };
    c.key = key;
    if (!tmp || tmp.width < pw || tmp.height < ph) tmp = canvas(Math.max(pw, tmp ? tmp.width : 0), Math.max(ph, tmp ? tmp.height : 0));
    const g = c.canvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, pw, ph);
    g.setTransform(res, 0, 0, res, 0, 0);
    g.translate(OX, OY);
    draw(g);
    g.setTransform(res, 0, 0, res, 0, 0);
    // 1) 柔和但清晰的定向光影：右上暖受光、左下冷背光（不压死模型自身的立体明暗与配色）
    g.globalCompositeOperation = 'source-atop';
    const lg = g.createLinearGradient(OX + s * 1.05, OY - s * 2.2, OX - s * 0.85, OY + s * 0.25);
    lg.addColorStop(0, rgba(light, 0.22));
    lg.addColorStop(0.36, rgba(light, 0));
    lg.addColorStop(0.62, 'rgba(10,16,40,0)');
    lg.addColorStop(1, 'rgba(10,16,40,0.32)');
    g.fillStyle = lg;
    g.fillRect(0, 0, w, h);
    // 2) 紧致的右上轮廓光：受光边缘一道细锐高光，不再糊成一片黄块
    const r = Math.max(1.4, s * 0.052) * res;
    const gb = tmp.getContext('2d');
    gb.setTransform(1, 0, 0, 1, 0, 0);
    gb.globalCompositeOperation = 'source-over';
    gb.clearRect(0, 0, pw, ph);
    gb.drawImage(c.canvas, 0, 0);
    gb.globalCompositeOperation = 'source-in';
    gb.fillStyle = light;
    gb.fillRect(0, 0, pw, ph);
    gb.globalCompositeOperation = 'destination-out';
    gb.drawImage(c.canvas, -r, r);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.42;
    g.drawImage(tmp, 0, 0, pw, ph, 0, 0, pw, ph);
    // 3) 细腻的深墨外描边：统一所有角色与怪物的剪影清晰度，在各种明暗地面上都轮廓分明
    const ol = Math.max(1, Math.min(2.2, s * 0.028)) * res;
    gb.setTransform(1, 0, 0, 1, 0, 0);
    gb.globalCompositeOperation = 'source-over';
    gb.clearRect(0, 0, pw, ph);
    gb.drawImage(c.canvas, 0, 0);
    gb.globalCompositeOperation = 'source-in';
    gb.fillStyle = 'rgba(8,10,24,0.62)';
    gb.fillRect(0, 0, pw, ph);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-over';
    g.globalAlpha = 0.72;
    g.drawImage(tmp, -ol, 0);
    g.drawImage(tmp, ol, 0);
    g.drawImage(tmp, 0, -ol);
    g.drawImage(tmp, 0, ol);
    // 4) 背光光晕垫在最后面（更克制，不把主体糊白）
    if (glowAlpha > 0) {
      g.setTransform(res, 0, 0, res, 0, 0);
      g.globalCompositeOperation = 'destination-over';
      g.globalAlpha = glowAlpha * 0.72;
      const gr = s * 1.55;
      g.drawImage(A.glow(light), OX - gr, OY - s * 0.8 - gr, gr * 2, gr * 2);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    return c;
  };
  // 把光影缓存贴到画布上：按逻辑尺寸贴（缓存可能是高分辨率的）
  A.drawLit = function (ctx, c, x, y) {
    ctx.drawImage(c.canvas, x, y, c.w, c.h);
  };

  // ---------- 漂浮光点 ----------
  // 每章一种环境动态（设计书 150）：在通用的漂浮光点之外，再加十来个有章节特色的小东西
  A.MOTE_KIND = { meadow: 'leaf', desert: 'sand', swamp: 'wisp', snow: 'snow', lava: 'ember', cloud: 'cloud', sea: 'bubble', moon: 'moth', forge: 'spark', void: 'star' };
  const rnd = (a, b) => a + Math.random() * (b - a);
  function spawnMover(kind, fresh) {
    const m = { kind, ph: Math.random() * 6.28, life: Math.random() };
    const top = C.fieldTop;
    m.x = fresh ? rnd(0, W) : W + rnd(10, 80);
    m.y = rnd(top, H);
    switch (kind) {
      case 'leaf': m.y = fresh ? rnd(top, H) : top - 10; m.vx = rnd(-46, -16); m.vy = rnd(22, 44); m.r = rnd(3.5, 6); m.rot = rnd(0, 6); m.spin = rnd(-3, 3); m.r = rnd(6, 10); m.c = ['#8fd05a', '#e0b84a', '#5fb060', '#d98a3a'][(Math.random() * 4) | 0]; break;
      case 'sand': m.vx = rnd(-420, -260); m.vy = rnd(-6, 6); m.len = rnd(30, 80); m.y = rnd(top + 120, H); break;
      case 'wisp': m.vx = rnd(-10, -3); m.vy = rnd(-6, 6); m.r = rnd(5, 9); break;
      case 'snow': m.y = fresh ? rnd(top, H) : top - 8; m.vx = rnd(-18, -4); m.vy = rnd(26, 58); m.r = rnd(1.4, 3.2); break;
      case 'ember': m.y = fresh ? rnd(top, H) : H + 8; m.vx = rnd(-14, 6); m.vy = rnd(-95, -42); m.r = rnd(1.6, 3.6); break;
      case 'cloud': m.vx = rnd(-26, -10); m.vy = 0; m.w = rnd(90, 190); m.h = rnd(14, 28); m.y = rnd(top - 10, H * 0.7); break;
      case 'bubble': m.y = fresh ? rnd(top, H) : H + 8; m.vx = rnd(-10, 4); m.vy = rnd(-50, -22); m.r = rnd(3.5, 9); break;
      case 'moth': m.vx = rnd(-26, -8); m.vy = rnd(-10, 10); m.r = rnd(3, 5); break;
      case 'spark': m.y = fresh ? rnd(top, H) : H + 8; m.vx = rnd(30, 90); m.vy = rnd(-230, -120); m.r = rnd(1.2, 2.4); break;
      case 'star': m.vx = rnd(-8, -2); m.vy = rnd(-2, 2); m.r = rnd(5, 11); break;
      default: m.vx = -10; m.vy = 0; m.r = 3;
    }
    return m;
  }
  function drawMover(ctx, m, t, dt) {
    m.x += m.vx * dt + Math.sin(t * 1.3 + m.ph) * (m.kind === 'snow' || m.kind === 'bubble' || m.kind === 'wisp' || m.kind === 'moth' ? 14 : 0) * dt;
    m.y += m.vy * dt + (m.kind === 'moth' ? Math.cos(t * 2.1 + m.ph) * 26 * dt : 0);
    const out = m.x < -m.len - 40 || m.x > W + 100 || m.y > H + 20 || m.y < C.fieldTop - 40;
    const k = m.kind;
    ctx.save();
    switch (k) {
      case 'leaf':
        m.rot += m.spin * dt;
        ctx.translate(m.x, m.y); ctx.rotate(m.rot);
        ctx.globalAlpha = 0.88; ctx.fillStyle = m.c;
        ctx.beginPath(); ctx.ellipse(0, 0, m.r, m.r * 0.5, 0, 0, 6.283); ctx.fill();
        ctx.globalAlpha = 0.35; ctx.strokeStyle = '#0c2010'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(-m.r, 0); ctx.lineTo(m.r, 0); ctx.stroke();
        break;
      case 'sand':
        ctx.globalAlpha = 0.16; ctx.strokeStyle = '#ffe2b8'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.len, m.y + m.vy * 0.05); ctx.stroke();
        break;
      case 'wisp': {
        const a = 0.25 + 0.5 * Math.max(0, Math.sin(t * 1.6 + m.ph));
        A.drawGlow(ctx, m.x, m.y, m.r * 1.6, '#9fffd0', a * 0.55, true);
        A.drawGlow(ctx, m.x - m.vx * 0.9, m.y, m.r * 0.9, '#d8ffe8', a * 0.5, true);
        break;
      }
      case 'snow':
        ctx.globalAlpha = 0.75; ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, 6.283); ctx.fill();
        break;
      case 'ember': {
        const a = Math.max(0, Math.min(1, (m.y - C.fieldTop) / (H - C.fieldTop))) * (0.55 + 0.4 * Math.sin(t * 9 + m.ph));
        A.drawGlow(ctx, m.x, m.y, m.r * 2.6, '#ff9a3c', Math.max(0.12, a * 0.9), true);
        break;
      }
      case 'cloud': {
        const gr = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.w * 0.5);
        gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr; ctx.translate(0, m.y); ctx.scale(1, m.h / (m.w * 0.5)); ctx.translate(0, -m.y);
        ctx.beginPath(); ctx.arc(m.x, m.y, m.w * 0.5, 0, 6.283); ctx.fill();
        break;
      }
      case 'bubble':
        ctx.globalAlpha = 0.62; ctx.strokeStyle = '#d0f4ff'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, 6.283); ctx.stroke();
        ctx.globalAlpha = 0.6; ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(m.x - m.r * 0.35, m.y - m.r * 0.35, Math.max(0.8, m.r * 0.22), 0, 6.283); ctx.fill();
        break;
      case 'moth': {
        const f = 0.35 + 0.65 * Math.abs(Math.sin(t * 16 + m.ph));
        ctx.globalAlpha = 0.7; ctx.fillStyle = '#d8e0ff'; ctx.translate(m.x, m.y);
        ctx.beginPath(); ctx.ellipse(-m.r * 0.5, 0, m.r * 0.6, m.r * f, -0.4, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.ellipse(m.r * 0.5, 0, m.r * 0.6, m.r * f, 0.4, 0, 6.283); ctx.fill();
        break;
      }
      case 'spark':
        ctx.globalAlpha = 0.85; ctx.strokeStyle = '#ffd890'; ctx.lineWidth = m.r; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - m.vx * 0.07, m.y - m.vy * 0.07); ctx.stroke();
        break;
      case 'star': {
        const a = 0.2 + 0.7 * Math.max(0, Math.sin(t * 2.2 + m.ph * 2));
        ctx.globalAlpha = Math.min(1, a + 0.15); ctx.strokeStyle = '#f0d0ff'; ctx.lineWidth = 1.6; ctx.translate(m.x, m.y);
        const r = m.r * (0.5 + 0.5 * a);
        ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.moveTo(0, -r); ctx.lineTo(0, r); ctx.stroke();
        break;
      }
      default:
    }
    ctx.restore();
    if (out) Object.assign(m, spawnMover(k, false));
  }

  A.makeMotes = function (n, artName) {
    const kind = A.MOTE_KIND[artName];
    const motes = A.makeDust(n);
    motes.kind = kind || null;
    motes.movers = [];
    if (kind) for (let i = 0; i < (kind === 'cloud' ? 5 : kind === 'sand' ? 9 : 14); i++) motes.movers.push(spawnMover(kind, true));
    return motes;
  };
  A.makeDust = function (n) {
    const motes = [];
    for (let i = 0; i < n; i++) {
      motes.push({
        x: Math.random() * W,
        y: C.fieldTop + Math.random() * (H - C.fieldTop),
        vx: -6 - Math.random() * 10,
        vy: -4 - Math.random() * 8,
        ph: Math.random() * 6.28,
        r: 4 + Math.random() * 7,
      });
    }
    return motes;
  };

  A.drawMotes = function (ctx, motes, color, dt, t) {
    if (motes.movers && motes.movers.length && !A.opts.reduceMotion) for (const m of motes.movers) drawMover(ctx, m, t, dt);
    const dim = motes.kind ? 0.55 : 1; // 有章节特色的小东西时，通用光点淡一些，别抢戏
    for (const m of motes) {
      m.x += (m.vx + Math.sin(t * 0.7 + m.ph) * 8) * dt;
      m.y += (m.vy + Math.cos(t * 0.9 + m.ph) * 6) * dt;
      if (m.x < -20) m.x = W + 20;
      if (m.y < C.fieldTop - 40) {
        m.y = H - 20;
        m.x = Math.random() * W;
      }
      const tw = 0.15 + 0.6 * Math.max(0, Math.sin(t * 1.3 + m.ph * 3));
      A.drawGlow(ctx, m.x, m.y, m.r, color, tw * dim, true);
    }
  };
})((globalThis.TD = globalThis.TD || {}));
