const socket = io();
const state = {
  playerId: localStorage.getItem('poker13_playerId') || null,
  roomCode: localStorage.getItem('poker13_roomCode') || null,
  nickname: localStorage.getItem('poker13_nickname') || '',
  fourColorDeck: localStorage.getItem('poker13_fourColor') !== 'false',
  room: null, hand: [], frontIds: [], middleIds: [], backIds: [],
  selectedCardIds: [], hasSubmitted: false, submittedArrangement: null,
  jackpotRank: null, lastHandSig: ''
};
let previewRequestSeq = 0;
let previewDebounceTimer = null;

const $ = (id) => document.getElementById(id);
const screens = { lobby: $('screenLobby'), waiting: $('screenWaiting'), game: $('screenGame'), result: $('screenResult') };

// 注入零延遲觸控 CSS（消除手機 300ms 點擊延遲與卡頓動畫）
(function injectFastTouchStyles() {
  if (document.getElementById('fastTouchStyle')) return;
  const style = document.createElement('style');
  style.id = 'fastTouchStyle';
  style.textContent = `
    button, .btn, .btn-small, .poker-card, .empty-slot, .lane-row, .lane-slots, .room-code-display {
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
      user-select: none;
      -webkit-user-select: none;
    }
    .poker-card {
      transition: transform 0.06s ease-out, outline 0.06s ease-out !important;
      will-change: transform;
    }
  `;
  document.head.appendChild(style);
})();

// 高辨識度 SVG 花色圖示（黑桃尖頂分明、梅花三圓瓣飽滿）
const SUIT_SVGS = {
  S: `<svg viewBox="0 0 24 24" style="width:1em;height:1em;display:inline-block;vertical-align:-0.12em;fill:currentColor;"><path d="M12 2C9 6.5 3.5 10.2 3.5 14.3c0 2.6 2 4.5 4.4 4.5 1.5 0 2.8-.7 3.5-1.8-.3 2.1-1.3 3.7-2.9 4.5h7c-1.6-.8-2.6-2.4-2.9-4.5.7 1.1 2 1.8 3.5 1.8 2.4 0 4.4-1.9 4.4-4.5C20.5 10.2 15 6.5 12 2z"/></svg>`,
  H: `<svg viewBox="0 0 24 24" style="width:1em;height:1em;display:inline-block;vertical-align:-0.12em;fill:currentColor;"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`,
  D: `<svg viewBox="0 0 24 24" style="width:1em;height:1em;display:inline-block;vertical-align:-0.12em;fill:currentColor;"><path d="M12 2L4.2 12 12 22l7.8-10L12 2z"/></svg>`,
  C: `<svg viewBox="0 0 24 24" style="width:1em;height:1em;display:inline-block;vertical-align:-0.12em;fill:currentColor;"><path d="M12 2.4a4.2 4.2 0 0 0-4.2 4.2c0 1.4.7 2.7 1.8 3.5A4.3 4.3 0 0 0 3.2 14a4.3 4.3 0 0 0 4.3 4.3c1.6 0 3-.8 3.8-2.1-.3 2.2-1.3 3.9-2.8 4.8h7c-1.5-.9-2.5-2.6-2.8-4.8.8 1.3 2.2 2.1 3.8 2.1a4.3 4.3 0 0 0 4.3-4.3 4.3 4.3 0 0 0-6.4-3.9 4.2 4.2 0 0 0 1.8-3.5A4.2 4.2 0 0 0 12 2.4z"/></svg>`
};

function getSuitColorHex(suitCode) {
  if (state.fourColorDeck) {
    if (suitCode === 'S') return '#0f172a'; // 黑桃：深墨黑
    if (suitCode === 'C') return '#15803d'; // 梅花：森林綠
    if (suitCode === 'H') return '#dc2626'; // 紅心：正紅色
    if (suitCode === 'D') return '#2563eb'; // 方塊：寶石藍
  }
  return (suitCode === 'H' || suitCode === 'D') ? '#dc2626' : '#0f172a';
}

function renderSuitGraphic(suitCode) {
  return SUIT_SVGS[suitCode] || '';
}

