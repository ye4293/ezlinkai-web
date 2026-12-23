import Header from '@/components/layout/header';
import Sidebar from '@/components/layout/sidebar';
import { MfaGate } from '@/sections/auth/mfa-gate';
import type { Metadata } from 'next';
import { auth } from '@/auth';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Dashboard',
  description: 'Dashboard'
};

// 服务端组件直连后端时拿不到浏览器侧的 401，且 NextAuth 的 JWT 仍有效，
// 需在这里探测一次后端会话；过期则直接跳登录页并带上原因。
async function ensureBackendSession() {
  const session = await auth();
  if (!session?.user?.accessToken || session.user.mfaPending) {
    return;
  }
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) {
    return;
  }
  try {
    const res = await fetch(`${baseUrl}/api/user/self`, {
      headers: { Authorization: `Bearer ${session.user.accessToken}` },
      cache: 'no-store'
    });
    if (res.status === 401) {
      redirect('/sign-in?reason=session_expired&callbackUrl=%2Fdashboard');
    }
  } catch (error) {
    // redirect() 通过抛出控制流异常实现，必须原样抛出。
    if (
      error &&
      typeof error === 'object' &&
      'digest' in error &&
      String((error as { digest?: unknown }).digest).startsWith('NEXT_REDIRECT')
    ) {
      throw error;
    }
    // 网络或其他异常不影响渲染，交给页面自身的错误处理。
  }
}

export default async function DashboardLayout({
  children
}: {
  children: React.ReactNode;
}) {
  await ensureBackendSession();
  return (
    <MfaGate>
      <div className="flex h-screen w-full max-w-[100vw] overflow-hidden">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-hidden">
          <Header />
          {children}
        </main>
      </div>
    </MfaGate>
  );
}
