const urlParams = new URLSearchParams(window.location.search);
let roomCode = urlParams.get('room');
if (!roomCode) {
  roomCode = Math.floor(1000 + Math.random() * 9000).toString();
  try { window.history.replaceState({}, '', '?room=' + roomCode); } catch(e) {}
}
document.getElementById('room-label').textContent = 'КОД: ' + roomCode;

let currentScenarioIdx = 0;
let db = null, roomRef = null, latestPlayers = {};

function showLocalScenario(idx) {
  if (typeof SCENARIOS_DB === 'undefined') return;
  currentScenarioIdx = idx % SCENARIOS_DB.length;
  const sc = SCENARIOS_DB[currentScenarioIdx];
  document.getElementById('hud-disaster').textContent = sc.disaster;
  document.getElementById('hud-bunker').textContent = sc.bunker;
  if (roomRef) roomRef.child('scenario').set(sc);
}
showLocalScenario(0);

if (window.tvReady) {
  window.tvReady.then(() => {
    if (typeof QRCode !== 'undefined') {
      const playerUrl = window.location.href.replace('tv.html', 'player.html');
      new QRCode(document.getElementById('qrcode'), {
        text: playerUrl, width: 96, height: 96, colorDark: '#0B2242', colorLight: '#F4EBD9'
      });
    }

    if (typeof firebase !== 'undefined' && typeof FIREBASE_CONFIG !== 'undefined') {
      firebase.initializeApp(FIREBASE_CONFIG);
      db = firebase.database();
      roomRef = db.ref('rooms/' + roomCode);

      roomRef.child('scenario').set(SCENARIOS_DB[currentScenarioIdx]);
      roomRef.child('scenario').on('value', snap => {
        const sc = snap.val();
        if (sc) {
          document.getElementById('hud-disaster').textContent = sc.disaster;
          document.getElementById('hud-bunker').textContent = sc.bunker;
        }
      });

      roomRef.child('lastAction').on('value', snap => {
        const act = snap.val();
        if (!act || Date.now() - act.time > 10000) return;
        const banner = document.getElementById('actionAlert');
        banner.textContent = `⚡ ${act.player}: ${act.text}`;
        banner.style.display = 'block';
        setTimeout(() => { banner.style.display = 'none'; }, 7000);
      });

      roomRef.child('players').on('value', snap => {
        latestPlayers = snap.val() || {};
        const keys = Object.keys(latestPlayers);
        const activeCount = keys.filter(k => !latestPlayers[k].kicked).length;
        const slots = Math.max(1, Math.floor(keys.length / 2));
        document.getElementById('slots-info').textContent = `Мест в бункере: ${slots} (Живых: ${activeCount} из ${keys.length})`;
        renderGrid(latestPlayers);
      });

      roomRef.child('voting').on('value', snap => {
        const v = snap.val();
        if (!v || !v.active) return;
        const aliveIds = Object.keys(latestPlayers).filter(id => !latestPlayers[id].kicked);
        const votedCount = v.votes ? Object.keys(v.votes).length : 0;
        const prog = document.getElementById('voteProgress');
        if (prog) prog.textContent = `Проголосовало: ${votedCount} из ${aliveIds.length}`;
        if (aliveIds.length > 0 && votedCount >= aliveIds.length) finishVoting();
      });
    }
  });
}

function nextScenario() { showLocalScenario(currentScenarioIdx + 1); }

function tryImgChain(img, paths, onAllFail) {
  if (!paths.length) {
    img.style.display = 'none';
    if (onAllFail) onAllFail();
    return;
  }
  const [next, ...rest] = paths;
  img.onerror = () => tryImgChain(img, rest, onAllFail);
  img.src = next;
}

