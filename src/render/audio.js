// 合成音效（原型阶段不使用音频文件，设计书 11 章、17.2）
(function (TD) {
  'use strict';

  const A = (TD.audio = {
    enabled: true,
    ctx: null,
    last: {},
  });

  function ensure() {
    if (A.ctx) return A.ctx;
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    A.ctx = new AC();
    A.master = A.ctx.createGain();
    A.master.gain.value = 0.35 * A.volume;
    // 软限幅压缩器：密集交火或大技能并发时避免音频削波炸音
    if (typeof A.ctx.createDynamicsCompressor === 'function') {
      const comp = A.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.12;
      A.master.connect(comp);
      comp.connect(A.ctx.destination);
      A.limiter = comp;
    } else {
      A.master.connect(A.ctx.destination);
    }
    return A.ctx;
  }

  // 音量 0–1（设计书 49）
  A.volume = 1;
  A.setVolume = function (v) {
    A.volume = Math.max(0, Math.min(1, v));
    if (A.master) A.master.gain.value = 0.35 * A.volume;
  };

  // 手机浏览器的限制（设计书 125）：触摸时 pointerdown 不算"用户操作"，要等手指抬起（pointerup / touchend / click）才允许出声；
  // iOS 的静音拨片还会把网页音频一起静音，除非把音频会话设成"播放"类。所以：每次交互都试着解锁，直到真的 running 为止
  let iosFixed = false;
  let iosBusy = false;
  function iosFix() {
    if (iosFixed || iosBusy) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession) navigator.audioSession.type = 'playback'; // iOS 17+
    } catch (e) {
      /* 不支持就算了 */
    }
    try {
      // 老一点的 iOS：播一小段无声的 <audio>，网页音频才会跟着变成"播放"类，静音拨片不再管它。
      // 要在真正的用户操作里播才成功，所以没成功就下次交互再试
      const a = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=');
      a.setAttribute('playsinline', '');
      const p = a.play();
      if (p && p.then) {
        iosBusy = true;
        p.then(
          () => {
            iosFixed = true;
            iosBusy = false;
          },
          () => {
            iosBusy = false;
          }
        );
      } else iosFixed = true;
    } catch (e) {
      iosFixed = true; // 没有 Audio 就算了
    }
  }
  A.unlock = function () {
    const ctx = ensure();
    if (!ctx) return false;
    if (ctx.state !== 'running') {
      try {
        const p = ctx.resume();
        if (p && p.catch) p.catch(() => {});
      } catch (e) {
        /* 下次交互再试 */
      }
    }
    iosFix();
    return ctx.state === 'running';
  };

  function tone(freq, dur, type, vol, slide, delay) {
    const ctx = A.ctx;
    const t0 = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.3, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(A.dest || A.master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  let sharedNoiseBuf = null;
  function getNoiseBuffer(ctx) {
    if (sharedNoiseBuf && sharedNoiseBuf.sampleRate === ctx.sampleRate) return sharedNoiseBuf;
    const len = Math.max(1024, Math.floor(ctx.sampleRate * 1.0));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    sharedNoiseBuf = buf;
    return buf;
  }

  function noise(dur, vol, filterFreq) {
    const ctx = A.ctx;
    const t0 = ctx.currentTime;
    const dSec = Math.max(0.02, Math.min(1.0, dur || 0.08));
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filterFreq || 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol || 0.3, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dSec);
    src.connect(f);
    f.connect(g);
    g.connect(A.dest || A.master);
    src.start(t0, Math.random() * Math.max(0, 1.0 - dSec), dSec);
  }

  const SOUNDS = {
    shoot: () => tone(880, 0.06, 'triangle', 0.08, 0.6),
    hit: () => tone(320, 0.05, 'square', 0.04, 0.5),
    crit: () => {
      // "当当"：呼应主角名字
      tone(1320, 0.18, 'triangle', 0.22, 0.98);
      tone(1980, 0.12, 'sine', 0.1, 0.98);
    },
    pop: () => tone(520, 0.09, 'sine', 0.12, 1.8),
    coin: () => {
      tone(1400, 0.06, 'square', 0.06);
      tone(2100, 0.1, 'square', 0.05, 1, 0.05);
    },
    wall: () => noise(0.08, 0.12, 500),
    bigWall: () => {
      noise(0.4, 0.5, 300);
      tone(90, 0.4, 'sine', 0.4, 0.5);
    },
    skill: () => {
      tone(523, 0.12, 'triangle', 0.2);
      tone(784, 0.18, 'triangle', 0.2, 1, 0.08);
    },
    drum: () => {
      tone(110, 0.15, 'sine', 0.5, 0.6);
      tone(110, 0.15, 'sine', 0.5, 0.6, 0.18);
    },
    thunder: () => {
      noise(0.5, 0.45, 2500);
      tone(60, 0.5, 'sawtooth', 0.2, 0.5);
    },
    frost: () => tone(1800, 0.4, 'sine', 0.12, 0.4),
    heal: () => {
      tone(660, 0.12, 'sine', 0.15);
      tone(880, 0.2, 'sine', 0.15, 1, 0.1);
    },
    boom: () => {
      noise(0.35, 0.5, 900);
      tone(120, 0.3, 'sine', 0.3, 0.4);
    },
    warn: () => {
      tone(440, 0.15, 'square', 0.12);
      tone(440, 0.15, 'square', 0.12, 1, 0.3);
    },
    interrupt: () => {
      tone(300, 0.08, 'square', 0.2);
      tone(1500, 0.25, 'triangle', 0.2, 0.8, 0.05);
    },
    wave: () => {
      tone(392, 0.12, 'triangle', 0.15);
      tone(523, 0.18, 'triangle', 0.15, 1, 0.12);
    },
    bossDie: () => {
      noise(0.6, 0.4, 800);
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.18, 1, i * 0.1));
    },
    win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.2, 1, i * 0.12)),
    lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, 0.98, i * 0.2)),
    click: () => tone(700, 0.04, 'sine', 0.12),
    buy: () => {
      tone(988, 0.07, 'square', 0.08);
      tone(1319, 0.14, 'square', 0.08, 1, 0.07);
    },
    error: () => tone(160, 0.15, 'square', 0.12),
    // 第六章（设计书 34.1）
    dodge: () => tone(1400, 0.08, 'sine', 0.06, 0.5),
    shear: () => {
      noise(0.04, 0.25, 4000);
      noise(0.04, 0.25, 4000);
      tone(2200, 0.05, 'square', 0.05, 0.8, 0.12);
    },
    zap: () => {
      tone(180, 0.25, 'sawtooth', 0.15, 2.5);
      noise(0.2, 0.2, 3000);
    },
    gust: () => noise(0.9, 0.35, 600),
    bolt: () => {
      noise(0.7, 0.6, 2200);
      tone(50, 0.7, 'sawtooth', 0.3, 0.5);
    },
    ding: () => tone(1760, 0.2, 'triangle', 0.15),
    bell: () => {
      tone(2093, 0.35, 'sine', 0.12);
      tone(3136, 0.25, 'sine', 0.06, 1, 0.01);
    },
    streak: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.12, 'triangle', 0.14, 1, i * 0.06)),
    // 战利品 / 精英 / 点击操作（设计书 179）
    dropAppear: () => tone(1568, 0.08, 'sine', 0.07, 1.3),
    dropGet: () => {
      tone(988, 0.08, 'triangle', 0.16);
      tone(1319, 0.1, 'triangle', 0.16, 1, 0.06);
      tone(1760, 0.16, 'triangle', 0.14, 1, 0.12);
    },
    eliteAppear: () => {
      tone(392, 0.3, 'sawtooth', 0.1, 0.9);
      tone(587, 0.3, 'triangle', 0.08, 1, 0.12);
    },
    focusTap: () => tone(1200, 0.05, 'square', 0.07, 0.8),
    repair: () => {
      noise(0.1, 0.1, 900);
      tone(440, 0.16, 'triangle', 0.15, 1.3);
    },
    // 第七章（设计书 52.6）
    bubblePop: () => tone(900, 0.06, 'sine', 0.1, 2.2),
    shell: () => tone(320, 0.07, 'square', 0.06, 0.7),
    spikes: () => {
      noise(0.08, 0.2, 5000);
      tone(1200, 0.06, 'triangle', 0.06, 0.6);
    },
    splash: () => noise(0.25, 0.18, 1200),
    clam: () => {
      tone(220, 0.12, 'triangle', 0.15, 0.6);
      tone(660, 0.18, 'sine', 0.08, 1.2, 0.05);
    },
    // 道具与城墙（设计书 64.7）
    item_firebomb: () => {
      noise(0.5, 0.4, 1400);
      tone(220, 0.4, 'sawtooth', 0.14, 0.4);
      tone(90, 0.45, 'sine', 0.3, 0.5);
    },
    item_bomb: () => {
      noise(0.45, 0.55, 800);
      tone(110, 0.45, 'sine', 0.4, 0.35);
      tone(55, 0.6, 'sine', 0.3, 0.6, 0.05);
    },
    item_patch: () => [523, 659, 784].forEach((f, i) => tone(f, 0.22, 'triangle', 0.26, 1, i * 0.07)),
    item_haste: () => {
      [392, 523, 659, 880].forEach((f, i) => tone(f, 0.1, 'square', 0.07, 1, i * 0.05));
      noise(0.3, 0.12, 4000);
    },
    item_freeze: () => {
      tone(2400, 0.7, 'sine', 0.12, 0.4);
      tone(3200, 0.5, 'triangle', 0.07, 0.5, 0.05);
      noise(0.4, 0.15, 6000);
    },
    item_charm: () => [880, 1109, 1319, 1760].forEach((f, i) => tone(f, 0.3, 'sine', 0.2, 1, i * 0.08)),
    item_thunderScroll: () => {
      noise(0.5, 0.5, 3000);
      tone(70, 0.6, 'sawtooth', 0.22, 0.5);
      tone(1400, 0.15, 'square', 0.08, 0.3, 0.02);
    },
    item_bigBomb: () => {
      noise(0.9, 0.7, 700);
      tone(80, 0.9, 'sine', 0.5, 0.3);
      tone(45, 1.1, 'sine', 0.4, 0.6, 0.08);
      tone(160, 0.5, 'sawtooth', 0.12, 0.3);
    },
    item_barrier: () => {
      [330, 495, 660].forEach((f, i) => tone(f, 0.8, 'sine', 0.12, 1.02, i * 0.05));
      tone(1320, 0.6, 'triangle', 0.06, 1, 0.1);
    },
    item_warBanner: () => {
      tone(98, 0.5, 'sawtooth', 0.12, 1);
      tone(147, 0.5, 'sawtooth', 0.1, 1, 0.05);
      tone(196, 0.9, 'sawtooth', 0.12, 1, 0.12);
      tone(70, 0.3, 'sine', 0.45, 0.6);
    },
    item_quake: () => {
      noise(1.2, 0.6, 350);
      tone(40, 1.2, 'sine', 0.55, 0.7);
      tone(60, 1, 'sawtooth', 0.15, 0.5);
    },
    item_blizzard: () => {
      noise(1.6, 0.35, 5000);
      [2093, 2637, 3136, 3951].forEach((f, i) => tone(f, 0.9, 'sine', 0.06, 0.7, i * 0.12));
      tone(120, 1.2, 'sine', 0.2, 0.6);
    },
    item_flood: () => {
      noise(1.8, 0.5, 700);
      tone(65, 1.6, 'sine', 0.4, 0.6);
      tone(130, 1.2, 'triangle', 0.12, 1.4, 0.2);
    },
    item_holyLight: () => {
      [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 1.1, 'sine', 0.18, 1, i * 0.09));
      tone(262, 1.4, 'triangle', 0.252);
    },
    item_meteor: () => {
      tone(900, 0.8, 'sawtooth', 0.08, 0.2);
      noise(0.8, 0.2, 1500);
      tone(50, 0.9, 'sine', 0.3, 0.6, 0.6);
    },
    item_chrono: () => {
      tone(1760, 0.14, 'sine', 0.22);
      tone(1320, 0.14, 'sine', 0.22, 1, 0.16);
      tone(880, 0.14, 'sine', 0.22, 1, 0.32);
      tone(440, 0.8, 'triangle', 0.308, 0.5, 0.5);
    },
    // 终极技能 CG（设计书 133）：拉弓时音调一路升高、带闪烁的高音；松手一声闷响 + 破空
    ult_charge: () => {
      tone(98, 2.6, 'sawtooth', 0.09, 4.2);
      tone(196, 2.6, 'sine', 0.12, 5.5);
      noise(2.4, 0.1, 1200);
      for (let i = 0; i < 9; i++) tone(1800 + i * 260, 0.18, 'sine', 0.05, 1.2, 0.8 + i * 0.22);
    },
    ult_release: () => {
      tone(70, 0.9, 'sine', 0.45, 0.35);
      noise(1.1, 0.45, 2400);
      tone(1320, 0.9, 'triangle', 0.12, 3.2, 0.05);
      tone(2640, 0.7, 'sine', 0.07, 2, 0.1);
    },
    // v1.05 新增道具的音效（设计书 107）
    item_spikeTrap: () => {
      noise(0.15, 0.4, 3000);
      [180, 240, 300].forEach((f, i) => tone(f, 0.12, 'square', 0.12, 0.6, i * 0.04));
    },
    item_smokeBomb: () => {
      noise(0.9, 0.3, 900);
      tone(140, 0.5, 'sine', 0.2, 0.6);
    },
    item_bandage: () => [392, 494, 587].forEach((f, i) => tone(f, 0.25, 'sine', 0.18, 1, i * 0.1)),
    item_whetstone: () => {
      noise(0.5, 0.25, 7000);
      tone(2600, 0.3, 'triangle', 0.07, 0.7);
      tone(3400, 0.2, 'sine', 0.05, 0.7, 0.12);
    },
    item_luckyCoin: () => {
      [1319, 1760, 2093, 2637].forEach((f, i) => tone(f, 0.18, 'square', 0.07, 1, i * 0.06));
      tone(2093, 0.5, 'sine', 0.08, 1, 0.3);
    },
    item_ropeNet: () => {
      noise(0.35, 0.25, 2200);
      tone(330, 0.25, 'triangle', 0.14, 0.5);
    },
    item_firecracker: () => {
      for (let i = 0; i < 8; i++) {
        tone(900 + i * 70, 0.04, 'square', 0.1, 0.4, i * 0.05);
        noise(0.05, 0.2, 5000);
      }
    },
    item_oilFlask: () => {
      tone(180, 0.3, 'sine', 0.2, 0.5);
      noise(0.5, 0.18, 600);
      tone(90, 0.5, 'triangle', 0.14, 0.7, 0.1);
    },
    item_woodShield: () => {
      tone(150, 0.2, 'triangle', 0.3, 0.6);
      tone(220, 0.15, 'square', 0.1, 0.7, 0.04);
      noise(0.2, 0.2, 1200);
    },
    item_farsightPotion: () => {
      [660, 880, 1175].forEach((f, i) => tone(f, 0.3, 'sine', 0.14, 1.03, i * 0.08));
      tone(1760, 0.5, 'triangle', 0.05, 1, 0.25);
    },
    item_chainScroll: () => {
      for (let i = 0; i < 6; i++) {
        noise(0.12, 0.3, 3500);
        tone(1200 - i * 120, 0.1, 'sawtooth', 0.1, 0.4, i * 0.06);
      }
      tone(70, 0.5, 'sawtooth', 0.18, 0.5);
    },
    item_poisonFlask: () => {
      noise(0.6, 0.2, 1500);
      [420, 380, 340, 300].forEach((f, i) => tone(f, 0.14, 'sine', 0.12, 1.3, i * 0.09));
    },
    item_mirrorShield: () => {
      [1319, 1760, 2349].forEach((f, i) => tone(f, 0.5, 'triangle', 0.1, 0.98, i * 0.06));
      tone(220, 0.3, 'sine', 0.2, 0.6);
    },
    item_vampDraught: () => {
      tone(180, 0.6, 'sawtooth', 0.12, 0.6);
      tone(300, 0.5, 'sine', 0.14, 1.5, 0.1);
      noise(0.3, 0.12, 900);
    },
    item_earthSpike: () => {
      noise(0.5, 0.5, 450);
      tone(55, 0.5, 'sine', 0.45, 0.6);
      [140, 180, 220].forEach((f, i) => tone(f, 0.1, 'square', 0.1, 0.6, 0.08 + i * 0.05));
    },
    item_glueTrap: () => {
      tone(240, 0.5, 'sine', 0.2, 0.4);
      tone(180, 0.6, 'triangle', 0.14, 0.5, 0.1);
      noise(0.5, 0.14, 700);
    },
    item_rageDraught: () => {
      tone(110, 0.5, 'sawtooth', 0.2, 1.6);
      tone(165, 0.5, 'sawtooth', 0.14, 1.6, 0.05);
      noise(0.4, 0.2, 2500);
      tone(70, 0.3, 'sine', 0.4, 0.6);
    },
    item_thunderStorm: () => {
      for (let i = 0; i < 4; i++) {
        noise(0.35, 0.4, 2800);
        tone(70 + i * 12, 0.4, 'sawtooth', 0.14, 0.5, i * 0.22);
      }
    },
    item_steelArrows: () => {
      [0, 1, 2].forEach((i) => {
        tone(1200, 0.12, 'triangle', 0.09, 0.4, i * 0.06);
        noise(0.08, 0.15, 6000);
      });
      tone(2400, 0.3, 'sine', 0.05, 0.8, 0.2);
    },
    item_dragonBreath: () => {
      noise(1.4, 0.55, 1600);
      tone(70, 1.2, 'sawtooth', 0.25, 0.5);
      tone(140, 1, 'sawtooth', 0.12, 0.6, 0.1);
      tone(45, 1.2, 'sine', 0.4, 0.6, 0.15);
    },
    item_blackHole: () => {
      tone(900, 1.4, 'sine', 0.14, 0.12);
      tone(450, 1.4, 'triangle', 0.12, 0.12, 0.1);
      noise(1.4, 0.2, 400);
      tone(40, 1.6, 'sine', 0.4, 0.8, 0.2);
    },
    item_sanctuary: () => {
      [262, 392, 523, 659, 784].forEach((f, i) => tone(f, 1.6, 'sine', 0.14, 1, i * 0.1));
      tone(1047, 1.4, 'triangle', 0.06, 1, 0.5);
    },
    item_phoenixFeather: () => {
      [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.5, 'triangle', 0.14, 1.05, i * 0.07));
      noise(0.8, 0.14, 3500);
      tone(196, 1.2, 'sine', 0.2, 1.3, 0.2);
    },
    item_stormCall: () => {
      for (let i = 0; i < 6; i++) {
        noise(0.4, 0.45, 2800);
        tone(60 + i * 8, 0.5, 'sawtooth', 0.14, 0.5, i * 0.18);
      }
      noise(1.6, 0.18, 900);
    },
    item_timeLoop: () => {
      [880, 784, 659, 523, 440, 523, 659, 880].forEach((f, i) => tone(f, 0.12, 'sine', 0.2, 1, i * 0.08));
      tone(220, 0.8, 'triangle', 0.2, 0.6, 0.7);
    },
    item_godWrath: () => {
      noise(1.2, 0.7, 3200);
      tone(55, 1.2, 'sawtooth', 0.3, 0.5);
      tone(1760, 0.3, 'square', 0.1, 0.3, 0.02);
      [523, 784, 1047].forEach((f, i) => tone(f, 1, 'sine', 0.12, 1, 0.3 + i * 0.1));
    },
    item_goldenArrow: () => {
      tone(1568, 0.2, 'triangle', 0.14, 1.3);
      tone(2093, 0.4, 'sine', 0.1, 1.2, 0.05);
      noise(0.2, 0.14, 7000);
      [1319, 1760, 2349].forEach((f, i) => tone(f, 0.3, 'sine', 0.06, 1, 0.2 + i * 0.07));
    },
    item_plague: () => {
      noise(1.4, 0.25, 700);
      tone(98, 1.4, 'sawtooth', 0.1, 0.7);
      [330, 310, 290, 270, 250].forEach((f, i) => tone(f, 0.2, 'triangle', 0.1, 1.1, i * 0.13));
    },
    item_shadowLegion: () => {
      [196, 147, 110].forEach((f, i) => tone(f, 0.9, 'sawtooth', 0.12, 0.8, i * 0.12));
      noise(0.6, 0.2, 1100);
      tone(880, 0.5, 'sine', 0.06, 0.5, 0.3);
    },
    meteorHit: () => {
      noise(0.6, 0.6, 600);
      tone(70, 0.6, 'sine', 0.5, 0.4);
    },
    scrollBolt: () => {
      noise(0.25, 0.3, 4000);
      tone(900, 0.2, 'sawtooth', 0.1, 0.3);
    },
    barrierBreak: () => {
      tone(1400, 0.35, 'triangle', 0.12, 0.3);
      noise(0.3, 0.2, 5000);
    },
    wallBreak: () => {
      noise(0.7, 0.55, 500);
      tone(70, 0.6, 'sine', 0.45, 0.5);
      tone(150, 0.3, 'square', 0.08, 0.4, 0.05);
    },
    wallCollapse: () => {
      noise(1.8, 0.7, 450);
      tone(48, 1.8, 'sine', 0.55, 0.5);
      tone(95, 1.2, 'sawtooth', 0.14, 0.4, 0.1);
    },
    // ---- 新玩法的专属音效（设计书 214） ----
    // 完美防守：明亮的大三和弦琶音 + 高音铃，连击越多音越高（e.streak 由调用方换算成 step）
    perfect: (step) => {
      const k = Math.pow(2, Math.min(4, step || 0) / 12);
      [523, 659, 784, 1047].forEach((f, i) => tone(f * k, 0.16, 'triangle', 0.12, 1, i * 0.05));
      tone(2093 * k, 0.4, 'sine', 0.06, 1, 0.2);
    },
    // 翻牌：纸片翻过去的沙沙声 + 一个小上滑音
    cardFlip: () => {
      noise(0.07, 0.12, 3200);
      tone(660, 0.09, 'triangle', 0.1, 1.5, 0.02);
    },
    // 翻到银币：再加一串清脆的高音
    cardSilver: () => {
      [1319, 1568, 2093, 2637].forEach((f, i) => tone(f, 0.18, 'sine', 0.09, 1, 0.08 + i * 0.06));
    },
    // 契约：低沉的不协和音 + 下滑，像签下了什么
    pact: () => {
      tone(110, 0.9, 'sawtooth', 0.12, 0.7);
      tone(155.6, 0.9, 'sawtooth', 0.08, 0.7, 0.02);
      tone(233, 0.6, 'triangle', 0.08, 0.5, 0.25);
      noise(0.5, 0.12, 300);
    },
    // 羁绊达成：两个音"咔嗒"扣上，再一个上行五度
    synergy: () => {
      tone(784, 0.08, 'square', 0.08);
      tone(988, 0.08, 'square', 0.08, 1, 0.07);
      tone(1175, 0.35, 'triangle', 0.13, 1, 0.14);
      tone(1760, 0.35, 'sine', 0.07, 1, 0.2);
    },
    // 最快通关新纪录
    record: () => [880, 1109, 1319, 1760].forEach((f, i) => tone(f, 0.2, 'sine', 0.1, 1, i * 0.08)),
  };

  // 雇佣兵专属音效（设计书 184）：整体偏低（增益 0.06–0.14），不压过英雄的主声音；同屏多兵靠 MIN_GAP 限流
  // 命名：merc_<兵种>_<atk|hurt|die|deploy>，另有 merc_rank / merc_rally / merc_charge / merc_heal
  const MERC_TYPES = ['swordsman', 'guard', 'archer', 'mage', 'cleric', 'knight', 'engineer'];
  Object.assign(SOUNDS, {
    // 出手
    merc_swordsman_atk: () => {
      // 金属挥砍：短促的高频噪声 + 一声清脆的金属泛音
      noise(0.07, 0.1, 5200);
      tone(1500, 0.09, 'triangle', 0.07, 0.55);
    },
    merc_guard_atk: () => {
      // 盾击：闷沉的低频撞击
      tone(120, 0.14, 'sine', 0.14, 0.5);
      noise(0.08, 0.1, 380);
    },
    merc_archer_atk: () => {
      // 弓弦 + 箭羽
      tone(300, 0.05, 'triangle', 0.09, 2.2);
      noise(0.09, 0.07, 6500);
    },
    merc_mage_atk: () => {
      // 咒音：升调的正弦 + 高音泛光
      tone(660, 0.16, 'sine', 0.1, 1.7);
      tone(1320, 0.14, 'triangle', 0.05, 1.3, 0.04);
    },
    merc_knight_atk: () => {
      // 骑枪刺击：低沉有力
      noise(0.06, 0.09, 2200);
      tone(180, 0.12, 'sawtooth', 0.07, 0.6);
    },
    merc_cleric_atk: () => tone(880, 0.08, 'sine', 0.06),
    // 工程兵（设计书 196）：扳手敲击、布置陷阱的咔哒声
    merc_engineer_atk: () => {
      tone(980, 0.05, 'square', 0.06, 0.7);
      noise(0.05, 0.07, 4200);
    },
    merc_engineer_hurt: () => {
      tone(480, 0.07, 'square', 0.06, 0.55);
      noise(0.05, 0.06, 2400);
    },
    merc_engineer_die: () => {
      tone(380, 0.3, 'triangle', 0.09, 0.4);
      noise(0.14, 0.08, 1800);
    },
    merc_engineer_deploy: () => {
      tone(1040, 0.05, 'square', 0.06);
      tone(1320, 0.05, 'square', 0.06, 1, 0.07);
      noise(0.06, 0.05, 3000);
    },
    merc_charge: () => {
      // 骑士冲锋撞击：一串马蹄 + 重击
      [0, 0.05, 0.1].forEach((d) => {
        tone(95, 0.06, 'sine', 0.12, 0.7, d);
        noise(0.04, 0.06, 700);
      });
      tone(70, 0.28, 'sine', 0.14, 0.4, 0.14);
      noise(0.2, 0.12, 900);
    },
    merc_heal: () => {
      // 牧师治疗：柔和的大三和弦琶音
      [523, 659, 784].forEach((f, i) => tone(f, 0.28, 'sine', 0.08, 1, i * 0.07));
    },
    // 受击（按材质：布衣 / 铁甲 / 木盾）
    merc_swordsman_hurt: () => {
      tone(700, 0.06, 'square', 0.06, 0.5);
      noise(0.05, 0.07, 3000);
    },
    merc_guard_hurt: () => {
      tone(210, 0.1, 'triangle', 0.1, 0.6);
      noise(0.06, 0.07, 500);
    },
    merc_archer_hurt: () => tone(420, 0.08, 'triangle', 0.07, 0.6),
    merc_mage_hurt: () => tone(520, 0.1, 'sine', 0.07, 0.6),
    merc_cleric_hurt: () => tone(600, 0.09, 'sine', 0.07, 0.65),
    merc_knight_hurt: () => {
      tone(260, 0.09, 'square', 0.06, 0.5);
      noise(0.06, 0.08, 1500);
    },
    // 阵亡：音调下坠，重甲多一声闷响
    merc_swordsman_die: () => {
      tone(440, 0.28, 'triangle', 0.1, 0.4);
      noise(0.1, 0.07, 2000);
    },
    merc_guard_die: () => {
      tone(150, 0.4, 'sine', 0.14, 0.4);
      noise(0.2, 0.1, 400);
    },
    merc_archer_die: () => tone(520, 0.3, 'triangle', 0.09, 0.4),
    merc_mage_die: () => {
      tone(880, 0.4, 'sine', 0.09, 0.3);
      tone(440, 0.4, 'triangle', 0.05, 0.4, 0.05);
    },
    merc_cleric_die: () => [659, 523, 392].forEach((f, i) => tone(f, 0.25, 'sine', 0.08, 0.95, i * 0.1)),
    merc_knight_die: () => {
      tone(110, 0.45, 'sine', 0.14, 0.4);
      noise(0.25, 0.1, 700);
      tone(300, 0.2, 'square', 0.04, 0.5, 0.05);
    },
    // 雇佣到场：每个兵种一小段号角 / 鼓点
    merc_swordsman_deploy: () => {
      tone(392, 0.1, 'sawtooth', 0.07);
      tone(523, 0.16, 'sawtooth', 0.07, 1, 0.1);
    },
    merc_guard_deploy: () => {
      tone(90, 0.14, 'sine', 0.14, 0.7);
      tone(90, 0.14, 'sine', 0.14, 0.7, 0.16);
    },
    merc_archer_deploy: () => {
      tone(587, 0.08, 'triangle', 0.09);
      tone(784, 0.12, 'triangle', 0.09, 1, 0.08);
    },
    merc_mage_deploy: () => [523, 784, 1047].forEach((f, i) => tone(f, 0.18, 'sine', 0.08, 1, i * 0.07)),
    merc_cleric_deploy: () => {
      tone(523, 0.2, 'sine', 0.08);
      tone(659, 0.2, 'sine', 0.08, 1, 0.06);
      tone(784, 0.3, 'sine', 0.08, 1, 0.12);
    },
    merc_knight_deploy: () => {
      tone(294, 0.12, 'sawtooth', 0.08);
      tone(294, 0.12, 'sawtooth', 0.08, 1, 0.14);
      tone(392, 0.3, 'sawtooth', 0.09, 1, 0.28);
      tone(80, 0.2, 'sine', 0.14, 0.6);
    },
    // 老兵晋升：升调琶音
    merc_rank: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, 'triangle', 0.09, 1, i * 0.055)),
    // 集结令：号角（五度双音）+ 低鼓
    merc_rally: () => {
      tone(196, 0.45, 'sawtooth', 0.09);
      tone(294, 0.45, 'sawtooth', 0.07, 1, 0.02);
      tone(392, 0.6, 'sawtooth', 0.08, 1, 0.3);
      tone(100, 0.2, 'sine', 0.14, 0.6);
      tone(100, 0.2, 'sine', 0.14, 0.6, 0.3);
    },
  });
  A.mercTypes = MERC_TYPES;
  // 按事件 + 兵种取音效名；兵种未知则回退到剑士
  A.mercSound = function (kind, type) {
    const t = MERC_TYPES.indexOf(type) >= 0 ? type : 'swordsman';
    return 'merc_' + t + '_' + kind;
  };

  // 同一种音效有最小间隔，避免成群怪物时刺耳
  const MIN_GAP = { hit: 0.05, pop: 0.04, wall: 0.12, shoot: 0.07, coin: 0.06, crit: 0.08, dodge: 0.1, shear: 0.15, zap: 0.3, bubblePop: 0.06, dropAppear: 0.15, dropGet: 0.08, focusTap: 0.08, repair: 0.3, shell: 0.12, spikes: 0.1, splash: 0.2, meteorHit: 0.15, scrollBolt: 0.1, barrierBreak: 0.3, wallBreak: 0.3 };
  // 雇佣兵音效：同屏最多 6 个兵，按种类限流（出手 / 受击最密，间隔较大）
  MERC_TYPES.forEach((t) => {
    MIN_GAP['merc_' + t + '_atk'] = 0.12;
    MIN_GAP['merc_' + t + '_hurt'] = 0.18;
    MIN_GAP['merc_' + t + '_die'] = 0.15;
    MIN_GAP['merc_' + t + '_deploy'] = 0.2;
  });
  Object.assign(MIN_GAP, { merc_charge: 0.3, merc_heal: 0.4, merc_rank: 0.3, merc_rally: 1 });
  A.SOUNDS = SOUNDS;
  A.MIN_GAP = MIN_GAP;

  const LOUD = /^(item_|meteorHit|wallBreak|wallCollapse|scrollBolt|barrierBreak)/;

  A.play = function (name, arg) {
    if (!A.enabled) return;
    const ctx = ensure();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (MIN_GAP[name] && A.last[name] && now - A.last[name] < MIN_GAP[name]) return;
    A.last[name] = now;
    const fn = SOUNDS[name];
    if (!fn) return;
    // 道具 / 城墙大事件要盖过音乐：走一个增益节点（设计书 64.9）
    if (LOUD.test(name)) {
      if (!A.loud) {
        A.loud = ctx.createGain();
        A.loud.gain.value = 2.4;
        A.loud.connect(A.master);
      }
      A.dest = A.loud;
    }
    fn(arg);
    A.dest = null;
  };
})((globalThis.TD = globalThis.TD || {}));
