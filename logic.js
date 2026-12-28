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
  });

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
      const to = pos + die;
      if (to <= END && free(to)) moves.push({ piece, to, back: false });
      // Hausregel: rückwärts nur zum Schlagen, nicht hinter das eigene Startfeld
      const behind = pos - die;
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
    if (legalMoves(state, die).length) {
      state.phase = 'move';
      state.log = `Eine ${die} gewürfelt.`;
      return true;
    }
    state.log = `Eine ${die} gewürfelt, kein Zug möglich.`;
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
    state.pieces[player][piece] = m.to;
    if (victim) state.pieces[victim.player][victim.piece] = -1;
    state.log = victim ? (back ? 'Rückwärts geschlagen!' : 'Geschlagen!') : 'Gezogen.';
    state.tries = 0;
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

  // Aussetzen ist nur erlaubt, wenn ausschließlich Rückwärtszüge möglich sind ("darf", nicht "muss")
  const canPass = (state) => state.phase === 'move' && legalMoves(state, state.die).every((m) => m.back);

  function pass(state) {
    if (!canPass(state)) return false;
    state.log = 'Verzichtet.';
    endOfAction(state);
    return true;
  }

  Object.assign(exports, { newGame, legalMoves, roll, move, pass, canPass, nextTurn, field });
})(typeof module !== 'undefined' ? module.exports : (window.Logic = {}));