function showScreen(name) {
  Object.values(screens).forEach(el => el.classList.remove('active'));
  screens[name].classList.add('active');
}

function showToast(msg, ms = 2500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.add('hidden'), ms);
}

function parseTableMode(val) {
  const [numStr, mode] = String(val || '4_jackpot').split('_');
  const maxPlayers = Number(numStr);
  const jackpotMode = (maxPlayers === 3 || maxPlayers === 4) && mode === 'jackpot';
  return { maxPlayers, jackpotMode };
}

function encodeTableMode(room) {
  if (room.maxPlayers === 3 || room.maxPlayers === 4) {
    return room.jackpotMode ? `${room.maxPlayers}_jackpot` : `${room.maxPlayers}_standard`;
  }
  return `${room.maxPlayers}_standard`;
}

// 綁定無延遲點擊（pointerdown 立即執行，並防止後續 click 重複觸發）
function bindFastTap(el, handler) {
  if (!el) return;
  let lastTrigger = 0;
  const trigger = (e) => {
    if (e.type === 'pointerdown' && e.button !== undefined && e.button !== 0) return;
    const now = performance.now();
    if (now - lastTrigger < 120) return;
    lastTrigger = now;
    handler(e);
  };
  el.addEventListener('pointerdown', trigger);
}

window.addEventListener('DOMContentLoaded', () => {
  if (state.nickname) $('inputNickname').value = state.nickname;
  if (state.roomCode) $('inputRoomCode').value = state.roomCode;
  setupQuickBar();
  setupFourColorToggle();
});

function setupFourColorToggle() {
  const dockBtns = document.querySelector('.dock-buttons');
  if (!dockBtns || $('btnToggleFourColor')) return;
  const btn = document.createElement('button');
  btn.id = 'btnToggleFourColor';
  btn.type = 'button';
  btn.className = 'btn-small';
  btn.style.cssText = 'background:#0f766e;color:#fff;border:1px solid #14b8a6;';
  btn.textContent = state.fourColorDeck ? '🎨 四色牌：開' : '🎨 四色牌：關';
  bindFastTap(btn, () => {
    state.fourColorDeck = !state.fourColorDeck;
    localStorage.setItem('poker13_fourColor', String(state.fourColorDeck));
    btn.textContent = state.fourColorDeck ? '🎨 四色牌：開' : '🎨 四色牌：關';
    renderBoard();
    if (state.room) renderGameSidebar(state.room);
    if (state.room?.status === 'RESULT') renderResultScreen(state.room);
    showToast(state.fourColorDeck ? '已開啟四色辨識牌面（黑桃黑／梅花綠／紅心紅／方塊藍）' : '已切換為傳統黑紅雙色牌面');
  });
  dockBtns.insertBefore(btn, dockBtns.firstChild);
}

socket.on('connect', () => {
  if (state.roomCode && state.playerId) {
    socket.emit('join_room', { roomCode: state.roomCode, nickname: state.nickname, playerId: state.playerId }, (res) => {
      if (res.ok && res.reconnected) showToast('已自動恢復連線！');
      else if (!res.ok) { localStorage.removeItem('poker13_roomCode'); state.roomCode = null; }
    });
  }
});

$('btnCreateRoom').onclick = () => {
  const nickname = $('inputNickname').value.trim();
  const { maxPlayers, jackpotMode } = parseTableMode($('selectTableMode').value);
  if (!nickname) return showToast('請輸入遊戲暱稱');
  socket.emit('create_room', { nickname, maxPlayers, jackpotMode, playerId: state.playerId }, (res) => {
    if (!res.ok) return showToast(res.error);
    saveSession(res.playerId, res.roomCode, nickname);
  });
};

$('btnJoinRoom').onclick = () => {
  const nickname = $('inputNickname').value.trim();
  const roomCode = $('inputRoomCode').value.trim().toUpperCase();
  if (!nickname || !roomCode) return showToast('請輸入暱稱與房間代碼');
  socket.emit('join_room', { roomCode, nickname, playerId: state.playerId }, (res) => {
    if (!res.ok) return showToast(res.error);
    saveSession(res.playerId, res.roomCode, nickname);
  });
};

