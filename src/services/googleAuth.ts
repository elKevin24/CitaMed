declare global {
  interface ImportMeta {
    readonly env?: Record<string, string>;
  }
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (res: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type: string; message?: string }) => void;
          }) => { requestAccessToken: (cfg?: { prompt?: string }) => void };
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export const SCOPES: string[] = ['https://www.googleapis.com/auth/calendar.events'];
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const PLACEHOLDER_CLIENT_ID = 'YOUR_CLIENT_ID.apps.googleusercontent.com';
const DEFAULT_EXPIRY_S = 3599;
const EXPIRY_BUFFER_S = 300;
const AUTH_TIMEOUT_MS = 60_000;

let tokenClient: { requestAccessToken: (cfg?: { prompt?: string }) => void } | null = null;
let inFlightRequest: Promise<string> | null = null;
let authInitialized = false;
// In-memory only: NEVER localStorage, sessionStorage, or IndexedDB.
let cachedAccessToken: string | null = null;
let tokenExpiryTime: number | null = null;
let pendingResolve: ((token: string) => void) | null = null;
let pendingReject: ((err: Error) => void) | null = null;

// Separate incremental scope client for Google Drive / Sheets exports (`drive.file` only)
let driveTokenClient: { requestAccessToken: (cfg?: { prompt?: string }) => void } | null = null;
let cachedDriveToken: string | null = null;
let driveTokenExpiryTime: number | null = null;
let driveInFlight: Promise<string> | null = null;
let drivePendingResolve: ((token: string) => void) | null = null;
let drivePendingReject: ((err: Error) => void) | null = null;

export function resolveClientId(): string {
  return (
    import.meta.env?.VITE_GOOGLE_CLIENT_ID ||
    (typeof process !== 'undefined' ? process.env?.GOOGLE_CLIENT_ID : '') ||
    ''
  );
}

export function isGoogleClientIdConfigured(): boolean {
  const id = resolveClientId().trim();
  return Boolean(id && id !== PLACEHOLDER_CLIENT_ID && id.endsWith('.apps.googleusercontent.com'));
}

export function setAccessToken(token: string, expiresInSeconds = DEFAULT_EXPIRY_S): void {
  cachedAccessToken = token;
  tokenExpiryTime = Date.now() + (expiresInSeconds - EXPIRY_BUFFER_S) * 1000;
}

export function initGoogleAuth(clientId = resolveClientId()): void {
  if (authInitialized || typeof window === 'undefined' || !window.google?.accounts?.oauth2) return;
  if (!clientId || clientId === PLACEHOLDER_CLIENT_ID) {
    return;
  }

  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPES.join(' '),
    callback: (res) => {
      const [resolve, reject] = [pendingResolve, pendingReject];
      pendingResolve = pendingReject = null;
      if (res.error) return reject?.(new Error(res.error_description || res.error));
      if (!res.access_token) return reject?.(new Error('No se recibió access_token de Google.'));
      if (!resolve) return;
      setAccessToken(res.access_token, res.expires_in || DEFAULT_EXPIRY_S);
      resolve(res.access_token);
    },
    error_callback: (err) => {
      const reject = pendingReject;
      pendingResolve = pendingReject = null;
      reject?.(new Error(err.message || err.type || 'popup_closed_or_blocked'));
    },
  });
  authInitialized = true;
}

export function hasValidAccessToken(): boolean {
  return Boolean(cachedAccessToken && tokenExpiryTime && Date.now() < tokenExpiryTime);
}

export function clearAccessToken(): void {
  cachedAccessToken = tokenExpiryTime = null;
  cachedDriveToken = driveTokenExpiryTime = null;
  const reject = pendingReject;
  pendingResolve = pendingReject = inFlightRequest = null;
  reject?.(new Error('Authentication cleared'));
  const dReject = drivePendingReject;
  drivePendingResolve = drivePendingReject = driveInFlight = null;
  dReject?.(new Error('Authentication cleared'));
}

export function revokeAccessToken(): void {
  const token = cachedAccessToken;
  const dToken = cachedDriveToken;
  clearAccessToken();
  if (typeof window !== 'undefined' && window.google?.accounts?.oauth2) {
    if (token) window.google.accounts.oauth2.revoke(token, () => {});
    if (dToken && dToken !== token) window.google.accounts.oauth2.revoke(dToken, () => {});
  }
}

