/**
 * 台灣十三支（蒼龍彩金／打槍制）完整牌型判定、大小比較、倒水自動互換與計分引擎
 * 牌型大小順序：
 * 五枚 > 同花順 > 彩金五虎將 > 鐵支 > 彩金葫蘆 > 葫蘆 > 對子同花 > 同花 > 順子 > 彩金三條 > 三條 > 兩對 > 一對 > 單張(烏龍)
 * 點數大小：A(14) 最大，2(2) 最小；同牌型只比點數不比花色（平手為 0）。
 */
const config = require('./config');

// 頭墩牌型等級（3張）
const FRONT_RANK = {
  HIGH_CARD: 1,
  ONE_PAIR: 2,
  THREE_OF_A_KIND: 3,
  JACKPOT_THREE_OF_A_KIND: 4 // 彩金衝三（3張彩金）
};

// 中墩與尾墩牌型等級（5張）
const FIVE_RANK = {
  HIGH_CARD: 1,               // 單張(烏龍)
  ONE_PAIR: 2,                // 一對
  TWO_PAIR: 3,                // 兩對
  THREE_OF_A_KIND: 4,         // 三條
  JACKPOT_THREE_OF_A_KIND: 5, // 彩金三條（3張彩金 + 2雜牌）
  STRAIGHT: 6,                // 順子
  FLUSH: 7,                   // 同花
  PAIR_FLUSH: 8,              // 對子同花（同花且含至少一對同點同花色牌）
  FULL_HOUSE: 9,              // 葫蘆
  JACKPOT_FULL_HOUSE: 10,     // 彩金葫蘆（3張彩金 + 1對）
  FOUR_OF_A_KIND: 11,         // 鐵支
  JACKPOT_FIVE_TIGERS: 12,    // 彩金五虎將（4張彩金 + 1雜牌）
  STRAIGHT_FLUSH: 13,         // 同花順
  FIVE_OF_A_KIND: 14          // 五枚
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
 * 判斷同花牌組中是否包含「兩張相同點數與花色的牌」（對子同花）
 */
function hasSameSuitPair(cards) {
  const seen = new Set();
  for (const c of cards) {
    const key = `${c.suit}_${c.rank}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/**
 * 評估頭墩（3張牌）
 * @param {Array} cards
 * @param {number|null} jackpotRank 本局彩金牌點數（無彩金則為 null）
 */
function evaluateFront(cards, jackpotRank = null) {
  if (!Array.isArray(cards) || cards.length !== 3) {
    throw new Error('頭墩必須恰好為 3 張牌');
  }
  const groups = getRankGroups(cards);

  if (groups[0].count === 3) {
    const isJackpot = jackpotRank !== null && groups[0].rank === jackpotRank;
    return {
      category: isJackpot ? FRONT_RANK.JACKPOT_THREE_OF_A_KIND : FRONT_RANK.THREE_OF_A_KIND,
      code: isJackpot ? 'JACKPOT_THREE_OF_A_KIND' : 'THREE_OF_A_KIND',
      name: isJackpot ? '彩金衝三' : '衝三',
      tiebreakers: [groups[0].rank]
    };
  }
  if (groups[0].count === 2) {
    return {
      category: FRONT_RANK.ONE_PAIR,
      code: 'ONE_PAIR',
      name: '一對',
      tiebreakers: [groups[0].rank, groups[1].rank]
    };
  }
  return {
    category: FRONT_RANK.HIGH_CARD,
    code: 'HIGH_CARD',
    name: '單張',
    tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
  };
}

/**
 * 評估中墩或尾墩（5張牌）
 * @param {Array} cards
 * @param {number|null} jackpotRank 本局彩金牌點數（無彩金則為 null）
 */
function evaluateFive(cards, jackpotRank = null) {
  if (!Array.isArray(cards) || cards.length !== 5) {
    throw new Error('中墩與尾墩必須恰好為 5 張牌');
  }
  const groups = getRankGroups(cards);
  const isFlush = cards.every(c => c.suit === cards[0].suit);
  const straightHigh = getStraightHigh(cards);
  const isStraight = straightHigh > 0;

  // 1. 五枚（五張點數相同的牌）
  if (groups[0].count === 5) {
    return {
      category: FIVE_RANK.FIVE_OF_A_KIND,
      code: 'FIVE_OF_A_KIND',
      name: '五枚',
      tiebreakers: [groups[0].rank]
    };
  }

  // 2. 同花順（相同花色的順子）
  if (isFlush && isStraight) {
    return {
      category: FIVE_RANK.STRAIGHT_FLUSH,
      code: 'STRAIGHT_FLUSH',
      name: '同花順',
      tiebreakers: [straightHigh]
    };
  }

  // 3. 彩金五虎將（四張彩金牌配上一張雜牌） & 4. 鐵支
  if (groups[0].count === 4) {
    const isJackpot = jackpotRank !== null && groups[0].rank === jackpotRank;
    if (isJackpot) {
      return {
        category: FIVE_RANK.JACKPOT_FIVE_TIGERS,
        code: 'JACKPOT_FIVE_TIGERS',
        name: '彩金五虎將',
        tiebreakers: [groups[0].rank, groups[1].rank]
      };
    }
    return {
      category: FIVE_RANK.FOUR_OF_A_KIND,
      code: 'FOUR_OF_A_KIND',
      name: '鐵支',
      tiebreakers: [groups[0].rank, groups[1].rank]
    };
  }

  // 5. 彩金葫蘆（三張彩金牌配上一對） & 6. 葫蘆
  if (groups[0].count === 3 && groups[1].count === 2) {
    const isJackpot = jackpotRank !== null && groups[0].rank === jackpotRank;
    if (isJackpot) {
      return {
        category: FIVE_RANK.JACKPOT_FULL_HOUSE,
        code: 'JACKPOT_FULL_HOUSE',
        name: '彩金葫蘆',
        tiebreakers: [groups[0].rank, groups[1].rank]
      };
    }
    return {
      category: FIVE_RANK.FULL_HOUSE,
      code: 'FULL_HOUSE',
      name: '葫蘆',
      tiebreakers: [groups[0].rank, groups[1].rank]
    };
  }

  // 7. 對子同花（兩張相同點數與花色的牌，外加三張相同花色的牌） & 8. 同花
  if (isFlush) {
    if (hasSameSuitPair(cards)) {
      // 對子同花比大小：先比同花對子的點數，再比其餘牌點數（若兩對同花則比大對再小對再單張）
      return {
        category: FIVE_RANK.PAIR_FLUSH,
        code: 'PAIR_FLUSH',
        name: '對子同花',
        tiebreakers: groups.map(g => g.rank)
      };
    }
    const sortedRanks = cards.map(c => c.rank).sort((a, b) => b - a);
    return {
      category: FIVE_RANK.FLUSH,
      code: 'FLUSH',
      name: '同花',
      tiebreakers: sortedRanks
    };
  }

  // 9. 順子
  if (isStraight) {
    return {
      category: FIVE_RANK.STRAIGHT,
      code: 'STRAIGHT',
      name: '順子',
      tiebreakers: [straightHigh]
    };
  }

  // 10. 彩金三條（三張彩金牌 + 兩雜牌） & 11. 三條
  if (groups[0].count === 3) {
    const isJackpot = jackpotRank !== null && groups[0].rank === jackpotRank;
    if (isJackpot) {
      return {
        category: FIVE_RANK.JACKPOT_THREE_OF_A_KIND,
        code: 'JACKPOT_THREE_OF_A_KIND',
        name: '彩金三條',
        tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
      };
    }
    return {
      category: FIVE_RANK.THREE_OF_A_KIND,
      code: 'THREE_OF_A_KIND',
      name: '三條',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
    };
  }

  // 12. 兩對
  if (groups[0].count === 2 && groups[1].count === 2) {
    return {
      category: FIVE_RANK.TWO_PAIR,
      code: 'TWO_PAIR',
      name: '兩對',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
    };
  }

  // 13. 一對
  if (groups[0].count === 2) {
    return {
      category: FIVE_RANK.ONE_PAIR,
      code: 'ONE_PAIR',
      name: '一對',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank, groups[3].rank]
    };
  }

  // 14. 單張（烏龍）
  return {
    category: FIVE_RANK.HIGH_CARD,
    code: 'HIGH_CARD',
    name: '單張',
    tiebreakers: groups.map(g => g.rank)
  };
}

/**
 * 比較兩個已評估的同墩牌型大小（只比牌型與數字，不比花色）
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
 * 回傳: 1 (頭墩 > 五張墩，發生倒水), -1 (頭墩 < 五張墩), 0 (等強)
 */
function compareFrontVsFive(frontEval, fiveEval) {
  const mappedFrontCategory =
    frontEval.category === FRONT_RANK.JACKPOT_THREE_OF_A_KIND ? FIVE_RANK.JACKPOT_THREE_OF_A_KIND :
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
 * 倒水檢查與自動整墩互換（確保 頭墩 ≤ 中墩 ≤ 尾墩）
 */
function resolveFoulsAndArrange(frontCards, middleCards, backCards, jackpotRank = null) {
  let front = [...frontCards];
  let middle = [...middleCards];
  let back = [...backCards];
  const swapLogs = [];

  const allIds = new Set([...front, ...middle, ...back].map(c => c.id));
  if (front.length !== 3 || middle.length !== 5 || back.length !== 5 || allIds.size !== 13) {
    throw new Error('牌墩張數錯誤或卡片重複，必須為 3-5-5 共 13 張獨立卡牌');
  }

  let changed = true;
  let safetyCounter = 0;

  while (changed && safetyCounter < 10) {
    changed = false;
    safetyCounter++;

    const evalF = evaluateFront(front, jackpotRank);
    const evalM = evaluateFive(middle, jackpotRank);
    const evalB = evaluateFive(back, jackpotRank);

    // 1. 中墩 > 尾墩 -> 整墩互換
    if (compareEvaluated(evalM, evalB) > 0) {
      const temp = middle;
      middle = back;
      back = temp;
      swapLogs.push(`中墩(${evalM.name})強於尾墩(${evalB.name})，自動整墩互換中墩與尾墩`);
      changed = true;
      continue;
    }

    // 2. 頭墩 > 中墩 -> 自動調整為合法組合
    if (compareFrontVsFive(evalF, evalM) > 0) {
      const combined = [...front, ...middle];
      const bestSplit = findValidFrontMiddleSplit(front, middle, combined, jackpotRank);
      front = bestSplit.front;
      middle = bestSplit.middle;
      swapLogs.push(`頭墩(${evalF.name})強於中墩(${evalM.name})，自動互換頭墩與中墩`);
      changed = true;
      continue;
    }
  }

  return {
    front,
    middle,
    back,
    frontEval: evaluateFront(front, jackpotRank),
    middleEval: evaluateFive(middle, jackpotRank),
    backEval: evaluateFive(back, jackpotRank),
    wasSwapped: swapLogs.length > 0,
    swapLogs
  };
}

function findValidFrontMiddleSplit(oldFront, oldMiddle, combined8, jackpotRank) {
  const groupsM = getRankGroups(oldMiddle);
  const sortedMiddle = [...oldMiddle].sort((a, b) => {
    const countA = groupsM.find(g => g.rank === a.rank).count;
    const countB = groupsM.find(g => g.rank === b.rank).count;
    if (countA !== countB) return countA - countB;
    return a.rank - b.rank;
  });

  const candidateFront = sortedMiddle.slice(0, 3);
  const candidateMiddle = [...oldFront, ...sortedMiddle.slice(3, 5)];
  if (compareFrontVsFive(evaluateFront(candidateFront, jackpotRank), evaluateFive(candidateMiddle, jackpotRank)) <= 0) {
    return { front: candidateFront, middle: candidateMiddle };
  }

  let bestPair = null;
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 7; j++) {
      for (let k = j + 1; k < 8; k++) {
        const f = [combined8[i], combined8[j], combined8[k]];
        const m = combined8.filter((_, idx) => idx !== i && idx !== j && idx !== k);
        const ef = evaluateFront(f, jackpotRank);
        const em = evaluateFive(m, jackpotRank);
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
 * 查詢某指定墩牌型是否屬於怪物額外加分牌型，回傳單家支付的柱數（0 代表無額外加分）
 */
function getLaneMonsterBonus(lane, laneEval) {
  const cfg = config.MONSTER_BONUS[lane];
  if (!cfg || !laneEval) return 0;
  return cfg[laneEval.code] || 0;
}

/**
 * 完整一局結算計算（蒼龍彩金 / 打槍制 / (N-1)^2 全壘打 / 指定墩贏家怪物乘數加柱）
 * @param {Array} players [{ id, nickname, arrangedHand }]
 * @param {Object|null} jackpotCard 本局彩金牌（4人蒼龍彩金局才有）
 */
function calculateRoundScores(players, jackpotCard = null) {
  const n = players.length;
  const results = {};

  players.forEach(p => {
    results[p.id] = {
      playerId: p.id,
      nickname: p.nickname,
      arrangedHand: p.arrangedHand,
      laneDetails: [],       // 對每位對手的頭、中、尾勝負與本對決總淨柱
      baseLaneScore: 0,      // 保留欄位相容（打槍制無一般墩位分，恒為 0）
      specialBonusScore: 0,  // 怪物額外加柱（依指定墩贏幾家乘以幾人）
      specialBonusItems: [], // 觸發的怪物牌型標籤
      homeRunScore: 0,       // 全壘打總柱數 (N-1)^2
      isHomeRunWinner: false,
      shootScore: 0,         // 一般打槍總柱數（未全壘打時，每打槍一家 +1 柱）
      shootTargets: [],
      jackpotScore: 0,       // 彩金牌型加柱明細（已合併於怪物加柱或獨立展示）
      jackpotHits: [],
      roundTotalScore: 0     // 本局總得分
    };
  });

  // 1. 兩兩比較頭、中、尾三墩，記錄勝負矩陣
  const winsMatrix = {};
  players.forEach(p => { winsMatrix[p.id] = {}; });

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const pA = players[i];
      const pB = players[j];

      const fRes = compareEvaluated(pA.arrangedHand.frontEval, pB.arrangedHand.frontEval);
      const mRes = compareEvaluated(pA.arrangedHand.middleEval, pB.arrangedHand.middleEval);
      const bRes = compareEvaluated(pA.arrangedHand.backEval, pB.arrangedHand.backEval);

      winsMatrix[pA.id][pB.id] = { front: fRes, middle: mRes, back: bRes };
      winsMatrix[pB.id][pA.id] = { front: -fRes, middle: -mRes, back: -bRes };
    }
  }

  // 2. 判斷每個人對每位對手是否「打槍」（三墩皆不輸且至少贏一墩）
  // 註：不包含三墩全平手 (0,0,0)
  const shootMap = {}; // shootMap[A][B] = true 代表 A 打槍 B
  players.forEach(p => { shootMap[p.id] = {}; });

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const pA = players[i];
      const pB = players[j];
      const m = winsMatrix[pA.id][pB.id];
      const noLoss = m.front >= 0 && m.middle >= 0 && m.back >= 0;
      const atLeastOneWin = m.front === 1 || m.middle === 1 || m.back === 1;
      if (noLoss && atLeastOneWin) {
        shootMap[pA.id][pB.id] = true;
      }
    }
  }

  // 3. 計算打槍與全壘打柱數
  // - 若對其餘所有 (N - 1) 家皆打槍 -> 全壘打：對每位對手拿 (N - 1) 柱，總共拿 (N - 1)^2 柱
  // - 若未全壘打 -> 每打槍 1 家拿 +1 柱
  // - 若雙方互有輸贏（無人打槍） -> 0 柱
  const pairShootNet = {}; // pairShootNet[A][B] 記錄 A 從 B 拿到的打槍/全壘打淨柱
  players.forEach(p => { pairShootNet[p.id] = {}; players.forEach(o => { pairShootNet[p.id][o.id] = 0; }); });

  players.forEach(p => {
    const opponents = players.filter(o => o.id !== p.id);
    const shotOpponents = opponents.filter(o => shootMap[p.id][o.id]);

    if (opponents.length > 0 && shotOpponents.length === opponents.length) {
      // 全壘打！每位對手支付 (N - 1) 柱，總計 (N - 1)^2 柱
      results[p.id].isHomeRunWinner = true;
      const perOpponentPoints = n - 1;
      opponents.forEach(o => {
        results[p.id].homeRunScore += perOpponentPoints;
        results[o.id].homeRunScore -= perOpponentPoints;
        pairShootNet[p.id][o.id] += perOpponentPoints;
        pairShootNet[o.id][p.id] -= perOpponentPoints;
      });
    } else if (shotOpponents.length > 0) {
      // 一般打槍：對每位被打槍的對手拿 +1 柱
      shotOpponents.forEach(o => {
        results[p.id].shootTargets.push(o.nickname);
        results[p.id].shootScore += 1;
        results[o.id].shootScore -= 1;
        pairShootNet[p.id][o.id] += 1;
        pairShootNet[o.id][p.id] -= 1;
      });
    }
  });

  // 4. 計算「額外加分（怪物牌型）」：單一指定墩贏某家且滿足牌型，輸的玩家支付對應柱數（贏幾家乘幾人）
  const pairMonsterNet = {};
  players.forEach(p => { pairMonsterNet[p.id] = {}; players.forEach(o => { pairMonsterNet[p.id][o.id] = 0; }); });

  const laneSpecs = [
    { key: 'front', label: '頭墩', evalProp: 'frontEval' },
    { key: 'middle', label: '中墩', evalProp: 'middleEval' },
    { key: 'back', label: '尾墩', evalProp: 'backEval' }
  ];

  players.forEach(p => {
    laneSpecs.forEach(ls => {
      const ev = p.arrangedHand[ls.evalProp];
      const bonusPerWin = getLaneMonsterBonus(ls.key, ev);
      if (bonusPerWin > 0) {
        let winCount = 0;
        players.forEach(o => {
          if (o.id === p.id) return;
          if (winsMatrix[p.id][o.id][ls.key] === 1) {
            winCount += 1;
            const isJackpotPattern = ev.code.startsWith('JACKPOT_');
            if (isJackpotPattern) {
              results[p.id].jackpotScore += bonusPerWin;
              results[o.id].jackpotScore -= bonusPerWin;
            } else {
              results[p.id].specialBonusScore += bonusPerWin;
              results[o.id].specialBonusScore -= bonusPerWin;
            }
            pairMonsterNet[p.id][o.id] += bonusPerWin;
            pairMonsterNet[o.id][p.id] -= bonusPerWin;
          }
        });

        if (winCount > 0) {
          const itemObj = {
            label: `${ls.label}${ev.name}`,
            points: bonusPerWin * winCount,
            detail: `+${bonusPerWin}×${winCount}家`
          };
          if (ev.code.startsWith('JACKPOT_')) {
            results[p.id].jackpotHits.push({ name: itemObj.label, points: itemObj.points });
          } else {
            results[p.id].specialBonusItems.push(itemObj);
          }
        }
      }
    });
  });

  // 5. 組合兩兩對決明細（方便前端逐家顯示：頭/中/尾勝負與該對手總柱數）
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const pA = players[i];
      const pB = players[j];
      const m = winsMatrix[pA.id][pB.id];
      const net = pairShootNet[pA.id][pB.id] + pairMonsterNet[pA.id][pB.id];
      results[pA.id].laneDetails.push({
        opponentId: pB.id,
        opponentName: pB.nickname,
        front: m.front,
        middle: m.middle,
        back: m.back,
        isShoot: Boolean(shootMap[pA.id][pB.id]),
        net
      });
    }
  }

  // 6. 彙總每位玩家本局總得分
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

module.exports = {
  FRONT_RANK,
  FIVE_RANK,
  evaluateFront,
  evaluateFive,
  compareEvaluated,
  compareFrontVsFive,
  resolveFoulsAndArrange,
  calculateRoundScores
};
