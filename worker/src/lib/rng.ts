// Secure RNG utilities using Web Crypto (Cloudflare Workers runtime).

export function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 0) throw new Error('maxExclusive must be > 0');
  const arr = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  while (true) {
    crypto.getRandomValues(arr);
    const v = arr[0];
    if (v < limit) return v % maxExclusive;
  }
}

export function randomFloat(): number {
  // 53-bit precision float in [0, 1)
  const arr = new Uint32Array(2);
  crypto.getRandomValues(arr);
  const a = arr[0] >>> 5; // 27 bits
  const b = arr[1] >>> 6; // 26 bits
  return (a * 67108864 + b) / 9007199254740992;
}

export function pickWeighted<T>(items: T[], weights: number[]): T {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = randomFloat() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  return crypto.subtle.digest('SHA-256', data).then((buf) =>
    Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
  );
}

export function randomId(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}
