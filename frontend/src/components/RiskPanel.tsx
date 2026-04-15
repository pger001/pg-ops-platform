import type { RiskItem } from '../api/batch'

interface RiskPanelProps {
  risks: RiskItem[]
}

export default function RiskPanel({ risks }: RiskPanelProps) {
  if (risks.length === 0) return null

  return (
    <div className="space-y-2 mt-3">
      {risks.map((risk, i) => (
        <div
          key={i}
          className={`flex gap-2 p-3 rounded border text-sm ${
            risk.level === 'block'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-yellow-50 border-yellow-200 text-yellow-800'
          }`}
        >
          <span className="text-lg leading-none">{risk.level === 'block' ? '🚫' : '⚠️'}</span>
          <div>
            <p className="font-medium">{risk.message}</p>
            {risk.suggestion && <p className="text-xs mt-0.5 opacity-80">{risk.suggestion}</p>}
          </div>
        </div>
      ))}
    </div>
  )
}
