import { useState, useCallback, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getAuditLogs, exportAudit } from '../../api/audit'
import Badge from '../../components/Badge'

const OP_TYPES = ['全部', 'DDL', 'DML', 'GRANT']

function opVariant(op: string) {
  if (op === 'DDL') return 'warn'
  if (op === 'GRANT') return 'info'
  return 'default'
}

export default function AuditPage() {
  const [search, setSearch] = useState('')
  const [opType, setOpType] = useState('全部')
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState<number | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const handleSearch = useCallback((v: string) => {
    setSearch(v)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => setDebouncedSearch(v), 400)
  }, [])

  const { data } = useQuery({
    queryKey: ['audit', opType, debouncedSearch, page],
    queryFn: () =>
      getAuditLogs({
        op_type: opType === '全部' ? undefined : opType,
        search: debouncedSearch || undefined,
        page,
        page_size: 20,
      }),
  })

  const items: any[] = data?.items ?? []
  const total: number = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / 20))

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="bg-white rounded-lg border border-gray-200 p-3 flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder="搜索 SQL / 用户..."
          className="border border-gray-300 rounded px-3 py-1.5 text-sm w-56 focus:outline-none focus:ring-1 focus:ring-blue-400"
        />
        <div className="flex gap-1">
          {OP_TYPES.map((op) => (
            <button
              key={op}
              onClick={() => { setOpType(op); setPage(1) }}
              className={`px-3 py-1.5 text-xs rounded border transition-colors ${
                opType === op ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {op}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <button
            onClick={() => exportAudit()}
            className="px-3 py-1.5 text-xs rounded border border-gray-300 hover:bg-gray-50 text-gray-600"
          >
            导出 CSV
          </button>
        </div>
      </div>

      {/* Log list */}
      <div className="space-y-2">
        {items.map((log: any) => (
          <div
            key={log.id}
            className="bg-white rounded-lg border border-gray-200 overflow-hidden"
          >
            {/* Collapsed row */}
            <div
              className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50 text-sm"
              onClick={() => setExpanded(expanded === log.id ? null : log.id)}
            >
              <span className="text-xs text-gray-400 font-mono w-40 shrink-0">
                {new Date(log.time).toLocaleString()}
              </span>
              <Badge label={log.op_type} variant={opVariant(log.op_type)} />
              <span className="text-gray-700 font-medium shrink-0">{log.operator}</span>
              {log.client_ip && <span className="text-gray-400 text-xs">{log.client_ip}</span>}
              {log.app_name && <span className="text-gray-400 text-xs">{log.app_name}</span>}
              <Badge label={log.status} variant={log.status === 'success' ? 'success' : log.status === 'rejected' ? 'error' : 'warn'} />
              <span className="text-gray-500 text-xs font-mono truncate flex-1">
                {(log.sql_text ?? '').slice(0, 80)}
              </span>
              <span className="text-gray-400 ml-auto">{expanded === log.id ? '▲' : '▼'}</span>
            </div>

            {/* Expanded detail */}
            {expanded === log.id && (
              <div className="border-t border-gray-100 px-4 py-3 space-y-3 bg-gray-50">
                {log.target && (
                  <p className="text-xs text-gray-500">目标：<span className="font-mono text-gray-700">{log.target}</span></p>
                )}
                {log.sql_text && (
                  <div>
                    <p className="text-xs text-gray-500 mb-1">完整 SQL</p>
                    <pre className="text-xs bg-gray-800 text-green-300 rounded p-3 overflow-auto">{log.sql_text}</pre>
                  </div>
                )}
                {(log.diff_before || log.diff_after) && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-xs text-red-500 mb-1">变更前</p>
                      <pre className="text-xs bg-red-50 border border-red-200 rounded p-2 overflow-auto">{log.diff_before}</pre>
                    </div>
                    <div>
                      <p className="text-xs text-green-600 mb-1">变更后</p>
                      <pre className="text-xs bg-green-50 border border-green-200 rounded p-2 overflow-auto">{log.diff_after}</pre>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {items.length === 0 && (
          <div className="text-center py-16 text-gray-400 bg-white rounded-lg border border-gray-200">
            <p className="text-4xl mb-3">📋</p>
            <p>暂无审计日志</p>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex justify-center gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className="px-3 py-1 text-sm border rounded disabled:opacity-40 hover:bg-gray-50"
          >
            上一页
          </button>
          <span className="px-3 py-1 text-sm text-gray-500">{page} / {totalPages}（共 {total} 条）</span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
            className="px-3 py-1 text-sm border rounded disabled:opacity-40 hover:bg-gray-50"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  )
}
