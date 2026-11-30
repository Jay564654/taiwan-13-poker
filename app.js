/**
 * 台灣十三支多人連線前端控制邏輯
 * - 支援點擊選牌放入頭/中/尾墩，也支援滑鼠與觸控拖曳放牌
 * - 支援頁面重新整理或短暫斷線後自動攜帶 playerId 與 roomCode 恢復牌局狀態
 */
const socket = io();

// 應用程式狀態
const state = {
  playerId: localStorage.getItem('poker13_playerId') || null,
  roomCode: localStorage.getItem('poker13_roomCode') || null,
  nickname: localStorage.getItem('poker13_nickname') || '',
  room: null,
  hand: [],           // 完整 13 張手牌物件
  frontIds: [],       // 頭墩 3 張 cardId
  middleIds: [],      // 中墩 5 張 cardId
  backIds: [],        // 尾墩 5 張 cardId
  selectedCardId: null,
  hasSubmitted: false,
  submittedArrangement: null
};

// DOM 快取
const screens = {
  lobby: document.getElementById('screenLobby'),
  waiting: document.getElementById('screenWaiting'),
  game: document.getElementById('screenGame'),
  result: document.getElementById('screenResult')
};

function showScreen(name) {
  Object.values(screens).forEach(el => el.classList.remove('active'));
  screens[name].classList.add('active');
}

function showToast(msg, duration = 3000) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.add('hidden'), duration);
}

// 初始化預設暱稱與自動重連
window.addEventListener('DOMContentLoaded', () => {
  if (state.nickname) {
    document.getElementById('inputNickname').value = state.nickname;
  }
  if (state.roomCode) {
    document.getElementById('inputRoomCode').value = state.roomCode;
  }
});

socket.on('connect', () => {
  // 若瀏覽器存有先前的房號與玩家ID，自動嘗試重新連線恢復狀態
  if (state.roomCode && state.playerId) {
    socket.emit('join_room', {
      roomCode: state.roomCode,
      nickname: state.nickname,
      playerId: state.playerId
    }, (res) => {
      if (res.ok && res.reconnected) {
        showToast('已自動重新連線並恢復遊戲狀態！');
      } else if (!res.ok) {
        // 房間已不存在則清除舊紀錄
        localStorage.removeItem('poker13_roomCode');
        state.roomCode = null;
      }
    });
  }
});

// ==================== 大廳操作 ====================
document.getElementById('btnCreateRoom').addEventListener('click', () => {
  const nickname = document.getElementById('inputNickname').value.trim();
  const maxPlayers = Number(document.getElementById('selectMaxPlayers').value);
  if (!nickname) return showToast('請先輸入您的遊戲暱稱');

  socket.emit('create_room', { nickname, maxPlayers, playerId: state.playerId }, (res) => {
    if (!res.ok) return showToast(res.error);
    saveSession(res.playerId, res.roomCode, nickname);
    showToast(`房間 ${res.roomCode} 建立成功！`);
  });
});

document.getElementById('btnJoinRoom').addEventListener('click', () => {
  const nickname = document.getElementById('inputNickname').value.trim();
  const roomCode = document.getElementById('inputRoomCode').value.trim().toUpperCase();
  if (!nickname) return showToast('請先輸入您的遊戲暱稱');
  if (!roomCode) return showToast('請輸入 6 碼房間代碼');

  socket.emit('join_room', { roomCode, nickname, playerId: state.playerId }, (res) => {
    if (!res.ok) return showToast(res.error);
    saveSession(res.playerId, res.roomCode, nickname);
    showToast(`已成功加入房間 ${res.roomCode}`);
  });
});

function saveSession(playerId, roomCode, nickname) {
  state.playerId = playerId;
  state.roomCode = roomCode;
  state.nickname = nickname;
  localStorage.setItem('poker13_playerId', playerId);
  localStorage.setItem('poker13_roomCode', roomCode);
  localStorage.setItem('poker13_nickname', nickname);
}

document.getElementById('btnLeaveRoom').addEventListener('click', () => {
  localStorage.removeItem('poker13_roomCode');
  state.roomCode = null;
  state.room = null;
  location.reload();
});

// ==================== 等待室操作 ====================
document.getElementById('displayRoomCode').addEventListener('click', () => {
  if (!state.roomCode) return;
  navigator.clipboard?.writeText(state.roomCode);
  showToast(`已複製房間代碼：${state.roomCode}`);
});

