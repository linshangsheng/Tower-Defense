// 深渊回响（第 11–20 章）的终章 Boss：焚天巨龙 / 灭世黑龙（设计书 114、115、121、134）
// 史诗西方古龙重塑版：侧面朝左悬停，强对比火山黑曜赤金（一形态）与深渊曜黑猩红（二形态）配色，
// 流线型 S 曲颈背与高耸龙胸、分层双展蝙蝠骨翼、威严后掠皇冠龙角与锋锐掠食者颅骨、
// 节段式青铜金腹甲与重叠黑曜背甲、熔炉胸腔微光、肌理分明的掠食四肢与长弯钩利爪、双倒钩尾刃。
// 坐标约定同 creatures.js：s 是 def.size，原点 = 身体中心，向上为负；整条龙宽约 2.6 s。
(function (TD) {
  'use strict';

  const K = TD.creatures;
  const D = K.drawers;
  const TAU = Math.PI * 2;
  const { rgba, glow, shadow, veins, seeded, linear } = K;
  const clamp = (x, a, b) => Math.max(a === undefined ? 0 : a, Math.min(b === undefined ? 1 : b, x));
  const lerp = (a, b, u) => a + (b - a) * u;
  const smooth = (x) => {
    x = clamp(x);
    return x * x * (3 - 2 * x);
  };

  // ---------- 曲线与颜色工具 ----------
  function spline(P, n) {
    const m = P.length;
    const g = (i) => P[Math.max(0, Math.min(m - 1, i))];
    const out = [];
    for (let k = 0; k < n; k++) {
      const f = (k / (n - 1)) * (m - 1);
      const i = Math.min(m - 2, Math.floor(f));
      const u = f - i;
      const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
      const u2 = u * u, u3 = u2 * u;
      out.push(b.map((_, j) => 0.5 * (2 * b[j] + (-a[j] + c[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u2 + (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * u3)));
    }
    for (let k = 0; k < n; k++) {
      const p = out[Math.max(0, k - 1)];
      const q = out[Math.min(n - 1, k + 1)];
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const l = Math.hypot(dx, dy) || 1;
      out[k].tx = dx / l;
      out[k].ty = dy / l;
    }
    return out;
  }
  function edges(S, q) {
    return {
      top: S.map((p) => [p[0] + p.ty * p[2] * q, p[1] - p.tx * p[2] * q]),
      bot: S.map((p) => [p[0] - p.ty * p[3] * q, p[1] + p.tx * p[3] * q]),
    };
  }
  function ribbonPath(ctx, S, q) {
    const e = edges(S, q || 1);
    ctx.beginPath();
    e.top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let i = e.bot.length - 1; i >= 0; i--) ctx.lineTo(e.bot[i][0], e.bot[i][1]);
    ctx.closePath();
    return e;
  }
  function polyline(ctx, pts, from, to) {
    ctx.beginPath();
    const a = from === undefined ? 0 : from;
    for (let i = a; i <= (to === undefined ? pts.length - 1 : to); i++) (i === a ? ctx.moveTo : ctx.lineTo).call(ctx, pts[i][0], pts[i][1]);
  }
  function closedPath(ctx, P) {
    const m = P.length;
    ctx.beginPath();
    ctx.moveTo(P[0][0], P[0][1]);
    for (let i = 0; i < m; i++) {
      const p0 = P[(i + m - 1) % m], p1 = P[i], p2 = P[(i + 1) % m], p3 = P[(i + 2) % m];
      ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
    }
    ctx.closePath();
  }
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mixc = (a, b, t) => {
    const A = hex(a);
    const B = hex(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };

  // 闪电折线：中点位移法
  function jag(x0, y0, x1, y1, seed, amp, depthN) {
    const r = seeded(seed);
    let pts = [[x0, y0], [x1, y1]];
    for (let d = 0; d < depthN; d++) {
      const out = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const nx = -(by - ay);
        const ny = bx - ax;
        const l = Math.hypot(nx, ny) || 1;
        const o = (r() - 0.5) * amp * Math.pow(0.55, d);
        out.push([(ax + bx) / 2 + (nx / l) * o, (ay + by) / 2 + (ny / l) * o], pts[i + 1]);
      }
      pts = out;
    }
    return pts;
  }

  // ================= 姿态系统（保持所有 4 技能、双形态、倒下/重生动画完整兼容） =================
  const ART = 0.94;
  const KIND = { fire: 'fire', shock: 'ram', bolt: 'bolt', ice: 'ice' };
  function durations() {
    const G = TD.data.abyssDragon || {};
    return { fire: (G.fire || {}).anim || 1.6, ram: (G.shock || {}).anim || 1.8, bolt: (G.bolt || {}).anim || 1.8, ice: (G.ice || {}).anim || 1.6 };
  }
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 2);
  const easeIn = (x) => clamp(x) * clamp(x);

  function poseOf(ai, t) {
    const dur = durations();
    const G = TD.data.abyssDragon || {};
    const q = {};
    q.fallen = !!ai.fallen;
    q.rebirth = q.fallen && ai.rebirthMax ? clamp(1 - ai.rebirthTimer / ai.rebirthMax) : 0;
    q.dark = ai.form === 2 ? 1 : q.rebirth;
    q.phase = ai.phase || 1;
    q.rage = q.phase >= 3;
    q.angry = q.phase >= 2;
    const warn = ai.mode === 'warn' && !q.fallen;
    const warnKind = warn ? KIND[ai.skill] : null;
    const k = warn && ai.warnMax ? clamp(1 - ai.warnTimer / ai.warnMax) : 0;
    const act = ai.animTimer > 0 && dur[ai.anim] && !q.fallen ? ai.anim : null;
    const p = act ? clamp(1 - ai.animTimer / dur[act]) : 0;
    q.kind = act || warnKind;
    q.stage = act ? 'cast' : warnKind ? 'warn' : null;
    q.k = k;
    q.p = p;
    Object.assign(q, { hdx: 0, hdy: 0, hang: -0.06 + Math.sin(t * 1.1) * 0.032, jaw: 0.035 + 0.02 * Math.sin(t * 2.0), bodyY: 0, lift: 0, dashX: 0, pitch: 0, raise: 0, fold: 0, droop: 0, hold: 0, chest: 0, tail: 0, frost: 0, jet: 0, orb: 0, beam: 0, legs: 0, speed: 0, flapRate: 1, impact: 0 });
    const mix = (a, b, u) => {
      const o = {};
      for (const key of Object.keys(a)) o[key] = lerp(a[key], b[key], u);
      return o;
    };
    const apply = (o) => Object.assign(q, o);
    if (q.kind === 'fire' || q.kind === 'ice') {
      const ice = q.kind === 'ice';
      const r = smooth(k);
      const warnEnd = ice ? { hdx: 0.05, hdy: 0.03, hang: -0.18, jaw: 0.36, raise: 0.12, hold: 0.35, chest: 1, bodyY: 0.01, frost: 1, pitch: 0.04 } : { hdx: 0.1, hdy: -0.09, hang: 0.24, jaw: 0.42, raise: 0.28, hold: 0.65, chest: 1, bodyY: -0.02, frost: 0, pitch: 0.07 };
      const idle = { hdx: 0, hdy: 0, hang: q.hang, jaw: q.jaw, raise: 0, hold: 0, chest: 0, bodyY: 0, frost: 0, pitch: 0 };
      if (q.stage === 'warn') {
        apply(mix(idle, warnEnd, r));
        if (ice) q.jet = r * 0.5;
      } else {
        const lungePose = { hdx: -0.18, hdy: 0.04, hang: -0.2, jaw: 0.62, raise: 0.2, hold: 0.5, chest: 0.65, bodyY: 0, frost: ice ? 1 : 0, pitch: -0.05 };
        const lunge = smooth(p / 0.14);
        const relax = smooth((p - 0.72) / 0.28);
        apply(mix(mix(warnEnd, lungePose, lunge), idle, relax));
        q.jet = smooth(p / 0.1) * (1 - smooth((p - 0.8) / 0.2));
        if (ice) q.frost = lerp(1, 0.25, smooth((p - 0.6) / 0.4));
      }
    } else if (q.kind === 'ram') {
      const LIFT = 0.4;
      const hit = G.shock && G.shock.hitAt ? G.shock.hitAt : 0.4;
      const dx = (ai.ramDx !== undefined ? ai.ramDx : 640) / (ART * 290);
      if (q.stage === 'warn') {
        const r = easeOut(k);
        apply({ lift: -LIFT * r, bodyY: -0.02 * r, pitch: 0.15 * r, hang: -0.08 + 0.18 * r, hdy: -0.04 * r, jaw: 0.1 + 0.2 * r, tail: 0.5 * r, legs: -0.3 * r, chest: r });
        q.flapRate = 1 + 1.2 * r;
        q.flapAmp = 1;
      } else {
        const dive0 = 0.1;
        let u;
        if (p < dive0) {
          u = smooth(p / dive0);
          apply({ lift: -LIFT, pitch: lerp(0.15, -0.25, u), fold: u * 0.8, hdy: 0.02 * u, hang: lerp(0.1, -0.35, u), jaw: 0.28, legs: lerp(-0.3, 0.9, u), tail: 0.6 });
          q.flapRate = 1.4;
        } else if (p < hit) {
          u = (p - dive0) / (hit - dive0);
          const a = easeIn(u);
          apply({ lift: lerp(-LIFT, 0.12, Math.pow(u, 1.6)), dashX: -dx * a, pitch: -0.52 * Math.min(1, u * 2.2) - 0.05, fold: 1, hang: -0.4, hdy: 0.05, jaw: 0.34, legs: 1, tail: 0.9 });
          q.speed = a;
        } else if (p < hit + 0.06) {
          u = (p - hit) / 0.06;
          apply({ lift: 0.12, dashX: -dx, pitch: -0.48, fold: 1, hang: -0.38, hdy: 0.06, jaw: 0.48, legs: 1, tail: 1 });
          q.impact = 1 - u * 0.4;
          q.speed = 0.3;
        } else {
          const v = (p - hit - 0.06) / (1 - hit - 0.06);
          const e = easeOut(Math.min(1, v * 1.5));
          const e2 = smooth(v);
          apply({ lift: lerp(0.12, -0.3, e) * (1 - smooth((v - 0.55) / 0.45)), dashX: -dx * (1 - e), pitch: lerp(-0.48, 0.14, e) * (1 - smooth((v - 0.6) / 0.4)), fold: 1 - e2, hang: lerp(-0.38, 0, e2), hdy: lerp(0.06, 0, e2), jaw: lerp(0.48, 0.04, e2), legs: 1 - e2, tail: 1 - e2 * 0.6 });
          q.flapRate = 1.2;
          q.impact = Math.max(0, 0.6 - v * 2);
        }
      }
    } else if (q.kind === 'bolt') {
      const r = smooth(k);
      if (q.stage === 'warn') {
        apply({ raise: 0.65 * r, hold: 0.8 * r, hang: -0.06 + 0.38 * r, hdy: -0.07 * r, jaw: 0.1 + 0.26 * r, chest: r });
        q.orb = r;
      } else {
        apply({ raise: 0.65, hold: 0.8, hang: -0.02, hdy: -0.03, jaw: 0.5, chest: 1 });
        q.orb = 1 - smooth(p / 0.25);
        q.beam = smooth(p / 0.08) * (1 - smooth((p - 0.82) / 0.18));
      }
    } else if (q.fallen) {
      const rb = q.rebirth * q.rebirth;
      apply({ bodyY: 0.09 * (1 - rb), droop: 1 - rb, hang: -0.58 * (1 - rb), hdy: 0.05 * (1 - rb), jaw: 0.04 + 0.28 * rb, legs: -0.9 * (1 - rb), pitch: 0.1 * (1 - rb), tail: -0.3 * (1 - rb) });
    }
    const rate = (q.rage ? 3.2 : 2.2) * q.flapRate;
    q.rate = rate;
    q.ph = t * rate;
    const amp = q.flapAmp || 1;
    q.flap = Math.sin(q.ph) * (1 - 0.85 * q.hold) * amp;
    q.flap2 = Math.sin(q.ph + 0.65) * (1 - 0.85 * q.hold) * amp;
    q.lag = Math.sin(q.ph - 0.68) * (1 - 0.85 * q.hold);
    q.lag2 = Math.sin(q.ph - 0.05) * (1 - 0.85 * q.hold);
    if (q.droop > 0) {
      q.flap = lerp(q.flap, -1, q.droop);
      q.flap2 = lerp(q.flap2, -0.95, q.droop);
      q.lag = lerp(q.lag, -1, q.droop);
      q.lag2 = lerp(q.lag2, -1, q.droop);
    }
    q.bob = q.fallen ? 0 : -Math.cos(q.ph) * 0.015 * (1 + 0.7 * (q.flapRate - 1));
    q.breath = Math.sin(t * 1.9) * 0.5 + 0.5;
    return q;
  }

  // 头锚点与嘴尖位置（协调流线型 S 颈与头像裁剪）
  const HEAD = { sc: 0.82, nose: -0.58, noseY: 0.03, hinge: [0.02, 0.045] };
  function headAnchor(q) {
    return [-0.98 + q.hdx, -0.44 + q.hdy];
  }
  function headGeometry(q) {
    const [hx, hy] = headAnchor(q);
    const ca = Math.cos(q.hang);
    const sa = Math.sin(q.hang);
    const lx = HEAD.nose * HEAD.sc;
    const ly = (0.045 + Math.sin(q.jaw) * 0.19) * HEAD.sc;
    return { hx, hy, sc: HEAD.sc, mouthX: hx + lx * ca - ly * sa, mouthY: hy + lx * sa + ly * ca + 0.12 };
  }
  K.dragonMouthAt = function (kind) {
    const k = kind === true ? 'fire' : kind;
    const dur = durations();
    const ai = dur[k] ? { anim: k, animTimer: dur[k] * 0.7, form: 1 } : { mode: 'idle' };
    const g = headGeometry(poseOf(ai, 0));
    return { x: g.mouthX * ART, y: g.mouthY * ART };
  };

  // ================= 火焰、冰晶喷吐特效 =================
  function flameJet(ctx, x0, y0, ang, len, wid, t, a) {
    if (a <= 0.02) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const N = 15;
    for (let j = 0; j < N; j++) {
      const u = j / (N - 1);
      const dist = u * len;
      const lat = Math.sin(t * 13 + j * 1.9) * wid * 0.22 * u + Math.sin(t * 7.3 + j) * wid * 0.1 * u;
      const x = x0 + ca * dist - sa * lat;
      const y = y0 + sa * dist + ca * lat - u * u * wid * 0.25;
      const r = wid * (0.22 + 0.78 * Math.pow(u, 0.75)) * (0.9 + 0.1 * Math.sin(t * 17 + j * 2.3));
      const fade = a * (1 - Math.pow(u, 1.6) * 0.85);
      glow(ctx, x, y, r * 1.5, '#ff3a10', 0.38 * fade);
      glow(ctx, x, y, r * 1.0, '#ff8a22', 0.55 * fade);
      if (u < 0.75) glow(ctx, x, y, r * 0.55, '#ffe08a', 0.7 * fade * (1 - u));
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const off = (i - 2.5) * wid * 0.18;
      const L = len * (0.55 + 0.4 * (((i * 7) % 5) / 5));
      ctx.strokeStyle = rgba(i % 2 ? '#ffd070' : '#ff9a30', 0.55 * a);
      ctx.lineWidth = wid * (0.07 - i * 0.004);
      ctx.beginPath();
      for (let k = 0; k <= 8; k++) {
        const u = (k / 8) * (L / len);
        const dist = u * len;
        const lat = off * (0.2 + u * 1.5) + Math.sin(t * 11 + i * 2 + u * 7) * wid * 0.12 * u;
        const x = x0 + ca * dist - sa * lat;
        const y = y0 + sa * dist + ca * lat;
        k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    const rr = seeded(5);
    for (let i = 0; i < 16; i++) {
      const u = (t * 1.1 + rr()) % 1;
      const dist = u * len * 1.15;
      const lat = (rr() - 0.5) * wid * (0.5 + u * 1.6);
      ctx.fillStyle = rgba(i % 3 ? '#ffb040' : '#fff0b0', (1 - u) * 0.9 * a);
      ctx.beginPath();
      ctx.arc(x0 + ca * dist - sa * lat, y0 + sa * dist + ca * lat - u * wid * 0.4, wid * 0.025 * (1 - u * 0.5), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  function iceJet(ctx, x0, y0, ang, len, wid, t, a) {
    if (a <= 0.02) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let j = 0; j < 11; j++) {
      const u = j / 10;
      const dist = u * len;
      const lat = Math.sin(t * 9 + j * 2.1) * wid * 0.2 * u;
      const x = x0 + ca * dist - sa * lat;
      const y = y0 + sa * dist + ca * lat;
      const r = wid * (0.2 + 0.8 * Math.pow(u, 0.8));
      const fade = a * (1 - Math.pow(u, 1.5) * 0.7);
      glow(ctx, x, y, r * 1.4, '#5ab4ff', 0.3 * fade);
      glow(ctx, x, y, r * 0.9, '#bfe8ff', 0.4 * fade);
      if (u < 0.6) glow(ctx, x, y, r * 0.45, '#ffffff', 0.55 * fade);
    }
    ctx.globalCompositeOperation = 'source-over';
    const rr = seeded(11);
    for (let i = 0; i < 22; i++) {
      const u = clamp(((t * 0.9 + rr()) % 1) * 1.05);
      const dist = u * len * 1.1;
      const lat = (rr() - 0.5) * wid * (0.6 + u * 2.2);
      const x = x0 + ca * dist - sa * lat;
      const y = y0 + sa * dist + ca * lat;
      const L = wid * (0.12 + rr() * 0.2) * (0.6 + u * 0.6);
      const w = L * 0.34;
      const rot = ang + (rr() - 0.5) * 1.2 + t * (rr() - 0.5) * 2;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = a * (1 - u * 0.5);
      ctx.beginPath();
      ctx.moveTo(-L, 0);
      ctx.lineTo(0, -w);
      ctx.lineTo(L, 0);
      ctx.lineTo(0, w);
      ctx.closePath();
      ctx.fillStyle = linear(ctx, -L, 0, L, 0, [[0, '#7fd0ff'], [0.5, '#e8f8ff'], [1, '#4aa0ff']]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = Math.max(1, wid * 0.012);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // ================= 基础几何笔刷（曲骨、弯钩爪、龙角） =================
  function curvedBone(ctx, p0, pm, p1, w0, w1, fill, hi, out) {
    const pts = spline([[p0[0], p0[1], w0, w0], [pm[0], pm[1], (w0 + w1) * 0.52, (w0 + w1) * 0.52], [p1[0], p1[1], w1, w1]], 14);
    ribbonPath(ctx, pts, 1);
    ctx.fillStyle = fill;
    ctx.fill();
    if (out) {
      ctx.strokeStyle = out;
      ctx.lineWidth = Math.max(0.8, w0 * 0.22);
      ctx.stroke();
    }
    if (hi) {
      const e = edges(pts, 0.72);
      ctx.strokeStyle = hi;
      ctx.lineWidth = Math.max(0.8, w0 * 0.32);
      ctx.lineCap = 'round';
      polyline(ctx, e.top);
      ctx.stroke();
    }
  }
  function taper(ctx, p0, p1, w0, w1, fill, hi) {
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(p0[0] + nx * w0, p0[1] + ny * w0);
    ctx.lineTo(p1[0] + nx * w1, p1[1] + ny * w1);
    ctx.lineTo(p1[0] - nx * w1, p1[1] - ny * w1);
    ctx.lineTo(p0[0] - nx * w0, p0[1] - ny * w0);
    ctx.closePath();
    ctx.fill();
    if (hi) {
      ctx.strokeStyle = hi;
      ctx.lineWidth = Math.max(0.7, w0 * 0.32);
      ctx.beginPath();
      ctx.moveTo(p0[0] + nx * w0 * 0.55, p0[1] + ny * w0 * 0.55);
      ctx.lineTo(p1[0] + nx * w1 * 0.55, p1[1] + ny * w1 * 0.55);
      ctx.stroke();
    }
  }
  function claw(ctx, x, y, ang, len, w, fill, edge, out) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, -w);
    ctx.quadraticCurveTo(len * 0.58, -w * 0.9, len, w * 0.45);
    ctx.quadraticCurveTo(len * 0.48, w * 0.12, 0, w * 0.92);
    ctx.closePath();
    ctx.fill();
    if (out) {
      ctx.strokeStyle = out;
      ctx.lineWidth = w * 0.22;
      ctx.stroke();
    }
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = w * 0.24;
      ctx.beginPath();
      ctx.moveTo(w * 0.35, -w * 0.65);
      ctx.quadraticCurveTo(len * 0.55, -w * 0.78, len * 0.95, w * 0.38);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ================= 龙翼骨架（远近翼分层构图，告别重叠直木棍） =================
  // 近翼：向后上方大幅舒展；远翼：更高且略向前展开，完整框定在 1280×720 视野内
  const WING_NEAR_D = { a1: -0.62, a2: -0.14, f: [-0.46, -0.02, 0.38, 0.78], c: 0.16 };
  const WING_NEAR_U = { a1: -1.16, a2: -0.66, f: [-1.18, -0.68, -0.2, 0.26], c: 0.18 };
  const WING_FAR_D = { a1: -1.16, a2: -0.88, f: [-1.42, -0.96, -0.5, -0.06], c: 0.15 };
  const WING_FAR_U = { a1: -1.56, a2: -1.22, f: [-1.84, -1.38, -0.9, -0.44], c: 0.16 };
  const WING_F = { a1: -0.18, a2: 2.82, f: [-0.04, 0.05, 0.15, 0.25], c: 0.04 };
  const WING_LEN_NEAR = [0.86, 0.98, 0.84, 0.6];
  const WING_LEN_FAR = [0.68, 0.76, 0.66, 0.48];

  function wingRig(sx, sy, u, lagU, fold, near) {
    const D0 = near ? WING_NEAR_D : WING_FAR_D;
    const U0 = near ? WING_NEAR_U : WING_FAR_U;
    const LENS = near ? WING_LEN_NEAR : WING_LEN_FAR;
    const mixA = (a, b, k) => a + (b - a) * k;
    const pose = (k, key) => mixA(D0[key], U0[key], k);
    const a1 = mixA(pose(u, 'a1'), WING_F.a1, fold);
    const a2 = mixA(pose(u, 'a2'), WING_F.a2, fold);
    const L1 = near ? 0.3 : 0.28;
    const L2 = near ? 0.42 : 0.36;
    const E = [sx + Math.cos(a1) * L1, sy + Math.sin(a1) * L1];
    const W = [E[0] + Math.cos(a2) * L2, E[1] + Math.sin(a2) * L2];
    const fingers = [];
    for (let i = 0; i < 4; i++) {
      const af = mixA(mixA(D0.f[i], U0.f[i], lagU), WING_F.f[i], fold);
      const curl = mixA(mixA(D0.c, U0.c, lagU), WING_F.c, fold);
      const L = LENS[i] * (1 - 0.18 * fold);
      const J = [W[0] + Math.cos(af) * L * 0.54, W[1] + Math.sin(af) * L * 0.54];
      const T = [J[0] + Math.cos(af + curl) * L * 0.46, J[1] + Math.sin(af + curl) * L * 0.46];
      fingers.push({ J, T, ang: af });
    }
    return { S: [sx, sy], E, W, fingers };
  }

  // ================= 重塑史诗古龙头部（威严掠食者颅骨 + 皇冠双角 + 棱面鼻甲 + 精致獠牙） =================
  function drawDragonHead(ctx, s, t, q, g, c) {
    const { SKIN, SKIN2, SKIN_HI, ARMOR, BONE, BONE_DK, RIM, LAVA, EYE, eyeGlow, dark, heat, OUT, kind, toneA, fallen, rebirth } = c;
    const hs = g.sc * s;
    const jr = q.jaw;
    ctx.save();
    ctx.translate(g.hx * s, g.hy * s);
    ctx.rotate(q.hang);
    ctx.scale(hs, hs);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const rGlow = (x, y, r, color, a) => {
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rgba(color, a));
      gr.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    };

    // 绘制一根优雅后掠上扬的棱脊龙角（带根部熔岩火纹 + 象牙黑曜渐变 + 环棱）
    const drawHorn = (pts, w0, far) => {
      const Sp = spline(pts.map((p) => [p[0], p[1], w0, w0]), 26);
      const Sw = Sp.map((p, i) => {
        const tap = Math.pow(1 - i / 26, 0.88);
        const a = [p[0], p[1], p[2] * tap, p[3] * tap];
        a.tx = p.tx;
        a.ty = p.ty;
        return a;
      });
      ctx.save();
      ribbonPath(ctx, Sw, 1);
      const bRoot = far ? mixc(SKIN, '#050208', 0.45) : mixc(SKIN2, BONE_DK, 0.45);
      const bMid = far ? mixc(BONE_DK, '#0a0510', 0.35) : BONE;
      const bTip = far ? mixc(BONE, '#120818', 0.4) : '#f8ecd4';
      ctx.fillStyle = linear(ctx, pts[0][0], pts[0][1], pts[pts.length - 1][0], pts[pts.length - 1][1], [
        [0, bRoot],
        [0.32, bMid],
        [0.76, bTip],
        [1, '#2a1c1e'],
      ]);
      ctx.fill();
      ctx.strokeStyle = OUT;
      ctx.lineWidth = 0.005;
      ctx.stroke();
      // 角根暗红熔岩微光（先画完轮廓描边再画 rGlow，避免 rGlow 覆盖路径）
      if (!far) {
        ctx.save();
        ribbonPath(ctx, Sw, 1);
        ctx.clip();
        ctx.globalCompositeOperation = 'lighter';
        rGlow(pts[0][0] + 0.02, pts[0][1], w0 * 2.4, LAVA, 0.42 * heat);
        ctx.restore();
      }
      // 环棱纹路
      ctx.strokeStyle = rgba('#000000', far ? 0.25 : 0.36);
      ctx.lineWidth = 0.0032;
      for (let i = 3; i < 20; i += 3) {
        const p = Sp[i];
        const wd = p[2] * Math.pow(1 - i / 26, 0.88);
        ctx.beginPath();
        ctx.moveTo(p[0] + p.ty * wd * 0.9, p[1] - p.tx * wd * 0.9);
        ctx.quadraticCurveTo(p[0] - p.tx * wd * 0.3, p[1] - p.ty * wd * 0.3, p[0] - p.ty * wd * 0.9, p[1] + p.tx * wd * 0.9);
        ctx.stroke();
      }
      // 角背亮棱
      ctx.strokeStyle = rgba('#fff6e4', far ? 0.18 : 0.52);
      ctx.lineWidth = 0.004;
      polyline(ctx, edges(Sw, 0.85).top, 1, 21);
      ctx.stroke();
      ctx.restore();
    };

    // ---- 1. 远侧皇冠龙角（更高远，形成宏大双角剪影）----
    drawHorn([[-0.02, -0.14], [0.16, -0.32], [0.42, -0.44], [0.68, -0.42]], 0.036, true);
    drawHorn([[0.05, -0.06], [0.22, -0.15], [0.38, -0.15]], 0.02, true);

    // ---- 2. 炽热喉腔与颊肌（仅在明显张口/蓄力时露出，待机保持威严微闭冷峻剪影）----
    const hinge = HEAD.hinge;
    const upperLip = [[-0.56, 0.028], [-0.42, 0.048], [-0.26, 0.042], [-0.1, 0.056], [0.03, 0.045]];
    const jawLip = [[-0.51, 0.034], [-0.36, 0.046], [-0.2, 0.048], [0.02, 0.048]];
    const jawT = (p) => {
      const ca = Math.cos(-jr);
      const sa = Math.sin(-jr);
      const x = p[0] - hinge[0];
      const y = p[1] - hinge[1];
      return [hinge[0] + x * ca - y * sa, hinge[1] + x * sa + y * ca];
    };
    const jawLipT = jawLip.map(jawT);
    const mouthOpen = jr > 0.09;
    if (mouthOpen) {
      ctx.beginPath();
      ctx.moveTo(upperLip[0][0], upperLip[0][1]);
      for (const p of upperLip) ctx.lineTo(p[0], p[1]);
      ctx.lineTo(hinge[0] + 0.01, hinge[1] + 0.015);
      for (let i = jawLipT.length - 1; i >= 0; i--) ctx.lineTo(jawLipT[i][0], jawLipT[i][1]);
      ctx.closePath();
      const mg = ctx.createRadialGradient(hinge[0] - 0.08, hinge[1] + 0.02, 0.01, hinge[0] - 0.08, hinge[1] + 0.02, 0.44);
      mg.addColorStop(0, mixc('#ffaa40', '#ff2a62', dark));
      mg.addColorStop(0.28, '#7a1220');
      mg.addColorStop(0.68, '#260610');
      mg.addColorStop(1, '#0c0208');
      ctx.fillStyle = mg;
      ctx.fill();
      const glowC = kind === 'ice' ? '#9fdcff' : kind === 'bolt' ? '#bfd4ff' : '#ffb850';
      const ga = Math.min(1, jr * 1.8) * (0.4 + 0.6 * Math.max(toneA, q.chest) + 0.2 * heat);
      ctx.save();
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      rGlow(hinge[0] - 0.06, hinge[1] + 0.02, 0.3, glowC, 0.78 * ga);
      rGlow(hinge[0] - 0.06, hinge[1] + 0.02, 0.14, '#fff4cc', 0.9 * ga * Math.max(toneA, q.chest));
      ctx.restore();
      // 口腔颊肌纤维膜
      ctx.fillStyle = mixc('#4e1020', '#24081a', dark);
      ctx.beginPath();
      ctx.moveTo(-0.12, 0.05);
      ctx.lineTo(hinge[0] + 0.02, hinge[1] + 0.01);
      ctx.lineTo(jawLipT[2][0], jawLipT[2][1]);
      ctx.quadraticCurveTo(-0.04, (0.05 + jawLipT[2][1]) * 0.5, -0.12, 0.05);
      ctx.closePath();
      ctx.fill();
      // 龙舌
      ctx.fillStyle = mixc('#a82838', '#521038', dark);
      ctx.beginPath();
      ctx.moveTo(hinge[0] - 0.03, hinge[1] + 0.024);
      ctx.quadraticCurveTo(jawLipT[1][0] + 0.04, jawLipT[1][1] - 0.025 - 0.008 * Math.sin(t * 5), jawLipT[0][0] + 0.07, jawLipT[0][1] - 0.01);
      ctx.lineTo(jawLipT[1][0], jawLipT[1][1] + 0.008);
      ctx.closePath();
      ctx.fill();
    }

    // ---- 3. 凌厉收窄的下颌骨 + 下巴后掠骨棘 + 仅张口可见的下排尖牙 ----
    ctx.save();
    ctx.translate(hinge[0], hinge[1]);
    ctx.rotate(-jr);
    ctx.translate(-hinge[0], -hinge[1]);
    const jaw = [
      [0.09, 0.035],
      [0.14, 0.088],
      [0.03, 0.142],
      [-0.16, 0.128],
      [-0.36, 0.1],
      [-0.51, 0.066],
      [-0.54, 0.04],
      [-0.48, 0.026],
      [-0.28, 0.044],
      [-0.08, 0.046],
    ];
    closedPath(ctx, jaw);
    const jg = ctx.createLinearGradient(0, 0.025, 0, 0.15);
    jg.addColorStop(0, SKIN2);
    jg.addColorStop(0.55, SKIN);
    jg.addColorStop(1, '#090308');
    ctx.fillStyle = jg;
    ctx.fill();
    // 下颌底部金属反光护甲条
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = rgba(RIM, 0.55);
    ctx.lineWidth = 0.007;
    ctx.beginPath();
    ctx.moveTo(-0.48, 0.072);
    ctx.quadraticCurveTo(-0.22, 0.125, 0.03, 0.136);
    ctx.stroke();
    ctx.restore();
    closedPath(ctx, jaw);
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.0055;
    ctx.stroke();
    // 下颌后掠利棘（龙须骨刺，线条流畅向后）
    claw(ctx, -0.02, 0.132, 0.42, 0.145, 0.022, BONE, rgba('#fff4dc', 0.45), OUT);
    claw(ctx, -0.18, 0.122, 0.55, 0.095, 0.015, BONE_DK, rgba(BONE, 0.5), OUT);
    // 下排牙齿：自然错落，闭口时藏在上颌内侧
    if (mouthOpen) {
      const lowerTeeth = [
        [-0.47, 0.036, 0.046, -0.008],
        [-0.41, 0.041, 0.026, 0.002],
        [-0.34, 0.044, 0.034, 0.004],
        [-0.26, 0.047, 0.025, 0.005],
        [-0.18, 0.049, 0.022, 0.005],
      ];
      for (const [x, y, h2, lean] of lowerTeeth) {
        const gr = ctx.createLinearGradient(x, y, x, y - h2);
        gr.addColorStop(0, '#8a7a64');
        gr.addColorStop(1, '#fff6e4');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.moveTo(x - 0.009, y + 0.004);
        ctx.quadraticCurveTo(x + lean, y - h2 * 0.65, x + lean * 1.4, y - h2);
        ctx.quadraticCurveTo(x + 0.007, y - h2 * 0.4, x + 0.01, y + 0.004);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(18,8,10,0.65)';
        ctx.lineWidth = 0.002;
        ctx.stroke();
      }
    }
    ctx.restore();

    // ---- 4. 威严尖锐的龙颅骨与棱面吻部（高耸眉额、鹰钩吻端、收腰吻梁）----
    const skull = [
      [0.14, -0.06],
      [0.04, -0.155],
      [-0.08, -0.168],
      [-0.22, -0.135],
      [-0.34, -0.072],
      [-0.48, -0.058],
      [-0.59, -0.032],
      [-0.63, 0.012],
      [-0.57, 0.046],
      [-0.46, 0.048],
      [-0.34, 0.036],
      [-0.19, 0.052],
      [-0.02, 0.054],
      [0.12, 0.012],
    ];
    closedPath(ctx, skull);
    const sg = ctx.createLinearGradient(-0.18, -0.17, 0.05, 0.06);
    sg.addColorStop(0, mixc(SKIN2, SKIN_HI, 0.62));
    sg.addColorStop(0.36, SKIN2);
    sg.addColorStop(0.78, SKIN);
    sg.addColorStop(1, '#0a0308');
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // 吻梁与颧颊立体分面装甲板（彻底取代廉价鱼网贴图）
    ctx.fillStyle = rgba(SKIN_HI, 0.22);
    ctx.beginPath();
    ctx.moveTo(-0.6, -0.01);
    ctx.lineTo(-0.34, -0.068);
    ctx.lineTo(-0.12, -0.15);
    ctx.lineTo(0.05, -0.14);
    ctx.lineTo(-0.15, -0.085);
    ctx.lineTo(-0.36, -0.025);
    ctx.closePath();
    ctx.fill();
    // 鼻梁重叠鳞甲线
    ctx.strokeStyle = rgba('#000000', 0.45);
    ctx.lineWidth = 0.0045;
    for (const [nx0, ny0, nx1, ny1] of [[-0.48, -0.055, -0.44, -0.005], [-0.38, -0.065, -0.34, -0.015], [-0.28, -0.095, -0.24, -0.04]]) {
      ctx.beginPath();
      ctx.moveTo(nx0, ny0);
      ctx.lineTo(nx1, ny1);
      ctx.stroke();
    }
    // 顶部暖金受光脊线
    ctx.strokeStyle = rgba(RIM, 0.85);
    ctx.lineWidth = 0.0085;
    ctx.beginPath();
    ctx.moveTo(0.05, -0.15);
    ctx.quadraticCurveTo(-0.14, -0.16, -0.34, -0.068);
    ctx.lineTo(-0.58, -0.032);
    ctx.stroke();
    // 颧骨下方重影
    ctx.strokeStyle = 'rgba(0,0,0,0.58)';
    ctx.lineWidth = 0.014;
    ctx.beginPath();
    ctx.moveTo(-0.56, 0.036);
    ctx.lineTo(0.08, 0.052);
    ctx.stroke();
    ctx.restore();
    closedPath(ctx, skull);
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.006;
    ctx.stroke();

    // 鼻端后掠棘刺（非蠢萌小三角）
    claw(ctx, -0.55, -0.035, -0.78, 0.085, 0.016, BONE, rgba('#fff4dc', 0.5), OUT);
    claw(ctx, -0.4, -0.062, -0.68, 0.062, 0.012, BONE_DK, rgba(BONE, 0.45), OUT);

    // ---- 5. 上排掠食者尖牙（闭口时只露标志性双犬齿，张口露出完整锯齿牙列）----
    const upperTeeth = mouthOpen
      ? [[-0.53, 0.036, 0.042, 0.008], [-0.46, 0.042, 0.068, 0.012], [-0.38, 0.036, 0.028, 0.005], [-0.31, 0.038, 0.036, 0.006], [-0.23, 0.046, 0.028, 0.005], [-0.15, 0.05, 0.022, 0.004]]
      : [[-0.47, 0.04, 0.046, 0.01], [-0.31, 0.036, 0.03, 0.006]];
    for (const [x, y, h2, lean] of upperTeeth) {
      const gr = ctx.createLinearGradient(x, y, x, y + h2);
      gr.addColorStop(0, '#8a7a64');
      gr.addColorStop(1, '#fff8e8');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(x - 0.01, y - 0.003);
      ctx.quadraticCurveTo(x + lean * 0.6, y + h2 * 0.6, x + lean, y + h2);
      ctx.quadraticCurveTo(x + 0.009, y + h2 * 0.42, x + 0.012, y - 0.003);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(18,8,10,0.65)';
      ctx.lineWidth = 0.002;
      ctx.stroke();
    }

    // ---- 6. 炽烈竖瞳龙目 + 刀削眉骨装甲板 ----
    const ex = -0.17;
    const ey = -0.07;
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.beginPath();
    ctx.ellipse(ex + 0.004, ey + 0.003, 0.066, 0.034, -0.26, 0, TAU);
    ctx.fill();
    const blink = t % 4.3 > 4.17 || (fallen && rebirth < 0.5);
    const eyePath = () => {
      ctx.beginPath();
      ctx.moveTo(ex - 0.058, ey + 0.015);
      ctx.quadraticCurveTo(ex - 0.006, ey - (blink ? 0.002 : 0.034), ex + 0.058, ey - 0.018);
      ctx.quadraticCurveTo(ex + 0.008, ey + (blink ? 0.004 : 0.022), ex - 0.058, ey + 0.015);
      ctx.closePath();
    };
    eyePath();
    ctx.fillStyle = mixc('#e8a832', '#5a0e22', dark);
    ctx.fill();
    if (!blink) {
      ctx.save();
      eyePath();
      ctx.clip();
      const ig = ctx.createRadialGradient(ex - 0.004, ey, 0.002, ex - 0.004, ey, 0.04);
      ig.addColorStop(0, '#ffffff');
      ig.addColorStop(0.28, EYE);
      ig.addColorStop(1, mixc(EYE, '#400800', 0.72));
      ctx.fillStyle = ig;
      ctx.fillRect(ex - 0.065, ey - 0.04, 0.13, 0.08);
      // 锋利竖瞳
      ctx.fillStyle = '#060104';
      ctx.beginPath();
      ctx.ellipse(ex - 0.003, ey, 0.0052, 0.027, 0.18, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(ex - 0.018, ey - 0.01, 0.005, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      rGlow(ex, ey, 0.105, EYE, 0.55 * eyeGlow);
      ctx.restore();
    }
    eyePath();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.004;
    ctx.stroke();

    // 立体尖锐眉骨装甲板
    ctx.beginPath();
    ctx.moveTo(ex - 0.088, ey + 0.008);
    ctx.quadraticCurveTo(ex - 0.01, ey - 0.062, ex + 0.115, ey - 0.082);
    ctx.lineTo(ex + 0.082, ey - 0.036);
    ctx.quadraticCurveTo(ex - 0.008, ey - 0.032, ex - 0.072, ey + 0.018);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, ex - 0.08, ey, ex + 0.1, ey - 0.07, [[0, SKIN], [0.5, ARMOR], [1, SKIN_HI]]);
    ctx.fill();
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 0.0045;
    ctx.stroke();
    ctx.strokeStyle = rgba(RIM, 0.85);
    ctx.lineWidth = 0.0042;
    ctx.beginPath();
    ctx.moveTo(ex - 0.074, ey - 0.002);
    ctx.quadraticCurveTo(ex - 0.004, ey - 0.056, ex + 0.104, ey - 0.074);
    ctx.stroke();

    // ---- 7. 近侧威严皇冠主龙角 + 侧颧角棘（高昂霸气，彻底告别下垂羊角与红鱼鳃）----
    drawHorn([[0.01, -0.125], [0.2, -0.28], [0.46, -0.37], [0.74, -0.32]], 0.048, false);
    drawHorn([[0.06, -0.04], [0.24, -0.11], [0.44, -0.08]], 0.025, false);
    drawHorn([[0.06, 0.025], [0.21, 0.04], [0.35, 0.095]], 0.02, false);

    // 颊后侧两枚金属质感护腮尖棘
    claw(ctx, 0.04, 0.01, 0.22, 0.17, 0.026, ARMOR, rgba(RIM, 0.65), OUT);
    claw(ctx, 0.06, 0.048, 0.56, 0.135, 0.02, SKIN2, rgba(RIM, 0.5), OUT);

    // ---- 8. 灼热鼻孔与缕缕龙息烟火 ----
    const nx = -0.545;
    const ny = -0.01;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    rGlow(nx, ny, 0.05, LAVA, (0.45 + 0.35 * heat) * (fallen ? 0.25 : 1));
    for (let i = 0; i < 3; i++) {
      const w = (t * 0.55 + i / 3) % 1;
      rGlow(nx - 0.03 - w * 0.11, ny - 0.015 - w * 0.11, 0.016 + w * 0.036, i % 2 ? '#988890' : LAVA, (1 - w) * 0.24);
    }
    ctx.restore();
    ctx.fillStyle = '#080206';
    ctx.beginPath();
    ctx.ellipse(nx, ny, 0.018, 0.008, -0.35, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  // ================= 主画法 =================
  D.abyssDragon = function (ctx, s, t, o) {
    const ai = o.ai || {};
    const q = poseOf(ai, t);
    const { dark, rage, angry, fallen, rebirth } = q;
    const kind = q.kind;
    const cast = q.stage === 'cast';
    const lw = (v) => Math.max(1, s * v);

    // ---------- 高对比史诗配色 ----------
    // 一形态（焚天巨龙）：火山黑曜赤甲 + 熔金青铜腹甲 + 炽红半透翼膜 + 烈焰金瞳（与紫暗深渊天幕强冷暖对比）
    // 二形态（灭世黑龙）：星寂曜黑重甲 + 暗紫银边高光 + 猩红熔核裂隙 + 深渊紫翼 + 血红竖瞳
    const SKIN = mixc(rage ? '#260c12' : '#200c12', '#0b0712', dark);
    const SKIN2 = mixc(rage ? '#4e1920' : '#3e161d', '#1d132b', dark);
    const ARMOR = mixc(rage ? '#682426' : '#542024', '#2a1b3d', dark);
    const SKIN_HI = mixc(rage ? '#c85a3a' : '#a84434', '#7e52a8', dark);
    const BELLY = mixc('#7a3418', '#2a1230', dark);
    const BELLY_MID = mixc('#b85c24', '#4e2058', dark);
    const BELLY_HI = mixc('#f8be68', '#c868c8', dark);
    const MEMB = mixc('#520a14', '#1f082c', dark);
    const MEMB_MID = mixc('#9e1e1c', '#4a1258', dark);
    const MEMB_HI = mixc('#ff8a38', '#d83a78', dark);
    const BONE = mixc('#dfd0b4', '#b8a4cc', dark);
    const BONE_DK = mixc('#584036', '#3d284e', dark);
    const RIM = mixc('#ffaa58', '#d470ff', dark);
    const LAVA = dark > 0.5 ? '#ff245e' : rage ? '#ffd864' : '#ff8c28';
    const tone = kind === 'ice' ? '#7fd0ff' : kind === 'bolt' ? '#8fb4ff' : kind === 'fire' ? '#ffb040' : null;
    const toneA = q.stage ? (cast ? 1 : q.k) : 0;
    const EYE = kind === 'ice' ? '#bfeaff' : kind === 'bolt' ? '#dfeaff' : mixc(rage ? '#fff4c4' : '#ffc436', '#ff3448', dark);
    const heat = (fallen ? 0.1 + 0.9 * rebirth * rebirth : 0.48 + (angry ? 0.2 : 0) + (rage ? 0.26 : 0) + (kind === 'fire' ? 0.5 * toneA : 0)) + (dark > 0.5 ? 0.2 : 0);
    const eyeGlow = fallen ? 0.15 + 0.85 * rebirth * rebirth : 1;
    const OUT = 'rgba(8,2,8,0.92)';

    ctx.save();
    ctx.scale(ART, ART);
    ctx.translate(q.dashX * s, (q.bob + 0.12 + q.bodyY + q.lift) * s);

    // 背后氛围光晕：暖金赤焰 / 猩红深渊光把黑曜龙身从紫色深渊背景里托出来
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, -0.05 * s, -0.16 * s, s * 1.35, tone && toneA > 0.3 ? tone : dark > 0.5 ? '#c81a5a' : '#ff5a1c', 0.14 + 0.12 * Math.min(1, heat) + 0.1 * toneA);
    ctx.restore();

    // 地面投影
    ctx.save();
    ctx.globalAlpha = Math.max(0.14, 0.42 + q.lift * 0.5);
    shadow(ctx, s * (0.05 + q.dashX), s * 0.58 - (q.bob + q.bodyY + q.lift) * s, s * (1.02 + q.lift * 0.3));
    ctx.restore();

    // 冲撞速度线与撞击闪光
    if (q.speed > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rr = seeded(3);
      for (let i = 0; i < 20; i++) {
        const y = (-0.6 + rr() * 1.25) * s;
        const x0 = (0.1 + rr() * 0.8) * s;
        const L = (0.4 + rr() * 1.0) * s * q.speed;
        const slope = 0.35;
        ctx.strokeStyle = linear(ctx, x0, y, x0 + L, y - L * slope, [[0, 'rgba(255,215,155,0.8)'], [1, 'rgba(255,120,60,0)']]);
        ctx.lineWidth = lw(0.006 + rr() * 0.012);
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x0 + L, y - L * slope);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (q.impact > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, -1.55 * s, 0.1 * s, s * 0.72 * q.impact, '#fff0d0', 0.9 * q.impact, true);
      glow(ctx, -1.45 * s, 0.1 * s, s * 1.22 * q.impact, '#ff9a50', 0.5 * q.impact);
      ctx.restore();
    }

    ctx.rotate(q.pitch);

    // ================= 1. 优雅矫健的 S 形龙脊骨架（告别 L 形僵直水管） =================
    const g = headGeometry(q);
    const sw1 = Math.sin(t * 0.9) * 0.012;
    const sw2 = Math.sin(t * 0.9 - 0.7) * 0.018;
    const breathe = 0.038 * q.breath + 0.068 * q.chest;
    const tw = (k) => Math.sin(q.ph * 0.65 - k * 1.4) * 0.036 * k * (1 + q.tail * 0.9) - q.tail * 0.055 * k;
    const spinePts = [
      [g.hx + 0.04, g.hy + 0.02, 0.066, 0.064],
      [-0.76 + q.hdx * 0.76 + sw2, -0.52 + q.hdy * 0.76, 0.086, 0.088],
      [-0.58 + q.hdx * 0.45 + sw1, -0.44 + q.hdy * 0.48, 0.112, 0.118],
      [-0.45 + q.hdx * 0.2 + sw1 * 0.6, -0.25 + q.hdy * 0.2, 0.148, 0.172],
      [-0.33, -0.09, 0.195, 0.245 + breathe], // 雄壮高耸的龙胸
      [-0.14, -0.04, 0.192, 0.218 + breathe * 0.75],
      [0.08, -0.02, 0.155, 0.142], // 精干收束的龙腰
      [0.32, 0.0, 0.182, 0.184], // 强健后臀
      [0.58, 0.07 + tw(0.25), 0.125, 0.12],
      [0.88, 0.15 + tw(0.55), 0.078, 0.072],
      [1.2, 0.12 + tw(0.85), 0.046, 0.042],
      [1.46, 0.0 + tw(1.05), 0.026, 0.024],
      [1.64, -0.15 + tw(1.25), 0.013, 0.012], // 灵动上扬的鞭尾
    ].map((p) => [p[0] * s, p[1] * s, p[2] * s, p[3] * s]);
    const S = spline(spinePts, 128);
    const E = edges(S, 1);

    // ================= 2. 巨龙骨翼绘制（曲臂骨架 + 燃光透膜 + 战损边缘 + 自然翼肩衔接） =================
    const wingU = (f, hold) => clamp(lerp(0.5 + 0.5 * f, 0.92, clamp(hold + q.raise * 0.4)));
    const drawWing = (near) => {
      const f = near ? q.flap : q.flap2;
      const lg = near ? q.lag : q.lag2;
      const u = wingU(f, q.hold);
      const lagU = wingU(lg, q.hold);
      const sx = (near ? -0.18 : -0.24) * s;
      const sy = (near ? -0.16 : -0.22) * s;
      const R = wingRig(sx / s, sy / s, u, lagU, q.fold, near);
      const m = (a) => [a[0] * s, a[1] * s];
      const Sp = m(R.S);
      const Ep = m(R.E);
      const Wp = m(R.W);
      const F = R.fingers.map((f2) => ({ J: m(f2.J), T: m(f2.T), ang: f2.ang }));
      const shade = near ? 1 : 0.64;
      const mc = (col) => (near ? col : mixc(col, '#08030e', 0.42));
      const bodyAttach = [(near ? 0.24 : 0.12) * s, (near ? -0.05 : -0.12) * s];

      // 翼膜轮廓：连成流畅的蝙蝠扇贝弧
      const scallop = (a, b, pull) => {
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        ctx.quadraticCurveTo(mx + (Wp[0] - mx) * pull, my + (Wp[1] - my) * pull, b[0], b[1]);
      };
      const wingMembranePath = () => {
        ctx.beginPath();
        ctx.moveTo(Sp[0], Sp[1]);
        ctx.quadraticCurveTo((Sp[0] + Ep[0]) * 0.5, (Sp[1] + Ep[1]) * 0.5 - 0.04 * s, Ep[0], Ep[1]);
        ctx.quadraticCurveTo((Ep[0] + Wp[0]) * 0.5, (Ep[1] + Wp[1]) * 0.5 - 0.05 * s, Wp[0], Wp[1]);
        ctx.quadraticCurveTo(F[0].J[0], F[0].J[1], F[0].T[0], F[0].T[1]);
        scallop(F[0].T, F[1].T, 0.29);
        scallop(F[1].T, F[2].T, 0.28);
        scallop(F[2].T, F[3].T, 0.26);
        scallop(F[3].T, bodyAttach, 0.22);
        ctx.quadraticCurveTo((bodyAttach[0] + Sp[0]) * 0.5, (bodyAttach[1] + Sp[1]) * 0.5 + 0.04 * s, Sp[0], Sp[1]);
        ctx.closePath();
      };

      ctx.save();
      wingMembranePath();
      const mg = ctx.createRadialGradient(Wp[0], Wp[1], s * 0.04, Wp[0], Wp[1], s * 1.15);
      mg.addColorStop(0, rgba(mc(MEMB), 0.98));
      mg.addColorStop(0.45, rgba(mc(MEMB_MID), 0.92));
      mg.addColorStop(0.85, rgba(mc(mixc(MEMB_MID, MEMB_HI, 0.55)), 0.84));
      mg.addColorStop(1, rgba(mc(MEMB_HI), 0.72));
      ctx.fillStyle = mg;
      ctx.fill();

      ctx.save();
      ctx.clip();
      // 每个指骨扇格的深浅绷紧张力 + 柔和褶皱
      for (let i = 0; i < 3; i++) {
        const a = F[i].T;
        const b = F[i + 1].T;
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        const cx = mx + (Wp[0] - mx) * 0.28;
        const cy = my + (Wp[1] - my) * 0.28;
        ctx.beginPath();
        ctx.moveTo(Wp[0], Wp[1]);
        ctx.quadraticCurveTo(F[i].J[0], F[i].J[1], a[0], a[1]);
        ctx.quadraticCurveTo(cx, cy, b[0], b[1]);
        ctx.quadraticCurveTo(F[i + 1].J[0], F[i + 1].J[1], Wp[0], Wp[1]);
        ctx.closePath();
        const cg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
        cg.addColorStop(0, rgba('#080208', 0.42));
        cg.addColorStop(0.5, rgba(mc(MEMB_HI), 0.24 * shade));
        cg.addColorStop(1, rgba('#080208', 0.42));
        ctx.fillStyle = cg;
        ctx.fill();
      }
      // 翼膜透光（被熔岩/深渊核心照亮）
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, (Wp[0] + F[1].T[0] + F[2].T[0]) / 3, (Wp[1] + F[1].T[1] + F[2].T[1]) / 3, s * 0.52, MEMB_HI, 0.16 * shade * (0.65 + 0.4 * heat));
      ctx.globalCompositeOperation = 'source-over';
      // 细腻翼脉纹路 + 发光微脉
      ctx.strokeStyle = rgba(mc('#16040a'), 0.45);
      ctx.lineWidth = lw(0.003);
      const rr = seeded(near ? 31 : 37);
      for (let i = 0; i < 3; i++) {
        for (const fr of [0.34, 0.56, 0.78]) {
          const a = [lerp(Wp[0], F[i].T[0], fr), lerp(Wp[1], F[i].T[1], fr)];
          const b = [lerp(Wp[0], F[i + 1].T[0], fr), lerp(Wp[1], F[i + 1].T[1], fr)];
          const mid = [(a[0] + b[0]) / 2 + (rr() - 0.5) * 0.025 * s, (a[1] + b[1]) / 2 + (rr() - 0.5) * 0.025 * s];
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.quadraticCurveTo(mid[0], mid[1], b[0], b[1]);
          ctx.stroke();
        }
      }
      // 沿指骨发散的炽热熔岩光脉
      if (near) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgba(LAVA, 0.26 * (0.6 + 0.4 * heat));
        ctx.lineWidth = lw(0.004);
        for (let i = 0; i < 3; i++) {
          const a = F[i].T;
          const b = F[i + 1].T;
          const midX = (a[0] + b[0]) * 0.5;
          const midY = (a[1] + b[1]) * 0.5;
          ctx.beginPath();
          ctx.moveTo(Wp[0], Wp[1]);
          ctx.quadraticCurveTo(lerp(Wp[0], midX, 0.55), lerp(Wp[1], midY, 0.55), lerp(Wp[0], midX, 0.82), lerp(Wp[1], midY, 0.82));
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();

      // 后缘暗边 + 透光暖边（不再是死板的一条线）
      ctx.strokeStyle = OUT;
      ctx.lineWidth = lw(0.0055);
      ctx.beginPath();
      ctx.moveTo(F[0].T[0], F[0].T[1]);
      scallop(F[0].T, F[1].T, 0.29);
      scallop(F[1].T, F[2].T, 0.28);
      scallop(F[2].T, F[3].T, 0.26);
      scallop(F[3].T, bodyAttach, 0.22);
      ctx.stroke();
      ctx.strokeStyle = rgba(mc(MEMB_HI), 0.55 * shade);
      ctx.lineWidth = lw(0.004);
      ctx.stroke();
      ctx.restore();

      // 翼骨：有机弯曲的肌肉肱骨/前臂 + 4 根流畅弧形翼指 + 关节护甲尖刺
      const BFill = mc(ARMOR);
      const BHi = rgba(mc(RIM), near ? 0.65 : 0.28);
      ctx.save();
      ctx.lineJoin = 'round';
      curvedBone(ctx, Sp, [(Sp[0] + Ep[0]) * 0.5, (Sp[1] + Ep[1]) * 0.5 - 0.04 * s], Ep, lw(0.042), lw(0.03), BFill, BHi, OUT);
      curvedBone(ctx, Ep, [(Ep[0] + Wp[0]) * 0.5, (Ep[1] + Wp[1]) * 0.5 - 0.045 * s], Wp, lw(0.032), lw(0.022), BFill, BHi, OUT);
      for (let i = 0; i < 4; i++) {
        const fw = lw(0.015 - i * 0.0018);
        curvedBone(ctx, Wp, [(Wp[0] + F[i].J[0]) * 0.5, (Wp[1] + F[i].J[1]) * 0.5 - 0.015 * s], F[i].J, fw * 1.15, fw * 0.72, mc(SKIN2), BHi, OUT);
        curvedBone(ctx, F[i].J, [(F[i].J[0] + F[i].T[0]) * 0.5, (F[i].J[1] + F[i].T[1]) * 0.5 - 0.01 * s], F[i].T, fw * 0.72, fw * 0.26, mc(SKIN2), BHi, OUT);
        claw(ctx, F[i].T[0], F[i].T[1], F[i].ang + 0.35, lw(0.048), lw(0.008), mc(BONE), rgba('#fff4dc', 0.45), OUT);
      }
      // 腕部弯曲霸气大翼爪 + 肘部护刺
      claw(ctx, Wp[0], Wp[1], F[0].ang - 0.85, lw(0.155), lw(0.022), mc(BONE), rgba('#fff8e6', 0.6), OUT);
      claw(ctx, Wp[0], Wp[1], F[0].ang - 1.35, lw(0.095), lw(0.014), mc(BONE_DK), null, OUT);
      claw(ctx, Ep[0], Ep[1], Math.atan2(Ep[1] - Sp[1], Ep[0] - Sp[0]) + 1.5, lw(0.085), lw(0.016), mc(BONE_DK), null, OUT);
      // 翼肩雕塑感叠层护肩甲（利落铠甲结构，自然覆盖翼骨根部）
      if (near) {
        const scute = (ox, oy, rx, ry, rot) => {
          ctx.save();
          ctx.translate(Sp[0] + ox * s, Sp[1] + oy * s);
          ctx.rotate(rot);
          ctx.beginPath();
          ctx.moveTo(-rx * s, 0);
          ctx.quadraticCurveTo(-rx * 0.2 * s, -ry * s, rx * s, -ry * 0.3 * s);
          ctx.quadraticCurveTo(rx * 0.6 * s, ry * 0.9 * s, -rx * 0.7 * s, ry * 0.75 * s);
          ctx.closePath();
          ctx.fillStyle = linear(ctx, -rx * s, -ry * s, rx * s, ry * s, [[0, SKIN_HI], [0.4, ARMOR], [1, SKIN]]);
          ctx.fill();
          ctx.strokeStyle = OUT;
          ctx.lineWidth = lw(0.0045);
          ctx.stroke();
          ctx.strokeStyle = rgba(RIM, 0.72);
          ctx.lineWidth = lw(0.0035);
          ctx.beginPath();
          ctx.moveTo(-rx * 0.85 * s, -ry * 0.1 * s);
          ctx.quadraticCurveTo(-rx * 0.1 * s, -ry * 0.88 * s, rx * 0.88 * s, -ry * 0.25 * s);
          ctx.stroke();
          ctx.restore();
        };
        scute(0.04, 0.03, 0.095, 0.055, 0.12);
        scute(-0.01, 0.0, 0.088, 0.052, -0.22);
      }
      ctx.restore();
      return { tips: F.map((f2) => f2.T), W: Wp };
    };

    // 先画远侧高展翼（在身体背后托出宏大双翼轮廓）
    const farWing = drawWing(false);

    // ================= 3. 强健掠食四肢与张开利爪（告别胶管小短腿） =================
    const hindBase = [[0.29, 0.01, 0.16], [0.16, 0.19, 0.105], [0.3, 0.34, 0.062], [0.22, 0.46, 0.044], [0.11, 0.52, 0.036]];
    const hindTuck = [[0.29, 0.01, 0.155], [0.11, 0.12, 0.1], [0.32, 0.16, 0.058], [0.22, 0.24, 0.042], [0.1, 0.25, 0.034]];
    const hindFwd = [[0.29, 0.01, 0.16], [0.04, 0.15, 0.1], [-0.14, 0.24, 0.06], [-0.32, 0.31, 0.044], [-0.45, 0.35, 0.036]];
    const foreBase = [[-0.25, 0.02, 0.132], [-0.36, 0.17, 0.084], [-0.26, 0.3, 0.052], [-0.37, 0.41, 0.04], [-0.46, 0.46, 0.033]];
    const foreTuck = [[-0.25, 0.02, 0.13], [-0.21, 0.14, 0.082], [-0.36, 0.17, 0.05], [-0.29, 0.24, 0.04], [-0.41, 0.26, 0.033]];
    const foreFwd = [[-0.25, 0.02, 0.132], [-0.42, 0.11, 0.082], [-0.62, 0.17, 0.052], [-0.79, 0.23, 0.04], [-0.92, 0.27, 0.034]];
    const poseLeg = (base, tuck, fwd) => {
      const a = q.legs < 0 ? tuck : fwd;
      const w = Math.abs(q.legs);
      return base.map((p, i) => [lerp(p[0], a[i][0], w), lerp(p[1], a[i][1], w), p[2]]);
    };
    const limb = (pts, near, toes, sway) => {
      const P = pts.map((p, i) => [p[0] * s + (i >= 2 ? sway * s : 0), p[1] * s, p[2] * s, p[2] * s]);
      const Sl = spline(P, 34);
      const eL = edges(Sl, 1);
      const dim = near ? 0 : 0.48;
      const fill = linear(ctx, P[0][0], P[0][1] - 0.08 * s, P[P.length - 1][0], P[P.length - 1][1], [
        [0, mixc(ARMOR, '#050208', dim)],
        [0.45, mixc(SKIN2, '#050208', dim)],
        [1, mixc(SKIN, '#050208', dim)],
      ]);
      ctx.save();
      ribbonPath(ctx, Sl, 1);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.save();
      ctx.clip();
      // 腿部受光高光与肌肉暗面
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = lw(0.048);
      polyline(ctx, eL.bot);
      ctx.stroke();
      ctx.strokeStyle = rgba(mixc(RIM, '#000000', dim), near ? 0.62 : 0.22);
      ctx.lineWidth = lw(0.01);
      polyline(ctx, eL.top);
      ctx.stroke();
      // 分段护胫甲片（精致几何分段，告别杂乱网纹）
      for (let k = 8; k < Sl.length - 3; k += 5) {
        const sp = Sl[k];
        const wd = sp[2] * 0.92;
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.lineWidth = lw(0.0045);
        ctx.beginPath();
        ctx.moveTo(sp[0] + sp.ty * wd, sp[1] - sp.tx * wd);
        ctx.quadraticCurveTo(sp[0] - sp.tx * wd * 0.35, sp[1] - sp.ty * wd * 0.35, sp[0] - sp.ty * wd, sp[1] + sp.tx * wd);
        ctx.stroke();
      }
      ctx.restore();
      // 外侧描边（跳过根部切口以自然融合躯干）
      ctx.strokeStyle = OUT;
      ctx.lineWidth = lw(0.0055);
      polyline(ctx, eL.top, 4);
      ctx.stroke();
      polyline(ctx, eL.bot, 4);
      ctx.stroke();
      // 关节后掠骨刺（优雅顺势向后）
      const k2 = P[2];
      const ang2 = Math.atan2(P[2][1] - P[1][1], P[2][0] - P[1][0]);
      claw(ctx, k2[0], k2[1], ang2 - 1.48, s * 0.08, s * 0.014, mixc(BONE_DK, '#000000', dim), rgba(mixc(BONE, '#000000', dim), 0.5), OUT);
      // 强健张开的龙爪（3 前趾 + 1 后钩爪）
      const foot = P[P.length - 1];
      const dir = Math.atan2(foot[1] - P[P.length - 2][1], foot[0] - P[P.length - 2][0]);
      for (let i = 0; i < toes; i++) {
        const a = dir + (i - (toes - 1) / 2) * 0.44 + 0.16;
        const L = s * (0.095 - Math.abs(i - (toes - 1) / 2) * 0.014);
        const tip = [foot[0] + Math.cos(a) * L, foot[1] + Math.sin(a) * L];
        taper(ctx, foot, tip, lw(0.022), lw(0.012), mixc(SKIN2, '#000000', dim), rgba(mixc(RIM, '#000000', dim), 0.35));
        claw(ctx, tip[0], tip[1], a + 0.42, lw(0.092), lw(0.014), mixc(BONE, '#000000', dim), rgba('#fff8e4', near ? 0.55 : 0.2), OUT);
      }
      claw(ctx, foot[0] + 0.01 * s, foot[1] - 0.008 * s, dir + 2.35, lw(0.065), lw(0.012), mixc(BONE, '#000000', dim), null, OUT);
      ctx.restore();
    };
    const swing = Math.sin(q.ph * 0.5) * 0.014;

    // 远侧前后腿
    limb(poseLeg(hindBase, hindTuck, hindFwd).map((p) => [p[0] + 0.09, p[1] - 0.02, p[2] * 0.9]), false, 3, -swing);
    limb(poseLeg(foreBase, foreTuck, foreFwd).map((p) => [p[0] + 0.08, p[1] - 0.03, p[2] * 0.9]), false, 3, swing);

    // ================= 4. 流线龙躯：黑曜赤甲 + 青铜金腹甲 + 熔炉胸核 =================
    ctx.save();
    ribbonPath(ctx, S, 1);
    const bodyG = ctx.createLinearGradient(-0.2 * s, -0.58 * s, 0.2 * s, 0.34 * s);
    bodyG.addColorStop(0, mixc(ARMOR, SKIN_HI, 0.45));
    bodyG.addColorStop(0.32, SKIN2);
    bodyG.addColorStop(0.68, SKIN);
    bodyG.addColorStop(1, '#0c0408');
    ctx.fillStyle = bodyG;
    ctx.fill();

    ctx.save();
    ctx.clip();

    // 4a. 节段式青铜熔金腹甲（从下颌喉部沿雄壮胸廓一路延伸至尾腹，极强质感！）
    ctx.beginPath();
    E.bot.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let i = E.bot.length - 1; i >= 0; i--) {
      const sp = S[i];
      const depth = (i < 10 ? 0.04 : i < 58 ? 0.095 : 0.065) * s * (1 - i / 148);
      ctx.lineTo(E.bot[i][0] + sp.ty * depth, E.bot[i][1] - sp.tx * depth);
    }
    ctx.closePath();
    const bg = ctx.createLinearGradient(-0.5 * s, -0.4 * s, 0.2 * s, 0.28 * s);
    bg.addColorStop(0, BELLY_HI);
    bg.addColorStop(0.42, BELLY_MID);
    bg.addColorStop(1, BELLY);
    ctx.fillStyle = bg;
    ctx.fill();

    // 腹甲节段横棱（带亮沿与暗缝，呈现真装甲质感）
    for (let i = 4; i < 112; i += 3) {
      const sp = S[i];
      const bx = E.bot[i][0];
      const by = E.bot[i][1];
      const dlen = (i < 60 ? 0.098 : 0.065) * s * (1 - i / 148);
      const tx = bx + sp.ty * dlen;
      const ty = by - sp.tx * dlen;
      ctx.strokeStyle = 'rgba(14,4,6,0.65)';
      ctx.lineWidth = lw(0.0045);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo((bx + tx) * 0.5 - sp.tx * dlen * 0.22, (by + ty) * 0.5 - sp.ty * dlen * 0.22, tx, ty);
      ctx.stroke();
      ctx.strokeStyle = rgba(BELLY_HI, 0.45);
      ctx.lineWidth = lw(0.0025);
      ctx.beginPath();
      ctx.moveTo(bx - sp.tx * lw(0.004), by - sp.ty * lw(0.004));
      ctx.lineTo(tx - sp.tx * lw(0.004), ty - sp.ty * lw(0.004));
      ctx.stroke();
    }

    // 4b. 胸腔熔炉呼吸光纹（精准排布在胸肋甲缝里，彻底告别杂乱黄线条）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const idx = 26 + i * 5;
      const sp = S[idx];
      const bx = E.bot[idx][0];
      const by = E.bot[idx][1];
      const dlen = (0.11 - i * 0.008) * s;
      const pulse = 0.35 + 0.28 * Math.sin(t * 2.2 - i * 0.55) + 0.32 * q.chest + 0.16 * heat;
      ctx.strokeStyle = rgba(LAVA, clamp(pulse, 0, 0.95));
      ctx.lineWidth = lw(0.006);
      ctx.beginPath();
      ctx.moveTo(bx + sp.ty * dlen * 0.25, by - sp.tx * dlen * 0.25);
      ctx.quadraticCurveTo(bx + sp.ty * dlen * 0.9 - sp.tx * dlen * 0.3, by - sp.tx * dlen * 0.9 - sp.ty * dlen * 0.3, bx + sp.ty * dlen * 1.45, by - sp.tx * dlen * 1.45);
      ctx.stroke();
    }
    glow(ctx, -0.34 * s, 0.06 * s, s * (0.24 + 0.08 * q.chest), LAVA, 0.24 + 0.25 * q.chest + 0.12 * heat);
    if (q.chest > 0.02 || kind === 'fire') {
      const cc = kind === 'ice' ? '#7fd0ff' : kind === 'bolt' ? '#8fb4ff' : '#ff8a2a';
      glow(ctx, -0.3 * s, -0.02 * s, s * (0.24 + 0.1 * q.chest), cc, 0.38 * Math.max(q.chest, toneA));
    }
    ctx.restore();

    // 4c. 顺着脊柱走势的侧身护甲鳞带（有方向感的高级几何鳞甲）
    for (let i = 10; i < 114; i += 4) {
      const sp = S[i];
      const rad = sp[2] * 0.55;
      const cx = sp[0] + sp.ty * rad * 0.35;
      const cy = sp[1] - sp.tx * rad * 0.35;
      const wPlate = Math.min(0.055 * s, sp[2] * 0.44);
      ctx.fillStyle = rgba(ARMOR, 0.55);
      ctx.strokeStyle = rgba('#080208', 0.45);
      ctx.lineWidth = lw(0.003);
      ctx.beginPath();
      ctx.ellipse(cx, cy, wPlate * 1.15, wPlate * 0.65, Math.atan2(sp.ty, sp.tx), 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    // 4d. 颈肌、肩胛、臀肌雕塑感明暗
    const bulge = (cx, cy, rx, ry, rot, a) => {
      const gr = ctx.createRadialGradient(cx - rx * 0.3, cy - ry * 0.4, 1, cx, cy, Math.max(rx, ry));
      gr.addColorStop(0, rgba(SKIN_HI, a));
      gr.addColorStop(1, rgba(SKIN_HI, 0));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rot, 0, TAU);
      ctx.fill();
    };
    bulge(-0.28 * s, -0.06 * s, 0.16 * s, 0.18 * s, 0.25, 0.48);
    bulge(0.31 * s, 0.01 * s, 0.17 * s, 0.16 * s, -0.2, 0.44);
    bulge(-0.56 * s, -0.36 * s, 0.12 * s, 0.1 * s, -0.5, 0.35);

    // 底部环境暗影 + 顶部暖金受光亮边
    ctx.strokeStyle = 'rgba(0,0,0,0.48)';
    ctx.lineWidth = lw(0.07);
    polyline(ctx, E.bot);
    ctx.stroke();
    ctx.strokeStyle = rgba(RIM, 0.72);
    ctx.lineWidth = lw(0.013);
    polyline(ctx, E.top);
    ctx.stroke();

    ctx.restore(); // 结束躯干 clip
    ribbonPath(ctx, S, 1);
    ctx.strokeStyle = OUT;
    ctx.lineWidth = lw(0.0065);
    ctx.stroke();
    ctx.restore();

    // ================= 5. 沿脊背重叠的黑曜石背甲板 + 威武弧形脊刺 + 颈脊薄翼膜 =================
    {
      const stepLen = 0.058 * s;
      let lastX = -1e9;
      let lastY = -1e9;
      const seams = [];
      for (let i = 5; i < 120; i++) {
        const sp = S[i];
        const bx = E.top[i][0];
        const by = E.top[i][1];
        if (Math.hypot(bx - lastX, by - lastY) < stepLen * (i > 72 ? 0.78 : 1)) continue;
        lastX = bx;
        lastY = by;
        const nx = sp.ty;
        const ny = -sp.tx;
        const wdt = stepLen * 0.56;
        const hgt = Math.min(0.068 * s, sp[2] * 0.56);
        const x0 = bx - sp.tx * wdt;
        const y0 = by - sp.ty * wdt;
        const x1 = bx + sp.tx * wdt;
        const y1 = by + sp.ty * wdt;
        const gr = ctx.createLinearGradient(bx, by, bx - nx * hgt, by - ny * hgt);
        gr.addColorStop(0, mixc(ARMOR, SKIN_HI, 0.55));
        gr.addColorStop(0.5, ARMOR);
        gr.addColorStop(1, SKIN);
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 - nx * hgt * 0.9 - sp.tx * wdt * 0.15, y0 - ny * hgt * 0.9 - sp.ty * wdt * 0.15);
        ctx.lineTo(x1 - nx * hgt * 0.9 + sp.tx * wdt * 0.15, y1 - ny * hgt * 0.9 + sp.ty * wdt * 0.15);
        ctx.lineTo(x1, y1);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = OUT;
        ctx.lineWidth = lw(0.004);
        ctx.stroke();
        ctx.strokeStyle = rgba(RIM, 0.58);
        ctx.lineWidth = lw(0.003);
        ctx.beginPath();
        ctx.moveTo(x0 - nx * hgt * 0.16, y0 - ny * hgt * 0.16);
        ctx.lineTo(x1 - nx * hgt * 0.16, y1 - ny * hgt * 0.16);
        ctx.stroke();
        seams.push([x1 - nx * hgt * 0.2, y1 - ny * hgt * 0.2, x1 - nx * hgt * 0.85, y1 - ny * hgt * 0.85]);
      }
      // 背甲缝隙熔岩微光
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < seams.length; i++) {
        const [ax, ay, bx2, by2] = seams[i];
        ctx.strokeStyle = rgba(LAVA, (0.45 + 0.25 * Math.sin(t * 2.1 + i * 0.7)) * (0.65 + 0.35 * heat));
        ctx.lineWidth = lw(0.0045);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx2, by2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 颈背至尾部的流线型后掠骨刺（带微弯刀形，颈背连一层燃红薄背鳍膜）
    {
      const tips = [];
      const bases = [];
      let lastX = -1e9;
      let lastY = -1e9;
      for (let i = 5; i < 122; i++) {
        const sp = S[i];
        const frac = i / 127;
        const h = (frac < 0.3 ? lerp(0.068, 0.115, frac / 0.3) : frac < 0.55 ? lerp(0.115, 0.075, (frac - 0.3) / 0.25) : lerp(0.075, 0.022, (frac - 0.55) / 0.45)) * s;
        const bx = E.top[i][0];
        const by = E.top[i][1];
        if (Math.hypot(bx - lastX, by - lastY) < h * 0.76) continue;
        lastX = bx;
        lastY = by;
        const nx = sp.ty;
        const ny = -sp.tx;
        const tx = bx + nx * h + sp.tx * h * 0.58;
        const ty = by + ny * h + sp.ty * h * 0.58;
        tips.push([tx, ty, i]);
        bases.push([bx, by, sp, h]);
      }
      // 颈脊连膜（仅头部后方至肩前）
      const neckTips = tips.filter((p) => p[2] < 48);
      const neckBases = bases.slice(0, neckTips.length);
      if (neckTips.length > 2) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(neckBases[0][0], neckBases[0][1]);
        for (let i = 0; i < neckTips.length; i++) {
          if (i === 0) ctx.lineTo(neckTips[0][0], neckTips[0][1]);
          else {
            const p0 = neckTips[i - 1];
            const p1 = neckTips[i];
            const mx = (p0[0] + p1[0]) * 0.5;
            const my = (p0[1] + p1[1]) * 0.5;
            const b = neckBases[i];
            ctx.quadraticCurveTo(lerp(mx, b[0], 0.32), lerp(my, b[1], 0.32), p1[0], p1[1]);
          }
        }
        for (let i = neckBases.length - 1; i >= 0; i--) ctx.lineTo(neckBases[i][0], neckBases[i][1]);
        ctx.closePath();
        ctx.fillStyle = rgba(MEMB_MID, 0.78);
        ctx.fill();
        ctx.strokeStyle = rgba(MEMB_HI, 0.55);
        ctx.lineWidth = lw(0.003);
        ctx.stroke();
        ctx.restore();
      }
      // 逐根弧形锐刺
      for (let k = 0; k < tips.length; k++) {
        const [tx, ty] = tips[k];
        const [bx, by, sp, h] = bases[k];
        const bw = h * 0.28;
        const gr = ctx.createLinearGradient(bx, by, tx, ty);
        gr.addColorStop(0, BONE_DK);
        gr.addColorStop(0.55, BONE);
        gr.addColorStop(1, '#fff4dc');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.moveTo(bx - sp.tx * bw, by - sp.ty * bw);
        ctx.quadraticCurveTo(bx + sp.ty * h * 0.65, by - sp.tx * h * 0.65, tx, ty);
        ctx.quadraticCurveTo(bx + sp.ty * h * 0.32 + sp.tx * h * 0.35, by - sp.tx * h * 0.32 + sp.ty * h * 0.35, bx + sp.tx * bw, by + sp.ty * bw);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = OUT;
        ctx.lineWidth = lw(0.003);
        ctx.stroke();
      }
    }

    // 锋利双倒钩黑曜龙尾刃（告别灰扁树叶）
    {
      const tip = S[127];
      const ang = Math.atan2(tip.ty, tip.tx);
      ctx.save();
      ctx.translate(tip[0], tip[1]);
      ctx.rotate(ang);
      const L = 0.25 * s;
      const W2 = 0.088 * s;
      ctx.fillStyle = linear(ctx, -0.02 * s, 0, L, 0, [[0, SKIN2], [0.4, ARMOR], [0.78, BONE], [1, '#fff6e4']]);
      ctx.beginPath();
      ctx.moveTo(-0.02 * s, 0);
      ctx.lineTo(L * 0.24, -W2);
      ctx.lineTo(L * 0.38, -W2 * 0.42);
      ctx.lineTo(L, 0);
      ctx.lineTo(L * 0.38, W2 * 0.42);
      ctx.lineTo(L * 0.24, W2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = OUT;
      ctx.lineWidth = lw(0.0045);
      ctx.stroke();
      // 尾刃中央熔岩脊脉
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = rgba(LAVA, 0.78 * (0.6 + 0.4 * heat));
      ctx.lineWidth = lw(0.006);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(L * 0.76, 0);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }

    // ================= 6. 近侧前后腿 + 近侧巨翼 + 龙头 =================
    limb(poseLeg(hindBase, hindTuck, hindFwd), true, 3, swing);
    limb(poseLeg(foreBase, foreTuck, foreFwd), true, 3, -swing);
    const nearWing = drawWing(true);
    drawDragonHead(ctx, s, t, q, g, { SKIN, SKIN2, SKIN_HI, ARMOR, BONE, BONE_DK, RIM, LAVA, EYE, eyeGlow, dark, heat, OUT, kind, toneA, fallen, rebirth });

    // ================= 7. 技能特效（喷火、寒冰、雷击、狂暴火星、黑龙烟雾） =================
    const mouth = [g.mouthX * s, (g.mouthY - 0.12) * s];
    const jetAng = Math.PI - 0.08 + q.hang * 0.6;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (kind === 'fire') {
      if (q.stage === 'warn') glow(ctx, mouth[0] + 0.02 * s, mouth[1], s * (0.1 + 0.28 * q.k), '#ffd070', 0.35 + 0.5 * q.k, true);
      else flameJet(ctx, mouth[0], mouth[1], jetAng, 1.45 * s, 0.34 * s, t, q.jet);
    } else if (kind === 'ice') {
      if (q.stage === 'warn') {
        for (let i = 0; i < 7; i++) {
          const u = (t * 0.6 + i / 7) % 1;
          glow(ctx, mouth[0] - u * 0.25 * s, mouth[1] + u * 0.12 * s, s * (0.05 + u * 0.1), '#bfe8ff', (1 - u) * 0.35 * q.k);
        }
        glow(ctx, mouth[0], mouth[1], s * (0.08 + 0.2 * q.k), '#9fdcff', 0.25 + 0.5 * q.k, true);
      } else iceJet(ctx, mouth[0], mouth[1], jetAng, 1.45 * s, 0.34 * s, t, q.jet);
    } else if (kind === 'bolt') {
      const orbX = mouth[0] + 0.05 * s;
      const orbY = mouth[1] - 0.48 * s;
      if (q.orb > 0.02) {
        const R = s * (0.05 + 0.07 * q.orb);
        glow(ctx, orbX, orbY, R * 3.2, '#6a90ff', 0.28 * q.orb);
        glow(ctx, orbX, orbY, R * 1.8, '#bfd4ff', 0.5 * q.orb);
        glow(ctx, orbX, orbY, R * 0.9, '#ffffff', 0.85 * q.orb);
        ctx.strokeStyle = rgba('#dfeaff', 0.8 * q.orb);
        ctx.lineWidth = lw(0.006);
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(orbX, orbY, R * (1.3 + i * 0.45), t * (3 + i) + i * 2, t * (3 + i) + i * 2 + 1.6);
          ctx.stroke();
        }
      }
      const fr = Math.floor(t * 14);
      const n = 2 + Math.round((cast ? 1 : q.k) * 5);
      const tipList = [...nearWing.tips, ...farWing.tips];
      for (let i = 0; i < n; i++) {
        const [tx, ty] = tipList[i % tipList.length];
        veins(ctx, tx, ty, 0.24 * s, -1.6 + (i % 3) * 0.5, 2, '#bfe4ff', 0.5 + 0.4 * (cast ? 1 : q.k), fr * 5 + i * 11, s * 0.014);
      }
      if (q.beam > 0.02) {
        const fr2 = Math.floor(t * 18);
        const x1 = mouth[0] - 1.7 * s;
        const y1 = mouth[1] + 0.16 * s;
        const main = jag(mouth[0], mouth[1], x1, y1, fr2 * 3 + 1, 0.28 * s, 5);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (const [wd, col, al] of [[0.05, '#5a7aff', 0.22], [0.022, '#9fc0ff', 0.55], [0.008, '#ffffff', 0.95]]) {
          ctx.strokeStyle = rgba(col, al * q.beam);
          ctx.lineWidth = wd * s;
          polyline(ctx, main);
          ctx.stroke();
        }
        for (let b = 0; b < 3; b++) {
          const at = main[Math.floor(main.length * (0.25 + b * 0.22))];
          const br = jag(at[0], at[1], at[0] - (0.25 + b * 0.05) * s, at[1] + (b % 2 ? 0.3 : -0.25) * s, fr2 * 5 + b, 0.14 * s, 4);
          ctx.strokeStyle = rgba('#cfe0ff', 0.7 * q.beam);
          ctx.lineWidth = lw(0.006);
          polyline(ctx, br);
          ctx.stroke();
        }
        glow(ctx, mouth[0], mouth[1], s * 0.2, '#bfd4ff', 0.7 * q.beam);
        glow(ctx, x1, y1, s * 0.3, '#8fb4ff', 0.5 * q.beam);
      }
    }
    if (rage || dark > 0.5 || fallen) {
      const rc = dark > 0.5 ? '#ff1a4a' : '#ff3a1a';
      glow(ctx, 0, -0.1 * s, s * 1.1, rc, fallen ? 0.04 + 0.2 * rebirth : 0.1 + 0.05 * Math.sin(t * 6) + (rage ? 0.05 : 0));
      const r2 = seeded(17);
      for (let i = 0; i < (rage ? 12 : 6); i++) {
        const u = (t * 0.7 + r2()) % 1;
        const px = (r2() - 0.5) * 1.8 * s;
        const py = -0.1 * s - u * 0.6 * s;
        ctx.globalAlpha = (1 - u) * 0.8 * (fallen ? 0.4 + 0.6 * rebirth : 1);
        glow(ctx, px, py, s * 0.015 * (1 + r2()), i % 2 ? '#ffb040' : '#ff5a2a', 0.9);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    if (dark > 0.5 || fallen) {
      const r3 = seeded(23);
      for (let i = 0; i < 8; i++) {
        const u = (t * 0.35 + r3()) % 1;
        const px = (-0.5 + r3() * 1.3) * s;
        const py = (-0.1 - u * 0.7) * s;
        glow(ctx, px, py, s * (0.06 + u * 0.1), '#12081a', (1 - u) * 0.3 * (fallen ? 0.5 + 0.5 * (1 - rebirth) : 1));
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    {
      const r4 = seeded(29);
      const n = fallen ? 4 : rage ? 16 : 10;
      for (let i = 0; i < n; i++) {
        const u = (t * (0.18 + r4() * 0.2) + r4()) % 1;
        const px = (-0.45 + r4() * 1.3 + Math.sin(t + i) * 0.03) * s;
        const py = (-0.2 - u * 0.75) * s;
        glow(ctx, px, py, s * 0.012 * (1 + r4()), i % 3 ? LAVA : '#ffd890', 0.8 * (1 - u) * (0.5 + 0.5 * Math.sin(t * 7 + i * 3)) * (fallen ? 0.4 + 0.6 * rebirth : 1));
      }
    }
    ctx.restore();

    ctx.restore();
  };
})((globalThis.TD = globalThis.TD || {}));
