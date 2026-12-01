# Gothic Chess

A 3D chess game with a gothic set in a gothic cathedral, built with Three.js. Play against the computer, two players on one screen, or a friend online through a room code. There are optional clocks and puzzles from famous games. All models, textures and sounds are generated in code; there are no model, texture or audio files. **The Inquisition** reviews your games: Stockfish rates every move and the panel comments on each one in plain language. With a free Groq key, an AI model explains the key mistakes.

![The board on its rock pillar in the ruined cathedral](docs/screenshots/cathedral.jpg)

![The pieces up close](docs/screenshots/pieces.jpg)

| Blood marble | Moonstone and iron |
| --- | --- |
| ![The blood marble pieces and board](docs/screenshots/theme-blood-marble.jpg) | ![Moonstone and iron pieces on the moonlit board](docs/screenshots/theme-moonstone.jpg) |

## Play it live

| Site | Link | Online play |
| --- | --- | --- |
| Render | https://gothic-3d-chess-game.onrender.com | Yes. On the free plan, the first visit after 15 quiet minutes takes about a minute to wake it. |
| Vercel | https://gothic-3-d-chess-game.vercel.app/ | No: it cannot hold online rooms. |

## Run

```powershell
npm install
```

```powershell
npm run dev
```

Then open the address Vite prints (usually http://localhost:5173). `npm test` runs the tests, `npm run build` writes the site to `dist/`, and `npm run preview` serves that build. Node.js 20.19+ or 22.12+ is required.

The game, the engine review and the commentary need no configuration. AI explanations and the Chess.com contact string come from environment variables.

### Environment variables

Copy the example file, then fill it in:

```powershell
Copy-Item .env.example .env
```

| Variable | Purpose |
| --- | --- |
| `GROQ_API_KEY` | Optional. A free key from [console.groq.com](https://console.groq.com) enables AI explanations of the key moments. Without it, all commentary is written without AI. |
| `GROQ_MODEL` | Optional. Defaults to `openai/gpt-oss-120b`. |
| `CHESSCOM_CONTACT` | A contact detail (email address or project URL) added to the User-Agent sent to Chess.com. |

A variable already set in your system environment takes priority over `.env`. `.env` is ignored by git. None of these variables has the `VITE_` prefix, so Vite never puts them in browser code. Only the server endpoints read them. Restart `npm run dev` after changing them.

## Menus

The game opens on a starting page with **Play**, **Play online**, **Puzzles**, **Review**, **Analysis** and **Settings**. A game left half way adds **Resume game**. **Review** lists your [past matches](#past-matches), and can import a game.

The menu runs down one side. Beside it, thirty famous moments from chess history go by in a random order, thirty seconds each, with the camera drifting round the board. Each is set up just before its celebrated move, which is then played, in silence, and a caption names the game. All thirty are shown before any repeats. With reduced motion the camera stands still.

The moments are stored as the moves of each game (`src/famousMoments.js`), and the tests play every one through the rules engine. All thirty are games between two players. Seventeen are backed by a published record: the six championship games from 2013 to 2024 were copied from Wikipedia’s match pages, the four online duels from Chess.com’s public data API, and seven older ones (the Immortal, Evergreen and Century games, Kasparov–Topalov 1999, both Deep Blue games and Fischer–Spassky game six) were compared with Wikipedia and matched. The other thirteen older games have not been checked against a published source. Wikipedia notes that the usual endings of the Immortal and Evergreen games may not all have been played on the board.

During a game the board has the whole window, with a few small buttons at its edges:

- **Top left:** whose turn it is and the pieces taken. When the game is over, **Inquisition** and **New game** appear here.
- **Top right:** **Draw**, **Resign** and a gear for settings. Draw and Resign ask before doing anything, with **Cancel** already chosen. **Claim draw** appears only when a claim is possible.
- **Bottom left:** **Flip**, **Take back**, **Hint** (against the computer) and **Moves**, which shows or hides the list of moves.

**Settings** holds sound and music, **Turn board after each move**, the [look and graphics](#look-graphics-and-phones), a reminder of the camera controls and the way back to the **Main menu**. A side panel appears only during a review.

## Play online

It needs a server that stays running (see [Running it for two players](#running-it-for-two-players)). Where there is none, set `ONLINE_OPEN` to `false` in `src/online/open.js` to chain the button.

Choose **Play online** on the starting page. One player picks a colour and a clock and chooses **Create room**. Another joins from the lobby, or types in the six-character code (or opens the invite link) and chooses **Join**. The game starts as soon as they do.

- Each player moves only their own pieces, on their own turn, and sees the board from their own side.
- **Draw** sends an offer, which the other player accepts or declines (moving also declines it). You can offer once per position. **Claim draw** works when the position on the board allows it; claiming by declaring your next move is only for games on one screen.
- **Resign** and **Rematch** work as you would expect. A rematch starts when both ask for it, with colours swapped.
- If your connection drops or you reload the page, you go back to your seat. The seat is kept for that browser tab, so closing the tab gives it up, and two tabs can play each other.
- A player who stays disconnected for 60 seconds can be claimed against: **Claim victory** appears for the other.
- **Leave match**, in Settings, resigns a game still being played. Your game on one screen comes back as you left it.
- There is no **Take back**, and **Analysis** and **Review** cannot be reached during a match. The **Inquisition** is available once it ends. Nothing can stop a player using an engine somewhere else.

### Nicknames

You can give a nickname in the lobby; it is remembered in your browser. It shows in the lobby, during the match, to anyone watching, and in match history. Without one you are shown by your colour.

A name has 2 to 16 letters, numbers, spaces, `-` or `_`, in any alphabet. The server refuses names containing common slurs and swearing (including simple respellings) and names posing as the game, such as "admin" or "computer". **This filter is basic**: it works mainly on English words, a determined person can get past it, and it may sometimes refuse an innocent name. Names are not unique or reserved, so anyone can use any allowed name. There is no way to report or block a player.

### Clocks

The same choices as offline. The server keeps the time, so a changed page cannot gain any. Clocks start once White has moved, and **run on while a player is disconnected**, reviewing or in a dialog. The server ends the game when a flag falls; a move that arrives later does not count. Time spent sending a move counts against its player, so a slow connection costs a little.

### The lobby and watching

**Show in the lobby** (ticked to begin with) lists the room for everyone who can open the site, so anyone can take the empty seat or watch. **Untick it to keep a game for your friend:** the room then appears in no list, though anyone who has its code can still join or watch.

The lobby shows rooms waiting for a player (**Play**) and games being played (**Watch**), with the clock, the move number and how many are watching. It refreshes every few seconds. If a room is full when you join by code, **Watch that game instead** appears.

Someone watching sees the moves and clocks as they happen, and can turn the board, but cannot move, offer or resign, and has no engine until the game is over. Up to 20 people can watch a room. Someone watching a game could still pass engine advice to a player by other means; nothing here can stop that.

There are no accounts or chat.

### Running it for two players

The server holds each room and checks every move with the same rules engine as the game, so an altered page cannot make an illegal move or move for the other side. Players are told apart by a random secret given when they take a seat.

- **On one computer:** `npm run dev`, then open the address in two tabs.
- **On the same Wi-Fi:** build once, then start the server.

```powershell
npm run build
```

```powershell
npm start
```

It prints a `localhost` address and your network address (such as `http://192.168.1.20:3000`). Both players should open the network one, so that the invite link works. Windows may ask whether to let Node.js through the firewall; allow it on private networks only. Set `PORT` to use another port. On a plain `http` network address, browsers block copying, so the game shows the text for you to select.

- **Over the internet:** `server/serve.js` has to run on a host that keeps one Node.js process running (build with `npm run build`, start with `npm start`), behind HTTPS. Rooms are kept in that process's memory: restarting it ends every game, and running several copies would split players between them. A static host or the Vercel setup below cannot hold rooms; there, **Play online** says it is not available.

**On Render:** create a **Web Service** from the repository with build command `npm install --include=dev && npm run build` and start command `npm start`. On the free plan the service sleeps after 15 minutes without incoming traffic and takes about a minute to wake; sleeping, restarting or redeploying erases all rooms (see [Render’s free plan](https://render.com/docs/free)). Leave `GROQ_API_KEY` unset unless you accept that visitors can use your allowance.

A room that nobody is connected to is removed after 30 minutes, and the server holds at most 500. Each address may create 12 rooms per 10 minutes, make 30 attempts to join per 5 minutes and 90 to watch. `npm start` also serves `/api/explain` and `/api/chesscom`, so the warning under [Deploying to Vercel](#deploying-to-vercel) about your Groq allowance applies to anyone who can reach it.

## Playing

**Play** on the starting page offers two kinds of game:

- **Pass and play:** two players at this screen.
- **Play the computer:** you against Stockfish. Choose a strength and your colour (White, Black or Random). Your last choice is remembered.

**New game**, when a game ends, starts another of the same kind. To change it, go to the main menu and choose **Play** again.

### Against the computer

It runs in your browser, so it needs no server, account or key.

| Level | How it plays |
| --- | --- |
| Novice | Looks 1 half-move ahead, often picks a weaker move, and one move in four is any legal move |
| Casual | 4 half-moves ahead, with frequent weaker choices and now and then any legal move |
| Club | 6 half-moves ahead, sometimes picking a weaker move |
| Strong | 9 half-moves ahead, rarely straying from its best move |
| Master | 14 half-moves ahead, always its best move |

These are not Elo ratings, and the levels have not been measured against people. In short test matches played by the engine itself, each level clearly beat the one below it, and Novice beat random moves. Even Novice plays purposefully enough to checkmate a careless opponent. The settings are in `src/computer/levels.js`.

- The board faces your side, and you move only your own pieces.
- **Take back** undoes your last move, along with the computer's reply.
- **Draw** offers one to the computer, once per position. It accepts when it judges itself clearly worse, or when the game is level from move 30 on. It claims a draw by repetition or the fifty-move rule when it is no better off.
- **Resign** concedes at any time.
- It stops while you are on the main menu, in a review or in a dialog, and carries on when you return.
- In the **Inquisition** afterwards, both sides are rated, and AI explanations (if set up) cover your side.

### Hints

Against the computer, on your turn, **Hint** marks the piece to move. Press **Show move** for where it should go, with an arrow and the move's name. The advice comes from the strongest level, whatever you are playing.

### Your record

In **Play → Play the computer → Your record** are your wins, losses and draws at each level. Games in which you used a hint or a take-back are counted under **With help**. A game counts once, with its first result: taking back moves after it ends does not change it. Only finished games in which you made a move count, so a game abandoned half way is not a loss. **Clear record** asks you to click twice.

## Clocks

Under **Clock** in the **Play** dialog, choose none, 5 minutes, 5 minutes plus 3 seconds a move, 10 minutes, or 10 minutes plus 5 seconds a move. It works for both kinds of game.

- The clocks start once White has made the first move, so Black's runs first.
- They run only while the board is in view: not while a piece is moving, a dialog is open (choosing a promotion piece does count), or you are on the main menu, in a review, analysis or puzzles, or another tab. This suits casual play; it also means a player can pause by opening Settings.
- Time under 20 seconds shows tenths. A player whose time runs out loses, unless the opponent has no possible way to checkmate, which is a draw. A game lost on time cannot be taken back.
- **Take back** returns the moves but not the time spent.

## Saved games

The game you are playing is saved in your browser after every move, with its kind, the computer's level, your colour and the clocks. After a reload or a closed tab, choose **Resume game**. A finished game is kept too, for **Review**. One game is kept for each browser: if two tabs are open, the one that changed last wins. Camera position and a review's results are not kept, and nothing is kept in a private window once it closes.

## Past matches

Every game that ends is saved in your browser, on one screen, against the computer or online (not games you only watched). So is a game of at least one full move that you give up for a new one, marked **Unfinished**.

**Review** on the starting page lists them, newest first, each with **Inquisition**, **Analyse** and **Delete** (press twice). **Analyse** is also offered when a game ends. It puts the game on the analysis board at its last position, replacing what was there. The same screen can review the game in progress, or [import one from Chess.com](#importing-games).

### Export, share and back up

- **Copy PGN** and **Download** give one match in PGN, the usual text format for chess games, which other chess sites and programs read. Where copying is blocked (as on a plain `http` network address), the text is shown to select.
- **Download all** puts every match in one file. Keep it as a backup.
- **Load a PGN file** adds the games in a file (2 MB and 200 games at most). A file made here restores each match as it was; one already in the list is updated, not added twice. Games from elsewhere are listed under their players' names. Games with no moves, games starting from a set position and games that cannot be read are skipped, and you are told how many. Only the main line is kept, without comments.

A file holds the players' names as shown, including nicknames. It also has a few extra tags beginning `Gothic`, which other programs ignore.

The newest 200 are kept. They stay on that browser and that site: the Render and Vercel sites each have their own, and clearing the browser's data removes them. Taking back moves after a game ends and finishing it differently updates its entry. Inquisition results are not saved; they are worked out again.

## Puzzles

**Puzzles** on the starting page has two sets. Choose any puzzle from the list, or step with **Previous** and **Next**; solved ones are ticked, and your progress is saved.

- **Hint** marks the piece to move; **Show move** shows where it goes. You still play it yourself.
- A wrong move is taken back. In a solution of several moves, the reply is made for you and you carry on from there. Any checkmate solves a puzzle.

### Training

118 puzzles in order of difficulty, in six kinds: mate in one, one winning move, mate in two, two-move combinations, mate in three, and longer combinations.

Stockfish made them by playing itself at the weaker levels. Where a mistake left one good answer, the position was searched again at depth 18, and kept only if at every step of your solution one move stood well above the rest (for a mate, no other move mating as quickly, except at the very end). A combination must also win at least two points of material. The finished list was then searched again at depth 20, and the one puzzle that failed was taken out. No outside puzzle collection is used.

**The order is an estimate, not a rating measured on people.** The kind comes first, then within a kind how deep Stockfish had to search to play the first move, whether it is a quiet move or a sacrifice, and how many moves there were to choose from. Some puzzles may feel out of place, and since they come from computer games, some positions look unusual. The engine can also be wrong.

To make a new set (several searches can run at once, with different output files):

```powershell
node scripts/find-puzzles.mjs found/run1.jsonl 10
```

```powershell
node scripts/build-puzzles.mjs found
```

Add `material` after the minutes to search only for puzzles without a mate, which are rarer. Rebuilding changes which puzzles there are; ticks stay with the puzzles that remain.

### Famous games

29 positions from the famous games: find the move that was played.

- Another move that Stockfish (depth 16) rates about as strong as the game's also solves it, and you may then look for the game's move. It must be worth within 90 centipawns and 3 points of winning chance of that move, or be better. If the game's move forces mate, yours must force mate at most one move slower. The engine can misjudge a close case.
- One famous moment is left out: in the last game of the 2024 World Championship, the move shown on the starting page is the losing mistake. At depth 18 the other 29 moves were each the engine's choice or close to it.
- The game's title and story are hidden until you solve it, as they give the move away.

## Look, graphics and phones

All of these are in **Settings**, apply at once, and are remembered in your browser.

- **Pieces:** Ivory and obsidian, Old bone and ebony, Blood marble, or Moonstone and iron. In every set one side stays light and the other dark. They change how you see the game, not what your opponent sees.
- **Board:** Ivory and oxblood, Bone and ebony, Blood marble, Verdigris or Moonlit. The surround and the cathedral stay as they are.
- **Graphics:** **Automatic** measures your frame rate and lowers detail if needed. **High** keeps full detail; **Low** draws fewer pixels, with smaller shadows and no drifting dust. `?quality=high` or `low` in the address overrides this.
- **Battery saver:** draws at most 30 frames a second. It is off to begin with. How much battery it saves has not been measured.

On touch screens, a tap may wander a little more than a mouse click before it counts as a drag, and the buttons over the board are larger.

### Checking it on a real phone

The phone layout has been checked only in a desktop browser at phone size. On a phone, try:

1. Time the loading screen, once on Wi-Fi and once on mobile data.
2. Drag, pinch and tap: pick a pawn behind the king, and check that rotating never makes a move by accident.
3. Play for ten minutes. Note any stutter, heat, or heavy battery use, then compare with **Low** and **Battery saver**.
4. Turn the phone sideways, and open **Puzzles**, **Review** and **Play online**.

Download sizes should not be a problem: when measured, Render and Vercel sent the app's files compressed, and the chess engine (about 1.2 MB compressed) is fetched only when something needs it.

## Controls

- Click a piece, then a highlighted square. Green dots are moves, red rings are captures.
- A tall piece that cannot move does not block your click: it goes to a piece behind it, along your line of sight, that can.
- Drag to rotate, scroll to zoom, right-drag to pan. You can tilt low enough to look over the rim into the drop; panning stops a short way from the board, so the camera never goes under the rock or leaves the building.
- Or use the keyboard: **A/D** rotate around the board, **W/S** tilt (up toward a top view, down toward eye level), **Q/E** zoom out and in. Hold a key to keep moving; the camera eases up to speed and glides to a stop when you let go. The keys follow their physical positions, so they work the same on AZERTY and other layouts. They are ignored on the starting page, while a dialog is open or while you are typing.
- **Flip** swaps sides; **Turn board after each move**, in Settings, does it automatically.

## Loading

A loading screen covers the first few seconds. Behind it the game builds its textures, compiles every shader, draws the whole scene once (including what the camera cannot see yet), prepares the capture effects, and settles the graphics quality. It lifts when frames arrive steadily, after at least 2.5 seconds.

## The setting

- **The cathedral** is a High Gothic cathedral after Cologne, in ruins. Whole stretches of wall have gone, pillars are snapped to stumps, most vaults have fallen but for the ribs springing from the walls, and the outer walls end in ragged tops. All round it is a sky of stars and drifting dark cloud. It has the board at the crossing: clustered piers, pointed arcades, a triforium, a tall clerestory, ribbed vaults, and at the east end what is left of the great rose window: a ragged hole right through the wall, with snapped tracery and a few teeth of glass. The other stained windows are broken too, and every gap shows the same night. It has no floor: the piers and walls run on down into a chasm and fade into black, with drifting dust and a faint cold haze. Hold S, or drag downward, for a low angle that looks up the nave.
- **The moon** is part of the sky, as distant as the stars: a clean storybook disc with a few pale seas, which no cloud crosses. It shows through the broken east window, where the wall cuts a little off it from low beside the board. Moonlight comes from its direction: the light that casts the board's shadows is on that side, and through the east window it lights only the stone that can see it.
- **The fires:** torches in iron brackets, caged lanterns hanging in the arches and fire bowls slung on chains, only on stone that still stands. All the ironwork is one mesh, and all the flames and halos are one draw each. Their light, with the window glows, is worked out once during loading into a grid through the building, so the walls read any number of lamps at the same small cost, and it flickers.
- **The stonework** is one plain colour with a soft polish and no texture, so nothing can repeat. Coloured light from the stained glass and warm candlelight near the board give every shaft and moulding a lit side and a shaded one. The building is coming apart: jagged cracks run all over it and flakes have broken from its face.
- **The rock pillar** is all that holds up the board. Its flat top is one slab of polished black marble with smoky, white and gold veins, inlaid with brass and pale stone, with a cut block that seats the board. It is painted as a single piece, so nothing on it repeats. Below are matte black boulders stacked down into the dark.
- **Candles** have shader-drawn flames. Each stand's light flickers with the same noise as its flames.
- **The board** keeps its marble squares, set in a carved stone frame seated on the dais.
- **The pieces** are honed marble: ivory with brass trim and black with oxblood trim, both crowded with hair-thin veins, specks and small flaws, and duller where they are flawed. Shade gathers low on each piece, and a faint edge light lifts it off the dark. Fragments keep their veins when a piece shatters.

## Animations

- **Capture:** the piece is crushed, shatters, sinks into the board, and gathers itself again on the rock beside the board, on the captor's side.
- **Promotion:** the pawn cracks and sinks, then the new piece is built from fragments rising out of the square.
- **Take back:** the move plays in reverse, including the rook when castling, and captured pieces return from beside the board. In review, stepping back one move does the same; longer jumps are instant. Extra clicks while it runs are ignored.
- **Best-move arrow:** knight moves are drawn as an L, long leg first.

If your system asks for **reduced motion**, shattering, promotion and take-back become short fades and quick slides without hops.

## Sound and music

The controls are in **Settings**. **Mute sound** and the volume slider next to it govern sound effects: selecting, moving (knights sound different), castling, capturing, reforming, promoting, check, checkmate, stalemate and draws, taking back, illegal clicks and buttons. **Music** is a separate toggle with its own volume, **off by default**: a slow organ drone that moves among D Dorian and Aeolian chords every 8 to 16 seconds, with an occasional distant choir. It fades in and out over two seconds and dips under sound effects. Both sets of settings are remembered in your browser.

**All audio is synthesised** with the Web Audio API and played through a generated cathedral reverb of about four seconds. Browsers only allow audio after your first click or key press. To replace a sound with a recording you have the rights to use (a CC0 file, for example), put it in `public/sounds/` and list it in `SOUND_FILES` in `src/audio.js`; nothing else needs to change.

## Performance

Repeated parts of the building are instanced, and the board squares and coordinates are merged into a few meshes. The number of pixels drawn is capped by the size of the window, so a large window on a high-density screen does not swamp a modest graphics chip. Shadows are redrawn only while something that casts one is moving. The cathedral is shaded last, and its shader skips lamps that cannot reach it.

The game also measures its frame times and, if they stay slow, steps down in stages: lower resolution and smaller shadows, then no drifting dust, then a lower resolution still. Add `?quality=high` or `?quality=low` to the address to fix the level.

## The Inquisition (game review)

Choose **Review** on the starting page, or **Inquisition** when a game ends. Your game is left as it was, and **Exit review** returns to where you were. Moving pieces is disabled while reviewing.

- Click a move in the Chronicle, use the step buttons, or press the arrow keys (left and right step; up and down, or Home and End, jump to either end).
- The panel is laid out to fit the window: the comment on the move shown sits above the move list, and the step buttons stay at the foot. The Verdict tab has each side's accuracy, how many moves of each kind it made, and the three lessons.
- The **yellow-tinted squares** are where the move that was played began and ended.
- The **green arrow** is the engine's preferred move in place of it, shown unless the move was rated Brilliant or Best. Before the first move, it is the suggested opening move. A key under the comment names both.
- The **bar** beside the panel shows the evaluation from White's side, in pawns. `M3` means mate in 3.
- **Cancel** stops an analysis in progress.
- The engine searches to depth 14. Add `?depth=18` to the address for a deeper, slower search (6 to 22).

### Ratings

Each move is judged by how much winning chance the mover gave up, using `win% = 50 + 50 * (2 / (1 + exp(-0.00368208 * centipawns)) - 1)`. Mate scores count as ±10000 centipawns.

| Mark | Rating | Win chance lost |
| --- | --- | --- |
| !! | Brilliant | A sound sacrifice (see below) |
| ★ | Best | The engine's own choice |
| none | Good | Under 2 points |
| ?! | Inaccuracy | 2 to under 10 |
| ? | Mistake | 10 to 20 |
| ?? | Blunder | Over 20, or missing or allowing a forced mate |

**Brilliant** is a move that would be rated Best or Good and that also:

- puts a knight, bishop, rook or queen where the opponent can win it, leaving its side at least 2 points of material down once every recapture is counted (pawn 1, knight and bishop 3, rook 5, queen 9);
- gives something that was not lost already, and that cannot be won straight back elsewhere;
- leaves its side at least about level (45% or better), when it was not already 5 or more points of material ahead and had more than one legal move.

Only the piece moved is considered, so leaving a different piece to be taken does not count. This is the project's own rule; it is rare by design and will not always agree with other sites.

Accuracy for each side is the average over its moves of `103.1668 * exp(-0.04354 * loss) - 3.1669`, limited to 0–100. It is a simpler average than the one Lichess shows, and it will not match the accuracy figures Chess.com reports.

The lite engine and a fixed depth make this a quick review. A deeper search can rate a close move differently.

### Commentary

Stockfish decides how good each move is. The commentary only puts its findings into words.

**Without AI (always available).** The browser comments on every move and gives three lessons on the Verdict tab, with no network request. For each marked move it first checks what the engine's lines show: a mate allowed or missed, a stalemate, a piece left to be taken, a fork, material won or lost, an early queen, a king move that gives up castling, a loosened king shield or a knight on the edge. It then picks wording for that case from a few hundred phrases. A phrase is not reused within a game until the others in its group have been, and the same game always reads the same way. When no reason can be established, it says so instead of inventing one. Marked moves with no clear tactic are the most common case, so that is where you will notice repetition first.

**With Groq (optional).** The reviewed side's mistakes and blunders plus the three largest swings, at most six per game, are sent in one request. Their explanations replace the stock text, and dotted underlines mark them. For an imported game, the reviewed side is the player whose name you looked up. Otherwise both sides are reviewed. If Groq is unavailable, over its limit or not set up, the stock text stays and the Verdict tab says why. Groq's free plan has request and token limits; see your [limits page](https://console.groq.com/settings/limits).

**AI explanations can be wrong.** In testing, `openai/gpt-oss-120b` often misread captures and piece positions. The server therefore tells the model, in words worked out by the rules engine, where every piece stands, what each move in the engine's lines does and how the material ends up. It then drops any explanation that names a move outside those lines, puts a piece on a square it never occupies, or reports lost material the lines do not show. These checks catch only some errors. Wrong strategic claims and misdescribed sequences still get through, so trust the ratings and the arrow over the prose.

For each key moment, the server sends Groq the position, the move played, the engine's best move and line, the engine's expected reply to the move played, the evaluations, the move number, the game phase and the facts described above. Usernames are not sent.

## Opening names

The Inquisition and the analysis board name the opening, such as "Sicilian Defence", as far as the move shown. The name is that of the last listed position the game passed through, so a different order of moves gives the same name. The list in `src/openings.js` is hand-made: about 130 well-known openings and main variations, not a complete reference, and it gives no ECO codes. Only games from the usual starting position are named. Names also go into exported PGN.

## Analysis board

Choose **Analysis** on the starting page to study any position. It never changes a game in progress, and it is still as you left it when you come back (until the page is reloaded).

- **Analyse:** move for either side. Stockfish follows the board to depth 18, showing its three best lines (click one to play its first move), an evaluation bar and a green arrow. Trying another move from an earlier position keeps both, as a side variation. Click any move to go there; **Delete** removes it and all that followed. The arrow keys, Home and End also step through. Switch **Engine** off to think for yourself.
- **Ratings:** each move is judged by the same rules as in the Inquisition (see [Ratings](#ratings)), from Brilliant to Blunder, and marked in the move list. A card comments on the move shown and offers to try the engine's choice instead, as a variation. A second Stockfish does this in the background at the review depth, starting with the move on screen. The comments are the ones written without AI; nothing is sent to Groq. Accuracy figures and the three lessons are only in a full Inquisition. The two engines look to different depths, so a rating and the live lines can disagree on a close move. Switch **Ratings** off to hide them.
- **Set up:** choose a piece and click squares to place it (the same piece again removes it). **Move** carries a piece anywhere, and **Erase** or a right-click takes it off. Choose who moves and which castling is allowed, or start from the usual position, an empty board or your game.
- **Paste** a FEN to load a position, or a PGN to load a game. Variations written in a pasted PGN are left out. **Copy FEN** copies the position.

Positions that no game could reach (a missing or extra king, pawns on an end rank, the side not to move in check, too many pieces, or a triple check) cannot be analysed, and the panel says why. Changing a position starts a new set of moves from it. The analysis board does not apply draws by repetition or the fifty-move rule.

From White's side at the starting camera angle, tall back-row pieces hide parts of the pawns behind them. Clicking through a piece that cannot move reaches them; tilt with **W** to see them better.

## Importing games

Choose **Review**, then **Import a game**. Enter a Chess.com username and pick a game from the most recent month that player was active (up to 50 games, newest first). It opens in review mode, seen from that player's side. Only standard chess is listed.

Game data comes from [Chess.com's Published-Data API](https://www.chess.com/news/view/published-data-api), the official read-only public API. The app does not log in, scrape pages or use any other Chess.com endpoint. The server caches replies in memory for five minutes. The data can lag behind the site. This project is not affiliated with or endorsed by Chess.com.

## Deploying to Vercel

1. Push the repository to GitHub, GitLab or Bitbucket, and import it as a new Vercel project. Vercel detects Vite: the build command is `npm run build` and the output directory is `dist`. No `vercel.json` is needed.
2. In the project's **Settings → Environment Variables**, add `CHESSCOM_CONTACT`, plus `GROQ_API_KEY` if you want AI explanations (and `GROQ_MODEL` to change the model).
3. Deploy. The files in `api/` become the `/api/explain` and `/api/chesscom` functions. Redeploy after changing a variable.

Online play does not work on Vercel as set up here (see [Play online](#play-online)). Playing the computer works there, as it runs in the browser. On a static host without these functions, the game, the engine review and the commentary written without AI still work. Import and AI explanations report that they are unavailable.

**Before sharing a public link:** anyone who can reach your deployment can use these endpoints, and AI requests use your Groq allowance (or your bill, on a paid plan). `/api/explain` accepts only well-formed chess data (six moves at most), refuses calls from pages on other sites, and limits each address to 10 requests per 10 minutes. Neither check stops a determined script, and the limit is counted separately by each server instance. Stay on the free plan or set a spend limit, or turn on Vercel's deployment protection or firewall rate limiting.

## Third-party licences

The review engine is [Stockfish.js](https://github.com/nmrugg/stockfish.js) (the `stockfish` npm package, single-threaded lite WASM build), a port of [Stockfish](https://github.com/official-stockfish/Stockfish). It is licensed under **GPL-3.0**. A deployed site distributes the engine's files to visitors, so follow that licence: keep its notice and make the corresponding source available (the links above). The full text is in `node_modules/stockfish/Copying.txt`. If you plan to release this project under other terms, check how the GPL applies to you first.

The single-threaded build runs in a Web Worker and needs no `SharedArrayBuffer`, so no COOP or COEP headers are required.

## Rules

Based on the FIDE Laws of Chess:

- All piece moves, check, checkmate and stalemate.
- Castling (both sides, with every restriction), en passant, and promotion to queen, rook, bishop or knight.
- Threefold repetition and the fifty-move rule can be claimed, including by declaring the move that earns the claim.
- Fivefold repetition and the seventy-five move rule end the game automatically.
- Draw for insufficient material, draw by agreement, and resignation (a draw if the opponent has no possible way to checkmate).
- Moves are recorded in standard algebraic notation.

Not covered:

- Dead positions are detected from material only. Rare locked pawn walls where neither side can ever mate are not detected.
- Tournament procedure: tournament clock rules, touch-move, illegal-move penalties and arbiter rules. **Take back** is a casual-play convenience.
- Reviews and the analysis board are not saved when the page is reloaded (see [Saved games](#saved-games) for what is).
- PGN import covers standard chess, including games that start from a set position. Only the main line is read.

## Layout

| File | Contents |
| --- | --- |
| `src/engine.js` | Rules and notation (SAN, FEN, UCI, PGN), with no graphics or network code |
| `src/pieces.js` | Gothic piece models |
| `src/scene.js` | Lighting, camera, board squares, candle stands, highlights, best-move arrow |
| `src/cathedral.js`, `src/frame.js`, `src/textures.js` | The building, the stone board surround, procedural textures |
| `src/stoneMaterial.js` | The cathedral's plain cracked stone and its light |
| `src/ruin.js`, `src/ruinPlan.js`, `src/skyDome.js` | How stonework breaks, what has fallen, and the sky behind it |
| `src/lamps.js`, `src/lampPlan.js`, `src/lightBake.js` | The torches, lanterns and fire bowls, where they hang, and the stored light |
| `src/pillar.js`, `src/pillarShape.js` | The rock pillar, its outline and where captured pieces stand |
| `src/abyssFog.js`, `src/abyssAir.js` | The darkness below the board and the specks of dust in it |
| `src/candelabrum.js`, `src/candles.js` | The wrought-iron stands and their used candles |
| `src/boardView.js` | The pieces on screen: moves, take-backs, the graveyard |
| `src/effects/` | Flames, fracture, dissolve and shatter effects, animation timeline, knight arrow outline |
| `src/audio.js`, `src/music.js` | Synthesised sound effects and reverb; background music |
| `src/quality.js` | Frame-time check that lowers detail on slow machines |
| `src/renderBudget.js` | The pixel cap and when shadows are redrawn |
| `src/pick.js` | Which piece the pointer is over, found cheaply |
| `src/brokenRose.js`, `src/roseShape.js` | The broken east window, its glass and the moonlight through it |
| `src/brokenGlass.js`, `src/nightSky.js` | The other broken windows, and the sky and moon |
| `src/pieceMarble.js` | The marble finish of the pieces |
| `src/main.js` | Input, animation, the menus and in-game buttons |
| `src/reviewMode.js` | Review mode: stepping, ratings, eval bar, commentary |
| `src/importDialog.js` | Import by username |
| `src/onlineMode.js`, `src/online/` | Online play: the lobby, the match on the board, keeping it in step with the server, and room codes |
| `server/rooms.js`, `server/roomRoutes.js` | The rooms, their rules, clocks, lobby and onlookers, and the HTTP and event-stream endpoint |
| `src/matches.js`, `src/matchesDialog.js` | Past matches: keeping them, and the list behind **Review** |
| `scripts/` | Finding training puzzles and building their list |
| `src/pgn.js` | Matches to and from PGN |
| `src/openings.js` | Opening names |
| `src/looks.js` | Piece and board sets, and graphics settings |
| `src/online/names.js` | Which nicknames are allowed |
| `server/serve.js` | The server for `npm start`: the built game and every endpoint |
| `src/clock.js`, `src/savedGame.js`, `src/storage.js` | Chess clocks, the saved game, and keeping things in the browser |
| `src/puzzleMode.js`, `src/puzzles/` | Puzzles: the screen, which moments are used, and judging a move |
| `src/computer/`, `src/playDialog.js` | The computer opponent: its levels, asking Stockfish, when it moves, and the choices behind **Play** |
| `src/showcase.js`, `src/famousMoments.js` | The famous moments behind the starting page |
| `src/analysisMode.js`, `src/analysis/study.js`, `src/analysis/liveEngine.js`, `src/analysis/judge.js` | The analysis board, its positions and move tree, and the engine that follows it |
| `src/analysis/` | Stockfish wrapper, review pass, scoring math, key moments, commentary |
| `src/analysis/narrator.js`, `phrasebook.js` | Commentary written without AI: the checks, then the wording |
| `src/analysis/grounding.js` | Facts given to the AI model, and checks on its replies |
| `api/` | Server endpoints (Vercel functions, also mounted by the Vite dev and preview servers) |
| `server/http.js` | Helpers shared by the endpoints |
| `test/` | Rules, notation, analysis, endpoint, effect and audio tests; `fixtures/` holds a real public game from the Published-Data API |
