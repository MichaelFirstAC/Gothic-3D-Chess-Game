// Connects the rules engine to the 3D board, the menus and what is shown over it.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Game, inCheck, colorOf, squareName, applyMove, legalMoves, uciToMove, toSan } from './engine.js';
import { createPieceFactory } from './pieces.js';
import { createScene, createHighlights, createBestMoveArrow, squarePosition } from './scene.js';
import { createBoardView } from './boardView.js';
import { createShadowWatch } from './renderBudget.js';
import { chooseSquare, piecesAlong } from './pick.js';
import { createAudio, resultSound } from './audio.js';
import { createReviewMode } from './reviewMode.js';
import { createKeyTracker, createKeyMotion, clampTarget, isTyping } from './keyCamera.js';
import { openImportDialog } from './importDialog.js';
import { showProgress, showFailure, nextPaint, reveal } from './loading.js';
import { drawEverything, untilSmooth } from './warmup.js';
import { createShowcase } from './showcase.js';
import { createAnalysisMode } from './analysisMode.js';
import { createOnlineMode } from './onlineMode.js';
import { ONLINE_OPEN } from './online/open.js';
import { createOpponent, stepsToUndo } from './computer/opponent.js';
import { createPlayer } from './computer/player.js';
import { levelOf } from './computer/levels.js';
import { createStockfishWorker } from './analysis/stockfishWorker.js';
import { createPlayDialog } from './playDialog.js';
import { createPuzzleMode } from './puzzleMode.js';
import { createClock, formatTime } from './clock.js';
import { RECORD_KEY, addGame, outcomeFor } from './computer/record.js';
import { SAVE_KEY, packGame, unpackGame } from './savedGame.js';
import { MATCHES_KEY, addMatch, makeMatch, outcomeText, replayMatch } from './matches.js';
import { createMatchesDialog, matchPlayers } from './matchesDialog.js';
import { load, save } from './storage.js';
import { BOARD_SETS, PIECE_SETS, QUALITIES, frameDue, loadSettings, saveSettings } from './looks.js';

const NAMES = { w: 'White', b: 'Black' };
const GLYPHS = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const PIECE_NAMES = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };
const VALUE_ORDER = 'qrbnp';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const { renderer, scene, camera, update, quality, fitResolution, setCovered, dressBoard } = createScene(stage);
const highlights = createHighlights(scene);
const bestArrow = createBestMoveArrow(scene);
const makePiece = createPieceFactory();
const canvas = renderer.domElement;

let game = new Game();
let selected = -1;
let hovered = -1;
let busy = false; // true while a piece is moving or a promotion is being chosen
let gameClock = null; // the clocks of the game on this screen, if it has any
let promoting = false; // true while a person chooses what a pawn becomes
// What has happened in this game that the record needs to know.
let notes = { helped: false, recorded: false };

// ---------------------------------------------------------------- pieces

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
let forceReducedMotion = false; // development aid
const audio = createAudio();
const boardView = createBoardView({
  scene,
  makePiece,
  // The moments shown on the starting page are played in silence.
  sound: (name) => { if (!onMenu()) audio.play(name); },
  reducedMotion: () => motion.matches || forceReducedMotion,
});

const syncPieces = (state = game.state, history = game.history) => boardView.sync(state, history);

// ---------------------------------------------------------------- camera moves

const tweens = new Set();

function tween(duration, step) {
  return new Promise((resolve) => tweens.add({ start: performance.now(), duration, step, resolve }));
}

function runTweens(now) {
  for (const item of tweens) {
    const t = Math.min(1, Math.max(0, (now - item.start) / item.duration));
    item.step(t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    if (t === 1) {
      tweens.delete(item);
      item.resolve();
    }
  }
}

// ---------------------------------------------------------------- camera

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 6;
controls.maxDistance = 21;
// Low enough to look past the rim into the drop, but never under the top.
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 0, 0);

let viewSide = 'w';
let cameraMoved = false;
controls.addEventListener('start', () => {
  cameraMoved = true;
  keyMotion.stop();
});

// Far enough back to show the board on its pillar with the candles at its
// corners, and farther still where a narrow viewport needs it for the width.
const homeDistance = () => Math.min(controls.maxDistance, Math.max(20, 13.6 * (1.12 / camera.aspect)));

function homeCamera() {
  const polar = 0.98;
  const distance = homeDistance();
  controls.target.set(0, 0, 0);
  camera.position.set(0, Math.cos(polar) * distance, Math.sin(polar) * distance * (viewSide === 'w' ? 1 : -1));
  controls.update();
}

// Applied after every camera move, so panning stays within bounds.
const back = new THREE.Vector3();
function keepInBounds() {
  const kept = clampTarget(controls.target);
  back.set(kept.x, kept.y, kept.z).sub(controls.target);
  if (back.lengthSq() === 0) return;
  controls.target.add(back);
  camera.position.add(back);
  camera.lookAt(controls.target);
}

function turnCamera(side) {
  if (side === viewSide) return Promise.resolve();
  viewSide = side;
  $('eval-bar').classList.toggle('flipped', side === 'b');
  const start = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  const goal = side === 'w' ? 0 : Math.PI;
  let delta = goal - start.theta;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta));
  if (Math.abs(Math.abs(delta) - Math.PI) < 0.01) delta = Math.PI;
  controls.enabled = false;
  keyMotion.stop();
  return tween(900, (t) => {
    camera.position
      .setFromSpherical(new THREE.Spherical(start.radius, start.phi, start.theta + delta * t))
      .add(controls.target);
    camera.lookAt(controls.target);
  }).then(() => { controls.enabled = true; });
}

let loading = true;
// Which is showing: the starting page, or the board.
const onMenu = () => document.body.dataset.screen === 'menu';
const inDialog = () => Boolean(document.querySelector('dialog[open]'));
const cameraKeys = createKeyTracker(window, () => loading || onMenu() || inDialog());

const keyMotion = createKeyMotion();

function steerFromKeys(seconds) {
  const offset = camera.position.clone().sub(controls.target);
  const next = keyMotion.step(new THREE.Spherical().setFromVector3(offset), cameraKeys, seconds, controls);
  if (!next) return;
  cameraMoved = true;
  camera.position
    .setFromSpherical(new THREE.Spherical(next.radius, next.phi, next.theta))
    .add(controls.target);
}

function resize() {
  const { clientWidth: width, clientHeight: height } = stage;
  if (!width || !height) return;
  fitResolution();
  renderer.setSize(width, height);
  camera.aspect = width / height;
  // A tall, narrow screen takes a wider view, so that the whole board is in it.
  camera.zoom = Math.min(1, camera.aspect / 0.72);
  camera.updateProjectionMatrix();
  if (!cameraMoved) homeCamera();
}
new ResizeObserver(resize).observe(stage);

// ---------------------------------------------------------------- dialog

const dialog = $('dialog');

