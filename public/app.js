/**
 * 台灣十三支多人連線前端控制邏輯 (手機/平板/電腦 100% 順暢放牌版)
 */
const socket = io();

const state = {
  playerId: localStorage.getItem('poker13_playerId') || null,
  roomCode: localStorage.getItem('poker13_roomCode') || null,
  nickname: localStorage.getItem('poker13_nickname') || '',
  room: null,
  hand: [],
  frontIds: [],
  middleIds: [],
  backIds: [],
  selectedCardIds: [],
  hasSubmitted: false,
  submittedArrangement: null
};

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

function showToast(msg, duration = 2600) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.add('hidden'), duration);
}

window.addEventListener('DOMContentLoaded', () => {
  if (state.nickname) document.getElementById('inputNickname').value = state.nickname;
  if (state.roomCode) document.getElementById('inputRoomCode').value = state.roomCode;
  initLaneControls();
});

socket.on('connect', () => {
  if (state.roomCode && state.playerId) {
    socket.emit('join_room', {
      roomCode: state.roomCode,
      nickname: state.nickname,
      playerId: state.playerId
    }, (res) => {
      if (res.ok && res.reconnected) {
        showToast('已自動重新連線並恢復遊戲狀態！');
      } else if (!res.ok) {
        localStorage.removeItem('poker13_roomCode');
        state.roomCode = null;
      }
    });
  }
});

// ==================== 大廳與等待室操作 ====================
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

document.getElementById('displayRoomCode').addEventListener('click', () => {
  if (!state.roomCode) return;
  navigator.clipboard?.writeText(state.roomCode);
  showToast(`已複製房間代碼：${state.roomCode}`);
});

document.getElementById('btnToggleReady').addEventListener('click', () => {
  socket.emit('toggle_ready', {}, (res) => {
    if (res && res.ok) showToast(res.isReady ? '已切換為準備完成' : '已取消準備');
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

// ==================== 接收伺服器狀態 ====================
socket.on('room_state', (room) => {
  state.room = room;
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
    state.frontIds = [];
    state.middleIds = [];
    state.backIds = [];
    state.selectedCardIds = [];
  }
  renderBoard();
});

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
    startBtn.disabled = !(room.players.length >= 3 && room.players.every(p => p.isReady));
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

// ==================== 雙重保證放牌引擎（點擊牌墩 / 專屬放入按鈕 / 手指直接拖曳） ====================
let activeDrag = null;

function initLaneControls() {
  document.querySelectorAll('.lane-row').forEach(row => {
    const lane = row.dataset.lane;

    // 1. 支援手機觸控與電腦滑鼠點擊整行牌墩放入已選取卡牌
    const handleLaneSelect = (e) => {
      // 若點擊到牌墩內已存在的撲克牌，由撲克牌自己處理退回事件
      if (e.target.closest('.poker-card')) return;
      if (state.selectedCardIds.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        assignMultipleCardsToLane([...state.selectedCardIds], lane);
      }
    };

    row.addEventListener('click', handleLaneSelect);
    row.addEventListener('touchend', (e) => {
      if (!activeDrag && state.selectedCardIds.length > 0 && !e.target.closest('.poker-card')) {
        handleLaneSelect(e);
      }
    });

    // 2. 在每個牌墩右側動態加入一顆顯眼的「放入」按鈕，手機單手更好按
    if (!row.querySelector('.btn-put-lane')) {
      const putBtn = document.createElement('button');
      putBtn.type = 'button';
      putBtn.className = 'btn btn-primary btn-put-lane';
      putBtn.textContent = '放入';
      putBtn.style.padding = '8px 14px';
      putBtn.style.fontSize = '13px';
      putBtn.style.flexShrink = '0';
      putBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.selectedCardIds.length === 0) {
          showToast('請先點選下方手牌（可多選）');
          return;
        }
        assignMultipleCardsToLane([...state.selectedCardIds], lane);
      });
      row.appendChild(putBtn);
    }
  });
}

