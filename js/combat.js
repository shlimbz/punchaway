/* =========================================================================
 * combat.js — 전투 규칙 (공격·회피·가드·피격 판정)
 * -------------------------------------------------------------------------
 * 화면 그리기와 완전히 분리된 '순수 규칙' 코드입니다.
 * game.js 가 매 프레임 update(dt) 를 부르고, 입력이 오면 press()/release() 를 부릅니다.
 * 무슨 일이 일어났는지는 events 배열에 쌓이고, game.js 가 꺼내서
 * 효과음·글자 연출·화면 흔들림에 사용합니다.
 *
 * [플레이어 조작 규칙]
 *   공격존 짧게 탭        → 잽 (빠르고 약함)
 *   공격존 길게 눌렀다 떼기 → 훅 (느리지만 강함, 보스 가드를 깸)
 *   회피존 짧게 탭        → 그쪽으로 회피
 *   회피존 계속 누르기     → 가드 (누르고 있는 동안 유지)
 * ========================================================================= */
(function (root) {
  'use strict';

  // ---- 밸런스 수치: 여기 숫자만 바꿔도 손맛이 달라집니다 -----------------
  var CFG = {
    MATCH_TIME: 180,      // 경기 시간(초) = 3분
    PLAYER_HP: 100,

    HOOK_HOLD: 0.26,      // 이 시간 이상 누르고 떼면 훅
    CHARGE_FULL: 0.4,     // 훅 충전 연출이 가득 차는 시간
    JAB:  { windup: 0.07, recover: 0.2,  dmg: 4 },
    HOOK: { windup: 0.13, recover: 0.42, dmg: 11 },

    DODGE_TIME: 0.38,     // 회피 유지 시간
    DODGE_RECOVER: 0.14,  // 헛회피 후 경직 (회피 연타 방지)
    DODGE_SNAP: 0.12,     // 회피 성공 후 제자리로 돌아오는 시간
    GUARD_HOLD: 0.22,     // 회피존을 이 시간 넘게 누르고 있으면 가드로 전환
    PERFECT_WINDOW: 0.2,  // 맞기 직전 이 시간 안에 회피하면 '퍼펙트'
    PERFECT_OPEN_MULT: 1.7, // 퍼펙트 회피 시 빈틈 시간 배율
    PERFECT_DMG_MULT: 1.5,  // 퍼펙트 빈틈에 때리면 데미지 배율
    COMBO_BONUS: 1.3,     // 한 빈틈 안에서 3타째부터 데미지 배율
    HIT_STUN: 0.42,       // 플레이어가 맞으면 경직
    COUNTER_HIT_MULT: 1.3, // 펀치 준비 중에 맞으면 추가 데미지
    WRONG_SIDE_MULT: 1.2,  // 훅 쪽으로 피하면 추가 데미지
    GUARD_HOOK_MULT: 0.4,  // 훅을 가드하면 받는 데미지 비율

    STRIKE_TIME: 0.2,     // 보스 주먹이 뻗어 있는 시간 (연출)
    COMBO_GAP: 0.1,       // 콤보 사이 간격
    COMBO_TELL_SCALE: 0.55, // 콤보 후속타 예고 배율
    COMBO_TELL_MIN: 0.45,
    RECOVER_AFTER_HIT: 0.6,   // 플레이어를 때린 뒤 보스 정비 시간
    RECOVER_AFTER_GUARD: 0.5, // 가드당한 뒤 보스 정비 시간
    STAGGER_TIME: 0.6,    // 훅으로 가드가 깨졌을 때 휘청이는 시간
    FEINT_BACK: 0.3,      // 페이크 후 팔 거두는 시간
    BUFFER: 0.2,          // 이 시간 안에 미리 누른 입력은 저장해 뒀다가 실행
    KO_DELAY: 2.2         // KO 후 결과 화면까지 대기
  };

  function Combat(boss, opts) {
    opts = opts || {};
    this.boss = boss;
    this.rng = opts.rng || Math.random;
    this.t = 0;
    this.timeLeft = CFG.MATCH_TIME;
    this.over = false;
    this.result = null;
    this.events = [];
    this.hintsLeft = opts.hints != null ? opts.hints : (boss.hints || 0);
    this.openHintsLeft = this.hintsLeft;

    this.player = {
      hp: CFG.PLAYER_HP, max: CFG.PLAYER_HP,
      state: 'idle', side: 'L', start: 0, dur: 0,
      punch: null,           // { kind, side, impactAt, hit }
      held: { atkL: null, atkR: null, defL: null, defR: null }, // 누른 시각
      buffer: null,          // 미리 눌러 둔 입력
      flash: -9              // 맞은 시각 (빨간 깜빡임)
    };

    this.enemy = {
      hp: boss.hp, max: boss.hp,
      state: 'idle', start: 0, dur: this._idleTime(1.4),
      move: null, moveId: null,
      queue: [],             // 남은 콤보 공격
      perfectOpen: false,
      comboHits: 0,          // 이번 빈틈에서 맞은 횟수
      blockedStreak: 0,      // 가드에 막힌 연속 횟수
      hurtAt: -9, blockAt: -9, hurtSide: 'L', hurtKind: 'jab'
    };

    this.stats = {
      dodges: 0, perfects: 0, guards: 0, hitsTaken: 0,
      punchesLanded: 0, punchesBlocked: 0, hooksLanded: 0, maxCombo: 0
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

  // ======================================================================
  // 입력 처리
  // ======================================================================

  /** 누름. kind: 'atk'(공격존) | 'def'(회피존), side: 'L' | 'R' */
  P.press = function (kind, side) {
    if (this.over) return;
    var p = this.player;
    var key = kind + side;
    if (p.held[key] != null) return; // 이미 누르고 있음
    p.held[key] = this.t;

    if (p.state === 'ko') return;

    // 훅을 모으던 중에도 회피는 바로 가능 (충전 취소)
    if (this._canAct() || (p.state === 'charge' && kind === 'def')) {
      this._startAction(kind, side, this.t);
    } else {
      // 바쁜 중이면 입력을 저장해 두었다가 곧바로 실행 (선입력)
      p.buffer = { kind: kind, side: side, at: this.t, released: false };
    }
  };

  /** 뗌 */
  P.release = function (kind, side) {
    var p = this.player;
    var key = kind + side;
    var pressedAt = p.held[key];
    p.held[key] = null;
    if (this.over || pressedAt == null) return;

    if (p.buffer && p.buffer.kind === kind && p.buffer.side === side) {
      p.buffer.released = true;
      p.buffer.heldFor = this.t - pressedAt;
    }

    if (kind === 'atk' && p.state === 'charge' && p.side === side) {
      var held = this.t - p.start;
      this._firePunch(held >= CFG.HOOK_HOLD ? 'hook' : 'jab', side);
    } else if (kind === 'def' && p.state === 'guard' && p.side === side) {
      this._setPlayer('idle');
    }
  };

  /** 모든 입력을 뗀 상태로 (일시정지·화면 전환 시) */
  P.releaseAll = function () {
    var p = this.player;
    for (var k in p.held) p.held[k] = null;
    p.buffer = null;
    if (p.state === 'guard' || p.state === 'charge') this._setPlayer('idle');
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

  P._startAction = function (kind, side, pressedAt) {
    var p = this.player;
    if (kind === 'def') {
      this._setPlayer('dodge', side, CFG.DODGE_TIME);
      p.start = pressedAt; // 퍼펙트 판정은 실제로 누른 시각 기준
      p.dodgeSuccess = false;
      this._emit('dodgeStart', { side: side });
    } else {
      this._setPlayer('charge', side);
    }
  };

  P._firePunch = function (kind, side) {
    var c = kind === 'hook' ? CFG.HOOK : CFG.JAB;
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
        if (p.held['def' + p.side] != null && el >= CFG.GUARD_HOLD) {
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
        if (el >= p.dur) { p.punch = null; this._setPlayer('idle', p.side); }
        break;
      case 'guard':
        if (p.held['def' + p.side] == null) this._setPlayer('idle', p.side);
        break;
    }

    // 선입력 실행
    if (p.buffer && this._canAct()) {
      var b = p.buffer;
      p.buffer = null;
      if (t - b.at <= CFG.BUFFER + 0.6) { // 너무 오래된 입력은 버림
        if (b.kind === 'atk' && b.released) {
          this._firePunch(b.heldFor >= CFG.HOOK_HOLD ? 'hook' : 'jab', b.side);
        } else if (b.kind === 'atk') {
          this._setPlayer('charge', b.side);
          p.start = b.at; // 충전 시간은 처음 누른 시각부터 계산
        } else {
          this._startAction('def', b.side, t);
        }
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
      case 'open':
      case 'stagger':
        if (el >= e.dur) {
          if (e.state === 'stagger') {
            // 가드가 깨진 뒤에는 화가 나서 바로 반격
            this._nextAttack(0.8);
          } else {
            this._setEnemy('idle', this._idleTime(0.8));
          }
          e.comboHits = 0;
          e.perfectOpen = false;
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
    if (isFollowUp) tell = Math.max(CFG.COMBO_TELL_MIN, tell * CFG.COMBO_TELL_SCALE);
    e.move = mv;
    e.moveId = moveId;
    this._setEnemy('tell', tell);
    this._emit('tell', { kind: mv.kind, side: mv.side, dur: tell, combo: isFollowUp || e.queue.length > 0 });

    // 튜토리얼 힌트: 어디를 눌러야 하는지 (페이크 제외)
    if (this.hintsLeft > 0 && mv.kind !== 'feint') {
      this.hintsLeft--;
      var zone = mv.kind === 'jab' ? 'defAny' : (mv.side === 'L' ? 'defR' : 'defL');
      this._emit('hint', { zone: zone, kind: mv.kind, dur: tell });
    }
  };

  // ---- 보스 주먹이 도착한 순간의 판정 ------------------------------------
  P._resolveEnemyStrike = function (mv) {
    var p = this.player, e = this.enemy, t = this.t;
    var outcome, dmg = 0, perfect = false;

    if (p.state === 'dodge') {
      var ok = mv.kind === 'jab' || p.side !== mv.side;
      if (ok) {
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
      var counter = p.state === 'charge' || (p.state === 'punch' && p.punch && !p.punch.resolved);
      dmg = mv.dmg * (counter ? CFG.COUNTER_HIT_MULT : 1);
    }

    dmg = Math.round(dmg);
    e.lastOutcome = outcome;
    e.lastPerfect = perfect;

    if (outcome === 'dodged') {
      // 주먹이 스쳐 지나갈 만큼만 기울어져 있다가 바로 복귀
      p.dodgeSuccess = true;
      p.dur = Math.min(p.dur, (t - p.start) + CFG.DODGE_SNAP);
      this.stats.dodges++;
      if (perfect) this.stats.perfects++;
      this._emit('dodge', { perfect: perfect, side: p.side, kind: mv.kind });
    } else if (outcome === 'guarded') {
      this.stats.guards++;
      this._emit('guard', { dmg: dmg, kind: mv.kind });
      this._damagePlayer(dmg, false);
    } else {
      this.stats.hitsTaken++;
      var wrongSide = p.state === 'dodge';
      // 맞으면 하던 동작이 끊김
      p.punch = null;
      this._setPlayer('hit', mv.side, CFG.HIT_STUN);
      p.flash = t;
      this._emit('playerHit', { dmg: dmg, kind: mv.kind, side: mv.side, wrongSide: wrongSide });
      this._damagePlayer(dmg, true);
    }
  };

  P._damagePlayer = function (dmg, isHit) {
    var p = this.player;
    if (dmg <= 0) return;
    p.hp = Math.max(0, p.hp - dmg);
    if (p.hp <= 0 && this._koAt == null) {
      this._setPlayer('ko');
      this._ko('lose');
    }
  };

  P._afterStrike = function () {
    var e = this.enemy;
    if (this._koAt != null) return;
    if (e.queue.length) {
      // 콤보 진행 중: 빈틈 없이 다음 공격
      this._setEnemy('between', CFG.COMBO_GAP);
      return;
    }
    if (e.lastOutcome === 'dodged') {
      e.perfectOpen = e.lastPerfect;
      e.comboHits = 0;
      var dur = e.move.recover * (e.lastPerfect ? CFG.PERFECT_OPEN_MULT : 1);
      this._setEnemy('open', dur);
      this._emit('open', { perfect: e.lastPerfect, dur: dur });
      if (this.openHintsLeft > 0) {
        this.openHintsLeft--;
        this._emit('hint', { zone: 'atkAny', dur: Math.min(dur, 0.9) });
      }
    } else if (e.lastOutcome === 'guarded') {
      this._setEnemy('recover', CFG.RECOVER_AFTER_GUARD);
    } else {
      this._setEnemy('recover', CFG.RECOVER_AFTER_HIT);
    }
  };

  // ---- 플레이어 펀치가 도착한 순간의 판정 --------------------------------
  P._resolvePlayerPunch = function (pu) {
    var e = this.enemy, t = this.t;
    if (this._koAt != null) return;
    var c = pu.kind === 'hook' ? CFG.HOOK : CFG.JAB;

    if (e.state === 'open' || e.state === 'stagger') {
      e.comboHits++;
      var mult = 1;
      if (e.perfectOpen) mult *= CFG.PERFECT_DMG_MULT;
      if (e.comboHits >= 3) mult *= CFG.COMBO_BONUS;
      var dmg = Math.round(c.dmg * mult);
      e.hp = Math.max(0, e.hp - dmg);
      e.hurtAt = t; e.hurtSide = pu.side; e.hurtKind = pu.kind;
      e.blockedStreak = 0;
      this.stats.punchesLanded++;
      if (pu.kind === 'hook') this.stats.hooksLanded++;
      if (e.comboHits > this.stats.maxCombo) this.stats.maxCombo = e.comboHits;
      this._emit('enemyHit', {
        dmg: dmg, kind: pu.kind, side: pu.side,
        combo: e.comboHits, perfect: e.perfectOpen
      });
      if (e.hp <= 0) { this._setEnemy('ko'); this._ko('win'); }
      return;
    }

    if (e.state === 'idle' || e.state === 'recover' || e.state === 'between' ||
        e.state === 'tell' || e.state === 'feintBack') {
      var guarding = e.state !== 'tell' && e.state !== 'feintBack';
      if (pu.kind === 'hook' && guarding && e.state !== 'between') {
        // 훅으로 가드 깨기
        var gdmg = 3;
        e.hp = Math.max(0, e.hp - gdmg);
        e.hurtAt = t; e.hurtSide = pu.side; e.hurtKind = 'hook';
        e.blockedStreak = 0;
        e.comboHits = 0;
        e.perfectOpen = false;
        this.stats.punchesLanded++;
        this._setEnemy('stagger', CFG.STAGGER_TIME);
        this._emit('guardBreak', { dmg: gdmg, side: pu.side });
        if (e.hp <= 0) { this._setEnemy('ko'); this._ko('win'); }
        return;
      }
      e.blockAt = t;
      e.blockedStreak++;
      this.stats.punchesBlocked++;
      this._emit('blocked', { kind: pu.kind, side: pu.side });

      // 연타 응징
      var an = this.boss.annoyed;
      if (an && e.blockedStreak >= an.after && guarding) {
        e.blockedStreak = 0;
        e.queue = [];
        this._emit('annoyed', {});
        this._beginTell(an.move, false, an.tellScale);
      }
      return;
    }

    // 보스가 공격 중(strike)이면 헛손질
    this._emit('whiff', { kind: pu.kind, side: pu.side });
  };

  // ---- 승패 처리 -------------------------------------------------------
  P._ko = function (outcome) {
    this._koAt = this.t;
    this.result = {
      outcome: outcome, by: 'ko',
      time: CFG.MATCH_TIME - this.timeLeft,
      playerHp: this.player.hp, enemyHp: this.enemy.hp,
      stats: this.stats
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
      stats: this.stats
    };
    this._emit('timeUp', { outcome: outcome });
    this._emit('matchOver', { result: this.result });
  };

  root.Combat = Combat;
  if (typeof module !== 'undefined') module.exports = Combat;
})(typeof window !== 'undefined' ? window : globalThis);
