'use client';

import { ColumnDef } from '@tanstack/react-table';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { DataTable } from '@/components/ui/table/data-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from '@/components/ui/select';
import { RefreshCw, Check, X, Loader2, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { CHANNEL_OPTIONS } from '@/constants';
import {
  ModelChannelItem,
  ModelChannelsResponse,
  ModelChannelTestCategory,
  ModelChannelTestResult
} from './types';

const TYPE_OPTIONS = CHANNEL_OPTIONS.map((o) => ({
  value: String(o.value),
  label: o.text
}));

const typeTextMap: Record<number, string> = CHANNEL_OPTIONS.reduce(
  (acc, o) => {
    acc[o.value] = o.text;
    return acc;
  },
  {} as Record<number, string>
);

// 渠道状态：1=启用 2=手动禁用 3=自动禁用（与 common.ChannelStatus* 对齐）
// 模型级自动禁用：渠道 status=1（启用）但该模型 auto_disabled=true —— 单独展示，
// 与整渠道禁用区分（该渠道其他模型仍可用）。
function statusBadge(status: number, enabled: boolean, autoDisabled: boolean) {
  if (status === 1 && enabled) return <Badge variant="secondary">启用</Badge>;
  if (status === 1 && autoDisabled)
    return (
      <Badge className="border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
        模型自动禁用
      </Badge>
    );
  if (status === 2) return <Badge variant="destructive">手动禁用</Badge>;
  if (status === 3) return <Badge variant="destructive">渠道自动禁用</Badge>;
  return <Badge variant="outline">未知</Badge>;
}

function typeBadge(type: number) {
  return <Badge variant="outline">{typeTextMap[type] || `类型 ${type}`}</Badge>;
}

// 批量测试并发上限：同一模型的渠道常指向同一上游，并发过高易触发 429 被误判为失败
const TEST_CONCURRENCY = 3;

// 行测试状态：testing 为进行中；其余为后端返回的结果分类（error 为请求本身失败）
type RowTestState =
  | { state: 'testing' }
  | {
      state: ModelChannelTestCategory | 'error';
      message: string;
      time?: number;
      dynamicPriority?: number;
    };

const TEST_BADGE: Record<
  Exclude<RowTestState['state'], 'testing'>,
  { label: string; className: string }
> = {
  passed: {
    label: '通过',
    className:
      'border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
  },
  disabled: {
    label: '已禁用',
    className:
      'border-red-300 bg-red-100 text-red-800 hover:bg-red-100 dark:border-red-800 dark:bg-red-950 dark:text-red-300'
  },
  failed: {
    label: '失败',
    className:
      'border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300'
  },
  unsupported: { label: '不支持测试', className: '' },
  skipped: { label: '仅测试', className: '' },
  error: { label: '请求失败', className: '' }
};

function TestResultCell({ result }: { result?: RowTestState }) {
  if (!result) return <span className="text-muted-foreground">-</span>;
  if (result.state === 'testing')
    return (
      <span className="flex items-center gap-1 text-sm text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        测试中
      </span>
    );
  const badge = TEST_BADGE[result.state];
  return (
    <div
      className="flex max-w-[220px] items-center gap-1"
      title={result.message}
    >
      <Badge
        variant={badge.className ? undefined : 'outline'}
        className={badge.className}
      >
        {badge.label}
      </Badge>
      {result.state === 'passed' && result.time !== undefined && (
        <span className="font-mono text-xs text-muted-foreground">
          {result.time.toFixed(2)}s
        </span>
      )}
      {result.state !== 'passed' && (
        <span className="truncate text-xs text-muted-foreground">
          {result.message}
        </span>
      )}
    </div>
  );
}

// 按并发上限依次执行 worker，单项失败由 worker 自行兜底
async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
) {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        await worker(items[next++]);
      }
    }
  );
  await Promise.all(runners);
}