function createCardElement(card, inLane = null) {
  const isSelected = state.selectedCardIds.includes(card.id);
  const el = document.createElement('div');
  el.className = `poker-card ${card.color} ${isSelected ? 'selected' : ''}`;
  el.dataset.cardId = card.id;
  el.innerHTML = `
    <div class="card-top" style="pointer-events:none;">${card.label}<br>${card.suitSymbol}</div>
    <div class="card-center" style="pointer-events:none;">${card.suitSymbol}</div>
  `;

  if (!state.hasSubmitted) {
    el.style.touchAction = 'none';

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();

      activeDrag = {
        cardId: card.id,
        inLane,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        ghost: null,
        sourceEl: el
      };
    });
  }
  return el;
}

window.addEventListener('pointermove', (e) => {
  if (!activeDrag) return;
  const dx = e.clientX - activeDrag.startX;
  const dy = e.clientY - activeDrag.startY;

  if (!activeDrag.moved && Math.hypot(dx, dy) > 8) {
    activeDrag.moved = true;
    const ghost = activeDrag.sourceEl.cloneNode(true);
    ghost.style.position = 'fixed';
    ghost.style.zIndex = '99999';
    ghost.style.pointerEvents = 'none';
    ghost.style.opacity = '0.92';
    ghost.style.transform = 'scale(1.15)';
    ghost.style.boxShadow = '0 10px 25px rgba(0,0,0,0.6)';
    document.body.appendChild(ghost);
    activeDrag.ghost = ghost;
    activeDrag.sourceEl.style.opacity = '0.35';
  }

  if (activeDrag.moved && activeDrag.ghost) {
    activeDrag.ghost.style.left = `${e.clientX - 24}px`;
    activeDrag.ghost.style.top = `${e.clientY - 34}px`;
  }
});

window.addEventListener('pointerup', (e) => {
  if (!activeDrag) return;
  const drag = activeDrag;
  activeDrag = null;

  if (drag.ghost) drag.ghost.remove();
  if (drag.sourceEl) drag.sourceEl.style.opacity = '1';

  // 情況 A：純點擊卡牌（未拖曳）
  if (!drag.moved) {
    if (drag.inLane) {
      removeCardFromLanes(drag.cardId);
      renderBoard();
    } else {
      if (state.selectedCardIds.includes(drag.cardId)) {
        state.selectedCardIds = state.selectedCardIds.filter(id => id !== drag.cardId);
      } else {
        state.selectedCardIds.push(drag.cardId);
      }
      renderBoard();
    }
    return;
  }

  // 情況 B：手指/滑鼠拖曳拉到目標位置放開（使用座標矩形碰撞偵測，100% 精準命中！）
  const dropLane = detectLaneByCoordinates(e.clientX, e.clientY);
  if (dropLane) {
    const idsToMove = state.selectedCardIds.includes(drag.cardId)
      ? [...state.selectedCardIds]
      : [drag.cardId];
    assignMultipleCardsToLane(idsToMove, dropLane);
  } else if (drag.inLane) {
    // 若拖出牌墩放開，則退回下方手牌區
    const poolRect = document.getElementById('unassignedPool')?.getBoundingClientRect();
    if (poolRect && e.clientY >= poolRect.top - 20) {
      removeCardFromLanes(drag.cardId);
      renderBoard();
    }
  }
});

window.addEventListener('pointercancel', () => {
  if (activeDrag) {
    if (activeDrag.ghost) activeDrag.ghost.remove();
    if (activeDrag.sourceEl) activeDrag.sourceEl.style.opacity = '1';
    activeDrag = null;
  }
});

// 透過座標範圍精準判定放開位置屬於頭墩、中墩或尾墩
function detectLaneByCoordinates(x, y) {
  const rows = document.querySelectorAll('.lane-row');
  for (const row of rows) {
    const rect = row.getBoundingClientRect();
    if (x >= rect.left - 10 && x <= rect.right + 10 && y >= rect.top - 8 && y <= rect.bottom + 8) {
      return row.dataset.lane;
    }
  }
  return null;
}

