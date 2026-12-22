'use client';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { Copy, KeyRound, Loader2, Plus } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useState } from 'react';

interface ApiAccessKey {
  id: number;
  name: string;
  key_prefix: string;
  scopes: string;
  ip_allowlist: string;
  expires_at: number;
  last_used_at: number;
  last_used_ip: string;
  revoked_at: number;
  created_at: number;
}

const SCOPES = [
  { value: 'channel:read', label: '查询渠道' },
  { value: 'channel:write', label: '创建、修改、禁用渠道' },
  { value: 'usage:read', label: '查询全站用量' }
];

const scopeLabel = (s: string) => SCOPES.find((x) => x.value === s)?.label ?? s;

const formatTime = (ts: number) =>
  ts ? new Date(ts * 1000).toLocaleString('zh-CN') : '—';

function keyState(k: ApiAccessKey) {
  if (k.revoked_at) return { text: '已吊销', variant: 'secondary' as const };
  if (k.expires_at * 1000 <= Date.now())
    return { text: '已过期', variant: 'secondary' as const };
  return { text: '有效', variant: 'default' as const };
}

function errorMessage(json: any, fallback: string) {
  return json?.message || json?.error?.message || fallback;
}

export function ApiAccessKeyCard() {
  const { data: session } = useSession();
  const isAdmin = Number(session?.user?.role ?? 0) >= 10;
  const { toast } = useToast();

  const [keys, setKeys] = useState<ApiAccessKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>([
    'channel:read',
    'channel:write',
    'usage:read'
  ]);
  const [allowlist, setAllowlist] = useState('');
  const [days, setDays] = useState('90');
  const [plainKey, setPlainKey] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<ApiAccessKey | null>(null);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/user/api_keys', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.success) setKeys(json.data || []);
    } catch {
      // 列表加载失败不打断页面，其余卡片仍可使用。
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) loadKeys();
  }, [isAdmin, loadKeys]);

  if (!isAdmin) return null;

  const toggleScope = (value: string, checked: boolean) =>
    setScopes((prev) =>
      checked ? [...prev, value] : prev.filter((s) => s !== value)
    );

  const createKey = async () => {
    const ipList = allowlist
      .split(/[\s,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!name.trim() || scopes.length === 0 || ipList.length === 0) {
      toast({
        title: '请完善信息',
        description: '名称、权限范围和 IP 白名单均为必填',
        variant: 'destructive'
      });
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/user/api_keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          scopes,
          ip_allowlist: ipList,
          expires_in_days: Number(days) || 90
        })
      });
      const json = await res.json();
      if (res.ok && json.success && json.data?.key) {
        setPlainKey(json.data.key);
        setFormOpen(false);
        setName('');
        setAllowlist('');
        loadKeys();
      } else {
        toast({
          title: '创建失败',
          description: errorMessage(json, '请稍后重试'),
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
      setCreating(false);
    }
  };

  const revokeKey = async () => {
    if (!revokeTarget) return;
    try {
      const res = await fetch(`/api/user/api_keys/${revokeTarget.id}`, {
        method: 'DELETE'
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast({ title: '已吊销', description: `${revokeTarget.name} 已失效` });
        loadKeys();
      } else {
        toast({
          title: '吊销失败',
          description: errorMessage(json, '请稍后重试'),
          variant: 'destructive'
        });
      }
    } finally {
      setRevokeTarget(null);
    }
  };

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(plainKey);
      toast({ title: '已复制', description: '访问密钥已复制到剪贴板' });
    } catch {
      toast({
        title: '复制失败',
        description: '请选中密钥后手动复制',
        variant: 'destructive'
      });
    }
  };

  return (
    <Card className="rounded-xl border bg-card">
      <CardHeader className="pb-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
            <KeyRound className="h-5 w-5 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <CardTitle className="text-lg">API 访问密钥</CardTitle>
            <CardDescription className="mt-1 text-sm leading-relaxed">
              供脚本长期调用渠道与用量接口，只能从白名单 IP 使用。请求头使用
              Authorization: Bearer &lt;密钥&gt;，并直接调用后端 API
              域名（不能经由本控制台）。
              不能删除渠道，也不能管理用户和系统设置。
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {plainKey && (
          <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
            <p className="text-sm font-medium">
              请立即保存密钥，关闭后无法再次查看
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                readOnly
                value={plainKey}
                aria-label="新访问密钥"
                className="h-9 flex-1 bg-muted/50 font-mono text-xs"
              />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={copyKey}>
                  <Copy className="mr-1.5 h-4 w-4" />
                  复制
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPlainKey('')}
                >
                  我已保存
                </Button>
              </div>
            </div>
          </div>
        )}

        {formOpen ? (
          <div className="space-y-4 rounded-lg border p-4">
            <div className="space-y-1.5">
              <Label htmlFor="ak-name">名称</Label>
              <Input
                id="ak-name"
                value={name}
                maxLength={64}
                placeholder="例如：渠道同步脚本"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>权限范围</Label>
              {SCOPES.map((s) => (
                <label
                  key={s.value}
                  className="flex items-center gap-2 text-sm"
                >
                  <Checkbox
                    checked={scopes.includes(s.value)}
                    onCheckedChange={(v) => toggleScope(s.value, v === true)}
                  />
                  {s.label}
                  <span className="font-mono text-xs text-muted-foreground">
                    {s.value}
                  </span>
                </label>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ak-ip">IP 白名单</Label>
              <Textarea
                id="ak-ip"
                value={allowlist}
                rows={3}
                placeholder={
                  '每行一个 IP 或网段，例如\n203.0.113.10\n198.51.100.0/24'
                }
                onChange={(e) => setAllowlist(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                填写调用脚本所在服务器的公网出口 IP。IPv4 网段不能宽于 /16。
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ak-days">有效期（天）</Label>
              <Input
                id="ak-days"
                type="number"
                min={1}
                max={365}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="w-32"
              />
            </div>
            <div className="flex gap-2">
              <Button onClick={createKey} disabled={creating}>
                {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                创建
              </Button>
              <Button
                variant="ghost"
                onClick={() => setFormOpen(false)}
                disabled={creating}
              >
                取消
              </Button>
            </div>
          </div>
        ) : (
          <Button onClick={() => setFormOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            创建访问密钥
          </Button>
        )}

        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : keys.length > 0 ? (
          <div className="divide-y rounded-lg border">
            {keys.map((k) => {
              const state = keyState(k);
              return (
                <div
                  key={k.id}
                  className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{k.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {k.key_prefix}…
                      </span>
                      <Badge variant={state.variant}>{state.text}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {k.scopes.split(',').map(scopeLabel).join('、')}
                    </p>
                    <p className="break-all font-mono text-xs text-muted-foreground">
                      {k.ip_allowlist.split(',').join(', ')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      到期 {formatTime(k.expires_at)} · 最近使用{' '}
                      {formatTime(k.last_used_at)}
                      {k.last_used_ip ? `（${k.last_used_ip}）` : ''}
                    </p>
                  </div>
                  {state.text === '有效' && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0 text-destructive"
                      onClick={() => setRevokeTarget(k)}
                    >
                      吊销
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </CardContent>

      <AlertDialog
        open={!!revokeTarget}
        onOpenChange={(open) => !open && setRevokeTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>吊销访问密钥？</AlertDialogTitle>
            <AlertDialogDescription>
              「{revokeTarget?.name}
              」会立即失效，使用它的脚本将无法再调用接口。此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <Button variant="destructive" onClick={revokeKey}>
              吊销
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
