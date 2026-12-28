const assert = require('assert');
const L = require('./logic.js');

const game = (mine, theirs) => {
  const s = L.newGame([0, 1]);
  s.pieces[0] = mine;
  s.pieces[1] = theirs;
  return s;
};

// Rückwärts schlagen: eigene Figur auf 15, Gegner 3 Felder dahinter (Feld 12 = Position 2 von Spieler 1)
let s = game([15, -1, -1, -1], [2, -1, -1, -1]);
L.roll(s, 3);
assert.deepStrictEqual(L.legalMoves(s, 3).map((m) => [m.to, m.back]), [[18, false], [12, true]]);
assert(L.move(s, 0, true));
assert.strictEqual(s.pieces[0][0], 12);
assert.strictEqual(s.pieces[1][0], -1);
assert.strictEqual(s.turn, 1);

// auch Vorwärtszüge melden, ob sie schlagen
s = game([1, -1, -1, -1], [34, -1, -1, -1]); // Gegner auf Feld 4
assert.deepStrictEqual(L.legalMoves(s, 3).map((m) => [m.to, m.hit]), [[4, true]]);

// ohne Gegner dahinter kein Rückwärtszug
s = game([15, -1, -1, -1], [-1, -1, -1, -1]);
assert(L.legalMoves(s, 3).every((m) => !m.back));

// nicht hinter das eigene Startfeld (Gegner auf Feld 39)
s = game([2, -1, -1, -1], [29, -1, -1, -1]);
assert(L.legalMoves(s, 3).every((m) => !m.back));

// nur Rückwärtszug möglich: man darf verzichten
s = game([39, 43, 42, 41], [32, -1, -1, -1]); // Gegner auf Feld 2, nicht erreichbar
assert.strictEqual(L.legalMoves(s, 5).length, 0);
s = game([39, 43, 42, 41], [24, -1, -1, -1]); // Gegner auf Feld 34
L.roll(s, 5);
assert(L.canPass(s));
assert(L.pass(s));

// 6 = rausziehen ist Pflicht, danach nochmal würfeln
s = game([15, -1, -1, -1], [-1, -1, -1, -1]);
L.roll(s, 6);
assert.deepStrictEqual(L.legalMoves(s, 6).map((m) => m.piece), [1, 2, 3]); // welche Figur rauskommt, ist frei
L.move(s, 1, false);
assert.strictEqual(s.turn, 0);
assert.strictEqual(s.phase, 'roll');

// Startfeld räumen
s = game([0, 15, -1, -1], [-1, -1, -1, -1]);
assert.deepStrictEqual(L.legalMoves(s, 3).map((m) => m.piece), [0]);

// drei Versuche, dann nächster Spieler
s = game([-1, -1, -1, -1], [-1, -1, -1, -1]);
L.roll(s, 1); L.roll(s, 2);
assert.strictEqual(s.turn, 0);
L.roll(s, 3);
assert.strictEqual(s.turn, 1);

// Sieg
s = game([39, 43, 42, 41], [-1, -1, -1, -1]);
L.roll(s, 1);
L.move(s, 0, false);
assert.strictEqual(s.winner, 0);

// drei Spieler: nach Platz 1 geht es weiter, Fertige werden übersprungen
s = L.newGame([0, 1, 2]);
s.pieces[0] = [39, 43, 42, 41];
L.roll(s, 1);
L.move(s, 0, false);
assert.deepStrictEqual([s.phase, s.turn, s.ranking], ['roll', 1, [0]]);
s.turn = 2;
L.nextTurn(s);
assert.strictEqual(s.turn, 1);
s.pieces[1] = [39, 43, 42, 41];
L.roll(s, 1);
L.move(s, 0, false);
assert.deepStrictEqual([s.phase, s.winner, s.ranking], ['over', 0, [0, 1, 2]]);

// 8 Spieler: 80 Felder, Ziel 80..83
s = L.newGame([0, 1, 2, 3, 4, 5, 6, 7]);
assert.strictEqual(s.arms, 8);
s.pieces[0] = [79, -1, -1, -1];
L.roll(s, 4);
assert.deepStrictEqual(L.legalMoves(s, 4).map((m) => m.to), [83]);
for (let players = 5; players <= 8; players++) {
  const t = L.newGame([...Array(players).keys()]);
  let n = 0;
  while (t.phase !== 'over' && n++ < 500000) {
    if (t.phase === 'roll') L.roll(t, 1 + Math.floor(Math.random() * 6));
    else {
      const ms = L.legalMoves(t, t.die);
      assert(L.move(t, ms[0].piece, ms[0].back));
    }
  }
  assert.strictEqual(t.ranking.length, players);
}

// Zufallspartien laufen immer zu Ende
for (let g = 0; g < 200; g++) {
  const t = L.newGame([0, 1, 2, 3]);
  let n = 0;
  while (t.phase !== 'over' && n++ < 100000) {
    if (t.phase === 'roll') L.roll(t, 1 + Math.floor(Math.random() * 6));
    else {
      const ms = L.legalMoves(t, t.die);
      const m = ms[Math.floor(Math.random() * ms.length)];
      assert(L.move(t, m.piece, m.back));
    }
  }
  assert.strictEqual(t.phase, 'over');
  assert.strictEqual(new Set(t.ranking).size, 4);
}
console.log('Alle Regeltests bestanden.');
