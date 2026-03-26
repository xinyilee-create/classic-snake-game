const GRID_SIZE = 12;
const TICK_MS = 140;
const PLAYER_STORAGE_KEY = "snakePlayerNameV2";
const LOCAL_PLAYERS_STORAGE_KEY = "snakeLocalPlayersV2";

const state = {
  player: null,
  game: null,
  queuedDirection: null,
  timerId: null,
  isPaused: false,
  lifeSubmitted: false,
  currentStep: "register",
  runtimeMode: "server",
  teleportGhostKeys: new Set(),
  touchStart: null,
  pizzaFlashTimerId: null,
  ghostFlashTimerId: null,
};

const refs = {
  registerPage: document.querySelector("#registerPage"),
  gamePage: document.querySelector("#gamePage"),
  leaderboardPage: document.querySelector("#leaderboardPage"),
  stepRegister: document.querySelector("#stepRegister"),
  stepGame: document.querySelector("#stepGame"),
  stepLeaderboard: document.querySelector("#stepLeaderboard"),
  playerName: document.querySelector("#playerName"),
  startButton: document.querySelector("#startButton"),
  registerStatus: document.querySelector("#registerStatus"),
  boardWrap: document.querySelector(".snake-board-wrap"),
  board: document.querySelector("#snakeBoard"),
  player: document.querySelector("#playerValue"),
  score: document.querySelector("#scoreValue"),
  totalScore: document.querySelector("#totalScoreValue"),
  lives: document.querySelector("#livesValue"),
  snakeStatus: document.querySelector("#snakeStatus"),
  restartButton: document.querySelector("#restartButton"),
  pauseButton: document.querySelector("#pauseButton"),
  leaderboardList: document.querySelector("#leaderboardList"),
  leaderboardStatus: document.querySelector("#leaderboardStatus"),
  playAgainButton: document.querySelector("#playAgainButton"),
  changePlayerButton: document.querySelector("#changePlayerButton"),
};

refs.startButton.addEventListener("click", registerPlayer);
refs.playerName.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    registerPlayer();
  }
});
refs.restartButton.addEventListener("click", restartLife);
refs.pauseButton.addEventListener("click", togglePause);
refs.playAgainButton.addEventListener("click", playAgain);
refs.changePlayerButton.addEventListener("click", changePlayer);
refs.board.addEventListener("touchstart", handleTouchStart, { passive: true });
refs.board.addEventListener("touchend", handleTouchEnd, { passive: true });

window.addEventListener("keydown", handleKeydown);
window.addEventListener("blur", () => {
  if (state.currentStep === "game" && state.player && state.game && !state.game.gameOver && !state.game.won) {
    pauseGame();
  }
});

boot();

async function boot() {
  buildBoard();
  sessionStorage.removeItem("snakePlayerName");
  localStorage.removeItem("snakeLocalPlayers");

  const rememberedName = sessionStorage.getItem(PLAYER_STORAGE_KEY);
  if (rememberedName) {
    refs.playerName.value = rememberedName;

  try {
    const data = await apiRequest(`/api/player?name=${encodeURIComponent(rememberedName)}`);
    state.player = data.player;
    state.runtimeMode = data.mode || state.runtimeMode;

    if (state.player.livesLeft > 0) {
      startGameStep();
      return;
      }

      await showLeaderboardStep();
      return;
    } catch (error) {
      sessionStorage.removeItem(PLAYER_STORAGE_KEY);
    }
  }

  showStep("register");
}

function showStep(step) {
  state.currentStep = step;
  refs.registerPage.classList.toggle("is-hidden", step !== "register");
  refs.gamePage.classList.toggle("is-hidden", step !== "game");
  refs.leaderboardPage.classList.toggle("is-hidden", step !== "leaderboard");
  refs.stepRegister.classList.toggle("is-active", step === "register");
  refs.stepGame.classList.toggle("is-active", step === "game");
  refs.stepLeaderboard.classList.toggle("is-active", step === "leaderboard");
}

