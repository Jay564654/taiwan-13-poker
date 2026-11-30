/**
 * 台灣十三支完整牌型判定、大小比較、倒水自動互換與計分引擎
 */
const config = require('./config');

// 頭墩牌型等級（3張）
const FRONT_RANK = {
  HIGH_CARD: 1,
  ONE_PAIR: 2,
  THREE_OF_A_KIND: 3
};

// 中墩與尾墩牌型等級（5張，含五枚）
const FIVE_RANK = {
  HIGH_CARD: 1,
  ONE_PAIR: 2,
  TWO_PAIR: 3,
  THREE_OF_A_KIND: 4,
  STRAIGHT: 5,
  FLUSH: 6,
  FULL_HOUSE: 7,
  FOUR_OF_A_KIND: 8,
  STRAIGHT_FLUSH: 9,
  FIVE_OF_A_KIND: 10
};

/**
 * 統計點數出現次數，回傳依「張數多寡 DESC -> 點數大小 DESC」排序的陣列
 */
function getRankGroups(cards) {
  const map = new Map();
  for (const c of cards) {
    map.set(c.rank, (map.get(c.rank) || 0) + 1);
  }
  const groups = [];
  for (const [rank, count] of map.entries()) {
    groups.push({ rank, count });
  }
  groups.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return b.rank - a.rank;
  });
  return groups;
}

/**
 * 判斷 5 張牌是否為順子，若是順子回傳最大特徵點數（A-2-3-4-5 回傳 5，10-J-Q-K-A 回傳 14），否則回傳 0
 */
function getStraightHigh(cards) {
  if (cards.length !== 5) return 0;
  const ranks = [...new Set(cards.map(c => c.rank))].sort((a, b) => a - b);
  if (ranks.length !== 5) return 0;

  // 一般順子
  if (ranks[4] - ranks[0] === 4) {
    return ranks[4];
  }
  // 最小順 A-2-3-4-5
  if (ranks[0] === 2 && ranks[1] === 3 && ranks[2] === 4 && ranks[3] === 5 && ranks[4] === 14) {
    return 5;
  }
  return 0;
}

/**
 * 評估頭墩（3張牌）
 */
function evaluateFront(cards) {
  if (!Array.isArray(cards) || cards.length !== 3) {
    throw new Error('頭墩必須恰好為 3 張牌');
  }
  const groups = getRankGroups(cards);

  if (groups[0].count === 3) {
    return {
      category: FRONT_RANK.THREE_OF_A_KIND,
      name: '三條',
      tiebreakers: [groups[0].rank]
    };
  }
  if (groups[0].count === 2) {
    return {
      category: FRONT_RANK.ONE_PAIR,
      name: '一對',
      tiebreakers: [groups[0].rank, groups[1].rank]
    };
  }
  return {
    category: FRONT_RANK.HIGH_CARD,
    name: '單張',
    tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
  };
}

/**
 * 評估中墩或尾墩（5張牌）
 */
