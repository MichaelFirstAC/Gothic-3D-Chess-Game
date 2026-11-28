// The analysis board's rules: which set-up positions are possible, reading
// pasted positions and games, and the tree of moves tried from a position.
// Pure functions: no DOM, engine or renderer.
import {
  START_FEN, applyMove, colorOf, isAttacked, legalMoves, other, parseFen, parsePgn, rankOf, squareIndex, toSan,
} from '../engine.js';

const NAMES = { w: 'White', b: 'Black' };

// ---------------------------------------------------------------- positions

export const startPosition = () => parseFen(START_FEN);

export const emptyPosition = () => parseFen('8/8/8/8/8/8/8/8 w - - 0 1');

export const copyPosition = (state) => ({ ...state, board: state.board.slice(), castling: { ...state.castling } });

// Where king and rook must stand for each castling right.
const CASTLES = { K: [4, 'K', 7, 'R'], Q: [4, 'K', 0, 'R'], k: [60, 'k', 63, 'r'], q: [60, 'k', 56, 'r'] };

export const castlingPossible = (board, right) => {
  const [king, kingPiece, rook, rookPiece] = CASTLES[right];
  return board[king] === kingPiece && board[rook] === rookPiece;
};

// An en passant square only means anything just after a pawn's double step.
function enPassant(state) {
  const { board, turn, ep } = state;
  if (ep < 0 || rankOf(ep) !== (turn === 'w' ? 5 : 2) || board[ep]) return -1;
  const step = turn === 'w' ? -8 : 8;
  return board[ep + step] === (turn === 'w' ? 'p' : 'P') && !board[ep - step] ? ep : -1;
}

// A set-up position with only the rights that its pieces allow.
export function settle(state) {
  const castling = {};
  for (const right of Object.keys(CASTLES)) {
    castling[right] = Boolean(state.castling[right]) && castlingPossible(state.board, right);
  }
  return { ...copyPosition(state), castling, ep: enPassant(state) };
}

// How many of `by`'s pieces attack `square`.
function attackers(board, square, by) {
  // Each is tried alone, with the others standing in only to block.
  const blocker = by === 'w' ? 'p' : 'P';
  return board.filter((piece, from) => piece && colorOf(piece) === by && isAttacked(
    board.map((p, i) => (p && colorOf(p) === by && i !== from ? blocker : p)), square, by,
  )).length;
}

// Why the engine and the rules cannot work from this position, or '' if they can.
// (An engine may crash on a position that no game could reach.)
export function positionProblem(state) {
  const { board, turn } = state;
  for (const color of ['w', 'b']) {
    const own = board.filter((p) => p && colorOf(p) === color).map((p) => p.toLowerCase());
    const count = (type) => own.filter((p) => p === type).length;
    if (count('k') !== 1) return `${NAMES[color]} needs exactly one king.`;
    if (count('p') > 8) return `${NAMES[color]} has more than eight pawns.`;
    // Every piece beyond the usual set must once have been a pawn.
    const promoted = Math.max(0, count('q') - 1) + Math.max(0, count('r') - 2)
      + Math.max(0, count('b') - 2) + Math.max(0, count('n') - 2);
    if (own.length > 16 || promoted + count('p') > 8) return `${NAMES[color]} has more pieces than a game allows.`;
  }
  if (board.some((p, square) => p?.toLowerCase() === 'p' && (rankOf(square) === 0 || rankOf(square) === 7))) {
    return 'Pawns cannot stand on the first or last rank.';
  }
  const king = (color) => board.indexOf(color === 'w' ? 'K' : 'k');
  const waiting = other(turn);
  if (isAttacked(board, king(waiting), turn)) {
    return `${NAMES[waiting]} is in check, so it must be ${NAMES[waiting]} to move.`;
  }
  if (attackers(board, king(turn), waiting) > 2) return 'No game can have three pieces giving check at once.';
  return '';
}

// ---------------------------------------------------------------- pasted text

