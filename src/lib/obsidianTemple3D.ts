import * as THREE from 'three';

export interface ThreeDisposablePool {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
}

export interface ProceduralPBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface ObsidianSanctuaryHandle {
  update: (elapsedSec: number, deltaSec: number, reduceMotion: boolean) => void;
}

export function trackGeo<T extends THREE.BufferGeometry>(
  pool: { geometries: THREE.BufferGeometry[] },
  g: T
): T {
  pool.geometries.push(g);
  return g;
}

export function trackMat<T extends THREE.Material>(
  pool: { materials: THREE.Material[] },
  m: T
): T {
  pool.materials.push(m);
  return m;
}

export function trackTex<T extends THREE.Texture>(
  pool: { textures: THREE.Texture[] },
  t: T
): T {
  pool.textures.push(t);
  return t;
}

function configureCanvasTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates paired procedural Albedo (sRGB), Bump (Linear), and Roughness (Linear)
 * textures for carved Carrara marble, veined obsidian, carved gold, basalt stone tiles,
 * and fluted obsidian columns. Zero external asset dependencies.
 */
export function createStonePBRSet(
  variant: 'carrara' | 'obsidian' | 'basalt_floor' | 'fluted_pillar' | 'carved_gold',
  maxAnisotropy: number,
  pool: ThreeDisposablePool,
  repeatX = 1,
  repeatY = 1
): ProceduralPBRTextureSet {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  if (aCtx && bCtx && rCtx) {
    if (variant === 'carrara') {
      const grad = aCtx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, '#f8f5ef');
      grad.addColorStop(0.45, '#ebe4d6');
      grad.addColorStop(1, '#f4efe4');
      aCtx.fillStyle = grad;
      aCtx.fillRect(0, 0, size, size);

      bCtx.fillStyle = '#d4d4d4';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#484848';
      rCtx.fillRect(0, 0, size, size);

      // Primary & secondary mineral veins + subtle crystalline pitting
      for (let v = 0; v < 30; v += 1) {
        aCtx.beginPath();
        bCtx.beginPath();
        rCtx.beginPath();
        let x = (v * 59) % size;
        let y = 0;
        aCtx.moveTo(x, y);
        bCtx.moveTo(x, y);
        rCtx.moveTo(x, y);
        for (let step = 1; step <= 18; step += 1) {
          y = (step / 18) * size;
          x += Math.sin(step * 0.85 + v * 1.1) * 22 + Math.cos(v * 0.7 + step) * 8;
          aCtx.lineTo(x, y);
          bCtx.lineTo(x, y);
          rCtx.lineTo(x, y);
        }
        const major = v % 4 === 0;
        aCtx.strokeStyle = major ? 'rgba(118, 108, 96, 0.24)' : 'rgba(170, 158, 142, 0.14)';
        aCtx.lineWidth = major ? 2.6 : 1.1;
        aCtx.stroke();

        bCtx.strokeStyle = major ? 'rgba(85, 85, 85, 0.45)' : 'rgba(140, 140, 140, 0.25)';
        bCtx.lineWidth = major ? 2.8 : 1.2;
        bCtx.stroke();

        rCtx.strokeStyle = major ? 'rgba(165, 165, 165, 0.5)' : 'rgba(120, 120, 120, 0.35)';
        rCtx.lineWidth = major ? 3.0 : 1.3;
        rCtx.stroke();
      }
      // Subtle gold micro-flecks and stone grain
      for (let i = 0; i < 420; i += 1) {
        const px = (i * 197 + 19) % size;
        const py = (i * 313 + 71) % size;
        const r = (i % 3) + 1;
        bCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(60,60,60,0.09)';
        bCtx.fillRect(px, py, r, r);
        rCtx.fillStyle = i % 5 === 0 ? 'rgba(180,180,180,0.14)' : 'rgba(90,90,90,0.1)';
        rCtx.fillRect(px, py, r, r);
      }
      // Chamfered perimeter border on square tiles
      bCtx.strokeStyle = 'rgba(40,40,40,0.65)';
      bCtx.lineWidth = 10;
      bCtx.strokeRect(5, 5, size - 10, size - 10);
      aCtx.strokeStyle = 'rgba(184, 154, 92, 0.22)';
      aCtx.lineWidth = 6;
      aCtx.strokeRect(5, 5, size - 10, size - 10);
    } else if (variant === 'obsidian') {
      const grad = aCtx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, '#0f161b');
      grad.addColorStop(0.5, '#172329');
      grad.addColorStop(1, '#0b1014');
      aCtx.fillStyle = grad;
      aCtx.fillRect(0, 0, size, size);

      bCtx.fillStyle = '#cccccc';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#404040';
      rCtx.fillRect(0, 0, size, size);

      // Gold & emerald volcanic quartz veins
      for (let v = 0; v < 28; v += 1) {
        aCtx.beginPath();
        bCtx.beginPath();
        rCtx.beginPath();
        let x = (v * 73) % size;
        let y = 0;
        aCtx.moveTo(x, y);
        bCtx.moveTo(x, y);
        rCtx.moveTo(x, y);
        for (let step = 1; step <= 16; step += 1) {
          y = (step / 16) * size;
          x += Math.sin(step * 0.95 + v * 1.4) * 24 + Math.cos(v + step) * 9;
          aCtx.lineTo(x, y);
          bCtx.lineTo(x, y);
          rCtx.lineTo(x, y);
        }
        const goldVein = v % 3 === 0;
        aCtx.strokeStyle = goldVein ? 'rgba(222, 182, 92, 0.26)' : 'rgba(90, 155, 148, 0.14)';
        aCtx.lineWidth = goldVein ? 2.2 : 1.1;
        aCtx.stroke();

        bCtx.strokeStyle = goldVein ? 'rgba(255, 255, 255, 0.45)' : 'rgba(95, 95, 95, 0.35)';
        bCtx.lineWidth = goldVein ? 2.2 : 1.2;
        bCtx.stroke();

        rCtx.strokeStyle = goldVein ? 'rgba(38, 38, 38, 0.6)' : 'rgba(130, 130, 130, 0.4)';
        rCtx.lineWidth = 2.0;
        rCtx.stroke();
      }
      // Subtle hammered volcanic speckles
      for (let i = 0; i < 500; i += 1) {
        const px = (i * 223 + 31) % size;
        const py = (i * 389 + 43) % size;
        aCtx.fillStyle = i % 11 === 0 ? 'rgba(232, 192, 96, 0.2)' : 'rgba(255, 255, 255, 0.03)';
        aCtx.fillRect(px, py, 2, 2);
        bCtx.fillStyle = i % 2 === 0 ? 'rgba(60, 60, 60, 0.14)' : 'rgba(240, 240, 240, 0.08)';
        bCtx.fillRect(px, py, 2, 2);
      }
      // Carved gilt edge inlay on obsidian squares
      aCtx.strokeStyle = 'rgba(218, 178, 86, 0.28)';
      aCtx.lineWidth = 6;
      aCtx.strokeRect(5, 5, size - 10, size - 10);
      bCtx.strokeStyle = 'rgba(45,45,45,0.7)';
      bCtx.lineWidth = 10;
      bCtx.strokeRect(5, 5, size - 10, size - 10);
    } else if (variant === 'basalt_floor') {
      // Dark obsidian-basalt ashlar temple flagstones with inset brass diamond filigree
      aCtx.fillStyle = '#13161d';
      aCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#c8c8c8';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#9c9c9c';
      rCtx.fillRect(0, 0, size, size);

      const cells = 4;
      const cellSz = size / cells;
      for (let gx = 0; gx < cells; gx += 1) {
        for (let gy = 0; gy < cells; gy += 1) {
          const x0 = gx * cellSz;
          const y0 = gy * cellSz;
          const shade = ((gx * 7 + gy * 13) % 5) * 3;
          aCtx.fillStyle = `rgb(${18 + shade}, ${21 + shade}, ${28 + shade})`;
          aCtx.fillRect(x0 + 4, y0 + 4, cellSz - 8, cellSz - 8);

          // Recessed stone mortar seams
          bCtx.strokeStyle = '#242424';
          bCtx.lineWidth = 7;
          bCtx.strokeRect(x0 + 2, y0 + 2, cellSz - 4, cellSz - 4);

          rCtx.fillStyle = ((gx + gy) % 2 === 0) ? '#787878' : '#a8a8a8';
          rCtx.fillRect(x0 + 5, y0 + 5, cellSz - 10, cellSz - 10);

          // Corner brass diamond accent
          if ((gx + gy) % 2 === 0) {
            aCtx.strokeStyle = 'rgba(202, 160, 74, 0.22)';
            aCtx.lineWidth = 1.5;
            aCtx.strokeRect(x0 + 14, y0 + 14, cellSz - 28, cellSz - 28);
          }
        }
      }
      // Subtle weathered basalt pitting across floor
      for (let i = 0; i < 900; i += 1) {
        const px = (i * 151 + 17) % size;
        const py = (i * 277 + 89) % size;
        const sz = (i % 3) + 1;
        aCtx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.18)';
        aCtx.fillRect(px, py, sz, sz);
        bCtx.fillStyle = i % 2 === 0 ? 'rgba(70,70,70,0.22)' : 'rgba(220,220,220,0.12)';
        bCtx.fillRect(px, py, sz, sz);
      }
    } else if (variant === 'fluted_pillar') {
      // Vertical classical Doric flutes for temple pillars and statuesque columns
      const flutes = 16;
      const fluteW = size / flutes;
      for (let f = 0; f < flutes; f += 1) {
        const x0 = f * fluteW;
        const gA = aCtx.createLinearGradient(x0, 0, x0 + fluteW, 0);
        gA.addColorStop(0, '#222733');
        gA.addColorStop(0.18, '#11151d');
        gA.addColorStop(0.5, '#191f2a');
        gA.addColorStop(0.82, '#11151d');
        gA.addColorStop(1, '#222733');
        aCtx.fillStyle = gA;
        aCtx.fillRect(x0, 0, fluteW + 1, size);

        const gB = bCtx.createLinearGradient(x0, 0, x0 + fluteW, 0);
        gB.addColorStop(0, '#f2f2f2');
        gB.addColorStop(0.25, '#7a7a7a');
        gB.addColorStop(0.5, '#4c4c4c');
        gB.addColorStop(0.75, '#7a7a7a');
        gB.addColorStop(1, '#f2f2f2');
        bCtx.fillStyle = gB;
        bCtx.fillRect(x0, 0, fluteW + 1, size);

        const gR = rCtx.createLinearGradient(x0, 0, x0 + fluteW, 0);
        gR.addColorStop(0, '#5a5a5a');
        gR.addColorStop(0.5, '#a8a8a8');
        gR.addColorStop(1, '#5a5a5a');
        rCtx.fillStyle = gR;
        rCtx.fillRect(x0, 0, fluteW + 1, size);
      }
      // Horizontal carved ashlar bands & gilt vein flecks
      for (let band = 1; band < 4; band += 1) {
        const y = Math.round((band * size) / 4);
        aCtx.fillStyle = 'rgba(216, 174, 82, 0.25)';
        aCtx.fillRect(0, y - 2, size, 4);
        bCtx.fillStyle = '#202020';
        bCtx.fillRect(0, y - 3, size, 6);
      }
    } else {
      // carved_gold: brushed 24k antique gold with engraved border scroll pattern
      const g = aCtx.createLinearGradient(0, 0, size, size);
      g.addColorStop(0, '#f1cf72');
      g.addColorStop(0.5, '#d6a53f');
      g.addColorStop(1, '#e8be5b');
      aCtx.fillStyle = g;
      aCtx.fillRect(0, 0, size, size);

      bCtx.fillStyle = '#c8c8c8';
      bCtx.fillRect(0, 0, size, size);
      rCtx.fillStyle = '#363636';
      rCtx.fillRect(0, 0, size, size);

      // Fine anisotropic brushed striations
      for (let y = 0; y < size; y += 3) {
        aCtx.fillStyle = y % 6 === 0 ? 'rgba(255,248,215,0.12)' : 'rgba(110,75,18,0.08)';
        aCtx.fillRect(0, y, size, 1.5);
        rCtx.fillStyle = y % 6 === 0 ? 'rgba(40,40,40,0.4)' : 'rgba(90,90,90,0.28)';
        rCtx.fillRect(0, y, size, 1.5);
      }
      // Engraved geometric frieze pattern
      bCtx.strokeStyle = '#555555';
      bCtx.lineWidth = 4;
      aCtx.strokeStyle = 'rgba(128, 88, 20, 0.35)';
      aCtx.lineWidth = 2.5;
      for (let x = 32; x < size; x += 64) {
        bCtx.strokeRect(x - 16, 20, 32, size - 40);
        aCtx.strokeRect(x - 16, 20, 32, size - 40);
      }
    }
  }

  return {
    map: trackTex(pool, configureCanvasTex(albedoCanvas, true, maxAnisotropy, repeatX, repeatY)),
    bumpMap: trackTex(pool, configureCanvasTex(bumpCanvas, false, maxAnisotropy, repeatX, repeatY)),
    roughnessMap: trackTex(pool, configureCanvasTex(roughCanvas, false, maxAnisotropy, repeatX, repeatY)),
  };
}

