/* =========================================================================
 * boss.js — 보스 데이터와 공격 패턴
 * -------------------------------------------------------------------------
 * 보스를 추가하거나 난이도를 바꾸고 싶으면 이 파일만 고치면 됩니다.
 *
 * [공격(move) 항목]
 *   kind      : 'jab'(잽) | 'hook'(훅) | 'feint'(페이크)
 *   side      : 'L' | 'R' — 화면 기준으로 주먹이 날아오는 쪽
 *               → 플레이어는 반대쪽으로 피해야 함 (왼쪽 주먹 → 오른쪽 회피)
 *   tell      : 공격 예고 시간(초). 길수록 쉬움
 *   dmg       : 플레이어가 맞았을 때 데미지
 *   recover   : 피했을 때 보스가 보이는 빈틈 시간(초)
 *   delay     : (선택) 시간차. 다 젖힌 자세로 이만큼 멈췄다가 침
 *   interrupt : (선택) false 면 선제 공격으로 끊을 수 없음
 *
 * [보스 항목]
 *   hp, armor(받는 데미지 배율, 1 미만이면 단단함), idleRange(공격 사이 대기),
 *   phases(체력 비율별 패턴), annoyed(연타 응징), look(3D 외형 — renderer.js)
 *
 * [패턴] [ [공격 순서], 가중치 ] — 공격이 여러 개면 콤보.
 *        콤보는 마지막 공격을 피했을 때만 빈틈이 생깁니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  /** 같은 수치로 좌우 한 쌍의 기술을 만드는 도우미 */
  function pair(moves, name, kind, tell, dmg, recover, extra) {
    ['L', 'R'].forEach(function (side) {
      var m = { kind: kind, side: side, tell: tell, dmg: dmg, recover: recover };
      if (extra) for (var k in extra) m[k] = extra[k];
      moves[name + side] = m;
    });
    return moves;
  }
  function moveSet(list) {
    var m = {};
    list.forEach(function (a) { pair(m, a[0], a[1], a[2], a[3], a[4], a[5]); });
    return m;
  }

  var BOSSES = [
    // ------------------------------------------------------------------ 1
    {
      id: 'kim', order: 1, rank: '사원', name: '김대충', animal: '나무늘보', style: '기본형',
      build: 'chubby', theme: 'office', // 체형 · 배경
      human: { skin: 0xf6d2b4, hair: 0x3b2a20, hairStyle: 'messy', eyes: 'sleepy', extras: ['ahoge', 'lanyard'],
        shirt: 0xfdfcf7, hoodie: 0xb8c0cc, tie: null, pants: 0x6e7f99 }, // 사람 버전 외형
      hp: 180,
      introLine: '승진? 그거 대충 하면 되는 거 아냐~?',
      winLine: '에이… 대충 했는데 졌네…',
      loseLine: '봐, 대충 해도 되잖아~',
      look: {
        fur: 0xc9a27e, face: 0xf4e4c9, accent: 0x7b5b40, nose: 0x4a3426,
        shirt: 0xfdfcf7, tie: 0x8fc1e3, pants: 0x6e7f99, glove: 0xff7b72,
        muzzle: 'round', ears: 'small', eyes: 'sleepy', patches: true, extras: ['tuft']
      },
      moves: moveSet([
        ['jab', 'jab', 0.85, 8, 0.95],
        ['hook', 'hook', 1.2, 15, 1.25],
        ['feint', 'feint', 0.75]
      ]),
      idleRange: [0.9, 1.7],
      phases: [
        { minHp: 0.5, speed: 1.0, patterns: [
          [['jabL'], 3], [['jabR'], 3], [['hookL'], 2], [['hookR'], 2]
        ] },
        { minHp: 0, speed: 0.85, patterns: [
          [['jabL'], 2], [['jabR'], 2], [['hookL'], 2], [['hookR'], 2],
          [['jabL', 'jabR', 'hookL'], 2], [['jabR', 'hookR'], 1.5],
          [['feintL', 'jabR'], 1.2], [['feintR', 'hookL'], 1.2]
        ] }
      ],
      annoyed: { after: 3, move: 'jabR', tellScale: 0.5 }
    },

    // ------------------------------------------------------------------ 2
    {
      id: 'park', order: 2, rank: '주임', name: '박잔소리', animal: '앵무새', style: '속공형',
      build: 'thin', theme: 'meeting', // 체형 · 배경
      human: { skin: 0xffe0c8, hair: 0x5a3b2a, hairStyle: 'bob', eyes: 'dot', extras: ['glasses', 'lipstick', 'earrings'], glassesColor: 0xd9534f,
        shirt: 0xfffbe8, jacket: 0xff9a8a, tie: null, skirt: 0x5d6b8a, legs: 0x4a4458, pants: 0x5d6b8a }, // 사람 버전 외형
      hp: 200,
      introLine: '그거 아니라니까? 내가 몇 번을 말해! 몇 번을!',
      winLine: '…내가 말이 좀 많았나…',
      loseLine: '거 봐, 내 말 들었으면 됐잖아!',
      look: {
        fur: 0x7fd06c, face: 0xfff3b0, accent: 0xff6b5e, nose: 0xffb14a,
        shirt: 0xfffbe8, tie: 0xff6b5e, pants: 0x5d6b8a, glove: 0x6fb5ff,
        muzzle: 'beak', ears: 'none', eyes: 'ring', extras: ['crest', 'cheeks'], scale: 0.95
      },
      moves: moveSet([
        ['jab', 'jab', 0.55, 7, 0.8],
        ['hook', 'hook', 0.95, 13, 1.1]
      ]),
      comboTellMin: 0.4,
      idleRange: [0.6, 1.2],
      phases: [
        { minHp: 0.5, speed: 1.0, patterns: [
          [['jabL'], 2], [['jabR'], 2],
          [['jabL', 'jabR'], 3], [['jabR', 'jabL', 'jabR'], 2],
          [['hookL'], 1], [['hookR'], 1]
        ] },
        { minHp: 0, speed: 0.9, patterns: [
          [['jabL', 'jabR', 'jabL'], 3], [['jabR', 'jabL', 'jabR', 'jabL'], 2],
          [['jabL', 'jabL', 'hookR'], 2], [['jabR', 'hookL'], 2], [['hookR'], 1]
        ] }
      ],
      annoyed: { after: 3, move: 'jabL', tellScale: 0.6 }
    },

    // ------------------------------------------------------------------ 3
    {
      id: 'lee', order: 3, rank: '대리', name: '이눈치', animal: '미어캣', style: '페이크형',
      build: 'slim', theme: 'pantry', // 체형 · 배경
      human: { skin: 0xf2cba8, hair: 0x1f1a17, hairStyle: 'sidepart', eyes: 'narrow', extras: ['eyesDart', 'blush'],
        shirt: 0xeef5ff, vest: 0x9b7ede, tie: 0x5b4fa8, pants: 0x6b6f80 }, // 사람 버전 외형
      hp: 210,
      introLine: '…(눈치)… 지금 왼쪽 보셨죠? 아닌가?',
      winLine: '눈치로는… 안 되는구나…',
      loseLine: '분위기 파악 좀 하세요~',
      look: {
        fur: 0xe2bd8a, face: 0xf6e2bf, accent: 0x5b4330, nose: 0x3a2b22,
        shirt: 0xeef5ff, tie: 0x9b7ede, pants: 0x6b6f80, glove: 0xffb04d,
        muzzle: 'snout', ears: 'small', eyes: 'bead', patches: 'ring', extras: ['eyesDart'], scale: 1.0, headScale: [0.9, 1.05, 0.95]
      },
      moves: moveSet([
        ['jab', 'jab', 0.7, 8, 0.9],
        ['hook', 'hook', 1.05, 15, 1.2],
        ['feint', 'feint', 0.7]
      ]),
      idleRange: [0.7, 1.4],
      phases: [
        { minHp: 0.5, speed: 1.0, patterns: [
          [['jabL'], 2], [['jabR'], 2], [['hookL'], 1.5], [['hookR'], 1.5],
          [['feintL', 'hookR'], 2], [['feintR', 'hookL'], 2],
          [['feintL', 'jabL'], 1.5], [['feintR', 'jabR'], 1.5]
        ] },
        { minHp: 0, speed: 0.88, patterns: [
          [['feintL', 'feintR', 'hookL'], 2], [['feintR', 'jabL', 'hookR'], 2],
          [['feintL', 'hookL'], 2], [['jabR', 'feintL', 'hookR'], 1.5],
          [['hookL'], 1], [['hookR'], 1]
        ] }
      ],
      annoyed: { after: 3, move: 'jabR', tellScale: 0.5 }
    },

    // ------------------------------------------------------------------ 4
    {
      id: 'choi', order: 4, rank: '과장', name: '최꼰대', animal: '불독', style: '파워형',
      build: 'fat', theme: 'dept', // 체형 · 배경
      human: { skin: 0xe9b993, nose: 0xd99a7a, hair: 0x8c8c8c, hairStyle: 'combover', eyes: 'dot', extras: ['mustache', 'wrinkles'],
        shirt: 0xfffaf0, jacket: 0x8a8f99, tie: 0x6a8f5a, pants: 0x6d6d78 }, // 사람 버전 외형
      hp: 240,
      introLine: '라떼는 말이야, 주먹 한 방으로 승진했어!',
      winLine: '요즘 애들… 주먹이 맵구먼…',
      loseLine: '이게 바로 연륜이라는 거다!',
      look: {
        fur: 0xeedac0, face: 0xfff4e4, accent: 0xa8764a, nose: 0x3a2b26,
        shirt: 0xfffaf0, tie: 0x6a8f5a, pants: 0x6d6d78, glove: 0xd9534f, jacket: 0x8a8f99,
        muzzle: 'jowls', ears: 'floppy', eyes: 'bead', extras: ['mustache', 'combover']
      },
      moves: moveSet([
        ['jab', 'jab', 0.8, 10, 0.9],
        ['hook', 'hook', 1.3, 22, 1.6]
      ]),
      idleRange: [1.0, 1.8],
      phases: [
        { minHp: 0.5, speed: 1.0, patterns: [
          [['hookL'], 3], [['hookR'], 3], [['jabL'], 1.5], [['jabR'], 1.5], [['jabL', 'hookR'], 1.5]
        ] },
        { minHp: 0, speed: 0.9, patterns: [
          [['hookL', 'hookR'], 3], [['hookR', 'hookL'], 3], [['jabR', 'hookL'], 2], [['hookL'], 1]
        ] }
      ],
      annoyed: { after: 2, move: 'hookR', tellScale: 0.6 }
    },

    // ------------------------------------------------------------------ 5
    {
      id: 'jung', order: 5, rank: '차장', name: '정야근', animal: '부엉이', style: '기술형',
      build: 'thin', theme: 'night', // 체형 · 배경
      human: { skin: 0xeac6a6, hair: 0x2b2420, hairStyle: 'messy', eyes: 'dot', extras: ['bags', 'loosetie', 'ahoge'],
        shirt: 0xe9eef7, tie: 0x5f7fbf, pants: 0x4e556b }, // 사람 버전 외형
      hp: 260,
      introLine: '…아직 퇴근 안 했어? 나도 안 했어. 3일째.',
      winLine: '드디어… 퇴근할 수 있겠다…',
      loseLine: '야근 한 판 더 하자고.',
      look: {
        fur: 0x9c7b5f, face: 0xeedcbf, accent: 0x6b4f3a, nose: 0xf0a64a,
        shirt: 0xe9eef7, tie: 0x5f7fbf, pants: 0x4e556b, glove: 0xa98bff,
        muzzle: 'smallbeak', ears: 'tuft', eyes: 'big', extras: ['bags', 'loosetie']
      },
      moves: moveSet([
        ['jab', 'jab', 0.7, 9, 0.95],
        ['djab', 'jab', 0.6, 9, 1.05, { delay: 0.35 }],   // 시간차 잽
        ['hook', 'hook', 1.05, 16, 1.25],
        ['dhook', 'hook', 0.9, 16, 1.4, { delay: 0.45 }] // 시간차 훅
      ]),
      idleRange: [0.7, 1.3],
      phases: [
        { minHp: 0.5, speed: 1.0, patterns: [
          [['jabL'], 1.5], [['jabR'], 1.5], [['djabL'], 2], [['djabR'], 2], [['dhookL'], 1.5], [['dhookR'], 1.5],
          [['jabL', 'djabR'], 2], [['jabR', 'jabL', 'dhookR'], 1.5]
        ] },
        { minHp: 0, speed: 0.9, patterns: [
          [['jabL', 'djabR', 'dhookL'], 2.5], [['djabR', 'jabL', 'hookR'], 2],
          [['dhookL', 'djabL'], 2], [['jabR', 'jabL', 'jabR', 'dhookL'], 1.5]
        ] }
      ],
      annoyed: { after: 3, move: 'jabL', tellScale: 0.55 }
    },

    // ------------------------------------------------------------------ 6
    {
      id: 'kang', order: 6, rank: '부장', name: '강철밥통', animal: '곰', style: '맷집형',
      build: 'big', theme: 'gm', // 체형 · 배경
      human: { skin: 0xd9a47e, hair: 0x9a9a9a, hairStyle: 'crew', eyes: 'dot', extras: ['badge', 'wrinkles'],
        shirt: 0xf4f4f4, jacket: 0x3c4f73, tie: 0xd9534f, pants: 0x3c4f73 }, // 사람 버전 외형
      hp: 250, armor: 0.75, // 받는 데미지 75%
      interrupt: false,    // 너무 단단해서 선제 공격이 안 통함
      introLine: '정년까지 버티는 게 내 특기다. 때려 봐라.',
      winLine: '내… 밥통이… 깨졌어…',
      loseLine: '철밥통은 안 깨진다니까.',
      look: {
        fur: 0x8b5e3c, face: 0xd9b48f, accent: 0x5e3d25, nose: 0x2e1f17,
        shirt: 0xf4f4f4, tie: 0xd9534f, pants: 0x3c4f73, glove: 0xffcf4d, jacket: 0x3c4f73,
        muzzle: 'bear', ears: 'round', eyes: 'bead', extras: ['badge'], scale: 1.05
      },
      moves: moveSet([
        ['jab', 'jab', 0.8, 11, 0.9],
        ['hook', 'hook', 1.15, 16, 1.15]
      ]),
      idleRange: [0.9, 1.6],
      phases: [
        { minHp: 0.5, speed: 1.0, patterns: [
          [['hookL', 'hookR'], 3], [['hookR', 'hookL'], 3], [['jabL'], 1], [['jabR'], 1],
          [['jabL', 'hookL'], 1.5]
        ] },
        { minHp: 0, speed: 0.9, patterns: [
          [['hookL', 'hookR', 'hookL'], 3], [['jabR', 'hookL', 'hookR'], 2], [['hookR', 'hookL'], 2]
        ] }
      ],
      annoyed: { after: 3, move: 'hookL', tellScale: 0.6 }
    },

    // ------------------------------------------------------------------ 7
    {
      id: 'yoon', order: 7, rank: '상무', name: '윤실적', animal: '여우', style: '고수형',
      build: 'slim', theme: 'exec', // 체형 · 배경
      human: { skin: 0xffe0c8, hair: 0x2a1e1a, hairStyle: 'bun', eyes: 'narrow', extras: ['glasses', 'lipstick', 'earrings'], glassesColor: 0x444a57,
        shirt: 0xffffff, jacket: 0x444a57, tie: null, pants: 0x444a57 }, // 사람 버전 외형
      hp: 340,
      introLine: '이번 분기 KPI는 너를 쓰러뜨리는 거야.',
      winLine: '실적… 미달…',
      loseLine: '숫자는 거짓말을 안 하지.',
      look: {
        fur: 0xf28c3f, face: 0xfff6ec, accent: 0x3b2a26, nose: 0x2a1e1a,
        shirt: 0xffffff, tie: 0xffcf4d, pants: 0x444a57, glove: 0x4dd0b0, jacket: 0x444a57,
        muzzle: 'snout', ears: 'pointy', eyes: 'bead', extras: ['glasses']
      },
      moves: moveSet([
        ['jab', 'jab', 0.55, 10, 0.75],
        ['hook', 'hook', 0.9, 17, 1.05],
        ['dhook', 'hook', 0.75, 17, 1.15, { delay: 0.45 }],
        ['feint', 'feint', 0.6]
      ]),
      comboTellMin: 0.4,
      idleRange: [0.5, 1.1],
      phases: [
        { minHp: 0.5, speed: 0.95, patterns: [
          [['jabL', 'jabR'], 2], [['feintL', 'hookR'], 2], [['feintR', 'jabR', 'hookL'], 2],
          [['dhookL'], 1.5], [['jabR', 'dhookR'], 1.5]
        ] },
        { minHp: 0, speed: 0.82, patterns: [
          [['jabL', 'jabR', 'feintL', 'hookL'], 2], [['feintR', 'feintL', 'hookR'], 2],
          [['jabR', 'jabL', 'dhookR'], 2], [['hookL', 'jabR', 'hookR'], 1.5]
        ] }
      ],
      annoyed: { after: 2, move: 'jabR', tellScale: 0.6 }
    },

    // ------------------------------------------------------------------ 8
    {
      id: 'jang', order: 8, rank: '사장', name: '장회장', animal: '사자', style: '최종 보스',
      build: 'fat', theme: 'ceo', // 체형 · 배경
      human: { skin: 0xf0c49e, hair: 0xf4f4f4, hairStyle: 'slick', eyes: 'dot', extras: ['beard', 'mustache', 'wrinkles', 'badge'],
        shirt: 0xffffff, jacket: 0x7d2d3a, tie: 0xffd34d, pants: 0x3a2a35 }, // 사람 버전 외형
      hp: 370, armor: 0.85,
      introLine: '이 회사는 내 왕국이다. 신입 따위가 감히!',
      winLine: '…자네… 사장실 열쇠는 책상 서랍에 있네…',
      loseLine: '역시 사장 자리는 아무나 앉는 게 아니야.',
      look: {
        fur: 0xf2c46d, face: 0xfbe6b8, accent: 0xc4682e, nose: 0x5a3020,
        shirt: 0xffffff, tie: 0xffd34d, pants: 0x3a2a35, glove: 0xffd34d, jacket: 0x7d2d3a,
        muzzle: 'bear', ears: 'round', eyes: 'bead', extras: ['mane', 'crown'], scale: 1.05
      },
      moves: moveSet([
        ['jab', 'jab', 0.6, 10, 0.85],
        ['djab', 'jab', 0.5, 10, 0.95, { delay: 0.4 }],
        ['hook', 'hook', 1.0, 20, 1.2],
        ['dhook', 'hook', 0.8, 20, 1.3, { delay: 0.5 }],
        ['feint', 'feint', 0.65]
      ]),
      comboTellMin: 0.4,
      idleRange: [0.6, 1.2],
      phases: [
        { minHp: 0.66, speed: 0.95, patterns: [
          [['jabL', 'jabR'], 2], [['hookL'], 1.5], [['hookR'], 1.5],
          [['feintL', 'hookR'], 1.5], [['djabR'], 1.5], [['jabL', 'jabR', 'jabL'], 1.5]
        ] },
        { minHp: 0.33, speed: 0.85, patterns: [
          [['hookL', 'hookR'], 2], [['feintR', 'jabL', 'hookR'], 2], [['dhookL'], 1.5],
          [['jabR', 'jabL', 'jabR', 'hookL'], 1.5], [['djabL', 'hookL'], 1.5]
        ] },
        { minHp: 0, speed: 0.75, patterns: [
          [['jabL', 'jabR', 'feintL', 'dhookR'], 2], [['hookL', 'hookR', 'hookL'], 2],
          [['feintR', 'feintL', 'hookL'], 1.5], [['djabR', 'jabL', 'dhookL'], 2],
          [['jabR', 'jabL', 'jabR', 'jabL', 'hookR'], 1.5]
        ] }
      ],
      annoyed: { after: 2, move: 'hookL', tellScale: 0.55 }
    }
  ];


  // 튜토리얼 상대: 인사팀 교육 담당 (스스로 공격하지 않고 tutorial.js 가 시킴)
  var TRAINER = {
    id: 'trainer', order: 0, rank: '인사팀', name: '오연수', animal: '판다', style: '교육 담당',
    build: 'normal', theme: 'training',
    hp: 9999,
    introLine: '자, 연수 시작합니다~',
    look: {
      fur: 0xffffff, face: 0xffffff, accent: 0x2b2b2b, nose: 0x2b2b2b,
      shirt: 0xeaf7f1, tie: 0x3fa784, pants: 0x5d6b8a, glove: 0x7fd0ff,
      muzzle: 'bear', ears: 'small', eyes: 'bead', patches: true, extras: ['cheeks']
    },
    human: { skin: 0xffe0c8, hair: 0x5a3b2a, hairStyle: 'ponytail', eyes: 'dot', extras: ['blush', 'lanyard'],
      shirt: 0xeaf7f1, jacket: 0x3fa784, tie: null, pants: 0x5d6b8a },
    moves: moveSet([
      ['jab', 'jab', 1.0, 6, 1.3],
      ['hook', 'hook', 1.5, 10, 2.0],
      ['feint', 'feint', 1.1]
    ]),
    idleRange: [999, 999],
    phases: [{ minHp: 0, speed: 1, patterns: [[['jabL'], 1]] }],
    annoyed: null
  };

  root.BOSSES = BOSSES;
  root.TRAINER = TRAINER;
  // 플레이어 직급: n번째 보스와 싸울 때의 내 직급
  root.PLAYER_RANKS = ['신입', '사원', '주임', '대리', '과장', '차장', '부장', '상무', '사장'];
  if (typeof module !== 'undefined') module.exports = { BOSSES: BOSSES, TRAINER: TRAINER };
})(typeof window !== 'undefined' ? window : globalThis);