export async function getAccessToken(
  options: { interactive?: boolean; prompt?: string } = { interactive: true }
): Promise<string> {
  if (hasValidAccessToken() && cachedAccessToken) return cachedAccessToken;
  if (!options.interactive) throw new Error('Not authenticated');
  if (!isGoogleClientIdConfigured()) {
    throw new Error(
      'Falta configurar VITE_GOOGLE_CLIENT_ID (OAuth Web Client ID) en el entorno para conectar Google Calendar.'
    );
  }
  if (!authInitialized) initGoogleAuth();
  if (!tokenClient) {
    throw new Error(
      'Google Identity Services aún está cargando. Espera un momento e intenta conectar Google Calendar nuevamente.'
    );
  }
  if (inFlightRequest) return inFlightRequest;

  const client = tokenClient;
  inFlightRequest = new Promise<string>((resolve, reject) => {
    const tid = window.setTimeout(() => {
      if (!pendingReject) return;
      pendingResolve = pendingReject = inFlightRequest = null;
      reject(new Error('timeout: La ventana de autorización de Google Calendar expiró.'));
    }, AUTH_TIMEOUT_MS);

    pendingResolve = (t) => {
      window.clearTimeout(tid);
      inFlightRequest = null;
      resolve(t);
    };
    pendingReject = (e) => {
      window.clearTimeout(tid);
      inFlightRequest = null;
      reject(e);
    };
    try {
      client.requestAccessToken(options.prompt !== undefined ? { prompt: options.prompt } : {});
    } catch (err) {
      window.clearTimeout(tid);
      pendingResolve = pendingReject = inFlightRequest = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
  return inFlightRequest;
}

export function hasValidDriveFileToken(): boolean {
  return Boolean(cachedDriveToken && driveTokenExpiryTime && Date.now() < driveTokenExpiryTime);
}

export function clearDriveFileToken(): void {
  cachedDriveToken = driveTokenExpiryTime = null;
}

export async function requestDriveFileToken(): Promise<string> {
  if (hasValidDriveFileToken() && cachedDriveToken) return cachedDriveToken;
  if (!isGoogleClientIdConfigured()) {
    throw new Error(
      'Falta configurar VITE_GOOGLE_CLIENT_ID en el entorno para usar Google Drive o Google Sheets.'
    );
  }
  if (typeof window === 'undefined' || !window.google?.accounts?.oauth2) {
    throw new Error('Google Identity Services aún está cargando. Intenta de nuevo en un momento.');
  }
  if (!driveTokenClient) {
    const clientId = resolveClientId();
    driveTokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: `${SCOPES.join(' ')} ${DRIVE_FILE_SCOPE}`,
      include_granted_scopes: true,
      callback: (res) => {
        const [resolve, reject] = [drivePendingResolve, drivePendingReject];
        drivePendingResolve = drivePendingReject = null;
        if (res.error) return reject?.(new Error(res.error_description || res.error));
        if (!res.access_token) return reject?.(new Error('No se recibió permiso de Google Drive.'));
        const expiresIn = res.expires_in || DEFAULT_EXPIRY_S;
        cachedDriveToken = res.access_token;
        driveTokenExpiryTime = Date.now() + (expiresIn - EXPIRY_BUFFER_S) * 1000;
        resolve?.(res.access_token);
      },
      error_callback: (err) => {
        const reject = drivePendingReject;
        drivePendingResolve = drivePendingReject = null;
        reject?.(new Error(err.message || err.type || 'popup_closed_or_blocked'));
      },
    } as Parameters<typeof window.google.accounts.oauth2.initTokenClient>[0]);
  }
  if (driveInFlight) return driveInFlight;

  const client = driveTokenClient;
  driveInFlight = new Promise<string>((resolve, reject) => {
    const tid = window.setTimeout(() => {
      if (!drivePendingReject) return;
      drivePendingResolve = drivePendingReject = driveInFlight = null;
      reject(new Error('timeout: La ventana de autorización de Google Drive expiró.'));
    }, AUTH_TIMEOUT_MS);

    drivePendingResolve = (t) => {
      window.clearTimeout(tid);
      driveInFlight = null;
      resolve(t);
    };
    drivePendingReject = (e) => {
      window.clearTimeout(tid);
      driveInFlight = null;
      reject(e);
    };
    try {
      client.requestAccessToken({ prompt: '' });
    } catch (err) {
      window.clearTimeout(tid);
      drivePendingResolve = drivePendingReject = driveInFlight = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
  return driveInFlight;
}

export async function fetchWorkspaceApi<T = unknown>(
  url: string,
  init: RequestInit = {},
  options: { interactive?: boolean } = { interactive: true }
): Promise<T> {
  const token = await getAccessToken({ interactive: options.interactive });
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    clearAccessToken();
    throw new Error('401 Unauthorized: Tu sesión de Google Calendar expiró. Vuelve a conectar Google Calendar.');
  }
  if (!res.ok) {
    throw new Error(`Google Calendar API Error (${res.status}): ${(await res.text()) || res.statusText}`);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
