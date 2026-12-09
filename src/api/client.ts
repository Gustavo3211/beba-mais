import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_STORAGE_KEY = 'beba_plus_jwt_token';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Array<{ path: string; message: string }>;
  isNetworkError: boolean;

  constructor({
    status,
    code,
    message,
    details,
    isNetworkError = false,
  }: {
    status: number;
    code: string;
    message: string;
    details?: Array<{ path: string; message: string }>;
    isNetworkError?: boolean;
  }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}

export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      return `http://${window.location.hostname}:3333`;
    }
    return 'http://localhost:3333';
  }

  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host) return `http://${host}:3333`;
  }

  return Platform.OS === 'android' ? 'http://10.0.2.2:3333' : 'http://localhost:3333';
}

export async function getStoredToken(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_STORAGE_KEY) : null;
    }
    return await SecureStore.getItemAsync(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function setStoredToken(token: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return;
      if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
      else localStorage.removeItem(TOKEN_STORAGE_KEY);
      return;
    }
    if (token) {
      await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY);
    }
  } catch (error) {
    console.warn('Falha ao persistir token de sessão.', error);
  }
}

export async function apiRequest<T>(
  path: string,
  {
    method = 'GET',
    token,
    body,
    headers,
    timeoutMs = 10_000,
  }: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    headers?: Record<string, string>;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const url = `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const requestHeaders: Record<string, string> = {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    };

    const response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = {};
      }
    }

    if (!response.ok) {
      const errObj = (parsed.error ?? {}) as {
        code?: string;
        message?: string;
        details?: Array<{ path: string; message: string }>;
      };
      throw new ApiError({
        status: response.status,
        code: errObj.code ?? 'HTTP_ERROR',
        message: errObj.message ?? `Erro na requisição (${response.status}).`,
        details: errObj.details,
      });
    }

    return parsed as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const isAbort = error instanceof Error && error.name === 'AbortError';
    throw new ApiError({
      status: 0,
      code: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: isAbort
        ? 'Servidor demorou para responder.'
        : 'Sem conexão com o servidor.',
      isNetworkError: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

export type SseHandlers = {
  onEvent: (eventName: string, data: unknown) => void;
  onError?: () => void;
};

/**
 * Conecta no canal SSE (/api/v1/stream) usando EventSource na Web
 * ou XMLHttpRequest incremental no React Native (sem dependências nativas).
 */
export function subscribeSse(token: string, { onEvent, onError }: SseHandlers): () => void {
  const url = `${getApiBaseUrl()}/api/v1/stream?token=${encodeURIComponent(token)}`;
  let closed = false;

  if (Platform.OS === 'web' && typeof EventSource !== 'undefined') {
    const source = new EventSource(url);
    const events = [
      'connected',
      'water.recorded',
      'water.updated',
      'water.deleted',
      'water.batch_recorded',
      'settings.updated',
      'social.updated',
      'inbox.updated',
    ];
    for (const evt of events) {
      source.addEventListener(evt, (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data);
          onEvent(evt, data);
        } catch {
          // ignore malformed event
        }
      });
    }
    source.onerror = () => {
      if (!closed) onError?.();
    };
    return () => {
      closed = true;
      source.close();
    };
  }

  let xhr: XMLHttpRequest | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let lastOffset = 0;
  let buffer = '';

  const parseChunk = (chunk: string) => {
    buffer += chunk;
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      if (!frame.trim() || frame.startsWith(':')) continue;
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length > 0) {
        try {
          onEvent(eventName, JSON.parse(dataLines.join('\n')));
        } catch {
          // ignore
        }
      }
    }
  };

  const connect = () => {
    if (closed) return;
    lastOffset = 0;
    buffer = '';
    xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.setRequestHeader('Accept', 'text/event-stream');

    xhr.onprogress = () => {
      if (!xhr || closed) return;
      const text = xhr.responseText ?? '';
      if (text.length > lastOffset) {
        const delta = text.slice(lastOffset);
        lastOffset = text.length;
        parseChunk(delta);
      }
    };

    const scheduleReconnect = () => {
      if (closed) return;
      onError?.();
      reconnectTimer = setTimeout(connect, 5_000);
    };

    xhr.onerror = scheduleReconnect;
    xhr.onloadend = scheduleReconnect;
    xhr.send();
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (xhr) {
      xhr.onprogress = null;
      xhr.onerror = null;
      xhr.onloadend = null;
      xhr.abort();
    }
  };
}
