/* =========================================================================
 * renderer.js — 3D 화면 그리기 (Three.js)
 * -------------------------------------------------------------------------
 * 동물의 숲 느낌의 아기자기한 3D: 둥근 도형 + 파스텔 색 + 툰 셰이딩.
 * 모델 파일 없이 구·원기둥 같은 기본 도형을 조합해서 캐릭터를 만듭니다.
 * 나중에 Blender 등으로 만든 모델(glTF)로 바꿔도 combat.js 는 그대로 둘 수 있습니다.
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

  var THREE = root.THREE;
  if (!THREE) return; // 3D 엔진을 못 불러왔으면 game.js 가 안내 문구를 보여 줌
  var V3 = THREE.Vector3;
  var UP = new V3(0, 1, 0);
  var tmpA = new V3(), tmpB = new V3();

  // ---- 툰 셰이딩용 3단 명암 텍스처 ---------------------------------------
  var gradTex = new THREE.DataTexture(new Uint8Array([
    120, 120, 120, 255,  190, 190, 190, 255,  255, 255, 255, 255
  ]), 3, 1, THREE.RGBAFormat);
  gradTex.minFilter = THREE.NearestFilter;
  gradTex.magFilter = THREE.NearestFilter;
  gradTex.generateMipmaps = false;
  gradTex.needsUpdate = true;

  function toon(color, opts) {
    var m = new THREE.MeshToonMaterial({ color: color, gradientMap: gradTex });
    if (opts) for (var k in opts) m[k] = opts[k];
    return m;
  }

  // 공용 도형 (재사용해서 가볍게)
  var GEO = {
    sphere: new THREE.SphereGeometry(1, 24, 16),
    sphereLo: new THREE.SphereGeometry(1, 14, 10),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
    box: new THREE.BoxGeometry(1, 1, 1),
    star: new THREE.OctahedronGeometry(1, 0)
  };

  function mesh(geo, mat, x, y, z, sx, sy, sz) {
    var m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz);
    m.castShadow = true;
    return m;
  }

  /** a→b 를 잇는 원기둥(팔·다리) 배치 */
  function setLimb(m, a, b, radius) {
    tmpA.subVectors(b, a);
    var len = Math.max(0.001, tmpA.length());
    m.position.copy(a).addScaledVector(tmpA, 0.5);
    m.scale.set(radius, len, radius);
    m.quaternion.setFromUnitVectors(UP, tmpA.normalize());
  }

  function damp(k, dt) { return 1 - Math.exp(-k * dt); }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function easeOut(x) { x = clamp01(x); return 1 - (1 - x) * (1 - x); }
  function easeIn(x) { x = clamp01(x); return x * x; }

  // =======================================================================
  // 캐릭터 공통 뼈대: root(위치) → upper(상체 회전) → 머리/팔/장갑
  // =======================================================================
  function Character() {
    this.root = new THREE.Group();
    this.upper = new THREE.Group();
    this.head = new THREE.Group();
    this.root.add(this.upper);
    this.upper.add(this.head);
    this.mats = [];          // 맞을 때 번쩍이게 할 재질들
    this.gloveMats = [];
    this.gloves = [];
    this.arms = [];
    this.shoulders = [];
    // 현재 포즈 (부드럽게 따라가는 값)
    this.cur = {
      gL: new V3(), gR: new V3(), x: 0, z: 0, y: 0, lean: 0, twist: 0, bend: 0,
      headTilt: 0, headNod: 0, eye: 0.6, mouth: 0.2, brow: 0, fall: 0
    };
    this.flash = 0;
    this.flashColor = new THREE.Color(1, 1, 1);
    this.glow = [0, 0];
    this.glowColor = new THREE.Color(1, 0.35, 0.1);
  }

  Character.prototype.mat = function (color, opts) {
    var m = toon(color, opts);
    this.mats.push(m);
    return m;
  };

  Character.prototype.addArms = function (armMat, gloveColor, shoulderL, shoulderR, armR, gloveR) {
    for (var i = 0; i < 2; i++) {
      var gm = toon(gloveColor);
      this.gloveMats.push(gm);
      this.mats.push(gm);
      var arm = mesh(GEO.cyl, armMat);
      var glove = new THREE.Group();
      var g = mesh(GEO.sphere, gm, 0, 0, 0, gloveR, gloveR * 0.92, gloveR);
      var cuff = mesh(GEO.cyl, toon(0xffffff), 0, 0, 0, gloveR * 0.62, gloveR * 0.4, gloveR * 0.62);
      glove.add(g); glove.add(cuff);
      glove.userData.cuff = cuff;
      this.upper.add(arm);
      this.upper.add(glove);
      this.arms.push(arm);
      this.gloves.push(glove);
    }
    this.shoulders = [shoulderL, shoulderR];
    this.armRadius = armR;
  };

  /** 현재 포즈를 실제 3D 오브젝트에 적용 */
  Character.prototype.applyPose = function (facing) {
    var c = this.cur;
    // z 는 화면 기준 그대로 (+ 가 카메라 쪽), 숙이기(bend)만 바라보는 방향에 따라 뒤집음
    this.root.position.set(c.x, c.y, this.baseZ + c.z);
    this.root.rotation.z = c.lean;
    this.root.rotation.x = c.fall;
    this.upper.rotation.y = c.twist;
    this.upper.rotation.x = c.bend * facing;
    this.head.rotation.z = c.headTilt;
    this.head.rotation.x = c.headNod;
    var gs = [c.gL, c.gR];
    for (var i = 0; i < 2; i++) {
      var glove = this.gloves[i];
      glove.position.copy(gs[i]);
      setLimb(this.arms[i], this.shoulders[i], gs[i], this.armRadius);
      // 장갑 커프스가 팔 방향을 향하도록
      tmpB.subVectors(gs[i], this.shoulders[i]).normalize();
      glove.userData.cuff.quaternion.setFromUnitVectors(UP, tmpB);
      glove.userData.cuff.position.copy(tmpB).multiplyScalar(-this.gloveR * 0.75);
    }
    // 번쩍임(맞았을 때) + 장갑 발광(공격 예고·충전)
    var f = this.flash;
    for (var j = 0; j < this.mats.length; j++) {
      this.mats[j].emissive.copy(this.flashColor).multiplyScalar(f);
    }
    for (var k = 0; k < 2; k++) {
      if (this.glow[k] > f) this.gloveMats[k].emissive.copy(this.glowColor).multiplyScalar(this.glow[k]);
    }
  };

  /** 목표 포즈를 향해 부드럽게 이동. k 가 클수록 빠르게 */
  Character.prototype.follow = function (tg, dt, k) {
    var c = this.cur, a = damp(k, dt), b = damp(k * 0.7, dt);
    c.gL.lerp(tg.gL, a);
    c.gR.lerp(tg.gR, a);
    ['x', 'z', 'y', 'lean', 'twist', 'bend', 'headTilt', 'headNod', 'fall'].forEach(function (key) {
      c[key] += ((tg[key] || 0) - c[key]) * b;
    });
    var e = damp(18, dt);
    c.eye += ((tg.eye != null ? tg.eye : 0.6) - c.eye) * e;
    c.mouth += ((tg.mouth != null ? tg.mouth : 0.2) - c.mouth) * e;
    c.brow += ((tg.brow || 0) - c.brow) * e;
  };

  // =======================================================================
  // 보스: 나무늘보 김대충 (보스 데이터의 look 색상 사용)
  // =======================================================================
  function buildSloth(look) {
    var ch = new Character();
    ch.baseZ = 0;
    ch.gloveR = 0.25;
    var fur = ch.mat(look.fur), face = ch.mat(look.face), patch = ch.mat(look.patch);
    var dark = ch.mat(look.nose), shirt = ch.mat(look.shirt), pants = ch.mat(look.pants);
    var tie = ch.mat(look.tie);

    // 다리 (root)
    [-0.2, 0.2].forEach(function (x) {
      var leg = mesh(GEO.cyl, pants, x, 0.42, 0, 0.17, 0.8, 0.17);
      var foot = mesh(GEO.sphere, dark, x, 0.08, 0.08, 0.17, 0.1, 0.24);
      ch.root.add(leg); ch.root.add(foot);
    });
    ch.upper.position.y = 0.8;

    // 몸통: 셔츠 + 넥타이 + 털 배
    ch.upper.add(mesh(GEO.sphere, shirt, 0, 0.36, 0, 0.6, 0.6, 0.47));
    ch.upper.add(mesh(GEO.box, tie, 0, 0.42, 0.45, 0.11, 0.42, 0.04));
    ch.upper.add(mesh(GEO.sphere, tie, 0, 0.66, 0.42, 0.08, 0.06, 0.05));
    ch.upper.add(mesh(GEO.cyl, pants, 0, 0.02, 0, 0.5, 0.16, 0.42)); // 벨트

    // 머리
    ch.head.position.set(0, 1.13, 0.03);
    ch.head.add(mesh(GEO.sphere, fur, 0, 0, 0, 0.52, 0.47, 0.48));
    ch.head.add(mesh(GEO.sphere, face, 0, -0.03, 0.2, 0.43, 0.34, 0.33));
    // 졸린 눈 패치 (나무늘보 특징)
    var eyes = [], brows = [];
    [-1, 1].forEach(function (s) {
      var p = mesh(GEO.sphere, patch, 0.17 * s, 0.01, 0.46, 0.14, 0.075, 0.06);
      p.rotation.z = -0.45 * s;
      ch.head.add(p);
      var eye = mesh(GEO.sphere, ch.mat(0x1d1612), 0.17 * s, 0.015, 0.51, 0.045, 0.045, 0.03);
      var shine = mesh(GEO.sphereLo, new THREE.MeshBasicMaterial({ color: 0xffffff }), 0.3, 0.35, 0.7, 0.35, 0.35, 0.35);
      eye.add(shine);
      ch.head.add(eye);
      eyes.push(eye);
      var brow = mesh(GEO.sphere, dark, 0.18 * s, 0.14, 0.46, 0.08, 0.02, 0.02);
      ch.head.add(brow);
      brows.push(brow);
      // 귀
      ch.head.add(mesh(GEO.sphere, patch, 0.44 * s, 0.12, -0.02, 0.09, 0.1, 0.06));
    });
    ch.head.add(mesh(GEO.sphere, dark, 0, -0.07, 0.52, 0.08, 0.055, 0.05)); // 코
    var mouth = mesh(GEO.sphere, ch.mat(0x6b2f2a), 0, -0.19, 0.48, 0.07, 0.03, 0.03);
    ch.head.add(mouth);
    // 정수리 털
    ch.head.add(mesh(GEO.sphere, patch, 0, 0.44, 0.02, 0.1, 0.07, 0.1));
    ch.head.add(mesh(GEO.sphere, patch, 0.09, 0.42, -0.02, 0.07, 0.05, 0.07));

    ch.eyes = eyes; ch.brows = brows; ch.mouthMesh = mouth;
    ch.addArms(fur, look.glove, new V3(-0.5, 0.6, 0.02), new V3(0.5, 0.6, 0.02), 0.11, ch.gloveR);
    ch.cur.gL.set(-0.3, 0.82, 0.55);
    ch.cur.gR.set(0.3, 0.82, 0.55);

    // 어지러움 별
    ch.stars = new THREE.Group();
    for (var i = 0; i < 3; i++) {
      var st = mesh(GEO.star, new THREE.MeshBasicMaterial({ color: 0xffe066 }), 0, 0, 0, 0.07);
      st.castShadow = false;
      ch.stars.add(st);
    }
    ch.stars.position.y = 0.55;
    ch.stars.visible = false;
    ch.head.add(ch.stars);

    ch.setFace = function () {
      var c = ch.cur;
      for (var i = 0; i < 2; i++) {
        ch.eyes[i].scale.y = 0.045 * Math.max(0.08, c.eye);
        ch.brows[i].rotation.z = (i === 0 ? -1 : 1) * c.brow * 0.6;
        ch.brows[i].position.y = 0.14 + c.eye * 0.02 - c.brow * 0.02;
      }
      ch.mouthMesh.scale.y = 0.02 + c.mouth * 0.07;
    };
    return ch;
  }

  // =======================================================================
  // 플레이어: 신입사원 강아지 (뒷모습)
  // =======================================================================
  function buildPuppy() {
    var ch = new Character();
    ch.baseZ = 2.2;
    ch.gloveR = 0.2;
    var fur = ch.mat(0xfff1dc), ear = ch.mat(0xc98d5c), shirt = ch.mat(0x9fdcc6);
    var pants = ch.mat(0x56698c), shoe = ch.mat(0x3d3a48);

    [-0.15, 0.15].forEach(function (x) {
      ch.root.add(mesh(GEO.cyl, pants, x, 0.3, 0, 0.13, 0.56, 0.13));
      ch.root.add(mesh(GEO.sphere, shoe, x, 0.06, -0.05, 0.13, 0.08, 0.18));
    });
    ch.upper.position.y = 0.55;
    ch.upper.add(mesh(GEO.sphere, shirt, 0, 0.3, 0, 0.44, 0.46, 0.36));
    ch.upper.add(mesh(GEO.cyl, pants, 0, 0.0, 0, 0.38, 0.12, 0.33));
    // 꼬리 (등 쪽, 카메라에 보임)
    ch.tail = mesh(GEO.sphere, ear, 0, 0.06, 0.34, 0.07, 0.15, 0.07);
    ch.tail.rotation.x = 0.6;
    ch.upper.add(ch.tail);
    // 사원증 줄
    ch.upper.add(mesh(GEO.cyl, ch.mat(0xff8fa3), 0, 0.68, 0.02, 0.2, 0.03, 0.2));

    ch.head.position.set(0, 0.86, 0);
    ch.head.add(mesh(GEO.sphere, fur, 0, 0, 0, 0.38, 0.35, 0.36));
    ch.head.add(mesh(GEO.sphere, ear, 0, 0.18, 0.12, 0.16, 0.1, 0.16)); // 뒤통수 얼룩
    ch.ears = [];
    [-1, 1].forEach(function (s) {
      var e = mesh(GEO.sphere, ear, 0.36 * s, 0.02, 0, 0.09, 0.2, 0.13);
      e.rotation.z = 0.35 * s;
      ch.head.add(e);
      ch.ears.push(e);
    });
    ch.addArms(shirt, 0x6fa8ff, new V3(-0.34, 0.48, 0), new V3(0.34, 0.48, 0), 0.085, ch.gloveR);
    ch.cur.gL.set(-0.26, 0.62, -0.32);
    ch.cur.gR.set(0.26, 0.62, -0.32);
    ch.setFace = function () {};
    return ch;
  }

  // =======================================================================
  // 무대: 사무실 속 복싱 링
  // =======================================================================
  function buildStage(scene) {
    var g = new THREE.Group();
    // 바깥 바닥 (나무 마루)
    var floor = mesh(GEO.box, toon(0xe9c99c), 0, -0.55, -2, 30, 0.1, 30);
    floor.receiveShadow = true; floor.castShadow = false;
    g.add(floor);
    // 링 받침 + 매트
    var apron = mesh(GEO.box, toon(0xff9aa8), 0, -0.25, 0, 6, 0.5, 6);
    apron.receiveShadow = true;
    g.add(apron);
    var mat = mesh(GEO.box, toon(0xa9dcef), 0, 0.01, 0, 5.6, 0.04, 5.6);
    mat.receiveShadow = true; mat.castShadow = false;
    g.add(mat);
    var center = mesh(GEO.cyl, toon(0xc5e9f6), 0, 0.035, 0, 1.3, 0.01, 1.3);
    center.receiveShadow = true; center.castShadow = false;
    g.add(center);
    // 코너 기둥
    var postColors = [0xff8a8a, 0x8ab8ff, 0xffffff, 0xffffff];
    [[-2.7, -2.7], [2.7, -2.7], [-2.7, 2.7], [2.7, 2.7]].forEach(function (p, i) {
      g.add(mesh(GEO.cyl, toon(postColors[i]), p[0], 0.75, p[1], 0.1, 1.5, 0.1));
      g.add(mesh(GEO.sphere, toon(0xffe08a), p[0], 1.55, p[1], 0.13));
    });
    // 로프 (뒤쪽, 양옆만 — 앞쪽은 시야를 가려서 생략)
    var ropeCols = [0xff9fb2, 0xffffff, 0x9fe3cf];
    [0.5, 0.88, 1.26].forEach(function (y, i) {
      var rm = toon(ropeCols[i]);
      var back = mesh(GEO.cyl, rm, 0, y, -2.7, 0.04, 5.4, 0.04); back.rotation.z = Math.PI / 2; g.add(back);
      var l = mesh(GEO.cyl, rm, -2.7, y, 0, 0.04, 5.4, 0.04); l.rotation.x = Math.PI / 2; g.add(l);
      var r = mesh(GEO.cyl, rm, 2.7, y, 0, 0.04, 5.4, 0.04); r.rotation.x = Math.PI / 2; g.add(r);
    });

    // 뒷벽
    var wall = mesh(GEO.box, toon(0xf7e6c4), 0, 3, -7, 30, 7, 0.2);
    wall.castShadow = false; wall.receiveShadow = true;
    g.add(wall);
    g.add(mesh(GEO.box, toon(0xd9b98a), 0, -0.2, -6.85, 30, 0.6, 0.1)); // 걸레받이
    // 창문 (하늘)
    [-5.2, 5.2].forEach(function (x) {
      g.add(mesh(GEO.box, toon(0xffffff), x, 3.1, -6.88, 3.2, 2.4, 0.06));
      g.add(mesh(GEO.box, new THREE.MeshBasicMaterial({ color: 0xbfe7ff }), x, 3.1, -6.84, 2.9, 2.1, 0.05));
      g.add(mesh(GEO.box, toon(0xffffff), x, 3.1, -6.8, 0.08, 2.1, 0.04));
      g.add(mesh(GEO.sphere, new THREE.MeshBasicMaterial({ color: 0xffffff }), x - 0.6, 3.5, -6.79, 0.4, 0.16, 0.02));
      g.add(mesh(GEO.sphere, new THREE.MeshBasicMaterial({ color: 0xffffff }), x + 0.5, 2.8, -6.79, 0.3, 0.12, 0.02));
    });
    // 벽시계: 6시 = 퇴근 시간
    var clock = new THREE.Group();
    clock.position.set(0, 5.1, -6.85);
    var face = mesh(GEO.cyl, toon(0xffffff), 0, 0, 0, 0.45, 0.06, 0.45); face.rotation.x = Math.PI / 2; clock.add(face);
    var rim = mesh(GEO.cyl, toon(0x8fc1e3), 0, 0, -0.02, 0.52, 0.05, 0.52); rim.rotation.x = Math.PI / 2; clock.add(rim);
    clock.add(mesh(GEO.box, toon(0x333333), 0, 0.15, 0.05, 0.04, 0.32, 0.02));
    clock.add(mesh(GEO.box, toon(0x333333), 0, -0.12, 0.05, 0.05, 0.24, 0.02));
    g.add(clock);

    // 현수막 (글자는 캔버스로 그려서 텍스처로)
    var cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 160;
    var bannerTex = new THREE.CanvasTexture(cv);
    function drawBanner() {
      var x = cv.getContext('2d');
      x.fillStyle = '#ff8a8a'; x.fillRect(0, 0, 1024, 160);
      x.fillStyle = '#fff6e6'; x.fillRect(10, 10, 1004, 140);
      x.fillStyle = '#e0565b';
      x.font = '72px Jua, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('㈜갑질컴퍼니 정기 승진 심사', 512, 86);
      bannerTex.needsUpdate = true;
    }
    drawBanner();
    if (document.fonts && document.fonts.load) {
      document.fonts.load('72px Jua').then(drawBanner).catch(function () {});
    }
    var banner = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1), new THREE.MeshBasicMaterial({ map: bannerTex }));
    banner.position.set(0, 3.7, -6.85);
    g.add(banner);

    // 화분
    [[-4.2, -5.2], [4.2, -5.2], [-6, -3], [6, -3]].forEach(function (p) {
      g.add(mesh(GEO.cyl, toon(0xe7a36b), p[0], -0.2, p[1], 0.35, 0.6, 0.35));
      g.add(mesh(GEO.sphere, toon(0x8fd18a), p[0], 0.55, p[1], 0.55, 0.65, 0.55));
      g.add(mesh(GEO.sphere, toon(0x7cc276), p[0] + 0.25, 0.9, p[1], 0.35));
    });

    // 관중 (동료 직원들)
    var crowd = [];
    var cols = [0xffc6a5, 0xb9d7ff, 0xffe39e, 0xd6c3ff, 0xbfe8c5, 0xffb7c9];
    for (var i = 0; i < 6; i++) {
      var p = new THREE.Group();
      var x = -3.6 + i * 1.45, z = -4 - (i % 2) * 0.6;
      p.position.set(x, -0.15, z);
      p.add(mesh(GEO.sphere, toon(0xffffff), 0, 0.55, 0, 0.32, 0.4, 0.28));
      p.add(mesh(GEO.sphere, toon(cols[i]), 0, 1.15, 0, 0.32, 0.3, 0.3));
      p.add(mesh(GEO.sphere, toon(cols[i]), -0.24, 1.38, 0, 0.08, 0.12, 0.06));
      p.add(mesh(GEO.sphere, toon(cols[i]), 0.24, 1.38, 0, 0.08, 0.12, 0.06));
      p.add(mesh(GEO.sphere, toon(0x2b2b2b), -0.1, 1.17, 0.27, 0.03));
      p.add(mesh(GEO.sphere, toon(0x2b2b2b), 0.1, 1.17, 0.27, 0.03));
      p.userData.phase = i * 1.3;
      g.add(p);
      crowd.push(p);
    }
    scene.add(g);
    return { crowd: crowd };
  }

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
    scene.fog = new THREE.Fog(0xf7e6c4, 12, 26);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
    this.camBase = new V3(0, 2.75, 5.0);
    this.camLook = new V3(0, 1.4, 0);

    scene.add(new THREE.HemisphereLight(0xfffaf0, 0xe8c9a0, 0.62));
    var sun = new THREE.DirectionalLight(0xffffff, 0.5);
    sun.position.set(2.5, 7, 4.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    var sc = sun.shadow.camera;
    sc.left = -4; sc.right = 4; sc.top = 4; sc.bottom = -4; sc.near = 1; sc.far = 20;
    sun.shadow.bias = -0.0008;
    scene.add(sun);

    this.stage = buildStage(scene);
    this.player = buildPuppy();
    scene.add(this.player.root);
    this.boss = null;

    // 타격 불꽃 파티클
    this.sparks = [];
    var sparkMat = new THREE.MeshBasicMaterial({ color: 0xfff3a0 });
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
  }

  var R = Renderer.prototype;

  R.setBoss = function (bossData) {
    if (this.boss) this.scene.remove(this.boss.root);
    this.boss = buildSloth(bossData.look);
    this.scene.add(this.boss.root);
  };

  R.resize = function (w, h) {
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 화면이 좁으면 조금 뒤로 물러나서 보스가 잘리지 않게
    this.camera.fov = w / h < 0.85 ? 46 : 40;
    this.camera.updateProjectionMatrix();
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
        this.burst(new V3(ev.side === 'L' ? -0.15 : 0.15, 1.95, 0.6), ev.kind === 'hook' ? 9 : 5, ev.kind === 'hook' ? 3 : 2);
        this.shake(ev.kind === 'hook' ? 0.12 : 0.05);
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
        var shake = p > 0.6 ? Math.sin(t * 60) * 0.025 : 0;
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
      tg.headNod -= 0.35 * hp;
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
      case 'charge':
        var ch = clamp01(el / Combat.CFG.CHARGE_FULL);
        var jit = ch >= 1 ? Math.sin(t * 70) * 0.015 : 0;
        var gl = new V3(s * (0.4 + 0.15 * ch) + jit, 0.5 - 0.08 * ch, 0.05 + 0.1 * ch);
        if (s < 0) tg.gL.copy(gl); else tg.gR.copy(gl);
        tg.twist = -s * 0.35 * ch;
        tg.lean = s * 0.06 * ch;
        glow[s < 0 ? 0 : 1] = el >= Combat.CFG.HOOK_HOLD ? 0.35 + 0.25 * Math.sin(t * 20) : 0.15 * ch;
        k = 25;
        break;
      case 'punch':
        var pu = pl.punch;
        if (pu) {
          var hook = pu.kind === 'hook';
          var tot = pl.dur;
          var hit = hook ? Combat.CFG.HOOK.windup : Combat.CFG.JAB.windup;
          var ext = el < hit ? easeOut(el / hit) : 1 - easeIn((el - hit) / (tot - hit));
          var g2;
          if (hook) {
            var a = ext * Math.PI / 2;
            g2 = new V3(s * (0.55 - 0.65 * Math.sin(a)), 0.55 + 0.55 * ext, -0.1 - 0.95 * Math.sin(a));
            tg.twist = s * 0.45 * ext;
          } else {
            g2 = new V3(s * (0.26 - 0.16 * ext), 0.62 + 0.5 * ext, -0.32 - 0.75 * ext);
            tg.twist = s * 0.2 * ext;
          }
          if (s < 0) tg.gL.copy(g2); else tg.gR.copy(g2);
          tg.z = -(hook ? 0.55 : 0.4) * ext;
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
      this.boss.setFace();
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
    pl.tail.rotation.z = Math.sin(t * (mode === 'win' ? 22 : 8)) * 0.5;
    pl.ears[0].rotation.z = -0.35 + Math.sin(t * 3) * 0.05;
    pl.ears[1].rotation.z = 0.35 - Math.sin(t * 3) * 0.05;

    // 관중 들썩임
    this.cheer = Math.max(0, this.cheer - dt * 0.8);
    var cr = this.stage.crowd;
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
    cam.lookAt(tmpA);

    this.gl.render(this.scene, cam);
  };

  root.Renderer = Renderer;
})(window);
