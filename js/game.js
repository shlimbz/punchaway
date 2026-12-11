/* =========================================================================
 * game.js — 전체 게임 흐름
 * -------------------------------------------------------------------------
 * 화면 순서: 타이틀 → (처음이면 조작법) → 대진 소개 → 카운트다운 → 전투 → 결과
 * 이 파일이 다른 모듈들을 연결합니다.
 *   Combat   : 전투 규칙 (combat.js)
 *   Renderer : 3D 화면 (renderer.js)
 *   Input    : 터치/키보드 (input.js)
 *   Sound    : 효과음 (audio.js)
 *   Storage  : 기록 저장 (storage.js)
 * ========================================================================= */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var boss = window.BOSSES[0];          // 1단계: 사원 김대충만 구현
  var combat = null;                    // 현재 전투
  var phase = 'title';                  // title | intro | countdown | fight | ending | result
  var paused = false;
  var renderMode = 'idle';              // renderer 에 넘길 모드
  var renderer = null;
  var lastTime = 0;

  // ---------------------------------------------------------------------
  // 3D 준비
  // ---------------------------------------------------------------------
  if (!window.THREE || !window.Renderer) {
    $('loading').textContent = '3D 엔진을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.';
    return;
  }
  try {
    renderer = new window.Renderer($('view'));
    renderer.setBoss(boss);
  } catch (e) {
    $('loading').textContent = '이 브라우저에서는 3D를 표시할 수 없어요. (WebGL 필요)';
    return;
  }

  var stage = $('stage');
  function resize() {
    var r = stage.getBoundingClientRect();
    renderer.resize(Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height)));
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  window.addEventListener('resize', resize);
  resize();
  $('loading').classList.add('hidden');

  // ---------------------------------------------------------------------
  // 입력 연결
  // ---------------------------------------------------------------------
  var input = new window.Input($('pad'), {
    press: function (kind, side) {
      if (combat && phase === 'fight' && !paused) combat.press(kind, side);
    },
    release: function (kind, side) {
      if (combat && phase === 'fight') combat.release(kind, side);
    }
  });

  // ---------------------------------------------------------------------
  // 화면 전환
  // ---------------------------------------------------------------------
  var SCREENS = ['scrTitle', 'scrHow', 'scrOrg', 'scrVs', 'scrPause', 'scrResult'];
  function show(id) {
    SCREENS.forEach(function (s) { $(s).classList.toggle('hidden', s !== id); });
  }
  function hideAll() { show(null); }

  // 사운드 설정
  var soundOn = window.Storage.getSetting('sound') !== false;
  window.Sound.setEnabled(soundOn);
  function syncSoundBtn() { $('btnSound').textContent = soundOn ? '소리 켬' : '소리 끔'; }
  syncSoundBtn();

  function click(id, fn) {
    $(id).addEventListener('click', function (e) {
      window.Sound.unlock();
      window.Sound.play('tap');
      fn(e);
    });
  }

  // 닫기 버튼 → 타이틀로
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
    b.addEventListener('click', function () {
      window.Sound.play('tap');
      if (afterHow) { var f = afterHow; afterHow = null; f(); }
      else show('scrTitle');
    });
  });

  var afterHow = null;  // 조작법을 닫은 뒤 이어서 할 일

  click('btnStart', function () {
    // 처음 하는 사람은 조작법부터
    if (window.Storage.get(boss.id).attempts === 0) {
      afterHow = goIntro;
      show('scrHow');
    } else goIntro();
  });
  click('btnHow', function () { show('scrHow'); });
  click('btnOrg', function () { renderOrg(); show('scrOrg'); });
  click('btnSound', function () {
    soundOn = !soundOn;
    window.Sound.setEnabled(soundOn);
    window.Storage.setSetting('sound', soundOn);
    syncSoundBtn();
  });
  var resetArmed = false;
  click('btnReset', function () {
    if (!resetArmed) { resetArmed = true; $('btnReset').textContent = '한 번 더 누르면 초기화돼요'; return; }
    resetArmed = false;
    window.Storage.reset();
    $('btnReset').textContent = '기록 초기화';
    renderOrg();
  });
  click('btnFight', startCountdown);
  click('pauseBtn', function () { if (phase === 'fight') setPaused(true); });
  click('btnResume', function () { setPaused(false); });
  click('btnRetry', function () { setPaused(false); goIntro(); });
  click('btnQuit', function () { setPaused(false); goTitle(); });
  click('btnAgain', goIntro);
  click('btnHome', goTitle);
  click('btnNext', function () {
    flash('주임 박잔소리는 준비 중이에요', 'small');
  });

  // ---------------------------------------------------------------------
  // 조직도
  // ---------------------------------------------------------------------
  function fmtTime(s) {
    if (s == null) return '-';
    var m = Math.floor(s / 60), r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

  function renderOrg() {
    var all = [boss].concat(window.UPCOMING_BOSSES);
    $('orgList').innerHTML = all.map(function (b) {
      var playable = b === boss;
      var rec = playable ? window.Storage.get(b.id) : null;
      var cleared = playable && window.Storage.isCleared(b.id);
      var cls = cleared ? 'cleared' : playable ? 'now' : 'locked';
      var status = cleared ? '명패 획득 · ' + fmtTime(rec.bestTime)
        : playable ? (rec.attempts ? '도전 ' + rec.attempts + '회' : '도전 가능')
        : '준비 중';
      return '<li class="' + cls + '"><span class="r">' + esc(b.rank) + '</span>' +
        '<span class="n">' + esc(b.name) + '<small>' + esc(b.style) + '</small></span>' +
        '<span class="s">' + esc(status) + '</span></li>';
    }).reverse().join('');
  }

  // ---------------------------------------------------------------------
  // 흐름
  // ---------------------------------------------------------------------
  function goTitle() {
    phase = 'title';
    combat = null;
    renderMode = 'idle';
    $('hud').classList.add('hidden');
    show('scrTitle');
  }

  function goIntro() {
    phase = 'intro';
    combat = null;
    renderMode = 'idle';
    $('hud').classList.add('hidden');
    $('vsRank').textContent = boss.rank;
    $('vsName').textContent = boss.name;
    $('vsLine').textContent = '“' + boss.introLine + '”';
    var rec = window.Storage.get(boss.id);
    $('vsMeta').textContent = boss.animal + ' · ' + boss.style +
      (rec.attempts ? ' · 도전 ' + rec.attempts + '회' + (rec.bestTime != null ? ' · 최단 ' + fmtTime(rec.bestTime) : '') : '');
    show('scrVs');
  }

  function startCountdown() {
    hideAll();
    window.Storage.recordAttempt(boss.id);
    var rec = window.Storage.get(boss.id);
    var useHints = rec.attempts <= 2;   // 처음 두 판은 힌트 표시
    combat = new window.Combat(boss, { hints: useHints ? boss.hints : 0 });
    lastHp = { me: 1, foe: 1 };
    updateHud(true);
    $('hud').classList.remove('hidden');
    $('foeRank').textContent = boss.rank;
    $('foeName').textContent = boss.name;
    renderMode = 'fight';
    phase = 'countdown';
    input.clear();
    var n = 3;
    (function tick() {
      if (phase !== 'countdown') return;
      if (n > 0) {
        flash(String(n), 'huge');
        window.Sound.play('count');
        n--;
        setTimeout(tick, 700);
      } else {
        flash('파이트!', 'huge good');
        window.Sound.play('bell');
        phase = 'fight';
      }
    })();
  }

  function setPaused(v) {
    paused = v;
    if (v) {
      if (combat) combat.releaseAll();
      input.clear();
      show('scrPause');
    } else hideAll();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && phase === 'fight' && !paused) setPaused(true);
  });

  // ---------------------------------------------------------------------
  // 연출: 글자 띄우기, 예고 표시, 힌트
  // ---------------------------------------------------------------------
  function flash(text, cls, top) {
    var d = document.createElement('div');
    d.className = 'call ' + (cls || '');
    d.textContent = text;
    if (top != null) d.style.top = top + '%';
    $('callouts').appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, cls && cls.indexOf('huge') >= 0 ? 1600 : 800);
  }

  var tellMark = $('tellMark');
  function showTell(ev) {
    tellMark.className = 'tell-mark';
    void tellMark.offsetWidth; // 애니메이션 다시 시작
    tellMark.textContent = ev.kind === 'jab' ? '!' : '!!';
    tellMark.classList.add('show', ev.side);
    clearTimeout(tellMark._t);
    tellMark._t = setTimeout(function () { tellMark.className = 'tell-mark'; }, ev.dur * 1000);
  }
  function hideTell() { clearTimeout(tellMark._t); tellMark.className = 'tell-mark'; }

  var hintText = $('hintText');
  function showHint(ev) {
    input.hint(ev.zone, ev.dur);
    var msg = {
      defAny: '잽! 아무 쪽으로나 피하기',
      defL: '훅! 왼쪽으로 피하기',
      defR: '훅! 오른쪽으로 피하기',
      atkAny: '지금 때리기!'
    }[ev.zone];
    hintText.textContent = msg || '';
    hintText.classList.add('show');
    clearTimeout(hintText._t);
    hintText._t = setTimeout(function () { hintText.classList.remove('show'); }, ev.dur * 1000);
  }

  function hurtFlash() {
    var h = $('hurt');
    h.classList.remove('on'); void h.offsetWidth; h.classList.add('on');
  }

  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  // ---------------------------------------------------------------------
  // 전투 이벤트 처리
  // ---------------------------------------------------------------------
  function handleEvent(ev) {
    renderer.onEvent(ev);
    var S = window.Sound;
    switch (ev.type) {
      case 'tell': showTell(ev); S.play('tell'); break;
      case 'hint': showHint(ev); break;
      case 'feint': hideTell(); flash('낚였지?', 'small', 30); break;
      case 'dodgeStart': S.play('whoosh'); break;
      case 'dodge':
        hideTell();
        if (ev.perfect) { flash('퍼펙트!', 'perfect'); S.play('perfect'); buzz(15); }
        else { flash('회피!', 'small good'); S.play('dodge'); }
        break;
      case 'guard':
        hideTell();
        flash(ev.dmg ? '가드 -' + ev.dmg : '가드!', 'small good');
        S.play('guard');
        break;
      case 'playerHit':
        hideTell();
        hurtFlash();
        buzz(ev.kind === 'hook' ? 60 : 30);
        S.play('playerHit');
        if (ev.wrongSide) flash('반대쪽으로!', 'small bad');
        else flash('-' + ev.dmg, 'small bad');
        break;
      case 'open': if (ev.perfect) flash('빈틈!', 'small perfect', 60); break;
      case 'punchStart': break;
      case 'enemyHit':
        S.play(ev.kind === 'hook' ? 'hook' : 'jab');
        flash(ev.combo >= 3 ? ev.combo + '콤보 -' + ev.dmg : '-' + ev.dmg, 'dmg');
        buzz(10);
        break;
      case 'guardBreak':
        S.play('guardBreak');
        flash('가드 브레이크!', 'perfect');
        break;
      case 'blocked': S.play('blocked'); flash('막힘', 'small', 30); break;
      case 'whiff': flash('헛손질', 'small', 30); break;
      case 'annoyed': S.play('annoyed'); flash('짜증!', 'bad', 26); break;
      case 'ko':
        hideTell();
        S.play('ko');
        flash('K.O.!', 'huge perfect');
        buzz([40, 60, 120]);
        phase = 'ending';
        input.clear();
        combat.releaseAll();
        break;
      case 'timeUp':
        flash('타임 오버', 'huge');
        S.play('bell');
        phase = 'ending';
        break;
      case 'matchOver':
        finishMatch(ev.result);
        break;
    }
  }

  // ---------------------------------------------------------------------
  // 결과
  // ---------------------------------------------------------------------
  function finishMatch(res) {
    var isBest = window.Storage.recordResult(boss.id, res);
    renderMode = res.outcome === 'win' ? 'win' : res.outcome === 'lose' ? 'lose' : 'idle';
    setTimeout(function () {
      phase = 'result';
      showResult(res, isBest);
      window.Sound.play(res.outcome === 'win' ? 'win' : 'lose');
    }, res.by === 'ko' ? 600 : 1500);
  }

  function showResult(res, isBest) {
    var st = res.stats;
    var titles = {
      win: res.by === 'ko' ? 'KO 승!' : '판정승!',
      lose: res.by === 'ko' ? 'KO 패…' : '판정패…',
      draw: '무승부'
    };
    $('resKicker').textContent = res.outcome === 'win' ? '승진 심사 통과' : '승진 심사 탈락';
    $('resTitle').textContent = titles[res.outcome];
    $('resPlate').classList.toggle('hidden', res.outcome !== 'win');
    $('resPlate').firstChild.textContent = boss.rank;
    $('resLine').textContent = boss.name + ': “' + (res.outcome === 'win' ? boss.winLine : boss.loseLine) + '”';
    var items = [
      ['경기 시간', fmtTime(res.time), isBest],
      ['퍼펙트 회피', st.perfects + '회'],
      ['최대 콤보', st.maxCombo + '연타'],
      ['맞은 횟수', st.hitsTaken + '회']
    ];
    $('resStats').innerHTML = items.map(function (it) {
      return '<div' + (it[2] ? ' class="best"' : '') + '><dt>' + it[0] + '</dt><dd>' + it[1] + '</dd></div>';
    }).join('');
    $('resTip').textContent = res.outcome === 'win' ? nextTip(res) : loseTip(st);
    $('btnAgain').textContent = res.outcome === 'win' ? '한 판 더' : '재도전';
    $('btnNext').disabled = res.outcome !== 'win';
    show('scrResult');
  }

  function loseTip(st) {
    if (st.punchesBlocked > st.punchesLanded) return '팁: 가드 중인 상대는 잽이 막혀요. 먼저 피하고, 빈틈에 때리세요.';
    if (st.dodges < 3) return '팁: 주먹을 당기는 게 보이면 아래 칸을 탭해서 피하세요.';
    if (st.perfects === 0) return '팁: 주먹이 닿기 직전에 피하면 퍼펙트! 빈틈이 훨씬 길어져요.';
    return '팁: 팔을 크게 젖히면 훅이에요. 반대쪽으로 피해야 해요.';
  }
  function nextTip(res) {
    if (res.stats.perfects === 0) return '다음엔 퍼펙트 회피에 도전해 보세요. 데미지가 1.5배예요.';
    if (res.stats.hooksLanded === 0) return '빈틈에 공격존을 꾹 눌렀다 떼면 강력한 훅이 나가요.';
    return '사원 승진 완료! 주임 박잔소리는 다음 단계에서 만나요.';
  }

  // ---------------------------------------------------------------------
  // 상단 HUD
  // ---------------------------------------------------------------------
  var lastHp = { me: 1, foe: 1 };
  var meFill = document.querySelector('.me .fill'), meGhost = document.querySelector('.me .ghost');
  var foeFill = document.querySelector('.foe .fill'), foeGhost = document.querySelector('.foe .ghost');
  var timerEl = $('timer');
  var lastSec = -1;

  function updateHud(force) {
    if (!combat) return;
    var me = combat.player.hp / combat.player.max;
    var foe = combat.enemy.hp / combat.enemy.max;
    if (force || me !== lastHp.me) {
      meFill.style.width = (me * 100) + '%';
      meGhost.style.width = (me * 100) + '%';
      lastHp.me = me;
    }
    if (force || foe !== lastHp.foe) {
      foeFill.style.width = (foe * 100) + '%';
      foeGhost.style.width = (foe * 100) + '%';
      lastHp.foe = foe;
    }
    var sec = Math.ceil(combat.timeLeft);
    if (force || sec !== lastSec) {
      lastSec = sec;
      var m = Math.floor(sec / 60), s = sec % 60;
      timerEl.textContent = m + ':' + (s < 10 ? '0' : '') + s;
      timerEl.classList.toggle('low', sec <= 30);
    }
  }

  // ---------------------------------------------------------------------
  // 메인 루프
  // ---------------------------------------------------------------------
  function frame(now) {
    var dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0.016;
    lastTime = now;

    if (combat && !paused && (phase === 'fight' || phase === 'ending')) {
      combat.update(dt);
      var evs = combat.drainEvents();
      for (var i = 0; i < evs.length; i++) handleEvent(evs[i]);
      updateHud(false);
    }
    // 카운트다운 중에는 전투 시간을 멈춘 채 대기 자세만 보여 줌
    renderer.update(paused ? 0 : dt, combat, renderMode);
    requestAnimationFrame(frame);
  }

  // 개발용: 브라우저 콘솔에서 ToesaPunch.combat 으로 전투 상태 확인 가능
  window.ToesaPunch = { get combat() { return combat; }, get phase() { return phase; } };

  goTitle();
  requestAnimationFrame(frame);
})();