document.getElementById('btnToggleReady').addEventListener('click', () => {
  socket.emit('toggle_ready', {}, (res) => {
    if (res && res.ok) {
      showToast(res.isReady ? '已切換為準備完成' : '已取消準備');
    }
  });
});

document.getElementById('waitingChangeMaxPlayers').addEventListener('change', (e) => {
  socket.emit('change_max_players', { maxPlayers: Number(e.target.value) }, (res) => {
    if (res && !res.ok) showToast(res.error);
  });
});

document.getElementById('btnStartGame').addEventListener('click', () => {
  socket.emit('start_game', {}, (res) => {
    if (res && !res.ok) showToast(res.error);
  });
});

document.getElementById('btnNextRound').addEventListener('click', () => {
  socket.emit('start_game', {}, (res) => {
    if (res && !res.ok) showToast(res.error);
  });
});

// ==================== 接收伺服器廣播狀態 ====================
socket.on('room_state', (room) => {
  state.room = room;

  // 更新頂部資訊列
  document.getElementById('topRoomInfo').classList.remove('hidden');
  document.getElementById('headerRoomCode').textContent = room.roomCode;
  document.getElementById('headerRound').textContent = room.roundNumber;
  const jpBadge = document.getElementById('headerJackpotBadge');
  jpBadge.textContent = room.jackpotEnabled ? '彩金開啟' : '彩金關閉';
  jpBadge.style.background = room.jackpotEnabled ? '#b45309' : '#475569';

  if (room.status === 'WAITING') {
    showScreen('waiting');
    renderWaitingRoom(room);
  } else if (room.status === 'PLAYING') {
    showScreen('game');
    renderGameSidebar(room);
  } else if (room.status === 'RESULT') {
    showScreen('result');
    renderResultScreen(room);
  }
});

socket.on('personal_state', (data) => {
  const isNewDeal = JSON.stringify(state.hand.map(c => c.id)) !== JSON.stringify(data.hand.map(c => c.id));
  state.hand = data.hand || [];
  state.hasSubmitted = data.hasSubmitted;
  state.submittedArrangement = data.submittedArrangement;

  if (data.hasSubmitted && data.submittedArrangement) {
    state.frontIds = data.submittedArrangement.front.map(c => c.id);
    state.middleIds = data.submittedArrangement.middle.map(c => c.id);
    state.backIds = data.submittedArrangement.back.map(c => c.id);
  } else if (isNewDeal) {
    // 新一局發牌，清空三墩
    state.frontIds = [];
    state.middleIds = [];
    state.backIds = [];
    state.selectedCardId = null;
  }

  renderBoard();
});

// ==================== 渲染等待室 ====================
function renderWaitingRoom(room) {
  document.getElementById('displayRoomCode').textContent = room.roomCode;
  document.getElementById('displayMaxPlayers').textContent = room.maxPlayers;
  document.getElementById('displayJackpotStatus').textContent = room.jackpotEnabled ? '開啟（3~4人局）' : '自動關閉（5~6人局）';

  const isHost = room.hostPlayerId === state.playerId;
  const hostCtrl = document.getElementById('hostTableControl');
  const startBtn = document.getElementById('btnStartGame');
  const readyBtn = document.getElementById('btnToggleReady');

  if (isHost) {
    hostCtrl.classList.remove('hidden');
    document.getElementById('waitingChangeMaxPlayers').value = String(room.maxPlayers);
    startBtn.classList.remove('hidden');
    const allReady = room.players.length >= 3 && room.players.every(p => p.isReady);
    startBtn.disabled = !allReady;
  } else {
    hostCtrl.classList.add('hidden');
    startBtn.classList.add('hidden');
  }

  const me = room.players.find(p => p.playerId === state.playerId);
  if (me) {
    readyBtn.textContent = me.isReady ? '取消準備' : '準備完成';
    readyBtn.className = me.isReady ? 'btn btn-secondary' : 'btn btn-warning';
  }

  const listEl = document.getElementById('waitingPlayerList');
  listEl.innerHTML = '';
  room.players.forEach(p => {
    const div = document.createElement('div');
    div.className = `player-card ${p.isReady ? 'ready' : ''}`;
    div.innerHTML = `
      <div>
        <strong>${escapeHtml(p.nickname)}</strong>
        ${p.isHost ? '<span class="badge">房主</span>' : ''}
        ${!p.isConnected ? '<span class="status-offline">(斷線中)</span>' : ''}
      </div>
      <div>${p.isReady ? '✅ 已準備' : '⏳ 未準備'}</div>
    `;
    listEl.appendChild(div);
  });
}

