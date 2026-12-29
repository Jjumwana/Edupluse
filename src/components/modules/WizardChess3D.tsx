import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Eye,
  Flag,
  Grid2x2,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  Users,
} from 'lucide-react';
import { arcadeAudio } from '../../lib/arcadeAudio';
import { auth } from '../../lib/firebase';
import {
  applyMove,
  chooseBestAiMove,
  createInitialChessState,
  getLegalMovesForSquare,
  parseSquare,
  squareName,
  type ChessColor,
  type ChessDifficulty,
  type ChessMoveInput,
  type ChessPieceType,
  type ChessPromotionType,
  type ChessState,
} from '../../lib/chessEngine';
import {
  buildObsidianSanctuaryEnvironment,
  createStonePBRSet,
  trackGeo,
  trackMat,
  trackTex,
  type ThreeDisposablePool,
} from '../../lib/obsidianTemple3D';
import { RolePalette, ToastKind } from '../../lib/roleTheme';

interface LobbyRoomSummary {
  code: string;
  title: string;
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  whiteHandle: string;
  whiteSchool: string;
  blackHandle: string | null;
  blackSchool: string | null;
  movesCount: number;
  seatsOpen: number;
}

interface LiveRoomSnapshot {
  code: string;
  title: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  winnerSide: ChessColor | 'draw' | null;
  finishReason: string;
  whiteHandle: string;
  whiteSchool: string;
  blackHandle: string;
  blackSchool: string;
  whiteConnected: boolean;
  blackConnected: boolean;
  whiteTimeMs: number;
  blackTimeMs: number;
  yourColor: ChessColor | 'SPECTATOR';
  rematchVotesCount: number;
  state: ChessState;
}

export interface WizardChessMatchSummary {
  score: number;
  streak: number;
  moves: number;
  outcome: 'WIN' | 'DRAW' | 'LOSS';
  difficulty: ChessDifficulty;
}

