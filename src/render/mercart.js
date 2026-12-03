// 雇佣兵造型（设计书 186）：七个兵种各有鲜明剪影、铠甲层次、光影材质与战斗动作。
// 风格与英雄和光影战场统一：精致奇幻微缩雕像比例、多段立体渐变、金属高光与细腻深墨勾线。
// 脚底在 (0,0)，向上是负方向，朝右（朝怪物）；face = -1 时整体镜像。
// st: { t 时间, state 'idle'|'move'|'attack', age 距上一次出手的秒数, wind 0..1 蓄力, flash 受击闪白, dead 阵亡进度 0..1, charging, level, healAge }
(function (TD) {
  'use strict';

  const S = TD.sprites;
  const M = (TD.mercArt = {});
  const OUT = 'rgba(14,16,32,0.78)';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ease = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };

  function lin(c, x0, y0, x1, y1, stops) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }

  function rad(c, x, y, r0, r1, stops, fx, fy) {
    const g = c.createRadialGradient(fx === undefined ? x : fx, fy === undefined ? y : fy, r0, x, y, r1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }

  function groundShadow(c, w) {
    c.fillStyle = rad(c, 0, 1, 0, w, [[0, 'rgba(6,8,18,0.42)'], [1, 'rgba(6,8,18,0)']]);
    c.beginPath();
    c.ellipse(0, 1, w, w * 0.28, 0, 0, TAU);
    c.fill();
  }

  // 塑形多边形：右上受光渐变 + 细墨描边
  function shape(c, pts, col, y0, y1, lw, st) {
    const base = st ? st.tint(col) : col;
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fillStyle = lin(c, 6, y0, -6, y1, [
      [0, S.lighten(base, 0.28)],
      [0.48, base],
      [1, S.darken(base, 0.42)],
    ]);
    c.fill();
    if (lw !== 0) {
      c.lineWidth = lw || 1.3;
      c.strokeStyle = OUT;
      c.lineJoin = 'round';
      c.stroke();
    }
  }

  // 带金属光泽的护甲块（盔顶、肩甲、护胸）
  function armorPlate(c, pathFn, col, x0, y0, x1, y1, st, hi) {
    const base = st ? st.tint(col) : col;
    pathFn();
    c.fillStyle = lin(c, x1, y0, x0, y1, [
      [0, S.lighten(base, hi || 0.44)],
      [0.35, base],
      [0.78, S.darken(base, 0.34)],
      [1, S.darken(base, 0.54)],
    ]);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.lineJoin = 'round';
    c.stroke();
  }

  // 锥形四肢（有肩/肘/腕的粗细变化，告别火柴棒）
  function taperLimb(c, x0, y0, x1, y1, w0, w1, col, st) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const r0 = w0 * 0.5;
    const r1 = w1 * 0.5;
    const ang = Math.atan2(ny, nx);
    const base = st ? st.tint(col) : col;
    c.beginPath();
    c.arc(x0, y0, r0, ang, ang + Math.PI, false);
    c.arc(x1, y1, r1, ang + Math.PI, ang, false);
    c.closePath();
    c.fillStyle = lin(c, x0 + nx * w0, y0 + ny * w0, x0 - nx * w0, y0 - ny * w0, [
      [0, S.lighten(base, 0.24)],
      [0.5, base],
      [1, S.darken(base, 0.42)],
    ]);
    c.fill();
    c.lineWidth = 1.2;
    c.strokeStyle = OUT;
    c.stroke();
  }

  // 战靴与双腿：有大腿、膝盖护片、翻口长靴与踏步抬脚
  function legs(c, st, pant, boot, wide, greave) {
    const w = wide || 4.8;
    const walk = st.state === 'move' ? Math.sin(st.t * 11) : 0;
    for (const [side, far] of [[-1, true], [1, false]]) {
      const ph = side * walk;
      const hx = side * w * 0.68;
      const fx = side * w + ph * 5.2;
      const lift = Math.max(0, ph) * 3.8;
      const kx = (hx + fx) * 0.5 + 1.8;
      const ky = -6.5 - lift * 0.5;
      const pCol = far ? S.darken(st.tint(pant), 0.25) : st.tint(pant);
      const bCol = far ? S.darken(st.tint(boot), 0.22) : st.tint(boot);
      taperLimb(c, hx, -12, kx, ky, 5.6, 4.6, pCol);
      taperLimb(c, kx, ky, fx, -2.5 - lift, 4.6, 4.0, bCol);
      // 靴面（前尖后跟，稳稳踩地）
      c.beginPath();
      c.moveTo(fx - 3.2, -3.2 - lift);
      c.lineTo(fx + 2.2, -3.2 - lift);
      c.quadraticCurveTo(fx + 6.4, -2.2 - lift, fx + 6.2, -0.4 - lift);
      c.lineTo(fx - 3.6, -0.4 - lift);
      c.closePath();
      c.fillStyle = lin(c, fx, -4 - lift, fx, 0 - lift, [[0, S.lighten(bCol, 0.22)], [1, S.darken(bCol, 0.35)]]);
      c.fill();
      c.lineWidth = 1.15;
      c.strokeStyle = OUT;
      c.stroke();
      // 靴口翻边或金属护膝
      if (greave && !far) {
        c.fillStyle = S.lighten(st.tint(greave), 0.25);
        c.beginPath();
        c.ellipse(kx + 0.5, ky, 2.8, 2.2, 0.2, 0, TAU);
        c.fill();
        c.lineWidth = 1;
        c.strokeStyle = OUT;
        c.stroke();
      } else {
        c.fillStyle = S.lighten(bCol, 0.28);
        c.fillRect(fx - 2.6, -6 - lift * 0.7, 5.4, 2);
      }
    }
  }

  // 精致侧脸（温暖肤色立体渐变、清晰下颌与耳廓、炯炯有神的奇幻眼眸，告别大白眼珠）
  function face(c, x, y, r, st, skin, eyeCol) {
    const sk = st.tint(skin || '#f4c7a4');
    // 颈部阴影
    c.fillStyle = S.darken(sk, 0.34);
    c.fillRect(x - r * 0.25, y + r * 0.55, r * 0.55, r * 0.45);
    // 脸型：略带下颌收束，比纯圆球更有角色感
    c.beginPath();
    c.moveTo(x - r * 0.78, y - r * 0.2);
    c.quadraticCurveTo(x - r * 0.85, y - r * 0.98, x + r * 0.05, y - r * 0.95);
    c.quadraticCurveTo(x + r * 0.92, y - r * 0.88, x + r * 0.92, y - r * 0.05);
    c.quadraticCurveTo(x + r * 0.88, y + r * 0.72, x + r * 0.2, y + r * 0.92);
    c.quadraticCurveTo(x - r * 0.62, y + r * 0.88, x - r * 0.78, y - r * 0.2);
    c.closePath();
    c.fillStyle = rad(c, x + r * 0.1, y - r * 0.1, 0, r * 1.15, [
      [0, S.lighten(sk, 0.18)],
      [0.58, sk],
      [1, S.darken(sk, 0.26)],
    ], x + r * 0.35, y - r * 0.32);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.stroke();
    // 淡腮红
    c.fillStyle = 'rgba(235,105,120,0.28)';
    c.beginPath();
    c.ellipse(x + r * 0.18, y + r * 0.36, r * 0.24, r * 0.11, 0, 0, TAU);
    c.fill();
    // 眼神（深色眼瞳 + 锐利高光点 + 眉形）
    const ec = eyeCol || '#2b2238';
    for (const [dx, w] of [[0.04, 0.16], [0.56, 0.14]]) {
      const ex = x + r * dx;
      const ey = y + r * 0.04;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.ellipse(ex, ey, r * w, r * 0.19, 0, 0, TAU);
      c.fill();
      c.fillStyle = ec;
      c.beginPath();
      c.ellipse(ex + r * 0.04, ey + r * 0.02, r * w * 0.68, r * 0.15, 0, 0, TAU);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(ex + r * 0.06, ey - r * 0.05, Math.max(0.7, r * 0.055), 0, TAU);
      c.fill();
      // 上眼睫线 / 眉头
      c.strokeStyle = '#251a20';
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(ex - r * w * 1.1, ey - r * 0.22);
      c.lineTo(ex + r * w * 1.1, ey - r * 0.18);
      c.stroke();
    }
    // 出手呐喊或沉着唇线
    if (st.state === 'attack' && st.age < 0.24) {
      c.fillStyle = '#7c2b30';
      c.beginPath();
      c.ellipse(x + r * 0.44, y + r * 0.52, r * 0.15, r * 0.11, 0, 0, TAU);
      c.fill();
    } else {
      c.strokeStyle = 'rgba(110,60,55,0.65)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x + r * 0.3, y + r * 0.5);
      c.quadraticCurveTo(x + r * 0.45, y + r * 0.54, x + r * 0.58, y + r * 0.48);
      c.stroke();
    }
  }

  // 护手/拳套
  function gauntlet(c, x, y, r, col, st) {
    const base = st.tint(col || '#8d9bb0');
    c.beginPath();
    c.arc(x, y, r || 3.1, 0, TAU);
    c.fillStyle = rad(c, x, y, 0, r || 3.1, [[0, S.lighten(base, 0.35)], [1, S.darken(base, 0.4)]], x + 1, y - 1);
    c.fill();
    c.lineWidth = 1.1;
    c.strokeStyle = OUT;
    c.stroke();
  }

  // 飘动披风（内衬暗层 + 外层褶皱 + 金边）
  function cape(c, x0, y0, len, sway, col, trim, st) {
    const base = st.tint(col);
    const xEnd = x0 - len * 0.52 - sway;
    const yEnd = y0 + len;
    // 内衬暗面
    c.beginPath();
    c.moveTo(x0 + 2, y0 + 2);
    c.quadraticCurveTo(x0 - len * 0.38, y0 + len * 0.55, xEnd + 4, yEnd + 1);
    c.lineTo(x0 + 3, yEnd - 4);
    c.closePath();
    c.fillStyle = S.darken(base, 0.55);
    c.fill();
    // 外层披风
    c.beginPath();
    c.moveTo(x0, y0);
    c.bezierCurveTo(x0 - len * 0.42, y0 + len * 0.3, xEnd - 3, y0 + len * 0.72, xEnd, yEnd);
    c.quadraticCurveTo(xEnd + 6, yEnd - 2.5, xEnd + 11, yEnd - 4.5);
    c.quadraticCurveTo(x0 - 2, y0 + len * 0.48, x0 + 4, y0 + 3);
    c.closePath();
    c.fillStyle = lin(c, x0, y0, xEnd, yEnd, [[0, S.lighten(base, 0.2)], [0.55, base], [1, S.darken(base, 0.4)]]);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.stroke();
    if (trim) {
      c.strokeStyle = st.tint(trim);
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(xEnd + 1, yEnd - 1);
      c.quadraticCurveTo(xEnd + 6, yEnd - 3.2, xEnd + 10.5, yEnd - 5);
      c.stroke();
    }
  }

  // 发光点（能量核心、魔法光球、星屑）
  function orbGlow(c, x, y, r, col, a) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = rad(c, x, y, 0, r, [[0, col], [0.45, col], [1, 'rgba(0,0,0,0)']]);
    c.globalAlpha *= a === undefined ? 0.55 : a;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
    c.restore();
  }

  // ---------- 1. 剑士（王国精锐步兵：羽冠钢盔 + 胸甲战袍 + 阔剑弧光）----------
  function swordsman(c, st) {
    const t = st.t;
    const ka = st.state === 'attack' ? clamp(st.age / 0.28, 0, 1) : 1;
    const swing = st.state === 'attack' ? -2.25 + ease(ka * 1.45) * 3.1 : -0.58 + Math.sin(t * 3) * 0.05;
    const breathe = Math.sin(t * 3.2) * 0.6;
    groundShadow(c, 12);
    cape(c, -4, -27 + breathe, 21, Math.sin(t * 5.5) * 2.2, '#c83a3c', '#f0cb66', st);
    legs(c, st, '#3c4a76', '#4a3122', 4.6, '#9eb0c8');

    c.save();
    c.translate(0, breathe);
    // 背后斜挂的小圆钢盾
    armorPlate(c, () => {
      c.beginPath();
      c.ellipse(-8.5, -20, 5.5, 7, -0.18, 0, TAU);
    }, '#b88a3a', -14, -27, -3, -13, st);
    c.fillStyle = st.tint('#f5d882');
    c.beginPath();
    c.arc(-8.5, -20, 2.2, 0, TAU);
    c.fill();

    // 战袍下摆 + 蓝钢胸甲
    shape(c, [[-7.5, -13], [7.5, -13], [9.5, -7.5], [1, -9.5], [-9, -7.5]], '#2e4e98', -13, -7, 1.2, st);
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-7.5, -27);
      c.quadraticCurveTo(0, -29, 8, -27);
      c.lineTo(7.2, -13);
      c.quadraticCurveTo(0, -11.5, -7.2, -13);
      c.closePath();
    }, '#5478cc', -8, -28, 8, -12, st, 0.32);
    // 银色胸甲护心板与皮带斜挎
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-5.5, -26.5);
      c.lineTo(6.2, -26.5);
      c.lineTo(5, -18.5);
      c.quadraticCurveTo(0.4, -16.5, -4.8, -18.5);
      c.closePath();
    }, '#a8b6cc', -6, -27, 6, -16, st, 0.45);
    c.strokeStyle = st.tint('#7d4e2d');
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(-6, -26.5);
    c.lineTo(6.5, -13.5);
    c.stroke();
    c.fillStyle = st.tint('#5c3920');
    c.fillRect(-7.5, -14.2, 15, 2.8);
    c.fillStyle = st.tint('#f4d274');
    c.fillRect(-1.2, -14.5, 3.6, 3.3);
    // 肩甲
    armorPlate(c, () => {
      c.beginPath();
      c.ellipse(5.5, -25.2, 5.2, 3.8, 0.25, 0, TAU);
    }, '#b8c5da', 0, -29, 11, -21, st, 0.5);

    // 头部与轻骑兵钢盔（带护颊与飘逸红羽）
    face(c, 1, -35.5, 8.2, st);
    // 红羽饰
    const pw = Math.sin(t * 5) * 2.2;
    c.beginPath();
    c.moveTo(0, -45.5);
    c.bezierCurveTo(-5, -52, -12, -52 + pw, -16, -45 + pw);
    c.quadraticCurveTo(-10, -47 + pw * 0.5, -1, -43.5);
    c.closePath();
    c.fillStyle = lin(c, 0, -52, -16, -44, [[0, st.tint('#ff7668')], [1, st.tint('#b82828')]]);
    c.fill();
    c.lineWidth = 1.1;
    c.strokeStyle = OUT;
    c.stroke();
    // 钢盔本体（弧面护眉 + 后颈护片）
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-8.5, -36);
      c.quadraticCurveTo(-9.5, -45.5, 0.8, -46);
      c.quadraticCurveTo(9.8, -45.5, 10.5, -37.2);
      c.lineTo(4.5, -37.5);
      c.quadraticCurveTo(0, -39, -3.2, -35.5);
      c.lineTo(-6.2, -31.5);
      c.lineTo(-9.5, -32.8);
      c.closePath();
    }, '#b8c6db', -10, -46, 11, -32, st, 0.52);
    // 盔顶金脊
    c.strokeStyle = st.tint('#f0cf72');
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-3, -45);
    c.quadraticCurveTo(2, -46.5, 7, -42.5);
    c.stroke();

    // 持剑手臂 + 阔剑
    c.save();
    c.translate(5.5, -23);
    c.rotate(swing);
    taperLimb(c, 0, 0, 8.5, 0, 4.6, 3.6, '#4c6ec0', st);
    gauntlet(c, 9, 0, 2.9, '#aebbd0', st);
    // 剑柄、护手、双刃剑身
    taperLimb(c, 6.5, 0, 12.2, 0, 2.4, 2.4, '#5e3c24', st);
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(11.5, -5.6);
      c.lineTo(13.5, -4.8);
      c.lineTo(13.5, 4.8);
      c.lineTo(11.5, 5.6);
      c.closePath();
    }, '#dfb54c', 11, -6, 14, 6, st);
    // 剑刃上下两面明暗对比（立体剑脊）
    c.beginPath();
    c.moveTo(13.5, -2.5);
    c.lineTo(31.5, -1.3);
    c.lineTo(35.5, 0);
    c.lineTo(31.5, 1.3);
    c.lineTo(13.5, 2.5);
    c.closePath();
    c.fillStyle = lin(c, 14, -2.5, 14, 2.5, [
      [0, st.tint('#ffffff')],
      [0.48, st.tint('#d8e2f0')],
      [0.52, st.tint('#7e8fa8')],
      [1, st.tint('#a8b6cc')],
    ]);
    c.fill();
    c.lineWidth = 1.2;
    c.strokeStyle = OUT;
    c.stroke();
    c.restore();

    // 斩击弧光
    if (st.state === 'attack' && st.age < 0.22) {
      const a = 1 - st.age / 0.22;
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = a * 0.9;
      c.strokeStyle = '#fff8dc';
      c.lineWidth = 4.2 * a;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(6, -23, 30, -1.55, 0.78);
      c.stroke();
      c.strokeStyle = '#7ec8ff';
      c.lineWidth = 2 * a;
      c.beginPath();
      c.arc(6, -23, 25, -1.35, 0.6);
      c.stroke();
      c.restore();
    }
    c.restore();
  }

  // ---------- 2. 盾卫（重甲圣殿守卫：大桶铁盔 + 巨型纹章塔盾 + 破甲链锤）----------
  function guard(c, st) {
    const t = st.t;
    const bash = st.state === 'attack' ? Math.sin(clamp(st.age / 0.34, 0, 1) * Math.PI) * 9.5 : 0;
    const breathe = Math.sin(t * 2.5) * 0.5;
    groundShadow(c, 14);
    cape(c, -6, -28 + breathe, 23, Math.sin(t * 4) * 1.4, '#294888', '#e2be5c', st);
    legs(c, st, '#3d455c', '#2e3446', 5.8, '#a6b7d0');

    c.save();
    c.translate(0, breathe);
    // 身后举起的钉头重锤
    taperLimb(c, -4, -22, -13, -34, 3.2, 2.8, '#66432a', st);
    armorPlate(c, () => {
      c.beginPath();
      c.ellipse(-14, -36.5, 4.8, 4.4, -0.4, 0, TAU);
    }, '#8e9eb6', -19, -41, -9, -32, st, 0.45);
    c.fillStyle = st.tint('#dce5f2');
    for (const [sx, sy] of [[-18, -38], [-14, -41.5], [-10, -39]]) {
      c.beginPath();
      c.arc(sx, sy, 1.3, 0, TAU);
      c.fill();
    }

    // 重甲胸甲与护裙
    shape(c, [[-10, -13], [10, -13], [11.5, -6.5], [0, -8.5], [-11.5, -6.5]], '#284582', -13, -6, 1.2, st);
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-10.5, -28.5);
      c.quadraticCurveTo(0, -30.5, 10.5, -28.5);
      c.lineTo(9.5, -13);
      c.quadraticCurveTo(0, -11, -9.5, -13);
      c.closePath();
    }, '#8fa4c4', -11, -30, 11, -11, st, 0.46);
    // 胸甲金腰带与徽记
    c.fillStyle = st.tint('#d4ab48');
    c.fillRect(-9.8, -15, 19.6, 3);
    c.strokeStyle = OUT;
    c.lineWidth = 1;
    c.strokeRect(-9.8, -15, 19.6, 3);
    // 巨型弧面双肩甲
    for (const [sx, sy, rot] of [[-10, -26.5, -0.35], [10, -26.5, 0.35]]) {
      armorPlate(c, () => {
        c.beginPath();
        c.ellipse(sx, sy, 6.2, 4.8, rot, 0, TAU);
      }, '#a8bad6', sx - 6, sy - 5, sx + 6, sy + 5, st, 0.5);
    }

    // 封闭式骑士重盔（扁顶弧面 + T形暗眼缝 + 发光目光 + 金冠脊）
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-8.5, -31);
      c.lineTo(-9.5, -42.5);
      c.quadraticCurveTo(0.5, -49.5, 10.2, -42.5);
      c.lineTo(10.5, -32.5);
      c.quadraticCurveTo(2, -28.5, -8.5, -31);
      c.closePath();
    }, '#a5b7d4', -10, -49, 11, -29, st, 0.52);
    // 金色冠饰
    shape(c, [[-1.5, -47], [1, -54], [4, -47]], '#e4bd58', -54, -47, 1.1, st);
    // 面甲观察缝与微光眼瞳
    c.fillStyle = '#141828';
    c.beginPath();
    c.moveTo(-2, -40.5);
    c.lineTo(10.2, -40.5);
    c.lineTo(9.8, -37.2);
    c.lineTo(-2, -37.8);
    c.closePath();
    c.fill();
    c.fillRect(4.2, -38, 2.2, 6.8);
    c.fillStyle = '#fff1b8';
    c.beginPath();
    c.ellipse(6.5, -39, 1.8, 1.1, 0, 0, TAU);
    c.fill();

    // 前方巨型纹章塔盾（攻击时向前猛撞）
    c.save();
    c.translate(10 + bash, -1);
    // 盾面阴影厚度
    shape(c, [[-2, -35], [2, -35], [1, -13], [-3, -13]], '#1c2a48', -35, -13, 1, st);
    // 蓝钢盾身
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(0, -35.5);
      c.quadraticCurveTo(8, -36.5, 15.5, -33);
      c.lineTo(16, -15);
      c.quadraticCurveTo(13, -5, 7.2, -1);
      c.quadraticCurveTo(1.5, -5.5, -0.5, -15);
      c.closePath();
    }, '#3464b8', -1, -36, 16, -1, st, 0.35);
    // 盾面金色内框与圣十字
    c.strokeStyle = st.tint('#efd074');
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(2, -33);
    c.quadraticCurveTo(8, -33.8, 13.5, -31);
    c.lineTo(13.8, -16);
    c.quadraticCurveTo(11.5, -8.5, 7.2, -4.5);
    c.quadraticCurveTo(3, -8.5, 1.5, -16);
    c.closePath();
    c.stroke();
    c.fillStyle = st.tint('#f5d87e');
    c.fillRect(6.2, -30, 2.6, 21);
    c.fillRect(2.5, -22.5, 10, 2.6);
    c.restore();

    if (st.state === 'attack' && st.age < 0.22) {
      const a = 1 - st.age / 0.22;
      orbGlow(c, 28 + bash, -19, 16 * a, '#cfe8ff', 0.85 * a);
    }
    c.restore();
  }

  // ---------- 3. 弓手（林地游侠：尖兜帽红羽 + 箭袋披风 + 反曲猎弓）----------
  function archer(c, st) {
    const t = st.t;
    const draw = st.state === 'attack' ? st.wind : 0;
    const rel = st.state === 'attack' && st.age < 0.18 ? 1 - st.age / 0.18 : 0;
    const breathe = Math.sin(t * 3.4) * 0.5;
    groundShadow(c, 11);
    cape(c, -4, -27 + breathe, 19, Math.sin(t * 5.2) * 2, '#2d683b', '#b8cf7a', st);
    legs(c, st, '#4f4430', '#3d2a1b', 4.5);

    c.save();
    c.translate(0, breathe);
    // 背后斜挎的皮箭袋与羽箭
    c.save();
    c.translate(-8.5, -22);
    c.rotate(-0.34);
    shape(c, [[-3, -9], [3, -9], [2.4, 8], [-2.4, 8]], '#7a4b29', -9, 8, 1.2, st);
    for (const ax of [-1.6, 0, 1.6]) {
      c.strokeStyle = st.tint('#dfd4b8');
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(ax, -9);
      c.lineTo(ax, -15);
      c.stroke();
      c.fillStyle = ax === 0 ? st.tint('#e54c42') : st.tint('#f4efe0');
      c.beginPath();
      c.ellipse(ax, -15, 1.3, 2.5, 0, 0, TAU);
      c.fill();
    }
    c.restore();

    // 游侠皮甲绿袍
    shape(c, [[-7, -13], [7, -13], [8.5, -7.5], [0, -9.5], [-8.5, -7.5]], '#356a3e', -13, -7, 1.15, st);
    shape(c, [[-7, -27], [7.2, -27], [6.5, -13], [-6.5, -13]], '#4e8a4a', -27, -13, 1.25, st);
    // 斜背皮带与护胸革片
    c.strokeStyle = st.tint('#5c381f');
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(-6, -26.5);
    c.lineTo(6, -13.5);
    c.stroke();
    c.fillStyle = st.tint('#5c381f');
    c.fillRect(-7, -14.2, 14, 2.6);
    c.fillStyle = st.tint('#e5c35e');
    c.fillRect(-1, -14.4, 3, 3);

    // 脸 + 尖兜帽 + 翘起的红翎羽
    face(c, 1.5, -35.5, 8.0, st);
    // 兜帽本体
    c.beginPath();
    c.moveTo(-7.5, -31);
    c.quadraticCurveTo(-13.5, -39, -11.5, -45.5);
    c.quadraticCurveTo(-5, -48.5, 2.5, -46);
    c.quadraticCurveTo(9.5, -44, 10, -37.5);
    c.quadraticCurveTo(4, -39.5, -1.5, -37.5);
    c.quadraticCurveTo(-4, -33.5, -7.5, -31);
    c.closePath();
    c.fillStyle = lin(c, 8, -48, -12, -31, [
      [0, st.tint('#72ba64')],
      [0.5, st.tint('#408245')],
      [1, st.tint('#1e4628')],
    ]);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.stroke();
    // 红羽毛
    c.beginPath();
    c.moveTo(-3, -44);
    c.quadraticCurveTo(-9, -52, -7.5, -56);
    c.quadraticCurveTo(-3.5, -51, -0.5, -44.5);
    c.closePath();
    c.fillStyle = st.tint('#e84a40');
    c.fill();
    c.lineWidth = 1;
    c.strokeStyle = OUT;
    c.stroke();

    // 持弓手臂 + 反曲长弓 + 拉弦手
    const bx = 13.5;
    const by = -23.5;
    const pull = draw * 8.5 - rel * 2;
    taperLimb(c, 4.5, -23.5, bx - 1.5, by, 4.2, 3.3, '#4e8a4a', st);
    // 反曲弓臂
    c.lineCap = 'round';
    c.strokeStyle = OUT;
    c.lineWidth = 4.6;
    c.beginPath();
    c.moveTo(bx - 4, by - 14.5);
    c.quadraticCurveTo(bx + 6.5, by - 7.5, bx + 1.5, by);
    c.quadraticCurveTo(bx + 6.5, by + 7.5, bx - 4, by + 14.5);
    c.stroke();
    c.strokeStyle = st.tint('#b87c42');
    c.lineWidth = 2.4;
    c.stroke();
    // 弓弦
    c.strokeStyle = '#f5f0e2';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(bx - 4, by - 14.5);
    c.lineTo(bx - 4 - pull, by);
    c.lineTo(bx - 4, by + 14.5);
    c.stroke();
    // 搭在弦上的羽箭
    if (draw > 0.04 || st.state !== 'attack') {
      c.strokeStyle = st.tint('#e2d6b6');
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(bx - 4 - pull, by);
      c.lineTo(bx + 12, by);
      c.stroke();
      shape(c, [[bx + 11.5, by - 2.4], [bx + 17.5, by], [bx + 11.5, by + 2.4]], '#dce4f0', by - 3, by + 3, 0.9, st);
    }
    gauntlet(c, bx + 0.5, by, 2.5, '#6b4226', st);
    // 拉弦的后手
    taperLimb(c, 2, -22, bx - 4.5 - pull, by + 1.2, 3.8, 3.0, '#3e733b', st);
    gauntlet(c, bx - 4.5 - pull, by + 1.2, 2.4, '#6b4226', st);
    c.restore();
  }

  // ---------- 4. 法师（星辰秘术师：斜尖巫师帽 + 叠层星纹长袍 + 水晶奥术杖）----------
  function mage(c, st) {
    const t = st.t;
    const cast = st.state === 'attack' ? clamp(1 - st.age / 0.45, 0, 1) : 0;
    const hover = Math.sin(t * 3.4) * 1.1;
    const orbR = 4.6 + Math.sin(t * 5.5) * 0.6 + cast * 3.8;
    groundShadow(c, 12);

    c.save();
    c.translate(0, hover);
    // 底部叠层法袍（带飘动波纹与金边褶皱）
    const sw = Math.sin(t * 4.2) * 1.4;
    c.beginPath();
    c.moveTo(-7.5, -26);
    c.bezierCurveTo(-11, -15, -13.5, -6, -12.5 + sw, -1);
    c.quadraticCurveTo(0, 1.5, 12.5 + sw, -1);
    c.bezierCurveTo(13.5, -6, 11, -15, 7.5, -26);
    c.closePath();
    c.fillStyle = lin(c, 10, -27, -10, 0, [
      [0, st.tint('#8d62dc')],
      [0.52, st.tint('#5c34a6')],
      [1, st.tint('#2c1462')],
    ]);
    c.fill();
    c.lineWidth = 1.3;
    c.strokeStyle = OUT;
    c.stroke();
    // 中央垂挂的秘术金纹布带（stole）
    shape(c, [[-3.2, -25], [3.2, -25], [4.6 + sw * 0.4, -0.5], [-4.6 + sw * 0.4, -0.5]], '#3e2178', -25, 0, 1, st);
    c.strokeStyle = st.tint('#f0cf68');
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(-11.5 + sw, -2.2);
    c.quadraticCurveTo(0, 0, 11.5 + sw, -2.2);
    c.stroke();
    // 袍上闪烁的星芒
    for (const [sx, sy, sr] of [[-5.5, -13, 1.4], [5.2, -9.5, 1.2], [0.2, -16.5, 1.5]]) {
      c.fillStyle = '#fff0b2';
      c.beginPath();
      c.arc(sx, sy, sr, 0, TAU);
      c.fill();
    }
    // 披肩与金扣
    shape(c, [[-9.5, -26], [9.5, -26], [7.5, -19.5], [0, -17.5], [-7.5, -19.5]], '#784dc8', -27, -18, 1.2, st);
    c.fillStyle = st.tint('#f7d87c');
    c.beginPath();
    c.arc(0.5, -22, 2.2, 0, TAU);
    c.fill();

    // 脸 + 歪尖巫师帽
    face(c, 1.2, -35.5, 7.8, st, '#f7d2b5', '#4b2a88');
    // 帽檐
    c.beginPath();
    c.ellipse(1, -41.5, 14.5, 3.6, -0.06, 0, TAU);
    c.fillStyle = lin(c, 14, -44, -12, -39, [[0, st.tint('#7e52ce')], [1, st.tint('#381c74')]]);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.stroke();
    // 弯曲帽尖
    const tipSway = Math.sin(t * 2.8) * 1.4;
    c.beginPath();
    c.moveTo(-8.5, -42);
    c.quadraticCurveTo(-5, -53, 5.5 + tipSway, -61);
    c.quadraticCurveTo(3.5, -52, 8.8, -41.8);
    c.closePath();
    c.fillStyle = lin(c, 8, -60, -8, -42, [[0, st.tint('#8f64dc')], [1, st.tint('#3b1e78')]]);
    c.fill();
    c.stroke();
    // 帽带金扣
    c.strokeStyle = st.tint('#f0cf68');
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-7.2, -42.5);
    c.quadraticCurveTo(0.5, -41.2, 7.8, -42.4);
    c.stroke();

    // 奥术木杖 + 悬浮魔晶 + 环绕符光
    const sx = 14.8;
    taperLimb(c, sx - 0.5, -2, sx, -37.5, 3.2, 2.4, '#6e4524', st);
    // 杖顶弯爪托
    c.strokeStyle = st.tint('#d9b252');
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(sx, -41.5, 6.2, 0.35, Math.PI - 0.35);
    c.stroke();
    orbGlow(c, sx, -42.5, orbR * 2.6, '#b88aff', 0.52 + cast * 0.35);
    // 棱面水晶核
    c.beginPath();
    c.moveTo(sx, -42.5 - orbR * 1.15);
    c.lineTo(sx + orbR * 0.85, -42.5);
    c.lineTo(sx, -42.5 + orbR * 1.15);
    c.lineTo(sx - orbR * 0.85, -42.5);
    c.closePath();
    c.fillStyle = rad(c, sx, -42.5, 0, orbR * 1.2, [[0, '#ffffff'], [0.45, '#e2c8ff'], [1, '#7a44d6']], sx + 1.5, -44);
    c.fill();
    c.lineWidth = 1.1;
    c.strokeStyle = OUT;
    c.stroke();
    // 持杖袖臂
    taperLimb(c, 5.5, -24, sx - 1, -26.5, 4.4, 3.4, '#784dc8', st);
    gauntlet(c, sx, -26.5, 2.5, '#f2c8a4', st);
    for (let i = 0; i < 3; i++) {
      const a = t * 2.4 + i * 2.09;
      c.fillStyle = '#fff0b2';
      c.beginPath();
      c.arc(sx + Math.cos(a) * 10.5, -42.5 + Math.sin(a) * 4.5, 1.3, 0, TAU);
      c.fill();
    }
    c.restore();
  }

  // ---------- 5. 牧师（晨曦神官：白金圣袍 + 软兜帽 + 浮空光环 + 耀日权杖）----------
  function cleric(c, st) {
    const t = st.t;
    const pulse = st.healAge !== undefined && st.healAge < 0.5 ? 1 - st.healAge / 0.5 : 0;
    const hover = Math.sin(t * 2.8) * 0.7;
    groundShadow(c, 12);

    c.save();
    c.translate(0, hover);
    // 圣洁白袍
    c.beginPath();
    c.moveTo(-7.5, -26.5);
    c.bezierCurveTo(-11, -15, -12.5, -5, -11.5, -1);
    c.quadraticCurveTo(0, 1.2, 11.5, -1);
    c.bezierCurveTo(12.5, -5, 11, -15, 7.5, -26.5);
    c.closePath();
    c.fillStyle = lin(c, 10, -27, -10, 0, [
      [0, st.tint('#ffffff')],
      [0.58, st.tint('#e4e9f5')],
      [1, st.tint('#aeb9d0')],
    ]);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.stroke();
    // 金红刺绣下摆与垂带
    shape(c, [[-3, -24], [3, -24], [4, -1], [-4, -1]], '#eed58a', -24, -1, 0.9, st);
    c.strokeStyle = st.tint('#ddb548');
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-11, -2.5);
    c.quadraticCurveTo(0, -0.5, 11, -2.5);
    c.stroke();
    // 金丝短斗篷
    shape(c, [[-9.5, -27], [9.5, -27], [8.2, -19], [0, -16.8], [-8.2, -19]], '#f4e09e', -27, -17, 1.2, st);
    c.fillStyle = st.tint('#d9a838');
    c.fillRect(-1, -25.2, 2.2, 7.2);
    c.fillRect(-3.4, -22.8, 7, 2);

    // 兜帽后衬 + 柔和侧脸 + 兜帽前檐
    c.beginPath();
    c.arc(-0.2, -36, 10.6, 0, TAU);
    c.fillStyle = lin(c, 8, -46, -8, -26, [[0, st.tint('#faf6eb')], [1, st.tint('#c4c9d8')]]);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.stroke();
    face(c, 1.8, -35.5, 7.5, st, '#f8d5b8', '#466898');
    c.beginPath();
    c.arc(0.4, -36.5, 10.4, Math.PI * 0.98, Math.PI * 2.02);
    c.quadraticCurveTo(6, -40, -1, -39.5);
    c.quadraticCurveTo(-7.5, -39.5, -10, -35.5);
    c.closePath();
    c.fillStyle = st.tint('#ffffff');
    c.fill();
    c.stroke();
    c.strokeStyle = st.tint('#e5c158');
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(0.4, -36.5, 9.6, Math.PI * 1.1, Math.PI * 1.9);
    c.stroke();

    // 悬浮圣光光环
    orbGlow(c, 1, -50.5, 13, '#ffe794', 0.35 + pulse * 0.35);
    c.strokeStyle = '#fff0a6';
    c.lineWidth = 2.2;
    c.beginPath();
    c.ellipse(1, -50.5 + Math.sin(t * 3) * 0.8, 8.6, 2.5, 0, 0, TAU);
    c.stroke();

    // 耀日权杖
    const sx = 14.5;
    taperLimb(c, sx, -2, sx, -38.5, 2.8, 2.2, '#cfa442', st);
    orbGlow(c, sx, -43.5, 13 + pulse * 9, '#fff098', 0.45 + pulse * 0.45);
    // 圣徽十字与光环
    c.strokeStyle = st.tint('#f5d672');
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(sx, -43.5, 5.2, 0, TAU);
    c.stroke();
    c.fillStyle = st.tint('#fff7cc');
    c.fillRect(sx - 1.3, -49.5, 2.6, 12);
    c.fillRect(sx - 5.5, -45, 11, 2.6);
    taperLimb(c, 5.5, -24, sx - 1, -26, 4.2, 3.2, '#f4e09e', st);
    gauntlet(c, sx, -26, 2.4, '#f8d5b8', st);
    c.restore();
  }

  // ---------- 6. 骑士（重装冲锋骑兵：精雕披甲战马 + 闭盔枪骑 + 燕尾长枪）----------
  function knight(c, st) {
    const t = st.t;
    const rate = st.charging ? 17 : 12;
    const gallop = st.state === 'move' ? Math.sin(t * rate) : Math.sin(t * 2.2) * 0.12;
    const rear = st.state === 'attack' ? Math.sin(clamp(st.age / 0.38, 0, 1) * Math.PI) * 0.28 : 0;
    groundShadow(c, 22);

    c.save();
    c.translate(0, -3 + Math.abs(gallop) * (st.state === 'move' ? -2.2 : 0));
    c.rotate(-rear);

    // 飘扬马尾
    c.beginPath();
    c.moveTo(-17, -19);
    c.quadraticCurveTo(-26, -18 + gallop * 2, -29, -8 + gallop * 3.5);
    c.quadraticCurveTo(-23, -10 + gallop * 2, -16, -15);
    c.closePath();
    c.fillStyle = lin(c, -16, -19, -29, -8, [[0, st.tint('#efe6d2')], [1, st.tint('#a89b84')]]);
    c.fill();
    c.lineWidth = 1.1;
    c.strokeStyle = OUT;
    c.stroke();

    // 四条分段解剖马腿（远侧先画且偏暗，近侧有肌肉和蹄铁）
    const legSpecs = [
      { x: -13, ph: 0.2, far: true, hind: true },
      { x: 11, ph: Math.PI * 0.65, far: true, hind: false },
      { x: -10, ph: Math.PI, far: false, hind: true },
      { x: 14, ph: Math.PI * 1.55, far: false, hind: false },
    ];
    for (const lg of legSpecs) {
      const sw = st.state === 'move' ? Math.sin(t * rate + lg.ph) : 0;
      const col = lg.far ? '#6c4221' : '#965e30';
      const kx = lg.x + (lg.hind ? -2 : 2) + sw * 3.8;
      const ky = -8 - Math.max(0, sw) * 2.2;
      const fx = lg.x + sw * 7.5;
      const fy = -1 - Math.max(0, sw) * 3.2;
      taperLimb(c, lg.x, -15, kx, ky, lg.hind ? 6.2 : 5.2, 3.8, col, st);
      taperLimb(c, kx, ky, fx, fy, 3.6, 2.8, col, st);
      // 马蹄
      c.fillStyle = st.tint('#2b221e');
      c.beginPath();
      c.moveTo(fx - 2, fy - 1.2);
      c.lineTo(fx + 2.4, fy - 1.2);
      c.lineTo(fx + 3, fy + 1.4);
      c.lineTo(fx - 1.8, fy + 1.4);
      c.closePath();
      c.fill();
    }

    // 健硕马躯干（胸阔腰收臀圆，不再是椭圆土豆）
    c.beginPath();
    c.moveTo(-17, -18);
    c.bezierCurveTo(-18, -26, -7, -27, 4, -25);
    c.bezierCurveTo(14, -25, 20, -22, 19.5, -14.5);
    c.bezierCurveTo(18, -9.5, 6, -9, -3, -10.5);
    c.bezierCurveTo(-12, -9.5, -18, -12, -17, -18);
    c.closePath();
    c.fillStyle = lin(c, 8, -27, -6, -9, [
      [0, st.tint('#b87944')],
      [0.52, st.tint('#8d562a')],
      [1, st.tint('#533015')],
    ]);
    c.fill();
    c.lineWidth = 1.3;
    c.strokeStyle = OUT;
    c.stroke();

    // 红色金边战马马衣（Caparison）
    shape(c, [[-14, -24.5], [14, -24], [16.5, -13.5], [8, -11.5], [0, -14], [-9, -11.5], [-16, -14.5]], '#b82e32', -25, -11, 1.2, st);
    c.strokeStyle = st.tint('#efc862');
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-15, -15);
    c.lineTo(-9, -12.8);
    c.lineTo(0, -15.2);
    c.lineTo(8, -12.8);
    c.lineTo(15.5, -14.5);
    c.stroke();

    // 昂扬马颈 + 飘动马鬃 + 精雕马首与铁面甲（Chamfron）
    c.beginPath();
    c.moveTo(11, -22);
    c.quadraticCurveTo(17, -33, 22, -37);
    c.lineTo(27.5, -34);
    c.quadraticCurveTo(23, -24, 18, -15);
    c.closePath();
    c.fillStyle = lin(c, 22, -36, 12, -16, [[0, st.tint('#b57540')], [1, st.tint('#6b3f1c')]]);
    c.fill();
    c.lineWidth = 1.25;
    c.strokeStyle = OUT;
    c.stroke();
    // 飘逸浅色鬃毛
    for (let i = 0; i < 4; i++) {
      shape(c, [
        [15 + i * 2, -26 - i * 2.4],
        [10.5 + i * 2, -24 - i * 2.4 + Math.sin(t * 9 + i) * 1.4],
        [14 + i * 2, -22.5 - i * 2.2],
      ], '#eee5d0', -36, -22, 0.8, st);
    }
    // 马头与额面铁甲
    c.beginPath();
    c.moveTo(21, -37.5);
    c.lineTo(26, -37.2);
    c.lineTo(33.5, -30.5);
    c.quadraticCurveTo(34, -27.2, 30.5, -26.5);
    c.lineTo(23.5, -28.5);
    c.closePath();
    c.fillStyle = lin(c, 28, -37, 24, -26, [[0, st.tint('#bc7d48')], [1, st.tint('#6e411e')]]);
    c.fill();
    c.stroke();
    // 马耳
    shape(c, [[21.5, -37.2], [23.8, -42.5], [25.8, -36.8]], '#9e6434', -43, -36, 1, st);
    // 战马额甲（银钢）与马眼
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(24.5, -37.4);
      c.lineTo(32.5, -30.6);
      c.lineTo(30.8, -29.2);
      c.lineTo(23.5, -35.2);
      c.closePath();
    }, '#bcc9dc', 23, -38, 33, -29, st, 0.5);
    c.fillStyle = '#181214';
    c.beginPath();
    c.arc(26.2, -33.2, 1.35, 0, TAU);
    c.fill();

    // 马上重甲骑士
    c.save();
    c.translate(0, -13);
    cape(c, -4, -27, 20, Math.sin(t * 9) * 2.5 + (st.charging ? 5 : 0), '#c83438', '#f2cf6c', st);
    // 骑士胸甲与肩甲
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-7.5, -28.5);
      c.quadraticCurveTo(0, -30, 7.8, -28.5);
      c.lineTo(6.8, -14.5);
      c.quadraticCurveTo(0, -13, -6.8, -14.5);
      c.closePath();
    }, '#c0cde0', -8, -30, 8, -13, st, 0.5);
    c.fillStyle = st.tint('#e8c052');
    c.fillRect(-7, -17.5, 14, 2.4);
    armorPlate(c, () => {
      c.beginPath();
      c.ellipse(5.5, -26, 5.2, 3.8, 0.2, 0, TAU);
    }, '#d2ddec', 0, -30, 11, -22, st, 0.55);

    // 封闭尖嘴骑士盔（Bascinet）+ 红羽
    const pw = Math.sin(t * 7) * 2.2;
    c.beginPath();
    c.moveTo(0, -47);
    c.bezierCurveTo(-5, -54, -14, -53 + pw, -18, -46 + pw);
    c.quadraticCurveTo(-11, -48 + pw * 0.5, -1, -44.5);
    c.closePath();
    c.fillStyle = st.tint('#e23e3a');
    c.fill();
    c.lineWidth = 1.1;
    c.strokeStyle = OUT;
    c.stroke();
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-8, -33);
      c.quadraticCurveTo(-9, -45, 0.5, -47);
      c.quadraticCurveTo(9, -46, 10.5, -39);
      c.lineTo(12, -36.5);
      c.lineTo(8.5, -32);
      c.closePath();
    }, '#cbd7e8', -9, -47, 12, -32, st, 0.55);
    c.fillStyle = '#15192a';
    c.fillRect(1.5, -40.5, 9.2, 2.6);
    c.fillStyle = '#fff0b2';
    c.fillRect(6, -40, 2.6, 1.5);

    // 骑枪（带护手圆锥、金属枪头、飘动红旗）
    const tilt = st.charging ? -0.04 : st.state === 'attack' ? -0.1 + Math.sin(clamp(st.age / 0.3, 0, 1) * Math.PI) * 0.32 : -0.44;
    c.save();
    c.translate(6.5, -24.5);
    c.rotate(tilt);
    taperLimb(c, -11, 0, 41, 0, 4.4, 2.0, '#7c4f28', st);
    // 骑枪护手锥
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(4, -5.2);
      c.lineTo(13, -1.8);
      c.lineTo(13, 1.8);
      c.lineTo(4, 5.2);
      c.closePath();
    }, '#c4d0e2', 4, -5, 13, 5, st);
    // 钢制菱形枪尖
    shape(c, [[40, -3.4], [54, 0], [40, 3.4], [42, 0]], '#e8f0fb', -4, 4, 1.1, st);
    // 枪身小燕尾旗
    const fw = Math.sin(t * 10) * 2;
    shape(c, [[24, 1], [35, 1], [33, 9 + fw], [28.5, 5.5 + fw * 0.5], [24, 9 + fw]], '#df3d3a', 1, 10, 1, st);
    c.restore();
    taperLimb(c, 4, -24.5, 10.5, -24.5, 4.4, 3.4, '#b8c6db', st);
    gauntlet(c, 11.5, -24.5, 2.8, '#cfdbe8', st);
    c.restore();

    if (st.charging && st.state === 'move') {
      c.save();
      c.strokeStyle = 'rgba(255,244,210,0.65)';
      c.lineWidth = 1.8;
      c.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.moveTo(-28 - i * 5, -40 + i * 9);
        c.lineTo(-44 - i * 5, -40 + i * 9);
        c.stroke();
      }
      c.restore();
    }
    c.restore();
  }

  // ---------- 7. 工程兵（蒸汽工兵：铜铆安全盔 + 发光护目镜 + 蒸汽铜背包 + 大扳手）----------
  function engineer(c, st) {
    const t = st.t;
    const ta = st.trapAge !== undefined ? st.trapAge : 9;
    const placing = ta < 0.55 ? Math.sin(clamp(ta / 0.55, 0, 1) * Math.PI) : 0;
    const swing = st.state === 'attack' && ta >= 0.55 ? clamp(st.age / 0.3, 0, 1) : 1;
    const bob = st.state === 'move' ? Math.abs(Math.sin(t * 11)) * 1.1 : Math.sin(t * 2.5) * 0.5;
    groundShadow(c, 12);
    legs(c, st, '#385282', '#4a3020', 4.8);

    c.save();
    c.translate(0, placing * 7 - bob * 0.4);
    c.rotate(placing * 0.22);

    // 背后铜制蒸汽工具背包 + 排气管 + 淡淡白烟
    armorPlate(c, () => {
      S.roundRect(c, -14.5, -29.5, 8.8, 13.5, 3);
    }, '#b88242', -15, -30, -5, -16, st, 0.42);
    c.strokeStyle = st.tint('#5c4632');
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(-10.5, -29.5);
    c.quadraticCurveTo(-10.5, -35.5, -7, -36);
    c.stroke();
    // 压力表盘
    c.fillStyle = '#f2e8cc';
    c.beginPath();
    c.arc(-10, -23, 2.4, 0, TAU);
    c.fill();
    c.strokeStyle = OUT;
    c.lineWidth = 0.8;
    c.stroke();
    for (let i = 0; i < 2; i++) {
      const k = (t * 0.9 + i * 0.5) % 1;
      c.fillStyle = `rgba(220,232,245,${(1 - k) * 0.42})`;
      c.beginPath();
      c.arc(-6.5 - k * 8, -37 - k * 10, 2 + k * 2.5, 0, TAU);
      c.fill();
    }

    // 橙色工装与蓝色背带裤 + 工具皮带
    shape(c, [[-7.5, -26.5], [7.8, -26.5], [7, -12.5], [-7, -12.5]], '#e67d26', -27, -12, 1.25, st);
    shape(c, [[-7, -18.5], [7, -18.5], [6.8, -12.5], [-6.8, -12.5]], '#345084', -19, -12, 1.1, st);
    c.fillStyle = st.tint('#345084');
    c.fillRect(-5, -26.5, 2.4, 9);
    c.fillRect(2.6, -26.5, 2.4, 9);
    c.fillStyle = st.tint('#f2cc64');
    c.beginPath();
    c.arc(-3.8, -23, 1.1, 0, TAU);
    c.arc(3.8, -23, 1.1, 0, TAU);
    c.fill();
    // 工具腰带与工具袋
    c.fillStyle = st.tint('#5c3920');
    c.fillRect(-7.5, -14.2, 15, 2.8);
    shape(c, [[-7.5, -12.8], [-3, -12.8], [-3, -8.5], [-7.5, -8.5]], '#7c4f2d', -13, -8, 1, st);
    shape(c, [[3, -12.8], [7.5, -12.8], [7.5, -8.5], [3, -8.5]], '#7c4f2d', -13, -8, 1, st);
    c.fillStyle = st.tint('#f5d472');
    c.fillRect(-1.5, -14.5, 3, 3.2);

    // 脸 + 护目镜 + 铆钉黄色工程帽
    face(c, 1.2, -35.5, 8.0, st);
    // 护目镜（带青蓝反光镜片）
    c.fillStyle = st.tint('#42364e');
    c.fillRect(-7.5, -38.8, 17.5, 2.8);
    for (const dx of [-0.6, 5.2]) {
      c.fillStyle = st.tint('#b8893c');
      c.beginPath();
      c.arc(1 + dx, -37.2, 3.4, 0, TAU);
      c.fill();
      c.lineWidth = 1.1;
      c.strokeStyle = OUT;
      c.stroke();
      c.fillStyle = rad(c, 1 + dx, -37.2, 0, 2.6, [[0, '#e8fcff'], [0.6, '#64d2e8'], [1, '#226c88']], 1 + dx + 0.8, -38);
      c.beginPath();
      c.arc(1 + dx, -37.2, 2.4, 0, TAU);
      c.fill();
    }
    // 工程帽 + 头灯
    armorPlate(c, () => {
      c.beginPath();
      c.moveTo(-9, -38.8);
      c.quadraticCurveTo(-9.5, -48.5, 1, -48.5);
      c.quadraticCurveTo(10.5, -48.5, 11, -38.8);
      c.closePath();
    }, '#f5bc28', -9, -49, 11, -38, st, 0.42);
    shape(c, [[-2, -40], [12.5, -39.5], [12.2, -37.2], [-2, -37.6]], '#d99918', -40, -37, 1.1, st);
    // 头灯与微光
    orbGlow(c, 9.2, -43.5, 6.5, '#fff0b2', 0.45 + 0.2 * Math.sin(t * 4));
    c.fillStyle = '#fff8d4';
    c.beginPath();
    c.arc(9.2, -43.5, 2.1, 0, TAU);
    c.fill();
    c.strokeStyle = OUT;
    c.lineWidth = 1;
    c.stroke();

    // 持重型钢扳手的手臂
    c.save();
    c.translate(5.5, -23);
    const ang = placing > 0 ? 0.55 + placing * 0.25 : st.state === 'attack' ? -2.0 + ease(swing * 1.35) * 2.8 : -0.88 + Math.sin(t * 3) * 0.06;
    c.rotate(ang);
    taperLimb(c, 0, 0, 8.5, 0, 4.4, 3.5, '#e67d26', st);
    gauntlet(c, 9, 0, 2.7, '#64422a', st);
    taperLimb(c, 9, 0, 22, 0, 3.4, 3.0, '#adb8c9', st);
    // 开口 C 形扳手钳头
    armorPlate(c, () => {
      c.beginPath();
      c.arc(24.5, 0, 5.2, 0.55, TAU - 0.55);
      c.lineTo(25.2, -2);
      c.lineTo(23.5, 0);
      c.lineTo(25.2, 2);
      c.closePath();
    }, '#c4cfdf', 19, -5, 30, 5, st, 0.48);
    c.restore();
    c.restore();

    if (ta < 0.7) {
      const k = clamp(ta / 0.45, 0, 1);
      c.save();
      c.globalAlpha *= 1 - clamp((ta - 0.5) / 0.2, 0, 1);
      M.drawTrap(c, 24, -2, ease(k), 1, st.tint);
      c.restore();
    }
  }

  // 地面上的机械尖刺陷阱（兵身前放置与战场上共用）
  M.drawTrap = function (c, x, y, k, pulse, tint) {
    tint = tint || ((h) => h);
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.beginPath();
    c.ellipse(0, 1, 12.5, 4.6, 0, 0, TAU);
    c.fill();
    // 铸铁底盘与铆钉
    c.beginPath();
    c.ellipse(0, -1, 11, 4.2, 0, 0, TAU);
    c.fillStyle = lin(c, 0, -5, 0, 3, [[0, tint('#8f99aa')], [1, tint('#3e4654')]]);
    c.fill();
    c.lineWidth = 1.4;
    c.strokeStyle = OUT;
    c.stroke();
    c.beginPath();
    c.ellipse(0, -2, 7.6, 2.7, 0, 0, TAU);
    c.fillStyle = tint('#5a6374');
    c.fill();
    const n = 5;
    for (let i = 0; i < n; i++) {
      const fx = (i - (n - 1) / 2) * 3.8;
      const h = (6.5 + (i % 2) * 3.2) * k;
      c.beginPath();
      c.moveTo(fx - 1.8, -2);
      c.lineTo(fx, -2 - h);
      c.lineTo(fx + 1.8, -2);
      c.closePath();
      c.fillStyle = lin(c, fx - 2, 0, fx + 2, 0, [[0, tint('#ffffff')], [0.55, tint('#b8c3d4')], [1, tint('#6c7688')]]);
      c.fill();
      c.lineWidth = 1;
      c.strokeStyle = OUT;
      c.stroke();
    }
    c.fillStyle = pulse > 0.5 ? '#ff5a4a' : '#8a2d2d';
    c.beginPath();
    c.ellipse(0, -2.2, 1.9, 1.2, 0, 0, TAU);
    c.fill();
    c.restore();
  };

  const DRAW = { swordsman, guard, archer, mage, cleric, knight, engineer };
  M.has = (type) => !!DRAW[type];
  M.scale = { swordsman: 1.16, guard: 1.22, archer: 1.16, mage: 1.16, cleric: 1.16, knight: 1.14, engineer: 1.16 };

  // 画一个兵。x, y = 脚底位置；face = 1 朝右，-1 朝左
  M.draw = function (ctx, type, x, y, st, face) {
    const fn = DRAW[type];
    if (!fn) return false;
    const s = M.scale[type] || 1;
    st.tint = (hex) => (st.flash ? S.lighten(hex, 0.78) : hex);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale((face < 0 ? -1 : 1) * s, s);
    if (st.dead) {
      ctx.rotate(-st.dead * 1.25);
      ctx.translate(-st.dead * 8, st.dead * 4);
      ctx.globalAlpha *= Math.max(0, 1 - st.dead);
    }
    fn(ctx, st);
    ctx.restore();
    return true;
  };
})((globalThis.TD = globalThis.TD || {}));
