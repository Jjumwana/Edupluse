export type ChessColor = 'w' | 'b';
export type ChessPieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type ChessPromotionType = 'q' | 'r' | 'b' | 'n';
export type ChessDifficulty = 'APPRENTICE' | 'SCHOLAR' | 'GRANDMASTER';

export interface ChessPiece {
  type: ChessPieceType;
  color: ChessColor;
}

export interface CastlingRights {
  K: boolean;
  Q: boolean;
  k: boolean;
  q: boolean;
}

export type ChessGameStatus =
  | 'ACTIVE'
  | 'CHECKMATE'
  | 'STALEMATE'
  | 'DRAW_FIFTY'
  | 'DRAW_REPETITION'
  | 'DRAW_INSUFFICIENT';

export interface ChessMoveInput {
  from: string;
  to: string;
  promotion?: ChessPromotionType;
}

export interface ChessMoveRecord {
  from: string;
  to: string;
  san: string;
  piece: ChessPieceType;
  color: ChessColor;
  captured?: ChessPieceType;
  promotion?: ChessPromotionType;
  castle?: 'K' | 'Q';
  enPassant?: boolean;
}

export interface ChessState {
  board: Array<ChessPiece | null>;
  turn: ChessColor;
  castling: CastlingRights;
  enPassant: string | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  history: ChessMoveRecord[];
  capturedByWhite: ChessPieceType[];
  capturedByBlack: ChessPieceType[];
  positionCounts: Record<string, number>;
  status: ChessGameStatus;
  winner: ChessColor | 'draw' | null;
  inCheck: boolean;
}

interface InternalMove {
  fromIdx: number;
  toIdx: number;
  piece: ChessPieceType;
  color: ChessColor;
  captured?: ChessPieceType;
  promotion?: ChessPromotionType;
  castle?: 'K' | 'Q';
  enPassant?: boolean;
}

const FILES = 'abcdefgh';

export function squareName(idx: number): string {
  const file = idx % 8;
  const rank = 8 - Math.floor(idx / 8);
  return `${FILES[file]}${rank}`;
}

export function parseSquare(sq: string): number {
  if (typeof sq !== 'string' || sq.length !== 2) return -1;
  const file = FILES.indexOf(sq[0].toLowerCase());
  const rank = Number(sq[1]);
  if (file < 0 || !Number.isInteger(rank) || rank < 1 || rank > 8) return -1;
  return (8 - rank) * 8 + file;
}

function opponent(color: ChessColor): ChessColor {
  return color === 'w' ? 'b' : 'w';
}

function cloneBoard(board: Array<ChessPiece | null>): Array<ChessPiece | null> {
  return board.map((cell) => (cell ? { type: cell.type, color: cell.color } : null));
}

