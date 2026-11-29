// Puzzles from the famous games: find the move that was played. Another move the
// engine rates as strong also counts, so that good chess is never called wrong.
import { applyMove, colorOf, inCheck, legalMoves, moveToUci, squareName, toSan } from './engine.js';
import { createStockfish } from './analysis/stockfish.js';
import { createStockfishWorker } from './analysis/stockfishWorker.js';
import { judgeAttempt } from './puzzles/check.js';
import { PUZZLES, PUZZLE_KEY, firstUnsolved, markSolved, puzzleKey } from './puzzles/list.js';
import { stage } from './showcase.js';
import { load, save } from './storage.js';

const DEPTH = 16;
const NAMES = { w: 'White', b: 'Black' };
const $ = (id) => document.getElementById(id);

// view: { sync(state, history), animate(move, history) => Promise,
//   unanimate(entry, history) => Promise, mark(marks), arrow(move | null),
//   promotion(colour, square) => Promise<letter | null>, sound(name),
//   face(colour), exit() }
export function createPuzzleMode(view) {
  let active = false;
  let index = 0;
  let solved = {};
  let puzzle = null; // { moment, before, prior, answer, san }
  // 'solving', 'busy' while a move is made or checked, then 'solved' (the game's
  // move) or 'strong' (another as good, with the move left on the board)
  let phase = 'solving';
  let tried = null; // the move left on the board
  let hint = 0; // 1: the piece is shown; 2: the whole move
  let selected = -1;
  let hovered = -1;
  let visit = 0; // grows whenever the puzzle is changed or left
  let engine = null;

  const evaluate = (fen, options) => {
    engine ||= createStockfish(createStockfishWorker(), { depth: DEPTH });
    return engine.analyse(fen, options);
  };
  const stopEngine = () => {
    engine?.dispose();
    engine = null;
  };

  const movesFrom = (square) => (puzzle && phase === 'solving'
    ? legalMoves(puzzle.before).filter((m) => m.from === square) : []);
  const answerMove = () => legalMoves(puzzle.before).find((m) => moveToUci(m) === puzzle.answer);

  // ---------------------------------------------------------------- showing

  function marks() {
    const list = [];
    const last = tried?.move ?? puzzle.prior.at(-1)?.move;
    if (last) list.push({ square: last.from, style: 'last' }, { square: last.to, style: 'last' });
    const state = tried ? applyMove(puzzle.before, tried.move) : puzzle.before;
    if (inCheck(state)) list.push({ square: state.board.indexOf(state.turn === 'w' ? 'K' : 'k'), style: 'check' });
    if (phase === 'solving' && hint) {
      list.push({ square: answerMove().from, style: 'hint' });
      if (hint > 1) list.push({ square: answerMove().to, style: 'hint' });
    }
    if (selected >= 0) {
      list.push({ square: selected, style: 'selected' });
      const seen = new Set();
      for (const move of movesFrom(selected)) {
        if (seen.has(move.to)) continue;
        seen.add(move.to);
        list.push({ square: move.to, style: move.captured ? 'capture' : 'target' });
      }
    }
    if (hovered >= 0) list.push({ square: hovered, style: 'hover' });
    view.mark(list);
    view.arrow(phase === 'solving' && hint > 1 ? answerMove() : null);
  }

  function say(message, kind = '') {
    const box = $('puzzle-message');
    box.textContent = message;
    box.className = kind;
  }

  function panel() {
    const { moment, before, san } = puzzle;
    const done = phase === 'solved' || phase === 'strong';
    const count = PUZZLES.filter((m) => solved[puzzleKey(m)]).length;
    $('puzzle-count').textContent = `${count} of ${PUZZLES.length} solved`;
    $('puzzle-who').textContent = moment.who;
    // The title and the note would give the move away.
    $('puzzle-title').textContent = done ? moment.title : `${NAMES[before.turn]} to move. Find the move played in the game.`;
    $('puzzle-note').textContent = phase === 'solved' ? `${san}. ${moment.note}` : '';
    $('puzzle-hint').hidden = phase !== 'solving' || hint > 1;
    $('puzzle-hint').textContent = hint ? 'Show move' : 'Hint';
    $('puzzle-again').hidden = !done;
    $('puzzle-again').textContent = phase === 'strong' ? 'Find the game’s move' : 'Try again';
    $('puzzle-previous').disabled = $('puzzle-next').disabled = phase === 'busy';
    $('puzzle-pick').disabled = phase === 'busy';
    $('puzzle-pick').replaceChildren(...PUZZLES.map((m, i) => new Option(
      `${solved[puzzleKey(m)] ? '✓ ' : ''}Puzzle ${i + 1}: ${m.who}`, String(i), false, i === index,
    )));
  }

  function refresh() {
    panel();
    marks();
  }

  function show(i) {
    visit += 1;
    index = (i + PUZZLES.length) % PUZZLES.length;
    const moment = PUZZLES[index];
    const scene = stage(moment);
    puzzle = {
      moment,
      before: scene.before,
      prior: scene.history.slice(0, -1),
      answer: moveToUci(scene.entry.move),
      san: scene.move,
    };
    reset();
    say('');
    view.face(scene.before.turn);
  }

  // The position as it was set.
  function reset() {
    phase = 'solving';
    tried = null;
    hint = 0;
    selected = hovered = -1;
    view.sync(puzzle.before, puzzle.prior);
    refresh();
  }

  // ---------------------------------------------------------------- trying

  function succeed(how) {
    phase = how;
    solved = markSolved(solved, puzzle.moment, hint > 0);
    save(PUZZLE_KEY, solved);
    view.sound('check');
    if (how === 'solved') say('Solved! That is the move played in the game.', 'good');
    else say('That is a strong move too, so it counts. A different one was played in the game.', 'good');
    refresh();
  }

  async function attempt(from, to) {
    const options = movesFrom(from).filter((m) => m.to === to);
    const own = visit;
    let move = options[0];
    selected = hovered = -1;
    if (move.promotion) {
      const letter = await view.promotion(puzzle.before.turn, squareName(to));
      if (own !== visit) return;
      move = options.find((m) => m.promotion === letter);
      if (!move) {
        refresh();
        return;
      }
    }
    phase = 'busy';
    tried = { move };
    const entry = { state: puzzle.before, move, san: toSan(puzzle.before, move) };
    say('');
    refresh();
    await view.animate(move, [...puzzle.prior, entry]);
    if (own !== visit) return;
    const uci = moveToUci(move);
    let verdict;
    let trouble = '';
    try {
      if (uci !== puzzle.answer) say('Checking your move…');
      verdict = await judgeAttempt({ state: puzzle.before, uci, answer: puzzle.answer }, evaluate);
    } catch (error) {
      stopEngine();
      trouble = `The engine could not check that move. ${error.message}`;
    }
    if (own !== visit) return;
    if (verdict === 'played') succeed('solved');
    else if (verdict === 'strong') succeed('strong');
    else {
      say(trouble || `${entry.san} is not the move. Try again.`, 'bad');
      view.sound('illegal');
      tried = null;
      refresh();
      await view.unanimate(entry, puzzle.prior);
      if (own !== visit) return;
      view.sync(puzzle.before, puzzle.prior);
      phase = 'solving';
      refresh();
    }
  }

  function click(square) {
    if (phase !== 'solving') return;
    if (selected >= 0 && movesFrom(selected).some((m) => m.to === square)) {
      attempt(selected, square);
      return;
    }
    const piece = square >= 0 ? puzzle.before.board[square] : null;
    if (piece && colorOf(piece) === puzzle.before.turn && square !== selected) {
      selected = square;
      view.sound('select');
    } else selected = -1;
    marks();
  }

  function close() {
    if (!active) return;
    active = false;
    visit += 1;
    stopEngine();
    view.arrow(null);
    document.body.classList.remove('puzzling');
    $('puzzle').hidden = true;
    view.exit();
  }

  $('puzzle-hint').addEventListener('click', () => {
    if (phase !== 'solving') return;
    hint += 1;
    selected = -1;
    say(hint > 1 ? `The move is ${puzzle.san}. Play it on the board.` : 'The piece to move is marked.');
    refresh();
  });
  $('puzzle-again').addEventListener('click', () => {
    say('');
    reset();
  });
  $('puzzle-previous').addEventListener('click', () => show(index - 1));
  $('puzzle-next').addEventListener('click', () => show(index + 1));
  $('puzzle-pick').addEventListener('change', (event) => show(Number(event.target.value)));
  $('puzzle-exit').addEventListener('click', close);

  return {
    open() {
      if (active) return;
      active = true;
      const kept = load(PUZZLE_KEY);
      solved = kept && typeof kept === 'object' ? kept : {};
      document.body.classList.add('puzzling');
      $('puzzle').hidden = false;
      show(firstUnsolved(solved));
    },
    close,
    click,
    // Escape lets go of the piece in hand.
    deselect() {
      selected = -1;
      if (active) marks();
    },
    targets: () => movesFrom(selected).map((m) => m.to),
    movable: (square) => movesFrom(square).length > 0,
    useful: (square) => movesFrom(square).length > 0 || movesFrom(selected).some((m) => m.to === square),
    hover(square) {
      if (!active || square === hovered) return;
      hovered = square;
      marks();
    },
    get active() { return active; },
    // Development aid.
    get debug() { return puzzle && { index, phase, hint, answer: puzzle.answer, san: puzzle.san }; },
  };
}