function renderGrid(players) {
  const grid = document.getElementById('grid');
  grid.innerHTML = '';
  Object.entries(players).forEach(([id, p]) => {
    const card = document.createElement('div');
    card.className = 'p-card' + (p.kicked ? ' kicked' : '');
    const c = p.cards || {};
    const invList = c.I ? Object.values(c.I) : [];
    const hands = invList.filter(i => !i.floor && i.item !== 'case' && i.item !== 'cat').slice(-2);
    const floor = invList.filter(i => i.floor || i.item === 'case' || i.item === 'cat').slice(-2);
    const animClass = c.H && c.H.anim ? 'anim-' + c.H.anim : '';

    const g = c.B ? c.B.gender : 'm';
    const suf = (g === 'f' || g === 'old_f') ? '_f' : '_m';
    const skinPaths = [];
    if (c.P && c.P.prof) {
      skinPaths.push(`assets/skins/${c.P.prof}${suf}.png`, `assets/skins/${c.P.prof}.png`);
    }
    if (c.P && c.P.visual) {
      skinPaths.push(`assets/skins/${c.P.visual}${suf}.png`, `assets/skins/${c.P.visual}.png`);
    }
    if (c.B && c.B.skin) skinPaths.push(`assets/skins/${c.B.skin}.png`);
    skinPaths.push(`assets/skins/base${suf}.png`, `assets/skins/base_m.png`);

    card.innerHTML = `
      ${p.kicked ? '<div class="kicked-stamp">ИЗГНАН В ПУСТОШЬ</div>' : ''}
      <div class="p-header">
        <span>${p.name}</span>
        <button class="kick-btn" onclick="toggleKick('${id}', ${!p.kicked})">${p.kicked ? 'Вернуть' : 'Изгнать'}</button>
      </div>
      <div class="p-stage ${animClass}">
        <img class="custom-layer layer-skin" id="skin-${id}">
        ${buildSvgAvatar(c, hands, floor)}
        ${hands[0] ? `<img class="custom-layer layer-hr" id="hr-${id}">` : ''}
        ${hands[1] ? `<img class="custom-layer layer-hl" id="hl-${id}">` : ''}
        ${floor[0] ? `<img class="custom-layer layer-fl" id="fl-${id}">` : ''}
        ${floor[1] ? `<img class="custom-layer layer-fr" id="fr-${id}">` : ''}
      </div>
      <div class="p-stats">
        <div class="p-stat"><b>[B]</b> ${c.B ? c.B.text : '—'}</div>
        <div class="p-stat"><b>[P]</b> ${c.P ? c.P.text : '—'}</div>
        <div class="p-stat"><b>[H]</b> ${c.H ? c.H.text : '—'}</div>
        <div class="p-stat"><b>[M]</b> ${c.M ? c.M.text : '—'}</div>
        <div class="p-stat"><b>[I]</b> ${invList.length ? invList.map(x => x.text).join(' | ') : '—'}</div>
        <div class="p-stat"><b>[F]</b> ${c.F ? c.F.text : '—'}</div>
      </div>
    `;
    grid.appendChild(card);

    const skinEl = document.getElementById(`skin-${id}`);
    skinEl.onload = () => { skinEl.nextElementSibling.style.opacity = 0; };
    tryImgChain(skinEl, skinPaths);

    const loadItem = (elId, obj) => {
      if (!obj) return;
      const el = document.getElementById(elId);
      const paths = [];
      if (obj.img) paths.push(`assets/items/${obj.img}.png`);
      if (obj.item && obj.item !== obj.img) paths.push(`assets/items/${obj.item}.png`);
      tryImgChain(el, paths);
    };
    loadItem(`hr-${id}`, hands[0]);
    loadItem(`hl-${id}`, hands[1]);
    loadItem(`fl-${id}`, floor[0]);
    loadItem(`fr-${id}`, floor[1]);
  });
}
function buildSvgAvatar(c, hands, floor) {
  const g = c.B ? c.B.gender : 'm';
  const isFem = (g === 'f' || g === 'old_f');
  const isOld = (g === 'old' || g === 'old_f');
  const hairCol = isOld ? '#D0D0D0' : (isFem ? '#D9531E' : '#F5C32C');

  const hairPath = isFem
    ? `<path d="M62 76 Q56 26 100 26 Q144 26 138 76 Q146 112 130 118 L125 62 Q100 42 75 62 L70 118 Q54 112 62 76 Z" fill="${hairCol}" stroke="#1A1A1A" stroke-width="3" stroke-linejoin="round"/>
       <path d="M84 33 Q100 40 116 33" fill="none" stroke="#1A1A1A" stroke-width="2"/>`
    : `<path d="M66 66 Q68 28 112 32 Q138 35 134 66 Q124 46 98 48 Q78 50 66 66 Z" fill="${hairCol}" stroke="#1A1A1A" stroke-width="3" stroke-linejoin="round"/>
       <path d="M96 32 Q114 22 126 36" fill="none" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round"/>`;

  const vis = c.P ? c.P.visual : '';
  let outfit = '', hat = '';
  if (vis === 'chef') {
    outfit = `<path d="M68 105 L132 105 L136 170 L64 170 Z" fill="#FFFFFF" stroke="#1A1A1A" stroke-width="3"/>
              <line x1="106" y1="105" x2="106" y2="170" stroke="#1A1A1A" stroke-width="2"/>
              <circle cx="98" cy="122" r="2.5" fill="#1A1A1A"/><circle cx="98" cy="138" r="2.5" fill="#1A1A1A"/><circle cx="98" cy="154" r="2.5" fill="#1A1A1A"/>`;
    hat = `<path d="M72 46 C55 26, 80 12, 100 18 C120 12, 145 26, 128 46 Z" fill="#FFFFFF" stroke="#1A1A1A" stroke-width="3"/>
           <rect x="74" y="42" width="52" height="8" fill="#FFFFFF" stroke="#1A1A1A" stroke-width="2.5"/>`;
  } else if (vis === 'doctor') {
    outfit = `<path d="M68 105 L132 105 L136 170 L64 170 Z" fill="#FFFFFF" stroke="#1A1A1A" stroke-width="3"/>
              <path d="M88 105 L100 132 L112 105" fill="#184A8C" stroke="#1A1A1A" stroke-width="2"/>
              <path d="M82 108 Q80 136 94 136 Q106 136 116 108" fill="none" stroke="#444" stroke-width="3"/>
              <circle cx="94" cy="138" r="5" fill="#CCC" stroke="#1A1A1A" stroke-width="2"/>`;
    hat = `<line x1="68" y1="46" x2="132" y2="46" stroke="#333" stroke-width="4"/>
           <circle cx="100" cy="44" r="9" fill="#E0E0E0" stroke="#1A1A1A" stroke-width="2.5"/>
           <circle cx="100" cy="44" r="3" fill="#1A1A1A"/>`;
  } else if (vis === 'builder') {
    outfit = `<rect x="64" y="152" width="72" height="10" fill="#6D4C41" stroke="#1A1A1A" stroke-width="2.5"/>
              <rect x="94" y="150" width="12" height="14" fill="#F5C32C" stroke="#1A1A1A" stroke-width="2"/>`;
    hat = `<path d="M66 48 Q100 14 134 48 Z" fill="#F5C32C" stroke="#1A1A1A" stroke-width="3"/>
           <rect x="60" y="46" width="80" height="6" rx="3" fill="#F5C32C" stroke="#1A1A1A" stroke-width="2.5"/>
           <rect x="93" y="28" width="14" height="10" rx="2" fill="#FFF" stroke="#1A1A1A" stroke-width="2"/>`;
  } else if (vis === 'suit') {
    outfit = `<path d="M68 105 L132 105 L136 170 L64 170 Z" fill="#2C3E50" stroke="#1A1A1A" stroke-width="3"/>
              <polygon points="86,105 114,105 100,142" fill="#FFFFFF" stroke="#1A1A1A" stroke-width="2"/>
              <polygon points="100,108 95,142 100,154 105,142" fill="#C83E37" stroke="#1A1A1A" stroke-width="1.5"/>`;
  }

  const fType = c.M ? c.M.face : 'happy';
  let face = `<path d="M82 59 Q89 55 95 60" fill="none" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round"/>
              <path d="M105 60 Q111 55 118 59" fill="none" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round"/>
              <ellipse cx="89" cy="68" rx="3.2" ry="4.2" fill="#1A1A1A"/>
              <ellipse cx="111" cy="68" rx="3.2" ry="4.2" fill="#1A1A1A"/>
              <path d="M84 80 Q100 98 116 80 Z" fill="#FFFFFF" stroke="#1A1A1A" stroke-width="2.5"/>`;
  if (fType === 'glasses') {
    face = `<circle cx="88" cy="68" r="9" fill="rgba(255,255,255,0.75)" stroke="#1A1A1A" stroke-width="3"/>
            <circle cx="112" cy="68" r="9" fill="rgba(255,255,255,0.75)" stroke="#1A1A1A" stroke-width="3"/>
            <line x1="97" y1="68" x2="103" y2="68" stroke="#1A1A1A" stroke-width="3"/>
            <circle cx="88" cy="68" r="2.5" fill="#1A1A1A"/><circle cx="112" cy="68" r="2.5" fill="#1A1A1A"/>
            <path d="M86 84 Q100 94 114 84" fill="none" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round"/>`;
  } else if (fType === 'sick') {
    face = `<path d="M83 64 L93 72 M93 64 L83 72 M107 64 L117 72 M117 64 L107 72" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round"/>
            <path d="M87 88 Q100 78 113 88" fill="none" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round"/>
            <line x1="106" y1="84" x2="124" y2="76" stroke="#FFF" stroke-width="4" stroke-linecap="round"/>
            <line x1="106" y1="84" x2="124" y2="76" stroke="#C83E37" stroke-width="1.5"/>`;
  }
  const wrinkles = isOld ? `<path d="M90 50 Q100 48 110 50 M92 54 Q100 52 108 54" fill="none" stroke="#A67C65" stroke-width="1.5"/>` : '';
  const drawHandItem = (item, isLeft) => {
    if (!item) return '';
    if (item === 'pan') {
      return isLeft
        ? `<line x1="56" y1="158" x2="22" y2="146" stroke="#222" stroke-width="5" stroke-linecap="round"/><ellipse cx="16" cy="144" rx="15" ry="7" fill="#333" stroke="#1A1A1A" stroke-width="2.5"/><ellipse cx="16" cy="144" rx="10" ry="4" fill="#555"/>`
        : `<line x1="144" y1="158" x2="178" y2="146" stroke="#222" stroke-width="5" stroke-linecap="round"/><ellipse cx="184" cy="144" rx="15" ry="7" fill="#333" stroke="#1A1A1A" stroke-width="2.5"/><ellipse cx="184" cy="144" rx="10" ry="4" fill="#555"/>`;
    }
    if (item === 'guitar') {
      return isLeft
        ? `<g transform="translate(36,155) rotate(-25)"><ellipse cx="0" cy="0" rx="13" ry="17" fill="#D2691E" stroke="#1A1A1A" stroke-width="2.5"/><circle cx="0" cy="-2" r="5" fill="#3E1F08"/><rect x="-3" y="-38" width="6" height="24" fill="#8B4513" stroke="#1A1A1A" stroke-width="2"/></g>`
        : `<g transform="translate(164,155) rotate(25)"><ellipse cx="0" cy="0" rx="13" ry="17" fill="#D2691E" stroke="#1A1A1A" stroke-width="2.5"/><circle cx="0" cy="-2" r="5" fill="#3E1F08"/><rect x="-3" y="-38" width="6" height="24" fill="#8B4513" stroke="#1A1A1A" stroke-width="2"/></g>`;
    }
    if (item === 'medkit') {
      const x = isLeft ? 28 : 144;
      const cx = isLeft ? 40 : 156;
      const hx = isLeft ? 36 : 152;
      return `<rect x="${x}" y="152" width="28" height="22" rx="4" fill="#FFFFFF" stroke="#1A1A1A" stroke-width="2.5"/><path d="M${cx} 156 h4 v14 h-4 z M${hx} 161 h14 v4 h-14 z" fill="#C83E37"/>`;
    }
    return '';
  };

  const drawFloorItem = (item, isLeft) => {
    if (!item) return '';
    if (item === 'case') {
      const x = isLeft ? 10 : 150;
      return `<rect x="${x}" y="176" width="40" height="32" rx="4" fill="#6D4C41" stroke="#1A1A1A" stroke-width="2.5"/><path d="M${x+13} 176 v-5 h14 v5" fill="none" stroke="#1A1A1A" stroke-width="2.5"/><rect x="${x+8}" y="176" width="4" height="32" fill="#F5C32C"/><rect x="${x+28}" y="176" width="4" height="32" fill="#F5C32C"/>`;
    }
    if (item === 'cat') {
      const cx = isLeft ? 30 : 170;
      const p1 = isLeft ? '21,168 24,157 29,167' : '161,168 164,157 169,167';
      const p2 = isLeft ? '31,167 36,157 39,168' : '171,167 176,157 179,168';
      return `<path d="M${cx} 202 Q${isLeft ? 8 : 192} 195 ${isLeft ? 12 : 188} 182" fill="none" stroke="#FF9800" stroke-width="4" stroke-linecap="round"/><ellipse cx="${cx}" cy="196" rx="13" ry="15" fill="#FF9800" stroke="#1A1A1A" stroke-width="2.5"/><circle cx="${cx}" cy="177" r="11" fill="#FF9800" stroke="#1A1A1A" stroke-width="2.5"/><polygon points="${p1}" fill="#FF9800" stroke="#1A1A1A" stroke-width="2"/><polygon points="${p2}" fill="#FF9800" stroke="#1A1A1A" stroke-width="2"/><circle cx="${cx-4}" cy="176" r="1.5" fill="#1A1A1A"/><circle cx="${cx+4}" cy="176" r="1.5" fill="#1A1A1A"/>`;
    }
    return '';
  };

  return `<svg viewBox="0 0 200 240" width="140" height="150">
    ${floor[0] ? drawFloorItem(floor[0].item, true) : ''}
    ${floor[1] ? drawFloorItem(floor[1].item, false) : ''}
    <rect x="76" y="165" width="18" height="45" rx="6" fill="#184A8C" stroke="#1A1A1A" stroke-width="3"/>
    <rect x="106" y="165" width="18" height="45" rx="6" fill="#184A8C" stroke="#1A1A1A" stroke-width="3"/>
    <path d="M68 208 h28 v11 h-32 z" fill="#2B2B2B" stroke="#1A1A1A" stroke-width="2.5"/>
    <path d="M104 208 h28 v11 h-28 z" fill="#2B2B2B" stroke="#1A1A1A" stroke-width="2.5"/>
    <path d="M68 105 L132 105 L136 170 L64 170 Z" fill="#184A8C" stroke="#1A1A1A" stroke-width="3"/>
    <line x1="100" y1="105" x2="100" y2="170" stroke="#F5C32C" stroke-width="5"/>
    <circle cx="100" cy="130" r="7" fill="#F5C32C" stroke="#1A1A1A" stroke-width="2"/>
    ${outfit}
    <g class="arm-l"><rect x="48" y="108" width="16" height="48" rx="8" fill="#184A8C" stroke="#1A1A1A" stroke-width="3"/><circle cx="56" cy="158" r="8" fill="#FAD2B8" stroke="#1A1A1A" stroke-width="2.5"/>${hands[1] ? drawHandItem(hands[1].item, true) : ''}</g>
    <g class="arm-r"><rect x="136" y="108" width="16" height="48" rx="8" fill="#184A8C" stroke="#1A1A1A" stroke-width="3"/><circle cx="144" cy="158" r="8" fill="#FAD2B8" stroke="#1A1A1A" stroke-width="2.5"/>${hands[0] ? drawHandItem(hands[0].item, false) : ''}</g>
    <circle cx="67" cy="74" r="6" fill="#FAD2B8" stroke="#1A1A1A" stroke-width="2.5"/>
    <circle cx="133" cy="74" r="6" fill="#FAD2B8" stroke="#1A1A1A" stroke-width="2.5"/>
    <circle cx="100" cy="72" r="32" fill="#FAD2B8" stroke="#1A1A1A" stroke-width="3"/>
    ${hairPath}${wrinkles}${face}${hat}
  </svg>`;
}

