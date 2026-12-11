/* =========================================================================
 * game.js — 전체 게임 흐름
 * -------------------------------------------------------------------------
 * 화면 순서: 타이틀 → 조직도(상대 고르기) → 대진 소개 → 카운트다운 → 전투 → 결과
 * 이 파일이 다른 모듈들을 연결합니다.
 *   Combat   : 전투 규칙 (combat.js)
 *   Renderer : 3D 화면 (renderer.js)
 *   Input    : 터치/키보드 (input.js)
 *   Sound    : 효과음 (audio.js)
 *   Storage  : 기록·설정 저장 (storage.js)
 * ========================================================================= */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var BOSSES = window.BOSSES;
  var RANKS = window.PLAYER_RANKS;
  var Store = window.Storage;
  var boss = BOSSES[0];                 // 지금 상대
  var style = Store.getSetting('style') === 'human' ? 'human' : 'animal'; // 캐릭터 버전
  var tutorial = null;                  // 연수(튜토리얼) 진행 중이면 Tutorial 객체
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
    renderer.setBoss(boss, style);
  } catch (e) {
    $('loading').textContent = '이 브라우저에서는 3D를 표시할 수 없어요. (WebGL 필요)';
    if (window.console) console.error(e);
    return;
  }

  var stage = $('stage');
  function resize() {
    var r = stage.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    // 화면 나누기: 아래 조작판 높이를 먼저 정하고, 남은 위쪽에 보스가 오도록
    var padH = Math.round(Math.min(420, Math.max(230, h * 0.44)));
    var viewH = Math.min(Math.round(w * 1.08), h - padH + 16);
    renderer.resize(w, h, viewH);
    // 실제 값을 CSS에 알려 줌 (글자 연출·조작판 위치용)
    $('app').style.setProperty('--view-h', viewH + 'px');
    $('app').style.setProperty('--pad-h', padH + 'px');
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  window.addEventListener('resize', resize);
  resize();
  $('loading').classList.add('hidden');

  // ---------------------------------------------------------------------
  // 입력 연결
  // ---------------------------------------------------------------------
  function live() { return combat && (phase === 'fight' || phase === 'tutorial') && !paused; }
  var input = new window.Input($('pad'), {
    tap: function (side) { if (live()) combat.tap(side); },         // 잽·스트레이트·어퍼컷
    swipe: function (side) { if (live()) combat.swipe(side); },     // 훅
    press: function (side) { if (live()) combat.press('def', side); },   // 회피 / 가드 시작
    release: function (side) { if (combat && (phase === 'fight' || phase === 'tutorial')) combat.release('def', side); }
  });

  // ---------------------------------------------------------------------
  // 화면 전환
  // ---------------------------------------------------------------------
  var SCREENS = ['scrTitle', 'scrTutDone', 'scrOrg', 'scrTest', 'scrVs', 'scrPause', 'scrResult'];
  function show(id) {
    SCREENS.forEach(function (s) { $(s).classList.toggle('hidden', s !== id); });
  }
  function hideAll() { show(null); }

  // 사운드 설정
  var soundOn = Store.getSetting('sound') !== false;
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

  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
    b.addEventListener('click', function () {
      window.Sound.play('tap');
      show('scrTitle');
    });
  });

  click('btnStart', function () {
    // 처음이면 연수(튜토리얼)부터
    if (!Store.getSetting('tutorialDone')) startTutorial();
    else openOrg();
  });
  click('btnTut', startTutorial);
  click('btnTutSkip', function () { endTutorial(true); });
  click('btnTutGo', function () { goIntro(BOSSES[0]); });
  click('btnTutAgain', startTutorial);
  click('btnTest', function () { syncTestOpts(); show('scrTest'); });
  click('btnSound', function () {
    soundOn = !soundOn;
    window.Sound.setEnabled(soundOn);
    Store.setSetting('sound', soundOn);
    syncSoundBtn();
  });
  var resetArmed = false;
  click('btnReset', function () {
    if (!resetArmed) { resetArmed = true; $('btnReset').textContent = '한 번 더 누르면 초기화돼요'; return; }
    resetArmed = false;
    var keep = { sound: soundOn, unlockAll: Store.getSetting('unlockAll'), god: Store.getSetting('god'),
      hints: Store.getSetting('hints'), style: style, tutorialDone: Store.getSetting('tutorialDone') };
    Store.reset();
    for (var k in keep) Store.setSetting(k, keep[k]);
    $('btnReset').textContent = '기록이 초기화됐어요';
  });
  click('btnFight', startCountdown);
  click('pauseBtn', function () { if (phase === 'fight') setPaused(true); });
  click('btnResume', function () { setPaused(false); });
  click('btnRetry', function () { setPaused(false); goIntro(boss); });
  click('btnQuit', function () { setPaused(false); goTitle(); });
  click('btnAgain', function () { goIntro(boss); });
  click('btnHome', goTitle);
  click('btnNext', function () {
    var next = BOSSES[boss.order]; // order 는 1부터라서 다음 보스의 index
    if (next) goIntro(next); else openOrg();
  });

  // ---------------------------------------------------------------------
  // 테스트 설정
  // ---------------------------------------------------------------------
  var OPTS = { optUnlock: 'unlockAll', optGod: 'god', optHints: 'hints' };
  function syncTestOpts() {
    for (var id in OPTS) $(id).checked = !!Store.getSetting(OPTS[id]);
    Array.prototype.forEach.call($('styleSeg').children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-style') === style);
    });
  }
  // 캐릭터 버전 바꾸기: 동물 ↔ 사람 (바로 화면에 반영)
  $('styleSeg').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-style]');
    if (!b) return;
    style = b.getAttribute('data-style');
    Store.setSetting('style', style);
    window.Sound.play('tap');
    renderer.setBoss(tutorial ? window.TRAINER : boss, style);
    syncTestOpts();
  });
  Object.keys(OPTS).forEach(function (id) {
    $(id).addEventListener('change', function () {
      Store.setSetting(OPTS[id], $(id).checked);
      window.Sound.play('tap');
    });
  });

  // ---------------------------------------------------------------------
  // 조직도 = 상대 고르기
  // ---------------------------------------------------------------------
  function fmtTime(s) {
    if (s == null) return '-';
    var m = Math.floor(s / 60), r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

  /** 도전 가능한지: 테스트 설정이 켜져 있거나, 앞 보스를 이겼으면 */
  function isUnlocked(b) {
    if (b.order === 1 || Store.getSetting('unlockAll')) return true;
    return Store.isCleared(BOSSES[b.order - 2].id);
  }

  function openOrg() {
    var list = $('orgList');
    list.innerHTML = BOSSES.slice().reverse().map(function (b) {
      var rec = Store.get(b.id);
      var cleared = Store.isCleared(b.id);
      var open = isUnlocked(b);
      var cls = cleared ? 'cleared' : open ? 'now' : 'locked';
      var status = cleared ? '명패 · ' + fmtTime(rec.bestTime)
        : open ? (rec.attempts ? '도전 ' + rec.attempts + '회' : '도전 가능')
        : '잠김';
      return '<li class="' + cls + '"><button type="button" data-boss="' + b.order + '"' + (open ? '' : ' disabled') + '>' +
        '<span class="r">' + esc(b.rank) + '</span>' +
        '<span class="n">' + esc(b.name) + '<small>' + esc(b.animal) + ' · ' + esc(b.style) + '</small></span>' +
        '<span class="s">' + esc(status) + '</span></button></li>';
    }).join('');
    show('scrOrg');
  }
  $('orgList').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-boss]');
    if (!btn || btn.disabled) return;
    window.Sound.play('tap');
    goIntro(BOSSES[Number(btn.getAttribute('data-boss')) - 1]);
  });

  // ---------------------------------------------------------------------
  // 앨범 (임시): 상대 9명과 배경을 빠르게 넘겨 보기
  // ---------------------------------------------------------------------
  var THEME_NAMES = {
    office: '낮의 사무실', meeting: '회의실', pantry: '탕비실', dept: '노을 지는 부서',
    night: '밤 11시 47분 사무실', gm: '부장실', exec: '임원층', ceo: '사장실', training: '연수원'
  };
  var album = null; // { list, i, act, idleFor }

  function openAlbum() {
    hideAll();
    phase = 'album';
    combat = null;
    album = { list: BOSSES.concat([window.TRAINER]), i: 0, act: 'idle', idleFor: 0 };
    $('pad').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('album').classList.remove('hidden');
    albumShow(0);
  }

  function albumShow(i) {
    var n = album.list.length;
    album.i = (i + n) % n;
    var b = album.list[album.i];
    shownBoss = b;
    renderer.setBoss(b, style);
    $('alNo').textContent = (album.i + 1) + '/' + n;
    $('alName').textContent = b.rank + ' ' + b.name;
    var body = { thin: '홀쭉', slim: '마른', normal: '보통', chubby: '통통', fat: '뚱뚱', big: '덩치' }[b.build] || '';
    $('alInfo').textContent = (style === 'human' ? '사람' : b.animal) + ' · ' + body + ' · ' + (THEME_NAMES[b.theme] || '');
    Array.prototype.forEach.call($('alStyle').children, function (x) {
      x.classList.toggle('on', x.getAttribute('data-style') === style);
    });
    albumAct(album.act === 'attack' ? 'attack' : 'idle');
  }

  /** 앨범 동작: idle 대기 / attack 공격 보기 / hurt 맞기 / ko 쓰러지기 */
  function albumAct(a) {
    var b = album.list[album.i];
    album.act = a;
    Array.prototype.forEach.call($('alActs').children, function (x) {
      x.classList.toggle('on', x.getAttribute('data-act') === a);
    });
    if (a === 'idle') { combat = null; renderMode = 'idle'; return; }
    if (!combat || combat.boss !== b || a === 'attack') {
      combat = new window.Combat(b, { god: true });
      combat.timeLeft = Infinity;
      combat._setEnemy('idle', 999);
      album.idleFor = 0.6;
    }
    renderMode = 'fight';
    var e = combat.enemy;
    if (a === 'hurt') {
      combat._setEnemy('idle', 999);
      e.hurtSide = e.hurtSide === 'L' ? 'R' : 'L';
      e.hurtKind = 'hook';
      e.hurtAt = combat.t;
      renderer.onEvent({ type: 'enemyHit', kind: 'hook', side: e.hurtSide });
      window.Sound.play('hook');
    } else if (a === 'ko') {
      combat._setEnemy('ko');
      renderer.onEvent({ type: 'ko' });
      window.Sound.play('ko');
    }
  }

  function closeAlbum() {
    album = null;
    combat = null;
    renderer.orbit = false;
    $('alCam').textContent = '돌려 보기';
    $('album').classList.add('hidden');
    $('pad').classList.remove('hidden');
    goTitle();
  }

  click('btnAlbum', openAlbum);
  click('alPrev', function () { albumShow(album.i - 1); });
  click('alNext', function () { albumShow(album.i + 1); });
  click('alClose', closeAlbum);
  click('alCam', function () {
    renderer.orbit = !renderer.orbit;
    $('alCam').textContent = renderer.orbit ? '게임 시점' : '돌려 보기';
  });
  $('alActs').addEventListener('click', function (e) {
    var x = e.target.closest('button[data-act]');
    if (!x || !album) return;
    window.Sound.unlock();
    albumAct(x.getAttribute('data-act'));
  });
  $('alStyle').addEventListener('click', function (e) {
    var x = e.target.closest('button[data-style]');
    if (!x || !album) return;
    style = x.getAttribute('data-style');
    Store.setSetting('style', style);
    window.Sound.play('tap');
    albumShow(album.i);
  });

  // ---------------------------------------------------------------------
  // 연수 (튜토리얼)
  // ---------------------------------------------------------------------
  var tutUI = {
    step: function (st, i, n) {
      $('tutStep').textContent = (i + 1) + '/' + n;
      $('tutTitle').textContent = st.title;
      $('tutText').textContent = st.text;
      $('tutDots').innerHTML = new Array(st.need + 1).join('<i></i>');
    },
    progress: function (n) {
      Array.prototype.forEach.call($('tutDots').children, function (d, i) { d.classList.toggle('on', i < n); });
      if (n) window.Sound.play('perfect');
    },
    praise: function (text, bad) { flash(text, bad ? 'small bad' : 'perfect'); },
    hint: function (zone, dur) { input.hint(zone, dur); },
    done: function () {
      Store.setSetting('tutorialDone', true);
      setTimeout(function () { if (phase === 'tutorial') endTutorial(false); }, 900);
    }
  };

  function startTutorial() {
    hideAll();
    shownBoss = window.TRAINER;
    renderer.setBoss(window.TRAINER, style);
    tutorial = new window.Tutorial(tutUI);
    combat = tutorial.c;
    renderMode = 'fight';
    phase = 'tutorial';
    paused = false;
    input.clear();
    $('hud').classList.add('hidden');
    $('tutPanel').classList.remove('hidden');
  }

  /** 연수 끝내기. skipped: 건너뛰기, silent: 다른 화면으로 바로 이동 중 */
  function endTutorial(skipped, silent) {
    tutorial = null;
    combat = null;
    input.clearHints();
    hintText.classList.remove('show');
    $('tutPanel').classList.add('hidden');
    Store.setSetting('tutorialDone', true);
    if (silent) return;
    phase = 'title';
    renderMode = 'idle';
    if (skipped) openOrg();
    else show('scrTutDone');
  }

  // ---------------------------------------------------------------------
  // 흐름
  // ---------------------------------------------------------------------
  function goTitle() {
    if (tutorial) endTutorial(false, true);
    phase = 'title';
    combat = null;
    renderMode = 'idle';
    $('hud').classList.add('hidden');
    show('scrTitle');
  }

  var shownBoss = null; // 지금 3D로 보이는 상대 (연수 상대일 수도 있음)
  function setBoss(b) {
    boss = b;
    if (shownBoss !== b || renderer.style !== style) {
      shownBoss = b;
      renderer.setBoss(b, style);
    }
  }

  function goIntro(b) {
    if (tutorial) endTutorial(false, true);
    setBoss(b);
    phase = 'intro';
    combat = null;
    renderMode = 'idle';
    $('hud').classList.add('hidden');
    $('vsRound').textContent = '승진 심사 ' + boss.order + '차';
    $('vsMyRank').textContent = RANKS[boss.order - 1];
    $('vsRank').textContent = boss.rank;
    $('vsName').textContent = boss.name;
    $('vsLine').textContent = '“' + boss.introLine + '”';
    var rec = Store.get(boss.id);
    $('vsMeta').textContent = boss.animal + ' · ' + boss.style +
      (rec.attempts ? ' · 도전 ' + rec.attempts + '회' + (rec.bestTime != null ? ' · 최단 ' + fmtTime(rec.bestTime) : '') : '') +
      (Store.getSetting('god') ? ' · 체력 무한' : '');
    show('scrVs');
  }

  function startCountdown() {
    hideAll();
    Store.recordAttempt(boss.id);
    var rec = Store.get(boss.id);
    // 힌트: 설정이 켜져 있으면 매번, 아니면 첫 보스의 처음 두 판만
    var hints = Store.getSetting('hints') ? 999 : 0;
    var god = !!Store.getSetting('god');
    combat = new window.Combat(boss, { hints: hints, god: god });
    lastHp = { me: -1, foe: -1 };
    updateHud(true);
    $('hud').classList.remove('hidden');
    $('myRank').textContent = RANKS[boss.order - 1];
    $('godTag').classList.toggle('hidden', !god);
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
    if (cls && cls.indexOf('huge') >= 0) {
      Array.prototype.forEach.call(document.querySelectorAll('.call.huge'), function (n) { n.remove(); });
    }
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
    var what = ev.kind === 'hook' ? '훅! ' : ev.kind === 'jab' ? '잽! ' : '';
    var msg = {
      defL: what + '왼쪽으로 피하기',
      defR: what + '오른쪽으로 피하기',
      atkL: '왼손 바로 탭! 어퍼컷',
      atkR: '오른손 바로 탭! 어퍼컷'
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

  var BLOCK_WHY = {
    late: '늦었다!',
    early: '너무 일러!',
    wrongHand: '반대 손!',
    armor: '안 통해!'
  };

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
      case 'enemyHit':
        S.play(ev.kind === 'jab' ? 'jab' : ev.kind === 'upper' ? 'upper' : 'hook');
        var name = { jab: '', straight: '스트레이트 ', hook: '훅 ', upper: '어퍼컷! ' }[ev.kind] || '';
        flash(name + '-' + ev.dmg, 'dmg' + (ev.counter ? ' counter' : ''));
        if (ev.kind === 'upper') flash('어퍼컷!', 'perfect', 44);
        buzz(ev.kind === 'jab' ? 10 : 25);
        break;
      case 'interrupt':
        hideTell();
        S.play('guardBreak');
        flash('선제 공격!', 'perfect');
        buzz(20);
        break;
      case 'trapped':
        hideTell();
        S.play('annoyed');
        flash('페이크였지롱', 'bad', 26);
        break;
      case 'guardBreak':
        S.play('guardBreak');
        flash('가드 브레이크!', 'perfect');
        break;
      case 'blocked':
        S.play('blocked');
        flash((ev.during === 'tell' && BLOCK_WHY[ev.why]) || '막힘', 'small', 30);
        break;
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
    // 체력 무한 모드는 기록에 남기지 않음
    var isBest = res.god ? false : Store.recordResult(boss.id, res);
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
    var won = res.outcome === 'win';
    var last = boss.order === BOSSES.length;
    $('resKicker').textContent = (won ? '승진 심사 통과' : '승진 심사 탈락') + (res.god ? ' · 체력 무한' : '');
    $('resTitle').textContent = titles[res.outcome];
    $('resPlate').classList.toggle('hidden', !won);
    $('resPlate').firstChild.textContent = boss.rank;
    $('resLine').textContent = boss.name + ': “' + (won ? boss.winLine : boss.loseLine) + '”';
    $('resEnding').classList.toggle('hidden', !(won && last));
    var items = [
      ['경기 시간', fmtTime(res.time), isBest],
      ['퍼펙트 회피', st.perfects + '회'],
      ['어퍼컷 · 스트레이트', st.uppers + ' · ' + st.straights + '회'],
      [res.god ? '받은 데미지' : '맞은 횟수', res.god ? st.damageTaken : st.hitsTaken + '회']
    ];
    $('resStats').innerHTML = items.map(function (it) {
      return '<div' + (it[2] ? ' class="best"' : '') + '><dt>' + it[0] + '</dt><dd>' + it[1] + '</dd></div>';
    }).join('');
    $('resTip').textContent = won ? (last ? '' : nextTip(res)) : loseTip(st);
    $('btnAgain').textContent = won ? '한 판 더' : '재도전';
    var next = BOSSES[boss.order];
    $('btnNext').textContent = next ? '다음: ' + next.rank + ' ' + next.name : '조직도';
    $('btnNext').disabled = !!next && !(won || isUnlocked(next));
    show('scrResult');
  }

  function loseTip(st) {
    if (st.trapped >= 2) return '팁: 팔을 젖혔다가 멈칫하면 페이크예요. 끝까지 보고 움직이세요.';
    if (st.punchesBlocked > st.punchesLanded) return '팁: 가드 중인 상대는 잽이 막혀요. 먼저 피하고, 빈틈에 때리세요.';
    if (st.dodges < 3) return '팁: 주먹을 당기는 게 보이면 반대쪽 아래 칸을 탭해서 피하세요.';
    if (st.perfects === 0) return '팁: 주먹이 닿기 직전에 피하면 퍼펙트! 빈틈이 훨씬 길어져요.';
    return '팁: 왼쪽 주먹은 오른쪽으로, 오른쪽 주먹은 왼쪽으로 피하세요.';
  }
  function nextTip(res) {
    var st = res.stats;
    if (st.uppers === 0) return '피하자마자 바로 탭하면 가장 센 어퍼컷이 나가요.';
    if (st.counters === 0) return '피한 뒤 주먹이 왔던 쪽 손으로 치면 카운터 1.4배예요.';
    if (st.straights === 0) return '빈틈에 리듬 맞춰 탭탭탭 하면 3타째가 스트레이트(2배)예요.';
    if (st.perfects === 0) return '다음엔 퍼펙트 회피에 도전해 보세요. 데미지가 1.5배예요.';
    if (st.interrupts === 0 && boss.interrupt !== false) return '훅을 젖히는 순간 그쪽 손으로 먼저 치면 선제 공격이 돼요.';
    if (st.hooksLanded === 0) return '공격 칸을 바깥으로 밀면 훅. 빈틈 마지막 한 방으로 좋아요.';
    return boss.rank + ' 승진 완료!';
  }

  // ---------------------------------------------------------------------
  // 상단 HUD
  // ---------------------------------------------------------------------
  var lastHp = { me: -1, foe: -1 };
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
      $('pauseBtn').classList.toggle('low', sec <= 30);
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
    } else if (album && combat) {
      // 앨범: '공격'이면 보스가 계속 기술을 보여 줌 (플레이어는 맞아도 체력 그대로)
      if (album.act === 'attack' && combat.enemy.state === 'idle') {
        album.idleFor -= dt;
        if (album.idleFor <= 0) { combat._nextAttack(); album.idleFor = 0.7; }
      }
      combat.update(dt);
      combat.drainEvents().forEach(function (ev) {
        renderer.onEvent(ev);
        if (ev.type === 'tell') window.Sound.play('tell');
        if (ev.type === 'playerHit') window.Sound.play('playerHit');
      });
      if (album.act === 'attack' && combat.enemy.state === 'idle' && combat.enemy.dur < 50) combat._setEnemy('idle', 999);
    } else if (tutorial && phase === 'tutorial') {
      tutorial.update(dt);
      combat.update(dt);
      var tev = combat.drainEvents();
      for (var j = 0; j < tev.length; j++) {
        if (tutorial) tutorial.onEvent(tev[j]);
        handleEvent(tev[j]);
      }
    }
    // 카운트다운 중에는 전투 시간을 멈춘 채 대기 자세만 보여 줌
    renderer.update(paused ? 0 : dt, combat, renderMode);
    requestAnimationFrame(frame);
  }

  // 개발용: 브라우저 콘솔에서 ToesaPunch.combat 으로 전투 상태 확인 가능
  window.ToesaPunch = {
    get combat() { return combat; },
    get phase() { return phase; },
    get boss() { return boss; },
    get tutorial() { return tutorial; },
    get album() { return album; },
    fight: function (order) { goIntro(BOSSES[order - 1]); }
  };

  goTitle();
  requestAnimationFrame(frame);
})();
