import React, { useEffect, useState } from 'react';
import { Copy, Check, Download, Loader2 } from 'lucide-react';
import {
  BrandedQrCardOptions,
  EDUPULSE_QR_NAVY,
  downloadPngDataUrl,
  generateBrandedQrCardDataUrl,
  generateBrandedQrDataUrl,
} from '../lib/brandedQr';

interface BrandedQrImageProps {
  value: string;
  size?: number;
  marginModules?: number;
  centerLogo?: boolean;
  alt?: string;
  className?: string;
  imgClassName?: string;
}

export const BrandedQrImage: React.FC<BrandedQrImageProps> = ({
  value,
  size = 240,
  marginModules = 2,
  centerLogo = true,
  alt = 'EduPulse QR Code',
  className = '',
  imgClassName = 'w-full h-full object-contain',
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    generateBrandedQrDataUrl(value, {
      size: Math.max(240, size * 2),
      marginModules,
      centerLogo,
      darkColor: EDUPULSE_QR_NAVY,
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size, marginModules, centerLogo]);

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center bg-white border border-slate-200 dark:border-slate-700 ${className}`}
        style={{ width: size, height: size }}
      >
        <Loader2 className="w-5 h-5 animate-spin text-[#0E2646]" />
      </div>
    );
  }

  return (
    <div
      className={`bg-white border border-slate-200 dark:border-slate-700 overflow-hidden select-none ${className}`}
      style={{ width: size, height: size }}
    >
      <img src={dataUrl} alt={alt} className={imgClassName} />
    </div>
  );
};

interface BrandedQrOutreachCardProps {
  title: string;
  subtitle: string;
  payload: string;
  codeLabel?: string;
  footerText?: string;
  badgeKind?: BrandedQrCardOptions['badgeKind'];
  downloadFilename?: string;
  qrSize?: number;
  compact?: boolean;
  onDownloaded?: () => void;
}

export const BrandedQrOutreachCard: React.FC<BrandedQrOutreachCardProps> = ({
  title,
  subtitle,
  payload,
  codeLabel,
  footerText,
  badgeKind = 'PILOT_DEMO',
  downloadFilename = 'edupulse-qr-card.png',
  qrSize = 180,
  compact = false,
  onDownloaded,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleDownloadCard = async () => {
    setDownloading(true);
    try {
      const cardUrl = await generateBrandedQrCardDataUrl({
        payload,
        badgeTitle: title,
        subtitle,
        codeLabel,
        footerUrl: footerText,
        badgeKind,
      });
      downloadPngDataUrl(cardUrl, downloadFilename);
      onDownloaded?.();
    } finally {
      setDownloading(false);
    }
  };

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(codeLabel || payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${
        compact ? 'p-4' : 'p-5'
      } flex flex-col sm:flex-row items-center gap-4`}
    >
      <div className="shrink-0 p-2 bg-white rounded-xl border border-slate-200 shadow-xs">
        <BrandedQrImage value={payload} size={qrSize} alt={`${title} QR`} className="rounded-lg border-0" />
      </div>

      <div className="flex-1 min-w-0 w-full text-center sm:text-left">
        <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0E2646] dark:text-sky-300">
          {badgeKind === 'CAMPUS_JOIN'
            ? 'Campus Join QR'
            : badgeKind === 'ATTENDANCE'
              ? 'SmartAttend QR'
              : badgeKind === 'TRANSCRIPT'
                ? 'Verification QR'
                : 'School Pilot Demo QR'}
        </p>
        <h4 className="mt-1 text-base font-bold text-slate-900 dark:text-white truncate">{title}</h4>
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{subtitle}</p>

        {codeLabel && (
          <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 font-mono text-xs font-bold text-[#0E2646] dark:text-sky-200 tracking-wider tabular-nums inline-flex items-center gap-2 max-w-full truncate">
            {codeLabel}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2">
          <button
            type="button"
            onClick={handleDownloadCard}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E2646] hover:bg-[#163661] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Download QR Card
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : codeLabel ? 'Copy Code' : 'Copy Link'}
          </button>
        </div>
      </div>
    </div>
  );
};
