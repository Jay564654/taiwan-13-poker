/**
 * 台灣十三支規則與加柱設定檔
 * 所有未定案規則（打槍、彩金）與加柱數值皆集中於此，可隨時修改並立即套用。
 */
module.exports = {
  // 基本遊戲設定
  MIN_PLAYERS: 3,
  MAX_PLAYERS: 6,
  DISCONNECT_GRACE_PERIOD_MS: 180000, // 斷線重連保留時間 (3分鐘)

  // 特殊牌型加柱設定（獨立計算，不混入一般墩位輸贏）
  SPECIAL_HAND_BONUS: {
    FRONT_THREE_OF_A_KIND: 1,    // 頭墩三條 +1 柱
    MIDDLE_STRAIGHT_FLUSH: 2,    // 中墩同花順 +2 柱
    MIDDLE_FOUR_OF_A_KIND: 2,    // 中墩鐵支 +2 柱
    MIDDLE_FIVE_OF_A_KIND: 2,    // 中墩五枚 +2 柱
    BACK_STRAIGHT_FLUSH: 1,      // 尾墩同花順 +1 柱
    BACK_FOUR_OF_A_KIND: 1,        // 尾墩鐵支 +1 柱
    BACK_FIVE_OF_A_KIND: 1         // 尾墩五枚 +1 柱
  },

  // 全壘打規則設定（贏過場上所有其他玩家的頭、中、尾三墩）
  HOME_RUN: {
    ENABLED: true,
    BONUS_PER_LOSER: 4 // 每位輸家支付 4 柱（例如4人桌贏其他3人，共得 12 柱）
  },

  // 【可調整預留設定】打槍規則（獨立於全壘打計算，目前預設關閉或基礎模式，待確認後修改）
  SHOOT_RULE: {
    ENABLED: false,        // 設為 true 即可啟用打槍計分
    MODE: 'FIXED_BONUS',   // 'FIXED_BONUS' (固定加柱) 或 'MULTIPLIER' (倍率翻倍)
    BONUS_POINTS: 0,       // 單一玩家三墩全贏另一玩家時額外加柱數（待確認）
    MULTIPLIER: 1,         // 若為倍率模式時的乘數（待確認）
    EXCLUDE_WHEN_HOMERUN: true // 若已達成全壘打，是否不重複計算單挑打槍
  },

  // 【可調整預留設定】彩金系統（僅 3 人與 4 人桌自動開啟，5～6 人桌自動關閉）
  JACKPOT_RULE: {
    ENABLED_PLAYER_COUNTS: [3, 4], // 僅限 3 人及 4 人局開啟
    DRAW_BONUS_CARD: true,         // 發牌後從牌堆抽出一張「彩金牌」作為判定基準（可依實際規則調整）
    // 以下四種彩金牌型皆為獨立設定，可自訂啟用狀態、觸發條件與獲得柱數
    PATTERNS: {
      JACKPOT_FRONT_TRIPS: {
        name: '彩金衝三',
        enabled: false,       // 待確認規則後設為 true
        bonusPoints: 0,       // 獲得柱數（待確認）
        requireMatchJackpotCard: true // 是否需包含彩金牌點數/花色
      },
      JACKPOT_TRIPS: {
        name: '彩金三條',
        enabled: false,
        bonusPoints: 0,
        requireMatchJackpotCard: true
      },
      JACKPOT_FULL_HOUSE: {
        name: '彩金葫蘆',
        enabled: false,
        bonusPoints: 0,
        requireMatchJackpotCard: true
      },
      JACKPOT_FIVE_TIGERS: {
        name: '彩金五虎將',
        enabled: false,
        bonusPoints: 0,
        requireMatchJackpotCard: false // 例如五張公牌(J/Q/K)或特定組合，待確認
      }
    }
  }
};