function saveSession(playerId, roomCode, nickname) {
  Object.assign(state, { playerId, roomCode, nickname });
  localStorage.setItem('poker13_playerId', playerId);
  localStorage.setItem('poker13_roomCode', roomCode);
  localStorage.setItem('poker13_nickname', nickname);
}

$('btnLeaveRoom').onclick = () => { localStorage.removeItem('poker13_roomCode'); location.reload(); };
$('displayRoomCode').onclick = () => { navigator.clipboard?.writeText(state.roomCode); showToast(`已複製房號：${state.roomCode}`); };
$('btnToggleReady').onclick = () => socket.emit('toggle_ready', {}, (r) => r?.ok && showToast(r.isReady ? '已準備' : '已取消準備'));
$('waitingChangeTableMode').onchange = (e) => {
  const { maxPlayers, jackpotMode } = parseTableMode(e.target.value);
  socket.emit('change_max_players', { maxPlayers, jackpotMode }, (r) => r && !r.ok && showToast(r.error));
};
$('btnStartGame').onclick = () => socket.emit('start_game', {}, (r) => r && !r.ok && showToast(r.error));
$('btnNextRound').onclick = () => socket.emit('start_game', {}, (r) => r && !r.ok && showToast(r.error));

socket.on('room_state', (room) => {
  state.room = room;
  state.jackpotRank = room.jackpotCard ? room.jackpotCard.rank : null;
  $('topRoomInfo').classList.remove('hidden');
  $('headerRoomCode').textContent = room.roomCode;
  $('headerRound').textContent = room.roundNumber;
  const jp = $('headerJackpotBadge');
  jp.textContent = room.jackpotEnabled ? '彩金開啟' : '無彩金模式';
  jp.style.background = room.jackpotEnabled ? '#b45309' : '#475569';

  if (room.status === 'WAITING') { showScreen('waiting'); renderWaitingRoom(room); }
  else if (room.status === 'PLAYING') { showScreen('game'); renderGameSidebar(room); renderBoard(); }
  else if (room.status === 'RESULT') { showScreen('result'); renderResultScreen(room); }
});

socket.on('personal_state', (data) => {
  const rawHand = data.hand || [];
  state.jackpotRank = data.jackpotRank || null;
  const sig = rawHand.map((c, idx) => c.id || `${idx}_${c.suit}_${c.rank}`).slice().sort().join('|');
  const isNew = sig !== state.lastHandSig;
  state.lastHandSig = sig;

  if (isNew || state.hand.length !== rawHand.length) {
    state.hand = rawHand.map((c, idx) => ({
      ...c,
      uid: c.id || `c_${idx}_${c.suit}_${c.rank}`
    }));
  }

  state.hasSubmitted = data.hasSubmitted;
  state.submittedArrangement = data.submittedArrangement;

  if (data.hasSubmitted && data.submittedArrangement) {
    const matchUids = (arr) => {
      const used = new Set();
      return arr.map(sc => {
        const found = state.hand.find(hc => !used.has(hc.uid) && ((sc.id && hc.uid === sc.id) || (hc.suit === sc.suit && hc.rank === sc.rank)));
        if (found) { used.add(found.uid); return found.uid; }
        return null;
      }).filter(Boolean);
    };
    state.frontIds = matchUids(data.submittedArrangement.front);
    state.middleIds = matchUids(data.submittedArrangement.middle);
    state.backIds = matchUids(data.submittedArrangement.back);
    state.selectedCardIds = [];
  } else if (isNew) {
    state.frontIds = []; state.middleIds = []; state.backIds = []; state.selectedCardIds = [];
  }
  renderBoard();
});

