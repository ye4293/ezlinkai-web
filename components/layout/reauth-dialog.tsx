'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import {
  completeReauth,
  installStepUpFetchInterceptor,
  isReauthOpen,
  subscribeReauth
} from '@/app/lib/stepup';

/**
 * 敏感操作二次验证弹窗。
 * 后端返回 403 + reauth_needed 时由 stepup 模块打开，验证成功后原请求自动重放。
 */
export function ReauthDialog() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    installStepUpFetchInterceptor();
    const sync = () => setOpen(isReauthOpen());
    sync();
    return subscribeReauth(sync);
  }, []);

  const reset = () => {
    setPassword('');
    setTotpCode('');
  };

  const onOpenChange = (next: boolean) => {
    if (!next && !loading) {
      reset();
      completeReauth(false);
    }
  };

  const submit = async () => {
    if (!password || loading) return;
    setLoading(true);
    try {
      const res = await fetch('/api/user/reauth', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, totp_code: totpCode })
      });
      const json = await res.json().catch(() => null);
      const payload = json?.error ?? json;
      if (!payload?.success) {
        toast.error(payload?.message || '重新验证失败');
        return;
      }
      reset();
      completeReauth(true);
    } catch {
      toast.error('重新验证失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>敏感操作需要重新验证</DialogTitle>
          <DialogDescription>
            请输入登录密码与 MFA 验证码，验证成功后 5 分钟内可继续操作。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reauth-password">密码</Label>
            <Input
              id="reauth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入登录密码"
              disabled={loading}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reauth-totp">MFA 验证码</Label>
            <Input
              id="reauth-totp"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="6 位动态码"
              maxLength={6}
              disabled={loading}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            取消
          </Button>
          <Button onClick={submit} disabled={loading || !password}>
            {loading ? '验证中...' : '验证'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
