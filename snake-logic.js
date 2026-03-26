(function (root, factory) {
  const exported = factory();

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }

  root.SnakeLogic = exported;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  const DIRECTIONS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };

  const OPPOSITES = {
    up: "down",
    down: "up",
    left: "right",
    right: "left",
  };

  function createGame(options = {}) {
    const cols = Number(options.cols || 12);
    const rows = Number(options.rows || 12);
    const rng = typeof options.rng === "function" ? options.rng : Math.random;
    const initialSnake = options.initialSnake || defaultSnake(cols, rows);
    const direction = options.direction || "right";
    const wallCount = Number.isInteger(options.wallCount) ? options.wallCount : 8;
    const ghostCount = Number.isInteger(options.ghostCount) ? options.ghostCount : 3;
    const walls = options.walls || spawnEntities({ cols, rows, occupied: initialSnake, count: wallCount, rng });
    const ghostUnsafeCells = getGhostUnsafeCells(initialSnake[0], cols, rows);
    const ghosts =
      options.ghosts ||
      spawnEntities({
        cols,
        rows,
        occupied: [...initialSnake, ...walls, ...ghostUnsafeCells],
        count: ghostCount,
        rng,
      });
    const food = options.food || spawnFood({ cols, rows, snake: initialSnake, walls, ghosts, rng });

    return {
      cols,
      rows,
      snake: cloneSnake(initialSnake),
      direction,
      food,
      walls: cloneSnake(walls),
      ghosts: cloneSnake(ghosts),
      score: Number(options.score || 0),
      gameOver: false,
      won: !food,
    };
  }

  function stepGame(state, requestedDirection, rng = Math.random) {
    if (state.gameOver || state.won) {
      return cloneState(state);
    }

    const direction = resolveDirection(state.direction, requestedDirection);
    const movement = DIRECTIONS[direction];
    const head = state.snake[0];
    const nextHead = {
      x: head.x + movement.x,
      y: head.y + movement.y,
    };
    const ateFood = positionsEqual(nextHead, state.food);
    const collisionBody = ateFood ? state.snake : state.snake.slice(0, -1);

    if (state.ghosts.some((ghost) => positionsEqual(ghost, nextHead)) || collisionBody.some((segment) => positionsEqual(segment, nextHead))) {
      return {
        ...cloneState(state),
        direction,
        gameOver: true,
      };
    }

    if (isOutsideBoard(nextHead, state.cols, state.rows) || state.walls.some((wall) => positionsEqual(wall, nextHead))) {
      return {
        ...cloneState(state),
        direction,
      };
    }

    const nextSnake = [nextHead, ...state.snake];
    if (!ateFood) {
      nextSnake.pop();
    }

    const nextGhosts = ateFood
      ? spawnEntities({
          cols: state.cols,
          rows: state.rows,
          occupied: [...nextSnake, ...state.walls, ...getGhostUnsafeCells(nextSnake[0], state.cols, state.rows)],
          count: state.ghosts.length,
          rng,
        })
      : state.ghosts;
    const nextFood = ateFood
      ? spawnFood({
          cols: state.cols,
          rows: state.rows,
          snake: nextSnake,
          walls: state.walls,
          ghosts: nextGhosts,
          rng,
        })
      : state.food;

    return {
      ...cloneState(state),
      snake: nextSnake,
      direction,
      food: nextFood,
      ghosts: cloneSnake(nextGhosts),
      score: ateFood ? state.score + 1 : state.score,
      won: ateFood && !nextFood,
    };
  }

  function resolveDirection(currentDirection, requestedDirection) {
    if (!requestedDirection || !DIRECTIONS[requestedDirection]) {
      return currentDirection;
    }

    return OPPOSITES[currentDirection] === requestedDirection ? currentDirection : requestedDirection;
  }

  function spawnFood({ cols, rows, snake, walls = [], ghosts = [], rng = Math.random }) {
    return randomEmptyCell({
      cols,
      rows,
      occupied: [...snake, ...walls, ...ghosts],
      rng,
    });
  }

  function spawnEntities({ cols, rows, occupied = [], count, rng = Math.random }) {
    const placed = [];

    while (placed.length < count) {
      const next = randomEmptyCell({
        cols,
        rows,
        occupied: [...occupied, ...placed],
        rng,
      });

      if (!next) {
        break;
      }

      placed.push(next);
    }

    return placed;
  }

  function randomEmptyCell({ cols, rows, occupied = [], rng = Math.random }) {
    const blocked = new Set(occupied.map((item) => `${item.x},${item.y}`));
    const candidates = [];

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (!blocked.has(`${x},${y}`)) {
          candidates.push({ x, y });
        }
      }
    }

    if (!candidates.length) {
      return null;
    }

    const index = Math.floor(rng() * candidates.length);
    return candidates[Math.max(0, Math.min(index, candidates.length - 1))];
  }

  function getGhostUnsafeCells(head, cols, rows) {
    if (!head) {
      return [];
    }

    const cells = [
      head,
      { x: head.x + 1, y: head.y },
      { x: head.x - 1, y: head.y },
      { x: head.x, y: head.y + 1 },
      { x: head.x, y: head.y - 1 },
    ];

    return cells.filter((cell) => !isOutsideBoard(cell, cols, rows));
  }

  function isOutsideBoard(position, cols, rows) {
    return position.x < 0 || position.y < 0 || position.x >= cols || position.y >= rows;
  }

  function wrapPosition(position, cols, rows) {
    return {
      x: (position.x + cols) % cols,
      y: (position.y + rows) % rows,
    };
  }

  function positionsEqual(left, right) {
    return Boolean(left) && Boolean(right) && left.x === right.x && left.y === right.y;
  }

  function cloneState(state) {
    return {
      ...state,
      snake: cloneSnake(state.snake),
      food: state.food ? { ...state.food } : null,
      walls: cloneSnake(state.walls),
      ghosts: cloneSnake(state.ghosts),
    };
  }

  function cloneSnake(snake) {
    return snake.map((segment) => ({ ...segment }));
  }

  function defaultSnake(cols, rows) {
    const centerX = Math.floor(cols / 2);
    const centerY = Math.floor(rows / 2);

    return [
      { x: centerX, y: centerY },
      { x: centerX - 1, y: centerY },
      { x: centerX - 2, y: centerY },
    ];
  }

  return {
    DIRECTIONS,
    createGame,
    resolveDirection,
    spawnEntities,
    spawnFood,
    stepGame,
    getGhostUnsafeCells,
    isOutsideBoard,
    wrapPosition,
  };
});
