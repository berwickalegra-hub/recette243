// POS counterpart to the protected lib/api.ts — same contract (CSRF
// header on mutations, single-flight refresh-on-401, retry only GET/HEAD)
// but pointed at the POS-scoped auth endpoints and cookie namespace so a
// POS employee session never collides with a main-app User session in the
// same browser. Reuses the exported `ApiError` class from lib/api.ts so
// frontend code can switch on `.code` identically in both surfaces.
import { ApiError } from '@/lib/api';
import { COOKIE_PREFIX } from '@/lib/constants';

const POS_CSRF_COOKIE_NAME = `${COOKIE_PREFIX}-pos-csrf`;
const POS_CSRF_STORAGE_KEY = `${COOKIE_PREFIX}-pos-csrf`;

function getPosCsrfToken(): string | null {
  if (typeof window === 'undefined') return null;
  const fromStorage = localStorage.getItem(POS_CSRF_STORAGE_KEY);
  if (fromStorage) return fromStorage;
  const escaped = POS_CSRF_COOKIE_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return match && match[1] ? decodeURIComponent(match[1]) : null;
}

export function storePosCsrfToken(token: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(POS_CSRF_STORAGE_KEY, token);
}

export function clearPosCsrfToken(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(POS_CSRF_STORAGE_KEY);
}

let refreshPromise: Promise<boolean> | null = null;

async function refreshPosAccessToken(commerceSlug: string): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`/api/pos/${commerceSlug}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as { csrfToken?: string };
        if (data.csrfToken) storePosCsrfToken(data.csrfToken);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

interface PosApiOptions {
  method?: string;
  body?: unknown;
  _isRetryAfterRefresh?: boolean;
}

export async function posApi<T = unknown>(
  commerceSlug: string,
  path: string,
  options: PosApiOptions = {},
): Promise<T> {
  const { method = 'GET', body, _isRetryAfterRefresh = false } = options;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
  if (isMutation) {
    const csrf = getPosCsrfToken();
    if (csrf) headers['x-csrf-token'] = csrf;
  }

  const res = await fetch(`/api/pos/${commerceSlug}${path}`, {
    method,
    headers,
    credentials: 'include',
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (!res.ok) {
    if (res.status === 401 && !_isRetryAfterRefresh && !path.startsWith('/auth/refresh')) {
      const refreshed = await refreshPosAccessToken(commerceSlug);
      if (refreshed) {
        return posApi<T>(commerceSlug, path, { ...options, _isRetryAfterRefresh: true });
      }
    }
    let errorBody: Record<string, unknown> = {};
    try {
      errorBody = await res.json();
    } catch {
      // no JSON body
    }
    throw new ApiError(res.status, (errorBody.error as string) ?? `Error ${res.status}`, errorBody);
  }

  return res.json() as Promise<T>;
}
