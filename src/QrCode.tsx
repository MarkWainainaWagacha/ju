import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** Renders `value` as a QR code (white tile so phone cameras read it on the dark theme). */
export default function QrCode({ value, size = 208 }: { value: string; size?: number }) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, {
      width: size * 2, // render at 2x so it stays sharp on high-DPI screens
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(url => { if (!cancelled) setSrc(url); })
      .catch(err => console.error('QR render failed', err));
    return () => { cancelled = true; };
  }, [value, size]);

  return (
    <div
      className="rounded-2xl bg-white p-1.5 shadow-lg shadow-emerald-500/10"
      style={{ width: size, height: size }}
    >
      {src && <img src={src} alt="Class check-in QR code" width={size - 12} height={size - 12} />}
    </div>
  );
}