function evaluateFive(cards) {
  if (!Array.isArray(cards) || cards.length !== 5) {
    throw new Error('中墩與尾墩必須恰好為 5 張牌');
  }
  const groups = getRankGroups(cards);
  const isFlush = cards.every(c => c.suit === cards[0].suit);
  const straightHigh = getStraightHigh(cards);
  const isStraight = straightHigh > 0;

  // 1. 五枚（5人/6人局重複牌）
  if (groups[0].count === 5) {
    return {
      category: FIVE_RANK.FIVE_OF_A_KIND,
      name: '五枚',
      tiebreakers: [groups[0].rank]
    };
  }

  // 2. 同花順
  if (isFlush && isStraight) {
    return {
      category: FIVE_RANK.STRAIGHT_FLUSH,
      name: '同花順',
      tiebreakers: [straightHigh]
    };
  }

  // 3. 鐵支（四條）
  if (groups[0].count === 4) {
    return {
      category: FIVE_RANK.FOUR_OF_A_KIND,
      name: '鐵支',
      tiebreakers: [groups[0].rank, groups[1].rank]
    };
  }

  // 4. 葫蘆
  if (groups[0].count === 3 && groups[1].count === 2) {
    return {
      category: FIVE_RANK.FULL_HOUSE,
      name: '葫蘆',
      tiebreakers: [groups[0].rank, groups[1].rank]
    };
  }

  // 5. 同花
  if (isFlush) {
    const sortedRanks = cards.map(c => c.rank).sort((a, b) => b - a);
    return {
      category: FIVE_RANK.FLUSH,
      name: '同花',
      tiebreakers: sortedRanks
    };
  }

  // 6. 順子
  if (isStraight) {
    return {
      category: FIVE_RANK.STRAIGHT,
      name: '順子',
      tiebreakers: [straightHigh]
    };
  }

  // 7. 三條
  if (groups[0].count === 3) {
    return {
      category: FIVE_RANK.THREE_OF_A_KIND,
      name: '三條',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
    };
  }

  // 8. 兩對
  if (groups[0].count === 2 && groups[1].count === 2) {
    return {
      category: FIVE_RANK.TWO_PAIR,
      name: '兩對',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
    };
  }

  // 9. 一對
  if (groups[0].count === 2) {
    return {
      category: FIVE_RANK.ONE_PAIR,
      name: '一對',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank, groups[3].rank]
    };
  }

  // 10. 單張（烏龍）
  return {
    category: FIVE_RANK.HIGH_CARD,
    name: '單張',
    tiebreakers: groups.map(g => g.rank)
  };
}

/**
 * 比較兩個已評估的同墩牌型大小
 * 回傳: 1 (handA 贏), -1 (handB 贏), 0 (平手)
 */
function compareEvaluated(evalA, evalB) {
  if (evalA.category !== evalB.category) {
    return evalA.category > evalB.category ? 1 : -1;
  }
  const len = Math.max(evalA.tiebreakers.length, evalB.tiebreakers.length);
  for (let i = 0; i < len; i++) {
    const valA = evalA.tiebreakers[i] || 0;
    const valB = evalB.tiebreakers[i] || 0;
    if (valA !== valB) {
      return valA > valB ? 1 : -1;
    }
  }
  return 0;
}

/**
 * 比較「頭墩(3張)」與「五張墩(中墩或尾墩)」的跨墩強度，用於檢查倒水
 * 將頭墩的三條、一對、單張對應到五張牌等級進行比較
 * 回傳: 1 (頭墩 > 五張墩，發生倒水), -1 (頭墩 < 五張墩), 0 (等強)
 */
function compareFrontVsFive(frontEval, fiveEval) {
  const mappedFrontCategory =
    frontEval.category === FRONT_RANK.THREE_OF_A_KIND ? FIVE_RANK.THREE_OF_A_KIND :
    frontEval.category === FRONT_RANK.ONE_PAIR ? FIVE_RANK.ONE_PAIR :
    FIVE_RANK.HIGH_CARD;

  if (mappedFrontCategory !== fiveEval.category) {
    return mappedFrontCategory > fiveEval.category ? 1 : -1;
  }
  const len = Math.max(frontEval.tiebreakers.length, fiveEval.tiebreakers.length);
  for (let i = 0; i < len; i++) {
    const valA = frontEval.tiebreakers[i] || 0;
    const valB = fiveEval.tiebreakers[i] || 0;
    if (valA !== valB) {
      return valA > valB ? 1 : -1;
    }
  }
  return 0;
}

