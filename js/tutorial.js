/* =========================================================================
 * tutorial.js — 신입사원 연수 (단계별 튜토리얼)
 * -------------------------------------------------------------------------
 * 인사팀 오연수(boss.js 의 TRAINER)가 정해진 동작을 보여 주고,
 * 플레이어가 성공할 때까지 기다렸다가 다음 단계로 넘어갑니다.
 * 플레이어 체력은 줄지 않고(체력 무한), 시간 제한도 없습니다.
 *
 * 단계(STEPS) 항목
 *   title, text : 화면에 보여 줄 제목과 설명 (짧게)
 *   need        : 몇 번 성공하면 통과
 *   mode        : 'attack'(상대가 공격) | 'open'(상대가 비틀거림) | 'guard'(상대가 가드만)
 *   moves       : attack 모드에서 번갈아 쓸 기술
 *   count(ev)   : 이 이벤트가 성공 1회인지
 * 단계를 바꾸거나 추가하려면 STEPS 만 고치면 됩니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var STEPS = [
    { key: 'dodge', title: '피하기', text: '주먹을 당기면 반대쪽 아래를 탭', need: 3,
      mode: 'attack', moves: ['jabL', 'jabR'], hints: true,
      count: function (ev) { return ev.type === 'dodge'; } },
    { key: 'guard', title: '가드', text: '아래 칸을 꾹 누르고 버티기', need: 2,
      mode: 'attack', moves: ['jabR', 'jabL'], zones: ['defL', 'defR'],
      count: function (ev) { return ev.type === 'guard'; } },
    { key: 'jab', title: '잽', text: '비틀거릴 때 위 칸을 탭', need: 3,
      mode: 'open', zones: ['atkL', 'atkR'],
      count: function (ev) { return ev.type === 'enemyHit'; } },
    { key: 'straight', title: '스트레이트', text: '탭·탭·탭 리듬 있게! 세 번째가 강펀치', need: 2,
      mode: 'open', zones: ['atkL', 'atkR'],
      count: function (ev) { return ev.type === 'enemyHit' && ev.kind === 'straight'; } },
    { key: 'upper', title: '어퍼컷', text: '피하자마자 바로 위 칸을 탭', need: 2,
      mode: 'attack', moves: ['jabL', 'jabR'], hints: true,
      count: function (ev) { return ev.type === 'enemyHit' && ev.kind === 'upper'; } },
    { key: 'hook', title: '훅', text: '위 칸을 바깥쪽으로 쓱 밀기', need: 2,
      mode: 'guard', zones: ['atkL', 'atkR'],
      count: function (ev) { return ev.type === 'guardBreak' || (ev.type === 'enemyHit' && ev.kind === 'hook'); } },
    { key: 'interrupt', title: '선제 공격', text: '팔을 크게 젖히면 그쪽 위 칸을 먼저 탭', need: 1,
      mode: 'attack', moves: ['hookL', 'hookR'], tellScale: 1.4, interruptHint: true,
      count: function (ev) { return ev.type === 'interrupt'; } },
    { key: 'feint', title: '페이크', text: '젖혔다 멈칫하면 페이크! 가만히 참기', need: 2,
      mode: 'attack', moves: ['feintL', 'feintR'], feint: true,
      count: function () { return false; } }
  ];

  /**
   * @param ui { step(step, index, total), progress(n, need), praise(text), hint(zone, dur), done() }
   */
  function Tutorial(ui) {
    this.ui = ui;
    this.c = new root.Combat(root.TRAINER, { god: true });
    this.c.timeLeft = Infinity; // 시간 제한 없음
    this.i = -1;
    this.done = false;
    this._next();
  }
  Tutorial.STEPS = STEPS;
  var P = Tutorial.prototype;

  P.step = function () { return STEPS[this.i]; };

  P._next = function () {
    this.i++;
    var c = this.c;
    c.releaseAll();
    c.enemy.queue = [];
    c._setEnemy('idle', 999);
    c.enemy.hp = c.enemy.max;
    if (this.i >= STEPS.length) {
      this.done = true;
      this.ui.done();
      return;
    }
    var st = STEPS[this.i];
    this.count = 0;
    this.wait = 1.0;        // 다음 동작까지 대기
    this.moveIdx = 0;
    this.passing = false;
    this.feintClean = null;
    c.hintsLeft = st.hints ? 999 : 0;
    c.openHintsLeft = st.key === 'upper' ? 999 : 0;
    this.ui.step(st, this.i, STEPS.length);
    this.ui.progress(0, st.need);
  };

  /** 건너뛰기 */
  P.skip = function () {
    if (this.done) return;
    this.i = STEPS.length - 1;
    this._next();
  };

  /** 매 프레임 (combat.update 전에 호출) */
  P.update = function (dt) {
    if (this.done) return;
    var c = this.c, e = c.enemy, st = STEPS[this.i];
    c.timeLeft = Infinity;
    e.hp = e.max; // 연습 상대는 쓰러지지 않음
    if (this.passing) return;

    // 연수 상대가 스스로 공격하려 하면(휘청인 뒤 반격 등) 공격 단계가 아닐 땐 취소
    if (st.mode !== 'attack' && e.state === 'tell' && !this._ownTell) {
      e.queue = [];
      c._setEnemy('idle', 999);
    }
    this._ownTell = false;

    var calm = e.state === 'idle';
    if (!calm) { this.wait = Math.max(this.wait, 0.5); return; }
    this.wait -= dt;
    if (this.wait > 0) return;

    if (st.mode === 'attack') {
      var mv = st.moves[this.moveIdx++ % st.moves.length];
      this._ownTell = true;
      c._beginTell(mv, false, st.tellScale || 1);
      this._ownTell = false;
      if (st.interruptHint) {
        var m = root.TRAINER.moves[mv];
        this.ui.hint('atk' + m.side, e.dur * 0.6);
      }
      this.wait = 1.1;
    } else if (st.mode === 'open') {
      // 비틀거리는 상태를 길게 만들어 줌
      e.openSide = null; e.perfectOpen = false; e.comboHits = 0;
      c._setEnemy('open', 3.5);
      this.wait = 0.8;
    } else if (st.mode === 'guard') {
      e.guardBroken = false;
      this.wait = 0.6;
    }
    if (st.zones) st.zones.forEach(function (z) { this.ui.hint(z, 1.2); }, this);
  };

  /** combat 이벤트 받기 */
  P.onEvent = function (ev) {
    if (this.done || this.passing) return;
    var st = STEPS[this.i];
    if (st.feint) {
      // 페이크 단계: 페이크 예고 중에 움직이지 않으면 성공
      if (ev.type === 'tell' && ev.kind === 'feint') this.feintClean = true;
      else if ((ev.type === 'dodgeStart' || ev.type === 'punchStart') && this.c.enemy.state === 'tell') {
        if (this.feintClean) this.ui.praise('참아요!', true);
        this.feintClean = false;
      } else if (ev.type === 'feint') {
        if (this.feintClean) this._score();
        this.feintClean = null;
      }
      return;
    }
    if (st.count(ev)) this._score();
  };

  P._score = function () {
    var st = STEPS[this.i];
    this.count++;
    this.ui.progress(this.count, st.need);
    if (this.count >= st.need) {
      this.passing = true;
      this.ui.praise(this.i === STEPS.length - 1 ? '연수 완료!' : '좋아요!');
      var self = this;
      setTimeout(function () { self.passing = false; self._next(); }, 1100);
    }
  };

  root.Tutorial = Tutorial;
  if (typeof module !== 'undefined') module.exports = Tutorial;
})(typeof window !== 'undefined' ? window : globalThis);
