import Editor from '@monaco-editor/react'

interface SqlEditorProps {
  value: string
  onChange?: (value: string) => void
  readOnly?: boolean
  height?: string
}

export default function SqlEditor({ value, onChange, readOnly = false, height = '200px' }: SqlEditorProps) {
  const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches

  return (
    <div className="border border-gray-300 rounded overflow-hidden" style={{ height }}>
      <Editor
        height={height}
        language="sql"
        theme={isDark ? 'vs-dark' : 'light'}
        value={value}
        onChange={(v) => onChange?.(v ?? '')}
        options={{
          readOnly,
          minimap: { enabled: false },
          fontSize: 13,
          lineNumbers: 'on',
          scrollBeyondLastLine: false,
          wordWrap: 'on',
        }}
      />
    </div>
  )
}
