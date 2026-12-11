/* =========================================================================
 * combat.js — 전투 규칙 (공격·회피·가드·피격 판정)
 * -------------------------------------------------------------------------
 * 화면 그리기와 완전히 분리된 '순수 규칙' 코드입니다.
 * game.js 가 매 프레임 update(dt) 를 부르고, 입력이 오면 press()/release() 를 부릅니다.
 * 무슨 일이 일어났는지는 events 배열에 쌓이고, game.js 가 꺼내서
 * 효과음·글자 연출·화면 흔들림에 사용합니다.
 *
 * [핵심 원리: 주먹이 온 반대로 피하고, 주먹이 온 쪽을 쳐라]
 *   · 상대 주먹이 왼쪽에서 오면 → 오른쪽으로 회피 (잽·훅 모두)
 *   · 피한 뒤 상대가 팔을 뻗어 '열린 쪽'(= 주먹이 왔던 쪽)을 그쪽 손으로 치면 카운터 보너스
 *     → 오른쪽 엄지로 피하고, 쉬고 있던 왼쪽 엄지로 바로 반격하는 흐름
 *   · 선제 공격: 상대가 훅을 치려고 팔을 크게 젖히는 순간, 젖힌 쪽을 그쪽 손으로 치면
 *     공격을 끊고 휘청이게 만듦. 단, 너무 늦으면 맞고, 페이크에 속으면 역으로 맞음
 *
 * [플레이어 조작]
 *   공격존 탭               → 잽 (빠르고 약함)
 *   공격존 탭을 리듬 있게 3번 → 3타째가 스트레이트 (앞의 두 방이 맞았을 때)
 *   회피 성공 직후 바로 탭    → 어퍼컷 (가장 강함)
 *   공격존에서 옆으로 스와이프 → 훅 (즉시 나감, 가드를 깸, 맞히면 상대가 밀려나 빈틈 끝)
 *   회피존 탭               → 그쪽으로 회피
 *   회피존 계속 누르기        → 가드 (누르고 있는 동안 유지)
 * ========================================================================= */
