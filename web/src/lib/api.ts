// HTTP client for the site. Same origin as the API; the session token lives in localStorage.
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
  }
}

const TOKEN_KEY = 'pp.token';
let token: string | null = (() => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
})();

export const getToken = () => token;
export function setToken(t: string | null) {
  token = t;
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked: the session lasts for this tab */
  }
}

let onUnauthorized: () => void = () => undefined;
export const setUnauthorizedHandler = (f: () => void) => void (onUnauthorized = f);

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  const blob = typeof Blob !== 'undefined' && body instanceof Blob;
  try {
    res = await fetch(path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(blob ? { 'Content-Type': (body as Blob).type || 'application/octet-stream' } : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : blob ? (body as Blob) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Cannot reach the server');
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (res.status === 401 && token) onUnauthorized();
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? `http_${res.status}`, json?.error?.message ?? 'Request failed', json?.error?.details);
  return json as T;
}

export const api = {
  get: <T>(p: string) => call<T>('GET', p),
  post: <T>(p: string, b: unknown = {}) => call<T>('POST', p, b),
  patch: <T>(p: string, b: unknown) => call<T>('PATCH', p, b),
  del: <T>(p: string) => call<T>('DELETE', p),
  /** sends a file (a picture) as the request body */
  upload: <T>(p: string, file: Blob) => call<T>('POST', p, file),
};

/** Field-level errors from a validation_failed response: { fieldName: message }. */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || e.code !== 'validation_failed' || !Array.isArray(e.details)) return {};
  return Object.fromEntries((e.details as { path: string; message: string }[]).map((d) => [d.path.split('.')[0], d.message]));
}