// Shows a modal and resolves with the chosen value, or null if dismissed.
function ask(title, text, choices) {
  if (dialog.open) return Promise.resolve(null);
  $('dialog-title').textContent = title;
  $('dialog-text').textContent = text;
  $('dialog-body').replaceChildren();
  return new Promise((resolve) => {
    let answer = null;
    $('dialog-actions').replaceChildren(...choices.map(({ label, value, glyph }) => {
      const button = document.createElement('button');
      button.autofocus = value === false;
      if (glyph) {
        const icon = document.createElement('span');
        icon.className = 'glyph';
        icon.textContent = glyph;
        button.append(icon);
      }
      button.append(label);
      button.addEventListener('click', () => { answer = value; dialog.close(); });
      return button;
    }));
    const closed = () => {
      // The last question's closing can be reported late, with this one open.
      if (dialog.open) return;
      dialog.removeEventListener('close', closed);
      resolve(answer);
    };
    dialog.addEventListener('close', closed);
    dialog.showModal();
  });
}

const confirmAction = (title, text, yes, no = 'Cancel') =>
  ask(title, text, [{ label: yes, value: true }, { label: no, value: false }]);

// ---------------------------------------------------------------- over the board

function resultText({ winner, reason }) {
  return winner
    ? { main: `${NAMES[winner]} wins`, detail: `by ${reason}` }
    : { main: 'Draw', detail: `by ${reason}` };
}

function renderMarks() {
  // On the starting page, the analysis board and in puzzles, the game is not
  // shown.
  if ((onMenu() && showcase?.running) || analysis.active || puzzles.active) return;
  const marks = [];
  const last = game.history.at(-1);
  if (last) marks.push({ square: last.move.from, style: 'last' }, { square: last.move.to, style: 'last' });
  if (inCheck(game.state)) {
    marks.push({ square: game.state.board.indexOf(game.state.turn === 'w' ? 'K' : 'k'), style: 'check' });
  }
  if (selected >= 0) {
    marks.push({ square: selected, style: 'selected' });
    const seen = new Set();
    for (const move of game.movesFrom(selected)) {
      if (seen.has(move.to)) continue;
      seen.add(move.to);
      marks.push({ square: move.to, style: move.captured ? 'capture' : 'target' });
    }
  }
  const advice = hintNow();
  if (advice?.stage) marks.push({ square: advice.move.from, style: 'hint' });
  if (advice?.stage > 1) marks.push({ square: advice.move.to, style: 'hint' });
  showHintArrow(advice?.stage > 1 ? advice.move : null);
  if (hovered >= 0) marks.push({ square: hovered, style: 'hover' });
  highlights.show(marks);
}

// The sign of the piece that made a move, in its side's colour. It is only for
// the eye: the move's own letters already name the piece.
function pieceIcon(piece) {
  const icon = document.createElement('span');
  icon.className = `piece-icon ${colorOf(piece)}`;
  icon.setAttribute('aria-hidden', 'true');
  // The selector keeps the sign from being drawn as an emoji.
  icon.textContent = GLYPHS[piece.toLowerCase()] + '︎';
  return icon;
}

// decorate(index, san) may return an element to show in place of the plain text.
// `list` is the review panel's list unless another is named.
function renderMoveList(history, decorate = (index, san) => san, list = 'moves') {
  const rows = [];
  history.forEach(({ state, san, move }, index) => {
    const white = state.turn === 'w';
    let cell = decorate(index, san);
    if (typeof cell === 'string') {
      const text = cell;
      cell = document.createElement('span');
      cell.append(text);
    }
    cell.classList.add('ply');
    cell.prepend(pieceIcon(move.piece));
    if (white || !rows.length) rows.push({ number: state.fullmove, w: white ? cell : '…', b: white ? '' : cell });
    else rows.at(-1).b = cell;
  });
  $(list).replaceChildren(...rows.map((row) => {
    const item = document.createElement('li');
    for (const [className, content] of [['number', `${row.number}.`], ['san', row.w], ['san', row.b]]) {
      const cell = document.createElement('span');
      cell.className = className;
      cell.append(content);
      item.append(cell);
    }
    return item;
  }));
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'No moves yet';
    $(list).append(empty);
  }
}

// What lies over the board during a game. Buttons that cannot be used just now
// are not shown at all.
function renderHud() {
  const check = inCheck(game.state);
  const status = game.result
    ? resultText(game.result)
    : { main: `${NAMES[game.state.turn]} to move`, detail: check ? 'Check!' : '' };
  const claims = game.drawClaims();
  if (claims.length) status.detail = `A draw may be claimed: ${claims.join(', ')}`;
  $('turn-main').textContent = status.main;
  $('turn-detail').textContent = status.detail;
  $('turn').classList.toggle('alert', check || Boolean(game.result));

  for (const color of ['w', 'b']) {
    $(`taken-${color}`).textContent = game.history
      .filter(({ move }) => move.captured && colorOf(move.piece) === color)
      .map(({ move }) => move.captured.toLowerCase())
      .sort((a, b) => VALUE_ORDER.indexOf(a) - VALUE_ORDER.indexOf(b))
      .map((type) => GLYPHS[type] + '︎')
      .join('');
  }

  renderMoveList(game.history, undefined, 'history');
  $('history').scrollTop = $('history').scrollHeight;

  const over = Boolean(game.result);
  const canClaim = !over && (claims.length > 0 || game.intendedDrawClaims().length > 0);
  $('claim').hidden = !canClaim;
  $('offer').hidden = $('resign').hidden = over;
  $('after-game').hidden = !over;
  $('undo').hidden = !game.history.length;
  for (const id of ['undo', 'claim', 'offer', 'resign', 'new-game', 'review', 'analyse']) $(id).disabled = busy;
  // A game lost on time stays lost: there is no time to take a move back into.
  if (gameClock?.flagged()) $('undo').hidden = true;
  $('review').hidden = $('analyse').hidden = false;
  dressComputer(check);
  dressHint();
  online.dress();
  showClocks();
}

function render() {
  renderHud();
  renderMarks();
  noteResult();
  noteMatch();
  saveGame();
  // Whatever just changed, it may now be the computer's move.
  computer.poke();
}

async function announceResult() {
  if (!game.result) return;
  const { main, detail } = resultText(game.result);
  if (online.active) {
    const answer = await ask(main, detail, [
      ...(online.opponentLeft || online.watching ? [] : [{ label: 'Rematch', value: 'rematch' }]),
      { label: 'Inquisition', value: 'review' },
      { label: 'Analyse', value: 'analyse' },
      { label: 'View board', value: 'stay' },
      { label: online.watching ? 'Stop watching' : 'Leave match', value: 'leave' },
    ]);
    if (answer === 'rematch') online.rematch();
    if (answer === 'review') reviewCurrentGame();
    if (answer === 'analyse') analyseCurrentGame();
    if (answer === 'leave') online.leave();
    return;
  }
  const versus = computerGame();
  const verdict = versus && game.result.winner ? (game.result.winner === versus.human ? 'You win' : 'The computer wins') : main;
  const choice = await ask(verdict, detail, [
    { label: 'Inquisition', value: 'review' },
    { label: 'Analyse', value: 'analyse' },
    { label: 'New game', value: 'new' },
    { label: 'View board', value: 'stay' },
    { label: 'Main menu', value: 'menu' },
  ]);
  if (choice === 'new') newGame();
  if (choice === 'menu') showMenu();
  if (choice === 'review') reviewCurrentGame();
  if (choice === 'analyse') analyseCurrentGame();
}