function positionKey(
  board: Array<ChessPiece | null>,
  turn: ChessColor,
  castling: CastlingRights,
  enPassant: string | null
): string {
  let rows = '';
  for (let r = 0; r < 8; r += 1) {
    let empty = 0;
    for (let c = 0; c < 8; c += 1) {
      const p = board[r * 8 + c];
      if (!p) {
        empty += 1;
      } else {
        if (empty > 0) {
          rows += String(empty);
          empty = 0;
        }
        rows += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
    }
    if (empty > 0) rows += String(empty);
    if (r < 7) rows += '/';
  }
  const cStr =
    `${castling.K ? 'K' : ''}${castling.Q ? 'Q' : ''}${castling.k ? 'k' : ''}${castling.q ? 'q' : ''}` || '-';
  return `${rows} ${turn} ${cStr} ${enPassant || '-'}`;
}

export function createInitialChessState(): ChessState {
  const board: Array<ChessPiece | null> = Array(64).fill(null);
  const backRank: ChessPieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

  for (let c = 0; c < 8; c += 1) {
    board[c] = { type: backRank[c], color: 'b' };
    board[8 + c] = { type: 'p', color: 'b' };
    board[48 + c] = { type: 'p', color: 'w' };
    board[56 + c] = { type: backRank[c], color: 'w' };
  }

  const castling: CastlingRights = { K: true, Q: true, k: true, q: true };
  const initialKey = positionKey(board, 'w', castling, null);

  return {
    board,
    turn: 'w',
    castling,
    enPassant: null,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    history: [],
    capturedByWhite: [],
    capturedByBlack: [],
    positionCounts: { [initialKey]: 1 },
    status: 'ACTIVE',
    winner: null,
    inCheck: false,
  };
}

export function isSquareAttacked(
  board: Array<ChessPiece | null>,
  targetIdx: number,
  byColor: ChessColor
): boolean {
  const tr = Math.floor(targetIdx / 8);
  const tc = targetIdx % 8;

  // Pawn attacks (look backwards from target square toward attacker pawns)
  const pawnDir = byColor === 'w' ? 1 : -1;
  const pr = tr + pawnDir;
  if (pr >= 0 && pr < 8) {
    for (const dc of [-1, 1]) {
      const pc = tc + dc;
      if (pc >= 0 && pc < 8) {
        const piece = board[pr * 8 + pc];
        if (piece && piece.color === byColor && piece.type === 'p') return true;
      }
    }
  }

  // Knight attacks
  const knightOffsets = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const nr = tr + dr;
    const nc = tc + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const piece = board[nr * 8 + nc];
      if (piece && piece.color === byColor && piece.type === 'n') return true;
    }
  }

  // King attacks
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nr = tr + dr;
      const nc = tc + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const piece = board[nr * 8 + nc];
        if (piece && piece.color === byColor && piece.type === 'k') return true;
      }
    }
  }

  // Diagonal rays (bishop / queen)
  const diagDirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of diagDirs) {
    let nr = tr + dr;
    let nc = tc + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const piece = board[nr * 8 + nc];
      if (piece) {
        if (piece.color === byColor && (piece.type === 'b' || piece.type === 'q')) {
          return true;
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // Orthogonal rays (rook / queen)
  const orthoDirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of orthoDirs) {
    let nr = tr + dr;
    let nc = tc + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const piece = board[nr * 8 + nc];
      if (piece) {
        if (piece.color === byColor && (piece.type === 'r' || piece.type === 'q')) {
          return true;
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function findKingIndex(board: Array<ChessPiece | null>, color: ChessColor): number {
  for (let i = 0; i < 64; i += 1) {
    const p = board[i];
    if (p && p.color === color && p.type === 'k') return i;
  }
  return -1;
}

export function isInCheck(board: Array<ChessPiece | null>, color: ChessColor): boolean {
  const kingIdx = findKingIndex(board, color);
  if (kingIdx < 0) return false;
  return isSquareAttacked(board, kingIdx, opponent(color));
}

function applyInternalMoveOnBoard(
  board: Array<ChessPiece | null>,
  move: InternalMove
): Array<ChessPiece | null> {
  const next = cloneBoard(board);
  const moving = next[move.fromIdx];
  if (!moving) return next;

  next[move.fromIdx] = null;

  if (move.enPassant) {
    const capRow = Math.floor(move.fromIdx / 8);
    const capCol = move.toIdx % 8;
    next[capRow * 8 + capCol] = null;
  }

  if (move.castle) {
    const row = move.color === 'w' ? 7 : 0;
    if (move.castle === 'K') {
      next[row * 8 + 7] = null;
      next[row * 8 + 5] = { type: 'r', color: move.color };
    } else {
      next[row * 8 + 0] = null;
      next[row * 8 + 3] = { type: 'r', color: move.color };
    }
  }

  next[move.toIdx] = {
    type: move.promotion || moving.type,
    color: moving.color,
  };
  return next;
}

function generateLegalInternalMoves(state: ChessState): InternalMove[] {
  if (state.status !== 'ACTIVE') return [];
  const { board, turn, castling, enPassant } = state;
  const enemy = opponent(turn);
  const epIdx = enPassant ? parseSquare(enPassant) : -1;
  const pseudo: InternalMove[] = [];

  for (let idx = 0; idx < 64; idx += 1) {
    const piece = board[idx];
    if (!piece || piece.color !== turn) continue;
    const r = Math.floor(idx / 8);
    const c = idx % 8;

    if (piece.type === 'p') {
      const dir = turn === 'w' ? -1 : 1;
      const startRow = turn === 'w' ? 6 : 1;
      const promoRow = turn === 'w' ? 0 : 7;
      const oneRow = r + dir;

      if (oneRow >= 0 && oneRow < 8 && !board[oneRow * 8 + c]) {
        if (oneRow === promoRow) {
          (['q', 'r', 'b', 'n'] as ChessPromotionType[]).forEach((promotion) => {
            pseudo.push({ fromIdx: idx, toIdx: oneRow * 8 + c, piece: 'p', color: turn, promotion });
          });
        } else {
          pseudo.push({ fromIdx: idx, toIdx: oneRow * 8 + c, piece: 'p', color: turn });
          const twoRow = r + dir * 2;
          if (r === startRow && twoRow >= 0 && twoRow < 8 && !board[twoRow * 8 + c]) {
            pseudo.push({ fromIdx: idx, toIdx: twoRow * 8 + c, piece: 'p', color: turn });
          }
        }
      }

      for (const dc of [-1, 1]) {
        const nc = c + dc;
        if (nc < 0 || nc >= 8 || oneRow < 0 || oneRow >= 8) continue;
        const targetIdx = oneRow * 8 + nc;
        const targetPiece = board[targetIdx];
        if (targetPiece && targetPiece.color === enemy) {
          if (oneRow === promoRow) {
            (['q', 'r', 'b', 'n'] as ChessPromotionType[]).forEach((promotion) => {
              pseudo.push({
                fromIdx: idx,
                toIdx: targetIdx,
                piece: 'p',
                color: turn,
                captured: targetPiece.type,
                promotion,
              });
            });
          } else {
            pseudo.push({
              fromIdx: idx,
              toIdx: targetIdx,
              piece: 'p',
              color: turn,
              captured: targetPiece.type,
            });
          }
        } else if (targetIdx === epIdx) {
          pseudo.push({
            fromIdx: idx,
            toIdx: targetIdx,
            piece: 'p',
            color: turn,
            captured: 'p',
            enPassant: true,
          });
        }
      }
      continue;
    }

    if (piece.type === 'n') {
      const steps = [
        [-2, -1], [-2, 1], [-1, -2], [-1, 2],
        [1, -2], [1, 2], [2, -1], [2, 1],
      ];
      for (const [dr, dc] of steps) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
        const targetIdx = nr * 8 + nc;
        const targetPiece = board[targetIdx];
        if (!targetPiece || targetPiece.color === enemy) {
          pseudo.push({
            fromIdx: idx,
            toIdx: targetIdx,
            piece: 'n',
            color: turn,
            captured: targetPiece?.type,
          });
        }
      }
      continue;
    }

    if (piece.type === 'b' || piece.type === 'r' || piece.type === 'q') {
      const dirs: Array<[number, number]> = [];
      if (piece.type === 'b' || piece.type === 'q') {
        dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
      }
      if (piece.type === 'r' || piece.type === 'q') {
        dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
      }
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const targetIdx = nr * 8 + nc;
          const targetPiece = board[targetIdx];
          if (!targetPiece) {
            pseudo.push({ fromIdx: idx, toIdx: targetIdx, piece: piece.type, color: turn });
          } else {
            if (targetPiece.color === enemy) {
              pseudo.push({
                fromIdx: idx,
                toIdx: targetIdx,
                piece: piece.type,
                color: turn,
                captured: targetPiece.type,
              });
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
      continue;
    }

    if (piece.type === 'k') {
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
          const targetIdx = nr * 8 + nc;
          const targetPiece = board[targetIdx];
          if (!targetPiece || targetPiece.color === enemy) {
            pseudo.push({
              fromIdx: idx,
              toIdx: targetIdx,
              piece: 'k',
              color: turn,
              captured: targetPiece?.type,
            });
          }
        }
      }

      // Castling checks
      const homeRow = turn === 'w' ? 7 : 0;
      const kingHomeIdx = homeRow * 8 + 4;
      if (idx === kingHomeIdx && !isSquareAttacked(board, kingHomeIdx, enemy)) {
        const canKingSide = turn === 'w' ? castling.K : castling.k;
        const rookK = board[homeRow * 8 + 7];
        if (
          canKingSide &&
          rookK?.type === 'r' &&
          rookK.color === turn &&
          !board[homeRow * 8 + 5] &&
          !board[homeRow * 8 + 6] &&
          !isSquareAttacked(board, homeRow * 8 + 5, enemy) &&
          !isSquareAttacked(board, homeRow * 8 + 6, enemy)
        ) {
          pseudo.push({
            fromIdx: idx,
            toIdx: homeRow * 8 + 6,
            piece: 'k',
            color: turn,
            castle: 'K',
          });
        }

        const canQueenSide = turn === 'w' ? castling.Q : castling.q;
        const rookQ = board[homeRow * 8 + 0];
        if (
          canQueenSide &&
          rookQ?.type === 'r' &&
          rookQ.color === turn &&
          !board[homeRow * 8 + 1] &&
          !board[homeRow * 8 + 2] &&
          !board[homeRow * 8 + 3] &&
          !isSquareAttacked(board, homeRow * 8 + 3, enemy) &&
          !isSquareAttacked(board, homeRow * 8 + 2, enemy)
        ) {
          pseudo.push({
            fromIdx: idx,
            toIdx: homeRow * 8 + 2,
            piece: 'k',
            color: turn,
            castle: 'Q',
          });
        }
      }
    }
  }

  return pseudo.filter((move) => {
    const nextBoard = applyInternalMoveOnBoard(board, move);
    return !isInCheck(nextBoard, turn);
  });
}

function hasInsufficientMaterial(board: Array<ChessPiece | null>): boolean {
  const pieces: Array<{ type: ChessPieceType; color: ChessColor; idx: number }> = [];
  for (let i = 0; i < 64; i += 1) {
    const p = board[i];
    if (p && p.type !== 'k') pieces.push({ type: p.type, color: p.color, idx: i });
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].type === 'b' || pieces[0].type === 'n')) return true;
  if (
    pieces.length === 2 &&
    pieces[0].type === 'b' &&
    pieces[1].type === 'b' &&
    pieces[0].color !== pieces[1].color
  ) {
    const sqColor0 = (Math.floor(pieces[0].idx / 8) + (pieces[0].idx % 8)) % 2;
    const sqColor1 = (Math.floor(pieces[1].idx / 8) + (pieces[1].idx % 8)) % 2;
    return sqColor0 === sqColor1;
  }
  return false;
}

function formatSan(
  move: InternalMove,
  allLegal: InternalMove[],
  givesCheck: boolean,
  isCheckmate: boolean
): string {
  const suffix = isCheckmate ? '#' : givesCheck ? '+' : '';
  if (move.castle === 'K') return `O-O${suffix}`;
  if (move.castle === 'Q') return `O-O-O${suffix}`;

  const toSq = squareName(move.toIdx);
  const fromSq = squareName(move.fromIdx);
  if (move.piece === 'p') {
    const capturePrefix = move.captured ? `${fromSq[0]}x` : '';
    const promoSuffix = move.promotion ? `=${move.promotion.toUpperCase()}` : '';
    return `${capturePrefix}${toSq}${promoSuffix}${suffix}`;
  }

  const pieceLetter = move.piece.toUpperCase();
  const sameTargetPeers = allLegal.filter(
    (other) =>
      other.fromIdx !== move.fromIdx &&
      other.toIdx === move.toIdx &&
      other.piece === move.piece
  );
  let disambig = '';
  if (sameTargetPeers.length > 0) {
    const sameFile = sameTargetPeers.some((o) => o.fromIdx % 8 === move.fromIdx % 8);
    const sameRank = sameTargetPeers.some(
      (o) => Math.floor(o.fromIdx / 8) === Math.floor(move.fromIdx / 8)
    );
    if (!sameFile) {
      disambig = fromSq[0];
    } else if (!sameRank) {
      disambig = fromSq[1];
    } else {
      disambig = fromSq;
    }
  }
  return `${pieceLetter}${disambig}${move.captured ? 'x' : ''}${toSq}${suffix}`;
}

export function getLegalMovesForSquare(state: ChessState, sq: string): ChessMoveInput[] {
  const fromIdx = parseSquare(sq);
  if (fromIdx < 0 || state.status !== 'ACTIVE') return [];
  const all = generateLegalInternalMoves(state);
  return all
    .filter((m) => m.fromIdx === fromIdx)
    .map((m) => ({
      from: squareName(m.fromIdx),
      to: squareName(m.toIdx),
      promotion: m.promotion,
    }));
}

export function getAllLegalMoves(state: ChessState): ChessMoveInput[] {
  return generateLegalInternalMoves(state).map((m) => ({
    from: squareName(m.fromIdx),
    to: squareName(m.toIdx),
    promotion: m.promotion,
  }));
}

export function applyMove(state: ChessState, input: ChessMoveInput): ChessState | null {
  if (state.status !== 'ACTIVE') return null;
  const fromIdx = parseSquare(input.from);
  const toIdx = parseSquare(input.to);
  if (fromIdx < 0 || toIdx < 0) return null;

  const legal = generateLegalInternalMoves(state);
  const candidates = legal.filter((m) => m.fromIdx === fromIdx && m.toIdx === toIdx);
  if (candidates.length === 0) return null;

  const chosen =
    candidates.length === 1
      ? candidates[0]
      : candidates.find((m) => m.promotion === (input.promotion || 'q')) || candidates[0];

  const nextBoard = applyInternalMoveOnBoard(state.board, chosen);
  const nextTurn = opponent(state.turn);

  // Update castling rights
  const nextCastling: CastlingRights = { ...state.castling };
  if (chosen.piece === 'k') {
    if (chosen.color === 'w') {
      nextCastling.K = false;
      nextCastling.Q = false;
    } else {
      nextCastling.k = false;
      nextCastling.q = false;
    }
  }
  if (chosen.fromIdx === 63 || chosen.toIdx === 63) nextCastling.K = false;
  if (chosen.fromIdx === 56 || chosen.toIdx === 56) nextCastling.Q = false;
  if (chosen.fromIdx === 7 || chosen.toIdx === 7) nextCastling.k = false;
  if (chosen.fromIdx === 0 || chosen.toIdx === 0) nextCastling.q = false;

  // En passant target square
  let nextEnPassant: string | null = null;
  if (chosen.piece === 'p' && Math.abs(chosen.fromIdx - chosen.toIdx) === 16) {
    nextEnPassant = squareName((chosen.fromIdx + chosen.toIdx) / 2);
  }

  const nextHalfmove = chosen.piece === 'p' || Boolean(chosen.captured) ? 0 : state.halfmoveClock + 1;
  const nextFullmove = state.turn === 'b' ? state.fullmoveNumber + 1 : state.fullmoveNumber;

  const capturedByWhite = chosen.captured && chosen.color === 'w'
    ? [...state.capturedByWhite, chosen.captured]
    : state.capturedByWhite;
  const capturedByBlack = chosen.captured && chosen.color === 'b'
    ? [...state.capturedByBlack, chosen.captured]
    : state.capturedByBlack;

  const posKey = positionKey(nextBoard, nextTurn, nextCastling, nextEnPassant);
  const nextCounts = {
    ...state.positionCounts,
    [posKey]: (state.positionCounts[posKey] || 0) + 1,
  };

  const nextInCheck = isInCheck(nextBoard, nextTurn);
  const probeState: ChessState = {
    board: nextBoard,
    turn: nextTurn,
    castling: nextCastling,
    enPassant: nextEnPassant,
    halfmoveClock: nextHalfmove,
    fullmoveNumber: nextFullmove,
    history: state.history,
    capturedByWhite,
    capturedByBlack,
    positionCounts: nextCounts,
    status: 'ACTIVE',
    winner: null,
    inCheck: nextInCheck,
  };
  const nextLegal = generateLegalInternalMoves(probeState);

  let status: ChessGameStatus = 'ACTIVE';
  let winner: ChessColor | 'draw' | null = null;
  if (nextLegal.length === 0) {
    if (nextInCheck) {
      status = 'CHECKMATE';
      winner = chosen.color;
    } else {
      status = 'STALEMATE';
      winner = 'draw';
    }
  } else if (nextHalfmove >= 100) {
    status = 'DRAW_FIFTY';
    winner = 'draw';
  } else if (nextCounts[posKey] >= 3) {
    status = 'DRAW_REPETITION';
    winner = 'draw';
  } else if (hasInsufficientMaterial(nextBoard)) {
    status = 'DRAW_INSUFFICIENT';
    winner = 'draw';
  }

  const san = formatSan(chosen, legal, nextInCheck, status === 'CHECKMATE');
  const record: ChessMoveRecord = {
    from: squareName(chosen.fromIdx),
    to: squareName(chosen.toIdx),
    san,
    piece: chosen.piece,
    color: chosen.color,
    captured: chosen.captured,
    promotion: chosen.promotion,
    castle: chosen.castle,
    enPassant: chosen.enPassant,
  };

  return {
    ...probeState,
    history: [...state.history, record],
    status,
    winner,
  };
}

// ---------------------------------------------------------------------------
// AI Engine (Minimax + Alpha-Beta Pruning + Piece-Square Tables)
// ---------------------------------------------------------------------------
const PIECE_VALUES: Record<ChessPieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

const PAWN_PST = [
  0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5,  5, 10, 27, 27, 10,  5,  5,
  0,  0,  0, 24, 24,  0,  0,  0,
  5, -5,-10,  0,  0,-10, -5,  5,
  5, 10, 10,-22,-22, 10, 10,  5,
  0,  0,  0,  0,  0,  0,  0,  0,
];

const KNIGHT_PST = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 12, 16, 16, 12,  0,-30,
  -30,  5, 16, 22, 22, 16,  5,-30,
  -30,  0, 16, 22, 22, 16,  0,-30,
  -30,  5, 12, 16, 16, 12,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

const BISHOP_PST = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  8, 12, 12,  8,  0,-10,
  -10,  6,  6, 12, 12,  6,  6,-10,
  -10,  0, 12, 12, 12, 12,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  6,  0,  0,  0,  0,  6,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
];

const KING_PST = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 30, 10,  0,  0, 10, 30, 20,
];