function removeCardFromLanes(cardId) {
  state.frontIds = state.frontIds.filter(id => id !== cardId);
  state.middleIds = state.middleIds.filter(id => id !== cardId);
  state.backIds = state.backIds.filter(id => id !== cardId);
}

function assignMultipleCardsToLane(cardIds, targetLane) {
  if (state.hasSubmitted || !cardIds || cardIds.length === 0) return;
  const limits = { front: 3, middle: 5, back: 5 };
  const targetArr =
    targetLane === 'front' ? state.frontIds :
    targetLane === 'middle' ? state.middleIds : state.backIds;

  let movedCount = 0;
  for (const id of cardIds) {
    if (targetArr.includes(id)) continue;
    if (targetArr.length >= limits[targetLane]) {
      showToast(`${targetLane === 'front' ? '頭墩' : targetLane === 'middle' ? '中墩' : '尾墩'}已滿（最多 ${limits[targetLane]} 張）`);
      break;
    }
    removeCardFromLanes(id);
    targetArr.push(id);
    movedCount++;
  }

  if (movedCount > 0) {
    state.selectedCardIds = [];
    renderBoard();
  }
}

function renderBoard() {
  initLaneControls();
  const cardMap = new Map(state.hand.map(c => [c.id, c]));

  renderLaneSlots('slotsFront', state.frontIds, 3, 'front', cardMap);
  renderLaneSlots('slotsMiddle', state.middleIds, 5, 'middle', cardMap);
  renderLaneSlots('slotsBack', state.backIds, 5, 'back', cardMap);

  const assignedSet = new Set([...state.frontIds, ...state.middleIds, ...state.backIds]);
  const unassignedCards = state.hand.filter(c => !assignedSet.has(c.id));
  const poolEl = document.getElementById('unassignedPool');
  poolEl.innerHTML = '';
  unassignedCards.forEach(c => {
    poolEl.appendChild(createCardElement(c, null));
  });

  // 更新每個牌墩右側「放入」按鈕的提示狀態
  document.querySelectorAll('.btn-put-lane').forEach(btn => {
    btn.disabled = state.hasSubmitted;
    btn.textContent = state.selectedCardIds.length > 0 ? `放入(${state.selectedCardIds.length})` : '放入';
  });

  const totalAssigned = assignedSet.size;
  const submitBtn = document.getElementById('btnSubmitHand');
  if (state.hasSubmitted) {
    submitBtn.disabled = true;
    submitBtn.textContent = '✔ 已確認排牌，等待其他玩家';
  } else {
    submitBtn.disabled = totalAssigned !== 13;
    submitBtn.textContent = `確認排牌 (${totalAssigned}/13)`;
  }

  const swapBanner = document.getElementById('swapNoticeBanner');
  if (state.hasSubmitted && state.submittedArrangement && state.submittedArrangement.wasSwapped) {
    swapBanner.classList.remove('hidden');
    swapBanner.innerHTML = `<strong>🔄 系統已自動調整倒水牌墩：</strong>${state.submittedArrangement.swapLogs.join('；')}`;
  } else {
    swapBanner.classList.add('hidden');
  }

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
  state.selectedCardIds = [];
  renderBoard();
});

document.getElementById('btnSmartFill').addEventListener('click', () => {
  if (state.hasSubmitted || state.hand.length !== 13) return;
  const sorted = [...state.hand].sort((a, b) => b.rank - a.rank);
  state.backIds = sorted.slice(0, 5).map(c => c.id);
  state.middleIds = sorted.slice(5, 10).map(c => c.id);
  state.frontIds = sorted.slice(10, 13).map(c => c.id);
  state.selectedCardIds = [];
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

function sym(v) { return v === 1 ? '勝' : (v === -1 ? '負' : '平'); }
function formatSigned(n) { return n > 0 ? `+${n}` : `${n}`; }
function scoreClass(n) { return n > 0 ? 'pos-score' : (n < 0 ? 'neg-score' : ''); }
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}