// ---------------------------------------------------------------- review

const review = createReviewMode({
  sync: syncPieces,
  async animate(move, history) {
    const version = boardView.version;
    await boardView.animateMove(move, history);
    if (version !== boardView.version) return;
    const after = applyMove(history.at(-1).state, move);
    if (inCheck(after)) audio.play(legalMoves(after).length ? 'check' : 'checkmate');
  },
  unanimate: (entry, history) => boardView.animateUndo(entry, history),
  mark: (marks) => highlights.show(marks),
  arrow: (move) => bestArrow.show(move),
  moveList: renderMoveList,
  // Back to the live game, exactly as it was left.
  exit() {
    syncPieces();
    render();
    const side = sideBeforeImport;
    sideBeforeImport = null;
    // Back to wherever the review was asked for.
    if (reviewFromMenu) {
      if (side) viewSide = side;
      cameraMoved = false;
      showMenu();
    } else if (side) turnCamera(side);
    reviewFromMenu = false;
  },
});

let sideBeforeImport = null;
let reviewFromMenu = false;

// Reviews a game fetched by username, seen from that player's side of the board.
async function importGame() {
  if (busy || review.active) return;
  const record = await openImportDialog();
  if (!record || busy || review.active) return;
  reviewFromMenu = onMenu();
  showBoard();
  showHintArrow(null);
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  sideBeforeImport = viewSide;
  review.open(record);
  if (record.side) turnCamera(record.side);
}

function reviewCurrentGame() {
  if (busy || review.active) return;
  reviewFromMenu = onMenu();
  showBoard();
  showHintArrow(null);
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  review.open({
    side: computerGame()?.human,
    history: game.history.slice(),
    finalState: game.state,
    result: game.result,
    title: game.result ? 'Judging the finished game' : 'Judging the game so far',
    resultText: game.result && `${resultText(game.result).main} ${resultText(game.result).detail}`,
  });
}

// ---------------------------------------------------------------- analysis board

// Asks which piece a pawn becomes. Resolves with its letter, or null.
const askPromotion = (color, square) => ask('Promotion',
  `${NAMES[color]} pawn reaches ${square}. Choose a piece (Esc to cancel).`,
  Object.entries(PIECE_NAMES).map(([value, label]) => ({ value, label, glyph: GLYPHS[value] + '︎' })));

const analysis = createAnalysisMode({
  sync: (state, history) => boardView.sync(state, history),
  animate: async (move, history) => {
    const version = boardView.version;
    await boardView.animateMove(move, history);
    if (version !== boardView.version) return;
    const after = applyMove(history.at(-1).state, move);
    if (inCheck(after)) audio.play(legalMoves(after).length ? 'check' : 'checkmate');
  },
  unanimate: (entry, history) => boardView.animateUndo(entry, history),
  mark: (marks) => highlights.show(marks),
  arrow: (move) => bestArrow.show(move),
  icon: pieceIcon,
  promotion: askPromotion,
  sound: (name) => audio.play(name),
  // The position of the game being played, once it has gone anywhere.
  gamePosition: () => (game.history.length ? game.state : null),
  // Back to wherever it was asked for, with the game left as it was.
  exit() {
    const toBoard = analysisFromBoard;
    analysisFromBoard = false;
    syncPieces();
    render();
    if (toBoard) {
      // The study may have been looked at from the other side.
      turnCamera(analysisSide);
      return;
    }
    cameraMoved = false;
    showMenu();
  },
});

// Whether the analysis board was opened from a game, and how that was seen.
let analysisFromBoard = false;
let analysisSide = 'w';

function analyseCurrentGame() {
  if (busy || review.active || analysis.active || !game.history.length) return;
  analysisFromBoard = !onMenu();
  analysisSide = viewSide;
  showBoard();
  showHintArrow(null);
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  analysis.openGame({ start: game.history[0].state, history: game.history.slice() });
}

// ---------------------------------------------------------------- past matches

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// Keeps the game on the board among the past matches.
function keepMatch(id, details) {
  save(MATCHES_KEY, addMatch(load(MATCHES_KEY), makeMatch(game, {
    id, date: Date.now(), packed: packGame, ...details,
  })));
}

const localDetails = () => {
  const versus = computer.setup;
  const clock = gameClock?.id;
  return versus ? { kind: 'computer', side: versus.human, level: versus.level, clock } : { kind: 'two', clock };
};

// The online game last kept, so that it is not written over and over.
let keptOnline = '';

// A game is kept when it ends, and again if it is taken back and ends otherwise.
function noteMatch() {
  if (!game.result || !game.history.length) return;
  if (online.active) {
    // Only a game you played in, not one you watched.
    if (!online.color) return;
    const id = online.matchId;
    if (keptOnline === id) return;
    keptOnline = id;
    keepMatch(id, { kind: 'online', side: online.color, names: online.names, clock: online.clock?.id });
    return;
  }
  if (localGame) return;
  const ending = `${game.history.length} ${game.result.winner} ${game.result.reason}`;
  if (notes.ending === ending) return;
  notes.ending = ending;
  notes.id ??= newId();
  keepMatch(notes.id, localDetails());
}

// A game given up for a new one is kept as it stood.
function keepUnfinished() {
  if (game.result || game.history.length < 2 || online.active) return;
  keepMatch(notes.id ?? newId(), localDetails());
}

// A past match in the form the review takes.
function reviewMatch(match) {
  const played = replayMatch(match);
  if (busy || review.active || !played) return;
  reviewFromMenu = onMenu();
  showBoard();
  showHintArrow(null);
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  sideBeforeImport = viewSide;
  const players = matchPlayers(match);
  review.open({
    ...played,
    side: match.side ?? undefined,
    players,
    title: `${players.w} vs ${players.b}`,
    resultText: outcomeText(match),
  });
  if (match.side) turnCamera(match.side);
}

function analyseMatch(match) {
  const played = replayMatch(match);
  if (busy || review.active || !played) return;
  analysisFromBoard = false;
  showBoard();
  showHintArrow(null);
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  analysis.openGame(played);
}

const matchesDialog = createMatchesDialog({
  review: reviewMatch,
  analyse: analyseMatch,
  reviewCurrent: () => reviewCurrentGame(),
  import: () => importGame(),
  current: () => unfinished(),
});

function openAnalysis() {
  // A move still being made in the game is let finish first.
  if (busy || review.active) return;
  analysisFromBoard = false;
  showBoard();
  showHintArrow(null);
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  analysis.open();
}