function evaluateBoard(board: Array<ChessPiece | null>): number {
  let score = 0;
  for (let i = 0; i < 64; i += 1) {
    const p = board[i];
    if (!p) continue;
    const tblIdx = p.color === 'w' ? i : (7 - Math.floor(i / 8)) * 8 + (i % 8);
    let pst = 0;
    if (p.type === 'p') pst = PAWN_PST[tblIdx];
    else if (p.type === 'n') pst = KNIGHT_PST[tblIdx];
    else if (p.type === 'b') pst = BISHOP_PST[tblIdx];
    else if (p.type === 'k') pst = KING_PST[tblIdx];
    const total = PIECE_VALUES[p.type] + pst;
    score += p.color === 'w' ? total : -total;
  }
  return score;
}

function orderMoves(moves: InternalMove[]): InternalMove[] {
  return [...moves].sort((a, b) => {
    const scoreA = (a.captured ? PIECE_VALUES[a.captured] * 10 - PIECE_VALUES[a.piece] : 0) + (a.promotion ? 800 : 0) + (a.castle ? 60 : 0);
    const scoreB = (b.captured ? PIECE_VALUES[b.captured] * 10 - PIECE_VALUES[b.piece] : 0) + (b.promotion ? 800 : 0) + (b.castle ? 60 : 0);
    return scoreB - scoreA;
  });
}

