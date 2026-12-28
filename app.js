// Oberfläche + Netzwerk. Der Ersteller ("Host") würfelt und prüft alle Züge, die anderen zeigen nur an.
(function () {
  const $ = (id) => document.getElementById(id);
  const COLORS = ['#e12d39', '#2186eb', '#27ab83', '#8e44ad', '#f07c1b', '#e64980', '#f2c200', '#8d5524', '#1a1a1a'];
  const NAMES = ['Rot', 'Blau', 'Grün', 'Lila', 'Orange', 'Pink', 'Gelb', 'Braun', 'Schwarz'];

  // Farbe je Platz: gewählte Farben zuerst, freie Plätze bekommen die übrigen
  function palette(players) {
    const colors = players.map((p, seat) => (p ? p.color ?? seat : null));
    const free = COLORS.map((_, i) => i).filter((i) => !colors.includes(i));
    colors.forEach((c, seat) => { if (c === null && free.includes(seat)) colors[seat] = free.splice(free.indexOf(seat), 1)[0]; });
    return colors.map((c) => COLORS[c ?? free.shift()]);
  }

  // Feldpositionen in Zelleneinheiten ab der Mitte; mit 4 Armen ergibt das das klassische Kreuz
  function layout(arms) {
    const half = Math.PI / arms, a = 1 / Math.tan(half);
    const b = a + Math.max(0, 1 / (2 * Math.sin(half)) - 1); // Abstand, damit sich Nachbararme nicht überlappen
    const path = [], goals = [], yards = [];
    for (let k = 0; k < arms; k++) {
      const angle = Math.PI + 2 * half * k;
      const at = (ang, r, side) => [Math.cos(ang) * r - Math.sin(ang) * side, Math.sin(ang) * r + Math.cos(ang) * side];
      const next = angle + 2 * half;
      for (let d = 4; d >= 1; d--) path.push(at(angle, b + d, 1));
      path.push(at(angle, a, 1));
      for (let d = 1; d <= 4; d++) path.push(at(next, b + d, -1));
      path.push(at(next, b + 4, 0));
      goals.push([3, 2, 1, 0].map((d) => at(angle, b + d, 0)));
      const [x, y] = at(angle + half, arms === 4 ? 4.5 * Math.SQRT2 : Math.max(b + 3, 2.75 / Math.sin(half)), 0);
      yards.push([[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]].map(([dx, dy]) => [x + dx, y + dy]));
    }
    const size = 2 * Math.max(...[...path, ...yards.flat()].flat().map(Math.abs)) + 2.8; // Rand für die Namen
    const percent = ([x, y]) => [50 + (x / size) * 100, 50 + (y / size) * 100];
    return { path: path.map(percent), goals: goals.map((g) => g.map(percent)), yards: yards.map((h) => h.map(percent)), cell: 92 / size };
  }
  let geo = layout(4);

  // Token pro Tab: damit kommt man nach dem Neuladen auf seinen Platz zurück
  const token = sessionStorage.token || (sessionStorage.token = Math.random().toString(36).slice(2));
  let net, code, isHost = false, view, mySeat = null;
  let room = { players: Array(8).fill(null), state: null }; // nur beim Host
  let local = false;       // Testmodus: alle Farben an einem Bildschirm, ohne Netz
  let selected = null;     // gewählte eigene Figur
  let dragging = false, rolling = false, seenRolls = null, spins = 0;
  const seen = new Map(); // seat -> letzte Meldung (Zeitstempel)
  const online = (seat) => local || seat === 0 || Date.now() - (seen.get(seat) || 0) < 20000;

  const showError = (text) => { $('error').textContent = text; };
  const myName = () => {
    const name = $('name').value.trim() || 'Spieler';
    localStorage.playerName = name;
    return name;
  };

  // ---------- Host ----------
  function publicView() {
    const s = room.state;
    return {
      players: room.players.map((p, seat) => p && { name: p.name, color: p.color ?? seat, online: online(seat) }),
      state: s,
      useCards: room.useCards !== false,
      short: !!room.short,
      media: Media.manifest(),
      moves: s && s.phase === 'move' ? Logic.legalMoves(s, s.die) : [],
      canPass: !!s && Logic.canPass(s),
    };
  }

  function broadcast() {
    if (local) mySeat = room.state ? room.state.turn : 0;
    else sessionStorage.room = JSON.stringify({ code, players: room.players, state: room.state, rejoin: room.rejoin, useCards: room.useCards, short: room.short });
    const v = publicView();
    room.players.forEach((p, seat) => { if (p && seat && !local) net.send(p.token, { type: 'view', view: v, seat }); });
    view = v;
    render();
  }

  function act(seat, action) {
    const s = room.state;
    if (action.type === 'start' && seat === 0 && (!s || s.phase === 'over')) {
      const seats = [...room.players.keys()].filter((i) => room.players[i]);
      if (seats.length < 2) return;
      room.state = Logic.newGame(seats);
      room.state.useCards = room.useCards !== false;
      if (room.short) Logic.startShort(room.state);
    } else if (action.type === 'color') {
      // nur vor dem Start oder zwischen zwei Runden, und nur eine freie Farbe
      const c = action.color;
      if ((s && s.phase !== 'over') || !Number.isInteger(c) || !COLORS[c] || !room.players[seat]) return;
      if (room.players.some((p, i) => p && i !== seat && (p.color ?? i) === c)) return;
      room.players[seat].color = c;
    } else if (!s) return;
    else if (action.type === 'skip' && seat === 0 && s.turn !== 0 && !online(s.turn)) Logic.nextTurn(s);
    else if (s.turn !== seat) return;
    else if (action.type === 'roll') Logic.roll(s, local && action.die ? action.die : 1 + Math.floor(Math.random() * 6));
    else if (action.type === 'move') {
      const player = s.turn;
      const hits = s.phase === 'move' && Logic.legalMoves(s, s.die).some((m) => m.piece === action.piece && m.back === action.back && m.hit);
      if (Logic.move(s, action.piece, action.back) && hits && action.fx) {
        // der Host würfelt die Animation aus, damit alle dieselbe sehen
        s.fx = { seq: (s.fx ? s.fx.seq : 0) + 1, field: Logic.field(player, s.pieces[player][action.piece], s.arms * 10), r: Math.random() };
      }
    }
    else if (action.type === 'pass') Logic.pass(s);
    else if (action.type === 'card') {
      const victim = action.card === 'hunter' && s.pieces[action.player];
      const field = victim ? Logic.field(action.player, victim[action.piece], s.arms * 10) : 0;
      if (Logic.playCard(s, action.card, action) && action.card === 'hunter') {
        s.fx = { seq: (s.fx ? s.fx.seq : 0) + 1, field, r: Math.random() };
      }
    }
    broadcast();
  }

  // Platz für jemand Neuen: zwischen den Runden jeder freie, während der Runde nur wenn der Host es erlaubt
  function findSeat(name) {
    const s = room.state;
    if (!s || s.phase === 'over') return room.players.indexOf(null);
    if (!room.rejoin) return -1;
    // Rückkehr: wer unter gleichem Namen wiederkommt, bekommt den verlassenen Platz samt Figuren
    const old = room.players.findIndex((p, i) => i && p && p.name === name && !online(i));
    if (old > 0) return old;
    // Neueinstieg: nur auf einen freien Arm des laufenden Bretts
    const free = room.players.findIndex((p, i) => !p && i < s.arms);
    if (free > 0) {
      s.seats = [...s.seats, free].sort((a, b) => a - b);
      s.pieces[free] = [-1, -1, -1, -1];
      s.cards[free] = Logic.newCards();
      s.walked[free] = 0;
      s.log = `${name} ist eingestiegen.`;
    }
    return free;
  }

  function fromGuest(msg) {
    let seat = room.players.findIndex((p) => p && p.token === msg.from);
    if (msg.type === 'join') {
      const name = String(msg.name).slice(0, 16);
      if (seat < 0) seat = findSeat(name);
      if (seat < 1) return net.send(msg.from, { type: 'full' });
      const changed = !room.players[seat] || !online(seat);
      // gewählte Farbe behalten; Neue bekommen die ihres Platzes oder die nächste freie
      const used = room.players.map((p, i) => (p && i !== seat ? p.color ?? i : null));
      const color = room.players[seat] ? room.players[seat].color : [seat, ...COLORS.keys()].find((c) => !used.includes(c));
      room.players[seat] = { name, token: msg.from, color };
      seen.set(seat, Date.now());
      if (changed) broadcast();
      else net.send(msg.from, { type: 'view', view: publicView(), seat });
    } else if (seat < 1) return;
    else if (msg.type === 'need') {
      // Mitspieler holt sich Stücke der eigenen Medien ab
      (Array.isArray(msg.parts) ? msg.parts.slice(0, 4) : []).forEach((i) => {
        const data = Media.part(msg.id, i);
        if (data) net.send(msg.from, { type: 'part', id: msg.id, i, data });
      });
    }
    else if (msg.type === 'bye') {
      seen.delete(seat);
      if (!room.state) room.players[seat] = null;
      broadcast();
    } else act(seat, msg);
  }

  // Wer sich nicht mehr meldet, wird als offline angezeigt (in der Lobby nach 1 Minute entfernt)
  function checkPresence() {
    room.players.forEach((p, seat) => {
      if (p && seat && !room.state && Date.now() - (seen.get(seat) || 0) > 60000) room.players[seat] = null;
    });
    if (JSON.stringify(publicView()) !== JSON.stringify(view)) broadcast();
  }

  const status = (ok) => showError(ok ? '' : 'Keine Verbindung zum Vermittler, neuer Versuch …');

  async function host(saved) {
    isHost = true;
    mySeat = 0;
    code = saved ? saved.code : Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
    room = saved ? { players: saved.players, state: saved.state, rejoin: saved.rejoin !== false, useCards: saved.useCards !== false, short: !!saved.short } : { players: [{ name: myName(), token }, ...Array(7).fill(null)], state: null, rejoin: true };
    $('rejoin').checked = room.rejoin;
    $('rejoinRow').hidden = false;
    $('useCards').checked = room.useCards !== false;
    $('short').checked = !!room.short;
    room.players.forEach((p, seat) => { if (p) seen.set(seat, Date.now()); });
    showError('Verbinde …');
    let first = true;
    net = await Net.open(code, 'host', fromGuest, (ok) => {
      status(ok);
      if (!ok || !first) return;
      first = false;
      enterRoom();
      broadcast();
      setInterval(checkPresence, 3000);
    });
  }

  function testLocally() {
    local = isHost = true;
    net = {};
    mySeat = 0;
    const count = Number($('localCount').value);
    // Beispielnamen, damit man sieht, wie es mit Mitspielern aussieht
    const sample = [$('name').value.trim() || 'Du', 'Ben', 'Cara', 'David', 'Emma', 'Finn', 'Greta', 'Hugo'];
    room = { players: sample.map((name, i) => (i < count ? { name } : null)), state: null };
    $('lobby').hidden = true;
    $('room').hidden = false;
    $('invite').hidden = true;
    $('cheat').hidden = false;
    broadcast();
  }

  // ---------- Mitspieler ----------
  async function join(roomCode) {
    if (net) return;
    code = roomCode.trim().toUpperCase();
    if (code.length !== 5) return showError('Der Einladungslink ist unvollständig.');
    const name = myName();
    showError('Verbinde …');
    let lastView = Date.now(), connected = false, shown = '';
    const hello = () => net.send('host', { type: 'join', from: token, name });
    net = {}; // sperrt Doppelklicks, bis die Verbindung steht
    const need = (id, parts) => net.send('host', { type: 'need', from: token, id, parts });
    net = await Net.open(code, token, (msg) => {
      if (msg.type === 'part') {
        lastView = Date.now();
        return Media.receive(msg);
      }
      if (msg.type === 'full') return showError('Kein Platz frei. Läuft die Runde schon: Nimm denselben Namen wie vorher, oder der Host muss das Beitreten erlauben.');
      lastView = Date.now();
      mySeat = msg.seat;
      sessionStorage.joined = code;
      showError('');
      Media.sync(msg.view.media, need);
      const next = JSON.stringify(msg.view);
      if (next === shown) return;
      shown = next;
      view = msg.view;
      enterRoom();
      render();
    }, (ok) => {
      connected = ok;
      if (!ok) return status(false);
      showError('Suche den Raum …');
      setTimeout(hello, 300);
    });
    setInterval(() => {
      if (!connected) return;
      hello();
      if (Date.now() - lastView > 12000) showError('Keine Antwort vom Host. Ist sein Tab offen? Sonst lass dir einen neuen Link schicken.');
    }, 4000);
    window.addEventListener('pagehide', () => net.send('host', { type: 'bye', from: token }));
  }

  const send = (action) => (isHost ? act(local && room.state && room.state.phase !== 'over' ? room.state.turn : 0, action) : net.send('host', { ...action, from: token }));

  // ---------- Anzeige ----------
  function enterRoom() {
    $('lobby').hidden = true;
    $('room').hidden = false;
    history.replaceState(null, '', '#' + code);
  }

  function el(tag, className, parent) {
    const node = document.createElement(tag);
    node.className = className;
    parent.appendChild(node);
    return node;
  }

  // ---------- Würfel ----------
  const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const FACE = { 1: '', 2: 'rotateY(90deg)', 3: 'rotateX(90deg)', 4: 'rotateX(-90deg)', 5: 'rotateY(-90deg)', 6: 'rotateY(180deg)' };
  const SHOW = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  for (let n = 1; n <= 6; n++) {
    const face = el('span', 'face', $('cube'));
    face.style.transform = FACE[n] + ' translateZ(38px)';
    PIPS[n].forEach((i) => {
      const pip = el('i', '', face);
      pip.style.gridColumn = (i % 3) + 1;
      pip.style.gridRow = Math.floor(i / 3) + 1;
    });
  }
  const turnCube = (n) => {
    const [x, y] = SHOW[n];
    $('cube').style.transform = `translateZ(-38px) rotateX(${x + spins * 360}deg) rotateY(${y + spins * 360}deg)`;
  };
  turnCube(1);

  function animateDie(state) {
    if (!state) { seenRolls = null; return; }
    if (seenRolls !== null && state.rolls > seenRolls) {
      rolling = true;
      selected = null;
      spins += 2;
      turnCube(state.die);
      Sound.dice();
      setTimeout(() => { rolling = false; render(); }, 950);
    } else if (state.die && !rolling) turnCube(state.die);
    seenRolls = state.rolls;
  }

  // ---------- Pop-up in der Brettmitte ----------
  let popped = '', announced = 0, seenCard = null;
  function popUp(state, mine) {
    if (!state) { popped = ''; announced = 0; seenCard = null; return; }
    if (rolling) return;
    const name = view.players[state.turn].name;
    let text = '';
    if (state.phase === 'over') text = winText(view.players, state);
    else if (mine && state.phase === 'move') text = view.canPass ? 'Zurückschlagen?' : 'Zieh!';
    else if (mine) text = state.die === 6 || state.tries > 0 ? 'Nochmal!' : local ? `${name} ist dran!` : 'Du bist dran!';
    if (state.phase !== 'over' && state.ranking.length > announced) {
      const seat = state.ranking[state.ranking.length - 1];
      text = `${view.players[seat].name}: Platz ${state.ranking.length}!`;
      setTimeout(render, 1400); // danach erscheint, wer jetzt dran ist
    }
    announced = state.ranking.length;
    if (seenCard !== null && state.cardSeq > seenCard) text = state.cardName + '!';
    seenCard = state.cardSeq;
    // nur bei einer neuen Situation, nicht bei jedem Neuzeichnen
    const key = [state.turn, state.phase, state.rolls, state.cardSeq, text].join('|');
    if (key === popped) return;
    popped = key;
    const pop = $('pop');
    pop.textContent = text;
    pop.classList.remove('show');
    void pop.offsetWidth; // startet die Animation neu
    if (text) pop.classList.add('show');
  }

  // ---------- Hüpfen Feld für Feld ----------
  let hopping = false, skipHop = false, shownPieces = null;

  // true, solange Figuren unterwegs sind: das Brett zeigt so lange noch den alten Stand
  function animateHop(state) {
    if (hopping) return true;
    const before = shownPieces;
    shownPieces = state ? state.pieces.map((own) => [...own]) : null;
    const dragged = skipHop;
    if (!state || !before) return false;
    const trips = [];
    state.pieces.forEach((own, player) => own.forEach((to, piece) => {
      const from = before[player][piece];
      const steps = [];
      if (from === -1 && to === 0) steps.push(0);
      else if (from >= 0 && to >= 0 && from !== to && Math.abs(to - from) <= state.walk) {
        for (let p = from; p !== to;) steps.push((p += Math.sign(to - from)));
      }
      const node = document.querySelector(`.piece[data-key="${player}-${piece}"]`);
      if (steps.length && node) trips.push({ node, player, piece, steps });
    }));
    if (!trips.length) return false;
    skipHop = false;
    if (dragged) return false; // selbst gezogene Figur ist schon am Ziel
    hopping = true;
    document.querySelectorAll('.target, .ghost, .lock').forEach((n) => n.remove());
    document.querySelectorAll('.piece').forEach((n) => { n.disabled = true; n.classList.remove('movable', 'selected'); });
    $('die').disabled = true;
    let i = 0;
    const step = () => {
      const moving = trips.filter((t) => i < t.steps.length);
      if (!moving.length) {
        hopping = false;
        return render();
      }
      moving.forEach((t) => {
        t.node.classList.remove('hop');
        cells.get(spot(t.player, t.steps[i], t.piece).join()).appendChild(t.node);
        void t.node.offsetWidth;
        t.node.classList.add('hop');
      });
      Sound.tap();
      i++;
      setTimeout(step, 200);
    };
    step();
    return true;
  }

  // ---------- Brett ----------
  let cells = new Map();
  const spot = (player, pos, piece) => {
    const length = geo.path.length;
    if (pos < 0) return geo.yards[player][piece];
    return pos < length ? geo.path[Logic.field(player, pos, length)] : geo.goals[player][pos - length];
  };
  const movesOf = (piece) => view.moves.filter((m) => m.piece === piece);
  let pending = null; // vorgemerkter Zug
  function preview(m) {
    pending = m;
    document.querySelectorAll('.ghost').forEach((g) => g.remove());
    document.querySelectorAll('.lock').forEach((l) => l.remove());
    if (!m) return;
    const target = cells.get(spot(mySeat, m.to, m.piece).join());
    const ghost = el('span', 'piece ghost', target);
    ghost.style.setProperty('--color', palette(view.players)[mySeat]);
    // Knopf schwebt direkt an der vorgemerkten Figur, am oberen Rand darunter
    const lock = el('button', 'lock' + (parseFloat(target.style.top) < 14 ? ' below' : ''), $('board'));
    lock.textContent = 'Lock in ✔';
    lock.style.left = Math.min(88, Math.max(12, parseFloat(target.style.left))) + '%';
    lock.style.top = target.style.top;
    lock.onclick = () => moveTo(m);
  }
  const moveTo = (m) => {
    preview(null);
    const go = (fx) => { $('ask').hidden = true; selected = null; send({ type: 'move', piece: m.piece, back: m.back, fx }); };
    if (!m.hit) return go(false);
    $('askTitle').textContent = m.back ? 'Zurückschlagen!' : 'Schlagen!';
    $('ask').hidden = false;
    $('withFx').onclick = () => go(true);
    $('noFx').onclick = () => go(false);
    $('cancelFx').onclick = () => { $('ask').hidden = true; };
  };

  // ---------- Schlag-Animation ----------
  let exploding = false, seenFx = null;
  const EFFECTS = [
    (add) => {
      add('word', 'BOOM!');
    },
    (add) => {
      add('ball', '🎳');
      [[-90, -140], [40, -170], [130, -90], [120, 60], [-20, -110]].forEach(([x, y], i) => {
        const pin = add('pin', '♟️');
        pin.style.left = 62 + i * 6 + '%';
        pin.style.setProperty('--dx', x + 'px');
        pin.style.setProperty('--dy', y + 'px');
      });
      add('word', 'STRIKE!').style.animationDelay = '1s';
    },
    (add) => {
      add('rocket', '🚀');
      add('word', 'ABFLUG!').style.animationDelay = '.5s';
    },
  ];

  function playFx(fx) {
    const layer = $('fx');
    layer.replaceChildren();
    layer.hidden = false;
    const add = (className, text) => {
      const node = el('span', className, layer);
      node.textContent = text;
      return node;
    };
    add('shade', '');
    // Explosion genau auf dem Feld der geschlagenen Figur
    const [x, y] = geo.path[fx.field];
    const at = (node) => { node.style.left = x + '%'; node.style.top = y + '%'; };
    at(add('boom', '💥'));
    for (let i = 0; i < 10; i++) {
      const spark = add('spark', ['✨', '🔥', '⭐'][i % 3]);
      at(spark);
      spark.style.setProperty('--dx', Math.cos(i * .63) * 150 + 'px');
      spark.style.setProperty('--dy', Math.sin(i * .63) * 150 + 'px');
    }
    const url = Media.meme(fx.r);
    Sound.gong();
    if (url) {
      const img = el('img', 'meme', layer);
      img.src = url;
      img.alt = '';
    } else EFFECTS[Math.floor(fx.r * EFFECTS.length)](add);
  }

  // true, solange die Animation läuft: das Brett zeigt so lange noch den alten Stand
  function animateHit(state) {
    if (exploding) return true;
    if (!state) { seenFx = null; return false; }
    const seq = state.fx ? state.fx.seq : 0;
    const isNew = seenFx !== null && seq > seenFx;
    seenFx = seq;
    if (!isNew) return false;
    exploding = true;
    $('die').disabled = true;
    $('pop').classList.remove('show');
    playFx(state.fx);
    setTimeout(() => { exploding = false; $('fx').hidden = true; render(); }, 2200);
    return true;
  }

  // Zielfelder nur für die gewählte Figur
  function showTargets() {
    document.querySelectorAll('.target').forEach((t) => t.remove());
    // Vormerkung bleibt nur, solange dieselbe Figur gewählt ist
    const kept = pending && pending.piece === selected ? movesOf(selected).find((m) => m.back === pending.back && m.to === pending.to) : null;
    preview(kept || null);
    document.querySelectorAll('.piece').forEach((p) => p.classList.toggle('selected', p.dataset.own === String(selected)));
    if (selected === null) return;
    movesOf(selected).forEach((m) => {
      const ring = el('button', 'target' + (m.back ? ' back' : ''), cells.get(spot(mySeat, m.to, m.piece).join()));
      ring.setAttribute('aria-label', m.back ? 'Rückwärts schlagen' : 'Hierhin ziehen');
      ring.dataset.back = m.back;
      ring.onclick = () => preview(m);
      ring.move = () => moveTo(m); // Ziehen und Loslassen gilt sofort
    });
  }

  function makeMovable(b, piece) {
    b.classList.add('movable');
    b.disabled = false;
    b.dataset.own = piece;
    const select = () => { selected = piece; showTargets(); };
    b.onclick = select;
    b.onpointerdown = (e) => {
      if (e.button) return;
      select();
      dragging = true;
      b.setPointerCapture(e.pointerId);
      b.classList.add('dragging');
      b.onpointermove = (ev) => { b.style.translate = `${ev.clientX - e.clientX}px ${ev.clientY - e.clientY}px`; };
      const end = (ev) => {
        dragging = false;
        b.onpointermove = b.onpointerup = b.onpointercancel = null;
        b.classList.remove('dragging');
        b.style.translate = '';
        // losgelassen: nur ein markiertes Feld zählt, sonst springt die Figur zurück
        const ring = ev.type === 'pointerup' && document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => n.classList.contains('target'));
        if (ring) { skipHop = true; ring.move(); }
        else render();
      };
      b.onpointerup = b.onpointercancel = end;
    };
  }

  // ---------- Joker-Karten ----------
  let aiming = null; // 'hunter' | 'swap', solange ein Ziel gewählt wird
  const CARDS = [
    ['hunter', '🎯 Hunter Eyes', 'Schick eine Figur deiner Wahl zurück ins Haus'],
    ['rush', '💨 husshusshuss', 'Dein nächster Wurf zählt doppelt'],
    ['swap', '🔀 Opf Taktik', 'Tausch eine Figur mit einer zufälligen gegnerischen, höchstens 10 Felder entfernt'],
  ];
  function showCards(state, mine) {
    const box = $('cards');
    box.replaceChildren();
    box.hidden = !state || !state.useCards || state.phase === 'over' || !state.cards[mySeat];
    if (!mine || rolling || (state && state.phase !== 'roll')) aiming = null;
    if (box.hidden) return;
    CARDS.forEach(([id, label, help]) => {
      const armed = (id === 'rush' && state.boost && mine) || aiming === id;
      const b = el('button', 'card' + (armed ? ' armed' : ''), box);
      b.textContent = aiming === id ? 'Abbrechen' : label;
      b.title = help;
      b.disabled = !(mine && !rolling && Logic.canCard(state, id));
      if (!state.cards[mySeat][id] && !armed) b.classList.add('used');
      b.onclick = () => {
        if (id === 'rush') return send({ type: 'card', card: id });
        aiming = aiming === id ? null : id;
        render();
      };
    });
    if (!state.short) el('small', '', box).textContent = `Neue Karten in ${Logic.REFILL - state.walked[mySeat]} Feldern`;
    if (!aiming) return;
    // wählbare Figuren markieren
    document.querySelectorAll('.piece[data-key]').forEach((node) => {
      const [player, piece] = node.dataset.key.split('-').map(Number);
      const pos = state.pieces[player][piece];
      const fits = aiming === 'hunter' ? player !== state.turn && !state.ranking.includes(player) : player === state.turn;
      if (!fits || pos < 0 || pos >= state.arms * 10) return;
      if (aiming === 'swap' && !Logic.partners(state, piece).length) return;
      node.classList.add('aim');
      node.disabled = false;
      node.onclick = () => {
        const card = aiming;
        aiming = null;
        send({ type: 'card', card, player, piece });
      };
    });
  }

  // Platz ab 0, -1 = noch nicht fertig; in der Kurzrunde können sich mehrere einen Platz teilen
  const placeOf = (state, seat) => (state.places ? state.places[seat] ?? -1 : state.ranking.indexOf(seat));
  const winText = (players, state) => {
    const names = (state.winners || [state.winner]).map((seat) => players[seat].name);
    return `🏆 ${names.join(' und ')} ${names.length > 1 ? 'gewinnen' : 'gewinnt'}!`;
  };

  function statusText(state, mine) {
    const { players, moves, canPass } = view;
    if (!state) return ['', players.filter(Boolean).length < 2 ? 'Warte auf Mitspieler …' : isHost ? 'Bereit!' : 'Warte, bis der Host startet …'];
    if (rolling) return ['', 'Der Würfel rollt …'];
    if (state.phase === 'over') return [winText(players, state), state.ranking.map((seat) => `${placeOf(state, seat) + 1}. ${players[seat].name}`).join('  ·  ')];
    if (!mine) return [`${players[state.turn].name} ist dran`, 'Warte auf den Zug.'];
    const headline = local ? `Du bist dran, ${players[state.turn].name}!` : 'Du bist dran!';
    if (state.phase === 'roll') return [headline, state.die === 6 && state.tries === 0 && seenRolls ? 'Würfle nochmal!' : 'Klick auf den Würfel.'];
    const own = state.pieces[state.turn];
    let task = `Zieh eine Figur ${Logic.distance(state, state.die)} Felder weiter.`;
    if (canPass) task = 'Du kannst rückwärts schlagen oder aussetzen.';
    else if (moves.every((m) => own[m.piece] === -1)) task = 'Zieh eine Figur aus dem Haus.';
    else if (own.includes(-1) && moves.every((m) => own[m.piece] === 0)) task = 'Mach dein Startfeld frei.';
    else if (moves.some((m) => m.back)) task += ' Oder schlag rückwärts.';
    return [headline, task];
  }

  // Namensschild an jedem Haus: oben darüber, unten darunter
  function nameTags(players, state) {
    players.forEach((p, seat) => {
      const yard = geo.yards[seat];
      if (!p || !yard) return;
      const x = (yard[0][0] + yard[3][0]) / 2, y = (yard[0][1] + yard[3][1]) / 2;
      const above = y < 50.5;
      const tag = el('div', 'tag' + (state && state.turn === seat && state.phase !== 'over' ? ' turn' : '') + (p.online ? '' : ' off'), $('board'));
      const place = state ? placeOf(state, seat) : -1;
      tag.textContent = (place < 0 ? '' : (['🥇 ', '🥈 ', '🥉 '][place] || place + 1 + '. ')) + p.name + (seat === mySeat && !local ? ' (du)' : '') + (p.online ? '' : ' – offline');
      tag.style.setProperty('--color', palette(players)[seat]);
      tag.style.left = x + '%';
      tag.style.top = y + (above ? -1 : 1) * geo.cell * 1.5 + '%';
      // mittig über dem Haus, aber am Rand nicht abschneiden
      const half = (tag.offsetWidth / 2 / ($('board').offsetWidth || 1)) * 100;
      tag.style.left = Math.min(99.5 - half, Math.max(half + .5, x)) + '%';
      tag.style.translate = '-50% -50%';
    });
  }

  function showColors(players, state) {
    const box = $('colors');
    box.hidden = !players[mySeat] || !!(state && state.phase !== 'over');
    const home = $(state ? 'below' : 'setup');
    if (box.parentNode !== home) home.prepend(box);
    if (box.hidden) return;
    box.replaceChildren('Deine Farbe:');
    COLORS.forEach((hex, c) => {
      const b = el('button', 'swatch' + (players[mySeat].color === c ? ' chosen' : ''), box);
      b.style.background = hex;
      b.title = NAMES[c];
      b.setAttribute('aria-label', 'Farbe ' + NAMES[c]);
      b.disabled = players.some((p, i) => p && i !== mySeat && p.color === c);
      b.onclick = () => send({ type: 'color', color: c });
    });
  }

  function showInfo() {
    const { state } = view;
    let text = '';
    if (!state) text = (view.short ? 'Kurzrunde · ' : '') + (view.useCards ? 'Mit Joker-Karten' : 'Ohne Joker-Karten');
    else if (!rolling) text = state.log;
    if (state && state.short && state.phase !== 'over') {
      const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
      text = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}  ${text}`;
    }
    $('info').textContent = text;
  }

  function render() {
    if (dragging) return;
    const { players, state, moves, canPass } = view;
    if (hopping || exploding || animateHop(state)) return;
    if (animateHit(state)) return;
    geo = layout(state ? state.arms : Math.max(4, players.reduce((max, p, i) => (p ? i + 1 : max), 0)));
    animateDie(state);
    const mine = !!state && state.turn === mySeat && state.phase !== 'over';
    const nameOf = (seat) => players[seat].name;

    const count = players.filter(Boolean).length;
    $('start').hidden = !isHost || !!state;
    $('start').disabled = count < 2;
    const [headline, task] = statusText(state, mine);
    $('headline').textContent = headline;
    $('headline').className = mine && !rolling ? 'mine' : '';
    $('task').textContent = task;
    showInfo();
    const options = $('options'), place = $(state ? 'below' : 'setup');
    options.hidden = !isHost || !!(state && state.phase !== 'over');
    if (options.parentNode !== place) place.prepend(options);

    const board = $('board');
    board.replaceChildren();
    cells = new Map();
    const cell = ([x, y], color) => {
      const c = el('div', 'cell', board);
      c.style.left = x + '%';
      c.style.top = y + '%';
      c.style.width = c.style.height = geo.cell + '%';
      if (color) c.style.background = color;
      cells.set(x + ',' + y, c);
    };
    const colors = palette(players);
    geo.path.forEach((xy, i) => cell(xy, i % 10 === 0 ? colors[i / 10] + '88' : ''));
    geo.goals.forEach((goal, p) => [...goal, ...geo.yards[p]].forEach((xy) => cell(xy, colors[p] + '44')));
    $('table').classList.toggle('big', geo.path.length > 40);

    const canMove = mine && !rolling && state.phase === 'move';
    if (state) {
      state.seats.forEach((player) => state.pieces[player].forEach((pos, piece) => {
        const b = el('button', 'piece', cells.get(spot(player, pos, piece).join()));
        b.style.setProperty('--color', colors[player]);
        b.disabled = true;
        b.dataset.key = player + '-' + piece;
        b.setAttribute('aria-label', `Figur ${piece + 1} von ${nameOf(player)}`);
        if (canMove && player === mySeat && movesOf(piece).length) makeMovable(b, piece);
      }));
    }
    if (!canMove || !movesOf(selected).length) selected = null;
    // nur eine Figur möglich: gleich auswählen
    if (canMove && selected === null && new Set(moves.map((m) => m.piece)).size === 1) selected = moves[0].piece;
    showTargets();
    showCards(state, mine);
    if (aiming) $('task').textContent = aiming === 'hunter' ? 'Tippe eine gegnerische Figur an.' : 'Tippe deine Figur an, die tauschen soll.';
    nameTags(players, state);
    popUp(state, mine);

    $('dice').style.visibility = state ? '' : 'hidden'; // behält seinen Platz, das Brett rückt nicht
    $('controls').hidden = !state;
    // Dateien wählt der Host vor dem Start (oder erneut nach dem Neuladen)
    $('media').hidden = !(isHost && (!state || !Media.manifest().length));
    // im laufenden Spiel darf die Auswahl das Brett nicht verdecken
    const home = $(state ? 'below' : 'setup');
    if ($('media').parentNode !== home) home.prepend($('media'));
    showColors(players, state);
    const canRoll = mine && !rolling && state.phase === 'roll';
    $('die').disabled = !canRoll;
    $('die').className = canRoll ? 'ready' : rolling ? 'spinning' : '';
    $('dieText').textContent = rolling ? '…' : canRoll ? 'Würfeln' : state && state.die ? `Eine ${state.die}` : '';
    $('pass').hidden = !(canMove && canPass);
    $('skip').hidden = !(isHost && state && state.phase !== 'over' && state.turn !== 0 && !players[state.turn].online);
    $('again').hidden = !(isHost && state && state.phase === 'over');
  }

  // ---------- Start ----------
  let skipped = [];
  const mediaStatus = () => {
    $('mediaStatus').textContent = Media.summary() + (skipped.length ? ` · ausgelassen: ${skipped.join(', ')}` : '');
  };
  Media.onChange(mediaStatus);
  $('folder').onchange = $('files').onchange = async (e) => {
    $('mediaStatus').textContent = 'Lese Dateien …';
    skipped = await Media.pick(e.target.files);
    e.target.value = '';
    mediaStatus();
    if (isHost && view) broadcast();
  };
  window.addEventListener('beforeunload', (e) => {
    if (local || !view || (view.state && view.state.phase === 'over')) return;
    e.preventDefault();
    e.returnValue = '';
  });
  $('name').value = localStorage.playerName || '';
  $('create').onclick = () => { if (!net) host(); };
  $('join').onclick = () => join(linked);
  $('rejoin').onchange = () => { room.rejoin = $('rejoin').checked; if (room.state) broadcast(); else sessionStorage.room = JSON.stringify({ code, players: room.players, state: null, rejoin: room.rejoin, useCards: room.useCards, short: room.short }); };
  $('short').onchange = () => { room.short = $('short').checked; broadcast(); };
  // Uhr der Kurzrunde: anzeigen, und beim Host nach Ablauf beenden
  setInterval(() => {
    const s = view && view.state;
    if (!s || !s.short || s.phase === 'over') return;
    if (isHost && Date.now() >= room.state.deadline) {
      Logic.finish(room.state);
      room.state.log = 'Die Zeit ist um!';
      broadcast();
    } else showInfo();
  }, 1000);
  // gilt ab der nächsten Runde
  $('useCards').onchange = () => { room.useCards = $('useCards').checked; broadcast(); };
  $('start').onclick = $('again').onclick = () => send({ type: 'start' });
  $('die').onclick = () => send({ type: 'roll' });
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    $('localRow').hidden = false;
    $('local').onclick = () => { if (!net) testLocally(); };
    for (let n = 1; n <= 6; n++) {
      const b = el('button', '', $('cheat'));
      b.textContent = n;
      b.onclick = () => { if (!rolling) send({ type: 'roll', die: n }); };
    }
    const scene = (label, setUp) => {
      const b = el('button', '', $('cheat'));
      b.textContent = label;
      b.onclick = () => {
        const s = room.state;
        if (!local || rolling || exploding || !s || s.phase === 'over') return;
        setUp(s);
        s.phase = 'roll';
        broadcast();
      };
    };
    scene('Szene: Rückschlag (dann 3)', (s) => {
      const enemy = s.seats.find((seat) => seat !== s.turn && !s.ranking.includes(seat));
      s.pieces[s.turn] = [15, -1, -1, -1];
      const length = s.arms * 10;
      s.pieces[enemy] = [(Logic.field(s.turn, 12, length) - enemy * 10 + length) % length, -1, -1, -1];
    });
    scene('Szene: Schlag vorwärts (dann 3)', (s) => {
      const enemy = s.seats.find((seat) => seat !== s.turn && !s.ranking.includes(seat));
      const length = s.arms * 10;
      s.pieces[s.turn] = [15, -1, -1, -1];
      s.pieces[enemy] = [(Logic.field(s.turn, 18, length) - enemy * 10 + length) % length, -1, -1, -1];
    });
    scene('Szene: fast im Ziel (dann 1)', (s) => { const n = s.arms * 10;
      s.pieces[s.turn] = [n - 1, n + 3, n + 2, n + 1]; });
  }
  $('pass').onclick = () => send({ type: 'pass' });
  $('skip').onclick = () => send({ type: 'skip' });
  $('copy').onclick = () => navigator.clipboard.writeText(location.href).then(() => { $('copy').textContent = 'Kopiert!'; });

  const linked = location.hash.slice(1).toUpperCase();
  const saved = sessionStorage.room && JSON.parse(sessionStorage.room);
  if (saved && saved.code === linked) host(saved);
  else if (linked) {
    // Einladung: nur Name und "Beitreten"
    $('create').hidden = true;
    $('localRow').hidden = true;
    $('join').hidden = false;
    if (sessionStorage.joined === linked) join(linked);
  }
  // neuer Link im selben Tab
  window.onhashchange = () => location.reload();
})();
