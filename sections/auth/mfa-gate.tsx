'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useSession } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

/**
 * 管理员/已启用 MFA 账号在登录后尚未完成 MFA 时，阻止进入后台。
 * 首次绑定：调用 setup 获取密钥，输入 6 位码调用 enable；
 * 已绑定：直接输入 6 位码调用 verify。
 */
export function MfaGate({ children }: { children: React.ReactNode }) {
  const { data: session, update } = useSession();
  const mfaPending = Boolean((session?.user as any)?.mfaPending);
  const [secret, setSecret] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!mfaPending) return;
    fetch('/api/user/mfa/setup', { method: 'POST', credentials: 'include' })
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data?.secret) {
          setSecret(json.data.secret);
          setQrUrl(json.data.provisioning_url || '');
        }
      })
      .catch(() => undefined);
  }, [mfaPending]);

  if (!mfaPending) return <>{children}</>;

  const submit = async () => {
    setLoading(true);
    try {
      const endpoint = secret ? '/api/user/mfa/enable' : '/api/user/mfa/verify';
      const res = await fetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ totp_code: code }),
        credentials: 'include'
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.message || 'MFA 验证失败');
        return;
      }
      await update({ mfaPending: false });
      window.location.reload();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>完成 MFA 验证</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {secret ? (
            <div className="space-y-2 text-sm">
              <p>首次使用请用验证器添加以下密钥：</p>
              <code className="block break-all rounded bg-muted p-2">
                {secret}
              </code>
              {qrUrl ? (
                <p className="break-all text-xs text-muted-foreground">
                  {qrUrl}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm">请输入验证器中的 6 位动态码。</p>
          )}
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="6 位验证码"
            maxLength={6}
          />
          <Button
            onClick={submit}
            disabled={loading || code.length !== 6}
            className="w-full"
          >
            验证
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