function toggleKick(id, status) { if (roomRef) roomRef.child('players/' + id + '/kicked').set(status); }
function clearRoom() { if (roomRef && confirm('Очистить всех игроков?')) roomRef.child('players').remove(); }

function startVoting() {
  if (!roomRef) return;
  roomRef.child('voting').set({ active: true, votes: {} });
  document.getElementById('voteStartBtn').style.display = 'none';
  document.getElementById('voteEndBtn').style.display = 'inline-block';
  document.getElementById('voteModal').style.display = 'flex';
  document.getElementById('voteModalTitle').textContent = 'Идёт тайное голосование...';
  document.getElementById('voteResultsList').innerHTML = '<p id="voteProgress">Ожидаем голоса со смартфонов...</p>';
}

function finishVoting() {
  if (!roomRef) return;
  roomRef.child('voting').once('value', snap => {
    const v = snap.val() || {};
    const votes = v.votes || {};
    roomRef.child('voting/active').set(false);
    document.getElementById('voteStartBtn').style.display = 'inline-block';
    document.getElementById('voteEndBtn').style.display = 'none';

    const tally = {};
    Object.values(votes).forEach(targetId => { tally[targetId] = (tally[targetId] || 0) + 1; });

    const list = document.getElementById('voteResultsList');
    list.innerHTML = '';
    let maxVotes = 0, kickedId = null;

    Object.entries(tally).sort((a, b) => b[1] - a[1]).forEach(([targetId, count]) => {
      const pName = latestPlayers[targetId] ? latestPlayers[targetId].name : 'Неизвестный';
      list.innerHTML += `<div class="vote-row"><span>${pName}</span><span>Голосов: ${count}</span></div>`;
      if (count > maxVotes) { maxVotes = count; kickedId = targetId; }
    });

    if (kickedId && maxVotes > 0) {
      roomRef.child('players/' + kickedId + '/kicked').set(true);
      document.getElementById('voteModalTitle').textContent = `Изгнан: ${latestPlayers[kickedId].name}!`;
    } else {
      document.getElementById('voteModalTitle').textContent = 'Никто не набрал голосов';
    }
    document.getElementById('voteModal').style.display = 'flex';
  });
}