interface WizardChess3DProps {
  palette: RolePalette;
  muted: boolean;
  notify: (message: string, kind?: ToastKind) => void;
  onMatchComplete: (summary: WizardChessMatchSummary) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

const SQUARE_SIZE = 1.0;
const BOARD_OFFSET = 3.5;

function squareToWorld(idx: number): { x: number; z: number } {
  const row = Math.floor(idx / 8);
  const col = idx % 8;
  return {
    x: (col - BOARD_OFFSET) * SQUARE_SIZE,
    z: (row - BOARD_OFFSET) * SQUARE_SIZE,
  };
}

function worldToSquareIndex(x: number, z: number): number {
  const col = Math.round(x / SQUARE_SIZE + BOARD_OFFSET);
  const row = Math.round(z / SQUARE_SIZE + BOARD_OFFSET);
  if (col < 0 || col > 7 || row < 0 || row > 7) return -1;
  return row * 8 + col;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createCoordinatePlaqueTexture(
  label: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#131620';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(218, 178, 88, 0.52)';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 108, 108);
    ctx.fillStyle = '#efd282';
    ctx.font = 'bold 54px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 64, 68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function buildStatuesquePieceGroup(
  type: ChessPieceType,
  color: ChessColor,
  stoneMat: THREE.Material,
  goldMat: THREE.Material,
  feltMat: THREE.Material,
  disposables: ThreeDisposablePool
): THREE.Group {
  const group = new THREE.Group();
  const geo = <T extends THREE.BufferGeometry>(g: T): T => trackGeo(disposables, g);

  // Felt underside pad flush at y = 0
  const felt = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.36, 0.37, 0.02, 24)), feltMat);
  felt.position.y = 0.01;
  group.add(felt);

  // Double-stepped gilded plinth collar
  const plinthRing = new THREE.Mesh(
    geo(new THREE.TorusGeometry(0.355, 0.024, 12, 30)),
    goldMat
  );
  plinthRing.rotation.x = Math.PI / 2;
  plinthRing.position.y = 0.032;
  group.add(plinthRing);

  const lowerWaistRing = new THREE.Mesh(
    geo(new THREE.TorusGeometry(0.28, 0.014, 10, 26)),
    goldMat
  );
  lowerWaistRing.rotation.x = Math.PI / 2;
  lowerWaistRing.position.y = 0.145;
  group.add(lowerWaistRing);

  // Architectural carved lathe stone silhouette per chess rank
  const profileByType: Record<ChessPieceType, Array<[number, number]>> = {
    p: [
      [0.355, 0.02], [0.355, 0.095], [0.285, 0.14], [0.255, 0.22],
      [0.18, 0.32], [0.145, 0.45], [0.11, 0.58], [0.215, 0.635], [0.135, 0.68], [0.001, 0.68],
    ],
    r: [
      [0.38, 0.02], [0.38, 0.10], [0.30, 0.15], [0.26, 0.28],
      [0.225, 0.48], [0.205, 0.66], [0.285, 0.74], [0.295, 0.87], [0.185, 0.87], [0.185, 0.79], [0.001, 0.79],
    ],
    n: [
      [0.38, 0.02], [0.38, 0.10], [0.30, 0.155], [0.265, 0.31],
      [0.21, 0.44], [0.001, 0.44],
    ],
    b: [
      [0.37, 0.02], [0.37, 0.10], [0.28, 0.155], [0.23, 0.30],
      [0.165, 0.50], [0.138, 0.64], [0.235, 0.73], [0.195, 0.94], [0.10, 1.07], [0.001, 1.09],
    ],
    q: [
      [0.395, 0.02], [0.395, 0.11], [0.31, 0.17], [0.255, 0.32],
      [0.185, 0.56], [0.148, 0.77], [0.265, 0.89], [0.285, 1.07], [0.175, 1.13], [0.001, 1.13],
    ],
    k: [
      [0.405, 0.02], [0.405, 0.115], [0.315, 0.18], [0.26, 0.34],
      [0.195, 0.60], [0.16, 0.85], [0.275, 0.97], [0.25, 1.16], [0.145, 1.22], [0.001, 1.22],
    ],
  };

  const pts = profileByType[type].map(([r, y]) => new THREE.Vector2(r, y));
  const latheGeo = geo(new THREE.LatheGeometry(pts, 32));
  const bodyMesh = new THREE.Mesh(latheGeo, stoneMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  if (type === 'p') {
    const collar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.195, 0.022, 10, 24)), goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.625;
    group.add(collar);

    const orb = new THREE.Mesh(geo(new THREE.SphereGeometry(0.175, 24, 18)), stoneMat);
    orb.position.y = 0.82;
    orb.castShadow = true;
    orb.receiveShadow = true;
    group.add(orb);

    const helmBand = new THREE.Mesh(geo(new THREE.TorusGeometry(0.172, 0.014, 8, 22)), goldMat);
    helmBand.rotation.x = Math.PI / 2;
    helmBand.position.y = 0.83;
    group.add(helmBand);

    const finial = new THREE.Mesh(geo(new THREE.OctahedronGeometry(0.06)), goldMat);
    finial.position.y = 1.01;
    group.add(finial);
  } else if (type === 'r') {
    // Fluted vertical ribs around watchtower barrel
    for (let rIdx = 0; rIdx < 8; rIdx += 1) {
      const ang = (rIdx / 8) * Math.PI * 2;
      const rib = new THREE.Mesh(geo(new THREE.BoxGeometry(0.04, 0.36, 0.04)), goldMat);
      rib.position.set(Math.cos(ang) * 0.212, 0.49, Math.sin(ang) * 0.212);
      rib.rotation.y = -ang;
      group.add(rib);
    }

    const collar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.255, 0.025, 10, 28)), goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.725;
    group.add(collar);

    // 8 Carved Battlements (merlons) around parapet
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2;
      const merlon = new THREE.Mesh(geo(new THREE.BoxGeometry(0.095, 0.145, 0.085)), stoneMat);
      merlon.position.set(Math.cos(ang) * 0.23, 0.935, Math.sin(ang) * 0.23);
      merlon.rotation.y = -ang;
      merlon.castShadow = true;
      merlon.receiveShadow = true;
      group.add(merlon);

      const merlonCap = new THREE.Mesh(geo(new THREE.BoxGeometry(0.10, 0.025, 0.09)), goldMat);
      merlonCap.position.set(Math.cos(ang) * 0.23, 1.01, Math.sin(ang) * 0.23);
      merlonCap.rotation.y = -ang;
      group.add(merlonCap);
    }

    const innerCap = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.175, 0.175, 0.05, 22)), goldMat);
    innerCap.position.y = 0.815;
    group.add(innerCap);
  } else if (type === 'n') {
    const collar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.22, 0.024, 10, 26)), goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.44;
    group.add(collar);

    // Deeper carved stallion bust via beveled ExtrudeGeometry
    const knightShape = new THREE.Shape();
    knightShape.moveTo(-0.18, 0.0);
    knightShape.lineTo(-0.22, 0.24);
    knightShape.quadraticCurveTo(-0.25, 0.52, -0.06, 0.67);
    knightShape.lineTo(-0.02, 0.77);
    knightShape.lineTo(0.05, 0.66);
    knightShape.lineTo(0.09, 0.74);
    knightShape.lineTo(0.11, 0.63);
    knightShape.quadraticCurveTo(0.22, 0.56, 0.27, 0.41);
    knightShape.lineTo(0.21, 0.31);
    knightShape.quadraticCurveTo(0.08, 0.37, 0.05, 0.28);
    knightShape.quadraticCurveTo(0.15, 0.16, 0.16, 0.0);
    knightShape.closePath();

    const horseGeo = geo(
      new THREE.ExtrudeGeometry(knightShape, {
        depth: 0.19,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.032,
        bevelSegments: 4,
      })
    );
    horseGeo.center();
    const horseBust = new THREE.Mesh(horseGeo, stoneMat);
    horseBust.position.set(0, 0.79, 0);
    horseBust.rotation.y = color === 'w' ? Math.PI / 2 : -Math.PI / 2;
    horseBust.castShadow = true;
    horseBust.receiveShadow = true;
    group.add(horseBust);

    // Segmented gold armored mane plates + side bridle studs
    for (let mIdx = 0; mIdx < 4; mIdx += 1) {
      const plate = new THREE.Mesh(geo(new THREE.BoxGeometry(0.075, 0.075, 0.095)), goldMat);
      const zSign = color === 'w' ? 1 : -1;
      plate.position.set(0, 0.62 + mIdx * 0.11, zSign * (0.19 - mIdx * 0.02));
      plate.rotation.x = zSign * -0.28;
      group.add(plate);
    }

    const bridleLeft = new THREE.Mesh(geo(new THREE.SphereGeometry(0.034, 10, 10)), goldMat);
    bridleLeft.position.set(-0.12, 0.90, color === 'w' ? -0.09 : 0.09);
    group.add(bridleLeft);
    const bridleRight = new THREE.Mesh(geo(new THREE.SphereGeometry(0.034, 10, 10)), goldMat);
    bridleRight.position.set(0.12, 0.90, color === 'w' ? -0.09 : 0.09);
    group.add(bridleRight);
  } else if (type === 'b') {
    const collar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.215, 0.024, 10, 26)), goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.70;
    group.add(collar);

    const sashRing = new THREE.Mesh(geo(new THREE.TorusGeometry(0.155, 0.02, 10, 24)), goldMat);
    sashRing.rotation.set(Math.PI / 2, 0.48, 0);
    sashRing.position.y = 0.91;
    group.add(sashRing);

    const orbFinial = new THREE.Mesh(geo(new THREE.SphereGeometry(0.08, 18, 14)), goldMat);
    orbFinial.position.y = 1.14;
    group.add(orbFinial);

    const spire = new THREE.Mesh(geo(new THREE.ConeGeometry(0.036, 0.09, 8)), goldMat);
    spire.position.y = 1.24;
    group.add(spire);
  } else if (type === 'q') {
    const collar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.25, 0.026, 12, 28)), goldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.87;
    group.add(collar);

    const coronetRim = new THREE.Mesh(geo(new THREE.TorusGeometry(0.23, 0.022, 10, 28)), goldMat);
    coronetRim.rotation.x = Math.PI / 2;
    coronetRim.position.y = 1.09;
    group.add(coronetRim);

    // 8 Crown Pearls & Gilded Points
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2;
      const point = new THREE.Mesh(geo(new THREE.ConeGeometry(0.036, 0.1, 6)), goldMat);
      point.position.set(Math.cos(ang) * 0.235, 1.12, Math.sin(ang) * 0.235);
      group.add(point);

      const pearl = new THREE.Mesh(geo(new THREE.SphereGeometry(0.036, 12, 10)), goldMat);
      pearl.position.set(Math.cos(ang) * 0.235, 1.18, Math.sin(ang) * 0.235);
      group.add(pearl);
    }

    const dome = new THREE.Mesh(geo(new THREE.SphereGeometry(0.155, 22, 16)), stoneMat);
    dome.position.y = 1.16;
    dome.castShadow = true;
    group.add(dome);

    const crownStar = new THREE.Mesh(geo(new THREE.OctahedronGeometry(0.08)), goldMat);
    crownStar.position.y = 1.35;
    group.add(crownStar);
  } else if (type === 'k') {
    const lowerCollar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.255, 0.026, 12, 28)), goldMat);
    lowerCollar.rotation.x = Math.PI / 2;
    lowerCollar.position.y = 0.95;
    group.add(lowerCollar);

    const crownBand = new THREE.Mesh(geo(new THREE.TorusGeometry(0.235, 0.028, 12, 28)), goldMat);
    crownBand.rotation.x = Math.PI / 2;
    crownBand.position.y = 1.17;
    group.add(crownBand);

    // 4 Royal Crown Arches
    const archOne = new THREE.Mesh(geo(new THREE.TorusGeometry(0.18, 0.018, 8, 20, Math.PI)), goldMat);
    archOne.position.y = 1.18;
    group.add(archOne);
    const archTwo = new THREE.Mesh(geo(new THREE.TorusGeometry(0.18, 0.018, 8, 20, Math.PI)), goldMat);
    archTwo.position.y = 1.18;
    archTwo.rotation.y = Math.PI / 2;
    group.add(archTwo);

    const orbBase = new THREE.Mesh(geo(new THREE.SphereGeometry(0.06, 14, 12)), goldMat);
    orbBase.position.y = 1.36;
    group.add(orbBase);

    const crossVert = new THREE.Mesh(geo(new THREE.BoxGeometry(0.058, 0.24, 0.058)), goldMat);
    crossVert.position.y = 1.50;
    crossVert.castShadow = true;
    group.add(crossVert);

    const crossHoriz = new THREE.Mesh(geo(new THREE.BoxGeometry(0.175, 0.052, 0.058)), goldMat);
    crossHoriz.position.y = 1.53;
    crossHoriz.castShadow = true;
    group.add(crossHoriz);
  }

  return group;
}

