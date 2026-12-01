// The names of common openings. Each is a line of moves; a game is given the name
// of the last of these positions it passed through, however it got there. This is
// a hand-made list of well-known openings, not a complete reference.
import { START_FEN, applyMove, parseFen, positionKey, sanToMove } from './engine.js';

export const OPENINGS = [
  // ---------------------------------------------------------------- 1. e4
  ["King's Pawn Opening", 'e4'],
  ['Open Game', 'e4 e5'],
  ["King's Knight Opening", 'e4 e5 Nf3'],
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'],
  ['Ruy Lopez: Morphy Defence', 'e4 e5 Nf3 Nc6 Bb5 a6'],
  ['Ruy Lopez: Berlin Defence', 'e4 e5 Nf3 Nc6 Bb5 Nf6'],
  ['Ruy Lopez: Exchange Variation', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'],
  ['Ruy Lopez: Closed', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'],
  ['Ruy Lopez: Open', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4'],
  ['Ruy Lopez: Marshall Attack', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5'],
  ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['Italian Game: Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5'],
  ['Italian Game: Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4'],
  ['Two Knights Defence', 'e4 e5 Nf3 Nc6 Bc4 Nf6'],
  ['Two Knights Defence: Fried Liver Attack', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7'],
  ['Hungarian Defence', 'e4 e5 Nf3 Nc6 Bc4 Be7'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4'],
  ['Scotch Gambit', 'e4 e5 Nf3 Nc6 d4 exd4 Bc4'],
  ['Three Knights Game', 'e4 e5 Nf3 Nc6 Nc3'],
  ['Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6'],
  ['Ponziani Opening', 'e4 e5 Nf3 Nc6 c3'],
  ['Petrov Defence', 'e4 e5 Nf3 Nf6'],
  ['Philidor Defence', 'e4 e5 Nf3 d6'],
  ['Latvian Gambit', 'e4 e5 Nf3 f5'],
  ['Elephant Gambit', 'e4 e5 Nf3 d5'],
  ['Damiano Defence', 'e4 e5 Nf3 f6'],
  ["King's Gambit", 'e4 e5 f4'],
  ["King's Gambit Accepted", 'e4 e5 f4 exf4'],
  ["King's Gambit Declined", 'e4 e5 f4 Bc5'],
  ['Falkbeer Countergambit', 'e4 e5 f4 d5'],
  ['Vienna Game', 'e4 e5 Nc3'],
  ["Bishop's Opening", 'e4 e5 Bc4'],
  ['Centre Game', 'e4 e5 d4 exd4 Qxd4'],
  ['Danish Gambit', 'e4 e5 d4 exd4 c3'],
  ["Wayward Queen Attack", 'e4 e5 Qh5'],

  ['Sicilian Defence', 'e4 c5'],
  ['Sicilian Defence: Open', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4'],
  ['Sicilian Defence: Najdorf Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  ['Sicilian Defence: Dragon Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
  ['Sicilian Defence: Classical Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6'],
  ['Sicilian Defence: Scheveningen Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6'],
  ['Sicilian Defence: Sveshnikov Variation', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'],
  ['Sicilian Defence: Accelerated Dragon', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6'],
  ['Sicilian Defence: Taimanov Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6'],
  ['Sicilian Defence: Kan Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6'],
  ['Sicilian Defence: Rossolimo Variation', 'e4 c5 Nf3 Nc6 Bb5'],
  ['Sicilian Defence: Moscow Variation', 'e4 c5 Nf3 d6 Bb5+'],
  ['Sicilian Defence: Alapin Variation', 'e4 c5 c3'],
  ['Sicilian Defence: Closed', 'e4 c5 Nc3'],
  ['Sicilian Defence: Smith-Morra Gambit', 'e4 c5 d4 cxd4 c3'],
  ['Sicilian Defence: Grand Prix Attack', 'e4 c5 Nc3 Nc6 f4'],

  ['French Defence', 'e4 e6'],
  ['French Defence: Advance Variation', 'e4 e6 d4 d5 e5'],
  ['French Defence: Exchange Variation', 'e4 e6 d4 d5 exd5'],
  ['French Defence: Tarrasch Variation', 'e4 e6 d4 d5 Nd2'],
  ['French Defence: Winawer Variation', 'e4 e6 d4 d5 Nc3 Bb4'],
  ['French Defence: Classical Variation', 'e4 e6 d4 d5 Nc3 Nf6'],
  ['French Defence: Rubinstein Variation', 'e4 e6 d4 d5 Nc3 dxe4'],

  ['Caro-Kann Defence', 'e4 c6'],
  ['Caro-Kann Defence: Advance Variation', 'e4 c6 d4 d5 e5'],
  ['Caro-Kann Defence: Exchange Variation', 'e4 c6 d4 d5 exd5 cxd5'],
  ['Caro-Kann Defence: Panov Attack', 'e4 c6 d4 d5 exd5 cxd5 c4'],
  ['Caro-Kann Defence: Classical Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'],
  ['Caro-Kann Defence: Karpov Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7'],

  ['Scandinavian Defence', 'e4 d5'],
  ['Scandinavian Defence', 'e4 d5 exd5 Qxd5'],
  ['Scandinavian Defence: Modern Variation', 'e4 d5 exd5 Nf6'],
  ["Alekhine's Defence", 'e4 Nf6'],
  ['Pirc Defence', 'e4 d6 d4 Nf6 Nc3 g6'],
  ['Pirc Defence: Austrian Attack', 'e4 d6 d4 Nf6 Nc3 g6 f4'],
  ['Modern Defence', 'e4 g6'],
  ['Nimzowitsch Defence', 'e4 Nc6'],
  ["Owen's Defence", 'e4 b6'],

  // ---------------------------------------------------------------- 1. d4
  ["Queen's Pawn Opening", 'd4'],
  ["Queen's Pawn Game", 'd4 d5'],
  ["Queen's Gambit", 'd4 d5 c4'],
  ["Queen's Gambit Accepted", 'd4 d5 c4 dxc4'],
  ["Queen's Gambit Declined", 'd4 d5 c4 e6'],
  ["Queen's Gambit Declined: Exchange Variation", 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5'],
  ['Semi-Tarrasch Defence', 'd4 d5 c4 e6 Nc3 Nf6 Nf3 c5'],
  ['Tarrasch Defence', 'd4 d5 c4 e6 Nc3 c5'],
  ['Slav Defence', 'd4 d5 c4 c6'],
  ['Semi-Slav Defence', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6'],
  ['Semi-Slav Defence: Meran Variation', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3 dxc4'],
  ['Chigorin Defence', 'd4 d5 c4 Nc6'],
  ['Albin Countergambit', 'd4 d5 c4 e5'],
  ['Baltic Defence', 'd4 d5 c4 Bf5'],
  ['London System', 'd4 d5 Bf4'],
  ['London System', 'd4 d5 Nf3 Nf6 Bf4'],
  ['London System', 'd4 Nf6 Nf3 e6 Bf4'],
  ['London System', 'd4 Nf6 Bf4'],
  ['Colle System', 'd4 d5 Nf3 Nf6 e3'],
  ['Blackmar-Diemer Gambit', 'd4 d5 e4'],
  ['Richter-Veresov Attack', 'd4 d5 Nc3 Nf6 Bg5'],

  ['Indian Defence', 'd4 Nf6'],
  ['Indian Game', 'd4 Nf6 c4'],
  ["King's Indian Defence", 'd4 Nf6 c4 g6 Nc3 Bg7'],
  ["King's Indian Defence: Classical Variation", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5'],
  ["King's Indian Defence: Sämisch Variation", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3'],
  ["King's Indian Defence: Four Pawns Attack", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4'],
  ['Grünfeld Defence', 'd4 Nf6 c4 g6 Nc3 d5'],
  ['Grünfeld Defence: Exchange Variation', 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3'],
  ['Nimzo-Indian Defence', 'd4 Nf6 c4 e6 Nc3 Bb4'],
  ["Queen's Indian Defence", 'd4 Nf6 c4 e6 Nf3 b6'],
  ['Bogo-Indian Defence', 'd4 Nf6 c4 e6 Nf3 Bb4+'],
  ['Catalan Opening', 'd4 Nf6 c4 e6 g3'],
  ['Benoni Defence', 'd4 Nf6 c4 c5'],
  ['Modern Benoni', 'd4 Nf6 c4 c5 d5 e6'],
  ['Benko Gambit', 'd4 Nf6 c4 c5 d5 b5'],
  ['Old Indian Defence', 'd4 Nf6 c4 d6'],
  ['Budapest Gambit', 'd4 Nf6 c4 e5'],
  ['Trompowsky Attack', 'd4 Nf6 Bg5'],
  ['Torre Attack', 'd4 Nf6 Nf3 e6 Bg5'],
  ['Dutch Defence', 'd4 f5'],
  ['Dutch Defence: Leningrad Variation', 'd4 f5 g3 Nf6 Bg2 g6'],
  ['Dutch Defence: Stonewall Variation', 'd4 f5 g3 Nf6 Bg2 e6 Nf3 d5 O-O Bd6 c4 c6'],
  ['Old Benoni', 'd4 c5'],
  ['Englund Gambit', 'd4 e5'],

  // ---------------------------------------------------------------- others
  ['English Opening', 'c4'],
  ['English Opening: Reversed Sicilian', 'c4 e5'],
  ['English Opening: Symmetrical Variation', 'c4 c5'],
  ['English Opening: Anglo-Indian Defence', 'c4 Nf6'],
  ['Réti Opening', 'Nf3 d5 c4'],
  ['Zukertort Opening', 'Nf3'],
  ["King's Indian Attack", 'Nf3 d5 g3'],
  ["Bird's Opening", 'f4'],
  ["From's Gambit", 'f4 e5'],
  ["Larsen's Opening", 'b3'],
  ['Polish Opening', 'b4'],
  ["King's Fianchetto Opening", 'g3'],
  ['Grob Opening', 'g4'],
  ["Van Geet Opening", 'Nc3'],
  ["Van 't Kruijs Opening", 'e3'],
  ['Mieses Opening', 'd3'],
  ["Anderssen's Opening", 'a3'],
];

// The position after each line, and its name. Built when first wanted.
let named = null;

function table() {
  if (named) return named;
  named = new Map();
  for (const [name, line] of OPENINGS) {
    let state = parseFen(START_FEN);
    for (const san of line.split(' ')) {
      const move = sanToMove(state, san);
      if (!move) throw new Error(`${name}: ${san} is not legal`);
      state = applyMove(state, move);
    }
    named.set(positionKey(state), name);
  }
  return named;
}

// The opening of a game's `history` ({ state, move } for each move), or ''. Only
// games from the usual starting position have one.
export function openingOf(history) {
  if (!history.length || positionKey(history[0].state) !== positionKey(parseFen(START_FEN))) return '';
  const names = table();
  let found = '';
  // No line in the list is longer than this.
  for (const { state, move } of history.slice(0, 24)) found = names.get(positionKey(applyMove(state, move))) ?? found;
  return found;
}
