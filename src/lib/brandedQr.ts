import QRCode from 'qrcode';

export const EDUPULSE_QR_NAVY = '#0E2646';
export const EDUPULSE_QR_WHITE = '#FFFFFF';

export interface BrandedQrOptions {
  size?: number;
  marginModules?: number;
  centerLogo?: boolean;
  darkColor?: string;
  lightColor?: string;
}

export interface BrandedQrCardOptions {
  payload: string;
  badgeTitle: string;
  subtitle: string;
  codeLabel?: string;
  footerUrl?: string;
  badgeKind?: 'ATTENDANCE' | 'CAMPUS_JOIN' | 'PILOT_DEMO' | 'TRANSCRIPT';
}

const qrCache = new Map<string, string>();
const MAX_QR_CACHE_ENTRIES = 160;

function rememberQr(key: string, dataUrl: string): string {
  if (qrCache.size >= MAX_QR_CACHE_ENTRIES) {
    const firstKey = qrCache.keys().next().value;
    if (firstKey) qrCache.delete(firstKey);
  }
  qrCache.set(key, dataUrl);
  return dataUrl;
}

/**
 * Draws the geometric interlocking EduPulse "eD" + lowercase "edupulse" mark
 * matching the flagship EduPulse QR center seal.
 */
export function drawEduPulseCenterMarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  boxSize: number,
  navyColor: string = EDUPULSE_QR_NAVY,
  bgColor: string = EDUPULSE_QR_WHITE
): void {
  // Subtle rounded-free square cutout pad matching reference image
  const half = boxSize / 2;
  const boxX = centerX - half;
  const boxY = centerY - half;

  ctx.save();
  ctx.fillStyle = bgColor;
  ctx.fillRect(boxX, boxY, boxSize, boxSize);

  // Subtle hairline frame so light quiet-zone transitions feel intentional
  ctx.strokeStyle = 'rgba(14, 38, 70, 0.08)';
  ctx.lineWidth = Math.max(1, boxSize * 0.008);
  ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxSize - 1, boxSize - 1);

  // ---- Interlocking geometric "eD" monogram (upper 58% of center box) ----
  const monoCenterX = centerX + boxSize * 0.015;
  const monoTop = boxY + boxSize * 0.13;
  const dHeight = boxSize * 0.44;
  const dWidth = boxSize * 0.27;
  const dLeft = monoCenterX - boxSize * 0.025;
  const strokeW = Math.max(2, boxSize * 0.036);

  // Draw D outline: vertical stem + right bowl
  const bowlCenterY = monoTop + dHeight / 2;
  const bowlRadiusY = dHeight / 2;
  const bowlCurveX = dLeft + dWidth;

  const traceDPath = () => {
    ctx.beginPath();
    ctx.moveTo(dLeft, monoTop);
    ctx.lineTo(dLeft + dWidth * 0.34, monoTop);
    ctx.bezierCurveTo(
      bowlCurveX + dWidth * 0.26,
      monoTop,
      bowlCurveX + dWidth * 0.26,
      monoTop + dHeight,
      dLeft + dWidth * 0.34,
      monoTop + dHeight
    );
    ctx.lineTo(dLeft, monoTop + dHeight);
    ctx.closePath();
  };

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = navyColor;
  ctx.lineWidth = strokeW;
  traceDPath();
  ctx.stroke();

  // Draw lowercase "e" interlocking with the left of D's vertical stem
  const eCenterX = dLeft - boxSize * 0.022;
  const eCenterY = bowlCenterY + dHeight * 0.075;
  const eRadius = boxSize * 0.132;

  const drawEGeometry = (color: string, lineWidth: number, isCutout: boolean) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = isCutout ? 'round' : 'butt';
    ctx.lineJoin = 'round';

    // Outer loop of lowercase "e" from 0 rad counter-clockwise around to ~0.22*PI
    ctx.beginPath();
    ctx.arc(eCenterX, eCenterY, eRadius, 0.0, Math.PI * 0.24, true);
    ctx.stroke();

    // Horizontal crossbar across the middle of "e"
    ctx.beginPath();
    ctx.moveTo(eCenterX - eRadius, eCenterY);
    ctx.lineTo(eCenterX + eRadius, eCenterY);
    ctx.stroke();
    ctx.restore();
  };

  // White cutout halo around "e" where it intersects D's stem (matches reference mark)
  drawEGeometry(bgColor, strokeW * 2.15, true);
  // Crisp navy "e" stroke
  drawEGeometry(navyColor, strokeW * 0.96, false);

  // ---- Lowercase "edupulse" wordmark (lower band of center box) ----
  const fontSize = Math.max(9, Math.round(boxSize * 0.168));
  ctx.fillStyle = navyColor;
  ctx.font = `600 ${fontSize}px "Outfit", "Plus Jakarta Sans", "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const wordY = boxY + boxSize * 0.77;
  ctx.fillText('edupulse', centerX, wordY, boxSize * 0.86);

  ctx.restore();
}

/**
 * Generates an offscreen high-contrast EduPulse-branded QR code data URL
 * styled in deep navy (#0E2646) on pure white (#FFFFFF) with ECL-H
 * and the centered eD / edupulse emblem.
 */
export async function generateBrandedQrDataUrl(
  payload: string,
  options: BrandedQrOptions = {}
): Promise<string> {
  const safePayload = (payload || '').trim() || 'https://edupulse.rw';
  const size = Math.max(160, Math.min(1200, Math.round(options.size ?? 400)));
  const marginModules = Math.max(1, Math.min(6, Math.round(options.marginModules ?? 2)));
  const centerLogo = options.centerLogo !== false;
  const darkColor = options.darkColor || EDUPULSE_QR_NAVY;
  const lightColor = options.lightColor || EDUPULSE_QR_WHITE;

  const cacheKey = `${safePayload}|${size}|${marginModules}|${centerLogo ? 1 : 0}|${darkColor}|${lightColor}`;
  const cached = qrCache.get(cacheKey);
  if (cached) return cached;

  const qr = QRCode.create(safePayload, { errorCorrectionLevel: 'H' });
  const moduleCount = qr.modules.size;
  const totalModules = moduleCount + marginModules * 2;

  if (typeof document === 'undefined') {
    return QRCode.toDataURL(safePayload, {
      width: size,
      margin: marginModules,
      errorCorrectionLevel: 'H',
      color: { dark: darkColor, light: lightColor },
    });
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return QRCode.toDataURL(safePayload, {
      width: size,
      margin: marginModules,
      errorCorrectionLevel: 'H',
      color: { dark: darkColor, light: lightColor },
    });
  }

  ctx.fillStyle = lightColor;
  ctx.fillRect(0, 0, size, size);

  const cellSize = size / totalModules;
  ctx.fillStyle = darkColor;

  for (let row = 0; row < moduleCount; row += 1) {
    const y0 = Math.floor((row + marginModules) * cellSize);
    const y1 = Math.ceil((row + marginModules + 1) * cellSize);
    for (let col = 0; col < moduleCount; col += 1) {
      if (qr.modules.get(row, col)) {
        const x0 = Math.floor((col + marginModules) * cellSize);
        const x1 = Math.ceil((col + marginModules + 1) * cellSize);
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      }
    }
  }

  if (centerLogo) {
    const innerWidth = moduleCount * cellSize;
    // Keep cutout ~28% of matrix width (~7.8% area), well inside ECL-H 30% tolerance
    const cutoutSize = Math.round(innerWidth * 0.285);
    drawEduPulseCenterMarkOnCanvas(ctx, size / 2, size / 2, cutoutSize, darkColor, lightColor);
  }

  const dataUrl = canvas.toDataURL('image/png');
  return rememberQr(cacheKey, dataUrl);
}

/**
 * Generates an 800x980 print-ready PNG outreach/invite card containing the
 * EduPulse branded QR code, institution/pilot title, tabular code/link, and footer.
 */
export async function generateBrandedQrCardDataUrl(
  params: BrandedQrCardOptions
): Promise<string> {
  const width = 800;
  const height = 980;

  if (typeof document === 'undefined') {
    return generateBrandedQrDataUrl(params.payload, { size: 640 });
  }

  const qrDataUrl = await generateBrandedQrDataUrl(params.payload, {
    size: 560,
    marginModules: 2,
    centerLogo: true,
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return qrDataUrl;

  // Card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer subtle hairline frame
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, width - 40, height - 40);

  // Top deep-navy flagship bar
  ctx.fillStyle = EDUPULSE_QR_NAVY;
  ctx.fillRect(20, 20, width - 40, 14);

  // Category tag
  const kindLabelMap: Record<NonNullable<BrandedQrCardOptions['badgeKind']>, string> = {
    ATTENDANCE: 'SMARTATTEND SESSION CHECK-IN',
    CAMPUS_JOIN: 'OFFICIAL PARTNER CAMPUS JOIN PASS',
    PILOT_DEMO: 'EDUPULSE SCHOOL PILOT & DEMO',
    TRANSCRIPT: 'VERIFIED ACADEMIC TRANSCRIPT SEAL',
  };
  const topLabel = kindLabelMap[params.badgeKind || 'PILOT_DEMO'];

  ctx.fillStyle = '#475569';
  ctx.font = '700 16px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(topLabel, width / 2, 74);

  // Card headline
  ctx.fillStyle = EDUPULSE_QR_NAVY;
  ctx.font = '700 34px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText((params.badgeTitle || 'EduPulse Campus').slice(0, 42), width / 2, 122, width - 110);

  // Subtitle
  ctx.fillStyle = '#475569';
  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText((params.subtitle || 'Scan to connect instantly').slice(0, 64), width / 2, 160, width - 110);

  // Centered QR frame
  const qrSize = 530;
  const qrX = (width - qrSize) / 2;
  const qrY = 196;

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);

  await new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = qrDataUrl;
  });

  // Code / Join / Reference band
  if (params.codeLabel) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(88, 768, width - 176, 76);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(88, 768, width - 176, 76);

    ctx.fillStyle = EDUPULSE_QR_NAVY;
    ctx.font = '700 28px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(params.codeLabel.slice(0, 36), width / 2, 816, width - 210);
  }

  // Footer instructions & domain
  const footerText =
    params.footerUrl || 'Free Core for Students, Teachers & Parents · RWF 50,000/mo Optional School Plan';
  ctx.fillStyle = '#64748B';
  ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(footerText.slice(0, 88), width / 2, 892, width - 100);

  ctx.fillStyle = EDUPULSE_QR_NAVY;
  ctx.font = '600 15px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText('edupulse · Empowering Minds, Uniting Hearts, Building Trust', width / 2, 928, width - 100);

  return canvas.toDataURL('image/png');
}

export function downloadPngDataUrl(dataUrl: string, filename: string): void {
  if (typeof document === 'undefined' || !dataUrl) return;
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename.endsWith('.png') ? filename : `${filename}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
