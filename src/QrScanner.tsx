import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface Props {
  /** Called once with the decoded text of the first QR code seen. */
  onScan: (text: string) => void;
}

/** Live camera QR scanner (back camera, decoded with jsQR — works in browsers and the Android WebView). */
export default function QrScanner({ onScan }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onScanRef = useRef(onScan);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => { onScanRef.current = onScan; }, [onScan]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    let lastTick = 0;

    const stop = () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach(t => t.stop());
    };

    const tick = (now: number) => {
      if (stopped) return;
      raf = requestAnimationFrame(tick);
      if (now - lastTick < 120) return; // ~8 decodes/sec is plenty
      lastTick = now;

      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < video.HAVE_ENOUGH_DATA) return;

      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) return;
      // Downscale large frames: faster decode, same accuracy for a close-up QR.
      const scale = Math.min(1, 640 / Math.max(w, h));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code?.data) {
        stop();
        onScanRef.current(code.data);
      }
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera is not available here. Use the Android app or open the site over HTTPS.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) { stream.getTracks().forEach(t => t.stop()); return; }
        const video = videoRef.current!;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();
        setReady(true);
        raf = requestAnimationFrame(tick);
      } catch (err: any) {
        console.error('Camera error', err);
        setError(
          err?.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access and try again.'
            : 'Could not start the camera.'
        );
      }
    })();

    return stop;
  }, []);

  if (error) {
    return (
      <div className="w-full rounded-2xl border border-rose-500/30 bg-rose-950/30 p-4 text-center text-xs text-rose-300">
        {error}
      </div>
    );
  }

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[260px] overflow-hidden rounded-2xl border-2 border-emerald-500/40 bg-black">
      <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
      <canvas ref={canvasRef} className="hidden" />
      {/* viewfinder corners */}
      <div className="pointer-events-none absolute inset-6 rounded-xl border border-emerald-400/60" />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center text-[11px] font-mono text-emerald-400 animate-pulse">
          Starting camera…
        </div>
      )}
    </div>
  );
}
