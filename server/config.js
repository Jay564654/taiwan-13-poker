/**
 * 台灣十三支（蒼龍彩金／打槍制）規則與加柱設定檔
 */
module.exports = {
  MIN_PLAYERS: 3,
  MAX_PLAYERS: 6,
  DISCONNECT_GRACE_PERIOD_MS: 180000, // 斷線重連保留時間 (3分鐘)

  // 指定墩贏某家且滿足牌型時的額外加柱（贏幾家就乘以幾個人）
  MONSTER_BONUS: {
    front: {
      THREE_OF_A_KIND: 1,         // 頭墩衝三 +1
      JACKPOT_THREE_OF_A_KIND: 2  // 頭墩彩金衝三 +2
    },
    middle: {
      JACKPOT_THREE_OF_A_KIND: 1, // 中墩彩金三條 +1
      JACKPOT_FULL_HOUSE: 2,      // 中墩彩金葫蘆 +2
      FOUR_OF_A_KIND: 2,          // 中墩鐵支 +2
      STRAIGHT_FLUSH: 2,          // 中墩同花順 +2
      JACKPOT_FIVE_TIGERS: 5,     // 中墩彩金五虎將 +5
      FIVE_OF_A_KIND: 10          // 中墩五枚 +10
    },
    back: {
      JACKPOT_THREE_OF_A_KIND: 1, // 尾墩彩金三條 +1
      JACKPOT_FULL_HOUSE: 1,      // 尾墩彩金葫蘆 +1
      FOUR_OF_A_KIND: 1,          // 尾墩鐵支 +1
      STRAIGHT_FLUSH: 1,          // 尾墩同花順 +1
      JACKPOT_FIVE_TIGERS: 5,     // 尾墩彩金五虎將 +5
      FIVE_OF_A_KIND: 5           // 尾墩五枚 +5
    }
  }
};