async function registerPlayer() {
  const name = refs.playerName.value.trim();
  if (!name) {
    refs.registerStatus.textContent = "Please enter your name before starting.";
    refs.playerName.focus();
    return;
  }

  refs.startButton.disabled = true;
  refs.registerStatus.textContent = "Checking you in...";

  try {
    const data = await apiRequest("/api/register", {
      method: "POST",
      body: JSON.stringify({ name }),
    });

    sessionStorage.setItem(PLAYER_STORAGE_KEY, data.player.name);
    state.player = data.player;
    state.runtimeMode = data.mode || state.runtimeMode;
    refs.startButton.disabled = false;
    startGameStep();
  } catch (error) {
    refs.registerStatus.textContent = error.message || "Check-in failed. Please try again in a moment.";
    refs.startButton.disabled = false;
  }
}

function startGameStep() {
  state.game = createNewGame();
  state.queuedDirection = null;
  state.isPaused = false;
  refs.pauseButton.textContent = "Pause";
  render();
  showStep("game");
  startLoop();
}

function createNewGame() {
  state.lifeSubmitted = false;
  return window.SnakeLogic.createGame({
    cols: GRID_SIZE,
    rows: GRID_SIZE,
    wallCount: 8,
    ghostCount: 3,
  });
}

function buildBoard() {
  refs.board.style.setProperty("--grid-size", String(GRID_SIZE));
  refs.board.innerHTML = "";

  for (let index = 0; index < GRID_SIZE * GRID_SIZE; index += 1) {
    const cell = document.createElement("div");
    cell.className = "snake-cell";
    refs.board.appendChild(cell);
  }
}

function startLoop() {
  stopLoop();
  state.timerId = window.setInterval(tick, TICK_MS);
}

function stopLoop() {
  if (state.timerId) {
    window.clearInterval(state.timerId);
    state.timerId = null;
  }
}

async function tick() {
  if (state.currentStep !== "game" || state.isPaused || state.game.gameOver || state.game.won) {
    return;
  }

  const previousGame = state.game;
  state.game = window.SnakeLogic.stepGame(state.game, state.queuedDirection);
  state.queuedDirection = null;
  if (state.game.score > previousGame.score) {
    triggerPizzaEffects(previousGame, state.game);
  }
  render();

  if (state.game.gameOver || state.game.won) {
    stopLoop();
    await finishLife();
  }
}

function handleTouchStart(event) {
  if (state.currentStep !== "game" || !event.changedTouches.length) {
    return;
  }

  const touch = event.changedTouches[0];
  state.touchStart = {
    x: touch.clientX,
    y: touch.clientY,
  };
}

function handleTouchEnd(event) {
  if (state.currentStep !== "game" || !state.touchStart || !event.changedTouches.length) {
    return;
  }

  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - state.touchStart.x;
  const deltaY = touch.clientY - state.touchStart.y;
  state.touchStart = null;

  if (Math.abs(deltaX) < 24 && Math.abs(deltaY) < 24) {
    return;
  }

  if (Math.abs(deltaX) > Math.abs(deltaY)) {
    queueDirection(deltaX > 0 ? "right" : "left");
    return;
  }

  queueDirection(deltaY > 0 ? "down" : "up");
}

function queueDirection(direction) {
  if (state.currentStep !== "game" || !state.game || state.game.gameOver || state.game.won) {
    return;
  }

  if (state.isPaused) {
    resumeGame();
  }

  state.queuedDirection = direction;
}

function handleKeydown(event) {
  if (state.currentStep !== "game") {
    return;
  }

  const direction = mapKeyToDirection(event.key);
  if (!direction) {
    if (event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      togglePause();
    }
    return;
  }

  event.preventDefault();
  queueDirection(direction);
}

function mapKeyToDirection(key) {
  const normalizedKey = String(key).toLowerCase();
  const lookup = {
    arrowup: "up",
    w: "up",
    arrowdown: "down",
    s: "down",
    arrowleft: "left",
    a: "left",
    arrowright: "right",
    d: "right",
  };

  return lookup[normalizedKey] || null;
}

function restartLife() {
  if (state.currentStep !== "game") {
    return;
  }

  if (!state.player || state.player.livesLeft <= 0) {
    showLeaderboardStep();
    return;
  }

  if (!state.lifeSubmitted) {
    refs.snakeStatus.textContent = "Finish the current life before starting the next one.";
    return;
  }

  startGameStep();
}