function renderWaitingRoom(room) {
  $('displayRoomCode').textContent = room.roomCode;
  $('displayMaxPlayers').textContent = room.maxPlayers;

  let ruleDesc = '無彩金（52張標準・發13張）';
  if (room.maxPlayers === 3) {
    ruleDesc = room.jackpotEnabled
      ? '彩金開啟（52張翻1張彩金・剩51張發17棄4）'
      : '無彩金（52張一副牌・發13張）';
  } else if (room.maxPlayers === 4) {
    ruleDesc = room.jackpotEnabled
      ? '蒼龍彩金（65張加黑桃翻1張・剩64張發16棄3）'
      : '無彩金（52張標準・發13張）';
  } else if (room.maxPlayers === 5) {
    ruleDesc = '無彩金（65張加1花色・發13張）';
  } else if (room.maxPlayers === 6) {
    ruleDesc = '無彩金（78張加2花色・發13張）';
  }
  $('displayJackpotStatus').textContent = ruleDesc;

  const isHost = room.hostPlayerId === state.playerId;
  $('hostTableControl').classList.toggle('hidden', !isHost);
  $('btnStartGame').classList.toggle('hidden', !isHost);
  if (isHost) {
    $('waitingChangeTableMode').value = encodeTableMode(room);
    $('btnStartGame').disabled = !(room.players.length === room.maxPlayers && room.players.every(p => p.isReady));
  }
  const me = room.players.find(p => p.playerId === state.playerId);
  if (me) {
    $('btnToggleReady').textContent = me.isReady ? '取消準備' : '準備完成';
    $('btnToggleReady').className = me.isReady ? 'btn btn-secondary' : 'btn btn-warning';
  }
  $('waitingPlayerList').innerHTML = room.players.map(p => `
    <div class="player-card ${p.isReady ? 'ready' : ''}">
      <div><strong>${esc(p.nickname)}</strong> ${p.isHost ? '<span class="badge">房主</span>' : ''} ${!p.isConnected ? '<span class="status-offline">(斷線中)</span>' : ''}</div>
      <div>${p.isReady ? '✅ 已準備' : '⏳ 未準備'}</div>
    </div>`).join('');
}

function renderGameSidebar(room) {
  $('gamePlayersStatus').innerHTML = room.players.map(p => `
    <div class="mini-player-item">
      <span>${esc(p.nickname)}</span>
      ${!p.isConnected ? '<span class="status-offline">斷線中</span>' : p.hasSubmitted ? '<span class="status-done">✔ 已排好</span>' : '<span class="status-thinking">排牌中...</span>'}
    </div>`).join('');
  if (room.deckInfo) {
    const extra = room.deckInfo.extraSuitsUsed?.length ? `（加牌：${room.deckInfo.extraSuitsUsed.join('、')}）` : '';
    $('deckStatusText').textContent = `牌組：${room.deckInfo.totalCards} 張${extra}`;
  }
  const jpBox = $('jackpotCardBox');
  if (room.jackpotEnabled && room.jackpotCard) {
    jpBox.classList.remove('hidden');
    const jpEl = $('jackpotCardDisplay');
    jpEl.innerHTML = `${renderSuitGraphic(room.jackpotCard.suit)} ${room.jackpotCard.label}（所有 ${room.jackpotCard.label} 為彩金牌）`;
    jpEl.className = 'mini-card';
    jpEl.style.color = getSuitColorHex(room.jackpotCard.suit);
  } else jpBox.classList.add('hidden');
}

function getLaneArray(lane) {
  if (lane === 'front') return state.frontIds;
  if (lane === 'middle') return state.middleIds;
  return state.backIds;
}

