/* =========================================================================
 * scenes.js — 복싱 링과 보스별 배경(사무실 테마)
 * -------------------------------------------------------------------------
 * 링은 항상 같고, 뒤쪽 방과 조명만 보스마다 바뀝니다.
 *   office   사원  : 낮의 일반 사무실 (책상·모니터)
 *   meeting  주임  : 회의실 (잔소리 가득한 화이트보드)
 *   pantry   대리  : 탕비실 (커피머신·냉장고)
 *   dept     과장  : 노을 지는 부서 사무실 (서류 더미)
 *   night    차장  : 밤 사무실 (야경·모니터 불빛)
 *   gm       부장  : 부장실 (원목·책장·골프)
 *   exec     상무  : 임원층 (통유리 빌딩 숲·실적 그래프)
 *   ceo      사장  : 사장실 (레드카펫·샹들리에·노을 야경)
 *   training 연수  : 신입사원 연수원 (튜토리얼)
 *
 * 카메라에 보이는 범위: 뒷벽(z=-7)에서 가로 약 ±4.5, 높이 0~6.
 * 새 테마를 만들 때는 THEMES 에 함수를 하나 추가하면 됩니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var T = root.TP3D;
  if (!T) return;
  var THREE = T.THREE, GEO = T.GEO, toon = T.toon, basic = T.basic, mesh = T.mesh;
  var FONT = 'Jua, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

  /** 캔버스에 그려서 텍스처로 (글꼴이 늦게 오면 다시 그림) */
  function canvasTex(w, h, draw) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var tex = new THREE.CanvasTexture(cv);
    function redraw() { draw(cv.getContext('2d'), w, h); tex.needsUpdate = true; }
    redraw();
    if (document.fonts && document.fonts.load) document.fonts.load('40px Jua').then(redraw).catch(function () {});
    return tex;
  }
  /** 텍스처 판 (빛 영향 없음) */
  function panel(tex, w, h, x, y, z) {
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    m.position.set(x, y, z);
    return m;
  }
  function flat(m) { m.castShadow = false; m.receiveShadow = true; return m; }
  function text(ctx, s, x, y, size, color, align) {
    ctx.font = size + 'px ' + FONT;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }

  // ---- 자주 쓰는 소품 ----------------------------------------------------
  function banner(g, s, y, bg, fg) {
    g.add(panel(canvasTex(1024, 160, function (c) {
      c.fillStyle = bg || '#ff8a8a'; c.fillRect(0, 0, 1024, 160);
      c.fillStyle = '#fff6e6'; c.fillRect(10, 10, 1004, 140);
      text(c, s, 512, 86, 70, fg || '#e0565b');
    }), 6.2, 0.97, 0, y, -6.84));
  }
  function wallClock(g, x, y, rim) {
    var cl = new THREE.Group();
    cl.position.set(x, y, -6.85);
    var f = mesh(GEO.cyl, toon(0xffffff), 0, 0, 0, 0.42, 0.06, 0.42); f.rotation.x = Math.PI / 2; cl.add(f);
    var r = mesh(GEO.cyl, toon(rim || 0x8fc1e3), 0, 0, -0.02, 0.49, 0.05, 0.49); r.rotation.x = Math.PI / 2; cl.add(r);
    cl.add(mesh(GEO.box, toon(0x333333), 0, 0.14, 0.05, 0.04, 0.3, 0.02));   // 분침 12
    cl.add(mesh(GEO.box, toon(0x333333), 0, -0.11, 0.05, 0.05, 0.22, 0.02)); // 시침 6 = 퇴근 시간
    g.add(cl);
  }
  function plant(g, x, z, s) {
    s = s || 1;
    g.add(mesh(GEO.cyl, toon(0xe7a36b), x, -0.25 + 0.3 * s, z, 0.32 * s, 0.6 * s, 0.32 * s));
    g.add(mesh(GEO.sphere, toon(0x8fd18a), x, -0.25 + 1.05 * s, z, 0.5 * s, 0.6 * s, 0.5 * s));
    g.add(mesh(GEO.sphere, toon(0x7cc276), x + 0.22 * s, -0.25 + 1.4 * s, z, 0.32 * s));
  }
  /** 책상 + 모니터. glow 면 화면이 빛남 */
  function desk(g, x, z, top, screen, paperH) {
    var d = new THREE.Group();
    d.position.set(x, -0.5, z);
    d.add(mesh(GEO.box, toon(top || 0xf2f2f2), 0, 0.78, 0, 1.6, 0.08, 0.8));
    [-0.7, 0.7].forEach(function (lx) { d.add(mesh(GEO.box, toon(0x9aa4b2), lx, 0.38, 0, 0.06, 0.76, 0.7)); });
    if (screen != null) {
      d.add(mesh(GEO.box, toon(0x3a3f4a), 0, 1.2, -0.15, 0.72, 0.46, 0.05));
      d.add(mesh(GEO.box, basic(screen), 0, 1.2, -0.12, 0.64, 0.38, 0.01));
      d.add(mesh(GEO.box, toon(0x3a3f4a), 0, 0.92, -0.15, 0.08, 0.2, 0.05));
    }
    if (paperH) {
      for (var i = 0; i < paperH; i++) d.add(mesh(GEO.box, toon(i % 2 ? 0xffffff : 0xf3f0e6), 0.5, 0.86 + i * 0.07, 0.1, 0.42, 0.06, 0.3));
    }
    g.add(d);
    return d;
  }
  function windowBox(g, x, y, w, h, tex, frame) {
    g.add(mesh(GEO.box, toon(frame || 0xffffff), x, y, -6.88, w + 0.25, h + 0.25, 0.06));
    if (tex) g.add(panel(tex, w, h, x, y, -6.84));
    g.add(mesh(GEO.box, toon(frame || 0xffffff), x, y, -6.8, 0.07, h, 0.04));
    g.add(mesh(GEO.box, toon(frame || 0xffffff), x, y, -6.8, w, 0.07, 0.04));
  }
  function skyTex(top, bottom, clouds) {
    return canvasTex(256, 256, function (c) {
      var gr = c.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, top); gr.addColorStop(1, bottom);
      c.fillStyle = gr; c.fillRect(0, 0, 256, 256);
      if (clouds) {
        c.fillStyle = 'rgba(255,255,255,.9)';
        [[60, 70, 34], [95, 62, 26], [180, 140, 30], [205, 132, 22]].forEach(function (p) {
          c.beginPath(); c.ellipse(p[0], p[1], p[2] * 1.6, p[2] * 0.7, 0, 0, Math.PI * 2); c.fill();
        });
      }
    });
  }
  /** 도시 실루엣 (lit: 밤이면 창문에 불) */
  function cityTex(skyTop, skyBottom, bld, lit, sun) {
    return canvasTex(1024, 512, function (c) {
      var gr = c.createLinearGradient(0, 0, 0, 512);
      gr.addColorStop(0, skyTop); gr.addColorStop(1, skyBottom);
      c.fillStyle = gr; c.fillRect(0, 0, 1024, 512);
      if (sun) { c.fillStyle = sun; c.beginPath(); c.arc(760, 250, 60, 0, Math.PI * 2); c.fill(); }
      var x = 0, i = 0;
      while (x < 1024) {
        var w = 60 + ((i * 37) % 70), h = 150 + ((i * 83) % 230);
        c.fillStyle = bld[i % bld.length];
        c.fillRect(x, 512 - h, w, h);
        if (lit) {
          for (var wy = 512 - h + 14; wy < 500; wy += 22) for (var wx = x + 8; wx < x + w - 10; wx += 16) {
            if (((wx * 7 + wy * 3 + i) % 5) < 2) { c.fillStyle = lit; c.fillRect(wx, wy, 8, 10); }
          }
        }
        x += w + 4; i++;
      }
    });
  }
  function shelf(g, x, z, w, h, colors) {
    var s = new THREE.Group();
    s.position.set(x, -0.5, z);
    s.add(mesh(GEO.box, toon(0x8a5a3a), 0, h / 2, 0, w, h, 0.5));
    var rows = Math.floor(h / 0.6);
    for (var r = 0; r < rows; r++) {
      var y = 0.35 + r * 0.6, bx = -w / 2 + 0.12;
      while (bx < w / 2 - 0.15) {
        var bw = 0.08 + ((bx * 97 + r * 13) % 7) * 0.012;
        s.add(mesh(GEO.box, toon(colors[Math.abs(Math.round(bx * 10 + r)) % colors.length]), bx + bw / 2, y, 0.2, bw, 0.42, 0.3));
        bx += bw + 0.02;
      }
    }
    g.add(s);
  }

  // ======================================================================
  // 테마들: 각 함수는 그룹에 소품을 넣고 { 조명 설정, 관중 위치 } 를 돌려줌
  // ======================================================================
  var THEMES = {
    // ------------------------------------------------------------- 사원
    office: function (g) {
      wallFloor(g, 0xe7f0f7, 0xb5c3d4, 0xa6b8cc);
      var sky = skyTex('#9fd6ff', '#dff3ff', true);
      windowBox(g, -2.7, 3.2, 2.2, 1.7, sky);
      windowBox(g, 2.7, 3.2, 2.2, 1.7, sky);
      banner(g, '㈜갑질컴퍼니 정기 승진 심사', 5.25);
      wallClock(g, 0, 3.2);
      desk(g, -3.4, -5.6, 0xf4f4f4, 0x9fd8ff);
      desk(g, 3.4, -5.6, 0xf4f4f4, 0x9fd8ff);
      desk(g, 0, -6.1, 0xf4f4f4, 0x9fd8ff, 3);
      plant(g, -4.6, -6.2); plant(g, 4.6, -6.2);
      return { light: day(0xe7f0f7), crowd: [[-3.6, -4.1], [-2.1, -4.5], [-0.7, -4.1], [0.8, -4.5], [2.2, -4.1], [3.7, -4.5]] };
    },
    // ------------------------------------------------------------- 주임
    meeting: function (g) {
      wallFloor(g, 0xfaf1e4, 0xd8b98f, 0xd9c4a5);
      g.add(mesh(GEO.box, toon(0xb9bec8), 0, 3.4, -6.88, 4.3, 2.35, 0.06));
      g.add(panel(canvasTex(1024, 540, function (c) {
        c.fillStyle = '#ffffff'; c.fillRect(0, 0, 1024, 540);
        text(c, '주간 회의 (3시간째)', 512, 64, 54, '#3a6fd8');
        text(c, '1. 보고서 다시', 90, 170, 50, '#e0565b', 'left');
        text(c, '2. 그 보고서 다시', 90, 250, 50, '#e0565b', 'left');
        text(c, '3. 처음부터 다시!!', 90, 330, 50, '#e0565b', 'left');
        c.strokeStyle = '#2ba36b'; c.lineWidth = 8;
        c.beginPath(); c.arc(780, 360, 110, 0, Math.PI * 2); c.stroke();
        text(c, '내 말', 780, 345, 44, '#2ba36b'); text(c, '들어!', 780, 395, 44, '#2ba36b');
      }), 4, 2.1, 0, 3.4, -6.84));
      // 블라인드 창
      [-3.9, 3.9].forEach(function (x) {
        g.add(mesh(GEO.box, toon(0xdfeffa), x, 3.3, -6.88, 1.3, 2.2, 0.04));
        for (var y = 2.3; y < 4.4; y += 0.16) g.add(mesh(GEO.box, toon(0xffffff), x, y, -6.83, 1.3, 0.06, 0.03));
      });
      // 긴 회의 탁자 + 의자
      g.add(mesh(GEO.box, toon(0x8a5a3a), 0, 0.28, -5.6, 5.6, 0.1, 1.1));
      [-2.2, -0.7, 0.8, 2.3].forEach(function (x) {
        g.add(mesh(GEO.box, toon(0x4f5d75), x, 0.4, -6.4, 0.55, 0.9, 0.12));
      });
      wallClock(g, 3.2, 5.3, 0xff9a8a);
      return { light: day(0xfaf1e4), crowd: [[-3.2, -4.3], [-1.4, -4.6], [1.5, -4.6], [3.3, -4.3]] };
    },
    // ------------------------------------------------------------- 대리
    pantry: function (g) {
      wallFloor(g, 0xd9f2ea, 0x9fcfbf, 0xeae3d6);
      // 타일 줄눈
      for (var x = -6; x <= 6; x += 0.6) g.add(flat(mesh(GEO.box, toon(0xc2e6da), x, 3, -6.89, 0.02, 7, 0.01)));
      for (var y = 0; y <= 6; y += 0.6) g.add(flat(mesh(GEO.box, toon(0xc2e6da), 0, y, -6.89, 14, 0.02, 0.01)));
      // 조리대 + 위 찬장
      g.add(mesh(GEO.box, toon(0xf7f3ea), 0, -0.05, -6.4, 7, 0.9, 0.8));
      g.add(mesh(GEO.box, toon(0xd8c3a5), 0, 0.42, -6.4, 7.1, 0.06, 0.85));
      [-2.6, -0.9, 0.9, 2.6].forEach(function (cx) { g.add(mesh(GEO.box, toon(0xfff9ef), cx, 3.9, -6.6, 1.6, 1, 0.5)); });
      // 커피머신
      g.add(mesh(GEO.box, toon(0x3d3a48), -1.6, 0.95, -6.4, 0.7, 1, 0.55));
      g.add(mesh(GEO.sphere, basic(0xff6b6b), -1.4, 1.2, -6.1, 0.05));
      g.add(mesh(GEO.cyl, toon(0xffffff), -1.6, 0.58, -6.15, 0.1, 0.18, 0.1));
      // 정수기
      g.add(mesh(GEO.box, toon(0xf4f4f4), 1.5, 0.95, -6.4, 0.55, 1, 0.5));
      g.add(mesh(GEO.cyl, toon(0x8fd0ff, { transparent: true, opacity: 0.85 }), 1.5, 1.75, -6.4, 0.22, 0.6, 0.22));
      // 냉장고
      g.add(mesh(GEO.box, toon(0xf2f6fa), 3.9, 1.0, -6.3, 1.1, 3, 0.8));
      g.add(mesh(GEO.box, toon(0xc9d3de), 3.45, 1.3, -5.88, 0.05, 0.6, 0.05));
      // 간식 바구니
      g.add(mesh(GEO.cyl, toon(0xd9a066), 0, 0.55, -6.3, 0.35, 0.2, 0.25));
      [0xffcf4d, 0xff8fa3, 0x8fd18a].forEach(function (cl, i) { g.add(mesh(GEO.sphere, toon(cl), -0.15 + i * 0.15, 0.7, -6.3, 0.1)); });
      g.add(panel(canvasTex(512, 160, function (c) {
        c.fillStyle = '#3fa784'; c.fillRect(0, 0, 512, 160);
        text(c, '탕비실', 256, 84, 80, '#ffffff');
      }), 1.6, 0.5, -3.3, 2.7, -6.84));
      return { light: day(0xd9f2ea), crowd: [[-2.8, -4.4], [0.2, -4.6], [2.6, -4.4]] };
    },
    // ------------------------------------------------------------- 과장 (노을)
    dept: function (g) {
      wallFloor(g, 0xf3dfc3, 0xb99064, 0xcfae86);
      windowBox(g, 0, 3.4, 7.2, 2.4, skyTex('#ff9b6b', '#ffd59a'), 0xfff0de);
      // 서류 더미 책상들 + 캐비닛
      desk(g, -3.2, -5.5, 0xe9d9bf, null, 7);
      desk(g, 3.2, -5.5, 0xe9d9bf, null, 9);
      [-4.8, 4.8].forEach(function (x) {
        g.add(mesh(GEO.box, toon(0xa7adb8), x, 0.6, -6.4, 0.9, 2.2, 0.6));
        [0.1, 0.8, 1.5].forEach(function (y) { g.add(mesh(GEO.box, toon(0x6d737e), x, y, -6.08, 0.3, 0.05, 0.03)); });
      });
      g.add(panel(canvasTex(512, 200, function (c) {
        c.fillStyle = '#fff8ea'; c.fillRect(0, 0, 512, 200);
        c.strokeStyle = '#c4682e'; c.lineWidth = 10; c.strokeRect(5, 5, 502, 190);
        text(c, '라떼는 말이야', 256, 102, 64, '#a8562a');
      }), 1.8, 0.7, 0, 1.6, -6.84));
      return {
        light: { bg: 0xf7cfa4, hemiSky: 0xffd6a8, hemiGround: 0xb98b62, hemi: 0.6, sun: 0xffb27a, sunI: 0.6, spot: 0 },
        crowd: [[-1.6, -4.4], [1.6, -4.4], [0, -4.8]]
      };
    },
    // ------------------------------------------------------------- 차장 (밤)
    night: function (g) {
      wallFloor(g, 0x2c3458, 0x1f2542, 0x343c63);
      windowBox(g, 0, 3.4, 8.2, 3.0, cityTex('#0b1030', '#24305e', ['#141a3a', '#1a2148', '#10152f'], '#ffd76a'), 0x3e4775);
      g.add(mesh(GEO.sphere, basic(0xfff3c4), 3.4, 4.5, -6.82, 0.3, 0.3, 0.02)); // 달
      // 형광등 하나만 켜진 천장
      g.add(mesh(GEO.box, basic(0xfdfbe8), 0, 6.3, -3, 2.2, 0.08, 0.5));
      desk(g, -3.4, -5.4, 0xc9cfdb, 0x7fe3ff, 4);
      desk(g, 3.4, -5.4, 0xc9cfdb, 0x7fe3ff, 2);
      // 스탠드와 커피컵 탑
      g.add(mesh(GEO.cone, toon(0x5b6aa8), -2.75, 1.05, -5.4, 0.18, 0.2, 0.18));
      g.add(mesh(GEO.sphere, basic(0xfff1b0), -2.75, 0.94, -5.4, 0.07));
      for (var i = 0; i < 5; i++) g.add(mesh(GEO.cyl, toon(0xffffff), 2.75, 0.42 + i * 0.16, -5.3, 0.09 - i * 0.004, 0.15, 0.09));
      g.add(panel(canvasTex(512, 160, function (c) {
        c.fillStyle = '#141a3a'; c.fillRect(0, 0, 512, 160);
        text(c, 'PM 11:47', 256, 84, 92, '#ff6b6b');
      }), 1.5, 0.45, 0, 5.4, -6.84));
      return {
        light: { bg: 0x161b36, hemiSky: 0x8f9fd8, hemiGround: 0x2a2f4a, hemi: 0.42, sun: 0x9fb4ff, sunI: 0.22, spot: 1.1 },
        crowd: [[-3.4, -4.6], [3.4, -4.6]]
      };
    },
    // ------------------------------------------------------------- 부장실
    gm: function (g) {
      wallFloor(g, 0xf4e7cf, 0x8a5a3a, 0xa77b55);
      g.add(flat(mesh(GEO.box, toon(0xa0704a), 0, 0.6, -6.86, 16, 2.2, 0.06))); // 원목 벽판
      shelf(g, -3.6, -6.5, 2.2, 3.6, [0xd9534f, 0x3c6e9e, 0xffcf4d, 0x5b8a5a, 0xf2e3c6]);
      // 큰 책상 + 명패
      g.add(mesh(GEO.box, toon(0x6b4226), 0.6, 0.15, -5.8, 3, 1.3, 1.1));
      g.add(panel(canvasTex(512, 128, function (c) {
        c.fillStyle = '#c9a24d'; c.fillRect(0, 0, 512, 128);
        text(c, '부장  강철밥통', 256, 66, 58, '#3a2410');
      }), 1.2, 0.3, 0.6, 0.95, -5.22));
      g.add(mesh(GEO.box, toon(0x3a2418), 0.6, 0.9, -6.6, 1.2, 1.9, 0.4)); // 가죽 의자 등받이
      // 액자 "근면"
      g.add(mesh(GEO.box, toon(0xc9a24d), 2.2, 3.7, -6.86, 1.9, 1.1, 0.05));
      g.add(panel(canvasTex(512, 280, function (c) {
        c.fillStyle = '#fffaf0'; c.fillRect(0, 0, 512, 280);
        text(c, '勤勉誠實', 256, 145, 110, '#222');
      }), 1.7, 0.9, 2.2, 3.7, -6.82));
      // 골프백 + 퍼팅 매트
      g.add(mesh(GEO.cyl, toon(0x2f5d8a), 4.4, 0.2, -5.8, 0.28, 1.5, 0.28));
      [0, 1, 2].forEach(function (i) { g.add(mesh(GEO.cyl, toon(0xcfd6de), 4.3 + i * 0.1, 1.2, -5.8, 0.03, 0.6, 0.03)); });
      g.add(flat(mesh(GEO.box, toon(0x5fb35f), -0.2, -0.48, -4.2, 3.6, 0.03, 0.8)));
      g.add(mesh(GEO.cyl, toon(0x222222), 1.3, -0.46, -4.2, 0.08, 0.02, 0.08));
      return {
        light: { bg: 0xf1dfbf, hemiSky: 0xfff3dc, hemiGround: 0x9a7350, hemi: 0.6, sun: 0xfff0d8, sunI: 0.5, spot: 0 },
        crowd: [[-1.8, -4.8], [3.0, -4.6]]
      };
    },
    // ------------------------------------------------------------- 임원층
    exec: function (g) {
      wallFloor(g, 0xdde8f2, 0xb7c6d6, 0xd3dae3);
      g.add(panel(cityTex('#7cc4ff', '#d9f0ff', ['#a9bdd6', '#c3d3e6', '#93abc9', '#b5c8de'], null), 14, 5.6, 0, 3.2, -6.86));
      for (var x = -6; x <= 6; x += 2) g.add(mesh(GEO.box, toon(0xeef2f6), x, 3.2, -6.8, 0.1, 5.6, 0.06)); // 통유리 창틀
      g.add(mesh(GEO.box, toon(0xeef2f6), 0, 0.35, -6.8, 14, 0.1, 0.06));
      // 실적 그래프 보드
      g.add(mesh(GEO.box, toon(0x3d4452), 3.4, 1.4, -6.2, 1.9, 1.5, 0.08));
      g.add(panel(canvasTex(512, 400, function (c) {
        c.fillStyle = '#ffffff'; c.fillRect(0, 0, 512, 400);
        text(c, '분기 실적', 256, 48, 46, '#333');
        [80, 140, 200, 290].forEach(function (h, i) {
          c.fillStyle = i === 3 ? '#e0565b' : '#4dd0b0';
          c.fillRect(70 + i * 100, 360 - h, 64, h);
        });
        c.strokeStyle = '#e0565b'; c.lineWidth = 10;
        c.beginPath(); c.moveTo(80, 300); c.lineTo(430, 70); c.stroke();
        text(c, '120%', 400, 120, 50, '#e0565b');
      }), 1.75, 1.36, 3.4, 1.4, -6.15));
      // 미니멀 책상
      g.add(mesh(GEO.box, toon(0xffffff), -2.6, 0.25, -5.8, 2.4, 0.08, 1));
      g.add(mesh(GEO.box, toon(0xcfd6de), -2.6, -0.15, -5.8, 0.1, 0.7, 0.8));
      plant(g, -4.8, -6.1, 1.1);
      return {
        light: { bg: 0xd6e9f7, hemiSky: 0xffffff, hemiGround: 0xb8c6d4, hemi: 0.66, sun: 0xffffff, sunI: 0.5, spot: 0 },
        crowd: [[-3.6, -4.4], [-1.2, -4.6], [1.2, -4.6]]
      };
    },
    // ------------------------------------------------------------- 사장실
    ceo: function (g) {
      wallFloor(g, 0xf3e1b8, 0x6b2a2a, 0xb3403f);
      g.add(flat(mesh(GEO.box, toon(0x5a2a1e), 0, 0.5, -6.86, 16, 2, 0.06)));
      g.add(flat(mesh(GEO.box, toon(0xd9b25a), 0, 1.52, -6.84, 16, 0.08, 0.04)));
      // 큰 창: 노을 야경
      windowBox(g, 0, 3.7, 6.4, 2.8, cityTex('#ff8a6b', '#ffd28a', ['#7a4a6a', '#5e3a5a', '#8a5a7a'], '#ffe08a', '#ffefb0'), 0xd9b25a);
      // 샹들리에
      var ring = mesh(GEO.torus, toon(0xd9b25a), 0, 6.1, -3.6, 0.9, 0.9, 0.9);
      ring.rotation.x = Math.PI / 2; g.add(ring);
      for (var i = 0; i < 8; i++) {
        var a = i / 8 * Math.PI * 2;
        g.add(mesh(GEO.sphere, basic(0xfff3c4), Math.cos(a) * 0.9, 6.0, -3.6 + Math.sin(a) * 0.9, 0.1));
      }
      // 마호가니 책상 + 금 명패 + 트로피
      g.add(mesh(GEO.box, toon(0x5a2a1e), 0, 0.2, -5.9, 3.6, 1.4, 1.2));
      g.add(panel(canvasTex(512, 128, function (c) {
        c.fillStyle = '#ffd34d'; c.fillRect(0, 0, 512, 128);
        text(c, '사장  장회장', 256, 66, 60, '#5a2a1e');
      }), 1.3, 0.32, 0, 0.95, -5.28));
      [-3.9, 3.9].forEach(function (x) {
        g.add(mesh(GEO.cyl, toon(0x5a2a1e), x, -0.1, -5.9, 0.3, 0.8, 0.3));
        g.add(mesh(GEO.cyl, toon(0xffd34d), x, 0.55, -5.9, 0.08, 0.5, 0.08));
        var cup = mesh(GEO.cyl, toon(0xffd34d), x, 1.0, -5.9, 0.28, 0.45, 0.28);
        cup.geometry = new THREE.CylinderGeometry(1, 0.55, 1, 16);
        g.add(cup);
      });
      // 사훈 액자
      g.add(mesh(GEO.box, toon(0xd9b25a), -3.9, 3.6, -6.86, 1.5, 1.9, 0.05));
      g.add(panel(canvasTex(300, 400, function (c) {
        c.fillStyle = '#fffaf0'; c.fillRect(0, 0, 300, 400);
        text(c, '社訓', 150, 70, 60, '#8a1f1f');
        text(c, '하면', 150, 190, 74, '#222');
        text(c, '된다', 150, 290, 74, '#222');
      }), 1.3, 1.7, -3.9, 3.6, -6.82));
      return {
        light: { bg: 0xf0d8a8, hemiSky: 0xfff0cc, hemiGround: 0x8a3a3a, hemi: 0.6, sun: 0xffd890, sunI: 0.55, spot: 0.3 },
        crowd: [[-2.4, -4.6], [2.4, -4.6]]
      };
    },
    // ------------------------------------------------------------- 연수원 (튜토리얼)
    training: function (g) {
      wallFloor(g, 0xf8f6ef, 0xd9c9a6, 0xe8cfa6);
      banner(g, '신입사원 연수 프로그램', 5.25, '#3fa784', '#2f7d63');
      g.add(mesh(GEO.box, toon(0xb9bec8), 0, 3.4, -6.88, 4.3, 2.1, 0.06));
      g.add(panel(canvasTex(1024, 480, function (c) {
        c.fillStyle = '#ffffff'; c.fillRect(0, 0, 1024, 480);
        text(c, '오늘의 교육 목표', 512, 70, 54, '#3a6fd8');
        text(c, '주먹이 온 반대로 피하고', 512, 210, 66, '#333');
        text(c, '주먹이 온 쪽을 쳐라!', 512, 310, 66, '#e0565b');
      }), 4, 1.88, 0, 3.4, -6.84));
      [-4, 4].forEach(function (x) { windowBox(g, x, 3.3, 1.4, 1.8, skyTex('#9fd6ff', '#e6f6ff', true)); });
      return { light: day(0xf8f6ef), crowd: [[-3.4, -4.4], [-1.7, -4.7], [1.7, -4.7], [3.4, -4.4]] };
    }
  };

  function day(bg) {
    return { bg: bg, hemiSky: 0xfffaf0, hemiGround: 0xe8c9a0, hemi: 0.62, sun: 0xffffff, sunI: 0.5, spot: 0 };
  }
  /** 벽·걸레받이·바닥 */
  function wallFloor(g, wall, base, floor) {
    g.add(flat(mesh(GEO.box, toon(floor), 0, -0.55, -2, 30, 0.1, 30)));
    g.add(flat(mesh(GEO.box, toon(wall), 0, 3, -7, 30, 8, 0.2)));
    g.add(flat(mesh(GEO.box, toon(base), 0, -0.2, -6.85, 30, 0.6, 0.1)));
  }

  /** 링 (항상 같음) */
  function buildRing() {
    var g = new THREE.Group();
    var apron = mesh(GEO.box, toon(0xff9aa8), 0, -0.25, 0, 6, 0.5, 6);
    apron.receiveShadow = true;
    g.add(apron);
    g.add(flat(mesh(GEO.box, toon(0xa9dcef), 0, 0.01, 0, 5.6, 0.04, 5.6)));
    g.add(flat(mesh(GEO.cyl, toon(0xc5e9f6), 0, 0.035, 0, 1.3, 0.01, 1.3)));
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
    return g;
  }

  /**
   * 배경 만들기
   * @return { group, light, crowd: [관중 그룹들] }
   */
  function buildRoom(theme, style) {
    var g = new THREE.Group();
    var fn = THEMES[theme] || THEMES.office;
    var info = fn(g);
    var cols = [0xffc6a5, 0xb9d7ff, 0xffe39e, 0xd6c3ff, 0xbfe8c5, 0xffb7c9];
    var shirts = [0xffffff, 0xdfeaf7, 0xf6e9d6, 0xe8f3e6, 0xfbe3e8, 0xe9e4f7];
    var crowd = (info.crowd || []).map(function (pos, i) {
      var p = T.buildBystander(style, cols[i % cols.length], shirts[(i + 2) % shirts.length], i * 7 + theme.length);
      p.position.set(pos[0], -0.15, pos[1]);
      p.userData.phase = i * 1.3;
      g.add(p);
      return p;
    });
    return { group: g, light: info.light, crowd: crowd };
  }

  root.TPScenes = { buildRing: buildRing, buildRoom: buildRoom, THEMES: Object.keys(THEMES) };
})(window);
