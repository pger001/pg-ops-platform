import clsx from 'clsx'

interface StatusBarProps {
  used: number
  max: number
}

export default function StatusBar({ used, max }: StatusBarProps) {
  const pct = max > 0 ? Math.min((used / max) * 100, 100) : 0
  const color = pct > 85 ? 'bg-red-500' : pct > 65 ? 'bg-orange-400' : 'bg-green-500'

  return (
    <div className="w-full">
      <div className="flex justify-between text-xs text-gray-500 mb-1">
        <span>{used} / {max}</span>
        <span className={clsx(pct > 85 ? 'text-red-600 font-medium' : '')}>{pct.toFixed(0)}%</span>
      </div>
      <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
        <div className={clsx('h-full rounded-full transition-all', color)} style={{ width: `${pct}%` }} />
      </div>
      {pct > 85 && <p className="text-xs text-red-600 mt-1">连接数告警：已超过 85%</p>}
    </div>
  )
}