// 可编辑优先级单元格：点击进入编辑，回车/确认提交，ESC 取消。
// 提交时调 PUT /api/channel/model_channel_priority，同步更新该渠道该模型所有 group 行。
function PriorityCell({
  channelId,
  model,
  value,
  onUpdated
}: {
  channelId: number;
  model: string;
  value: number;
  onUpdated: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setDraft(String(value));
    setEditing(true);
  };

  const cancel = () => {
    setEditing(false);
    setDraft(String(value));
  };

  const save = async () => {
    const n = parseInt(draft);
    if (isNaN(n) || n < 0) {
      toast.error('优先级必须是非负整数');
      return;
    }
    if (n === value) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/channel/model_channel_priority', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel_id: channelId, model, priority: n })
      });
      const body = await res.json();
      if (res.ok && body.success) {
        toast.success(`已同步更新 ${body.affected} 个分组行`);
        setEditing(false);
        onUpdated();
      } else {
        toast.error(body?.message || '更新失败');
      }
    } catch (e: any) {
      toast.error(e?.message || '网络错误');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <Input
          type="number"
          min={0}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
            if (e.key === 'Escape') cancel();
          }}
          className="h-8 w-20"
          autoFocus
          disabled={saving}
        />
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          onClick={save}
          disabled={saving}
        >
          <Check className="h-4 w-4" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          onClick={cancel}
          disabled={saving}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <span
      className="cursor-pointer rounded px-1 font-mono hover:bg-accent"
      onClick={startEdit}
      title="点击编辑（同步所有分组）"
    >
      {value}
    </span>
  );
}

