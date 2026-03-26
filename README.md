# Classic Snake

Internal multiplayer Snake game with shared PostgreSQL leaderboard.

## Flow

- single page app at `/`
- step 1: enter player name and read the rules
- step 2: play the game with 3 shared lives
- step 3: show the total ranking, with crowns on the top 3

## Run

- `cd /Users/xinyi.lee/Documents/Playground/classic-snake-game`
- `npm start`
- open `http://localhost:3001`

## Modes

- no DB env vars: runs in local in-memory mode for quick testing
- with DB env vars and `pg` installed: runs with shared PostgreSQL leaderboard for the company

## Test

- `npm test`

## Shared DB Environment Variables

- `DB_HOST`
- `DB_PORT`
- `DB_NAME`
- `DB_USER`
- `DB_PASSWORD`

## Manual Check

- step 1: entering a name starts the flow and rules are visible before play
- step 2: only the game step is shown, with current player, score, total score, and lives left
- lives: each player has 3 lives total, and each finished life is saved once
- gameplay: pizza grows the snake, ghosts are fatal, and walls or board edges only block movement
- step 3: rankings are shared across players, the top 3 show crowns, and score ties are broken by earlier check-in time
- mobile: on-screen controls work on narrow/mobile layouts