// Reads a FEN strictly. The move counters may be left off.
export function readFen(text) {
  const parts = text.trim().split(/\s+/);
  const [placement, turn = 'w', castling = '-', ep = '-', halfmove = '0', fullmove = '1'] = parts;
  const rows = placement.split('/');
  const width = (row) => [...row].reduce((sum, ch) => sum + (/[1-8]/.test(ch) ? Number(ch) : 1), 0);
  if (parts.length > 6 || rows.length !== 8
      || rows.some((row) => !/^[1-8pnbrqkPNBRQK]+$/.test(row) || width(row) !== 8)) {
    throw new Error('That is not a position in FEN.');
  }
  if (!/^[wb]$/.test(turn) || !/^(-|[KQkq]+)$/.test(castling) || !/^(-|[a-h][36])$/.test(ep)
      || !/^\d+$/.test(halfmove) || !/^\d+$/.test(fullmove)) {
    throw new Error('The end of that FEN cannot be read.');
  }
  const state = parseFen([placement, turn, castling, ep, halfmove, fullmove].join(' '));
  if (ep !== '-') state.ep = squareIndex(ep);
  return state;
}

// What was pasted: a FEN, giving { position }, or a PGN, giving { game } as
// { start, history }.
export function readPasted(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Paste a FEN or a PGN first.');
  if (/^[1-8pnbrqkPNBRQK]+(\/[1-8pnbrqkPNBRQK]+){7}(\s|$)/.test(trimmed)) return { position: readFen(trimmed) };
  const { headers, game } = parsePgn(trimmed);
  const start = game.history[0]?.state ?? (headers.FEN ? readFen(headers.FEN) : game.state);
  return { game: { start, history: game.history } };
}

// ---------------------------------------------------------------- the move tree

const node = (state, parent = null, move = null, san = '') => ({ state, parent, move, san, children: [] });

// A study begins at one position. The first move tried from any position is its
// main line; others tried there become variations of it.
export const createStudy = (position) => node(position);

const same = (a, b) => a.from === b.from && a.to === b.to && a.promotion === b.promotion;

// The position after a legal move from `at`: the one already there if the move
// has been tried before.
export function play(at, move) {
  const known = at.children.find((child) => same(child.move, move));
  if (known) return known;
  const child = node(applyMove(at.state, move), at, move, toSan(at.state, move, legalMoves(at.state)));
  at.children.push(child);
  return child;
}

export function studyOfGame({ start, history }) {
  const root = createStudy(start);
  history.reduce((at, entry) => play(at, entry.move), root);
  return root;
}

// The moves from the start to `at`, in the form a Game keeps its history.
export function lineTo(at) {
  const line = [];
  for (let n = at; n.parent; n = n.parent) line.unshift({ state: n.parent.state, move: n.move, san: n.san });
  return line;
}

export function endOfLine(at) {
  let n = at;
  while (n.children.length) [n] = n.children;
  return n;
}

// Cuts off a move and all that followed it. Returns the position before it.
export function remove(at) {
  if (!at.parent) return at;
  at.parent.children.splice(at.parent.children.indexOf(at), 1);
  return at.parent;
}

// The whole tree in reading order, as 'move' items and the 'open' and 'close' of
// each variation, which follows the main move it stands in for.
export function notation(root) {
  const items = [];
  // A black move shows its number where a line begins or resumes.
  let resume = true;
  const write = (n) => {
    const { turn, fullmove } = n.parent.state;
    const number = turn === 'w' ? `${fullmove}.` : resume ? `${fullmove}…` : '';
    items.push({ kind: 'move', node: n, number });
    resume = false;
  };
  const walk = (from) => {
    const [main, ...others] = from.children;
    if (!main) return;
    write(main);
    for (const alternative of others) {
      items.push({ kind: 'open' });
      resume = true;
      write(alternative);
      walk(alternative);
      items.push({ kind: 'close' });
      resume = true;
    }
    walk(main);
  };
  walk(root);
  return items;
}
