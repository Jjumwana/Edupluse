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
  applyCheckersMove,
  chooseBestCheckersAiMove,
  createInitialCheckersState,
  getLegalCheckersMoves,
  getLegalCheckersMovesForSquare,
  isDarkPlayableSquare,
  squareCoordName,
  type CheckersColor,
  type CheckersDifficulty,
  type CheckersMoveInput,
  type CheckersState,
} from '../../lib/checkersEngine';
import {
  buildObsidianSanctuaryEnvironment,
  createStonePBRSet,
  trackGeo,
  trackMat,
  trackTex,
  type ThreeDisposablePool,
} from '../../lib/obsidianTemple3D';
import { RolePalette, ToastKind } from '../../lib/roleTheme';

interface CheckersLobbyRoom {
  code: string;
  gameType?: 'chess' | 'checkers';
  title: string;
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  whiteHandle: string;
  whiteSchool: string;
  blackHandle: string | null;
  blackSchool: string | null;
  movesCount: number;
  seatsOpen: number;
}

interface LiveCheckersRoomSnapshot {
  code: string;
  title: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  winnerSide: CheckersColor | 'draw' | null;
  finishReason: string;
  whiteHandle: string;
  whiteSchool: string;
  blackHandle: string;
  blackSchool: string;
  whiteConnected: boolean;
  blackConnected: boolean;
  whiteTimeMs: number;
  blackTimeMs: number;
  yourColor: CheckersColor | 'SPECTATOR';
  rematchVotesCount: number;
  state: CheckersState;
}

export interface MarbleCheckersMatchSummary {
  score: number;
  streak: number;
  moves: number;
  outcome: 'WIN' | 'DRAW' | 'LOSS';
  difficulty: CheckersDifficulty;
}

interface MarbleCheckers3DProps {
  palette: RolePalette;
  muted: boolean;
  notify: (message: string, kind?: ToastKind) => void;
  onMatchComplete: (summary: MarbleCheckersMatchSummary) => void;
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

function createCoordinatePlaqueTexture(label: string, maxAnisotropy: number): THREE.CanvasTexture {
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

function buildCheckerTokenGroup(
  king: boolean,
  stoneMat: THREE.Material,
  goldMat: THREE.Material,
  feltMat: THREE.Material,
  disposables: ThreeDisposablePool
): THREE.Group {
  const group = new THREE.Group();
  const geo = <T extends THREE.BufferGeometry>(g: T): T => trackGeo(disposables, g);

  // Felt pad flush at y = 0
  const felt = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.37, 0.38, 0.02, 28)), feltMat);
  felt.position.y = 0.01;
  group.add(felt);

  // Concentric sculpted checker disc lathe profile
  const discPts: THREE.Vector2[] = [
    new THREE.Vector2(0.375, 0.02),
    new THREE.Vector2(0.375, 0.135),
    new THREE.Vector2(0.335, 0.165),
    new THREE.Vector2(0.255, 0.165),
    new THREE.Vector2(0.235, 0.145),
    new THREE.Vector2(0.14, 0.145),
    new THREE.Vector2(0.115, 0.165),
    new THREE.Vector2(0.001, 0.165),
  ];
  const baseDisc = new THREE.Mesh(geo(new THREE.LatheGeometry(discPts, 32)), stoneMat);
  baseDisc.castShadow = true;
  baseDisc.receiveShadow = true;
  group.add(baseDisc);

  // Outer brass rim ring
  const outerRing = new THREE.Mesh(geo(new THREE.TorusGeometry(0.355, 0.02, 10, 30)), goldMat);
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = 0.142;
  group.add(outerRing);

  // Inner recessed gold crest ring
  const crestRing = new THREE.Mesh(geo(new THREE.TorusGeometry(0.185, 0.014, 8, 24)), goldMat);
  crestRing.rotation.x = Math.PI / 2;
  crestRing.position.y = 0.155;
  group.add(crestRing);

  if (king) {
    // Double-stacked sovereign crown tier
    const crownTier = new THREE.Mesh(geo(new THREE.LatheGeometry(discPts, 32)), stoneMat);
    crownTier.position.y = 0.15;
    crownTier.castShadow = true;
    crownTier.receiveShadow = true;
    group.add(crownTier);

    const upperRing = new THREE.Mesh(geo(new THREE.TorusGeometry(0.355, 0.022, 10, 30)), goldMat);
    upperRing.rotation.x = Math.PI / 2;
    upperRing.position.y = 0.295;
    group.add(upperRing);

    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2;
      const pearl = new THREE.Mesh(geo(new THREE.SphereGeometry(0.036, 10, 10)), goldMat);
      pearl.position.set(Math.cos(ang) * 0.21, 0.34, Math.sin(ang) * 0.21);
      group.add(pearl);
    }

    const crownGem = new THREE.Mesh(geo(new THREE.OctahedronGeometry(0.085)), goldMat);
    crownGem.position.y = 0.39;
    group.add(crownGem);
  }

  return group;
}