// ==================== 渲染遊戲排牌區 ====================
function renderGameSidebar(room) {
  const listEl = document.getElementById('gamePlayersStatus');
  listEl.innerHTML = '';
  room.players.forEach(p => {
    const row = document.createElement('div');
    row.className = 'mini-player-item';
    let statusHtml = p.hasSubmitted
      ? '<span class="status-done">✔ 已排好</span>'
      : '<span class="status-thinking">排牌中...</span>';
    if (!p.isConnected) statusHtml = '<span class="status-offline">斷線中</span>';

    row.innerHTML = `<span>${escapeHtml(p.nickname)}</span>${statusHtml}`;
    listEl.appendChild(row);
  });

  if (room.deckInfo) {
    let deckDesc = `牌組：${room.deckInfo.totalCards} 張`;
    if (room.deckInfo.extraSuitsUsed && room.deckInfo.extraSuitsUsed.length > 0) {
      deckDesc += `（加牌：${room.deckInfo.extraSuitsUsed.join('、')}）`;
    }
    document.getElementById('deckStatusText').textContent = deckDesc;
  }

  const jpBox = document.getElementById('jackpotCardBox');
  const jpDisp = document.getElementById('jackpotCardDisplay');
  if (room.jackpotEnabled && room.jackpotCard) {
    jpBox.classList.remove('hidden');
    jpDisp.textContent = `${room.jackpotCard.suitSymbol}${room.jackpotCard.label}`;
    jpDisp.className = `mini-card ${room.jackpotCard.color}`;
  } else {
    jpBox.classList.add('hidden');
  }
}

function createCardElement(card, inLane = null) {
  const el = document.createElement('div');
  el.className = `poker-card ${card.color} ${state.selectedCardId === card.id ? 'selected' : ''}`;
  el.draggable = !state.hasSubmitted;
  el.dataset.cardId = card.id;
  el.innerHTML = `
    <div class="card-top">${card.label}<br>${card.suitSymbol}</div>
    <div class="card-center">${card.suitSymbol}</div>
  `;

  if (!state.hasSubmitted) {
    // 點擊操作：若牌在牌墩上，點擊直接退回待分配區；若在待分配區，點擊選取/取消選取
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (inLane) {
        removeCardFromLanes(card.id);
        renderBoard();
      } else {
        state.selectedCardId = state.selectedCardId === card.id ? null : card.id;
        renderBoard();
      }
    });

    // 拖曳開始
    el.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', card.id);
    });
  }
  return el;
}

function removeCardFromLanes(cardId) {
  state.frontIds = state.frontIds.filter(id => id !== cardId);
  state.middleIds = state.middleIds.filter(id => id !== cardId);
  state.backIds = state.backIds.filter(id => id !== cardId);
}

function assignCardToLane(cardId, targetLane) {
  if (state.hasSubmitted || !cardId) return;
  const limits = { front: 3, middle: 5, back: 5 };
  const targetArr =
    targetLane === 'front' ? state.frontIds :
    targetLane === 'middle' ? state.middleIds : state.backIds;

  if (targetArr.includes(cardId)) return;
  if (targetArr.length >= limits[targetLane]) {
    showToast(`${targetLane === 'front' ? '頭墩' : targetLane === 'middle' ? '中墩' : '尾墩'}已滿`);
    return;
  }

  removeCardFromLanes(cardId);
  targetArr.push(cardId);
  state.selectedCardId = null;
  renderBoard();
}

// 綁定三墩點擊放牌與拖曳放牌事件
document.querySelectorAll('.lane-row').forEach(row => {
  const lane = row.dataset.lane;
  row.addEventListener('click', () => {
    if (state.selectedCardId) {
      assignCardToLane(state.selectedCardId, lane);
    }
  });
  row.addEventListener('dragover', (e) => e.preventDefault());
  row.addEventListener('drop', (e) => {
    e.preventDefault();
    const cardId = e.dataTransfer.getData('text/plain');
    assignCardToLane(cardId, lane);
  });
});

