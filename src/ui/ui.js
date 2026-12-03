// 界面层（DOM）：标题、关卡地图、关卡预览、商店与配装、战斗 HUD、结算（设计书 6、12 章）
(function (TD) {
  'use strict';

  const D = TD.data;
  const P = TD.progression;
  const C = TD.config;

  // 小型 DOM 构造器
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'html') el.innerHTML = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
    }
    return el;
  }

  const UI = (TD.ui = { h });

  let game;
  let root;
  let screenEl;
  let modalEl;

  UI.init = function (g) {
    game = g;
    root = document.getElementById('ui');
    if (TD.icons) TD.icons.watch(root); // 文字里的 emoji → 统一的线性图标（设计书 187）
  };

  // 给拆出去的界面文件（ui-story.js、ui-collection.js）共用的内部工具
  UI._ = {
    h,
    modal,
    sfx,
    clear,
    coinIcon,
    costEl,
    starsEl,
    currencyBar,
    get game() {
      return game;
    },
    get root() {
      return root;
    },
    setScreen(el) {
      screenEl = el;
    },
  };

  function sfx(name) {
    if (TD.audio) TD.audio.play(name);
  }

  function clear() {
    root.innerHTML = '';
    screenEl = null;
    modalEl = null;
  }

  UI.closeModal = function () {
    if (modalEl) {
      modalEl.remove();
      modalEl = null;
    }
  };

  function modal(content, opts) {
    UI.closeModal();
    // 战斗开场的关卡提示不要盖在弹窗上（设计书 50）
    if (tipQ) tipQ.clear();
    for (const t of root.querySelectorAll('.toast.tip')) t.remove();
    opts = opts || {};
    modalEl = h('div', { class: 'modal-back' + (opts.dim === false ? ' clear' : '') }, h('div', { class: 'modal ' + (opts.cls || '') }, content));
    if (opts.closeOnBack)
      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) UI.closeModal();
      });
    root.appendChild(modalEl);
    return modalEl;
  }

  // 关卡提示：顶部居中的通知胶囊，同时只显示 1 条，后来的排队（TD.ToastQueue）
  let tipQ = null;
  function tipToast(msg) {
    if (!tipQ)
      tipQ = new TD.ToastQueue({
        show(item) {
          item.el = h('div', { class: 'toast tip', role: 'status', onclick: () => tipQ.dismiss() }, (TD.icons && TD.icons.svg('bulb')) || null, h('span', { class: 'toast-text' }, item.msg));
          root.appendChild(item.el);
        },
        hide(item) {
          if (item.el) item.el.classList.add('out');
        },
        remove(item) {
          if (item.el) item.el.remove();
        },
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (id) => clearTimeout(id),
      });
    tipQ.push(msg);
  }

  UI.toast = function (msg, kind, ms) {
    if (kind === 'tip' && !ms && TD.ToastQueue) return tipToast(msg);
    ms = ms || (kind === 'tip' ? 5000 : 1800);
    const el = h('div', { class: 'toast ' + (kind || '') }, msg);
    root.appendChild(el);
    setTimeout(() => el.classList.add('out'), ms);
    setTimeout(() => el.remove(), ms + 500);
  };

  // 精英登场提示（顶部居中的小胶囊：词缀色圆点 + "精英：迅捷"），同时只留一个
  UI.eliteTip = function (m) {
    const af = TD.config.eliteAffixes[m.affix];
    if (!af || (hud.battle && hud.battle.over)) return;
    for (const t of root.querySelectorAll('.elite-tip')) t.remove();
    const el = h('div', { class: 'elite-tip', style: '--af:' + af.color }, h('span', { class: 'elite-dot' }), '精英：' + af.name);
    root.appendChild(el);
    setTimeout(() => el.classList.add('out'), 2200);
    setTimeout(() => el.remove(), 2700);
  };

  function coinIcon(kind) {
    return h('span', { class: 'coin ' + kind });
  }

  function costEl(cost) {
    if (!cost) return h('span', { class: 'cost' }, '免费');
    const parts = [];
    for (const k of ['copper', 'silver', 'gold', 'diamond']) if (cost[k]) parts.push(h('span', { class: 'cost-part' }, coinIcon(k), cost[k]));
    return h('span', { class: 'cost' }, parts);
  }

  function currencyBar() {
    const s = game.save;
    return h(
      'div',
      { class: 'currency' },
      h('span', { title: '铜币' }, coinIcon('copper'), s.copper),
      h('span', { title: '银币' }, coinIcon('silver'), s.silver),
      h('span', { title: '金币' }, coinIcon('gold'), s.gold),
      h('span', { title: '钻石（只能在九层妖塔里获得）', class: 'dim-currency' }, coinIcon('diamond'), s.diamond || 0)
    );
  }

  function starsEl(n, max) {
    max = max || 3;
    const out = [];
    for (let i = 0; i < max; i++) out.push(h('span', { class: 'star' + (i < n ? ' on' : '') }, '★'));
    return h('span', { class: 'stars' }, out);
  }

  // 全屏（设计书 66.2）：浏览器要求在用户操作里调用；失败（不支持 / 被拒绝）就算了
  UI.setFullscreen = function (on) {
    if (C.portal) return; // 门户页面自己有全屏按钮（设计书 128）
    try {
      const d = globalThis.document;
      if (!d || !d.documentElement) return;
      if (on && !d.fullscreenElement && d.documentElement.requestFullscreen) {
        const p = d.documentElement.requestFullscreen({ navigationUI: 'hide' });
        if (p && p.catch) p.catch(() => {});
      } else if (!on && d.fullscreenElement && d.exitFullscreen) {
        const p = d.exitFullscreen();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) {
      /* 不支持就保持窗口模式 */
    }
  };

  // ================= 标题 =================
  UI.showTitle = function () {
    clear();
    TD.music.play(TD.music.titleTheme(), 'title');
    const bgm = TD.music.THEMES[TD.music.want && TD.music.want.theme];
    game.renderer.mood = 'idle';
    const has = P.highestCleared(game.save) > 0 || game.save.copper > 0;
    // 背景用玩家当前所在章节的战场（设计书 57.4）
    const nextLv = Math.min(P.highestCleared(game.save) + 1, Object.keys(D.levels).length);
    game.renderer.setChapter(D.chapterOf(nextLv));
    const TI = TD.titleinfo;
    const first = TI.isFirstRun(game.save);
    const prog = TI.progress(game.save);
    const gift = TD.modes && TD.modes.loginPending(game.save);
    const rm = !!(TD.reduceMotionOn && TD.reduceMotionOn());
    let idx = 0;
    const enter = () => ({ '--i': String(idx++) });
    const chev = () => {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', '0 0 24 24');
      s.setAttribute('class', 'tl-chev');
      s.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', 'M9 5.5l6.5 6.5L9 18.5');
      s.appendChild(p);
      return s;
    };
    const row = (icon, label, fn, extra) =>
      h('button', { class: 'tl-row', style: enter(), onclick: () => (sfx('click'), fn()) }, h('span', { class: 'tl-ico' }, TD.icons ? TD.icons.svg(icon) : null), h('span', { class: 'tl-label' }, label), extra || null, chev());
    const langName = TD.i18n.languages.find((l) => l.code === TD.i18n.lang).native;
    const secondary = [];
    if (!first) secondary.push(h('div', { class: 'tl-group' }, row('trophy', '成就', () => UI.showAchievements()), row('book', '图鉴', () => UI.showBestiary())));
    secondary.push(
      h(
        'div',
        { class: 'tl-group' },
        row('sliders', '设置', () => UI.showSettings()),
        row('bulb', '玩法说明', () => UI.showHelp()),
        row('scroll', '关于', () => UI.showAbout()),
        row('globe', 'Language', () => UI.showLanguage(), h('span', { class: 'tl-val' }, langName))
      )
    );
    const primary = h('button', { class: 'btn big primary title-go', style: enter(), onclick: () => (sfx('click'), has || game.save.settings.diffChosen ? UI.showMap() : UI.chooseDifficulty(() => UI.showMap())) }, first ? '开始冒险' : '继续游戏');
    screenEl = h(
      'div',
      { class: 'screen title-screen' + (rm ? ' tl-still' : '') },
      h(
        'div',
        { class: 'title-logo' },
        TD.logo ? TD.logo.liveEmblem(220) : null,
        h('div', { class: 'title-main' }, '城头射手'),
        prog
          ? h(
              'div',
              { class: 'title-progress' },
              h('span', null, '第 {0} 关'.replace('{0}', prog.level)),
              h('i', null, '·'),
              h('span', null, prog.chapter),
              h('i', null, '·'),
              h('span', { class: 'tp-stars' }, TD.icons ? TD.icons.svg('star') : null, String(prog.stars))
            )
          : null,
        gift ? h('div', { class: 'title-gift' }, h('b', { class: 'tg-dot' }), h('span', null, '每日礼物可领取')) : null
      ),
      h(
        'div',
        { class: 'title-buttons' },
        primary,
        secondary,
        // 嵌在别的网页里（itch.io 等）时网页没权限关窗口，按钮没有意义，不显示
        UI.embedded() ? null : h('button', { class: 'btn quit', style: enter(), onclick: () => (sfx('click'), UI.quitGame()) }, '退出游戏')
      ),
      h('div', { class: 'title-foot' }, C.demo ? `试玩版 ${C.version} · 前 ${Math.ceil(C.demoMaxLevel / 10)} 章 ${C.demoMaxLevel} 关` : `网页原型 ${C.version} · ${D.chapters.length} 章 ${Object.keys(D.levels).length} 关`, bgm && TD.music.enabled ? h('div', { class: 'title-bgm' }, '♪ ', h('span', null, bgm.name)) : null)
    );
    root.appendChild(screenEl);
    // Enter 直接触发主按钮；Tab 顺序 = 主按钮 → 分组列表 → 退出
    try {
      primary.focus({ preventScroll: true });
    } catch (e) {}
  };

  // 语言设置（设计书 83）：中英两种语言，默认英语。点一个就切换，马上重画当前页面
  UI.showLanguage = function (onChanged) {
    const I = TD.i18n;
    const cur = I.lang;
    const btns = I.languages.map((l) =>
      h(
        'button',
        {
          class: 'btn lang-btn' + (l.code === cur ? ' primary' : ''),
          lang: l.code,
          onclick: () => {
            sfx('click');
            I.setLang(l.code, (ok) => {
              if (!ok) return UI.toast('Failed to load language');
              UI.closeModal();
              UI.showTitle();
              onChanged && onChanged();
            });
          },
        },
        h('b', null, l.native),
        l.native !== l.english ? h('span', null, l.english) : null
      )
    );
    modal(h('div', null, h('h2', null, '🌐 Language'), h('div', { class: 'lang-grid' }, btns), h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, 'OK'))), { closeOnBack: true });
  };

  UI.embedded = function () {
    try {
      return globalThis.window.self !== globalThis.window.top;
    } catch (e) {
      return true; // 跨域访问 top 被拒绝，说明一定是嵌在别的页面里
    }
  };

  // 退出游戏（v0.73）：存好档、停掉音乐、退出全屏，然后关闭窗口。
  // 用启动图标（独立窗口）打开的游戏能直接关掉；在普通浏览器标签页里网页没有权限关自己，只能提示玩家关标签页。
  UI.quitGame = function () {
    UI.confirm('退出游戏吗？进度已经自动保存。', () => {
      game.persist();
      try {
        TD.music.stop && TD.music.stop();
      } catch (e) {}
      const d = document;
      if (d.fullscreenElement && d.exitFullscreen) {
        try {
          d.exitFullscreen();
        } catch (e) {}
      }
      window.close();
      // 关得掉的话页面已经没了；还在，说明是普通标签页，网页不能关它
      setTimeout(() => {
        UI.closeModal();
        modal(
          h(
            'div',
            null,
            h('h2', null, '请手动关闭'),
            h('p', { class: 'hint' }, '进度已保存。浏览器不允许网页关闭自己所在的标签页，请直接关闭这个标签页或窗口。（用桌面上的「城头射手」图标打开游戏时，这个按钮可以直接关闭游戏。）'),
            h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: UI.closeModal }, '好的'))
          ),
          { closeOnBack: true }
        );
      }, 400);
    });
  };

  UI.chooseDifficulty = function (onDone) {
    const s = game.save.settings;
    const pick = (id) => {
      s.difficulty = id;
      s.diffChosen = true;
      game.persist();
      UI.closeModal();
      onDone && onDone();
    };
    modal(
      h(
        'div',
        null,
        h('h2', null, '选择难度'),
        h('p', { class: 'hint' }, '之后可以在「设置」里随时更改。'),
        h(
          'div',
          { class: 'diff-row' },
          Object.keys(C.difficulties).map((id) =>
            h('button', { class: 'diff-card' + (id === 'normal' ? ' rec' : ''), onclick: () => (sfx('click'), pick(id)) }, h('b', null, C.difficulties[id].name), h('span', null, C.difficulties[id].desc), id === 'normal' ? h('em', null, '推荐') : null)
          )
        )
      ),
      { cls: 'wide' }
    );
  };

  // 休息提醒（设计书 40）：战斗累计时间到了，回到地图时提醒
  UI.maybeRest = function () {
    const min = game.save.settings.restMinutes;
    if (!min || (game.playSeconds || 0) < min * 60) return;
    if (document.querySelector('.story-overlay')) return;
    modal(
      h(
        'div',
        { class: 'rest' },
        h('div', { class: 'rest-avatar' }, TD.sprites.heroPortrait(110, 'win', undefined, P.heroId(game.save))),
        h('h2', null, `已经守城 ${min} 分钟啦！`),
        h('p', null, '眨眨眼睛、看看远处，喝口水吧。城墙交给国王爷爷看一会儿。'),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: () => ((game.playSeconds = 0), UI.closeModal()) }, '再玩一会儿'),
          h('button', { class: 'btn primary', onclick: () => ((game.playSeconds = 0), UI.closeModal(), UI.showTitle()) }, '休息一下')
        )
      ),
      { cls: 'rest-modal' }
    );
  };

  UI.showSettings = function (onClose) {
    const s = game.save.settings;
    const body = h(
      'div',
      { class: 'settings' },
      h('h2', null, '设置'),
      h(
        'label',
        { class: 'row' },
        h('input', {
          type: 'checkbox',
          checked: s.sound ? true : null,
          onchange: (e) => {
            s.sound = e.target.checked;
            TD.audio.enabled = s.sound;
            game.persist();
          },
        }),
        ' 音效'
      ),
      h(
        'label',
        { class: 'row' },
        h('input', {
          type: 'checkbox',
          checked: s.music !== false ? true : null,
          onchange: (e) => {
            s.music = e.target.checked;
            TD.music.setEnabled(s.music);
            game.persist();
          },
        }),
        ' 背景音乐'
      ),
      C.portal ? null : h(
        'label',
        { class: 'row' },
        h('input', {
          type: 'checkbox',
          checked: s.fullscreen !== false ? true : null,
          onchange: (e) => {
            s.fullscreen = e.target.checked;
            UI.setFullscreen(s.fullscreen);
            game.persist();
          },
        }),
        ' 全屏（打开游戏后第一次点击自动进入）'
      ),
      h(
        'label',
        { class: 'row' },
        h('input', {
          type: 'checkbox',
          checked: s.darkEyes ? true : null,
          onchange: (e) => {
            s.darkEyes = e.target.checked;
            game.persist();
          },
        }),
        ' 暗夜里显示怪物的眼睛（默认关，全黑）'
      ),
      // 音量（设计书 49）
      ...[
        ['sfxVolume', '音效音量', (v) => (TD.audio.setVolume(v / 100), sfx('click'))],
        ['musicVolume', '音乐音量', (v) => TD.music.setVolume(v / 100)],
      ].map(([key, label, apply]) =>
        h(
          'label',
          { class: 'row volume-row' },
          label + ' ',
          h('input', {
            type: 'range',
            min: 0,
            max: 100,
            step: 5,
            value: s[key] !== undefined && s[key] !== null ? s[key] : 100,
            oninput: (e) => (e.target.nextSibling.textContent = e.target.value + '%'),
            onchange: (e) => {
              s[key] = +e.target.value;
              apply(s[key]);
              game.persist();
            },
          }),
          h('span', { class: 'vol-val' }, `${s[key] !== undefined && s[key] !== null ? s[key] : 100}%`)
        )
      ),
      h(
        'label',
        { class: 'row' },
        '难度 ',
        h(
          'select',
          {
            onchange: (e) => {
              s.difficulty = e.target.value;
              s.diffChosen = true;
              game.persist();
            },
          },
          Object.keys(C.difficulties).map((id) => h('option', { value: id, selected: (s.difficulty || 'normal') === id ? true : null }, `${C.difficulties[id].name}：${C.difficulties[id].desc}`))
        )
      ),
      h(
        'label',
        { class: 'row' },
        '画质 ',
        h(
          'select',
          {
            onchange: (e) => {
              s.quality = e.target.value;
              if (TD.quality) TD.quality.setMode(s.quality);
              game.persist();
            },
          },
          [
            ['auto', '自动（卡顿时自动降低特效）'],
            ['high', '高'],
            ['medium', '中'],
            ['low', '低（最流畅）'],
          ].map(([v, t]) => h('option', { value: v, selected: (s.quality || 'auto') === v ? true : null }, t))
        )
      ),
      h(
        'label',
        { class: 'row' },
        '大字模式 ',
        h(
          'select',
          {
            onchange: (e) => {
              s.largeText = e.target.value;
              game.persist();
              game.refit && game.refit();
            },
          },
          [
            ['auto', '自动（手机上开启）'],
            ['on', '开'],
            ['off', '关'],
          ].map(([v, t]) => h('option', { value: v, selected: (s.largeText || 'auto') === v ? true : null }, t))
        )
      ),
      h(
        'label',
        { class: 'row', title: '关闭屏幕震动和环境里飘动的小东西（落叶、飘雪、气泡……），画面更安静' },
        '减少动效 ',
        h(
          'select',
          {
            onchange: (e) => {
              s.reduceMotion = e.target.value === 'on';
              game.persist();
            },
          },
          [
            ['off', '关'],
            ['on', '开'],
          ].map(([v, t]) => h('option', { value: v, selected: (TD.reduceMotionOn() ? 'on' : 'off') === v ? true : null }, t))
        )
      ),
      h(
        'label',
        { class: 'row' },
        '休息提醒 ',
        h(
          'select',
          {
            onchange: (e) => {
              s.restMinutes = +e.target.value;
              game.persist();
            },
          },
          [0, 20, 30, 45].map((m) => h('option', { value: m, selected: (s.restMinutes === undefined ? 30 : s.restMinutes) === m ? true : null }, m ? `每玩 ${m} 分钟提醒休息` : '不提醒'))
        )
      ),
      h('div', { class: 'hint credits' }, '音乐采样：FluidR3_GM 音色库（Frank Wen），CC BY 3.0，经 gleitz/midi-js-soundfonts 取得'),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => UI.showAbout() }, '关于')),
      C.demo || C.portal ? null : h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => UI.showTestLogin() }, P.testMode(game.save) ? '测试（已开启）' : '测试')),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn small', onclick: () => UI.showExport() }, '导出存档'),
        h('button', { class: 'btn small', onclick: () => UI.showImport() }, '导入存档')
      ),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'btn danger small',
            onclick: () =>
              UI.confirm('确定要清空存档、从头开始吗？这一步无法撤销。', () => {
                game.resetSave();
                UI.toast('存档已清空');
                UI.showTitle();
              }),
          },
          '清空存档'
        )
      ),
      h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: () => (UI.closeModal(), typeof onClose === 'function' && onClose()) }, '关闭'))
    );
    modal(body, { closeOnBack: true });
  };

  // 测试模式（v1.14）：输入密码后资源拉满、所有关卡随便选
  UI.showTestLogin = function () {
    const input = h('input', { type: 'password', class: 'test-pass', autocomplete: 'off', placeholder: '密码' });
    const msg = h('p', { class: 'hint test-msg' });
    const submit = () => {
      if (!P.enableTestMode(game.save, input.value)) {
        sfx('error');
        msg.textContent = '密码错误';
        input.value = '';
        return;
      }
      game.persist();
      sfx('click');
      UI.toast('解锁成功');
      UI.closeModal();
      UI.showTitle();
    };
    // 注意：on* 属性处理函数返回 false 会取消按键的默认动作（输入不进去），所以用 if，不要直接 return 比较结果
    input.onkeydown = (e) => {
      if (e.key === 'Enter') submit();
    };
    modal(
      h(
        'div',
        null,
        h('h2', null, '测试'),
        msg,
        input,
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: submit }, '确定'), h('button', { class: 'btn', onclick: () => (UI.closeModal(), UI.showSettings()) }, '返回'))
      ),
      { closeOnBack: true }
    );
    setTimeout(() => input.focus(), 50);
  };

  // 存档导出 / 导入（设计书 13.3）
  UI.showExport = function () {
    const code = TD.saveStore.exportCode(game.save);
    const ta = h('textarea', { class: 'save-code', readonly: true }, code);
    modal(
      h(
        'div',
        null,
        h('h2', null, '导出存档'),
        h('p', { class: 'hint' }, '把下面这段文字复制保存好。换电脑或清除浏览器数据后，用「导入存档」粘贴回来即可恢复进度。'),
        ta,
        h(
          'div',
          { class: 'modal-buttons' },
          h(
            'button',
            {
              class: 'btn primary',
              onclick: () => {
                ta.select();
                let ok = false;
                try {
                  ok = document.execCommand('copy');
                } catch (e) {
                  ok = false;
                }
                if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => UI.toast('已复制到剪贴板'), () => {});
                else if (ok) UI.toast('已复制到剪贴板');
              },
            },
            '复制'
          ),
          h('button', { class: 'btn', onclick: UI.closeModal }, '关闭')
        )
      ),
      { cls: 'wide' }
    );
    setTimeout(() => ta.select(), 50);
  };

  UI.showImport = function () {
    const ta = h('textarea', { class: 'save-code', placeholder: '把导出的存档文字粘贴到这里' });
    modal(
      h(
        'div',
        null,
        h('h2', null, '导入存档'),
        h('p', { class: 'hint warn' }, '导入会覆盖当前的进度。'),
        ta,
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: UI.closeModal }, '取消'),
          h(
            'button',
            {
              class: 'btn primary',
              onclick: () => {
                const save = TD.saveStore.importCode(ta.value);
                if (!save) {
                  sfx('error');
                  UI.toast('存档文字不正确，请检查是否完整复制');
                  return;
                }
                game.save = save;
                game.persist();
                UI.closeModal();
                UI.toast('存档已导入');
                UI.showTitle();
              },
            },
            '导入'
          )
        )
      ),
      { cls: 'wide' }
    );
  };

  UI.showHelp = function () {
    const body = h(
      'div',
      { class: 'help' },
      h('h2', null, '玩法说明'),
      h(
        'ul',
        null,
        h('li', null, 'Kael站在城墙上自动射击，怪物从右边沿车道走来。城墙血量归零就失败。'),
        h('li', null, '战斗中点击技能按钮（或按 1 / 2 / 3）释放主动技能，按 Q / W / E / R / Z / X / C 使用道具（每种最多带 3 个，用一个少一个，用完一次要等冷却；道具要先在商店买、再装备）。'),
        h('li', null, '冰冻领域、小炸弹、冰冻瓶需要选择车道：点技能后再点一条车道。'),
        h('li', null, '一波怪全部出场后，可以点「提前召唤」立刻叫出下一波，剩余的倒计时秒数会变成铜币奖励。'),
        h('li', null, '空格暂停，F 切换 2 倍速，N 提前召唤，T 切换目标优先级。'),
        h('li', null, '每关结束会获得铜币，银币只有首次通关小 Boss、大 Boss 和精英挑战关才有（也可以去汇兑所用铜币换）。去商店升级属性、解锁武器和技能，再来挑战！'),
        h('li', null, '城墙剩余 ≥50% 得 2 星，≥80% 得 3 星。')
      ),
      // 后来加的玩法（设计书 209）：集中写在一处，玩家不用记版本说明
      h('h3', null, '进阶技巧'),
      h(
        'ul',
        null,
        h('li', null, '完美防守：一波怪从出现到全部倒下城墙没掉血，奖励铜币；连续完美奖励越来越高。'),
        h('li', null, 'Boss 身上亮起金色靶心时点它：造成破绽伤害并让 Boss 踉跄。'),
        h('li', null, 'Boss 血量降到三分之二和三分之一时会蓄力（红色大靶心）：3 秒内点中就能打断，不然它会狂暴冲锋。'),
        h('li', null, '右上角预告下一波的怪物和数量；左上角是本关任务的进度。'),
        h('li', null, '自动召唤（A）：通关第 3 关后可开，场上清空后自动提前召唤下一波，照拿铜币。'),
        h('li', null, '补给羁绊：同一场凑齐两张搭配的补给卡（卡上会标出来），额外触发一个羁绊效果。'),
        h('li', null, '契约（第 15 关起，无尽模式也有）：补给时偶尔出现紫色第 4 张卡，接受一个诅咒，换一张红 / 金补给卡和本关铜币 +20%。'),
        h('li', null, '赢下主线关卡后翻开胜利宝箱，三张里选一张。'),
        h('li', null, '今日任务每天 3 个，每天可以免费换 1 个。')
      ),
      h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: UI.closeModal }, '知道了'))
    );
    modal(body, { closeOnBack: true, cls: 'wide' });
  };

  // 试玩版（设计书 127）：点了被锁住的关卡 / 装备时的提示
  UI.showDemoNotice = function () {
    sfx('error');
    modal(
      h(
        'div',
        { class: 'demo-notice' },
        h('h2', null, '试玩版'),
        h('p', { class: 'confirm-text' }, '这是试玩版，请下载正式版，解锁全部功能。'),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: UI.closeModal }, '知道了'),
          h('button', { class: 'btn primary', onclick: () => (window.open(UI.ITCH_URL, '_blank', 'noopener,noreferrer'), UI.closeModal()) }, '下载正式版')
        )
      ),
      { closeOnBack: true }
    );
  };

  // 关于（设计书 124）：作者、版本、制作方式、署名、反馈入口。标题画面和设置里都能打开
  UI.ITCH_URL = 'https://linshangsheng.itch.io/archer-on-the-wall';
  UI.showAbout = function () {
    const body = h(
      'div',
      { class: 'help about' },
      h('h2', null, '城头射手'),
      h('p', { class: 'hint' }, C.version),
      h('h3', null, '出品'),
      h('p', null, 'linshangsheng'),
      h('h3', null, '制作'),
      h('p', null, '游戏设计、程序、美术、音效和乐曲编排都是在 Claude（Anthropic）的协助下完成的。画面和音效由代码在运行时绘制 / 合成，没有使用图像生成模型。'),
      h('h3', null, '译文'),
      h('p', null, '英文译文由 AI 生成，没有经过母语者审校，欢迎指出错误。'),
      h('h3', null, '音乐采样'),
      h('p', null, '音乐采样：FluidR3_GM 音色库（Frank Wen），CC BY 3.0，经 gleitz/midi-js-soundfonts 取得'),
      // 门户版不放外链（设计书 128）
      C.portal ? null : h('h3', null, '反馈与更新'),
      C.portal ? null : h('p', null, '有问题或建议，欢迎到 itch.io 的游戏页留言：'),
      C.portal ? null : h('p', null, h('a', { href: UI.ITCH_URL, target: '_blank', rel: 'noopener noreferrer' }, UI.ITCH_URL)),
      h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: UI.closeModal }, '知道了'))
    );
    modal(body, { closeOnBack: true, cls: 'wide' });
  };

  UI.confirm = function (text, onYes) {
    modal(
      h(
        'div',
        null,
        h('p', { class: 'confirm-text' }, text),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: UI.closeModal }, '取消'),
          h(
            'button',
            {
              class: 'btn danger',
              onclick: () => {
                UI.closeModal();
                onYes();
              },
            },
            '确定'
          )
        )
      )
    );
  };

  // ================= 关卡地图 =================
  // 节点坐标（逻辑分辨率 1280×720 内）
  const NODE_POS = [
    [170, 560],
    [300, 470],
    [440, 540],
    [570, 430],
    [700, 330],
    [840, 420],
    [960, 520],
    [1080, 420],
    [1010, 290],
    [1120, 175],
  ];

  // ================= 每日登录奖励（设计书 162） =================
  UI.showLoginGift = function () {
    const M = TD.modes;
    const info = M.loginInfo(game.save);
    if (info.claimed) return;
    const tiles = [1, 2, 3, 4, 5, 6, 7].map((d) => {
      const r = M.loginReward(game.save, d);
      const cls = 'login-tile' + (d < info.day ? ' past' : d === info.day ? ' today' : '');
      const amts = [];
      for (const k of ['copper', 'silver', 'gold', 'diamond']) if (r[k]) amts.push(h('div', { class: 'lg-amt' }, r[k], ' ', coinIcon(k)));
      return h('div', { class: cls }, h('div', { class: 'lg-day' }, `第 ${d} 天`), h('div', { class: 'lg-rew' }, amts), d < info.day ? h('div', { class: 'lg-check' }, '✔') : null);
    });
    modal(
      h(
        'div',
        { class: 'login-gift' },
        h('h2', null, '🎁 每日补给箱'),
        h('p', { class: 'hint' }, '每天回来领一份，一天比一天丰厚；第 7 天有钻石。隔一天没来也不要紧，连续记录不会清零。'),
        h('div', { class: 'login-row' }, tiles),
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary big', onclick: () => {
          const got = M.claimLogin(game.save);
          sfx('coin');
          game.persist();
          UI.closeModal();
          if (got) UI.toast(`已领取第 ${got.day} 天的补给`);
          UI.showMap(UI.mapChapter); // 重画一遍，顶部的货币数字就更新了
        } }, '领取'))
      ),
      { closeOnBack: true }
    );
  };

  // 今日任务（设计书 197）：3 个小目标 + 全部完成的额外奖励
  UI.showQuests = function () {
    const Q = TD.quests;
    const s = game.save;
    const st = Q.today(s);
    const rew = (r) => {
      const out = [];
      for (const k of ['copper', 'silver', 'gold']) if (r[k]) out.push(h('b', null, r[k], ' ', coinIcon(k)));
      return out;
    };
    const redraw = () => {
      game.persist();
      UI.closeModal();
      UI.showQuests();
    };
    const rows = st.list.map((q, i) => {
      const def = Q.POOL[q.id];
      const done = Q.done(q);
      const frac = Math.min(1, q.prog / def.goal);
      const btn = q.claimed
        ? h('span', { class: 'quest-claimed' }, '✔ 已领取')
        : h('button', { class: 'btn small' + (done ? ' primary' : ''), disabled: done ? null : true, onclick: () => {
            if (Q.claim(s, i)) {
              sfx('coin');
              UI.announce(P.checkAchievements(s));
            }
            redraw();
          } }, done ? '领取' : `${q.prog} / ${def.goal}`);
      // 每天免费换 1 次（设计书 205）
      const reroll = Q.canReroll(s, i) ? h('button', { class: 'quest-reroll', type: 'button', title: '换一个任务（每天 1 次）', onclick: () => (Q.reroll(s, i) && sfx('click'), redraw()) }, '换一个') : null;
      return h(
        'div',
        { class: 'quest-row' + (done ? ' done' : '') },
        h('div', { class: 'quest-ico' }, TD.icons ? TD.icons.svg(def.icon) : null),
        h('div', { class: 'quest-main' }, h('div', { class: 'quest-name' }, Q.label(q.id), reroll), h('div', { class: 'quest-bar' }, h('i', { style: { width: Math.round(frac * 100) + '%' } }))),
        h('div', { class: 'quest-rew' }, rew(Q.reward(s))),
        h('div', { class: 'quest-act' }, btn)
      );
    });
    const allClaimed = st.list.every((q) => q.claimed);
    const bonusRow = h(
      'div',
      { class: 'quest-row bonus' + (st.bonus ? ' done' : '') },
      h('div', { class: 'quest-ico' }, TD.icons ? TD.icons.svg('gift') : null),
      h('div', { class: 'quest-main' }, h('div', { class: 'quest-name' }, '三个任务全部完成')),
      h('div', { class: 'quest-rew' }, rew(Q.bonusReward())),
      h('div', { class: 'quest-act' }, st.bonus ? h('span', { class: 'quest-claimed' }, '✔ 已领取') : h('button', { class: 'btn small' + (allClaimed ? ' primary' : ''), disabled: allClaimed ? null : true, onclick: () => {
        if (Q.claimBonus(s)) sfx('coin');
        redraw();
      } }, '领取'))
    );
    modal(
      h(
        'div',
        { class: 'quests' },
        h('h2', null, '今日任务'),
        h('p', { class: 'hint' }, '每天换一批。主线、无尽、每日挑战、九层妖塔的战斗都算进度。'),
        h('div', { class: 'quest-list' }, rows, bonusRow),
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: () => (UI.closeModal(), UI.showMap(UI.mapChapter)) }, '关闭'))
      ),
      { closeOnBack: true }
    );
  };

  UI.showMap = function (chapterId) {
    clear();
    // 上次没翻的胜利宝箱（比如结算时刷新了页面）：回到地图时补上（设计书 203）
    setTimeout(() => {
      if (TD.chest && TD.chest.pending(game.save) && !modalEl && screenEl && screenEl.classList.contains('map-screen')) UI.showChestModal();
    }, 500);
    game.renderer.mood = 'idle';
    const s = game.save;
    // 默认显示最新解锁关卡所在的章节
    if (!chapterId) {
      const all = Object.keys(D.levels).map(Number).sort((a, b) => a - b);
      const latest = all.filter((n) => P.isUnlocked(s, n)).pop() || 1;
      chapterId = D.chapterOf(latest).id;
    }
    const ch = D.chapters.find((c) => c.id === chapterId) || D.chapters[0];
    UI.mapChapter = ch.id;
    if (!UI._loginShown && TD.modes.loginPending(s)) {
      UI._loginShown = true;
      setTimeout(() => UI.showLoginGift(), 450);
    }
    TD.music.play(ch.music || ch.id, 'calm');
    game.renderer.setChapter(ch);
    // 章节切换：上一章 / 第 N 章（点开列表）/ 下一章；十章的页签太占横向位置（v0.68）
    const CN = '一二三四五六七八九十';
    const prevCh = D.chapters.find((c) => c.id === ch.id - 1);
    const nextChap = D.chapters.find((c) => c.id === ch.id + 1);
    // 试玩版：第 100 关以后的章节也能点进去看（节点都是灰的，点了提示下载正式版）
    const nextOpen = !!nextChap && (P.isUnlocked(s, nextChap.levels[0]) || (P.demoLevelLocked(nextChap.levels[0]) && P.isCleared(s, nextChap.levels[0] - 1)));
    const chapterNav = h(
      'div',
      { class: 'chapter-nav' },
      h('button', { class: 'btn small icon-btn', title: prevCh ? prevCh.name : '', disabled: prevCh ? null : true, onclick: () => (sfx('click'), UI.showMap(prevCh.id)) }, '‹'),
      h('button', { class: 'btn small chapter-pick', title: '选择章节', onclick: () => (sfx('click'), UI.showChapterList(ch.id)) }, `第${D.chapterNo(ch.id)}章 ▾`),
      h('button', { class: 'btn small icon-btn', title: nextChap ? (nextOpen ? nextChap.name : `通关第 ${nextChap.levels[0] - 1} 关后开放`) : '', disabled: nextOpen ? null : true, onclick: () => (sfx('click'), UI.showMap(nextChap.id)) }, '›')
    );
    const nodes = ch.levels.map((n, i) => {
      const lvl = D.levels[n];
      const rec = P.levelRecord(s, n);
      const unlocked = P.isUnlocked(s, n);
      const demoLock = P.demoLevelLocked(n);
      const cls = ['map-node', lvl.type, unlocked ? '' : 'locked', demoLock ? 'demo-locked' : '', rec.clears ? 'cleared' : '', unlocked && !rec.clears ? 'current' : ''].join(' ');
      return h(
        'button',
        {
          class: cls,
          style: { left: NODE_POS[i][0] + 'px', top: NODE_POS[i][1] + 'px' },
          onclick: () => {
            if (demoLock) return UI.showDemoNotice();
            if (!unlocked) {
              sfx('error');
              UI.toast(`先通关第 ${n - 1} 关`);
              return;
            }
            sfx('click');
            UI.showPreview(n);
          },
        },
        h('span', { class: 'node-num' }, lvl.type === 'boss' ? '👑' : lvl.type === 'miniboss' ? '♛' : n),
        h('span', { class: 'node-index' }, n),
        rec.clears ? starsEl(rec.stars) : null,
        rec.crown ? h('span', { class: 'node-crown', title: '已在挑战难度通关' }, '👑') : null,
        rec.mission ? h('span', { class: 'node-mission', title: '关卡任务已完成' }, '🎯') : null,
        rec.bolt ? h('span', { class: 'node-bolt', title: '闪电通关' }, '⚡') : null,
        h('span', { class: 'node-name', title: lvl.name }, `${n}. ${lvl.shortName || lvl.name}`)
      );
    });
    // 路径
    // 高清屏（设计书 233）：连线画布按设备像素比画，显示尺寸保持 1280×720
    const pk = (game.hdScale || 1) > 1 ? game.hdScale : 1;
    const path = h('canvas', { class: 'map-path', width: Math.round(C.width * pk), height: Math.round(C.height * pk), style: { width: C.width + 'px', height: C.height + 'px' } });
    const pctx = path.getContext('2d');
    pctx.scale(pk, pk);
    // 一段一段画小圆点（设计书 268）：原来一条虚线从节点中心连到中心，圆点会压在节点的边上；
    // 现在每段只在两个节点的边缘之间均匀排点，走过的路亮、还没走到的路暗一些
    const nodeR = (i) => {
      const t = D.levels[ch.levels[i]] && D.levels[ch.levels[i]].type;
      return (t === 'boss' || t === 'miniboss' ? 45 : 37) + 9;
    };
    // 节点上方的名字标签（.node-name，在节点框顶上 30px）：落在标签里的圆点不画，不压字
    pctx.font = '600 13px system-ui, sans-serif';
    const labels = ch.levels.slice(0, NODE_POS.length).map((n, i) => {
      const lvl = D.levels[n];
      const w = Math.min(170, pctx.measureText(`${n}. ${(lvl && (lvl.shortName || lvl.name)) || ''}`).width + 18);
      const top = NODE_POS[i][1] - (nodeR(i) - 9) - 30;
      return { x0: NODE_POS[i][0] - w / 2 - 8, x1: NODE_POS[i][0] + w / 2 + 8, y0: top - 8, y1: top + 24 + 8 };
    });
    const underLabel = (x, y) => labels.some((l) => x > l.x0 && x < l.x1 && y > l.y0 && y < l.y1);
    for (let i = 0; i + 1 < ch.levels.length && i + 1 < NODE_POS.length; i++) {
      const [ax, ay] = NODE_POS[i];
      const [bx, by] = NODE_POS[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const r0 = nodeR(i);
      const r1 = nodeR(i + 1);
      const span = len - r0 - r1;
      if (span <= 4) continue;
      const n = Math.max(1, Math.round(span / 24) + 1);
      const walked = P.levelRecord(s, ch.levels[i]).clears > 0;
      pctx.fillStyle = walked ? 'rgba(255,248,220,0.92)' : 'rgba(255,248,220,0.38)';
      for (let k = 0; k < n; k++) {
        const d = r0 + (n === 1 ? span / 2 : (span * k) / (n - 1));
        const px = ax + ((bx - ax) * d) / len;
        const py = ay + ((by - ay) * d) / len;
        if (underLabel(px, py)) continue;
        pctx.beginPath();
        pctx.arc(px, py, walked ? 6.5 : 5.5, 0, Math.PI * 2);
        pctx.fill();
      }
    }

    const totalStars = ch.levels.reduce((a, n) => a + P.levelRecord(s, n).stars, 0);
    const lastLevel = ch.levels[ch.levels.length - 1];
    const nextCh = D.chapters.find((c) => c.id === ch.id + 1);
    let note = null;
    if (P.isCleared(s, lastLevel) && nextCh && P.demoLevelLocked(nextCh.levels[0]))
      note = h('div', { class: 'map-note' }, `恭喜通关「${ch.name}」！试玩版到这里结束，下载正式版可以继续挑战第 101–200 关。`, h('button', { class: 'btn small primary', onclick: () => UI.showDemoNotice() }, '下载正式版 ›'));
    else if (P.isCleared(s, lastLevel))
      note = nextCh
        ? h('div', { class: 'map-note' }, `恭喜通关「${ch.name}」！新的章节「${nextCh.name}」已经开放。`, h('button', { class: 'btn small primary', onclick: () => UI.showMap(nextCh.id) }, '前往 ›'))
        : h('div', { class: 'map-note' }, `恭喜通关「${ch.name}」！全部 ${D.chapters.length} 章都守住了。可以回头挑战三星和王冠，或者去无尽模式刷新纪录。`);
    screenEl = h(
      'div',
      { class: 'screen map-screen' + (ch.abyss ? ' abyss' : '') + (ch.theme.desert ? ' desert' : ch.theme.swamp ? ' swamp' : ch.theme.snow ? ' snow' : ch.theme.lava ? ' lava' : ch.theme.sky6 ? ' sky6' : ch.theme.sea7 ? ' sea7' : ch.theme.moon8 ? ' moon8' : ch.theme.forge9 ? ' forge9' : ch.theme.void10 ? ' void10' : '') },
      path,
      h(
        'div',
        { class: 'topbar' },
        h('button', { class: 'btn small', onclick: () => (sfx('click'), UI.showTitle()) }, '‹ 标题'),
        chapterNav,
        h('div', { class: 'chapter-title', title: `第${D.chapterNo(ch.id)}章 · ${ch.name}` }, ch.name, h('span', { class: 'chapter-stars' }, ` ★ ${totalStars}/${ch.levels.length * 3}`), P.crowns(s, ch.levels) ? h('span', { class: 'chapter-crowns', title: '本章王冠（挑战难度通关）' }, `👑${P.crowns(s, ch.levels)}`) : null, (() => {
          // 本章闪电通关进度（设计书 224）：拿到第一个之后才显示
          const nb = ch.levels.filter((k) => (s.levels[k] || {}).bolt).length;
          return nb ? h('span', { class: 'chapter-bolt', title: '本章闪电通关（全部达成奖励 3 银）' }, `⚡${nb}/${ch.levels.length}`) : null;
        })()),
        h('div', { class: 'power' }, '战力 ', h('b', null, P.power(s))),
        currencyBar(),
        P.isCleared(s, 5) ? h('button', { class: 'btn small icon-btn', title: '王国小镇', onclick: () => (sfx('click'), UI.showTown()) }, '🏘') : null,
        h('button', { class: 'btn small icon-btn', title: '角色衣柜', onclick: () => (sfx('click'), UI.showWardrobe()) }, '👕'),
        h('button', { class: 'btn small icon-btn', title: '守城日记', onclick: () => (sfx('click'), UI.showDiary()) }, '📔'),
        h('button', { class: 'btn small icon-btn', title: '怪物图鉴', onclick: () => (sfx('click'), UI.showBestiary()) }, '📖'),
        h('button', { class: 'btn small icon-btn', title: '成就', onclick: () => (sfx('click'), UI.showAchievements()) }, '🏆'),
        h('button', { class: 'btn small primary', onclick: () => (sfx('click'), UI.showShop(null, 'loadout')) }, '商店 / 配装')
      ),
      nodes,
      (() => {
        const g = P.nextGoal(s, ch);
        if (!g) return null;
        const lead = g.kind === 'stars' ? h('span', null, `本章再拿 ${g.n} 颗星`) : g.kind === 'boss' ? h('span', null, g.n === 1 ? '再通关 1 关就是' : `再通关 ${g.n} 关就是`) : h('span', null, `再通关 ${g.n} 关`);
        return h('div', { class: 'map-goal', title: '下一个目标' }, '🎯 ', lead, h('span', { class: 'goal-sep' }, ' ▸ '), h('b', null, g.what));
      })(),
      note,
      h(
        'div',
        { class: 'mode-buttons' },
        TD.quests && TD.quests.unlocked(s) ? h('button', { class: 'btn small quest-btn', onclick: () => (sfx('click'), UI.showQuests()) }, '📋 今日任务', TD.quests.claimable(s) ? h('span', { class: 'quest-dot' }) : null) : null,
        TD.modes.dailyUnlocked(s) ? h('button', { class: 'btn small', onclick: () => (sfx('click'), UI.showDaily()) }, TD.modes.dailyInfo(s).done ? '📅 每日挑战 ✔' : '📅 每日挑战') : null,
        TD.modes.trialUnlocked && TD.modes.trialUnlocked(s) ? h('button', { class: 'btn small trial-btn', onclick: () => (sfx('click'), UI.showTrial()) }, TD.modes.trialInfo(s).done ? '🔥 契约试炼 ✔' : '🔥 契约试炼') : null,
        TD.modes.endlessUnlocked(s) ? h('button', { class: 'btn small', onclick: () => (sfx('click'), UI.showEndless()) }, `♾ 无尽模式${(s.endless || {}).best ? ' · 纪录 ' + s.endless.best : ''}`) : null,
        TD.modes.towerUnlocked(s) ? h('button', { class: 'btn small', onclick: () => (sfx('click'), UI.showTower()) }, `🏯 九层妖塔${(s.tower || {}).best ? ` · ${s.tower.best}/9` : ''}`) : null
      )
    );
    root.appendChild(screenEl);
    // 章节开场（设计书 28.3）：第一次打开、且该章第一关还没通关
    if (!P.isCleared(s, ch.levels[0])) UI.maybeStory('ch' + ch.id);
    UI.maybeRest();
  };

  // ================= 关卡预览 =================
  function levelMonsters(n) {
    const lvl = D.levels[n];
    const seen = [];
    for (const w of lvl.waves) for (const [type] of w.groups) if (!seen.includes(type)) seen.push(type);
    if (seen.includes('jellyPrince')) seen.push('minijelly');
    if (seen.includes('boarKing') && !seen.includes('gobling')) seen.push('gobling');
    return seen;
  }

  // 关卡预览里的"推荐武器"（设计书 6.4）：没解锁时给出入口
  function weaponAdvice(n) {
    const s = game.save;
    const adv = P.idealWeapon(n);
    if (!adv) return null;
    const w = D.weapons[adv.id];
    const owned = s.weapons[adv.id] && s.weapons[adv.id].owned;
    // 已拥有但等级太低：提示去升级
    let weak = false;
    if (owned) {
      let best = 0;
      for (const id of Object.keys(D.weapons)) if (s.weapons[id].owned) best = Math.max(best, P.weaponScore(s, id, n));
      weak = P.weaponScore(s, adv.id, n) < best * 0.75;
    }
    return h(
      'div',
      { class: 'advice' + (owned && !weak ? '' : ' missing') },
      TD.sprites.iconCanvas(adv.id, 28),
      h('span', null, h('b', null, `推荐武器：${w.name}`), `（${adv.reason}）`),
      owned && weak
        ? h('button', { class: 'btn small', onclick: () => (sfx('click'), UI.showShop(n, 'weapons')) }, `等级偏低，去升级`)
        : owned
        ? h('span', { class: 'equipped' }, '✔ 已拥有')
        : UI.tabUnlocked(s, 'weapons')
          ? h('button', { class: 'btn small primary', onclick: () => (sfx('click'), UI.showShop(n, 'weapons')) }, `去解锁（${P.costText(w.cost)}）`)
          : null
    );
  }

  UI.showPreview = function (n) {
    if (P.demoLevelLocked(n)) return UI.showDemoNotice();
    const s = game.save;
    const lvl = D.levels[n];
    const rec = P.levelRecord(s, n);
    const power = P.power(s);
    const rp = P.recommendedPower(n);
    const mons = levelMonsters(n).map((type) => {
      const def = D.monsters[type];
      const img = TD.sprites.portrait(type, 64);
      img.className = 'portrait';
      return h('div', { class: 'mon-card' + (def.boss ? ' boss' : ''), title: def.desc }, img, h('div', { class: 'mon-name' }, def.name), h('div', { class: 'mon-desc' }, def.desc));
    });
    const body = h(
      'div',
      { class: 'preview' },
      h(
        'div',
        { class: 'preview-head' },
        h('h2', null, `第 ${n} 关 · ${lvl.name}`),
        h('span', { class: 'tag ' + lvl.type }, D.levelTypeNames[lvl.type]),
        rec.clears ? starsEl(rec.stars) : null
      ),
      h(
        'div',
        { class: 'preview-info' },
        h('span', null, `车道 ${lvl.lanes} 条`),
        h('span', null, lvl.type === 'boss' ? `${lvl.waves.length} 波（含 Boss）` : `${lvl.waves.length} 波`),
        h('span', { class: power >= rp ? 'ok' : 'warn' }, `推荐战力 ${rp} · 你的战力 ${power}`),
        rec.bestTime ? h('span', { class: 'best-time' }, `⏱ 最快 ${TD.resultView.fmtTime(rec.bestTime)}`) : null,
        D.parTimes && D.parTimes[n] ? h('span', { class: 'par-time' + (rec.bolt ? ' ok' : '') }, rec.bolt ? `⚡ 闪电通关 ✔` : `⚡ 标准 ${TD.resultView.fmtTime(D.parTimes[n])}`) : null,
        rec.crown ? h('span', { class: 'ok' }, '👑 已在挑战难度通关') : (s.settings.difficulty || 'normal') === 'hard' ? h('span', null, '👑 挑战难度通关可得王冠') : null
      ),
      h('div', { class: 'mon-list' }, mons),
      weaponAdvice(n),
      D.missionFor(n)
        ? h('div', { class: 'advice mission' + (rec.mission ? ' done' : '') }, h('span', null, h('b', null, `🎯 关卡任务：${D.missions[D.missionFor(n)].name}`), `（${D.missions[D.missionFor(n)].desc}）`), h('span', { class: 'equipped' }, rec.mission ? '✔ 已完成' : P.givesSilver(D.levels[n]) ? `首次完成 +${D.missionReward.silver} 银` : `首次完成 +${D.missionReward.copper} 铜`))
        : null,
      P.rally(s, n) > 0 ? h('div', { class: 'advice rally' }, h('span', null, h('b', null, `🎺 援军鼓舞 +${Math.round(P.rally(s, n) * 100)}%`), `：已连续失败 ${rec.streak} 次，本次攻击和城墙血量提高，通关后清零`)) : null,
      h('div', { class: 'tip' }, '💡 ', lvl.tip),
      h(
        'div',
        { class: 'modal-buttons' },
        h('button', { class: 'btn', onclick: UI.closeModal }, '返回'),
        h('button', { class: 'btn', onclick: () => (sfx('click'), UI.showShop(n, 'loadout')) }, '商店 / 配装'),
        h('button', { class: 'btn primary big', onclick: () => (sfx('click'), UI.beginLevel(n)) }, '开始战斗')
      )
    );
    modal(body, { closeOnBack: true, cls: 'wide' });
  };

  // 章节列表：十章一目了然，未开放的显示锁
  UI.showChapterList = function (current) {
    const s = game.save;
    const CN = '一二三四五六七八九十';
    const btns = D.chapters.map((c) => {
      const open = P.isUnlocked(s, c.levels[0]);
      const demoLock = P.demoLevelLocked(c.levels[0]);
      const done = c.levels.filter((n) => P.isCleared(s, n)).length;
      return h(
        'button',
        {
          class: 'btn chapter-card' + (c.id === current ? ' primary' : '') + (demoLock ? ' demo-locked' : ''),
          disabled: open || demoLock ? null : true,
          title: open ? c.name : demoLock ? '试玩版只有前 10 章' : `通关第 ${c.levels[0] - 1} 关后开放`,
          onclick: () => (demoLock ? UI.showDemoNotice() : (sfx('click'), UI.closeModal(), UI.showMap(c.id))),
        },
        h('b', null, open || demoLock ? `第${D.chapterNo(c.id)}章` : '🔒'),
        h('span', null, c.name),
        h('span', { class: 'dim' }, `${done}/${c.levels.length}`)
      );
    });
    modal(h('div', null, h('h2', null, '选择章节'), h('div', { class: 'chapter-grid' }, btns), h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '关闭'))), { closeOnBack: true });
  };

  // ================= 商店 / 配装 =================
  const TABS = [
    ['loadout', '配装'],
    ['attrs', '属性'],
    ['skills', '技能'],
    ['equip', '装备'],
    ['wall', '城墙'],
    ['items', '道具'],
    ['barracks', '兵营'],
    ['exchange', '汇兑所'],
  ];

  // 商店页签随进度解锁（设计书 6.5）：通关第 N 关后出现
  // 左边页签的小图标（设计书 102）
  function tabIcon(id) {
    const name = { loadout: 'sliders', attrs: 'chart', skills: 'bolt', equip: 'helm', wall: 'wall', items: 'box', barracks: 'swords', exchange: 'coin' }[id];
    return (TD.icons && TD.icons.svg(name || 'dot')) || h('span', null);
  }
  const TAB_UNLOCK = { loadout: 0, attrs: 0, wall: 1, items: 2, skills: 2, equip: 0, weapons: 0, barracks: 5, exchange: 5 };
  UI.tabUnlocked = (save, id) => (id === 'barracks' && !TD.config.merc.enabled ? false : UI._tabUnlocked(save, id));
  UI._tabUnlocked = (save, id) => P.highestCleared(save) >= (TAB_UNLOCK[id] || 0);

  UI.showShop = function (levelNo, tab) {
    clear();
    if (tab && !UI.tabUnlocked(game.save, tab)) tab = 'attrs';
    // 武器放进了"装备"页的第一个分类（v0.68）
    const state = { levelNo, tab: tab === 'weapons' ? 'equip' : tab || 'loadout', equipCat: tab === 'weapons' ? 'weapon' : 'weapon', equipTier: 0 };
    UI.shopState = state;
    screenEl = h('div', { class: 'screen shop-screen' });
    root.appendChild(screenEl);
    renderShop();
  };

  function renderShop() {
    const st = UI.shopState;
    const s = game.save;
    // 同一个页签里买东西 / 升级后重画：保持滚动位置；换页签才回到顶部
    const prevContent = screenEl.querySelector('.shop-content');
    const keepScroll = prevContent && st.drawnTab === st.tab ? prevContent.scrollTop : 0;
    st.drawnTab = st.tab;
    screenEl.innerHTML = '';
    s.seenTabs = s.seenTabs || {};
    s.seenTabs[st.tab] = true;
    const tabs = TABS.filter(([id]) => UI.tabUnlocked(s, id)).map(([id, name]) =>
      h(
        'button',
        {
          class: 'tab' + (st.tab === id ? ' on' : ''),
          onclick: () => {
            sfx('click');
            st.tab = id;
            renderShop();
          },
        },
        h('span', { class: 'tab-ico' }, tabIcon(id)),
        h('span', { class: 'tab-name' }, name),
        s.seenTabs[id] ? null : h('span', { class: 'new-badge' }, '新')
      )
    );
    const content = h('div', { class: 'shop-content' });
    ({
      loadout: shopLoadout,
      attrs: shopAttrs,
      skills: shopSkills,
      equip: shopEquip,
      wall: shopWall,
      items: shopItems,
      barracks: shopBarracks,
      exchange: shopExchange,
    })[st.tab](content);

    const stats = P.heroStats(s);
    screenEl.append(
      h(
        'div',
        { class: 'topbar' },
        h('button', { class: 'btn small', onclick: () => (sfx('click'), UI.showMap(st.levelNo ? D.chapterOf(st.levelNo).id : UI.mapChapter), st.levelNo && UI.showPreview(st.levelNo)) }, '‹ 返回'),
        h('div', { class: 'chapter-title' }, st.levelNo ? `战前准备 · 第 ${st.levelNo} 关` : '商店'),
        h('div', { class: 'power' }, '战力 ', h('b', null, P.power(s))),
        currencyBar(),
        st.levelNo ? h('button', { class: 'btn small primary', onclick: () => (sfx('click'), game.startBattle(st.levelNo)) }, '开始战斗 ›') : null
      ),
      h('div', { class: 'shop-body' }, h('div', { class: 'tabs' }, tabs), content, statPanel(stats))
    );
    if (keepScroll) content.scrollTop = keepScroll;
  }
  UI.refreshShop = () => UI.shopState && screenEl && screenEl.classList.contains('shop-screen') && renderShop();

  function statPanel(st) {
    const S = TD.sprites;
    const hid = P.heroId(game.save);
    const ico = (id) => h('span', { class: 'sr-ico' }, S.iconCanvas(id, 20));
    const groups = [
      [
        null,
        [
          ['attr_atk', '攻击力', st.atk.toFixed(1)],
          ['bow', '武器伤害', Math.round(st.weaponMult * 100) + '%'],
          ['attr_aspd', '攻击速度', st.aspd.toFixed(2) + '/秒'],
          ['attr_crit', '暴击率', Math.round(st.crit * 100) + '%'],
          ['attr_critDmg', '暴击伤害', Math.round(st.critDmg * 100) + '%'],
          ['attr_range', '射程', Math.round((st.range / C.fieldWidth) * 100) + '%'],
          ['attr_luck', '幸运', '+' + Math.round(st.luck * 100) + '%'],
        ],
      ],
      [
        null,
        [
          ['wall_level', '城墙血量', st.wallMax],
          ['wall_fortify', '城墙减伤', Math.round(st.wallDr * 100) + '%'],
        ],
      ],
    ];
    return h(
      'div',
      { class: 'stat-panel' },
      h('div', { class: 'sp-head' }, h('div', { class: 'sp-face' }, S.heroPortrait(54, 'idle', undefined, hid)), h('h3', null, `${C.heroes[hid].name}的属性`)),
      groups.map(([, rows]) => h('div', { class: 'sp-group' }, rows.map(([icon, k, v]) => h('div', { class: 'stat-row' }, ico(icon), h('span', { class: 'sr-k' }, k), h('b', null, v))))),
      h('div', { class: 'sp-dps' }, h('span', null, '单体 DPS'), h('b', null, P.estimateDps(st).toFixed(1)))
    );
  }

  // ---- 商店页统一页头 / 折叠提示 / 锁定提示（css/shopui.css；纯函数在 src/ui/shopui-core.js） ----
  // 返回要依次 append 的节点：[粘性页头, （有 tip 时）折叠的说明正文]
  //   action = 右侧主操作（可选）；tip = { id, lines: [文字…] }，默认折叠成一行「怎么用？」
  UI.shopTips = UI.shopTips || {};
  function pageHead(title, sub, action, tip) {
    const SU = TD.shopui;
    const body = tip
      ? h(
          'div',
          { class: 'pg-tip-body', id: 'tip-' + tip.id, hidden: SU.tipOpen(UI.shopTips, tip.id) ? null : true },
          tip.lines.map((t) => h('p', null, t))
        )
      : null;
    const toggle = tip
      ? h(
          'button',
          {
            class: 'pg-tip-btn',
            'aria-expanded': SU.tipOpen(UI.shopTips, tip.id) ? 'true' : 'false',
            'aria-controls': 'tip-' + tip.id,
            onclick: (e) => {
              sfx('click');
              const open = SU.tipToggle(UI.shopTips, tip.id);
              e.currentTarget.setAttribute('aria-expanded', open ? 'true' : 'false');
              body.hidden = !open;
            },
          },
          TD.icons.svg('bulb'),
          h('span', null, '怎么用？'),
          h('i', { class: 'pg-chev' }, '›')
        )
      : null;
    const head = h(
      'div',
      { class: 'pg-head' },
      h('div', { class: 'pg-row' }, h('div', { class: 'pg-titles' }, h('h2', { class: 'pg-title' }, title), sub ? h('div', { class: 'pg-sub' }, sub) : null), action ? h('div', { class: 'pg-action' }, action) : null),
      toggle
    );
    return body ? [head, body] : [head];
  }
  // 锁定状态：锁图标 + 一行解锁条件
  function lockNote(text) {
    return h('span', { class: 'lock-note' }, TD.icons.svg('lock'), h('span', null, text));
  }

  function buyBtn(cost, onBuy, label, demoLocked) {
    const s = game.save;
    if (!cost) return h('button', { class: 'btn small', disabled: true }, label || '已满级');
    // 试玩版里锁住的东西：按钮灰着但能点，点了提示下载正式版（设计书 127）
    if (demoLocked) return h('button', { class: 'btn small buy demo-lock', onclick: () => UI.showDemoNotice() }, label || '购买', ' ', costEl(cost));
    const can = P.canAfford(s, cost);
    // 钱不够：按钮灰着，下面一行写还差多少
    const gap = can ? null : TD.shopui.shortage(cost, s);
    const btn = h(
      'button',
      {
        class: 'btn small buy' + (can ? ' primary' : ''),
        disabled: can ? null : true,
        onclick: () => {
          if (onBuy()) {
            sfx('buy');
            UI.announce(P.checkAchievements(s));
            game.persist();
            renderShop();
          } else sfx('error');
        },
      },
      label || '购买',
      ' ',
      costEl(cost)
    );
    return gap ? h('span', { class: 'buy-wrap' }, btn, h('span', { class: 'need' }, '还差 ', costEl(gap))) : btn;
  }

  // 通用卡片（设计书 102）：左边图标徽章（extra.icon，颜色 extra.color），中间标题 / 说明 / 进度条 / 小标签，右边按钮
  //   extra.bar = 0~1 的进度；extra.barText = 进度条上的字；extra.over = 超过基础上限（进度条变金色）；extra.foot = 说明下面的一行小节点
  function pbar(frac, text, over) {
    return h('div', { class: 'pbar' + (over ? ' over' : '') }, h('i', { style: { width: Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%' } }), text ? h('span', null, text) : null);
  }
  function pips(n, max) {
    return h('span', { class: 'pips' }, Array.from({ length: max }, (_, i) => h('i', { class: i < n ? 'on' : '' })));
  }
  function card(title, sub, desc, right, extra) {
    const x = extra || {};
    return h(
      'div',
      { class: 'card ' + (x.cls || ''), style: x.color ? { '--acc': x.color } : null },
      h(
        'div',
        { class: 'card-top' },
        x.icon ? h('div', { class: 'card-ico' }, x.icon) : null,
        h('div', { class: 'card-main' }, h('div', { class: 'card-title' }, title, sub ? h('span', { class: 'card-sub' }, sub) : null), h('div', { class: 'card-desc' }, desc), x.bar != null ? pbar(x.bar, x.barText, x.over) : null, x.foot || null)
      ),
      right ? h('div', { class: 'card-right' }, right) : null
    );
  }

  // 批量升级按钮（设计书 76.2）：+10 / +100 / 最大；等级可以到 999999，一级一级点不现实
  function bulkRow(kind, key) {
    const s = game.save;
    const row = h('div', { class: 'bulk-row' });
    for (const n of [10, 100, Infinity]) {
      const r = P.bulkUpgrade(s, kind, key, n, { dry: true });
      const ok = n === Infinity ? r.count >= 2 : r.count === n;
      row.append(
        h(
          'button',
          {
            class: 'btn small bulk' + (ok ? ' primary' : ''),
            disabled: ok ? null : true,
            title: ok ? `升 ${r.count} 级，一共 ${P.costText(r.cost)}` : n === Infinity ? '钱不够连升 2 级' : `钱不够连升 ${n} 级`,
            onclick: () => {
              const got = P.bulkUpgrade(s, kind, key, n);
              if (got.count) {
                sfx('buy');
                UI.announce(P.checkAchievements(s));
                game.persist();
                renderShop();
              } else sfx('error');
            },
          },
          n === Infinity ? '最大' : `+${n}`
        )
      );
    }
    return row;
  }
  const lvText = (lv) => `Lv.${lv}`;

  function shopAttrs(el) {
    const s = game.save;
    const st = P.heroStats(s);
    const firstVisit = !s.stats.shopGuided;
    el.append(...pageHead('属性', '永久提升，用铜币升级'));
    if (firstVisit) el.append(h('div', { class: 'guide' }, '👉 升级「攻击力」，Kael就能更快消灭怪物！'));
    const grid = h('div', { class: 'card-grid' });
    el.append(grid);
    for (const key of Object.keys(D.attributes)) {
      const a = D.attributes[key];
      const lv = s.attrs[key];
      const cur = { atk: st.atk, aspd: st.aspdBase, crit: st.crit, critDmg: st.critDmg, luck: st.luck }[key];
      const step = lv < a.soft ? a.per : a.beyond;
      const next = cur + step * (key === 'atk' ? 1 + P.equipStats(s).atkPct : 1);
      const capped = (key === 'aspd' && st.aspdBase >= 20) || (key === 'crit' && st.crit >= 1) || (key === 'luck' && st.luck >= 10);
      grid.append(
        card(
          a.name,
          lvText(lv),
          lv < D.levelCap && !capped ? h('span', { class: 'delta' }, h('b', { class: 'cur' }, a.fmt(cur)), ' → ', h('b', { class: 'up' }, a.fmt(next))) : h('span', { class: 'delta' }, h('b', { class: 'cur' }, a.fmt(cur)), capped ? '（已到上限）' : ''),
          h(
            'div',
            { class: 'btn-col' },
            buyBtn(capped ? null : P.attrCost(s, key), () => {
              const ok = P.buyAttr(s, key);
              if (ok) s.stats.shopGuided = true;
              return ok;
            }, '升级'),
            capped ? null : bulkRow('attr', key)
          ),
          { cls: 'v' + (key === 'atk' ? ' wide' : '') + (firstVisit && key === 'atk' ? ' glow' : ''), icon: TD.sprites.iconCanvas('attr_' + key, 56), bar: lv / a.max, barText: `${lv} / ${a.max}`, over: lv >= a.max }
        )
      );
    }
  }

  function shopWeapons(el) {
    const s = game.save;
    // 按品质分组：绿 → 蓝 → 紫 → 红 → 金（设计书 63.4）
    const order = Object.keys(D.weapons).sort((a, b) => (D.weapons[a].rarity || 1) - (D.weapons[b].rarity || 1));
    let lastR = 0;
    for (const id of order) {
      const w = D.weapons[id];
      const ws = s.weapons[id];
      const R = D.weaponRarity[w.rarity || 1];
      if ((w.rarity || 1) !== lastR) {
        lastR = w.rarity || 1;
        el.append(h('div', { class: 'section-title rar-title', style: { color: R.color } }, `${R.name}色品质`));
      }
      let right;
      if (!ws.owned) {
        right = buyBtn(w.cost, () => P.buyWeapon(s, id), '购买', P.demoItemLocked(w.rarity));
      } else
        right = h(
          'div',
          { class: 'btn-col' },
          buyBtn(P.weaponUpgradeCost(s, id), () => P.upgradeWeapon(s, id), P.weaponUpgradeCost(s, id) ? '升级' : '已满级'),
          P.weaponUpgradeCost(s, id) ? bulkRow('weapon', id) : null,
          w.ascend && !ws.asc
            ? P.canAscend(s, id)
              ? buyBtn(D.weaponAscend.cost, () => P.ascendWeapon(s, id), '进阶')
              : h('span', { class: 'hint' }, `Lv${D.weaponAscend.minLv} 可进阶`)
            : null,
          s.loadout.weapon === id
            ? h('span', { class: 'equipped' }, '使用中')
            : h(
                'button',
                {
                  class: 'btn small',
                  onclick: () => {
                    P.setWeapon(s, id);
                    sfx('click');
                    game.persist();
                    renderShop();
                  },
                },
                '装备'
              )
        );
      const ascLine = w.ascend ? h('div', { class: ws.asc ? 'asc on' : 'asc' }, `${ws.asc ? '✦ 已进阶' : '进阶后'}「${w.ascend.name}」：${w.ascend.desc}`) : null;
      // 满级专精（设计书 53）
      const mastered = P.hasMastery(s, id);
      const masteryLine = w.mastery ? h('div', { class: 'asc mastery' + (mastered ? ' on' : '') }, `${mastered ? '★ 专精' : `Lv${D.weaponUpgrade.max} 解锁专精`}「${w.mastery.name}」：${w.mastery.desc}`) : null;
      const recTip = !ws.owned && P.recommended(s, w) ? h('div', { class: 'rec-tip' }, `推荐通关第 ${w.minLevel} 关后购买`) : null;
      el.append(
        card(
          h('span', { class: 'rar-name', style: { color: R.color } }, ws.asc ? w.ascend.name : w.name, h('span', { class: 'rar-tag', style: { background: R.color } }, R.name)),
          ws.owned ? lvText(ws.lv) : '可购买',
          h('span', null, w.desc, h('span', { class: 'good' }, ' 擅长：' + w.good)),
          right,
          { cls: 'wr-' + (w.rarity || 1) + (ws.owned ? '' : ' unowned') + (!ws.owned && P.demoItemLocked(w.rarity) ? ' demo-locked' : ''), color: R.color, icon: TD.sprites.iconCanvas(id, 56), foot: h('div', { class: 'card-notes' }, ascLine, masteryLine, recTip), bar: ws.owned ? Math.min(1, ws.lv / P.weaponMaxLv(id)) : null, barText: ws.owned ? `${ws.lv} / ${P.weaponMaxLv(id)}` : null, over: ws.owned && ws.lv >= P.weaponMaxLv(id) }
        )
      );
    }
  }

  function shopSkills(el) {
    const s = game.save;
    el.append(...pageHead('技能', '主动技能点击释放，被动技能自动生效', null, { id: 'skills', lines: ['技能 Lv2 用银币升阶，Lv3 用金币升阶并带来质变效果。', '被动技能买下来是 1 级，效果很弱，升级以后才会变强；10 级以后每级的提升变小、费用涨得更快。', '买到的技能要在「配装」页放进技能槽才会带进战斗。'] }));
    // 终极技能（设计书 133）：通关第 100 关开放，钻石买断，每场战斗一次；试玩版里是灰的
    {
      const U = D.ultimate;
      const owned = P.ultimateOwned(s);
      const open = P.ultimateUnlocked(s);
      let right;
      if (C.demo) right = buyBtn(U.cost, null, '购买', true);
      else if (owned) right = h('button', { class: 'btn small', disabled: true }, '已拥有');
      else if (!open) right = lockNote(`通关第 ${U.unlock} 关解锁`);
      else right = buyBtn(U.cost, () => P.buyUltimate(s), '购买');
      el.append(h('div', { class: 'section-title' }, '终极技能（每场战斗一次）'));
      el.append(
        h(
          'div',
          { class: 'card-grid' },
          card(U.name, owned ? '已拥有 · 战斗里按 V 键或点按钮' : `通关第 ${U.unlock} 关解锁`, h('span', null, U.desc, h('br'), h('span', { class: 'hint' }, U.link)), right, { cls: 'v' + (owned ? '' : ' unowned') + (C.demo ? ' demo-locked' : ''), color: '#7fd0ff', icon: TD.sprites.iconCanvas('skyfall', 56) })
        )
      );
    }
    el.append(h('div', { class: 'section-title' }, '主动技能（战斗中点击释放）'));
    const skillGrid = h('div', { class: 'card-grid' });
    el.append(skillGrid);
    for (const id of Object.keys(D.activeSkills)) {
      const k = D.activeSkills[id];
      const lv = P.skillLevel(s, id);
      let desc = k.desc;
      let right;
      if (!lv) right = buyBtn(k.cost, () => P.buyActive(s, id), '解锁');
      else if (lv < D.skillMaxLv) {
        desc = h('span', null, `当前：${k.tierDesc[lv - 1]} → `, h('b', { class: 'up' }, `Lv${lv + 1}：${k.tierDesc[lv]}`));
        right = buyBtn(P.skillUpgradeCost(s, id), () => P.upgradeSkill(s, id), '升阶');
      } else {
        desc = h('span', null, k.beyondDesc ? `${k.tierDesc[D.skillMaxLv - 1]}；${k.beyondDesc}` : `${k.tierDesc[D.skillMaxLv - 1]}；Lv3 以后每升一级，伤害 / 箭数 / 回复 / 持续时间再强一点，冷却再短一点`);
        right = h('div', { class: 'btn-col' }, buyBtn(P.skillUpgradeCost(s, id), () => P.upgradeSkill(s, id), '升级'), bulkRow('skill', id));
      }
      if (k.link) desc = h('span', null, desc, h('br'), h('span', { class: 'hint' }, k.link));
      skillGrid.append(card(k.name, lv ? `Lv${lv} · 冷却 ${Math.round(P.skillDef(id, lv).cd * 10) / 10} 秒` : `冷却 ${k.cd} 秒`, desc, right, { cls: 'v' + (lv ? '' : ' unowned'), icon: TD.sprites.iconCanvas(id, 56), foot: pips(Math.min(lv, D.skillMaxLv), D.skillMaxLv) }));
    }
    el.append(h('div', { class: 'section-title' }, '被动技能（自动生效）'));
    const passiveGrid = h('div', { class: 'card-grid' });
    el.append(passiveGrid);
    // 被动技能（设计书 90）：买下来是 1 级，效果很弱；升级才会变强
    const pct = (v) => Math.round(v * 1000) / 10;
    const passiveText = (id, lv) => {
      const v = P.passiveValue(id, lv);
      if (id === 'precision') return `暴击率 +${pct(v)}%`;
      if (id === 'combo') return `每攻击 ${Math.round((1 / v) * 10) / 10} 次追加 1 次攻击`;
      if (id === 'burn') return `命中后点燃目标，${D.passiveSkills.burn.duration} 秒内共造成攻击力 ×${Math.round(v * 100)}% 的魔法伤害`;
      if (id === 'pierceArmor') return `无视目标 ${pct(v)}% 护甲（含盾牌）`;
      // 外放型：按几率触发的额外效果（设计书 103）
      const k = D.passiveSkills[id];
      const m = Math.round(P.passiveMult(id, lv) * 100) / 100;
      if (id === 'lightning') return `攻击时有 ${pct(v)}% 的几率召下一道闪电，劈中目标并连锁 ${k.chain} 只怪，造成攻击力 ×${m} 的魔法伤害（连锁 60%）`;
      if (id === 'frostNova') return `攻击时有 ${pct(v)}% 的几率在目标处炸开一团寒霜，范围内的怪受到攻击力 ×${m} 的魔法伤害，并减速 ${Math.round(k.slow * 100)}% ${k.slowTime} 秒`;
      if (id === 'fireball') return `攻击时有 ${pct(v)}% 的几率掷出一颗火球，爆炸范围内的怪受到攻击力 ×${m} 的魔法伤害并被点燃`;
      if (id === 'spiritArrows') return `攻击时有 ${pct(v)}% 的几率放出 ${k.count} 支灵箭，各自追向一只怪，每支造成攻击力 ×${m} 的魔法伤害`;
      if (id === 'bladeWave') return `攻击时有 ${pct(v)}% 的几率挥出一道剑气，扫过目标所在的整条车道，每只怪受到攻击力 ×${m} 的伤害`;
      return `攻击时有 ${pct(v)}% 的几率为城墙回复 ${Math.round(m * 1000) / 10}% 的最大血量`;
    };
    for (const id of Object.keys(D.passiveSkills)) {
      const k = D.passiveSkills[id];
      const lv = P.passiveLevel(s, id);
      if (!lv) {
        passiveGrid.append(card(k.name, null, passiveText(id, 1), buyBtn(k.cost, () => P.buyPassive(s, id), '解锁'), { cls: 'v unowned', icon: TD.sprites.iconCanvas(id, 56) }));
        continue;
      }
      // 外放型被动的描述很长，升级预览只写变化的两个数：几率 和 倍数（回春是回血比例）
      const nxt = (l) => `${pct(P.passiveValue(id, l))}% · ${k.heal ? Math.round(P.passiveMult(id, l) * 1000) / 10 + '%' : '×' + Math.round(P.passiveMult(id, l) * 100) / 100}`;
      const desc = k.proc ? h('span', null, passiveText(id, lv), h('b', { class: 'up delta-line' }, `Lv${lv} ${nxt(lv)} → Lv${lv + 1} ${nxt(lv + 1)}`)) : h('span', null, `当前：${passiveText(id, lv)} → `, h('b', { class: 'up' }, `Lv${lv + 1}：${passiveText(id, lv + 1)}`));
      passiveGrid.append(card(k.name, lvText(lv), desc, h('div', { class: 'btn-col' }, buyBtn(P.passiveCost(s, id), () => P.upgradePassive(s, id), '升级'), bulkRow('passive', id)), { cls: 'v', icon: TD.sprites.iconCanvas(id, 56), bar: lv / 10, barText: `${lv} / 10`, over: lv >= 10 }));
    }
  }

  // 套装说明（设计书 58.6）
  function setLine(s, setId) {
    const st = D.gearSets[setId];
    const on = P.activeSets(s).includes(setId);
    return h('div', { class: 'set-line' + (on ? ' on' : '') }, `${on ? '✨' : '◇'} 套装「${st.name}」：${st.parts.map((k) => D.equipment[k].name).join(' + ')} → ${st.desc}${on ? '（已凑齐）' : ''}`);
  }

  // 装备页（v0.68）：先选分类（武器 / 头盔 / 披风 / 盔甲 / 箭袋 / 饰品 / 鞋子），再按品质筛选；每类 30 件，不用一直往下拉
  function shopEquip(el) {
    const s = game.save;
    const st = UI.shopState;
    const worn = P.wornEquip(s);
    const countOf = (slot) => {
      const ids = Object.keys(D.equipment).filter((id) => D.equipment[id].slot === slot);
      return [ids.filter((id) => s.equipOwned[id]).length, ids.length];
    };
    el.append(
      ...pageHead('装备', '先选分类，再按品质挑选', null, {
        id: 'equip',
        lines: st.equipCat === 'weapon' ? ['武器（永久解锁，每级伤害 +8%，10 级以后每级 +4%；品质越高越强、越贵，升级也越贵）'] : ['装备买下来永久拥有，穿上才生效；卖出价是买入价的一半。'].concat(st.equipCat === 'trinket' ? ['饰品可以同时戴 3 件'] : []),
      })
    );
    el.append(
      h(
        'div',
        { class: 'equip-cats seg', role: 'tablist' },
        D.equipCats.map((c) => {
          const [have, total] = c.id === 'weapon' ? [Object.keys(D.weapons).filter((id) => s.weapons[id].owned).length, Object.keys(D.weapons).length] : countOf(c.id);
          return h(
            'button',
            {
              class: 'btn cat' + (st.equipCat === c.id ? ' primary' : ''),
              onclick: () => {
                sfx('click');
                st.equipCat = c.id;
                st.equipTier = 0;
                renderShop();
              },
            },
            h('span', { class: 'cat-icon' }, c.id === 'weapon' ? TD.sprites.iconCanvas(s.loadout.weapon || 'bow', 26) : TD.sprites.gearIconCanvas(c.id, '#c9d4ea', 26)),
            h('span', null, c.name),
            h('span', { class: 'cat-count' }, `${have}/${total}`)
          );
        })
      )
    );
    if (st.equipCat === 'weapon') return shopWeapons(el);

    const slot = st.equipCat;
    // 品质筛选
    el.append(
      h(
        'div',
        { class: 'tier-filter seg' },
        [0, 1, 2, 3, 4, 5].map((t) => {
          const R = t ? D.weaponRarity[t] : null;
          const n = Object.keys(D.equipment).filter((id) => D.equipment[id].slot === slot && (!t || D.equipment[id].rarity === t)).length;
          return h(
            'button',
            {
              class: 'btn small tier' + (st.equipTier === t ? ' on' : ''),
              style: R ? { borderColor: R.color, color: st.equipTier === t ? '#fff' : R.color, background: st.equipTier === t ? R.color : null } : null,
              onclick: () => {
                sfx('click');
                st.equipTier = t;
                renderShop();
              },
            },
            R ? `${R.name} ${n}` : `全部 ${n}`
          );
        })
      )
    );
    // 按品质、再按价格从低到高排（买得起就能买）
    const ids = Object.keys(D.equipment)
      .filter((id) => D.equipment[id].slot === slot && (!st.equipTier || D.equipment[id].rarity === st.equipTier))
      .sort((a, b) => D.equipment[a].rarity - D.equipment[b].rarity || P.costValue(D.equipment[a].cost) - P.costValue(D.equipment[b].cost));
    const gearGrid = h('div', { class: 'card-grid' });
    el.append(gearGrid);
    for (const id of ids) {
      const e = D.equipment[id];
      const R = D.weaponRarity[e.rarity];
      const isWorn = worn.includes(id);
      const sellBtn = () =>
        h(
          'button',
          {
            class: 'btn small sell',
            title: '卖出价是买入价的一半',
            onclick: () =>
              UI.confirm(`把「${e.name}」卖掉吗？卖出价 ${P.costText(P.sellPrice(id))}（买入价的一半）。以后想要可以按原价买回。`, () => {
                P.sellEquip(s, id);
                sfx('coin');
                game.persist();
                renderShop();
              }),
          },
          '出售 ',
          costEl(P.sellPrice(id))
        );
      const wearBtn = () =>
        h(
          'button',
          {
            class: 'btn small' + (isWorn ? '' : ' primary'),
            onclick: () => {
              if (isWorn) P.unwearEquip(s, id);
              else if (!P.wearEquip(s, id)) return sfx('error');
              sfx('click');
              game.persist();
              renderShop();
            },
          },
          isWorn ? '卸下' : '穿戴'
        );
      const right = s.equipOwned[id]
        ? h('div', { class: 'btn-col' }, isWorn ? h('span', { class: 'equipped' }, '穿戴中') : null, wearBtn(), sellBtn())
        : buyBtn(e.cost, () => P.buyEquip(s, id), null, P.demoItemLocked(e.rarity));
      const recTip = !s.equipOwned[id] && P.recommended(s, e) ? h('div', { class: 'rec-tip' }, `推荐通关第 ${e.minLevel} 关后购买`) : null;
      const name = h('span', { class: 'rar-name', style: { color: R.color } }, e.name, h('span', { class: 'rar-tag', style: { background: R.color } }, R.name));
      gearGrid.append(card(name, null, h('span', null, e.desc, e.set ? setLine(s, e.set) : null, recTip), right, { cls: 'wr-' + e.rarity + (s.equipOwned[id] ? '' : ' unowned') + (!s.equipOwned[id] && P.demoItemLocked(e.rarity) ? ' demo-locked' : '') + (isWorn ? ' worn' : ''), color: R.color, icon: TD.sprites.gearIconCanvas(e.slot, R.color, 56) }));
    }
  }

  function shopWall(el) {
    const s = game.save;
    const st = P.heroStats(s);
    el.append(...pageHead('城墙', '血量、减伤、修缮与荆棘'));
    // 顶部横幅：城墙现在的样子（大图标 + 血量 + 减伤 / 修缮 / 荆棘）
    const chip = (name, val) => h('span', { class: 'wall-chip' }, name, h('b', null, val));
    el.append(
      h(
        'div',
        { class: 'wall-banner' },
        h('div', { class: 'wall-art' }, TD.sprites.iconCanvas('wall_level', 84)),
        h('div', { class: 'wall-info' }, h('div', { class: 'wall-hp-label' }, '城墙血量'), h('div', { class: 'wall-hp' }, st.wallMax), h('div', { class: 'wall-chips' }, chip(D.wallUpgrades.fortify.name, Math.round(st.wallDr * 100) + '%'), chip(D.wallUpgrades.mend.name, Math.round(st.mend * 1000) / 10 + '%'), chip(D.wallUpgrades.thorns.name, Math.round(st.thorns * 100) + '%')))
      )
    );
    const wallGrid = h('div', { class: 'card-grid' });
    el.append(wallGrid);
    for (const key of Object.keys(D.wallUpgrades)) {
      const u = D.wallUpgrades[key];
      const lv = s.wall[key];
      let detail = u.desc;
      if (key === 'level') detail = h('span', null, `${u.desc} 血量 ${st.wallMax} → `, h('b', { class: 'up' }, Math.round(P.wallHpAt(lv + 1) * (1 + P.equipStats(s).wallHpPct))), lv >= u.soft ? h('span', { class: 'hint' }, ` （30 级以后每级 +${Math.round(u.beyond * 100)}% 的 30 级血量）`) : null);
      const capped = (key === 'fortify' && st.wallDr >= 0.75) || (key === 'mend' && st.mend >= 0.5);
      wallGrid.append(card(u.name, lvText(lv), capped ? h('span', null, detail, '（已到上限）') : detail, capped ? h('span', { class: 'pill-done' }, '已到上限') : h('div', { class: 'btn-col' }, buyBtn(P.wallCost(s, key), () => P.buyWall(s, key), '升级'), bulkRow('wall', key)), { cls: 'v', icon: TD.sprites.iconCanvas('wall_' + key, 56), bar: lv / u.max, barText: `${lv} / ${u.max}`, over: lv >= u.max }));
    }
  }

  // 兵种天赋区：3 / 6 / 9 级各一档二选一；选中态用强调色淡底；改选要花铜币
  function mercTalentBlock(id) {
    if (!D.mercTalents || !D.mercTalents[id]) return null; // 没有天赋数据的兵种（如工程兵）不显示天赋区
    const s = game.save;
    const MC = TD.config.merc;
    const picks = P.mercTalentPicks(s, id);
    const open = P.mercTalentTiers(s, id);
    const box = h('div', { class: 'tal-box' }, h('div', { class: 'tal-title' }, '天赋'));
    D.mercTalents[id].forEach((opts, tier) => {
      const row = h('div', { class: 'tal-row' });
      const locked = tier >= open;
      opts.forEach((t, c) => {
        const sel = picks[tier] === c;
        const cost = !locked && picks[tier] !== null && !sel ? P.mercTalentRespecCost(s, id, tier) : 0;
        row.append(
          h(
            'button',
            {
              class: 'tal-opt' + (sel ? ' sel' : '') + (locked ? ' locked' : ''),
              disabled: locked ? true : null,
              title: locked ? `${MC.talentLevels[tier]} 级解锁` : t.desc,
              onclick: () => {
                const r = P.mercTalentChoose(s, id, tier, c);
                if (r.ok) {
                  sfx('buy');
                  game.persist();
                  renderShop();
                } else {
                  sfx('error');
                  if (r.cost) UI.toast(`铜币不够，改选天赋需要 ${r.cost} 铜币`);
                }
              },
            },
            h('span', { class: 'tal-ico' }, TD.icons.svg(locked ? 'lock' : t.icon)),
            h('span', { class: 'tal-txt' }, h('b', null, t.name), h('span', null, locked ? `${MC.talentLevels[tier]} 级解锁` : t.desc), cost ? h('em', null, `改选 ${cost} 铜币`) : null)
          )
        );
      });
      box.append(row);
    });
    if (open > 0 && picks.slice(0, open).includes(null)) box.append(h('div', { class: 'hint' }, '选一条天赋，战斗里才会生效。'));
    return box;
  }

  // 兵营（设计书 184）：选带上战场的兵种（最多 3 个）、升级兵种
  function shopBarracks(el) {
    const s = game.save;
    const MC = TD.config.merc;
    const carry = P.mercLoadoutIds(s);
    el.append(
      ...pageHead('兵营', '选好带上战场的兵种，战斗里用军饷雇', null, {
        id: 'barracks',
        lines: [
          `雇佣兵（战斗里用军饷雇；最多带 3 个兵种，场上最多 ${MC.cap} 个兵）`,
          `军饷：开场有 ${MC.startFunds}，击败怪物会增加。雇来的兵会主动冲上去和怪物打；怪物也会变得更多更硬。快捷键 4 / 5 / 6。`,
          '兵团羁绊：场上每有 1 个活着的兵，英雄攻速 +3%，最多 +15%；战鼓、城墙修复、箭雨和万箭天降也会照顾到兵。',
          `每个兵种每升一级，血量和伤害 +${Math.round(MC.perLevel * 100)}%，最高 ${MC.maxLevel} 级。`,
        ],
      })
    );
    const grid = h('div', { class: 'card-grid' });
    el.append(grid);
    for (const id of D.mercOrderExt || D.mercOrder) {
      const def = D.mercs[id];
      const unlocked = P.mercUnlocked(s, id);
      const lv = P.mercLevel(s, id);
      const on = carry.includes(id);
      let right;
      if (!unlocked) right = lockNote(`通关第 ${def.unlock - 1} 关解锁`);
      else {
        const cost = P.mercUpgradeCost(s, id);
        right = h(
          'div',
          { class: 'btn-col' },
          h(
            'button',
            {
              class: 'btn small' + (on ? ' primary' : ''),
              onclick: () => {
                sfx('click');
                const next = on ? carry.filter((x) => x !== id) : carry.concat(id);
                if (!on && carry.length >= 3) {
                  UI.toast('最多带 3 个兵种，先下场一个');
                  return;
                }
                P.setMercLoadout(s, next);
                game.persist();
                renderShop();
              },
            },
            on ? '携带中' : '携带'
          ),
          cost === null ? h('span', { class: 'equipped' }, '已满级') : buyBtn({ copper: cost }, () => P.mercUpgrade(s, id), '升级')
        );
      }
      const mc = card(def.name, unlocked ? lvText(lv) : null, def.desc, right, {
        icon: mercIcon(id, 52, def),
        color: def.color,
        cls: (unlocked ? '' : 'locked') + ' merc-card',
        foot: unlocked ? h('div', null, h('span', { class: 'hint' }, `费用 ${def.cost} 军饷 · 冷却 ${def.cd} 秒`), mercLore(id)) : null,
      });
      const tb = unlocked ? mercTalentBlock(id) : null;
      if (tb) mc.append(tb);
      grid.append(mc);
    }
  }

  // 兵种背景（设计书 195）：卡片上的折叠区，展开状态在重绘商店后保留
  const loreOpen = {};
  function mercLore(id) {
    const lore = D.mercLore && D.mercLore[id];
    if (!lore) return null;
    return h('details', { class: 'merc-lore', open: loreOpen[id] ? true : null, ontoggle: (e) => (loreOpen[id] = e.target.open) }, h('summary', null, '背景'), h('p', null, lore.bio));
  }

  // 道具商店（设计书 82）：买下来先进背包；要带进战斗得"装备"：最多 7 种，每种最多 3 个
  function shopItems(el) {
    const s = game.save;
    const nI = P.slotCount(s, 'item');
    const R = D.itemRules;
    const used = s.loadout.items.slice(0, nI).filter(Boolean).length;
    el.append(
      ...pageHead('道具', '买下来放进背包，装备后带进战斗', h('span', { class: 'pill' }, '栏位 ', h('b', null, `${used} / ${nI}`)), {
        id: 'items',
        lines: [`消耗品（战斗中使用，用一个少一个；最多带 ${R.kinds} 种，每种最多 ${R.perKind} 个，每种用完要等冷却）`, `流程：买下来 → 放进背包 → 点「装备 +1」装备到战斗里（也可以在「配装」页选）。现在栏位 ${used} / ${nI}${nI < R.kinds ? `（通关第 ${D.slotUnlocks.item[nI]} 关再开一格）` : '（栏位已全部解锁）'}。`],
      })
    );
    if (nI === 0) el.append(h('div', { class: 'lock-banner' }, lockNote(`通关第 ${D.slotUnlocks.item[0]} 关后解锁消耗品栏位。现在可以先买好。`)));
    // 按价格分三档：铜币 → 银币 → 金币，越强越贵（设计书 62.2）
    const tierOf = (it) => (it.cost.gold || it.cost.diamond ? 'gold' : it.cost.silver ? 'silver' : 'copper');
    const tiers = [['copper', '铜币档 · 常用'], ['silver', '银币档 · 针对性强'], ['gold', '金币档 · 扭转战局的底牌']];
    for (const [tier, title] of tiers) {
      el.append(h('div', { class: 'section-title tier-' + tier }, coinIcon(tier), title));
      const itemGrid = h('div', { class: 'card-grid' });
      el.append(itemGrid);
      for (const id of Object.keys(D.items).filter((k) => tierOf(D.items[k]) === tier)) {
        const it = D.items[id];
        const eq = P.itemEquipped(s, id);
        const stock = P.itemStock(s, id);
        const counts = h('span', { class: 'item-counts' }, h('span', null, '背包 ', h('b', null, stock)), h('span', null, '已装备 ', h('b', null, `${eq}/${R.perKind}`)));
        const adj = (delta, label) =>
          h(
            'button',
            {
              class: 'btn small',
              disabled: (delta > 0 ? eq >= R.perKind || stock < 1 || (P.itemSlotOf(s, id) < 0 && s.loadout.items.slice(0, nI).every(Boolean)) || nI === 0 : eq < 1) ? true : null,
              onclick: () => {
                if (P.adjustItem(s, id, delta)) {
                  sfx('click');
                  game.persist();
                  renderShop();
                } else sfx('error');
              },
            },
            label
          );
        itemGrid.append(
          card(
            it.name,
            it.passive ? '开战自动生效' : `冷却 ${it.cd} 秒`,
            it.desc,
            h('div', { class: 'btn-col' }, buyBtn(it.cost, () => P.buyItem(s, id)), h('div', { class: 'bulk-row' }, adj(1, '装备 +1'), adj(-1, '卸下 −1'))),
            { cls: 'v item-tier-' + tier + (stock || eq ? '' : ' unowned'), icon: TD.sprites.iconCanvas(id, 56), foot: counts }
          )
        );
      }
    }
  }

  function shopExchange(el) {
    const s = game.save;
    const E = C.exchange;
    el.append(...pageHead('汇兑所', '单向兑换，不能换回来'));
    const have = (k) => s[k] || 0;
    const mk = (from, to, rate, times) =>
      h(
        'button',
        {
          class: 'btn small' + (have(from) >= rate * times ? ' primary' : ''),
          disabled: have(from) >= rate * times ? null : true,
          onclick: () => {
            if (P.exchange(s, from, times)) {
              sfx('coin');
              game.persist();
              renderShop();
            }
          },
        },
        `兑换 ${times} `,
        coinIcon(to)
      );
    // 一张兑换卡：左边大币 × 比率 → 右边大币，下面一排兑换按钮；两边都显示手里有多少
    const swap = (from, to, rate, desc) =>
      h(
        'div',
        { class: 'swap-card swap-' + to },
        h(
          'div',
          { class: 'swap-flow' },
          h('div', { class: 'swap-side' }, h('span', { class: 'coin-big ' + from }), h('b', null, '× ' + rate), h('i', null, have(from))),
          h('div', { class: 'swap-arrow' }, '➜'),
          h('div', { class: 'swap-side' }, h('span', { class: 'coin-big ' + to }), h('b', null, '× 1'), h('i', null, have(to)))
        ),
        h('div', { class: 'swap-desc' }, desc),
        h('div', { class: 'btn-row' }, ...E.amounts.map((n) => mk(from, to, rate, n)))
      );
    const row = h('div', { class: 'swap-grid' }, swap('copper', 'silver', E.copperPerSilver, '银币用来解锁技能和精良装备。'), swap('silver', 'gold', E.silverPerGold, '金币用来购买传说装备、高阶武器和技能 Lv3。'));
    el.append(row);
    el.append(
      h(
        'div',
        { class: 'gem-card' },
        h('div', { class: 'gem-art' }, h('span', { class: 'coin-big diamond' })),
        h('div', { class: 'gem-body' }, h('div', { class: 'gem-title' }, '钻石', h('b', null, have('diamond'))), h('div', { class: 'swap-desc' }, '最稀有的货币，只能在「九层妖塔」里获得，不能兑换。可以买「装备」页里的金色装备（每类除第 1 件外都只能用钻石买，最便宜 10 钻），以及等级特别高（几千级以后）的升级。'))
      )
    );
  }

  // ---- 配装页（v0.99 重新设计，设计书 101） ----
  // 思路：只放"现在能用的"，每类东西一张分组卡片，统一用图标方块；锁着的 / 没买的不再铺满页面。
  //   角色卡（头像 + 英雄 / 伙伴小头像）→ 武器（已拥有的图标，点击换）→ 技能（主动 | 被动）→ 装备（8 格）→ 消耗品 → 战斗设置
  function shopLoadout(el) {
    const s = game.save;
    const lo = s.loadout;
    const st = UI.shopState;
    const RC = (r) => D.weaponRarity[r || 1].color;
    // 图标方块：图标 + 名字 + 小字；空格子是虚线 + 加号，锁住的是灰色 + 锁
    const tile = (o) =>
      h(
        'button',
        { class: 'lo-tile' + (o.on ? ' on' : '') + (o.locked ? ' locked' : '') + (!o.icon && !o.locked ? ' empty' : ''), title: o.title || null, style: o.color ? { '--rar': o.color } : null, onclick: o.locked ? () => sfx('error') : o.onclick },
        h('div', { class: 'lo-ico' }, o.locked ? h('span', { class: 'lo-lock' }, '🔒') : o.icon || h('span', { class: 'lo-plus' }, '＋')),
        h('div', { class: 'lo-name', style: o.color && o.icon ? { color: o.color } : null }, o.name || o.label || ''),
        o.sub ? h('div', { class: 'lo-sub' }, o.sub) : null,
        o.badge ? h('i', { class: 'lo-badge' }, o.badge) : null,
        o.on ? h('i', { class: 'lo-check' }, '✔') : null
      );
    const card = (title, sub, ...kids) => h('div', { class: 'lo-card' }, h('div', { class: 'lo-head' }, h('b', null, title), sub ? h('span', { class: 'lo-hint' }, sub) : null), ...kids);
    const lockSub = (n) => `通关第 ${n} 关解锁`;

    el.append(
      ...pageHead(
        '配装',
        st.levelNo ? '根据本关的怪物自动选择武器、技能和道具。' : '选好要带上战场的武器、技能和道具',
        st.levelNo
          ? h(
              'button',
              {
                class: 'btn small primary',
                onclick: () => {
                  const notes = P.recommend(s, st.levelNo);
                  sfx('buy');
                  game.persist();
                  renderShop();
                  UI.toast('已按本关推荐配装：' + notes.join('，'));
                },
              },
              '一键推荐配装'
            )
          : null
      )
    );

    // ---- 角色：大头像 + 英雄小头像 + 助战伙伴小头像 ----
    {
      const cur = C.heroes[P.heroId(s)];
      const heroChips = Object.keys(C.heroes).map((id) => {
        const hd = C.heroes[id];
        const open = P.heroUnlocked(s, id);
        const on = P.heroId(s) === id;
        return h('button', { class: 'lo-chip' + (on ? ' on' : '') + (open ? '' : ' locked'), title: open ? `${hd.name}：${hd.role}` : `${hd.name}：通关第 ${hd.unlock} 关解锁`, onclick: () => (open && P.setHero(s, id) ? (sfx('click'), game.persist(), renderShop()) : sfx('error')) }, TD.sprites.heroPortrait(42, on ? 'win' : 'idle', undefined, id), open ? null : h('i', { class: 'lo-chip-lock' }, '🔒'));
      });
      const buddies = D.town.filter((f) => P.buddyUnlocked(s, f.boss));
      const curBuddy = P.buddyId(s);
      const buddyChips = buddies.length
        ? [
            h('button', { class: 'lo-chip none' + (curBuddy ? '' : ' on'), title: '不带', onclick: () => (P.setBuddy(s, null), sfx('click'), game.persist(), renderShop()) }, h('span', null, '∅')),
            ...buddies.map((f) => h('button', { class: 'lo-chip' + (curBuddy === f.boss ? ' on' : ''), title: `${D.monsters[f.boss].name}：${f.perkDesc}`, onclick: () => (P.setBuddy(s, f.boss), sfx('click'), game.persist(), renderShop()) }, TD.sprites.portrait(f.boss, 38))),
          ]
        : null;
      el.append(
        h(
          'div',
          { class: 'lo-card lo-hero' },
          h('div', { class: 'lo-hero-pic' }, TD.sprites.heroPortrait(84, 'win', undefined, P.heroId(s))),
          h('div', { class: 'lo-hero-info' }, h('div', { class: 'lo-hero-name' }, cur.name, h('span', { class: 'lo-role' }, cur.role)), h('div', { class: 'lo-hero-desc' }, cur.desc)),
          h(
            'div',
            { class: 'lo-hero-pick' },
            Object.keys(C.heroes).some((id) => id !== 'dang' && P.heroUnlocked(s, id)) ? h('div', { class: 'lo-chip-row' }, h('span', { class: 'lo-chip-label' }, '英雄'), heroChips) : null,
            buddyChips ? h('div', { class: 'lo-chip-row' }, h('span', { class: 'lo-chip-label' }, '助战伙伴'), buddyChips) : null,
            curBuddy ? h('div', { class: 'lo-hint' }, `${D.monsters[curBuddy].name}：${D.town.find((f) => f.boss === curBuddy).perkDesc}`) : null
          )
        )
      );
    }

    // ---- 武器：当前这把 + 已拥有的图标；没买的不显示，只提示还有几把 ----
    {
      const weaponsOpen = UI.tabUnlocked(s, 'weapons');
      const ids = Object.keys(D.weapons);
      const owned = ids.filter((id) => s.weapons[id].owned);
      const cw = lo.weapon;
      const wd = P.weaponDef(s, cw);
      const rest = ids.length - owned.length;
      el.append(
        card(
          '武器',
          weaponsOpen ? (rest > 0 ? `还有 ${rest} 把武器可以在「装备」页的「武器」分类里购买` : null) : '更多武器：在「装备」页的「武器」分类里解锁',
          h('div', { class: 'lo-weapon-now', style: { '--rar': RC(D.weapons[cw].rarity) } }, TD.sprites.iconCanvas(cw, 52), h('div', null, h('div', { class: 'lo-weapon-name', style: { color: RC(D.weapons[cw].rarity) } }, wd.name, h('span', { class: 'lo-lv' }, `Lv.${s.weapons[cw].lv}`)), h('div', { class: 'lo-weapon-desc' }, wd.desc))),
          h(
            'div',
            { class: 'lo-tiles' },
            owned.map((id) =>
              tile({
                icon: TD.sprites.iconCanvas(id, 40),
                name: P.weaponDef(s, id).name,
                color: RC(D.weapons[id].rarity),
                sub: `Lv.${s.weapons[id].lv}`,
                on: cw === id,
                title: P.weaponDef(s, id).desc,
                onclick: () => {
                  if (P.setWeapon(s, id)) {
                    sfx('click');
                    game.persist();
                    renderShop();
                  }
                },
              })
            )
          )
        )
      );
    }

    // ---- 技能：主动 | 被动 并排，协同提示放在下面 ----
    {
      const skillTiles = (kind, defs, owned, lvOf) => {
        const n = P.slotCount(s, kind);
        const arr = lo[kind];
        return [0, 1, 2].map((i) => {
          const id = i < n ? arr[i] : null;
          return tile({
            icon: id ? TD.sprites.iconCanvas(id, 40) : null,
            name: id ? defs[id].name : null,
            label: `槽 ${i + 1}`,
            sub: i >= n ? lockSub(D.slotUnlocks[kind][i]) : id && lvOf ? lvOf(id) : null,
            title: id ? defs[id].desc || null : null,
            locked: i >= n,
            onclick: () => pickFor(kind, i, defs, owned),
          });
        });
      };
      const act = lo.active.slice(0, P.slotCount(s, 'active')).filter(Boolean);
      el.append(
        h(
          'div',
          { class: 'lo-card' },
          h(
            'div',
            { class: 'lo-two' },
            h('div', null, h('div', { class: 'lo-head' }, h('b', null, '主动技能')), h('div', { class: 'lo-tiles' }, skillTiles('active', D.activeSkills, s.activeOwned, (id) => `Lv${P.skillLevel(s, id)}`))),
            h('div', { class: 'lo-vline' }),
            h('div', null, h('div', { class: 'lo-head' }, h('b', null, '被动技能')), h('div', { class: 'lo-tiles' }, skillTiles('passive', D.passiveSkills, s.passiveOwned, (id) => `Lv${P.passiveLevel(s, id)}`)))
          ),
          h(
            'div',
            { class: 'synergy-row' },
            Object.keys(D.synergies).map((id) => {
              const sy = D.synergies[id];
              const on = sy.skills.every((k) => act.includes(k));
              return h('span', { class: 'synergy' + (on ? ' on' : ''), title: sy.desc }, `${on ? '✨' : '·'} 协同「${sy.name}」：${sy.skills.map((k) => D.activeSkills[k].name).join(' + ')}${on ? '（已带齐）' : ''}`);
            })
          )
        )
      );
    }

    // ---- 装备：8 个格子排成一排（两行）----
    {
      const eqNames = { helm: '头盔', cape: '披风', armor: '盔甲', quiver: '箭袋', trinket1: '饰品 1', trinket2: '饰品 2', trinket3: '饰品 3', boots: '鞋子' };
      const anyEquip = Object.keys(s.equipOwned || {}).some((k) => s.equipOwned[k]);
      if (!UI.tabUnlocked(s, 'equip') && !anyEquip) el.append(card('装备', null, h('div', { class: 'hint slot-note' }, `通关第 ${TAB_UNLOCK.equip} 关后开放「装备」：头盔、披风、盔甲、箭袋、饰品和鞋子`)));
      else {
        const sets = P.activeSets(s);
        el.append(
          card(
            '装备',
            null,
            h(
              'div',
              { class: 'lo-tiles lo-eq' },
              Object.keys(eqNames).map((k) => {
                if (k === 'quiver' && P.slotCount(s, 'quiver') < 1) return tile({ label: eqNames[k], locked: true, sub: lockSub(D.slotUnlocks.quiver[0]) });
                const id = lo.equip[k];
                const eq = id ? D.equipment[id] : null;
                return tile({ icon: eq ? TD.sprites.gearIconCanvas(eq.slot, RC(eq.rarity), 40) : null, name: eq ? eq.name : null, label: eqNames[k], color: eq ? RC(eq.rarity) : null, sub: eq ? null : null, title: eq ? `${eq.name}：${eq.desc}` : eqNames[k], onclick: () => pickEquip(k) });
              })
            ),
            sets.length ? h('div', { class: 'synergy-row' }, sets.map((k) => h('span', { class: 'synergy on' }, `✨ 套装「${D.gearSets[k].name}」：${D.gearSets[k].desc}`))) : null
          )
        );
      }
    }

    // ---- 消耗品 ----
    {
      const n = P.slotCount(s, 'item');
      const R = D.itemRules;
      el.append(
        card(
          `消耗品（最多带 ${R.kinds} 种，每种最多 ${R.perKind} 个；用一个少一个，每种有冷却）`,
          null,
          h(
            'div',
            { class: 'lo-tiles lo-grid7' },
            Array.from({ length: R.kinds }, (_, i) => {
              const id = lo.items[i];
              const locked = i >= n;
              return tile({
                icon: !locked && id ? TD.sprites.iconCanvas(id, 40) : null,
                name: !locked && id ? D.items[id].name : null,
                label: `槽 ${i + 1}`,
                badge: !locked && id ? `×${P.itemEquipped(s, id)}` : null,
                sub: locked ? lockSub(D.slotUnlocks.item[i]) : id ? `背包 ${P.itemStock(s, id)}` : null,
                locked,
                title: id && !locked ? D.items[id].desc || null : null,
                onclick: () => pickItem(i),
              });
            })
          )
        )
      );
    }

    // ---- 战斗设置 ----
    el.append(
      card(
        '战斗设置',
        null,
        h(
          'div',
          { class: 'lo-settings' },
          h(
            'label',
            { class: 'select-box' },
            '目标优先级 ',
            h(
              'select',
              {
                onchange: (e) => {
                  lo.target = e.target.value;
                  game.persist();
                },
              },
              Object.keys(D.targetModes).map((k) => h('option', { value: k, selected: lo.target === k ? true : null }, D.targetModes[k]))
            )
          ),
          h(
            'label',
            { class: 'select-box' },
            h('input', {
              type: 'checkbox',
              checked: lo.autoCast ? true : null,
              onchange: (e) => {
                lo.autoCast = e.target.checked;
                game.persist();
              },
            }),
            ' 技能自动释放'
          )
        )
      )
    );
  }

  // 选道具 + 选个数（设计书 82）：每种道具一行，点 1 / 2 / 3 装备这么多个（从背包里挪）
  function pickItem(index) {
    const s = game.save;
    const R = D.itemRules;
    const cur = s.loadout.items[index];
    const ids = Object.keys(D.items).filter((id) => P.itemEquipped(s, id) + P.itemStock(s, id) > 0);
    const list = h('div', { class: 'pick-list' });
    const done = () => {
      sfx('click');
      game.persist();
      UI.closeModal();
      renderShop();
    };
    if (cur) list.append(h('button', { class: 'pick', onclick: () => (P.unequipItem(s, index), done()) }, h('b', null, `（卸下 ${D.items[cur].name}，${P.itemEquipped(s, cur)} 个退回背包）`)));
    for (const id of ids) {
      const total = P.itemEquipped(s, id) + P.itemStock(s, id);
      const e = P.itemEquipped(s, id);
      const elsewhere = s.loadout.items.indexOf(id) >= 0 && s.loadout.items.indexOf(id) !== index;
      const nums = [1, 2, 3].map((q) =>
        h(
          'button',
          {
            class: 'btn small' + (cur === id && e === q ? ' primary' : ''),
            disabled: q > Math.min(R.perKind, total) ? true : null,
            onclick: () => (P.equipItem(s, index, id, q), done()),
          },
          `带 ${q} 个`
        )
      );
      list.append(
        h(
          'div',
          { class: 'pick item-pick' + (cur === id ? ' on' : '') },
          h('b', null, D.items[id].name, h('span', { class: 'item-counts' }, h('span', null, '背包 ', h('b', null, P.itemStock(s, id))), h('span', null, '已装备 ', h('b', null, e)), elsewhere ? h('span', null, '（在别的栏位，会换过来）') : null)),
          h('span', null, `${D.items[id].desc}${D.items[id].cd ? `　冷却 ${D.items[id].cd} 秒` : '　开战自动生效'}`),
          h('div', { class: 'item-qty-pick' }, nums)
        )
      );
    }
    if (!ids.length) list.append(h('div', { class: 'hint' }, '背包里还没有道具，去「道具」页购买。'));
    modal(h('div', null, h('h2', null, `槽 ${index + 1}：选道具和个数`), list, h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '取消'))), { closeOnBack: true });
  }

  function pickFor(kind, index, defs, owned) {
    const s = game.save;
    const arr = s.loadout[kind === 'item' ? 'items' : kind];
    const opts = Object.keys(defs).filter((id) => owned[id] && !defs[id].passiveOnly);
    const list = h('div', { class: 'pick-list' });
    const choose = (id) => {
      if (P.setSlot(s, kind, index, id)) {
        sfx('click');
        game.persist();
        UI.closeModal();
        renderShop();
      } else {
        sfx('error');
        UI.toast(kind === 'item' ? '背包里没有这个道具' : '无法放入');
      }
    };
    list.append(h('button', { class: 'pick', onclick: () => choose(null) }, h('b', null, '（清空）')));
    for (const id of opts) {
      const d = defs[id];
      list.append(h('button', { class: 'pick' + (arr[index] === id ? ' on' : '') + (arr.includes(id) && arr[index] !== id ? ' used' : ''), onclick: () => choose(id) }, h('b', null, d.name, kind === 'item' ? ` ×${s.inventory[id] || 0}` : ''), h('span', null, d.desc)));
    }
    if (!opts.length) list.append(h('div', { class: 'hint' }, kind === 'item' ? '背包是空的，去「道具」页购买。' : '还没有可用的技能，去「技能」页用银币解锁。'));
    modal(h('div', null, h('h2', null, '选择'), list, h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '取消'))), { closeOnBack: true });
  }

  function pickEquip(slotKey) {
    const s = game.save;
    const kind = slotKey.startsWith('trinket') ? 'trinket' : slotKey;
    const opts = Object.keys(D.equipment)
      .filter((id) => s.equipOwned[id] && D.equipment[id].slot === kind)
      .sort((a, b) => D.equipment[b].rarity - D.equipment[a].rarity);
    const list = h('div', { class: 'pick-list' });
    const choose = (id) => {
      P.setEquip(s, slotKey, id);
      sfx('click');
      game.persist();
      UI.closeModal();
      renderShop();
    };
    list.append(h('button', { class: 'pick', onclick: () => choose(null) }, h('b', null, '（卸下）')));
    for (const id of opts) list.append(h('button', { class: 'pick' + (s.loadout.equip[slotKey] === id ? ' on' : ''), onclick: () => choose(id) }, h('b', { style: { color: D.weaponRarity[D.equipment[id].rarity].color } }, D.equipment[id].name), h('span', null, D.equipment[id].desc)));
    if (!opts.length) list.append(h('div', { class: 'hint' }, '还没有这个栏位的装备，去「装备」页购买。'));
    modal(h('div', null, h('h2', null, '选择装备'), list, h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '取消'))), { closeOnBack: true });
  }

  // 兵种头像：用战场上同一套造型画一个站姿，按钮和兵营卡片共用（设计书 186）
  function mercIcon(id, px, def) {
    if (!TD.mercArt || !TD.mercArt.has(id)) return h('span', { class: 'merc-icon' }, def.icon);
    const cv = document.createElement('canvas');
    cv.width = cv.height = px * 2;
    cv.style.width = cv.style.height = px + 'px';
    const c = cv.getContext('2d');
    const sc = (px * 2 * 0.92) / (id === 'knight' ? 78 : id === 'mage' ? 70 : 62);
    c.translate(px * (id === 'knight' ? 0.72 : 0.88), px * 1.96);
    c.scale(sc, sc);
    TD.mercArt.draw(c, id, 0, 0, { t: 1.1, state: 'idle', age: 9, wind: 0, level: 1 }, 1);
    cv.className = 'merc-portrait';
    return cv;
  }

  // ================= 战斗 HUD =================
  const hud = {};
  UI.showBattle = function (battle) {
    clear();
    hud.battle = battle;
    const skillBtns = battle.skills.map((sk, i) =>
      h(
        'button',
        { class: 'skill-btn', title: sk.def.desc, onclick: () => game.trySkill(i) },
        h('span', { class: 'key' }, i + 1),
        sk.lv > 1 ? h('span', { class: 'lv-badge' }, 'Lv' + sk.lv) : null,
        TD.sprites.iconCanvas(sk.id, 40),
        h('span', { class: 'skill-name' }, sk.def.name),
        h('span', { class: 'cd' })
      )
    );
    // 道具按钮：右上角是快捷键，下面是剩余个数；用过之后转圈冷却（设计书 82）
    const itemBtns = battle.items.map((it, i) =>
      h(
        'button',
        { class: 'item-btn', title: `${it.def.desc}\n冷却 ${it.def.cd || 0} 秒，带了 ${it.left} 个`, onclick: () => game.tryItem(i) },
        h('span', { class: 'key' }, 'QWERZXC'[i]),
        TD.sprites.iconCanvas(it.id, 34),
        h('span', { class: 'skill-name' }, it.def.name),
        h('span', { class: 'item-stock' }, '×' + it.left),
        h('span', { class: 'cd' })
      )
    );
    // 终极技能「万箭天降」（设计书 133）：买了才有；每场一次，放出来以后按钮上转圈显示剩余时间
    hud.ultBtn = battle.ult
      ? h('button', { class: 'skill-btn ult-btn', title: D.ultimate.desc, onclick: () => game.tryUltimate() }, h('span', { class: 'key' }, 'V'), TD.sprites.iconCanvas('skyfall', 40), h('span', { class: 'skill-name' }, D.ultimate.name), h('span', { class: 'cd' }))
      : null;
    hud.ultFill = h('div', { class: 'ult-fill' });
    hud.ultText = h('span', { class: 'ult-text' });
    hud.ultBar = h('div', { class: 'ult-bar hidden' }, h('span', { class: 'ult-label' }, '万箭天降'), h('div', { class: 'ult-track' }, hud.ultFill), hud.ultText);
    // 雇佣兵栏（设计书 184）：右下角，三个兵种按钮 + 军饷
    hud.mercFunds = h('span', { class: 'merc-funds-num' }, '0');
    hud.mercCosts = [];
    hud.mercBtns = (battle.mercSlots || []).map((sl, i) =>
      h(
        'button',
        { class: 'merc-btn', title: sl.def.desc, onclick: () => game.tryMerc(i) },
        h('span', { class: 'key' }, i + 4),
        sl.level > 1 ? h('span', { class: 'lv-badge' }, 'Lv' + sl.level) : null,
        mercIcon(sl.id, 38, sl.def),
        h('span', { class: 'skill-name' }, sl.def.name),
        hud.mercCosts[i] = h('span', { class: 'merc-cost' }, '💰' + battle.mercCost(i)),
        h('span', { class: 'cd' })
      )
    );
    hud.rallyBtn = h('button', { class: 'merc-btn rally-btn', title: '让所有的兵转移到一条车道', onclick: () => game.tryRally() }, h('span', { class: 'key' }, 'G'), h('span', { class: 'merc-icon' }, '🚩'), h('span', { class: 'skill-name' }, '集结'), h('span', { class: 'cd' }));
    hud.mercBar = battle.mercsOn && battle.lanes > 1 ? h('div', { class: 'merc-bar' }, h('div', { class: 'merc-funds' }, h('span', null, '军饷'), hud.mercFunds), h('div', { class: 'merc-row' }, hud.mercBtns, hud.rallyBtn)) : battle.mercsOn ? h('div', { class: 'merc-bar' }, h('div', { class: 'merc-funds' }, h('span', null, '军饷'), hud.mercFunds), h('div', { class: 'merc-row' }, hud.mercBtns)) : null;
    hud.nudge = h('div', { class: 'nudge-bubble hidden' }, '点我释放技能！');
    hud.skillBtns = skillBtns;
    hud.itemBtns = itemBtns;
    hud.wallFill = h('div', { class: 'wall-fill' });
    hud.wallText = h('span', { class: 'wall-text' });
    hud.wave = h('div', { class: 'wave-info' });
    hud.callBtn = h('button', { class: 'btn small call-btn', onclick: () => game.callWave() }, '提前召唤 (N)');
    // 自动召唤开关（设计书 204）：通关第 3 关后出现
    hud.autoCallBtn = game.autoCallUnlocked && game.autoCallUnlocked() && !battle.level.tower ? h('button', { class: 'btn small auto-call-btn', onclick: () => game.toggleAutoCall(), title: '场上清空后自动提前召唤下一波 (A)' }, '') : null;
    hud.copper = h('span', null, '0');
    hud.targetBtn = h('button', { class: 'btn small', onclick: () => game.cycleTarget(), title: '切换目标优先级 (T)' });
    hud.speedBtn = h('button', { class: 'btn small', onclick: () => game.toggleSpeed(), title: '切换速度 (F)' });
    hud.autoBtn = h('button', { class: 'btn small', onclick: () => game.toggleAuto(), title: '技能自动释放' });
    hud.bond = h('div', { class: 'bond-badge hidden' }, (TD.icons && TD.icons.svg('swords')) || null, (hud.bondText = h('span', null, '')));
    hud.laneHint = h('div', { class: 'lane-hint hidden' }, '点击一条车道释放（右键或 Esc 取消）');
    // 关卡任务进度（设计书 200）：主线关卡、任务还没完成过才显示
    hud.missionId = null;
    if (!game.mode && typeof battle.levelNo === 'number' && !battle.level.endless && !battle.level.tower && D.missionFor) {
      const mid = D.missionFor(battle.levelNo);
      const rec = P.levelRecord(game.save, battle.levelNo);
      if (mid && !rec.mission && D.missions[mid].live) hud.missionId = mid;
    }
    hud.missionProg = h('span', { class: 'mc-prog' }, '');
    // 本局构筑徽章（设计书 215）：完美连击、已达成的羁绊、接受过的契约
    hud.build = h('div', { class: 'build-badges' });
    hud._buildKey = '';
    // 下一波预告（设计书 201）
    hud.nextWave = h('div', { class: 'next-wave hidden' });
    hud._nwKey = null;
    hud.mission = hud.missionId
      ? h('div', { class: 'mission-chip', title: D.missions[hud.missionId].desc }, h('span', { class: 'mc-icon' }, '🎯'), h('span', { class: 'mc-name' }, D.missions[hud.missionId].name), hud.missionProg)
      : null;
    if (!hud.mission) hud.build.classList.add('no-mission');

    screenEl = h(
      'div',
      { class: 'screen battle-hud' },
      h(
        'div',
        { class: 'hud-top' },
        h('div', { class: 'wall-bar' }, h('span', { class: 'wall-label' }, '城墙'), h('div', { class: 'wall-track' }, hud.wallFill), hud.wallText),
        h('div', { class: 'wave-box' }, hud.wave, hud.callBtn, hud.autoCallBtn),
        h('div', { class: 'hud-copper' }, coinIcon('copper'), hud.copper),
        h('button', { class: 'btn small pause-btn', onclick: () => game.togglePause() }, '❚❚')
      ),
      hud.ultBar,
      hud.mercBar,
      hud.bond,
      hud.mission,
      hud.build,
      hud.nextWave,
      hud.laneHint,
      hud.nudge,
      h('div', { class: 'hud-bottom' }, h('div', { class: 'skill-bar' }, skillBtns, hud.ultBtn, battle.skills.length || battle.ult ? null : h('span', { class: 'hint' }, '没有携带主动技能')), h('div', { class: 'item-bar' }, itemBtns), h('div', { class: 'ctrl-bar' }, hud.targetBtn, hud.autoBtn, hud.speedBtn))
    );
    root.appendChild(screenEl);
    UI.updateHud();
    root.classList.toggle('rm', !!(TD.reduceMotionOn && TD.reduceMotionOn())); // 减少动效：提示只淡入淡出（css/hudtoast.css）
    if (battle.level.tip) UI.toast(battle.level.tip, 'tip');
  };

  // 战斗界面每帧都要刷新的文字：内容没变就别碰 DOM。每次 textContent = … 都会换一个文字节点，
  // 多语言的观察器（设计书 83 / 113）会把它当成"页面在被别的翻译器改"，60 帧下几秒就停止翻译，战斗界面变回中文
  function setText(el, text) {
    text = String(text);
    if (el._raw === text) return;
    el._raw = text;
    el.textContent = text;
  }

  // 顶栏的实际底边（舞台坐标，设计书 252）：手机紧凑模式、大字号时顶栏会变高，顶部的任务标签、构筑徽章、
  // 下一波预告和画布上的 Boss 血条都排在它下面。偶尔量一次（读 offsetHeight 会触发排版）
  let hudMeasureN = 0;
  function measureHudBottom() {
    const top = screenEl && screenEl.querySelector('.hud-top');
    if (!top) return;
    const hb = Math.round(top.offsetTop + top.offsetHeight);
    if (hb > 0 && hb !== TD.hudBottom) {
      TD.hudBottom = hb;
      screenEl.style.setProperty('--hud-b', hb + 'px');
      root.style.setProperty('--hud-b', hb + 'px'); // 提示胶囊、精英提示挂在根节点下，也要用
    }
    // 顶部居中的关卡提示别盖住两边的胶囊（右边的下一波预告、左边的任务）：
    // 中间放得下就收窄，放不下就整条挪到胶囊下面
    const W = screenEl.clientWidth;
    let side = 0;
    let low = 0;
    for (const el of [hud.nextWave, hud.mission]) {
      // 用排版尺寸（offset*），不受入场动画的缩放影响
      if (!el || !el.isConnected || el.classList.contains('hidden') || !el.offsetWidth || el.offsetParent !== screenEl) continue;
      side = Math.max(side, el === hud.nextWave ? W - el.offsetLeft : el.offsetLeft + el.offsetWidth);
      low = Math.max(low, el.offsetTop + el.offsetHeight);
    }
    const room = W - 2 * (side + 12);
    const key = room >= 420 ? 'w' + Math.round(Math.min(680, room)) : 'l' + Math.round(low);
    if (key !== hudTipKey) {
      hudTipKey = key;
      root.style.setProperty('--tip-maxw', room >= 420 ? Math.round(Math.min(680, room)) + 'px' : 'min(680px, calc(100% - 32px))');
      root.style.setProperty('--tip-top', room >= 420 || !side ? 'calc(var(--hud-b, 48px) + 8px)' : Math.round(low + 8) + 'px');
    }
  }
  let hudTipKey = '';

  UI.updateHud = function () {
    const b = hud.battle;
    if (!b || !screenEl || !screenEl.classList.contains('battle-hud')) return;
    if (hudMeasureN++ % 30 === 0) measureHudBottom();
    const ratio = b.wall.hp / b.wall.max;
    hud.wallFill.style.width = ratio * 100 + '%';
    hud.wallFill.className = 'wall-fill' + (ratio < 0.3 ? ' low' : ratio < 0.6 ? ' mid' : '');
    setText(hud.wallText, `${Math.ceil(b.wall.hp)} / ${b.wall.max}`);
    let waveText;
    if (b.waveState === 'prepare') waveText = `准备… ${Math.ceil(b.countdown)}`;
    else if (b.level.endless) waveText = `第 ${b.waveIndex + 1} 波 · 纪录 ${(game.save.endless || {}).best || 0}`;
    else if (b.level.tower) waveText = `第 ${b.level.floor} 层 · 第 ${b.waveIndex + 1} / ${b.totalWaves} 波 · 剩余 ${b.aliveCount()} 只`;
    else waveText = `第 ${b.waveIndex + 1} / ${b.totalWaves} 波`;
    if (b.pendingSupply) waveText += ' · 补给中';
    else if (b.waveState === 'waiting') waveText += ` · 下一波 ${Math.max(0, Math.ceil(b.countdown))} 秒`;
    setText(hud.wave, waveText);
    const canCall = b.waveState === 'waiting' && b.waveIndex < b.totalWaves - 1 && !b.pendingSupply && b.countdown > 0;
    hud.callBtn.classList.toggle('hidden', !canCall);
    if (canCall) setText(hud.callBtn, `提前召唤 +${Math.max(0, Math.floor(b.countdown))}铜 (N)`);
    setText(hud.copper, Math.floor(b.killCopper + b.earlyCopper + (b.perfectCopper || 0))); // 多出来的小怪的铜币按强度折算，可能带小数
    if (hud.build) {
      const streak = b.perfectStreak || 0;
      const sets = b.activeSets || [];
      const pacts = b.pactsTaken || [];
      const key = streak + '|' + sets.join(',') + '|' + pacts.join(',');
      if (key !== hud._buildKey) {
        hud._buildKey = key;
        const kids = [];
        if (streak >= 2) kids.push(h('span', { class: 'bb perfect' + (streak >= 3 ? ' hot' : '') }, `完美 ×${streak}`));
        for (const id of sets) {
          const st = D.supplySets.find((x) => x.id === id);
          if (st) kids.push(h('span', { class: 'bb set', title: st.desc }, st.name));
        }
        for (const id of pacts) {
          const cu = D.pactCurses[id];
          if (cu) kids.push(h('span', { class: 'bb pact', title: cu.desc }, cu.name));
        }
        hud.build.replaceChildren(...kids);
      }
    }
    if (hud.nextWave && b.wavePreview) {
      const idx = b.previewWaveIndex();
      if (hud._nwKey !== idx) {
        hud._nwKey = idx;
        const list = idx >= 0 ? b.wavePreview(idx) : null;
        hud.nextWave.replaceChildren(); // 只在换波时重建
        hud.nextWave.classList.toggle('hidden', !list || !list.length);
        if (list && list.length) {
          hud.nextWave.append(h('span', { class: 'nw-label' }, idx === 0 ? '第一波' : '下一波'));
          for (const it of list.slice(0, 5)) {
            const img = TD.sprites.portrait(it.type, 68, { zoom: 1.35 });
            img.className = 'nw-portrait';
            img.style.width = img.style.height = '34px';
            hud.nextWave.append(h('span', { class: 'nw-item' + (it.boss ? ' boss' : ''), title: D.monsters[it.type].name }, img, h('span', { class: 'nw-count' }, it.boss ? 'BOSS' : '×' + it.count)));
          }
          if (list.length > 5) hud.nextWave.append(h('span', { class: 'nw-more' }, '+' + (list.length - 5)));
        }
        measureHudBottom(); // 预告胶囊换了宽度：关卡提示跟着让位
      }
    }
    if (hud.mission) {
      const lv = D.missionLive(hud.missionId, b);
      if (lv) {
        setText(hud.missionProg, lv.state === 'done' ? '✔' : lv.state === 'failed' ? '✖' : lv.text || '保持中');
        if (hud.mission._state !== lv.state) {
          if (lv.state === 'done' && hud.mission._state) sfx('ding');
          hud.mission._state = lv.state;
          hud.mission.className = 'mission-chip ' + lv.state;
        }
      }
    }
    b.skills.forEach((sk, i) => {
      const btn = hud.skillBtns[i];
      const cd = btn.querySelector('.cd');
      const ready = b.skillReady(i);
      btn.classList.toggle('ready', ready);
      btn.classList.toggle('armed', game.pendingLane && game.pendingLane.kind === 'skill' && game.pendingLane.index === i);
      const frozen = b.time < (sk.frozenUntil || 0);
      btn.classList.toggle('frozen', frozen);
      if (frozen) {
        cd.style.background = 'rgba(160,220,255,0.75)';
        setText(cd, '❄' + Math.ceil(sk.frozenUntil - b.time));
      } else if (sk.cd > 0) {
        cd.style.background = `conic-gradient(rgba(30,20,10,0.65) ${(sk.cd / sk.def.cd) * 360}deg, transparent 0)`;
        setText(cd, Math.ceil(sk.cd));
      } else {
        cd.style.background = 'none';
        setText(cd, '');
      }
    });
    // 终极技能按钮和顶部的倒计时条
    if (hud.ultBtn && b.ult) {
      const u = b.ult;
      const cd = hud.ultBtn.querySelector('.cd');
      const left = Math.max(0, u.until - b.time);
      hud.ultBtn.classList.toggle('ready', b.ultReady());
      hud.ultBtn.classList.toggle('active', u.state === 'active');
      hud.ultBtn.classList.toggle('used', u.state === 'done');
      if (u.state === 'active') {
        cd.style.background = `conic-gradient(rgba(30,20,10,0.65) ${(1 - left / u.def.duration) * 360}deg, transparent 0)`;
        setText(cd, `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`);
      } else {
        cd.style.background = 'none';
        setText(cd, u.state === 'done' ? '已用' : '');
      }
      hud.ultBar.classList.toggle('hidden', u.state !== 'active');
      if (u.state === 'active') {
        hud.ultFill.style.width = (left / u.def.duration) * 100 + '%';
        setText(hud.ultText, `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`);
      }
    }
    b.items.forEach((it, i) => {
      const btn = hud.itemBtns[i];
      if (!btn) return;
      btn.classList.toggle('used', it.left <= 0);
      btn.classList.toggle('cooling', it.left > 0 && it.cd > 0);
      const stock = btn.querySelector('.item-stock');
      if (stock) setText(stock, '×' + it.left);
      const cd = btn.querySelector('.cd');
      if (cd) {
        if (it.cd > 0 && it.left > 0) {
          cd.style.background = `conic-gradient(rgba(30,20,10,0.65) ${(it.cd / ((it.def.cd || 1) * Math.max(0.3, 1 + b.mods.cdMult * 0.5))) * 360}deg, transparent 0)`;
          setText(cd, Math.ceil(it.cd));
        } else {
          cd.style.background = 'none';
          setText(cd, '');
        }
      }
      btn.classList.toggle('armed', game.pendingLane && game.pendingLane.kind === 'item' && game.pendingLane.index === i);
    });
    if (hud.bond) {
      const bb = b.bond || 0;
      hud.bond.classList.toggle('hidden', !(bb > 0));
      if (bb > 0) setText(hud.bondText, `兵团 +${Math.round(bb * 100)}%`);
    }
    if (hud.mercBar) {
      setText(hud.mercFunds, Math.floor(b.funds));
      if (b.lanes > 1) {
        const cdLeft = Math.max(0, (b.rallyAt || 0) - b.time);
        hud.rallyBtn.classList.toggle('ready', b.rallyReady());
        hud.rallyBtn.classList.toggle('armed', !!(game.pendingLane && game.pendingLane.kind === 'rally'));
        const rcd = hud.rallyBtn.querySelector('.cd');
        if (cdLeft > 0) {
          rcd.style.background = `conic-gradient(rgba(30,20,10,0.65) ${(cdLeft / TD.config.merc.rallyCd) * 360}deg, transparent 0)`;
          setText(rcd, Math.ceil(cdLeft));
        } else {
          rcd.style.background = 'none';
          setText(rcd, '');
        }
      }
      b.mercSlots.forEach((sl, i) => {
        const btn = hud.mercBtns[i];
        const ready = b.mercReady(i);
        btn.classList.toggle('ready', ready);
        btn.classList.toggle('poor', b.funds < b.mercCost(i));
        setText(hud.mercCosts[i], '💰' + b.mercCost(i));
        btn.classList.toggle('armed', !!(game.pendingLane && game.pendingLane.kind === 'merc' && game.pendingLane.index === i));
        const cd = btn.querySelector('.cd');
        if (sl.cd > 0) {
          cd.style.background = `conic-gradient(rgba(30,20,10,0.65) ${(sl.cd / sl.def.cd) * 360}deg, transparent 0)`;
          setText(cd, Math.ceil(sl.cd));
        } else {
          cd.style.background = 'none';
          setText(cd, '');
        }
      });
    }
    setText(hud.targetBtn, '🎯 ' + D.targetModes[b.target]);
    setText(hud.speedBtn, game.speed === 3 ? '⏭ 3倍速' : game.speed === 2 ? '⏩ 2倍速' : '▶ 1倍速');
    setText(hud.autoBtn, b.autoCast ? '自动释放：开' : '自动释放：关');
    if (hud.autoCallBtn) {
      setText(hud.autoCallBtn, b.autoCall ? '自动召唤：开' : '自动召唤：关');
      hud.autoCallBtn.classList.toggle('on', !!b.autoCall);
    }
    hud.laneHint.classList.toggle('hidden', !game.pendingLane);
    // 新手引导（设计书 12.6）：前 4 关第一次可以放技能时提示
    let nudgeIdx = -1;
    if (b.levelNo <= 4 && b.castCount === 0 && !b.over) {
      const near = b.monsters.filter((m) => !m.dead && b.inRange(m)).length;
      if (near >= 2) nudgeIdx = b.skills.findIndex((sk, i) => b.skillReady(i));
    }
    hud.skillBtns.forEach((btn, i) => btn.classList.toggle('nudge', i === nudgeIdx));
    hud.nudge.classList.toggle('hidden', nudgeIdx < 0);
    if (nudgeIdx >= 0) hud.nudge.style.left = 10 + nudgeIdx * 102 + 'px';
  };

  // ================= 新敌人登场（设计书 12.6） =================
  UI.showIntro = function (type, onClose) {
    const def = D.monsters[type];
    const img = TD.sprites.portrait(type, 120);
    img.className = 'intro-portrait';
    const tags = D.monsterTags(def).map((x) => h('span', { class: 'tag' + (def.boss ? ' boss' : '') }, x));
    const close = () => {
      UI.closeModal();
      onClose();
    };
    modal(
      h(
        'div',
        { class: 'intro' },
        h('div', { class: 'intro-head' }, def.boss ? '⚠ Boss 登场！' : '新敌人登场！'),
        h('div', { class: 'intro-body' }, img, h('div', null, h('h2', null, def.name), h('div', { class: 'intro-tags' }, tags), h('p', null, def.desc))),
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn primary', onclick: close, id: 'intro-ok' }, '知道了（空格）'))
      ),
      { cls: 'intro-modal' }
    );
    UI.introClose = close;
  };

  // 补给羁绊标签（设计书 206）
  function supplySetTag(battle, id) {
    const hint = battle.supplySetHint && battle.supplySetHint(id);
    if (!hint) return null;
    if (hint.kind === 'complete') return h('div', { class: 'supply-set complete', title: hint.set.desc }, h('b', null, `组成羁绊「${hint.set.name}」`), h('span', null, hint.set.desc));
    return h('div', { class: 'supply-set part', title: hint.set.desc }, `羁绊「${hint.set.name}」：再拿 ${D.supplies[hint.partner].name}`);
  }

  // 契约卡（设计书 208）：诅咒换一张红 / 金补给卡
  function pactCard(battle) {
    const p = battle.pendingPact;
    if (!p) return null;
    const cu = D.pactCurses[p.curse];
    const sup = D.supplies[p.card];
    const rar = D.supplyRarity[sup.rarity || 'blue'];
    return h(
      'button',
      { class: 'supply-card pact-card', title: '接受诅咒，换一张高品质补给卡', onclick: () => game.pickPact() },
      h('span', { class: 'key' }, 4),
      h('span', { class: 'supply-rar pact-tag' }, '契约'),
      h('div', { class: 'pact-curse' }, h('b', null, cu.name), h('span', null, cu.desc)),
      h('div', { class: 'pact-arrow' }, '换取'),
      h('div', { class: 'pact-boon' }, ((c) => ((c.style.width = c.style.height = ''), c))(TD.sprites.iconCanvas(sup.icon, 40)), h('div', null, h('b', { style: { color: rar.color } }, sup.name), h('span', null, sup.desc))),
      h('div', { class: 'pact-extra' }, '并且本关铜币 +20%')
    );
  }

  // ================= 战场补给（设计书 2.7） =================
  UI.showSupply = function (battle, choices) {
    const first = !game.save.stats.seenSupply;
    const cards = choices.map((id, i) => {
      const sup = D.supplies[id];
      const rar = D.supplyRarity[sup.rarity || 'blue'];
      return h(
        'button',
        { class: 'supply-card rar-' + (sup.rarity || 'blue'), style: { borderColor: rar.color }, onclick: () => game.pickSupply(id) },
        h('span', { class: 'key' }, i + 1),
        h('span', { class: 'supply-rar', style: { background: rar.color } }, rar.name),
        TD.sprites.iconCanvas(sup.icon, 64),
        h('div', { class: 'supply-name', style: { color: rar.color } }, sup.name),
        h('div', { class: 'supply-desc' }, sup.desc),
        first ? null : supplySetTag(battle, id) // 第一次补给先别讲羁绊，信息太多
      );
    });
    modal(
      h(
        'div',
        { class: 'supply' },
        h('h2', null, '📦 补给箱到了！'),
        h('div', { class: 'hint' }, first ? '战斗暂停中。选一张补给卡，效果持续到本关结束（颜色从低到高：蓝、紫、红、金，越高越强）。按 1 / 2 / 3 也可以选。' : `选一张补给卡（本关有效） · 第 ${battle.supplyPicked.length + 1} 次补给`),
        h('div', { class: 'supply-row' }, cards, pactCard(battle)),
        battle.pendingPact && !game.save.stats.pacts ? h('div', { class: 'hint pact-hint' }, '紫色的是契约卡：接受一个诅咒，换一张更强的卡——不想冒险可以不选它。') : null,
        // 刷新（设计书 135）：花战斗里攒的铜币重抽这 3 张；这一关第一次的价格按关卡定，之后每次翻倍
        (() => {
          const cost = Math.ceil(battle.supplyRefreshCost());
          const have = Math.floor(battle.killCopper + battle.earlyCopper);
          const can = battle.canRefreshSupply();
          return h(
            'div',
            { class: 'supply-refresh' },
            h('button', { class: 'btn' + (can ? ' primary' : ''), disabled: can ? null : true, onclick: () => game.refreshSupply() }, `🔄 刷新（${cost} 铜币）· R`),
            h('span', { class: 'hint' }, battle.supplyRefreshes ? `本关已刷新 ${battle.supplyRefreshes} 次，每刷新一次价格翻倍；你现在有 ${have} 铜币` : `换一批补给卡；本关每刷新一次价格翻倍；你现在有 ${have} 铜币`)
          );
        })(),
        battle.supplyPicked.length ? h('div', { class: 'hint' }, '已选：' + battle.supplyPicked.map((x) => D.supplies[x].name).join('、')) : null
      ),
      { cls: 'supply-modal' }
    );
  };

  UI.showPause = function () {
    const b = hud.battle;
    modal(
      h(
        'div',
        { class: 'pause' },
        h('h2', null, '暂停'),
        h('p', null, b.mode ? b.level.name : `第 ${b.levelNo} 关 · ${b.level.name}`),
        h(
          'div',
          { class: 'modal-buttons col' },
          h('button', { class: 'btn primary', onclick: () => game.togglePause() }, '继续战斗'),
          b.level.tower ? null : h('button', { class: 'btn', onclick: () => (UI.closeModal(), game.restartBattle()) }, '重新开始'),
          h('button', { class: 'btn', onclick: () => UI.showHelp() }, '玩法说明'),
          // 战斗中想调音量、开"减少动效"：设置关掉以后回到暂停菜单，不用先退出战斗（设计书 157）
          h('button', { class: 'btn', onclick: () => UI.showSettings(() => game.paused && UI.showPause()) }, '设置'),
          h('button', { class: 'btn danger', onclick: () => (b.level.tower ? UI.confirm('放弃这趟挑战吗？门票不退，什么都得不到。', () => game.quitBattle()) : game.quitBattle()) }, b.level.tower ? '放弃挑战' : '放弃本关')
        )
      )
    );
  };

  // ================= 一键升级卡（设计书 161） =================
  // 结算界面里的"现在最划算的升级"：点一下就买，买完立刻换成下一条，直到钱花完。把"赚钱 → 变强 → 再打一关"之间的路缩到一次点击
  UI.quickUpgradeEl = function (onBought) {
    const wrap = h('div', { class: 'quick-up' });
    const render = () => {
      const info = P.quickUpgradeInfo(game.save);
      wrap.innerHTML = '';
      if (!info) {
        wrap.appendChild(h('div', { class: 'hint' }, '基础强化已经全部升满，去商店看看更高级的东西吧。'));
        return;
      }
      const costEls = [];
      for (const k of ['copper', 'silver', 'gold']) if (info.cost[k]) costEls.push(h('b', { class: 'qu-cost' }, info.cost[k], ' ', coinIcon(k)));
      const lv = info.from === null ? null : h('span', { class: 'qu-lv' }, `Lv ${info.from} → Lv ${info.to}`);
      const pct = Math.max(0.1, Math.round(info.gain * 1000) / 10);
      wrap.appendChild(h('div', { class: 'qu-title' }, icoEl('wrench'), '最划算的升级'));
      wrap.appendChild(
        h(
          'div',
          { class: 'qu-row' },
          h('div', { class: 'qu-what' }, h('span', { class: 'qu-name' }, info.name), lv, h('span', { class: 'qu-gain' }, `综合提升约 ${pct}%`)),
          h('div', { class: 'qu-buy' }, costEls, info.afford ? h('button', { class: 'btn primary small', onclick: () => {
            if (!P.applyQuickUpgrade(game.save, info.key)) return sfx('error');
            sfx('buy');
            game.persist();
            if (onBought) onBought();
            render();
          } }, '一键升级') : h('span', { class: 'hint' }, `再攒 ${Math.ceil(info.need)} 铜币就能升级`))
        )
      );
    };
    render();
    return wrap;
  };

  // ================= 结算（设计书 200：苹果 HIG 取向的重做） =================
  // 层级：大结果（星星）→ 本场数据四张卡 → 奖励（滚动计数）→ 最划算的升级 → 通知（最多 3 条，其余折叠）；底部一个主按钮
  const icoEl = (name, size) => (TD.icons && TD.icons.svg(name, size)) || h('span', null);
  const reduceMotionOn = () => !!(TD.reduceMotionOn && TD.reduceMotionOn());

  // 数字滚动计数：减少动效时直接给最终值
  function countUp(el, target, delayMs) {
    el.textContent = String(target);
    if (reduceMotionOn() || !target || typeof requestAnimationFrame === 'undefined') return;
    el.textContent = '0';
    const dur = Math.min(1100, 500 + target * 0.6);
    let t0 = null;
    const tick = (now) => {
      if (t0 === null) t0 = now + (delayMs || 0);
      else if (!el.isConnected) return;
      const p = Math.max(0, (now - t0) / dur);
      el.textContent = String(TD.resultView.countValue(target, p));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function noteEl(x) {
    return h('div', { class: 'note ' + x.kind }, icoEl(x.icon), h('span', { class: 'note-text' }, (x.parts || [x.text]).map((p) => h('span', null, p))));
  }

  // 胜利宝箱（设计书 203）：3 张扣着的卡，翻 1 张；onDone 在翻开后调用
  UI.chestEl = function (onDone) {
    const s = game.save;
    const chest = TD.chest && TD.chest.pending(s);
    if (!chest) return null;
    const hint = h('div', { class: 'chest-hint' }, '翻开一张，拿走里面的奖励');
    const cardIcon = (cd) => {
      if (cd.kind === 'item' && TD.sprites.iconCanvas) {
        const c = TD.sprites.iconCanvas(cd.id, 72);
        c.className = 'cc-art';
        c.style.width = c.style.height = ''; // 尺寸交给样式（46 / 34 像素）
        return c;
      }
      return h('span', { class: 'cc-coin' }, coinIcon(cd.kind === 'silver' ? 'silver' : 'copper'));
    };
    const cards = chest.cards.map((cd, i) =>
      h('button', { class: 'chest-card', type: 'button', style: { '--i': i }, onclick: () => pick(i) }, h('span', { class: 'cc-back' }, icoEl('gift')), h('span', { class: 'cc-face' }))
    );
    const wrap = h('div', { class: 'chest' }, h('div', { class: 'chest-head' }, icoEl('gift'), h('b', null, '胜利宝箱')), hint, h('div', { class: 'chest-cards' }, cards));
    let done = false;
    function pick(i) {
      if (done) return;
      const r = TD.chest.open(s, i);
      if (!r) return;
      done = true;
      game.persist();
      sfx('cardFlip');
      setTimeout(() => sfx(r.card.kind === 'silver' ? 'cardSilver' : 'coin'), 260);
      r.cards.forEach((cd, j) => {
        const el = cards[j];
        el.disabled = true;
        el.querySelector('.cc-face').append(cardIcon(cd), h('span', { class: 'cc-label' }, TD.chest.label(cd)));
        el.classList.add('flipped', j === i ? 'chosen' : 'other', cd.kind);
      });
      hint.textContent = `获得 ${TD.chest.label(r.card)}`;
      hint.classList.add('got');
      if (onDone) onDone(r);
    }
    wrap.autoPick = () => {
      if (!done && TD.chest.pending(s)) pick(Math.floor(Math.random() * 3));
    };
    return wrap;
  };

  UI.showChestModal = function () {
    const box = UI.chestEl(() => btn.classList.add('primary'));
    if (!box) return;
    const btn = h('button', { class: 'btn', onclick: () => (box.autoPick(), UI.closeModal(), UI.showMap(UI.mapChapter)) }, '好的');
    modal(h('div', { class: 'result win rs-chest-only' }, box, h('div', { class: 'modal-buttons' }, btn)), { cls: 'rs-modal' });
  };

  UI.showResult = function (battle, reward) {
    const res = battle.result;
    const n = battle.levelNo;
    const win = res.win;
    const RV = TD.resultView;

    // 1. 大结果
    const hero = h(
      'div',
      { class: 'rs-hero' },
      win ? h('div', { class: 'rs-stars' }, RV.starFlags(res.stars).map((on, i) => h('span', { class: 'rs-star' + (on ? ' on' : ''), style: { '--i': i } }, icoEl('star')))) : h('div', { class: 'rs-badge' }, icoEl('shield')),
      h('h2', { class: 'result-title' }, win ? '守城成功！' : '这关还需要准备'),
      h('div', { class: 'rs-sub' }, win ? `第 ${n} 关 · ${battle.level.name}` : '先强化一下，下一次会更稳')
    );

    // 2. 本场数据
    const rec = (c) => c.id === 'time' && reward.newBest; // 最快通关新纪录（设计书 212）
    if (reward.newBest) setTimeout(() => sfx('record'), 700);
    const stats = h('div', { class: 'rs-stats' }, RV.statCards(res, battle.totalWaves).map((c) => h('div', { class: 'rs-stat ' + c.id + (rec(c) ? ' record' : '') }, h('b', null, c.value), h('span', null, rec(c) ? '新纪录！' : c.label))));

    // 3. 奖励
    const totalNum = h('span', { class: 'rs-total-num' });
    countUp(totalNum, reward.copper, 350);
    const rewardBox = h(
      'div',
      { class: 'rs-reward' },
      h(
        'div',
        { class: 'rs-reward-head' },
        h('span', { class: 'rs-reward-label' }, '本关奖励'),
        h('b', { class: 'rs-total' }, totalNum, ' ', coinIcon('copper'), reward.silver ? h('span', { class: 'rs-total-more' }, reward.silver, ' ', coinIcon('silver')) : null, reward.gold ? h('span', { class: 'rs-total-more' }, reward.gold, ' ', coinIcon('gold')) : null)
      ),
      h('div', { class: 'rs-reward-rows' }, RV.rewardRows(reward, res, win).map((r) => h('div', { class: 'reward-row' }, h('span', null, r.label), h('b', null, r.value, r.coin ? [' ', coinIcon(r.coin)] : null))))
    );

    // 4. 通知：成就 / 解锁 / 援军 / 其他 / 补给，最多展开 3 条，其余折叠成"还有 N 条"
    const list = [];
    for (const a of reward.achievements || []) list.push({ kind: 'achieve', icon: 'trophy', text: `达成成就「${a.name}」：${a.desc}（+${P.costText(a.reward)}）` });
    for (const x of reward.unlocks) list.push({ kind: 'unlock', icon: 'unlock', text: x });
    for (const x of reward.notes.filter((s) => !s.includes('失败'))) list.push(x.startsWith('援军') ? { kind: 'rally', icon: 'horn', text: x } : { kind: 'note', icon: 'spark', text: x });
    if (res.supplies && res.supplies.length) list.push({ kind: 'supply', icon: 'box', parts: ['本关补给：', ...res.supplies.flatMap((x, i) => (i ? ['、', D.supplies[x].name] : [D.supplies[x].name]))] });
    if (res.supplySets && res.supplySets.length) list.push({ kind: 'supply', icon: 'sparkles', parts: ['本关羁绊：', ...res.supplySets.flatMap((x, i) => { const st = D.supplySets.find((o) => o.id === x); const nm = st ? st.name : x; return i ? ['、', nm] : [nm]; })] });
    const fold = RV.foldNotes(list);
    let notes = null;
    if (list.length) {
      notes = h('div', { class: 'rs-notes' }, fold.shown.map(noteEl));
      if (fold.hidden.length) {
        const more = h('div', { class: 'rs-more-list', hidden: true }, fold.hidden.map(noteEl));
        const label = `还有 ${fold.hidden.length} 条`;
        const btn = h('button', { class: 'rs-more', type: 'button', 'aria-expanded': 'false' }, label);
        btn.addEventListener('click', () => {
          const open = more.hidden;
          more.hidden = !open;
          btn.setAttribute('aria-expanded', String(open));
          btn.textContent = open ? '收起' : label;
        });
        notes.append(more, btn);
      }
    }

    // 失败：推荐强化放在最前面，做成醒目的卡片
    let tips = null;
    if (!win) {
      const sug = P.suggestions(game.save, n);
      tips = h('div', { class: 'suggest rs-suggest' }, h('h3', null, icoEl('bulb'), '推荐强化'), sug.map((x) => h('div', { class: 'note' + (x.afford ? ' afford' : '') }, icoEl(x.afford ? 'check' : 'dot'), h('span', { class: 'note-text' }, x.text))));
    }

    // 底部操作栏：只有一个主按钮（有下一关就是"下一关"，否则是"再来一次"）
    const hasNext = win && D.levels[n + 1];
    // 没翻宝箱就离开：随机替你翻一张（奖励不会丢）
    const chestBox = win ? UI.chestEl() : null;
    const leave = (fn) => () => {
      if (chestBox) chestBox.autoPick();
      UI.closeModal();
      fn();
    };
    const btnMap = h('button', { class: 'btn', onclick: leave(() => UI.showMap(D.chapterOf(n).id)) }, '地图');
    const btnShop = h('button', { class: 'btn' + (!win && game.save.stats.wins < 3 ? ' pulse' : ''), onclick: leave(() => UI.showShop(hasNext ? n + 1 : n, win && game.save.stats.wins >= 3 ? 'loadout' : 'attrs')) }, '去商店');
    const btnRetry = h('button', { class: 'btn' + (hasNext ? '' : ' primary'), onclick: leave(() => game.startBattle(n)) }, '再来一次');
    const btnNext = hasNext ? h('button', { class: 'btn primary', onclick: leave(() => (UI.showMap(D.chapterOf(n + 1).id), UI.showPreview(n + 1))) }, '下一关 ›') : null;

    const body = h('div', { class: 'result ' + (win ? 'win' : 'lose') + (reduceMotionOn() ? ' still' : '') }, hero, stats, tips, chestBox, rewardBox, UI.quickUpgradeEl(), notes, UI.reportEl(res, !win), h('div', { class: 'modal-buttons' }, btnMap, btnShop, btnRetry, btnNext));
    modal(body, { cls: 'result-modal rs-modal' });
  };
})((globalThis.TD = globalThis.TD || {}));