// ---------------------------------------------------------------- puzzles

let sideBeforePuzzles = 'w';

const puzzles = createPuzzleMode({
  sync: (state, history) => boardView.sync(state, history),
  async animate(move, history) {
    const version = boardView.version;
    await boardView.animateMove(move, history);
    if (version !== boardView.version) return;
    const after = applyMove(history.at(-1).state, move);
    if (inCheck(after)) audio.play(legalMoves(after).length ? 'check' : 'checkmate');
  },
  unanimate: (entry, history) => boardView.animateUndo(entry, history),
  mark: (marks) => highlights.show(marks),
  arrow: (move) => bestArrow.show(move),
  promotion: askPromotion,
  sound: (name) => audio.play(name),
  face: (side) => { turnCamera(side); },
  // Back to the starting page, with the game left as it was.
  exit() {
    viewSide = sideBeforePuzzles;
    $('eval-bar').classList.toggle('flipped', viewSide === 'b');
    syncPieces();
    render();
    cameraMoved = false;
    showMenu();
  },
});

function openPuzzles() {
  if (busy || review.active) return;
  sideBeforePuzzles = viewSide;
  showBoard();
  showHintArrow(null);
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  puzzles.open();
}

// ---------------------------------------------------------------- keeping games

// The game on this screen is kept after every change, so that a reload or a
// closed tab loses nothing. An online match is the server's to keep.
function saveGame() {
  if (online.active || localGame) return;
  save(SAVE_KEY, packGame(game, {
    ...notes,
    computer: computer.setup,
    clock: gameClock && { id: gameClock.id, left: gameClock.left },
  }));
}

function takeUpSavedGame() {
  const found = unpackGame(load(SAVE_KEY));
  if (!found) return;
  const { saved } = found;
  game = found.game;
  notes = {
    helped: Boolean(saved.helped), recorded: Boolean(saved.recorded),
    // Which past match it is, if it has ended before.
    id: saved.id, ending: saved.ending,
  };
  if (saved.computer) computer.sit(saved.computer);
  gameClock = saved.clock ? createClock(saved.clock.id, saved.clock.left) : null;
  viewSide = computer.setup?.human ?? 'w';
  $('eval-bar').classList.toggle('flipped', viewSide === 'b');
}

// Counts a finished game against the computer, once.
function noteResult() {
  const versus = computerGame();
  if (!versus || !game.result || notes.recorded) return;
  // A game given up before making a move does not count.
  if (!game.history.some((entry) => entry.state.turn === versus.human)) return;
  notes.recorded = true;
  save(RECORD_KEY, addGame(load(RECORD_KEY), {
    level: versus.level, outcome: outcomeFor(game.result, versus.human), helped: notes.helped,
  }));
}

// ---------------------------------------------------------------- clocks

// Whose clock should be running. They start once White has moved, and run only
// while the board is in view and nothing is moving on it. Choosing what a pawn
// becomes is part of the move.
function clockSide() {
  if (!gameClock || online.active || game.result || !game.history.length) return null;
  if (loading || document.hidden || onMenu() || review.active || analysis.active || puzzles.active) return null;
  if (promoting) return game.state.turn;
  return busy || inDialog() ? null : game.state.turn;
}

function showClocks() {
  // In a match the server keeps the time; otherwise the game's own clock does.
  const shown = online.active ? online.clock : gameClock;
  $('clocks').hidden = !shown;
  if (!shown) return;
  const left = shown.left;
  for (const colour of ['w', 'b']) {
    const box = $(`clock-${colour}`);
    box.querySelector('time').textContent = formatTime(left[colour]);
    box.classList.toggle('running', shown.running === colour);
    box.classList.toggle('low', left[colour] < 20000);
  }
}

let savedSecond = 0;
function tickClock() {
  if (!gameClock) {
    if (online.active) showClocks();
    return;
  }
  // During an online match this stops the clock of the game left waiting.
  gameClock.tick(performance.now(), clockSide());
  const out = gameClock.flagged();
  if (out && !online.active && !game.result) timeUp(out);
  showClocks();
  // A running clock is kept as it goes.
  const second = Math.floor(performance.now() / 1000);
  if (gameClock.running && second !== savedSecond) {
    savedSecond = second;
    saveGame();
  }
}
setInterval(tickClock, 100);
for (const [target, type] of [[document, 'visibilitychange'], [window, 'pagehide']]) {
  target.addEventListener(type, () => {
    tickClock();
    saveGame();
  });
}

function timeUp(colour) {
  game.timeout(colour);
  computer.cancel();
  selected = hovered = -1;
  const finish = () => {
    if (onMenu() || review.active || analysis.active || puzzles.active) return;
    soundVerdict();
    render();
    announceResult();
  };
  // A promotion still being chosen is called off first.
  if (promoting) {
    dialog.addEventListener('close', () => setTimeout(finish), { once: true });
    dialog.close();
  } else finish();
}

// ---------------------------------------------------------------- hints

const adviser = createPlayer(createStockfishWorker);
// { game, ply, stage, move }: 0 being looked for, 1 shows the piece to move,
// 2 the whole move.
let hint = null;
let hintArrow = false;

// The hint, while it is still about the position on the board.
const hintNow = () => (hint && hint.game === game && hint.ply === game.history.length && !game.result ? hint : null);

// The arrow is shared with the review, so only a hint's own is cleared.
function showHintArrow(move) {
  if (move) bestArrow.show(move);
  else if (hintArrow) bestArrow.show(null);
  hintArrow = Boolean(move);
}

function dropHint() {
  hint = null;
  adviser.cancel();
  showHintArrow(null);
}

function dressHint() {
  const advice = hintNow();
  const button = $('hint');
  button.hidden = !computerGame() || Boolean(game.result) || !yourTurn() || advice?.stage === 2;
  button.textContent = !advice ? 'Hint' : advice.stage ? 'Show move' : 'Looking…';
  button.disabled = busy || advice?.stage === 0;
  if (computerGame() && advice?.stage === 2) {
    $('turn-detail').textContent = `Hint: ${toSan(game.state, advice.move, game.moves)}`;
  }
}

$('hint').addEventListener('click', async () => {
  if (busy || !computerGame() || !yourTurn() || game.result) return;
  const advice = hintNow();
  if (advice) {
    if (advice.stage === 1) {
      advice.stage = 2;
      render();
    }
    return;
  }
  const own = hint = { game, ply: game.history.length, stage: 0, move: null };
  renderHud();
  try {
    // The adviser is the strongest level, whatever is being played.
    const found = await adviser.think(own.game, 'master');
    if (hint !== own || !found || hintNow() !== own) return;
    own.move = uciToMove(game.state, found.uci, game.moves);
    own.stage = 1;
    notes.helped = true;
  } catch (error) {
    if (hint !== own) return;
    hint = null;
    adviser.dispose();
    ask('No hint', error.message, [{ label: 'OK', value: false }]);
  }
  // The board may be showing something else by now.
  if (!onMenu() && !review.active && !analysis.active && !puzzles.active) render();
});