function setupQuickBar() {
  const dock = document.querySelector('.hand-dock');
  if (!dock || $('quickAssignBar')) return;
  const bar = document.createElement('div');
  bar.id = 'quickAssignBar';
  bar.style.cssText = 'display:flex;gap:8px;margin-bottom:8px;position:relative;z-index:9999;';
  [
    { id: 'btnQuickFront', lane: 'front', text: '⬆ 放入頭墩(3)', bg: '#d97706' },
    { id: 'btnQuickMiddle', lane: 'middle', text: '⬆ 放入中墩(5)', bg: '#2563eb' },
    { id: 'btnQuickBack', lane: 'back', text: '⬆ 放入尾墩(5)', bg: '#16a34a' }
  ].forEach(c => {
    const b = document.createElement('button');
    b.id = c.id;
    b.type = 'button';
    b.className = 'btn';
    b.dataset.lane = c.lane;
    b.textContent = c.text;
    b.style.cssText = `background:${c.bg};flex:1;padding:10px 6px;font-size:13px;cursor:pointer;`;
    bindFastTap(b, (e) => { e.stopPropagation(); moveSelectedToLane(c.lane); });
    bar.appendChild(b);
  });
  dock.insertBefore(bar, $('unassignedPool'));

  document.querySelectorAll('#screenGame .lane-row').forEach(row => {
    const lane = row.dataset.lane;
    if (!lane) return;
    bindFastTap(row, (e) => {
      if (e.target.closest('.poker-card')) return;
      if (!state.hasSubmitted && state.selectedCardIds.length > 0) moveSelectedToLane(lane);
    });
    row.ondragover = (e) => e.preventDefault();
    row.ondrop = (e) => {
      e.preventDefault();
      const uid = e.dataTransfer?.getData('text/plain');
      if (uid) assignCardsToLane([uid], lane);
    };
  });
}

function sanitizeLaneIds() {
  const validSet = new Set(state.hand.map(c => c.uid));
  state.frontIds = [...new Set(state.frontIds)].filter(uid => validSet.has(uid));
  state.middleIds = [...new Set(state.middleIds)].filter(uid => validSet.has(uid) && !state.frontIds.includes(uid));
  state.backIds = [...new Set(state.backIds)].filter(uid => validSet.has(uid) && !state.frontIds.includes(uid) && !state.middleIds.includes(uid));
  state.selectedCardIds = [...new Set(state.selectedCardIds)].filter(uid => validSet.has(uid));
}

function assignCardsToLane(uids, lane) {
  if (state.hasSubmitted) return;
  sanitizeLaneIds();
  const validSet = new Set(state.hand.map(c => c.uid));
  const arr = getLaneArray(lane);
  const toPlace = [...new Set(uids)].filter(uid => validSet.has(uid) && !arr.includes(uid));
  if (!toPlace.length) return;

  const limits = { front: 3, middle: 5, back: 5 };
  const names = { front: '頭墩', middle: '中墩', back: '尾墩' };
  const space = limits[lane] - arr.length;

  if (space <= 0) return showToast(`${names[lane]}已經滿了（最多 ${limits[lane]} 張）`);
  if (toPlace.length > space) return showToast(`${names[lane]}最多只能再放 ${space} 張（你選了 ${toPlace.length} 張）`);

  toPlace.forEach(uid => {
    removeCardFromLanes(uid);
    getLaneArray(lane).push(uid);
  });
  const placedSet = new Set(toPlace);
  state.selectedCardIds = state.selectedCardIds.filter(uid => !placedSet.has(uid));
  renderBoard();
}

function moveSelectedToLane(lane) {
  if (state.hasSubmitted) return;
  sanitizeLaneIds();
  if (!state.selectedCardIds.length) return showToast('請先點選下方手牌（被選中的牌會向上浮起）');
  assignCardsToLane(state.selectedCardIds, lane);
}

function removeCardFromLanes(uid) {
  state.frontIds = state.frontIds.filter(x => x !== uid);
  state.middleIds = state.middleIds.filter(x => x !== uid);
  state.backIds = state.backIds.filter(x => x !== uid);
}

// 局部更新單張手牌選取外觀（不重建 DOM、不發網路封包，達成毫秒級即時反應）
function togglePoolCardSelectionInstant(uid, cardEl) {
  const idx = state.selectedCardIds.indexOf(uid);
  const willSelect = idx < 0;
  if (willSelect) {
    state.selectedCardIds.push(uid);
    cardEl.classList.add('selected');
    cardEl.style.transform = 'translateY(-10px)';
    cardEl.style.outline = '3px solid #38bdf8';
  } else {
    state.selectedCardIds.splice(idx, 1);
    cardEl.classList.remove('selected');
    cardEl.style.transform = '';
    cardEl.style.outline = '';
  }
  const hasSel = state.selectedCardIds.length > 0;
  document.querySelectorAll('#screenGame .empty-slot').forEach(slot => {
    slot.classList.toggle('can-place', hasSel);
  });
}