const PIECE_UNICODE: Record<ChessColor, Record<ChessPieceType, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const WizardChess3D: React.FC<WizardChess3DProps> = ({
  palette,
  muted,
  notify,
  onMatchComplete,
  isFullscreen = false,
  onToggleFullscreen,
}) => {
  const [arenaMode, setArenaMode] = useState<'AI' | 'LIVE'>('AI');
  const [difficulty, setDifficulty] = useState<ChessDifficulty>('SCHOLAR');
  const [playerSide, setPlayerSide] = useState<ChessColor>('w');
  const [aiState, setAiState] = useState<ChessState>(() => createInitialChessState());
  const [aiThinking, setAiThinking] = useState(false);

  // Live WebSocket Multiplayer state
  const [wsConnected, setWsConnected] = useState(false);
  const [wsConnecting, setWsConnecting] = useState(false);
  const [wsError, setWsError] = useState('');
  const [myHandle, setMyHandle] = useState('');
  const [lobbyRooms, setLobbyRooms] = useState<LobbyRoomSummary[]>([]);
  const [liveRoom, setLiveRoom] = useState<LiveRoomSnapshot | null>(null);
  const [newTableTitle, setNewTableTitle] = useState('');
  const [newTableVisibility, setNewTableVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Board Interaction & View state
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [promotionChoice, setPromotionChoice] = useState<ChessPromotionType>('q');
  const [board2DFallback, setBoard2DFallback] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<'WHITE' | 'BLACK' | 'TOP' | 'SANCTUARY'>('WHITE');
  const [localClockNow, setLocalClockNow] = useState(() => Date.now());

  const mountRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const lastReportedMatchRef = useRef<string>('');
  const streakRef = useRef<number>(0);

  const activeState: ChessState =
    arenaMode === 'LIVE' && liveRoom ? liveRoom.state : aiState;

  const activePlayerColor: ChessColor | 'SPECTATOR' =
    arenaMode === 'LIVE' ? (liveRoom?.yourColor ?? 'SPECTATOR') : playerSide;

  const legalMovesForSelected = useMemo<ChessMoveInput[]>(() => {
    if (!selectedSquare) return [];
    return getLegalMovesForSquare(activeState, selectedSquare);
  }, [activeState, selectedSquare]);

  const legalTargetSet = useMemo(
    () => new Set(legalMovesForSelected.map((m) => m.to)),
    [legalMovesForSelected]
  );

  // Shared Web Audio feedback (stone thud, capture strike, check harmonic, checkmate chord)
  const playChessSound = useCallback(
    (kind: 'move' | 'capture' | 'check' | 'win') => {
      if (kind === 'check') arcadeAudio.play('combo', muted, 2);
      else arcadeAudio.play(kind, muted, 1);
    },
    [muted]
  );

  // Live Clock UI ticker while in an active multiplayer game
  useEffect(() => {
    if (arenaMode !== 'LIVE' || !liveRoom || liveRoom.status !== 'PLAYING') return;
    const id = window.setInterval(() => setLocalClockNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [arenaMode, liveRoom?.status]);

  // Connect to /ws/chess ONLY when Student switches to Live Lobby mode
  const connectLiveChess = useCallback(async () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'LIST_LOBBY' }));
      return;
    }
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (!idToken) {
      setWsError('Sign in with your verified EduPulse account to join live tables.');
      return;
    }

    setWsConnecting(true);
    setWsError('');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/chess`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'AUTH', idToken }));
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'PING' }));
        }
      }, 20_000);
    };

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(String(evt.data)) as Record<string, unknown>;
        if (data.type === 'AUTH_OK') {
          setWsConnected(true);
          setWsConnecting(false);
          setMyHandle(String(data.handle || ''));
          setLobbyRooms((data.rooms as LobbyRoomSummary[]) || []);
        } else if (data.type === 'LOBBY_UPDATE') {
          setLobbyRooms((data.rooms as LobbyRoomSummary[]) || []);
        } else if (data.type === 'ROOM_STATE') {
          const room = data.room as LiveRoomSnapshot;
          setLiveRoom(room);
          setSelectedSquare(null);
          if (room.yourColor === 'b') setCameraPreset('BLACK');
          else if (room.yourColor === 'w') setCameraPreset('WHITE');
          const lastMove = room.state.history[room.state.history.length - 1];
          if (room.status === 'FINISHED') playChessSound('win');
          else if (room.state.inCheck) playChessSound('check');
          else if (lastMove?.captured) playChessSound('capture');
          else if (lastMove) playChessSound('move');
        } else if (data.type === 'LEFT_ROOM') {
          setLiveRoom(null);
          setSelectedSquare(null);
        } else if (data.type === 'ERROR') {
          const msg = String(data.error || 'Chess lobby message rejected.');
          setWsError(msg);
          setWsConnecting(false);
        }
      } catch {
        // Ignore malformed server frame
      }
    };

    ws.onerror = () => {
      setWsConnecting(false);
      setWsError('Could not connect to live chess server.');
    };

    ws.onclose = () => {
      setWsConnected(false);
      setWsConnecting(false);
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };
  }, [playChessSound]);

  useEffect(() => {
    if (arenaMode === 'LIVE') {
      void connectLiveChess();
    }
  }, [arenaMode, connectLiveChess]);

  useEffect(() => {
    return () => {
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  // Solo AI turn driver
  useEffect(() => {
    if (arenaMode !== 'AI') return;
    if (aiState.status !== 'ACTIVE' || aiState.turn === playerSide) return;

    setAiThinking(true);
    const delayMs = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 80 : 320;
    const timer = window.setTimeout(() => {
      const move = chooseBestAiMove(aiState, difficulty);
      if (move) {
        const next = applyMove(aiState, move);
        if (next) {
          setAiState(next);
          const last = next.history[next.history.length - 1];
          if (next.status === 'CHECKMATE') playChessSound('win');
          else if (next.inCheck) playChessSound('check');
          else if (last?.captured) playChessSound('capture');
          else playChessSound('move');
        }
      }
      setAiThinking(false);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [arenaMode, aiState, playerSide, difficulty, playChessSound]);

  // Persist finished match score to Campus Arcade Leaderboard (both Solo AI & Live Student PvP)
  useEffect(() => {
    const isLiveFinished = arenaMode === 'LIVE' && liveRoom?.status === 'FINISHED' && liveRoom.yourColor !== 'SPECTATOR';
    const isAiFinished = arenaMode === 'AI' && aiState.status !== 'ACTIVE';
    if (!isLiveFinished && !isAiFinished) return;

    const myColor: ChessColor =
      arenaMode === 'LIVE' && liveRoom
        ? liveRoom.yourColor === 'b'
          ? 'b'
          : 'w'
        : playerSide;
    const winner = arenaMode === 'LIVE' && liveRoom ? liveRoom.winnerSide : aiState.winner;
    const movesCount = activeState.history.length;
    const matchKey =
      arenaMode === 'LIVE' && liveRoom
        ? `LIVE_${liveRoom.code}_${movesCount}_${winner}_${liveRoom.finishReason}`
        : `AI_${difficulty}_${playerSide}_${movesCount}_${winner}`;

    if (lastReportedMatchRef.current === matchKey) return;
    lastReportedMatchRef.current = matchKey;

    let outcome: 'WIN' | 'DRAW' | 'LOSS' = 'LOSS';
    if (winner === 'draw') outcome = 'DRAW';
    else if (winner === myColor) outcome = 'WIN';

    if (outcome === 'WIN') streakRef.current += 1;
    else if (outcome === 'LOSS') streakRef.current = 0;

    const diffMult =
      arenaMode === 'LIVE' ? 1.5 : difficulty === 'GRANDMASTER' ? 1.6 : difficulty === 'SCHOLAR' ? 1.25 : 1;
    const rawScore =
      outcome === 'WIN'
        ? Math.round((140 + Math.max(0, 60 - movesCount)) * diffMult + streakRef.current * 25)
        : outcome === 'DRAW'
        ? Math.round(65 * diffMult)
        : Math.max(15, Math.min(40, movesCount));

    onMatchComplete({
      score: rawScore,
      streak: streakRef.current,
      moves: movesCount,
      outcome,
      difficulty,
    });
  }, [
    arenaMode,
    liveRoom,
    aiState.status,
    aiState.winner,
    activeState.history.length,
    playerSide,
    difficulty,
    onMatchComplete,
  ]);

  const handleSquareAction = useCallback(
    (sq: string) => {
      if (activePlayerColor === 'SPECTATOR') return;
      if (arenaMode === 'LIVE' && (!liveRoom || liveRoom.status !== 'PLAYING')) return;
      if (arenaMode === 'AI' && (aiState.status !== 'ACTIVE' || aiThinking)) return;
      if (activeState.turn !== activePlayerColor) return;

      // Attempt move if a legal target was tapped
      if (selectedSquare && legalTargetSet.has(sq)) {
        const chosenMove = legalMovesForSelected.find((m) => m.to === sq);
        const promotion = chosenMove?.promotion ? promotionChoice : undefined;

        if (arenaMode === 'LIVE') {
          wsRef.current?.send(
            JSON.stringify({
              type: 'MAKE_MOVE',
              from: selectedSquare,
              to: sq,
              promotion,
            })
          );
          setSelectedSquare(null);
          return;
        }

        const next = applyMove(aiState, { from: selectedSquare, to: sq, promotion });
        if (next) {
          setAiState(next);
          setSelectedSquare(null);
          const last = next.history[next.history.length - 1];
          if (next.status === 'CHECKMATE') playChessSound('win');
          else if (next.inCheck) playChessSound('check');
          else if (last?.captured) playChessSound('capture');
          else playChessSound('move');
        }
        return;
      }

      // Select friendly piece
      const idx = parseSquare(sq);
      const clickedPiece = idx >= 0 ? activeState.board[idx] : null;
      if (clickedPiece && clickedPiece.color === activePlayerColor) {
        setSelectedSquare((prev) => (prev === sq ? null : sq));
      } else {
        setSelectedSquare(null);
      }
    },
    [
      activePlayerColor,
      activeState.board,
      activeState.turn,
      aiState,
      aiThinking,
      arenaMode,
      legalMovesForSelected,
      legalTargetSet,
      liveRoom,
      playChessSound,
      promotionChoice,
      selectedSquare,
    ]
  );

  // Refs synced cleanly into the stable Three.js render loop without destroying the canvas
  const stateRef = useRef<ChessState>(activeState);
  stateRef.current = activeState;
  const selectedSqRef = useRef<string | null>(selectedSquare);
  selectedSqRef.current = selectedSquare;
  const legalTargetsRef = useRef<Set<string>>(legalTargetSet);
  legalTargetsRef.current = legalTargetSet;
  const cameraPresetRef = useRef<'WHITE' | 'BLACK' | 'TOP' | 'SANCTUARY'>(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const squareActionRef = useRef(handleSquareAction);
  squareActionRef.current = handleSquareAction;
  const triggerSyncRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    triggerSyncRenderRef.current?.();
  }, [activeState, selectedSquare, legalTargetSet, cameraPreset]);

  // ---------------------------------------------------------------------------
  // Stable Three.js WebGL Mount (disposes completely on unmount)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || board2DFallback) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const width = Math.max(320, mount.clientWidth || 680);
    const height = Math.max(380, mount.clientHeight || 480);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e16);
    scene.fog = new THREE.FogExp2(0x0b0e16, 0.022);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 7.6, 8.2);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setBoard2DFallback(true);
      notify?.('WebGL 3D unavailable on this device — switched to 2D Wizard Chess board.', 'info');
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.3, 0);
    controls.enableDamping = !isSoftwareGl && !reduceMotion;
    controls.dampingFactor = 0.06;
    controls.minDistance = 5.5;
    controls.maxDistance = 17.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.1;
    controls.minPolarAngle = 0.16;

    // 3-Point Warm Sanctuary Torch + Cool Moonlight Key Rig
    const hemi = new THREE.HemisphereLight(0xb8cdf2, 0x2a1d14, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffefd2, 2.05);
    keyLight.position.set(6.0, 11.2, 6.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 28;
    const d = 7.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffc96b, 0.92);
    rimLight.position.set(-7.0, 5.6, -7.2);
    scene.add(rimLight);

    const disposables: ThreeDisposablePool = {
      geometries: [],
      materials: [],
      textures: [],
    };
    const addGeo = <T extends THREE.BufferGeometry>(g: T): T => trackGeo(disposables, g);
    const addMat = <T extends THREE.Material>(m: T): T => trackMat(disposables, m);
    const addTex = <T extends THREE.Texture>(t: T): T => trackTex(disposables, t);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const carraraPbr = createStonePBRSet('carrara', maxAniso, disposables);
    const obsidianPbr = createStonePBRSet('obsidian', maxAniso, disposables);
    const basaltPbr = createStonePBRSet('basalt_floor', maxAniso, disposables, 2, 2);
    const carvedGoldPbr = createStonePBRSet('carved_gold', maxAniso, disposables, 2, 1);

    // Build Obsidian & Gold Torchlit Wizard Sanctuary backdrop + floor
    const sanctuary = buildObsidianSanctuaryEnvironment(scene, maxAniso, disposables, isSoftwareGl);

    // Paired PBR materials for tiles, pieces, frame & brushed engraved gold
    const whiteTileMat = addMat(
      new THREE.MeshPhysicalMaterial({
        map: carraraPbr.map,
        bumpMap: carraraPbr.bumpMap,
        bumpScale: 0.026,
        roughnessMap: carraraPbr.roughnessMap,
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.04,
        clearcoat: 0.45,
        clearcoatRoughness: 0.16,
      })
    );
    const blackTileMat = addMat(
      new THREE.MeshPhysicalMaterial({
        map: obsidianPbr.map,
        bumpMap: obsidianPbr.bumpMap,
        bumpScale: 0.03,
        roughnessMap: obsidianPbr.roughnessMap,
        color: 0xffffff,
        roughness: 0.22,
        metalness: 0.1,
        clearcoat: 0.55,
        clearcoatRoughness: 0.14,
      })
    );
    const whitePieceMat = addMat(
      new THREE.MeshPhysicalMaterial({
        map: carraraPbr.map,
        bumpMap: carraraPbr.bumpMap,
        bumpScale: 0.022,
        roughnessMap: carraraPbr.roughnessMap,
        color: 0xfbf8f1,
        roughness: 0.28,
        metalness: 0.04,
        clearcoat: 0.38,
      })
    );
    const blackPieceMat = addMat(
      new THREE.MeshPhysicalMaterial({
        map: obsidianPbr.map,
        bumpMap: obsidianPbr.bumpMap,
        bumpScale: 0.028,
        roughnessMap: obsidianPbr.roughnessMap,
        color: 0x1a262c,
        roughness: 0.25,
        metalness: 0.12,
        clearcoat: 0.48,
      })
    );
    const goldMat = addMat(
      new THREE.MeshPhysicalMaterial({
        map: carvedGoldPbr.map,
        bumpMap: carvedGoldPbr.bumpMap,
        bumpScale: 0.022,
        roughnessMap: carvedGoldPbr.roughnessMap,
        color: 0xe8c05a,
        roughness: 0.2,
        metalness: 0.94,
        anisotropy: 0.72,
        clearcoat: 0.48,
        clearcoatRoughness: 0.14,
      })
    );
    const feltMat = addMat(
      new THREE.MeshStandardMaterial({
        color: 0x184739,
        roughness: 0.94,
        metalness: 0.0,
      })
    );
    const frameMat = addMat(
      new THREE.MeshStandardMaterial({
        map: basaltPbr.map,
        bumpMap: basaltPbr.bumpMap,
        bumpScale: 0.04,
        roughnessMap: basaltPbr.roughnessMap,
        color: 0x202530,
        roughness: 0.5,
        metalness: 0.18,
      })
    );

    // Carved Basalt Board Plinth, Lower Stepped Skirt & Gold Corner Caps
    const boardPlinth = new THREE.Mesh(addGeo(new THREE.BoxGeometry(9.45, 0.34, 9.45)), frameMat);
    boardPlinth.position.y = -0.17;
    boardPlinth.receiveShadow = true;
    boardPlinth.castShadow = true;
    scene.add(boardPlinth);

    const plinthSkirt = new THREE.Mesh(addGeo(new THREE.BoxGeometry(9.85, 0.12, 9.85)), frameMat);
    plinthSkirt.position.y = -0.30;
    plinthSkirt.receiveShadow = true;
    scene.add(plinthSkirt);

    const goldBezel = new THREE.Mesh(addGeo(new THREE.BoxGeometry(8.26, 0.065, 8.26)), goldMat);
    goldBezel.position.y = -0.025;
    goldBezel.receiveShadow = true;
    scene.add(goldBezel);

    const cornerCapGeo = addGeo(new THREE.BoxGeometry(0.46, 0.10, 0.46));
    const cornerFinialGeo = addGeo(new THREE.OctahedronGeometry(0.11));
    [
      [-4.65, -4.65],
      [4.65, -4.65],
      [-4.65, 4.65],
      [4.65, 4.65],
    ].forEach(([cx, cz]) => {
      const cap = new THREE.Mesh(cornerCapGeo, goldMat);
      cap.position.set(cx, 0.02, cz);
      scene.add(cap);
      const gem = new THREE.Mesh(cornerFinialGeo, goldMat);
      gem.position.set(cx, 0.12, cz);
      scene.add(gem);
    });

    // 64 Board Squares + Clickable Layer 1 Proxies + Highlight Overlays
    const boardGroup = new THREE.Group();
    scene.add(boardGroup);
    const squareTileGeo = addGeo(new THREE.BoxGeometry(0.99, 0.06, 0.99));
    const ringGeo = addGeo(new THREE.RingGeometry(0.22, 0.32, 28));
    const selectGeo = addGeo(new THREE.RingGeometry(0.37, 0.44, 32));
    const checkGeo = addGeo(new THREE.RingGeometry(0.32, 0.46, 32));

    const legalMat = addMat(
      new THREE.MeshBasicMaterial({
        color: 0xf4c855,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const selectedMat = addMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const lastMoveMat = addMat(
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const checkMat = addMat(
      new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );

    const clickables: THREE.Object3D[] = [];
    const legalRings: THREE.Mesh[] = [];
    const selectedRing = new THREE.Mesh(selectGeo, selectedMat);
    selectedRing.rotation.x = -Math.PI / 2;
    selectedRing.position.y = 0.025;
    selectedRing.visible = false;
    scene.add(selectedRing);

    const lastFromRing = new THREE.Mesh(selectGeo, lastMoveMat);
    lastFromRing.rotation.x = -Math.PI / 2;
    lastFromRing.position.y = 0.018;
    lastFromRing.visible = false;
    scene.add(lastFromRing);

    const lastToRing = new THREE.Mesh(selectGeo, lastMoveMat);
    lastToRing.rotation.x = -Math.PI / 2;
    lastToRing.position.y = 0.018;
    lastToRing.visible = false;
    scene.add(lastToRing);

    const checkRing = new THREE.Mesh(checkGeo, checkMat);
    checkRing.rotation.x = -Math.PI / 2;
    checkRing.position.y = 0.022;
    checkRing.visible = false;
    scene.add(checkRing);

    for (let idx = 0; idx < 64; idx += 1) {
      const row = Math.floor(idx / 8);
      const col = idx % 8;
      const isLight = (row + col) % 2 === 0;
      const { x, z } = squareToWorld(idx);
      const sq = squareName(idx);

      const tile = new THREE.Mesh(squareTileGeo, isLight ? whiteTileMat : blackTileMat);
      tile.position.set(x, -0.03, z);
      tile.receiveShadow = true;
      tile.userData.square = sq;
      tile.layers.enable(1);
      boardGroup.add(tile);
      clickables.push(tile);

      const ring = new THREE.Mesh(ringGeo, legalMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.022, z);
      ring.visible = false;
      scene.add(ring);
      legalRings.push(ring);
    }

    // Inlaid File & Rank Coordinates on the Frame Rim
    const coordGeo = addGeo(new THREE.PlaneGeometry(0.42, 0.42));
    const filesArr = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    for (let i = 0; i < 8; i += 1) {
      const fileTex = addTex(createCoordinatePlaqueTexture(filesArr[i], maxAniso));
      const fileMat = addMat(new THREE.MeshBasicMaterial({ map: fileTex }));
      const filePlane = new THREE.Mesh(coordGeo, fileMat);
      filePlane.rotation.x = -Math.PI / 2;
      filePlane.position.set((i - BOARD_OFFSET) * SQUARE_SIZE, 0.006, 4.38);
      scene.add(filePlane);

      const rankTex = addTex(createCoordinatePlaqueTexture(String(8 - i), maxAniso));
      const rankMat = addMat(new THREE.MeshBasicMaterial({ map: rankTex }));
      const rankPlane = new THREE.Mesh(coordGeo, rankMat);
      rankPlane.rotation.x = -Math.PI / 2;
      rankPlane.position.set(-4.38, 0.006, (i - BOARD_OFFSET) * SQUARE_SIZE);
      scene.add(rankPlane);
    }

    // Dynamic Pieces Layer with Smooth Position Damping
    const piecesLayer = new THREE.Group();
    scene.add(piecesLayer);

    interface ActivePieceSlot {
      key: string;
      type: ChessPieceType;
      color: ChessColor;
      group: THREE.Group;
      targetX: number;
      targetZ: number;
    }

    let renderedSlots: ActivePieceSlot[] = [];
    let lastBoardSig = '';
    let lastCameraPreset: 'WHITE' | 'BLACK' | 'TOP' | 'SANCTUARY' = cameraPresetRef.current;
    let cameraAnimating = false;
    const targetCamPos = new THREE.Vector3(0, 7.6, 8.2);

    const setCameraTargetForPreset = (preset: 'WHITE' | 'BLACK' | 'TOP' | 'SANCTUARY') => {
      if (preset === 'WHITE') targetCamPos.set(0, 7.6, 8.2);
      else if (preset === 'BLACK') targetCamPos.set(0, 7.6, -8.2);
      else if (preset === 'TOP') targetCamPos.set(0, 12.2, 0.8);
      else targetCamPos.set(7.4, 6.2, 8.8);
      cameraAnimating = true;
    };
    setCameraTargetForPreset(lastCameraPreset);

    controls.addEventListener('start', () => {
      cameraAnimating = false;
    });

    const syncBoardToThree = () => {
      const st = stateRef.current;
      const selSq = selectedSqRef.current;
      const legalSet = legalTargetsRef.current;

      // Sync Camera preset trigger
      if (cameraPresetRef.current !== lastCameraPreset) {
        lastCameraPreset = cameraPresetRef.current;
        setCameraTargetForPreset(lastCameraPreset);
      }

      // Update highlights
      if (selSq) {
        const sIdx = parseSquare(selSq);
        if (sIdx >= 0) {
          const { x, z } = squareToWorld(sIdx);
          selectedRing.position.set(x, 0.025, z);
          selectedRing.visible = true;
        }
      } else {
        selectedRing.visible = false;
      }

      const lastMove = st.history[st.history.length - 1];
      if (lastMove) {
        const fIdx = parseSquare(lastMove.from);
        const tIdx = parseSquare(lastMove.to);
        if (fIdx >= 0 && tIdx >= 0) {
          const fp = squareToWorld(fIdx);
          const tp = squareToWorld(tIdx);
          lastFromRing.position.set(fp.x, 0.018, fp.z);
          lastToRing.position.set(tp.x, 0.018, tp.z);
          lastFromRing.visible = true;
          lastToRing.visible = true;
        }
      } else {
        lastFromRing.visible = false;
        lastToRing.visible = false;
      }

      if (st.inCheck) {
        const kIdx = st.board.findIndex((p) => p && p.color === st.turn && p.type === 'k');
        if (kIdx >= 0) {
          const kp = squareToWorld(kIdx);
          checkRing.position.set(kp.x, 0.022, kp.z);
          checkRing.visible = true;
        } else {
          checkRing.visible = false;
        }
      } else {
        checkRing.visible = false;
      }

      for (let i = 0; i < 64; i += 1) {
        legalRings[i].visible = legalSet.has(squareName(i));
      }

      // Sync 3D piece meshes when board layout changes
      const sig = st.board.map((p) => (p ? `${p.color}${p.type}` : '.')).join('');
      if (sig === lastBoardSig) return;
      lastBoardSig = sig;

      const remainingOld = [...renderedSlots];
      const nextSlots: ActivePieceSlot[] = [];

      for (let idx = 0; idx < 64; idx += 1) {
        const piece = st.board[idx];
        if (!piece) continue;
        const { x, z } = squareToWorld(idx);

        // Reuse existing mesh at same square first, then nearest matching type+color
        let matchIdx = remainingOld.findIndex(
          (slot) =>
            slot.type === piece.type &&
            slot.color === piece.color &&
            Math.abs(slot.targetX - x) < 0.05 &&
            Math.abs(slot.targetZ - z) < 0.05
        );
        if (matchIdx < 0) {
          matchIdx = remainingOld.findIndex(
            (slot) => slot.type === piece.type && slot.color === piece.color
          );
        }

        if (matchIdx >= 0) {
          const reused = remainingOld.splice(matchIdx, 1)[0];
          reused.targetX = x;
          reused.targetZ = z;
          if (reduceMotion || isSoftwareGl) {
            reused.group.position.set(x, 0, z);
          }
          nextSlots.push(reused);
        } else {
          const pieceGroup = buildStatuesquePieceGroup(
            piece.type,
            piece.color,
            piece.color === 'w' ? whitePieceMat : blackPieceMat,
            goldMat,
            feltMat,
            disposables
          );
          pieceGroup.position.set(x, 0, z);
          pieceGroup.traverse((obj) => {
            obj.layers.enable(1);
            obj.userData.squareIndexFn = () => worldToSquareIndex(pieceGroup.position.x, pieceGroup.position.z);
          });
          piecesLayer.add(pieceGroup);
          clickables.push(pieceGroup);
          nextSlots.push({
            key: `${piece.color}_${piece.type}_${idx}`,
            type: piece.type,
            color: piece.color,
            group: pieceGroup,
            targetX: x,
            targetZ: z,
          });
        }
      }

      // Remove captured or replaced meshes
      remainingOld.forEach((oldSlot) => {
        piecesLayer.remove(oldSlot.group);
        const cIdx = clickables.indexOf(oldSlot.group);
        if (cIdx >= 0) clickables.splice(cIdx, 1);
      });
      renderedSlots = nextSlots;
    };

    syncBoardToThree();
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting on pointerup (only when pointer did not drag OrbitControls)
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const mouse = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 7) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects(clickables, true);
      if (hits.length === 0) return;

      let obj: THREE.Object3D | null = hits[0].object;
      let resolvedSq = '';
      while (obj) {
        if (typeof obj.userData.square === 'string') {
          resolvedSq = obj.userData.square;
          break;
        }
        if (typeof obj.userData.squareIndexFn === 'function') {
          const idx = obj.userData.squareIndexFn() as number;
          if (idx >= 0) resolvedSq = squareName(idx);
          break;
        }
        obj = obj.parent;
      }
      if (!resolvedSq) {
        const ptIdx = worldToSquareIndex(hits[0].point.x, hits[0].point.z);
        if (ptIdx >= 0) resolvedSq = squareName(ptIdx);
      }
      if (resolvedSq) {
        squareActionRef.current(resolvedSq);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Coalesced On-Demand & Transition Render Loop (respecting software WebGL pacing)
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastClockMs = performance.now();
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const nowMs = performance.now();
        const delta = Math.min(0.08, Math.max(0.001, (nowMs - lastClockMs) / 1000));
        lastClockMs = nowMs;

        syncBoardToThree();

        let stillMoving = false;
        if (!reduceMotion && !isSoftwareGl) {
          for (const slot of renderedSlots) {
            const dx = Math.abs(slot.group.position.x - slot.targetX);
            const dz = Math.abs(slot.group.position.z - slot.targetZ);
            if (dx > 0.004 || dz > 0.004) {
              slot.group.position.x = THREE.MathUtils.damp(slot.group.position.x, slot.targetX, 11, delta);
              slot.group.position.z = THREE.MathUtils.damp(slot.group.position.z, slot.targetZ, 11, delta);
              stillMoving = true;
            } else {
              slot.group.position.x = slot.targetX;
              slot.group.position.z = slot.targetZ;
            }
          }
        }

        if (cameraAnimating) {
          if (reduceMotion || isSoftwareGl) {
            camera.position.copy(targetCamPos);
            cameraAnimating = false;
          } else {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 7, delta);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 7, delta);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 7, delta);
            if (camera.position.distanceTo(targetCamPos) < 0.03) {
              camera.position.copy(targetCamPos);
              cameraAnimating = false;
            } else {
              stillMoving = true;
            }
          }
        }

        sanctuary.update(nowMs * 0.001, delta, reduceMotion);

        const controlsMoving = controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!reduceMotion || renderDirty || stillMoving || controlsMoving) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    triggerSyncRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const handleResize = () => {
      if (!mount || disposed) return;
      const w = Math.max(320, mount.clientWidth || 680);
      const h = Math.max(380, mount.clientHeight || 480);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(mount);

    requestRender();

    return () => {
      disposed = true;
      triggerSyncRenderRef.current = null;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      envTarget.dispose();
      disposables.geometries.forEach((g) => g.dispose());
      disposables.materials.forEach((m) => m.dispose());
      disposables.textures.forEach((t) => t.dispose());
      renderer.dispose();
      if (mount) mount.innerHTML = '';
    };
  }, [board2DFallback]);

  const handleResetAiMatch = () => {
    setAiState(createInitialChessState());
    setSelectedSquare(null);
    lastReportedMatchRef.current = '';
  };

  const handleCopyRoomCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      notify(`Copied Wizard Chess room code ${code}. Share it with a classmate to play!`, 'success');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      notify(`Room code: ${code}`, 'info');
    }
  };

  // Live clock adjusted smoothly between server snapshots
  const displayWhiteTimeMs = useMemo(() => {
    if (!liveRoom) return 10 * 60_000;
    if (liveRoom.status !== 'PLAYING' || liveRoom.state.turn !== 'w') return liveRoom.whiteTimeMs;
    return Math.max(0, liveRoom.whiteTimeMs - (localClockNow ? 0 : 0));
  }, [liveRoom, localClockNow]);

  const displayBlackTimeMs = useMemo(() => {
    if (!liveRoom) return 10 * 60_000;
    return liveRoom.blackTimeMs;
  }, [liveRoom, localClockNow]);

  const statusHeadline = useMemo(() => {
    if (arenaMode === 'LIVE') {
      if (!liveRoom) {
        return wsConnected
          ? `Connected as ${myHandle || 'Scholar'} — Create a table or enter a 6-character code`
          : wsConnecting
          ? 'Connecting to Campus Chess Lobby...'
          : 'Connect to play live 3D marble chess with classmates across campuses';
      }
      if (liveRoom.status === 'WAITING') {
        return `Waiting for challenger · Share Room Code ${liveRoom.code}`;
      }
      if (liveRoom.status === 'FINISHED') {
        return `Match Complete · ${liveRoom.finishReason}`;
      }
      return `${liveRoom.state.turn === 'w' ? 'White' : 'Black'} to move${
        liveRoom.state.inCheck ? ' (CHECK!)' : ''
      } · Your seat: ${
        liveRoom.yourColor === 'w'
          ? 'White Marble'
          : liveRoom.yourColor === 'b'
          ? 'Obsidian Marble'
          : 'Spectator'
      }`;
    }

    if (aiState.status === 'CHECKMATE') {
      return aiState.winner === playerSide
        ? 'Checkmate! You defeated the Wizard AI.'
        : 'Checkmate! Wizard AI claimed the board.';
    }
    if (aiState.status !== 'ACTIVE') {
      return `Match Drawn (${aiState.status.replace('DRAW_', '')})`;
    }
    if (aiThinking) return `Wizard AI (${difficulty}) is calculating...`;
    return `${aiState.turn === 'w' ? 'White Marble' : 'Obsidian Marble'} to move${
      aiState.inCheck ? ' · CHECK!' : ''
    }`;
  }, [arenaMode, liveRoom, wsConnected, wsConnecting, myHandle, aiState, playerSide, aiThinking, difficulty]);

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
      {/* Top Mode & Match Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 font-display text-lg font-bold text-slate-900 dark:text-white">
            <Crown className="h-5 w-5 text-amber-500" />
            <span>3D Statuesque Wizard Chess — Marble &amp; 24k Gold</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">{statusHeadline}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setArenaMode('AI')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              arenaMode === 'AI'
                ? `${palette.primaryBg} text-white`
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Play vs Wizard AI</span>
          </button>
          <button
            type="button"
            onClick={() => setArenaMode('LIVE')}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              arenaMode === 'LIVE'
                ? `${palette.primaryBg} text-white`
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Student Live Lobby</span>
          </button>
        </div>
      </div>

      {/* Mode Specific Controls Bar */}
      {arenaMode === 'AI' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Wizard Rank:</span>
            {(['APPRENTICE', 'SCHOLAR', 'GRANDMASTER'] as ChessDifficulty[]).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setDifficulty(tier);
                  setAiState(createInitialChessState());
                  setSelectedSquare(null);
                  lastReportedMatchRef.current = '';
                }}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  difficulty === tier
                    ? 'bg-amber-600 text-white'
                    : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const nextSide: ChessColor = playerSide === 'w' ? 'b' : 'w';
                setPlayerSide(nextSide);
                setCameraPreset(nextSide === 'w' ? 'WHITE' : 'BLACK');
                setAiState(createInitialChessState());
                setSelectedSquare(null);
                lastReportedMatchRef.current = '';
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Side: {playerSide === 'w' ? 'White Marble' : 'Obsidian Marble'}
            </button>
            <select
              value={promotionChoice}
              onChange={(e) => setPromotionChoice(e.target.value as ChessPromotionType)}
              aria-label="Pawn promotion piece"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="q">Promote → Queen</option>
              <option value="r">Promote → Rook</option>
              <option value="b">Promote → Bishop</option>
              <option value="n">Promote → Knight</option>
            </select>
            <button
              type="button"
              onClick={handleResetAiMatch}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 dark:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>New Board</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
          {wsError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
              {wsError}
            </div>
          )}

          {!liveRoom ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span>Anonymous Campus Handle: {myHandle || 'Connecting...'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void connectLiveChess()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-100 dark:border-slate-700"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    value={newTableTitle}
                    onChange={(e) => setNewTableTitle(e.target.value)}
                    placeholder="Table title (optional, e.g. STEM Club Match)"
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <select
                    value={newTableVisibility}
                    onChange={(e) => setNewTableVisibility(e.target.value as 'PUBLIC' | 'PRIVATE')}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="PUBLIC">Public Lobby</option>
                    <option value="PRIVATE">Private Code Only</option>
                  </select>
                  <button
                    type="button"
                    disabled={!wsConnected}
                    onClick={() =>
                      wsRef.current?.send(
                        JSON.stringify({
                          type: 'CREATE_ROOM',
                          title: newTableTitle,
                          visibility: newTableVisibility,
                        })
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create Room</span>
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter 6-char room code (e.g. WZ82KP)"
                    maxLength={8}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 font-mono uppercase dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={!wsConnected || joinCodeInput.trim().length < 4}
                    onClick={() =>
                      wsRef.current?.send(
                        JSON.stringify({ type: 'JOIN_BY_CODE', code: joinCodeInput.trim() })
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <Swords className="h-3.5 w-3.5" />
                    <span>Join Code</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  Active Open Tables ({lobbyRooms.length})
                </div>
                {lobbyRooms.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-500 dark:border-slate-800">
                    No public tables open right now. Create a room above and share your 6-character code!
                  </div>
                ) : (
                  <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                    {lobbyRooms.map((r) => (
                      <div
                        key={r.code}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900 dark:text-white">
                            {r.title} <span className="font-mono text-[10px] text-amber-600">#{r.code}</span>
                          </div>
                          <div className="truncate text-[10px] text-slate-500">
                            {r.whiteHandle} ({r.whiteSchool}) {r.blackHandle ? `vs ${r.blackHandle}` : '· 1 seat open'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            wsRef.current?.send(JSON.stringify({ type: 'JOIN_ROOM', code: r.code }))
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 dark:bg-slate-700"
                        >
                          {r.seatsOpen > 0 ? <Swords className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          <span>{r.seatsOpen > 0 ? 'Challenge' : 'Spectate'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 font-mono font-bold text-amber-800 dark:text-amber-300">
                  CODE: {liveRoom.code}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyRoomCode(liveRoom.code)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-100 dark:border-slate-700"
                >
                  {copiedCode ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                </button>
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  White: {liveRoom.whiteHandle} ({formatClockMs(displayWhiteTimeMs)}) · Black: {liveRoom.blackHandle} ({formatClockMs(displayBlackTimeMs)})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {liveRoom.status === 'PLAYING' && liveRoom.yourColor !== 'SPECTATOR' && (
                  <button
                    type="button"
                    onClick={() => wsRef.current?.send(JSON.stringify({ type: 'RESIGN' }))}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-1 font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                  >
                    <Flag className="h-3 w-3" />
                    <span>Resign</span>
                  </button>
                )}
                {liveRoom.status === 'FINISHED' && liveRoom.yourColor !== 'SPECTATOR' && (
                  <button
                    type="button"
                    onClick={() => wsRef.current?.send(JSON.stringify({ type: 'OFFER_REMATCH' }))}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Rematch ({liveRoom.rematchVotesCount}/2)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => wsRef.current?.send(JSON.stringify({ type: 'LEAVE_ROOM' }))}
                  className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  Leave Table
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main 3D Board Viewport + Single Collapsible Bottom Dock (NO backdrop-filter over canvas) */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0b0e16]">
        {/* Minimal Top-Left Turn Badge */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-xl border border-slate-700/80 bg-[#0f172a]/90 px-3 py-1.5 text-[11px] font-semibold text-slate-100">
          <span>{activeState.turn === 'w' ? 'White Marble Turn' : 'Obsidian Marble Turn'}</span>
          {activeState.inCheck && <span className="ml-2 text-rose-400">· CHECK</span>}
          {selectedSquare && <span className="ml-2 text-amber-300">· Selected {selectedSquare.toUpperCase()}</span>}
        </div>

        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen Board (F)'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#0f172a]/90 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-slate-800"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>
        )}

        {!board2DFallback ? (
          <div
            ref={mountRef}
            className={`w-full cursor-grab active:cursor-grabbing ${
              isFullscreen ? 'h-[calc(100vh-220px)] min-h-[460px]' : 'h-[450px] sm:h-[520px]'
            }`}
            aria-label="3D Obsidian Sanctuary Marble and Gold Wizard Chess Board"
          />
        ) : (
          <div className="flex flex-col items-center justify-center p-5">
            <div className="grid grid-cols-8 overflow-hidden rounded-xl border-2 border-amber-500/70 shadow-lg">
              {Array.from({ length: 64 }).map((_, idx) => {
                const row = Math.floor(idx / 8);
                const col = idx % 8;
                const sq = squareName(idx);
                const piece = activeState.board[idx];
                const isLight = (row + col) % 2 === 0;
                const isSelected = selectedSquare === sq;
                const isLegal = legalTargetSet.has(sq);
                return (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => handleSquareAction(sq)}
                    aria-label={`Square ${sq}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}` : ''}`}
                    className={`relative flex h-11 w-11 items-center justify-center text-2xl transition sm:h-13 sm:w-13 ${
                      isSelected
                        ? 'bg-sky-400/80 text-slate-950'
                        : isLight
                        ? 'bg-[#ede5d5] text-slate-900'
                        : 'bg-[#26353a] text-amber-100'
                    }`}
                  >
                    {piece ? (
                      <span
                        className={
                          piece.color === 'w'
                            ? 'drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)] text-white'
                            : 'text-slate-950'
                        }
                      >
                        {PIECE_UNICODE[piece.color][piece.type]}
                      </span>
                    ) : null}
                    {isLegal && (
                      <span className="pointer-events-none absolute h-3.5 w-3.5 rounded-full bg-amber-400/90 ring-2 ring-slate-900/40" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Single Collapsible Bottom Dock */}
        <div
          className="absolute bottom-3 left-1/2 z-10 flex w-[min(94%,780px)] -translate-x-1/2 flex-col items-center"
        >
          <button
            type="button"
            onClick={() => setHudCollapsed((c) => !c)}
            className="mb-1 inline-flex items-center gap-1 rounded-t-lg border border-b-0 border-slate-700 bg-[#0f172a] px-3 py-1 text-[10px] font-semibold text-slate-300 hover:text-white"
          >
            {hudCollapsed ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            <span>{hudCollapsed ? 'Show Camera & Board Controls' : 'Hide Controls'}</span>
          </button>

          {!hudCollapsed && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700/90 bg-[#0f172a]/95 px-3 py-2 text-[11px] text-slate-200">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['WHITE', 'BLACK', 'TOP', 'SANCTUARY'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCameraPreset(preset)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      cameraPreset === preset
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {preset === 'WHITE'
                      ? 'White Side'
                      : preset === 'BLACK'
                      ? 'Black Side'
                      : preset === 'TOP'
                      ? 'Top View'
                      : 'Sanctuary'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setBoard2DFallback((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 font-semibold text-amber-200 hover:bg-slate-700"
              >
                <Grid2x2 className="h-3.5 w-3.5" />
                <span>{board2DFallback ? 'Return to 3D Marble Board' : '2D Accessible Board'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Captured Pieces & SAN Move Notation Strip */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="font-bold text-slate-800 dark:text-slate-100">Captured Trophies</div>
          <div className="mt-1 flex flex-wrap gap-3 text-base">
            <span title="Captured by White">
              <span className="mr-1 text-[10px] font-bold uppercase text-slate-400">White:</span>
              {activeState.capturedByWhite.length === 0
                ? '—'
                : activeState.capturedByWhite.map((t, i) => <span key={i}>{PIECE_UNICODE.b[t]}</span>)}
            </span>
            <span title="Captured by Black">
              <span className="mr-1 text-[10px] font-bold uppercase text-slate-400">Black:</span>
              {activeState.capturedByBlack.length === 0
                ? '—'
                : activeState.capturedByBlack.map((t, i) => <span key={i}>{PIECE_UNICODE.w[t]}</span>)}
            </span>
          </div>
        </div>
        <div>
          <div className="font-bold text-slate-800 dark:text-slate-100">
            Notation Log ({activeState.history.length} plies)
          </div>
          <div className="mt-1 max-h-16 overflow-y-auto font-mono text-[11px] text-slate-600 dark:text-slate-300">
            {activeState.history.length === 0
              ? 'Tap any White piece to highlight legal squares and drag to orbit the marble board.'
              : activeState.history
                  .map((m, idx) => (idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ${m.san}` : m.san))
                  .join(' ')}
          </div>
        </div>
      </div>
    </div>
  );
};