function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const MarbleCheckers3D: React.FC<MarbleCheckers3DProps> = ({
  palette,
  muted,
  notify,
  onMatchComplete,
  isFullscreen = false,
  onToggleFullscreen,
}) => {
  const [arenaMode, setArenaMode] = useState<'AI' | 'LIVE'>('AI');
  const [difficulty, setDifficulty] = useState<CheckersDifficulty>('SCHOLAR');
  const [playerSide, setPlayerSide] = useState<CheckersColor>('w');
  const [aiState, setAiState] = useState<CheckersState>(() => createInitialCheckersState());
  const [aiThinking, setAiThinking] = useState(false);

  // Live Lobby state
  const [wsConnected, setWsConnected] = useState(false);
  const [wsConnecting, setWsConnecting] = useState(false);
  const [wsError, setWsError] = useState('');
  const [myHandle, setMyHandle] = useState('');
  const [lobbyRooms, setLobbyRooms] = useState<CheckersLobbyRoom[]>([]);
  const [liveRoom, setLiveRoom] = useState<LiveCheckersRoomSnapshot | null>(null);
  const [newTableTitle, setNewTableTitle] = useState('');
  const [newTableVisibility, setNewTableVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Board Interaction & View state
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [board2DFallback, setBoard2DFallback] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<'WHITE' | 'BLACK' | 'TOP' | 'SANCTUARY'>('WHITE');
  const [localClockNow, setLocalClockNow] = useState(() => Date.now());

  const mountRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const lastReportedMatchRef = useRef<string>('');
  const streakRef = useRef<number>(0);

  const activeState: CheckersState =
    arenaMode === 'LIVE' && liveRoom ? liveRoom.state : aiState;

  const activePlayerColor: CheckersColor | 'SPECTATOR' =
    arenaMode === 'LIVE' ? (liveRoom?.yourColor ?? 'SPECTATOR') : playerSide;

  const allLegalMoves = useMemo<CheckersMoveInput[]>(() => getLegalCheckersMoves(activeState), [activeState]);
  const captureMandatory = useMemo(
    () => allLegalMoves.some((m) => m.captures.length > 0),
    [allLegalMoves]
  );

  const legalMovesForSelected = useMemo<CheckersMoveInput[]>(() => {
    if (selectedIdx === null) return [];
    return getLegalCheckersMovesForSquare(activeState, selectedIdx);
  }, [activeState, selectedIdx]);

  const legalTargetSet = useMemo(
    () => new Set(legalMovesForSelected.map((m) => m.to)),
    [legalMovesForSelected]
  );

  const mandatoryOriginSet = useMemo(() => {
    if (!captureMandatory || activeState.turn !== activePlayerColor) return new Set<number>();
    return new Set(allLegalMoves.filter((m) => m.captures.length > 0).map((m) => m.from));
  }, [allLegalMoves, captureMandatory, activeState.turn, activePlayerColor]);

  // Auto-select multi-jump chain square so player clearly sees continuing jumps
  useEffect(() => {
    if (activeState.status === 'ACTIVE' && activeState.turn === activePlayerColor && activeState.activeChainSquare !== null) {
      setSelectedIdx(activeState.activeChainSquare);
    }
  }, [activeState.activeChainSquare, activeState.status, activeState.turn, activePlayerColor]);

  useEffect(() => {
    if (arenaMode !== 'LIVE' || !liveRoom || liveRoom.status !== 'PLAYING') return;
    const id = window.setInterval(() => setLocalClockNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [arenaMode, liveRoom?.status]);

  const connectLiveCheckers = useCallback(async () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'LIST_LOBBY', gameType: 'checkers' }));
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
      ws.send(JSON.stringify({ type: 'AUTH', idToken, gameType: 'checkers' }));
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
          setLobbyRooms((data.rooms as CheckersLobbyRoom[]) || []);
        } else if (data.type === 'LOBBY_UPDATE') {
          setLobbyRooms((data.rooms as CheckersLobbyRoom[]) || []);
        } else if (data.type === 'ROOM_STATE') {
          const room = data.room as LiveCheckersRoomSnapshot;
          setLiveRoom(room);
          setSelectedIdx(null);
          if (room.yourColor === 'b') setCameraPreset('BLACK');
          else if (room.yourColor === 'w') setCameraPreset('WHITE');
          const lastMove = room.state.history[room.state.history.length - 1];
          if (room.status === 'FINISHED') arcadeAudio.play('win', muted, 2);
          else if (lastMove?.promoted) arcadeAudio.play('crown', muted, 2);
          else if (lastMove && lastMove.captures.length > 0) arcadeAudio.play('capture', muted, 1);
          else if (lastMove) arcadeAudio.play('move', muted, 1);
        } else if (data.type === 'LEFT_ROOM') {
          setLiveRoom(null);
          setSelectedIdx(null);
        } else if (data.type === 'ERROR') {
          setWsError(String(data.error || 'Live checkers message rejected.'));
          setWsConnecting(false);
        }
      } catch {
        // Ignore malformed server frame
      }
    };

    ws.onerror = () => {
      setWsConnecting(false);
      setWsError('Could not connect to live checkers server.');
    };

    ws.onclose = () => {
      setWsConnected(false);
      setWsConnecting(false);
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };
  }, [muted]);

  useEffect(() => {
    if (arenaMode === 'LIVE') {
      void connectLiveCheckers();
    }
  }, [arenaMode, connectLiveCheckers]);

  useEffect(() => {
    return () => {
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  // Solo AI turn driver (supports chained multi-jumps cleanly)
  useEffect(() => {
    if (arenaMode !== 'AI') return;
    if (aiState.status !== 'ACTIVE' || aiState.turn === playerSide) return;

    setAiThinking(true);
    const delayMs = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 80 : 340;
    const timer = window.setTimeout(() => {
      const move = chooseBestCheckersAiMove(aiState, difficulty);
      if (move) {
        const next = applyCheckersMove(aiState, { from: move.from, to: move.to });
        if (next) {
          setAiState(next);
          const last = next.history[next.history.length - 1];
          if (next.status === 'WIN') arcadeAudio.play('win', muted, 2);
          else if (last?.promoted) arcadeAudio.play('crown', muted, 2);
          else if (last && last.captures.length > 0) arcadeAudio.play('capture', muted, 1);
          else arcadeAudio.play('move', muted, 1);
        }
      }
      setAiThinking(false);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [arenaMode, aiState, playerSide, difficulty, muted]);

  // Record finished match score
  useEffect(() => {
    const isLiveFinished = arenaMode === 'LIVE' && liveRoom?.status === 'FINISHED' && liveRoom.yourColor !== 'SPECTATOR';
    const isAiFinished = arenaMode === 'AI' && aiState.status !== 'ACTIVE';
    if (!isLiveFinished && !isAiFinished) return;

    const myColor: CheckersColor =
      arenaMode === 'LIVE' && liveRoom ? (liveRoom.yourColor === 'b' ? 'b' : 'w') : playerSide;
    const winner = arenaMode === 'LIVE' && liveRoom ? liveRoom.winnerSide : aiState.winner;
    const movesCount = activeState.history.length;
    const matchKey =
      arenaMode === 'LIVE' && liveRoom
        ? `CK_LIVE_${liveRoom.code}_${movesCount}_${winner}_${liveRoom.finishReason}`
        : `CK_AI_${difficulty}_${playerSide}_${movesCount}_${winner}`;

    if (lastReportedMatchRef.current === matchKey) return;
    lastReportedMatchRef.current = matchKey;

    let outcome: 'WIN' | 'DRAW' | 'LOSS' = 'LOSS';
    if (winner === 'draw') outcome = 'DRAW';
    else if (winner === myColor) outcome = 'WIN';

    if (outcome === 'WIN') streakRef.current += 1;
    else if (outcome === 'LOSS') streakRef.current = 0;

    const diffMult =
      arenaMode === 'LIVE' ? 1.5 : difficulty === 'GRANDMASTER' ? 1.55 : difficulty === 'SCHOLAR' ? 1.25 : 1;
    const rawScore =
      outcome === 'WIN'
        ? Math.round((130 + Math.max(0, 48 - movesCount)) * diffMult + streakRef.current * 20)
        : outcome === 'DRAW'
        ? Math.round(60 * diffMult)
        : Math.max(15, Math.min(35, movesCount));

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
    (idx: number) => {
      if (idx < 0 || idx > 63) return;
      if (activePlayerColor === 'SPECTATOR') return;
      if (arenaMode === 'LIVE' && (!liveRoom || liveRoom.status !== 'PLAYING')) return;
      if (arenaMode === 'AI' && (aiState.status !== 'ACTIVE' || aiThinking)) return;
      if (activeState.turn !== activePlayerColor) return;

      if (selectedIdx !== null && legalTargetSet.has(idx)) {
        if (arenaMode === 'LIVE') {
          wsRef.current?.send(
            JSON.stringify({ type: 'MAKE_MOVE', from: selectedIdx, to: idx })
          );
          setSelectedIdx(null);
          return;
        }
        const next = applyCheckersMove(aiState, { from: selectedIdx, to: idx });
        if (next) {
          setAiState(next);
          setSelectedIdx(next.activeChainSquare);
          const last = next.history[next.history.length - 1];
          if (next.status === 'WIN') arcadeAudio.play('win', muted, 2);
          else if (last?.promoted) arcadeAudio.play('crown', muted, 2);
          else if (last && last.captures.length > 0) arcadeAudio.play('capture', muted, 1);
          else arcadeAudio.play('move', muted, 1);
        }
        return;
      }

      if (activeState.activeChainSquare !== null) {
        setSelectedIdx(activeState.activeChainSquare);
        return;
      }

      const piece = activeState.board[idx];
      if (piece && piece.color === activePlayerColor) {
        const hasLegalFromHere = getLegalCheckersMovesForSquare(activeState, idx).length > 0;
        if (!hasLegalFromHere && captureMandatory) {
          notify('Capture jump is mandatory — pick a glowing gold piece!', 'info');
          return;
        }
        setSelectedIdx((prev) => (prev === idx ? null : idx));
      } else {
        setSelectedIdx(null);
      }
    },
    [
      activePlayerColor,
      activeState,
      aiState,
      aiThinking,
      arenaMode,
      captureMandatory,
      legalTargetSet,
      liveRoom,
      muted,
      notify,
      selectedIdx,
    ]
  );

  // Synced refs for stable Three.js render loop
  const stateRef = useRef<CheckersState>(activeState);
  stateRef.current = activeState;
  const selectedIdxRef = useRef<number | null>(selectedIdx);
  selectedIdxRef.current = selectedIdx;
  const legalTargetsRef = useRef<Set<number>>(legalTargetSet);
  legalTargetsRef.current = legalTargetSet;
  const mandatoryOriginsRef = useRef<Set<number>>(mandatoryOriginSet);
  mandatoryOriginsRef.current = mandatoryOriginSet;
  const cameraPresetRef = useRef<'WHITE' | 'BLACK' | 'TOP' | 'SANCTUARY'>(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const squareActionRef = useRef(handleSquareAction);
  squareActionRef.current = handleSquareAction;
  const triggerSyncRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    triggerSyncRenderRef.current?.();
  }, [activeState, selectedIdx, legalTargetSet, mandatoryOriginSet, cameraPreset]);

  // ---------------------------------------------------------------------------
  // Stable Three.js WebGL Mount inside Obsidian Sanctuary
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
      notify?.('WebGL 3D unavailable on this device — switched to 2D Marble Checkers board.', 'info');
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
    controls.target.set(0, 0.25, 0);
    controls.enableDamping = !isSoftwareGl && !reduceMotion;
    controls.dampingFactor = 0.06;
    controls.minDistance = 5.5;
    controls.maxDistance = 17.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.1;
    controls.minPolarAngle = 0.16;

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

    const sanctuary = buildObsidianSanctuaryEnvironment(scene, maxAniso, disposables, isSoftwareGl);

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
        bumpScale: 0.024,
        roughnessMap: carraraPbr.roughnessMap,
        color: 0xfbf8f1,
        roughness: 0.26,
        metalness: 0.04,
        clearcoat: 0.42,
      })
    );
    const blackPieceMat = addMat(
      new THREE.MeshPhysicalMaterial({
        map: obsidianPbr.map,
        bumpMap: obsidianPbr.bumpMap,
        bumpScale: 0.028,
        roughnessMap: obsidianPbr.roughnessMap,
        color: 0x1a262c,
        roughness: 0.24,
        metalness: 0.12,
        clearcoat: 0.5,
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

    // Carved Basalt Plinth & Gold Trim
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

    const boardGroup = new THREE.Group();
    scene.add(boardGroup);
    const squareTileGeo = addGeo(new THREE.BoxGeometry(0.99, 0.06, 0.99));
    const ringGeo = addGeo(new THREE.RingGeometry(0.22, 0.33, 28));
    const selectGeo = addGeo(new THREE.RingGeometry(0.38, 0.45, 32));

    const legalMat = addMat(
      new THREE.MeshBasicMaterial({
        color: 0xf4c855,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const mandatoryMat = addMat(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.78,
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
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );

    const clickables: THREE.Object3D[] = [];
    const legalRings: THREE.Mesh[] = [];
    const mandatoryRings: THREE.Mesh[] = [];

    const selectedRing = new THREE.Mesh(selectGeo, selectedMat);
    selectedRing.rotation.x = -Math.PI / 2;
    selectedRing.position.y = 0.026;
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

    for (let idx = 0; idx < 64; idx += 1) {
      const row = Math.floor(idx / 8);
      const col = idx % 8;
      const isLight = (row + col) % 2 === 0;
      const { x, z } = squareToWorld(idx);

      const tile = new THREE.Mesh(squareTileGeo, isLight ? whiteTileMat : blackTileMat);
      tile.position.set(x, -0.03, z);
      tile.receiveShadow = true;
      tile.userData.squareIdx = idx;
      tile.layers.enable(1);
      boardGroup.add(tile);
      clickables.push(tile);

      const ring = new THREE.Mesh(ringGeo, legalMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.023, z);
      ring.visible = false;
      scene.add(ring);
      legalRings.push(ring);

      const mand = new THREE.Mesh(selectGeo, mandatoryMat);
      mand.rotation.x = -Math.PI / 2;
      mand.position.set(x, 0.021, z);
      mand.visible = false;
      scene.add(mand);
      mandatoryRings.push(mand);
    }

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

    const piecesLayer = new THREE.Group();
    scene.add(piecesLayer);

    interface CheckerSlot {
      color: CheckersColor;
      king: boolean;
      group: THREE.Group;
      targetX: number;
      targetZ: number;
    }
    let renderedSlots: CheckerSlot[] = [];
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
      const sel = selectedIdxRef.current;
      const legalSet = legalTargetsRef.current;
      const mandatorySet = mandatoryOriginsRef.current;

      if (cameraPresetRef.current !== lastCameraPreset) {
        lastCameraPreset = cameraPresetRef.current;
        setCameraTargetForPreset(lastCameraPreset);
      }

      if (sel !== null && sel >= 0) {
        const { x, z } = squareToWorld(sel);
        selectedRing.position.set(x, 0.026, z);
        selectedRing.visible = true;
      } else {
        selectedRing.visible = false;
      }

      const lastMove = st.history[st.history.length - 1];
      if (lastMove) {
        const fp = squareToWorld(lastMove.from);
        const tp = squareToWorld(lastMove.to);
        lastFromRing.position.set(fp.x, 0.018, fp.z);
        lastToRing.position.set(tp.x, 0.018, tp.z);
        lastFromRing.visible = true;
        lastToRing.visible = true;
      } else {
        lastFromRing.visible = false;
        lastToRing.visible = false;
      }

      for (let i = 0; i < 64; i += 1) {
        legalRings[i].visible = legalSet.has(i);
        mandatoryRings[i].visible = mandatorySet.has(i) && sel !== i;
      }

      const sig = st.board.map((p) => (p ? `${p.color}${p.king ? 'K' : 'm'}` : '.')).join('');
      if (sig === lastBoardSig) return;
      lastBoardSig = sig;

      const remainingOld = [...renderedSlots];
      const nextSlots: CheckerSlot[] = [];

      for (let idx = 0; idx < 64; idx += 1) {
        const piece = st.board[idx];
        if (!piece) continue;
        const { x, z } = squareToWorld(idx);

        let matchIdx = remainingOld.findIndex(
          (slot) =>
            slot.color === piece.color &&
            slot.king === piece.king &&
            Math.abs(slot.targetX - x) < 0.05 &&
            Math.abs(slot.targetZ - z) < 0.05
        );
        if (matchIdx < 0) {
          matchIdx = remainingOld.findIndex(
            (slot) => slot.color === piece.color && slot.king === piece.king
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
          const pieceGroup = buildCheckerTokenGroup(
            piece.king,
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
            color: piece.color,
            king: piece.king,
            group: pieceGroup,
            targetX: x,
            targetZ: z,
          });
        }
      }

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
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 7) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects(clickables, true);
      if (hits.length === 0) return;

      let obj: THREE.Object3D | null = hits[0].object;
      let resolvedIdx = -1;
      while (obj) {
        if (typeof obj.userData.squareIdx === 'number') {
          resolvedIdx = obj.userData.squareIdx;
          break;
        }
        if (typeof obj.userData.squareIndexFn === 'function') {
          resolvedIdx = obj.userData.squareIndexFn() as number;
          break;
        }
        obj = obj.parent;
      }
      if (resolvedIdx < 0) {
        resolvedIdx = worldToSquareIndex(hits[0].point.x, hits[0].point.z);
      }
      if (resolvedIdx >= 0) {
        squareActionRef.current(resolvedIdx);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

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

  const handleCopyRoomCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      notify(`Copied 3D Checkers room code ${code}.`, 'success');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      notify(`Room code: ${code}`, 'info');
    }
  };

  const displayWhiteTimeMs = liveRoom ? liveRoom.whiteTimeMs : 10 * 60_000;
  const displayBlackTimeMs = liveRoom ? liveRoom.blackTimeMs : 10 * 60_000;
  void localClockNow;

  const statusHeadline = useMemo(() => {
    if (arenaMode === 'LIVE') {
      if (!liveRoom) {
        return wsConnected
          ? `Connected as ${myHandle || 'Scholar'} — Create a Checkers table or join by 6-char code`
          : wsConnecting
          ? 'Connecting to Campus Checkers Lobby...'
          : 'Challenge classmates in live Obsidian Sanctuary Marble Checkers';
      }
      if (liveRoom.status === 'WAITING') {
        return `Waiting for challenger · Share Room Code ${liveRoom.code}`;
      }
      if (liveRoom.status === 'FINISHED') {
        return `Match Complete · ${liveRoom.finishReason}`;
      }
      return `${liveRoom.state.turn === 'w' ? 'Ivory Marble' : 'Obsidian Marble'} to move${
        liveRoom.state.activeChainSquare !== null ? ' · CHAIN JUMP ACTIVE!' : captureMandatory ? ' · JUMP MANDATORY' : ''
      }`;
    }

    if (aiState.status === 'WIN') {
      return aiState.winner === playerSide
        ? 'Victory! You claimed every Wizard AI piece.'
        : 'Wizard AI claimed victory on the Obsidian Sanctuary.';
    }
    if (aiState.status === 'DRAW') {
      return 'Match Drawn (50 non-capture moves).';
    }
    if (aiThinking) return `Wizard AI (${difficulty}) is evaluating jumps...`;
    return `${aiState.turn === 'w' ? 'Ivory Marble' : 'Obsidian Marble'} to move${
      aiState.activeChainSquare !== null ? ' · MULTI-JUMP CHAIN!' : captureMandatory ? ' · MANDATORY JUMP' : ''
    }`;
  }, [arenaMode, liveRoom, wsConnected, wsConnecting, myHandle, captureMandatory, aiState, playerSide, aiThinking, difficulty]);

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 font-display text-lg font-bold text-slate-900 dark:text-white">
            <Crown className="h-5 w-5 text-amber-500" />
            <span>3D Marble &amp; Gold Checkers — Obsidian Sanctuary</span>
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

      {arenaMode === 'AI' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Wizard Rank:</span>
            {(['APPRENTICE', 'SCHOLAR', 'GRANDMASTER'] as CheckersDifficulty[]).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setDifficulty(tier);
                  setAiState(createInitialCheckersState());
                  setSelectedIdx(null);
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
                const nextSide: CheckersColor = playerSide === 'w' ? 'b' : 'w';
                setPlayerSide(nextSide);
                setCameraPreset(nextSide === 'w' ? 'WHITE' : 'BLACK');
                setAiState(createInitialCheckersState());
                setSelectedIdx(null);
                lastReportedMatchRef.current = '';
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Side: {playerSide === 'w' ? 'Ivory Marble' : 'Obsidian Marble'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAiState(createInitialCheckersState());
                setSelectedIdx(null);
                lastReportedMatchRef.current = '';
              }}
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
                    onClick={() => void connectLiveCheckers()}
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
                    placeholder="Table title (optional, e.g. Sanctuary Duel)"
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
                          gameType: 'checkers',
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
                    placeholder="Enter 6-char room code"
                    maxLength={8}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 font-mono uppercase dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={!wsConnected || joinCodeInput.trim().length < 4}
                    onClick={() =>
                      wsRef.current?.send(
                        JSON.stringify({
                          type: 'JOIN_BY_CODE',
                          code: joinCodeInput.trim(),
                          expectedGameType: 'checkers',
                        })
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
                  Open Checkers Tables ({lobbyRooms.length})
                </div>
                {lobbyRooms.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-500 dark:border-slate-800">
                    No public Checkers tables open right now. Create one and share your code!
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
                            wsRef.current?.send(
                              JSON.stringify({
                                type: 'JOIN_ROOM',
                                code: r.code,
                                expectedGameType: 'checkers',
                              })
                            )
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
                  Ivory: {liveRoom.whiteHandle} ({formatClockMs(displayWhiteTimeMs)}) · Obsidian:{' '}
                  {liveRoom.blackHandle} ({formatClockMs(displayBlackTimeMs)})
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

      {/* Main 3D Sanctuary Board */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0b0e16]">
        <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-xl border border-slate-700/80 bg-[#0f172a]/90 px-3 py-1.5 text-[11px] font-semibold text-slate-100">
          <span>{activeState.turn === 'w' ? 'Ivory Marble Turn' : 'Obsidian Marble Turn'}</span>
          {captureMandatory && <span className="ml-2 text-amber-300">· JUMP AVAILABLE</span>}
          {selectedIdx !== null && <span className="ml-2 text-sky-300">· {squareCoordName(selectedIdx).toUpperCase()}</span>}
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
            aria-label="3D Obsidian Sanctuary Marble and Gold Checkers Board"
          />
        ) : (
          <div className="flex flex-col items-center justify-center p-5">
            <div className="grid grid-cols-8 overflow-hidden rounded-xl border-2 border-amber-500/70 shadow-lg">
              {Array.from({ length: 64 }).map((_, idx) => {
                const row = Math.floor(idx / 8);
                const col = idx % 8;
                const piece = activeState.board[idx];
                const playable = isDarkPlayableSquare(row, col);
                const isSelected = selectedIdx === idx;
                const isLegal = legalTargetSet.has(idx);
                const isMandatory = mandatoryOriginSet.has(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSquareAction(idx)}
                    aria-label={`Square ${squareCoordName(idx)}`}
                    className={`relative flex h-11 w-11 items-center justify-center text-lg transition sm:h-12 sm:w-12 ${
                      isSelected
                        ? 'bg-sky-400/85'
                        : playable
                        ? 'bg-[#1c282e]'
                        : 'bg-[#ede5d5]'
                    }`}
                  >
                    {piece && (
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-full border-2 font-bold ${
                          piece.color === 'w'
                            ? 'border-amber-400 bg-[#f6f1e6] text-slate-900'
                            : 'border-amber-500 bg-[#131c21] text-amber-300'
                        } ${isMandatory ? 'ring-2 ring-amber-400' : ''}`}
                      >
                        {piece.king ? '♔' : ''}
                      </span>
                    )}
                    {isLegal && (
                      <span className="pointer-events-none absolute h-3.5 w-3.5 rounded-full bg-amber-400/90 ring-2 ring-slate-950/60" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Single Collapsible Bottom Dock */}
        <div className="absolute bottom-3 left-1/2 z-10 flex w-[min(94%,780px)] -translate-x-1/2 flex-col items-center">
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
                      ? 'Ivory Side'
                      : preset === 'BLACK'
                      ? 'Obsidian Side'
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

      {/* Move History Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="font-bold text-slate-800 dark:text-slate-100">
          Sanctuary Jump Log ({activeState.history.length} moves)
        </div>
        <div className="mt-1 max-h-14 overflow-y-auto font-mono text-[11px] text-slate-600 dark:text-slate-300">
          {activeState.history.length === 0
            ? 'Click any ivory marble checker disc to preview legal diagonal moves or mandatory capture chains.'
            : activeState.history.map((m, idx) => `${idx + 1}. ${m.notation}`).join('  ')}
        </div>
      </div>
    </div>
  );
};
