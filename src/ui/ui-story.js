// 界面：守城日记、衣柜、结局演出（从 ui.js 拆出，设计书 23.6、28、30）
(function (TD) {
  'use strict';
  // 高清屏（设计书 247）：把一张逻辑尺寸 W×H 的画布改成按倍率画，显示尺寸不变，返回已经缩放好的 2D 上下文
  function hdCtx(cv, W, H) {
    const k = (TD.game && TD.game.hdScale > 1 && TD.game.hdScale) || 1;
    if (k > 1) {
      cv.width = Math.round(W * k);
      cv.height = Math.round(H * k);
      cv.style.width = W + 'px';
      cv.style.height = H + 'px';
    }
    const ctx = cv.getContext('2d');
    if (k > 1) ctx.scale(cv.width / W, cv.height / H);
    return ctx;
  }

  const D = TD.data;
  const P = TD.progression;
  const C = TD.config;
  const UI = TD.ui;
  const _ = UI._;
  const { h, modal, sfx, clear, coinIcon, costEl, starsEl, currencyBar } = _;
  const G = () => _.game;
  const R = () => _.root;
  let screenEl;

  // ================= 守城日记（设计书 28） =================
  function speakerInfo(id, dark) {
    const sp = D.speakers[id];
    if (sp) return { name: sp.name, img: () => (sp.merc ? mercFace(sp.merc, 96) : sp.emoji ? h('div', { class: 'story-emoji' }, sp.emoji) : TD.sprites.heroPortrait(96, undefined, undefined, sp.hero || 'dang')) };
    const def = D.monsters[id];
    return { name: def ? def.name : id, img: () => TD.sprites.portrait(id, 96, { head: true, dark }) };
  }

  // 佣兵团长的头像：用战场上同一套兵的造型画一个站姿
  function mercFace(type, px) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = px * 2;
    cv.style.width = cv.style.height = px + 'px';
    if (TD.mercArt && TD.mercArt.has(type)) {
      const c = cv.getContext('2d');
      const sc = (px * 2 * 0.92) / (type === 'knight' ? 78 : 62);
      c.translate(px * (type === 'knight' ? 0.72 : 0.88), px * 1.96);
      c.scale(sc, sc);
      TD.mercArt.draw(c, type, 0, 0, { t: 1.1, state: 'idle', age: 9, wind: 0, level: 1 }, 1);
    }
    return cv;
  }

  // 对话场景属于哪一章（背景用这一章的场景画）
  function storyChapter(key) {
    const SIDE_BG = { side_ding: 4, side_yan: 5, side_ying: 3, side_mu: 1 }; // 番外的背景：各自的家乡
    if (SIDE_BG[key]) return D.chapters.find((c) => c.id === SIDE_BG[key]);
    const m = /^(ch|pre|post|merc)(\d+)$/.exec(key);
    if (!m) return key === 'dragonFall' ? D.chapters[D.chapters.length - 1] : null;
    return m[1] === 'ch' ? D.chapters.find((c) => c.id === +m[2]) : D.chapterOf(+m[2]);
  }
  // 站在左边的是主角和国王，其余（怪物）站右边
  const LEFT_CAST = ['dang', 'ding', 'yan', 'ying', 'mu', 'king', 'captain'];

  // 对话背景：章节场景（虚化压暗）+ 缓缓上升的萤火 / 深渊紫焰。返回 { el, stop }
  function storyBackdrop(chapter, mood) {
    const wrap = h('div', { class: 'story-bg' });
    const theme = chapter && chapter.theme;
    const back = h('canvas', { class: 'story-bg-scene' });
    // 画在很小的画布上再拉大 = 免费的虚化（不用 CSS filter：带动画的 filter 在软件渲染的手机上很卡）
    back.width = 128;
    back.height = 72;
    try {
      const r = G().renderer;
      const sc = theme && r && r.paintScene && r.paintScene(theme, 5, '5:' + (theme.art || ''));
      if (sc) back.getContext('2d').drawImage(sc.back, 0, 0, 128, 72);
    } catch (e) {
      /* 没有场景就只剩渐变 */
    }
    wrap.appendChild(back);
    const fx = h('canvas', { class: 'story-bg-fx' });
    fx.width = 640;
    fx.height = 360;
    wrap.appendChild(fx);
    let raf = 0;
    let alive = true;
    const lit = !TD.quality || TD.quality.lit === undefined || TD.quality.lit > 0.5;
    if (lit && fx.getContext) {
      const g = fx.getContext('2d');
      const abyss = !!(theme && theme.abyss);
      const color = mood === 'dragon' ? '255,120,70' : abyss ? '196,140,255' : '255,225,150';
      const motes = [];
      for (let i = 0; i < 46; i++) motes.push({ x: Math.random() * 640, y: Math.random() * 360, r: 0.8 + Math.random() * 2.2, v: 6 + Math.random() * 16, ph: Math.random() * 6.28 });
      let last = 0;
      const tick = (now) => {
        if (!alive) return;
        raf = requestAnimationFrame(tick);
        if (now - last < 40) return;
        const dt = Math.min(0.1, (now - last) / 1000 || 0.04);
        last = now;
        g.clearRect(0, 0, 640, 360);
        for (const m of motes) {
          m.y -= m.v * dt;
          m.x += Math.sin(now / 900 + m.ph) * 8 * dt;
          if (m.y < -6) {
            m.y = 366;
            m.x = Math.random() * 640;
          }
          const a = 0.25 + 0.35 * Math.sin(now / 500 + m.ph);
          g.fillStyle = `rgba(${color},${Math.max(0.05, a)})`;
          g.beginPath();
          g.arc(m.x, m.y, m.r, 0, 6.283);
          g.fill();
        }
      };
      raf = requestAnimationFrame(tick);
    }
    return {
      el: wrap,
      stop() {
        alive = false;
        cancelAnimationFrame(raf);
      },
    };
  }

  // 播放一段对话：点击推进（打字中点击 = 显示整句），"跳过"直接结束
  UI.playStory = function (key, onDone, opts) {
    opts = opts || {};
    const sc = D.story[key];
    if (!sc) return onDone && onDone();
    let i = 0;
    let shown = 0;
    let timer = null;
    let finished = false;
    const chapter = storyChapter(key);
    const dragon = key === 'pre200' || key === 'dragonFall' || key === 'post200';
    const bigTitle = key.startsWith('ch') || key === 'pre200';
    const avatar = h('div', { class: 'story-avatar' });
    const nameEl = h('div', { class: 'story-name' });
    const textEl = h('div', { class: 'story-text' });
    const nextEl = h('div', { class: 'story-next hidden', 'aria-hidden': 'true' }, h('i'));
    const ST = TD.storyText;
    const reduceMotion = !!(G().save && G().save.settings && G().save.settings.reduceMotion);
    // 已显示的字 + 看不见的剩余字：整句的换行位置一开始就定好，卡片高度不会边打边跳
    const paint = (n) => {
      textEl.textContent = '';
      textEl.append(h('span', null, ST.slice(chars, n)), h('span', { class: 'story-ghost' }, chars.slice(n).join('')));
    };
    const box = h('div', { class: 'story-box' });
    let lastWho;
    let chars = [];
    const backdrop = storyBackdrop(chapter, dragon ? 'dragon' : '');
    // 舞台上的人物：左边主角 / 国王，右边怪物；说话的亮起来，没说话的暗下去
    const slotL = h('div', { class: 'story-actor left' });
    const slotR = h('div', { class: 'story-actor right' });
    const actors = { left: { el: slotL, who: null }, right: { el: slotR, who: null } };
    const end = (read) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      backdrop.stop();
      el.remove();
      if (!opts.replay || read) UI.announce(P.markStory(G().save, key, read));
      G().persist();
      onDone && onDone();
    };
    const castOn = (who, shout) => {
      if (ST.isNarration(who)) {
        for (const k of ['left', 'right']) actors[k].el.classList.remove('active', 'shout'); // 旁白：台上的人都暗下去
        return;
      }
      const side = LEFT_CAST.includes(who) ? 'left' : 'right';
      const a = actors[side];
      if (a.who !== who) {
        a.who = who;
        a.el.innerHTML = '';
        const big = (D.speakers[who] && D.speakers[who].merc) ? mercFace(D.speakers[who].merc, 240) : (D.speakers[who] && D.speakers[who].emoji) ? h('div', { class: 'story-emoji big' }, D.speakers[who].emoji) : (D.speakers[who] && D.speakers[who].hero) || who === 'dang' ? TD.sprites.heroPortrait(240, undefined, undefined, (D.speakers[who] && D.speakers[who].hero) || 'dang') : TD.sprites.portrait(who, who === 'abyssDragon' ? 380 : 300, { dark: key === 'dragonFall' });
        a.el.appendChild(big);
        a.el.classList.toggle('big-boss', who === 'abyssDragon');
        a.el.classList.remove('enter');
        void a.el.offsetWidth;
        a.el.classList.add('enter');
      }
      for (const k of ['left', 'right']) actors[k].el.classList.toggle('active', k === side && actors[k].who !== null);
      a.el.classList.toggle('shout', !!shout);
      if (shout) {
        a.el.classList.remove('shout');
        void a.el.offsetWidth;
        a.el.classList.add('shout');
      }
    };
    const show = () => {
      const who = sc.lines[i][0];
      const narr = ST.isNarration(who);
      const text = TD.i18n.t(sc.lines[i][1]); // 逐字显示的要先译整句，不然显示到一半的半句话译不了
      chars = ST.chars(text);
      box.classList.toggle('narration', narr);
      avatar.innerHTML = '';
      nameEl.textContent = '';
      if (!narr) {
        const sp = speakerInfo(who, key === 'dragonFall');
        const isHero = who === 'dang' || (D.speakers[who] && D.speakers[who].hero);
        avatar.appendChild(sp.img());
        avatar.className = 'story-avatar' + (isHero ? ' hero' : '');
        nameEl.textContent = sp.name;
        nameEl.className = 'story-name' + (isHero ? ' hero' : who === 'king' || who === 'captain' ? ' king' : ' foe');
        if (who !== lastWho) {
          // 换人说话：头像淡入 + 微弹
          box.classList.remove('swap');
          void box.offsetWidth;
          box.classList.add('swap');
        }
      }
      lastWho = who || 'narrator';
      castOn(who, !narr && !LEFT_CAST.includes(who) && /[！!]/.test(text.slice(-2)));
      el.classList.toggle('rumble', who === 'abyssDragon');
      el.dataset.line = `${i + 1}/${sc.lines.length}`;
      dots.innerHTML = '';
      for (let d = 0; d < sc.lines.length; d++) dots.appendChild(h('i', { class: d < i ? 'done' : d === i ? 'now' : '' }));
      shown = 0;
      paint(0);
      nextEl.classList.add('hidden');
      clearTimeout(timer);
      const step = () => {
        shown++;
        paint(shown);
        if (shown >= chars.length) {
          nextEl.classList.remove('hidden');
          return;
        }
        timer = setTimeout(step, ST.delay(chars[shown - 1]));
      };
      timer = setTimeout(step, 38);
      sfx('click');
    };
    const advance = () => {
      if (shown < chars.length) {
        shown = chars.length;
        clearTimeout(timer);
        paint(shown);
        nextEl.classList.remove('hidden');
        return;
      }
      i++;
      if (i >= sc.lines.length) end(true);
      else show();
    };
    const dots = h('div', { class: 'story-dots' });
    const el = h(
      'div',
      { class: 'story-overlay' + (reduceMotion ? ' calm' : '') + (chapter && chapter.abyss ? ' abyss' : '') + (dragon ? ' dragon' : '') },
      backdrop.el,
      h('div', { class: 'story-bar top' }),
      h('div', { class: 'story-bar bottom' }),
      h('div', { class: 'story-stage' }, slotL, slotR),
      h('div', { class: 'story-title' + (bigTitle ? ' big' : '') }, key.startsWith('ch') ? `第${TD.data.chapterNo(+key.slice(2))}章 · ${sc.title}` : sc.title),
      box,
      dots,
      h('button', { class: 'btn small story-skip', onclick: (e) => (e.stopPropagation(), sfx('click'), end(false)) }, '跳过 ›')
    );
    box.append(avatar, h('div', { class: 'story-main' }, nameEl, textEl), nextEl);
    el.addEventListener('click', advance);
    R().appendChild(el);
    show();
  };

  // 没播过的段落才播；否则直接继续
  UI.maybeStory = function (key, onDone) {
    if (P.storyDue(G().save, key)) UI.playStory(key, onDone);
    else onDone && onDone();
  };

  // 日记本：按顺序列出所有段落，已解锁的可以重看
  UI.showDiary = function () {
    const s = G().save;
    const order = D.storyOrder;
    const read = order.filter((k) => (s.story || {})[k] === 'read').length;
    const items = order.map((key) => {
      const sc = D.story[key];
      const open = P.storyUnlocked(s, key);
      const side = P.SIDE_STORIES[key];
      const kind = side ? '番外' : key.startsWith('ch') ? '章节' : key.startsWith('pre') ? '战前' : key.startsWith('merc') ? '佣兵团' : '战后';
      const state = (s.story || {})[key];
      return h(
        'div',
        { class: 'diary-item' + (open ? '' : ' locked') + (key.startsWith('ch') ? ' chapter' : '') },
        h('span', { class: 'diary-kind' }, kind),
        h('div', { class: 'diary-main' }, h('b', null, open ? sc.title : '？？？'), open && sc.diary ? h('p', null, '✎ ' + sc.diary) : null, !open && side ? h('p', null, `用${D.speakers[side.hero].name}通关 ${side.need} 场后解锁（${P.sideWins(s, key)}/${side.need}）`) : null),
        open
          ? h(
              'button',
              { class: 'btn small' + (state === 'read' ? '' : ' primary'), onclick: () => (sfx('click'), UI.closeModal(), UI.playStory(key, () => UI.showDiary(), { replay: true })) },
              state === 'read' ? '重看' : '阅读'
            )
          : null
      );
    });
    modal(
      h('div', { class: 'diary' }, h('div', { class: 'preview-head' }, h('h2', null, '📔 Kael的守城日记'), h('span', { class: 'tag' }, `已读 ${read} / ${order.length}`)), h('div', { class: 'diary-list' }, items), h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: UI.closeModal }, '合上日记'))),
      { closeOnBack: true, cls: 'wide' }
    );
  };

  // ================= 角色衣柜（设计书 72） =================
  UI.showWardrobe = function () {
    const s = G().save;
    const cards = D.outfits.map((o) => {
      const owned = P.outfitOwned(s, o.id);
      const on = (s.outfit || 'classic') === o.id;
      const img = TD.sprites.heroPortrait(110, on ? 'win' : 'idle', o.id, 'dang');
      return h(
        'button',
        {
          class: 'outfit-card' + (owned ? '' : ' locked') + (on ? ' on' : ''),
          onclick: () => {
            if (owned) {
              sfx('click');
              const wasOther = P.heroId(s) !== 'dang';
              P.setOutfit(s, o.id);
              if (wasOther) UI.toast(`已换成「${o.name}」，由 Kael 出战`);
              G().persist();
              UI.showWardrobe();
              return;
            }
            if (!P.canAfford(s, o.cost)) return sfx('error'), UI.toast(`需要 ${P.costText(o.cost)}（先去商店的汇兑所把银币换成金币）`);
            UI.confirm(`花 ${P.costText(o.cost)} 买下「${o.name}」吗？\n额外属性：${o.bonusText}`, () => {
              const wasOther = P.heroId(s) !== 'dang';
              P.buyOutfit(s, o.id);
              if (wasOther) UI.toast(`已换成「${o.name}」，由 Kael 出战`);
              sfx('buy');
              G().persist();
              UI.showWardrobe();
            });
          },
        },
        h('div', { class: 'outfit-img' }, img),
        h('b', null, o.name),
        h('span', null, o.desc),
        h('span', { class: 'outfit-bonus' }, '✨ ' + o.bonusText),
        owned ? null : h('span', { class: 'outfit-price' }, costEl(o.cost)),
        on ? h('em', null, '穿着') : owned ? h('em', { class: 'own' }, '已拥有') : null
      );
    });
    const n = D.outfits.filter((o) => P.outfitOwned(s, o.id)).length;
    modal(
      h(
        'div',
        { class: 'wardrobe' },
        h('div', { class: 'preview-head' }, h('h2', null, '👕 角色衣柜'), h('span', { class: 'tag' }, `${n} / ${D.outfits.length}`)),
        h('div', { class: 'hint' }, '每位角色都有自己的造型和额外属性，用金币购买，一次穿一位；选中谁，城墙上站的就是谁（额外属性由 Kael 出战时生效，所以会自动换回 Kael）。'),
        h('div', { class: 'outfit-grid' }, cards),
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: UI.closeModal }, '好了'))
      ),
      { closeOnBack: true, cls: 'wide' }
    );
  };

  // 进入关卡：Boss 关第一次挑战前先播战前对话
  UI.beginLevel = function (n) {
    UI.closeModal();
    UI.maybeStory('pre' + n, () => G().startBattle(n));
  };


  // ================= 结局演出（设计书 23.6） =================
  UI.showEnding = function (onDone) {
    clear();
    const W = C.width;
    const H = C.height;
    const cv = h('canvas', { class: 'ending-canvas', width: W, height: H });
    const ctx = hdCtx(cv, W, H);
    const textBox = h('div', { class: 'ending-text' });
    const credits = h(
      'div',
      { class: 'ending-credits hidden' },
      h('h2', null, '城头射手'),
      h('h3', null, '游戏设计 · 程序 · 美术 · 音效'),
      h('p', null, 'Claude（与你一起）'),
      h('h3', null, '出品'),
      h('p', null, 'linshangsheng'),
      h('h3', null, '你的守城记录'),
      h('p', null, `战斗 ${G().save.stats.battles} 次 · 胜利 ${G().save.stats.wins} 次 · 击败怪物 ${G().save.stats.kills} 只`),
      h('p', null, `获得星星 ${Object.values(G().save.levels).reduce((a, r) => a + (r.stars || 0), 0)} / ${Object.keys(D.levels).length * 3}`),
      h('p', { class: 'thanks' }, '谢谢你守住了王国！'),
      h('button', { class: 'btn primary big', onclick: () => (stop(), onDone && onDone()) }, '回到地图')
    );
    _.setScreen(screenEl = h('div', { class: 'screen ending' }, cv, textBox, credits, h('button', { class: 'btn small ending-skip', onclick: () => (stop(), onDone && onDone()) }, '跳过 ›')));
    R().appendChild(screenEl);
    let scene = null;
    try {
      const th = D.chapters[0].theme;
      const r0 = G().renderer;
      scene = r0 && r0.paintScene ? r0.paintScene(th, 3, 'ending:' + th.art) : null;
    } catch (e) {
      scene = null;
    }
    const lines = [
      [1.0, '墨墨"噗"的一声，缩回了一个小团子……'],
      [4.5, 'Kael跑过去，把它抱了起来。头盔"当"地响了一声。'],
      [8.0, '裂隙慢慢合上了，天空重新变得湛蓝。'],
      [11.5, '王国最小的守城卫兵，守住了最大的危机。'],
    ];
    let t0 = null;
    let raf = 0;
    let shown = 0;
    function stop() {
      cancelAnimationFrame(raf);
    }
    function frame(ts) {
      if (t0 === null) t0 = ts;
      const t = (ts - t0) / 1000;
      // 背景（设计书 247）：原来是纯色天空 + 纯色地面 + 硬边白椭圆当云。现在用战场同一套场景画（第一章草原：远景、阳光、地面），
      // 开头罩一层暗红（裂隙还开着），8～10 秒随天空放晴淡出
      const k = TD.util.clamp((t - 7) / 3, 0, 1);
      // 战场背景左边留着城墙的位置（一条暗带）：按画面比例裁掉左边 170 像素再铺满
      const SX = 170;
      const SW = W - SX;
      const SH = (SW * H) / W;
      if (scene) ctx.drawImage(scene.back, SX, 30, SW, SH, 0, 0, W, H);
      else {
        ctx.fillStyle = '#9fdcff';
        ctx.fillRect(0, 0, W, H);
      }
      if (k < 1) {
        ctx.save();
        ctx.globalAlpha = 1 - k;
        const dg = ctx.createLinearGradient(0, 0, 0, H);
        dg.addColorStop(0, 'rgba(48,14,36,0.92)');
        dg.addColorStop(0.6, 'rgba(60,20,40,0.85)');
        dg.addColorStop(1, 'rgba(30,10,24,0.9)');
        ctx.fillStyle = dg;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      if (scene && k > 0 && TD.art.opts.shafts) {
        // 放晴以后，阳光的光束慢慢出来
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = k * (0.6 + Math.sin(t * 0.6) * 0.2);
        ctx.drawImage(scene.shafts, SX, 30, SW, SH, 0, 0, W, H);
        ctx.restore();
      }
      // 裂隙：发光的紫色裂缝，慢慢合上
      const rift = Math.max(0, 1 - Math.max(0, t - 7) / 3);
      if (rift > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const path = () => {
          ctx.beginPath();
          ctx.moveTo(W * 0.78, 40);
          for (let i = 1; i <= 8; i++) ctx.lineTo(W * 0.78 + (i % 2 ? 26 : -18) * rift, 40 + i * 42);
        };
        for (const [w, a] of [[28, 0.12], [14, 0.25], [5, 0.9]]) {
          path();
          ctx.strokeStyle = `rgba(197,140,255,${a * rift})`;
          ctx.lineWidth = w * rift + 1;
          ctx.stroke();
        }
        path();
        ctx.strokeStyle = `rgba(255,240,255,${0.9 * rift})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
      // 云：柔边的云团，飘在右边的天上（不压住左上角的字）
      if (k > 0.3) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (k - 0.3) / 0.5) * 0.85;
        for (let i = 0; i < 3; i++) {
          const x = W * 0.55 + ((t * 12 + i * 220) % (W * 0.6)) ;
          const y = 70 + i * 34;
          for (let j = 0; j < 4; j++) {
            const cx = x + (j - 1.5) * 34;
            const cy = y + (j % 2 ? -6 : 4);
            const r = 30 + (j % 3) * 6;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, 'rgba(255,255,255,0.9)');
            g.addColorStop(0.55, 'rgba(255,255,255,0.6)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
          }
        }
        ctx.restore();
      }
      // 墨墨：先是大团子缩小，然后被抱起
      const momoX = W * 0.62;
      const groundY = H * 0.8;
      const shrink = TD.util.clamp(t / 2, 0, 1);
      const momoSize = 48 * (1 - shrink * 0.65);
      // Kael跑过去
      const run = TD.util.clamp((t - 3.5) / 2, 0, 1);
      const heroX = W * 0.25 + (momoX - 60 - W * 0.25) * run;
      const hugging = t > 5.6;
      // 角色放大 1.5 倍（原来在 1280×720 的画面里只有指甲盖大），脚下加一团柔和的影子
      const ZK = 1.5;
      const actor = (x, fn) => {
        ctx.save();
        ctx.translate(x, groundY);
        ctx.scale(ZK, ZK);
        fn();
        ctx.restore();
      };
      if (!hugging) actor(momoX, () => TD.sprites.monster(ctx, 'inkBoss', 0, 0, momoSize, t, { ai: {} }));
      actor(heroX, () => TD.sprites.hero(ctx, 0, 0, { t, weapon: 'bow', aimAngle: 0, mood: t > 6 ? 'win' : 'focus', critAge: hugging && t < 6 ? t - 5.6 : 9, outfit: G().save.outfit, hero: P.heroId(G().save) }));
      if (hugging) actor(heroX, () => TD.sprites.monster(ctx, 'inkBoss', 26, -40 + Math.sin(t * 3) * 2, 17, t, { ai: {} }));
      if (hugging) {
        ctx.fillStyle = '#ff7b9c';
        for (let i = 0; i < 3; i++) {
          const hy = groundY - 170 - ((t * 30 + i * 25) % 80);
          ctx.globalAlpha = 0.8;
          ctx.font = '22px sans-serif';
          ctx.fillText('♥', heroX + 10 + i * 18, hy);
        }
        ctx.globalAlpha = 1;
      }
      // 文字
      while (shown < lines.length && t >= lines[shown][0]) {
        textBox.appendChild(h('p', { class: 'ending-line' }, lines[shown][1]));
        shown++;
      }
      if (t > 15) credits.classList.remove('hidden');
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    TD.audio.play('win');
  };


  // ================= 真结局演出：打败深渊尽头的焚天巨龙（设计书 130） =================
  // 巨龙伏在深渊底，Kael 他们带着一路收集的光走到它面前，旧弓放在脚边，龙的火化成满天光点，飞回城墙变成一盏不会熄灭的灯
  UI.showTrueEnding = function (onDone) {
    clear();
    const W = C.width;
    const H = C.height;
    const cv = h('canvas', { class: 'ending-canvas', width: W, height: H });
    const ctx = hdCtx(cv, W, H);
    const textBox = h('div', { class: 'ending-text' });
    const st = G().save.stats;
    const credits = h(
      'div',
      { class: 'ending-credits hidden' },
      h('h2', null, '城头射手'),
      h('h3', null, '真正的结局'),
      h('p', null, `战斗 ${st.battles} 次 · 胜利 ${st.wins} 次 · 击败怪物 ${st.kills} 只`),
      h('p', null, `获得星星 ${Object.values(G().save.levels).reduce((a, r) => a + (r.stars || 0), 0)} / ${Object.keys(D.levels).length * 3}`),
      h('h3', null, '出品'),
      h('p', null, 'linshangsheng'),
      h('p', { class: 'thanks' }, '深渊安静了，灯火再也不会熄灭。谢谢你！'),
      h('button', { class: 'btn primary big', onclick: () => (stop(), onDone && onDone()) }, '回到地图')
    );
    _.setScreen(screenEl = h('div', { class: 'screen ending true' }, cv, textBox, credits, h('button', { class: 'btn small ending-skip', onclick: () => (stop(), onDone && onDone()) }, '跳过 ›')));
    R().appendChild(screenEl);
    const lines = [
      [1.0, '深渊的最底下，焚天巨龙静静地伏着，火只剩下最后一点点。'],
      [4.5, 'Nova 的灯、墨墨的歉意、每一个回声交出来的光——Kael 把它们都带来了。'],
      [8.0, '"我们替你站岗。你可以睡了。"旧弓轻轻放在了它的脚边。'],
      [11.5, '龙闭上眼睛，笑了。它守了一千年的火，化成满天的光点，飞向了城墙。'],
      [15.5, '那天夜里，王国城墙上的每一盏灯，都同时亮了。'],
      [19.0, '从此，城墙上多了一盏不会熄灭的灯。'],
    ];
    const clamp = TD.util.clamp;
    const lerp = (a, b, k) => a + (b - a) * k;
    const mixc = (a, b, k) => `rgb(${Math.round(lerp(a[0], b[0], k))},${Math.round(lerp(a[1], b[1], k))},${Math.round(lerp(a[2], b[2], k))})`;
    const stars = [];
    for (let i = 0; i < 70; i++) stars.push([((i * 977) % 1000) / 1000 * W, ((i * 631) % 1000) / 1000 * H * 0.55, 0.6 + ((i * 37) % 10) / 8]);
    const windows = [];
    for (let i = 0; i < 26; i++) windows.push([60 + i * 47 + ((i * 13) % 9), H * 0.5 + ((i * 17) % 5) * 9 + (i % 3) * 3]);
    const motes = [];
    const groundY = H * 0.78;
    const dragonX = W * 0.62;
    const dragonS = 190;
    let t0 = null;
    let raf = 0;
    let shown = 0;
    let last = 0;
    function stop() {
      cancelAnimationFrame(raf);
    }
    const glow = (x, y, r, color, a) => TD.art.drawGlow(ctx, x, y, r, color, a, true);
    function frame(ts) {
      if (t0 === null) t0 = ts;
      const t = (ts - t0) / 1000;
      const dt = Math.min(0.05, t - last);
      last = t;
      // 天空：深渊的暗紫 → 黎明的暖橙
      const k = clamp((t - 12) / 6, 0, 1);
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, mixc([12, 6, 30], [70, 96, 170], k));
      sky.addColorStop(0.6, mixc([34, 14, 52], [255, 176, 120], k));
      sky.addColorStop(1, mixc([20, 8, 30], [255, 214, 150], k));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      for (const [x, y, r] of stars) {
        ctx.globalAlpha = (1 - k) * (0.5 + 0.5 * Math.sin(t * 1.3 + x));
        ctx.fillStyle = '#e8d8ff';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.283);
        ctx.fill();
      }
      ctx.restore();
      // 远处的王国城墙剪影：窗子一扇一扇亮起来
      const kd = clamp((t - 13) / 2, 0, 1);
      if (kd > 0) {
        ctx.save();
        ctx.globalAlpha = kd;
        ctx.fillStyle = mixc([24, 14, 40], [60, 40, 70], k);
        ctx.fillRect(0, H * 0.58, W, H * 0.2);
        for (let i = 0; i < 12; i++) {
          const x = 30 + i * 108;
          const hh = 70 + ((i * 29) % 4) * 22;
          ctx.fillRect(x, H * 0.58 - hh, 58, hh + 4);
          ctx.beginPath();
          ctx.moveTo(x - 4, H * 0.58 - hh);
          ctx.lineTo(x + 29, H * 0.58 - hh - 34);
          ctx.lineTo(x + 62, H * 0.58 - hh);
          ctx.fill();
        }
        ctx.restore();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        windows.forEach(([x, y], i) => {
          const on = clamp((t - 15 - i * 0.1) / 0.4, 0, 1);
          if (on <= 0) return;
          glow(x, y, 26, '#ffd27a', 0.7 * on);
          ctx.fillStyle = `rgba(255,236,170,${0.95 * on})`;
          ctx.fillRect(x - 4, y - 6, 8, 12);
        });
        ctx.restore();
      }
      // 脚下的岩台
      ctx.fillStyle = mixc([14, 8, 22], [70, 52, 60], k);
      ctx.fillRect(0, groundY, W, H - groundY);
      // 巨龙：先是倒伏着、眼睛慢慢亮起来；第 11 秒起身，然后化成光点
      const dragonAlpha = 1 - clamp((t - 12.5) / 3.5, 0, 1);
      const cy = groundY - dragonS * 0.58;
      if (dragonAlpha > 0) {
        ctx.save();
        ctx.globalAlpha = dragonAlpha;
        const ai = t < 11 ? { form: 1, fallen: true, rebirthMax: 1, rebirthTimer: 1 - 0.5 * clamp((t - 2) / 7, 0, 1) } : { form: 1 };
        TD.sprites.monster(ctx, 'abyssDragon', dragonX, t < 11 ? cy : cy - 18 * clamp((t - 11) / 1.5, 0, 1), dragonS, t, { ai });
        ctx.restore();
      }
      // 化成光点
      if (t > 11.5 && t < 16) {
        for (let i = 0; i < 9; i++) motes.push({ x: dragonX + (Math.random() - 0.5) * 460, y: cy + (Math.random() - 0.7) * 170, vx: (Math.random() - 0.7) * 30, vy: -40 - Math.random() * 90, life: 1.8 + Math.random(), age: 0, r: 2 + Math.random() * 3 });
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i];
        m.age += dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.vy -= 14 * dt;
        if (m.age > m.life) {
          motes.splice(i, 1);
          continue;
        }
        glow(m.x, m.y, m.r * 5, Math.random() < 0.5 ? '#ffd27a' : '#ffb060', (1 - m.age / m.life) * 0.9);
      }
      ctx.restore();
      // 旧弓：放下以后，微微发光
      const bowK = clamp((t - 8.2) / 1.2, 0, 1);
      if (bowK > 0) {
        const bx = dragonX - 250;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        glow(bx, groundY - 14, 54, '#ffe9a8', 0.5 * bowK * (0.8 + 0.2 * Math.sin(t * 3)));
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = bowK;
        ctx.translate(bx, groundY - 4);
        ctx.rotate(-0.12);
        ctx.strokeStyle = '#7a4a22';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(-8, 0, 30, -1.25, 1.25);
        ctx.stroke();
        ctx.strokeStyle = '#e8d8b0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-8 + Math.cos(-1.25) * 30, Math.sin(-1.25) * 30);
        ctx.lineTo(-8 + Math.cos(1.25) * 30, Math.sin(1.25) * 30);
        ctx.stroke();
        ctx.restore();
      }
      // 变成灯的光：从龙的位置慢慢飞到城墙上空，然后一直亮着
      const lamp = clamp((t - 15) / 3.5, 0, 1);
      if (lamp > 0) {
        const e = 1 - Math.pow(1 - lamp, 3);
        const lx = lerp(dragonX, W * 0.5, e);
        const ly = lerp(cy, H * 0.3, e);
        const pulse = 0.85 + 0.15 * Math.sin(t * 2.2);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        glow(lx, ly, 150 * pulse, '#ff9a4a', 0.5 * lamp);
        glow(lx, ly, 70 * pulse, '#ffd27a', 0.85 * lamp);
        glow(lx, ly, 26, '#fffbe8', lamp);
        for (let i = 0; i < 8; i++) {
          const a = t * 0.4 + (i * 6.283) / 8;
          ctx.strokeStyle = `rgba(255,220,150,${0.22 * lamp})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(lx + Math.cos(a) * 34, ly + Math.sin(a) * 34);
          ctx.lineTo(lx + Math.cos(a) * (90 + 30 * Math.sin(t + i)), ly + Math.sin(a) * (90 + 30 * Math.sin(t + i)));
          ctx.stroke();
        }
        ctx.restore();
      }
      // 人物：从左边走进画面，看着龙；龙化成光以后抬头看
      const walk = clamp(t / 4, 0, 1);
      const kx = lerp(-120, W * 0.3, walk);
      const mood = t > 12 ? 'win' : 'focus';
      // 人物放大一些，站在龙的面前才不显得太小
      ctx.save();
      ctx.translate(0, groundY);
      ctx.scale(1.8, 1.8);
      const gy = 6 / 1.8;
      TD.sprites.hero(ctx, kx / 1.8, gy, { t: walk < 1 ? t * 1.4 : t, weapon: 'bow', aimAngle: 0, mood, critAge: 9, outfit: G().save.outfit });
      TD.sprites.hero(ctx, (kx - 80) / 1.8, gy + 2, { t: walk < 1 ? t * 1.4 : t, weapon: 'bow', aimAngle: 0, mood, critAge: 9, hero: 'ding', outfit: 0 });
      TD.sprites.monster(ctx, 'inkBoss', (kx - 150) / 1.8, gy - 4, 18, t, { ai: {} });
      ctx.restore();
      // 文字
      while (shown < lines.length && t >= lines[shown][0]) {
        textBox.appendChild(h('p', { class: 'ending-line' }, lines[shown][1]));
        // 最多留 4 句，更早的淡出收起：文字框不再一直往下长、盖住站在下面的人（设计书 248）
        const live = [...textBox.children].filter((x) => !x.classList.contains('gone'));
        if (live.length > 4) {
          const old = live[0];
          old.classList.add('gone');
          setTimeout(() => old.remove(), 700);
        }
        shown++;
      }
      if (t > 22) credits.classList.remove('hidden');
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    TD.audio.play('win');
  };


  // ================= 终极技能 CG：拉满弓，箭尖发光，射向天空（设计书 133） =================
  // 纯 canvas 的"2.5D"：分层视差（远山 / 地面透视线 / 前景虚化墙）、镜头推进和轻微环绕（主角错切）、景深（背景拿缩小的画布拉大 = 虚化）、
  // 光晕和镜头星芒。三个镜头：① 低机位推近，主角缓缓拉弓 ② 箭尖特写，停留 ③ 松手，镜头跟着箭往上摇，白光吞没画面。
  // 播的时候战斗是停着的（game.introPaused），所有怪物都暂停；点一下 / 按空格 / 回车 / Esc 跳过。
  UI.playUltimateCg = function (onDone) {
    const W = C.width;
    const H = C.height;
    const T = 5.8; // 总时长（秒）：① 0–2.4 ② 2.4–4.2 ③ 4.2–5.8
    const T_CUT1 = 2.4;
    const T_CUT2 = 4.2;
    const cv = h('canvas', { class: 'ult-cv', width: W, height: H });
    const ctx = hdCtx(cv, W, H);
    const el = h('div', { class: 'ult-cg' }, cv, h('div', { class: 'ult-skip' }, '点击跳过'));
    R().appendChild(el);
    const clamp = TD.util.clamp;
    const lerp = (a, b, k) => a + (b - a) * k;
    const ease = (x) => {
      x = clamp(x, 0, 1);
      return x * x * (3 - 2 * x);
    };
    const hash = (i, s) => {
      const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const glow = (x, y, r, color, a) => TD.art.drawGlow(ctx, x, y, r, color, a, true);
    // 背景：这一章的天空，缩小再拉大 = 虚化
    const sky = document.createElement('canvas');
    sky.width = 96;
    sky.height = 54;
    {
      const g = sky.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 54);
      gr.addColorStop(0, '#0b1230');
      gr.addColorStop(0.6, '#2a2a5a');
      gr.addColorStop(1, '#6a4a6a');
      g.fillStyle = gr;
      g.fillRect(0, 0, 96, 54);
      try {
        const r = G().renderer;
        const sc = r && r.sceneFor && G().battle && r.sceneFor(G().battle.lanes);
        if (sc) {
          g.globalAlpha = 0.75;
          g.drawImage(sc.back, 0, 0, W, C.fieldTop + 40, 0, 0, 96, 54);
          g.globalAlpha = 1;
        }
      } catch (e) {
        /* 没有场景就用渐变 */
      }
      g.fillStyle = 'rgba(8,6,24,0.55)';
      g.fillRect(0, 0, 96, 54);
    }
    const bokeh = [];
    for (let i = 0; i < 26; i++) bokeh.push({ x: hash(i, 1) * W, y: hash(i, 2) * H, r: 10 + hash(i, 3) * 38, d: 0.3 + hash(i, 4) * 1.2, a: 0.05 + hash(i, 5) * 0.12 });
    const motes = []; // 向弓聚拢的光点
    let t0 = null;
    let raf = 0;
    let done = false;
    let lastT = 0;
    let played = { charge: false, release: false };
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      el.remove();
      window.removeEventListener('keydown', onKey, true);
      UI.introClose = null;
      onDone && onDone();
    };
    const onKey = (e) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    window.addEventListener('keydown', onKey, true);
    UI.introClose = finish;
    let born = performance.now();
    el.addEventListener('click', () => {
      if (performance.now() - born > 350) finish();
    });

    // ---- 公共：黑边、暗角 ----
    function bars(t) {
      const k = ease(t / 0.5) * 70;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, k);
      ctx.fillRect(0, H - k, W, k);
    }
    function vignette(a) {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
      g.addColorStop(0, 'rgba(0,0,10,0)');
      g.addColorStop(1, `rgba(0,0,10,${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // 镜头星芒：四道长光 + 八道短光 + 中心亮点
    function flare(x, y, size, a, rot) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(x, y, size * 1.6, '#ffb84a', 0.45 * a);
      glow(x, y, size * 0.7, '#ffe9a8', 0.8 * a);
      ctx.translate(x, y);
      ctx.rotate(rot);
      for (let i = 0; i < 8; i++) {
        const len = size * (i % 2 ? 1.0 : 2.2);
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, `rgba(255,244,200,${0.9 * a})`);
        g.addColorStop(1, 'rgba(255,200,100,0)');
        ctx.fillStyle = g;
        ctx.save();
        ctx.rotate((i * Math.PI) / 4);
        ctx.beginPath();
        ctx.moveTo(0, -size * 0.045);
        ctx.lineTo(len, 0);
        ctx.lineTo(0, size * 0.045);
        ctx.fill();
        ctx.restore();
      }
      glow(0, 0, size * 0.28, '#ffffff', a);
      ctx.restore();
    }
    // 背景：天 + 远山 + 地面透视线；cam = { x, y, zoom }
    function backdrop(cam, horizon, dim) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sky, -80 - cam.x * 0.06, -40 + (cam.y * 0.1 - 0), W + 160, H * 1.1);
      ctx.fillStyle = `rgba(6,4,20,${dim})`;
      ctx.fillRect(0, 0, W, H);
      // 远山（两层视差）
      for (let L = 0; L < 2; L++) {
        const f = 0.12 + L * 0.2;
        ctx.fillStyle = L ? 'rgba(14,12,34,0.95)' : 'rgba(30,26,62,0.9)';
        ctx.beginPath();
        ctx.moveTo(0, H);
        for (let i = 0; i <= 14; i++) {
          const x = i * 100 - ((cam.x * f) % 100) - 100;
          const hh = 70 + hash(i + L * 20, 9) * 130 + L * 40;
          ctx.lineTo(x, horizon - hh * (L ? 0.55 : 0.75) + cam.y * f);
          ctx.lineTo(x + 50, horizon - hh * (L ? 0.35 : 0.5) + cam.y * f);
        }
        ctx.lineTo(W + 100, H);
        ctx.fill();
      }
      // 地面：从地平线向下，渐变 + 向灭点汇聚的线（透视）
      const gy = horizon + cam.y * 0.4;
      const gg = ctx.createLinearGradient(0, gy, 0, H);
      gg.addColorStop(0, '#1a1a38');
      gg.addColorStop(1, '#05040e');
      ctx.fillStyle = gg;
      ctx.fillRect(0, gy, W, H - gy);
      ctx.strokeStyle = 'rgba(120,130,200,0.18)';
      ctx.lineWidth = 1.5;
      const vx = W * 0.5 - cam.x * 0.3;
      for (let i = -12; i <= 12; i++) {
        ctx.beginPath();
        ctx.moveTo(vx + i * 14, gy);
        ctx.lineTo(vx + i * 160 - cam.x * 0.2, H);
        ctx.stroke();
      }
      for (let j = 1; j <= 7; j++) {
        const y = gy + (H - gy) * Math.pow(j / 7, 2.1);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      ctx.restore();
    }
    function bokehPass(cam, t, alpha) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const b of bokeh) {
        const x = (((b.x - cam.x * b.d * 0.5 + t * 6 * b.d) % (W + 120)) + W + 120) % (W + 120) - 60;
        const y = b.y - t * 8 * b.d;
        const yy = ((y % H) + H) % H;
        glow(x, yy, b.r * cam.zoom, '#ffd890', b.a * alpha);
      }
      ctx.restore();
    }
    function heroAt(x, y, scale, st, skew) {
      ctx.save();
      ctx.translate(x, y);
      ctx.transform(1, 0, skew || 0, 1, 0, 0);
      ctx.scale(scale, scale);
      TD.sprites.hero(ctx, 0, 0, st);
      ctx.restore();
    }
    const outfit = G().save.outfit;
    const heroId = P.heroId(G().save);

    // ---------- 镜头 ① ----------
    function shot1(t) {
      const k = clamp(t / T_CUT1, 0, 1);
      const cam = { x: lerp(-90, 50, ease(k)), y: lerp(0, -30, ease(k)), zoom: lerp(1, 1.5, ease(k)) };
      backdrop(cam, H * 0.62, 0.15);
      // 主角：缓缓推近，从侧面稍微绕到斜后方（错切 + 位置）
      const scale = lerp(3.4, 5.6, ease(k));
      const hx = W * 0.42 - cam.x * 0.35;
      const hy = lerp(H * 0.86, H * 0.99, ease(k));
      const draw = clamp((t - 0.35) / 1.6, 0, 1); // 拉弓进度
      const shake = draw * draw * 1.6 * (Math.sin(t * 61) + Math.sin(t * 37));
      const st = { t, weapon: 'bow', aimAngle: -1.12 - 0.04 * draw, readyIn: Math.max(0.001, 0.3 * (1 - draw)), shotAge: 9, mood: 'focus', critAge: 9, outfit, hero: heroId };
      // 主角身后的金色辉光
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(hx + shake, hy - scale * 40, scale * 70, '#ffb84a', 0.18 + 0.4 * draw);
      ctx.restore();
      heroAt(hx + shake, hy, scale, st, lerp(-0.22, 0.14, ease(k)));
      // 箭尖的位置（主角局部坐标 → 屏幕）：肩 (4, -50)，沿瞄准方向 52 个单位
      const a = st.aimAngle;
      const tipX = hx + shake + (4 + Math.cos(a) * 54) * scale + (-50 + Math.sin(a) * 54) * scale * lerp(-0.22, 0.14, ease(k));
      const tipY = hy + (-50 + Math.sin(a) * 54) * scale;
      // 光点向弓聚拢
      if (draw > 0.05) for (let i = 0; i < 3; i++) motes.push({ x: tipX + (Math.random() - 0.5) * 900, y: tipY + (Math.random() - 0.5) * 600, life: 0, max: 0.9 + Math.random() * 0.6, tx: tipX, ty: tipY });
      bokehPass(cam, t, 0.8);
      // 箭尖闪光：随拉弓越来越亮
      flare(tipX, tipY, 26 + 60 * draw, 0.25 + 0.75 * draw, t * 0.5);
      return { tipX, tipY, draw };
    }
    // ---------- 镜头 ② 箭尖特写 ----------
    function shot2(t) {
      const k = clamp((t - T_CUT1) / (T_CUT2 - T_CUT1), 0, 1);
      const cam = { x: lerp(0, 40, k), y: 0, zoom: lerp(1.1, 1.35, k) };
      // 背景：暗，主角虚化成一团剪影
      ctx.fillStyle = '#05030c';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(sky, 0, 0, W, H);
      ctx.fillStyle = 'rgba(4,2,12,0.86)';
      ctx.fillRect(0, 0, W, H);
      bokehPass(cam, t, 1.2);
      const pulse = 0.5 + 0.5 * Math.sin(t * 8.8); // 心跳
      const shake = (0.6 + 2.2 * k) * (Math.sin(t * 73) + Math.cos(t * 51));
      ctx.save();
      ctx.translate(W * 0.36 + shake, H * 0.64 + shake * 0.6);
      const z = lerp(0.92, 1.12, ease(k));
      ctx.scale(z, z);
      ctx.rotate(-0.42);
      // 弓臂（左侧大块虚化的深色弧）+ 弓弦，拉得紧紧的
      ctx.strokeStyle = 'rgba(40,24,16,0.95)';
      ctx.lineWidth = 46;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-120, 0, 340, -1.05, 1.05);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(120,80,50,0.7)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(-120, 0, 360, -1.0, 1.0);
      ctx.stroke();
      const nockX = -330 - 8 * k;
      const tipYY = 340 * Math.sin(1.05);
      ctx.strokeStyle = `rgba(255,236,190,${0.55 + 0.3 * pulse})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-120 + 340 * Math.cos(1.05), -tipYY);
      ctx.lineTo(nockX, 0);
      ctx.lineTo(-120 + 340 * Math.cos(1.05), tipYY);
      ctx.stroke();
      // 箭杆
      const sg = ctx.createLinearGradient(nockX, 0, 520, 0);
      sg.addColorStop(0, '#6a4a2c');
      sg.addColorStop(0.5, '#d8b070');
      sg.addColorStop(1, '#fff0c0');
      ctx.strokeStyle = sg;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(nockX, 0);
      ctx.lineTo(430, 0);
      ctx.stroke();
      // 尾羽
      ctx.fillStyle = 'rgba(230,80,70,0.9)';
      for (const sy of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(nockX + 6, 0);
        ctx.lineTo(nockX + 70, sy * 34);
        ctx.lineTo(nockX + 120, sy * 30);
        ctx.lineTo(nockX + 96, 0);
        ctx.fill();
      }
      // 箭头：大块金属，几个面，亮边
      const hx = 430;
      const hg = ctx.createLinearGradient(hx, -60, hx + 200, 60);
      hg.addColorStop(0, '#8a96a8');
      hg.addColorStop(0.5, '#f4f8ff');
      hg.addColorStop(1, '#9aa6b8');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(hx - 20, -58);
      ctx.lineTo(hx + 210, 0);
      ctx.lineTo(hx - 20, 58);
      ctx.lineTo(hx + 20, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(hx + 20, 0);
      ctx.lineTo(hx + 210, 0);
      ctx.lineTo(hx - 20, -58);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,248,220,${0.6 + 0.4 * pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(hx - 20, -58);
      ctx.lineTo(hx + 210, 0);
      ctx.lineTo(hx - 20, 58);
      ctx.stroke();
      // 一道高光从箭头上扫过
      const sweep = (t * 1.1) % 1.3;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(hx - 20, -58);
      ctx.lineTo(hx + 210, 0);
      ctx.lineTo(hx - 20, 58);
      ctx.lineTo(hx + 20, 0);
      ctx.closePath();
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      const sx = hx - 40 + sweep * 300;
      const swg = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
      swg.addColorStop(0, 'rgba(255,255,255,0)');
      swg.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      swg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = swg;
      ctx.fillRect(sx - 30, -80, 60, 160);
      ctx.restore();
      // 箭尖上的星芒：随心跳一胀一缩
      flare(hx + 210, 0, 70 + 38 * pulse + 40 * k, 0.8 + 0.2 * pulse, t * 0.6);
      ctx.restore();
      // 向箭尖汇聚的光尘 + 横向拉长的光斑（假镜头）
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 20; i++) {
        const ph = (t * (0.4 + hash(i, 6) * 0.5) + hash(i, 7)) % 1;
        const x = lerp(hash(i, 8) * W, W * 0.72, ph);
        const y = lerp(hash(i, 9) * H, H * 0.36, ph);
        glow(x, y, 4 + 10 * ph, '#ffe0a0', 0.5 * ph);
      }
      ctx.restore();
    }
    // ---------- 镜头 ③ 松手，镜头往上摇 ----------
    function shot3(t) {
      const k = clamp((t - T_CUT2) / (T - T_CUT2), 0, 1);
      const tilt = ease(clamp(k / 0.85, 0, 1)); // 镜头往上摇的进度
      const cam = { x: 50, y: lerp(-30, 520, tilt), zoom: 1.5 };
      backdrop(cam, H * 0.62 - cam.y * 0.0, 0.25);
      ctx.save();
      ctx.translate(0, cam.y * 0.9); // 整个场景随镜头往下滑（镜头上摇）
      const shotAge = Math.max(0, t - T_CUT2);
      const hx = W * 0.42 - cam.x * 0.35;
      const hy = H * 0.99;
      const scale = 5.6;
      const sk = 0.14;
      const st = { t, weapon: 'bow', aimAngle: -1.16, readyIn: shotAge < 0.02 ? 0.001 : 0, shotAge, mood: 'focus', critAge: 9, outfit, hero: heroId };
      heroAt(hx, hy, scale, st, sk);
      ctx.restore();
      // 箭：从弓上飞出，一道长长的光尾冲向天空（屏幕随镜头上摇，箭相对屏幕往上飞得更快）
      const ak = clamp((t - T_CUT2) / 0.9, 0, 1);
      const a = -1.16;
      const sx0 = hx + (4 + Math.cos(a) * 54) * scale + (-50 + Math.sin(a) * 54) * scale * sk;
      const sy0 = hy + (-50 + Math.sin(a) * 54) * scale + cam.y * 0.9;
      const ax = sx0 + Math.cos(a) * 1500 * ease(ak) * 0.75;
      const ay = sy0 + Math.sin(a) * 1500 * ease(ak);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const tg = ctx.createLinearGradient(sx0, sy0, ax, ay);
      tg.addColorStop(0, 'rgba(255,200,100,0)');
      tg.addColorStop(1, 'rgba(255,244,210,0.95)');
      ctx.strokeStyle = tg;
      ctx.lineWidth = 14 * (1 - ak * 0.6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      glow(ax, ay, 90, '#fff2c0', 0.9);
      ctx.restore();
      flare(ax, ay, 50, 0.9, t);
      // 松手的一瞬间：冲击波环 + 白闪
      const rk = clamp((t - T_CUT2) / 0.35, 0, 1);
      if (rk < 1) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(255,236,190,${0.9 * (1 - rk)})`;
        ctx.lineWidth = 6 * (1 - rk);
        ctx.beginPath();
        ctx.ellipse(sx0, sy0, 30 + 300 * rk, 18 + 120 * rk, 0, 0, 6.283);
        ctx.stroke();
        ctx.restore();
      }
      // 天空裂开、光芒四射，最后整片变白
      const wk = clamp((k - 0.55) / 0.45, 0, 1);
      if (wk > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const cx = W * 0.5;
        const cy = H * 0.12;
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * 6.283 + t * 0.4;
          const g = ctx.createLinearGradient(cx, cy, cx + Math.cos(ang) * 1200, cy + Math.sin(ang) * 1200);
          g.addColorStop(0, `rgba(200,230,255,${0.5 * wk})`);
          g.addColorStop(1, 'rgba(200,230,255,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(ang - 0.05) * 1400, cy + Math.sin(ang - 0.05) * 1400);
          ctx.lineTo(cx + Math.cos(ang + 0.05) * 1400, cy + Math.sin(ang + 0.05) * 1400);
          ctx.fill();
        }
        glow(cx, cy, 600 * wk, '#bfe4ff', 0.8 * wk);
        ctx.restore();
        ctx.fillStyle = `rgba(235,246,255,${Math.pow(wk, 2.2)})`;
        ctx.fillRect(0, 0, W, H);
      }
    }

    function frame(ts) {
      if (done) return;
      if (t0 === null) t0 = ts;
      const t = (ts - t0) / 1000;
      const dt = Math.min(0.05, t - lastT);
      lastT = t;
      if (!played.charge) {
        played.charge = true;
        TD.audio.play('ult_charge');
      }
      if (!played.release && t >= T_CUT2) {
        played.release = true;
        TD.audio.play('ult_release');
      }
      ctx.clearRect(0, 0, W, H);
      if (t < T_CUT1) shot1(t);
      else if (t < T_CUT2) shot2(t);
      else shot3(t);
      // 光点：向箭尖聚拢（镜头 ① 里）
      if (t < T_CUT1 + 0.3) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = motes.length - 1; i >= 0; i--) {
          const m = motes[i];
          m.life += dt;
          const k = m.life / m.max;
          if (k >= 1) {
            motes.splice(i, 1);
            continue;
          }
          const e = k * k;
          glow(lerp(m.x, m.tx, e), lerp(m.y, m.ty, e), 3 + 6 * (1 - k), '#ffe9a8', 0.8 * Math.sin(k * Math.PI));
        }
        ctx.restore();
      } else motes.length = 0;
      vignette(0.55);
      bars(t);
      // 切镜头的一闪
      for (const cut of [T_CUT1, T_CUT2]) {
        const d = t - cut;
        if (d >= 0 && d < 0.18) {
          ctx.fillStyle = `rgba(255,248,230,${0.55 * (1 - d / 0.18)})`;
          ctx.fillRect(0, 0, W, H);
        }
      }
      // 结尾淡出，回到战斗画面
      if (t > T - 0.35) {
        el.style.opacity = String(clamp((T - t) / 0.35, 0, 1));
      }
      if (t >= T) return finish();
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  };

  // ================= 王国小镇（设计书 39） =================
  UI.showTown = function () {
    const s = G().save;
    const W = 960;
    const H = 420;
    const cv = h('canvas', { class: 'town-canvas', width: W, height: H });
    const ctx = hdCtx(cv, W, H);
    cv.style.width = ''; // 小镇画布的宽度交给样式（100%），高度按比例
    cv.style.height = '';
    const T = D.town;
    // 每排 7 栋房子（设计书 52.7：第七章后 14 位邻居）
    const slot = (i) => ({ x: 75 + (i % 7) * 135, y: i < 7 ? 175 : 360 });
    const friends = T.map((f) => P.isCleared(s, f.level));
    const lamp = !!(D.townLamp && P.isCleared(s, D.townLamp.level));
    let lampSaid = -1;
    const LX = 548; // 灯挂在城堡上方，两栋房子的屋顶之间
    const LY = 26;
    const bubbles = {}; // 序号 → { text, until }
    const said = {};
    const chapterColor = (lv) => D.chapterOf(lv).theme.accent;
    let t0 = null;
    let raf = 0;
    const draw = (ts) => {
      if (!cv.isConnected) return cancelAnimationFrame(raf);
      if (t0 === null) t0 = ts;
      const t = (ts - t0) / 1000;
      // 街道背景
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#bfe8ff');
      sky.addColorStop(1, '#fff3dc');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#c9b8e6';
      TD.sprites.roundRect(ctx, 420, 20, 120, 60, 8);
      ctx.fill();
      for (const tx of [420, 470, 520]) {
        ctx.fillStyle = '#9a86c6';
        ctx.beginPath();
        ctx.moveTo(tx - 6, 22);
        ctx.lineTo(tx + 10, -2);
        ctx.lineTo(tx + 26, 22);
        ctx.fill();
      }
      ctx.fillStyle = '#e8d6b0';
      ctx.fillRect(0, 190, W, 26);
      ctx.fillRect(0, 375, W, 26);
      T.forEach((f, i) => {
        const { x, y } = slot(i);
        // 房子
        ctx.fillStyle = friends[i] ? '#fff8e8' : '#e6e0d6';
        TD.sprites.roundRect(ctx, x - 50, y - 120, 100, 80, 6);
        ctx.fill();
        ctx.strokeStyle = '#8a6a4a';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = friends[i] ? chapterColor(f.level) : '#bdb5a8';
        ctx.beginPath();
        ctx.moveTo(x - 60, y - 118);
        ctx.lineTo(x, y - 160);
        ctx.lineTo(x + 60, y - 118);
        ctx.fill();
        ctx.fillStyle = friends[i] ? '#ffe28a' : '#cfc8bc';
        ctx.fillRect(x - 12, y - 100, 24, 20);
        if (friends[i]) {
          const def = D.monsters[f.boss];
          TD.sprites.monster(ctx, f.boss, x, y - 6, def.size * 0.55, t + i, { seed: i });
        } else {
          // 告示牌
          ctx.fillStyle = '#a07a52';
          ctx.fillRect(x - 3, y - 36, 6, 34);
          ctx.fillStyle = '#d9b47a';
          TD.sprites.roundRect(ctx, x - 38, y - 58, 76, 26, 4);
          ctx.fill();
          ctx.fillStyle = '#5b3c2a';
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('？？？', x, y - 40);
        }
        ctx.fillStyle = '#5b3c2a';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(friends[i] ? D.monsters[f.boss].name : `第 ${f.level} 关`, x, y + 14);
      });
      // 打败巨龙以后：城堡上空的那盏灯，缓缓脉动，带几道光
      if (lamp) {
        const p = 0.85 + 0.15 * Math.sin(t * 2);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        TD.art.drawGlow(ctx, LX, LY, 90 * p, '#ff9a4a', 0.5, true);
        TD.art.drawGlow(ctx, LX, LY, 40 * p, '#ffd27a', 0.9, true);
        TD.art.drawGlow(ctx, LX, LY, 14, '#fffbe8', 1, true);
        ctx.restore();
      }
      // 对话气泡最后画，盖在房子上面
      T.forEach((f, i) => {
        const b = bubbles[i];
        if (!b || t >= b.until) return;
        const { x, y } = slot(i);
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        const w = Math.min(420, ctx.measureText(b.text).width + 24);
        const bx = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, x));
        ctx.fillStyle = 'rgba(255,255,255,0.97)';
        TD.sprites.roundRect(ctx, bx - w / 2, y - 150, w, 34, 10);
        ctx.fill();
        ctx.strokeStyle = '#5b3c2a';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#3b2a1e';
        ctx.fillText(b.text, bx, y - 128, w - 16);
      });
      // 灯说的话：画在灯下面
      const lb = bubbles.lamp;
      if (lb && t < lb.until) {
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        const w = Math.min(440, ctx.measureText(lb.text).width + 24);
        ctx.fillStyle = 'rgba(255,248,230,0.97)';
        TD.sprites.roundRect(ctx, Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, LX)) - w / 2, 56, w, 34, 10);
        ctx.fill();
        ctx.strokeStyle = '#b86a1a';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#3b2a1e';
        ctx.fillText(lb.text, Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, LX)), 78, w - 16);
      }
      raf = requestAnimationFrame(draw);
    };
    cv.addEventListener('click', (e) => {
      const { x: px, y: py } = TD.util.stagePoint(e.clientX, e.clientY, cv.getBoundingClientRect(), W, H, G().rotated);
      if (lamp && Math.hypot(px - LX, py - LY) < 44) {
        sfx('click');
        lampSaid = (lampSaid + 1) % D.townLamp.lines.length;
        bubbles.lamp = { text: D.townLamp.lines[lampSaid], until: (performance.now() - t0) / 1000 + 5 };
        return;
      }
      T.forEach((f, i) => {
        const { x, y } = slot(i);
        if (Math.abs(px - x) < 70 && py > y - 170 && py < y + 20) {
          if (!friends[i]) {
            sfx('error');
            UI.toast(`通关第 ${f.level} 关后，这里会搬来一位新邻居`);
            return;
          }
          sfx('click');
          // 通关第 200 关以后（天上有了那盏灯），每位邻居多说 2 句
          const all = lamp && D.townLater && D.townLater[f.boss] ? f.lines.concat(D.townLater[f.boss]) : f.lines;
          said[i] = ((said[i] === undefined ? -1 : said[i]) + 1) % all.length;
          bubbles[i] = { text: all[said[i]], until: (performance.now() - t0) / 1000 + 4 };
        }
      });
    });
    const n = friends.filter(Boolean).length;
    modal(
      h('div', { class: 'town' }, h('div', { class: 'preview-head' }, h('h2', null, '🏘 王国小镇'), h('span', { class: 'tag' }, `邻居 ${n} / ${T.length}`)), h('p', { class: 'hint' }, '打败的 Boss 都搬到了小镇上。点一点，听听它们现在过得怎么样。'), cv, h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: UI.closeModal }, '回地图'))),
      { closeOnBack: true, cls: 'wide town-modal' }
    );
    raf = requestAnimationFrame(draw);
  };

})((globalThis.TD = globalThis.TD || {}));