function togglePause() {
  if (state.currentStep !== "game" || !state.game || state.game.gameOver || state.game.won) {
    return;
  }

  if (state.isPaused) {
    resumeGame();
    return;
  }

  pauseGame();
}

function pauseGame() {
  state.isPaused = true;
  refs.pauseButton.textContent = "Resume";
  renderStatus();
}

function resumeGame() {
  state.isPaused = false;
  refs.pauseButton.textContent = "Pause";
  renderStatus();
}

function render() {
  if (!state.game) {
    return;
  }

  renderBoard();
  refs.player.textContent = state.player ? state.player.name : "-";
  refs.score.textContent = String(state.game.score);
  refs.totalScore.textContent = String(state.player ? state.player.totalScore : 0);
  refs.lives.textContent = String(state.player ? state.player.livesLeft : 0);
  renderStatus();
}

function renderBoard() {
  const cells = refs.board.children;
  const snakePositions = new Set(state.game.snake.map(toKey));
  const walls = new Set(state.game.walls.map(toKey));
  const ghosts = new Set(state.game.ghosts.map(toKey));
  const head = state.game.snake[0];

  for (let y = 0; y < state.game.rows; y += 1) {
    for (let x = 0; x < state.game.cols; x += 1) {
      const cell = cells[y * state.game.cols + x];
      const key = `${x},${y}`;

      cell.className = "snake-cell";
      cell.textContent = "";
      cell.removeAttribute("data-direction");
      cell.removeAttribute("data-part");
      cell.removeAttribute("data-turn");

      if (walls.has(key)) {
        cell.classList.add("is-wall");
      }

      if (ghosts.has(key)) {
        cell.classList.add("is-ghost");
        cell.textContent = "👻";
        if (state.teleportGhostKeys.has(key)) {
          cell.classList.add("is-teleport");
        }
      }

      if (state.game.food && key === toKey(state.game.food)) {
        cell.classList.add("is-food");
        cell.textContent = "🍕";
      }

      if (snakePositions.has(key)) {
        const segmentIndex = state.game.snake.findIndex((segment) => segment.x === x && segment.y === y);
        renderSnakeCell(cell, segmentIndex);
      }

      if (head.x === x && head.y === y) {
        cell.dataset.direction = state.game.direction;
      }
    }
  }
}

function triggerPizzaEffects(previousGame, nextGame) {
  const previousGhostKeys = new Set(previousGame.ghosts.map(toKey));
  state.teleportGhostKeys = new Set(
    nextGame.ghosts
      .map(toKey)
      .filter((key) => !previousGhostKeys.has(key))
  );

  playPizzaSound();

  refs.boardWrap.classList.remove("is-pizza-flash");
  void refs.boardWrap.offsetWidth;
  refs.boardWrap.classList.add("is-pizza-flash");

  window.clearTimeout(state.pizzaFlashTimerId);
  state.pizzaFlashTimerId = window.setTimeout(() => {
    refs.boardWrap.classList.remove("is-pizza-flash");
  }, 280);

  window.clearTimeout(state.ghostFlashTimerId);
  state.ghostFlashTimerId = window.setTimeout(() => {
    state.teleportGhostKeys = new Set();
    render();
  }, 320);
}

function playPizzaSound() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    return;
  }

  const audio = new AudioContextClass();
  let cursor = audio.currentTime;
  const notes = [
    [740, 0.05],
    [920, 0.06],
    [1180, 0.08],
  ];

  notes.forEach(([frequency, duration]) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();

    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(frequency, cursor);
    gain.gain.setValueAtTime(0.0001, cursor);
    gain.gain.exponentialRampToValueAtTime(0.05, cursor + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, cursor + duration);

    oscillator.connect(gain);
    gain.connect(audio.destination);

    oscillator.start(cursor);
    oscillator.stop(cursor + duration);
    cursor += duration;
  });

  window.setTimeout(() => {
    if (audio.state !== "closed") {
      audio.close().catch(() => {});
    }
  }, 500);
}

