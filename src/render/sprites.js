// Q 版角色与怪物的程序化绘制（原型阶段的占位美术，设计书 10 章、17.2）
(function (TD) {
  'use strict';

  const S = (TD.sprites = {});

  // 检测 canvas 滤镜支持（Safari 不支持）
  S.filterSupported = (function () {
    try {
      if (typeof document === 'undefined') return false;
      const c = document.createElement('canvas').getContext('2d');
      c.filter = 'brightness(2)';
      return c.filter === 'brightness(2)';
    } catch (e) {
      return false;
    }
  })();

  // 体积渐变（设计书 55.3）：纯色填充的圆形部件自动变成"右上受光、左下背光"的径向渐变
  S.volume = true;
  const volCache = {};
  function volStops(hex) {
    let v = volCache[hex];
    if (!v) {
      if (hex.length === 4) hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
      v = volCache[hex] = [lighten(hex, 0.45), hex, darken(hex, 0.35)];
    }
    return v;
  }
  function ellipse(ctx, x, y, rx, ry, fill, stroke, lw) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
    if (fill) {
      const r = Math.max(rx, ry);
      if (S.volume && r >= 4 && fill[0] === '#' && fill !== '#000' && fill !== '#000000') {
        const st = volStops(fill);
        const g = ctx.createRadialGradient(x + rx * 0.35, y - ry * 0.45, r * 0.08, x, y, r * 1.08);
        g.addColorStop(0, st[0]);
        g.addColorStop(0.5, st[1]);
        g.addColorStop(1, st[2]);
        ctx.fillStyle = g;
      } else ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.lineWidth = lw || 2;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }
  S.ellipse = ellipse;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  S.roundRect = roundRect;

  // 描边：半透明的深蓝紫，比纯深棕更柔和，和光影场景的冷色阴影融在一起（设计书 54.5）
  const OUTLINE = 'rgba(26,22,52,0.62)';

  // 圆眼睛（看向左边，也就是城墙方向）
  function eyes(ctx, x, y, gap, r, look) {
    look = look === undefined ? -1 : look;
    for (const dx of [-gap / 2, gap / 2]) {
      ellipse(ctx, x + dx, y, r, r * 1.15, '#fff', OUTLINE, 1.5);
      ellipse(ctx, x + dx + look * r * 0.35, y + r * 0.1, r * 0.55, r * 0.65, '#2a1d14');
      ellipse(ctx, x + dx + look * r * 0.35 - r * 0.2, y - r * 0.25, r * 0.2, r * 0.2, '#fff');
    }
  }

  function squintEyes(ctx, x, y, gap, r) {
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (const [dx, dir] of [
      [-gap / 2, 1],
      [gap / 2, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x + dx - r * dir, y - r * 0.7);
      ctx.lineTo(x + dx + r * 0.3 * dir, y);
      ctx.lineTo(x + dx - r * dir, y + r * 0.7);
      ctx.stroke();
    }
  }

  function blush(ctx, x, y, gap, r) {
    ctx.globalAlpha *= 0.45;
    ellipse(ctx, x - gap / 2, y, r, r * 0.6, '#ff7b9c');
    ellipse(ctx, x + gap / 2, y, r, r * 0.6, '#ff7b9c');
    ctx.globalAlpha /= 0.45;
  }

  function shadow(ctx, x, y, w) {
    ctx.save();
    ctx.globalAlpha = 0.18;
    ellipse(ctx, x, y, w, w * 0.28, '#000');
    ctx.restore();
  }
  S.shadow = shadow;

  function lighten(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255;
    let g = (n >> 8) & 255;
    let b = n & 255;
    r = Math.round(r + (255 - r) * amt);
    g = Math.round(g + (255 - g) * amt);
    b = Math.round(b + (255 - b) * amt);
    return `rgb(${r},${g},${b})`;
  }
  function darken(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.round(((n >> 16) & 255) * (1 - amt));
    const g = Math.round(((n >> 8) & 255) * (1 - amt));
    const b = Math.round((n & 255) * (1 - amt));
    return `rgb(${r},${g},${b})`;
  }
  S.lighten = lighten;
  S.darken = darken;

  // ---------- 怪物 ----------
  // m: 怪物实体或 { def, ... }；t：时间；opts.flash：受击闪白；opts.attack：攻城中
  S.monster = function (ctx, type, x, y, size, t, opts) {
    opts = opts || {};
    // 光影生灵（设计书 56）：已经重画的怪物用新画法
    // 妖塔版 Boss 等用别的怪物的画法（def.art）
    const mdef = TD.data && TD.data.monsters[type];
    const own = type; // 原始的怪物 id：借别的怪画法的变体，在上面再画一层自己的标志性部件（设计书 228）
    if (mdef && mdef.art) type = mdef.art;
    let fn = (TD.creatures && TD.creatures.drawers[type]) || S.drawers[type] || S.drawers.slime;
    // 混沌回声（设计书 75）：同样的画法染一层颜色（保留明暗，只换色相）
    if (mdef && mdef.tint) fn = tinted(fn, mdef.tint, size);
    ctx.save();
    ctx.translate(x, y);
    if (opts.scale) ctx.scale(opts.scale, opts.scale);
    const drawOpts = own === 'goblinArcher' ? Object.assign({}, opts, { noWeapon: true }) : opts;
    fn(ctx, size, t, drawOpts);
    const ov = own !== type && S.overlays[own];
    if (ov) {
      ctx.save();
      ov(ctx, size, t, opts);
      ctx.restore();
    }
    // 受击闪白：用"叠加"混合再画一遍，只提亮怪物本身（不用 canvas 滤镜，滤镜在没有显卡加速时非常慢）
    if (opts.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, opts.flash * 7) * 0.55;
      fn(ctx, size, t, opts);
    }
    ctx.restore();
  };

  // ---------- 变体怪物的标志性部件（设计书 228） ----------
  // 第 8、9 章有不少怪借用前面章节的画法再染色（骷髅卫兵 = 染紫的哥布林、冰法师 = 染蓝的雪人……），
  // 名字说的东西身上却没有。这里给它们各画一样"一眼认得出"的东西，用真实颜色画在染色之后。
  // 坐标和对应的基础画法一致（原点在脚底，s = 怪物尺寸）
  S.overlays = {};
  const OV = S.overlays;
  const snowSway = (ctx, s, t, o) => ctx.rotate(Math.sin(t * 6 + (o.seed || 0)) * 0.06); // 雪人整体轻轻摇（ch4 的 snowman）
  // 冰法师：深蓝色尖顶巫师帽（帽尖往后耷拉，缀着冰晶星星）+ 身边一颗转着的冰晶
  OV.iceMage = function (ctx, s, t, o) {
    snowSway(ctx, s, t, o);
    const hx = -s * 0.05;
    const top = -s * 1.8;
    const flop = Math.sin(t * 3 + (o.seed || 0)) * s * 0.04;
    const hat = ctx.createLinearGradient(hx + s * 0.3, top - s * 0.8, hx - s * 0.3, top);
    hat.addColorStop(0, '#3e64c8');
    hat.addColorStop(1, '#16245a');
    ctx.fillStyle = hat;
    ctx.beginPath();
    ctx.moveTo(hx - s * 0.36, top + s * 0.02);
    ctx.quadraticCurveTo(hx - s * 0.12, top - s * 0.45, hx + s * 0.22 + flop, top - s * 0.82);
    ctx.quadraticCurveTo(hx + s * 0.12, top - s * 0.4, hx + s * 0.34, top + s * 0.02);
    ctx.closePath();
    ctx.fill();
    // 帽檐
    ctx.fillStyle = '#1c2c6a';
    ctx.beginPath();
    ctx.ellipse(hx, top + s * 0.02, s * 0.52, s * 0.1, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,220,255,0.55)';
    ctx.lineWidth = Math.max(0.8, s * 0.03);
    ctx.beginPath();
    ctx.ellipse(hx, top + s * 0.0, s * 0.5, s * 0.08, -0.05, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    // 帽子上的冰晶星
    for (const [sx, sy, r] of [[-0.05, -0.32, 0.06], [0.1, -0.55, 0.045]]) {
      ellipse(ctx, hx + s * sx, top + s * sy, s * r, s * r, '#bff0ff');
    }
    // 绕着身体转的冰晶
    const a = t * 2.2 + (o.seed || 0);
    const cx = -s * 0.75 + Math.cos(a) * s * 0.12;
    const cy = -s * 1.05 + Math.sin(a) * s * 0.18;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ellipse(ctx, cx, cy, s * 0.22, s * 0.22, 'rgba(120,210,255,0.25)');
    ctx.restore();
    ctx.fillStyle = '#dff6ff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 0.16);
    ctx.lineTo(cx + s * 0.08, cy);
    ctx.lineTo(cx, cy + s * 0.16);
    ctx.lineTo(cx - s * 0.08, cy);
    ctx.closePath();
    ctx.fill();
  };
  // 铁雪人：头顶扣一只带铆钉的铁桶当头盔
  OV.ironSnowman = function (ctx, s, t, o) {
    snowSway(ctx, s, t, o);
    const hx = -s * 0.05;
    const y0 = -s * 1.72;
    const y1 = -s * 2.12;
    const g = ctx.createLinearGradient(hx + s * 0.35, 0, hx - s * 0.35, 0);
    g.addColorStop(0, '#c9ced6');
    g.addColorStop(0.45, '#7b828c');
    g.addColorStop(1, '#3a3f47');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(hx - s * 0.38, y0);
    ctx.lineTo(hx - s * 0.3, y1);
    ctx.lineTo(hx + s * 0.3, y1);
    ctx.lineTo(hx + s * 0.38, y0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,22,28,0.8)';
    ctx.lineWidth = Math.max(0.8, s * 0.03);
    ctx.stroke();
    // 两道箍
    ctx.strokeStyle = '#2a2e35';
    ctx.lineWidth = Math.max(0.8, s * 0.035);
    for (const k of [0.25, 0.7]) {
      const yy = y0 + (y1 - y0) * k;
      const half = s * (0.38 - 0.08 * k);
      ctx.beginPath();
      ctx.moveTo(hx - half, yy);
      ctx.lineTo(hx + half, yy);
      ctx.stroke();
    }
    // 铆钉
    for (const k of [-0.22, 0, 0.22]) ellipse(ctx, hx + s * k, y0 + (y1 - y0) * 0.25, s * 0.03, s * 0.03, '#e8ecf2');
    // 桶口的炉火红光（第九章锻炉）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ellipse(ctx, hx, y1, s * 0.3, s * 0.06, 'rgba(255,120,60,0.45)');
    ctx.restore();
  };
  // 骷髅卫兵：亡灵铁盔 + 棱角骷髅面具 + 胸骨护甲
  OV.skelGuard = function (ctx, s, t, o) {
    // 胸口骸骨肋骨条纹
    ctx.strokeStyle = '#d8d0bc';
    ctx.lineWidth = Math.max(0.8, s * 0.045);
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const ry = -s * (1.36 - i * 0.14);
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, ry);
      ctx.quadraticCurveTo(-s * 0.02, ry + s * 0.05, s * 0.14, ry - s * 0.02);
      ctx.stroke();
    }
    const hx = -s * 0.32;
    const hy = -s * 1.8;
    const g = ctx.createRadialGradient(hx + s * 0.08, hy - s * 0.1, s * 0.02, hx, hy, s * 0.32);
    g.addColorStop(0, '#fbf6ea');
    g.addColorStop(0.7, '#d9d0bd');
    g.addColorStop(1, '#9d927c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(hx, hy - s * 0.03, s * 0.27, s * 0.24, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(hx - s * 0.04, hy + s * 0.19, s * 0.16, s * 0.085, -0.1, 0, Math.PI * 2);
    ctx.fill();
    // 锈铁残破战盔（盖住骷髅额顶，与身体融为一体）
    const hg = ctx.createLinearGradient(hx + s * 0.3, hy - s * 0.32, hx - s * 0.3, hy - s * 0.05);
    hg.addColorStop(0, '#96a2b8');
    hg.addColorStop(0.55, '#4b5266');
    hg.addColorStop(1, '#222634');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(hx + s * 0.02, hy - s * 0.06, s * 0.29, Math.PI * 1.05, Math.PI * 2.02);
    ctx.lineTo(hx + s * 0.26, hy - s * 0.08);
    ctx.quadraticCurveTo(hx, hy - s * 0.16, hx - s * 0.28, hy - s * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(18,16,28,0.8)';
    ctx.lineWidth = Math.max(0.7, s * 0.025);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,50,40,0.6)';
    ctx.lineWidth = Math.max(0.6, s * 0.02);
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) {
      ctx.moveTo(hx - s * 0.04 + i * s * 0.052, hy + s * 0.14);
      ctx.lineTo(hx - s * 0.04 + i * s * 0.052, hy + s * 0.25);
    }
    ctx.stroke();
    for (const dx of [-0.13, 0.06]) {
      ellipse(ctx, hx + s * dx, hy - s * 0.02, s * 0.075, s * 0.08, '#1a1226');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ellipse(ctx, hx + s * dx, hy - s * 0.02, s * 0.048, s * 0.048, 'rgba(190,140,255,0.9)');
      ctx.restore();
    }
    ctx.fillStyle = '#2a2034';
    ctx.beginPath();
    ctx.moveTo(hx - s * 0.03, hy + s * 0.04);
    ctx.lineTo(hx - s * 0.06, hy + s * 0.1);
    ctx.lineTo(hx, hy + s * 0.1);
    ctx.closePath();
    ctx.fill();
  };
  // 哥布林弓手：背后箭袋 + 帽羽 + 手持反曲木弓与搭弦利箭
  OV.goblinArcher = function (ctx, s, t, o) {
    const qx = s * 0.14;
    const qy = -s * 1.3;
    ctx.save();
    ctx.translate(qx, qy);
    ctx.rotate(0.35);
    const g = ctx.createLinearGradient(-s * 0.1, 0, s * 0.1, 0);
    g.addColorStop(0, '#5a3418');
    g.addColorStop(1, '#a8642c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 0.3);
    ctx.lineTo(s * 0.1, -s * 0.3);
    ctx.lineTo(s * 0.08, s * 0.32);
    ctx.lineTo(-s * 0.08, s * 0.32);
    ctx.closePath();
    ctx.fill();
    for (const [dx, c] of [[-0.05, '#f2efe6'], [0.03, '#e05a4a'], [0.09, '#f2efe6']]) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(s * dx, -s * 0.3);
      ctx.lineTo(s * (dx - 0.04), -s * 0.48);
      ctx.lineTo(s * (dx + 0.04), -s * 0.48);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // 身前手持反曲长弓与搭弦羽箭
    ctx.save();
    ctx.translate(-s * 0.72, -s * 1.08);
    ctx.strokeStyle = '#e8dfc8';
    ctx.lineWidth = Math.max(0.7, s * 0.02);
    ctx.beginPath();
    ctx.moveTo(s * 0.1, -s * 0.56);
    ctx.lineTo(s * 0.24, 0);
    ctx.lineTo(s * 0.1, s * 0.56);
    ctx.stroke();
    ctx.strokeStyle = '#7c4a20';
    ctx.lineWidth = Math.max(1.5, s * 0.075);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s * 0.1, -s * 0.56);
    ctx.quadraticCurveTo(-s * 0.24, -s * 0.28, -s * 0.18, 0);
    ctx.quadraticCurveTo(-s * 0.24, s * 0.28, s * 0.1, s * 0.56);
    ctx.stroke();
    ctx.strokeStyle = '#d49a5a';
    ctx.lineWidth = Math.max(0.7, s * 0.025);
    ctx.beginPath();
    ctx.moveTo(s * 0.06, -s * 0.48);
    ctx.quadraticCurveTo(-s * 0.19, 0, s * 0.06, s * 0.48);
    ctx.stroke();
    // 搭在弓弦上的箭矢
    ctx.strokeStyle = '#d4c094';
    ctx.lineWidth = Math.max(1, s * 0.036);
    ctx.beginPath();
    ctx.moveTo(s * 0.22, 0);
    ctx.lineTo(-s * 0.42, 0);
    ctx.stroke();
    ctx.fillStyle = '#e6eef8';
    ctx.beginPath();
    ctx.moveTo(-s * 0.52, 0);
    ctx.lineTo(-s * 0.36, -s * 0.07);
    ctx.lineTo(-s * 0.36, s * 0.07);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 帽羽
    const hx = -s * 0.3;
    const hy = -s * 1.98;
    const sw = Math.sin(t * 5 + (o.seed || 0)) * 0.12;
    ctx.save();
    ctx.translate(hx + s * 0.05, hy);
    ctx.rotate(-0.9 + sw);
    ctx.fillStyle = '#e8463a';
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.22, s * 0.06, s * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,200,0.7)';
    ctx.lineWidth = Math.max(0.6, s * 0.015);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -s * 0.44);
    ctx.stroke();
    ctx.restore();
  };
  // 炸弹南瓜：蒂上接一根点着的引信，肚子上捆一圈带炸药的皮带
  OV.bomber = function (ctx, s, t, o) {
    const hop = Math.abs(Math.sin(t * 8 + (o.seed || 0))) * s * 0.15; // 和 ch3 pumpkinBody 一样的跳
    ctx.translate(0, -hop);
    const cy = -s * 1.05;
    // 皮带
    ctx.strokeStyle = '#3a2614';
    ctx.lineWidth = s * 0.1;
    ctx.beginPath();
    ctx.ellipse(0, cy + s * 0.25, s * 0.86, s * 0.2, 0, 0.15, Math.PI - 0.15);
    ctx.stroke();
    // 两管炸药
    for (const dx of [-0.4, 0.3]) {
      const x = s * dx;
      const y = cy + s * 0.38 - Math.abs(dx) * s * 0.12;
      ctx.fillStyle = '#c8322a';
      ctx.fillRect(x - s * 0.07, y - s * 0.16, s * 0.14, s * 0.3);
      ctx.fillStyle = '#f0d8a0';
      ctx.fillRect(x - s * 0.07, y - s * 0.02, s * 0.14, s * 0.05);
    }
    // 引信：从蒂尖弯出来，尖上一团跳动的火花
    const tipx = s * 0.25;
    const tipy = cy - s * 0.9;
    ctx.strokeStyle = '#4a3a28';
    ctx.lineWidth = Math.max(0.8, s * 0.035);
    ctx.beginPath();
    ctx.moveTo(tipx, tipy);
    ctx.quadraticCurveTo(tipx + s * 0.2, tipy - s * 0.1, tipx + s * 0.18, tipy - s * 0.3);
    ctx.stroke();
    const fx = tipx + s * 0.18;
    const fy = tipy - s * 0.3;
    const fl = 0.75 + Math.sin(t * 40 + (o.seed || 0)) * 0.25;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ellipse(ctx, fx, fy, s * 0.2 * fl, s * 0.2 * fl, 'rgba(255,150,60,0.35)');
    ellipse(ctx, fx, fy, s * 0.07 * fl, s * 0.07 * fl, '#fff2a0');
    ctx.restore();
  };

  const priestSway = (ctx, s, t, o) => ctx.rotate(Math.sin(t * 3 + (o.seed || 0)) * 0.05); // ch2 的 priest 整体摇
  // 灯笼幽灵：权杖顶上挂一盏摇晃的灯笼，灯火是幽幽的绿光
  OV.lanternGhost = function (ctx, s, t, o) {
    priestSway(ctx, s, t, o);
    const px = -s * 0.7;
    const py = -s * 2.0;
    const swing = Math.sin(t * 2.6 + (o.seed || 0)) * 0.35;
    ctx.translate(px, py);
    ctx.rotate(swing);
    ctx.strokeStyle = '#2a2230';
    ctx.lineWidth = Math.max(0.8, s * 0.03);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, s * 0.22);
    ctx.stroke();
    const ly = s * 0.4;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createRadialGradient(0, ly, 0, 0, ly, s * 0.5);
    lg.addColorStop(0, 'rgba(140,255,180,0.45)');
    lg.addColorStop(1, 'rgba(140,255,180,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(-s * 0.5, ly - s * 0.5, s, s);
    ctx.restore();
    // 灯身：铁框 + 发光的玻璃
    ctx.fillStyle = 'rgba(170,255,200,0.85)';
    roundRect(ctx, -s * 0.1, ly - s * 0.16, s * 0.2, s * 0.3, s * 0.05);
    ctx.fill();
    ctx.strokeStyle = '#22202a';
    ctx.lineWidth = Math.max(0.8, s * 0.035);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.13, ly - s * 0.18);
    ctx.lineTo(s * 0.13, ly - s * 0.18);
    ctx.moveTo(-s * 0.12, ly + s * 0.16);
    ctx.lineTo(s * 0.12, ly + s * 0.16);
    ctx.stroke();
    ellipse(ctx, 0, ly, s * 0.04, s * 0.08, '#f4fff0');
  };
  // 风暴法师：头顶一小团翻滚的雷云，不时劈下一道细闪电
  OV.stormCaster = function (ctx, s, t, o) {
    priestSway(ctx, s, t, o);
    const cx = 0;
    const cy = -s * 2.35 + Math.sin(t * 2 + (o.seed || 0)) * s * 0.04;
    // 深蓝灰的雷云（场景的暖色受光会往上加一层，所以底色要压得够深）
    const vol = S.volume;
    S.volume = false;
    for (const [dx, dy, r, c] of [[-0.22, 0.04, 0.2, '#262c44'], [0.2, 0.05, 0.18, '#262c44'], [0, -0.06, 0.24, '#323a5a'], [-0.08, 0.08, 0.17, '#1c2134'], [0.12, 0.09, 0.15, '#1c2134']]) {
      ellipse(ctx, cx + s * dx, cy + s * dy, s * r, s * r * 0.8, c);
    }
    S.volume = vol;
    ctx.strokeStyle = 'rgba(150,170,255,0.35)';
    ctx.lineWidth = Math.max(0.6, s * 0.02);
    ctx.beginPath();
    ctx.ellipse(cx, cy - s * 0.02, s * 0.36, s * 0.2, 0, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    const flash = Math.sin(t * 7 + (o.seed || 0) * 3) > 0.86;
    if (flash) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#e8f0ff';
      ctx.lineWidth = Math.max(0.8, s * 0.04);
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.02, cy + s * 0.15);
      ctx.lineTo(cx - s * 0.06, cy + s * 0.32);
      ctx.lineTo(cx + s * 0.04, cy + s * 0.38);
      ctx.lineTo(cx - s * 0.04, cy + s * 0.56);
      ctx.stroke();
      ellipse(ctx, cx, cy, s * 0.4, s * 0.3, 'rgba(180,200,255,0.25)');
      ctx.restore();
    }
  };

  // 石块的小工具：带明暗的不规则石头
  function stone(ctx, x, y, r, seed, light, dark) {
    const n = 7;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (0.82 + ((Math.sin(seed * 12.9 + i * 78.2) * 43758.5) % 1 + 1) % 1 * 0.3);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr * 0.85;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(x + r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.1);
    g.addColorStop(0, light);
    g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.fill();
  }
  // 石像鬼：秃鹫的头上长出一对弯弯的石角，眼睛是紫色的光
  OV.gargoyle = function (ctx, s, t, o) {
    const flap = Math.sin(t * 5 + (o.seed || 0));
    ctx.translate(0, -s * 0.5 + flap * 2); // 和 ch2 的 vulture 一样
    const hx = -s * 0.66;
    const hy = -s * 0.22;
    for (const [dx, dir] of [[0.05, 1], [-0.06, -1]]) {
      ctx.fillStyle = dir > 0 ? '#8d8a96' : '#6a6774';
      ctx.beginPath();
      ctx.moveTo(hx + s * dx - s * 0.04, hy - s * 0.08);
      ctx.quadraticCurveTo(hx + s * (dx + 0.12 * dir), hy - s * 0.32, hx + s * (dx + 0.22 * dir), hy - s * 0.3);
      ctx.quadraticCurveTo(hx + s * (dx + 0.08 * dir), hy - s * 0.2, hx + s * dx + s * 0.05, hy - s * 0.07);
      ctx.closePath();
      ctx.fill();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ellipse(ctx, hx - s * 0.06, hy - s * 0.02, s * 0.05, s * 0.035, 'rgba(200,150,255,0.95)');
    ctx.restore();
  };
  // 投石树桩：头顶托着一块大石头，随步子晃
  OV.rockThrower = function (ctx, s, t, o) {
    const step = Math.sin(t * 5 + (o.seed || 0));
    const r = s * 0.34;
    const x = step * s * 0.03;
    const y = -s * 1.45 - r * 0.85;
    ctx.save();
    ctx.globalAlpha *= 0.35;
    ellipse(ctx, x, -s * 1.45, r * 0.9, r * 0.22, '#1a1410');
    ctx.restore();
    stone(ctx, x, y, r, 3, '#b8b0a4', '#4e4840');
    ctx.strokeStyle = 'rgba(40,34,28,0.55)';
    ctx.lineWidth = Math.max(0.6, s * 0.02);
    ctx.beginPath();
    ctx.moveTo(x - r * 0.3, y - r * 0.3);
    ctx.lineTo(x - r * 0.05, y + r * 0.05);
    ctx.lineTo(x + r * 0.25, y - r * 0.1);
    ctx.stroke();
    ellipse(ctx, x + r * 0.35, y - r * 0.15, r * 0.14, r * 0.1, '#7a9a5a'); // 一点青苔
  };
  // 锻炉小鬼：手里拎一把烧红的小铁锤（火球换成了锤子）
  OV.forgeImp = function (ctx, s, t, o) {
    const fl = Math.sin(t * 5 + (o.seed || 0)) * s * 0.1;
    ctx.translate(0, -s * 1.0 + fl); // 和 ch5 的 imp 一样
    const swing = Math.sin(t * 9 + (o.seed || 0)) * 0.4;
    ctx.translate(-s * 0.4, s * 0.05);
    ctx.rotate(-0.6 + swing);
    ctx.strokeStyle = '#5a3a22';
    ctx.lineWidth = Math.max(1, s * 0.07);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -s * 0.5);
    ctx.stroke();
    const hg = ctx.createLinearGradient(-s * 0.18, 0, s * 0.18, 0);
    hg.addColorStop(0, '#3a3c42');
    hg.addColorStop(1, '#9aa0aa');
    ctx.fillStyle = hg;
    roundRect(ctx, -s * 0.18, -s * 0.62, s * 0.36, s * 0.18, s * 0.04);
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,120,40,0.75)';
    ctx.fillRect(-s * 0.18, -s * 0.47, s * 0.36, s * 0.035);
    ctx.restore();
  };
  // 怨灵：身下拖着一截断掉的铁链和镣铐，跟着飘
  OV.wraith = function (ctx, s, t, o) {
    const ph = t * 3 + (o.seed || 0);
    const fl = Math.sin(ph) * s * 0.12;
    ctx.translate(0, -s * 1.0 + fl); // 和 ch3 的 ghost 一样
    const sw = Math.sin(ph * 1.3) * s * 0.06;
    ctx.strokeStyle = '#6a6e7a';
    ctx.lineWidth = Math.max(0.8, s * 0.045);
    for (let i = 0; i < 5; i++) {
      const cx = -s * 0.15 + sw * (i / 5);
      const cy = s * 0.35 + i * s * 0.13;
      ctx.beginPath();
      if (i % 2) ctx.ellipse(cx, cy, s * 0.03, s * 0.07, 0, 0, Math.PI * 2);
      else ctx.ellipse(cx, cy, s * 0.06, s * 0.035, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 镣铐
    ctx.strokeStyle = '#8a8e9a';
    ctx.lineWidth = Math.max(1, s * 0.06);
    ctx.beginPath();
    ctx.arc(-s * 0.15 + sw, s * 1.08, s * 0.1, 0.2, Math.PI * 2 - 0.2);
    ctx.stroke();
  };

  // 发光的弯月（月夜章的标志）
  function crescent(ctx, x, y, r, a) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
    g.addColorStop(0, 'rgba(200,210,255,' + 0.5 * a + ')');
    g.addColorStop(1, 'rgba(200,210,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 2.4, y - r * 2.4, r * 4.8, r * 4.8);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.fillStyle = '#f4f2ff';
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI * 0.35, Math.PI * 1.65);
    ctx.arc(x + r * 0.45, y - r * 0.05, r * 0.82, Math.PI * 1.55, Math.PI * 0.45, true);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // 月光史莱姆：头顶浮着一弯小月亮（代替草原史莱姆的嫩芽），微微上下飘
  OV.moonSlime = function (ctx, s, t, o) {
    const fl = Math.sin(t * 2 + (o.seed || 0)) * s * 0.05;
    crescent(ctx, -s * 0.05, -s * 1.38 + fl, s * 0.16, 0.95);
  };
  // 月兔：跳起来时头顶的小月亮跟着跳
  OV.moonBunny = function (ctx, s, t, o) {
    const run = o.attack ? 0.4 : 1.4;
    const ph = t * 12 * run + (o.seed || 0);
    const leap = Math.max(0, Math.sin(ph)) * s * (o.attack ? 0.1 : 0.45); // 和 ch1 的 bunny 一样
    crescent(ctx, s * 0.2, -s * 0.95 - leap, s * 0.13, 0.95); // 背上的月牙印记
  };
  // 铁狼：脖子上一圈带铆钉的铁项圈，鼻梁上扣一块铁面甲
  OV.ironWolf = function (ctx, s, t, o) {
    const by = -s * 0.62; // ch4 wolf 用的 quadruped：身体中线约在腿长的高度
    ctx.save();
    ctx.translate(-s * 0.78, by - s * 0.22);
    ctx.rotate(0.5);
    const cg = ctx.createLinearGradient(-s * 0.1, 0, s * 0.1, 0);
    cg.addColorStop(0, '#3a3e46');
    cg.addColorStop(0.5, '#a8aeb8');
    cg.addColorStop(1, '#4a4e56');
    ctx.fillStyle = cg;
    ctx.fillRect(-s * 0.07, -s * 0.24, s * 0.14, s * 0.48);
    for (const k of [-0.15, 0, 0.15]) ellipse(ctx, 0, s * k, s * 0.03, s * 0.03, '#e8ecf2');
    ctx.restore();
    // 面甲
    const mg = ctx.createLinearGradient(-s * 1.5, by - s * 0.55, -s * 1.15, by - s * 0.3);
    mg.addColorStop(0, '#c8ced8');
    mg.addColorStop(1, '#4a4f58');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.moveTo(-s * 1.12, by - s * 0.6);
    ctx.lineTo(-s * 1.48, by - s * 0.44);
    ctx.lineTo(-s * 1.44, by - s * 0.36);
    ctx.lineTo(-s * 1.1, by - s * 0.46);
    ctx.closePath();
    ctx.fill();
  };
  // 钢铁雪怪：额头扣一块带铆钉的钢盔板，肩上一块护肩
  OV.steelYeti = function (ctx, s, t, o) {
    const hx = -s * 0.68;
    const hy = -s * 1.88;
    const g = ctx.createLinearGradient(hx + s * 0.3, hy - s * 0.35, hx - s * 0.3, hy);
    g.addColorStop(0, '#dfe4ec');
    g.addColorStop(0.5, '#8a919c');
    g.addColorStop(1, '#3c414a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(hx, hy - s * 0.06, s * 0.38, s * 0.3, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,32,38,0.8)';
    ctx.lineWidth = Math.max(0.8, s * 0.03);
    ctx.stroke();
    for (const k of [-0.22, 0, 0.22]) ellipse(ctx, hx + s * k, hy - s * 0.12 - (k === 0 ? s * 0.06 : 0), s * 0.035, s * 0.035, '#f0f3f8');
    // 护肩
    const pg = ctx.createRadialGradient(-s * 0.1, -s * 1.75, s * 0.05, -s * 0.15, -s * 1.6, s * 0.45);
    pg.addColorStop(0, '#d8dde6');
    pg.addColorStop(1, '#454a54');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(-s * 0.15, -s * 1.55, s * 0.38, s * 0.24, -0.3, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,120,60,0.55)';
    ctx.lineWidth = Math.max(0.8, s * 0.025);
    ctx.beginPath();
    ctx.ellipse(-s * 0.15, -s * 1.55, s * 0.34, s * 0.2, -0.3, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.restore();
  };
  // 血蝙蝠：一对尖尖的白獠牙 + 血红的眼光
  OV.bloodBat = function (ctx, s, t, o) {
    ctx.translate(0, -s * 0.6); // 和 ch3 的 bat 一样
    ctx.scale(1.35, 1.35); // 身体、耳朵和脸的放大
    for (const fx of [-0.15, -0.04]) {
      ctx.fillStyle = '#fffaf2';
      ctx.beginPath();
      ctx.moveTo(s * fx - s * 0.025, s * 0.05);
      ctx.lineTo(s * fx + s * 0.025, s * 0.05);
      ctx.lineTo(s * fx, s * 0.15);
      ctx.closePath();
      ctx.fill();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const ex of [-0.16, 0]) ellipse(ctx, s * ex, -s * 0.08, s * 0.07, s * 0.05, 'rgba(255,40,40,0.9)');
    ctx.restore();
  };

  // 掘墓蝎（设计书 251）：背甲上压着一排肋骨一样的骨片（ch2 scorpionBody 的四块背甲：x = −0.35s + i·0.28s，y = −0.37s）
  OV.digger = function (ctx, s, t, o) {
    const by = -s * 0.32;
    for (let i = 0; i < 4; i++) {
      const px = -s * 0.35 + i * s * 0.28;
      const py = by - s * 0.05;
      const rx = s * 0.26 - i * s * 0.02;
      const ry = s * 0.2;
      const g = ctx.createLinearGradient(px, py - ry, px, py + ry * 0.4);
      g.addColorStop(0, '#f4ecd8');
      g.addColorStop(1, '#a89c84');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py - ry * 0.25, rx * 0.82, ry * 0.62, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.closePath();
      ctx.fill();
      // 一道骨缝
      ctx.strokeStyle = 'rgba(70,58,44,0.6)';
      ctx.lineWidth = Math.max(0.6, s * 0.02);
      ctx.beginPath();
      ctx.moveTo(px, py - ry * 0.86);
      ctx.lineTo(px, py - ry * 0.3);
      ctx.stroke();
    }
  };

  // 虚空怪（第 10 章，设计书 251）：绕身旋转的三颗虚空星屑——四角星，前半圈亮、转到身后时暗下去
  const voidMotes = (cy, rx, ry) =>
    function (ctx, s, t, o) {
      const a0 = t * 1.6 + (o.seed || 0);
      for (let i = 0; i < 3; i++) {
        const a = a0 + (i * Math.PI * 2) / 3;
        const x = Math.cos(a) * s * rx;
        const y = -s * cy + Math.sin(a) * s * ry;
        const front = Math.sin(a) > 0;
        const r = s * (front ? 0.13 : 0.09);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
        g.addColorStop(0, 'rgba(210,160,255,' + (front ? 0.6 : 0.25) + ')');
        g.addColorStop(1, 'rgba(210,160,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r * 2.4, y - r * 2.4, r * 4.8, r * 4.8);
        ctx.fillStyle = front ? '#f4e8ff' : 'rgba(220,190,255,0.6)';
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.quadraticCurveTo(x, y, x, y + r);
        ctx.quadraticCurveTo(x, y, x - r, y);
        ctx.quadraticCurveTo(x, y, x, y - r);
        ctx.fill();
        ctx.restore();
      }
    };
  // 各自的身体中心高度和环绕半径（按各自基础画法的大致轮廓）
  OV.voidSheep = voidMotes(0.75, 1.15, 0.28);
  OV.voidKite = voidMotes(1.4, 0.9, 0.25);
  OV.voidShock = voidMotes(0.9, 1.0, 0.3);
  OV.voidCrab = voidMotes(0.6, 1.1, 0.25);
  OV.voidTurtle = voidMotes(0.6, 1.3, 0.25);
  OV.voidFish = voidMotes(0.7, 1.0, 0.25);
  OV.voidUrchin = voidMotes(0.8, 1.2, 0.3);
  OV.voidBalloon = voidMotes(1.9, 1.1, 0.3);
  OV.voidBird = voidMotes(0.9, 1.1, 0.25);

  // 把一个画怪物的函数包成"先画到临时画布，用 color 混合染色，再按原形状裁剪"
  let tintA = null;
  let tintB = null;
  const TINT_KEEP = 0.3;
  function tinted(fn, color, size) {
    return function (ctx, sz, t, opts) {
      if (typeof document === 'undefined') return fn(ctx, sz, t, opts);
      // 临时画布按当前的实际缩放来画（设计书 228）：原来按逻辑尺寸画再被放大 1.25 倍（高清时 2.5 倍），染色的怪明显发糊
      const tm = ctx.getTransform ? ctx.getTransform() : null;
      const k = tm ? Math.max(1, Math.min(4, Math.hypot(tm.a, tm.b))) : 1;
      const LW = Math.ceil(sz * 5);
      const LH = Math.ceil(sz * 5.5);
      const W = Math.ceil(LW * k);
      const H = Math.ceil(LH * k);
      const ox = W / 2;
      const oy = H * 0.75;
      if (!tintA) {
        tintA = document.createElement('canvas');
        tintB = document.createElement('canvas');
      }
      for (const c of [tintA, tintB]) {
        if (c.width < W || c.height < H) {
          c.width = Math.max(c.width, W);
          c.height = Math.max(c.height, H);
        }
      }
      const a = tintA.getContext('2d');
      const b = tintB.getContext('2d');
      // b：原样的怪物（作为形状遮罩）；a：染色后的
      for (const g of [a, b]) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.clearRect(0, 0, tintA.width, tintA.height);
        g.translate(ox, oy);
        g.scale(k, k);
      }
      fn(b, sz, t, opts);
      fn(a, sz, t, opts);
      a.setTransform(1, 0, 0, 1, 0, 0);
      a.globalCompositeOperation = 'color';
      a.fillStyle = color;
      a.fillRect(0, 0, W, H);
      // 把原画按一小部分叠回去：整只怪不再是同一个色相的一坨，熔岩裂缝、眼睛、石头和金属保留一点自己的颜色
      a.globalCompositeOperation = 'source-over';
      a.globalAlpha = TINT_KEEP;
      a.drawImage(tintB, 0, 0, W, H, 0, 0, W, H);
      a.globalAlpha = 1;
      a.globalCompositeOperation = 'destination-in';
      a.drawImage(tintB, 0, 0, W, H, 0, 0, W, H);
      a.globalCompositeOperation = 'source-over';
      ctx.drawImage(tintA, 0, 0, W, H, -ox / k, -oy / k, W / k, H / k);
    };
  }

  function slimeBody(ctx, s, t, color, opts) {
    const wob = Math.sin(t * 6 + (opts.seed || 0)) * 0.08;
    const bite = opts.attack ? Math.max(0, Math.sin(t * 12)) * 0.12 : 0;
    const w = s * (1 + wob + bite);
    const h = s * (0.85 - wob - bite * 0.5);
    ctx.beginPath();
    ctx.moveTo(-w, 0);
    ctx.bezierCurveTo(-w, -h * 1.5, w, -h * 1.5, w, 0);
    ctx.quadraticCurveTo(0, h * 0.28, -w, 0);
    ctx.closePath();
    // 胶质感（设计书 55.3）：受光一侧亮、底部深，中间透出一团亮光
    const jg = ctx.createRadialGradient(w * 0.3, -h * 1.0, h * 0.1, 0, -h * 0.45, w * 1.15);
    jg.addColorStop(0, lighten(color, 0.55));
    jg.addColorStop(0.45, color);
    jg.addColorStop(1, darken(color, 0.4));
    ctx.fillStyle = jg;
    ctx.globalAlpha = 0.94;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = darken(color, 0.5);
    ctx.stroke();
    ctx.save();
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    const core = ctx.createRadialGradient(-w * 0.1, -h * 0.35, 0, -w * 0.1, -h * 0.35, w * 0.7);
    core.addColorStop(0, 'rgba(255,255,255,0.22)');
    core.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = core;
    ctx.fillRect(-w, -h * 1.5, w * 2, h * 1.8);
    // 底部边缘的反光
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-w * 0.6, -h * 0.08);
    ctx.quadraticCurveTo(0, h * 0.12, w * 0.6, -h * 0.08);
    ctx.stroke();
    ctx.restore();
    // 右上角的高光
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(w * 0.38, -h * 0.9, w * 0.17, h * 0.11, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(w * 0.6, -h * 0.72, Math.max(1, w * 0.045), 0, Math.PI * 2);
    ctx.fill();
    return h;
  }

  S.drawers = {
    slime(ctx, s, t, o) {
      shadow(ctx, 0, 2, s);
      const h = slimeBody(ctx, s, t, '#6fd36a', o);
      eyes(ctx, -s * 0.15, -h * 0.55, s * 0.62, s * 0.2);
      blush(ctx, -s * 0.15, -h * 0.25, s * 0.95, s * 0.13);
    },
    minijelly(ctx, s, t, o) {
      shadow(ctx, 0, 2, s);
      const h = slimeBody(ctx, s, t, '#7fd0ff', o);
      eyes(ctx, -s * 0.15, -h * 0.55, s * 0.62, s * 0.22);
    },
    jellyPrince(ctx, s, t, o) {
      shadow(ctx, 0, 2, s);
      const h = slimeBody(ctx, s, t, '#5bbcf5', o);
      eyes(ctx, -s * 0.15, -h * 0.6, s * 0.55, s * 0.16);
      blush(ctx, -s * 0.15, -h * 0.32, s * 0.9, s * 0.1);
      // 小嘴
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-s * 0.15, -h * 0.4, s * 0.08, 0.1, Math.PI - 0.1);
      ctx.stroke();
      // 王冠
      ctx.save();
      ctx.translate(s * 0.05, -h * 1.12);
      ctx.rotate(-0.15);
      crown(ctx, s * 0.5, '#ffd23f');
      ctx.restore();
    },
    bunny(ctx, s, t, o) {
      const hop = Math.abs(Math.sin(t * 14 + (o.seed || 0))) * s * (o.attack ? 0.15 : 0.5);
      shadow(ctx, 0, 2, s * 0.9);
      ctx.translate(0, -hop);
      // 耳朵
      for (const dx of [-0.25, 0.25]) {
        ctx.save();
        ctx.translate(s * dx, -s * 1.2);
        ctx.rotate(0.3 + dx * 0.8 + Math.sin(t * 10) * 0.08);
        ellipse(ctx, 0, -s * 0.5, s * 0.22, s * 0.62, '#fbe3ec', OUTLINE, 1.8);
        ellipse(ctx, 0, -s * 0.45, s * 0.1, s * 0.45, '#f4a6bf');
        ctx.restore();
      }
      ellipse(ctx, 0, -s * 0.6, s * 0.95, s * 0.75, '#fbe3ec', OUTLINE, 2);
      ellipse(ctx, s * 0.85, -s * 0.45, s * 0.22, s * 0.22, '#fff', OUTLINE, 1.5);
      squintEyes(ctx, -s * 0.2, -s * 0.72, s * 0.62, s * 0.18);
      blush(ctx, -s * 0.2, -s * 0.42, s * 0.95, s * 0.13);
    },
    mushroom(ctx, s, t, o) {
      const step = Math.sin(t * 9 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 0.8);
      // 小脚
      ellipse(ctx, -s * 0.3 + step * 3, -s * 0.05, s * 0.18, s * 0.12, '#8a5a3c');
      ellipse(ctx, s * 0.3 - step * 3, -s * 0.05, s * 0.18, s * 0.12, '#8a5a3c');
      roundRect(ctx, -s * 0.5, -s * 0.85, s, s * 0.8, s * 0.3);
      ctx.fillStyle = '#fff2dc';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
      eyes(ctx, -s * 0.08, -s * 0.48, s * 0.42, s * 0.14);
      // 伞盖
      ctx.beginPath();
      ctx.moveTo(-s * 1.05, -s * 0.8);
      ctx.bezierCurveTo(-s * 1.05, -s * 1.9, s * 1.05, -s * 1.9, s * 1.05, -s * 0.8);
      ctx.quadraticCurveTo(0, -s * 0.6, -s * 1.05, -s * 0.8);
      ctx.fillStyle = '#e8524a';
      ctx.fill();
      ctx.stroke();
      ellipse(ctx, -s * 0.45, -s * 1.2, s * 0.17, s * 0.14, '#fff');
      ellipse(ctx, s * 0.2, -s * 1.4, s * 0.2, s * 0.16, '#fff');
      ellipse(ctx, s * 0.62, -s * 1.05, s * 0.13, s * 0.11, '#fff');
    },
    bee(ctx, s, t, o) {
      const bob = Math.sin(t * 8 + (o.seed || 0)) * 3;
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.8, s * 0.22, '#000');
      ctx.restore();
      ctx.translate(0, bob);
      // 翅膀
      const flap = Math.abs(Math.sin(t * 40)) * 0.6 + 0.4;
      ctx.globalAlpha = 0.75;
      ellipse(ctx, s * 0.1, -s * 0.9, s * 0.42, s * 0.6 * flap, '#e8f7ff', '#9cc7dd', 1.5);
      ellipse(ctx, s * 0.55, -s * 0.8, s * 0.35, s * 0.5 * flap, '#e8f7ff', '#9cc7dd', 1.5);
      ctx.globalAlpha = 1;
      ctx.save();
      ellipse(ctx, 0, -s * 0.3, s, s * 0.78, '#ffd23f', OUTLINE, 2);
      ctx.clip();
      ctx.fillStyle = '#3b2a1e';
      ctx.fillRect(s * 0.05, -s * 1.2, s * 0.25, s * 2);
      ctx.fillRect(s * 0.55, -s * 1.2, s * 0.22, s * 2);
      ctx.restore();
      ellipse(ctx, 0, -s * 0.3, s, s * 0.78, null, OUTLINE, 2);
      // 尾刺
      ctx.beginPath();
      ctx.moveTo(s * 0.95, -s * 0.35);
      ctx.lineTo(s * 1.35, -s * 0.25);
      ctx.lineTo(s * 0.92, -s * 0.12);
      ctx.fillStyle = OUTLINE;
      ctx.fill();
      eyes(ctx, -s * 0.5, -s * 0.42, s * 0.42, s * 0.17);
    },
    goblin(ctx, s, t, o) {
      goblinBody(ctx, s, t, o, '#7cae5b', true);
    },
    gobling(ctx, s, t, o) {
      goblinBody(ctx, s, t, o, '#8cc06b', false);
    },
    boarKing(ctx, s, t, o) {
      const ai = o.ai || {};
      const run = ai.mode === 'charge' ? 3 : ai.mode === 'hold' ? 0.3 : 1;
      const gal = Math.sin(t * 8 * run) * (ai.mode === 'hold' ? 1 : 3);
      shadow(ctx, 0, 2, s * 1.1);
      ctx.save();
      if (ai.mode === 'warn') ctx.translate(Math.sin(t * 50) * 2, 0);
      // 野猪
      for (const [lx, ph] of [
        [-0.6, 0],
        [-0.25, 1.5],
        [0.35, 3],
        [0.7, 4.5],
      ]) {
        const k = Math.sin(t * 8 * run + ph) * 4;
        roundRect(ctx, s * lx - 5 + k * 0.5, -s * 0.35, 10, s * 0.38, 4);
        ctx.fillStyle = '#6b4a35';
        ctx.fill();
      }
      ctx.translate(0, gal * 0.3);
      ellipse(ctx, s * 0.05, -s * 0.62, s * 1.05, s * 0.5, '#9a6b4f', OUTLINE, 2.5);
      // 鬃毛
      ctx.fillStyle = '#5b3c2a';
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(s * (-0.2 + i * 0.22), -s * 1.05);
        ctx.lineTo(s * (-0.1 + i * 0.22), -s * 1.28);
        ctx.lineTo(s * (0.02 + i * 0.22), -s * 1.05);
        ctx.fill();
      }
      // 猪头
      ellipse(ctx, -s * 0.85, -s * 0.6, s * 0.48, s * 0.42, '#a87658', OUTLINE, 2.5);
      ellipse(ctx, -s * 1.22, -s * 0.5, s * 0.2, s * 0.17, '#e7a5a0', OUTLINE, 2);
      ellipse(ctx, -s * 1.27, -s * 0.5, s * 0.04, s * 0.06, OUTLINE);
      ellipse(ctx, -s * 1.17, -s * 0.5, s * 0.04, s * 0.06, OUTLINE);
      // 獠牙
      ctx.fillStyle = '#fff8e0';
      ctx.beginPath();
      ctx.moveTo(-s * 1.12, -s * 0.36);
      ctx.quadraticCurveTo(-s * 1.3, -s * 0.4, -s * 1.28, -s * 0.62);
      ctx.lineTo(-s * 1.2, -s * 0.38);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ellipse(ctx, -s * 0.9, -s * 0.78, s * 0.08, s * 0.1, '#fff', OUTLINE, 1.5);
      ellipse(ctx, -s * 0.93, -s * 0.76, s * 0.04, s * 0.06, OUTLINE);
      if (ai.mode === 'warn' || ai.mode === 'charge') {
        // 生气的眉毛
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-s * 1.02, -s * 0.95);
        ctx.lineTo(-s * 0.8, -s * 0.86);
        ctx.stroke();
      }
      // 骑手：哥布林国王
      ctx.save();
      ctx.translate(s * 0.2, -s * 1.1);
      ellipse(ctx, 0, 0, s * 0.42, s * 0.36, '#c94b4b', OUTLINE, 2);
      ellipse(ctx, -s * 0.05, -s * 0.48, s * 0.4, s * 0.34, '#7cae5b', OUTLINE, 2);
      // 尖耳
      ctx.fillStyle = '#7cae5b';
      ctx.beginPath();
      ctx.moveTo(s * 0.3, -s * 0.52);
      ctx.lineTo(s * 0.62, -s * 0.66);
      ctx.lineTo(s * 0.32, -s * 0.38);
      ctx.fill();
      ctx.stroke();
      eyes(ctx, -s * 0.15, -s * 0.5, s * 0.3, s * 0.1);
      ctx.translate(s * 0.02, -s * 0.85);
      ctx.rotate(0.35);
      crown(ctx, s * 0.36, '#ffd23f');
      ctx.restore();
      ctx.restore();
    },

    // ---------- 第二章 · 黄金沙漠 ----------
    scorpion(ctx, s, t, o) {
      const step = Math.sin(t * 14 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 0.95);
      // 小腿
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const lx = -s * 0.4 + i * s * 0.4;
        ctx.beginPath();
        ctx.moveTo(lx, -s * 0.25);
        ctx.lineTo(lx - 4 + step * 2 * (i % 2 ? 1 : -1), 0);
        ctx.stroke();
      }
      ellipse(ctx, 0, -s * 0.4, s * 0.85, s * 0.5, '#e0a050', OUTLINE, 2);
      // 尾巴与小球
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.fillStyle = '#e0a050';
      const wag = Math.sin(t * 6) * 0.15;
      ctx.save();
      ctx.translate(s * 0.7, -s * 0.5);
      ctx.rotate(-0.9 + wag);
      for (let i = 0; i < 3; i++) ellipse(ctx, i * s * 0.32, 0, s * 0.2, s * 0.17, '#e7ad5c', OUTLINE, 1.8);
      ellipse(ctx, s * 1.0, -s * 0.05, s * 0.2, s * 0.2, '#c96f2e', OUTLINE, 1.8);
      ctx.restore();
      // 钳子
      for (const dy of [-0.15, 0.15]) {
        ellipse(ctx, -s * 0.95, -s * 0.4 + dy * s * 2, s * 0.25, s * 0.17, '#e7ad5c', OUTLINE, 1.8);
      }
      eyes(ctx, -s * 0.35, -s * 0.55, s * 0.36, s * 0.15);
    },
    kingScorpion(ctx, s, t, o) {
      const step = Math.sin(t * 9 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 1.1);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const lx = -s * 0.5 + i * s * 0.35;
        ctx.beginPath();
        ctx.moveTo(lx, -s * 0.25);
        ctx.lineTo(lx - 6 + step * 3 * (i % 2 ? 1 : -1), 0);
        ctx.stroke();
      }
      ellipse(ctx, 0, -s * 0.45, s * 0.95, s * 0.52, '#d9822b', OUTLINE, 2.5);
      ellipse(ctx, -s * 0.2, -s * 0.62, s * 0.4, s * 0.16, 'rgba(255,255,255,0.35)');
      const wag = Math.sin(t * 4) * 0.12;
      ctx.save();
      ctx.translate(s * 0.75, -s * 0.55);
      ctx.rotate(-1.0 + wag);
      for (let i = 0; i < 4; i++) ellipse(ctx, i * s * 0.28, 0, s * 0.17, s * 0.15, '#e48f38', OUTLINE, 2);
      ctx.fillStyle = '#7a2f12';
      ctx.beginPath();
      ctx.moveTo(s * 1.05, -s * 0.12);
      ctx.lineTo(s * 1.4, -s * 0.02);
      ctx.lineTo(s * 1.05, s * 0.12);
      ctx.fill();
      ctx.restore();
      // 巨大的钳子（比身体还大）
      const snap = o.attack ? Math.abs(Math.sin(t * 6)) * 0.4 : 0.15;
      for (const dir of [-1, 1]) {
        ctx.save();
        ctx.translate(-s * 1.0, -s * 0.45 + dir * s * 0.3);
        ellipse(ctx, -s * 0.3, 0, s * 0.42, s * 0.3, '#e48f38', OUTLINE, 2.5);
        ctx.rotate(dir * snap);
        ctx.beginPath();
        ctx.moveTo(-s * 0.5, 0);
        ctx.quadraticCurveTo(-s * 1.0, -dir * s * 0.35, -s * 1.1, -dir * s * 0.05);
        ctx.lineTo(-s * 0.6, 0);
        ctx.fillStyle = '#e48f38';
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      eyes(ctx, -s * 0.35, -s * 0.62, s * 0.36, s * 0.12);
      ctx.save();
      ctx.translate(-s * 0.1, -s * 0.95);
      crown(ctx, s * 0.36, '#ffd23f');
      ctx.restore();
    },
    mummy(ctx, s, t, o) {
      const roll = Math.sin(t * 5 + (o.seed || 0)) * 0.06;
      shadow(ctx, 0, 2, s * 0.85);
      ctx.save();
      ctx.translate(0, -s * 0.85);
      ctx.rotate(roll);
      ellipse(ctx, 0, 0, s * 0.9, s * 0.85, '#efe4c8', OUTLINE, 2);
      ctx.save();
      ellipse(ctx, 0, 0, s * 0.9, s * 0.85, null);
      ctx.clip();
      ctx.strokeStyle = '#c9b993';
      ctx.lineWidth = 2;
      for (let i = -4; i <= 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-s, i * s * 0.22 - s * 0.2);
        ctx.lineTo(s, i * s * 0.22 + s * 0.15);
        ctx.stroke();
      }
      ctx.restore();
      // 眼缝
      ctx.fillStyle = '#2a1d14';
      ctx.fillRect(-s * 0.62, -s * 0.28, s * 0.8, s * 0.32);
      ellipse(ctx, -s * 0.42, -s * 0.12, s * 0.12, s * 0.12, '#ffeb6b');
      ellipse(ctx, -s * 0.05, -s * 0.12, s * 0.12, s * 0.12, '#ffeb6b');
      // 飘带
      ctx.strokeStyle = '#efe4c8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(s * 0.6, s * 0.2);
      ctx.quadraticCurveTo(s * 1.0, s * 0.3 + Math.sin(t * 6) * 4, s * 1.2, s * 0.1);
      ctx.stroke();
      ctx.restore();
    },
    cactus(ctx, s, t, o) {
      const spin = -t * 4 - (o.seed || 0);
      shadow(ctx, 0, 2, s * 0.85);
      ctx.save();
      ctx.translate(0, -s * 0.85);
      ellipse(ctx, 0, 0, s * 0.85, s * 0.85, '#5fb85a', OUTLINE, 2);
      ctx.save();
      ctx.rotate(spin);
      ctx.strokeStyle = '#3d7a2f';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.85, s * (0.25 + i * 0.2), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#fff8e0';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * s * 0.85, Math.sin(a) * s * 0.85);
        ctx.lineTo(Math.cos(a) * s * 1.05, Math.sin(a) * s * 1.05);
        ctx.stroke();
      }
      ctx.restore();
      eyes(ctx, -s * 0.2, -s * 0.05, s * 0.45, s * 0.16);
      // 抱着的小花
      ellipse(ctx, s * 0.1, -s * 0.85, s * 0.18, s * 0.18, '#ff7bb0', OUTLINE, 1.5);
      ellipse(ctx, s * 0.1, -s * 0.85, s * 0.07, s * 0.07, '#ffd23f');
      ctx.restore();
    },
    vulture(ctx, s, t, o) {
      const flap = Math.sin(t * 14 + (o.seed || 0));
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.9, s * 0.22, '#000');
      ctx.restore();
      ctx.translate(0, Math.sin(t * 6) * 3);
      // 翅膀
      ctx.fillStyle = '#6b4f3a';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.1, -s * 0.5);
      ctx.quadraticCurveTo(s * 0.6, -s * (1.3 + flap * 0.5), s * 1.3, -s * (0.8 + flap * 0.6));
      ctx.quadraticCurveTo(s * 0.7, -s * 0.4, s * 0.3, -s * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ellipse(ctx, s * 0.2, -s * 0.35, s * 0.75, s * 0.45, '#8a6a50', OUTLINE, 2);
      // 白色毛领与光头
      ellipse(ctx, -s * 0.45, -s * 0.5, s * 0.32, s * 0.26, '#f3ead8', OUTLINE, 1.8);
      ellipse(ctx, -s * 0.8, -s * 0.72, s * 0.36, s * 0.32, '#f2a6a0', OUTLINE, 2);
      ctx.fillStyle = '#ffcf4a';
      ctx.beginPath();
      ctx.moveTo(-s * 1.1, -s * 0.72);
      ctx.lineTo(-s * 1.38, -s * 0.6);
      ctx.lineTo(-s * 1.08, -s * 0.55);
      ctx.fill();
      ctx.stroke();
      eyes(ctx, -s * 0.85, -s * 0.8, s * 0.26, s * 0.13);
    },
    priest(ctx, s, t, o) {
      const sway = Math.sin(t * 4 + (o.seed || 0)) * 0.08;
      shadow(ctx, 0, 2, s * 0.75);
      ctx.save();
      ctx.rotate(sway);
      // 袍子
      ctx.beginPath();
      ctx.moveTo(-s * 0.7, 0);
      ctx.quadraticCurveTo(-s * 0.6, -s * 1.0, 0, -s * 1.05);
      ctx.quadraticCurveTo(s * 0.6, -s * 1.0, s * 0.7, 0);
      ctx.closePath();
      ctx.fillStyle = '#9a6bd5';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      // 猫头
      ellipse(ctx, 0, -s * 1.3, s * 0.55, s * 0.48, '#f7d9a8', OUTLINE, 2);
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(d * s * 0.2, -s * 1.7);
        ctx.lineTo(d * s * 0.45, -s * 1.95);
        ctx.lineTo(d * s * 0.5, -s * 1.55);
        ctx.fillStyle = '#f7d9a8';
        ctx.fill();
        ctx.stroke();
      }
      // 头巾
      ctx.beginPath();
      ctx.moveTo(-s * 0.58, -s * 1.38);
      ctx.quadraticCurveTo(0, -s * 1.95, s * 0.58, -s * 1.38);
      ctx.quadraticCurveTo(0, -s * 1.6, -s * 0.58, -s * 1.38);
      ctx.fillStyle = '#fff2dc';
      ctx.fill();
      ctx.stroke();
      squintEyes(ctx, -s * 0.05, -s * 1.25, s * 0.4, s * 0.1);
      ctx.restore();
      // 法杖与光球
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-s * 0.7, -s * 0.1);
      ctx.lineTo(-s * 0.7, -s * 1.5);
      ctx.stroke();
      const glow = 0.6 + Math.sin(t * 6) * 0.3;
      ctx.globalAlpha = glow;
      ellipse(ctx, -s * 0.7, -s * 1.6, s * 0.22, s * 0.22, '#7dff9a', '#3d7a2f', 1.5);
      ctx.globalAlpha = 1;
    },
    pharaoh(ctx, s, t, o) {
      const ai = o.ai || {};
      const float = Math.sin(t * 2.5) * 5;
      shadow(ctx, 0, 2, s * 1.1);
      ctx.save();
      ctx.translate(0, -s * 0.35 + float);
      // 金棺材
      roundRect(ctx, -s * 1.1, -s * 0.35, s * 2.2, s * 0.6, s * 0.2);
      ctx.fillStyle = '#e8b830';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#5b8fd5';
      for (let i = 0; i < 5; i++) ctx.fillRect(-s * 0.9 + i * s * 0.42, -s * 0.2, s * 0.18, s * 0.3);
      // 圆滚滚的身体
      ellipse(ctx, 0, -s * 0.85, s * 0.75, s * 0.62, '#fff2dc', OUTLINE, 2.5);
      ctx.fillStyle = '#5b8fd5';
      ctx.fillRect(-s * 0.6, -s * 0.65, s * 1.2, s * 0.12);
      // 脸
      ellipse(ctx, 0, -s * 1.5, s * 0.5, s * 0.45, '#e8c49a', OUTLINE, 2);
      // 法老头巾（条纹）
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, -s * 1.55);
      ctx.quadraticCurveTo(-s * 0.6, -s * 2.15, 0, -s * 2.2);
      ctx.quadraticCurveTo(s * 0.6, -s * 2.15, s * 0.55, -s * 1.55);
      ctx.lineTo(s * 0.75, -s * 0.95);
      ctx.lineTo(s * 0.45, -s * 1.0);
      ctx.lineTo(s * 0.38, -s * 1.45);
      ctx.lineTo(-s * 0.38, -s * 1.45);
      ctx.lineTo(-s * 0.45, -s * 1.0);
      ctx.lineTo(-s * 0.75, -s * 0.95);
      ctx.closePath();
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#5b8fd5';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-s * 0.55, -s * (1.75 + i * 0.13));
        ctx.quadraticCurveTo(0, -s * (1.95 + i * 0.13), s * 0.55, -s * (1.75 + i * 0.13));
        ctx.stroke();
      }
      eyes(ctx, -s * 0.08, -s * 1.5, s * 0.38, s * 0.13);
      // 胡子
      ctx.fillStyle = '#5b8fd5';
      ctx.fillRect(-s * 0.08, -s * 1.15, s * 0.16, s * 0.22);
      ctx.restore();
      if (ai.phase === 3 && o.shield > 0) {
        // 金字塔护盾
        const a = 0.35 + Math.sin(t * 5) * 0.1;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = '#ffe58a';
        ctx.strokeStyle = '#c99a12';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -s * 2.9);
        ctx.lineTo(s * 1.6, s * 0.15);
        ctx.lineTo(-s * 1.6, s * 0.15);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = Math.min(1, a + 0.4);
        ctx.stroke();
        ctx.restore();
      }
    },

    // ---------- 第三章 · 迷雾沼泽 ----------
    ghost(ctx, s, t, o) {
      const bob = Math.sin(t * 4 + (o.seed || 0)) * 4;
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 2, s * 0.7, s * 0.2, '#000');
      ctx.restore();
      ctx.translate(0, -s * 0.5 + bob);
      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      ctx.moveTo(-s * 0.8, 0);
      ctx.bezierCurveTo(-s * 0.85, -s * 1.6, s * 0.85, -s * 1.6, s * 0.8, 0);
      // 波浪下摆
      for (let i = 0; i < 4; i++) {
        const x0 = s * 0.8 - (i + 1) * s * 0.4;
        ctx.quadraticCurveTo(x0 + s * 0.2, s * (0.25 + Math.sin(t * 8 + i) * 0.08), x0, 0);
      }
      ctx.closePath();
      ctx.fillStyle = '#eef3ff';
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#8f9bc0';
      ctx.stroke();
      eyes(ctx, -s * 0.15, -s * 0.75, s * 0.42, s * 0.14);
      // 吐舌头
      ellipse(ctx, -s * 0.1, -s * 0.38, s * 0.12, s * 0.09, '#ff8fa8', OUTLINE, 1.2);
    },
    frog(ctx, s, t, o) {
      const puff = o.attack ? 0 : Math.max(0, Math.sin(t * 3 + (o.seed || 0))) * 0.08;
      shadow(ctx, 0, 2, s * 0.9);
      // 后腿
      ellipse(ctx, s * 0.55, -s * 0.2, s * 0.35, s * 0.22, '#7a54b0', OUTLINE, 2);
      ellipse(ctx, 0, -s * 0.55, s * (0.9 + puff), s * (0.62 + puff), '#9a6bd5', OUTLINE, 2);
      ellipse(ctx, -s * 0.1, -s * 0.35, s * 0.6, s * 0.3, '#c9b0f0');
      // 大嘴
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.85, -s * 0.5);
      ctx.quadraticCurveTo(-s * 0.3, -s * 0.25, s * 0.2, -s * 0.5);
      ctx.stroke();
      // 鼓鼓的眼睛
      for (const dx of [-0.45, 0.05]) {
        ellipse(ctx, s * dx, -s * 1.08, s * 0.24, s * 0.24, '#9a6bd5', OUTLINE, 2);
        ellipse(ctx, s * dx, -s * 1.1, s * 0.15, s * 0.15, '#fff');
        ellipse(ctx, s * dx - s * 0.05, -s * 1.1, s * 0.07, s * 0.09, '#2a1d14');
      }
      ellipse(ctx, -s * 0.2, -s * 0.85, s * 0.08, s * 0.06, '#7dff9a');
      ellipse(ctx, s * 0.35, -s * 0.7, s * 0.07, s * 0.05, '#7dff9a');
    },
    stump(ctx, s, t, o) {
      const step = Math.sin(t * 6 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 0.9);
      // 小脚（树根）
      ctx.strokeStyle = '#5b3c2a';
      ctx.lineWidth = 4;
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(d * s * 0.35, -s * 0.25);
        ctx.lineTo(d * s * 0.55 + step * d * 3, 0);
        ctx.stroke();
      }
      roundRect(ctx, -s * 0.7, -s * 1.5, s * 1.4, s * 1.3, s * 0.3);
      ctx.fillStyle = '#8a6a4a';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
      ctx.strokeStyle = '#6b4f36';
      ctx.lineWidth = 2;
      for (const x of [-0.35, 0.05, 0.4]) {
        ctx.beginPath();
        ctx.moveTo(s * x, -s * 1.4);
        ctx.lineTo(s * x + 2, -s * 0.3);
        ctx.stroke();
      }
      // 年轮顶
      ellipse(ctx, 0, -s * 1.5, s * 0.7, s * 0.22, '#d9b88a', OUTLINE, 2);
      ctx.strokeStyle = '#b08a5a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, -s * 1.5, s * 0.4, s * 0.12, 0, 0, Math.PI * 2);
      ctx.stroke();
      // 树洞眼睛
      ellipse(ctx, -s * 0.32, -s * 1.0, s * 0.14, s * 0.18, '#2a1d14');
      ellipse(ctx, s * 0.12, -s * 1.0, s * 0.14, s * 0.18, '#2a1d14');
      ellipse(ctx, -s * 0.3, -s * 1.05, s * 0.05, s * 0.05, '#ffd23f');
      ellipse(ctx, s * 0.14, -s * 1.05, s * 0.05, s * 0.05, '#ffd23f');
      // 小叶子
      ellipse(ctx, s * 0.45, -s * 1.7, s * 0.18, s * 0.1, '#6fd36a', OUTLINE, 1.5);
      if (o.regen) {
        ctx.fillStyle = '#7dff9a';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText('+', s * 0.6, -s * 1.9 - ((t * 20) % 10));
      }
    },
    bat(ctx, s, t, o) {
      const flap = Math.sin(t * 22 + (o.seed || 0));
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.8, s * 0.2, '#000');
      ctx.restore();
      ctx.translate(0, Math.sin(t * 7) * 3 - s * 0.4);
      ctx.fillStyle = '#5a3f80';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(d * s * 0.4, 0);
        ctx.quadraticCurveTo(d * s * 1.2, -s * (0.9 + flap * 0.5), d * s * 1.6, -s * (0.1 + flap * 0.4));
        ctx.quadraticCurveTo(d * s * 1.1, s * 0.1, d * s * 0.9, s * 0.35);
        ctx.quadraticCurveTo(d * s * 0.6, s * 0.1, d * s * 0.4, s * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ellipse(ctx, 0, 0, s * 0.6, s * 0.55, '#7a5aa8', OUTLINE, 2);
      // 大耳朵
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(d * s * 0.15, -s * 0.45);
        ctx.lineTo(d * s * 0.5, -s * 1.05);
        ctx.lineTo(d * s * 0.5, -s * 0.35);
        ctx.fillStyle = '#7a5aa8';
        ctx.fill();
        ctx.stroke();
      }
      eyes(ctx, -s * 0.05, -s * 0.05, s * 0.36, s * 0.13);
    },
    pumpkin(ctx, s, t, o) {
      const step = Math.sin(t * 8 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 0.8);
      // 稻草人身体
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.9);
      ctx.lineTo(-s * 0.2 + step * 3, 0);
      ctx.moveTo(0, -s * 0.9);
      ctx.lineTo(s * 0.2 - step * 3, 0);
      ctx.stroke();
      roundRect(ctx, -s * 0.45, -s * 1.15, s * 0.9, s * 0.6, s * 0.15);
      ctx.fillStyle = '#6b8fc0';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
      ctx.strokeStyle = '#e6c46a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, -s * 0.85);
      ctx.lineTo(-s * 0.75, -s * 0.7);
      ctx.moveTo(s * 0.45, -s * 0.85);
      ctx.lineTo(s * 0.75, -s * 0.7);
      ctx.stroke();
      pumpkinHead(ctx, 0, -s * 1.55, s * 0.62, t);
    },
    minipumpkin(ctx, s, t, o) {
      const hop = Math.abs(Math.sin(t * 14 + (o.seed || 0))) * s * 0.4;
      shadow(ctx, 0, 2, s * 0.8);
      pumpkinHead(ctx, 0, -s * 0.75 - hop, s * 0.8, t);
    },
    boneMage(ctx, s, t, o) {
      const ai = o.ai || {};
      if (ai.mode === 'bones') {
        // 散落的骨头
        shadow(ctx, 0, 2, s);
        ctx.fillStyle = '#f2efe6';
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          ctx.save();
          ctx.translate(-s * 0.6 + i * s * 0.3, -s * 0.12);
          ctx.rotate(i * 1.3);
          roundRect(ctx, -s * 0.25, -s * 0.06, s * 0.5, s * 0.12, s * 0.06);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ellipse(ctx, s * 0.1, -s * 0.35, s * 0.35, s * 0.3, '#f2efe6', OUTLINE, 2);
        ellipse(ctx, 0, -s * 0.38, s * 0.07, s * 0.08, OUTLINE);
        ellipse(ctx, s * 0.2, -s * 0.38, s * 0.07, s * 0.08, OUTLINE);
        const shake = Math.sin(t * 30) * 2;
        ctx.save();
        ctx.translate(shake, 0);
        ctx.fillStyle = '#7a5aa8';
        ctx.beginPath();
        ctx.moveTo(-s * 0.3, -s * 0.55);
        ctx.lineTo(s * 0.1, -s * 1.2);
        ctx.lineTo(s * 0.35, -s * 0.55);
        ctx.fill();
        ctx.restore();
        return;
      }
      const sway = Math.sin(t * 3) * 0.05;
      shadow(ctx, 0, 2, s * 0.85);
      ctx.save();
      ctx.rotate(sway);
      // 长袍
      ctx.beginPath();
      ctx.moveTo(-s * 0.75, 0);
      ctx.quadraticCurveTo(-s * 0.6, -s * 1.1, 0, -s * 1.15);
      ctx.quadraticCurveTo(s * 0.6, -s * 1.1, s * 0.75, 0);
      ctx.closePath();
      ctx.fillStyle = '#5a3f80';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // 骷髅头
      ellipse(ctx, 0, -s * 1.45, s * 0.48, s * 0.42, '#f2efe6', OUTLINE, 2);
      ellipse(ctx, -s * 0.18, -s * 1.47, s * 0.12, s * 0.14, '#2a1d14');
      ellipse(ctx, s * 0.16, -s * 1.47, s * 0.12, s * 0.14, '#2a1d14');
      ellipse(ctx, -s * 0.18, -s * 1.47, s * 0.04, s * 0.04, '#7dff9a');
      ellipse(ctx, s * 0.16, -s * 1.47, s * 0.04, s * 0.04, '#7dff9a');
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.5;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * s * 0.07, -s * 1.22);
        ctx.lineTo(i * s * 0.07, -s * 1.12);
        ctx.stroke();
      }
      // 尖帽子
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, -s * 1.7);
      ctx.lineTo(s * 0.25, -s * 2.65);
      ctx.lineTo(s * 0.55, -s * 1.7);
      ctx.closePath();
      ctx.fillStyle = '#7a5aa8';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();
      ellipse(ctx, 0, -s * 1.72, s * 0.62, s * 0.12, '#7a5aa8', OUTLINE, 2);
      ctx.fillStyle = '#ffd23f';
      star(ctx, s * 0.05, -s * 2.1, s * 0.1);
      ctx.restore();
      // 魔法书
      ctx.save();
      ctx.translate(-s * 0.7, -s * 0.75);
      ctx.rotate(-0.2);
      roundRect(ctx, -s * 0.3, -s * 0.22, s * 0.6, s * 0.44, 4);
      ctx.fillStyle = '#c94b4b';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffd23f';
      star(ctx, 0, 0, s * 0.1);
      ctx.restore();
    },
    witch(ctx, s, t, o) {
      const ai = o.ai || {};
      shadow(ctx, s * 0.2, 2, s * 1.4);
      // 大锅（在女巫身前）
      ctx.save();
      ctx.translate(-s * 0.85, 0);
      ctx.fillStyle = '#ff8a3d';
      for (let i = 0; i < 3; i++) {
        const f = Math.sin(t * 12 + i) * 3;
        ctx.beginPath();
        ctx.moveTo(-s * 0.35 + i * s * 0.35, -s * 0.05);
        ctx.lineTo(-s * 0.25 + i * s * 0.35, -s * 0.35 - f);
        ctx.lineTo(-s * 0.15 + i * s * 0.35, -s * 0.05);
        ctx.fill();
      }
      ellipse(ctx, 0, -s * 0.6, s * 0.7, s * 0.5, '#3b3b48', OUTLINE, 2.5);
      ellipse(ctx, 0, -s * 0.98, s * 0.66, s * 0.16, '#6fd36a', OUTLINE, 2);
      for (let i = 0; i < 3; i++) {
        const bt = (t * 1.5 + i * 0.33) % 1;
        ctx.globalAlpha = 1 - bt;
        ellipse(ctx, -s * 0.3 + i * s * 0.3, -s * 1.0 - bt * s * 0.6, s * 0.08 + bt * s * 0.06, s * 0.08 + bt * s * 0.06, '#9df58a', OUTLINE, 1);
      }
      ctx.globalAlpha = 1;
      if (ai.phase === 3) {
        // 大锅倾斜
        ctx.fillStyle = 'rgba(111,211,106,0.7)';
        ctx.beginPath();
        ctx.ellipse(-s * 0.9, -s * 0.1, s * 0.5, s * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      // 小女巫
      ctx.save();
      ctx.translate(s * 0.35, 0);
      const stir = Math.sin(t * 4) * 0.3;
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, 0);
      ctx.quadraticCurveTo(-s * 0.45, -s * 1.0, 0, -s * 1.05);
      ctx.quadraticCurveTo(s * 0.45, -s * 1.0, s * 0.55, 0);
      ctx.closePath();
      ctx.fillStyle = '#4d6b3f';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ellipse(ctx, 0, -s * 1.35, s * 0.42, s * 0.38, '#cfe8b8', OUTLINE, 2);
      eyes(ctx, -s * 0.08, -s * 1.35, s * 0.32, s * 0.12);
      blush(ctx, -s * 0.08, -s * 1.18, s * 0.5, s * 0.08);
      // 尖帽
      ctx.beginPath();
      ctx.moveTo(-s * 0.6, -s * 1.55);
      ctx.lineTo(s * 0.1, -s * 2.5);
      ctx.lineTo(s * 0.55, -s * 1.55);
      ctx.closePath();
      ctx.fillStyle = '#2f2f3a';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();
      ellipse(ctx, 0, -s * 1.57, s * 0.68, s * 0.12, '#2f2f3a', OUTLINE, 2);
      ctx.fillStyle = '#9a6bd5';
      ctx.fillRect(-s * 0.4, -s * 1.72, s * 0.8, s * 0.1);
      // 搅拌勺
      ctx.save();
      ctx.translate(-s * 0.45, -s * 0.8);
      ctx.rotate(-0.8 + stir);
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-s * 0.9, 0);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    },

    // ---------- 第四章 · 冰霜雪原 ----------
    snowman(ctx, s, t, o) {
      const wob = Math.sin(t * 6 + (o.seed || 0)) * 0.06;
      shadow(ctx, 0, 2, s * 0.85);
      ctx.save();
      ctx.rotate(wob);
      ellipse(ctx, 0, -s * 0.55, s * 0.75, s * 0.6, '#f7fbff', '#9fb6cc', 2);
      ellipse(ctx, 0, -s * 1.35, s * 0.52, s * 0.46, '#f7fbff', '#9fb6cc', 2);
      eyes(ctx, -s * 0.12, -s * 1.42, s * 0.34, s * 0.11);
      // 胡萝卜鼻子
      ctx.fillStyle = '#ff8a3d';
      ctx.beginPath();
      ctx.moveTo(-s * 0.12, -s * 1.28);
      ctx.lineTo(-s * 0.55, -s * 1.22);
      ctx.lineTo(-s * 0.12, -s * 1.18);
      ctx.fill();
      // 围巾
      ctx.fillStyle = '#e04848';
      ctx.fillRect(-s * 0.45, -s * 1.02, s * 0.9, s * 0.14);
      ctx.fillRect(s * 0.18, -s * 1.0, s * 0.14, s * 0.35);
      // 纽扣
      ellipse(ctx, -s * 0.05, -s * 0.7, s * 0.06, s * 0.06, OUTLINE);
      ellipse(ctx, -s * 0.05, -s * 0.45, s * 0.06, s * 0.06, OUTLINE);
      ctx.restore();
    },
    snowball(ctx, s, t, o) {
      const roll = -t * 8 - (o.seed || 0);
      shadow(ctx, 0, 2, s * 0.8);
      ctx.save();
      ctx.translate(0, -s * 0.75);
      ellipse(ctx, 0, 0, s * 0.8, s * 0.8, '#f7fbff', '#9fb6cc', 2);
      ctx.rotate(roll);
      ellipse(ctx, s * 0.3, -s * 0.2, s * 0.12, s * 0.1, '#dbe8f5');
      ctx.restore();
      eyes(ctx, -s * 0.15, -s * 0.8, s * 0.42, s * 0.14);
    },
    penguin(ctx, s, t, o) {
      const slide = o.attack ? 0 : 1;
      shadow(ctx, 0, 2, s * 1.0);
      ctx.save();
      ctx.translate(0, -s * 0.45);
      ctx.rotate(slide * -1.25);
      ellipse(ctx, 0, 0, s * 0.62, s * 0.95, '#3b4a6b', OUTLINE, 2);
      ellipse(ctx, -s * 0.12, s * 0.05, s * 0.42, s * 0.72, '#fff');
      // 鳍
      ellipse(ctx, s * 0.55, s * 0.1, s * 0.15, s * 0.42, '#2f3b57', OUTLINE, 1.5);
      ctx.restore();
      // 头（滑行时朝前）
      const hx = slide ? -s * 0.85 : 0;
      const hy = slide ? -s * 0.5 : -s * 1.35;
      ellipse(ctx, hx, hy, s * 0.42, s * 0.38, '#3b4a6b', OUTLINE, 2);
      ellipse(ctx, hx - s * 0.05, hy + s * 0.05, s * 0.28, s * 0.24, '#fff');
      eyes(ctx, hx - s * 0.05, hy, s * 0.24, s * 0.09);
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(hx - s * 0.32, hy + s * 0.08);
      ctx.lineTo(hx - s * 0.6, hy + s * 0.14);
      ctx.lineTo(hx - s * 0.32, hy + s * 0.2);
      ctx.fill();
      if (slide) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(s * 0.8 + i * 6, -s * 0.2 - i * 6);
          ctx.lineTo(s * 1.3 + i * 6, -s * 0.2 - i * 6);
          ctx.stroke();
        }
      }
    },
    iceSprite(ctx, s, t, o) {
      const bob = Math.sin(t * 3 + (o.seed || 0)) * 4;
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.7, s * 0.2, '#000');
      ctx.restore();
      ctx.translate(0, -s * 0.6 + bob);
      // 光环
      ctx.save();
      ctx.globalAlpha = 0.25 + Math.sin(t * 5) * 0.1;
      ellipse(ctx, 0, 0, s * 1.6, s * 1.6, '#bfe9ff');
      ctx.restore();
      ctx.save();
      ctx.rotate(t * 0.8);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.lineTo(Math.cos(a) * s * 0.95, Math.sin(a) * s * 0.95);
        const a2 = a + Math.PI / 6;
        ctx.lineTo(Math.cos(a2) * s * 0.6, Math.sin(a2) * s * 0.6);
      }
      ctx.closePath();
      ctx.fillStyle = '#9fe3ff';
      ctx.fill();
      ctx.strokeStyle = '#3d8fd1';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ellipse(ctx, 0, 0, s * 0.5, s * 0.5, '#e8f8ff', '#3d8fd1', 1.5);
      eyes(ctx, -s * 0.05, -s * 0.05, s * 0.36, s * 0.12);
    },
    wolf(ctx, s, t, o) {
      const run = Math.sin(t * 16 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 1.0);
      ctx.strokeStyle = '#9fb6cc';
      ctx.lineWidth = 4;
      for (const [lx, ph] of [
        [-0.5, 0],
        [-0.2, 1.5],
        [0.4, 3],
        [0.7, 4.5],
      ]) {
        ctx.beginPath();
        ctx.moveTo(s * lx, -s * 0.4);
        ctx.lineTo(s * lx + Math.sin(t * 16 + ph) * 5, 0);
        ctx.stroke();
      }
      ellipse(ctx, s * 0.1, -s * 0.6, s * 0.85, s * 0.42, '#dfe9f5', '#7f97b0', 2);
      // 尾巴
      ctx.fillStyle = '#dfe9f5';
      ctx.beginPath();
      ctx.moveTo(s * 0.85, -s * 0.7);
      ctx.quadraticCurveTo(s * 1.35, -s * (1.0 + run * 0.1), s * 1.3, -s * 0.5);
      ctx.fill();
      ctx.strokeStyle = '#7f97b0';
      ctx.lineWidth = 2;
      ctx.stroke();
      // 头
      ellipse(ctx, -s * 0.7, -s * 0.85, s * 0.42, s * 0.36, '#eef4fb', '#7f97b0', 2);
      for (const dx of [-0.85, -0.55]) {
        ctx.beginPath();
        ctx.moveTo(s * dx - s * 0.1, -s * 1.1);
        ctx.lineTo(s * dx, -s * 1.38);
        ctx.lineTo(s * dx + s * 0.1, -s * 1.1);
        ctx.fillStyle = '#eef4fb';
        ctx.fill();
        ctx.stroke();
      }
      ellipse(ctx, -s * 1.08, -s * 0.8, s * 0.12, s * 0.09, OUTLINE);
      eyes(ctx, -s * 0.72, -s * 0.92, s * 0.26, s * 0.09);
    },
    yeti(ctx, s, t, o) {
      const step = Math.sin(t * 5 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 1.0);
      ellipse(ctx, -s * 0.35 + step * 3, -s * 0.12, s * 0.28, s * 0.16, '#cfdbe8', '#7f97b0', 2);
      ellipse(ctx, s * 0.35 - step * 3, -s * 0.12, s * 0.28, s * 0.16, '#cfdbe8', '#7f97b0', 2);
      ellipse(ctx, 0, -s * 0.95, s * 0.9, s * 0.85, '#f2f6fb', '#7f97b0', 2.5);
      // 毛茸茸的边
      ctx.fillStyle = '#f2f6fb';
      for (let i = 0; i < 8; i++) {
        const a = Math.PI * 0.15 + (i / 7) * Math.PI * 0.7;
        ellipse(ctx, Math.cos(a + Math.PI) * s * 0.9, -s * 0.95 + Math.sin(a + Math.PI) * s * 0.85, s * 0.14, s * 0.14, '#f2f6fb');
      }
      // 手臂
      ellipse(ctx, -s * 0.85, -s * 0.75 + step * 2, s * 0.25, s * 0.42, '#e8eff7', '#7f97b0', 2);
      // 脸
      ellipse(ctx, -s * 0.15, -s * 1.15, s * 0.45, s * 0.35, '#9fb6cc', OUTLINE, 1.8);
      eyes(ctx, -s * 0.18, -s * 1.22, s * 0.32, s * 0.1);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-s * 0.18, -s * 1.02, s * 0.1, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    },
    iceDragon(ctx, s, t, o) {
      const flap = Math.sin(t * 10 + (o.seed || 0));
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 1.0, s * 0.22, '#000');
      ctx.restore();
      ctx.translate(0, Math.sin(t * 4) * 4 - s * 0.4);
      ctx.fillStyle = '#bfe3ff';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.2);
      ctx.lineTo(s * 0.5, -s * (1.2 + flap * 0.4));
      ctx.lineTo(s * 0.9, -s * (0.6 + flap * 0.3));
      ctx.lineTo(s * 0.4, -s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ellipse(ctx, s * 0.2, 0, s * 0.75, s * 0.42, '#7fc8f8', OUTLINE, 2);
      // 尾巴
      ctx.beginPath();
      ctx.moveTo(s * 0.9, 0);
      ctx.quadraticCurveTo(s * 1.4, s * 0.2, s * 1.6, -s * 0.2);
      ctx.strokeStyle = '#7fc8f8';
      ctx.lineWidth = 5;
      ctx.stroke();
      ellipse(ctx, -s * 0.65, -s * 0.25, s * 0.42, s * 0.34, '#9fd6fb', OUTLINE, 2);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, -s * 0.55);
      ctx.lineTo(-s * 0.45, -s * 0.85);
      ctx.lineTo(-s * 0.38, -s * 0.52);
      ctx.fill();
      eyes(ctx, -s * 0.72, -s * 0.32, s * 0.26, s * 0.09);
    },
    iceGiant(ctx, s, t, o) {
      const step = Math.sin(t * 4 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 1.0);
      ellipse(ctx, -s * 0.35 + step * 3, -s * 0.15, s * 0.3, s * 0.18, '#8fc6ee', OUTLINE, 2);
      ellipse(ctx, s * 0.35 - step * 3, -s * 0.15, s * 0.3, s * 0.18, '#8fc6ee', OUTLINE, 2);
      roundRect(ctx, -s * 0.8, -s * 1.7, s * 1.6, s * 1.55, s * 0.5);
      ctx.fillStyle = '#bfe3ff';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ellipse(ctx, -s * 0.3, -s * 1.4, s * 0.25, s * 0.12, 'rgba(255,255,255,0.6)');
      // 胡子（冰柱）
      ctx.fillStyle = '#e8f8ff';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-s * 0.45 + i * s * 0.22, -s * 0.95);
        ctx.lineTo(-s * 0.34 + i * s * 0.22, -s * 0.55);
        ctx.lineTo(-s * 0.23 + i * s * 0.22, -s * 0.95);
        ctx.fill();
      }
      eyes(ctx, -s * 0.15, -s * 1.25, s * 0.42, s * 0.13);
      // 冰棍
      ctx.save();
      ctx.translate(-s * 0.95, -s * 1.0);
      ctx.rotate(-0.4 + Math.sin(t * 2) * 0.1);
      ctx.fillStyle = '#c9a26a';
      ctx.fillRect(-s * 0.05, 0, s * 0.1, s * 0.5);
      roundRect(ctx, -s * 0.2, -s * 0.6, s * 0.4, s * 0.65, s * 0.15);
      ctx.fillStyle = '#ff9ec4';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    },
    frostQueen(ctx, s, t, o) {
      const float = Math.sin(t * 2) * 4;
      shadow(ctx, 0, 2, s * 0.9);
      ctx.save();
      ctx.translate(0, float);
      // 雪花披风
      ctx.beginPath();
      ctx.moveTo(-s * 0.9, -s * 0.1);
      ctx.quadraticCurveTo(-s * 0.7, -s * 1.3, 0, -s * 1.35);
      ctx.quadraticCurveTo(s * 0.7, -s * 1.3, s * 0.9, -s * 0.1);
      ctx.closePath();
      ctx.fillStyle = '#9fd6fb';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 5; i++) star(ctx, -s * 0.6 + i * s * 0.3, -s * 0.35 - (i % 2) * s * 0.3, s * 0.08);
      // 裙子
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, -s * 0.15);
      ctx.lineTo(0, -s * 1.1);
      ctx.lineTo(s * 0.5, -s * 0.15);
      ctx.closePath();
      ctx.fillStyle = '#e8f8ff';
      ctx.fill();
      ctx.stroke();
      // 头
      ellipse(ctx, 0, -s * 1.5, s * 0.42, s * 0.38, '#ffe6d6', OUTLINE, 2);
      // 头发
      ctx.fillStyle = '#e8f4ff';
      ctx.beginPath();
      ctx.ellipse(0, -s * 1.62, s * 0.48, s * 0.3, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      eyes(ctx, -s * 0.05, -s * 1.48, s * 0.3, s * 0.11);
      blush(ctx, -s * 0.05, -s * 1.32, s * 0.48, s * 0.07);
      // 冰皇冠
      ctx.save();
      ctx.translate(0, -s * 1.85);
      ctx.fillStyle = '#9fe3ff';
      ctx.beginPath();
      ctx.moveTo(-s * 0.3, 0);
      ctx.lineTo(-s * 0.22, -s * 0.3);
      ctx.lineTo(-s * 0.1, -s * 0.1);
      ctx.lineTo(0, -s * 0.42);
      ctx.lineTo(s * 0.1, -s * 0.1);
      ctx.lineTo(s * 0.22, -s * 0.3);
      ctx.lineTo(s * 0.3, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#3d8fd1';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
      // 冰杖
      ctx.strokeStyle = '#9fe3ff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-s * 0.7, -s * 0.2);
      ctx.lineTo(-s * 0.7, -s * 1.6);
      ctx.stroke();
      ctx.save();
      ctx.translate(-s * 0.7, -s * 1.75);
      ctx.scale(s / 40, s / 40);
      ICONS.frost(ctx);
      ctx.restore();
      ctx.restore();
    },

    // ---------- 第五章 · 熔岩裂隙 ----------
    magma(ctx, s, t, o) {
      shadow(ctx, 0, 2, s);
      const h = slimeBody(ctx, s, t, '#ff7a3d', o);
      // 发光的裂纹
      ctx.strokeStyle = '#ffe28a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, -h * 0.3);
      ctx.lineTo(-s * 0.2, -h * 0.55);
      ctx.lineTo(s * 0.15, -h * 0.35);
      ctx.lineTo(s * 0.45, -h * 0.6);
      ctx.stroke();
      eyes(ctx, -s * 0.15, -h * 0.75, s * 0.55, s * 0.18);
      // 火苗
      ctx.fillStyle = '#ffd23f';
      for (let i = 0; i < 3; i++) {
        const f = Math.sin(t * 10 + i * 2) * 3;
        ctx.beginPath();
        ctx.moveTo(-s * 0.3 + i * s * 0.3, -h * 1.1);
        ctx.lineTo(-s * 0.2 + i * s * 0.3, -h * 1.4 - f);
        ctx.lineTo(-s * 0.1 + i * s * 0.3, -h * 1.1);
        ctx.fill();
      }
    },
    lavaGolem(ctx, s, t, o) {
      const step = Math.sin(t * 4 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 1.0);
      ellipse(ctx, -s * 0.35 + step * 3, -s * 0.15, s * 0.3, s * 0.2, '#5a4440', OUTLINE, 2);
      ellipse(ctx, s * 0.35 - step * 3, -s * 0.15, s * 0.3, s * 0.2, '#5a4440', OUTLINE, 2);
      // 石块身体
      ctx.fillStyle = '#7a5a50';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-s * 0.85, -s * 0.3);
      ctx.lineTo(-s * 0.95, -s * 1.1);
      ctx.lineTo(-s * 0.5, -s * 1.6);
      ctx.lineTo(s * 0.4, -s * 1.65);
      ctx.lineTo(s * 0.9, -s * 1.1);
      ctx.lineTo(s * 0.85, -s * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 熔岩缝
      ctx.strokeStyle = '#ff8a3d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-s * 0.6, -s * 0.5);
      ctx.lineTo(-s * 0.2, -s * 0.8);
      ctx.lineTo(s * 0.1, -s * 0.55);
      ctx.lineTo(s * 0.6, -s * 0.9);
      ctx.stroke();
      ellipse(ctx, -s * 0.3, -s * 1.2, s * 0.13, s * 0.11, '#ffd23f');
      ellipse(ctx, s * 0.2, -s * 1.2, s * 0.13, s * 0.11, '#ffd23f');
    },
    imp(ctx, s, t, o) {
      const flap = Math.sin(t * 16 + (o.seed || 0));
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.7, s * 0.2, '#000');
      ctx.restore();
      ctx.translate(0, Math.sin(t * 5) * 3 - s * 0.3);
      ctx.fillStyle = '#8a2a2a';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(d * s * 0.3, -s * 0.3);
        ctx.lineTo(d * s * 1.2, -s * (0.9 + flap * 0.4));
        ctx.lineTo(d * s * 0.9, -s * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ellipse(ctx, 0, -s * 0.2, s * 0.6, s * 0.6, '#e04848', OUTLINE, 2);
      // 小角
      ctx.fillStyle = '#ffe28a';
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(d * s * 0.25, -s * 0.7);
        ctx.lineTo(d * s * 0.42, -s * 1.1);
        ctx.lineTo(d * s * 0.45, -s * 0.62);
        ctx.fill();
        ctx.stroke();
      }
      // 尖尾巴
      ctx.strokeStyle = '#8a2a2a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s * 0.5, 0);
      ctx.quadraticCurveTo(s * 1.0, s * 0.3, s * 1.1, -s * 0.1);
      ctx.stroke();
      eyes(ctx, -s * 0.1, -s * 0.25, s * 0.34, s * 0.12);
      if (o.attack) ellipse(ctx, -s * 0.8, -s * 0.2, s * 0.25, s * 0.25, '#ffb347', '#ff7a3d', 1.5);
    },
    assassin(ctx, s, t, o) {
      const step = Math.sin(t * 10 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 0.8);
      ellipse(ctx, -s * 0.25 + step * 3, -s * 0.1, s * 0.16, s * 0.1, '#1f1f28');
      ellipse(ctx, s * 0.25 - step * 3, -s * 0.1, s * 0.16, s * 0.1, '#1f1f28');
      ellipse(ctx, 0, -s * 0.7, s * 0.6, s * 0.65, '#2f2f3a', '#111', 2);
      ellipse(ctx, 0, -s * 1.3, s * 0.5, s * 0.45, '#2f2f3a', '#111', 2);
      // 只露出两个白眼睛
      ctx.fillStyle = '#fff';
      ctx.fillRect(-s * 0.45, -s * 1.4, s * 0.7, s * 0.2);
      ellipse(ctx, -s * 0.25, -s * 1.3, s * 0.08, s * 0.06, '#fff');
      ellipse(ctx, s * 0.05, -s * 1.3, s * 0.08, s * 0.06, '#fff');
      ctx.fillStyle = '#2f2f3a';
      ctx.fillRect(-s * 0.45, -s * 1.4, s * 0.7, s * 0.04);
      // 围巾飘带
      ctx.strokeStyle = '#c94b4b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s * 0.35, -s * 1.1);
      ctx.quadraticCurveTo(s * 0.8, -s * (1.0 + Math.sin(t * 8) * 0.1), s * 1.1, -s * 1.2);
      ctx.stroke();
    },
    chariot(ctx, s, t, o) {
      shadow(ctx, 0, 2, s * 1.1);
      const spin = -t * 15;
      for (const wx of [-0.55, 0.55]) {
        ctx.save();
        ctx.translate(wx * s, -s * 0.3);
        ctx.rotate(spin);
        ellipse(ctx, 0, 0, s * 0.3, s * 0.3, '#5b3c2a', OUTLINE, 2);
        ctx.strokeStyle = '#d9b88a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-s * 0.25, 0);
        ctx.lineTo(s * 0.25, 0);
        ctx.moveTo(0, -s * 0.25);
        ctx.lineTo(0, s * 0.25);
        ctx.stroke();
        ctx.restore();
      }
      roundRect(ctx, -s * 0.9, -s * 0.95, s * 1.8, s * 0.55, s * 0.12);
      ctx.fillStyle = '#8a6a4a';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      // 骷髅车夫
      ellipse(ctx, s * 0.2, -s * 1.3, s * 0.36, s * 0.32, '#f2efe6', OUTLINE, 2);
      ellipse(ctx, s * 0.08, -s * 1.32, s * 0.08, s * 0.1, OUTLINE);
      ellipse(ctx, s * 0.3, -s * 1.32, s * 0.08, s * 0.1, OUTLINE);
      ctx.fillStyle = '#c94b4b';
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, -s * 1.55);
      ctx.lineTo(s * 0.2, -s * 1.95);
      ctx.lineTo(s * 0.55, -s * 1.55);
      ctx.fill();
    },
    inkClone(ctx, s, t, o) {
      shadow(ctx, 0, 2, s);
      ctx.globalAlpha = 0.85;
      const h = slimeBody(ctx, s, t, '#3a3050', o);
      ctx.globalAlpha = 1;
      ellipse(ctx, -s * 0.3, -h * 0.6, s * 0.1, s * 0.13, '#fff');
      ellipse(ctx, s * 0.05, -h * 0.6, s * 0.1, s * 0.13, '#fff');
    },
    rockGolem(ctx, s, t, o) {
      const ai = o.ai || {};
      const shake = ai.warn > 0 ? Math.sin(t * 60) * 3 : 0;
      ctx.translate(shake, 0);
      S.drawers.lavaGolem(ctx, s, t, o);
      // 憨厚的表情
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(-s * 0.05, -s * 0.95, s * 0.18, 0.2, Math.PI - 0.2);
      ctx.stroke();
      blush(ctx, -s * 0.05, -s * 0.95, s * 0.8, s * 0.09);
      if (ai.warn > 0) {
        ctx.fillStyle = '#ff5050';
        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('!', 0, -s * 1.9);
      }
    },
    // ---------- 第六章 · 云端王国（设计书 33.6） ----------
    cloudSheep(ctx, s, t, o) {
      const woolLeft = o.wool === null || o.wool === undefined ? 1 : o.wool;
      const sheared = woolLeft <= 0;
      const step = Math.sin(t * (sheared ? 20 : 8) + (o.seed || 0));
      shadow(ctx, 0, 2, s * 0.9);
      // 小腿
      ctx.strokeStyle = '#3a3040';
      ctx.lineWidth = 3;
      for (const [lx, ph] of [[-0.45, 1], [-0.15, -1], [0.2, 1], [0.45, -1]]) {
        ctx.beginPath();
        ctx.moveTo(s * lx, -s * 0.35);
        ctx.lineTo(s * lx + step * ph * 3, 0);
        ctx.stroke();
      }
      if (sheared) {
        // 剃光毛：粉色瘦羊
        ellipse(ctx, 0, -s * 0.55, s * 0.62, s * 0.36, '#ffc4d6', OUTLINE, 2);
      } else {
        // 一团一团的羊毛，越少越小
        const k = 0.55 + woolLeft * 0.45;
        for (const [bx, by, br] of [[-0.45, -0.55, 0.38], [0, -0.75, 0.45], [0.42, -0.55, 0.36], [-0.15, -0.45, 0.4], [0.2, -0.42, 0.38]]) {
          ellipse(ctx, s * bx * k, s * by, s * br * k, s * br * k * 0.9, '#f4f6fb', '#b8c4d6', 1.6);
        }
      }
      // 小黑脸
      ctx.save();
      ctx.translate(-s * 0.72, -s * 0.66);
      ellipse(ctx, 0, 0, s * 0.26, s * 0.3, '#3a3040', OUTLINE, 1.5);
      ellipse(ctx, -s * 0.06, -s * 0.04, s * 0.06, s * 0.07, '#fff');
      ellipse(ctx, -s * 0.07, -s * 0.03, s * 0.03, s * 0.035, '#000');
      ellipse(ctx, s * 0.18, -s * 0.2, s * 0.12, s * 0.06, '#3a3040');
      ctx.restore();
    },
    kite(ctx, s, t, o) {
      const sway = Math.sin(t * 4 + (o.seed || 0));
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.7, s * 0.18, '#000');
      ctx.restore();
      ctx.translate(0, Math.sin(t * 5) * 4 - s * 0.4);
      ctx.rotate(sway * 0.15);
      // 尾巴
      ctx.strokeStyle = '#7a5aa8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.9);
      for (let i = 1; i <= 4; i++) ctx.quadraticCurveTo(s * 0.4 * (i % 2 ? 1 : -1) + sway * 4, s * (0.9 + i * 0.25), s * 0.25 * i, s * (0.9 + i * 0.35));
      ctx.stroke();
      for (let i = 1; i <= 3; i++) {
        ctx.fillStyle = ['#ffd23f', '#7ab8ff', '#7fd67a'][i - 1];
        ctx.beginPath();
        ctx.arc(s * 0.25 * i, s * (0.9 + i * 0.35), s * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
      // 菱形风筝
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.95);
      ctx.lineTo(s * 0.7, 0);
      ctx.lineTo(0, s * 0.95);
      ctx.lineTo(-s * 0.7, 0);
      ctx.closePath();
      ctx.fillStyle = '#ff7a9a';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffc4d6';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.95);
      ctx.lineTo(s * 0.7, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,40,30,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.95);
      ctx.lineTo(0, s * 0.95);
      ctx.moveTo(-s * 0.7, 0);
      ctx.lineTo(s * 0.7, 0);
      ctx.stroke();
      eyes(ctx, -s * 0.05, -s * 0.18, s * 0.34, s * 0.11);
    },
    thunderBall(ctx, s, t, o) {
      const roll = t * 6 + (o.seed || 0);
      shadow(ctx, 0, 2, s * 0.8);
      ctx.translate(0, -s * 0.8 - Math.abs(Math.sin(roll)) * 3);
      // 小闪电
      ctx.strokeStyle = '#fff6b0';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = roll * 0.7 + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * s * 0.9, Math.sin(a) * s * 0.9);
        ctx.lineTo(Math.cos(a + 0.2) * s * 1.15, Math.sin(a + 0.2) * s * 1.15);
        ctx.lineTo(Math.cos(a + 0.1) * s * 1.3, Math.sin(a + 0.1) * s * 1.3);
        ctx.stroke();
      }
      const g = ctx.createRadialGradient(-s * 0.3, -s * 0.3, s * 0.1, 0, 0, s);
      g.addColorStop(0, '#fff6b0');
      g.addColorStop(1, '#ffc21f');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      // 皱眉
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, -s * 0.35);
      ctx.lineTo(-s * 0.12, -s * 0.22);
      ctx.moveTo(s * 0.35, -s * 0.35);
      ctx.lineTo(s * 0.05, -s * 0.22);
      ctx.stroke();
      eyes(ctx, -s * 0.05, -s * 0.05, s * 0.4, s * 0.12);
    },
    rainbowBird(ctx, s, t, o) {
      const flap = Math.sin(t * 16 + (o.seed || 0));
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.7, s * 0.18, '#000');
      ctx.restore();
      ctx.translate(0, Math.sin(t * 6) * 3 - s * 0.4);
      // 彩虹尾巴
      const cols = ['#ff7a7a', '#ffb347', '#ffe066', '#7fd67a', '#7ab8ff'];
      cols.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.ellipse(s * (0.7 + i * 0.05), s * (-0.2 + i * 0.12), s * 0.55, s * 0.12, 0.35 + i * 0.12, 0, Math.PI * 2);
        ctx.fill();
      });
      ellipse(ctx, 0, 0, s * 0.62, s * 0.5, '#7ad0ff', OUTLINE, 2);
      // 翅膀
      ctx.fillStyle = '#b8e6ff';
      ctx.beginPath();
      ctx.ellipse(s * 0.1, -s * 0.2, s * 0.5, s * 0.2, -0.6 - flap * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // 嘴和眼睛
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-s * 0.58, -s * 0.05);
      ctx.lineTo(-s * 0.85, s * 0.03);
      ctx.lineTo(-s * 0.58, s * 0.12);
      ctx.fill();
      eyes(ctx, -s * 0.28, -s * 0.12, s * 0.22, s * 0.1);
      // 治疗光点
      ctx.fillStyle = 'rgba(120,255,160,0.8)';
      ctx.fillRect(-s * 0.06, -s * 0.95 - (t * 20) % 8, s * 0.12, s * 0.36);
      ctx.fillRect(-s * 0.18, -s * 0.83 - (t * 20) % 8, s * 0.36, s * 0.12);
    },
    balloon(ctx, s, t, o) {
      ctx.save();
      ctx.globalAlpha = 0.12;
      ellipse(ctx, 0, 34, s * 0.7, s * 0.18, '#000');
      ctx.restore();
      ctx.translate(0, Math.sin(t * 2 + (o.seed || 0)) * 3 - s * 0.2);
      // 吊篮和绳子
      ctx.strokeStyle = '#5b3c2a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-s * 0.4, -s * 0.5);
      ctx.lineTo(-s * 0.25, s * 0.1);
      ctx.moveTo(s * 0.4, -s * 0.5);
      ctx.lineTo(s * 0.25, s * 0.1);
      ctx.stroke();
      // 篮子里探出哥布林的头
      ellipse(ctx, 0, s * 0.05, s * 0.2, s * 0.16, '#7cae5b', OUTLINE, 1.5);
      ellipse(ctx, -s * 0.06, s * 0.02, s * 0.04, s * 0.05, '#fff');
      roundRect(ctx, -s * 0.3, s * 0.1, s * 0.6, s * 0.3, 4);
      ctx.fillStyle = '#a07a52';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
      // 条纹气球
      ctx.save();
      ctx.translate(0, -s * 1.05);
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.8, s * 0.75, 0, 0, Math.PI * 2);
      ctx.clip();
      const cols = ['#ff9f2e', '#fff3dc', '#e04848', '#fff3dc', '#ff9f2e'];
      cols.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.fillRect(-s * 0.8 + i * s * 0.32, -s * 0.8, s * 0.33, s * 1.6);
      });
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(0, -s * 1.05, s * 0.8, s * 0.75, 0, 0, Math.PI * 2);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ellipse(ctx, -s * 0.35, -s * 1.35, s * 0.14, s * 0.1, 'rgba(255,255,255,0.7)');
    },
    windGiant(ctx, s, t, o) {
      const ai = o.ai || {};
      const spin = t * (ai.mode === 'warn' ? 14 : ai.phase === 2 ? 6 : 3);
      const step = Math.sin(t * 4 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 1.1);
      // 石头身体
      ctx.fillStyle = '#9aa8b8';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      for (const d of [-1, 1]) {
        roundRect(ctx, d * s * 0.35 - s * 0.18, -s * 0.45 + (d * step * s) / 30, s * 0.36, s * 0.45, 6);
        ctx.fill();
        ctx.stroke();
      }
      roundRect(ctx, -s * 0.7, -s * 1.45, s * 1.4, s * 1.05, s * 0.3);
      ctx.fill();
      ctx.stroke();
      ellipse(ctx, -s * 0.3, -s * 1.1, s * 0.12, s * 0.08, '#7a8898');
      ellipse(ctx, s * 0.32, -s * 0.75, s * 0.1, s * 0.07, '#7a8898');
      // 脸
      eyes(ctx, -s * 0.05, -s * 1.0, s * 0.42, s * 0.12);
      ctx.beginPath();
      ctx.arc(-s * 0.05, -s * 0.75, s * 0.14, 0, Math.PI);
      ctx.stroke();
      // 风车脑袋
      ctx.save();
      ctx.translate(0, -s * 1.6);
      ctx.rotate(spin);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(s * 0.18, -s * 0.15);
        ctx.lineTo(s * 0.95, -s * 0.22);
        ctx.lineTo(s * 0.95, s * 0.05);
        ctx.closePath();
        ctx.fillStyle = i % 2 ? '#fff3dc' : '#ff8ab4';
        ctx.fill();
        ctx.stroke();
      }
      ellipse(ctx, 0, 0, s * 0.14, s * 0.14, '#ffd23f', OUTLINE, 2);
      ctx.restore();
      if (ai.mode === 'warn') {
        // 风的线条
        ctx.strokeStyle = 'rgba(122,184,255,0.8)';
        ctx.lineWidth = 3;
        for (let i = 0; i < 4; i++) {
          const y = -s * (0.4 + i * 0.4);
          const x0 = -s * 1.2 - ((t * 300 + i * 40) % 120);
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x0 - s * 0.8, y);
          ctx.stroke();
        }
      }
    },
    thunderKing(ctx, s, t, o) {
      const ai = o.ai || {};
      const angry = ai.phase >= 2;
      const pulse = 1 + Math.sin(t * 3) * 0.03;
      ctx.save();
      ctx.globalAlpha = 0.15;
      ellipse(ctx, 0, 6, s * 1.4, s * 0.25, '#000');
      ctx.restore();
      ctx.translate(0, -s * 1.3 + Math.sin(t * 2) * 4);
      ctx.scale(pulse, pulse);
      // 闪电（蓄力时更多）
      const n = ai.mode === 'warn' ? 5 : 2;
      ctx.strokeStyle = '#fff36b';
      ctx.lineWidth = 3;
      for (let i = 0; i < n; i++) {
        const bx = -s + ((i * 0.53 + Math.floor(t * 8) * 0.37) % 1) * s * 2;
        ctx.beginPath();
        ctx.moveTo(bx, s * 0.4);
        ctx.lineTo(bx - 8, s * 0.8);
        ctx.lineTo(bx + 4, s * 0.85);
        ctx.lineTo(bx - 6, s * 1.25);
        ctx.stroke();
      }
      // 云团
      const body = angry ? '#4a5266' : '#6a7488';
      for (const [cx, cy, r] of [[-0.7, 0.05, 0.55], [-0.2, -0.35, 0.7], [0.45, -0.25, 0.62], [0.85, 0.12, 0.45], [0, 0.2, 0.65]]) {
        ellipse(ctx, s * cx, s * cy, s * r, s * r * 0.8, body, OUTLINE, 2.5);
      }
      for (const [cx, cy, r] of [[-0.7, 0.05, 0.45], [-0.2, -0.35, 0.6], [0.45, -0.25, 0.52], [0.85, 0.12, 0.35], [0, 0.2, 0.55]]) {
        ellipse(ctx, s * cx, s * cy, s * r, s * r * 0.8, body);
      }
      // 生气的眉毛和眼睛
      ctx.strokeStyle = '#1a1a24';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, -s * 0.3);
      ctx.lineTo(-s * 0.12, -s * 0.15);
      ctx.moveTo(s * 0.4, -s * 0.3);
      ctx.lineTo(s * 0.02, -s * 0.15);
      ctx.stroke();
      ellipse(ctx, -s * 0.28, -s * 0.02, s * 0.11, s * 0.13, '#fff');
      ellipse(ctx, s * 0.18, -s * 0.02, s * 0.11, s * 0.13, '#fff');
      ellipse(ctx, -s * 0.26, 0, s * 0.05, s * 0.06, '#000');
      ellipse(ctx, s * 0.2, 0, s * 0.05, s * 0.06, '#000');
      ctx.beginPath();
      ctx.arc(-s * 0.05, s * 0.32, s * 0.14, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    },
    // ---------- 第七章 · 珊瑚海湾（设计书 52.6） ----------
    hermitCrab(ctx, s, t, o) {
      const hide = !!o.shellIn;
      const step = hide ? 0 : Math.sin(t * 10 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 0.85);
      if (!hide) {
        // 小腿
        ctx.strokeStyle = '#c84a3a';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        for (const [lx, ph] of [[-0.55, 1], [-0.3, -1], [-0.05, 1]]) {
          ctx.beginPath();
          ctx.moveTo(s * lx, -s * 0.3);
          ctx.lineTo(s * lx - s * 0.12 + step * ph * 2, 0);
          ctx.stroke();
        }
        // 身体和大钳子
        ellipse(ctx, -s * 0.35, -s * 0.4, s * 0.42, s * 0.3, '#ff7a5a', OUTLINE, 2);
        const snap = o.attack ? Math.abs(Math.sin(t * 10)) * 0.3 : 0;
        for (const cy of [-0.55, -0.25]) {
          ctx.save();
          ctx.translate(-s * 0.85, s * cy);
          ctx.rotate(-snap);
          ellipse(ctx, 0, 0, s * 0.2, s * 0.14, '#ff6a4a', OUTLINE, 1.6);
          ctx.restore();
        }
        // 眼睛长在小柄上
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 1.6;
        for (const ex of [-0.5, -0.32]) {
          ctx.beginPath();
          ctx.moveTo(s * ex, -s * 0.6);
          ctx.lineTo(s * ex - s * 0.04, -s * 0.92);
          ctx.stroke();
          ellipse(ctx, s * ex - s * 0.04, -s * 0.96, s * 0.08, s * 0.09, '#fff', OUTLINE, 1.2);
          ellipse(ctx, s * ex - s * 0.07, -s * 0.95, s * 0.04, s * 0.05, '#000');
        }
      }
      // 螺旋贝壳
      const shake = hide ? Math.sin(t * 30) * 1.5 : 0;
      ctx.save();
      ctx.translate(s * 0.2 + shake, -s * 0.62);
      const k = hide ? 1.1 : 1;
      ellipse(ctx, 0, 0, s * 0.62 * k, s * 0.55 * k, '#f2d2a8', OUTLINE, 2);
      ctx.strokeStyle = '#c9925a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let a = 0; a < 9; a++) {
        const r = s * 0.5 * k * (1 - a / 10);
        const ang = a * 0.9;
        ctx.lineTo(Math.cos(ang) * r * 0.9, Math.sin(ang) * r * 0.8);
      }
      ctx.stroke();
      ellipse(ctx, -s * 0.05, -s * 0.05, s * 0.1, s * 0.08, '#e8b880');
      ctx.restore();
      if (hide) {
        // 壳里探出两只小眼睛
        ellipse(ctx, -s * 0.38, -s * 0.5, s * 0.07, s * 0.08, '#fff', OUTLINE, 1);
        ellipse(ctx, -s * 0.22, -s * 0.52, s * 0.07, s * 0.08, '#fff', OUTLINE, 1);
        ellipse(ctx, -s * 0.4, -s * 0.49, s * 0.035, s * 0.04, '#000');
        ellipse(ctx, -s * 0.24, -s * 0.51, s * 0.035, s * 0.04, '#000');
      }
    },
    turtle(ctx, s, t, o) {
      const step = Math.sin(t * 5 + (o.seed || 0));
      shadow(ctx, 0, 2, s * 1.05);
      // 四只脚
      for (const [fx, ph] of [[-0.55, 1], [-0.2, -1], [0.25, 1], [0.6, -1]]) ellipse(ctx, s * fx + step * ph * 2, -s * 0.1, s * 0.16, s * 0.12, '#7cc47a', OUTLINE, 1.6);
      // 头
      ellipse(ctx, -s * 0.95, -s * 0.42 + step, s * 0.28, s * 0.24, '#7cc47a', OUTLINE, 2);
      ellipse(ctx, -s * 1.02, -s * 0.48 + step, s * 0.06, s * 0.07, '#000');
      ellipse(ctx, -s * 1.04, -s * 0.5 + step, s * 0.025, s * 0.025, '#fff');
      // 壳
      ctx.beginPath();
      ctx.moveTo(-s * 0.8, -s * 0.25);
      ctx.bezierCurveTo(-s * 0.8, -s * 1.35, s * 0.85, -s * 1.35, s * 0.85, -s * 0.25);
      ctx.closePath();
      ctx.fillStyle = '#3f8a52';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // 六边形花纹
      ctx.strokeStyle = '#8fd17a';
      ctx.lineWidth = 1.8;
      for (const [hx, hy, hr] of [[0, -0.75, 0.22], [-0.45, -0.5, 0.17], [0.45, -0.5, 0.17]]) {
        ctx.beginPath();
        for (let a = 0; a < 6; a++) ctx.lineTo(s * hx + Math.cos((a * Math.PI) / 3) * s * hr, s * hy + Math.sin((a * Math.PI) / 3) * s * hr);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.fillStyle = '#c9a24a';
      roundRect(ctx, -s * 0.85, -s * 0.32, s * 1.7, s * 0.14, s * 0.07);
      ctx.fill();
    },
    flyingFish(ctx, s, t, o) {
      const flap = Math.sin(t * (o.leap ? 30 : 10) + (o.seed || 0));
      if (!o.leap) shadow(ctx, 0, 2, s * 0.8);
      ctx.save();
      ctx.translate(0, -s * 0.7);
      if (o.leap) ctx.rotate(-0.3 + o.leap * 0.6);
      // 尾巴
      ctx.fillStyle = '#2a78c0';
      ctx.beginPath();
      ctx.moveTo(s * 0.55, 0);
      ctx.lineTo(s * 1.05, -s * 0.38);
      ctx.lineTo(s * 0.95, 0);
      ctx.lineTo(s * 1.05, s * 0.38);
      ctx.closePath();
      ctx.fill();
      // 透明的胸鳍翅膀
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = '#bfe8ff';
      ctx.beginPath();
      ctx.moveTo(-s * 0.1, -s * 0.1);
      ctx.lineTo(s * 0.45, -s * (0.7 + flap * 0.25));
      ctx.lineTo(s * 0.35, -s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ellipse(ctx, 0, 0, s * 0.65, s * 0.34, '#4aa8e8', OUTLINE, 2);
      ellipse(ctx, -s * 0.05, s * 0.12, s * 0.45, s * 0.14, '#cfeaff');
      ellipse(ctx, -s * 0.38, -s * 0.06, s * 0.1, s * 0.11, '#fff', OUTLINE, 1.2);
      ellipse(ctx, -s * 0.42, -s * 0.05, s * 0.05, s * 0.06, '#000');
      ctx.restore();
    },
    urchin(ctx, s, t, o) {
      const roll = t * 2 + (o.seed || 0);
      shadow(ctx, 0, 2, s * 0.8);
      ctx.save();
      ctx.translate(0, -s * 0.75 - Math.abs(Math.sin(roll * 2)) * 1.5);
      ctx.strokeStyle = '#5a3a8a';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const a = roll * 0.3 + (i * Math.PI * 2) / 14;
        const len = i % 2 ? 1.05 : 1.2;
        ctx.moveTo(Math.cos(a) * s * 0.55, Math.sin(a) * s * 0.55);
        ctx.lineTo(Math.cos(a) * s * len, Math.sin(a) * s * len);
      }
      ctx.stroke();
      ellipse(ctx, 0, 0, s * 0.62, s * 0.6, '#8a5ac8', OUTLINE, 2);
      ellipse(ctx, -s * 0.18, -s * 0.2, s * 0.18, s * 0.12, '#b48aff');
      eyes(ctx, -s * 0.1, 0, s * 0.3, s * 0.11);
      ctx.restore();
    },
    seahorse(ctx, s, t, o) {
      const bob = Math.sin(t * 3 + (o.seed || 0)) * 3;
      shadow(ctx, 0, 2, s * 0.6);
      ctx.save();
      ctx.translate(0, bob);
      // 卷尾巴
      ctx.strokeStyle = '#e8a82a';
      ctx.lineWidth = s * 0.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(s * 0.12, -s * 0.35, s * 0.22, -Math.PI * 0.5, Math.PI * 1.2);
      ctx.stroke();
      // 身体
      ellipse(ctx, s * 0.05, -s * 0.9, s * 0.34, s * 0.5, '#ffc83f', OUTLINE, 2);
      ellipse(ctx, -s * 0.08, -s * 0.85, s * 0.16, s * 0.34, '#fff0b0');
      // 背鳍
      ctx.fillStyle = '#ffe28a';
      ctx.beginPath();
      ctx.moveTo(s * 0.35, -s * 1.1);
      ctx.quadraticCurveTo(s * 0.7 + Math.sin(t * 12) * 2, -s * 0.9, s * 0.36, -s * 0.7);
      ctx.fill();
      // 头和长嘴
      ellipse(ctx, -s * 0.05, -s * 1.48, s * 0.32, s * 0.28, '#ffc83f', OUTLINE, 2);
      ellipse(ctx, -s * 0.42, -s * 1.42, s * 0.22, s * 0.09, '#ffc83f', OUTLINE, 1.6);
      ellipse(ctx, -s * 0.08, -s * 1.52, s * 0.08, s * 0.09, '#fff', OUTLINE, 1.2);
      ellipse(ctx, -s * 0.11, -s * 1.51, s * 0.04, s * 0.05, '#000');
      ctx.restore();
      // 嘴边冒出的泡泡
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.8 + i / 3 + (o.seed || 0) * 0.13) % 1;
        ctx.globalAlpha = 1 - ph;
        ellipse(ctx, -s * 0.7 - ph * s * 0.2, -s * 1.45 - ph * s * 1.2, s * (0.06 + ph * 0.08), s * (0.06 + ph * 0.08), null, '#7ad0ff', 1.5);
      }
      ctx.globalAlpha = 1;
    },
    tentacle(ctx, s, t, o) {
      const sway = Math.sin(t * 2.5 + (o.seed || 0)) * s * 0.35;
      const slap = o.attack ? Math.max(0, Math.sin(t * 3)) : 0;
      S.ellipse(ctx, 0, 0, s * 0.9, s * 0.25, '#d9c08a', 'rgba(140,110,60,0.6)', 1.5);
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, 0);
      ctx.quadraticCurveTo(-s * 0.5 + sway, -s * 1.3, -s * 0.3 + sway - slap * s * 0.5, -s * 2.4);
      ctx.quadraticCurveTo(-s * 0.05 + sway, -s * 2.5, s * 0.05 + sway, -s * 2.2);
      ctx.quadraticCurveTo(s * 0.2 + sway * 0.6, -s * 1.2, s * 0.45, 0);
      ctx.closePath();
      ctx.fillStyle = '#c0508a';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      // 吸盘
      for (let i = 0; i < 4; i++) {
        const k = i / 4;
        ellipse(ctx, -s * 0.28 + sway * k * 0.9, -s * (0.35 + k * 1.6), s * (0.12 - k * 0.02), s * (0.09 - k * 0.015), '#ffb3d1', '#9a3a6a', 1);
      }
    },
    pearlClam(ctx, s, t, o) {
      const ai = o.ai || {};
      const open = !!ai.open;
      const ang = open ? 0.55 + Math.sin(t * 4) * 0.04 : 0.04;
      shadow(ctx, 0, 2, s * 1.3);
      // 下壳
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.45, s * 1.15, s * 0.5, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = '#ff8ab4';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      if (open) {
        // 发光的珍珠
        ctx.save();
        ctx.globalAlpha = 0.35 + Math.sin(t * 6) * 0.1;
        ellipse(ctx, -s * 0.15, -s * 0.62, s * 0.45, s * 0.42, '#fff6c8');
        ctx.restore();
        const g = ctx.createRadialGradient(-s * 0.25, -s * 0.72, s * 0.04, -s * 0.15, -s * 0.62, s * 0.3);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(1, '#f4d4ec');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(-s * 0.15, -s * 0.62, s * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c9a0c0';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      // 上壳（从右边的铰链处打开）
      ctx.save();
      ctx.translate(s * 1.05, -s * 0.45);
      ctx.rotate(ang);
      ctx.translate(-s * 1.05, s * 0.45);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.45, s * 1.15, s * 0.85, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = '#ffb3d1';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200,80,130,0.6)';
      ctx.lineWidth = 2;
      for (let i = 1; i < 6; i++) {
        const a = Math.PI + (i * Math.PI) / 6;
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.45);
        ctx.lineTo(Math.cos(a) * s * 1.1, -s * 0.45 + Math.sin(a) * s * 0.8);
        ctx.stroke();
      }
      // 脸
      eyes(ctx, -s * 0.35, -s * 0.85, s * 0.42, s * 0.14);
      blush(ctx, -s * 0.35, -s * 0.62, s * 0.7, s * 0.1);
      ctx.restore();
    },
    octoKing(ctx, s, t, o) {
      const ai = o.ai || {};
      const angry = ai.phase >= 3;
      shadow(ctx, 0, 2, s * 1.4);
      // 腿
      ctx.strokeStyle = '#9a3a78';
      ctx.lineWidth = s * 0.26;
      ctx.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const x0 = -s * 0.8 + i * s * 0.4;
        const w = Math.sin(t * 3 + i) * s * 0.2;
        ctx.beginPath();
        ctx.moveTo(x0, -s * 0.6);
        ctx.quadraticCurveTo(x0 + w, -s * 0.25, x0 + w * 1.6 - s * 0.15, -s * 0.05);
        ctx.stroke();
      }
      // 大脑袋
      const g = ctx.createRadialGradient(-s * 0.35, -s * 1.7, s * 0.1, 0, -s * 1.3, s * 1.1);
      g.addColorStop(0, '#e48ac0');
      g.addColorStop(1, '#a03a7a');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, -s * 1.3, s * 1.0, s * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      for (const [px, py, pr] of [[0.45, -1.75, 0.13], [0.62, -1.35, 0.09], [-0.55, -1.75, 0.08]]) ellipse(ctx, s * px, s * py, s * pr, s * pr * 0.8, 'rgba(255,200,230,0.7)');
      // 眼睛和嘴
      eyes(ctx, -s * 0.2, -s * 1.2, s * 0.6, s * 0.2);
      if (angry) {
        ctx.strokeStyle = '#3a1030';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-s * 0.65, -s * 1.55);
        ctx.lineTo(-s * 0.3, -s * 1.42);
        ctx.moveTo(s * 0.3, -s * 1.55);
        ctx.lineTo(-s * 0.05, -s * 1.42);
        ctx.stroke();
      }
      ellipse(ctx, -s * 0.2, -s * 0.78, s * 0.12, s * (angry ? 0.06 : 0.1), '#5a1a4a');
      // 小王冠
      ctx.fillStyle = '#ffd23f';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.35, -s * 2.12);
      ctx.lineTo(-s * 0.35, -s * 2.45);
      ctx.lineTo(-s * 0.18, -s * 2.28);
      ctx.lineTo(0, -s * 2.5);
      ctx.lineTo(s * 0.18, -s * 2.28);
      ctx.lineTo(s * 0.35, -s * 2.45);
      ctx.lineTo(s * 0.35, -s * 2.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    },
    inkBoss(ctx, s, t, o) {
      const ai = o.ai || {};
      const big = ai.big ? 1.6 : 1;
      const pulse = 1 + Math.sin(t * 3) * 0.04;
      shadow(ctx, 0, 2, s * big);
      ctx.save();
      ctx.scale(big * pulse, big * (2 - pulse));
      // 墨团
      ctx.beginPath();
      ctx.moveTo(-s, 0);
      ctx.bezierCurveTo(-s * 1.15, -s * 1.7, s * 1.15, -s * 1.7, s, 0);
      for (let i = 0; i < 5; i++) {
        const x0 = s - (i + 1) * s * 0.4;
        ctx.quadraticCurveTo(x0 + s * 0.2, s * (0.18 + Math.sin(t * 6 + i) * 0.06), x0, 0);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(-s * 0.3, -s * 0.9, s * 0.1, 0, -s * 0.6, s * 1.2);
      g.addColorStop(0, '#4a4060');
      g.addColorStop(1, '#1a1426');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#7a5aa8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // 两个白点眼睛
      const look = Math.sin(t * 0.7) * s * 0.05;
      ellipse(ctx, -s * 0.35 + look, -s * 0.75, s * 0.13, s * 0.16, '#fff');
      ellipse(ctx, s * 0.12 + look, -s * 0.75, s * 0.13, s * 0.16, '#fff');
      if (ai.big) {
        // 魔王形态：小角和怒眉
        ctx.fillStyle = '#7a5aa8';
        for (const d of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(d * s * 0.4, -s * 1.15);
          ctx.lineTo(d * s * 0.6, -s * 1.6);
          ctx.lineTo(d * s * 0.7, -s * 1.1);
          ctx.fill();
        }
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-s * 0.55, -s * 1.0);
        ctx.lineTo(-s * 0.2, -s * 0.9);
        ctx.moveTo(s * 0.32, -s * 1.0);
        ctx.lineTo(0, -s * 0.9);
        ctx.stroke();
      }
      ctx.restore();
      if (ai.mode === 'warn') {
        ctx.save();
        ctx.globalAlpha = 0.5 + Math.sin(t * 20) * 0.3;
        ellipse(ctx, 0, -s * big * 0.8, s * big * 1.4, s * big * 1.2, null, '#c58cff', 5);
        ctx.restore();
      }
    },
  };

  function pumpkinHead(ctx, x, y, r, t) {
    ctx.save();
    ctx.translate(x, y);
    for (const dx of [-0.45, 0.45]) ellipse(ctx, dx * r, 0, r * 0.6, r * 0.85, '#e8781a', OUTLINE, 2);
    ellipse(ctx, 0, 0, r * 0.65, r * 0.9, '#f08a24', OUTLINE, 2);
    ctx.fillStyle = '#5b8a3a';
    ctx.fillRect(-r * 0.08, -r * 1.1, r * 0.16, r * 0.3);
    const glow = 0.7 + Math.sin(t * 6) * 0.3;
    ctx.fillStyle = `rgba(255,230,90,${glow})`;
    for (const dx of [-0.35, 0.25]) {
      ctx.beginPath();
      ctx.moveTo(dx * r - r * 0.13, -r * 0.1);
      ctx.lineTo(dx * r, -r * 0.35);
      ctx.lineTo(dx * r + r * 0.13, -r * 0.1);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, r * 0.25);
    ctx.lineTo(-r * 0.2, r * 0.4);
    ctx.lineTo(0, r * 0.28);
    ctx.lineTo(r * 0.2, r * 0.4);
    ctx.lineTo(r * 0.4, r * 0.25);
    ctx.lineTo(0, r * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function goblinBody(ctx, s, t, o, color, shield) {
    const step = Math.sin(t * 8 + (o.seed || 0));
    shadow(ctx, 0, 2, s * 0.8);
    ellipse(ctx, -s * 0.25 + step * 3, -s * 0.1, s * 0.18, s * 0.12, '#5b3c2a');
    ellipse(ctx, s * 0.25 - step * 3, -s * 0.1, s * 0.18, s * 0.12, '#5b3c2a');
    ellipse(ctx, 0, -s * 0.55, s * 0.55, s * 0.5, '#a0784f', OUTLINE, 2);
    ellipse(ctx, 0, -s * 1.15, s * 0.6, s * 0.52, color, OUTLINE, 2);
    ctx.fillStyle = color;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(d * s * 0.5, -s * 1.25);
      ctx.lineTo(d * s * 1.0, -s * 1.45);
      ctx.lineTo(d * s * 0.55, -s * 1.0);
      ctx.fill();
      ctx.stroke();
    }
    eyes(ctx, -s * 0.12, -s * 1.15, s * 0.45, s * 0.15);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-s * 0.32, -s * 0.9);
    ctx.lineTo(-s * 0.02, -s * 0.92);
    ctx.stroke();
    if (shield) {
      // 木盾在身体前方（左侧）
      const bump = o.attack ? Math.max(0, Math.sin(t * 10)) * 4 : 0;
      ctx.save();
      ctx.translate(-s * 0.72 - bump, -s * 0.7);
      roundRect(ctx, -s * 0.22, -s * 0.55, s * 0.44, s * 1.0, s * 0.18);
      ctx.fillStyle = '#b07a43';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
      ctx.strokeStyle = '#7d5128';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-s * 0.1, -s * 0.5);
      ctx.lineTo(-s * 0.1, s * 0.4);
      ctx.moveTo(s * 0.08, -s * 0.5);
      ctx.lineTo(s * 0.08, s * 0.4);
      ctx.stroke();
      ellipse(ctx, 0, -s * 0.05, s * 0.09, s * 0.09, '#c9c9c9', OUTLINE, 1.2);
      ctx.restore();
    } else {
      // 小长矛
      ctx.strokeStyle = '#7d5128';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, -s * 0.2);
      ctx.lineTo(-s * 1.0, -s * 0.95);
      ctx.stroke();
      ctx.fillStyle = '#d0d0d0';
      ctx.beginPath();
      ctx.moveTo(-s * 1.0, -s * 0.95);
      ctx.lineTo(-s * 1.25, -s * 1.15);
      ctx.lineTo(-s * 0.95, -s * 1.12);
      ctx.fill();
    }
  }

  function crown(ctx, w, color) {
    ctx.beginPath();
    ctx.moveTo(-w / 2, 0);
    ctx.lineTo(-w / 2, -w * 0.45);
    ctx.lineTo(-w / 4, -w * 0.2);
    ctx.lineTo(0, -w * 0.55);
    ctx.lineTo(w / 4, -w * 0.2);
    ctx.lineTo(w / 2, -w * 0.45);
    ctx.lineTo(w / 2, 0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ellipse(ctx, 0, -w * 0.12, w * 0.08, w * 0.08, '#e8524a');
  }
  S.crown = crown;

  // ---------- 英雄：Kael ----------
  // st: { weapon, aimAngle, shotAge, mood: 'idle'|'focus'|'worried'|'win'|'lose', t }
  S.hero = function (ctx, x, y, st) {
    if (TD.creatures && TD.creatures.hero) return TD.creatures.hero(ctx, x, y, st);
    const t = st.t;
    const s = 32;
    // 外观（设计书 30）：颜色 + 头盔小装饰
    const outfit = TD.data.outfitById ? TD.data.outfitById(st.outfit) : null;
    const col = outfit ? outfit.colors : { cape: '#e04848', body: '#5b7bd5', helmTop: '#eef2f7', helmBottom: '#a9b4c2', brim: '#8c97a6', plume: '#ff5a4f', plumeHi: '#ffb3ad', shield: '#c9a24a', shieldHi: '#ffe08a' };
    const extra = outfit && outfit.extra;
    ctx.save();
    ctx.translate(x, y);
    let bob = Math.sin(t * 3) * 1.5;
    if (st.mood === 'win') bob = -Math.abs(Math.sin(t * 7)) * 14;
    if (st.mood === 'worried') ctx.translate(Math.sin(t * 30) * 1.2, 0);
    ctx.translate(0, bob);
    if (st.mood === 'lose') ctx.translate(0, 10);

    // 披风
    const capeWave = Math.sin(t * 5) * 3;
    ctx.beginPath();
    ctx.moveTo(-s * 0.45, -s * 1.15);
    ctx.quadraticCurveTo(-s * 1.1, -s * 0.4 + capeWave, -s * 0.8 + capeWave, s * 0.05);
    ctx.lineTo(s * 0.1, -s * 0.1);
    ctx.closePath();
    // 披风：上亮下暗（设计书 55.3）
    const capeG = ctx.createLinearGradient(0, -s * 1.15, -s * 0.3, s * 0.05);
    capeG.addColorStop(0, lighten(col.cape, 0.2));
    capeG.addColorStop(0.5, col.cape);
    capeG.addColorStop(1, darken(col.cape, 0.45));
    ctx.fillStyle = capeG;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    if (extra === 'stars' || extra === 'ink') {
      // 披风上的星星 / 墨点
      ctx.fillStyle = extra === 'stars' ? '#ffd23f' : '#0e0a18';
      for (const [px, py] of [[-0.7, -0.5], [-0.55, -0.2], [-0.35, -0.75], [-0.25, -0.3]]) {
        if (extra === 'stars') star(ctx, s * px + capeWave * 0.5, s * py, 2.6);
        else ellipse(ctx, s * px + capeWave * 0.5, s * py, 2.6, 2.2, '#0e0a18');
      }
    }
    // 背后小圆盾
    ellipse(ctx, -s * 0.55, -s * 0.65, s * 0.32, s * 0.36, col.shield, OUTLINE, 2);
    ellipse(ctx, -s * 0.55, -s * 0.65, s * 0.12, s * 0.13, col.shieldHi);
    // 身体
    roundRect(ctx, -s * 0.38, -s * 1.0, s * 0.8, s * 0.95, s * 0.3);
    const bodyG = ctx.createLinearGradient(s * 0.4, -s * 1.0, -s * 0.38, -s * 0.05);
    bodyG.addColorStop(0, lighten(col.body, 0.3));
    bodyG.addColorStop(0.5, col.body);
    bodyG.addColorStop(1, darken(col.body, 0.35));
    ctx.fillStyle = bodyG;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8a5a3c';
    ctx.fillRect(-s * 0.38, -s * 0.42, s * 0.8, s * 0.12);
    // 脚
    ellipse(ctx, -s * 0.15, -s * 0.02, s * 0.17, s * 0.1, '#5b3c2a');
    ellipse(ctx, s * 0.2, -s * 0.02, s * 0.17, s * 0.1, '#5b3c2a');

    // 武器（指向目标）
    if (st.mood !== 'lose') {
      ctx.save();
      ctx.translate(s * 0.4, -s * 0.7);
      ctx.rotate(st.aimAngle || 0);
      S.weaponInHand(ctx, st.weapon, s, st.shotAge);
      if (st.ascended) {
        // 进阶武器：金色光点
        ctx.fillStyle = '#ffd23f';
        const tw = 0.6 + Math.sin(t * 8) * 0.4;
        ctx.globalAlpha = tw;
        star(ctx, s * 0.7, -s * 0.35, 5);
        star(ctx, s * 0.3, s * 0.4, 3.5);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    // 头
    ctx.save();
    const headTilt = st.critAge !== undefined && st.critAge < 0.25 ? Math.sin(st.critAge * 60) * 0.12 : 0;
    ctx.translate(0, -s * 1.45);
    ctx.rotate(headTilt);
    const ding = st.hero === 'ding';
    if (ding) {
      // Lyra的两条小辫子（设计书 42.1）
      const sway = Math.sin(t * 5) * 0.12;
      for (const d of [-1, 1]) {
        ctx.save();
        ctx.translate(d * s * 0.62, s * 0.18);
        ctx.rotate(d * (0.5 + sway));
        ellipse(ctx, d * s * 0.12, s * 0.12, s * 0.13, s * 0.24, '#6a4a3a', OUTLINE, 1.5);
        ellipse(ctx, 0, -s * 0.04, s * 0.07, s * 0.06, '#ff8ab4');
        ctx.restore();
      }
    }
    ellipse(ctx, 0, s * 0.12, s * 0.62, s * 0.55, '#ffd9b8', OUTLINE, 2);
    if (ding) {
      // 刘海
      ctx.fillStyle = '#6a4a3a';
      ctx.beginPath();
      ctx.ellipse(-s * 0.12, -s * 0.02, s * 0.42, s * 0.14, 0.15, 0, Math.PI);
      ctx.fill();
    }
    // 表情
    if (st.mood === 'lose') {
      squintEyes(ctx, s * 0.05, s * 0.2, s * 0.5, s * 0.12);
    } else if (st.mood === 'win') {
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.2;
      for (const dx of [-0.2, 0.3]) {
        ctx.beginPath();
        ctx.arc(s * dx, s * 0.24, s * 0.1, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
    } else {
      eyes(ctx, s * 0.05, s * 0.18, s * 0.5, s * 0.14, 1);
    }
    blush(ctx, s * 0.05, s * 0.4, s * 0.75, s * 0.1);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (st.mood === 'focus') {
      ellipse(ctx, s * 0.12, s * 0.48, s * 0.07, s * 0.05, '#c46a5a');
    } else if (st.mood === 'worried' || st.mood === 'lose') {
      ctx.arc(s * 0.1, s * 0.56, s * 0.09, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else {
      ctx.arc(s * 0.1, s * 0.42, s * 0.1, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
    if (st.mood === 'worried') {
      ellipse(ctx, s * 0.62, -s * 0.05, s * 0.07, s * 0.11, '#7fd0ff');
    }
    // 大头盔
    ctx.beginPath();
    ctx.ellipse(0, s * 0.02, s * 0.78, s * 0.62, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(s * 0.82, s * 0.08);
    ctx.lineTo(-s * 0.82, s * 0.08);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -s * 0.6, 0, s * 0.1);
    g.addColorStop(0, col.helmTop);
    g.addColorStop(1, col.helmBottom);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    roundRect(ctx, -s * 0.86, -s * 0.02, s * 1.72, s * 0.16, s * 0.06);
    ctx.fillStyle = col.brim;
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, -s * 0.35, -s * 0.32, s * 0.14, s * 0.08, 'rgba(255,255,255,0.8)');
    if (extra) S.heroExtra(ctx, extra, s, t);
    // 红缨
    const tuft = Math.sin(t * 6) * 0.15;
    ctx.save();
    ctx.translate(0, -s * 0.58);
    ctx.rotate(tuft);
    if (ding) {
      // 小金铃铛代替红缨
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -s * 0.08);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, -s * 0.06);
      ctx.quadraticCurveTo(-s * 0.16, -s * 0.34, 0, -s * 0.34);
      ctx.quadraticCurveTo(s * 0.16, -s * 0.34, s * 0.16, -s * 0.06);
      ctx.closePath();
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
      ctx.stroke();
      ellipse(ctx, 0, -s * 0.05, s * 0.05, s * 0.05, '#c48a10');
      ellipse(ctx, -s * 0.06, -s * 0.24, s * 0.04, s * 0.03, '#fff6c8');
    } else {
      ellipse(ctx, 0, -s * 0.14, s * 0.17, s * 0.17, col.plume, OUTLINE, 1.8);
      ellipse(ctx, -s * 0.05, -s * 0.2, s * 0.05, s * 0.04, col.plumeHi);
    }
    ctx.restore();
    if (st.critAge !== undefined && st.critAge < 0.4) {
      ctx.fillStyle = '#ffd23f';
      for (let i = 0; i < 3; i++) {
        const a = st.critAge * 8 + (i * Math.PI * 2) / 3;
        star(ctx, Math.cos(a) * s * 0.8, -s * 0.5 + Math.sin(a) * s * 0.25, 5);
      }
    }
    ctx.restore();
    ctx.restore();
  };

  // 头盔上的小装饰（坐标系：头盔中心，s = 32）
  S.heroExtra = function (ctx, extra, s, t) {
    ctx.save();
    if (extra === 'leaf') {
      // 四叶草别在头盔侧面
      ctx.translate(s * 0.5, -s * 0.25);
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2 + 0.4);
        ellipse(ctx, 0, -s * 0.09, s * 0.07, s * 0.1, '#5aa845', OUTLINE, 1.2);
        ctx.restore();
      }
    } else if (extra === 'sun') {
      ctx.translate(s * 0.48, -s * 0.22);
      ctx.strokeStyle = '#ff9f2e';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + t;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * s * 0.12, Math.sin(a) * s * 0.12);
        ctx.lineTo(Math.cos(a) * s * 0.18, Math.sin(a) * s * 0.18);
        ctx.stroke();
      }
      ellipse(ctx, 0, 0, s * 0.1, s * 0.1, '#ffd23f', OUTLINE, 1.2);
    } else if (extra === 'mushroom') {
      ctx.translate(s * 0.42, -s * 0.42);
      ctx.fillStyle = '#fff3dc';
      ctx.fillRect(-s * 0.04, -s * 0.02, s * 0.08, s * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.13, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#e04848';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ellipse(ctx, -s * 0.05, -s * 0.06, s * 0.025, s * 0.025, '#fff');
      ellipse(ctx, s * 0.05, -s * 0.04, s * 0.02, s * 0.02, '#fff');
    } else if (extra === 'scarf') {
      // 围巾在下巴下面飘
      const wave = Math.sin(t * 6) * 3;
      ctx.translate(0, s * 0.62);
      roundRect(ctx, -s * 0.45, -s * 0.06, s * 0.9, s * 0.14, s * 0.06);
      ctx.fillStyle = '#e04848';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.4, 0);
      ctx.quadraticCurveTo(-s * 0.75, s * 0.05 + wave, -s * 0.95, s * 0.12 - wave);
      ctx.lineTo(-s * 0.9, s * 0.22 - wave);
      ctx.quadraticCurveTo(-s * 0.7, s * 0.15 + wave, -s * 0.35, s * 0.08);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (extra === 'ink') {
      // 墨墨趴在头盔上
      ctx.translate(-s * 0.3, -s * 0.5);
      const bob = Math.sin(t * 4) * 1.2;
      ellipse(ctx, 0, bob, s * 0.2, s * 0.14, '#2a2438', OUTLINE, 1.2);
      ellipse(ctx, -s * 0.06, bob - s * 0.02, s * 0.03, s * 0.035, '#fff');
      ellipse(ctx, s * 0.06, bob - s * 0.02, s * 0.03, s * 0.035, '#fff');
    } else if (extra === 'stars') {
      ctx.fillStyle = '#ffd23f';
      for (let i = 0; i < 3; i++) {
        const a = t * 1.5 + (i * Math.PI * 2) / 3;
        ctx.globalAlpha = 0.6 + Math.sin(t * 5 + i) * 0.4;
        star(ctx, Math.cos(a) * s * 0.95, -s * 0.3 + Math.sin(a) * s * 0.3, 3.5);
      }
    } else if (extra === 'crown') {
      ctx.translate(s * 0.35, -s * 0.55);
      ctx.rotate(0.25);
      ctx.beginPath();
      ctx.moveTo(-s * 0.16, 0);
      ctx.lineTo(-s * 0.16, -s * 0.12);
      ctx.lineTo(-s * 0.08, -s * 0.05);
      ctx.lineTo(0, -s * 0.16);
      ctx.lineTo(s * 0.08, -s * 0.05);
      ctx.lineTo(s * 0.16, -s * 0.12);
      ctx.lineTo(s * 0.16, 0);
      ctx.closePath();
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ellipse(ctx, 0, -s * 0.04, s * 0.03, s * 0.03, '#e04848');
    } else if (extra === 'anchor') {
      // 小锚别在头盔侧面（设计书 52.7）
      ctx.translate(s * 0.48, -s * 0.28);
      ctx.strokeStyle = '#2a5a9a';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, -s * 0.13, s * 0.04, 0, Math.PI * 2);
      ctx.moveTo(0, -s * 0.09);
      ctx.lineTo(0, s * 0.12);
      ctx.moveTo(-s * 0.08, -s * 0.04);
      ctx.lineTo(s * 0.08, -s * 0.04);
      ctx.moveTo(-s * 0.11, s * 0.04);
      ctx.quadraticCurveTo(-s * 0.08, s * 0.14, 0, s * 0.12);
      ctx.quadraticCurveTo(s * 0.08, s * 0.14, s * 0.11, s * 0.04);
      ctx.stroke();
    }
    ctx.restore();
  };

  S.weaponInHand = function (ctx, weapon, s, shotAge) {
    const pull = shotAge !== undefined && shotAge < 0.12 ? 1 - shotAge / 0.12 : 0;
    ctx.lineCap = 'round';
    if (weapon === 'crossbow') {
      roundRect(ctx, -s * 0.1, -s * 0.1, s * 0.9, s * 0.2, 3);
      ctx.fillStyle = '#8a5a3c';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.strokeStyle = '#5b3c2a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s * 0.6, -s * 0.45);
      ctx.quadraticCurveTo(s * 0.8, 0, s * 0.6, s * 0.45);
      ctx.stroke();
      ctx.strokeStyle = '#eee';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(s * 0.6, -s * 0.45);
      ctx.lineTo(s * 0.35 - pull * 4, 0);
      ctx.lineTo(s * 0.6, s * 0.45);
      ctx.stroke();
    } else if (weapon === 'staff') {
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-s * 0.1, s * 0.15);
      ctx.lineTo(s * 0.75, -s * 0.05);
      ctx.stroke();
      const glow = shotAge !== undefined && shotAge < 0.2 ? 1.6 : 1;
      ellipse(ctx, s * 0.82, -s * 0.06, s * 0.17 * glow, s * 0.17 * glow, '#c58cff', OUTLINE, 1.8);
      ellipse(ctx, s * 0.78, -s * 0.1, s * 0.05, s * 0.05, '#fff');
      ellipse(ctx, s * 0.15, 0, s * 0.13, s * 0.13, '#ffd9b8', OUTLINE, 1.5);
    } else if (weapon === 'orb') {
      const glow = shotAge !== undefined && shotAge < 0.15 ? 1.3 : 1;
      ellipse(ctx, s * 0.55, 0, s * 0.3 * glow, s * 0.3 * glow, '#c9e6ff', '#3d8fd1', 2);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s * 0.45, -s * 0.15);
      ctx.lineTo(s * 0.6, 0);
      ctx.lineTo(s * 0.5, s * 0.02);
      ctx.lineTo(s * 0.65, s * 0.17);
      ctx.stroke();
      ellipse(ctx, s * 0.15, 0, s * 0.13, s * 0.13, '#ffd9b8', OUTLINE, 1.5);
    } else if (weapon === 'cannon') {
      const kick = shotAge !== undefined && shotAge < 0.15 ? (1 - shotAge / 0.15) * 6 : 0;
      roundRect(ctx, -s * 0.2 - kick, -s * 0.2, s * 1.1, s * 0.4, s * 0.15);
      ctx.fillStyle = '#4a4a58';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ellipse(ctx, s * 0.9 - kick, 0, s * 0.08, s * 0.2, '#2a2a33');
      ellipse(ctx, s * 0.05, s * 0.05, s * 0.13, s * 0.13, '#ffd9b8', OUTLINE, 1.5);
    } else if (weapon === 'boomerang') {
      if (shotAge === undefined || shotAge > 0.5) {
        ctx.save();
        ctx.translate(s * 0.4, 0);
        S.boomerang(ctx, s * 0.5, 0);
        ctx.restore();
      }
      ellipse(ctx, s * 0.2, 0, s * 0.14, s * 0.14, '#ffd9b8', OUTLINE, 1.5);
    } else {
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(s * 0.15, 0, s * 0.62, -1.2, 1.2);
      ctx.stroke();
      ctx.strokeStyle = '#f5f5f5';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(s * 0.15 + Math.cos(-1.2) * s * 0.62, Math.sin(-1.2) * s * 0.62);
      ctx.lineTo(s * 0.15 - pull * 8, 0);
      ctx.lineTo(s * 0.15 + Math.cos(1.2) * s * 0.62, Math.sin(1.2) * s * 0.62);
      ctx.stroke();
      ellipse(ctx, s * 0.12, 0, s * 0.13, s * 0.13, '#ffd9b8', OUTLINE, 1.5);
    }
  };

  S.boomerang = function (ctx, size, spin) {
    ctx.save();
    ctx.rotate(spin);
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.2);
    ctx.quadraticCurveTo(0, -size * 0.55, size * 0.15, size * 0.05);
    ctx.quadraticCurveTo(size * 0.1, -size * 0.95, size * 0.35, -size);
    ctx.quadraticCurveTo(size * 0.4, size * 0.35, -size, size * 0.1);
    ctx.closePath();
    ctx.fillStyle = '#e6a34a';
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  };

  function star(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rr = i % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }
  S.star = star;

  // 铜、银、金币图标
  S.coin = function (ctx, x, y, r, kind) {
    const colors = { copper: ['#e39a5a', '#b4692e'], silver: ['#e8edf2', '#9aa6b2'], gold: ['#ffd84a', '#c99a12'] }[kind || 'copper'];
    ellipse(ctx, x, y, r, r, colors[0], colors[1], Math.max(1, r * 0.22));
    ellipse(ctx, x - r * 0.3, y - r * 0.3, r * 0.28, r * 0.2, 'rgba(255,255,255,0.7)');
  };


  // ---------- 图标（技能、道具、补给按钮） ----------
  S.arrowIcon = (...a) => arrowShape(...a);
  S.icon = function (ctx, id, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const k = r / 20;
    ctx.scale(k, k);
    const f = (S.iconOverride && S.iconOverride[id]) || ICONS[id] || (S.moreIcons && S.moreIcons[id]) || ICONS.default;
    f(ctx);
    ctx.restore();
  };

  // 图标里的箭（设计书 276）：和战斗里的箭同一套结构——描边木杆 + 受光细线、渐变钢箭头、两片红色尾羽，按长度缩放
  function arrowShape(ctx, x, y, len, angle, color) {
    const k = len / 26;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const h = len / 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 4 * k + 0.6;
    ctx.beginPath();
    ctx.moveTo(-h, 0);
    ctx.lineTo(h - 3 * k, 0);
    ctx.stroke();
    ctx.strokeStyle = '#a86e44';
    ctx.lineWidth = 2.4 * k + 0.3;
    ctx.stroke();
    const head = color || '#cfd6de';
    const hg = ctx.createLinearGradient(0, -5 * k, 0, 5 * k);
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(0.45, head);
    hg.addColorStop(1, '#6d7480');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(h + 4 * k, 0);
    ctx.lineTo(h - 5 * k, -4.8 * k);
    ctx.lineTo(h - 3 * k, 0);
    ctx.lineTo(h - 5 * k, 4.8 * k);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1;
    ctx.stroke();
    for (const sg of [-1, 1]) {
      ctx.fillStyle = sg < 0 ? '#ff6b5a' : '#c93a3a';
      ctx.beginPath();
      ctx.moveTo(-h + 7 * k, sg * 1 * k);
      ctx.quadraticCurveTo(-h + 3 * k, sg * 5.5 * k, -h - 1.5 * k, sg * 5 * k);
      ctx.lineTo(-h + 1 * k, sg * 1 * k);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    ctx.restore();
  }


  // 玻璃药瓶：body() 画出瓶身路径；液面在 y = level；液体从 c1（上）到 c2（下）
  function potion(ctx, body, level, c1, c2, top, bottom, half) {
    // 瓶身的玻璃（很淡）
    body();
    ctx.fillStyle = 'rgba(210,232,255,0.22)';
    ctx.fill();
    ctx.save();
    body();
    ctx.clip();
    // 药水
    const lg = ctx.createLinearGradient(0, level, 0, bottom);
    lg.addColorStop(0, c1);
    lg.addColorStop(1, c2);
    ctx.fillStyle = lg;
    ctx.fillRect(-30, level, 60, bottom - level + 2);
    // 液面：一条亮线 + 下面一点阴影
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(-30, level, 60, 1.4);
    // 气泡
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (const [bx, by, br] of [[-3, level + 5, 1.4], [2.5, level + 9, 1], [-0.5, level + 12, 0.8]]) {
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    // 底部压暗
    const sg = ctx.createLinearGradient(0, bottom - 6, 0, bottom);
    sg.addColorStop(0, 'rgba(0,0,0,0)');
    sg.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = sg;
    ctx.fillRect(-30, bottom - 6, 60, 6);
    ctx.restore();
    // 玻璃描边 + 左侧一道竖高光 + 右下一点反光
    body();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-half + 2.5, top + 4 > level ? level - 2 : top + 6);
    ctx.lineTo(-half + 2.5, bottom - 6);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(half - 3.5, bottom - 5, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  function cork(ctx, x, y, w, h) {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, '#6e4630');
    g.addColorStop(0.4, '#b07a50');
    g.addColorStop(1, '#5b3a26');
    roundRect(ctx, x, y, w, h, 1.6);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(40,24,14,0.5)';
    ctx.fillRect(x + w * 0.3, y + h * 0.35, 1, 1);
    ctx.fillRect(x + w * 0.65, y + h * 0.6, 1, 1);
  }

  const ICONS = {
    default(ctx) {
      ellipse(ctx, 0, 0, 14, 14, '#ffd23f', OUTLINE, 2);
    },
    drum(ctx) {
      ellipse(ctx, 0, 6, 15, 7, '#c94b4b', OUTLINE, 2);
      ctx.fillStyle = '#e04848';
      ctx.fillRect(-15, -6, 30, 12);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.strokeRect(-15, -6, 30, 12);
      ellipse(ctx, 0, -6, 15, 7, '#fff2dc', OUTLINE, 2);
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-14, -20);
      ctx.lineTo(-3, -9);
      ctx.moveTo(14, -20);
      ctx.lineTo(3, -9);
      ctx.stroke();
    },
    // 修城墙（设计书 277）：三块有立体感的条石（上亮下暗、上沿一道受光边、石面两个凿痕），右上一颗饱满的红心（径向渐变 + 高光）
    repair(ctx) {
      for (const [x, y, tone] of [
        [-15, 2, 0],
        [1, 2, 1],
        [-7, -10, 2],
      ]) {
        const base = ['#cfc8ba', '#c2baab', '#d6cfc2'][tone];
        const g = ctx.createLinearGradient(0, y, 0, y + 11);
        g.addColorStop(0, base);
        g.addColorStop(1, '#8f8676');
        roundRect(ctx, x, y, 15, 11, 1.6);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 2, y + 2);
        ctx.lineTo(x + 13, y + 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(70,60,50,0.4)';
        ctx.fillRect(x + 4 + tone * 2, y + 5, 1.4, 1.2);
        ctx.fillRect(x + 9 - tone, y + 7.5, 1.2, 1.2);
      }
      ctx.beginPath();
      ctx.moveTo(10, -6);
      ctx.bezierCurveTo(10, -14, 20, -14, 18, -6);
      ctx.lineTo(10, 3);
      ctx.lineTo(2, -6);
      ctx.bezierCurveTo(0, -14, 10, -14, 10, -6);
      const hg = ctx.createRadialGradient(7, -10, 0.5, 10, -5, 11);
      hg.addColorStop(0, '#ffb3bd');
      hg.addColorStop(0.45, '#ff5a6e');
      hg.addColorStop(1, '#b8263a');
      ctx.fillStyle = hg;
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ellipse(ctx, 6, -9, 1.8, 1.2, 'rgba(255,255,255,0.85)');
    },
    arrowRain(ctx) {
      for (const [x, y] of [
        [-10, -6],
        [0, 2],
        [10, -6],
        [-5, 10],
        [8, 12],
      ])
        arrowShape(ctx, x, y, 16, Math.PI / 2 + 0.15);
    },
    // 冰霜（设计书 279）：冰晶雪花——淡蓝光晕；深蓝描边 + 从中心白到枝尖冰蓝的渐变主枝 + 一条白色细芯；中心一颗六边形冰晶
    frost(ctx) {
      if (TD.art && TD.art.drawGlow) TD.art.drawGlow(ctx, 0, 0, 21, '#8fd4ff', 0.3);
      const flake = () => {
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI) / 3;
          const c = Math.cos(a);
          const sn = Math.sin(a);
          const P = (x, y) => [x * c - y * sn, x * sn + y * c];
          for (const sg of [-1, 1]) {
            let [x, y] = P(0, sg * 16);
            ctx.moveTo(0, 0);
            ctx.lineTo(x, y);
            [x, y] = P(-5, sg * 12);
            ctx.moveTo(x, y);
            [x, y] = P(0, sg * 7);
            ctx.lineTo(x, y);
            [x, y] = P(5, sg * 12);
            ctx.lineTo(x, y);
          }
        }
      };
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      flake();
      ctx.strokeStyle = '#1f4f86';
      ctx.lineWidth = 5;
      ctx.stroke();
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 17);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.5, '#a6dcff');
      g.addColorStop(1, '#4aa3e6');
      flake();
      ctx.strokeStyle = g;
      ctx.lineWidth = 3;
      ctx.stroke();
      flake();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6;
        ctx.lineTo(Math.cos(a) * 4.6, Math.sin(a) * 4.6);
      }
      ctx.closePath();
      const cg = ctx.createLinearGradient(-4, -4, 4, 4);
      cg.addColorStop(0, '#ffffff');
      cg.addColorStop(1, '#7cc8ff');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = '#1f4f86';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    },
    // 雷击（设计书 277）：闪电带一圈淡黄光晕，本体从亮黄到橙色渐变，左边一道白色高光
    thunder(ctx) {
      if (TD.art && TD.art.drawGlow) TD.art.drawGlow(ctx, 0, 0, 20, '#ffd23f', 0.35);
      const bolt = () => {
        ctx.beginPath();
        ctx.moveTo(4, -18);
        ctx.lineTo(-10, 2);
        ctx.lineTo(-1, 2);
        ctx.lineTo(-5, 18);
        ctx.lineTo(10, -4);
        ctx.lineTo(1, -4);
        ctx.closePath();
      };
      const g = ctx.createLinearGradient(-6, -18, 6, 18);
      g.addColorStop(0, '#fff6b0');
      g.addColorStop(0.45, '#ffd23f');
      g.addColorStop(1, '#f08a1c');
      bolt();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(2.5, -14);
      ctx.lineTo(-6.5, 0);
      ctx.stroke();
    },
    bomb(ctx) {
      ellipse(ctx, -2, 4, 13, 13, '#3b3b48', OUTLINE, 2);
      ellipse(ctx, -6, 0, 4, 3, 'rgba(255,255,255,0.5)');
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(6, -6);
      ctx.quadraticCurveTo(12, -14, 8, -18);
      ctx.stroke();
      ellipse(ctx, 8, -18, 4, 4, '#ffb347');
      ellipse(ctx, 8, -18, 2, 2, '#fff3c4');
    },
    // 修补包（设计书 273）：创可贴有立体感——两端肤色带竖直渐变和透气小孔，中间白色纱布垫有织纹，红十字带暗边
    patch(ctx) {
      ctx.save();
      ctx.rotate(-0.6);
      const bg = ctx.createLinearGradient(0, -7, 0, 7);
      bg.addColorStop(0, '#fde6c8');
      bg.addColorStop(1, '#e0b48a');
      roundRect(ctx, -18, -7, 36, 14, 6.5);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      // 透气孔
      ctx.fillStyle = 'rgba(150,100,60,0.45)';
      for (const x of [-14, -10.5, 10.5, 14]) for (const y of [-2.5, 2.5]) {
        ctx.beginPath();
        ctx.arc(x, y, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      // 纱布垫
      const pg = ctx.createLinearGradient(0, -6, 0, 6);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(1, '#dfe3ea');
      ctx.fillStyle = pg;
      roundRect(ctx, -6.5, -6, 13, 12, 1.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,50,40,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(150,160,175,0.35)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let k = -4; k <= 4; k += 2.6) {
        ctx.moveTo(k, -5.5);
        ctx.lineTo(k, 5.5);
      }
      ctx.stroke();
      // 红十字
      ctx.fillStyle = '#c93a3a';
      ctx.fillRect(-1.6, -4.2, 3.2, 8.4);
      ctx.fillRect(-4.2, -1.6, 8.4, 3.2);
      ctx.fillStyle = '#ff7a6a';
      ctx.fillRect(-1.6, -4.2, 3.2, 1.2);
      ctx.fillRect(-4.2, -1.6, 2.6, 1);
      // 上沿高光
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-15, -5);
      ctx.lineTo(-8, -5);
      ctx.moveTo(8, -5);
      ctx.lineTo(15, -5);
      ctx.stroke();
      ctx.restore();
    },
    // 药瓶重新建模（设计书 272）：原来是一整块颜色填满的瓶子；现在是透明玻璃 + 里面装的药水（液面、气泡），玻璃上一道高光，软木塞有明暗
    haste(ctx) {
      const body = () => {
        ctx.beginPath();
        ctx.moveTo(-4, -14);
        ctx.lineTo(4, -14);
        ctx.lineTo(4, -8);
        ctx.lineTo(12, 6);
        ctx.quadraticCurveTo(14, 16, 0, 16);
        ctx.quadraticCurveTo(-14, 16, -12, 6);
        ctx.lineTo(-4, -8);
        ctx.closePath();
      };
      potion(ctx, body, -1, '#ffe08a', '#ff9a2e', -6, 16, 9.5);
      // 瓶口的一圈玻璃唇 + 软木塞
      roundRect(ctx, -5.5, -15.5, 11, 3, 1.5);
      ctx.fillStyle = 'rgba(235,245,255,0.75)';
      ctx.fill();
      cork(ctx, -4, -21, 8, 6);
    },
    freeze(ctx) {
      const body = () => roundRect(ctx, -11, -10, 22, 26, 7);
      potion(ctx, body, -3, '#e6f7ff', '#5fb4ee', -10, 16, 8);
      ctx.save();
      ctx.globalAlpha = 0.9;
      ICONS.frostMini(ctx);
      ctx.restore();
      cork(ctx, -5, -17, 10, 7);
    },
    frostMini(ctx) {
      ctx.strokeStyle = '#3d8fd1';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(0, 3);
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(0, 7);
        ctx.stroke();
        ctx.restore();
      }
    },
    charm(ctx) {
      ctx.fillStyle = '#5aa845';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
        ellipse(ctx, 0, -8, 6.5, 8, '#6fd36a', OUTLINE, 1.8);
        ctx.restore();
      }
      ctx.strokeStyle = '#3d7a2f';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.quadraticCurveTo(4, 12, 10, 18);
      ctx.stroke();
    },
    // 攻击强化（设计书 275）：原来是一根细箭 + 一个红色"+"字；现在是一支有模型的箭（钢箭头、红色尾羽、受光木杆）斜指右上，
    // 右下角一个金色的上箭头徽章
    arrowUp(ctx) {
      ctx.save();
      ctx.translate(-3, 2);
      ctx.rotate(-Math.PI / 4);
      // 木杆
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(9, 0);
      ctx.stroke();
      ctx.strokeStyle = '#a86e44';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,170,0.8)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-13, -0.8);
      ctx.lineTo(8, -0.8);
      ctx.stroke();
      // 箭头
      const hg = ctx.createLinearGradient(0, -6, 0, 6);
      hg.addColorStop(0, '#ffffff');
      hg.addColorStop(0.5, '#cfd6de');
      hg.addColorStop(1, '#7d8794');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(19, 0);
      ctx.lineTo(7, -6);
      ctx.lineTo(9.5, 0);
      ctx.lineTo(7, 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // 尾羽
      for (const sg of [-1, 1]) {
        ctx.fillStyle = sg < 0 ? '#ff6b5a' : '#c93a3a';
        ctx.beginPath();
        ctx.moveTo(-8, sg * 1.2);
        ctx.quadraticCurveTo(-13, sg * 7, -19, sg * 6.5);
        ctx.lineTo(-16, sg * 1.2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();
      // 金色上箭头徽章
      const bx = 11;
      const by = 11;
      const bg = ctx.createLinearGradient(0, by - 7, 0, by + 7);
      bg.addColorStop(0, '#ffe680');
      bg.addColorStop(1, '#e09a1a');
      ellipse(ctx, bx, by, 7.5, 7.5, bg, OUTLINE, 1.6);
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath();
      ctx.moveTo(bx, by - 4.6);
      ctx.lineTo(bx + 4, by + 0.4);
      ctx.lineTo(bx + 1.5, by + 0.4);
      ctx.lineTo(bx + 1.5, by + 4.2);
      ctx.lineTo(bx - 1.5, by + 4.2);
      ctx.lineTo(bx - 1.5, by + 0.4);
      ctx.lineTo(bx - 4, by + 0.4);
      ctx.closePath();
      ctx.fill();
    },
    eye(ctx) {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.quadraticCurveTo(0, -16, 17, 0);
      ctx.quadraticCurveTo(0, 16, -17, 0);
      ctx.fill();
      ctx.stroke();
      ellipse(ctx, 0, 0, 7, 7, '#5b8fd5', OUTLINE, 1.5);
      ellipse(ctx, 0, 0, 3, 3, OUTLINE);
    },
    // 狂热（设计书 278）：金星有从左上亮到右下暗的渐变，中间的红星也有渐变和一点高光
    fury(ctx) {
      const g = ctx.createLinearGradient(-12, -14, 12, 14);
      g.addColorStop(0, '#fff2a0');
      g.addColorStop(0.5, '#ffd23f');
      g.addColorStop(1, '#e0961a');
      ctx.fillStyle = g;
      star(ctx, 0, 0, 17);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      const r = ctx.createLinearGradient(-5, -5, 5, 6);
      r.addColorStop(0, '#ff7a6a');
      r.addColorStop(1, '#b8283a');
      ctx.fillStyle = r;
      star(ctx, 0, 1, 7);
      ellipse(ctx, -4, -6, 2, 1.3, 'rgba(255,255,255,0.75)');
    },
    // 熟练（设计书 279）：表盘有一圈金色表框和刻度，表盘本身从中心亮到边缘略暗
    master(ctx) {
      const fg = ctx.createLinearGradient(0, -18, 0, 18);
      fg.addColorStop(0, '#ffe08a');
      fg.addColorStop(1, '#c08a2a');
      ellipse(ctx, 0, 0, 17.5, 17.5, fg, OUTLINE, 2);
      const dg = ctx.createRadialGradient(-3, -4, 1, 0, 0, 15);
      dg.addColorStop(0, '#fffdf0');
      dg.addColorStop(1, '#efe0b0');
      ellipse(ctx, 0, 0, 14, 14, dg, 'rgba(60,40,20,0.5)', 1);
      ctx.strokeStyle = 'rgba(60,40,20,0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const r0 = i % 3 ? 11.5 : 10;
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * 13, Math.sin(a) * 13);
      }
      ctx.stroke();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -10);
      ctx.moveTo(0, 0);
      ctx.lineTo(8, 4);
      ctx.stroke();
      ellipse(ctx, 0, 0, 2, 2, '#c08a2a', OUTLINE, 1);
      ctx.strokeStyle = '#e04848';
      ctx.beginPath();
      ctx.arc(0, 0, 21, -2.4, -0.6);
      ctx.stroke();
    },
    purse(ctx) {
      ellipse(ctx, 0, 5, 15, 12, '#c98b4a', OUTLINE, 2);
      ctx.fillStyle = '#a86d32';
      ctx.beginPath();
      ctx.moveTo(-7, -6);
      ctx.lineTo(0, -14);
      ctx.lineTo(7, -6);
      ctx.fill();
      ctx.stroke();
      S.coin(ctx, 3, 6, 6, 'copper');
    },
    bow(ctx) {
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(-6, 0, 17, -1.2, 1.2);
      ctx.stroke();
      ctx.strokeStyle = '#eee';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-6 + Math.cos(-1.2) * 17, Math.sin(-1.2) * 17);
      ctx.lineTo(-6 + Math.cos(1.2) * 17, Math.sin(1.2) * 17);
      ctx.stroke();
      arrowShape(ctx, 0, 0, 26, 0);
    },
    crossbow(ctx) {
      S.weaponInHand(ctx, 'crossbow', 24, 1);
    },
    boomerang(ctx) {
      S.boomerang(ctx, 17, 0.4);
    },
    staff(ctx) {
      ctx.save();
      ctx.rotate(0.6);
      ctx.strokeStyle = '#8a5a3c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 18);
      ctx.lineTo(0, -8);
      ctx.stroke();
      ellipse(ctx, 0, -12, 7, 7, '#c58cff', OUTLINE, 2);
      ellipse(ctx, -2, -14, 2.5, 2, '#fff');
      ctx.restore();
    },
    orb(ctx) {
      ellipse(ctx, 0, 0, 14, 14, '#c9e6ff', '#3d8fd1', 2.5);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-6, -8);
      ctx.lineTo(2, -1);
      ctx.lineTo(-3, 1);
      ctx.lineTo(6, 9);
      ctx.stroke();
      ellipse(ctx, -5, -6, 3, 2, 'rgba(255,255,255,0.8)');
    },
    cannon(ctx) {
      ctx.save();
      ctx.rotate(-0.35);
      roundRect(ctx, -14, -7, 30, 14, 6);
      ctx.fillStyle = '#4a4a58';
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ellipse(ctx, -6, 10, 7, 7, '#8a5a3c', OUTLINE, 2);
    },
  };

  // 剪影缓存：每种怪物生成一次纯色剪影，之后直接贴图（用于暗夜远处的怪、墨墨召唤的墨影）
  const silhouetteCache = {};
  S.silhouette = function (type, size, color) {
    const key = type + '|' + size + '|' + color;
    if (silhouetteCache[key]) return silhouetteCache[key];
    if (typeof document === 'undefined') return null;
    const w = Math.ceil(size * 7);
    const h = Math.ceil(size * 7);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cx = c.getContext('2d');
    const ox = w / 2;
    const oy = h * 0.72;
    S.monster(cx, type, ox, oy, size, 0.3, { attack: false });
    cx.globalCompositeOperation = 'source-in';
    cx.fillStyle = color;
    cx.fillRect(0, 0, w, h);
    return (silhouetteCache[key] = { canvas: c, ox, oy });
  };

  S.iconCanvas = function (id, px) {
    // 高清屏按倍率画（设计书 234）；hdCanvas 定义在下面，函数调用时已经有了
    const { c, ctx } = S.hdCanvas ? S.hdCanvas(px) : { c: document.createElement('canvas'), ctx: null };
    if (!ctx) {
      c.width = px;
      c.height = px;
    }
    S.icon(ctx || c.getContext('2d'), id, px / 2, px / 2, px * 0.4);
    c.className = 'icon';
    return c;
  };

  // Kael的头像（守城日记的对话框）
  S.heroPortrait = function (size, mood, outfit, hero) {
    const px = size || 96;
    const { c, ctx } = hdCanvas(px);
    const k = px / 94; // 留出红缨 / 铃铛的高度
    ctx.translate(px * 0.56, px * 0.97);
    ctx.scale(k, k);
    S.hero(ctx, 0, 0, { t: 0.3, weapon: 'bow', aimAngle: 0, shotAge: 9, mood: mood || 'idle', critAge: 9, outfit: outfit !== undefined ? outfit : TD.game && TD.game.save && TD.game.save.outfit, hero: hero || 'dang' });
    return c;
  };

  // 把怪物画成头像（用于关卡预览、图鉴、对话）
  // opts.dark：黑龙；opts.head：只取头部特写（焚天巨龙全身太大，圆形小头像里看不清）
  // 头像画布按高清倍率画（设计书 233），显示尺寸用内联样式保持原来的像素数
  function hdCanvas(px) {
    const c = document.createElement('canvas');
    const k = TD.game && TD.game.hdScale > 1 ? TD.game.hdScale : 1;
    c.width = Math.round(px * k);
    c.height = Math.round(px * k);
    if (k > 1) {
      c.style.width = px + 'px';
      c.style.height = px + 'px';
    }
    const ctx = c.getContext('2d');
    if (k > 1) ctx.scale(c.width / px, c.height / px);
    return { c, ctx };
  }
  S.hdCanvas = hdCanvas;
  S.portrait = function (type, size, opts) {
    const px = size || 64;
    const { c, ctx } = hdCanvas(px);
    const def = TD.data.monsters[type];
    opts = opts || {};
    if (type === 'abyssDragon') {
      // 龙的画法以身体中心为原点：全身占 2.6 个 s 宽，头在左边约 1.15 s、上面约 0.45 s 的地方（v1.34 重画后）
      const ai = { form: opts.dark ? 2 : 1 };
      if (opts.head) {
        const s = px * (px <= 130 ? 0.78 : 0.62);
        ctx.translate(px * 0.6 + 1.15 * s - (px <= 130 ? 0.2 * s : 0), px * 0.52 + 0.45 * s);
        S.monster(ctx, type, 0, 0, s, 0.5, { ai });
      } else {
        S.monster(ctx, type, px * 0.57, px * 0.62, px * 0.33, 0.5, { ai });
      }
      return c;
    }
    const z = opts.zoom || 1; // 小图标（下一波预告）放大一些
    const s = (def.boss ? px * 0.27 : px * 0.3) * z;
    const y = def.flying ? px * (0.75 + 0.1 * (z - 1)) : px * (0.88 + 0.1 * (z - 1));
    S.monster(ctx, type, px / 2, y, s, 0.3, {});
    return c;
  };

  // 撑满格子的头像（图鉴用，设计书 265）：固定比例画出来的小怪在格子里大小悬殊——史莱姆、兔子只占一小块，长条的狼又顶到边。
  // 先在一张大的临时画布上按固定比例画一遍、量出实际不透明像素的范围，再按"最长边占格子 84%"重新矢量绘制、居中（不放大位图，不发糊）
  const fitCache = {};
  S.portraitFit = function (type, size) {
    const px = size || 64;
    const def = TD.data.monsters[type];
    if (!def || def.boss || type === 'abyssDragon' || typeof document === 'undefined') return S.portrait(type, size);
    const s0 = px * 0.3;
    let box = fitCache[type + '|' + px];
    if (!box) {
      const M = Math.ceil(px * 3);
      const mc = document.createElement('canvas');
      mc.width = mc.height = M;
      const mx = mc.getContext('2d');
      const ox = M / 2;
      const oy = M * 0.7;
      S.monster(mx, type, ox, oy, s0, 0.3, {});
      let d;
      try {
        d = mx.getImageData(0, 0, M, M).data;
      } catch (e) {
        return S.portrait(type, size);
      }
      let x0 = M, y0 = M, x1 = -1, y1 = -1;
      for (let yy = 0; yy < M; yy++) {
        for (let xx = 0; xx < M; xx++) {
          if (d[(yy * M + xx) * 4 + 3] > 60) {
            if (xx < x0) x0 = xx;
            if (xx > x1) x1 = xx;
            if (yy < y0) y0 = yy;
            if (yy > y1) y1 = yy;
          }
        }
      }
      if (x1 < 0) return S.portrait(type, size);
      box = fitCache[type + '|' + px] = { ox, oy, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    }
    const k = Math.min((px * 0.84) / box.w, (px * 0.84) / box.h, 1.9);
    const { c, ctx } = hdCanvas(px);
    S.monster(ctx, type, px / 2 + k * (box.ox - box.cx), px / 2 + k * (box.oy - box.cy), s0 * k, 0.3, {});
    return c;
  };
})((globalThis.TD = globalThis.TD || {}));
