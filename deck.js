/**
 * 牌組生成與真實洗牌模組
 * - 3～4 人：標準 52 張牌（♠ ♥ ♦ ♣ 各 2~A）
 * - 5 人：52 張 + 額外 1 組 13 張（從原本四種花色中隨機/指定抽取一門完整 2~A）= 65 張
 * - 6 人：52 張 + 額外 2 組 13 張（從原本四種花色中抽取兩門完整 2~A，可重複同花色或不同花色）= 78 張
 * - 每張實體牌皆賦予唯一 id，確保重複花色點數時仍可精確追蹤
 */
const crypto = require('crypto');

const SUITS = [
  { code: 'S', symbol: '♠', name: '黑桃', color: 'black', order: 4 },
  { code: 'H', symbol: '♥', name: '紅心', color: 'red', order: 3 },
  { code: 'D', symbol: '♦', name: '方塊', color: 'red', order: 2 },
  { code: 'C', symbol: '♣', name: '梅花', color: 'black', order: 1 }
];

const RANKS = [
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
  { value: 5, label: '5' },
  { value: 6, label: '6' },
  { value: 7, label: '7' },
  { value: 8, label: '8' },
  { value: 9, label: '9' },
  { value: 10, label: '10' },
  { value: 11, label: 'J' },
  { value: 12, label: 'Q' },
  { value: 13, label: 'K' },
  { value: 14, label: 'A' }
];

function createSuitSet(suit, deckIndex) {
  return RANKS.map(rank => ({
    id: `${suit.code}_${rank.value}_d${deckIndex}_${crypto.randomBytes(3).toString('hex')}`,
    suit: suit.code,
    suitSymbol: suit.symbol,
    suitName: suit.name,
    suitOrder: suit.order,
    color: suit.color,
    rank: rank.value,
    label: rank.label,
    deckIndex
  }));
}

/**
 * 依據玩家人數建立完整牌組
 * @param {number} playerCount 3 ~ 6
 * @param {string[]} [customExtraSuits] 可選指定額外花色代碼如 ['S'] 或 ['S', 'H']，未指定則隨機從四花色挑選
 */
function buildDeck(playerCount, customExtraSuits = null) {
  let cards = [];
  let extraSuitsUsed = [];

  // 基礎 52 張牌（四種花色各 13 張）
  SUITS.forEach(suit => {
    cards.push(...createSuitSet(suit, 1));
  });

  // 計算需要額外加入幾組 13 張牌
  const extraSetsNeeded = playerCount === 5 ? 1 : (playerCount === 6 ? 2 : 0);

  for (let i = 0; i < extraSetsNeeded; i++) {
    let chosenSuit;
    if (Array.isArray(customExtraSuits) && customExtraSuits[i]) {
      chosenSuit = SUITS.find(s => s.code === customExtraSuits[i]) || SUITS[crypto.randomInt(0, SUITS.length)];
    } else {
      // 從原本四種花色中隨機挑選一組（允許重複花色或不同花色）
      chosenSuit = SUITS[crypto.randomInt(0, SUITS.length)];
    }
    extraSuitsUsed.push(chosenSuit.symbol + chosenSuit.name);
    cards.push(...createSuitSet(chosenSuit, i + 2));
  }

  return { cards, extraSuitsUsed };
}

/**
 * 使用密碼學安全亂數進行 Fisher-Yates 洗牌
 */
function shuffleDeck(cards) {
  const arr = [...cards];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

module.exports = {
  SUITS,
  RANKS,
  buildDeck,
  shuffleDeck
};