/**
 * 【重要規則】倒水檢查與自動整墩互換
 * 規則：頭墩 ≤ 中墩 ≤ 尾墩
 * - 若頭墩 > 中墩，整墩互換頭墩與中墩（頭墩取原中墩最強3張或直接依張數規則整墩對調？
 *   注意：頭墩為3張、中墩為5張！若要整墩互換且維持「頭3張、中5張、尾5張」，
 *   中墩與尾墩皆為5張可直接整墩對調；
 *   若頭墩(3張)比中墩(5張)強（例如頭墩三條、中墩兩對/一對/單張），互換時必須保留頭3張、中5張的結構，
 *   將頭墩的牌型核心（例如三條或一對）與中墩的牌整組交換，確保絕不遺失、不重複且張數永遠為 3-5-5！）
 */
function resolveFoulsAndArrange(frontCards, middleCards, backCards) {
  let front = [...frontCards];
  let middle = [...middleCards];
  let back = [...backCards];
  const swapLogs = [];

  // 驗證總張數與唯一性
  const allIds = new Set([...front, ...middle, ...back].map(c => c.id));
  if (front.length !== 3 || middle.length !== 5 || back.length !== 5 || allIds.size !== 13) {
    throw new Error('牌墩張數錯誤或卡片重複，必須為 3-5-5 共 13 張獨立卡牌');
  }

  let changed = true;
  let safetyCounter = 0;

  while (changed && safetyCounter < 10) {
    changed = false;
    safetyCounter++;

    const evalF = evaluateFront(front);
    const evalM = evaluateFive(middle);
    const evalB = evaluateFive(back);

    // 1. 檢查中墩是否比尾墩強（中墩 > 尾墩）-> 兩者皆為5張，直接整墩互換
    if (compareEvaluated(evalM, evalB) > 0) {
      const temp = middle;
      middle = back;
      back = temp;
      swapLogs.push(`中墩(${evalM.name})強於尾墩(${evalB.name})，自動整墩互換中墩與尾墩`);
      changed = true;
      continue;
    }

    // 2. 檢查頭墩是否比中墩強（頭墩 > 中墩）
    if (compareFrontVsFive(evalF, evalM) > 0) {
      // 頭墩(3張)與中墩(5張)互換：為維持頭3張、中5張不變，將頭墩整組移入中墩，並從原中墩選出不破壞高牌型結構的3張移至頭墩
      const combined = [...front, ...middle]; // 共8張牌
      // 找出能讓中墩(5張) >= 頭墩(3張)的最佳 3+5 分配（優先保留原頭墩組合在中墩）
      const bestSplit = findValidFrontMiddleSplit(front, middle, combined);
      front = bestSplit.front;
      middle = bestSplit.middle;
      swapLogs.push(`頭墩(${evalF.name})強於中墩(${evalM.name})，自動互換頭墩與中墩`);
      changed = true;
      continue;
    }
  }

  // 最終驗證確保無遺失或重複
  const finalIds = new Set([...front, ...middle, ...back].map(c => c.id));
  if (front.length !== 3 || middle.length !== 5 || back.length !== 5 || finalIds.size !== 13) {
    throw new Error('自動互換後牌組完整性驗證失敗');
  }

  return {
    front,
    middle,
    back,
    frontEval: evaluateFront(front),
    middleEval: evaluateFive(middle),
    backEval: evaluateFive(back),
    wasSwapped: swapLogs.length > 0,
    swapLogs
  };
}

/**
 * 輔助函式：當頭墩(3張)強於中墩(5張)時，進行整組互換並維持頭3張、中5張
 * 策略：將原頭墩3張完整放入新中墩，再從原中墩5張挑出2張搭配（優先挑單張以免拆散原中墩對子），
 * 剩下的3張原中墩牌組成新頭墩。若仍倒水則窮舉 C(8,3)=56 種組合確保 100% 符合頭墩 ≤ 中墩。
 */