(function (root) {
  'use strict';

  // ---- 밸런스 수치: 여기 숫자만 바꿔도 손맛이 달라집니다 -----------------
  var CFG = {
    MATCH_TIME: 180,      // 경기 시간(초) = 3분
    PLAYER_HP: 100,

    // 플레이어 펀치: windup(주먹이 닿기까지) / recover(다음 동작까지) / dmg
    PUNCH: {
      jab:      { windup: 0.07, recover: 0.2,  dmg: 4 },
      straight: { windup: 0.09, recover: 0.3,  dmg: 8 },
      hook:     { windup: 0.12, recover: 0.38, dmg: 10 },
      upper:    { windup: 0.1,  recover: 0.35, dmg: 12 }
    },
    CHAIN_WINDOW: 0.5,    // 이 시간 안에 이어서 탭해야 콤보가 이어짐
    UPPER_WINDOW: 0.45,   // 회피 성공(주먹이 스친 순간)부터 이 시간 안에 탭하면 어퍼컷
    KNOCKBACK_TIME: 0.55, // 빈틈에 훅을 맞으면 밀려나는 시간 (이후 빈틈 끝)

    DODGE_TIME: 0.38,     // 회피 유지 시간
    DODGE_RECOVER: 0.14,  // 헛회피 후 경직 (회피 연타 방지)
    DODGE_SNAP: 0.12,     // 회피 성공 후 제자리로 돌아오는 시간
    GUARD_HOLD: 0.22,     // 회피존을 이 시간 넘게 누르고 있으면 가드로 전환
    PERFECT_WINDOW: 0.2,  // 맞기 직전 이 시간 안에 회피하면 '퍼펙트'
    PERFECT_OPEN_MULT: 1.7, // 퍼펙트 회피 시 빈틈 시간 배율
    PERFECT_DMG_MULT: 1.5,  // 퍼펙트 빈틈에 때리면 데미지 배율
    COUNTER_SIDE_MULT: 1.4, // 열린 쪽 손으로 반격하면 데미지 배율
    HIT_STUN: 0.42,       // 플레이어가 맞으면 경직
    COUNTER_HIT_MULT: 1.3, // 펀치를 내던 중에 맞으면 추가 데미지
    WRONG_SIDE_MULT: 1.2,  // 주먹 오는 쪽으로 피하면 추가 데미지
    GUARD_HOOK_MULT: 0.4,  // 훅을 가드하면 받는 데미지 비율

    INTERRUPT_FROM: 0.2,  // 선제 공격 가능 구간: 팔을 젖히는 시간의 20% ~
    INTERRUPT_TO: 0.6,    //                       ~ 60% (늦으면 '늦었다')
    INTERRUPT_STAGGER: 0.7, // 선제 공격 성공 시 휘청 시간
    TRAP_TELL_SCALE: 0.4, // 페이크에 걸렸을 때 날아오는 잽 예고 배율

    STRIKE_TIME: 0.2,     // 보스 주먹이 뻗어 있는 시간 (연출)
    COMBO_GAP: 0.1,       // 콤보 사이 간격
    COMBO_TELL_SCALE: 0.55, // 콤보 후속타 예고 배율
    COMBO_TELL_MIN: 0.45,
    RECOVER_AFTER_HIT: 0.6,   // 플레이어를 때린 뒤 보스 정비 시간
    RECOVER_AFTER_GUARD: 0.5, // 가드당한 뒤 보스 정비 시간
    STAGGER_TIME: 0.45,   // 훅으로 가드가 깨졌을 때 휘청이는 시간 (잽 한 방 들어갈 정도)
    FEINT_BACK: 0.3,      // 페이크 후 팔 거두는 시간
    BUFFER: 0.2,          // 이 시간 안에 미리 누른 입력은 저장해 뒀다가 실행
    KO_DELAY: 2.2         // KO 후 결과 화면까지 대기
  };

  /**
   * @param boss  boss.js 의 보스 데이터
   * @param opts  { rng, hints: 힌트 횟수, god: 체력 무한 }
   */
  function Combat(boss, opts) {
    opts = opts || {};
    this.boss = boss;
    this.rng = opts.rng || Math.random;
    this.god = !!opts.god;
    this.t = 0;
    this.timeLeft = CFG.MATCH_TIME;
    this.over = false;
    this.result = null;
    this.events = [];
    this.hintsLeft = opts.hints || 0;
    this.openHintsLeft = this.hintsLeft;

    this.player = {
      hp: CFG.PLAYER_HP, max: CFG.PLAYER_HP,
      state: 'idle', side: 'L', start: 0, dur: 0,
      punch: null,           // { kind, side, impactAt, resolved }
      held: { atkL: null, atkR: null, defL: null, defR: null }, // 누른 시각
      buffer: null,          // 바쁠 때 미리 넣어 둔 입력
      dodgeSuccess: false,
      upperUntil: -9,        // 이 시각까지 탭하면 어퍼컷
      chain: 0,              // 연속으로 맞힌 잽 수 (스트레이트 조건)
      lastTapAt: -9
    };

    this.enemy = {
      hp: boss.hp, max: boss.hp,
      state: 'idle', start: 0, dur: this._idleTime(1.4),
      move: null, moveId: null, delay: 0,
      queue: [],             // 남은 콤보 공격
      perfectOpen: false,
      openSide: null,        // 빈틈에서 카운터 보너스를 받는 쪽
      comboHits: 0,          // 이번 빈틈에서 맞은 횟수
      blockedStreak: 0,      // 가드에 막힌 연속 횟수
      guardBroken: false,    // 가드가 한 번 깨졌으면, 공격을 한 번 할 때까지 다시 안 깨짐
      hurtAt: -9, blockAt: -9, hurtSide: 'L', hurtKind: 'jab'
    };

    this.stats = {
      dodges: 0, perfects: 0, guards: 0, hitsTaken: 0, damageTaken: 0,
      punchesLanded: 0, punchesBlocked: 0, hooksLanded: 0, maxCombo: 0,
      counters: 0, interrupts: 0, trapped: 0, uppers: 0, straights: 0
    };
    this._koAt = null;
  }

  var P = Combat.prototype;
  Combat.CFG = CFG;

  P._emit = function (type, data) {
    var e = data || {};
    e.type = type;
    e.t = this.t;
    this.events.push(e);
  };

  /** 쌓인 이벤트를 꺼내고 비웁니다 */
  P.drainEvents = function () {
    var ev = this.events;
    this.events = [];
    return ev;
  };

  P._idleTime = function (scale) {
    var r = this.boss.idleRange;
    return (r[0] + (r[1] - r[0]) * this.rng()) * (scale || 1);
  };

  P._phase = function () {
    var ratio = this.enemy.hp / this.enemy.max;
    var ph = this.boss.phases;
    for (var i = 0; i < ph.length; i++) if (ratio >= ph[i].minHp) return ph[i];
    return ph[ph.length - 1];
  };

  /** 보스 기술 중 kind·side 가 맞는 첫 번째 기술 id */
  P._findMove = function (kind, side) {
    var mv = this.boss.moves;
    for (var id in mv) if (mv[id].kind === kind && mv[id].side === side) return id;
    for (var id2 in mv) if (mv[id2].kind === kind) return id2;
    return null;
  };

  // ======================================================================
  // 입력 처리
  // ======================================================================

  /** 공격존 탭: 상황에 따라 잽 / 스트레이트 / 어퍼컷 */
  P.tap = function (side) { this._attackInput('tap', side); };

  /** 공격존 스와이프: 훅 */
  P.swipe = function (side) { this._attackInput('hook', side); };

  P._attackInput = function (action, side) {
    if (this.over || this._koAt != null) return;
    var p = this.player;
    if (p.state === 'ko') return;
    if (this._canAct()) this._doAttack(action, side);
    else p.buffer = { kind: 'atk', action: action, side: side, at: this.t }; // 선입력
  };

  /** 회피존 누름 / 뗌. side: 'L' | 'R' */
  P.press = function (kind, side) {
    if (kind !== 'def') { this.tap(side); return; } // 예전 방식 호환
    if (this.over) return;
    var p = this.player;
    var key = 'def' + side;
    if (p.held[key] != null) return;
    p.held[key] = this.t;
    if (p.state === 'ko' || this._koAt != null) return;
    if (this._canAct()) this._startDodge(side, this.t);
    else p.buffer = { kind: 'def', side: side, at: this.t };
  };

  P.release = function (kind, side) {
    if (kind !== 'def') return;
    var p = this.player;
    p.held['def' + side] = null;
    if (this.over) return;
    if (p.state === 'guard' && p.side === side) this._setPlayer('idle');
  };

  /** 모든 입력을 뗀 상태로 (일시정지·화면 전환 시) */
  P.releaseAll = function () {
    var p = this.player;
    for (var k in p.held) p.held[k] = null;
    p.buffer = null;
    if (p.state === 'guard') this._setPlayer('idle');
  };

  P._canAct = function () {
    var s = this.player.state;
    return s === 'idle' || s === 'guard';
  };

  P._setPlayer = function (state, side, dur) {
    var p = this.player;
    p.state = state;
    if (side) p.side = side;
    p.start = this.t;
    p.dur = dur || 0;
  };

  P._startDodge = function (side, pressedAt) {
    var p = this.player;
    this._setPlayer('dodge', side, CFG.DODGE_TIME);
    p.start = pressedAt; // 퍼펙트 판정은 실제로 누른 시각 기준
    p.dodgeSuccess = false;
    this._emit('dodgeStart', { side: side });
  };

  /** 탭이면 상황을 보고 기술을 고름 */
  P._doAttack = function (action, side) {
    var p = this.player, t = this.t, kind = 'hook';
    if (action === 'tap') {
      if (t <= p.upperUntil) kind = 'upper';
      else if (p.chain >= 2 && t - p.lastTapAt <= CFG.CHAIN_WINDOW) kind = 'straight';
      else kind = 'jab';
      if (t - p.lastTapAt > CFG.CHAIN_WINDOW && kind === 'jab') p.chain = 0;
      p.lastTapAt = t;
    }
    p.upperUntil = -9; // 어퍼컷 기회는 첫 공격 한 번뿐
    this._firePunch(kind, side);
  };

  P._firePunch = function (kind, side) {
    var c = CFG.PUNCH[kind];
    this._setPlayer('punch', side, c.windup + c.recover);
    this.player.punch = { kind: kind, side: side, impactAt: this.t + c.windup, resolved: false };
    this._emit('punchStart', { kind: kind, side: side });
  };

  // ======================================================================
  // 매 프레임 갱신
  // ======================================================================
  P.update = function (dt) {
    if (this.over) return;
    this.t += dt;

    if (this._koAt == null) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) { this._timeUp(); return; }
    } else if (this.t - this._koAt >= CFG.KO_DELAY) {
      this.over = true;
      this._emit('matchOver', { result: this.result });
      return;
    }

    this._updatePlayer();
    this._updateEnemy();
  };

  P._updatePlayer = function () {
    var p = this.player, t = this.t;
    var el = t - p.start;

    switch (p.state) {
      case 'dodge':
        // 계속 누르고 있으면 가드로 전환
        if (!p.dodgeSuccess && p.held['def' + p.side] != null && el >= CFG.GUARD_HOLD) {
          this._setPlayer('guard', p.side);
          this._emit('guardStart', {});
        } else if (el >= p.dur) {
          // 회피에 성공했으면 경직 없이 바로 반격 가능
          if (p.dodgeSuccess) this._setPlayer('idle', p.side);
          else this._setPlayer('dodgeRecover', p.side, CFG.DODGE_RECOVER);
        }
        break;
      case 'dodgeRecover':
      case 'hit':
        if (el >= p.dur) this._setPlayer('idle', p.side);
        break;
      case 'punch':
        if (!p.punch.resolved && t >= p.punch.impactAt) {
          p.punch.resolved = true;
          this._resolvePlayerPunch(p.punch);
        }
        if (p.state === 'punch' && el >= p.dur) { p.punch = null; this._setPlayer('idle', p.side); }
        break;
      case 'guard':
        if (p.held['def' + p.side] == null) this._setPlayer('idle', p.side);
        break;
    }

    // 선입력 실행
    if (p.buffer && this._canAct() && this._koAt == null) {
      var b = p.buffer;
      p.buffer = null;
      if (t - b.at <= CFG.BUFFER + 0.4) { // 너무 오래된 입력은 버림
        if (b.kind === 'atk') this._doAttack(b.action, b.side);
        else this._startDodge(b.side, t);
      }
    }
  };

  P._updateEnemy = function () {
    var e = this.enemy, t = this.t;
    var el = t - e.start;
    if (e.state === 'ko') return;

    switch (e.state) {
      case 'idle':
      case 'recover':
        if (el >= e.dur) this._nextAttack();
        break;
      case 'between':
        if (el >= e.dur) this._beginTell(e.queue.shift(), true);
        break;
      case 'tell':
        if (el >= e.dur) {
          if (e.move.kind === 'feint') {
            this._setEnemy('feintBack', CFG.FEINT_BACK);
            this._emit('feint', { side: e.move.side });
          } else {
            this._setEnemy('strike', CFG.STRIKE_TIME);
            e.guardBroken = false;
            this._resolveEnemyStrike(e.move);
          }
        }
        break;
      case 'feintBack':
        if (el >= e.dur) {
          if (e.queue.length) this._beginTell(e.queue.shift(), true);
          else this._setEnemy('idle', this._idleTime(0.6));
        }
        break;
      case 'strike':
        if (el >= e.dur) this._afterStrike();
        break;
      case 'knockback':
        // 밀려났다 돌아오면 바로 반격 (훅 연타로 계속 묶어 두지 못하게)
        if (el >= e.dur) this._nextAttack(0.9);
        break;
      case 'open':
      case 'stagger':
        if (el >= e.dur) {
          var wasStagger = e.state === 'stagger';
          e.comboHits = 0;
          e.perfectOpen = false;
          e.openSide = null;
          // 휘청인 뒤에는 화가 나서 바로 반격
          if (wasStagger) this._nextAttack(0.8);
          else this._setEnemy('idle', this._idleTime(0.8));
        }
        break;
    }
  };

  P._setEnemy = function (state, dur) {
    var e = this.enemy;
    e.state = state;
    e.start = this.t;
    e.dur = dur || 0;
  };

  P._nextAttack = function (tellScale) {
    var e = this.enemy;
    var ph = this._phase();
    // 가중치 랜덤으로 패턴 고르기
    var total = 0, i;
    for (i = 0; i < ph.patterns.length; i++) total += ph.patterns[i][1];
    var r = this.rng() * total, pick = ph.patterns[0][0];
    for (i = 0; i < ph.patterns.length; i++) {
      r -= ph.patterns[i][1];
      if (r <= 0) { pick = ph.patterns[i][0]; break; }
    }
    e.queue = pick.slice(1);
    this._beginTell(pick[0], false, tellScale);
  };

  P._beginTell = function (moveId, isFollowUp, tellScale) {
    var e = this.enemy;
    var mv = this.boss.moves[moveId];
    var speed = this._phase().speed;
    var tell = mv.tell * speed * (tellScale || 1);
    if (isFollowUp) tell = Math.max(this.boss.comboTellMin || CFG.COMBO_TELL_MIN, tell * CFG.COMBO_TELL_SCALE);
    // 시간차 공격: 다 젖힌 자세로 잠깐 멈췄다가 침
    var delay = mv.delay ? mv.delay * (0.6 + 0.8 * this.rng()) : 0;
    e.move = mv;
    e.moveId = moveId;
    e.delay = delay;
    this._setEnemy('tell', tell + delay);
    this._emit('tell', {
      kind: mv.kind, side: mv.side, dur: tell + delay, delay: delay,
      combo: isFollowUp || e.queue.length > 0
    });

    // 튜토리얼 힌트: 어디를 눌러야 하는지 (페이크 제외)
    if (this.hintsLeft > 0 && mv.kind !== 'feint') {
      this.hintsLeft--;
      this._emit('hint', { zone: mv.side === 'L' ? 'defR' : 'defL', kind: mv.kind, dur: tell + delay });
    }
  };

  // ---- 보스 주먹이 도착한 순간의 판정 ------------------------------------
  P._resolveEnemyStrike = function (mv) {
    var p = this.player, e = this.enemy, t = this.t;
    var outcome, dmg = 0, perfect = false;

    if (p.state === 'dodge') {
      if (p.side !== mv.side) {
        outcome = 'dodged';
        perfect = (t - p.start) <= CFG.PERFECT_WINDOW;
      } else {
        outcome = 'hit';
        dmg = mv.dmg * CFG.WRONG_SIDE_MULT;
      }
    } else if (p.state === 'guard') {
      outcome = 'guarded';
      dmg = mv.kind === 'hook' ? mv.dmg * CFG.GUARD_HOOK_MULT : 0;
    } else {
      outcome = 'hit';
      var counter = p.state === 'punch' && p.punch && !p.punch.resolved;
      dmg = mv.dmg * (counter ? CFG.COUNTER_HIT_MULT : 1);
    }

    dmg = Math.round(dmg);
    e.lastOutcome = outcome;
    e.lastPerfect = perfect;

    if (outcome === 'dodged') {
      // 주먹이 스쳐 지나갈 만큼만 기울어져 있다가 바로 복귀
      p.dodgeSuccess = true;
      p.dur = Math.min(p.dur, (t - p.start) + CFG.DODGE_SNAP);
      // 콤보 마지막 공격을 피했을 때만 어퍼컷 기회 (빈틈이 생기니까)
      if (!e.queue.length) p.upperUntil = t + CFG.UPPER_WINDOW;
      p.chain = 0;
      this.stats.dodges++;
      if (perfect) this.stats.perfects++;
      this._emit('dodge', { perfect: perfect, side: p.side, kind: mv.kind });
    } else if (outcome === 'guarded') {
      this.stats.guards++;
      this._emit('guard', { dmg: dmg, kind: mv.kind });
      this._damagePlayer(dmg);
    } else {
      this.stats.hitsTaken++;
      var wrongSide = p.state === 'dodge';
      // 맞으면 하던 동작과 콤보가 끊김
      p.punch = null;
      p.chain = 0;
      p.upperUntil = -9;
      this._setPlayer('hit', mv.side, CFG.HIT_STUN);
      this._emit('playerHit', { dmg: dmg, kind: mv.kind, side: mv.side, wrongSide: wrongSide });
      this._damagePlayer(dmg);
    }
  };

  P._damagePlayer = function (dmg) {
    var p = this.player;
    if (dmg <= 0) return;
    this.stats.damageTaken += dmg;
    if (this.god) return; // 테스트용 체력 무한
    p.hp = Math.max(0, p.hp - dmg);
    if (p.hp <= 0 && this._koAt == null) {
      this._setPlayer('ko');
      this._ko('lose');
    }
  };

  P._afterStrike = function () {
    var e = this.enemy;
    if (this._koAt != null) { this._setEnemy('idle', 99); return; } // 플레이어 KO: 팔 거두고 대기
    if (e.queue.length) {
      // 콤보 진행 중: 빈틈 없이 다음 공격
      this._setEnemy('between', CFG.COMBO_GAP);
      return;
    }
    if (e.lastOutcome === 'dodged') {
      e.perfectOpen = e.lastPerfect;
      e.openSide = e.move.side; // 주먹을 뻗은 쪽이 열림
      e.comboHits = 0;
      var dur = e.move.recover * (e.lastPerfect ? CFG.PERFECT_OPEN_MULT : 1);
      this._setEnemy('open', dur);
      this._emit('open', { perfect: e.lastPerfect, dur: dur, side: e.openSide });
      if (this.openHintsLeft > 0) {
        this.openHintsLeft--;
        this._emit('hint', { zone: 'atk' + e.openSide, dur: Math.min(dur, 0.9) });
      }
    } else if (e.lastOutcome === 'guarded') {
      this._setEnemy('recover', CFG.RECOVER_AFTER_GUARD);
    } else {
      this._setEnemy('recover', CFG.RECOVER_AFTER_HIT);
    }
  };

  /** 보스에게 데미지 (맷집 반영) */
  P._hurtEnemy = function (base, side, kind) {
    var e = this.enemy;
    var dmg = Math.max(1, Math.round(base * (this.boss.armor || 1)));
    e.hp = Math.max(0, e.hp - dmg);
    e.hurtAt = this.t; e.hurtSide = side; e.hurtKind = kind;
    e.blockedStreak = 0;
    this.stats.punchesLanded++;
    if (kind === 'hook') this.stats.hooksLanded++;
    return dmg;
  };

  P._checkEnemyKo = function () {
    if (this.enemy.hp <= 0 && this._koAt == null) {
      this._setEnemy('ko');
      this._ko('win');
      return true;
    }
    return false;
  };

  // ---- 플레이어 펀치가 도착한 순간의 판정 --------------------------------
  P._resolvePlayerPunch = function (pu) {
    var e = this.enemy, p = this.player;
    if (this._koAt != null) return;
    var c = CFG.PUNCH[pu.kind];
    var dmg;

    // 1) 빈틈 (회피 후 / 휘청임): 데미지
    if (e.state === 'open' || e.state === 'stagger') {
      e.comboHits++;
      var mult = 1;
      var counter = e.openSide != null && pu.side === e.openSide;
      if (e.perfectOpen) mult *= CFG.PERFECT_DMG_MULT;
      if (counter) { mult *= CFG.COUNTER_SIDE_MULT; this.stats.counters++; }
      dmg = this._hurtEnemy(c.dmg * mult, pu.side, pu.kind);
      if (e.comboHits > this.stats.maxCombo) this.stats.maxCombo = e.comboHits;
      if (pu.kind === 'upper') this.stats.uppers++;
      if (pu.kind === 'straight') this.stats.straights++;
      // 콤보 카운트: 잽·어퍼컷이 맞으면 쌓이고, 스트레이트·훅으로 마무리하면 초기화
      p.chain = (pu.kind === 'jab' || pu.kind === 'upper') ? p.chain + 1 : 0;
      this._emit('enemyHit', {
        dmg: dmg, kind: pu.kind, side: pu.side,
        combo: e.comboHits, perfect: e.perfectOpen, counter: counter
      });
      if (this._checkEnemyKo()) return;
      // 훅은 상대를 밀어내서 빈틈을 끝냄
      if (pu.kind === 'hook') {
        e.comboHits = 0; e.perfectOpen = false; e.openSide = null; e.queue = [];
        this._setEnemy('knockback', CFG.KNOCKBACK_TIME);
      }
      return;
    }
    p.chain = 0;

    // 2) 공격 예고 중: 선제 공격 / 페이크 함정 / 늦음
    if (e.state === 'tell') {
      var mv = e.move;
      var windup = e.dur - e.delay;                 // 젖히는 데 걸리는 시간
      var frac = (this.t - e.start) / Math.max(0.01, windup);
      if (mv.kind === 'feint') {
        // 페이크에 속음: 막히고 반대쪽에서 빠른 잽
        e.blockAt = this.t;
        this.stats.trapped++;
        this.stats.punchesBlocked++;
        var trap = this._findMove('jab', mv.side === 'L' ? 'R' : 'L');
        e.queue = [];
        this._emit('trapped', { side: pu.side });
        if (trap) this._beginTell(trap, false, CFG.TRAP_TELL_SCALE);
        return;
      }
      var canInterrupt = mv.kind === 'hook' && mv.interrupt !== false && this.boss.interrupt !== false;
      if (canInterrupt && pu.side === mv.side && frac >= CFG.INTERRUPT_FROM && frac <= CFG.INTERRUPT_TO) {
        // 선제 공격 성공!
        dmg = this._hurtEnemy(c.dmg, pu.side, pu.kind);
        e.queue = [];
        e.comboHits = 1;
        e.perfectOpen = false;
        e.openSide = null;
        this.stats.interrupts++;
        this._setEnemy('stagger', CFG.INTERRUPT_STAGGER);
        this._emit('interrupt', { dmg: dmg, side: pu.side, kind: pu.kind });
        this._checkEnemyKo();
        return;
      }
      e.blockAt = this.t;
      e.blockedStreak++; // 예고 중에 막힌 펀치도 '연타'로 셈
      this.stats.punchesBlocked++;
      var why = !canInterrupt ? (mv.kind === 'hook' ? 'armor' : 'guard')
        : pu.side !== mv.side ? 'wrongHand' : frac > CFG.INTERRUPT_TO ? 'late' : 'early';
      this._emit('blocked', { kind: pu.kind, side: pu.side, during: 'tell', why: why });
      return;
    }

    // 3) 가드 중 (대기·정비·콤보 사이·페이크 후·밀려남)
    if (e.state === 'idle' || e.state === 'recover' || e.state === 'between' ||
        e.state === 'feintBack' || e.state === 'knockback') {
      if (pu.kind === 'hook' && !e.guardBroken && e.state !== 'between' && e.state !== 'knockback') {
        // 훅으로 가드 깨기 (보스가 다음 공격을 하기 전까지 한 번만)
        e.guardBroken = true;
        dmg = this._hurtEnemy(3, pu.side, 'hook');
        e.comboHits = 0;
        e.perfectOpen = false;
        e.openSide = null;
        e.queue = [];
        this._setEnemy('stagger', CFG.STAGGER_TIME);
        this._emit('guardBreak', { dmg: dmg, side: pu.side });
        this._checkEnemyKo();
        return;
      }
      e.blockAt = this.t;
      e.blockedStreak++;
      this.stats.punchesBlocked++;
      this._emit('blocked', { kind: pu.kind, side: pu.side, during: 'guard' });

      // 연타 응징
      var an = this.boss.annoyed;
      if (an && e.blockedStreak >= an.after && e.state !== 'between' && e.state !== 'knockback') {
        e.blockedStreak = 0;
        e.queue = [];
        this._emit('annoyed', {});
        this._beginTell(an.move, false, an.tellScale);
      }
      return;
    }

    // 4) 보스가 주먹을 뻗고 있으면 헛손질
    this._emit('whiff', { kind: pu.kind, side: pu.side });
  };

  // ---- 승패 처리 -------------------------------------------------------
  P._ko = function (outcome) {
    this._koAt = this.t;
    this.result = {
      outcome: outcome, by: 'ko',
      time: CFG.MATCH_TIME - this.timeLeft,
      playerHp: this.player.hp, enemyHp: this.enemy.hp,
      stats: this.stats, god: this.god
    };
    this.player.buffer = null;
    this._emit('ko', { outcome: outcome });
  };

  P._timeUp = function () {
    var pr = this.player.hp / this.player.max;
    var er = this.enemy.hp / this.enemy.max;
    var outcome = Math.abs(pr - er) < 0.0001 ? 'draw' : (pr > er ? 'win' : 'lose');
    this.over = true;
    this.result = {
      outcome: outcome, by: 'time',
      time: CFG.MATCH_TIME,
      playerHp: this.player.hp, enemyHp: this.enemy.hp,
      stats: this.stats, god: this.god
    };
    this._emit('timeUp', { outcome: outcome });
    this._emit('matchOver', { result: this.result });
  };

  root.Combat = Combat;
  if (typeof module !== 'undefined') module.exports = Combat;
})(typeof window !== 'undefined' ? window : globalThis);
