export type CheckersColor = 'w' | 'b';
export type CheckersDifficulty = 'APPRENTICE' | 'SCHOLAR' | 'GRANDMASTER';

export interface CheckersPiece {
  color: CheckersColor;
  king: boolean;
}

export interface CheckersMoveInput {
  from: number;
  to: number;
  captures: number[];
}

export interface CheckersMoveRecord {
  from: number;
  to: number;
  captures: number[];
  promoted: boolean;
  notation: string;
}

export interface CheckersState {
  board: Array<CheckersPiece | null>;
  turn: CheckersColor;
  activeChainSquare: number | null;
  status: 'ACTIVE' | 'WIN' | 'DRAW';
  winner: CheckersColor | 'draw' | null;
  movesSinceCapture: number;
  history: CheckersMoveRecord[];
}

export function squareCoordName(idx: number): string {
  const row = Math.floor(idx / 8);
  const col = idx % 8;
  return `${'abcdefgh'[col]}${8 - row}`;
}

export function isDarkPlayableSquare(row: number, col: number): boolean {
  return (row + col) % 2 === 1;
}

export function createInitialCheckersState(): CheckersState {
  const board: Array<CheckersPiece | null> = Array(64).fill(null);
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if (!isDarkPlayableSquare(row, col)) continue;
      if (row < 3) {
        board[row * 8 + col] = { color: 'b', king: false };
      } else if (row >= 5) {
        board[row * 8 + col] = { color: 'w', king: false };
      }
    }
  }
  return {
    board,
    turn: 'w',
    activeChainSquare: null,
    status: 'ACTIVE',
    winner: null,
    movesSinceCapture: 0,
    history: [],
  };
}

function getDiagonalStepDirs(piece: CheckersPiece): Array<[number, number]> {
  if (piece.king) {
    return [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
  }
  return piece.color === 'w'
    ? [
        [-1, -1],
        [-1, 1],
      ]
    : [
        [1, -1],
        [1, 1],
      ];
}

function getCaptureMovesForSquare(
  board: Array<CheckersPiece | null>,
  idx: number,
  color: CheckersColor
): CheckersMoveInput[] {
  const piece = board[idx];
  if (!piece || piece.color !== color) return [];
  const row = Math.floor(idx / 8);
  const col = idx % 8;
  const moves: CheckersMoveInput[] = [];
  for (const [dr, dc] of getDiagonalStepDirs(piece)) {
    const midR = row + dr;
    const midC = col + dc;
    const landR = row + dr * 2;
    const landC = col + dc * 2;
    if (landR < 0 || landR >= 8 || landC < 0 || landC >= 8) continue;
    const midIdx = midR * 8 + midC;
    const landIdx = landR * 8 + landC;
    const midPiece = board[midIdx];
    if (midPiece && midPiece.color !== color && !board[landIdx]) {
      moves.push({ from: idx, to: landIdx, captures: [midIdx] });
    }
  }
  return moves;
}

function getSimpleMovesForSquare(
  board: Array<CheckersPiece | null>,
  idx: number,
  color: CheckersColor
): CheckersMoveInput[] {
  const piece = board[idx];
  if (!piece || piece.color !== color) return [];
  const row = Math.floor(idx / 8);
  const col = idx % 8;
  const moves: CheckersMoveInput[] = [];
  for (const [dr, dc] of getDiagonalStepDirs(piece)) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
    const nIdx = nr * 8 + nc;
    if (!board[nIdx]) {
      moves.push({ from: idx, to: nIdx, captures: [] });
    }
  }
  return moves;
}

export function getLegalCheckersMoves(state: CheckersState): CheckersMoveInput[] {
  if (state.status !== 'ACTIVE') return [];
  if (state.activeChainSquare !== null) {
    return getCaptureMovesForSquare(state.board, state.activeChainSquare, state.turn);
  }

  const allCaptures: CheckersMoveInput[] = [];
  for (let i = 0; i < 64; i += 1) {
    allCaptures.push(...getCaptureMovesForSquare(state.board, i, state.turn));
  }
  if (allCaptures.length > 0) return allCaptures;

  const allSimple: CheckersMoveInput[] = [];
  for (let i = 0; i < 64; i += 1) {
    allSimple.push(...getSimpleMovesForSquare(state.board, i, state.turn));
  }
  return allSimple;
}

export function getLegalCheckersMovesForSquare(
  state: CheckersState,
  squareIdx: number
): CheckersMoveInput[] {
  return getLegalCheckersMoves(state).filter((m) => m.from === squareIdx);
}

