/* =========================================================================
 * storage.js — 진행 상황 저장 (브라우저 LocalStorage)
 * -------------------------------------------------------------------------
 * 서버 없이 사용자의 브라우저에만 저장됩니다.
 * 사파리 개인정보 보호 모드 등에서 저장이 막혀도 게임은 그대로 돌아가도록
 * 모든 읽기/쓰기를 try/catch 로 감쌌습니다.
 * ========================================================================= */
(function (root) {
  'use strict';

  var KEY = 'toesa-punch.save.v1';

  function blank() {
    return {
      version: 1,
      cleared: [],   // 클리어한 보스 id 목록 (명패)
      bosses: {},    // id → { attempts, wins, koWins, bestTime }
      settings: { sound: true, hints: false, unlockAll: true, god: false }
    };
  }

  function load() {
    try {
      var raw = root.localStorage.getItem(KEY);
      if (!raw) return blank();
      var data = JSON.parse(raw);
      var base = blank();
      // 빠진 항목은 기본값으로 채움
      data.cleared = data.cleared || base.cleared;
      data.bosses = data.bosses || base.bosses;
      data.settings = Object.assign(base.settings, data.settings || {});
      return data;
    } catch (e) {
      return blank();
    }
  }

  function save(data) {
    try { root.localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 저장 불가 환경 */ }
  }

  function bossRecord(data, id) {
    if (!data.bosses[id]) data.bosses[id] = { attempts: 0, wins: 0, koWins: 0, bestTime: null };
    return data.bosses[id];
  }

  var Storage = {
    data: load(),

    /** 도전 시작 시 호출 */
    recordAttempt: function (bossId) {
      bossRecord(this.data, bossId).attempts++;
      save(this.data);
    },

    /** 경기 결과 기록. 최단 기록이면 true 반환 */
    recordResult: function (bossId, result) {
      var rec = bossRecord(this.data, bossId);
      var isBest = false;
      if (result.outcome === 'win') {
        rec.wins++;
        if (result.by === 'ko') rec.koWins++;
        if (rec.bestTime == null || result.time < rec.bestTime) {
          rec.bestTime = result.time;
          isBest = true;
        }
        if (this.data.cleared.indexOf(bossId) < 0) this.data.cleared.push(bossId);
      }
      save(this.data);
      return isBest;
    },

    get: function (bossId) { return bossRecord(this.data, bossId); },
    isCleared: function (bossId) { return this.data.cleared.indexOf(bossId) >= 0; },

    setSetting: function (k, v) { this.data.settings[k] = v; save(this.data); },
    getSetting: function (k) { return this.data.settings[k]; },

    reset: function () { this.data = blank(); save(this.data); }
  };

  root.Storage = Storage;
})(window);
