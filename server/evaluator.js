/**
 * 台灣十三支（蒼龍彩金／打槍制）完整牌型判定、大小比較、倒水自動互換與計分引擎
 * 中墩／尾墩牌型大小順序：
 * 五枚 > 同花順 > 彩金五虎將 > 鐵支 > 葫蘆 > 彩金葫蘆 > 對子同花 > 同花 > 順子 > 三條 > 彩金三條 > 兩對 > 一對 > 單張(烏龍)
 * 頭墩牌型大小順序：
 * 彩金衝三 ＝ 衝三（同級直接比點數大小） > 一對 > 單張(烏龍)
 * 彩金衝三保底規則：頭墩擺出彩金衝三，不論該墩輸贏，保底從每位對手各拿 1 柱！
 * 點數大小：A(14) 最大，2(2) 最小；同牌型只比點數不比花色（平手為 0）。
 */
const config = require('./config');

// 頭墩牌型等級（3張）：彩金衝三與衝三同為第 3 級，直接比點數大小
const FRONT_RANK = {
  HIGH_CARD: 1,
  ONE_PAIR: 2,
  THREE_OF_A_KIND: 3,
  JACKPOT_THREE_OF_A_KIND: 3 // 與衝三同級，直接比點數大小
};

// 中墩與尾墩牌型等級（5張）
const FIVE_RANK = {
  HIGH_CARD: 1,               // 單張(烏龍)
  ONE_PAIR: 2,                // 一對
  TWO_PAIR: 3,                // 兩對
  JACKPOT_THREE_OF_A_KIND: 4, // 彩金三條（3張彩金 + 2雜牌）
  THREE_OF_A_KIND: 5,         // 三條（大於彩金三條）
  STRAIGHT: 6,                // 順子
  FLUSH: 7,                   // 同花
  PAIR_FLUSH: 8,              // 對子同花（同花且含至少一對同點同花色牌）
  JACKPOT_FULL_HOUSE: 9,      // 彩金葫蘆（3張彩金 + 1對）
  FULL_HOUSE: 10,             // 葫蘆（大於彩金葫蘆）
  FOUR_OF_A_KIND: 11,         // 鐵支
  JACKPOT_FIVE_TIGERS: 12,    // 彩金五虎將（4張彩金 + 1雜牌）
  STRAIGHT_FLUSH: 13,         // 同花順
  FIVE_OF_A_KIND: 14          // 五枚
};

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

function getStraightHigh(cards) {
  if (cards.length !== 5) return 0;
  const ranks = [...new Set(cards.map(c => c.rank))].sort((a, b) => a - b);
  if (ranks.length !== 5) return 0;

  if (ranks[4] - ranks[0] === 4) {
    return ranks[4];
  }
  if (ranks[0] === 2 && ranks[1] === 3 && ranks[2] === 4 && ranks[3] === 5 && ranks[4] === 14) {
    return 5;
  }
  return 0;
}

