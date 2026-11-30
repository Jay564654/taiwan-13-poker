/**
 * 台灣十三支多人連線網頁遊戲 - Node.js + Express + Socket.IO 後端主程式
 */
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const crypto = require('crypto');

const config = require('./config');
const { buildDeck, shuffleDeck } = require('./deck');
const {
  resolveFoulsAndArrange,
  calculateRoundScores,
  autoArrangeCards,
  evaluateFront,
  evaluateFive
} = require('./evaluator');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 20000
});

app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// 房間狀態記憶體儲存庫
const rooms = new Map();

/**
 * 產生 6 碼易讀大寫房間代碼（排除易混淆的 O/0/I/1）
 */
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

/**
 * 取得可安全廣播給所有房間玩家的公開房間狀態（隱藏其他玩家尚未攤牌的手牌）
 */
function getPublicRoomState(room) {
  return {
    roomCode: room.roomCode,
    hostPlayerId: room.hostPlayerId,
    maxPlayers: room.maxPlayers,
    status: room.status, // 'WAITING' | 'PLAYING' | 'RESULT'
    roundNumber: room.roundNumber,
    deckInfo: room.deckInfo,
    jackpotEnabled: config.JACKPOT_RULE.ENABLED_PLAYER_COUNTS.includes(room.maxPlayers),
    jackpotCard: room.jackpotCard,
    rulesSummary: {
      specialBonus: config.SPECIAL_HAND_BONUS,
      homeRunBonus: config.HOME_RUN.BONUS_PER_LOSER,
      shootEnabled: config.SHOOT_RULE.ENABLED,
      jackpotEnabled: config.JACKPOT_RULE.ENABLED_PLAYER_COUNTS.includes(room.maxPlayers)
    },
    players: room.players.map(p => ({
      playerId: p.playerId,
      nickname: p.nickname,
      isHost: p.playerId === room.hostPlayerId,
      isReady: p.isReady,
      isConnected: p.isConnected,
      hasSubmitted: p.hasSubmitted,
      totalScore: p.totalScore
    })),
    lastRoundResults: room.status === 'RESULT' ? room.lastRoundResults : null
  };
}

/**
 * 發送個人專屬狀態（含自己的 13 張手牌與已提交的排牌結果）
 */
function emitPersonalState(room, player) {
  if (!player.socketId) return;
  io.to(player.socketId).emit('personal_state', {
    playerId: player.playerId,
    hand: player.hand,
    submittedArrangement: player.arrangedHand,
    hasSubmitted: player.hasSubmitted
  });
}

function broadcastRoomState(room) {
  io.to(room.roomCode).emit('room_state', getPublicRoomState(room));
}

/**
 * 開始發牌與新一局遊戲
 */
function startNewRound(room) {
  const playerCount = room.players.length;
  const { cards, extraSuitsUsed } = buildDeck(playerCount);
  const shuffled = shuffleDeck(cards);

  room.roundNumber += 1;
  room.status = 'PLAYING';
  room.lastRoundResults = null;

  // 計算彩金狀態（僅 3~4 人局開啟）
  const jackpotActive = config.JACKPOT_RULE.ENABLED_PLAYER_COUNTS.includes(playerCount);
  let jackpotCard = null;
  if (jackpotActive && config.JACKPOT_RULE.DRAW_BONUS_CARD) {
    // 從發完手牌後剩餘牌堆抽一張彩金牌（4人局52張全發完時則從複製參考牌組抽一張指示牌）
    const remainingIndex = playerCount * 13;
    if (remainingIndex < shuffled.length) {
      jackpotCard = shuffled[remainingIndex];
    } else {
      const refDeck = shuffleDeck(buildDeck(4).cards);
      jackpotCard = refDeck[0];
    }
  }

  room.jackpotCard = jackpotCard;
  room.deckInfo = {
    totalCards: shuffled.length,
    extraSuitsUsed,
    jackpotActive
  };

  // 每位玩家發 13 張牌
  room.players.forEach((player, idx) => {
    player.hand = shuffled.slice(idx * 13, (idx + 1) * 13);
    player.hasSubmitted = false;
    player.arrangedHand = null;
  });

  broadcastRoomState(room);
  room.players.forEach(p => emitPersonalState(room, p));
}

/**
 * 檢查是否所有玩家皆已完成排牌，若是則執行結算
 */
function checkAllSubmittedAndScore(room) {
  const allDone = room.players.every(p => p.hasSubmitted && p.arrangedHand);
  if (!allDone) return;

  const roundResults = calculateRoundScores(room.players, room.jackpotCard);

  // 更新每位玩家的累積總柱數
  roundResults.forEach(res => {
    const player = room.players.find(p => p.id === res.playerId || p.playerId === res.playerId);
    if (player) {
      player.totalScore += res.roundTotalScore;
      res.cumulativeTotalScore = player.totalScore;
    }
  });

  room.status = 'RESULT';
  room.lastRoundResults = roundResults;
  broadcastRoomState(room);
}

