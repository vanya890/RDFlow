import crypto from 'node:crypto';

export function generateRandomBase64Url(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function generateRandomHex(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

export function generateCodeVerifier(): string {
  return generateRandomBase64Url(32);
}

export function computeCodeChallengeS256(codeVerifier: string): string {
  return crypto
    .createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}
