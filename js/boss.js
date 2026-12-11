/* =========================================================================
 * boss.js — 보스 데이터와 공격 패턴
 * -------------------------------------------------------------------------
 * 보스를 추가하거나 난이도를 바꾸고 싶으면 이 파일만 고치면 됩니다.
 *
 * [공격(move) 항목 설명]
 *   kind    : 'jab'(잽) | 'hook'(훅) | 'feint'(페이크)
 *   side    : 'L' | 'R'  — 화면 기준으로 주먹이 날아오는 쪽
 *             · 잽  → 좌우 어느 쪽으로 피해도 됨, 가드하면 데미지 0
 *             · 훅  → 반드시 '반대쪽'으로 피해야 함 (왼쪽 훅 → 오른쪽 회피)
 *                     가드하면 데미지 40%만 받음
 *             · 페이크 → 예고만 하고 때리지 않음. 먼저 피하면 손해
 *   tell    : 공격 예고 시간(초). 길수록 쉬움
 *   dmg     : 플레이어가 맞았을 때 데미지
 *   recover : 공격을 피했을 때 보스가 보이는 빈틈 시간(초)
 *
 * [패턴(pattern)]
 *   [ [공격 순서 배열], 가중치 ]  — 가중치가 클수록 자주 나옴
 *   공격이 여러 개면 '콤보'. 콤보는 마지막 공격을 피했을 때만 빈틈이 생깁니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var BOSSES = [
    {
      id: 'kim',
      order: 1,
      rank: '사원',
      name: '김대충',
      animal: '나무늘보',
      style: '기본형',
      hp: 140,
      introLine: '승진? 그거 대충 하면 되는 거 아냐~?',
      winLine: '에이… 대충 했는데 졌네…',   // 플레이어가 이겼을 때 보스 대사
      loseLine: '봐, 대충 해도 되잖아~',      // 플레이어가 졌을 때 보스 대사
      // 3D 모델 색상 (renderer.js 에서 사용)
      look: {
        fur: 0xc9a27e, face: 0xf4e4c9, patch: 0x7b5b40, nose: 0x4a3426,
        shirt: 0xfdfcf7, tie: 0x8fc1e3, pants: 0x6e7f99, glove: 0xff7b72
      },
      moves: {
        jabL:   { kind: 'jab',   side: 'L', tell: 0.85, dmg: 8,  recover: 0.95 },
        jabR:   { kind: 'jab',   side: 'R', tell: 0.85, dmg: 8,  recover: 0.95 },
        hookL:  { kind: 'hook',  side: 'L', tell: 1.2,  dmg: 15, recover: 1.25 },
        hookR:  { kind: 'hook',  side: 'R', tell: 1.2,  dmg: 15, recover: 1.25 },
        feintL: { kind: 'feint', side: 'L', tell: 0.75 },
        feintR: { kind: 'feint', side: 'R', tell: 0.75 }
      },
      // 공격 사이 대기 시간 범위(초)
      idleRange: [0.9, 1.7],
      // 체력 비율에 따라 패턴이 바뀝니다 (위에서부터 검사)
      phases: [
        {
          minHp: 0.5, // 체력 50% 이상일 때
          speed: 1.0, // 예고 시간 배율 (작을수록 빠름)
          patterns: [
            [['jabL'], 3], [['jabR'], 3],
            [['hookL'], 2], [['hookR'], 2]
          ]
        },
        {
          minHp: 0, // 체력 50% 미만: 조금 빨라지고 콤보·페이크 사용
          speed: 0.85,
          patterns: [
            [['jabL'], 2], [['jabR'], 2],
            [['hookL'], 2], [['hookR'], 2],
            [['jabL', 'jabR', 'hookL'], 2],   // 콤보: 잽-잽-훅
            [['jabR', 'hookR'], 1.5],         // 콤보: 잽-훅
            [['feintL', 'jabR'], 1.2],        // 페이크 후 잽
            [['feintR', 'hookL'], 1.2]        // 페이크 후 훅
          ]
        }
      ],
      // 가드 중인 보스를 연타하면 짜증 내며 빠른 잽으로 응징 (연타 방지)
      annoyed: { after: 3, move: 'jabR', tellScale: 0.5 },
      // 튜토리얼 힌트: 처음 몇 번은 어디를 눌러야 하는지 표시
      hints: 4
    }
  ];

  // 조직도에 보여 줄 나머지 보스 (3단계에서 구현 예정)
  var UPCOMING = [
    { id: 'park',   order: 2, rank: '주임', name: '박잔소리', style: '속공형' },
    { id: 'lee',    order: 3, rank: '대리', name: '이눈치',   style: '페이크형' },
    { id: 'choi',   order: 4, rank: '과장', name: '최꼰대',   style: '파워형' },
    { id: 'jung',   order: 5, rank: '차장', name: '정야근',   style: '기술형' },
    { id: 'kang',   order: 6, rank: '부장', name: '강철밥통', style: '맷집형' },
    { id: 'yoon',   order: 7, rank: '상무', name: '윤실적',   style: '고수형' },
    { id: 'jang',   order: 8, rank: '사장', name: '장회장',   style: '최종 보스' }
  ];

  root.BOSSES = BOSSES;
  root.UPCOMING_BOSSES = UPCOMING;
  if (typeof module !== 'undefined') module.exports = { BOSSES: BOSSES, UPCOMING_BOSSES: UPCOMING };
})(typeof window !== 'undefined' ? window : globalThis);
