/* =========================================================================
 * audio.js — 효과음 (Web Audio 로 직접 합성, 음원 파일 없음)
 * -------------------------------------------------------------------------
 * 나중에 assets/ 폴더에 진짜 효과음 파일을 넣으면 play() 안에서
 * 파일 재생으로 바꾸면 됩니다.
 * 모바일 브라우저는 첫 터치 이후에만 소리를 낼 수 있어서 unlock() 을 부릅니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var ctx = null;
  var master = null;
  var enabled = true;

  function ensure() {
    if (ctx) return ctx;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
    } catch (e) { ctx = null; }
    return ctx;
  }

  // 짧은 음 하나
  function tone(freq, dur, type, vol, slideTo, delay) {
    var c = ensure(); if (!c || !enabled) return;
    var t0 = c.currentTime + (delay || 0);
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.3, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  // 짧은 잡음 (타격감)
  function noise(dur, vol, filterFreq, delay) {
    var c = ensure(); if (!c || !enabled) return;
    var t0 = c.currentTime + (delay || 0);
    var len = Math.floor(c.sampleRate * dur);
    var buf = c.createBuffer(1, len, c.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = c.createBufferSource();
    src.buffer = buf;
    var f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filterFreq || 1200;
    var g = c.createGain();
    g.gain.value = vol || 0.4;
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0);
  }

  var SFX = {
    jab:      function () { noise(0.08, 0.5, 1800); tone(180, 0.07, 'square', 0.15, 90); },
    hook:     function () { noise(0.16, 0.7, 1100); tone(140, 0.14, 'square', 0.22, 60); },
    upper:    function () { noise(0.2, 0.8, 1500); tone(110, 0.2, 'square', 0.25, 330); tone(880, 0.1, 'square', 0.12, null, 0.06); },
    blocked:  function () { tone(520, 0.05, 'square', 0.12); tone(380, 0.06, 'square', 0.1, null, 0.03); },
    whoosh:   function () { noise(0.14, 0.18, 3200); },
    dodge:    function () { tone(660, 0.07, 'triangle', 0.18, 880); },
    perfect:  function () { tone(880, 0.08, 'square', 0.18); tone(1320, 0.14, 'square', 0.18, null, 0.07); },
    playerHit:function () { noise(0.2, 0.8, 700); tone(120, 0.18, 'sawtooth', 0.2, 50); },
    guard:    function () { noise(0.07, 0.4, 900); tone(240, 0.06, 'square', 0.1); },
    guardBreak:function(){ noise(0.18, 0.7, 1400); tone(300, 0.12, 'square', 0.2, 120); },
    tell:     function () { tone(330, 0.06, 'triangle', 0.08); },
    annoyed:  function () { tone(200, 0.08, 'sawtooth', 0.15, 260); tone(200, 0.08, 'sawtooth', 0.15, 260, 0.1); },
    bell:     function () { tone(1046, 0.6, 'triangle', 0.25, 1040); tone(1568, 0.5, 'sine', 0.12, null, 0.01); },
    count:    function () { tone(660, 0.12, 'square', 0.15); },
    go:       function () { tone(990, 0.3, 'square', 0.18); },
    ko:       function () { tone(523, 0.12, 'square', 0.2); tone(392, 0.12, 'square', 0.2, null, 0.12); tone(262, 0.4, 'square', 0.22, null, 0.24); },
    win:      function () { [523, 659, 784, 1046].forEach(function (f, i) { tone(f, 0.16, 'square', 0.16, null, i * 0.11); }); },
    lose:     function () { [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.18, null, i * 0.16); }); },
    tap:      function () { tone(740, 0.04, 'square', 0.08); }
  };

  root.Sound = {
    unlock: function () {
      var c = ensure();
      if (c && c.state === 'suspended') { try { c.resume(); } catch (e) {} }
    },
    play: function (name) {
      if (!enabled || !SFX[name]) return;
      try { SFX[name](); } catch (e) {}
    },
    setEnabled: function (v) { enabled = !!v; },
    isEnabled: function () { return enabled; }
  };
})(window);
