// Spielregeln. Figur-Position: -1 = Haus, 0..n-1 = Laufweg (ab eigenem Startfeld), n..n+3 = Ziel.
// Das Brett hat 10 Felder je Arm: 4 Arme (n = 40), ab 5 Spielern ein Arm pro Spieler (bis 8).
(function (exports) {
  const track = (state) => state.arms * 10;

  const newGame = (seats) => ({
    seats, // belegte Farben, z. B. [0, 2]
    arms: Math.max(4, Math.max(...seats) + 1),
    pieces: [0, 1, 2, 3, 4, 5, 6, 7].map(() => [-1, -1, -1, -1]),
    turn: seats[0],
    die: null,
    rolls: 0, // zählt die Würfe, damit die Anzeige auch gleiche Zahlen neu animiert
    phase: 'roll', // 'roll' | 'move' | 'over'
    tries: 0,
    winner: null,
    ranking: [], // Farben in der Reihenfolge, in der sie fertig wurden
    log: 'Das Spiel beginnt.',
    cards: [0, 1, 2, 3, 4, 5, 6, 7].map(() => newCards()), // Joker je Farbe, jeder einmal pro Spiel
    boost: false, // husshusshuss liegt bereit
    useCards: true,
    walked: [0, 0, 0, 0, 0, 0, 0, 0], // gelaufene Felder seit den letzten neuen Karten
    walk: 0,      // Weite des letzten Zugs (für die Hüpf-Animation)
    cardSeq: 0,
    cardName: '',
  });

  const newCards = () => ({ hunter: true, rush: true, swap: true });
  const CARD_NAMES = { hunter: 'Hunter Eyes', rush: 'husshusshuss', swap: 'Opf Taktik' };
  const distance = (state, die) => (state.boost ? die * 2 : die);
  const onTrack = (state, player) => state.pieces[player].map((p, i) => (p >= 0 && p < track(state) ? i : -1)).filter((i) => i >= 0);
  const enemies = (state) => state.seats.filter((seat) => seat !== state.turn && !state.ranking.includes(seat));

  const SWAP_RANGE = 10, REFILL = 50;
  // gegnerische Figuren, mit denen die eigene Figur tauschen darf
  function partners(state, piece) {
    const length = track(state), me = state.turn;
    const mine = field(me, state.pieces[me][piece], length);
    return enemies(state).flatMap((seat) => onTrack(state, seat).map((i) => [seat, i])).filter(([seat, i]) => {
      const gap = Math.abs(mine - field(seat, state.pieces[seat][i], length));
      return Math.min(gap, length - gap) <= SWAP_RANGE;
    });
  }

  function canCard(state, card) {
    if (state.phase !== 'roll' || !state.useCards) return false;
    if (card === 'rush' && state.boost) return true; // zurücknehmen
    if (!state.cards[state.turn][card]) return false;
    if (card === 'rush') return state.pieces[state.turn].some((p) => p >= 0);
    if (card === 'swap') return onTrack(state, state.turn).some((i) => partners(state, i).length);
    return enemies(state).some((seat) => onTrack(state, seat).length);
  }

  const giveBack = (state) => { state.cards[state.turn].rush = true; state.boost = false; };

  // hunter: { player, piece } = Ziel. swap: { piece } = eigene Figur, random wählt die fremde.
  function playCard(state, card, choice, random = Math.random()) {
    if (!CARD_NAMES[card] || !canCard(state, card)) return false;
    const me = state.turn;
    if (card === 'rush') {
      if (state.boost) {
        giveBack(state);
        state.log = 'husshusshuss zurückgenommen.';
        return true;
      }
      state.boost = true;
      state.log = 'husshusshuss: Der nächste Wurf zählt doppelt.';
    } else if (card === 'hunter') {
      const { player, piece } = choice;
      if (!enemies(state).includes(player) || !onTrack(state, player).includes(piece)) return false;
      state.pieces[player][piece] = -1;
      state.log = 'Hunter Eyes! Eine Figur muss zurück ins Haus.';
    } else {
      const length = track(state);
      const own = choice.piece;
      if (!onTrack(state, me).includes(own)) return false;
      const others = partners(state, own);
      if (!others.length) return false;
      const [player, piece] = others[Math.floor(random * others.length)];
      const mine = field(me, state.pieces[me][own], length), theirs = field(player, state.pieces[player][piece], length);
      state.pieces[me][own] = (theirs - me * 10 + length) % length;
      state.pieces[player][piece] = (mine - player * 10 + length) % length;
      state.log = 'Opf Taktik! Zwei Figuren haben die Plätze getauscht.';
    }
    state.cards[me][card] = false;
    state.walk = 0;
    state.cardSeq++;
    state.cardName = CARD_NAMES[card];
    return true;
  }

  const field = (player, pos, length = 40) => (player * 10 + pos) % length;

  function opponentAt(state, player, pos) {
    const f = field(player, pos, track(state));
    for (const other of state.seats) {
      if (other === player) continue;
      const i = state.pieces[other].findIndex((p) => p >= 0 && p < track(state) && field(other, p, track(state)) === f);
      if (i >= 0) return { player: other, piece: i };
    }
    return null;
  }

  // markiert Züge, die eine gegnerische Figur schlagen
  const legalMoves = (state, die) => allowedMoves(state, die).map((m) => ({ ...m, hit: m.to < track(state) && !!opponentAt(state, state.turn, m.to) }));

  function allowedMoves(state, die) {
    const player = state.turn;
    const own = state.pieces[player];
    const TRACK = track(state), END = TRACK + 3;
    const free = (pos) => !own.includes(pos);
    const moves = [];
    own.forEach((pos, piece) => {
      if (pos === -1) {
        if (die === 6 && free(0)) moves.push({ piece, to: 0, back: false });
        return;
      }
      const to = pos + distance(state, die);
      if (to <= END && free(to)) moves.push({ piece, to, back: false });
      // Hausregel: rückwärts nur zum Schlagen, nicht hinter das eigene Startfeld
      const behind = pos - distance(state, die);
      if (pos < TRACK && behind >= 0 && free(behind) && opponentAt(state, player, behind)) {
        moves.push({ piece, to: behind, back: true });
      }
    });

    // Pflicht: bei einer 6 rausziehen
    const out = moves.filter((m) => own[m.piece] === -1);
    if (out.length) return out;
    // Pflicht: Startfeld räumen, solange noch Figuren im Haus sind
    if (own.includes(-1) && own.includes(0)) {
      const clear = moves.filter((m) => own[m.piece] === 0);
      if (clear.length) return clear;
    }
    return moves;
  }

  // Dreimal würfeln, wenn nichts auf dem Laufweg steht und die Zielfiguren ganz aufgerückt sind
  function hasThreeTries(state) {
    const own = state.pieces[state.turn];
    const TRACK = track(state), END = TRACK + 3;
    if (own.some((p) => p >= 0 && p < TRACK)) return false;
    const goal = own.filter((p) => p >= TRACK).sort((a, b) => b - a);
    return goal.every((p, i) => p === END - i);
  }

  function nextTurn(state) {
    let i = state.seats.indexOf(state.turn);
    do {
      i = (i + 1) % state.seats.length;
    } while (state.ranking.includes(state.seats[i]));
    state.turn = state.seats[i];
    state.phase = 'roll';
    state.tries = 0;
  }

  function endOfAction(state) {
    if (state.die === 6) state.phase = 'roll';
    else nextTurn(state);
  }

  function roll(state, die) {
    if (state.phase !== 'roll') return false;
    const three = hasThreeTries(state);
    state.die = die;
    state.rolls++;
    let note = '';
    // geht doppelt nichts, zählt die normale Zahl und die Karte kommt zurück
    if (state.boost && !legalMoves(state, die).length) {
      giveBack(state);
      note = ' Doppelt geht nicht, husshusshuss bleibt dir.';
    }
    if (legalMoves(state, die).length) {
      state.phase = 'move';
      state.log = state.boost ? `Eine ${die} gewürfelt, zählt doppelt: ${die * 2}.` : `Eine ${die} gewürfelt.${note}`;
      return true;
    }
    state.log = `Eine ${die} gewürfelt, kein Zug möglich.${note}`;
    if (three && die !== 6 && ++state.tries < 3) return true;
    endOfAction(state);
    return true;
  }

  function move(state, piece, back) {
    if (state.phase !== 'move') return false;
    const m = legalMoves(state, state.die).find((x) => x.piece === piece && x.back === back);
    if (!m) return false;
    const player = state.turn;
    const victim = m.to < track(state) ? opponentAt(state, player, m.to) : null;
    state.walk = distance(state, state.die);
    // rausziehen zählt nicht als Laufen
    const steps = state.pieces[player][piece] === -1 ? 0 : state.walk;
    // Rausziehen nutzt die Verdopplung nicht: Karte zurück
    if (state.boost && state.pieces[player][piece] === -1) giveBack(state);
    state.boost = false;
    state.pieces[player][piece] = m.to;
    if (victim) state.pieces[victim.player][victim.piece] = -1;
    state.log = victim ? (back ? 'Rückwärts geschlagen!' : 'Geschlagen!') : 'Gezogen.';
    state.tries = 0;
    if (state.short && m.to >= track(state)) {
      state.log = 'Die erste Figur ist im Ziel!';
      finish(state, player);
      return true;
    }
    if (state.useCards && !state.short) refill(state, player, steps);
    if (state.pieces[player].every((p) => p >= track(state))) {
      state.ranking.push(player);
      state.winner = state.ranking[0];
      const left = state.seats.filter((seat) => !state.ranking.includes(seat));
      if (left.length > 1) {
        state.log = `Platz ${state.ranking.length} ist vergeben.`;
        nextTurn(state);
      } else {
        state.ranking.push(...left);
        state.phase = 'over';
      }
      return true;
    }
    endOfAction(state);
    return true;
  }

  // Kurzrunde: eine Figur steht schon am Start, die erste Figur im Ziel gewinnt
  const SHORT_MS = 15 * 60 * 1000;
  function startShort(state, now = Date.now()) {
    state.short = true;
    state.deadline = now + SHORT_MS;
    state.seats.forEach((seat) => { state.pieces[seat][0] = 0; });
  }

  // beendet die Runde: wer am weitesten ist, steht vorne (first: hat eine Figur im Ziel)
  function finish(state, first) {
    const score = (seat) => (seat === first ? Infinity : state.pieces[seat].reduce((sum, p) => sum + p + 1, 0));
    state.ranking = [...state.seats].sort((a, b) => score(b) - score(a));
    state.winner = state.ranking[0];
    // gleich weit heißt gleicher Platz, bei Gleichstand vorne gewinnen alle
    state.places = {};
    state.ranking.forEach((seat) => { state.places[seat] = state.ranking.findIndex((other) => score(other) === score(seat)); });
    state.winners = state.ranking.filter((seat) => state.places[seat] === 0);
    state.phase = 'over';
    state.boost = false;
  }

  // nach 50 gelaufenen Feldern gibt es alle Karten zurück
  function refill(state, player, steps) {
    state.walked[player] += steps;
    if (state.walked[player] < REFILL) return;
    state.walked[player] -= REFILL;
    if (Object.values(state.cards[player]).every(Boolean)) return;
    state.cards[player] = newCards();
    state.log += ' Die Karten sind wieder voll!';
    state.cardSeq++;
    state.cardName = 'Neue Karten';
  }

  // Aussetzen ist nur erlaubt, wenn ausschließlich Rückwärtszüge möglich sind ("darf", nicht "muss")
  const canPass = (state) => state.phase === 'move' && legalMoves(state, state.die).every((m) => m.back);

  function pass(state) {
    if (!canPass(state)) return false;
    if (state.boost) giveBack(state);
    state.log = 'Verzichtet.';
    endOfAction(state);
    return true;
  }

  Object.assign(exports, { startShort, finish, REFILL, partners, newCards, canCard, playCard, distance, newGame, legalMoves, roll, move, pass, canPass, nextTurn, field });
})(typeof module !== 'undefined' ? module.exports : (window.Logic = {}));