function minimax(
  state: ChessState,
  depth: number,
  alpha: number,
  beta: number,
  maximizingWhite: boolean
): number {
  if (state.status === 'CHECKMATE') {
    return state.winner === 'w' ? 99000 + depth : -99000 - depth;
  }
  if (state.status !== 'ACTIVE') return 0;
  if (depth <= 0) return evaluateBoard(state.board);

  const moves = orderMoves(generateLegalInternalMoves(state));
  if (moves.length === 0) return evaluateBoard(state.board);

  if (maximizingWhite) {
    let maxEval = -Infinity;
    for (const m of moves) {
      const next = applyMove(state, {
        from: squareName(m.fromIdx),
        to: squareName(m.toIdx),
        promotion: m.promotion,
      });
      if (!next) continue;
      const val = minimax(next, depth - 1, alpha, beta, false);
      if (val > maxEval) maxEval = val;
      if (val > alpha) alpha = val;
      if (beta <= alpha) break;
    }
    return maxEval;
  }

  let minEval = Infinity;
  for (const m of moves) {
    const next = applyMove(state, {
      from: squareName(m.fromIdx),
      to: squareName(m.toIdx),
      promotion: m.promotion,
    });
    if (!next) continue;
    const val = minimax(next, depth - 1, alpha, beta, true);
    if (val < minEval) minEval = val;
    if (val < beta) beta = val;
    if (beta <= alpha) break;
  }
  return minEval;
}

