/**
 * QR check-in helpers.
 *
 * The lecturer's screen shows a QR code that encodes  ARQR1:<sessionId>:<token>.
 * <token> is rotated every ~20 s by the lecturer's device (written to the
 * session document as `qrToken`, with the previous one kept in `prevQrToken`).
 * A student's scan is only accepted while the scanned token matches one of
 * those two values, so a screenshot forwarded to a friend outside the room
 * stops working within about 40 seconds.
 */

const QR_PREFIX = 'ARQR1';
export const QR_ROTATE_MS = 20_000;

export function generateQrToken(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function buildQrPayload(sessionId: string, token: string): string {
  return `${QR_PREFIX}:${sessionId}:${token}`;
}

export function parseQrPayload(text: string): { sessionId: string; token: string } | null {
  const parts = (text || '').trim().split(':');
  if (parts.length !== 3 || parts[0] !== QR_PREFIX || !parts[1] || !parts[2]) return null;
  return { sessionId: parts[1], token: parts[2] };
}