function createCardElement(card, inLane = null) {
  const isSel = !inLane && state.selectedCardIds.includes(card.uid);
  const isJackpotCard = state.jackpotRank !== null && card.rank === state.jackpotRank;
  const suitColor = getSuitColorHex(card.suit);
  const suitSvg = renderSuitGraphic(card.suit);

  const el = document.createElement('div');
  el.className = `poker-card ${card.color} ${isSel ? 'selected' : ''}`;
  // 僅桌機滑鼠支援拖曳，手機觸控不掛 draggable 以消除點擊延遲
  el.draggable = !state.hasSubmitted && window.matchMedia('(pointer: fine)').matches;
  el.dataset.cardId = card.uid;
  el.style.color = suitColor;

  if (isJackpotCard) {
    el.style.background = 'linear-gradient(145deg, #fef08a, #facc15)';
    el.style.borderColor = '#ca8a04';
  }
  if (isSel) {
    el.style.transform = 'translateY(-10px)';
    el.style.outline = '3px solid #38bdf8';
  }

  el.innerHTML = `
    <div class="card-top" style="pointer-events:none;color:${suitColor};line-height:1.15;">
      <div style="font-weight:800;">${card.label}</div>
      <div style="font-size:13px;margin-top:1px;">${suitSvg}</div>
    </div>
    <div class="card-center" style="pointer-events:none;color:${suitColor};font-size:22px;display:flex;flex-direction:column;align-items:center;justify-content:center;">
      ${suitSvg}
      ${isJackpotCard ? '<span style="font-size:10px;line-height:1;color:#92400e;font-weight:900;margin-top:1px;">★彩金</span>' : ''}
    </div>
  `;

  if (!state.hasSubmitted) {
    bindFastTap(el, (e) => {
      e.stopPropagation();
      if (inLane) {
        removeCardFromLanes(card.uid);
        renderBoard();
      } else {
        togglePoolCardSelectionInstant(card.uid, el);
      }
    });
    if (el.draggable) {
      el.ondragstart = (e) => {
        e.dataTransfer?.setData('text/plain', card.uid);
      };
    }
  }
  return el;
}

function schedulePreviewRequest(map) {
  clearTimeout(previewDebounceTimer);
  previewDebounceTimer = setTimeout(() => {
    const toRawIds = (uids) => uids.map(u => map.get(u)?.id).filter(Boolean);
    const seq = ++previewRequestSeq;
    socket.emit('preview_hand', {
      frontIds: toRawIds(state.frontIds),
      middleIds: toRawIds(state.middleIds),
      backIds: toRawIds(state.backIds)
    }, (res) => {
      if (seq !== previewRequestSeq || !res?.ok) return;
      if ($('evalFront')) $('evalFront').textContent = res.frontEval ? `【${res.frontEval.name}】` : `還差 ${3 - state.frontIds.length} 張`;
      if ($('evalMiddle')) $('evalMiddle').textContent = res.middleEval ? `【${res.middleEval.name}】` : `還差 ${5 - state.middleIds.length} 張`;
      if ($('evalBack')) $('evalBack').textContent = res.backEval ? `【${res.backEval.name}】` : `還差 ${5 - state.backIds.length} 張`;
    });
  }, 90);
}