function hasSameSuitPair(cards) {
  const seen = new Set();
  for (const c of cards) {
    const key = `${c.suit}_${c.rank}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function evaluateFront(cards, jackpotRank = null) {
  if (!Array.isArray(cards) || cards.length !== 3) {
    throw new Error('頭墩必須恰好為 3 張牌');
  }
  const groups = getRankGroups(cards);

  if (groups[0].count === 3) {
    const isJackpot = jackpotRank !== null && groups[0].rank === jackpotRank;
    return {
      category: FRONT_RANK.THREE_OF_A_KIND, // 彩金衝三與衝三同級，直接比點數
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

function evaluateFive(cards, jackpotRank = null) {
  if (!Array.isArray(cards) || cards.length !== 5) {
    throw new Error('中墩與尾墩必須恰好為 5 張牌');
  }
  const groups = getRankGroups(cards);
  const isFlush = cards.every(c => c.suit === cards[0].suit);
  const straightHigh = getStraightHigh(cards);
  const isStraight = straightHigh > 0;

  if (groups[0].count === 5) {
    return {
      category: FIVE_RANK.FIVE_OF_A_KIND,
      code: 'FIVE_OF_A_KIND',
      name: '五枚',
      tiebreakers: [groups[0].rank]
    };
  }

  if (isFlush && isStraight) {
    return {
      category: FIVE_RANK.STRAIGHT_FLUSH,
      code: 'STRAIGHT_FLUSH',
      name: '同花順',
      tiebreakers: [straightHigh]
    };
  }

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

  if (isFlush) {
    if (hasSameSuitPair(cards)) {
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

  if (isStraight) {
    return {
      category: FIVE_RANK.STRAIGHT,
      code: 'STRAIGHT',
      name: '順子',
      tiebreakers: [straightHigh]
    };
  }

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

  if (groups[0].count === 2 && groups[1].count === 2) {
    return {
      category: FIVE_RANK.TWO_PAIR,
      code: 'TWO_PAIR',
      name: '兩對',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank]
    };
  }

  if (groups[0].count === 2) {
    return {
      category: FIVE_RANK.ONE_PAIR,
      code: 'ONE_PAIR',
      name: '一對',
      tiebreakers: [groups[0].rank, groups[1].rank, groups[2].rank, groups[3].rank]
    };
  }

  return {
    category: FIVE_RANK.HIGH_CARD,
    code: 'HIGH_CARD',
    name: '單張',
    tiebreakers: groups.map(g => g.rank)
  };
}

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

function compareFrontVsFive(frontEval, fiveEval) {
  const mappedFrontCategory =
    frontEval.code === 'JACKPOT_THREE_OF_A_KIND' ? FIVE_RANK.JACKPOT_THREE_OF_A_KIND :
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

    if (compareEvaluated(evalM, evalB) > 0) {
      const temp = middle;
      middle = back;
      back = temp;
      swapLogs.push(`中墩(${evalM.name})強於尾墩(${evalB.name})，自動整墩互換中墩與尾墩`);
      changed = true;
      continue;
    }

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

function getLaneMonsterBonus(lane, laneEval) {
  const cfg = config.MONSTER_BONUS[lane];
  if (!cfg || !laneEval) return 0;
  return cfg[laneEval.code] || 0;
}

/**
 * 完整一局結算計算（蒼龍彩金 / 打槍制 / (N-1)^2 全壘打 / 指定墩贏家怪物乘數加柱 / 彩金衝三保底）
 */
function calculateRoundScores(players, jackpotCard = null) {
  const n = players.length;
  const results = {};

  players.forEach(p => {
    results[p.id] = {
      playerId: p.id,
      nickname: p.nickname,
      arrangedHand: p.arrangedHand,
      laneDetails: [],
      baseLaneScore: 0,
      specialBonusScore: 0,
      specialBonusItems: [],
      homeRunScore: 0,
      isHomeRunWinner: false,
      shootScore: 0,
      shootTargets: [],
      jackpotScore: 0,
      jackpotHits: [],
      roundTotalScore: 0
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
  const shootMap = {};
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

  // 3. 計算全壘打與一般打槍
  const pairShootNet = {};
  players.forEach(p => { pairShootNet[p.id] = {}; players.forEach(o => { pairShootNet[p.id][o.id] = 0; }); });

  players.forEach(p => {
    const opponents = players.filter(o => o.id !== p.id);
    const shotOpponents = opponents.filter(o => shootMap[p.id][o.id]);

    if (opponents.length > 0 && shotOpponents.length === opponents.length) {
      results[p.id].isHomeRunWinner = true;
      const perOpponentPoints = n - 1;
      opponents.forEach(o => {
        results[p.id].homeRunScore += perOpponentPoints;
        results[o.id].homeRunScore -= perOpponentPoints;
        pairShootNet[p.id][o.id] += perOpponentPoints;
        pairShootNet[o.id][p.id] -= perOpponentPoints;
      });
    } else if (shotOpponents.length > 0) {
      shotOpponents.forEach(o => {
        results[p.id].shootTargets.push(o.nickname);
        results[p.id].shootScore += 1;
        results[o.id].shootScore -= 1;
        pairShootNet[p.id][o.id] += 1;
        pairShootNet[o.id][p.id] -= 1;
      });
    }
  });

  // 4. 計算「額外加分（怪物牌型與彩金加柱）」
  // - 一般怪物牌型：單一指定墩贏某家且滿足牌型，贏幾家乘幾人
  // - 頭墩「彩金衝三」：保底規則，不論該墩輸贏，保底從每位對手各拿 1 柱！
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
        // 頭墩彩金衝三保底：不論頭墩輸贏，皆對所有對手生效
        const isGuaranteedFrontJackpot = (ls.key === 'front' && ev.code === 'JACKPOT_THREE_OF_A_KIND');
        let count = 0;

        players.forEach(o => {
          if (o.id === p.id) return;
          if (isGuaranteedFrontJackpot || winsMatrix[p.id][o.id][ls.key] === 1) {
            count += 1;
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

        if (count > 0) {
          const itemObj = {
            label: isGuaranteedFrontJackpot ? `${ls.label}${ev.name}(保底)` : `${ls.label}${ev.name}`,
            points: bonusPerWin * count,
            detail: `+${bonusPerWin}×${count}家`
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

  // 5. 組合兩兩對決明細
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