export default function ModelChannelsTable({ model }: { model: string }) {
  const [data, setData] = useState<ModelChannelItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState('');
  // 默认「启用」：详情页多数场景关心的是当前在服务的渠道，先展示 enabled 也让 SQL 扫描/排序的
  // 分组数从"全部渠道"降到"活的渠道"，页面感官更快。运维排查禁用原因再切到手动/自动禁用。
  const [statusFilter, setStatusFilter] = useState('1');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ model });
      if (typeFilter) params.set('channel_type', typeFilter);
      if (statusFilter !== '0') params.set('status_filter', statusFilter);
      params.set('page', String(currentPage));
      params.set('page_size', String(pageSize));
      const res = await fetch(`/api/channel/model_channels?${params}`);
      const body = await res.json();
      if (res.ok && body?.success) {
        const resData = body.data as ModelChannelsResponse['data'];
        setData(resData.list || []);
        setTotal(resData.total || 0);
      } else {
        setError(body?.message || `加载失败（HTTP ${res.status}）`);
        setData([]);
        setTotal(0);
      }
    } catch (e: any) {
      setError(e?.message || '网络错误');
      setData([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [model, typeFilter, statusFilter, currentPage, pageSize]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 筛选器变化时重置到第一页
  useEffect(() => {
    setCurrentPage(1);
  }, [typeFilter, statusFilter]);

  // 自动刷新：动态优先级 5 分钟更新一次，30 秒拉取足够实时
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(fetchData, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchData]);

  // 选中行：所有行可选；批量启用只作用于其中 auto_disabled 的行
  const [selectedRows, setSelectedRows] = useState<ModelChannelItem[]>([]);
  const [batchEnabling, setBatchEnabling] = useState(false);
  // DataTable 按行下标记录勾选，刷新后排序可能变化（动态优先级更新），操作完成后需清空勾选
  const [resetSelection, setResetSelection] = useState(false);
  useEffect(() => {
    if (resetSelection) setResetSelection(false);
  }, [resetSelection]);

  // 测试结果按 channel_id 保存，仅存在页面状态中
  const [testResults, setTestResults] = useState<Record<number, RowTestState>>(
    {}
  );
  const [batchTesting, setBatchTesting] = useState(false);

  // 切换模型时清空上一模型的测试结果
  useEffect(() => {
    setTestResults({});
  }, [model]);

  const testOne = useCallback(
    async (channelId: number): Promise<RowTestState['state']> => {
      setTestResults((prev) => ({
        ...prev,
        [channelId]: { state: 'testing' }
      }));
      let next: RowTestState;
      try {
        const res = await fetch('/api/channel/model_channel_test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel_id: channelId, model })
        });
        const body = await res.json();
        if (res.ok && body?.success) {
          const r = body.data as ModelChannelTestResult;
          next = {
            state: r.category,
            message: r.message,
            time: r.time,
            dynamicPriority: r.dynamic_priority
          };
        } else {
          next = {
            state: 'error',
            message: body?.message || `请求失败（HTTP ${res.status}）`
          };
        }
      } catch (e: any) {
        next = { state: 'error', message: e?.message || '网络错误' };
      }
      setTestResults((prev) => ({ ...prev, [channelId]: next }));
      return next.state;
    },
    [model]
  );

  const testSingle = async (row: ModelChannelItem) => {
    const state = await testOne(row.channel_id);
    if (state === 'passed') toast.success(`渠道 #${row.channel_id} 测试通过`);
    else if (state === 'disabled')
      toast.error(`渠道 #${row.channel_id} 不可用，已模型级禁用`);
    // 状态与动态优先级可能变化，刷新列表
    if (state !== 'error' && state !== 'unsupported') fetchData();
  };

  const batchTest = async () => {
    const ids = selectedRows.map((r) => r.channel_id);
    if (ids.length === 0) return;
    setBatchTesting(true);
    const counts: Partial<Record<RowTestState['state'], number>> = {};
    try {
      await runWithConcurrency(ids, TEST_CONCURRENCY, async (id) => {
        const state = await testOne(id);
        counts[state] = (counts[state] || 0) + 1;
      });
    } finally {
      setBatchTesting(false);
    }
    const summary = [
      ['通过', counts.passed],
      ['禁用', counts.disabled],
      ['失败', counts.failed],
      ['仅测试', counts.skipped],
      ['不支持', counts.unsupported],
      ['请求失败', counts.error]
    ]
      .filter(([, n]) => n)
      .map(([label, n]) => `${label} ${n}`)
      .join(' / ');
    toast.info(`批量测试完成：${summary}`);
    setResetSelection(true);
    fetchData();
  };
  const anyTesting = useMemo(
    () => Object.values(testResults).some((r) => r.state === 'testing'),
    [testResults]
  );
  const selectableCount = useMemo(
    () => data.filter((d) => d.auto_disabled).length,
    [data]
  );
  const eligibleSelected = useMemo(
    () => selectedRows.filter((r) => r.auto_disabled),
    [selectedRows]
  );

  const batchEnable = async () => {
    if (eligibleSelected.length === 0) return;
    setBatchEnabling(true);
    try {
      const res = await fetch('/api/channel/model_channel_enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: eligibleSelected.map((r) => ({
            channel_id: r.channel_id,
            model
          }))
        })
      });
      const body = await res.json();
      if (res.ok && body.success) {
        const failed = (body.failed || []) as {
          channel_id: number;
          error: string;
        }[];
        if (failed.length > 0) {
          toast.warning(
            `批量启用：成功 ${body.affected}，失败 ${failed.length}`
          );
        } else {
          toast.success(`已启用 ${body.affected} 个模型`);
        }
        setResetSelection(true);
        fetchData();
      } else {
        toast.error(body?.message || '批量启用失败');
      }
    } catch (e: any) {
      toast.error(e?.message || '网络错误');
    } finally {
      setBatchEnabling(false);
    }
  };

  // 列定义用到 model 和 fetchData，故放在组件内
  const columns: ColumnDef<ModelChannelItem>[] = [
    {
      id: 'select',
      header: ({ table }) => (
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected()
              ? true
              : table.getIsSomePageRowsSelected()
              ? 'indeterminate'
              : false
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="全选当前页"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="选择该行"
        />
      ),
      enableSorting: false
    },
    {
      accessorKey: 'channel_id',
      header: '渠道ID',
      cell: ({ row }) => (
        <span className="font-mono text-xs">{row.original.channel_id}</span>
      )
    },
    {
      accessorKey: 'channel_name',
      header: '渠道名称',
      cell: ({ row }) => (
        <span className="font-medium">{row.original.channel_name || '-'}</span>
      )
    },
    {
      accessorKey: 'channel_type',
      header: '类型',
      cell: ({ row }) => typeBadge(row.original.channel_type)
    },
    {
      accessorKey: 'groups',
      header: '分组',
      cell: ({ row }) => {
        const g = row.original.groups || [];
        if (g.length === 0)
          return <span className="text-muted-foreground">-</span>;
        return (
          <div className="flex flex-wrap gap-1">
            {g.map((name) => (
              <Badge
                key={name}
                variant="secondary"
                className="font-mono text-xs"
              >
                {name}
              </Badge>
            ))}
          </div>
        );
      }
    },
    {
      accessorKey: 'channel_status',
      header: '状态',
      cell: ({ row }) =>
        statusBadge(
          row.original.channel_status,
          row.original.enabled,
          row.original.auto_disabled
        )
    },
    {
      accessorKey: 'priority',
      header: '静态优先级',
      cell: ({ row }) => (
        <PriorityCell
          channelId={row.original.channel_id}
          model={model}
          value={row.original.priority}
          onUpdated={fetchData}
        />
      )
    },
    {
      accessorKey: 'dynamic_priority',
      header: '动态优先级',
      cell: ({ row }) => (
        <span className="font-mono font-semibold text-primary">
          {row.original.dynamic_priority || '-'}
        </span>
      )
    },
    {
      id: 'test_result',
      header: '测试结果',
      cell: ({ row }) => (
        <TestResultCell result={testResults[row.original.channel_id]} />
      )
    },
    {
      accessorKey: 'weight',
      header: '权重',
      cell: ({ row }) => (
        <span className="font-mono">{row.original.weight}</span>
      )
    },
    {
      accessorKey: 'unit_price',
      header: '单价',
      cell: ({ row }) => (
        <span className="font-mono">
          {row.original.unit_price > 0
            ? row.original.unit_price.toFixed(4)
            : '-'}
        </span>
      )
    },
    {
      id: 'actions',
      header: '操作',
      cell: ({ row }) => {
        const testing =
          testResults[row.original.channel_id]?.state === 'testing';
        return (
          <Button
            variant="outline"
            size="sm"
            onClick={() => testSingle(row.original)}
            disabled={testing || batchTesting}
          >
            {testing ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : (
              <FlaskConical className="mr-1 h-3 w-3" />
            )}
            测试
          </Button>
        );
      },
      enableSorting: false
    }
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={typeFilter || 'all'}
          onValueChange={(v) => setTypeFilter(v === 'all' ? '' : v)}
        >
          <SelectTrigger className="w-48">
            <SelectValue placeholder="全部渠道类型" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部渠道类型</SelectItem>
            {TYPE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="状态筛选" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">全部状态</SelectItem>
            <SelectItem value="1">启用</SelectItem>
            <SelectItem value="2">手动禁用</SelectItem>
            <SelectItem value="3">渠道自动禁用</SelectItem>
            <SelectItem value="4">模型自动禁用</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchData}
          disabled={loading}
        >
          <RefreshCw
            className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`}
          />
          刷新
        </Button>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => setAutoRefresh(e.target.checked)}
            className="h-4 w-4"
          />
          自动刷新（30s）
        </label>
        <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          {selectedRows.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={batchTest}
              disabled={batchTesting || anyTesting}
            >
              {batchTesting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <FlaskConical className="mr-2 h-4 w-4" />
              )}
              测试所选 ({selectedRows.length})
            </Button>
          )}
          {eligibleSelected.length > 0 && (
            <Button
              variant="default"
              size="sm"
              onClick={batchEnable}
              disabled={batchEnabling}
            >
              批量启用 ({eligibleSelected.length})
            </Button>
          )}
          <span>共 {total} 个渠道</span>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        同一渠道挂载同一模型时，所有分组的优先级/状态同步——编辑优先级会一次性更新该渠道该模型的全部分组行。
        测试通过会更新动态优先级并恢复模型自动禁用；命中自动禁用规则（如 key
        失效、额度耗尽）会模型级禁用并清空动态优先级，超时/限流等临时错误不禁用。
        {selectableCount > 0 && (
          <span className="ml-1 text-amber-700 dark:text-amber-300">
            当前页有 {selectableCount} 个模型级自动禁用行，可勾选后批量启用。
          </span>
        )}
      </p>

      {error && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="rounded-md border">
        <DataTable
          columns={columns}
          data={data}
          totalItems={total}
          onSelectionChange={setSelectedRows}
          resetSelection={resetSelection}
          currentPage={currentPage}
          pageSize={pageSize}
          setCurrentPage={setCurrentPage}
          setPageSize={setPageSize}
          pageSizeOptions={[10, 20, 50, 100]}
          minWidth="1400px"
        />
      </div>
    </div>
  );
}
