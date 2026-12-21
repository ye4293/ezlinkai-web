'use client';

import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { Copy, Key, Loader2 } from 'lucide-react';
import { useState } from 'react';

export function SystemTokenCard() {
  const [systemToken, setSystemToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [idleTimeout, setIdleTimeout] = useState<number | null>(null);
  const { toast } = useToast();

  const generateAccessToken = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/user/token', { method: 'POST' });
      const json = await res.json();
      if (
        res.ok &&
        json.success &&
        typeof json.data === 'string' &&
        json.data
      ) {
        setSystemToken(json.data);
        setExpiresAt(json.expires_at ?? null);
        setIdleTimeout(json.idle_timeout_seconds ?? null);
        setConfirmOpen(false);
        toast({
          title: '管理令牌已生成',
          description: '请复制并妥善保存，旧管理令牌已失效'
        });
      } else {
        toast({
          title: '生成失败',
          description:
            json.error?.message ||
            json.message ||
            '未获取到管理令牌，请稍后重试',
          variant: 'destructive'
        });
      }
    } catch {
      toast({
        title: '请求失败',
        description: '请检查网络后重试',
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
    }
  };

  const copyToken = async () => {
    if (!systemToken) return;
    try {
      await navigator.clipboard.writeText(systemToken);
      toast({
        title: '已复制',
        description: '管理令牌已复制到剪贴板'
      });
    } catch {
      toast({
        title: '复制失败',
        description: '请选中令牌后手动复制',
        variant: 'destructive'
      });
    }
  };

  return (
    <Card className="rounded-xl border bg-card">
      <CardHeader className="pb-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
            <Key className="h-5 w-5 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <CardTitle className="text-lg">管理访问令牌</CardTitle>
            <CardDescription className="mt-1 text-sm leading-relaxed">
              用于调用管理接口，请在请求头中使用 Authorization: Bearer
              &lt;令牌&gt;。令牌会过期，敏感操作需要二次验证；调用模型请使用令牌管理中的
              API Key。
              重新生成会使旧管理令牌失效，请及时保存，刷新页面后将不再显示。
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {systemToken ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2">
            <Input
              readOnly
              value={systemToken}
              aria-label="管理访问令牌"
              className="h-9 flex-1 bg-muted/50 font-mono text-xs sm:text-sm"
            />
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copyToken}
                className="gap-1.5"
              >
                <Copy className="h-4 w-4" />
                复制
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setConfirmOpen(true)}
                disabled={loading}
                className="gap-1.5"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Key className="h-4 w-4" />
                )}
                重新生成
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={loading}
            className="gap-2"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Key className="h-4 w-4" />
            )}
            生成令牌
          </Button>
        )}
        {expiresAt && (
          <p className="text-sm text-muted-foreground">
            有效期至 {new Date(expiresAt * 1000).toLocaleString('zh-CN')}
            {idleTimeout
              ? `；连续 ${idleTimeout / 60} 分钟未使用后失效。`
              : '。'}
          </p>
        )}
      </CardContent>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认生成管理令牌？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作会立即使之前生成的管理令牌失效。请在生成后更新使用该令牌的脚本或应用。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading}>取消</AlertDialogCancel>
            <Button onClick={generateAccessToken} disabled={loading}>
              {loading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              确认生成
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