// ---------------------------------------------------------------- the computer

// The computer's settings while the game on the board is against it. An online
// match borrows the board without ending that.
const computerGame = () => (online.active ? null : computer.setup);
// Whether the person at the screen may act for the side to move.
const yourTurn = () => !computerGame() || game.state.turn === computerGame().human;
// The position at which a draw was last offered to the computer.
let offered = null;

const computer = createOpponent(createPlayer(createStockfishWorker), {
  game: () => game,
  // Not while the board is being looked at some other way, or a question waits.
  free: () => !loading && !busy && !onMenu() && !inDialog() && !review.active && !analysis.active && !puzzles.active
    && !online.active,
  move(uci) {
    const found = uciToMove(game.state, uci, game.moves);
    if (found) makeMove(found.from, found.to, { promotion: found.promotion, byComputer: true });
  },
  async claim(reason) {
    game.claimDraw(reason);
    soundVerdict();
    selected = -1;
    render();
    announceResult();
  },
  failed: () => render(),
});
// A closed dialog may have been all it was waiting for. Whatever the dialog
// was for happens first.
document.addEventListener('close', () => setTimeout(() => computer.poke()), true);

// What a game against the computer changes about the words and buttons.
function dressComputer(check) {
  const versus = computerGame();
  if (!versus) return;
  const mine = game.state.turn === versus.human;
  const over = Boolean(game.result);
  if (!over) {
    $('turn-main').textContent = computer.problem ? 'The computer stopped' : mine ? 'Your move' : 'Computer is thinking…';
    $('turn-detail').textContent = computer.problem
      ? `${computer.problem} Open the menu and resume to try again.`
      : [check && 'Check!', `You are ${NAMES[versus.human]} · ${levelOf(versus.level).name} computer`].filter(Boolean).join(' · ');
  }
  // Claims and offers are for your own turn. You may resign at any time.
  if (!mine) $('claim').hidden = true;
  $('offer').hidden = over || !mine || offered === game.history.at(-1);
  $('undo').hidden = !stepsToUndo(game, versus.human);
}

// ---------------------------------------------------------------- online

// The game being played on this screen, kept while an online one has the board.
let localGame = null;

// Puts a game from the server on the board.
function showOnline(next) {
  game = next;
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  busy = false;
  // The review and the analysis board hold it until they are left.
  if (!review.active && !analysis.active) {
    syncPieces();
    render();
  }
}

const online = createOnlineMode({
  begin(next, color) {
    // Whatever else had the board gives it up.
    if (analysis.active) analysis.close();
    if (puzzles.active) puzzles.close();
    if (review.active) review.close();
    if (settings.open) settings.close();
    dropHint();
    localGame = game;
    game = next;
    showBoard();
    showOnline(next);
    // Someone watching looks on from White's side.
    turnCamera(color ?? 'w');
  },
  show(next, color, newRound) {
    if (newRound) {
      // A rematch begins: the last game's review and result are put away.
      if (dialog.open) dialog.close();
      if (review.active) review.close();
      if (analysis.active) analysis.close();
    }
    showOnline(next);
    if (newRound && color) turnCamera(color);
  },
  // The other player's move, already made in `next`.
  async animate(next) {
    if (review.active || analysis.active) return;
    busy = true;
    selected = hovered = -1;
    render();
    const { settled } = await boardView.animateMove(next.history.at(-1).move, next.history);
    if (game !== next) return;
    if (!next.result && inCheck(next.state)) audio.play('check');
    await settled;
    busy = false;
  },
  ended() {
    audio.play(resultSound(game.result));
    if (!review.active && !analysis.active) announceResult();
    else noteMatch();
  },
  render() {
    if (!review.active && !analysis.active) render();
  },
  confirm: (title, text, yes) => confirmAction(title, text, yes),
  // The match is left: the game that was here comes back.
  end() {
    if (dialog.open) dialog.close();
    if (review.active) review.close();
    // It must not take the board back to the match as it goes.
    analysisFromBoard = false;
    if (analysis.active) analysis.close();
    game = localGame ?? new Game();
    localGame = null;
    busy = false;
    syncPieces();
    render();
    cameraMoved = false;
    // Facing as the game that was waiting does.
    viewSide = computer.setup?.human ?? 'w';
    $('eval-bar').classList.toggle('flipped', viewSide === 'b');
    showMenu();
  },
});

// ---------------------------------------------------------------- moves

function select(square) {
  selected = square;
  renderMarks();
}

// The computer says which piece its pawn becomes; a person is asked.
async function makeMove(from, to, { promotion: decided = null, byComputer = false } = {}) {
  const options = game.movesFrom(from).filter((m) => m.to === to);
  if (!options.length || (online.active && !online.canMove()) || (!byComputer && !yourTurn())) return;
  const current = game;
  // The time is settled up first: the flag may have fallen just now.
  tickClock();
  if (game.result) return;
  busy = true;
  renderHud();
  let promotion = decided;
  if (options[0].promotion && !promotion) {
    promoting = true;
    promotion = await askPromotion(game.state.turn, squareName(to));
    promoting = false;
    if (!promotion) {
      busy = false;
      selected = -1;
      render();
      return;
    }
  }
  // The game may have ended, or been left, while a piece was being chosen.
  tickClock();
  if (game !== current || game.result || (online.active && !online.canMove())) {
    busy = false;
    selected = -1;
    render();
    return;
  }
  const entry = game.play(from, to, promotion);
  const { move } = entry;
  selected = -1;
  hovered = -1;
  const away = online.active;
  if (away) online.moved(entry);
  else gameClock?.moved(entry.state.turn);
  // Nobody's clock runs while the piece is moving.
  tickClock();
  render();
  const { settled } = await boardView.animateMove(move, game.history);
  // Online, the board keeps facing its player, and the server says when the
  // game is over.
  if (!away || !game.result) soundVerdict();
  if (!away && !computerGame() && !game.result && $('auto-turn').checked) await turnCamera(game.state.turn);
  busy = false;
  render();
  if (!away) await announceAfter(settled);
}

function soundVerdict() {
  if (game.result) audio.play(resultSound(game.result));
  else if (inCheck(game.state)) audio.play('check');
}

// A game that ends on a capture waits for the pieces to settle before the dialog.
async function announceAfter(settled) {
  const finished = game;
  const moves = game.history.length;
  await settled;
  if (game === finished && game.history.length === moves && !busy && !review.active && !onMenu()) {
    announceResult();
  }
}

// A new game of the same kind as the last, unless `kind` says otherwise:
// null for two players, or the computer's { level, choice }. Likewise the clock.
function newGame(kind = computer.setup, clock = gameClock?.id ?? 'none') {
  keepUnfinished();
  const wasComputer = Boolean(computer.setup);
  computer.leave();
  dropHint();
  game = new Game();
  gameClock = createClock(clock);
  notes = { helped: false, recorded: false };
  selected = -1;
  offered = null;
  // Against the computer the board faces you from the start. A random colour is
  // drawn afresh each time.
  const human = kind && computer.sit({ choice: kind.choice, level: kind.level });
  syncPieces();
  render();
  if (human) turnCamera(human);
  else if (wasComputer || $('auto-turn').checked) turnCamera('w');
}

