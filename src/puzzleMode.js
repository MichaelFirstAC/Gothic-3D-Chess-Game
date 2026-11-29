// Puzzles: a training ladder from easy to hard, whose solutions may run to
// several moves, and the moves played in famous games. In those, another move
// the engine rates as strong also counts.
import { applyMove, colorOf, inCheck, legalMoves, moveToUci, squareName, toSan, uciToMove } from './engine.js';
import { createStockfish } from './analysis/stockfish.js';
import { createStockfishWorker } from './analysis/stockfishWorker.js';
import { judgeAttempt } from './puzzles/check.js';
import { PUZZLE_KEY, SETS, firstUnsolved, markSolved } from './puzzles/list.js';
import { stage } from './showcase.js';
import { load, save } from './storage.js';

const DEPTH = 16;
const SET_KEY = 'gothic-puzzle-set';
const NAMES = { w: 'White', b: 'Black' };
const $ = (id) => document.getElementById(id);

// view: { sync(state, history), animate(move, history) => Promise,
//   unanimate(entry, history) => Promise, mark(marks), arrow(move | null),
//   promotion(colour, square) => Promise<letter | null>, sound(name),
//   face(colour), exit() }
export function createPuzzleMode(view) {
  let active = false;
  let set = 'ladder';
  let index = 0;
  let solved = {};
  let puzzle = null; // { item, start, line, step, state, history, helped, san }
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
    ? legalMoves(puzzle.state).filter((m) => m.from === square) : []);
  const answerMove = () => uciToMove(puzzle.state, puzzle.line[puzzle.step]);

  // ---------------------------------------------------------------- showing

  function marks() {
    const list = [];
    const last = tried?.move ?? puzzle.history.at(-1)?.move;
    if (last) list.push({ square: last.from, style: 'last' }, { square: last.to, style: 'last' });
    const state = tried ? applyMove(puzzle.state, tried.move) : puzzle.state;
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

  // What is asked. For the famous games, the title would give the move away.
  function prompt() {
    const side = NAMES[puzzle.start.before.turn];
    const { item } = puzzle;
    if (item.moment) return `${side} to move. Find the move played in the game.`;
    const count = (puzzle.line.length + 1) / 2;
    if (item.mate) return `${side} to move. Mate in ${count}.`;
    return count > 1 ? `${side} to move. Find the winning combination: ${count} moves.` : `${side} to move. Find the winning move.`;
  }

  // The solution in the usual notation.
  function solutionText() {
    let state = puzzle.start.before;
    return puzzle.line.map((uci, i) => {
      const move = uciToMove(state, uci);
      const number = state.turn === 'w' ? `${state.fullmove}. ` : i ? '' : `${state.fullmove}… `;
      const text = number + toSan(state, move);
      state = applyMove(state, move);
      return text;
    }).join(' ');
  }

  function listing(puzzles) {
    const groups = new Map();
    puzzles.forEach((item, i) => {
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(new Option(`${solved[item.key] ? '✓ ' : ''}${item.label}`, String(i), false, i === index));
    });
    return [...groups].map(([name, options]) => {
      const group = document.createElement('optgroup');
      group.label = name;
      group.append(...options);
      return group;
    });
  }

  function panel() {
    const { item } = puzzle;
    const done = phase === 'solved' || phase === 'strong';
    const puzzles = SETS[set];
    const count = puzzles.filter((p) => solved[p.key]).length;
    $('puzzle-count').textContent = `${count} of ${puzzles.length} solved`;
    $('puzzle-who').textContent = item.moment ? item.moment.who : `${item.label} · ${item.group}`;
    $('puzzle-title').textContent = !done ? prompt() : item.moment ? item.moment.title : 'Solved';
    $('puzzle-note').textContent = phase !== 'solved' ? '' : item.moment ? `${puzzle.san}. ${item.moment.note}` : solutionText();
    $('puzzle-hint').hidden = phase !== 'solving' || hint > 1;
    $('puzzle-hint').textContent = hint ? 'Show move' : 'Hint';
    $('puzzle-again').hidden = !done;
    $('puzzle-again').textContent = phase === 'strong' ? 'Find the game’s move' : 'Try again';
    const busy = phase === 'busy';
    for (const id of ['previous', 'next', 'pick', 'set-ladder', 'set-famous']) $(`puzzle-${id}`).disabled = busy;
    for (const name of Object.keys(SETS)) $(`puzzle-set-${name}`).setAttribute('aria-pressed', String(name === set));
    $('puzzle-pick').replaceChildren(...listing(puzzles));
  }

  function refresh() {
    panel();
    marks();
  }

  function show(i) {
    visit += 1;
    const puzzles = SETS[set];
    index = (i + puzzles.length) % puzzles.length;
    const item = puzzles[index];
    const start = item.build();
    puzzle = { item, start, line: start.line, helped: false };
    puzzle.san = item.moment ? stage(item.moment).move : '';
    reset();
    say('');
    view.face(start.before.turn);
  }

  // The position as it was set.
  function reset() {
    phase = 'solving';
    tried = null;
    hint = 0;
    selected = hovered = -1;
    // Where the solution has got to.
    puzzle.step = 0;
    puzzle.state = puzzle.start.before;
    puzzle.history = puzzle.start.prior;
    view.sync(puzzle.state, puzzle.history);
    refresh();
  }

  // ---------------------------------------------------------------- trying

  function succeed(how) {
    phase = how;
    solved = markSolved(solved, puzzle.item.key, puzzle.helped);
    save(PUZZLE_KEY, solved);
    view.sound('check');
    if (how === 'strong') say('That is a strong move too, so it counts. A different one was played in the game.', 'good');
    else say(puzzle.item.moment ? 'Solved! That is the move played in the game.' : 'Solved!', 'good');
    refresh();
  }

  // The right move, with more to come: the reply is made, and it is your turn
  // again.
  async function carryOn(entry, own) {
    puzzle.history = [...puzzle.history, entry];
    puzzle.state = applyMove(puzzle.state, entry.move);
    tried = null;
    say('Right. Keep going.', 'good');
    refresh();
    const move = uciToMove(puzzle.state, puzzle.line[puzzle.step + 1]);
    const reply = { state: puzzle.state, move, san: toSan(puzzle.state, move) };
    await view.animate(move, [...puzzle.history, reply]);
    if (own !== visit) return;
    puzzle.history = [...puzzle.history, reply];
    puzzle.state = applyMove(puzzle.state, move);
    puzzle.step += 2;
    hint = 0;
    phase = 'solving';
    say(`${reply.san} was the reply. Your move.`, 'good');
    refresh();
  }

  async function attempt(from, to) {
    const options = movesFrom(from).filter((m) => m.to === to);
    const own = visit;
    let move = options[0];
    selected = hovered = -1;
    if (move.promotion) {
      const letter = await view.promotion(puzzle.state.turn, squareName(to));
      if (own !== visit) return;
      move = options.find((m) => m.promotion === letter);
      if (!move) {
        refresh();
        return;
      }
    }
    phase = 'busy';
    tried = { move };
    const entry = { state: puzzle.state, move, san: toSan(puzzle.state, move) };
    say('');
    refresh();
    await view.animate(move, [...puzzle.history, entry]);
    if (own !== visit) return;
    const uci = moveToUci(move);
    const after = applyMove(puzzle.state, move);
    // Any checkmate solves the puzzle there and then.
    const mates = inCheck(after) && !legalMoves(after).length;
    const right = uci === puzzle.line[puzzle.step];
    if (right && !mates && puzzle.step + 1 < puzzle.line.length) {
      await carryOn(entry, own);
      return;
    }
    let verdict = right ? 'played' : mates ? 'strong' : 'no';
    let trouble = '';
    // In a famous position another strong move counts too. The training
    // puzzles were checked to have only one.
    if (!right && !mates && puzzle.item.moment) {
      try {
        say('Checking your move…');
        verdict = await judgeAttempt({ state: puzzle.state, uci, answer: puzzle.line[0] }, evaluate);
      } catch (error) {
        stopEngine();
        trouble = `The engine could not check that move. ${error.message}`;
      }
    }
    if (own !== visit) return;
    // Mating another way is simply a solution, where there is no game's move.
    if (verdict === 'played' || (mates && !puzzle.item.moment)) succeed('solved');
    else if (verdict === 'strong') succeed('strong');
    else {
      say(trouble || `${entry.san} is not the move. Try again.`, 'bad');
      view.sound('illegal');
      tried = null;
      refresh();
      await view.unanimate(entry, puzzle.history);
      if (own !== visit) return;
      view.sync(puzzle.state, puzzle.history);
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
    const piece = square >= 0 ? puzzle.state.board[square] : null;
    if (piece && colorOf(piece) === puzzle.state.turn && square !== selected) {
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
    puzzle.helped = true;
    selected = -1;
    say(hint > 1 ? `The move is ${toSan(puzzle.state, answerMove())}. Play it on the board.` : 'The piece to move is marked.');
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
  for (const name of Object.keys(SETS)) {
    $(`puzzle-set-${name}`).addEventListener('click', () => {
      if (set === name) return;
      set = name;
      save(SET_KEY, set);
      show(firstUnsolved(solved, SETS[set]));
    });
  }

  return {
    open() {
      if (active) return;
      active = true;
      const kept = load(PUZZLE_KEY);
      solved = kept && typeof kept === 'object' ? kept : {};
      document.body.classList.add('puzzling');
      $('puzzle').hidden = false;
      set = Object.hasOwn(SETS, load(SET_KEY)) ? load(SET_KEY) : 'ladder';
      show(firstUnsolved(solved, SETS[set]));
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
    get debug() {
      return puzzle && {
        set, index, phase, hint, step: puzzle.step, line: puzzle.line, answer: puzzle.line[puzzle.step],
      };
    },
  };
}
