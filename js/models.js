/* =========================================================================
 * models.js — 3D 캐릭터 만들기 (동물 버전 · 사람 버전 · 체형)
 * -------------------------------------------------------------------------
 * 모델 파일 없이 구·원기둥 같은 기본 도형을 조합해서 캐릭터를 만듭니다.
 * 동물의 숲 느낌: 큰 머리, 둥근 몸, 파스텔 색, 툰 셰이딩.
 *
 *  · 체형(build): thin(홀쭉) slim(마른) normal(보통) chubby(통통) fat(뚱뚱) big(덩치)
 *    → 몸통 너비·깊이·키, 뱃살, 팔·다리 굵기가 달라짐
 *  · 동물 버전: boss.look      (주둥이·귀·눈·장식)
 *  · 사람 버전: boss.human     (피부·헤어스타일·안경·수염·옷)
 *
 * 좌표: x 오른쪽, y 위, z 카메라 쪽. 보스는 +z(카메라)를 봄. 플레이어는 -z(보스)를 봄.
 * 다른 파일(scenes.js, renderer.js)도 쓰도록 공용 도구를 window.TP3D 에 둡니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var THREE = root.THREE;
  if (!THREE) return; // 3D 엔진을 못 불러왔으면 game.js 가 안내 문구를 보여 줌
  var V3 = THREE.Vector3;
  var UP = new V3(0, 1, 0);
  var tmpA = new V3(), tmpB = new V3(), tmpC = new V3();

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
  function basic(color) { return new THREE.MeshBasicMaterial({ color: color }); }

  // 공용 도형 (재사용해서 가볍게)
  var GEO = {
    sphere: new THREE.SphereGeometry(1, 24, 16),
    sphereLo: new THREE.SphereGeometry(1, 14, 10),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
    cone: new THREE.CylinderGeometry(0, 1, 1, 14),
    box: new THREE.BoxGeometry(1, 1, 1),
    star: new THREE.OctahedronGeometry(1, 0),
    torus: new THREE.TorusGeometry(1, 0.15, 8, 24)
  };
  var SHARED = [];
  for (var gk in GEO) SHARED.push(GEO[gk]);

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

  /** 그룹 안의 도형·재질을 메모리에서 정리 (공용 도형은 남김) */
  function disposeTree(obj) {
    obj.traverse(function (o) {
      if (!o.isMesh) return;
      if (SHARED.indexOf(o.geometry) < 0) o.geometry.dispose();
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); });
    });
  }

  function damp(k, dt) { return 1 - Math.exp(-k * dt); }

  // =======================================================================
  // 체형
  //   w: 몸통 너비  d: 몸통 깊이  h: 키  belly: 뱃살  arm·leg: 팔·다리 굵기
  // =======================================================================
  var BUILDS = {
    thin:   { w: 0.78, d: 0.8,  h: 1.07, belly: 0,    arm: 0.78, leg: 0.76 },
    slim:   { w: 0.9,  d: 0.9,  h: 1.03, belly: 0,    arm: 0.9,  leg: 0.88 },
    normal: { w: 1,    d: 1,    h: 1,    belly: 0,    arm: 1,    leg: 1 },
    chubby: { w: 1.14, d: 1.12, h: 0.97, belly: 0.28, arm: 1.12, leg: 1.1 },
    fat:    { w: 1.32, d: 1.25, h: 0.95, belly: 0.45, arm: 1.25, leg: 1.22 },
    big:    { w: 1.3,  d: 1.12, h: 1.1,  belly: 0.12, arm: 1.5,  leg: 1.35 }
  };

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
    this.gloveAdj = new V3(); // 체형에 따라 장갑 위치를 앞·옆으로 보정
    this.cur = {
      gL: new V3(), gR: new V3(), x: 0, z: 0, y: 0, lean: 0, twist: 0, bend: 0,
      headTilt: 0, headNod: 0, eye: 0.6, mouth: 0.2, brow: 0, fall: 0
    };
    this.flash = 0;
    this.flashColor = new THREE.Color(1, 1, 1);
    this.glow = [0, 0];
    this.glowColor = new THREE.Color(1, 0.35, 0.1);
    this.setFace = function () {};
  }

  Character.prototype.mat = function (color) {
    var m = toon(color);
    this.mats.push(m);
    return m;
  };

  Character.prototype.addArms = function (armMat, gloveColor, shoulderL, shoulderR, armR, gloveR) {
    this.gloveR = gloveR;
    for (var i = 0; i < 2; i++) {
      var gm = toon(gloveColor);
      this.gloveMats.push(gm);
      this.mats.push(gm);
      var arm = mesh(GEO.cyl, armMat);
      var glove = new THREE.Group();
      glove.add(mesh(GEO.sphere, gm, 0, 0, 0, gloveR, gloveR * 0.92, gloveR));
      var cuff = mesh(GEO.cyl, toon(0xffffff), 0, 0, 0, gloveR * 0.62, gloveR * 0.4, gloveR * 0.62);
      glove.add(cuff);
      glove.userData.cuff = cuff;
      this.upper.add(arm);
      this.upper.add(glove);
      this.arms.push(arm);
      this.gloves.push(glove);
    }
    this.shoulders = [shoulderL, shoulderR];
    this.armRadius = armR;
  };

  /** 현재 포즈를 실제 3D 오브젝트에 적용. facing: 보스 1, 플레이어 -1 */
  Character.prototype.applyPose = function (facing) {
    var c = this.cur, adj = this.gloveAdj;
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
      tmpC.copy(gs[i]);
      tmpC.x += (i === 0 ? -1 : 1) * adj.x;
      tmpC.y += adj.y;
      tmpC.z += adj.z * facing;
      glove.position.copy(tmpC);
      setLimb(this.arms[i], this.shoulders[i], tmpC, this.armRadius);
      tmpB.subVectors(tmpC, this.shoulders[i]).normalize();
      glove.userData.cuff.quaternion.setFromUnitVectors(UP, tmpB);
      glove.userData.cuff.position.copy(tmpB).multiplyScalar(-this.gloveR * 0.75);
    }
    // 번쩍임(맞았을 때) + 장갑 발광(공격 예고)
    var f = this.flash;
    for (var j = 0; j < this.mats.length; j++) this.mats[j].emissive.copy(this.flashColor).multiplyScalar(f);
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

  /** 어지러움 별 (머리 위) */
  function addStars(ch, y) {
    ch.stars = new THREE.Group();
    for (var i = 0; i < 3; i++) {
      var st = mesh(GEO.star, basic(0xffe066), 0, 0, 0, 0.07);
      st.castShadow = false;
      ch.stars.add(st);
    }
    ch.stars.position.y = y;
    ch.stars.visible = false;
    ch.head.add(ch.stars);
  }

  // =======================================================================
  // 보스 몸통 (체형 반영) — 동물·사람 공용
  //   o: { build, shirt, jacket, vest, hoodie, tie, loosetie, pants, skirt,
  //        legs, shoe, badge, lanyard, glove, armColor }
  // =======================================================================
  function buildBossBody(ch, o) {
    var B = BUILDS[o.build] || BUILDS.normal;
    ch.build = B;
    var legH = 0.8 * B.h;
    var pants = ch.mat(o.pants), shoe = ch.mat(o.shoe || 0x3a3036);
    var legMat = o.legs != null ? ch.mat(o.legs) : pants;

    // 다리
    [-1, 1].forEach(function (s) {
      var x = 0.2 * s * Math.min(B.w, 1.15);
      ch.root.add(mesh(GEO.cyl, legMat, x, legH / 2 + 0.02, 0, 0.17 * B.leg, legH, 0.17 * B.leg));
      ch.root.add(mesh(GEO.sphere, shoe, x, 0.08, 0.08, 0.17 * B.leg, 0.1, 0.24));
    });
    if (o.skirt != null) {
      var sk = mesh(GEO.cyl, ch.mat(o.skirt), 0, legH - 0.12, 0, 0.5 * B.w, 0.42, 0.42 * B.d);
      sk.geometry = new THREE.CylinderGeometry(0.85, 1.1, 1, 16);
      ch.root.add(sk);
    }
    ch.upper.position.y = legH;

    // 몸통
    var shirt = ch.mat(o.shirt);
    var outer = o.jacket != null ? ch.mat(o.jacket) : o.vest != null ? ch.mat(o.vest) : o.hoodie != null ? ch.mat(o.hoodie) : shirt;
    var front = 0.47 * B.d;
    ch.upper.add(mesh(GEO.sphere, outer, 0, 0.36 * B.h, 0, 0.6 * B.w, 0.6 * B.h, 0.47 * B.d));
    if (outer !== shirt) {
      // 재킷·조끼·카디건 사이로 셔츠가 보이는 V자
      ch.upper.add(mesh(GEO.sphere, shirt, 0, 0.5 * B.h, 0.33 * B.d, 0.2 * B.w, 0.24 * B.h, 0.16));
    }
    // 뱃살: 셔츠가 앞으로 불룩
    if (B.belly > 0) {
      var bz = 0.12 + B.belly * 0.3;
      var bs = 0.3 + B.belly * 0.35;
      ch.upper.add(mesh(GEO.sphere, shirt, 0, 0.18 * B.h, bz, 0.5 * B.w, 0.42 * B.h, bs));
      front = Math.max(front, bz + bs);
    }
    if (o.hoodie != null) {
      // 후드 (목 뒤)
      ch.upper.add(mesh(GEO.sphere, outer, 0, 0.82 * B.h, -0.24, 0.36, 0.2, 0.2));
    }
    // 넥타이
    if (o.tie != null) {
      var tieM = ch.mat(o.tie);
      var tieZ = Math.max(0.46 * B.d, front - 0.12);
      var tie = mesh(GEO.box, tieM, 0, 0.42 * B.h, tieZ, 0.11, 0.4 * B.h, 0.04);
      tie.rotation.x = -B.belly * 0.5;
      var knot = mesh(GEO.sphere, tieM, 0, 0.64 * B.h, 0.43 * B.d, 0.08, 0.06, 0.05);
      if (o.loosetie) { tie.rotation.z = 0.35; tie.position.x = 0.06; knot.position.y = 0.58 * B.h; }
      ch.upper.add(tie); ch.upper.add(knot);
    }
    // 사원증 목걸이
    if (o.lanyard) {
      ch.upper.add(mesh(GEO.cyl, ch.mat(0xff8fa3), 0, 0.7 * B.h, 0.02, 0.24 * B.w, 0.03, 0.24 * B.d));
      ch.upper.add(mesh(GEO.box, ch.mat(0xffffff), 0.12, 0.3 * B.h, front + 0.01, 0.16, 0.2, 0.02));
    }
    // 벨트
    ch.upper.add(mesh(GEO.cyl, pants, 0, 0.02, B.belly * 0.15, 0.5 * B.w, 0.16, 0.42 * B.d + B.belly * 0.25));
    if (o.badge) ch.upper.add(mesh(GEO.sphere, ch.mat(0xffd34d), 0.27 * B.w, 0.5 * B.h, 0.4 * B.d, 0.06, 0.06, 0.03));

    // 머리 위치 (몸통 위)
    ch.head.position.set(0, 1.13 * B.h, 0.03);

    // 팔·장갑
    var armMat = o.armColor != null ? ch.mat(o.armColor) : outer === shirt || o.vest != null ? shirt : outer;
    var sx = 0.5 * B.w, sy = 0.6 * B.h;
    ch.addArms(armMat, o.glove, new V3(-sx, sy, 0.02), new V3(sx, sy, 0.02), 0.11 * B.arm, 0.25 * Math.sqrt(B.arm));
    // 뚱뚱하면 장갑을 배 앞으로, 넓으면 옆으로, 키 크면 위로
    ch.gloveAdj.set((B.w - 1) * 0.25, (B.h - 1) * 0.6, Math.max(0, front - 0.47));
    ch.cur.gL.set(-0.3, 0.82, 0.55);
    ch.cur.gR.set(0.3, 0.82, 0.55);
    return B;
  }

  // =======================================================================
  // 동물 머리 — look.muzzle / ears / eyes / patches / extras
  // =======================================================================
  function buildAnimalHead(ch, look) {
    var ex = look.extras || [];
    function has(x) { return ex.indexOf(x) >= 0; }
    var fur = ch.mat(look.fur), face = ch.mat(look.face), acc = ch.mat(look.accent);
    var dark = ch.mat(look.nose);
    var hs = look.headScale || [1, 1, 1];
    var H = ch.head;

    if (has('mane')) {
      H.add(mesh(GEO.sphere, acc, 0, 0, -0.1, 0.72, 0.68, 0.4));
      for (var mi = 0; mi < 14; mi++) {
        var ma = mi / 14 * Math.PI * 2;
        H.add(mesh(GEO.sphere, acc, Math.cos(ma) * 0.56, Math.sin(ma) * 0.52, -0.02, 0.17));
      }
    }
    H.add(mesh(GEO.sphere, fur, 0, 0, 0, 0.52 * hs[0], 0.47 * hs[1], 0.48 * hs[2]));

    var mouthPos = [0, -0.19, 0.48];
    switch (look.muzzle) {
      case 'beak':
        H.add(mesh(GEO.sphere, face, 0, 0, 0.2, 0.42, 0.37, 0.32));
        var bk = mesh(GEO.cone, dark, 0, -0.06, 0.58, 0.11, 0.24, 0.09);
        bk.rotation.x = Math.PI / 2 + 0.45;
        H.add(bk);
        mouthPos = [0, -0.17, 0.47];
        break;
      case 'smallbeak':
        H.add(mesh(GEO.sphere, face, 0, 0.02, 0.22, 0.46, 0.4, 0.3));
        var sb = mesh(GEO.cone, dark, 0, -0.05, 0.52, 0.06, 0.14, 0.05);
        sb.rotation.x = Math.PI;
        H.add(sb);
        mouthPos = [0, -0.17, 0.46];
        break;
      case 'snout':
        H.add(mesh(GEO.sphere, face, 0, -0.1, 0.38, 0.18, 0.13, 0.25));
        [-1, 1].forEach(function (s) { H.add(mesh(GEO.sphere, face, 0.19 * s, -0.09, 0.3, 0.17, 0.14, 0.14)); });
        H.add(mesh(GEO.sphere, dark, 0, -0.06, 0.63, 0.05, 0.04, 0.04));
        mouthPos = [0, -0.18, 0.52];
        break;
      case 'jowls':
        H.add(mesh(GEO.sphere, face, 0, -0.1, 0.35, 0.3, 0.2, 0.2));
        [-1, 1].forEach(function (s) { H.add(mesh(GEO.sphere, face, 0.18 * s, -0.17, 0.36, 0.17, 0.15, 0.13)); });
        H.add(mesh(GEO.sphere, dark, 0, -0.02, 0.53, 0.1, 0.06, 0.05));
        mouthPos = [0, -0.27, 0.42];
        break;
      case 'bear':
        H.add(mesh(GEO.sphere, face, 0, -0.1, 0.4, 0.21, 0.16, 0.15));
        H.add(mesh(GEO.sphere, dark, 0, -0.04, 0.55, 0.08, 0.055, 0.05));
        mouthPos = [0, -0.19, 0.5];
        break;
      default: // round
        H.add(mesh(GEO.sphere, face, 0, -0.03, 0.2, 0.43, 0.34, 0.33));
        H.add(mesh(GEO.sphere, dark, 0, -0.07, 0.52, 0.08, 0.055, 0.05));
    }
    var mouth = mesh(GEO.sphere, ch.mat(0x6b2f2a), mouthPos[0], mouthPos[1], mouthPos[2], 0.07, 0.03, 0.03);
    H.add(mouth);

    var eyes = [], brows = [], pupils = [];
    var eyeY = look.muzzle === 'snout' ? 0.1 : 0.05;
    [-1, 1].forEach(function (s) {
      var ex0 = 0.17 * s * hs[0], ey0 = eyeY * hs[1], ez0 = 0.46 * hs[2];
      if (look.patches === true) {
        var pt = mesh(GEO.sphere, acc, ex0, ey0 - 0.04, ez0 - 0.01, 0.14, 0.075, 0.06);
        pt.rotation.z = -0.45 * s;
        H.add(pt);
      } else if (look.patches === 'ring') {
        H.add(mesh(GEO.sphere, acc, ex0, ey0, ez0 - 0.01, 0.09, 0.08, 0.05));
      }
      if (look.eyes === 'ring') H.add(mesh(GEO.sphere, ch.mat(0xffffff), ex0, ey0, ez0, 0.075, 0.075, 0.04));
      var eg = new THREE.Group();
      eg.position.set(ex0, ey0, ez0 + 0.03);
      var pupil;
      if (look.eyes === 'big') {
        eg.position.z = ez0 - 0.02;
        eg.add(mesh(GEO.sphere, ch.mat(0xffffff), 0, 0, 0, 0.13, 0.13, 0.06));
        eg.add(mesh(GEO.sphere, ch.mat(0xffd34d), 0, 0, 0.04, 0.085, 0.085, 0.04));
        pupil = mesh(GEO.sphere, ch.mat(0x1d1612), 0, 0, 0.07, 0.045, 0.045, 0.03);
      } else {
        pupil = mesh(GEO.sphere, ch.mat(0x1d1612), 0, 0, 0, 0.045, 0.045, 0.03);
      }
      pupil.add(mesh(GEO.sphereLo, basic(0xffffff), 0.3, 0.35, 0.7, 0.35, 0.35, 0.35));
      eg.add(pupil);
      H.add(eg);
      eyes.push(eg); pupils.push(pupil);
      var bw = mesh(GEO.sphere, look.eyes === 'big' ? acc : dark, ex0, ey0 + (look.eyes === 'big' ? 0.16 : 0.12), ez0, 0.08, 0.02, 0.02);
      H.add(bw); brows.push(bw);
      if (has('bags')) H.add(mesh(GEO.sphere, ch.mat(0x7a6a8a), ex0, ey0 - 0.13, ez0 - 0.02, 0.09, 0.03, 0.03));
      if (has('cheeks')) H.add(mesh(GEO.sphere, ch.mat(0xffa6b8), 0.27 * s, -0.08, 0.37, 0.07, 0.05, 0.03));
      if (has('glasses')) H.add(mesh(GEO.torus, ch.mat(0x2b2b2b), ex0, ey0, ez0 + 0.06, 0.085, 0.085, 0.085));
      if (has('mustache')) {
        var mu = mesh(GEO.sphere, ch.mat(0x6b6b6b), 0.09 * s, -0.11, 0.53, 0.1, 0.035, 0.04);
        mu.rotation.z = 0.35 * s;
        H.add(mu);
      }
      var e;
      switch (look.ears) {
        case 'small':
          H.add(mesh(GEO.sphere, acc, 0.44 * s, 0.12, -0.02, 0.09, 0.1, 0.06));
          break;
        case 'round':
          H.add(mesh(GEO.sphere, fur, 0.36 * s, 0.36, -0.02, 0.15, 0.15, 0.09));
          H.add(mesh(GEO.sphere, face, 0.36 * s, 0.36, 0.04, 0.08, 0.08, 0.04));
          break;
        case 'pointy':
          e = mesh(GEO.cone, fur, 0.29 * s, 0.47, -0.02, 0.14, 0.32, 0.08);
          e.rotation.z = -0.35 * s; H.add(e);
          e = mesh(GEO.cone, acc, 0.33 * s, 0.6, -0.02, 0.06, 0.1, 0.05);
          e.rotation.z = -0.35 * s; H.add(e);
          break;
        case 'floppy':
          e = mesh(GEO.sphere, acc, 0.46 * s, 0.14, -0.02, 0.1, 0.2, 0.08);
          e.rotation.z = 0.5 * s; H.add(e);
          break;
        case 'tuft':
          e = mesh(GEO.cone, fur, 0.33 * s, 0.43, 0, 0.09, 0.22, 0.06);
          e.rotation.z = -0.45 * s; H.add(e);
          break;
      }
    });
    if (has('glasses')) H.add(mesh(GEO.box, ch.mat(0x2b2b2b), 0, eyeY * hs[1], 0.53, 0.09, 0.015, 0.015));
    if (has('tuft')) {
      H.add(mesh(GEO.sphere, acc, 0, 0.44, 0.02, 0.1, 0.07, 0.1));
      H.add(mesh(GEO.sphere, acc, 0.09, 0.42, -0.02, 0.07, 0.05, 0.07));
    }
    if (has('crest')) {
      [-0.35, 0, 0.35].forEach(function (r, i) {
        var f = mesh(GEO.sphere, acc, r * 0.25, 0.52 + (i === 1 ? 0.05 : 0), -0.05, 0.06, 0.18, 0.06);
        f.rotation.z = -r; H.add(f);
      });
    }
    if (has('combover')) {
      var co = mesh(GEO.sphere, ch.mat(0x8c8c8c), 0.04, 0.38, 0.06, 0.36, 0.08, 0.32);
      co.rotation.z = 0.18; H.add(co);
    }
    if (has('crown')) addCrown(ch, 0.5);

    ch.eyes = eyes; ch.pupils = pupils; ch.brows = brows; ch.mouthMesh = mouth;
    addStars(ch, has('crown') || has('mane') ? 0.75 : 0.58);
    setFaceFn(ch, look.eyes === 'sleepy' ? 1 : 1.6, has('eyesDart'));
  }

  function addCrown(ch, y) {
    var gold = ch.mat(0xffd34d), H = ch.head;
    H.add(mesh(GEO.cyl, gold, 0, y, -0.02, 0.2, 0.12, 0.2));
    for (var ci = 0; ci < 5; ci++) {
      var cz = ci / 5 * Math.PI * 2;
      H.add(mesh(GEO.cone, gold, Math.sin(cz) * 0.16, y + 0.12, Math.cos(cz) * 0.16 - 0.02, 0.05, 0.13, 0.05));
    }
    H.add(mesh(GEO.sphere, ch.mat(0xff6b6b), 0, y, 0.18, 0.04));
  }

  /** 표정 갱신 함수 (눈 뜨기·눈썹·입) */
  function setFaceFn(ch, eyeMult, dart) {
    ch.setFace = function (t) {
      var c = ch.cur;
      var open = Math.min(1.3, Math.max(0.08, c.eye * eyeMult));
      for (var k = 0; k < 2; k++) {
        ch.eyes[k].scale.y = open;
        ch.brows[k].rotation.z = (k === 0 ? -1 : 1) * c.brow * 0.6;
        // 눈치 보기: 눈동자가 좌우로 굴러감
        if (dart) ch.pupils[k].position.x = Math.sin(t * 2.3) > 0.3 ? 0.018 : Math.sin(t * 2.3) < -0.3 ? -0.018 : 0;
      }
      ch.mouthMesh.scale.y = 0.02 + c.mouth * 0.07;
    };
  }

  // 한국인 피부 톤 (밝은 → 짙은). boss.js 에서 human.skin: 'light' 처럼 이름으로 고름
  var SKIN = { light: 0xfae0cb, base: 0xf6d6bd, warm: 0xf2ccad, deep: 0xeec3a0 };
  function skinColor(v) { return SKIN[v] || SKIN.base; }
  /** 피부보다 살짝 짙은 색 (코·주름) */
  function shade(hex, k) {
    var r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    return (Math.round(r * k) << 16) | (Math.round(g * k) << 8) | Math.round(b * k);
  }

  // =======================================================================
  // 사람 머리 — human.skin / hair / hairStyle / eyes / extras
  //   hairStyle: messy bob sidepart combover crew bun slick ponytail short
  //   extras   : glasses mustache beard bags blush wrinkles earrings lipstick ahoge
  // =======================================================================
  function buildHumanHead(ch, hu) {
    var ex = hu.extras || [];
    function has(x) { return ex.indexOf(x) >= 0; }
    var H = ch.head;
    var skinHex = skinColor(hu.skin);
    var skin = ch.mat(skinHex), hair = ch.mat(hu.hair);
    var dark = ch.mat(0x2a211c);

    // 얼굴 (동물의 숲 주민처럼 큰 머리)
    H.add(mesh(GEO.sphere, skin, 0, 0, 0, 0.47, 0.45, 0.44));
    // 귀
    [-1, 1].forEach(function (s) { H.add(mesh(GEO.sphere, skin, 0.45 * s, -0.02, 0, 0.07, 0.1, 0.06)); });

    // 머리카락: 머리보다 살짝 큰 구를 뒤로 빼서 얼굴은 드러나게
    function shell(sc, y, z) { H.add(mesh(GEO.sphere, hair, 0, y, z, 0.5 * sc, 0.48 * sc, 0.47 * sc)); }
    switch (hu.hairStyle) {
      case 'messy':
        shell(1.06, 0.05, -0.07);
        [[-0.2, 0.36, 0.12], [0.05, 0.42, 0.18], [0.24, 0.33, 0.1], [-0.05, 0.4, -0.15], [0.3, 0.2, 0.18]].forEach(function (p, i) {
          H.add(mesh(GEO.sphere, hair, p[0], p[1], p[2], 0.13 - i * 0.008));
        });
        break;
      case 'bob':
        shell(1.08, 0.04, -0.13);
        [-1, 1].forEach(function (s) { H.add(mesh(GEO.sphere, hair, 0.38 * s, -0.14, 0.02, 0.14, 0.3, 0.3)); });
        H.add(mesh(GEO.sphere, hair, 0, 0.25, 0.3, 0.4, 0.13, 0.18));
        break;
      case 'sidepart':
        shell(1.05, 0.06, -0.1);
        var sw = mesh(GEO.sphere, hair, 0.1, 0.3, 0.22, 0.34, 0.12, 0.22);
        sw.rotation.z = -0.3; H.add(sw);
        break;
      case 'combover':
        // 정수리는 벗겨지고 옆·뒤만 남음 + 정수리를 덮는 몇 가닥
        shell(1.06, -0.13, -0.08);
        [-0.06, 0.06, 0.18].forEach(function (z) {
          var st = mesh(GEO.sphere, hair, 0.02, 0.43, z, 0.36, 0.025, 0.045);
          st.rotation.z = 0.15; H.add(st);
        });
        break;
      case 'crew':
        shell(1.03, 0.08, -0.09);
        break;
      case 'bun':
        shell(1.06, 0.05, -0.1);
        H.add(mesh(GEO.sphere, hair, 0, 0.36, -0.3, 0.16));
        H.add(mesh(GEO.sphere, hair, 0, 0.26, 0.28, 0.36, 0.1, 0.16));
        break;
      case 'slick':
        shell(1.06, 0.05, -0.09);
        H.add(mesh(GEO.sphere, hair, 0, 0.18, -0.22, 0.44, 0.32, 0.32));
        break;
      case 'ponytail':
        shell(1.06, 0.05, -0.1);
        var pt = mesh(GEO.sphere, hair, 0, 0.05, -0.48, 0.12, 0.28, 0.12);
        pt.rotation.x = 0.5; H.add(pt);
        H.add(mesh(GEO.sphere, hair, 0, 0.26, 0.28, 0.38, 0.11, 0.16));
        break;
      default: // short
        shell(1.05, 0.06, -0.09);
    }
    if (has('ahoge')) {
      var ah = mesh(GEO.cone, hair, 0.05, 0.55, 0, 0.04, 0.18, 0.04);
      ah.rotation.z = -0.4; H.add(ah);
    }

    // 눈·눈썹
    var eyes = [], brows = [], pupils = [];
    var narrow = hu.eyes === 'narrow';
    [-1, 1].forEach(function (s) {
      var eg = new THREE.Group();
      eg.position.set(0.15 * s, 0.0, 0.41);
      var pupil = mesh(GEO.sphere, dark, 0, 0, 0, narrow ? 0.05 : 0.045, narrow ? 0.035 : 0.055, 0.03);
      pupil.add(mesh(GEO.sphereLo, basic(0xffffff), 0.3, 0.35, 0.7, 0.3, 0.3, 0.3));
      eg.add(pupil);
      H.add(eg);
      eyes.push(eg); pupils.push(pupil);
      var bw = mesh(GEO.sphere, hair, 0.15 * s, 0.12, 0.42, 0.075, 0.018, 0.02);
      H.add(bw); brows.push(bw);
      if (has('blush')) H.add(mesh(GEO.sphere, ch.mat(0xffa6b8), 0.26 * s, -0.1, 0.35, 0.065, 0.04, 0.03));
      if (has('bags')) H.add(mesh(GEO.sphere, ch.mat(0x8a7a9a), 0.15 * s, -0.08, 0.4, 0.08, 0.025, 0.025));
      if (has('glasses')) H.add(mesh(GEO.torus, ch.mat(hu.glassesColor || 0x2b2b2b), 0.15 * s, 0.0, 0.46, 0.085, 0.085, 0.085));
      if (has('earrings')) H.add(mesh(GEO.sphere, ch.mat(0xffd34d), 0.45 * s, -0.12, 0.02, 0.03));
    });
    if (has('glasses')) H.add(mesh(GEO.box, ch.mat(hu.glassesColor || 0x2b2b2b), 0, 0.0, 0.47, 0.06, 0.015, 0.015));
    // 코
    H.add(mesh(GEO.sphere, ch.mat(shade(skinHex, 0.96)), 0, -0.06, 0.44, 0.05, 0.045, 0.04));
    // 입
    var mouth = mesh(GEO.sphere, ch.mat(has('lipstick') ? 0xe0546a : 0x7a3a33), 0, -0.17, 0.41, 0.07, 0.03, 0.03);
    H.add(mouth);
    if (has('mustache')) {
      [-1, 1].forEach(function (s) {
        var mu = mesh(GEO.sphere, hair, 0.08 * s, -0.12, 0.43, 0.09, 0.03, 0.035);
        mu.rotation.z = 0.3 * s; H.add(mu);
      });
    }
    if (has('beard')) H.add(mesh(GEO.sphere, hair, 0, -0.27, 0.24, 0.3, 0.18, 0.24));
    if (has('wrinkles')) {
      [0.24, 0.28].forEach(function (y) { H.add(mesh(GEO.box, ch.mat(shade(skinHex, 0.82)), 0, y, 0.39, 0.16, 0.008, 0.01)); });
    }
    if (has('crown')) addCrown(ch, 0.52);

    ch.eyes = eyes; ch.pupils = pupils; ch.brows = brows; ch.mouthMesh = mouth;
    addStars(ch, has('crown') ? 0.78 : 0.62);
    setFaceFn(ch, hu.eyes === 'sleepy' ? 1 : 1.6, has('eyesDart'));
  }

  // =======================================================================
  // 보스 만들기
  //   style: 'animal' | 'human'
  // =======================================================================
  function buildBoss(boss, style) {
    var ch = new Character();
    ch.baseZ = 0;
    var useHuman = style === 'human' && boss.human;
    var src = useHuman ? boss.human : boss.look;
    var lk = boss.look;
    buildBossBody(ch, {
      build: boss.build,
      shirt: src.shirt != null ? src.shirt : lk.shirt,
      jacket: src.jacket, vest: src.vest, hoodie: src.hoodie,
      tie: src.tie === null ? null : (src.tie != null ? src.tie : lk.tie),
      loosetie: (src.extras || []).indexOf('loosetie') >= 0,
      pants: src.pants != null ? src.pants : lk.pants,
      skirt: src.skirt, legs: src.legs, shoe: src.shoe,
      badge: (src.extras || []).indexOf('badge') >= 0,
      lanyard: (src.extras || []).indexOf('lanyard') >= 0,
      glove: lk.glove,
      armColor: useHuman ? null : lk.fur
    });
    if (useHuman) buildHumanHead(ch, src);
    else buildAnimalHead(ch, lk);
    var sc = src.scale || lk.scale || 1;
    ch.root.scale.set(sc, sc, sc);
    return ch;
  }

  // =======================================================================
  // 플레이어 (뒷모습): 강아지 신입 / 사람 신입
  // =======================================================================
  function buildPlayer(style) {
    var ch = new Character();
    ch.baseZ = 2.2;
    var human = style === 'human';
    var fur = ch.mat(human ? SKIN.base : 0xfff1dc), ear = ch.mat(human ? 0x3b2a20 : 0xc98d5c);
    var shirt = ch.mat(0x9fdcc6), pants = ch.mat(0x56698c), shoe = ch.mat(0x3d3a48);

    [-0.15, 0.15].forEach(function (x) {
      ch.root.add(mesh(GEO.cyl, pants, x, 0.3, 0, 0.13, 0.56, 0.13));
      ch.root.add(mesh(GEO.sphere, shoe, x, 0.06, -0.05, 0.13, 0.08, 0.18));
    });
    ch.upper.position.y = 0.55;
    ch.upper.add(mesh(GEO.sphere, shirt, 0, 0.3, 0, 0.44, 0.46, 0.36));
    ch.upper.add(mesh(GEO.cyl, pants, 0, 0.0, 0, 0.38, 0.12, 0.33));
    ch.upper.add(mesh(GEO.cyl, ch.mat(0xff8fa3), 0, 0.68, 0.02, 0.2, 0.03, 0.2)); // 사원증 줄

    ch.head.position.set(0, 0.86, 0);
    ch.ears = [];
    if (human) {
      ch.head.add(mesh(GEO.sphere, fur, 0, 0, 0, 0.36, 0.35, 0.34));
      // 뒷머리 (카메라에 보이는 쪽은 +z)
      ch.head.add(mesh(GEO.sphere, ear, 0, 0.05, 0.05, 0.385, 0.37, 0.36));
      ch.head.add(mesh(GEO.sphere, ear, 0.05, 0.3, 0.08, 0.14, 0.08, 0.12));
      [-1, 1].forEach(function (s) { ch.head.add(mesh(GEO.sphere, fur, 0.36 * s, -0.02, 0, 0.06, 0.09, 0.05)); });
    } else {
      ch.head.add(mesh(GEO.sphere, fur, 0, 0, 0, 0.38, 0.35, 0.36));
      ch.head.add(mesh(GEO.sphere, ear, 0, 0.18, 0.12, 0.16, 0.1, 0.16)); // 뒤통수 얼룩
      [-1, 1].forEach(function (s) {
        var e = mesh(GEO.sphere, ear, 0.36 * s, 0.02, 0, 0.09, 0.2, 0.13);
        e.rotation.z = 0.35 * s;
        ch.head.add(e);
        ch.ears.push(e);
      });
      ch.tail = mesh(GEO.sphere, ear, 0, 0.06, 0.34, 0.07, 0.15, 0.07);
      ch.tail.rotation.x = 0.6;
      ch.upper.add(ch.tail);
    }
    ch.addArms(shirt, 0x6fa8ff, new V3(-0.34, 0.48, 0), new V3(0.34, 0.48, 0), 0.085, 0.2);
    ch.cur.gL.set(-0.26, 0.62, -0.32);
    ch.cur.gR.set(0.26, 0.62, -0.32);
    return ch;
  }

  // =======================================================================
  // 관중 한 명 (동물 / 사람)
  // =======================================================================
  function buildBystander(style, color, shirtColor, seed) {
    var p = new THREE.Group();
    p.add(mesh(GEO.sphere, toon(shirtColor || 0xffffff), 0, 0.55, 0, 0.32, 0.4, 0.28));
    if (style === 'human') {
      var skins = [SKIN.light, SKIN.base, SKIN.warm, SKIN.deep];
      var hairs = [0x3b2a20, 0x5a3b2a, 0x1f1a17, 0x8a5a3a, 0x9a9a9a];
      p.add(mesh(GEO.sphere, toon(skins[seed % skins.length]), 0, 1.15, 0, 0.3, 0.29, 0.28));
      p.add(mesh(GEO.sphere, toon(hairs[seed % hairs.length]), 0, 1.2, -0.04, 0.32, 0.29, 0.29));
      p.add(mesh(GEO.sphere, toon(0x2b2b2b), -0.1, 1.15, 0.26, 0.028));
      p.add(mesh(GEO.sphere, toon(0x2b2b2b), 0.1, 1.15, 0.26, 0.028));
    } else {
      p.add(mesh(GEO.sphere, toon(color), 0, 1.15, 0, 0.32, 0.3, 0.3));
      p.add(mesh(GEO.sphere, toon(color), -0.24, 1.38, 0, 0.08, 0.12, 0.06));
      p.add(mesh(GEO.sphere, toon(color), 0.24, 1.38, 0, 0.08, 0.12, 0.06));
      p.add(mesh(GEO.sphere, toon(0x2b2b2b), -0.1, 1.17, 0.27, 0.03));
      p.add(mesh(GEO.sphere, toon(0x2b2b2b), 0.1, 1.17, 0.27, 0.03));
    }
    return p;
  }

  root.TP3D = {
    THREE: THREE, V3: V3, GEO: GEO, toon: toon, basic: basic, mesh: mesh,
    setLimb: setLimb, disposeTree: disposeTree, BUILDS: BUILDS,
    Character: Character, SKIN: SKIN, buildBoss: buildBoss, buildPlayer: buildPlayer, buildBystander: buildBystander
  };
})(window);