function findValidFrontMiddleSplit(oldFront, oldMiddle, combined8) {
  // 優先嘗試：保留 oldFront 3張在中墩，從 oldMiddle 選 3 張作為新頭墩
  const groupsM = getRankGroups(oldMiddle);
  // 依照出現次數少（單張優先）排在前面作為新頭墩候選
  const sortedMiddle = [...oldMiddle].sort((a, b) => {
    const countA = groupsM.find(g => g.rank === a.rank).count;
    const countB = groupsM.find(g => g.rank === b.rank).count;
    if (countA !== countB) return countA - countB;
    return a.rank - b.rank;
  });

  const candidateFront = sortedMiddle.slice(0, 3);
  const candidateMiddle = [...oldFront, ...sortedMiddle.slice(3, 5)];
  if (compareFrontVsFive(evaluateFront(candidateFront), evaluateFive(candidateMiddle)) <= 0) {
    return { front: candidateFront, middle: candidateMiddle };
  }

  // 若特殊情況仍不滿足，從 8 張牌中窮舉所有 C(8,3)=56 種分法，選出合法且中墩最強的組合
  let bestPair = null;
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 7; j++) {
      for (let k = j + 1; k < 8; k++) {
        const f = [combined8[i], combined8[j], combined8[k]];
        const m = combined8.filter((_, idx) => idx !== i && idx !== j && idx !== k);
        const ef = evaluateFront(f);
        const em = evaluateFive(m);
        if (compareFrontVsFive(ef, em) <= 0) {
          if (!bestPair || compareEvaluated(em, bestPair.em) > 0) {
            bestPair = { front: f, middle: m, em };
          }
        }
      }
    }
  }
  return bestPair ? { front: bestPair.front, middle: bestPair.middle } : { front: candidateFront, middle: candidateMiddle };
}

/**
 * 計算單一玩家的特殊牌型加柱（獨立計算，不混入一般墩位輸贏）
 */
function evaluateSpecialBonuses(frontEval, middleEval, backEval) {
  const bonusCfg = config.SPECIAL_HAND_BONUS;
  const items = [];
  let totalBonus = 0;

  // 頭墩三條 +1 柱
  if (frontEval.category === FRONT_RANK.THREE_OF_A_KIND && bonusCfg.FRONT_THREE_OF_A_KIND > 0) {
    items.push({ label: '頭墩三條', points: bonusCfg.FRONT_THREE_OF_A_KIND });
    totalBonus += bonusCfg.FRONT_THREE_OF_A_KIND;
  }

  // 中墩特殊牌型
  if (middleEval.category === FIVE_RANK.STRAIGHT_FLUSH && bonusCfg.MIDDLE_STRAIGHT_FLUSH > 0) {
    items.push({ label: '中墩同花順', points: bonusCfg.MIDDLE_STRAIGHT_FLUSH });
    totalBonus += bonusCfg.MIDDLE_STRAIGHT_FLUSH;
  } else if (middleEval.category === FIVE_RANK.FOUR_OF_A_KIND && bonusCfg.MIDDLE_FOUR_OF_A_KIND > 0) {
    items.push({ label: '中墩鐵支', points: bonusCfg.MIDDLE_FOUR_OF_A_KIND });
    totalBonus += bonusCfg.MIDDLE_FOUR_OF_A_KIND;
  } else if (middleEval.category === FIVE_RANK.FIVE_OF_A_KIND && bonusCfg.MIDDLE_FIVE_OF_A_KIND > 0) {
    items.push({ label: '中墩五枚', points: bonusCfg.MIDDLE_FIVE_OF_A_KIND });
    totalBonus += bonusCfg.MIDDLE_FIVE_OF_A_KIND;
  }

  // 尾墩特殊牌型
  if (backEval.category === FIVE_RANK.STRAIGHT_FLUSH && bonusCfg.BACK_STRAIGHT_FLUSH > 0) {
    items.push({ label: '尾墩同花順', points: bonusCfg.BACK_STRAIGHT_FLUSH });
    totalBonus += bonusCfg.BACK_STRAIGHT_FLUSH;
  } else if (backEval.category === FIVE_RANK.FOUR_OF_A_KIND && bonusCfg.BACK_FOUR_OF_A_KIND > 0) {
    items.push({ label: '尾墩鐵支', points: bonusCfg.BACK_FOUR_OF_A_KIND });
    totalBonus += bonusCfg.BACK_FOUR_OF_A_KIND;
  } else if (backEval.category === FIVE_RANK.FIVE_OF_A_KIND && bonusCfg.BACK_FIVE_OF_A_KIND > 0) {
    items.push({ label: '尾墩五枚', points: bonusCfg.BACK_FIVE_OF_A_KIND });
    totalBonus += bonusCfg.BACK_FIVE_OF_A_KIND;
  }

  return { items, totalBonus };
}

