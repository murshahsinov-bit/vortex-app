export const API_BASE = (import.meta as any).env?.VITE_API_BASE?.replace(/\/$/, '') || '';

function getInitData(): string {
  const tg = (window as any).Telegram?.WebApp;
  return tg?.initData || (import.meta as any).env?.VITE_DEV_INIT_DATA || '';
}

export async function api<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const initData = getInitData();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers as any || {}),
  };
  if (initData) headers['X-Telegram-Init-Data'] = initData;
  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || `Request failed (${res.status})`);
  return data as T;
}

export function getTg() {
  return (window as any).Telegram?.WebApp;
}
