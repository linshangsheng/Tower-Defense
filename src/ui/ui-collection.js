// 界面：无尽 / 每日、战斗报告、成就、图鉴（从 ui.js 拆出，设计书 24、25、32）
(function (TD) {
  'use strict';

  const D = TD.data;
  const P = TD.progression;
  const C = TD.config;
  const UI = TD.ui;
  const _ = UI._;
  const { h, modal, sfx, clear, coinIcon, costEl, starsEl, currencyBar } = _;
  const G = () => _.game;
  const R = () => _.root;

  // ================= 无尽模式与每日挑战（设计书 25 章） =================
  UI.startEndless = function () {
    const s = G().save;
    const levelDef = TD.modes.buildEndless(s, (Date.now() & 0xffffff) + 99);
    G().startBattle('endless', { kind: 'endless', levelDef, stage: levelDef.stage });
  };

  UI.showEndless = function () {
    const s = G().save;
    const e = s.endless || { best: 0, runs: 0 };
    modal(
      h(
        'div',
        { class: 'preview' },
        h('div', { class: 'preview-head' }, h('h2', null, '♾ 无尽模式'), h('span', { class: 'tag' }, `纪录 ${e.best} 波`)),
        h(
          'ul',
          { class: 'mode-rules' },
          h('li', null, '怪物从已解锁的章节里随机出现，一波比一波强。'),
          h('li', null, '每 5 波一个小 Boss，每 10 波一个大 Boss；每 3 波一次战场补给。'),
          h('li', null, '城墙被攻破时结束。每清完一波 15 铜；刷新纪录时，每多 5 波奖励 1 银。'),
          h('li', null, '到达第 30 波可以解锁成就「永不陷落」（1 金）。'),
          h('li', null, '坚持 10 波以上，结束时可以翻开胜利宝箱；补给时也可能出现契约卡。')
        ),
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '返回'), h('button', { class: 'btn', onclick: () => UI.showShop(null, 'loadout') }, '配装'), h('button', { class: 'btn primary big', onclick: () => (UI.closeModal(), UI.startEndless()) }, '开始'))
      ),
      { closeOnBack: true, cls: 'wide' }
    );
  };

  // ================= 九层妖塔（设计书 74） =================
  const inTowerBattle = () => !!(G().battle && G().battle.mode && G().battle.mode.kind === 'tower');

  // 开始（或继续）当前这一层的战斗
  UI.startTowerFloor = function () {
    const s = G().save;
    const run = s.towerRun;
    if (!run) return;
    const levelDef = TD.modes.buildTower(s, run.floor);
    G().persist();
    G().startBattle('tower', { kind: 'tower', levelDef, stage: levelDef.stage });
  };

  UI.showTower = function () {
    const s = G().save;
    const run = TD.modes.towerRunState(s, inTowerBattle());
    if (run && run.state === 'choose') return UI.showTowerChoice({ floor: run.floor, reward: TD.modes.towerReward(run.floor) }, true);
    const t = s.tower || { best: 0, runs: 0, diamonds: 0 };
    // 还没有小镇朋友（没通关过任何 Boss）时没有妖王可用，这部分名额换成小妖（和 buildTower 一致）
    const hasBoss = TD.modes.towerBossList(s).length > 0;
    const cnt = (k) => {
      const c = TD.modes.towerCounts(k);
      return hasBoss ? c : { boss: 0, minion: c.total, total: c.total, share: 0 };
    };
    const rows = [];
    for (let k = 1; k <= D.tower.floors; k++) rows.push(h('tr', { class: t.best >= k ? 'done' : '' }, h('td', null, `第 ${k} 层`), h('td', null, `${cnt(k).boss} 妖王 + ${cnt(k).minion} 小妖`, h('span', { class: 'hint' }, `　妖王占 ${Math.round(cnt(k).share * 100)}% · 强度 ×${TD.modes.towerMult(k)}`)), h('td', null, coinIcon('diamond'), ' ', TD.modes.towerReward(k))));
    const canStart = TD.modes.towerCanStart(s);
    modal(
      h(
        'div',
        { class: 'preview tower' },
        h('div', { class: 'preview-head' }, h('h2', null, '🏯 九层妖塔'), h('span', { class: 'tag' }, `最高 ${t.best} 层 · 累计 ${t.diamonds} 钻`)),
        h('table', { class: 'tower-table' }, h('thead', null, h('tr', null, h('th', null, '层'), h('th', null, '怪物'), h('th', null, '在这里领取'))), h('tbody', null, rows)),
        h(
          'ul',
          { class: 'mode-rules' },
          h('li', null, `每次挑战花 ${P.costText(D.tower.fee)}。`),
          h('li', null, '怪物同时大量涌来，打怪没有任何收益；只有"过关"才有钻石。钻石只能在这里获得。越往上，妖王的比例越高：第 1 层 10%，第 9 层 50%。妖王的血量和关卡里的大 Boss 一样厚。'),
          h('li', null, '每过一层可以领取这一层的钻石离开，或者继续往上：再过一层，钻石翻倍；失败了，什么都没有。'),
          h('li', null, `第 N 层所有怪物的属性（血量、攻城伤害、护甲）是第 1 层的 N 倍，第 9 层是第 1 层的 9 倍；城墙的血量接着上一层，不会恢复（只有修缮、补给卡、道具和技能能回血）。`),
          h('li', null, `难度按你通关的最高关卡折算（最高按第 70 关）；每一层补给 2 次；中途退出或刷新页面算失败。`)
        ),
        canStart ? null : h('div', { class: 'hint warn' }, s.towerRun ? '还有一趟挑战没有结算。' : `需要 ${P.costText(D.tower.fee)}（先去商店的汇兑所把银币换成金币）。`),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: UI.closeModal }, '返回'),
          h('button', { class: 'btn', onclick: () => UI.showShop(null, 'loadout') }, '配装'),
          h(
            'button',
            {
              class: 'btn primary big',
              disabled: canStart ? null : true,
              onclick: () => {
                if (!TD.modes.towerStart(G().save)) return sfx('error');
                sfx('buy');
                UI.closeModal();
                UI.startTowerFloor();
              },
            },
            `开始挑战（${P.costText(D.tower.fee)}）`
          )
        )
      ),
      { closeOnBack: true, cls: 'wide' }
    );
  };

  // 过了一层：领钻石走人，还是继续往上
  UI.showTowerChoice = function (info, fromReopen) {
    const s = G().save;
    const k = info.floor;
    const next = k + 1;
    G().persist();
    modal(
      h(
        'div',
        { class: 'result win tower-choice' },
        h('h2', { class: 'result-title' }, `第 ${k} 层通过！`),
        h('div', { class: 'hint' }, fromReopen ? '上次爬到这里还没有领取。' : `打败了这一层的全部妖怪。`),
        h('div', { class: 'hint warn' }, `城墙还剩 ${Math.round(((s.towerRun && s.towerRun.wallRatio) || 1) * 100)}% 的血量：继续往上的话，下一层就从这个血量开始，不会恢复。`),
        h(
          'div',
          { class: 'tower-options' },
          h('button', { class: 'btn big', onclick: () => {
            const n = TD.modes.towerCashOut(s);
            sfx('coin');
            G().persist();
            UI.closeModal();
            UI.showTowerResult({ win: true, floor: k, reward: n, cashed: true });
          } }, h('div', null, `领取 ${info.reward} `, coinIcon('diamond')), h('small', null, '到此为止，落袋为安')),
          h('button', { class: 'btn primary big', onclick: () => {
            if (!TD.modes.towerContinue(s)) return sfx('error');
            sfx('click');
            UI.closeModal();
            UI.startTowerFloor();
          } }, h('div', null, `继续挑战第 ${next} 层`), h('small', null, `成功得 ${TD.modes.towerReward(next)} 钻；失败什么都没有`))
        )
      ),
      { cls: 'result-modal' }
    );
  };

  // 妖塔结算：失败（什么都没有）或者通过第 9 层 / 领取之后
  UI.showTowerResult = function (out) {
    const s = G().save;
    const t = s.tower || { best: 0 };
    const title = out.win ? (out.floor >= D.tower.floors ? '九层通关！妖塔被你征服了！' : `平安离开：爬到第 ${out.floor} 层`) : '挑战失败…';
    modal(
      h(
        'div',
        { class: 'result ' + (out.win ? 'win' : 'lose') },
        h('h2', { class: 'result-title' }, title),
        out.win ? h('div', { class: 'reward-box' }, h('div', { class: 'reward-row total' }, h('span', null, '获得'), h('b', null, out.reward, ' ', coinIcon('diamond')))) : h('div', { class: 'hint' }, `倒在了第 ${out.floor || 1} 层，什么都没有得到。门票不退。`),
        h('div', { class: 'hint' }, `最高记录：第 ${t.best} 层 · 钻石 ${s.diamond || 0} 颗`),
        ...(out.achievements || []).map((a) => h('div', { class: 'note achieve' }, `🏆 达成成就「${a.name}」：${a.desc}（+${P.costText(a.reward)}）`)),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: () => (UI.closeModal(), G().battle = null, G().renderer.battle = null, UI.showMap()) }, '地图'),
          h('button', { class: 'btn', onclick: () => (UI.closeModal(), G().battle = null, G().renderer.battle = null, UI.showShop(null, 'attrs')) }, '去商店'),
          h('button', { class: 'btn primary', onclick: () => (UI.closeModal(), G().battle = null, G().renderer.battle = null, UI.showMap(), UI.showTower()) }, '再来一次')
        )
      ),
      { cls: 'result-modal' }
    );
  };

  UI.showDaily = function () {
    const s = G().save;
    const info = TD.modes.dailyInfo(s);
    const r = TD.modes.dailyRules[info.rule];
    const lvl = D.levels[info.level];
    modal(
      h(
        'div',
        { class: 'preview' },
        h('div', { class: 'preview-head' }, h('h2', null, `📅 每日挑战 · ${info.key}`), info.done ? h('span', { class: 'tag' }, '今日已完成') : null),
        h('p', { class: 'daily-level' }, `第 ${info.level} 关 · ${lvl.name}（${D.levelTypeNames[lvl.type]}）`),
        h('div', { class: 'daily-rule' }, h('b', null, `今日规则「${r.name}」`), h('span', null, r.desc)),
        h('p', { class: 'hint' }, '每天第一次通过奖励 3 银，可以反复挑战。不影响关卡的星级记录。'),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: UI.closeModal }, '返回'),
          h('button', { class: 'btn', onclick: () => UI.showShop(null, 'loadout') }, '配装'),
          h('button', { class: 'btn primary big', onclick: () => (UI.closeModal(), G().startBattle(info.level, { kind: 'daily', levelDef: TD.modes.buildDaily(info), stage: info.level, info })) }, '开始挑战')
        )
      ),
      { closeOnBack: true, cls: 'wide' }
    );
  };

  // ================= 契约试炼（设计书 217） =================
  UI.showTrial = function () {
    const s = G().save;
    const info = TD.modes.trialInfo(s);
    const lvl = D.levels[info.level];
    const sup = D.supplies[info.boon];
    const R = TD.modes.trialReward;
    modal(
      h(
        'div',
        { class: 'preview trial' },
        h('div', { class: 'preview-head' }, h('h2', null, '🔥 契约试炼 · 本周'), info.done ? h('span', { class: 'tag' }, '本周已完成') : null),
        h('p', { class: 'daily-level' }, `第 ${info.level} 关 · ${lvl.name}（${D.levelTypeNames[lvl.type]}）`),
        h('div', { class: 'trial-row' }, info.curses.map((c) => h('div', { class: 'trial-curse' }, h('b', null, D.pactCurses[c].name), h('span', null, D.pactCurses[c].desc))), h('div', { class: 'trial-curse' }, h('b', null, '试炼'), h('span', null, `所有怪物血量再 +${Math.round(TD.modes.trialHp * 100)}%`))),
        h('div', { class: 'trial-boon' }, h('b', null, `开局获得「${sup.name}」`), h('span', null, sup.desc)),
        h('p', { class: 'hint' }, `每周第一次通过奖励 ${R.gold} 金 + ${R.silver} 银，可以反复挑战。每周一换一关。不影响关卡的星级记录。`),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: UI.closeModal }, '返回'),
          h('button', { class: 'btn', onclick: () => UI.showShop(null, 'loadout') }, '配装'),
          h('button', { class: 'btn primary big', onclick: () => (UI.closeModal(), G().startBattle(info.level, { kind: 'trial', levelDef: TD.modes.buildTrial(info), stage: info.level, info })) }, '开始试炼')
        )
      ),
      { closeOnBack: true, cls: 'wide' }
    );
  };

  // ================= 战斗报告（设计书 32） =================
  const SOURCE_NAMES = { weak: '破绽一击', merc: '雇佣兵', buddy: '助战伙伴', weapon: '武器', splash: '溅射', chain: '闪电跳跃', arrowRain: '箭雨', ultimate: '万箭天降', thunder: '雷霆一击', pierce: '贯穿光矢', vortex: '引力漩涡', firewall: '烈焰之墙', procLightning: '雷鸣', procFrost: '霜爆', procFireball: '火球', procSpirit: '灵箭', procWave: '剑气', spikeTrap: '尖刺陷阱', firecracker: '鞭炮', chainScroll: '连锁闪电符', poison: '中毒', earthSpike: '地刺符', thunderStorm: '雷暴符', stormCall: '风暴召唤', dragonBreath: '龙息', godWrath: '天罚', burn: '灼烧', thorns: '荆棘', bomb: '小炸弹', zap: '雷鸣箭袋', firefly: '萤火虫' };
  UI.reportEl = function (res, open) {
    const rp = res && res.report;
    if (!rp) return null;
    const pct = (x) => Math.round(x * 100) + '%';
    const bar = (label, v, total, cls) =>
      h('div', { class: 'rep-row' }, h('span', { class: 'rep-label' }, label), h('div', { class: 'rep-bar' }, h('div', { class: 'rep-fill ' + (cls || ''), style: { width: (total ? (v / total) * 100 : 0).toFixed(1) + '%' } })), h('span', { class: 'rep-val' }, total ? pct(v / total) : '—'));
    const parts = [];
    // 1. 伤害来源
    const src = Object.entries(rp.bySource).sort((a, b) => b[1] - a[1]);
    const dealt = src.reduce((a, [, v]) => a + v, 0);
    if (dealt > 0) parts.push(h('h4', null, `伤害来源（共 ${Math.round(dealt)}）`), src.map(([k, v]) => bar(SOURCE_NAMES[k] || k, v, dealt)));
    // 2. 被挡掉的伤害
    const tips = [];
    const blocked = (kind) => (rp.raw[kind] > 0 ? 1 - rp.real[kind] / rp.raw[kind] : 0);
    const bp = blocked('phys');
    const bm = blocked('magic');
    const rows = [];
    if (rp.raw.phys > 0) rows.push(bar('物理被挡', bp, 1, 'block'));
    if (rp.raw.magic > 0) rows.push(bar('魔法被挡', bm, 1, 'block'));
    if (rows.length) parts.push(h('h4', null, '被护甲 / 魔抗挡掉的伤害'), rows);
    if (rp.raw.phys > rp.raw.magic * 0.3 && bp > 0.3) tips.push(`物理伤害有 ${pct(bp)} 被护甲、木盾或灵体挡掉了：试试魔法杖、回旋镖或「穿甲」。`);
    if (rp.raw.magic > rp.raw.phys * 0.3 && bm > 0.3) tips.push(`魔法伤害有 ${pct(bm)} 被魔抗挡掉了：熔岩怪物不怕魔法，换物理武器（火炮、连发弩）。`);
    // 3. 城墙伤害来源
    const wall = Object.entries(rp.wallBy).sort((a, b) => b[1] - a[1]);
    const wt = wall.reduce((a, [, v]) => a + v, 0);
    if (wt > 0) {
      const name = (k) => (k === 'boss' ? 'Boss 技能' : D.monsters[k] ? D.monsters[k].name : k);
      parts.push(h('h4', null, `城墙伤害来源（共 ${Math.round(wt)}）`), wall.slice(0, 3).map(([k, v]) => bar(name(k), v, wt, 'wall')));
      const [topK, topV] = wall[0];
      // 只对有特殊机制的怪给提示（普通小怪的说明没有参考价值）
      if (topK !== 'boss' && D.monsters[topK] && topV / wt >= 0.3 && D.monsterTags(D.monsters[topK]).length) tips.push(`城墙伤害最多来自「${name(topK)}」：${D.monsters[topK].desc}`);
    }
    if (!parts.length) return null;
    const ico = (name) => (TD.icons && TD.icons.svg(name)) || '';
    const chip = (name, text) => h('span', { class: 'rep-chip' }, ico(name), text);
    const chips = [];
    if (res.bestStreak >= 5) chips.push(chip('flame', `最高连击 ${res.bestStreak}`));
    if (res.drops > 0) chips.push(chip('sparkles', `拾取光球 ${res.drops}`));
    if (res.elites > 0) chips.push(chip('crown', `击败精英 ${res.elites}`));
    if (res.treasures > 0) chips.push(chip('gift', `抓住宝箱怪 ${res.treasures}`));
    if (res.mercDeployed > 0) chips.push(chip('swords', `雇佣兵 ${res.mercDeployed}（阵亡 ${res.mercDeaths}）`));
    return h('details', { class: 'report', open: open ? true : null }, h('summary', null, ico('chart'), '战斗报告'), chips.length ? h('div', { class: 'rep-chips' }, chips) : null, parts, tips.map((t) => h('div', { class: 'note rep-tip' }, ico('bulb'), t)));
  };

  UI.showModeResult = function (battle, reward) {
    const res = battle.result;
    const endless = battle.mode.kind === 'endless';
    const title = endless
      ? reward.waves > 0
        ? `坚持了 ${reward.waves} 波！`
        : '城墙被攻破了…'
      : res.win
      ? '挑战成功！'
      : '挑战失败…';
    const rows = [h('div', { class: 'reward-row total' }, h('span', null, '获得'), h('b', null, reward.copper, ' ', coinIcon('copper'), reward.silver ? [' ', reward.silver, ' ', coinIcon('silver')] : null))];
    const notes = reward.notes.map((x) => h('div', { class: 'note' }, '✦ ' + x));
    for (const a of reward.achievements || []) notes.push(h('div', { class: 'note achieve' }, `🏆 达成成就「${a.name}」：${a.desc}（+${P.costText(a.reward)}）`));
    let chestBox = null;
    const pick = () => chestBox && chestBox.autoPick(); // 没翻就离开：随机翻一张
    modal(
      h(
        'div',
        { class: 'result ' + (endless || res.win ? 'win' : 'lose') },
        h('h2', { class: 'result-title' }, title),
        endless ? h('div', { class: 'hint' }, `个人纪录：${(G().save.endless || {}).best} 波 · 击败 ${res.kills} 只`) : h('div', { class: 'hint' }, `击败 ${res.kills} 只`),
        res.mercDeployed > 0 ? h('div', { class: 'hint' }, `雇佣兵：雇佣 ${res.mercDeployed} · 阵亡 ${res.mercDeaths} · 击杀 ${res.mercKills}`) : null,
        h('div', { class: 'reward-box' }, rows),
        (chestBox = endless && reward.chest ? UI.chestEl() : null),
        notes,
        UI.reportEl(res, false),
        h(
          'div',
          { class: 'modal-buttons' },
          h('button', { class: 'btn', onclick: () => (pick(), UI.closeModal(), G().battle = null, G().renderer.battle = null, UI.showMap()) }, '地图'),
          h('button', { class: 'btn', onclick: () => (pick(), UI.closeModal(), G().battle = null, G().renderer.battle = null, UI.showShop(null, 'attrs')) }, '去商店'),
          h('button', { class: 'btn primary', onclick: () => (pick(), UI.closeModal(), endless ? UI.startEndless() : G().startBattle(battle.levelNo, battle.mode)) }, '再来一次')
        )
      ),
      { cls: 'result-modal' }
    );
  };

  // ================= 成就与图鉴（设计书 24 章） =================
  UI.announce = function (list) {
    (list || []).forEach((a, i) => setTimeout(() => UI.toast(`🏆 达成成就「${a.name}」+${P.costText(a.reward)}`, 'achieve', 2600), i * 900));
  };

  // 图鉴 / 成就页的小工具：SVG 构造、折叠状态、搜索状态（只在本次游戏会话里记着）
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const k of Object.keys(attrs || {})) el.setAttribute(k, attrs[k]);
    for (const k of kids) k && el.appendChild(k);
    return el;
  }
  const cxCollapsed = {};
  let cxBest = null; // 图鉴当前的搜索词 / 类型 / 章节（每次打开图鉴重置）

  // 守城档案（设计书 46）
  function recordsEl(s) {
    const st = s.stats;
    const lv = Object.keys(D.levels);
    const kt = st.killsByType || {};
    const fav = Object.keys(kt).sort((a, b) => kt[b] - kt[a])[0];
    const tile = (label, value, extra) => h('div', { class: 'rec-tile' }, extra || null, h('b', null, value), h('span', null, label));
    const count = (fn) => lv.filter((n) => fn(s.levels[n] || {})).length;
    const groups = [
      ['战斗', [tile('战斗次数', st.battles), tile('胜利次数', st.wins), tile('胜率', st.battles ? Math.round((st.wins / st.battles) * 100) + '%' : '—'), tile('最高连击', st.bestStreak || 0)]],
      [
        '怪物',
        [
          tile('累计击败', st.kills),
          fav ? tile(`击败最多：${D.monsters[fav].name}`, kt[fav], TD.sprites.portrait(fav, 40)) : tile('击败最多', '—'),
          tile('遇见的怪物', `${P.testMode(s) ? Object.keys(D.monsters).filter((t) => !D.monsters[t].towerOf).length : Object.keys(s.seenMonsters || {}).length} 种`),
        ],
      ],
      ['操作', [tile('打断 Boss', st.interrupts || 0), tile('提前召唤', st.earlyCalls || 0), tile('选择补给', st.supplies || 0), tile('技能协同', st.combos || 0)]],
      ['技巧', [tile('完美防守', st.perfectWaves || 0), tile('最长完美连击', st.bestPerfectStreak || 0), tile('点中弱点', st.weakHits || 0), tile('打断蓄力', st.rageBreaks || 0), tile('完成今日任务', st.questsDone || 0)]],
      [
        '收集',
        [
          tile('星星', `${lv.reduce((a, n) => a + ((s.levels[n] || {}).stars || 0), 0)} / ${lv.length * 3}`),
          tile('王冠', `${count((r) => r.crown)} / ${lv.length}`),
          tile('关卡任务', `${count((r) => r.mission)} / ${lv.filter((n) => D.missionFor(+n)).length}`),
          tile('闪电通关', `${count((r) => r.bolt)} / ${Object.keys(D.parTimes || {}).length}`),
          tile('成就', `${D.achievements.filter((a) => (s.achievements || {})[a.id]).length} / ${D.achievements.length}`),
          tile('日记', `${D.storyOrder.filter((k) => (s.story || {})[k] === 'read').length} / ${D.storyOrder.length}`),
          tile('角色', `${D.outfits.filter((o) => P.outfitOwned(s, o.id)).length} / ${D.outfits.length}`),
          tile('小镇邻居', `${D.town.filter((f) => P.isCleared(s, f.level)).length} / ${D.town.length}`),
        ],
      ],
      ['挑战', [tile('无尽最高', `${(s.endless || {}).best || 0} 波`), tile('每日挑战', `${Object.keys(s.daily || {}).length} 天`)]],
    ];
    // 补给羁绊图鉴（设计书 207）：发现过的亮起来，没发现的也写出两张卡，告诉玩家怎么凑
    const found = st.setsFound || {};
    const sets = D.supplySets || [];
    const setChips = sets.map((x) =>
      h('div', { class: 'set-chip' + (found[x.id] ? ' found' : ''), title: x.desc }, h('b', null, found[x.id] ? x.name : '？？？'), h('span', null, x.cards.map((c) => D.supplies[c].name).join(' + ')))
    );
    return h('div', { class: 'records' }, groups.map(([title, tiles]) => [h('h4', null, title), h('div', { class: 'rec-row' }, tiles)]), sets.length ? [h('h4', null, `补给羁绊 ${sets.filter((x) => found[x.id]).length} / ${sets.length}`), h('div', { class: 'set-grid' }, setChips)] : null);
  }

  UI.showAchievements = function (tab) {
    const s = G().save;
    const all = D.achievements;
    const tabs = h(
      'div',
      { class: 'ach-tabs' },
      h('button', { class: 'btn small' + (tab === 'records' ? '' : ' primary'), onclick: () => UI.showAchievements() }, '🏆 成就'),
      h('button', { class: 'btn small' + (tab === 'records' ? ' primary' : ''), onclick: () => UI.showAchievements('records') }, '📜 守城档案')
    );
    if (tab === 'records') {
      modal(h('div', null, tabs, h('h2', null, '守城档案'), recordsEl(s), h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '关闭'))), { cls: 'wide', closeOnBack: true });
      return;
    }
    const doneMap = s.achievements || {};
    const X = TD.codex;
    const ov = X.overall(all, doneMap);
    const groups = X.groupAchievements(all, doneMap);
    const R0 = 34;
    const C0 = 2 * Math.PI * R0;
    const ring = svgEl('svg', { class: 'cx-ring', viewBox: '0 0 80 80', role: 'img', 'aria-label': `${ov.pct}%` }, svgEl('circle', { class: 'cx-ring-bg', cx: 40, cy: 40, r: R0 }), svgEl('circle', { class: 'cx-ring-fg', cx: 40, cy: 40, r: R0, 'stroke-dasharray': C0.toFixed(2), 'stroke-dashoffset': X.ringOffset(C0, ov.ratio).toFixed(2), transform: 'rotate(-90 40 40)' }));
    const card = (a) => {
      const pr = X.achProgress(a, s, doneMap);
      const ok = pr.done;
      return h(
        'div',
        { class: 'ach cx-ach' + (ok ? ' done' : '') },
        h('div', { class: 'cx-ach-icon' }, TD.icons.svg(ok ? 'trophy' : 'lock')),
        h(
          'div',
          { class: 'ach-main' },
          h('b', null, a.name),
          h('span', null, a.desc),
          pr.tracked ? h('div', { class: 'cx-bar-row' }, h('div', { class: 'cx-bar' }, h('i', { style: { width: Math.round(pr.ratio * 100) + '%' } })), h('span', { class: 'cx-num' }, `${pr.cur.toLocaleString('en-US')} / ${pr.target.toLocaleString('en-US')}`)) : h('div', { class: 'cx-state' }, ok ? '已完成' : '未完成')
        ),
        h('div', { class: 'ach-reward' }, P.costText(a.reward))
      );
    };
    const section = (g) => {
      const body = h('div', { class: 'ach-grid cx-grid' }, g.items.map(card));
      const sec = h('section', { class: 'cx-group' + (cxCollapsed[g.key] ? ' collapsed' : '') });
      const head = h(
        'button',
        {
          class: 'cx-group-head',
          'aria-expanded': cxCollapsed[g.key] ? 'false' : 'true',
          onclick: () => {
            cxCollapsed[g.key] = !cxCollapsed[g.key];
            sec.classList.toggle('collapsed', !!cxCollapsed[g.key]);
            head.setAttribute('aria-expanded', cxCollapsed[g.key] ? 'false' : 'true');
            sfx('click');
          },
        },
        svgEl('svg', { class: 'cx-chev', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: 'M9 6l6 6-6 6' })),
        h('span', { class: 'cx-group-name' }, g.name),
        h('span', { class: 'cx-group-count' }, `${g.done} / ${g.total}`)
      );
      sec.append(head, body);
      return sec;
    };
    modal(
      h(
        'div',
        { class: 'cx' },
        tabs,
        h('div', { class: 'cx-summary' }, h('div', { class: 'cx-ring-wrap' }, ring, h('div', { class: 'cx-ring-pct' }, ov.pct + '%')), h('div', { class: 'cx-summary-text' }, h('h2', null, `成就 ${ov.done} / ${ov.total}`), h('div', { class: 'ach-stats' }, `战斗 ${s.stats.battles} 次 · 胜利 ${s.stats.wins} 次 · 击败 ${s.stats.kills} 只 · 打断 ${s.stats.interrupts || 0} 次 · 提前召唤 ${s.stats.earlyCalls || 0} 次`))),
        groups.map(section),
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '关闭'))
      ),
      { cls: 'wide', closeOnBack: true }
    );
  };

  // 怪物首次出现的章节（召唤物、分裂产物跟随母体）
  function monsterChapter(type) {
    const extra = { abyssDragon: 10, abyssDragon2: 10, minijelly: 1, gobling: 1, minipumpkin: 3, snowball: 4, iceDragon: 4, inkClone: 5 };
    if (extra[type]) return extra[type];
    const nums = Object.keys(D.levels).map(Number).sort((a, b) => a - b);
    for (const n of nums) for (const w of D.levels[n].waves) for (const [t] of w.groups) if (t === type) return D.chapterOf(n).id;
    return 1;
  }

  UI.showBestiary = function (chapterId) {
    const s = G().save;
    const X = TD.codex;
    const st = (cxBest = { q: '', type: 'all', chapter: chapterId || 1 });
    const seen = s.seenMonsters || {};
    const kills = s.stats.killsByType || {};
    // 妖塔版 Boss（tw_ 开头）只是另一种出场方式，不单独列入图鉴
    const all = Object.keys(D.monsters).filter((t) => !D.monsters[t].towerOf);
    const total = all.length;
    const testMode = P.testMode(s); // 测试模式：图鉴里所有怪物和妖王都算遇见过
    const items = all.map((t) => {
      const def = D.monsters[t];
      return { type: t, def, name: def.name, desc: def.desc, tags: D.monsterTags(def), known: !!(testMode || seen[t] || kills[t]), chapter: monsterChapter(t) };
    });
    const seenCount = items.filter((i) => i.known).length;
    const segs = X.typeSegments(items.filter((i) => i.known).map((i) => i.tags), 6);
    if (!segs.some((x) => x.key === st.type)) st.type = 'all';

    const search = h('input', { class: 'cx-search-input', type: 'search', placeholder: '搜索怪物名字或说明', 'aria-label': '搜索怪物名字或说明', autocomplete: 'off', spellcheck: 'false', value: st.q });
    const clearBtn = h('button', { class: 'cx-search-clear', type: 'button', 'aria-label': '清除', onclick: () => ((search.value = ''), (st.q = ''), search.focus(), refresh()) }, svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: 'M7 7l10 10M17 7L7 17' })));
    const searchBar = h('div', { class: 'cx-search' }, svgEl('svg', { class: 'cx-search-ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('circle', { cx: 11, cy: 11, r: 6.5 }), svgEl('path', { d: 'M16 16l4.5 4.5' })), search, clearBtn);
    const seg = h('div', { class: 'cx-seg', role: 'tablist' }, segs.map((x) => h('button', { class: 'cx-seg-btn', type: 'button', role: 'tab', 'data-key': x.key, onclick: () => ((st.type = x.key), (sfx('click')), refresh()) }, x.key === 'all' ? '全部' : x.key)));
    const chips = h('div', { class: 'cx-chips', role: 'tablist' }, D.chapters.filter((c) => !c.abyss).map((c) => h('button', { class: 'cx-chip', type: 'button', role: 'tab', 'data-id': c.id, onclick: () => ((st.chapter = c.id), sfx('click'), refresh()) }, c.name)));
    const list = h('div', { class: 'mon-list bestiary cx-mon-list' });

    const cardOf = (it) => {
      const { def, type: t } = it;
      let img;
      if (it.known) img = (TD.sprites.portraitFit || TD.sprites.portrait)(t, 64);
      else {
        img = document.createElement('canvas');
        img.width = img.height = 64;
        const sil = TD.sprites.silhouette(t, def.boss ? 17 : 19, '#5e4a3a');
        const cx = img.getContext('2d');
        if (sil) cx.drawImage(sil.canvas, 32 - sil.ox, (def.flying ? 48 : 56) - sil.oy);
      }
      img.className = 'portrait';
      return h(
        'div',
        { class: 'mon-card cx-mon' + (def.boss ? ' boss' : '') + (it.known ? '' : ' unknown') },
        h('div', { class: 'cx-mon-art' }, img),
        h('div', { class: 'cx-mon-body' }, h('div', { class: 'mon-name' }, it.known ? def.name : '？？？'), it.known ? h('div', { class: 'cx-mon-tags' }, it.tags.map((x) => h('span', { class: 'cx-pill' + (x.indexOf('Boss') >= 0 ? ' boss' : '') }, x))) : null, h('div', { class: 'mon-desc' }, it.known ? def.desc : '还没有遇见过。')),
        it.known ? h('div', { class: 'cx-mon-kills' }, h('b', { class: 'cx-num' }, (kills[t] || 0).toLocaleString('en-US')), h('span', null, '已击败')) : null
      );
    };

    function refresh() {
      st.q = search.value;
      searchBar.classList.toggle('has-text', !!search.value);
      const res = X.filterBestiary(items, { query: st.q, typeKey: st.type, chapter: st.chapter, tr: (x) => TD.i18n.t(x) });
      seg.querySelectorAll('.cx-seg-btn').forEach((b) => {
        const on = b.dataset.key === st.type;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      const global = !!st.q.trim() || st.type !== 'all';
      chips.classList.toggle('muted', global);
      chips.querySelectorAll('.cx-chip').forEach((b) => {
        const on = +b.dataset.id === st.chapter;
        b.classList.toggle('on', on && !global);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on && !global) b.scrollIntoView({ block: 'nearest', inline: 'center' });
      });
      list.replaceChildren();
      if (!res.length) {
        list.append(h('div', { class: 'cx-empty' }, svgEl('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' }, svgEl('circle', { cx: 21, cy: 21, r: 12 }), svgEl('path', { d: 'M30 30l10 10' })), h('b', null, '没有找到匹配的怪物'), h('span', null, '换个关键词，或者换一个类型试试。未遇见的怪物不会出现在搜索结果里。'), h('button', { class: 'btn small', type: 'button', onclick: () => ((search.value = ''), (st.q = ''), (st.type = 'all'), refresh()) }, '清除筛选')));
        return;
      }
      if (global) list.append(h('div', { class: 'cx-result-count' }, `${res.length} 只`));
      for (const it of res) list.append(cardOf(it));
    }
    search.addEventListener('input', refresh);
    search.addEventListener('keydown', (e) => e.key === 'Escape' && search.value && (e.stopPropagation(), (search.value = ''), refresh()));

    modal(
      h(
        'div',
        { class: 'cx' },
        h('div', { class: 'cx-head' }, h('h2', null, `怪物图鉴 ${seenCount} / ${total}`)),
        searchBar,
        seg,
        chips,
        list,
        h('div', { class: 'modal-buttons' }, h('button', { class: 'btn', onclick: UI.closeModal }, '关闭'))
      ),
      { cls: 'wide cx-modal', closeOnBack: true }
    );
    refresh();
  };

})((globalThis.TD = globalThis.TD || {}));