/**
 * 彩金判定模組（僅 3 人及 4 人局啟用，規則完全讀取 config.JACKPOT_RULE）
 */
function evaluateJackpot(playerCount, arrangedHand, jackpotCard) {
  const jpCfg = config.JACKPOT_RULE;
  if (!jpCfg.ENABLED_PLAYER_COUNTS.includes(playerCount)) {
    return { active: false, hits: [], totalPoints: 0 };
  }

  const hits = [];
  let totalPoints = 0;
  const allCards = [...arrangedHand.front, ...arrangedHand.middle, ...arrangedHand.back];
  const hasJackpotRank = jackpotCard ? allCards.some(c => c.rank === jackpotCard.rank) : false;

  // 1. 彩金衝三（頭墩三條）
  const pFrontTrips = jpCfg.PATTERNS.JACKPOT_FRONT_TRIPS;
  if (pFrontTrips.enabled && pFrontTrips.bonusPoints > 0) {
    const condMatch = !pFrontTrips.requireMatchJackpotCard || (jackpotCard && arrangedHand.front.some(c => c.rank === jackpotCard.rank));
    if (arrangedHand.frontEval.category === FRONT_RANK.THREE_OF_A_KIND && condMatch) {
      hits.push({ name: pFrontTrips.name, points: pFrontTrips.bonusPoints });
      totalPoints += pFrontTrips.bonusPoints;
    }
  }

  // 2. 彩金三條（中墩或尾墩三條）
  const pTrips = jpCfg.PATTERNS.JACKPOT_TRIPS;
  if (pTrips.enabled && pTrips.bonusPoints > 0) {
    const hasTrips = arrangedHand.middleEval.category === FIVE_RANK.THREE_OF_A_KIND || arrangedHand.backEval.category === FIVE_RANK.THREE_OF_A_KIND;
    const condMatch = !pTrips.requireMatchJackpotCard || hasJackpotRank;
    if (hasTrips && condMatch) {
      hits.push({ name: pTrips.name, points: pTrips.bonusPoints });
      totalPoints += pTrips.bonusPoints;
    }
  }

  // 3. 彩金葫蘆
  const pFullHouse = jpCfg.PATTERNS.JACKPOT_FULL_HOUSE;
  if (pFullHouse.enabled && pFullHouse.bonusPoints > 0) {
    const hasFH = arrangedHand.middleEval.category === FIVE_RANK.FULL_HOUSE || arrangedHand.backEval.category === FIVE_RANK.FULL_HOUSE;
    const condMatch = !pFullHouse.requireMatchJackpotCard || hasJackpotRank;
    if (hasFH && condMatch) {
      hits.push({ name: pFullHouse.name, points: pFullHouse.bonusPoints });
      totalPoints += pFullHouse.bonusPoints;
    }
  }

  // 4. 彩金五虎將（例如五張公牌 J/Q/K 等自訂組合）
  const pFiveTigers = jpCfg.PATTERNS.JACKPOT_FIVE_TIGERS;
  if (pFiveTigers.enabled && pFiveTigers.bonusPoints > 0) {
    const frontFace = arrangedHand.front.every(c => c.rank >= 11 && c.rank <= 13);
    const midFace = arrangedHand.middle.every(c => c.rank >= 11 && c.rank <= 13);
    const backFace = arrangedHand.back.every(c => c.rank >= 11 && c.rank <= 13);
    if (frontFace || midFace || backFace) {
      hits.push({ name: pFiveTigers.name, points: pFiveTigers.bonusPoints });
      totalPoints += pFiveTigers.bonusPoints;
    }
  }

  return { active: true, hits, totalPoints };
}

