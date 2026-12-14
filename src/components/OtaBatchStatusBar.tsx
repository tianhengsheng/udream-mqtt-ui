/**
 * 设备列表顶部活跃批量升级任务条（支持多批次平铺展示与失败重试）。
 */
import { useCallback, useEffect, useState } from 'react';
import { Button, Modal, Space, Tooltip, Typography, message } from 'antd';
import { CHIP_LABEL } from '../api/firmware';
import { cancelBatch, fetchActiveBatches, retryFailedBatch, type OtaBatchSummary } from '../api/otaPush';
import { setOtaRecordPreset } from '../api/otaRecord';
import { navigateTo } from '../nav';

const { Text } = Typography;

interface Props {
  /** 外部触发刷新（比如刚推送完）的计数器，变了就立即重拉 */
  refreshSeq?: number;
  /** 取消/重试导致锁定态变化时通知父组件刷新设备列表 */
  onChanged?: () => void;
}

export function OtaBatchStatusBar({ refreshSeq = 0, onChanged }: Props) {
  const [batches, setBatches] = useState<OtaBatchSummary[]>([]);
  const [busyBatchId, setBusyBatchId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchActiveBatches();
      setBatches(list);
    } catch {
      /* 全局拦截器已提示 */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, refreshSeq]);

  if (batches.length === 0) return null;

  const onCancel = (batch: OtaBatchSummary) => {
    const id = String(batch.batchId);
    Modal.confirm({
      title: '取消本次批量升级？',
      content: `将取消 ${batch.pendingCount} 台尚未开始（指令未送达）的设备并释放锁定；已开始的 ${batch.inProgressCount} 台指令已到设备，无法撤回，会继续升级到终态。`,
      okText: '确认取消',
      okButtonProps: { danger: true, 'data-testid': 'otaBatch.cancel-confirm' },
      cancelText: '再想想',
      onOk: async () => {
        setBusyBatchId(id);
        try {
          const n = await cancelBatch(id);
          message.success(`已取消 ${n} 台`);
          await load();
          onChanged?.();
        } finally {
          setBusyBatchId(null);
        }
      },
    });
  };

  const onRetryFailed = (batch: OtaBatchSummary) => {
    const id = String(batch.batchId);
    Modal.confirm({
      title: '重试本批次失败设备？',
      content: `将对本批次失败的 ${batch.failedCount} 台设备按原固件（${batch.targetVersion}）创建新升级任务；已被其他任务占用的设备将自动跳过。`,
      okText: '确认重试',
      okButtonProps: { 'data-testid': 'otaBatch.retry-confirm' },
      cancelText: '取消',
      onOk: async () => {
        setBusyBatchId(id);
        try {
          const r = await retryFailedBatch(id);
          message.success(`已发起重试：待推 ${r.pendingCount} 台，跳过 ${r.skippedCount} 台`);
          await load();
          onChanged?.();
        } finally {
          setBusyBatchId(null);
        }
      },
    });
  };

  const viewRecords = (batch: OtaBatchSummary) => {
    setOtaRecordPreset({
      targetVersion: batch.targetVersion,
      chip: batch.chip,
      deviceModel: 4,
    });
    navigateTo('pcOtaRecord');
  };

  const linkStyle = { padding: 0, height: 'auto', fontSize: 12 } as const;

  return (
    <div data-testid="otaBatch.bar" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {batches.map((batch) => {
        const id = String(batch.batchId);
        const busy = busyBatchId === id;
        const counts: Array<{ key: string; label: string; n: number; color: string; tip: string }> = [
          { key: 'pending', label: '待推', n: batch.pendingCount, color: '#faad14', tip: '待升级且指令未送达（离线 / 运行中，等补推）' },
          { key: 'progress', label: '进行中', n: batch.inProgressCount, color: '#1677ff', tip: '指令已到设备，下载 / 安装 / 重启中' },
          { key: 'success', label: '成功', n: batch.successCount, color: '#52c41a', tip: '已升级成功' },
          { key: 'failed', label: '失败', n: batch.failedCount, color: '#ff4d4f', tip: '失败 / 超时 / 人工取消（已释放锁定）' },
        ];
        return (
          <div
            key={id}
            data-testid={`otaBatch.bar-${id}`}
            style={{
              padding: '6px 12px',
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 16,
              fontSize: 12,
              background: '#f0f5ff',
              border: '1px solid #adc6ff',
              borderRadius: 6,
            }}
          >
            <Space size={6}>
              <Text style={{ fontSize: 12 }}>升级中</Text>
              <Text strong style={{ fontSize: 12 }}>{batch.targetVersion}</Text>
              {batch.chip ? <Text type="secondary" style={{ fontSize: 12 }}>{CHIP_LABEL[batch.chip] ?? batch.chip}</Text> : null}
              <Text type="secondary" style={{ fontSize: 12 }}>· 共 {batch.total} 台</Text>
              {batch.pushTime ? <Text type="secondary" style={{ fontSize: 12 }}>· {batch.pushTime}</Text> : null}
            </Space>
            <Space size={14}>
              {counts.map((c) => (
                <Tooltip key={c.key} title={c.tip}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 6, height: 6, borderRadius: 3, background: c.n > 0 ? c.color : '#d9d9d9' }} />
                    <Text type={c.n > 0 ? undefined : 'secondary'} style={{ fontSize: 12 }}>{c.label}</Text>
                    <Text strong={c.n > 0} type={c.n > 0 ? undefined : 'secondary'} style={{ fontSize: 12 }}>{c.n}</Text>
                  </span>
                </Tooltip>
              ))}
            </Space>
            <Space size={12} style={{ marginLeft: 'auto' }}>
              <Button type="link" size="small" style={linkStyle} data-testid="otaBatch.refresh" loading={loading} onClick={() => void load()}>
                刷新
              </Button>
              <Button type="link" size="small" style={linkStyle} data-testid="otaBatch.records" onClick={() => viewRecords(batch)}>
                查看记录
              </Button>
              {batch.failedCount > 0 && (
                <Button
                  type="link"
                  size="small"
                  style={linkStyle}
                  data-testid={`otaBatch.retry-${id}`}
                  loading={busy}
                  onClick={() => onRetryFailed(batch)}
                >
                  重试失败
                </Button>
              )}
              <Tooltip title={batch.pendingCount === 0 ? '没有可取消的设备：指令已送达的无法撤回' : `取消 ${batch.pendingCount} 台尚未送达指令的设备`}>
                <Button
                  type="link"
                  size="small"
                  danger
                  style={linkStyle}
                  data-testid="otaBatch.cancel"
                  loading={busy}
                  disabled={batch.pendingCount === 0}
                  onClick={() => onCancel(batch)}
                >
                  取消升级
                </Button>
              </Tooltip>
            </Space>
          </div>
        );
      })}
    </div>
  );
}
