import clsx from 'clsx'

interface BadgeProps {
  label: string
  variant?: 'success' | 'error' | 'warn' | 'info' | 'default'
}

const variantClass = {
  success: 'bg-green-100 text-green-800',
  error: 'bg-red-100 text-red-800',
  warn: 'bg-yellow-100 text-yellow-800',
  info: 'bg-blue-100 text-blue-800',
  default: 'bg-gray-100 text-gray-700',
}

export default function Badge({ label, variant = 'default' }: BadgeProps) {
  return (
    <span className={clsx('inline-flex items-center px-2 py-0.5 rounded text-xs font-medium', variantClass[variant])}>
      {label}
    </span>
  )
}
