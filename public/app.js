const socket = io();
const state = {
  playerId: localStorage.getItem('poker13_playerId') || null,
  roomCode: localStorage.getItem('poker13_roomCode') || null,
  nickname: localStorage.getItem('poker13_nickname') || '',
  room: null, hand: [], frontIds: [], middleIds: [], backIds: [],
  selectedCardIds: [], hasSubmitted: false, submittedArrangement: null
};

const $ = (id) => document.getElementById(id);
const screens = { lobby: $('screenLobby'), waiting: $('screenWaiting'), game: $('screenGame'), result: $('screenResult') };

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

window.addEventListener('DOMContentLoaded', () => {
  if (state.nickname) $('inputNickname').value = state.nickname;
  if (state.roomCode) $('inputRoomCode').value = state.roomCode;
  setupQuickBar();
});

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
  const maxPlayers = Number($('selectMaxPlayers').value);
  if (!nickname) return showToast('請輸入遊戲暱稱');
  socket.emit('create_room', { nickname, maxPlayers, playerId: state.playerId }, (res) => {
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
$('waitingChangeMaxPlayers').onchange = (e) => socket.emit('change_max_players', { maxPlayers: Number(e.target.value) }, (r) => r && !r.ok && showToast(r.error));
$('btnStartGame').onclick = () => socket.emit('start_game', {}, (r) => r && !r.ok && showToast(r.error));
$('btnNextRound').onclick = () => socket.emit('start_game', {}, (r) => r && !r.ok && showToast(r.error));

socket.on('room_state', (room) => {
  state.room = room;
  $('topRoomInfo').classList.remove('hidden');
  $('headerRoomCode').textContent = room.roomCode;
  $('headerRound').textContent = room.roundNumber;
  const jp = $('headerJackpotBadge');
  jp.textContent = room.jackpotEnabled ? '彩金開啟' : '彩金關閉';
  jp.style.background = room.jackpotEnabled ? '#b45309' : '#475569';

  if (room.status === 'WAITING') { showScreen('waiting'); renderWaitingRoom(room); }
  else if (room.status === 'PLAYING') { showScreen('game'); renderGameSidebar(room); }
  else if (room.status === 'RESULT') { showScreen('result'); renderResultScreen(room); }
});

socket.on('personal_state', (data) => {
  const isNew = JSON.stringify(state.hand.map(c => c.id)) !== JSON.stringify(data.hand.map(c => c.id));
  state.hand = data.hand || [];
  state.hasSubmitted = data.hasSubmitted;
  state.submittedArrangement = data.submittedArrangement;
  if (data.hasSubmitted && data.submittedArrangement) {
    state.frontIds = data.submittedArrangement.front.map(c => c.id);
    state.middleIds = data.submittedArrangement.middle.map(c => c.id);
    state.backIds = data.submittedArrangement.back.map(c => c.id);
  } else if (isNew) {
    state.frontIds = []; state.middleIds = []; state.backIds = []; state.selectedCardIds = [];
  }
  renderBoard();
});

function renderWaitingRoom(room) {
  $('displayRoomCode').textContent = room.roomCode;
  $('displayMaxPlayers').textContent = room.maxPlayers;
  $('displayJackpotStatus').textContent = room.jackpotEnabled ? '開啟（3~4人局）' : '自動關閉（5~6人局）';
  const isHost = room.hostPlayerId === state.playerId;
  $('hostTableControl').classList.toggle('hidden', !isHost);
  $('btnStartGame').classList.toggle('hidden', !isHost);
  if (isHost) {
    $('waitingChangeMaxPlayers').value = String(room.maxPlayers);
    $('btnStartGame').disabled = !(room.players.length >= 3 && room.players.every(p => p.isReady));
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
    $('jackpotCardDisplay').textContent = `${room.jackpotCard.suitSymbol}${room.jackpotCard.label}`;
    $('jackpotCardDisplay').className = `mini-card ${room.jackpotCard.color}`;
  } else jpBox.classList.add('hidden');
}

// ==================== 放入牌墩邏輯（自動適配任何 HTML 格子容器名稱） ====================
function setupQuickBar() {
  const dock = document.querySelector('.hand-dock');
  if (!dock || $('quickAssignBar')) return;
  const bar = document.createElement('div');
  bar.id = 'quickAssignBar';
  bar.style.cssText = 'display:flex;gap:8px;margin-bottom:8px;';
  [
    { lane: 'front', text: '⬆ 放入頭墩(3)', bg: '#d97706' },
    { lane: 'middle', text: '⬆ 放入中墩(5)', bg: '#2563eb' },
    { lane: 'back', text: '⬆ 放入尾墩(5)', bg: '#16a34a' }
  ].forEach(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = c.text;
    b.style.cssText = `background:${c.bg};flex:1;padding:10px 6px;font-size:13px;`;
    b.onclick = (e) => { e.stopPropagation(); moveSelectedToLane(c.lane); };
    bar.appendChild(b);
  });
  dock.insertBefore(bar, $('unassignedPool'));
}

function moveSelectedToLane(lane) {
  if (state.hasSubmitted) return;
  if (!state.selectedCardIds.length) return showToast('請先點選下方手牌（被選中的牌會向上浮起）');
  const limits = { front: 3, middle: 5, back: 5 };
  const names = { front: '頭墩', middle: '中墩', back: '尾墩' };
  const arr = lane === 'front' ? state.frontIds : lane === 'middle' ? state.middleIds : state.backIds;
  const space = limits[lane] - arr.length;
  if (space <= 0) return showToast(`${names[lane]}已經滿了（最多 ${limits[lane]} 張）`);
  if (state.selectedCardIds.length > space) return showToast(`${names[lane]}最多只能再放 ${space} 張（你選了 ${state.selectedCardIds.length} 張）`);

  state.selectedCardIds.forEach(id => { removeCardFromLanes(id); arr.push(id); });
  state.selectedCardIds = [];
  renderBoard();
}

function removeCardFromLanes(id) {
  state.frontIds = state.frontIds.filter(x => x !== id);
  state.middleIds = state.middleIds.filter(x => x !== id);
  state.backIds = state.backIds.filter(x => x !== id);
}

function createCardElement(card, inLane = null) {
  const el = document.createElement('div');
  el.className = `poker-card ${card.color} ${state.selectedCardIds.includes(card.id) ? 'selected' : ''}`;
  el.innerHTML = `<div class="card-top" style="pointer-events:none;">${card.label}<br>${card.suitSymbol}</div><div class="card-center" style="pointer-events:none;">${card.suitSymbol}</div>`;
  if (!state.hasSubmitted) {
    el.onclick = (e) => {
      e.stopPropagation();
      if (inLane) { removeCardFromLanes(card.id); }
      else {
        const idx = state.selectedCardIds.indexOf(card.id);
        if (idx >= 0) state.selectedCardIds.splice(idx, 1);
        else state.selectedCardIds.push(card.id);
      }
      renderBoard();
    };
  }
  return el;
}

// 自動尋找對應牌墩的格子容器（不論 index.html 取什麼 ID 都能精準找到）
function findSlotContainer(laneName, indexOrder) {
  const cap = laneName.charAt(0).toUpperCase() + laneName.slice(1);
  const direct = $(`slots${cap}`) || $(`${laneName}Slots`) || $(`lane${cap}`);
  if (direct) return direct;

  const row = document.querySelector(`.lane-row[data-lane="${laneName}"]`) || document.querySelectorAll('.lane-row')[indexOrder];
  if (row) {
    return row.querySelector('.lane-slots') || row.querySelector('.slots') || row.lastElementChild;
  }
  return null;
}

function renderBoard() {
  setupQuickBar();
  const map = new Map(state.hand.map(c => [c.id, c]));

  [
    { lane: 'front', ids: state.frontIds, max: 3, idx: 0 },
    { lane: 'middle', ids: state.middleIds, max: 5, idx: 1 },
    { lane: 'back', ids: state.backIds, max: 5, idx: 2 }
  ].forEach(cfg => {
    const container = findSlotContainer(cfg.lane, cfg.idx);
    if (!container) return;
    container.innerHTML = '';
    container.onclick = (e) => {
      if (!e.target.closest('.poker-card') && state.selectedCardIds.length > 0) moveSelectedToLane(cfg.lane);
    };
    cfg.ids.forEach(cid => {
      const c = map.get(cid);
      if (c) container.appendChild(createCardElement(c, cfg.lane));
    });
    for (let i = cfg.ids.length; i < cfg.max; i++) {
      const s = document.createElement('div');
      s.className = 'empty-slot';
      s.textContent = '+';
      s.onclick = (e) => {
        e.stopPropagation();
        if (state.selectedCardIds.length > 0) moveSelectedToLane(cfg.lane);
        else showToast('請先點選下方手牌');
      };
      container.appendChild(s);
    }
  });

  const used = new Set([...state.frontIds, ...state.middleIds, ...state.backIds]);
  const pool = $('unassignedPool');
  pool.innerHTML = '';
  state.hand.filter(c => !used.has(c.id)).forEach(c => pool.appendChild(createCardElement(c, null)));

  const btn = $('btnSubmitHand');
  btn.disabled = state.hasSubmitted || used.size !== 13;
  btn.textContent = state.hasSubmitted ? '✔ 已確認排牌，等待其他玩家' : `確認排牌 (${used.size}/13)`;

  const sb = $('swapNoticeBanner');
  if (state.hasSubmitted && state.submittedArrangement?.wasSwapped) {
    sb.classList.remove('hidden');
    sb.innerHTML = `<strong>🔄 系統已自動調整倒水牌墩：</strong>${state.submittedArrangement.swapLogs.join('；')}`;
  } else sb.classList.add('hidden');

  socket.emit('preview_hand', { frontIds: state.frontIds, middleIds: state.middleIds, backIds: state.backIds }, (res) => {
    if (!res?.ok) return;
    const fEl = $('evalFront') || $('frontEval');
    const mEl = $('evalMiddle') || $('middleEval');
    const bEl = $('evalBack') || $('backEval');
    if (fEl) fEl.textContent = res.frontEval ? `【${res.frontEval.name}】` : `還差 ${3 - state.frontIds.length} 張`;
    if (mEl) mEl.textContent = res.middleEval ? `【${res.middleEval.name}】` : `還差 ${5 - state.middleIds.length} 張`;
    if (bEl) bEl.textContent = res.backEval ? `【${res.backEval.name}】` : `還差 ${5 - state.backIds.length} 張`;
  });
}

$('btnSortRank').onclick = () => { state.hand.sort((a, b) => b.rank - a.rank || b.suitOrder - a.suitOrder); renderBoard(); };
$('btnSortSuit').onclick = () => { state.hand.sort((a, b) => b.suitOrder - a.suitOrder || b.rank - a.rank); renderBoard(); };
$('btnClearLanes').onclick = () => { if (!state.hasSubmitted) { state.frontIds = []; state.middleIds = []; state.backIds = []; state.selectedCardIds = []; renderBoard(); } };
$('btnSmartFill').onclick = () => {
  if (state.hasSubmitted || state.hand.length !== 13) return;
  const s = [...state.hand].sort((a, b) => b.rank - a.rank);
  state.backIds = s.slice(0, 5).map(c => c.id);
  state.middleIds = s.slice(5, 10).map(c => c.id);
  state.frontIds = s.slice(10, 13).map(c => c.id);
  state.selectedCardIds = [];
  renderBoard();
};
$('btnSubmitHand').onclick = () => {
  socket.emit('submit_hand', { frontIds: state.frontIds, middleIds: state.middleIds, backIds: state.backIds }, (res) => {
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
      <td class="${sc(r.baseLaneScore)}">${fs(r.baseLaneScore)}</td>
      <td class="${sc(r.specialBonusScore)}">${fs(r.specialBonusScore)}</td>
      <td class="${sc(r.homeRunScore)}">${fs(r.homeRunScore)}</td>
      <td class="${sc(r.shootScore)}">${fs(r.shootScore)}</td>
      <td class="${sc(r.jackpotScore)}">${fs(r.jackpotScore)}</td>
      <td class="${sc(r.roundTotalScore)}" style="font-size:16px;">${fs(r.roundTotalScore)}</td>
      <td><strong>${r.cumulativeTotalScore}</strong></td>
    </tr>`).join('');

  $('playersShowdownGrid').innerHTML = results.map(r => {
    const h = r.arrangedHand;
    const badges = [];
    if (h.wasSwapped) badges.push('🔄 倒水自動互換');
    if (r.isHomeRunWinner) badges.push('⚾ 全壘打');
    r.specialBonusItems.forEach(sp => badges.push(`✨ ${sp.label} (+${sp.points})`));
    r.jackpotHits.forEach(jp => badges.push(`🎰 ${jp.name} (+${jp.points})`));
    const details = r.laneDetails.map(d => `<div>vs ${esc(d.opponentName)}：頭(${sym(d.front)}) 中(${sym(d.middle)}) 尾(${sym(d.back)}) → <strong>${fs(d.net)}</strong></div>`).join('');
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

const mini = (cards) => cards.map(c => `<span class="mini-card ${c.color}">${c.suitSymbol}${c.label}</span>`).join(' ');
const sym = (v) => v === 1 ? '勝' : (v === -1 ? '負' : '平');
const fs = (n) => n > 0 ? `+${n}` : `${n}`;
const sc = (n) => n > 0 ? 'pos-score' : (n < 0 ? 'neg-score' : '');
const esc = (s) => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