function renderBoard() {
  setupQuickBar();
  setupFourColorToggle();
  sanitizeLaneIds();
  const map = new Map(state.hand.map(c => [c.uid, c]));
  const slotContainers = document.querySelectorAll('#screenGame .lane-slots');

  [
    { lane: 'front', ids: state.frontIds, max: 3, idx: 0, elId: 'slotsFront' },
    { lane: 'middle', ids: state.middleIds, max: 5, idx: 1, elId: 'slotsMiddle' },
    { lane: 'back', ids: state.backIds, max: 5, idx: 2, elId: 'slotsBack' }
  ].forEach(cfg => {
    const container = $(cfg.elId) || slotContainers[cfg.idx];
    if (!container) return;
    container.innerHTML = '';
    bindFastTap(container, (e) => {
      if (!e.target.closest('.poker-card') && state.selectedCardIds.length > 0) moveSelectedToLane(cfg.lane);
    });
    cfg.ids.forEach(uid => {
      const c = map.get(uid);
      if (c) container.appendChild(createCardElement(c, cfg.lane));
    });
    for (let i = cfg.ids.length; i < cfg.max; i++) {
      const s = document.createElement('div');
      s.className = `empty-slot ${!state.hasSubmitted && state.selectedCardIds.length > 0 ? 'can-place' : ''}`;
      s.textContent = '+';
      bindFastTap(s, (e) => {
        e.stopPropagation();
        if (state.selectedCardIds.length > 0) moveSelectedToLane(cfg.lane);
        else showToast('請先點選下方手牌');
      });
      container.appendChild(s);
    }
  });

  const used = new Set([...state.frontIds, ...state.middleIds, ...state.backIds]);
  const pool = $('unassignedPool');
  pool.innerHTML = '';
  state.hand.filter(c => !used.has(c.uid)).forEach(c => pool.appendChild(createCardElement(c, null)));

  const hintEl = $('handInstructionText');
  if (hintEl) {
    const discardCount = state.hand.length - 13;
    hintEl.textContent = discardCount > 0
      ? `發 ${state.hand.length} 張牌：請選出 13 張放入三墩，其餘 ${discardCount} 張將自動棄牌（金色★為本局彩金牌）`
      : '待分配手牌（點擊選取後點上方牌墩放入，或直接拖曳）';
  }

  const btn = $('btnSubmitHand');
  btn.disabled = state.hasSubmitted || used.size !== 13;
  btn.textContent = state.hasSubmitted ? '✔ 已確認排牌，等待其他玩家' : `確認排牌 (${used.size}/13)`;

  const sb = $('swapNoticeBanner');
  if (state.hasSubmitted && state.submittedArrangement?.wasSwapped) {
    sb.classList.remove('hidden');
    sb.innerHTML = `<strong>🔄 系統已自動調整倒水牌墩：</strong>${state.submittedArrangement.swapLogs.join('；')}`;
  } else sb.classList.add('hidden');

  // 先立即更新未滿墩的張數提示，滿墩牌型交由防抖動非同步查詢
  if ($('evalFront') && state.frontIds.length < 3) $('evalFront').textContent = `還差 ${3 - state.frontIds.length} 張`;
  if ($('evalMiddle') && state.middleIds.length < 5) $('evalMiddle').textContent = `還差 ${5 - state.middleIds.length} 張`;
  if ($('evalBack') && state.backIds.length < 5) $('evalBack').textContent = `還差 ${5 - state.backIds.length} 張`;

  schedulePreviewRequest(map);
}

bindFastTap($('btnSortRank'), () => { state.hand.sort((a, b) => b.rank - a.rank || b.suitOrder - a.suitOrder); renderBoard(); });
bindFastTap($('btnSortSuit'), () => { state.hand.sort((a, b) => b.suitOrder - a.suitOrder || b.rank - a.rank); renderBoard(); });
bindFastTap($('btnClearLanes'), () => { if (!state.hasSubmitted) { state.frontIds = []; state.middleIds = []; state.backIds = []; state.selectedCardIds = []; renderBoard(); } });
bindFastTap($('btnSmartFill'), () => {
  if (state.hasSubmitted || state.hand.length < 13) return;
  const s = [...state.hand].sort((a, b) => b.rank - a.rank);
  state.backIds = s.slice(0, 5).map(c => c.uid);
  state.middleIds = s.slice(5, 10).map(c => c.uid);
  state.frontIds = s.slice(10, 13).map(c => c.uid);
  state.selectedCardIds = [];
  renderBoard();
});
$('btnSubmitHand').onclick = () => {
  const map = new Map(state.hand.map(c => [c.uid, c]));
  const toRawIds = (uids) => uids.map(u => map.get(u)?.id).filter(Boolean);
  socket.emit('submit_hand', {
    frontIds: toRawIds(state.frontIds),
    middleIds: toRawIds(state.middleIds),
    backIds: toRawIds(state.backIds)
  }, (res) => {
    if (!res.ok) return showToast(res.error);
    showToast(res.arrangedHand.wasSwapped ? '偵測到倒水，系統已自動為您整墩互換！' : '排牌已確認！', 4000);
  });
};