function renderSnakeCell(cell, segmentIndex) {
  const segment = state.game.snake[segmentIndex];
  const previous = state.game.snake[segmentIndex - 1] || null;
  const next = state.game.snake[segmentIndex + 1] || null;

  cell.classList.add("is-snake");

  if (segmentIndex === 0) {
    cell.classList.add("is-head");
    cell.innerHTML = '<span class="snake-eye left"></span><span class="snake-eye right"></span><span class="snake-tongue"></span>';
    return;
  }

  if (!next) {
    cell.dataset.part = "tail";
    cell.dataset.direction = directionBetween(segment, previous);
    return;
  }

  const fromPrevious = directionBetween(segment, previous);
  const toNext = directionBetween(next, segment);

  if (fromPrevious === toNext) {
    cell.dataset.part = "body";
    cell.dataset.direction = fromPrevious;
    return;
  }

  cell.dataset.part = "turn";
  cell.dataset.turn = [fromPrevious, toNext].sort().join("-");
}

function directionBetween(from, to) {
  if (!from || !to) {
    return "right";
  }

  const dx = to.x - from.x;
  const dy = to.y - from.y;

  if (dx === 1) {
    return "right";
  }
  if (dx === -1) {
    return "left";
  }
  if (dy === 1) {
    return "down";
  }
  return "up";
}

async function finishLife() {
  if (state.lifeSubmitted) {
    return;
  }

  state.lifeSubmitted = true;
  refs.snakeStatus.textContent = "Saving your result...";

  try {
    const data = await apiRequest("/api/finish-life", {
      method: "POST",
      body: JSON.stringify({
        name: state.player.name,
        score: state.game.score,
      }),
    });

    state.player = data.player;
    state.runtimeMode = data.mode || state.runtimeMode;
    render();

    if (state.player.livesLeft <= 0) {
      refs.snakeStatus.textContent = "All 3 lives used. Opening leaderboard...";
      window.setTimeout(() => {
        showLeaderboardStep();
      }, 700);
      return;
    }

    refs.snakeStatus.textContent =
      state.game.won
        ? `Life cleared. ${state.player.livesLeft} lives left. Press Restart Life for the next round.`
        : `Life lost. ${state.player.livesLeft} lives left. Press Restart Life to continue.`;
  } catch (error) {
    state.lifeSubmitted = false;
    refs.snakeStatus.textContent = "Could not save this life. Please try again.";
  }
}

async function showLeaderboardStep() {
  stopLoop();
  showStep("leaderboard");
  refs.leaderboardStatus.textContent = "Loading rankings...";

  try {
    const data = await apiRequest("/api/leaderboard");
    state.runtimeMode = data.mode || state.runtimeMode;
    renderLeaderboard(data.leaderboard || []);
    refs.leaderboardStatus.textContent = "Shared total ranking across all players and all 3 lives.";
  } catch (error) {
    refs.leaderboardStatus.textContent = error.message || "Could not load the leaderboard right now.";
  }
}

function renderLeaderboard(leaderboard) {
  refs.leaderboardList.innerHTML = "";

  if (!leaderboard.length) {
    refs.leaderboardList.innerHTML = "<li>No scores yet. Be the first player to check in.</li>";
    return;
  }

  leaderboard.forEach((entry, index) => {
    const crown = index < 3 ? " 👑" : "";
    const item = document.createElement("li");
    item.innerHTML = `
      <div class="leaderboard-row">
        <strong>${escapeHtml(entry.name)}${crown}</strong>
        <span>${entry.totalScore} pts</span>
      </div>
      <div class="leaderboard-meta">
        <span>Best: ${entry.bestScore}</span>
        <span>Lives Left: ${entry.livesLeft}</span>
      </div>
    `;
    refs.leaderboardList.appendChild(item);
  });
}

function playAgain() {
  if (state.player && state.player.livesLeft > 0) {
    startGameStep();
    return;
  }

  refs.leaderboardStatus.textContent = "No lives left for this player. Choose Change Player to start over.";
}

function changePlayer() {
  stopLoop();
  sessionStorage.removeItem(PLAYER_STORAGE_KEY);
  state.player = null;
  state.game = null;
  state.queuedDirection = null;
  state.isPaused = false;
  state.lifeSubmitted = false;
  refs.playerName.value = "";
  refs.registerStatus.textContent = "Check in with your name first. You will have 3 lives total.";
  showStep("register");
}

