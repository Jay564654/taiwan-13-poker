/**
 * 牌組生成與真實洗牌模組
 * - 3 人（彩金模式）：標準 52 張（不加花色，每人發 13 張，切 1 張彩金牌）
 * - 3 人（無彩金模式）：標準 52 張（不加花色，每人發 13 張，無彩金）
 * - 4 人（蒼龍彩金模式）：52 張 + 額外 1 組黑桃 13 張 = 65 張（每人發 16 張棄 3 張 + 切 1 張彩金牌）
 * - 4 人（標準無彩金模式）：標準 52 張（每人發 13 張，無彩金）
 * - 5 人：52 張 + 額外 1 組黑桃 13 張 = 65 張（無彩金，每人發 13 張）
 * - 6 人：52 張 + 額外 2 組花色（黑桃、紅心各 13 張）= 78 張（無彩金，每人發 13 張）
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
 * 依據玩家人數與是否開啟彩金模式建立完整牌組
 * @param {number} playerCount 3 ~ 6
 * @param {boolean} jackpotMode 3~4人局是否啟用彩金模式
 */
function buildDeck(playerCount, jackpotMode = true) {
  let cards = [];
  let extraSuitsUsed = [];
  let jackpotActive = false;
  let cardsPerPlayer = 13;

  // 基礎 52 張牌（四種花色各 13 張）
  SUITS.forEach(suit => {
    cards.push(...createSuitSet(suit, 1));
  });

  if (playerCount === 3) {
    // 3 人桌：固定標準一副牌 52 張（不加花色），每人發 13 張，可選擇開啟或關閉彩金
    jackpotActive = Boolean(jackpotMode);
    cardsPerPlayer = 13;
  } else if (playerCount === 4 && jackpotMode) {
    // 4 人蒼龍彩金版：加 1 組黑桃（65張），每人發 16 張，切 1 張彩金
    const spade = SUITS[0];
    extraSuitsUsed.push(spade.symbol + spade.name);
    cards.push(...createSuitSet(spade, 2));
    jackpotActive = true;
    cardsPerPlayer = 16;
  } else if (playerCount === 5) {
    // 5 人無彩金版：加 1 組黑桃（65張），每人發 13 張
    const spade = SUITS[0];
    extraSuitsUsed.push(spade.symbol + spade.name);
    cards.push(...createSuitSet(spade, 2));
  } else if (playerCount === 6) {
    // 6 人無彩金版：加 2 組花色（黑桃＋紅心，78張），每人發 13 張
    const spade = SUITS[0];
    const heart = SUITS[1];
    extraSuitsUsed.push(spade.symbol + spade.name, heart.symbol + heart.name);
    cards.push(...createSuitSet(spade, 2));
    cards.push(...createSuitSet(heart, 3));
  }

  return {
    cards,
    extraSuitsUsed,
    jackpotActive,
    cardsPerPlayer
  };
}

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