function renderResultScreen(room) {
  $('resultRoundNum').textContent = room.roundNumber;
  const isHost = room.hostPlayerId === state.playerId;
  $('btnNextRound').classList.toggle('hidden', !isHost);
  $('waitHostNextHint').classList.toggle('hidden', isHost);

  const results = room.lastRoundResults || [];
  $('scoreSummaryBody').innerHTML = results.map(r => `
    <tr>
      <td><strong>${esc(r.nickname)}</strong></td>
      <td class="${sc(r.shootScore)}">${fs(r.shootScore)}</td>
      <td class="${sc(r.homeRunScore)}">${fs(r.homeRunScore)}</td>
      <td class="${sc(r.specialBonusScore)}">${fs(r.specialBonusScore)}</td>
      <td class="${sc(r.jackpotScore)}">${fs(r.jackpotScore)}</td>
      <td class="${sc(r.roundTotalScore)}" style="font-size:16px;">${fs(r.roundTotalScore)}</td>
      <td><strong>${r.cumulativeTotalScore}</strong></td>
    </tr>`).join('');

  $('playersShowdownGrid').innerHTML = results.map(r => {
    const h = r.arrangedHand;
    const badges = [];
    if (h.wasSwapped) badges.push('🔄 倒水自動互換');
    if (r.isHomeRunWinner) badges.push(`⚾ 全壘打 (+${r.homeRunScore})`);
    if (r.shootTargets?.length) badges.push(`🔫 打槍 ${r.shootTargets.join('、')}`);
    r.specialBonusItems.forEach(sp => badges.push(`✨ ${sp.label} (${sp.detail})`));
    r.jackpotHits.forEach(jp => badges.push(`🎰 ${jp.name} (+${jp.points})`));
    const details = r.laneDetails.map(d => {
      const tag = d.isShoot ? '【打槍】' : (d.net === 0 ? '【和局】' : '');
      return `<div>vs ${esc(d.opponentName)}：頭(${sym(d.front)}) 中(${sym(d.middle)}) 尾(${sym(d.back)}) ${tag} → <strong>${fs(d.net)}</strong></div>`;
    }).join('');
    return `
      <div class="showdown-card">
        <h4><span>${esc(r.nickname)}</span><span class="${sc(r.roundTotalScore)}">${fs(r.roundTotalScore)} 柱</span></h4>
        <div style="margin-bottom:8px;">${badges.map(b => `<span class="tag-badge">${b}</span>`).join('')}</div>
        <div class="showdown-lane"><strong>頭墩 [${h.frontEval.name}]：</strong>${mini(h.front)}</div>
        <div class="showdown-lane"><strong>中墩 [${h.middleEval.name}]：</strong>${mini(h.middle)}</div>
        <div class="showdown-lane"><strong>尾墩 [${h.backEval.name}]：</strong>${mini(h.back)}</div>
        <div style="margin-top:8px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.12);font-size:12px;color:#cbd5e1;">${details}</div>
      </div>`;
  }).join('');
}

const mini = (cards) => cards.map(c => {
  const isJp = state.jackpotRank !== null && c.rank === state.jackpotRank;
  const suitColor = getSuitColorHex(c.suit);
  return `<span class="mini-card" style="color:${suitColor};${isJp ? 'background:#fef08a;border:1px solid #ca8a04;' : ''}">${renderSuitGraphic(c.suit)}${c.label}</span>`;
}).join(' ');
const sym = (v) => v === 1 ? '勝' : (v === -1 ? '負' : '平');
const fs = (n) => n > 0 ? `+${n}` : `${n}`;
const sc = (n) => n > 0 ? 'pos-score' : (n < 0 ? 'neg-score' : '');
const esc = (s) => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
