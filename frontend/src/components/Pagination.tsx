interface PaginationProps {
  page: number           // 当前页（从 1 开始）
  pageSize: number       // 每页条数
  total: number          // 总条数
  pageSizeOptions?: number[]
  onPageChange: (page: number) => void
  onPageSizeChange?: (size: number) => void
}

export default function Pagination({
  page,
  pageSize,
  total,
  pageSizeOptions = [10, 20, 50, 100],
  onPageChange,
  onPageSizeChange,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, total)

  // 生成页码按钮（最多显示 7 个，超出用省略号）
  const pages: (number | '...')[] = []
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i)
  } else {
    pages.push(1)
    if (page > 3) pages.push('...')
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) {
      pages.push(i)
    }
    if (page < totalPages - 2) pages.push('...')
    pages.push(totalPages)
  }

  const btnBase = 'min-w-[28px] h-7 px-1.5 text-xs rounded border transition-colors'
  const btnActive = 'bg-blue-600 text-white border-blue-600 font-medium'
  const btnNormal = 'border-gray-200 text-gray-600 hover:bg-gray-50'
  const btnDisabled = 'border-gray-100 text-gray-300 cursor-not-allowed'

  return (
    <div className="flex items-center justify-between pt-3 border-t border-gray-100 mt-2">
      {/* 总数 + 每页条数 */}
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <span>共 {total} 条，第 {start}–{end} 条</span>
        {onPageSizeChange && (
          <>
            <span className="text-gray-300">|</span>
            <span>每页</span>
            <select
              className="border border-gray-200 rounded px-1 py-0.5 text-xs text-gray-600 focus:outline-none focus:ring-1 focus:ring-blue-400"
              value={pageSize}
              onChange={(e) => { onPageSizeChange(Number(e.target.value)); onPageChange(1) }}
            >
              {pageSizeOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <span>条</span>
          </>
        )}
      </div>

      {/* 页码 */}
      <div className="flex items-center gap-1">
        <button
          className={`${btnBase} ${page <= 1 ? btnDisabled : btnNormal}`}
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          ‹
        </button>
        {pages.map((p, idx) =>
          p === '...' ? (
            <span key={`ellipsis-${idx}`} className="px-1 text-xs text-gray-400">…</span>
          ) : (
            <button
              key={p}
              className={`${btnBase} ${p === page ? btnActive : btnNormal}`}
              onClick={() => onPageChange(p as number)}
            >
              {p}
            </button>
          )
        )}
        <button
          className={`${btnBase} ${page >= totalPages ? btnDisabled : btnNormal}`}
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          ›
        </button>
      </div>
    </div>
  )
}