// ---------------------------------------------------------------- input

const raycaster = new THREE.Raycaster();
const boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

// The square under the pointer. Tall pieces can hide the square behind them,
// so a legal destination under the cursor wins over a piece in front of it.
function pickSquare(event) {
  const rect = canvas.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  ), camera);

  // Against simple stand-ins for the pieces: this runs as the mouse moves.
  const along = piecesAlong(raycaster.ray, boardView.pieces.children).map((piece) => piece.userData.square);

  let onBoard = -1;
  const point = raycaster.ray.intersectPlane(boardPlane, new THREE.Vector3());
  if (point) {
    const file = Math.floor(point.x + 4);
    const rank = Math.floor(4 - point.z);
    if (file >= 0 && file < 8 && rank >= 0 && rank < 8) onBoard = rank * 8 + file;
  }

  // A piece with nothing to do is looked past, so that a tall one does not hide
  // the pawn behind it.
  const mode = (puzzles.active && puzzles) || (analysis.active && analysis);
  return chooseSquare({
    along,
    board: onBoard,
    targets: mode ? mode.targets() : selected >= 0 ? game.movesFrom(selected).map((m) => m.to) : [],
    usable: mode ? mode.movable : (square) => isOwnPiece(square) && game.movesFrom(square).length > 0,
  });
}

const isOwnPiece = (square) => {
  const piece = game.state.board[square];
  // Online, only your own pieces, and only on your move. Likewise against the
  // computer.
  if ((online.active && !online.canMove()) || !yourTurn()) return false;
  return Boolean(piece) && colorOf(piece) === game.state.turn && !game.result;
};

function handleSquare(square) {
  // The board behind the starting page is not the one being played.
  if (busy || review.active || onMenu()) return;
  if (selected >= 0 && game.movesFrom(selected).some((m) => m.to === square)) {
    makeMove(selected, square);
  } else if (square >= 0 && square !== selected && isOwnPiece(square)) {
    audio.play('select');
    select(square);
  } else {
    // A thud for trying something the rules do not allow.
    const triedToMove = selected >= 0 && square >= 0 && square !== selected;
    const touchedEnemy = square >= 0 && square !== selected && Boolean(game.state.board[square]) && !game.result;
    if (triedToMove || touchedEnemy) audio.play('illegal');
    select(-1);
  }
}

