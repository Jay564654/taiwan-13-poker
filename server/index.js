/**
 * 台灣十三支（蒼龍彩金／打槍制）多人連線網頁遊戲 - 後端主程式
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

const rooms = new Map();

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

function isJackpotRoom(room) {
  return (room.maxPlayers === 3 || room.maxPlayers === 4) && Boolean(room.jackpotMode);
}

function getPublicRoomState(room) {
  const jpEnabled = isJackpotRoom(room);
  return {
    roomCode: room.roomCode,
    hostPlayerId: room.hostPlayerId,
    maxPlayers: room.maxPlayers,
    jackpotMode: Boolean(room.jackpotMode),
    status: room.status,
    roundNumber: room.roundNumber,
    deckInfo: room.deckInfo,
    jackpotEnabled: jpEnabled,
    jackpotCard: room.jackpotCard,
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

function emitPersonalState(room, player) {
  if (!player.socketId) return;
  io.to(player.socketId).emit('personal_state', {
    playerId: player.playerId,
    hand: player.hand,
    submittedArrangement: player.arrangedHand,
    hasSubmitted: player.hasSubmitted,
    jackpotRank: room.jackpotCard ? room.jackpotCard.rank : null
  });
}

function broadcastRoomState(room) {
  io.to(room.roomCode).emit('room_state', getPublicRoomState(room));
}

function startNewRound(room) {
  const playerCount = room.players.length;
  const useJackpot = (playerCount === 3 || playerCount === 4) && Boolean(room.jackpotMode);
  const { cards, extraSuitsUsed, jackpotActive, cardsPerPlayer } = buildDeck(playerCount, useJackpot);
  const shuffled = shuffleDeck(cards);

  room.roundNumber += 1;
  room.status = 'PLAYING';
  room.lastRoundResults = null;

  let jackpotCard = null;
  let dealDeck = shuffled;

  if (jackpotActive) {
    // 先從整副洗好的牌翻出第 1 張決定彩金點數，剩下的牌（3人51張 / 4人64張）全部發完
    jackpotCard = shuffled[0];
    dealDeck = shuffled.slice(1);
  }

  room.jackpotCard = jackpotCard;
  room.deckInfo = {
    totalCards: shuffled.length,
    cardsPerPlayer,
    extraSuitsUsed,
    jackpotActive
  };

  room.players.forEach((player, idx) => {
    player.hand = dealDeck.slice(idx * cardsPerPlayer, (idx + 1) * cardsPerPlayer);
    player.hasSubmitted = false;
    player.arrangedHand = null;
  });

  broadcastRoomState(room);
  room.players.forEach(p => emitPersonalState(room, p));
}

function checkAllSubmittedAndScore(room) {
  const allDone = room.players.every(p => p.hasSubmitted && p.arrangedHand);
  if (!allDone) return;

  const roundResults = calculateRoundScores(room.players, room.jackpotCard);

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

app.get('/api/rules', (req, res) => {
  res.json(config);
});

io.on('connection', (socket) => {
  socket.on('create_room', ({ nickname, maxPlayers, jackpotMode, fourPlayerJackpotMode, playerId }, callback) => {
    try {
      const cleanName = String(nickname || '').trim().slice(0, 12);
      if (!cleanName) return callback({ ok: false, error: '請輸入遊戲暱稱' });

      const tableSize = Number(maxPlayers);
      if (![3, 4, 5, 6].includes(tableSize)) {
        return callback({ ok: false, error: '人數設定必須為 3～6 人' });
      }

      const rawJp = jackpotMode !== undefined ? jackpotMode : fourPlayerJackpotMode;
      const roomCode = generateRoomCode();
      const pid = playerId || crypto.randomUUID();

      const hostPlayer = {
        id: pid,
        playerId: pid,
        socketId: socket.id,
        nickname: cleanName,
        isReady: true,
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
        jackpotMode: (tableSize === 3 || tableSize === 4) ? (rawJp !== false) : false,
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

  socket.on('join_room', ({ roomCode, nickname, playerId }, callback) => {
    try {
      const code = String(roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        return callback({ ok: false, error: '找不到此房間代碼，請確認是否輸入正確' });
      }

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

  socket.on('change_max_players', ({ maxPlayers, jackpotMode, fourPlayerJackpotMode }, callback) => {
    const { roomCode, playerId } = socket.data || {};
    const room = rooms.get(roomCode);
    if (!room || room.status !== 'WAITING') return;
    if (room.hostPlayerId !== playerId) {
      return callback && callback({ ok: false, error: '只有房主可以修改桌數設定' });
    }
    const num = Number(maxPlayers);
    if (![3, 4, 5, 6].includes(num) || num < room.players.length) {
      return callback && callback({ ok: false, error: '人數設定無效或小於目前房內人數' });
    }
    const rawJp = jackpotMode !== undefined ? jackpotMode : fourPlayerJackpotMode;
    room.maxPlayers = num;
    room.jackpotMode = (num === 3 || num === 4) ? Boolean(rawJp) : false;
    broadcastRoomState(room);
    if (callback) callback({ ok: true });
  });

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
    if (room.players.length !== room.maxPlayers) {
      return callback && callback({ ok: false, error: `目前房內 ${room.players.length} 人，需滿 ${room.maxPlayers} 人才能開局（或請先切換人數設定）` });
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

  socket.on('preview_hand', ({ frontIds, middleIds, backIds }, callback) => {
    const { roomCode, playerId } = socket.data || {};
    const room = rooms.get(roomCode);
    if (!room || room.status !== 'PLAYING') return;
    const player = room.players.find(p => p.playerId === playerId);
    if (!player) return;

    try {
      const jpRank = room.jackpotCard ? room.jackpotCard.rank : null;
      const cardMap = new Map(player.hand.map(c => [c.id, c]));
      const f = (frontIds || []).map(id => cardMap.get(id)).filter(Boolean);
      const m = (middleIds || []).map(id => cardMap.get(id)).filter(Boolean);
      const b = (backIds || []).map(id => cardMap.get(id)).filter(Boolean);

      const frontEval = f.length === 3 ? evaluateFront(f, jpRank) : null;
      const middleEval = m.length === 5 ? evaluateFive(m, jpRank) : null;
      const backEval = b.length === 5 ? evaluateFive(b, jpRank) : null;

      callback({ ok: true, frontEval, middleEval, backEval });
    } catch (e) {
      callback({ ok: false, error: e.message });
    }
  });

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

      const handMap = new Map(player.hand.map(c => [c.id, c]));
      const combinedIds = [...frontIds, ...middleIds, ...backIds];
      const uniqueCheck = new Set(combinedIds);
      if (uniqueCheck.size !== 13 || combinedIds.some(id => !handMap.has(id))) {
        return callback({ ok: false, error: '卡牌驗證失敗：偵測到無效或重複的卡牌' });
      }

      const frontCards = frontIds.map(id => handMap.get(id));
      const middleCards = middleIds.map(id => handMap.get(id));
      const backCards = backIds.map(id => handMap.get(id));
      const jpRank = room.jackpotCard ? room.jackpotCard.rank : null;

      const arranged = resolveFoulsAndArrange(frontCards, middleCards, backCards, jpRank);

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
  console.log(`台灣十三支（蒼龍彩金／打槍制）伺服器已啟動！`);
  console.log(`本機連線網址: http://localhost:${PORT}`);
  console.log(`==================================================`);
});
