import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legalMoves, moveToUci, toFen } from '../src/engine.js';
import { createJudge } from '../src/analysis/judge.js';
import { endOfLine, play, readPasted, studyOfGame } from '../src/analysis/study.js';

// Morphy's finish in the Opera Game: the queen is offered on b8.
const OPERA = '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 '
  + '9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+';

const opera = () => studyOfGame(readPasted(OPERA).game);

// An engine that calls every position level and prefers whatever was played.
function approving(root) {
  const choice = new Map();
  for (let n = root; n.children.length; [n] = n.children) choice.set(toFen(n.state), moveToUci(n.children[0].move));
  const asked = [];
  let opened = 0;
  let disposed = 0;
  return {
    asked,
    get opened() { return opened; },
    get disposed() { return disposed; },
    open() {
      opened++;
      return {
        async evaluate(fen) {
          asked.push(fen);
          return { cp: 0, bestmove: choice.get(fen) ?? 'a2a3', pv: [] };
        },
        dispose() { disposed++; },
      };
    },
  };
}

test('a move on the analysis board is rated and commented on as in a review', async () => {
  const root = opera();
  const fake = approving(root);
  const judge = createJudge({ open: fake.open });
  const queen = endOfLine(root);
  assert.equal(judge.verdict(queen), null);
  assert.equal(fake.opened, 0, 'no engine until one is needed');
  await judge.want([queen]);
  const found = judge.verdict(queen);
  assert.equal(found.classification, 'brilliant');
  assert.match(found.comment, /Qb8\+/);
  assert.equal(found.bestUci, 'b3b8');
});

test('the moves are judged in the order wanted, and a position is searched once', async () => {
  const root = opera();
  const fake = approving(root);
  const order = [];
  const judge = createJudge({ open: fake.open, onRated: (node) => order.push(node.san) });
  const queen = endOfLine(root);
  await judge.want([queen, queen.parent, queen.parent.parent, root]);
  assert.deepEqual(order, ['Qb8+', 'Nxd7', 'Bxd7+']);
  // Three moves meet in four positions.
  assert.equal(fake.asked.length, 4);
  assert.equal(new Set(fake.asked).size, 4);
  await judge.want([queen]);
  assert.equal(order.length, 3, 'a verdict already reached is kept');
});

test('a variation is judged like any other move', async () => {
  const root = opera();
  const fake = approving(root);
  const judge = createJudge({ open: fake.open });
  const { parent } = endOfLine(root);
  const other = play(parent, legalMoves(parent.state).find((m) => moveToUci(m) !== moveToUci(parent.children[0].move)));
  await judge.want([other]);
  assert.ok(judge.verdict(other).classification);
});

test('stopping gives the engine back and keeps what was found', async () => {
  const root = opera();
  const fake = approving(root);
  const judge = createJudge({ open: fake.open });
  const queen = endOfLine(root);
  await judge.want([queen]);
  judge.stop();
  assert.equal(fake.disposed, 1);
  assert.equal(judge.verdict(queen).classification, 'brilliant');
  await judge.want([queen.parent]);
  assert.equal(fake.opened, 2, 'a new engine is made when wanted again');
});

test('an engine that fails is reported once, and not tried over and over', async () => {
  const errors = [];
  let tries = 0;
  const judge = createJudge({
    open: () => ({
      async evaluate() {
        tries++;
        throw new Error('Stockfish could not run.');
      },
      dispose() {},
    }),
    onError: (message) => errors.push(message),
  });
  const root = opera();
  await judge.want([endOfLine(root), endOfLine(root).parent]);
  assert.deepEqual(errors, ['Stockfish could not run.']);
  assert.equal(tries, 1);
});
