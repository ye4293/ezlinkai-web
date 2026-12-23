// 敏感操作 step-up（二次验证）全局处理。
// 后端对 RequireStepUpForWrite 保护的接口在 step-up 窗口过期时返回 403 + reauth_needed: true，
// 这里统一弹出密码 + TOTP 验证框，验证通过后由调用方重放原请求。

import { handleSessionExpired } from '@/app/lib/session-expired';

const REAUTH_ENDPOINT = '/api/user/reauth';

let open = false;
const listeners = new Set<() => void>();
let pending: Array<(success: boolean) => void> = [];
let inFlight: Promise<boolean> | null = null;

function emit() {
  listeners.forEach((listener) => listener());
}

export function subscribeReauth(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isReauthOpen() {
  return open;
}

// 多个请求同时收到 403 时共享同一次弹窗和验证结果。
export function requestReauth(): Promise<boolean> {
  if (inFlight) {
    return inFlight;
  }
  open = true;
  emit();
  inFlight = new Promise<boolean>((resolve) => {
    pending.push(resolve);
  });
  return inFlight;
}

export function completeReauth(success: boolean) {
  open = false;
  const waiters = pending;
  pending = [];
  inFlight = null;
  emit();
  waiters.forEach((resolve) => resolve(success));
}

// 后端返回 { reauth_needed: true }；Next.js 代理会把非 2xx 响应包成 { error: <后端响应>, status }。
export function extractReauthPayload(
  body: unknown
): { message?: string } | null {
  if (!body || typeof body !== 'object') {
    return null;
  }
  const record = body as Record<string, unknown>;
  const candidate =
    record.error && typeof record.error === 'object'
      ? (record.error as Record<string, unknown>)
      : record;
  if (candidate.reauth_needed !== true) {
    return null;
  }
  return {
    message:
      typeof candidate.message === 'string' ? candidate.message : undefined
  };
}

export function isStepUpError(
  status: number | undefined,
  body: unknown
): boolean {
  return status === 403 && extractReauthPayload(body) !== null;
}

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === 'string'
    ? input
    : input instanceof URL
    ? input.toString()
    : input.url;
}

function isReauthEndpoint(input: RequestInfo | URL): boolean {
  return requestUrl(input).includes(REAUTH_ENDPOINT);
}

let fetchInstalled = false;

// 给原生 fetch 加一层拦截，覆盖未经过 clientFetch 的调用（如 token/channel 的增删改）。
export function installStepUpFetchInterceptor() {
  if (fetchInstalled || typeof window === 'undefined') {
    return;
  }
  fetchInstalled = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (isReauthEndpoint(input)) {
      return originalFetch(input, init);
    }
    // Request 的 body 流只能消费一次，重放前先克隆。
    const retryInput = input instanceof Request ? input.clone() : input;
    const response = await originalFetch(input, init);
    if (response.status === 401) {
      // 后端会话过期：清除登录态并跳转登录页。
      handleSessionExpired(requestUrl(input));
      return response;
    }
    if (response.status !== 403) {
      return response;
    }
    let body: unknown = null;
    try {
      body = await response.clone().json();
    } catch {
      return response;
    }
    if (!isStepUpError(response.status, body)) {
      return response;
    }
    const verified = await requestReauth();
    if (!verified) {
      return response;
    }
    // 直接调用原始 fetch，避免重放时再次进入拦截器形成循环。
    return originalFetch(retryInput, init);
  };
}

// 模块加载时就安装，保证组件 effect 中的请求也能被覆盖；SSR 环境跳过。
if (typeof window !== 'undefined') {
  installStepUpFetchInterceptor();
}