function renderStatus() {
  if (!state.player || !state.game) {
    return;
  }

  if (state.game.won) {
    refs.snakeStatus.textContent = "Board cleared. Saving this life now...";
    return;
  }

  if (state.game.gameOver) {
    refs.snakeStatus.textContent = "Life over. Saving your score now...";
    return;
  }

  if (state.isPaused) {
    refs.snakeStatus.textContent = "Paused. Press Space or Resume when you're ready.";
    return;
  }

  refs.snakeStatus.textContent = "Eat pizza, dodge ghosts, and avoid trapping yourself. Walls and edges only block movement.";
}

function toKey(position) {
  return `${position.x},${position.y}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function apiRequest(url, options = {}) {
  try {
    const response = await fetch(url, {
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      ...options,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || `Request failed: ${response.status}`);
    }

    return response.json();
  } catch (error) {
    const fallback = handleLocalApiFallback(url, options);
    if (fallback) {
      state.runtimeMode = "browser";
      return fallback;
    }

    if (error instanceof Error) {
      throw error;
    }

    throw new Error("Request failed");
  }
}

function handleLocalApiFallback(url, options = {}) {
  const requestUrl = new URL(url, window.location.origin);
  const method = String(options.method || "GET").toUpperCase();
  const body = parseBody(options.body);
  const players = readLocalPlayers();

  if (requestUrl.pathname === "/api/register" && method === "POST") {
    const name = String(body?.name || "").trim();
    if (!name) {
      throw new Error("Please enter your name before starting.");
    }

    if (!players[name]) {
      const now = new Date().toISOString();
      players[name] = {
        id: Date.now(),
        name,
        totalScore: 0,
        bestScore: 0,
        livesUsed: 0,
        livesLeft: 3,
        registeredAt: now,
        updatedAt: now,
      };
      writeLocalPlayers(players);
    }

    return { player: players[name], maxLives: 3, mode: "browser" };
  }

  if (requestUrl.pathname === "/api/player" && method === "GET") {
    const name = String(requestUrl.searchParams.get("name") || "").trim();
    const player = players[name];
    if (!player) {
      throw new Error("Player not found. Please check in again.");
    }

    return { player, maxLives: 3, mode: "browser" };
  }

  if (requestUrl.pathname === "/api/finish-life" && method === "POST") {
    const name = String(body?.name || "").trim();
    const score = Math.max(0, Number(body?.score || 0));
    const player = players[name];

    if (!player) {
      throw new Error("Player not found. Please check in again.");
    }

    if (player.livesUsed >= 3) {
      throw new Error("No lives left for this player.");
    }

    player.livesUsed += 1;
    player.livesLeft = Math.max(0, 3 - player.livesUsed);
    player.totalScore += Math.floor(score);
    player.bestScore = Math.max(player.bestScore, Math.floor(score));
    player.updatedAt = new Date().toISOString();
    players[name] = player;
    writeLocalPlayers(players);

    return {
      player,
      leaderboard: buildLocalLeaderboard(players),
      maxLives: 3,
      mode: "browser",
    };
  }

  if (requestUrl.pathname === "/api/leaderboard" && method === "GET") {
    return {
      leaderboard: buildLocalLeaderboard(players),
      maxLives: 3,
      mode: "browser",
    };
  }

  return null;
}

function parseBody(body) {
  if (!body) {
    return {};
  }

  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch (_error) {
      return {};
    }
  }

  return body;
}

function readLocalPlayers() {
  try {
    const raw = localStorage.getItem(LOCAL_PLAYERS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_error) {
    return {};
  }
}

function writeLocalPlayers(players) {
  localStorage.setItem(LOCAL_PLAYERS_STORAGE_KEY, JSON.stringify(players));
}

function buildLocalLeaderboard(players) {
  return Object.values(players)
    .sort((left, right) => {
      return (
        right.totalScore - left.totalScore ||
        right.bestScore - left.bestScore ||
        String(left.updatedAt).localeCompare(String(right.updatedAt)) ||
        String(left.registeredAt).localeCompare(String(right.registeredAt)) ||
        left.name.localeCompare(right.name)
      );
    })
    .map((player, index) => ({
      rank: index + 1,
      ...player,
    }));
}
