import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getBackupRecords, getBackupSummary, triggerBackup, executeRollback } from '../../api/backup'
import { getSchemas, type Schema } from '../../api/schemas'
import Badge from '../../components/Badge'

const STATUS_FILTER = ['全部', 'success', 'failed', 'running']
const TYPE_FILTER   = ['全部', 'schema', 'rollback_snapshot']

function statusVariant(s: string) {
  if (s === 'success') return 'success'
  if (s === 'failed') return 'error'
  if (s === 'running') return 'warn'
  return 'default'
}

function typeLabel(t: string) {
  if (t === 'rollback_snapshot') return '回滚快照'
  if (t === 'schema') return '全量备份'
  return t
}

function formatBytes(b?: number) {
  if (!b) return '-'
  if (b > 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`
  if (b > 1024 * 1024) return `${(b / 1024 / 1024).toFixed(2)} MB`
  return `${(b / 1024).toFixed(1)} KB`
}

// ─── Rollback SQL Viewer ──────────────────────────────────────────────────────
function RollbackModal({ record, onClose }: { record: any; onClose: () => void }) {
  const qc = useQueryClient()
  const [confirmed, setConfirmed] = useState(false)

  const rollbackMut = useMutation({
    mutationFn: () => executeRollback(record.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['backups'] })
      setConfirmed(true)
    },
  })

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div
        className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-gray-800">回滚快照详情</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {record.target_object} · {new Date(record.executed_at).toLocaleString()}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>
        </div>

        <div className="flex-1 overflow-auto p-4">
          <p className="text-xs text-gray-500 mb-2 font-medium">回滚 SQL（执行后将还原被删除的对象/数据）</p>
          <pre className="bg-gray-900 text-green-400 text-xs rounded-lg p-4 overflow-auto whitespace-pre-wrap font-mono leading-5">
            {record.rollback_sql}
          </pre>
        </div>

        <div className="px-5 py-4 border-t border-gray-200 flex items-center gap-3">
          {confirmed ? (
            <p className="text-sm text-green-600 font-medium">✓ 回滚执行完成</p>
          ) : (
            <>
              <button
                onClick={() => rollbackMut.mutate()}
                disabled={rollbackMut.isPending}
                className="px-4 py-2 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-40"
              >
                {rollbackMut.isPending ? '执行中…' : '⚡ 立即执行回滚'}
              </button>
              {rollbackMut.isError && (
                <p className="text-xs text-red-500">
                  {(rollbackMut.error as any)?.response?.data?.detail ?? '执行失败'}
                </p>
              )}
              <p className="text-xs text-gray-400">⚠ 回滚操作不可撤销，请确认后执行</p>
            </>
          )}
          <button onClick={onClose} className="ml-auto text-sm text-gray-500 hover:text-gray-700">关闭</button>
        </div>
      </div>
    </div>
  )
}

// ─── New Backup Modal ─────────────────────────────────────────────────────────
function NewBackupModal({ schemas, onClose, onSuccess }: {
  schemas: Schema[]; onClose: () => void; onSuccess: () => void
}) {
  const [selectedId, setSelectedId] = useState<number>(schemas[0]?.id ?? 0)
  const [result, setResult] = useState<any>(null)
  const [err, setErr] = useState('')

  const mut = useMutation({
    mutationFn: () => triggerBackup(selectedId),
    onSuccess: (data) => { setResult(data); onSuccess() },
    onError: (e: any) => setErr(e.response?.data?.detail ?? '备份失败'),
  })

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-gray-800 mb-1">新建全量备份</h3>
        <p className="text-xs text-gray-500 mb-4">对指定 Schema 执行逻辑备份（pg_dump），记录元数据与存储路径。</p>

        {!result ? (
          <>
            <div className="mb-3">
              <label className="block text-xs font-medium text-gray-600 mb-1">目标 Schema</label>
              <select
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={selectedId}
                onChange={(e) => setSelectedId(Number(e.target.value))}
              >
                {schemas.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.instance_name} / {s.db_name}.{s.schema_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="bg-blue-50 rounded-lg p-3 text-xs text-blue-700 mb-4 space-y-1">
              <p>📦 备份类型：逻辑备份（结构 + 数据）</p>
              <p>🗓 保留策略：30 天</p>
              <p>💡 执行 DROP/DELETE 操作时系统会<strong>自动</strong>生成回滚快照</p>
            </div>
            {err && <p className="text-xs text-red-500 mb-3">{err}</p>}
            <div className="flex gap-2">
              <button onClick={() => mut.mutate()} disabled={mut.isPending || !selectedId}
                className="flex-1 bg-blue-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-40">
                {mut.isPending ? '备份中…' : '立即备份'}
              </button>
              <button onClick={onClose} className="flex-1 border border-gray-300 rounded-lg py-2 text-sm hover:bg-gray-50">取消</button>
            </div>
          </>
        ) : (
          <div className="text-center py-4">
            <div className="text-4xl mb-2">✅</div>
            <p className="text-sm font-medium text-gray-800 mb-1">备份成功</p>
            {result.size_bytes && <p className="text-xs text-gray-500">{formatBytes(result.size_bytes)}</p>}
            {result.storage_path && <p className="text-xs text-gray-400 font-mono mt-1 break-all">{result.storage_path}</p>}
            <button onClick={onClose} className="mt-4 px-6 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">关闭</button>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function BackupPage() {
  const [statusFilter, setStatusFilter] = useState('全部')
  const [typeFilter, setTypeFilter] = useState('全部')
  const [showNewBackup, setShowNewBackup] = useState(false)
  const [rollbackRecord, setRollbackRecord] = useState<any>(null)
  const qc = useQueryClient()

  const { data: summary } = useQuery({ queryKey: ['backup-summary'], queryFn: getBackupSummary })
  const { data: allRecords = [] } = useQuery({
    queryKey: ['backups'],
    queryFn: () => getBackupRecords(),
    refetchInterval: (query) =>
      (query.state.data as any[])?.some((r: any) => r.status === 'running') ? 5000 : false,
  })
  const { data: schemas = [] } = useQuery<Schema[]>({ queryKey: ['schemas'], queryFn: getSchemas })

  // client-side filtering
  const records = (allRecords as any[]).filter((r) => {
    if (statusFilter !== '全部' && r.status !== statusFilter) return false
    if (typeFilter !== '全部' && r.backup_type !== typeFilter) return false
    return true
  })

  const rollbackCount = (allRecords as any[]).filter((r) => r.backup_type === 'rollback_snapshot').length

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['backups'] })
    qc.invalidateQueries({ queryKey: ['backup-summary'] })
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-gray-800">备份管理</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            全量备份（手动触发）与回滚快照（DROP/DELETE 前自动生成）
          </p>
        </div>
        <button
          onClick={() => setShowNewBackup(true)}
          disabled={schemas.length === 0}
          className="px-4 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 flex items-center gap-2"
        >
          💾 新建备份
        </button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-4 gap-3">
        {[
          { label: '备份总数', value: summary?.total ?? 0, color: 'text-gray-800', icon: '📦' },
          { label: '成功', value: summary?.success ?? 0, color: 'text-green-600', icon: '✓' },
          { label: '失败', value: summary?.failed ?? 0, color: 'text-red-600', icon: '✕' },
          { label: '回滚快照', value: rollbackCount, color: 'text-orange-600', icon: '🔄' },
        ].map(({ label, value, color, icon }) => (
          <div key={label} className="bg-white rounded-lg border border-gray-200 p-3 text-center">
            <p className="text-base mb-0.5">{icon}</p>
            <p className={`text-2xl font-bold ${color}`}>{value}</p>
            <p className="text-xs text-gray-500 mt-0.5">{label}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-4 items-center">
        <div className="flex gap-1 border-b border-gray-200">
          {STATUS_FILTER.map((s) => (
            <button key={s} onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 text-sm font-medium border-b-2 transition-colors ${
                statusFilter === s ? 'border-blue-500 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}>{s}</button>
          ))}
        </div>
        <div className="flex gap-1 border-b border-gray-200">
          {TYPE_FILTER.map((t) => (
            <button key={t} onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 text-sm font-medium border-b-2 transition-colors ${
                typeFilter === t ? 'border-orange-500 text-orange-600' : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}>{t === '全部' ? '全部类型' : typeLabel(t)}</button>
          ))}
        </div>
      </div>

      {/* Records */}
      <div className="space-y-2">
        {records.map((rec: any) => (
          <div key={rec.id}
            className={`bg-white rounded-lg border p-4 ${rec.status === 'failed' ? 'border-red-300' : rec.backup_type === 'rollback_snapshot' ? 'border-orange-200 bg-orange-50/30' : 'border-gray-200'}`}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs text-gray-400">#{rec.id}</span>
              <Badge label={typeLabel(rec.backup_type)} variant={rec.backup_type === 'rollback_snapshot' ? 'warn' : 'default'} />
              <span className="font-medium text-sm text-gray-800">{rec.db_name}</span>
              {rec.schema_name && <Badge label={rec.schema_name} variant="info" />}
              {rec.target_object && (
                <span className="text-xs text-orange-700 font-mono bg-orange-100 px-1.5 py-0.5 rounded">
                  🎯 {rec.target_object}
                </span>
              )}
              <Badge label={rec.status} variant={statusVariant(rec.status)} />
              {rec.size_bytes && <span className="text-sm text-gray-500">{formatBytes(rec.size_bytes)}</span>}
              {rec.triggered_by_job_id && (
                <span className="text-xs text-gray-400">来自 Job#{rec.triggered_by_job_id}</span>
              )}
              <span className="ml-auto text-xs text-gray-400">{new Date(rec.executed_at).toLocaleString()}</span>
            </div>

            {rec.storage_path && (
              <p className="mt-1.5 text-xs text-gray-400 font-mono truncate">💾 {rec.storage_path}</p>
            )}

            {rec.retain_days && (
              <p className="mt-1 text-xs text-gray-400">📅 保留 {rec.retain_days} 天</p>
            )}

            {/* Rollback action */}
            {rec.backup_type === 'rollback_snapshot' && rec.rollback_sql && (
              <div className="mt-2 flex items-center gap-2">
                <button
                  onClick={() => setRollbackRecord(rec)}
                  className="text-xs px-3 py-1 rounded border border-orange-300 text-orange-600 hover:bg-orange-50"
                >
                  🔍 查看回滚 SQL
                </button>
                <span className="text-xs text-gray-400">执行后可还原已删除的对象/数据</span>
              </div>
            )}

            {rec.status === 'running' && (
              <div className="mt-2">
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-400 rounded-full animate-pulse w-1/2" />
                </div>
              </div>
            )}
          </div>
        ))}

        {records.length === 0 && (
          <div className="text-center py-16 text-gray-400 bg-white rounded-lg border border-gray-200">
            <p className="text-4xl mb-3">💾</p>
            <p className="text-sm mb-2">暂无{typeFilter !== '全部' ? typeLabel(typeFilter) : ''}记录</p>
            {typeFilter === 'rollback_snapshot' && (
              <p className="text-xs text-gray-400">执行 DROP/DELETE 类 SQL 时系统将自动生成回滚快照</p>
            )}
            {typeFilter !== 'rollback_snapshot' && schemas.length > 0 && (
              <button onClick={() => setShowNewBackup(true)} className="text-sm text-blue-500 hover:text-blue-700">
                点击新建备份 →
              </button>
            )}
          </div>
        )}
      </div>

      {showNewBackup && (
        <NewBackupModal schemas={schemas} onClose={() => setShowNewBackup(false)} onSuccess={invalidate} />
      )}
      {rollbackRecord && (
        <RollbackModal record={rollbackRecord} onClose={() => setRollbackRecord(null)} />
      )}
    </div>
  )
}
