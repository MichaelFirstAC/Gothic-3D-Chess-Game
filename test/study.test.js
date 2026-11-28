import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legalMoves, parsePgn, toFen, uciToMove, START_FEN } from '../src/engine.js';
import * as study from '../src/analysis/study.js';
import { createLiveEngine, parseLine } from '../src/analysis/liveEngine.js';

const problem = (fen) => study.positionProblem(study.settle(study.readFen(fen)));

test('positions no game could reach are refused, with the reason', () => {
  assert.equal(problem(START_FEN), '');
  assert.equal(problem('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), '');
  assert.match(problem('8/8/8/8/8/8/8/8 w - - 0 1'), /White needs exactly one king/);
  assert.match(problem('4k3/8/8/8/8/8/8/3KK3 w - - 0 1'), /White needs exactly one king/);
  assert.match(problem('P3k3/8/8/8/8/8/8/4K3 w - - 0 1'), /first or last rank/);
  assert.match(problem('4k3/8/8/4Q3/8/8/8/4K3 w - - 0 1'), /Black is in check/);
  assert.equal(problem('4k3/8/8/4Q3/8/8/8/4K3 b - - 0 1'), '');
  // Two kings side by side are each in check.
  assert.match(problem('8/8/8/3kK3/8/8/8/8 w - - 0 1'), /in check/);
  assert.match(problem('4k3/pppppppp/p7/8/8/8/8/4K3 w - - 0 1'), /eight pawns/);
  // Nine queens would need eight promoted pawns, and there is still one on the board.
  assert.match(problem('4k3/8/8/8/QQQQ4/QQQQQ3/7P/4K3 w - - 0 1'), /more pieces than a game allows/);
  assert.match(problem('4k3/8/8/8/1b6/3n4/8/r3K3 w - - 0 1'), /three pieces giving check/);
  assert.equal(problem('4k3/8/8/8/1b6/3n4/8/4K3 w - - 0 1'), '', 'a double check is possible');
});

test('castling and en passant are kept only where the pieces allow them', () => {
  const settled = study.settle(study.readFen('r3k2r/8/8/8/8/8/8/R3K3 w KQkq - 0 1'));
  assert.deepEqual(settled.castling, { K: false, Q: true, k: true, q: true });
  assert.equal(toFen(study.settle(study.readFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2'))).split(' ')[3], 'd6');
  assert.equal(toFen(study.settle(study.readFen('4k3/8/8/4P3/8/8/8/4K3 w - d6 0 2'))).split(' ')[3], '-');
});

test('a pasted FEN is read strictly, and anything else is read as a game', () => {
  assert.equal(toFen(study.readPasted(`  ${START_FEN}  `).position), START_FEN);
  assert.equal(study.readFen('4k3/8/8/8/8/8/8/4K3 b').turn, 'b', 'the counters may be left off');
  assert.throws(() => study.readFen('4k3/8/8/8/8/8/8/4K4 w - - 0 1'), /not a position/);
  assert.throws(() => study.readFen('4k3/8/8/8/8/8/4K3 w - - 0 1'), /not a position/);
  assert.throws(() => study.readFen('4k3/8/8/8/8/8/8/4K3 x - - 0 1'), /cannot be read/);
  assert.throws(() => study.readPasted(''), /Paste a FEN or a PGN/);
  assert.throws(() => study.readPasted('good morning'));
  const { game } = study.readPasted('1. e4 e5 2. Nf3 *');
  assert.equal(game.history.length, 3);
  assert.equal(toFen(game.start), START_FEN);
});

const after = (at, uci) => study.play(at, uciToMove(at.state, uci, legalMoves(at.state)));
const read = (root) => study.notation(root)
  .map((item) => (item.kind === 'move' ? `${item.number}${item.node.san}` : item.kind === 'open' ? '(' : ')'))
  .join(' ');

test('other moves tried from a position become variations, and none is lost', () => {
  const root = study.createStudy(study.startPosition());
  const e4 = after(root, 'e2e4');
  const e5 = after(e4, 'e7e5');
  after(e5, 'g1f3');
  const c5 = after(e4, 'c7c5');
  after(c5, 'g1f3');
  assert.equal(read(root), '1.e4 e5 ( 1…c5 2.Nf3 ) 2.Nf3');
  // The same move again goes to the one already there.
  assert.equal(after(e4, 'e7e5'), e5);
  assert.equal(e4.children.length, 2);
  after(root, 'd2d4');
  assert.equal(read(root), '1.e4 ( 1.d4 ) 1…e5 ( 1…c5 2.Nf3 ) 2.Nf3');
});

test('a line can be read back, followed to its end and cut off', () => {
  const root = study.studyOfGame(study.readPasted('1. f3 e5 2. g4 Qh4#').game);
  const end = study.endOfLine(root);
  assert.equal(end.san, 'Qh4#');
  assert.deepEqual(study.lineTo(end).map((h) => h.san), ['f3', 'e5', 'g4', 'Qh4#']);
  assert.deepEqual(study.lineTo(root), []);
  const cut = study.remove(end.parent);
  assert.equal(cut.san, 'e5');
  assert.equal(read(root), '1.f3 e5');
  assert.equal(study.remove(root), root, 'the start cannot be cut off');
});

test('a game from a set-up position keeps that position as its start', () => {
  const { game } = study.readPasted('[FEN "6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 30"]\n\n30... g6');
  const root = study.studyOfGame(game);
  assert.equal(read(root), '30…g6');
  assert.equal(study.lineTo(study.endOfLine(root))[0].state.turn, 'b');
});

// A stand-in for the engine's worker: it records what is said to it.
function fakeWorker() {
  const sent = [];
  const worker = {
    sent,
    terminated: false,
    postMessage: (command) => sent.push(command),
    terminate() { this.terminated = true; },
    say(...lines) { for (const line of lines) this.onmessage({ data: line }); },
  };
  return worker;
}

test('search reports are read, and bounds are passed over', () => {
  assert.deepEqual(parseLine('info depth 12 seldepth 20 multipv 2 score cp -31 nodes 5 pv e2e4 e7e5'),
    { rank: 2, depth: 12, score: { cp: -31 }, pv: ['e2e4', 'e7e5'] });
  assert.equal(parseLine('info depth 12 score cp 40 lowerbound pv e2e4'), null);
  assert.equal(parseLine('info depth 12 currmove e2e4'), null);
});

test('the engine follows the board, and reports on old positions are dropped', () => {
  const worker = fakeWorker();
  const reports = [];
  const engine = createLiveEngine(worker, { depth: 9, lines: 3, onUpdate: (r) => reports.push(r) });
  engine.look('first');
  assert.deepEqual(worker.sent, ['uci'], 'nothing is searched before the engine is ready');
  worker.say('uciok', 'readyok');
  assert.deepEqual(worker.sent.slice(1), ['setoption name MultiPV value 3', 'isready', 'position fen first', 'go depth 9']);

  worker.say('info depth 4 multipv 1 score cp 20 pv e2e4');
  assert.equal(reports.at(-1).fen, 'first');

  worker.sent.length = 0;
  engine.look('second');
  engine.look('third');
  assert.deepEqual(worker.sent, ['stop'], 'one stop, and no new search until it is answered');
  const before = reports.length;
  worker.say('info depth 5 multipv 1 score cp 25 pv d2d4', 'bestmove d2d4');
  assert.equal(reports.length, before, 'the stopped search says nothing more');
  assert.deepEqual(worker.sent.slice(1), ['position fen third', 'go depth 9'], 'only the latest position');

  worker.say('info depth 9 multipv 2 score cp 5 pv c2c4', 'info depth 9 multipv 1 score cp 11 pv g1f3', 'bestmove g1f3');
  assert.deepEqual(reports.at(-1).lines.map((l) => l.pv[0]), ['g1f3', 'c2c4']);
  assert.equal(reports.at(-1).done, true);
  engine.dispose();
  assert.ok(worker.terminated);
});

test('an engine that cannot run says so once', () => {
  const worker = fakeWorker();
  const errors = [];
  const engine = createLiveEngine(worker, { onError: (message) => errors.push(message) });
  worker.onerror({ preventDefault() {} });
  worker.onerror({ preventDefault() {} });
  assert.deepEqual(errors, ['Stockfish could not run.']);
  engine.look('anything');
  assert.deepEqual(worker.sent, ['uci']);
});
