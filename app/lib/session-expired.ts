// 后端会话过期（HTTP 401）的全局处理。
// 后端会话有独立的空闲/绝对超时（管理员空闲 30 分钟），过期后接口统一返回 401；
// 但 NextAuth 的 JWT 仍有效，页面看起来“已登录”，所有请求静默失败。
// 这里清除 NextAuth 会话并跳转登录页，让用户知道需要重新登录。

import { signOut } from 'next-auth/react';

const AUTH_ENDPOINT_PREFIXES = [
  '/api/auth/',
  '/api/oauth/',
  '/api/user/login',
  '/api/user/register',
  '/api/user/reset',
  '/api/verification',
  '/api/status'
];

let redirecting = false;

function isAuthEndpoint(pathname: string): boolean {
  return AUTH_ENDPOINT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

function resolvePathname(url: string): string {
  if (url.startsWith('/')) {
    return url.split(/[?#]/)[0];
  }
  try {
    return new URL(url, window.location.origin).pathname;
  } catch {
    return '';
  }
}

/**
 * 请求收到 401 时调用。
 * 仅处理登录会话相关的 401：跳过登录/MFA/登出等认证接口与登录页本身，
 * 避免登录失败或重复跳转被误判为会话过期。
 */
export function handleSessionExpired(url: string) {
  if (typeof window === 'undefined' || redirecting) {
    return;
  }
  const pathname = resolvePathname(url);
  if (isAuthEndpoint(pathname)) {
    return;
  }
  if (window.location.pathname === '/sign-in') {
    return;
  }
  redirecting = true;

  const current = window.location.pathname + window.location.search;
  const params = new URLSearchParams({
    reason: 'session_expired',
    callbackUrl: current
  });

  // 先清除 NextAuth 的登录态，否则登录页检测到 status==='authenticated' 会立刻跳回后台。
  signOut({ redirect: false })
    .catch(() => undefined)
    .finally(() => {
      window.location.replace(`/sign-in?${params.toString()}`);
    });
}
