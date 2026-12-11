/* =========================================================================
 * input.js — 4분할 터치 입력 + PC 키보드
 * -------------------------------------------------------------------------
 * 화면 아래쪽 반투명 조작판(#pad)을 4칸으로 나눠 씁니다.
 *   ┌───────────┬───────────┐
 *   │ 왼손 공격  │ 오른손 공격 │  ← 탭: 잽(3연타 스트레이트, 회피 직후 어퍼컷)
 *   │           │           │     옆으로 스와이프: 훅
 *   ├───────────┼───────────┤
 *   │ 왼쪽 회피  │ 오른쪽 회피 │  ← 탭: 회피 / 계속 누르기: 가드
 *   └───────────┴───────────┘
 * PC 키보드: Q·E 잽 / Z·C (또는 Shift+Q·E) 훅 / A·D 또는 ←→ 회피(누르고 있으면 가드)
 *
 * 공격 칸: 손가락을 뗄 때 '탭', 옆으로 일정 거리 움직이는 순간 바로 '스와이프'
 * 회피 칸: 누르는 순간(pointerdown) 바로 처리 — 타이밍이 중요해서
 * 손가락 여러 개(멀티터치)를 각각 따로 추적합니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var SWIPE_PX = 22;     // 이만큼 옆으로 움직이면 스와이프(훅)
  var TAP_MAX_MS = 450;  // 이보다 오래 누르고 있다 떼면 탭으로 안 침

  var KEYMAP = {
    KeyQ: ['tap', 'L'], KeyE: ['tap', 'R'],
    KeyJ: ['tap', 'L'], KeyK: ['tap', 'R'],
    KeyZ: ['swipe', 'L'], KeyC: ['swipe', 'R'],
    KeyA: ['def', 'L'], KeyD: ['def', 'R'],
    ArrowLeft: ['def', 'L'], ArrowRight: ['def', 'R']
  };

  /**
   * @param padEl    조작판 요소 (data-zone="atkL|atkR|defL|defR" 자식 4개)
   * @param handlers { tap(side), swipe(side), press(side), release(side) }
   */
  function Input(padEl, handlers) {
    this.pad = padEl;
    this.h = handlers;
    this.enabled = true;         // false 로 두면 입력을 무시
    this.pointers = {};          // pointerId → { zone, x, y, t, done }
    this.keys = {};
    this.zones = {};
    var zs = padEl.querySelectorAll('[data-zone]');
    for (var i = 0; i < zs.length; i++) this.zones[zs[i].getAttribute('data-zone')] = zs[i];
    this._bind();
  }

  Input.prototype._zoneAt = function (x, y) {
    var r = this.pad.getBoundingClientRect();
    var left = (x - r.left) < r.width / 2;
    var top = (y - r.top) < r.height / 2;
    return (top ? 'atk' : 'def') + (left ? 'L' : 'R');
  };

  Input.prototype._light = function (zone, on) {
    var el = this.zones[zone];
    if (!el) return;
    if (on) { el.classList.add('on'); return; }
    // 같은 칸을 누른 다른 손가락이 남아 있으면 유지
    for (var id in this.pointers) if (this.pointers[id].zone === zone) return;
    for (var k in this.keys) if (this.keys[k] === zone) return;
    el.classList.remove('on');
  };

  Input.prototype._ripple = function (zone, x, y, cls) {
    var el = this.zones[zone];
    if (!el) return;
    var r = el.getBoundingClientRect();
    var d = document.createElement('span');
    d.className = 'ripple' + (cls ? ' ' + cls : '');
    d.style.left = (x - r.left) + 'px';
    d.style.top = (y - r.top) + 'px';
    el.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 450);
  };

  Input.prototype._fire = function (fn, side) {
    if (root.Sound) root.Sound.unlock();
    if (this.enabled && this.h[fn]) this.h[fn](side);
  };

  Input.prototype._bind = function () {
    var self = this, pad = this.pad;

    pad.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      var zone = self._zoneAt(e.clientX, e.clientY);
      self.pointers[e.pointerId] = { zone: zone, x: e.clientX, y: e.clientY, t: performance.now(), done: false };
      try { pad.setPointerCapture(e.pointerId); } catch (err) {}
      self._light(zone, true);
      self._ripple(zone, e.clientX, e.clientY);
      // 회피 칸은 누르는 즉시
      if (zone.indexOf('def') === 0) self._fire('press', zone.slice(3));
      else if (root.Sound) root.Sound.unlock();
    });

    pad.addEventListener('pointermove', function (e) {
      var pt = self.pointers[e.pointerId];
      if (!pt || pt.done || pt.zone.indexOf('atk') !== 0) return;
      var dx = e.clientX - pt.x, dy = e.clientY - pt.y;
      // 옆으로 충분히 움직이면 그 순간 훅 (손가락을 떼기 전에 바로 나감)
      if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 0.8) {
        pt.done = true;
        self._ripple(pt.zone, e.clientX, e.clientY, 'swipe');
        self._fire('swipe', pt.zone.slice(3));
      }
    });

    function end(e) {
      var pt = self.pointers[e.pointerId];
      if (!pt) return;
      delete self.pointers[e.pointerId];
      self._light(pt.zone, false);
      if (pt.zone.indexOf('def') === 0) {
        self._fire('release', pt.zone.slice(3));
      } else if (!pt.done && e.type === 'pointerup' && performance.now() - pt.t <= TAP_MAX_MS) {
        self._fire('tap', pt.zone.slice(3));
      }
    }
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    pad.addEventListener('lostpointercapture', end);
    // 길게 누를 때 뜨는 메뉴·확대 막기
    pad.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    pad.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });

    root.addEventListener('keydown', function (e) {
      var m = KEYMAP[e.code];
      if (!m || e.repeat) return;
      e.preventDefault();
      var act = m[0], side = m[1];
      if (act === 'tap' && e.shiftKey) act = 'swipe';
      var zone = (act === 'def' ? 'def' : 'atk') + side;
      self.keys[e.code] = zone;
      self._light(zone, true);
      if (act === 'def') self._fire('press', side);
      else self._fire(act, side);
    });
    root.addEventListener('keyup', function (e) {
      var zone = self.keys[e.code];
      if (!zone) return;
      delete self.keys[e.code];
      self._light(zone, false);
      if (zone.indexOf('def') === 0) self._fire('release', zone.slice(3));
    });
    // 다른 앱으로 전환되면 누른 것 모두 해제
    root.addEventListener('blur', function () { self.clear(); });
  };

  /** 눌린 상태 전부 초기화 */
  Input.prototype.clear = function () {
    this.pointers = {};
    this.keys = {};
    for (var z in this.zones) this.zones[z].classList.remove('on');
  };

  /** 튜토리얼 힌트: 칸 반짝이기. which: 'defL'|'defR'|'atkL'|'atkR' */
  Input.prototype.hint = function (which, dur) {
    var el = this.zones[which];
    if (!el) return;
    el.classList.add('hint');
    clearTimeout(el._hintT);
    el._hintT = setTimeout(function () { el.classList.remove('hint'); }, (dur || 0.8) * 1000);
  };

  Input.prototype.clearHints = function () {
    for (var z in this.zones) this.zones[z].classList.remove('hint');
  };

  root.Input = Input;
})(window);