// 提供前端查詢目前可設定規則的 API
app.get('/api/rules', (req, res) => {
  res.json(config);
});

io.on('connection', (socket) => {
  // 1. 建立房間
  socket.on('create_room', ({ nickname, maxPlayers, playerId }, callback) => {
    try {
      const cleanName = String(nickname || '').trim().slice(0, 12);
      if (!cleanName) return callback({ ok: false, error: '請輸入遊戲暱稱' });

      const tableSize = Number(maxPlayers);
      if (![3, 4, 5, 6].includes(tableSize)) {
        return callback({ ok: false, error: '人數設定必須為 3～6 人' });
      }

      const roomCode = generateRoomCode();
      const pid = playerId || crypto.randomUUID();

      const hostPlayer = {
        id: pid,
        playerId: pid,
        socketId: socket.id,
        nickname: cleanName,
        isReady: true, // 房主預設準備好
        isConnected: true,
        hand: [],
        hasSubmitted: false,
        arrangedHand: null,
        totalScore: 0
      };

      const room = {
        roomCode,
        hostPlayerId: pid,
        maxPlayers: tableSize,
        status: 'WAITING',
        roundNumber: 0,
        players: [hostPlayer],
        deckInfo: null,
        jackpotCard: null,
        lastRoundResults: null
      };

      rooms.set(roomCode, room);
      socket.join(roomCode);
      socket.data = { roomCode, playerId: pid };

      callback({ ok: true, roomCode, playerId: pid });
      broadcastRoomState(room);
    } catch (err) {
      callback({ ok: false, error: err.message });
    }
  });

  // 2. 加入房間或斷線重連恢復狀態
  socket.on('join_room', ({ roomCode, nickname, playerId }, callback) => {
    try {
      const code = String(roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        return callback({ ok: false, error: '找不到此房間代碼，請確認是否輸入正確' });
      }

      // 檢查是否為斷線重連玩家
      let existingPlayer = playerId ? room.players.find(p => p.playerId === playerId) : null;

      if (existingPlayer) {
        existingPlayer.socketId = socket.id;
        existingPlayer.isConnected = true;
        if (nickname && nickname.trim()) {
          existingPlayer.nickname = nickname.trim().slice(0, 12);
        }
        socket.join(code);
        socket.data = { roomCode: code, playerId: existingPlayer.playerId };

        callback({ ok: true, roomCode: code, playerId: existingPlayer.playerId, reconnected: true });
        broadcastRoomState(room);
        emitPersonalState(room, existingPlayer);
        return;
      }

      // 新玩家加入檢查
      if (room.status !== 'WAITING') {
        return callback({ ok: false, error: '該房間遊戲已經開始，無法中途加入' });
      }
      if (room.players.length >= room.maxPlayers) {
        return callback({ ok: false, error: `房間已滿（上限 ${room.maxPlayers} 人）` });
      }

      const cleanName = String(nickname || '').trim().slice(0, 12);
      if (!cleanName) {
        return callback({ ok: false, error: '進入房間前請先設定遊戲暱稱' });
      }

      const pid = playerId || crypto.randomUUID();
      const newPlayer = {
        id: pid,
        playerId: pid,
        socketId: socket.id,
        nickname: cleanName,
        isReady: false,
        isConnected: true,
        hand: [],
        hasSubmitted: false,
        arrangedHand: null,
        totalScore: 0
      };

      room.players.push(newPlayer);
      socket.join(code);
      socket.data = { roomCode: code, playerId: pid };

      callback({ ok: true, roomCode: code, playerId: pid, reconnected: false });
      broadcastRoomState(room);
    } catch (err) {
      callback({ ok: false, error: err.message });
    }
  });

  // 3. 玩家切換準備狀態
  socket.on('toggle_ready', (_, callback) => {
    const { roomCode, playerId } = socket.data || {};
    const room = rooms.get(roomCode);
    if (!room || room.status !== 'WAITING') return;

    const player = room.players.find(p => p.playerId === playerId);
    if (!player) return;

    player.isReady = !player.isReady;
    broadcastRoomState(room);
    if (callback) callback({ ok: true, isReady: player.isReady });
  });

  // 4. 房主變更人數設定 (3~6人)
  socket.on('change_max_players', ({ maxPlayers }, callback) => {
    const { roomCode, playerId } = socket.data || {};
    const room = rooms.get(roomCode);
    if (!room || room.status !== 'WAITING') return;
    if (room.hostPlayerId !== playerId) {
      return callback && callback({ ok: false, error: '只有房主可以修改桌數人數' });
    }
    const num = Number(maxPlayers);
    if (![3, 4, 5, 6].includes(num) || num < room.players.length) {
      return callback && callback({ ok: false, error: '人數設定無效或小於目前房內人數' });
    }
    room.maxPlayers = num;
    broadcastRoomState(room);
    if (callback) callback({ ok: true });
  });

  // 5. 房主開始遊戲 / 開始下一局
  socket.on('start_game', (_, callback) => {
    const { roomCode, playerId } = socket.data || {};
    const room = rooms.get(roomCode);
    if (!room) return callback && callback({ ok: false, error: '房間不存在' });

    if (room.hostPlayerId !== playerId) {
      return callback && callback({ ok: false, error: '只有房主可以開始遊戲' });
    }
    if (room.players.length < config.MIN_PLAYERS) {
      return callback && callback({ ok: false, error: `至少需要 ${config.MIN_PLAYERS} 位玩家才能開始` });
    }
    if (room.status === 'WAITING') {
      const allReady = room.players.every(p => p.isReady);
      if (!allReady) {
        return callback && callback({ ok: false, error: '尚有玩家未準備完成' });
      }
    }

    startNewRound(room);
    if (callback) callback({ ok: true });
  });

  // 6. 即時預覽前端排好的三墩牌型（不鎖定，供玩家排牌時即時查看牌型提示）
  socket.on('preview_hand', ({ frontIds, middleIds, backIds }, callback) => {
    const { roomCode, playerId } = socket.data || {};
    const room = rooms.get(roomCode);
    if (!room || room.status !== 'PLAYING') return;
    const player = room.players.find(p => p.playerId === playerId);
    if (!player) return;

    try {
      const cardMap = new Map(player.hand.map(c => [c.id, c]));
      const f = (frontIds || []).map(id => cardMap.get(id)).filter(Boolean);
      const m = (middleIds || []).map(id => cardMap.get(id)).filter(Boolean);
      const b = (backIds || []).map(id => cardMap.get(id)).filter(Boolean);

      const frontEval = f.length === 3 ? evaluateFront(f) : null;
      const middleEval = m.length === 5 ? evaluateFive(m) : null;
      const backEval = b.length === 5 ? evaluateFive(b) : null;

      callback({ ok: true, frontEval, middleEval, backEval });
    } catch (e) {
      callback({ ok: false, error: e.message });
    }
  });

  // 7. 玩家確認提交排牌（含後端嚴格驗證與倒水自動整墩互換）
  socket.on('submit_hand', ({ frontIds, middleIds, backIds }, callback) => {
    const { roomCode, playerId } = socket.data || {};
    const room = rooms.get(roomCode);
    if (!room || room.status !== 'PLAYING') {
      return callback({ ok: false, error: '目前非排牌階段' });
    }

    const player = room.players.find(p => p.playerId === playerId);
    if (!player) return callback({ ok: false, error: '找不到玩家資料' });
    if (player.hasSubmitted) return callback({ ok: false, error: '您已經確認過排牌了' });

    try {
      if (!Array.isArray(frontIds) || !Array.isArray(middleIds) || !Array.isArray(backIds)) {
        return callback({ ok: false, error: '排牌資料格式不正確' });
      }
      if (frontIds.length !== 3 || middleIds.length !== 5 || backIds.length !== 5) {
        return callback({ ok: false, error: '請確認頭墩 3 張、中墩 5 張、尾墩 5 張皆已排滿' });
      }

      // 驗證所有 cardId 皆屬於該玩家本局手牌，且無重複、無遺失
      const handMap = new Map(player.hand.map(c => [c.id, c]));
      const combinedIds = [...frontIds, ...middleIds, ...backIds];
      const uniqueCheck = new Set(combinedIds);
      if (uniqueCheck.size !== 13 || combinedIds.some(id => !handMap.has(id))) {
        return callback({ ok: false, error: '卡牌驗證失敗：偵測到無效或重複的卡牌' });
      }

      const frontCards = frontIds.map(id => handMap.get(id));
      const middleCards = middleIds.map(id => handMap.get(id));
      const backCards = backIds.map(id => handMap.get(id));

      // 執行倒水檢查與自動整墩互換
      const arranged = resolveFoulsAndArrange(frontCards, middleCards, backCards);

      player.arrangedHand = arranged;
      player.hasSubmitted = true;

      callback({
        ok: true,
        arrangedHand: arranged
      });

      emitPersonalState(room, player);
      broadcastRoomState(room);
      checkAllSubmittedAndScore(room);
    } catch (err) {
      callback({ ok: false, error: err.message });
    }
  });

  // 8. 斷線處理（保留玩家座位與遊戲進度以便重新整理後恢復）
  socket.on('disconnect', () => {
    const { roomCode, playerId } = socket.data || {};
    if (!roomCode || !playerId) return;

    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.find(p => p.playerId === playerId);
    if (player) {
      player.isConnected = false;
      player.socketId = null;
      broadcastRoomState(room);

      // 若在等待大廳且所有人都離線超過保留時間則清理房間
      setTimeout(() => {
        const currentRoom = rooms.get(roomCode);
        if (!currentRoom) return;
        const anyConnected = currentRoom.players.some(p => p.isConnected);
        if (!anyConnected) {
          rooms.delete(roomCode);
        }
      }, config.DISCONNECT_GRACE_PERIOD_MS);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`==================================================`);
  console.log(`台灣十三支多人連線伺服器已啟動！`);
  console.log(`本機連線網址: http://localhost:${PORT}`);
  console.log(`==================================================`);
});