/**
 * Builds an obsidian-and-gold torchlit Wizard Sanctuary colonnade around the board:
 * - Extended basalt ashlar temple floor fading into twilight fog
 * - Raised two-tier carved obsidian dais & gilt trim beneath the game table
 * - 8 fluted Doric/Arcane obsidian pillars seated flush at ground level
 * - North Sanctuary Archway framing the backdrop behind Black's side
 * - 4 flickering warm amber torch braziers with rising ember particles
 */
export function buildObsidianSanctuaryEnvironment(
  scene: THREE.Scene,
  maxAnisotropy: number,
  pool: ThreeDisposablePool,
  isSoftwareGl: boolean
): ObsidianSanctuaryHandle {
  const floorPbr = createStonePBRSet('basalt_floor', maxAnisotropy, pool, 14, 14);
  const pillarPbr = createStonePBRSet('fluted_pillar', maxAnisotropy, pool, 1, 2);
  const goldPbr = createStonePBRSet('carved_gold', maxAnisotropy, pool, 2, 1);

  const floorMat = trackMat(
    pool,
    new THREE.MeshStandardMaterial({
      map: floorPbr.map,
      bumpMap: floorPbr.bumpMap,
      bumpScale: 0.045,
      roughnessMap: floorPbr.roughnessMap,
      roughness: 0.78,
      metalness: 0.14,
    })
  );

  const pillarStoneMat = trackMat(
    pool,
    new THREE.MeshPhysicalMaterial({
      map: pillarPbr.map,
      bumpMap: pillarPbr.bumpMap,
      bumpScale: 0.07,
      roughnessMap: pillarPbr.roughnessMap,
      roughness: 0.62,
      metalness: 0.14,
      clearcoat: 0.2,
      clearcoatRoughness: 0.4,
    })
  );

  const altarStoneMat = trackMat(
    pool,
    new THREE.MeshStandardMaterial({
      color: 0x161b24,
      bumpMap: floorPbr.bumpMap,
      bumpScale: 0.035,
      roughness: 0.54,
      metalness: 0.18,
    })
  );

  const templeGoldMat = trackMat(
    pool,
    new THREE.MeshPhysicalMaterial({
      map: goldPbr.map,
      bumpMap: goldPbr.bumpMap,
      bumpScale: 0.025,
      color: 0xe6be5c,
      roughness: 0.24,
      metalness: 0.92,
      anisotropy: 0.75,
      clearcoat: 0.4,
    })
  );

  const emberMat = trackMat(
    pool,
    new THREE.MeshStandardMaterial({
      color: 0xff8a24,
      emissive: 0xff6a00,
      emissiveIntensity: 2.2,
      roughness: 0.4,
    })
  );

  const flameMat = trackMat(
    pool,
    new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    })
  );

  // Extended temple courtyard floor (flush at y = -0.38, fading smoothly into fog)
  const templeFloor = new THREE.Mesh(
    trackGeo(pool, new THREE.CylinderGeometry(36, 36, 0.08, 48)),
    floorMat
  );
  templeFloor.position.y = -0.42;
  templeFloor.receiveShadow = true;
  scene.add(templeFloor);

  // Stepped Octagonal Sanctuary Altar Platform beneath the board
  const lowerDais = new THREE.Mesh(
    trackGeo(pool, new THREE.CylinderGeometry(8.2, 8.7, 0.16, 8)),
    altarStoneMat
  );
  lowerDais.position.y = -0.34;
  lowerDais.rotation.y = Math.PI / 8;
  lowerDais.receiveShadow = true;
  scene.add(lowerDais);

  const daisGoldRing = new THREE.Mesh(
    trackGeo(pool, new THREE.TorusGeometry(8.05, 0.045, 10, 8)),
    templeGoldMat
  );
  daisGoldRing.rotation.x = Math.PI / 2;
  daisGoldRing.rotation.z = Math.PI / 8;
  daisGoldRing.position.y = -0.255;
  scene.add(daisGoldRing);

  // 8 Composite Fluted Obsidian Sanctuary Pillars arranged in colonnade ring
  const basePlinthGeo = trackGeo(pool, new THREE.BoxGeometry(1.42, 0.34, 1.42));
  const baseMoldingGeo = trackGeo(pool, new THREE.CylinderGeometry(0.56, 0.66, 0.22, 16));
  const brassCollarGeo = trackGeo(pool, new THREE.TorusGeometry(0.51, 0.045, 10, 24));
  const shaftGeo = trackGeo(pool, new THREE.CylinderGeometry(0.42, 0.49, 5.4, 24));
  const capitalBellGeo = trackGeo(pool, new THREE.CylinderGeometry(0.62, 0.42, 0.38, 16));
  const capitalAbacusGeo = trackGeo(pool, new THREE.BoxGeometry(1.38, 0.24, 1.38));

  const pillarRadius = 9.8;
  const pillarCount = 8;
  for (let i = 0; i < pillarCount; i += 1) {
    const ang = (i / pillarCount) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(ang) * pillarRadius;
    const pz = Math.sin(ang) * pillarRadius;

    const colGroup = new THREE.Group();
    colGroup.position.set(px, -0.38, pz);
    colGroup.rotation.y = -ang;

    const plinth = new THREE.Mesh(basePlinthGeo, altarStoneMat);
    plinth.position.y = 0.17;
    plinth.castShadow = !isSoftwareGl;
    plinth.receiveShadow = true;
    colGroup.add(plinth);

    const molding = new THREE.Mesh(baseMoldingGeo, altarStoneMat);
    molding.position.y = 0.45;
    colGroup.add(molding);

    const lowerCollar = new THREE.Mesh(brassCollarGeo, templeGoldMat);
    lowerCollar.rotation.x = Math.PI / 2;
    lowerCollar.position.y = 0.56;
    colGroup.add(lowerCollar);

    const shaft = new THREE.Mesh(shaftGeo, pillarStoneMat);
    shaft.position.y = 3.26;
    shaft.castShadow = !isSoftwareGl;
    shaft.receiveShadow = true;
    colGroup.add(shaft);

    const upperCollar = new THREE.Mesh(brassCollarGeo, templeGoldMat);
    upperCollar.rotation.x = Math.PI / 2;
    upperCollar.position.y = 5.95;
    colGroup.add(upperCollar);

    const capitalBell = new THREE.Mesh(capitalBellGeo, altarStoneMat);
    capitalBell.position.y = 6.16;
    colGroup.add(capitalBell);

    const abacus = new THREE.Mesh(capitalAbacusGeo, altarStoneMat);
    abacus.position.y = 6.46;
    colGroup.add(abacus);

    scene.add(colGroup);
  }

  // Grand North Temple Lintel Beam & Arcane Pediment Arch behind Black side (z = -9.1)
  const archGroup = new THREE.Group();
  archGroup.position.set(0, 6.22, -9.05);
  const lintelBeam = new THREE.Mesh(
    trackGeo(pool, new THREE.BoxGeometry(8.6, 0.55, 1.15)),
    altarStoneMat
  );
  archGroup.add(lintelBeam);

  const giltFrieze = new THREE.Mesh(
    trackGeo(pool, new THREE.BoxGeometry(8.2, 0.11, 1.2)),
    templeGoldMat
  );
  giltFrieze.position.y = -0.05;
  archGroup.add(giltFrieze);

  const keystone = new THREE.Mesh(
    trackGeo(pool, new THREE.OctahedronGeometry(0.48)),
    templeGoldMat
  );
  keystone.position.set(0, 0.55, 0.15);
  keystone.scale.set(1.2, 0.85, 0.55);
  archGroup.add(keystone);
  scene.add(archGroup);

  // 4 Corner Torch Braziers with Warm Flickering PointLights
  const brazierPedestalGeo = trackGeo(pool, new THREE.CylinderGeometry(0.24, 0.38, 1.35, 8));
  const brazierCupGeo = trackGeo(pool, new THREE.CylinderGeometry(0.48, 0.22, 0.34, 12));
  const brazierRimGeo = trackGeo(pool, new THREE.TorusGeometry(0.46, 0.04, 8, 20));
  const emberCoreGeo = trackGeo(pool, new THREE.DodecahedronGeometry(0.24, 0));
  const flameConeGeo = trackGeo(pool, new THREE.ConeGeometry(0.18, 0.52, 8));

  const torchOffsets: Array<[number, number]> = [
    [-5.95, -5.95],
    [5.95, -5.95],
    [-5.95, 5.95],
    [5.95, 5.95],
  ];

  const torchFlames: Array<{ mesh: THREE.Mesh; light: THREE.PointLight; phase: number }> = [];

  torchOffsets.forEach(([bx, bz], idx) => {
    const brazier = new THREE.Group();
    brazier.position.set(bx, -0.38, bz);

    const ped = new THREE.Mesh(brazierPedestalGeo, altarStoneMat);
    ped.position.y = 0.675;
    ped.castShadow = !isSoftwareGl;
    ped.receiveShadow = true;
    brazier.add(ped);

    const cup = new THREE.Mesh(brazierCupGeo, templeGoldMat);
    cup.position.y = 1.48;
    brazier.add(cup);

    const rim = new THREE.Mesh(brazierRimGeo, templeGoldMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 1.65;
    brazier.add(rim);

    const core = new THREE.Mesh(emberCoreGeo, emberMat);
    core.position.y = 1.62;
    brazier.add(core);

    const flame = new THREE.Mesh(flameConeGeo, flameMat);
    flame.position.y = 1.92;
    brazier.add(flame);

    // Warm torch point lights (only 2 diagonally active lights on software WebGL for FPS balance, 4 on GPU)
    const torchLight = new THREE.PointLight(0xff9c38, idx % 2 === 0 || !isSoftwareGl ? 3.2 : 1.4, 14, 1.8);
    torchLight.position.set(0, 2.15, 0);
    brazier.add(torchLight);

    torchFlames.push({ mesh: flame, light: torchLight, phase: idx * 1.65 });
    scene.add(brazier);
  });

  // Subtle Drifting Sanctuary Gold Embers (Points)
  const emberCount = isSoftwareGl ? 36 : 96;
  const emberPositions = new Float32Array(emberCount * 3);
  const emberPhases = new Float32Array(emberCount);
  for (let i = 0; i < emberCount; i += 1) {
    const corner = torchOffsets[i % torchOffsets.length];
    const spread = ((i * 37) % 100) / 100 - 0.5;
    emberPositions[i * 3] = corner[0] + spread * 2.4;
    emberPositions[i * 3 + 1] = 1.2 + ((i * 53) % 450) / 100;
    emberPositions[i * 3 + 2] = corner[1] + ((((i * 71) % 100) / 100) - 0.5) * 2.4;
    emberPhases[i] = i * 0.47;
  }
  const emberGeo = trackGeo(pool, new THREE.BufferGeometry());
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
  const emberPointsMat = trackMat(
    pool,
    new THREE.PointsMaterial({
      color: 0xffc66b,
      size: 0.085,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  const emberParticles = new THREE.Points(emberGeo, emberPointsMat);
  scene.add(emberParticles);

  return {
    update: (elapsedSec: number, deltaSec: number, reduceMotion: boolean) => {
      if (reduceMotion) return;
      for (let i = 0; i < torchFlames.length; i += 1) {
        const tf = torchFlames[i];
        const flicker = Math.sin(elapsedSec * 7.2 + tf.phase) * 0.14 + Math.cos(elapsedSec * 12.1 + tf.phase) * 0.08;
        tf.mesh.scale.set(1 + flicker * 0.35, 1 + flicker * 0.65, 1 + flicker * 0.35);
        tf.light.intensity = (i % 2 === 0 || !isSoftwareGl ? 3.2 : 1.4) + flicker * 1.1;
      }

      if (!isSoftwareGl) {
        const attr = emberGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < emberCount; i += 1) {
          const idx = i * 3;
          arr[idx + 1] += deltaSec * 0.42;
          arr[idx] += Math.sin(elapsedSec * 1.5 + emberPhases[i]) * deltaSec * 0.12;
          if (arr[idx + 1] > 5.8) {
            arr[idx + 1] = 1.45;
          }
        }
        attr.needsUpdate = true;
      }
    },
  };
}