function closeVoteModal() { document.getElementById('voteModal').style.display = 'none'; }

let timerInt = null;
function startTimer(sec) {
  stopTimer();
  let left = sec;
  updateTimerUI(left);
  timerInt = setInterval(() => {
    left--;
    updateTimerUI(left);
    if (left <= 0) stopTimer();
  }, 1000);
}
function stopTimer() { clearInterval(timerInt); }
function updateTimerUI(s) {
  const m = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  document.getElementById('timer').textContent = `${m}:${ss}`;
}

function toggleRadio() {
  const a = document.getElementById('bgAudio');
  const b = document.getElementById('radioBtn');
  if (a.paused) { a.volume = 0.4; a.play().then(() => b.textContent = '⏸ Пауза Радио').catch(() => alert('Добавьте файл bg_music.mp3 в папку с игрой')); }
  else { a.pause(); b.textContent = '🔊 Радио (bg_music.mp3)'; }
}

function setCustomBg(input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    document.body.style.backgroundImage = `linear-gradient(rgba(11, 34, 66, 0.55), rgba(11, 34, 66, 0.65)), url('${e.target.result}')`;
    document.body.style.backgroundSize = 'cover';
    document.body.style.backgroundPosition = 'center';
  };
  reader.readAsDataURL(file);
}
