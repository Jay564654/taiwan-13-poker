/**
 * 牌組生成與真實洗牌模組
 * - 3 人（彩金模式）：標準 52 張（不加花色），先翻 1 張彩金，剩 51 張全發完（每人 17 張、排 13 棄 4）
 * - 3 人（無彩金模式）：標準 52 張（不加花色，每人發 13 張，無彩金）
 * - 4 人（蒼龍彩金模式）：65 張（加 1 組黑桃），先翻 1 張彩金，剩 64 張全發完（每人 16 張、排 13 棄 3）
 * - 4 人（標準無彩金模式）：標準 52 張（每人發 13 張，無彩金）
 * - 5 人：65 張（加 1 組黑桃，無彩金，每人發 13 張）
 * - 6 人：78 張（加 2 組花色黑桃＋紅心，無彩金，每人發 13 張）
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

function buildDeck(playerCount, jackpotMode = true) {
  let cards = [];
  let extraSuitsUsed = [];
  let jackpotActive = false;
  let cardsPerPlayer = 13;

  // 基礎 52 張牌（四種花色各 13 張）
  SUITS.forEach(suit => {
    cards.push(...createSuitSet(suit, 1));
  });

  if (playerCount === 3 && jackpotMode) {
    // 3 人彩金版：52 張先翻 1 張彩金，剩 51 張全發完（每人 17 張、排 13 棄 4）
    jackpotActive = true;
    cardsPerPlayer = 17;
  } else if (playerCount === 4 && jackpotMode) {
    // 4 人蒼龍彩金版：65 張（加 1 組黑桃）先翻 1 張彩金，剩 64 張全發完（每人 16 張、排 13 棄 3）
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
