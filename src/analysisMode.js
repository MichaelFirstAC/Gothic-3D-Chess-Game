// "The Study": the analysis board. Pieces can be set up freely, then moves tried
// for both sides with the engine looking on. The live game is never touched.
import { colorOf, inCheck, legalMoves, squareName, toFen, uciToMove } from './engine.js';
import { createStockfishWorker } from './analysis/stockfishWorker.js';
import { createLiveEngine } from './analysis/liveEngine.js';
import { createStockfish } from './analysis/stockfish.js';
import { createJudge } from './analysis/judge.js';
import { LABELS, MARKS, searchDepth } from './reviewMode.js';
import { lineToSan } from './analysis/review.js';
import { openingOf } from './openings.js';
import { flipScore, formatScore, fromEngine, scoreCp, winPercent } from './analysis/score.js';
import * as study from './analysis/study.js';

const NAMES = { w: 'White', b: 'Black' };
const PIECES = { w: 'KQRBNP', b: 'kqrbnp' };
const PIECE_WORDS = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };

const $ = (id) => document.getElementById(id);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// view: { sync(state, history), animate(move, history) => Promise,
//         unanimate(entry, history) => Promise, mark(marks), arrow(move | null),
//         icon(piece) => element, promotion(color, square) => Promise,
//         sound(name), gamePosition() => state | null, exit() }
export function createAnalysisMode(view) {
  let active = false;
  let tab = 'moves'; // or 'setup'
  // The study is kept when the board is left, and found again on return.
  let root = study.createStudy(study.startPosition());
  let cursor = root;
  let shown = null; // the place in the tree the pieces on screen stand at
  let moving = false;
  let selected = -1;
  let hovered = -1;
  let draft = null; // the position being set up
  let brush = 'hand'; // 'hand', 'erase' or a piece letter
  let engine = null;
  let engineProblem = '';
  let thought = null; // the engine's latest report for the position shown
  let judgeProblem = '';

  // A second engine rates the moves tried, so that the lines being shown are
  // never held up by it.
  const judge = createJudge({
    open() {
      const own = createStockfish(createStockfishWorker(), { depth: searchDepth() });
      return { evaluate: (fen, options) => own.analyse(fen, options), dispose: () => own.dispose() };
    },
    onRated() {
      if (!active || editing()) return;
      renderTree();
      renderVerdict();
    },
    onError(message) {
      judgeProblem = `Moves cannot be judged: ${message} Switch Ratings off and on to try again.`;
      if (active && !editing()) renderVerdict();
    },
  });

  const editing = () => tab === 'setup';
  const judging = () => $('study-ratings').checked;

  // The move on screen first, then the rest of its line, then every other.
  function askForVerdicts() {
    if (!active || editing() || !judging() || judgeProblem) return;
    const here = [];
    for (let n = cursor; n.parent; n = n.parent) here.push(n);
    const all = study.notation(root).filter((item) => item.kind === 'move').map((item) => item.node);
    judge.want([...here, ...all]);
  }

  // What the Inquisition says of the move that led to the position shown.
  function renderVerdict() {
    const box = $('study-verdict');
    box.hidden = !judging() || (!cursor.parent && !judgeProblem);
    if (box.hidden) return;
    const rated = cursor.parent ? judge.verdict(cursor) : null;
    box.dataset.kind = rated?.classification ?? '';
    if (!rated) {
      box.replaceChildren(element('p', 'verdict-detail', judgeProblem || `The Inquisition is weighing ${cursor.san}…`));
      return;
    }
    const { turn, fullmove } = cursor.parent.state;
    const title = element('p', `verdict-title ${rated.classification}`,
      `${fullmove}${turn === 'w' ? '.' : '…'} ${cursor.san}: ${LABELS[rated.classification]}`);
    const row = element('div', 'verdict-head');
    row.append(title, element('span', 'verdict-score', formatScore(rated.whiteAfter)));
    const parts = [row, element('p', '', rated.comment)];
    if (rated.best && !['brilliant', 'best'].includes(rated.classification)) {
      // Tries the engine's move instead, as a variation.
      const instead = element('button', 'verdict-instead', `Try the engine's choice: ${rated.best.san}`);
      instead.type = 'button';
      const at = cursor.parent;
      instead.addEventListener('click', () => {
        const move = uciToMove(at.state, rated.bestUci);
        if (move) goTo(study.play(at, move));
      });
      parts.push(instead);
    }
    box.replaceChildren(...parts);
  }

  // ---------------------------------------------------------------- the board

  function targets() {
    if (editing() || selected < 0) return [];
    return legalMoves(cursor.state).filter((m) => m.from === selected);
  }

  function renderMarks() {
    if (!active) return;
    const marks = [];
    if (!editing()) {
      if (cursor.move) {
        marks.push({ square: cursor.move.from, style: 'played' }, { square: cursor.move.to, style: 'played' });
      }
      if (inCheck(cursor.state)) {
        marks.push({ square: cursor.state.board.indexOf(cursor.state.turn === 'w' ? 'K' : 'k'), style: 'check' });
      }
    }
    if (selected >= 0) marks.push({ square: selected, style: 'selected' });
    const seen = new Set();
    for (const move of targets()) {
      if (seen.has(move.to)) continue;
      seen.add(move.to);
      marks.push({ square: move.to, style: move.captured ? 'capture' : 'target' });
    }
    if (hovered >= 0) marks.push({ square: hovered, style: 'hover' });
    view.mark(marks);
  }

  // Brings the pieces to the cursor: a step either way is animated, and longer
  // jumps go straight there.
  async function drive() {
    if (moving) return;
    moving = true;
    while (active && !editing() && shown !== cursor) {
      const goal = cursor;
      const from = shown;
      shown = goal;
      if (from && goal.parent === from) {
        await view.animate(goal.move, study.lineTo(goal));
      } else if (from && from.parent === goal) {
        const entry = { state: goal.state, move: from.move, san: from.san };
        await view.unanimate(entry, study.lineTo(goal));
        // A safety net: whatever the animation did, the board ends up exact.
        if (active && !editing() && shown === goal) view.sync(goal.state, study.lineTo(goal));
      } else view.sync(goal.state, study.lineTo(goal));
    }
    moving = false;
  }

  function goTo(node) {
    cursor = node;
    selected = -1;
    thought = null;
    render();
    consider();
    askForVerdicts();
    drive();
  }

  // ---------------------------------------------------------------- the engine

  const wantsEngine = () => active && !editing() && $('study-engine').checked;

  // Points the engine at the position shown, starting it if need be.
  function consider() {
    if (!wantsEngine()) {
      engine?.look(null);
      return;
    }
    // A finished position has nothing to search.
    if (!legalMoves(cursor.state).length) {
      engine?.look(null);
      return;
    }
    if (!engine) {
      engineProblem = '';
      try {
        engine = createLiveEngine(createStockfishWorker(), {
          onUpdate(report) {
            if (!active || editing() || report.fen !== toFen(cursor.state) || !report.lines.length) return;
            thought = report;
            renderThought();
          },
          onError(message) {
            engineProblem = `${message} Switch the engine off and on to try again.`;
            dropEngine();
            if (active) renderThought();
          },
        });
      } catch (error) {
        engineProblem = `Stockfish could not run: ${error.message}`;
        return;
      }
    }
    engine.look(toFen(cursor.state));
  }

  function dropEngine() {
    engine?.dispose();
    engine = null;
  }

  // The engine's scores are for the side to move; the board shows White's.
  const forWhite = (score) => (cursor.state.turn === 'w' ? fromEngine(score) : flipScore(fromEngine(score)));

  function showBar(score) {
    $('eval-bar').hidden = !score;
    if (!score) return;
    $('eval-fill').style.height = `${winPercent(scoreCp(score))}%`;
    $('eval-label').textContent = formatScore(score);
    $('eval-bar').setAttribute('aria-label', `Evaluation ${formatScore(score)}, from White's side`);
  }

  function verdict(state) {
    if (legalMoves(state).length) return '';
    return inCheck(state) ? `Checkmate. ${NAMES[state.turn === 'w' ? 'b' : 'w']} wins.` : 'Stalemate.';
  }

  function renderThought() {
    if (!active || editing()) return;
    const over = verdict(cursor.state);
    const on = $('study-engine').checked;
    let note = over;
    if (!note && engineProblem) note = engineProblem;
    else if (!note && on) note = thought ? `Depth ${thought.depth}${thought.done ? '' : '…'}` : 'Thinking…';
    $('study-note').textContent = note;

    const lines = on && !over && thought ? thought.lines : [];
    $('study-lines').replaceChildren(...lines.map((line) => {
      const at = cursor;
      const moves = lineToSan(at.state, line.pv, 8);
      const button = element('button');
      button.type = 'button';
      button.title = `Play ${moves[0]}`;
      button.append(element('strong', '', formatScore(forWhite(line.score))), element('span', '', moves.join(' ')));
      button.addEventListener('click', () => {
        const move = uciToMove(at.state, line.pv[0]);
        if (move && cursor === at) goTo(study.play(at, move));
      });
      const item = element('li');
      item.append(button);
      return item;
    }));

    showBar(lines.length ? forWhite(lines[0].score) : null);
    view.arrow(lines.length ? uciToMove(cursor.state, lines[0].pv[0]) : null);
  }

  // ---------------------------------------------------------------- the panel

  function renderTree() {
    const list = $('study-moves');
    const items = study.notation(root);
    if (!items.length) {
      list.replaceChildren(element('p', 'empty', 'Move a piece to begin. Both sides are yours.'));
      return;
    }
    let line = list;
    list.replaceChildren();
    for (const item of items) {
      if (item.kind === 'open') {
        const branch = element('span', 'variation');
        line.append(branch);
        line = branch;
      } else if (item.kind === 'close') line = line.parentElement;
      else {
        if (item.number) line.append(element('span', 'number', item.number));
        const button = element('button', 'ply', item.node.san);
        button.type = 'button';
        button.prepend(view.icon(item.node.move.piece));
        const rated = judging() ? judge.verdict(item.node) : null;
        if (rated) {
          button.classList.add(rated.classification);
          button.title = LABELS[rated.classification];
          if (MARKS[rated.classification]) button.append(element('span', 'mark', MARKS[rated.classification]));
        }
        if (item.node === cursor) {
          button.classList.add('current');
          button.setAttribute('aria-current', 'step');
        }
        button.addEventListener('click', () => goTo(item.node));
        line.append(button);
      }
    }
    const current = list.querySelector('.current');
    if (!current) list.scrollTop = 0;
    else {
      const box = current.getBoundingClientRect();
      const frame = list.getBoundingClientRect();
      if (box.top < frame.top) list.scrollTop -= frame.top - box.top;
      else if (box.bottom > frame.bottom) list.scrollTop += box.bottom - frame.bottom;
    }
  }

  function renderSetup() {
    for (const button of document.querySelectorAll('#study-palette button, #study-tools [data-brush]')) {
      button.setAttribute('aria-pressed', String(button.dataset.brush === brush));
    }
    for (const radio of document.querySelectorAll('input[name="study-turn"]')) radio.checked = radio.value === draft.turn;
    for (const box of document.querySelectorAll('#study-castling input')) {
      const possible = study.castlingPossible(draft.board, box.value);
      box.disabled = !possible;
      box.checked = possible && draft.castling[box.value];
    }
    $('study-fen').textContent = toFen(study.settle(draft));
    $('study-from-game').hidden = !view.gamePosition();
    const problem = study.positionProblem(study.settle(draft));
    $('study-problem').textContent = problem;
    $('study-start-analysis').disabled = Boolean(problem);
    $('study-tab-moves').disabled = Boolean(problem);
  }

  function render() {
    if (!active) return;
    $('study-tab-moves').setAttribute('aria-selected', String(!editing()));
    $('study-tab-setup').setAttribute('aria-selected', String(editing()));
    $('study-analyse').hidden = editing();
    $('study-setup').hidden = !editing();
    for (const id of ['study-first', 'study-back', 'study-next', 'study-last', 'study-delete']) $(id).hidden = editing();
    $('study-status').textContent = editing() ? 'Setting up a position' : `${NAMES[cursor.state.turn]} to move`;
    const opening = editing() ? '' : openingOf(study.lineTo(cursor));
    $('study-opening').textContent = opening ? `Opening: ${opening}` : '';
    if (editing()) {
      $('study-tab-moves').disabled = false;
      renderSetup();
      showBar(null);
      view.arrow(null);
    } else {
      $('study-tab-moves').disabled = false;
      $('study-first').disabled = $('study-back').disabled = !cursor.parent;
      $('study-next').disabled = $('study-last').disabled = !cursor.children.length;
      $('study-delete').disabled = !cursor.parent;
      renderTree();
      renderThought();
      renderVerdict();
    }
    renderMarks();
  }

  // ---------------------------------------------------------------- setting up

  const comparable = (state) => toFen(study.settle(state)).split(' ').slice(0, 3).join(' ');

  function showDraft() {
    view.sync(draft, []);
    shown = null;
    render();
  }

  function openSetup() {
    if (editing()) return;
    tab = 'setup';
    selected = hovered = -1;
    draft = study.copyPosition(cursor.state);
    // Rights show as wanted wherever the pieces would allow them.
    $('study-message').textContent = '';
    engine?.look(null);
    showDraft();
  }

  // Leaves the set-up. A changed position starts a new study from itself.
  function openMoves() {
    if (!editing()) return;
    const position = study.settle(draft);
    if (study.positionProblem(position)) return;
    const changed = comparable(position) !== comparable(cursor.state);
    tab = 'moves';
    selected = hovered = -1;
    if (changed) {
      root = study.createStudy({ ...position, halfmove: 0, fullmove: 1 });
      cursor = root;
    }
    goTo(cursor);
  }

  // Puts a whole new position, or game, on the board.
  function load(next, at = next) {
    root = next;
    cursor = at;
    if (editing()) {
      tab = 'moves';
      selected = hovered = -1;
    }
    shown = null;
    goTo(cursor);
  }

  function edit(change) {
    change(draft);
    // A new arrangement has no en passant capture waiting in it.
    draft.ep = -1;
    selected = -1;
    showDraft();
  }

  function setupClick(square) {
    if (square < 0) return;
    if (brush === 'erase') {
      if (draft.board[square]) {
        view.sound('select');
        edit((d) => { d.board[square] = null; });
      }
    } else if (brush === 'hand') {
      if (selected >= 0 && selected !== square) {
        const from = selected;
        view.sound('place');
        edit((d) => {
          d.board[square] = d.board[from];
          d.board[from] = null;
        });
      } else {
        selected = selected === square || !draft.board[square] ? -1 : square;
        renderMarks();
      }
    } else {
      view.sound('place');
      // The same piece again takes it off.
      edit((d) => { d.board[square] = d.board[square] === brush ? null : brush; });
    }
  }

  // ---------------------------------------------------------------- moving

  async function tryMove(from, to) {
    const at = cursor;
    const options = legalMoves(at.state).filter((m) => m.from === from && m.to === to);
    let [move] = options;
    if (move.promotion) {
      const choice = await view.promotion(at.state.turn, squareName(to));
      move = options.find((m) => m.promotion === choice);
      if (!move || !active || cursor !== at) {
        selected = -1;
        render();
        return;
      }
    }
    goTo(study.play(at, move));
  }

  function click(square) {
    if (editing()) {
      setupClick(square);
      return;
    }
    if (targets().some((m) => m.to === square)) {
      tryMove(selected, square);
      return;
    }
    const piece = cursor.state.board[square];
    if (square >= 0 && square !== selected && piece && colorOf(piece) === cursor.state.turn) {
      view.sound('select');
      selected = square;
    } else {
      if (selected >= 0 && square >= 0 && square !== selected) view.sound('illegal');
      selected = -1;
    }
    renderMarks();
  }

  // Whether there is a piece there with a move to make.
  const movable = (square) => !editing() && legalMoves(cursor.state).some((m) => m.from === square);

  // Whether clicking there would do anything, for the pointer and the glow.
  function useful(square) {
    if (square < 0) return false;
    if (editing()) return brush === 'hand' ? selected >= 0 || Boolean(draft.board[square]) : true;
    const piece = cursor.state.board[square];
    return Boolean(piece && colorOf(piece) === cursor.state.turn) || targets().some((m) => m.to === square);
  }

  // ---------------------------------------------------------------- session

  function open() {
    if (active) return;
    active = true;
    tab = 'moves';
    selected = hovered = -1;
    shown = null;
    thought = null;
    document.body.classList.add('analysing');
    goTo(cursor);
  }

  function close() {
    if (!active) return;
    active = false;
    tab = 'moves';
    dropEngine();
    judge.stop();
    engineProblem = '';
    judgeProblem = '';
    document.body.classList.remove('analysing');
    $('eval-bar').hidden = true;
    view.arrow(null);
    view.exit();
  }

  // ---------------------------------------------------------------- controls

  for (const color of ['w', 'b']) {
    $('study-palette').append(...[...PIECES[color]].map((piece) => {
      const button = element('button');
      button.type = 'button';
      button.dataset.brush = piece;
      const name = `${NAMES[color]} ${PIECE_WORDS[piece.toLowerCase()]}`;
      button.title = name;
      button.setAttribute('aria-label', name);
      button.append(view.icon(piece));
      return button;
    }));
  }
  for (const button of document.querySelectorAll('#study-palette button, #study-tools [data-brush]')) {
    button.addEventListener('click', () => {
      brush = button.dataset.brush;
      selected = -1;
      render();
    });
  }
  for (const radio of document.querySelectorAll('input[name="study-turn"]')) {
    radio.addEventListener('change', () => edit((d) => { d.turn = radio.value; }));
  }
  for (const box of document.querySelectorAll('#study-castling input')) {
    box.addEventListener('change', () => edit((d) => { d.castling[box.value] = box.checked; }));
  }
  const replaceDraft = (position) => {
    draft = position;
    selected = -1;
    $('study-message').textContent = '';
    showDraft();
  };
  $('study-reset').addEventListener('click', () => replaceDraft(study.startPosition()));
  $('study-clear').addEventListener('click', () => {
    const empty = study.emptyPosition();
    // Castling stays wanted, for kings and rooks put back on their own squares.
    empty.castling = { K: true, Q: true, k: true, q: true };
    replaceDraft(empty);
  });
  $('study-from-game').addEventListener('click', () => {
    const position = view.gamePosition();
    if (position) replaceDraft(study.copyPosition(position));
  });
  $('study-load').addEventListener('click', () => {
    try {
      const read = study.readPasted($('study-paste').value);
      if (read.position) {
        replaceDraft(read.position);
        $('study-message').textContent = 'Position loaded.';
      } else {
        const next = study.studyOfGame(read.game);
        $('study-paste').value = '';
        load(next, study.endOfLine(next));
      }
    } catch (error) {
      $('study-message').textContent = error.message;
    }
  });
  $('study-copy').addEventListener('click', async () => {
    const fen = toFen(study.settle(draft));
    try {
      await navigator.clipboard.writeText(fen);
      $('study-message').textContent = 'FEN copied.';
    } catch {
      $('study-message').textContent = 'Copying is blocked here. Select the FEN above and copy it.';
    }
  });

  $('study-tab-moves').addEventListener('click', openMoves);
  $('study-start-analysis').addEventListener('click', openMoves);
  $('study-tab-setup').addEventListener('click', openSetup);
  $('study-engine').addEventListener('change', () => {
    engineProblem = '';
    thought = null;
    if (!$('study-engine').checked) dropEngine();
    consider();
    renderThought();
  });

  $('study-ratings').addEventListener('change', () => {
    judgeProblem = '';
    if (!judging()) judge.stop();
    askForVerdicts();
    renderTree();
    renderVerdict();
  });

  const step = {
    first: () => root,
    back: () => cursor.parent ?? cursor,
    next: () => cursor.children[0] ?? cursor,
    last: () => study.endOfLine(cursor),
  };
  for (const [name, to] of Object.entries(step)) {
    $(`study-${name}`).addEventListener('click', () => goTo(to()));
  }
  $('study-delete').addEventListener('click', () => goTo(study.remove(cursor)));
  $('study-exit').addEventListener('click', close);

  return {
    open,
    // Takes up a game, as { start, history }, standing at its last position.
    openGame(played) {
      const next = study.studyOfGame(played);
      if (active) {
        load(next, study.endOfLine(next));
        return;
      }
      root = next;
      cursor = study.endOfLine(next);
      open();
    },
    close,
    click,
    useful,
    movable,
    // Squares a legal move can reach from the chosen piece.
    targets: () => targets().map((m) => m.to),
    hover(square) {
      if (square === hovered) return;
      hovered = square;
      renderMarks();
    },
    // A right click, which takes a piece off while setting up.
    erase(square) {
      if (editing() && square >= 0 && draft.board[square]) edit((d) => { d.board[square] = null; });
    },
    // Returns true if the key was one for the study.
    key(name) {
      if (name === 'Escape') {
        selected = -1;
        renderMarks();
        return true;
      }
      if (editing()) return false;
      const to = { ArrowLeft: step.back, ArrowRight: step.next, ArrowUp: step.first, ArrowDown: step.last, Home: step.first, End: step.last }[name];
      if (!to) return false;
      const next = to();
      if (next !== cursor) goTo(next);
      return true;
    },
    get active() { return active; },
    // Development aid.
    get debug() { return { cursor, root, tab, draft, thought, verdict: judge.verdict }; },
  };
}