export function applyCheckersMove(
  state: CheckersState,
  input: { from: number; to: number }
): CheckersState | null {
  if (state.status !== 'ACTIVE') return null;
  const legal = getLegalCheckersMoves(state).find(
    (m) => m.from === input.from && m.to === input.to
  );
  if (!legal) return null;

  const nextBoard = state.board.map((p) => (p ? { ...p } : null));
  const moving = nextBoard[legal.from];
  if (!moving) return null;

  nextBoard[legal.from] = null;
  for (const capIdx of legal.captures) {
    nextBoard[capIdx] = null;
  }

  const destRow = Math.floor(legal.to / 8);
  const justPromoted =
    !moving.king &&
    ((moving.color === 'w' && destRow === 0) || (moving.color === 'b' && destRow === 7));
  nextBoard[legal.to] = {
    color: moving.color,
    king: moving.king || justPromoted,
  };

  // Multi-jump check (if captured & did not just promote, or allow continued capture if more captures exist from landing square)
  let nextChainSquare: number | null = null;
  if (legal.captures.length > 0 && !justPromoted) {
    const followUps = getCaptureMovesForSquare(nextBoard, legal.to, state.turn);
    if (followUps.length > 0) {
      nextChainSquare = legal.to;
    }
  }

  const nextTurn: CheckersColor = nextChainSquare !== null ? state.turn : state.turn === 'w' ? 'b' : 'w';
  const movesSinceCap = legal.captures.length > 0 ? 0 : state.movesSinceCapture + 1;

  const record: CheckersMoveRecord = {
    from: legal.from,
    to: legal.to,
    captures: legal.captures,
    promoted: justPromoted,
    notation: `${squareCoordName(legal.from)}${legal.captures.length > 0 ? 'x' : '-'}${squareCoordName(legal.to)}`,
  };

  const candidateState: CheckersState = {
    board: nextBoard,
    turn: nextTurn,
    activeChainSquare: nextChainSquare,
    status: 'ACTIVE',
    winner: null,
    movesSinceCapture: movesSinceCap,
    history: [...state.history, record].slice(-160),
  };

  if (movesSinceCap >= 50) {
    return {
      ...candidateState,
      status: 'DRAW',
      winner: 'draw',
    };
  }

  const opponentMoves = getLegalCheckersMoves(candidateState);
  if (opponentMoves.length === 0) {
    return {
      ...candidateState,
      status: 'WIN',
      winner: state.turn,
    };
  }

  return candidateState;
}

function evaluateCheckersBoard(board: Array<CheckersPiece | null>, perspective: CheckersColor): number {
  let score = 0;
  for (let i = 0; i < 64; i += 1) {
    const p = board[i];
    if (!p) continue;
    const row = Math.floor(i / 8);
    const col = i % 8;
    const centerBonus = (col >= 2 && col <= 5 ? 6 : 0) + (row >= 2 && row <= 5 ? 4 : 0);
    const advance = p.color === 'w' ? 7 - row : row;
    const val = (p.king ? 185 : 100) + centerBonus + (p.king ? 0 : advance * 4);
    score += p.color === perspective ? val : -val;
  }
  return score;
}

function checkersMinimax(
  state: CheckersState,
  depth: number,
  alpha: number,
  beta: number,
  perspective: CheckersColor
): number {
  if (state.status === 'WIN') {
    return state.winner === perspective ? 10_000 + depth : -10_000 - depth;
  }
  if (state.status === 'DRAW' || depth <= 0) {
    return evaluateCheckersBoard(state.board, perspective);
  }
  const legal = getLegalCheckersMoves(state);
  const maximizing = state.turn === perspective;
  let best = maximizing ? -Infinity : Infinity;

  for (const mv of legal) {
    const child = applyCheckersMove(state, mv);
    if (!child) continue;
    const nextDepth = child.turn === state.turn ? depth : depth - 1;
    const val = checkersMinimax(child, nextDepth, alpha, beta, perspective);
    if (maximizing) {
      if (val > best) best = val;
      if (val > alpha) alpha = val;
    } else {
      if (val < best) best = val;
      if (val < beta) beta = val;
    }
    if (beta <= alpha) break;
  }
  return best;
}

export function chooseBestCheckersAiMove(
  state: CheckersState,
  difficulty: CheckersDifficulty
): CheckersMoveInput | null {
  const legal = getLegalCheckersMoves(state);
  if (legal.length === 0) return null;
  if (difficulty === 'APPRENTICE' && legal.length > 1) {
    const caps = legal.filter((m) => m.captures.length > 0);
    const pool = caps.length > 0 ? caps : legal;
    return pool[Math.floor(Math.random() * pool.length)];
  }
  const depth = difficulty === 'GRANDMASTER' ? 5 : 3;
  const aiColor = state.turn;
  let bestMove = legal[0];
  let bestVal = -Infinity;
  for (const mv of legal) {
    const next = applyCheckersMove(state, mv);
    if (!next) continue;
    const val = checkersMinimax(
      next,
      next.turn === aiColor ? depth : depth - 1,
      -Infinity,
      Infinity,
      aiColor
    );
    if (val > bestVal) {
      bestVal = val;
      bestMove = mv;
    }
  }
  return bestMove;
}