let press = null;
canvas.addEventListener('pointerdown', (event) => {
  // A second finger (pinching) makes it no tap at all.
  press = (event.button === 0 || event.button === 2) && event.isPrimary
    ? { x: event.clientX, y: event.clientY, button: event.button } : null;
});
canvas.addEventListener('pointerup', (event) => {
  // A drag rotates the camera; only a stationary click picks a square.
  // A finger wanders more than a mouse while pressing.
  const slack = event.pointerType === 'touch' ? 14 : 7;
  if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < slack) {
    if (press.button === 2) {
      if (analysis.active) analysis.erase(pickSquare(event));
    } else if (analysis.active) analysis.click(pickSquare(event));
    else if (puzzles.active) puzzles.click(pickSquare(event));
    else handleSquare(pickSquare(event));
  }
  press = null;
});
// A mouse can report far more often than the screen is drawn, so only its
// latest place is looked at, once a frame.
let pointed = null;
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse' || review.active) return;
  const waiting = pointed !== null;
  pointed = { clientX: event.clientX, clientY: event.clientY, buttons: event.buttons };
  if (!waiting) requestAnimationFrame(markPointed);
});
function markPointed() {
  const at = pointed;
  pointed = null;
  if (!at || review.active || onMenu()) {
    canvas.classList.remove('pointing');
    return;
  }
  const mode = (puzzles.active && puzzles) || (analysis.active && analysis);
  if (mode) {
    const over = at.buttons ? -1 : pickSquare(at);
    const useful = mode.useful(over);
    canvas.classList.toggle('pointing', useful);
    mode.hover(useful ? over : -1);
    return;
  }
  const square = busy || at.buttons ? -1 : pickSquare(at);
  const useful = square >= 0 && (isOwnPiece(square)
    || (selected >= 0 && game.movesFrom(selected).some((m) => m.to === square)));
  canvas.classList.toggle('pointing', useful);
  const next = useful ? square : -1;
  if (next !== hovered) {
    hovered = next;
    renderMarks();
  }
}
window.addEventListener('keydown', (event) => {
  if (inDialog() || review.active) return;
  if (puzzles.active) {
    if (event.key === 'Escape') puzzles.deselect();
  } else if (analysis.active) {
    if (event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
    // Arrow keys belong to a focused radio button or slider.
    if (event.target.type === 'radio' || event.target.type === 'range') return;
    if (analysis.key(event.key)) event.preventDefault();
  } else if (event.key === 'Escape') select(-1);
});

$('new-game').addEventListener('click', () => { if (!busy) newGame(); });

// Take-back plays the move in reverse. Clicks made while it runs are ignored.
$('undo').addEventListener('click', async () => {
  if (busy || review.active || online.active) return;
  // Against the computer its reply is taken back too.
  const versus = computerGame();
  let steps = versus ? stepsToUndo(game, versus.human) : 1;
  computer.cancel();
  dropHint();
  if (versus) notes.helped = true;
  offered = null;
  selected = hovered = -1;
  busy = true;
  while (steps-- > 0) {
    const taken = game.undo();
    if (!taken) break;
    render();
    await boardView.animateUndo(taken, game.history);
  }
  // A safety net: whatever the animation did, the board ends up exact.
  syncPieces();
  busy = false;
  render();
  if (!versus && $('auto-turn').checked) turnCamera(game.state.turn);
});

$('claim').addEventListener('click', async () => {
  if (!yourTurn()) return;
  const [current] = game.drawClaims();
  if (online.active) {
    if (current && await confirmAction('Claim draw', `Claim a draw by ${current}?`, 'Claim')) online.claimDraw();
    return;
  }
  if (current) {
    if (!(await confirmAction('Claim draw', `Claim a draw by ${current}?`, 'Claim'))) return;
    game.claimDraw(current);
    soundVerdict();
  } else {
    // FIDE lets a player claim by declaring the move that will qualify.
    const options = game.intendedDrawClaims();
    const chosen = await ask('Claim draw', 'Declare a move that earns the draw:', [
      ...options.map((o) => ({ label: `${o.san} (${o.reason})`, value: o })),
      { label: 'Cancel', value: false },
    ]);
    if (!chosen) return;
    const entry = game.play(chosen.move.from, chosen.move.to, chosen.move.promotion);
    if (!entry) return;
    gameClock?.moved(entry.state.turn);
    const { move } = entry;
    if (!game.result) game.claimDraw(chosen.reason);
    selected = -1;
    busy = true;
    render();
    const { settled } = await boardView.animateMove(move, game.history);
    soundVerdict();
    busy = false;
    render();
    await announceAfter(settled);
    return;
  }
  selected = -1;
  render();
  announceResult();
});

$('offer').addEventListener('click', async () => {
  if (online.active) {
    if (await confirmAction('Offer draw', 'Offer your opponent a draw?', 'Offer')) online.offerDraw();
    return;
  }
  if (computerGame()) {
    if (!yourTurn() || !(await confirmAction('Offer draw', 'Offer the computer a draw?', 'Offer'))) return;
    if (computer.acceptsDraw(game)) {
      game.agreeDraw();
      soundVerdict();
      selected = -1;
      render();
      announceResult();
    } else {
      // Once for each position.
      offered = game.history.at(-1);
      render();
      ask('Draw declined', 'The computer plays on.', [{ label: 'OK', value: false }]);
    }
    return;
  }
  const offerer = game.state.turn;
  const accepted = await confirmAction('Draw offered',
    `${NAMES[offerer]} offers a draw. ${NAMES[offerer === 'w' ? 'b' : 'w']}, do you accept?`, 'Accept', 'Decline');
  if (!accepted) return;
  game.agreeDraw();
  soundVerdict();
  selected = -1;
  render();
  announceResult();
});

$('resign').addEventListener('click', async () => {
  if (online.active) {
    if (await confirmAction('Resign', 'Do you concede the game?', 'Resign')) online.resign();
    return;
  }
  const versus = computerGame();
  const loser = versus ? versus.human : game.state.turn;
  const question = versus ? 'Do you concede the game?' : `${NAMES[loser]}, do you concede the game?`;
  if (!(await confirmAction('Resign', question, 'Resign'))) return;
  computer.cancel();
  game.resign(loser);
  soundVerdict();
  selected = -1;
  render();
  announceResult();
});

const flipBoard = () => {
  if (controls.enabled) turnCamera(viewSide === 'w' ? 'b' : 'w');
};
$('flip').addEventListener('click', flipBoard);
$('review-flip').addEventListener('click', flipBoard);
$('study-flip').addEventListener('click', flipBoard);
$('menu-study').addEventListener('click', openAnalysis);
$('menu-puzzles').addEventListener('click', openPuzzles);
// Chained when shut, to show it.
$('menu-online').classList.toggle('chained', !ONLINE_OPEN);
if (!ONLINE_OPEN) $('menu-online').setAttribute('aria-label', 'Play online (not available yet)');
$('menu-online').addEventListener('click', () => {
  if (ONLINE_OPEN) online.open();
  else ask('Not available yet', 'Playing online is not open yet. It is planned for a future update.', [{ label: 'OK', value: false }]);
});
$('review').addEventListener('click', reviewCurrentGame);
$('analyse').addEventListener('click', analyseCurrentGame);

$('show-moves').addEventListener('click', () => {
  const list = $('history');
  list.hidden = !list.hidden;
  $('show-moves').setAttribute('aria-expanded', String(!list.hidden));
  list.scrollTop = list.scrollHeight;
});

// ---------------------------------------------------------------- menus

const unfinished = () => game.history.length > 0 && !game.result;

// A game left half way can be taken up again.
function offerResume() {
  $('menu-resume').hidden = !unfinished();
  $('menu-play').textContent = unfinished() ? 'New game' : 'Play';
  $('menu-play').classList.toggle('primary', !unfinished());
}

function showMenu() {
  selected = hovered = -1;
  canvas.classList.remove('pointing');
  render();
  keepView();
  offerResume();
  document.body.dataset.screen = 'menu';
  // No thinking, and no time running, while nobody is at the board.
  computer.cancel();
  tickClock();
  showHintArrow(null);
  cameraKeys.clear();
  (unfinished() ? $('menu-resume') : $('menu-play')).focus();
}

function showBoard() {
  const leaving = onMenu();
  document.body.dataset.screen = 'board';
  document.activeElement?.blur();
  // A computer that failed is given another try.
  computer.retry();
  if (leaving) endShowcase();
}

// The player's own view, kept while the starting page borrows the camera.
let kept = null;
function keepView() {
  if (!onMenu()) kept = { position: camera.position.clone(), target: controls.target.clone() };
}

// Puts the board and the camera back as the player left them.
function endShowcase() {
  showcase.stop();
  setCovered(0, 0);
  syncPieces();
  render();
  resize();
  if (cameraMoved && kept) {
    controls.target.copy(kept.target);
    camera.position.copy(kept.position);
    controls.update();
  } else homeCamera();
}

$('menu-resume').addEventListener('click', showBoard);
const playDialog = createPlayDialog(async ({ computer: kind, clock }) => {
  if (unfinished()
      && !(await confirmAction('New game', 'Abandon the game in progress?', 'Abandon'))) return;
  // A move still being made is left to finish before the board is cleared.
  if (busy) return;
  showBoard();
  newGame(kind, clock);
});
$('menu-play').addEventListener('click', () => playDialog.open());
$('menu-review').addEventListener('click', () => matchesDialog.open());

const settings = $('settings');
function openSettings() {
  if (settings.open) return;
  $('to-menu').hidden = onMenu();
  settings.showModal();
}
$('open-settings').addEventListener('click', openSettings);
$('menu-settings').addEventListener('click', openSettings);
$('settings-done').addEventListener('click', () => settings.close());
$('to-menu').addEventListener('click', () => {
  settings.close();
  if (online.active) {
    online.leave();
  } else if (review.active) {
    reviewFromMenu = true;
    review.close();
  } else if (puzzles.active) puzzles.close();
  else if (analysis.active) analysis.close();
  else showMenu();
});

$('auto-turn').addEventListener('change', (event) => {
  if (event.target.checked && controls.enabled && !online.active && !computerGame()) turnCamera(game.state.turn);
});

// ---------------------------------------------------------------- look and graphics

const graphics = loadSettings();
// ?quality= in the address, for testing, overrides the setting.
const qualityForced = new URLSearchParams(window.location.search).has('quality');

function applyLook() {
  makePiece.dress(PIECE_SETS.find((set) => set.id === graphics.pieces));
  dressBoard(BOARD_SETS.find((set) => set.id === graphics.board));
}

function applySpeed() {
  quality.cap(graphics.saver);
  if (!qualityForced) quality.choose(graphics.quality);
}

for (const [id, list, name, apply] of [
  ['look-pieces', PIECE_SETS, 'pieces', applyLook], ['look-board', BOARD_SETS, 'board', applyLook],
  ['graphics-quality', QUALITIES, 'quality', applySpeed],
]) {
  $(id).append(...list.map((item) => new Option(item.name, item.id)));
  $(id).value = graphics[name];
  $(id).addEventListener('change', (event) => {
    graphics[name] = event.target.value;
    saveSettings(graphics);
    apply();
  });
}
$('battery-saver').checked = graphics.saver;
$('battery-saver').addEventListener('change', (event) => {
  graphics.saver = event.target.checked;
  saveSettings(graphics);
  applySpeed();
});
applyLook();

// ---------------------------------------------------------------- showcase

// How much of the stage the menu covers, as [left, bottom] in pixels.
function menuCover() {
  const box = $('menu').getBoundingClientRect();
  return box.width < stage.clientWidth * 0.75 ? [box.width, 0] : [0, box.height];
}

const showcase = createShowcase({
  sync: (state, history) => boardView.sync(state, history),
  animate: (move, history) => boardView.animateMove(move, history),
  mark: (marks) => highlights.show(marks),
  camera({ azimuth, polar, distance }) {
    const [left, bottom] = menuCover();
    setCovered(left, bottom);
    // Far enough back for the board to fit in what the menu leaves free.
    const width = Math.max(1, stage.clientWidth - left);
    const height = Math.max(1, stage.clientHeight - bottom);
    // On a tall screen the width of the whole stage is the limit.
    const zoom = Math.min(0.9 * Math.min(1, width / height / 0.95, height / stage.clientHeight + 0.12),
      camera.aspect / 0.8);
    if (Math.abs(camera.zoom - zoom) > 0.001) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    const far = Math.min(controls.maxDistance, Math.max(20, 15.5 / Math.min(1.4, width / height)));
    camera.position.setFromSpherical(new THREE.Spherical(far * distance, polar, azimuth));
    camera.lookAt(0, 0, 0);
  },
  caption(details) {
    const box = $('moment');
    box.hidden = !details;
    if (!details) return;
    for (const part of ['title', 'who', 'note']) box.querySelector(`.moment-${part}`).textContent = details[part];
    // The move is named once it has been made.
    box.querySelector('.moment-move').textContent = details.played ? details.move : '\u00a0';
  },
  veil: (dark) => $('veil').classList.toggle('dark', dark),
}, { reducedMotion: () => motion.matches || forceReducedMotion });

// ---------------------------------------------------------------- audio

// Browsers only allow sound after the viewer has clicked or pressed a key.
for (const type of ['pointerdown', 'keydown']) {
  window.addEventListener(type, () => audio.unlock(), { capture: true });
}
document.addEventListener('click', (event) => {
  if (event.target.closest?.('button')) audio.play('click');
});

$('sound-mute').checked = audio.settings.muted;
$('sound-volume').value = Math.round(audio.settings.volume * 100);
$('sound-mute').addEventListener('change', (event) => audio.set({ muted: event.target.checked }));
$('sound-volume').addEventListener('input', (event) => audio.set({ volume: event.target.value / 100 }));
$('sound-volume').addEventListener('change', () => audio.play('place'));

$('music-on').checked = audio.settings.music;
$('music-volume').value = Math.round(audio.settings.musicVolume * 100);
$('music-on').addEventListener('change', (event) => {
  audio.unlock();
  audio.set({ music: event.target.checked });
});
$('music-volume').addEventListener('input', (event) => audio.set({ musicVolume: event.target.value / 100 }));

// ---------------------------------------------------------------- start

const shadowsChanged = createShadowWatch(boardView.casters);
let lastFrame = 0;
function drawFrame(now) {
  // The battery saver lets some frames go by, once loading is over.
  if (!loading && !frameDue(now, lastFrame, graphics.saver)) return;
  const elapsed = lastFrame ? now - lastFrame : 0;
  lastFrame = now;
  runTweens(performance.now());
  boardView.update(elapsed / 1000);
  if (onMenu()) {
    // A move still being made in the game is let finish before the board is
    // borrowed.
    if (!busy) {
      // Time does not pass for it until it can be seen.
      if (showcase.running) showcase.update(loading ? 0 : elapsed / 1000);
      else showcase.start();
    }
  } else if (controls.enabled) {
    // A long gap between frames must not fling the camera.
    steerFromKeys(Math.min(elapsed, 50) / 1000);
    controls.update();
    keepInBounds();
  }
  update(now / 1000, elapsed);
  highlights.pulse(now / 1000);
  bestArrow.pulse(now / 1000);
  if (shadowsChanged(boardView.timeline.size > 0)) renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
}

takeUpSavedGame();
resize();
syncPieces();
render();
offerResume();

// Gets the capture effects ready, and with them every shader and mesh, so that
// nothing is left to stall on once the loading screen has gone.
async function warmUp() {
  showProgress('Raising the vaults…', 0.45);
  await nextPaint();
  // The markers and the arrow are only made when first shown.
  highlights.show(['selected', 'last', 'hover', 'target', 'capture', 'check', 'played', 'hint']
    .map((style, square) => ({ square, style })));
  bestArrow.show({ from: 1, to: 18 });
  try {
    await renderer.compileAsync(scene, camera);
    showProgress('Lighting the candles…', 0.65);
    await nextPaint();
    drawEverything(renderer, scene, camera);
  } finally {
    bestArrow.show(null);
    render();
  }
  try {
    await boardView.prepare(renderer, camera);
  } catch (error) {
    console.warn('Effects could not be prepared early:', error);
  }
}

const prepared = warmUp().catch((error) => console.warn('Warm-up was cut short:', error));

// Runs behind the loading screen until the frame rate is steady.
const ready = prepared.then(async () => {
  showProgress('Letting the dust settle…', 0.85);
  quality.hurry(true);
  renderer.setAnimationLoop(drawFrame);
  await untilSmooth({ ready: () => quality.settled });
  quality.hurry(false);
  await reveal();
  loading = false;
  applySpeed();
  if (ONLINE_OPEN) online.arrive();
}).catch((error) => {
  showFailure();
  throw error;
});

// Development-only handle for driving the board from the console.
if (import.meta.env.DEV) {
  window.chessDebug = {
    get game() { return game; },
    review,
    analysis,
    online,
    computer,
    puzzles,
    get graphics() { return graphics; },
    get clock() { return gameClock; },
    // True when the pieces on screen match `state` (and the graveyard matches
    // `history`) exactly, with no strays.
    boardMatches: (state, history) => boardView.matches(state, history),
    boardView,
    audio,
    renderer,
    renderNow: () => renderer.render(scene, camera),
    prepared: () => prepared,
    ready: () => ready,
    move: (from, to) => makeMove(from, to),
    reduceMotion: (value) => { forceReducedMotion = value; },
    // Screen position of a square, for simulating real clicks.
    screenPoint(square, height = 0) {
      const v = squarePosition(square).setY(height).project(camera);
      const rect = canvas.getBoundingClientRect();
      return [rect.left + (v.x + 1) * rect.width / 2, rect.top + (1 - v.y) * rect.height / 2];
    },
    camera,
    controls,
    arrow: bestArrow,
    showcase,
    quality,
    info: () => ({ ...renderer.info.render, geometries: renderer.info.memory.geometries }),
  };
}
