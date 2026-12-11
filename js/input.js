/* =========================================================================
 * input.js — 4분할 터치 입력 + PC 키보드
 * -------------------------------------------------------------------------
 * 화면 아래 조작판(#pad)을 4칸으로 나눠 씁니다.
 *   ┌─────────┬─────────┐
 *   │ 왼손공격 │ 오른손공격│   ← 탭: 잽 / 길게 눌렀다 떼기: 훅
 *   ├─────────┼─────────┤
 *   │ 왼쪽회피 │ 오른쪽회피│   ← 탭: 회피 / 계속 누르기: 가드
 *   └─────────┴─────────┘
 * PC 키보드: Q=왼손 E=오른손 A=왼쪽회피 D=오른쪽회피 (방향키 ←→ 도 회피)
 *
 * 반응 속도가 중요해서 click 이 아니라 pointerdown 순간에 바로 처리합니다.
 * 손가락 여러 개(멀티터치)를 각각 따로 추적합니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var KEYMAP = {
    KeyQ: ['atk', 'L'], KeyE: ['atk', 'R'],
    KeyA: ['def', 'L'], KeyD: ['def', 'R'],
    ArrowLeft: ['def', 'L'], ArrowRight: ['def', 'R'],
    KeyJ: ['atk', 'L'], KeyK: ['atk', 'R']
  };

  function Input(padEl, handlers) {
    this.pad = padEl;
    this.h = handlers;           // { press(kind, side), release(kind, side) }
    this.enabled = true;       // false 로 두면 입력을 무시
    this.pointers = {};          // pointerId → zone 요소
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

  Input.prototype._down = function (zone, x, y) {
    var el = this.zones[zone];
    if (el) {
      el.classList.add('on');
      if (x != null) this._ripple(el, x, y);
    }
    if (root.Sound) root.Sound.unlock();
    if (this.enabled) this.h.press(zone.slice(0, 3), zone.slice(3));
  };

  Input.prototype._up = function (zone) {
    var el = this.zones[zone];
    // 같은 칸을 누른 다른 손가락이 남아 있으면 유지
    for (var id in this.pointers) if (this.pointers[id] === zone) return;
    for (var k in this.keys) if (this.keys[k] === zone) return;
    if (el) el.classList.remove('on');
    if (this.enabled) this.h.release(zone.slice(0, 3), zone.slice(3));
  };

  Input.prototype._ripple = function (el, x, y) {
    var r = el.getBoundingClientRect();
    var d = document.createElement('span');
    d.className = 'ripple';
    d.style.left = (x - r.left) + 'px';
    d.style.top = (y - r.top) + 'px';
    el.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 450);
  };

  Input.prototype._bind = function () {
    var self = this, pad = this.pad;

    pad.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      var zone = self._zoneAt(e.clientX, e.clientY);
      self.pointers[e.pointerId] = zone;
      try { pad.setPointerCapture(e.pointerId); } catch (err) {}
      self._down(zone, e.clientX, e.clientY);
    });

    function end(e) {
      var zone = self.pointers[e.pointerId];
      if (!zone) return;
      delete self.pointers[e.pointerId];
      self._up(zone);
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
      var zone = m[0] + m[1];
      self.keys[e.code] = zone;
      self._down(zone);
    });
    root.addEventListener('keyup', function (e) {
      var zone = self.keys[e.code];
      if (!zone) return;
      delete self.keys[e.code];
      self._up(zone);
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

  /** 튜토리얼 힌트: 칸 반짝이기. which: 'defL'|'defR'|'defAny'|'atkAny' */
  Input.prototype.hint = function (which, dur) {
    var list = which === 'defAny' ? ['defL', 'defR'] : which === 'atkAny' ? ['atkL', 'atkR'] : [which];
    var self = this;
    list.forEach(function (z) {
      var el = self.zones[z];
      if (!el) return;
      el.classList.add('hint');
      clearTimeout(el._hintT);
      el._hintT = setTimeout(function () { el.classList.remove('hint'); }, (dur || 0.8) * 1000);
    });
  };

  Input.prototype.clearHints = function () {
    for (var z in this.zones) this.zones[z].classList.remove('hint');
  };

  root.Input = Input;
})(window);
