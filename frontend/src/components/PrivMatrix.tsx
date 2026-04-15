import { useState } from 'react'
import Badge from './Badge'
import Pagination from './Pagination'

interface PrivilegeItem {
  grantee: string
  privileges: string[]
}

interface ObjectItem {
  object_name: string
  owner?: string
  privileges: PrivilegeItem[]
  size_bytes?: number
}

interface PrivMatrixProps {
  items: ObjectItem[]
  type?: 'tables' | 'views' | 'sequences'
}

const DEFAULT_PAGE_SIZE = 20

export default function PrivMatrix({ items, type }: PrivMatrixProps) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  if (!items || items.length === 0) return <p className="text-sm text-gray-400">暂无数据</p>

  const typeLabel = type === 'tables' ? '表' : type === 'views' ? '视图' : type === 'sequences' ? '序列' : '对象'

  // 搜索过滤
  const filtered = search
    ? items.filter((i) => i.object_name.toLowerCase().includes(search.toLowerCase()))
    : items

  // 搜索词变化时重置到第一页
  const handleSearch = (val: string) => {
    setSearch(val)
    setPage(1)
  }

  // 分页切片
  const total = filtered.length
  const pageData = filtered.slice((page - 1) * pageSize, page * pageSize)

  // 收集当前页所有授权用户列（基于当前页数据，避免列过多）
  const grantees = Array.from(
    new Set(pageData.flatMap((i) => i.privileges.map((p) => p.grantee)))
  )

  return (
    <div className="space-y-3">
      {/* 搜索栏 */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-xs">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs">🔍</span>
          <input
            type="text"
            placeholder={`过滤${typeLabel}名称…`}
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
            className="w-full pl-7 pr-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {search && (
            <button
              onClick={() => handleSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
            >✕</button>
          )}
        </div>
        <span className="text-xs text-gray-400">
          {filtered.length === items.length
            ? `共 ${items.length} 个${typeLabel}`
            : `${filtered.length} / ${items.length} 个${typeLabel}`}
        </span>
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">无匹配的{typeLabel}名称</p>
      ) : (
        <>
          <div className="overflow-auto">
            <table className="min-w-full text-sm border-collapse">
              <thead>
                <tr className="bg-gray-50">
                  <th className="text-left px-3 py-2 border border-gray-200 font-medium text-gray-600 text-xs">{typeLabel}名</th>
                  <th className="text-left px-3 py-2 border border-gray-200 font-medium text-gray-600 text-xs">Owner</th>
                  {grantees.map((g) => (
                    <th key={g} className="text-left px-3 py-2 border border-gray-200 font-medium text-gray-600 text-xs">{g}</th>
                  ))}
                  <th className="text-left px-3 py-2 border border-gray-200 font-medium text-gray-600 text-xs">大小</th>
                </tr>
              </thead>
              <tbody>
                {pageData.map((item) => {
                  const privMap = Object.fromEntries(item.privileges.map((p) => [p.grantee, p.privileges]))
                  const highlight = (name: string) => {
                    if (!search) return <span className="font-mono text-xs">{name}</span>
                    const idx = name.toLowerCase().indexOf(search.toLowerCase())
                    if (idx === -1) return <span className="font-mono text-xs">{name}</span>
                    return (
                      <span className="font-mono text-xs">
                        {name.slice(0, idx)}
                        <mark className="bg-yellow-200 rounded px-0.5">{name.slice(idx, idx + search.length)}</mark>
                        {name.slice(idx + search.length)}
                      </span>
                    )
                  }
                  return (
                    <tr key={item.object_name} className="hover:bg-gray-50">
                      <td className="px-3 py-2 border border-gray-200">{highlight(item.object_name)}</td>
                      <td className="px-3 py-2 border border-gray-200">
                        <Badge label={item.owner ?? '-'} variant="info" />
                      </td>
                      {grantees.map((g) => (
                        <td key={g} className="px-3 py-2 border border-gray-200">
                          <div className="flex flex-wrap gap-1">
                            {(privMap[g] ?? []).map((p: string) => (
                              <Badge key={p} label={p} variant="default" />
                            ))}
                            {!privMap[g] && <span className="text-gray-300">—</span>}
                          </div>
                        </td>
                      ))}
                      <td className="px-3 py-2 border border-gray-200 text-gray-500 text-xs">
                        {item.size_bytes != null ? `${(item.size_bytes / 1024 / 1024).toFixed(2)} MB` : '-'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* 分页 */}
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            pageSizeOptions={[10, 20, 50, 100]}
            onPageChange={setPage}
            onPageSizeChange={(s) => { setPageSize(s); setPage(1) }}
          />
        </>
      )}
    </div>
  )
}
