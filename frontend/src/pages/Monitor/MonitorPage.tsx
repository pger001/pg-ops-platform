import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getConnections, getSlowQueries } from '../../api/monitor'
import StatusBar from '../../components/StatusBar'
import Badge from '../../components/Badge'
import SqlEditor from '../../components/SqlEditor'

export default function MonitorPage() {
  const [activeTab, setActiveTab] = useState<'connections' | 'slow'>('connections')
  const [sortBy, setSortBy] = useState('avg_ms')

  const { data: connections = [] } = useQuery({
    queryKey: ['connections'],
    queryFn: () => getConnections(),
    refetchInterval: 30000,
  })

  const { data: slowQueries = [] } = useQuery({
    queryKey: ['slow-queries', sortBy],
    queryFn: () => getSlowQueries(undefined, sortBy),
    refetchInterval: 300000,
  })

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex gap-1 border-b border-gray-200">
        {[
          { key: 'connections', label: '连接数监控' },
          { key: 'slow', label: '慢查询 Top N' },
        ].map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key as typeof activeTab)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === key
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Connections Tab */}
      {activeTab === 'connections' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {(connections as any[]).map((inst: any) => (
            <div key={inst.instance_id} className="bg-white rounded-lg border border-gray-200 p-4">
              <div className="flex items-center gap-2 mb-3">
                <span className="font-medium text-gray-800 text-sm">{inst.instance_name}</span>
                <Badge label={inst.env} variant={inst.env === 'prod' ? 'error' : 'info'} />
              </div>
              <StatusBar used={inst.used} max={inst.max} />
              <div className="mt-3 flex flex-wrap gap-1">
                {(inst.by_schema ?? []).map((s: any) => (
                  <span key={s.schema_name} className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                    {s.schema_name}: {s.count}
                  </span>
                ))}
              </div>
              <p className="text-xs text-gray-400 mt-2">
                采集于 {new Date(inst.collected_at).toLocaleTimeString()}
              </p>
            </div>
          ))}
          {(connections as any[]).length === 0 && (
            <div className="col-span-3 text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">📊</p>
              <p>暂无连接数据（Celery collector 未运行）</p>
            </div>
          )}
        </div>
      )}

      {/* Slow Queries Tab */}
      {activeTab === 'slow' && (
        <div className="space-y-3">
          {/* Sort buttons */}
          <div className="flex gap-2 items-center">
            <span className="text-sm text-gray-500">排序：</span>
            {[
              { key: 'avg_ms', label: '平均耗时' },
              { key: 'calls', label: '调用次数' },
              { key: 'total_ms', label: '总耗时' },
            ].map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setSortBy(key)}
                className={`px-3 py-1 text-xs rounded border transition-colors ${
                  sortBy === key
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(slowQueries as any[]).map((q: any, i: number) => (
            <div key={i} className="bg-white rounded-lg border border-gray-200 p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-400 font-mono">#{q.rank ?? i + 1}</span>
                  {q.instance_name && <Badge label={q.instance_name} variant="info" />}
                  {q.schema_hint && <Badge label={q.schema_hint} variant="default" />}
                </div>
                <div className="flex items-center gap-4 text-sm">
                  <span className="text-red-600 font-bold">{q.avg_ms}ms</span>
                  <span className="text-gray-400 text-xs">{q.calls} 次</span>
                </div>
              </div>
              <div style={{ maxHeight: 60, overflow: 'hidden' }}>
                <SqlEditor value={q.sql ?? ''} readOnly height="60px" />
              </div>
              {q.suggestion && (
                <div className="mt-2 text-xs text-green-700 bg-green-50 rounded px-3 py-1.5">
                  💡 {q.suggestion}
                </div>
              )}
            </div>
          ))}
          {(slowQueries as any[]).length === 0 && (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">🔍</p>
              <p>暂无慢查询数据（需要 pg_stat_statements 扩展）</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
