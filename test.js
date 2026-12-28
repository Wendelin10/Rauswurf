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

// ---------- Joker-Karten ----------
{
  const assert = require('assert');
  const L = require('./logic.js');
  const fresh = () => L.newGame([0, 1]);
  // Hunter Eyes: nur gegnerische Figuren auf dem Laufweg, nur einmal
  let s = fresh();
  assert(!L.canCard(s, 'hunter'));
  s.pieces[1] = [5, 41, -1, -1];
  assert(!L.playCard(s, 'hunter', { player: 1, piece: 1 }), 'Figur im Ziel ist sicher');
  assert(L.playCard(s, 'hunter', { player: 1, piece: 0 }));
  assert.strictEqual(s.pieces[1][0], -1);
  s.pieces[1][0] = 5;
  assert(!L.playCard(s, 'hunter', { player: 1, piece: 0 }), 'Karte ist verbraucht');
  // husshusshuss: doppelt so weit
  s = fresh(); s.pieces[0] = [2, -1, -1, -1];
  assert(L.playCard(s, 'rush', {}));
  L.roll(s, 4);
  assert(L.move(s, 0, false));
  assert.strictEqual(s.pieces[0][0], 10);
  assert(!s.cards[0].rush && !s.boost);
  // geht doppelt nicht: normale Zahl, Karte bleibt
  s = fresh(); s.pieces[0] = [36, 43, 42, 41];
  L.playCard(s, 'rush', {});
  L.roll(s, 4);
  assert(s.cards[0].rush && !s.boost && s.phase === 'move');
  // Rausziehen verbraucht die Karte nicht
  s = fresh(); s.pieces[0] = [20, -1, -1, -1];
  L.playCard(s, 'rush', {});
  L.roll(s, 6);
  assert(L.move(s, 1, false));
  assert(s.cards[0].rush && !s.boost);
  // Opf Taktik: Felder werden getauscht
  s = fresh(); s.pieces[0] = [3, -1, -1, -1]; s.pieces[1] = [1, -1, -1, -1];
  const before = [L.field(0, 3, 40), L.field(1, 1, 40)];
  assert(L.playCard(s, 'swap', { piece: 0 }, 0));
  assert.deepStrictEqual([L.field(0, s.pieces[0][0], 40), L.field(1, s.pieces[1][0], 40)], [before[1], before[0]]);
  assert(!s.cards[0].swap && s.phase === 'roll');
  console.log('Kartentests bestanden.');
}

{
  const assert = require('assert');
  const L = require('./logic.js');
  // Opf Taktik nur im Umkreis von 10 Feldern
  let s = L.newGame([0, 1]); s.pieces[0] = [3, -1, -1, -1]; s.pieces[1] = [20, -1, -1, -1]; // Feld 30, Abstand 13
  assert(!L.canCard(s, 'swap'));
  s.pieces[1] = [25, -1, -1, -1]; // Feld 35, Abstand 8 über den Rand
  assert(L.canCard(s, 'swap'));
  // nach 50 Feldern sind die Karten wieder da
  s = L.newGame([0, 1]); s.pieces[0] = [10, -1, -1, -1]; s.walked[0] = 47; s.cards[0].hunter = false;
  L.roll(s, 4); L.move(s, 0, false);
  assert(s.cards[0].hunter && s.walked[0] === 1);
  // ohne Karten geht keine
  s = L.newGame([0, 1]); s.useCards = false; s.pieces[0] = [3, -1, -1, -1];
  assert(!L.canCard(s, 'rush'));
  console.log('Reset- und Schalter-Tests bestanden.');
}

{
  const assert = require('assert');
  const L = require('./logic.js');
  // Kurzrunde: erste Figur im Ziel gewinnt sofort
  let s = L.newGame([0, 1, 2]);
  L.startShort(s, 0);
  assert(s.pieces[2][0] === 0 && s.deadline === 900000);
  s.pieces[0][0] = 38; s.pieces[2][0] = 20;
  L.roll(s, 3); assert(L.move(s, 0, false));
  assert(s.phase === 'over' && s.winner === 0);
  assert.deepStrictEqual(s.ranking, [0, 2, 1]);
  console.log('Kurzrunden-Test bestanden.');
}

{
  const assert = require('assert');
  const L = require('./logic.js');
  // Gleichstand nach Ablauf der Zeit: beide gewinnen
  const s = L.newGame([0, 1, 2]);
  s.pieces[0] = [9, -1, -1, -1]; s.pieces[1] = [4, 4, -1, -1]; s.pieces[2] = [2, -1, -1, -1];
  L.finish(s);
  assert.deepStrictEqual(s.winners, [0, 1]);
  assert.deepStrictEqual([s.places[0], s.places[1], s.places[2]], [0, 0, 2]);
  console.log('Gleichstand-Test bestanden.');
}