function renderBoard() {
  const cardMap = new Map(state.hand.map(c => [c.id, c]));

  // 渲染頭、中、尾三墩
  renderLaneSlots('slotsFront', state.frontIds, 3, 'front', cardMap);
  renderLaneSlots('slotsMiddle', state.middleIds, 5, 'middle', cardMap);
  renderLaneSlots('slotsBack', state.backIds, 5, 'back', cardMap);

  // 渲染底部未分配手牌池
  const assignedSet = new Set([...state.frontIds, ...state.middleIds, ...state.backIds]);
  const unassignedCards = state.hand.filter(c => !assignedSet.has(c.id));
  const poolEl = document.getElementById('unassignedPool');
  poolEl.innerHTML = '';
  unassignedCards.forEach(c => {
    poolEl.appendChild(createCardElement(c, null));
  });

  // 更新確認按鈕狀態
  const totalAssigned = assignedSet.size;
  const submitBtn = document.getElementById('btnSubmitHand');
  if (state.hasSubmitted) {
    submitBtn.disabled = true;
    submitBtn.textContent = '✔ 已確認排牌，等待其他玩家';
  } else {
    submitBtn.disabled = totalAssigned !== 13;
    submitBtn.textContent = `確認排牌 (${totalAssigned}/13)`;
  }

  // 顯示倒水自動互換提示
  const swapBanner = document.getElementById('swapNoticeBanner');
  if (state.hasSubmitted && state.submittedArrangement && state.submittedArrangement.wasSwapped) {
    swapBanner.classList.remove('hidden');
    swapBanner.innerHTML = `<strong>🔄 系統已自動調整倒水牌墩：</strong>${state.submittedArrangement.swapLogs.join('；')}`;
  } else {
    swapBanner.classList.add('hidden');
  }

  // 向後端請求即時牌型名稱預覽
  socket.emit('preview_hand', {
    frontIds: state.frontIds,
    middleIds: state.middleIds,
    backIds: state.backIds
  }, (res) => {
    if (!res || !res.ok) return;
    document.getElementById('evalFront').textContent = res.frontEval ? `【${res.frontEval.name}】` : `還差 ${3 - state.frontIds.length} 張`;
    document.getElementById('evalMiddle').textContent = res.middleEval ? `【${res.middleEval.name}】` : `還差 ${5 - state.middleIds.length} 張`;
    document.getElementById('evalBack').textContent = res.backEval ? `【${res.backEval.name}】` : `還差 ${5 - state.backIds.length} 張`;
  });
}

function renderLaneSlots(containerId, cardIds, maxSlots, laneName, cardMap) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  cardIds.forEach(id => {
    const card = cardMap.get(id);
    if (card) container.appendChild(createCardElement(card, laneName));
  });
  for (let i = cardIds.length; i < maxSlots; i++) {
    const slot = document.createElement('div');
    slot.className = 'empty-slot';
    slot.textContent = '+';
    container.appendChild(slot);
  }
}

// 排序與快捷按鈕
document.getElementById('btnSortRank').addEventListener('click', () => {
  state.hand.sort((a, b) => b.rank - a.rank || b.suitOrder - a.suitOrder);
  renderBoard();
});

document.getElementById('btnSortSuit').addEventListener('click', () => {
  state.hand.sort((a, b) => b.suitOrder - a.suitOrder || b.rank - a.rank);
  renderBoard();
});

document.getElementById('btnClearLanes').addEventListener('click', () => {
  if (state.hasSubmitted) return;
  state.frontIds = [];
  state.middleIds = [];
  state.backIds = [];
  state.selectedCardId = null;
  renderBoard();
});

document.getElementById('btnSmartFill').addEventListener('click', () => {
  if (state.hasSubmitted || state.hand.length !== 13) return;
  const sorted = [...state.hand].sort((a, b) => b.rank - a.rank);
  state.backIds = sorted.slice(0, 5).map(c => c.id);
  state.middleIds = sorted.slice(5, 10).map(c => c.id);
  state.frontIds = sorted.slice(10, 13).map(c => c.id);
  renderBoard();
});