/**
 * 完整一局結算計算
 * @param {Array} players [{ id, nickname, arrangedHand }]
 * @param {Object|null} jackpotCard 彩金牌（3~4人局才有）
 */
function calculateRoundScores(players, jackpotCard = null) {
  const n = players.length;
  const results = {};

  players.forEach(p => {
    results[p.id] = {
      playerId: p.id,
      nickname: p.nickname,
      arrangedHand: p.arrangedHand,
      // 各項獨立計分明細
      laneDetails: [],       // 對每位對手的頭、中、尾勝負
      baseLaneScore: 0,      // 1. 一般墩位輸贏柱數
      specialBonusScore: 0,  // 2. 特殊牌型加柱（獨立計算）
      specialBonusItems: [],
      homeRunScore: 0,       // 3. 全壘打獎勵柱數（獨立計算）
      isHomeRunWinner: false,
      shootScore: 0,         // 4. 打槍獎勵柱數（獨立於全壘打）
      shootTargets: [],
      jackpotScore: 0,       // 5. 彩金獎勵柱數（3~4人局專屬）
      jackpotHits: [],
      roundTotalScore: 0     // 本局總得分
    };
  });

  // 記錄每位玩家對其他每位玩家的三墩勝負結果：winsMatrix[A][B] = { front, middle, back }
  const winsMatrix = {};
  players.forEach(p => { winsMatrix[p.id] = {}; });

  // 兩兩比較頭、中、尾三墩（一般輸贏：每贏一墩 +1 柱，輸一墩 -1 柱，平手 0 柱）
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const pA = players[i];
      const pB = players[j];

      const fRes = compareEvaluated(pA.arrangedHand.frontEval, pB.arrangedHand.frontEval);
      const mRes = compareEvaluated(pA.arrangedHand.middleEval, pB.arrangedHand.middleEval);
      const bRes = compareEvaluated(pA.arrangedHand.backEval, pB.arrangedHand.backEval);

      winsMatrix[pA.id][pB.id] = { front: fRes, middle: mRes, back: bRes };
      winsMatrix[pB.id][pA.id] = { front: -fRes, middle: -mRes, back: -bRes };

      const pairDeltaA = fRes + mRes + bRes;
      results[pA.id].baseLaneScore += pairDeltaA;
      results[pB.id].baseLaneScore -= pairDeltaA;

      results[pA.id].laneDetails.push({
        opponentId: pB.id,
        opponentName: pB.nickname,
        front: fRes,
        middle: mRes,
        back: bRes,
        net: pairDeltaA
      });

      results[pB.id].laneDetails.push({
        opponentId: pA.id,
        opponentName: pA.nickname,
        front: -fRes,
        middle: -mRes,
        back: -bRes,
        net: -pairDeltaA
      });
    }
  }

  // 計算特殊牌型加柱（獨立計算，由其他玩家每人支付該特殊牌型柱數，或直接計入獎池柱數）
  // 註：台灣十三支標準算柱為「每人向持有特殊牌型者支付該柱數」，確保全桌零和平衡
  players.forEach(p => {
    const sp = evaluateSpecialBonuses(
      p.arrangedHand.frontEval,
      p.arrangedHand.middleEval,
      p.arrangedHand.backEval
    );
    results[p.id].specialBonusItems = sp.items;
    if (sp.totalBonus > 0) {
      const othersCount = n - 1;
      results[p.id].specialBonusScore += sp.totalBonus * othersCount;
      players.forEach(other => {
        if (other.id !== p.id) {
          results[other.id].specialBonusScore -= sp.totalBonus;
        }
      });
    }
  });

  // 計算全壘打規則（某位玩家的頭、中、尾三墩都分別贏過其他所有玩家的對應墩位）
  const homeRunWinners = new Set();
  if (config.HOME_RUN.ENABLED && n >= 3) {
    players.forEach(p => {
      const beatAllOpponents = players.every(other => {
        if (other.id === p.id) return true;
        const m = winsMatrix[p.id][other.id];
        return m.front === 1 && m.middle === 1 && m.back === 1;
      });

      if (beatAllOpponents) {
        homeRunWinners.add(p.id);
        results[p.id].isHomeRunWinner = true;
        const bonusPerLoser = config.HOME_RUN.BONUS_PER_LOSER;
        results[p.id].homeRunScore += bonusPerLoser * (n - 1);
        players.forEach(other => {
          if (other.id !== p.id) {
            results[other.id].homeRunScore -= bonusPerLoser;
          }
        });
      }
    });
  }

  // 【獨立模組】打槍規則（僅在 config.SHOOT_RULE.ENABLED = true 時觸發）
  if (config.SHOOT_RULE.ENABLED) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const shooter = players[i];
        const target = players[j];
        if (config.SHOOT_RULE.EXCLUDE_WHEN_HOMERUN && homeRunWinners.has(shooter.id)) {
          continue;
        }
        const m = winsMatrix[shooter.id][target.id];
        if (m.front === 1 && m.middle === 1 && m.back === 1) {
          results[shooter.id].shootTargets.push(target.nickname);
          if (config.SHOOT_RULE.MODE === 'FIXED_BONUS' && config.SHOOT_RULE.BONUS_POINTS > 0) {
            results[shooter.id].shootScore += config.SHOOT_RULE.BONUS_POINTS;
            results[target.id].shootScore -= config.SHOOT_RULE.BONUS_POINTS;
          }
        }
      }
    }
  }

  // 【獨立模組】彩金系統（僅 3 人及 4 人局開啟）
  players.forEach(p => {
    const jp = evaluateJackpot(n, p.arrangedHand, jackpotCard);
    results[p.id].jackpotHits = jp.hits;
    if (jp.active && jp.totalPoints > 0) {
      results[p.id].jackpotScore += jp.totalPoints * (n - 1);
      players.forEach(other => {
        if (other.id !== p.id) {
          results[other.id].jackpotScore -= jp.totalPoints;
        }
      });
    }
  });

  // 彙總每位玩家本局總得分
  Object.values(results).forEach(r => {
    r.roundTotalScore =
      r.baseLaneScore +
      r.specialBonusScore +
      r.homeRunScore +
      r.shootScore +
      r.jackpotScore;
  });

  return Object.values(results);
}

/**
 * 產生一組預設不倒水的智慧理牌建議（供新手快速理牌或斷線超時自動出牌使用）
 */
function autoArrangeCards(cards13) {
  // 依點數大到小排序
  const sorted = [...cards13].sort((a, b) => b.rank - a.rank);
  // 簡單將最大的放尾墩、次大放中墩、最小放頭墩，並經過 resolveFoulsAndArrange 確保絕不倒水
  const rawBack = sorted.slice(0, 5);
  const rawMiddle = sorted.slice(5, 10);
  const rawFront = sorted.slice(10, 13);
  return resolveFoulsAndArrange(rawFront, rawMiddle, rawBack);
}

module.exports = {
  FRONT_RANK,
  FIVE_RANK,
  evaluateFront,
  evaluateFive,
  compareEvaluated,
  compareFrontVsFive,
  resolveFoulsAndArrange,
  evaluateSpecialBonuses,
  evaluateJackpot,
  calculateRoundScores,
  autoArrangeCards
};
