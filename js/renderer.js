/* =========================================================================
 * renderer.js — 3D 화면 그리기 (Three.js)
 * -------------------------------------------------------------------------
 * 캐릭터 모양은 models.js, 링과 배경은 scenes.js 에서 만들고
 * 이 파일은 그것들을 화면에 배치하고 매 프레임 움직입니다.
 *
 * 좌표 기준 (화면 기준)
 *   x : -왼쪽 / +오른쪽,  y : 위,  z : +카메라 쪽
 *   보스는 z=0 에서 카메라를 보고 서 있고, 플레이어는 z=2.2 에서 등을 보입니다.
 *
 * 동작은 '포즈'로 만듭니다. 매 프레임 combat 상태를 보고 장갑 위치, 몸 기울기,
 * 표정 같은 목표값을 계산한 뒤 부드럽게 따라가게(lerp) 합니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var T = root.TP3D, S = root.TPScenes;
  if (!T || !S) return; // 3D 엔진을 못 불러왔으면 game.js 가 안내 문구를 보여 줌
  var THREE = T.THREE, V3 = T.V3, GEO = T.GEO, mesh = T.mesh, basic = T.basic;
  var tmpA = new V3();

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function easeOut(x) { x = clamp01(x); return 1 - (1 - x) * (1 - x); }
  function easeIn(x) { x = clamp01(x); return x * x; }

  // =======================================================================
  // Renderer
  // =======================================================================
  function Renderer(canvas) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;

    var scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf7e6c4);
    scene.fog = new THREE.Fog(0xf7e6c4, 13, 28);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
    // 카메라 위치·바라보는 곳: 가장 큰 보스(사자 왕관)도 상단 바에 가리지 않게 맞춘 값
    this.camBase = new V3(0, 2.75, 5.4);
    this.camLook = new V3(0, 1.75, 0);

    // 조명: 하늘빛(반구) + 해(그림자) + 링 위 조명(밤 사무실 등에서 켬)
    this.hemi = new THREE.HemisphereLight(0xfffaf0, 0xe8c9a0, 0.62);
    scene.add(this.hemi);
    var sun = this.sun = new THREE.DirectionalLight(0xffffff, 0.5);
    sun.position.set(2.5, 7, 4.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    var sc = sun.shadow.camera;
    sc.left = -4; sc.right = 4; sc.top = 4; sc.bottom = -4; sc.near = 1; sc.far = 20;
    sun.shadow.bias = -0.0008;
    scene.add(sun);
    this.spot = new THREE.PointLight(0xfff1d0, 0, 14, 1.5);
    this.spot.position.set(0, 5.5, 1.6);
    scene.add(this.spot);

    scene.add(S.buildRing());
    this.room = null;
    this.style = 'animal';
    this.player = null;
    this.boss = null;
    this._setPlayer('animal');

    // 타격 불꽃 파티클
    this.sparks = [];
    var sparkMat = basic(0xfff3a0);
    for (var i = 0; i < 18; i++) {
      var s = mesh(GEO.star, sparkMat, 0, 0, 0, 0.001);
      s.castShadow = false;
      s.visible = false;
      s.userData = { v: new V3(), life: 0 };
      scene.add(s);
      this.sparks.push(s);
    }

    this.shakeAmt = 0;
    this.cheer = 0;
    this.time = 0;
    this.orbit = false; // 앨범에서 보스를 돌려 보기
  }

  var R = Renderer.prototype;

  R._setPlayer = function (style) {
    if (this.player) { this.scene.remove(this.player.root); T.disposeTree(this.player.root); }
    this.player = T.buildPlayer(style);
    this.scene.add(this.player.root);
  };

  /**
   * 상대 보스와 배경 바꾸기
   * @param bossData boss.js 의 보스
   * @param style    'animal' | 'human'
   */
  R.setBoss = function (bossData, style) {
    style = style || this.style;
    if (style !== this.style || !this.player) { this.style = style; this._setPlayer(style); }
    if (this.boss) { this.scene.remove(this.boss.root); T.disposeTree(this.boss.root); }
    this.boss = T.buildBoss(bossData, style);
    this.scene.add(this.boss.root);
    this.setRoom(bossData.theme || 'office', style);
  };

  /** 배경(사무실 테마)과 조명 바꾸기 */
  R.setRoom = function (theme, style) {
    if (this.room) { this.scene.remove(this.room.group); T.disposeTree(this.room.group); }
    this.room = S.buildRoom(theme, style || this.style);
    this.scene.add(this.room.group);
    var L = this.room.light;
    this.scene.background.setHex(L.bg);
    this.scene.fog.color.setHex(L.bg);
    this.hemi.color.setHex(L.hemiSky);
    this.hemi.groundColor.setHex(L.hemiGround);
    this.hemi.intensity = L.hemi;
    this.sun.color.setHex(L.sun);
    this.sun.intensity = L.sunI;
    this.spot.intensity = L.spot || 0;
  };

  /**
   * 화면 크기 맞추기. 3D는 화면 전체에 그리지만, 구도는 위쪽 정사각형 영역
   * (보스가 보이는 곳)을 기준으로 잡고 아래로는 그대로 연장합니다.
   * 아래쪽에는 반투명 조작판이 올라가므로 보스가 손가락에 가리지 않아요.
   * @return 보스가 보이는 위쪽 영역의 높이(px)
   */
  R.resize = function (w, h, viewH) {
    this.gl.setSize(w, h, false);
    var vh = Math.max(120, Math.min(h, viewH || Math.round(w * 1.08)));
    var cam = this.camera;
    cam.fov = w / vh < 0.85 ? 44 : 38;
    cam.setViewOffset(w, vh, 0, 0, w, h); // aspect 와 투영을 함께 갱신
    this.viewH = vh;
    return vh;
  };

  R.shake = function (amt) { this.shakeAmt = Math.max(this.shakeAmt, amt); };

  /** 타격 지점에 불꽃 */
  R.burst = function (pos, n, power, color) {
    var count = 0;
    for (var i = 0; i < this.sparks.length && count < n; i++) {
      var s = this.sparks[i];
      if (s.userData.life > 0) continue;
      s.position.copy(pos);
      s.userData.v.set((Math.random() - 0.5) * 2, Math.random() * 1.4 + 0.2, (Math.random() - 0.2) * 1.2).multiplyScalar(power);
      s.userData.life = 0.35 + Math.random() * 0.15;
      s.material.color.setHex(color || 0xfff3a0);
      s.visible = true;
      count++;
    }
  };

  /** combat 이벤트에 맞춰 연출 */
  R.onEvent = function (ev) {
    var b = this.boss, p = this.player;
    switch (ev.type) {
      case 'enemyHit':
        b.flash = 0.9;
        b.flashColor.setRGB(1, 1, 1);
        var big = ev.kind !== 'jab';
        this.burst(new V3(ev.side === 'L' ? -0.15 : 0.15, ev.kind === 'upper' ? 1.8 : 1.95, 0.6), big ? 9 : 5, big ? 3 : 2);
        this.shake(ev.kind === 'upper' ? 0.16 : big ? 0.1 : 0.05);
        this.cheer = 1;
        break;
      case 'interrupt':
        b.flash = 0.9;
        b.flashColor.setRGB(1, 0.95, 0.5);
        this.burst(new V3(ev.side === 'L' ? -0.45 : 0.45, 1.7, 0.5), 10, 2.8, 0xffe066);
        this.shake(0.12);
        this.cheer = 1;
        break;
      case 'guardBreak':
        b.flash = 0.7;
        b.flashColor.setRGB(1, 0.9, 0.6);
        this.burst(new V3(0, 1.6, 0.7), 7, 2.4, 0xffd27a);
        this.shake(0.1);
        break;
      case 'blocked':
        this.burst(new V3(ev.side === 'L' ? -0.25 : 0.25, 1.65, 0.75), 3, 1.2, 0xffffff);
        break;
      case 'playerHit':
        p.flash = 0.9;
        p.flashColor.setRGB(1, 0.2, 0.2);
        this.burst(new V3(p.cur.x, 1.45, 1.9), 6, 2.2, 0xff9f9f);
        this.shake(ev.kind === 'hook' ? 0.2 : 0.12);
        break;
      case 'guard':
        this.burst(new V3(0, 1.3, 1.8), 3, 1.2, 0xffffff);
        this.shake(0.05);
        break;
      case 'dodge':
        if (ev.perfect) this.cheer = 1;
        break;
      case 'ko':
        this.shake(0.25);
        this.cheer = 1;
        break;
    }
  };

  // ---- 보스 목표 포즈 계산 -----------------------------------------------
  R._bossPose = function (c, mode) {
    var e = c ? c.enemy : null;
    var t = this.time;
    var tg = {
      gL: new V3(-0.3, 0.82 + Math.sin(t * 3) * 0.03, 0.55),
      gR: new V3(0.3, 0.82 + Math.sin(t * 3 + 1) * 0.03, 0.55),
      y: Math.sin(t * 3) * 0.02, z: 0, x: Math.sin(t * 1.3) * 0.05,
      lean: Math.sin(t * 1.3) * 0.03, twist: 0, bend: 0.05,
      headTilt: Math.sin(t * 1.1) * 0.08, headNod: 0, eye: 0.55, mouth: 0.15, brow: 0, fall: 0
    };
    var k = 16, stars = false, glow = [0, 0];

    if (mode === 'lose') {
      // 플레이어가 졌을 때: 보스 만세
      tg.gL.set(-0.45, 1.6 + Math.sin(t * 9) * 0.08, 0.2);
      tg.gR.set(0.45, 1.6 + Math.sin(t * 9 + 1) * 0.08, 0.2);
      tg.eye = 0.15; tg.mouth = 1; tg.y = Math.abs(Math.sin(t * 6)) * 0.12;
      return { tg: tg, k: 10, stars: false, glow: glow };
    }
    if (!e) return { tg: tg, k: k, stars: stars, glow: glow };

    var el = c.t - e.start;
    var p = e.dur > 0 ? clamp01(el / e.dur) : 1;
    var mv = e.move;
    var sgn = mv && mv.side === 'R' ? 1 : -1;      // 공격 쪽 (화면 기준)
    var isL = sgn < 0;
    var angry = e.hp / e.max < 0.5;
    if (angry) tg.brow = 0.7;

    function attackGlove(v) { if (isL) tg.gL.copy(v); else tg.gR.copy(v); }

    switch (e.state) {
      case 'tell':
        // 시간차 공격(delay)이면 다 젖힌 자세로 멈춰서 부들부들 떪
        p = clamp01(el / Math.max(0.01, e.dur - (e.delay || 0)));
        var holding = e.delay && el > e.dur - e.delay;
        var shake = p > 0.6 ? Math.sin(t * (holding ? 80 : 60)) * (holding ? 0.035 : 0.025) : 0;
        if (mv.kind === 'jab') {
          var w = easeOut(p / 0.5);
          attackGlove(new V3(sgn * (0.3 + 0.18 * w) + shake, 0.82 - 0.05 * w, 0.55 - 0.5 * w));
          tg.twist = sgn * 0.22 * w;
          tg.bend = -0.06 * w;
          tg.eye = 1.0;
          glow[isL ? 0 : 1] = 0.15 + 0.35 * p;
        } else {
          // 훅·페이크: 팔을 크게 뒤로 젖힘 (더 크고 느린 예고)
          var hw = easeOut(p / 0.55);
          attackGlove(new V3(sgn * (0.3 + 0.75 * hw) + shake, 0.82 - 0.12 * hw, 0.55 - 0.75 * hw));
          tg.twist = sgn * 0.5 * hw;
          tg.lean = -sgn * 0.12 * hw;
          tg.bend = -0.1 * hw;
          tg.eye = 1.25;
          tg.brow = Math.max(tg.brow, 0.5);
          tg.mouth = 0.5;
          glow[isL ? 0 : 1] = 0.25 + 0.6 * p;
        }
        k = 22;
        break;
      case 'strike':
        var sp = easeOut(p / 0.4);
        if (mv.kind === 'jab') {
          attackGlove(new V3(sgn * 0.12, 0.62, 1.75));
          tg.z = 0.25;
          tg.twist = -sgn * 0.25;
        } else {
          var a = sp * Math.PI / 2;
          attackGlove(new V3(sgn * (1.05 - 1.25 * Math.sin(a)), 0.66, -0.2 + 1.95 * Math.sin(a)));
          tg.z = 0.3;
          tg.twist = -sgn * 0.5 * sp;
        }
        tg.bend = 0.18;
        tg.eye = 1.1; tg.mouth = 0.8;
        k = 45;
        break;
      case 'feintBack':
        tg.headTilt = sgn * 0.3;
        tg.eye = 0.3; tg.mouth = 0.5;
        k = 12;
        break;
      case 'open':
        // 헛손질 후 빈틈: 팔이 축 처지고 앞으로 고꾸라짐
        attackGlove(new V3(sgn * 0.25, 0.1, 1.05));
        var other = isL ? tg.gR : tg.gL;
        other.set(-sgn * 0.5, 0.25, 0.4);
        tg.bend = 0.3; tg.z = 0.15;
        tg.headNod = 0.25;
        tg.headTilt = Math.sin(t * 5) * 0.2;
        tg.eye = e.perfectOpen ? 0.12 : 0.35;
        tg.mouth = 0.6;
        stars = e.perfectOpen;
        k = 10;
        break;
      case 'knockback':
        // 훅을 맞고 뒤로 밀려남
        var kb = 1 - easeOut(p);
        tg.z = -0.45 * kb - 0.1;
        tg.bend = -0.25 * kb;
        tg.lean = (e.hurtSide === 'L' ? 0.2 : -0.2) * kb;
        tg.gL.set(-0.55, 0.55, 0.35); tg.gR.set(0.55, 0.55, 0.35);
        tg.eye = 0.2; tg.mouth = 0.8;
        k = 14;
        break;
      case 'stagger':
        tg.gL.set(-0.85, 0.5, 0.3);
        tg.gR.set(0.85, 0.5, 0.3);
        tg.bend = -0.2; tg.z = -0.15;
        tg.lean = Math.sin(t * 14) * 0.12;
        tg.eye = 1.3; tg.mouth = 0.9;
        k = 14;
        break;
      case 'ko':
        var kp = clamp01(el / 0.9);
        tg.fall = -1.45 * easeIn(kp) + (kp >= 1 ? 0 : 0);
        tg.z = -0.6 * kp; tg.y = -0.05;
        tg.gL.set(-0.75, 0.6, 0.2); tg.gR.set(0.75, 0.6, 0.2);
        tg.eye = 0.05; tg.mouth = 0.9; tg.headTilt = 0.3;
        stars = true;
        k = 8;
        break;
    }

    // 맞는 순간: 고개가 젖혀짐
    var hurt = c.t - e.hurtAt;
    if (hurt < 0.3 && e.state !== 'ko') {
      var hp = 1 - hurt / 0.3;
      var hs = e.hurtSide === 'L' ? 1 : -1;
      tg.headTilt += hs * 0.5 * hp;
      tg.headNod -= (e.hurtKind === 'upper' ? 0.7 : 0.35) * hp;
      if (e.hurtKind === 'upper') tg.y += 0.12 * hp;
      tg.z -= (e.hurtKind === 'hook' ? 0.25 : 0.12) * hp;
      tg.twist += hs * 0.25 * hp;
      tg.eye = 0.05; tg.mouth = 1;
      k = 30;
    }
    // 가드에 막힘: 장갑을 모음
    var blk = c.t - e.blockAt;
    if (blk < 0.2 && (e.state === 'idle' || e.state === 'recover' || e.state === 'between')) {
      tg.gL.set(-0.16, 0.95, 0.6);
      tg.gR.set(0.16, 0.95, 0.6);
      tg.z -= 0.06;
      tg.eye = 0.2;
      k = 30;
    }
    return { tg: tg, k: k, stars: stars, glow: glow };
  };

  // ---- 플레이어 목표 포즈 계산 -------------------------------------------
  R._playerPose = function (c, mode) {
    var t = this.time;
    var tg = {
      gL: new V3(-0.26, 0.62 + Math.sin(t * 4) * 0.025, -0.32),
      gR: new V3(0.26, 0.62 + Math.sin(t * 4 + 1.2) * 0.025, -0.32),
      x: 0, y: Math.sin(t * 4) * 0.015, z: 0, lean: 0, twist: 0, bend: 0.06,
      headTilt: 0, headNod: 0, fall: 0
    };
    var k = 22, glow = [0, 0];

    if (mode === 'win') {
      tg.gL.set(-0.4, 1.35 + Math.sin(t * 10) * 0.07, -0.05);
      tg.gR.set(0.4, 1.35 + Math.sin(t * 10 + 1) * 0.07, -0.05);
      tg.y = Math.abs(Math.sin(t * 7)) * 0.14;
      return { tg: tg, k: 12, glow: glow };
    }
    if (!c) return { tg: tg, k: k, glow: glow };

    var pl = c.player;
    var el = c.t - pl.start;
    var s = pl.side === 'L' ? -1 : 1;

    switch (pl.state) {
      case 'dodge':
        var d = pl.dodgeSuccess ? 1 : easeOut(el / 0.07);
        tg.x = s * 0.75 * d;
        tg.lean = -s * 0.32 * d;
        tg.y = -0.08 * d;
        tg.gL.y -= 0.05; tg.gR.y -= 0.05;
        k = 45;
        break;
      case 'dodgeRecover':
        tg.x = s * 0.2;
        k = 18;
        break;
      case 'guard':
        tg.gL.set(-0.12, 0.75, -0.36);
        tg.gR.set(0.12, 0.75, -0.36);
        tg.y = -0.06; tg.bend = 0.18;
        k = 35;
        break;
      case 'punch':
        var pu = pl.punch;
        if (pu) {
          var spec = Combat.CFG.PUNCH[pu.kind];
          var tot = pl.dur, hit = spec.windup;
          var ext = el < hit ? easeOut(el / hit) : 1 - easeIn((el - hit) / (tot - hit));
          var g2, lunge = 0.4;
          if (pu.kind === 'hook') {
            // 옆에서 크게 휘둘러 들어감
            var a = ext * Math.PI / 2;
            g2 = new V3(s * (0.55 - 0.65 * Math.sin(a)), 0.55 + 0.55 * ext, -0.1 - 0.95 * Math.sin(a));
            tg.twist = s * 0.45 * ext;
            lunge = 0.55;
          } else if (pu.kind === 'upper') {
            // 낮은 자세에서 위로 올려침
            g2 = new V3(s * (0.22 - 0.14 * ext), 0.2 + 1.05 * ext, -0.2 - 0.7 * ext);
            tg.twist = s * 0.25 * ext;
            tg.y = -0.12 * (1 - ext);
            lunge = 0.5;
          } else if (pu.kind === 'straight') {
            // 몸통을 비틀며 곧게 뻗음
            g2 = new V3(s * (0.26 - 0.22 * ext), 0.62 + 0.55 * ext, -0.32 - 0.95 * ext);
            tg.twist = s * 0.4 * ext;
            lunge = 0.55;
          } else {
            g2 = new V3(s * (0.26 - 0.16 * ext), 0.62 + 0.5 * ext, -0.32 - 0.75 * ext);
            tg.twist = s * 0.2 * ext;
          }
          if (s < 0) tg.gL.copy(g2); else tg.gR.copy(g2);
          tg.z = -lunge * ext;
          tg.bend = 0.15 * ext;
          k = 60;
        }
        break;
      case 'hit':
        var hp = 1 - clamp01(el / pl.dur);
        tg.z = 0.3 * hp;
        tg.x = s * 0.15 * hp; // 맞은 쪽 반대로 밀림
        tg.lean = s * 0.25 * hp;
        tg.headTilt = s * 0.4 * hp;
        tg.gL.y -= 0.2 * hp; tg.gR.y -= 0.2 * hp;
        k = 30;
        break;
      case 'ko':
        var kp = clamp01(el / 0.8);
        tg.fall = 1.3 * easeIn(kp);
        tg.z = 0.6 * kp;
        tg.gL.set(-0.5, 0.3, 0.1); tg.gR.set(0.5, 0.3, 0.1);
        k = 8;
        break;
    }
    return { tg: tg, k: k, glow: glow };
  };

  /**
   * 매 프레임 호출
   * @param dt   지난 프레임과의 시간(초)
   * @param c    Combat 객체 (없으면 대기 화면)
   * @param mode 'idle' | 'fight' | 'win' | 'lose'
   */
  R.update = function (dt, c, mode) {
    this.time += dt;
    var t = this.time;

    if (this.boss) {
      var bp = this._bossPose(c, mode);
      this.boss.follow(bp.tg, dt, bp.k);
      this.boss.flash = Math.max(0, this.boss.flash - dt * 4);
      this.boss.glow = bp.glow;
      this.boss.applyPose(1);
      this.boss.setFace(t);
      this.boss.stars.visible = bp.stars;
      if (bp.stars) {
        var st = this.boss.stars.children;
        for (var i = 0; i < st.length; i++) {
          var a = t * 4 + i * 2.094;
          st[i].position.set(Math.cos(a) * 0.45, Math.sin(t * 6 + i) * 0.05, Math.sin(a) * 0.45);
          st[i].rotation.y = t * 5;
        }
      }
    }

    var pp = this._playerPose(c, mode);
    var pl = this.player;
    pl.follow(pp.tg, dt, pp.k);
    pl.flash = Math.max(0, pl.flash - dt * 4);
    pl.glow = pp.glow;
    pl.applyPose(-1);
    if (pl.tail) pl.tail.rotation.z = Math.sin(t * (mode === 'win' ? 22 : 8)) * 0.5;
    if (pl.ears.length) {
      pl.ears[0].rotation.z = -0.35 + Math.sin(t * 3) * 0.05;
      pl.ears[1].rotation.z = 0.35 - Math.sin(t * 3) * 0.05;
    }

    // 관중 들썩임
    this.cheer = Math.max(0, this.cheer - dt * 0.8);
    var cr = this.room ? this.room.crowd : [];
    for (var j = 0; j < cr.length; j++) {
      var ph = cr[j].userData.phase;
      cr[j].position.y = -0.15 + Math.abs(Math.sin(t * (2 + this.cheer * 8) + ph)) * (0.04 + this.cheer * 0.25);
    }

    // 파티클
    for (var m = 0; m < this.sparks.length; m++) {
      var sp = this.sparks[m], u = sp.userData;
      if (u.life <= 0) continue;
      u.life -= dt;
      sp.position.addScaledVector(u.v, dt);
      u.v.y -= 6 * dt;
      var sc = Math.max(0, u.life) * 0.18;
      sp.scale.set(sc, sc, sc);
      sp.rotation.x += dt * 10;
      if (u.life <= 0) sp.visible = false;
    }

    // 카메라: 플레이어 회피를 살짝 따라가고 + 흔들림
    var cam = this.camera;
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 0.9);
    var sh = this.shakeAmt;
    cam.position.set(
      this.camBase.x + pl.cur.x * 0.25 + (Math.random() - 0.5) * sh,
      this.camBase.y + (Math.random() - 0.5) * sh,
      this.camBase.z
    );
    tmpA.copy(this.camLook);
    tmpA.x += pl.cur.x * 0.1;
    // 앨범의 '돌려 보기': 보스 둘레를 천천히 돌며 봄 (플레이어는 숨김)
    pl.root.visible = !this.orbit;
    if (this.orbit) {
      this.orbitAngle = (this.orbitAngle || 0) + dt * 0.45;
      var a = this.orbitAngle;
      cam.position.set(Math.sin(a) * 4.6, 2.3, Math.cos(a) * 4.6);
      tmpA.set(0, 1.45, 0);
    }
    cam.lookAt(tmpA);

    this.gl.render(this.scene, cam);
  };

  root.Renderer = Renderer;
})(window);