document.getElementById('btnSubmitHand').addEventListener('click', () => {
  socket.emit('submit_hand', {
    frontIds: state.frontIds,
    middleIds: state.middleIds,
    backIds: state.backIds
  }, (res) => {
    if (!res.ok) return showToast(res.error);
    if (res.arrangedHand.wasSwapped) {
      showToast('偵測到倒水，系統已自動為您整墩互換！', 4500);
    } else {
      showToast('排牌已確認！');
    }
  });
});

// ==================== 渲染結算畫面 ====================
function renderResultScreen(room) {
  document.getElementById('resultRoundNum').textContent = room.roundNumber;
  const isHost = room.hostPlayerId === state.playerId;
  const nextBtn = document.getElementById('btnNextRound');
  const waitHint = document.getElementById('waitHostNextHint');

  if (isHost) {
    nextBtn.classList.remove('hidden');
    waitHint.classList.add('hidden');
  } else {
    nextBtn.classList.add('hidden');
    waitHint.classList.remove('hidden');
  }

  const results = room.lastRoundResults || [];
  const tbody = document.getElementById('scoreSummaryBody');
  tbody.innerHTML = '';

  results.forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeHtml(r.nickname)}</strong></td>
      <td class="${scoreClass(r.baseLaneScore)}">${formatSigned(r.baseLaneScore)}</td>
      <td class="${scoreClass(r.specialBonusScore)}">${formatSigned(r.specialBonusScore)}</td>
      <td class="${scoreClass(r.homeRunScore)}">${formatSigned(r.homeRunScore)}</td>
      <td class="${scoreClass(r.shootScore)}">${formatSigned(r.shootScore)}</td>
      <td class="${scoreClass(r.jackpotScore)}">${formatSigned(r.jackpotScore)}</td>
      <td class="${scoreClass(r.roundTotalScore)}" style="font-size:16px;">${formatSigned(r.roundTotalScore)}</td>
      <td><strong>${r.cumulativeTotalScore}</strong></td>
    `;
    tbody.appendChild(tr);
  });

  // 渲染各玩家攤牌與頭中尾詳細對戰結果
  const grid = document.getElementById('playersShowdownGrid');
  grid.innerHTML = '';

  results.forEach(r => {
    const card = document.createElement('div');
    card.className = 'showdown-card';
    const h = r.arrangedHand;

    const badges = [];
    if (h.wasSwapped) badges.push('🔄 倒水自動互換');
    if (r.isHomeRunWinner) badges.push('⚾ 全壘打');
    r.specialBonusItems.forEach(sp => badges.push(`✨ ${sp.label} (+${sp.points})`));
    r.jackpotHits.forEach(jp => badges.push(`🎰 ${jp.name} (+${jp.points})`));

    const laneCompareHtml = r.laneDetails.map(d =>
      `<div>vs ${escapeHtml(d.opponentName)}：頭(${sym(d.front)}) 中(${sym(d.middle)}) 尾(${sym(d.back)}) → <strong>${formatSigned(d.net)}</strong></div>`
    ).join('');

    card.innerHTML = `
      <h4>
        <span>${escapeHtml(r.nickname)}</span>
        <span class="${scoreClass(r.roundTotalScore)}">${formatSigned(r.roundTotalScore)} 柱</span>
      </h4>
      <div style="margin-bottom:8px;">${badges.map(b => `<span class="tag-badge">${b}</span>`).join('')}</div>
      <div class="showdown-lane"><strong>頭墩 [${h.frontEval.name}]：</strong>${renderMiniCards(h.front)}</div>
      <div class="showdown-lane"><strong>中墩 [${h.middleEval.name}]：</strong>${renderMiniCards(h.middle)}</div>
      <div class="showdown-lane"><strong>尾墩 [${h.backEval.name}]：</strong>${renderMiniCards(h.back)}</div>
      <div style="margin-top:8px; padding-top:6px; border-top:1px solid rgba(255,255,255,0.12); font-size:12px; color:#cbd5e1;">
        ${laneCompareHtml}
      </div>
    `;
    grid.appendChild(card);
  });
}

function renderMiniCards(cards) {
  return cards.map(c => `<span class="mini-card ${c.color}">${c.suitSymbol}${c.label}</span>`).join(' ');
}

function sym(v) {
  return v === 1 ? '勝' : (v === -1 ? '負' : '平');
}

function formatSigned(n) {
  return n > 0 ? `+${n}` : `${n}`;
}

function scoreClass(n) {
  return n > 0 ? 'pos-score' : (n < 0 ? 'neg-score' : '');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}