export function chooseBestAiMove(
  state: ChessState,
  difficulty: ChessDifficulty = 'SCHOLAR'
): ChessMoveInput | null {
  if (state.status !== 'ACTIVE') return null;
  const moves = orderMoves(generateLegalInternalMoves(state));
  if (moves.length === 0) return null;

  const depth = difficulty === 'APPRENTICE' ? 1 : difficulty === 'SCHOLAR' ? 2 : 3;
  const maximizing = state.turn === 'w';
  const scored: Array<{ move: ChessMoveInput; val: number }> = [];

  for (const m of moves) {
    const moveInput: ChessMoveInput = {
      from: squareName(m.fromIdx),
      to: squareName(m.toIdx),
      promotion: m.promotion,
    };
    const next = applyMove(state, moveInput);
    if (!next) continue;
    const val = minimax(next, depth - 1, -Infinity, Infinity, !maximizing);
    scored.push({ move: moveInput, val });
  }

  scored.sort((a, b) => (maximizing ? b.val - a.val : a.val - b.val));
  if (scored.length === 0) return null;

  if (difficulty === 'APPRENTICE' && scored.length > 1) {
    const topBand = scored.slice(0, Math.min(3, scored.length));
    return topBand[Math.floor(Math.random() * topBand.length)].move;
  }
  return scored[0].move;
}
