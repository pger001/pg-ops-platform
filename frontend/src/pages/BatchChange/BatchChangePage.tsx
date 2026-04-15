import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { getSchemas, type Schema } from '../../api/schemas'
import { analyzeSql, submitBatch, getJobResults, parallelQuery, type RiskItem, type QueryTableResult } from '../../api/batch'
import SqlEditor from '../../components/SqlEditor'
import RiskPanel from '../../components/RiskPanel'
import Badge from '../../components/Badge'
import Pagination from '../../components/Pagination'

// ─── Tab key type ──────────────────────────────────────────────────────────────
type TabKey = 'change' | 'query' | 'function' | 'view' | 'matview' | 'grant'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'change',   label: '⚡ 批量变更' },
  { key: 'query',    label: '🔍 并行查询' },
  { key: 'function', label: '🔧 新增函数' },
  { key: 'view',     label: '👁 新增视图' },
  { key: 'matview',  label: '📋 物化视图' },
  { key: 'grant',    label: '🔑 批量授权' },
]

// Tabs that use the right-side multi-schema checkbox selector
const MULTI_SCHEMA_TABS: TabKey[] = ['change']

const TEMPLATES: Record<string, string> = {
  '添加列': 'ALTER TABLE your_table ADD COLUMN new_col TEXT;',
  '创建索引': 'CREATE INDEX CONCURRENTLY idx_name ON your_table(column_name);',
  '修改列类型': 'ALTER TABLE your_table ALTER COLUMN col_name TYPE VARCHAR(256);',
  '插入数据': "INSERT INTO your_table (col1, col2) VALUES ('val1', 'val2');",
  '添加约束': 'ALTER TABLE your_table ADD CONSTRAINT chk_name CHECK (col > 0);',
}

const envVariant = (env: string) =>
  env === 'prod' ? 'error' : env === 'dev' ? 'info' : 'default'

// ─── Elapsed timer hook ───────────────────────────────────────────────────────
function useElapsedMs(running: boolean) {
  const [elapsed, setElapsed] = useState(0)
  const startRef = useRef<number>(0)
  const rafRef = useRef<number>(0)

  useEffect(() => {
    if (running) {
      startRef.current = Date.now()
      setElapsed(0)
      const tick = () => {
        setElapsed(Date.now() - startRef.current)
        rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)
    } else {
      cancelAnimationFrame(rafRef.current)
    }
    return () => cancelAnimationFrame(rafRef.current)
  }, [running])

  return elapsed
}

// ─── Running panel ────────────────────────────────────────────────────────────
function RunningPanel({ schemaCount }: { schemaCount: number }) {
  const elapsed = useElapsedMs(true)
  const secs = (elapsed / 1000).toFixed(1)
  return (
    <div className="bg-white rounded-lg border border-blue-200 p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500" />
          </span>
          <span className="text-sm font-medium text-blue-700">执行中</span>
          <span className="text-xs text-gray-500">— 共 {schemaCount} 个 Schema</span>
        </div>
        <span className="text-sm font-mono text-gray-600 tabular-nums">{secs}s</span>
      </div>
      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
        <div className="h-full rounded-full bg-blue-500"
          style={{ width: '40%', animation: 'progress 1.4s ease-in-out infinite' }} />
      </div>
      <style>{`
        @keyframes progress {
          0%   { transform: translateX(-100%) scaleX(1); }
          50%  { transform: translateX(60%)   scaleX(1.3); }
          100% { transform: translateX(250%)  scaleX(1); }
        }
      `}</style>
      <p className="text-xs text-gray-400 mt-2">正在并发执行，请稍候…</p>
    </div>
  )
}

// ─── Job result panel (shared) ────────────────────────────────────────────────
function JobResultPanel({
  result,
  schemas,
}: {
  result: { success_count: number; error_count: number; results: any[]; elapsed_ms?: number }
  schemas: Schema[]
}) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <div className="flex items-center gap-4 mb-3 flex-wrap">
        <span className="text-sm text-green-600 font-medium">✓ 成功 {result.success_count}</span>
        {result.error_count > 0 && (
          <span className="text-sm text-red-600 font-medium">✕ 失败 {result.error_count}</span>
        )}
        {result.elapsed_ms !== undefined && (
          <span className="text-xs text-gray-400 ml-auto">总耗时 {(result.elapsed_ms / 1000).toFixed(2)}s</span>
        )}
      </div>
      <div className="space-y-1">
        {result.results.map((r: any, i: number) => {
          const schema = schemas.find((s) => s.id === r.schema_id)
          return (
            <div key={i} className={`flex items-center gap-3 text-sm p-2 rounded ${r.status === 'success' ? 'bg-green-50' : 'bg-red-50'}`}>
              <span>{r.status === 'success' ? '✓' : '✕'}</span>
              <span className="text-gray-600 text-xs font-mono">
                {schema ? `${schema.db_name}.${schema.schema_name}` : `Schema #${r.schema_id}`}
              </span>
              <Badge label={r.status} variant={r.status === 'success' ? 'success' : 'error'} />
              {r.duration_ms !== undefined && (
                <span className="text-gray-400 text-xs">{r.duration_ms}ms</span>
              )}
              {r.error_msg && (
                <span className="text-red-500 text-xs truncate flex-1" title={r.error_msg}>{r.error_msg}</span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── SQL Preview ──────────────────────────────────────────────────────────────
function SqlPreview({ sql, title = 'SQL 预览' }: { sql: string; title?: string }) {
  const [collapsed, setCollapsed] = useState(false)
  if (!sql.trim()) return null
  return (
    <div className="bg-gray-900 rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-700">
        <span className="text-xs text-gray-400 font-medium">{title}</span>
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="text-xs text-gray-500 hover:text-gray-300"
        >
          {collapsed ? '展开 ▼' : '收起 ▲'}
        </button>
      </div>
      {!collapsed && (
        <pre className="px-4 py-3 text-green-400 text-xs font-mono whitespace-pre-wrap overflow-auto max-h-60">
          {sql}
        </pre>
      )}
    </div>
  )
}

// ─── Single-schema dropdown ───────────────────────────────────────────────────
function SchemaSelect({
  schemas,
  value,
  onChange,
}: {
  schemas: Schema[]
  value: number
  onChange: (id: number) => void
}) {
  const active = schemas.filter((s) => s.status === 'active')
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">目标 Schema</label>
      <select
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {active.length === 0 && <option value={0}>— 暂无可用 Schema —</option>}
        {active.map((s) => (
          <option key={s.id} value={s.id}>
            {s.instance_name} / {s.db_name}.{s.schema_name}
            {s.env === 'prod' ? ' [prod]' : ''}
          </option>
        ))}
      </select>
    </div>
  )
}

// ─── Builder submit hook ──────────────────────────────────────────────────────
function useBuilderSubmit(sql: string, schemaIds: number[]) {
  const [jobResult, setJobResult] = useState<{
    success_count: number; error_count: number; results: any[]; elapsed_ms?: number
  } | null>(null)
  const [isRunning, setIsRunning] = useState(false)
  const [submitErr, setSubmitErr] = useState('')
  const startRef = useRef<number>(0)

  const mut = useMutation({
    mutationFn: () => submitBatch(sql, schemaIds),
    onMutate: () => {
      startRef.current = Date.now()
      setIsRunning(true)
      setJobResult(null)
      setSubmitErr('')
    },
    onSuccess: async (data) => {
      const elapsed_ms = Date.now() - startRef.current
      if (data.results) {
        const success_count = data.results.filter((r: any) => r.status === 'success').length
        setJobResult({ success_count, error_count: data.results.length - success_count, results: data.results, elapsed_ms })
        setIsRunning(false)
        return
      }
      if (data.job_id) {
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => setTimeout(r, 1000))
          const res = await getJobResults(data.job_id)
          if (res.results?.length > 0) {
            setJobResult({ ...res, elapsed_ms: Date.now() - startRef.current })
            setIsRunning(false)
            return
          }
        }
      }
      setIsRunning(false)
    },
    onError: (e: any) => {
      setSubmitErr(e?.response?.data?.detail ?? e?.message ?? '执行失败')
      setIsRunning(false)
    },
  })

  return { mut, jobResult, isRunning, submitErr }
}

// ─── Function Builder Panel ───────────────────────────────────────────────────
interface FuncParam { name: string; type: string }

const PG_TYPES = ['TEXT', 'INTEGER', 'BIGINT', 'BOOLEAN', 'NUMERIC', 'FLOAT8', 'TIMESTAMP', 'TIMESTAMPTZ', 'DATE', 'UUID', 'JSONB', 'JSON', 'BYTEA', 'VARCHAR(255)']

function FunctionBuilderPanel({ schemas }: { schemas: Schema[] }) {
  const active = schemas.filter((s) => s.status === 'active')
  const [schemaId, setSchemaId] = useState<number>(active[0]?.id ?? 0)
  const [orReplace, setOrReplace] = useState(true)
  const [funcName, setFuncName] = useState('')
  const [params, setParams] = useState<FuncParam[]>([{ name: 'p_id', type: 'INTEGER' }])
  const [returnType, setReturnType] = useState('void')
  const [language, setLanguage] = useState('plpgsql')
  const [volatility, setVolatility] = useState('VOLATILE')
  const [secDefiner, setSecDefiner] = useState(false)
  const [body, setBody] = useState('BEGIN\n  -- 函数体\n  RETURN;\nEND;')

  const schema = active.find((s) => s.id === schemaId)

  const generatedSql = useMemo(() => {
    if (!funcName.trim() || !schema) return ''
    const validParams = params.filter((p) => p.name.trim() && p.type.trim())
    const paramStr = validParams.map((p) => `${p.name} ${p.type}`).join(', ')
    const qualName = `"${schema.schema_name}"."${funcName.trim()}"`
    const lines: string[] = [
      `CREATE ${orReplace ? 'OR REPLACE ' : ''}FUNCTION ${qualName}(${paramStr})`,
      `RETURNS ${returnType}`,
      `LANGUAGE ${language}`,
    ]
    if (volatility !== 'VOLATILE') lines.push(volatility)
    if (secDefiner) lines.push('SECURITY DEFINER')
    lines.push(`AS $$\n${body}\n$$;`)
    return lines.join('\n')
  }, [schema, orReplace, funcName, params, returnType, language, volatility, secDefiner, body])

  const addParam = () => setParams((p) => [...p, { name: '', type: 'TEXT' }])
  const removeParam = (i: number) => setParams((p) => p.filter((_, idx) => idx !== i))
  const updateParam = (i: number, field: keyof FuncParam, val: string) =>
    setParams((p) => p.map((item, idx) => idx === i ? { ...item, [field]: val } : item))

  const { mut, jobResult, isRunning, submitErr } = useBuilderSubmit(generatedSql, schemaId ? [schemaId] : [])

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-gray-700">🔧 新增函数</span>
          <span className="text-xs text-gray-400">— 可视化生成 CREATE [OR REPLACE] FUNCTION 语句</span>
        </div>

        {/* Schema + Options */}
        <div className="grid grid-cols-2 gap-3">
          <SchemaSelect schemas={schemas} value={schemaId} onChange={setSchemaId} />
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={orReplace} onChange={(e) => setOrReplace(e.target.checked)} className="rounded" />
              OR REPLACE（覆盖已存在函数）
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={secDefiner} onChange={(e) => setSecDefiner(e.target.checked)} className="rounded" />
              SECURITY DEFINER
            </label>
          </div>
        </div>

        {/* Function name + return type */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">函数名</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="fn_my_function"
              value={funcName}
              onChange={(e) => setFuncName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">返回类型</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="void / TEXT / INTEGER / TABLE(...)"
              value={returnType}
              onChange={(e) => setReturnType(e.target.value)}
            />
          </div>
        </div>

        {/* Language + Volatility */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">语言</label>
            <select
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {['plpgsql', 'sql', 'c', 'internal'].map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">波动性</label>
            <select
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={volatility}
              onChange={(e) => setVolatility(e.target.value)}
            >
              {['VOLATILE', 'STABLE', 'IMMUTABLE'].map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Parameters */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-medium text-gray-500">参数列表</label>
            <button onClick={addParam} className="text-xs text-blue-500 hover:text-blue-700">+ 添加参数</button>
          </div>
          <div className="space-y-2">
            {params.map((p, i) => (
              <div key={i} className="flex gap-2 items-center">
                <input
                  className="flex-1 border border-gray-300 rounded px-2 py-1.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  placeholder="参数名"
                  value={p.name}
                  onChange={(e) => updateParam(i, 'name', e.target.value)}
                />
                <select
                  className="flex-1 border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                  value={p.type}
                  onChange={(e) => updateParam(i, 'type', e.target.value)}
                >
                  {PG_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <button
                  onClick={() => removeParam(i)}
                  className="text-gray-400 hover:text-red-500 text-xs px-1"
                  disabled={params.length === 1}
                >✕</button>
              </div>
            ))}
          </div>
        </div>

        {/* Function body */}
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">函数体</label>
          <textarea
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
            rows={8}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>

        {submitErr && <p className="text-xs text-red-500">{submitErr}</p>}

        <button
          disabled={!generatedSql || !schemaId || isRunning}
          onClick={() => mut.mutate()}
          className="px-5 py-2 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 flex items-center gap-2"
        >
          {isRunning
            ? <><span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />执行中…</>
            : '▶ 提交执行'}
        </button>
      </div>

      <SqlPreview sql={generatedSql} />
      {isRunning && <RunningPanel schemaCount={1} />}
      {jobResult && !isRunning && <JobResultPanel result={jobResult} schemas={schemas} />}
    </div>
  )
}

// ─── View Builder Panel ───────────────────────────────────────────────────────
function ViewBuilderPanel({ schemas }: { schemas: Schema[] }) {
  const active = schemas.filter((s) => s.status === 'active')
  const [schemaId, setSchemaId] = useState<number>(active[0]?.id ?? 0)
  const [orReplace, setOrReplace] = useState(true)
  const [viewName, setViewName] = useState('')
  const [selectSql, setSelectSql] = useState('SELECT\n  id,\n  name\nFROM your_table\nWHERE active = true')

  const schema = active.find((s) => s.id === schemaId)

  const generatedSql = useMemo(() => {
    if (!viewName.trim() || !schema || !selectSql.trim()) return ''
    const qualName = `"${schema.schema_name}"."${viewName.trim()}"`
    return `CREATE ${orReplace ? 'OR REPLACE ' : ''}VIEW ${qualName} AS\n${selectSql.trim()};`
  }, [schema, orReplace, viewName, selectSql])

  const { mut, jobResult, isRunning, submitErr } = useBuilderSubmit(generatedSql, schemaId ? [schemaId] : [])

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-gray-700">👁 新增视图</span>
          <span className="text-xs text-gray-400">— 可视化生成 CREATE [OR REPLACE] VIEW 语句</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SchemaSelect schemas={schemas} value={schemaId} onChange={setSchemaId} />
          <div className="flex flex-col justify-end">
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={orReplace} onChange={(e) => setOrReplace(e.target.checked)} className="rounded" />
              OR REPLACE（覆盖已存在视图）
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">视图名</label>
          <input
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="v_active_users"
            value={viewName}
            onChange={(e) => setViewName(e.target.value)}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">SELECT 查询语句</label>
          <SqlEditor
            value={selectSql}
            onChange={setSelectSql}
            height="180px"
          />
        </div>

        {submitErr && <p className="text-xs text-red-500">{submitErr}</p>}

        <button
          disabled={!generatedSql || !schemaId || isRunning}
          onClick={() => mut.mutate()}
          className="px-5 py-2 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 flex items-center gap-2"
        >
          {isRunning
            ? <><span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />执行中…</>
            : '▶ 提交执行'}
        </button>
      </div>

      <SqlPreview sql={generatedSql} />
      {isRunning && <RunningPanel schemaCount={1} />}
      {jobResult && !isRunning && <JobResultPanel result={jobResult} schemas={schemas} />}
    </div>
  )
}

// ─── Materialized View Builder Panel ─────────────────────────────────────────
function MatviewBuilderPanel({ schemas }: { schemas: Schema[] }) {
  const active = schemas.filter((s) => s.status === 'active')
  const [schemaId, setSchemaId] = useState<number>(active[0]?.id ?? 0)
  const [ifNotExists, setIfNotExists] = useState(true)
  const [mvName, setMvName] = useState('')
  const [selectSql, setSelectSql] = useState('SELECT\n  id,\n  name,\n  count(*) AS cnt\nFROM your_table\nGROUP BY id, name')
  const [withData, setWithData] = useState(true)
  const [tablespace, setTablespace] = useState('')
  const [addRefresh, setAddRefresh] = useState(false)

  const schema = active.find((s) => s.id === schemaId)

  const generatedSql = useMemo(() => {
    if (!mvName.trim() || !schema || !selectSql.trim()) return ''
    const qualName = `"${schema.schema_name}"."${mvName.trim()}"`
    let sql = `CREATE MATERIALIZED VIEW ${ifNotExists ? 'IF NOT EXISTS ' : ''}${qualName}`
    if (tablespace.trim()) sql += `\nTABLESPACE ${tablespace.trim()}`
    sql += `\nAS\n${selectSql.trim()}\nWITH ${withData ? '' : 'NO '}DATA;`
    if (addRefresh) {
      sql += `\n\n-- 刷新物化视图（可定期执行）:\nREFRESH MATERIALIZED VIEW CONCURRENTLY ${qualName};`
    }
    return sql
  }, [schema, ifNotExists, mvName, selectSql, withData, tablespace, addRefresh])

  const { mut, jobResult, isRunning, submitErr } = useBuilderSubmit(generatedSql, schemaId ? [schemaId] : [])

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-gray-700">📋 新增物化视图</span>
          <span className="text-xs text-gray-400">— 可视化生成 CREATE MATERIALIZED VIEW 语句</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SchemaSelect schemas={schemas} value={schemaId} onChange={setSchemaId} />
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={ifNotExists} onChange={(e) => setIfNotExists(e.target.checked)} className="rounded" />
              IF NOT EXISTS
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={addRefresh} onChange={(e) => setAddRefresh(e.target.checked)} className="rounded" />
              附加 REFRESH 注释语句
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">物化视图名</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="mv_daily_summary"
              value={mvName}
              onChange={(e) => setMvName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Tablespace（可选）</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="pg_default"
              value={tablespace}
              onChange={(e) => setTablespace(e.target.value)}
            />
          </div>
        </div>

        {/* WITH DATA toggle */}
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input type="radio" name="withData" checked={withData} onChange={() => setWithData(true)} />
            <span>WITH DATA（立即填充数据）</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input type="radio" name="withData" checked={!withData} onChange={() => setWithData(false)} />
            <span>WITH NO DATA（创建空视图，稍后 REFRESH）</span>
          </label>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">SELECT 查询语句</label>
          <SqlEditor
            value={selectSql}
            onChange={setSelectSql}
            height="180px"
          />
        </div>

        {submitErr && <p className="text-xs text-red-500">{submitErr}</p>}

        <button
          disabled={!generatedSql || !schemaId || isRunning}
          onClick={() => mut.mutate()}
          className="px-5 py-2 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 flex items-center gap-2"
        >
          {isRunning
            ? <><span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />执行中…</>
            : '▶ 提交执行'}
        </button>
      </div>

      <SqlPreview sql={generatedSql} />
      {isRunning && <RunningPanel schemaCount={1} />}
      {jobResult && !isRunning && <JobResultPanel result={jobResult} schemas={schemas} />}
    </div>
  )
}

// ─── Grant Builder Panel ──────────────────────────────────────────────────────
type GrantObjectType = 'TABLE' | 'VIEW' | 'SEQUENCE' | 'FUNCTION' | 'SCHEMA'
type GrantScope = 'all' | 'specific'

const GRANT_PRIVS: Record<GrantObjectType, string[]> = {
  TABLE:    ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'],
  VIEW:     ['SELECT'],
  SEQUENCE: ['USAGE', 'SELECT', 'UPDATE'],
  FUNCTION: ['EXECUTE'],
  SCHEMA:   ['USAGE', 'CREATE'],
}

function GrantBuilderPanel({ schemas }: { schemas: Schema[] }) {
  const active = schemas.filter((s) => s.status === 'active')
  const [schemaId, setSchemaId] = useState<number>(active[0]?.id ?? 0)
  const [role, setRole] = useState('')
  const [objectType, setObjectType] = useState<GrantObjectType>('TABLE')
  const [scope, setScope] = useState<GrantScope>('all')
  const [specificObjects, setSpecificObjects] = useState('')
  const [selectedPrivs, setSelectedPrivs] = useState<string[]>(['SELECT'])
  const [withGrantOption, setWithGrantOption] = useState(false)
  const [alsoGrantSchema, setAlsoGrantSchema] = useState(true)

  const schema = active.find((s) => s.id === schemaId)

  // Reset selected privs when object type changes
  const availPrivs = GRANT_PRIVS[objectType]
  const handleObjectTypeChange = (t: GrantObjectType) => {
    setObjectType(t)
    setSelectedPrivs([availPrivs[0]])
    setScope('all')
  }

  const togglePriv = (p: string) =>
    setSelectedPrivs((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    )

  const generatedSql = useMemo(() => {
    if (!role.trim() || !schema || selectedPrivs.length === 0) return ''
    const privsStr = selectedPrivs.join(', ')
    const schemaName = schema.schema_name
    const withGrant = withGrantOption ? ' WITH GRANT OPTION' : ''
    const lines: string[] = []

    if (objectType === 'SCHEMA') {
      lines.push(`GRANT ${privsStr} ON SCHEMA "${schemaName}" TO ${role.trim()}${withGrant};`)
    } else if (scope === 'all') {
      // Also grant USAGE on schema first
      if (alsoGrantSchema && objectType !== 'SCHEMA') {
        lines.push(`GRANT USAGE ON SCHEMA "${schemaName}" TO ${role.trim()};`)
      }
      const objWord =
        objectType === 'TABLE' ? 'TABLES' :
        objectType === 'VIEW' ? 'TABLES' :  // views are under TABLES in postgres
        objectType === 'SEQUENCE' ? 'SEQUENCES' :
        'FUNCTIONS'
      lines.push(`GRANT ${privsStr} ON ALL ${objWord} IN SCHEMA "${schemaName}" TO ${role.trim()}${withGrant};`)
      // Also set default privileges
      lines.push(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schemaName}"`)
      lines.push(`  GRANT ${privsStr} ON ${objWord} TO ${role.trim()}${withGrant};`)
    } else {
      // Specific objects
      const objs = specificObjects
        .split(/[\n,，]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      if (objs.length === 0) return ''
      if (alsoGrantSchema) {
        lines.push(`GRANT USAGE ON SCHEMA "${schemaName}" TO ${role.trim()};`)
      }
      const objType = objectType === 'FUNCTION' ? 'FUNCTION' : objectType
      const qualObjs = objs.map((o) => `"${schemaName}"."${o}"`).join(', ')
      lines.push(`GRANT ${privsStr} ON ${objType} ${qualObjs} TO ${role.trim()}${withGrant};`)
    }

    return lines.join('\n')
  }, [schema, role, objectType, scope, specificObjects, selectedPrivs, withGrantOption, alsoGrantSchema])

  const { mut, jobResult, isRunning, submitErr } = useBuilderSubmit(generatedSql, schemaId ? [schemaId] : [])

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-gray-700">🔑 批量授权</span>
          <span className="text-xs text-gray-400">— 可视化生成 GRANT 权限语句</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SchemaSelect schemas={schemas} value={schemaId} onChange={setSchemaId} />
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">授权对象（角色/用户名）</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="app_readonly / my_role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
          </div>
        </div>

        {/* Object type */}
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-2">对象类型</label>
          <div className="flex flex-wrap gap-2">
            {(['TABLE', 'VIEW', 'SEQUENCE', 'FUNCTION', 'SCHEMA'] as GrantObjectType[]).map((t) => (
              <button
                key={t}
                onClick={() => handleObjectTypeChange(t)}
                className={`px-3 py-1.5 text-xs rounded-lg border font-medium transition-colors ${
                  objectType === t
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Privileges */}
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-2">授予权限</label>
          <div className="flex flex-wrap gap-2">
            {availPrivs.map((p) => (
              <label key={p} className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedPrivs.includes(p)}
                  onChange={() => togglePriv(p)}
                  className="rounded"
                />
                <span className="text-sm text-gray-700 font-mono">{p}</span>
              </label>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <button
              onClick={() => setSelectedPrivs([...availPrivs])}
              className="text-xs text-blue-500 hover:text-blue-700"
            >全选</button>
            <button
              onClick={() => setSelectedPrivs([])}
              className="text-xs text-gray-400 hover:text-gray-600"
            >清空</button>
          </div>
        </div>

        {/* Scope (only for non-schema types) */}
        {objectType !== 'SCHEMA' && (
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-2">授权范围</label>
            <div className="flex gap-4 mb-2">
              <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                <input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} />
                ALL（Schema 内所有对象 + 设置默认权限）
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                <input type="radio" name="scope" checked={scope === 'specific'} onChange={() => setScope('specific')} />
                指定对象
              </label>
            </div>
            {scope === 'specific' && (
              <textarea
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                rows={3}
                placeholder={'table1\ntable2\ntable3'}
                value={specificObjects}
                onChange={(e) => setSpecificObjects(e.target.value)}
              />
            )}
          </div>
        )}

        {/* Extra options */}
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input type="checkbox" checked={withGrantOption} onChange={(e) => setWithGrantOption(e.target.checked)} className="rounded" />
            WITH GRANT OPTION（允许转授权限）
          </label>
          {objectType !== 'SCHEMA' && (
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
              <input type="checkbox" checked={alsoGrantSchema} onChange={(e) => setAlsoGrantSchema(e.target.checked)} className="rounded" />
              同时授予 USAGE ON SCHEMA
            </label>
          )}
        </div>

        {submitErr && <p className="text-xs text-red-500">{submitErr}</p>}

        <button
          disabled={!generatedSql || !schemaId || isRunning || selectedPrivs.length === 0 || !role.trim()}
          onClick={() => mut.mutate()}
          className="px-5 py-2 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 flex items-center gap-2"
        >
          {isRunning
            ? <><span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />执行中…</>
            : '▶ 提交执行'}
        </button>
      </div>

      <SqlPreview sql={generatedSql} />
      {isRunning && <RunningPanel schemaCount={1} />}
      {jobResult && !isRunning && <JobResultPanel result={jobResult} schemas={schemas} />}
    </div>
  )
}

// ─── 单张表查询结果展示 ────────────────────────────────────────────────────────
function TableResultCard({ result }: { result: QueryTableResult }) {
  const [page, setPage] = useState(1)
  const pageSize = 10
  const pageRows = result.rows.slice((page - 1) * pageSize, page * pageSize)

  return (
    <div className={`border rounded-lg overflow-hidden ${result.error ? 'border-red-200' : 'border-gray-200'}`}>
      <div className={`flex items-center justify-between px-3 py-2 text-xs font-medium ${
        result.error ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'
      }`}>
        <div className="flex items-center gap-2">
          <span className="font-mono font-semibold">{result.table}</span>
          {result.error
            ? <span className="text-red-500">⚠ 查询失败</span>
            : <span className="text-gray-400">{result.total} 行 · {result.columns.length} 列</span>
          }
        </div>
        <span className="text-gray-400 font-mono">{result.duration_ms}ms</span>
      </div>

      {result.error && (
        <div className="px-3 py-2 text-xs text-red-600 font-mono bg-red-50 border-t border-red-100">
          {result.error}
        </div>
      )}

      {!result.error && result.rows.length > 0 && (
        <>
          <div className="overflow-auto">
            <table className="min-w-full text-xs border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="px-2 py-1.5 text-gray-400 font-medium text-left w-8 border-r border-gray-100">#</th>
                  {result.columns.map((col) => (
                    <th key={col} className="px-3 py-1.5 text-left font-medium text-gray-600 border-r border-gray-100 last:border-0 whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row, ri) => (
                  <tr key={ri} className="border-b border-gray-100 hover:bg-blue-50/30 last:border-0">
                    <td className="px-2 py-1.5 text-gray-300 text-right border-r border-gray-100">
                      {(page - 1) * pageSize + ri + 1}
                    </td>
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-3 py-1.5 border-r border-gray-100 last:border-0 max-w-[200px]">
                        {cell === null
                          ? <span className="text-gray-300 italic">NULL</span>
                          : <span className="font-mono truncate block" title={cell}>{cell}</span>
                        }
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.total > pageSize && (
            <div className="px-3 pb-2">
              <Pagination
                page={page}
                pageSize={pageSize}
                total={result.total}
                onPageChange={setPage}
              />
            </div>
          )}
        </>
      )}

      {!result.error && result.rows.length === 0 && (
        <p className="px-3 py-3 text-xs text-gray-400 text-center">查询结果为空</p>
      )}
    </div>
  )
}

// ─── 并行查询面板 ──────────────────────────────────────────────────────────────
function ParallelQueryPanel({ schemas }: { schemas: Schema[] }) {
  const [schemaId, setSchemaId] = useState<number>(schemas[0]?.id ?? 0)
  const [tableInput, setTableInput] = useState('')
  const [whereClause, setWhereClause] = useState('')
  const [limit, setLimit] = useState(100)
  const [queryResult, setQueryResult] = useState<{
    schema: string; instance: string; results: QueryTableResult[]; total_ms: number
  } | null>(null)
  const [err, setErr] = useState('')
  const startRef = useRef<number>(0)
  const [elapsed, setElapsedDisplay] = useState<number | null>(null)

  const mut = useMutation({
    mutationFn: () => {
      const tables = tableInput
        .split(/[\n,，]+/)
        .map((t) => t.trim())
        .filter(Boolean)
      if (tables.length === 0) throw new Error('请输入至少一张表名')
      if (tables.length > 20) throw new Error('最多支持 20 张表')
      return parallelQuery(schemaId, tables, whereClause, limit)
    },
    onMutate: () => {
      setErr('')
      setQueryResult(null)
      startRef.current = Date.now()
    },
    onSuccess: (data) => {
      setElapsedDisplay(Date.now() - startRef.current)
      setQueryResult(data)
    },
    onError: (e: any) => {
      setErr(e?.response?.data?.detail ?? e?.message ?? '查询失败')
    },
  })

  const tables = tableInput.split(/[\n,，]+/).map((t) => t.trim()).filter(Boolean)

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-sm font-semibold text-gray-700">🔍 并行表查询</span>
          <span className="text-xs text-gray-400">— 同时查询多张表，并发返回结果</span>
        </div>

        <div className="flex gap-3">
          <div className="flex-1">
            <SchemaSelect schemas={schemas} value={schemaId} onChange={setSchemaId} />
          </div>
          <div className="w-28">
            <label className="block text-xs font-medium text-gray-500 mb-1">行数上限</label>
            <select
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            >
              {[10, 50, 100, 500, 1000].map((n) => (
                <option key={n} value={n}>{n} 行</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">
            表名列表
            <span className="text-gray-400 font-normal ml-1">（每行一个，或逗号分隔，最多 20 个）</span>
          </label>
          <textarea
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            rows={4}
            placeholder={'users\norders\nproducts'}
            value={tableInput}
            onChange={(e) => setTableInput(e.target.value)}
          />
          {tables.length > 0 && (
            <p className="text-xs text-gray-400 mt-0.5">
              已识别 {tables.length} 张表：{tables.slice(0, 5).join('、')}{tables.length > 5 ? `…等` : ''}
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">
            WHERE 条件
            <span className="text-gray-400 font-normal ml-1">（可选，不含 WHERE 关键字，对所有表生效）</span>
          </label>
          <input
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="created_at > '2024-01-01' AND status = 'active'"
            value={whereClause}
            onChange={(e) => setWhereClause(e.target.value)}
          />
        </div>

        {err && <p className="text-xs text-red-500">{err}</p>}

        <button
          onClick={() => mut.mutate()}
          disabled={mut.isPending || tables.length === 0 || schemaId === 0}
          className="px-5 py-2 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 flex items-center gap-2"
        >
          {mut.isPending ? (
            <>
              <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              并发查询中…
            </>
          ) : `▶ 并发查询 ${tables.length > 0 ? `（${tables.length} 张表）` : ''}`}
        </button>
      </div>

      {queryResult && (
        <div className="space-y-3">
          <div className="flex items-center gap-3 text-xs text-gray-500 px-1">
            <span className="font-medium text-gray-700">
              {queryResult.instance} / {queryResult.schema}
            </span>
            <span className="text-gray-300">|</span>
            <span className="text-green-600">
              ✓ {queryResult.results.filter((r) => !r.error).length} 张成功
            </span>
            {queryResult.results.some((r) => r.error) && (
              <span className="text-red-500">
                ✕ {queryResult.results.filter((r) => r.error).length} 张失败
              </span>
            )}
            <span className="ml-auto font-mono">
              并行总耗时 {elapsed !== null ? (elapsed / 1000).toFixed(2) : '—'}s
              （各表累计 {(queryResult.total_ms / 1000).toFixed(2)}s）
            </span>
          </div>

          {queryResult.results.map((r) => (
            <TableResultCard key={r.table} result={r} />
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function BatchChangePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('change')
  const [sql, setSql] = useState('')
  const [risks, setRisks] = useState<RiskItem[]>([])
  const [blocked, setBlocked] = useState(false)
  const [selectedSchemas, setSelectedSchemas] = useState<number[]>([])
  const [showPreview, setShowPreview] = useState(false)
  const [jobResult, setJobResult] = useState<null | {
    success_count: number
    error_count: number
    results: any[]
    elapsed_ms?: number
  }>(null)
  const [isRunning, setIsRunning] = useState(false)
  const submitStartRef = useRef<number>(0)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const { data: schemas = [] } = useQuery<Schema[]>({
    queryKey: ['schemas'],
    queryFn: () => getSchemas(),
  })

  const submitMutation = useMutation({
    mutationFn: () => submitBatch(sql, selectedSchemas),
    onMutate: () => {
      submitStartRef.current = Date.now()
      setIsRunning(true)
      setJobResult(null)
    },
    onSuccess: async (data) => {
      const elapsed_ms = Date.now() - submitStartRef.current
      if (data.results) {
        const success_count = data.results.filter((r: any) => r.status === 'success').length
        setJobResult({ success_count, error_count: data.results.length - success_count, results: data.results, elapsed_ms })
        setIsRunning(false)
        setShowPreview(false)
        return
      }
      if (data.job_id) {
        const poll = async () => {
          for (let i = 0; i < 30; i++) {
            await new Promise((r) => setTimeout(r, 1000))
            const res = await getJobResults(data.job_id)
            if (res.results?.length > 0) {
              setJobResult({ ...res, elapsed_ms: Date.now() - submitStartRef.current })
              setIsRunning(false)
              setShowPreview(false)
              return
            }
          }
          setIsRunning(false)
        }
        poll()
        return
      }
      setIsRunning(false)
      setShowPreview(false)
    },
    onError: () => setIsRunning(false),
  })

  const handleSqlChange = useCallback((value: string) => {
    setSql(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      if (!value.trim()) { setRisks([]); setBlocked(false); return }
      try {
        const res = await analyzeSql(value, selectedSchemas)
        setRisks(res.risks)
        setBlocked(res.blocked)
      } catch { /* ignore */ }
    }, 600)
  }, [selectedSchemas])

  const toggleSchema = (id: number) =>
    setSelectedSchemas((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])

  const showRightPanel = MULTI_SCHEMA_TABS.includes(activeTab)

  return (
    <div className="flex gap-4 h-full">
      {/* ── Left: main content ── */}
      <div className="flex-1 flex flex-col gap-3 min-w-0">

        {/* Tab switcher */}
        <div className="bg-white rounded-lg border border-gray-200 px-4 py-2 flex gap-1 flex-wrap">
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${
                activeTab === key
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* ── Tab: 批量变更 ── */}
        {activeTab === 'change' && (
          <>
            <div className="bg-white rounded-lg border border-gray-200 p-3">
              <p className="text-xs text-gray-500 mb-2 font-medium">SQL 模板</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(TEMPLATES).map(([label, tpl]) => (
                  <button key={label} onClick={() => handleSqlChange(tpl)}
                    className="text-xs px-3 py-1 rounded border border-gray-300 hover:bg-gray-50 text-gray-600">
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-lg border border-gray-200 p-3 flex-1">
              <p className="text-xs text-gray-500 mb-2 font-medium">SQL 语句</p>
              <SqlEditor value={sql} onChange={handleSqlChange} height="220px" />
              <RiskPanel risks={risks} />
              <div className="flex gap-2 mt-3">
                <button
                  disabled={blocked || !sql.trim() || selectedSchemas.length === 0 || isRunning}
                  onClick={() => setShowPreview(true)}
                  className="px-4 py-2 text-sm rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  执行预览
                </button>
                <button
                  disabled={blocked || !sql.trim() || selectedSchemas.length === 0 || isRunning}
                  onClick={() => submitMutation.mutate()}
                  className="px-4 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isRunning ? '执行中…' : '提交执行'}
                </button>
              </div>
            </div>

            {isRunning && <RunningPanel schemaCount={selectedSchemas.length} />}

            {showPreview && !isRunning && (
              <div className="bg-white rounded-lg border border-blue-200 p-4">
                <h4 className="text-sm font-semibold text-gray-700 mb-3">执行预览 — 目标 Schema</h4>
                <div className="space-y-1 mb-4">
                  {selectedSchemas.map((id) => {
                    const s = schemas.find((x) => x.id === id)
                    if (!s) return null
                    return (
                      <div key={id} className="flex items-center gap-2 text-sm text-gray-600">
                        <span className="text-gray-400">{selectedSchemas.indexOf(id) + 1}.</span>
                        <span>{s.instance_name}</span>
                        <span className="text-gray-400">/</span>
                        <span>{s.db_name}.{s.schema_name}</span>
                        <Badge label={s.env} variant={envVariant(s.env)} />
                      </div>
                    )
                  })}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => submitMutation.mutate()} className="px-4 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-700">确认执行</button>
                  <button onClick={() => setShowPreview(false)} className="px-4 py-2 text-sm border border-gray-300 rounded hover:bg-gray-50">取消</button>
                </div>
              </div>
            )}

            {jobResult && !isRunning && (
              <JobResultPanel result={jobResult} schemas={schemas} />
            )}
          </>
        )}

        {/* ── Tab: 并行查询 ── */}
        {activeTab === 'query' && (
          <div className="flex-1 overflow-auto">
            {schemas.filter((s) => s.status === 'active').length === 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-gray-400 text-sm">
                暂无可用 Schema，请先在权限管理页添加
              </div>
            ) : (
              <ParallelQueryPanel schemas={schemas} />
            )}
          </div>
        )}

        {/* ── Tab: 新增函数 ── */}
        {activeTab === 'function' && (
          <div className="flex-1 overflow-auto">
            {schemas.filter((s) => s.status === 'active').length === 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-gray-400 text-sm">
                暂无可用 Schema，请先在权限管理页添加
              </div>
            ) : (
              <FunctionBuilderPanel schemas={schemas} />
            )}
          </div>
        )}

        {/* ── Tab: 新增视图 ── */}
        {activeTab === 'view' && (
          <div className="flex-1 overflow-auto">
            {schemas.filter((s) => s.status === 'active').length === 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-gray-400 text-sm">
                暂无可用 Schema，请先在权限管理页添加
              </div>
            ) : (
              <ViewBuilderPanel schemas={schemas} />
            )}
          </div>
        )}

        {/* ── Tab: 物化视图 ── */}
        {activeTab === 'matview' && (
          <div className="flex-1 overflow-auto">
            {schemas.filter((s) => s.status === 'active').length === 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-gray-400 text-sm">
                暂无可用 Schema，请先在权限管理页添加
              </div>
            ) : (
              <MatviewBuilderPanel schemas={schemas} />
            )}
          </div>
        )}

        {/* ── Tab: 批量授权 ── */}
        {activeTab === 'grant' && (
          <div className="flex-1 overflow-auto">
            {schemas.filter((s) => s.status === 'active').length === 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-10 text-center text-gray-400 text-sm">
                暂无可用 Schema，请先在权限管理页添加
              </div>
            ) : (
              <GrantBuilderPanel schemas={schemas} />
            )}
          </div>
        )}
      </div>

      {/* ── Right: Schema multi-selector (only for 批量变更 tab) ── */}
      {showRightPanel && (
        <div className="w-72 bg-white rounded-lg border border-gray-200 flex flex-col flex-shrink-0">
          <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
            <div>
              <span className="text-sm font-semibold text-gray-700">目标 Schema</span>
              {selectedSchemas.length > 0 && (
                <span className="ml-2 text-xs text-blue-600 font-medium">已选 {selectedSchemas.length}</span>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setSelectedSchemas(schemas.filter((s) => s.status === 'active').map((s) => s.id))}
                className="text-xs text-blue-500 hover:text-blue-700"
              >全选</button>
              <button onClick={() => setSelectedSchemas([])} className="text-xs text-gray-500 hover:text-gray-700">清空</button>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-2 space-y-1">
            {schemas.filter((s) => s.status === 'active').map((schema) => {
              const checked = selectedSchemas.includes(schema.id)
              return (
                <div key={schema.id} onClick={() => toggleSchema(schema.id)}
                  className={`flex items-start gap-2 p-3 rounded-lg cursor-pointer border transition-colors ${
                    checked ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'
                  }`}>
                  <input type="checkbox" checked={checked} readOnly className="mt-0.5 pointer-events-none" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-gray-700 truncate">{schema.instance_name}</p>
                    <p className="text-xs text-gray-500 font-mono truncate">{schema.db_name}.{schema.schema_name}</p>
                    <Badge label={schema.env} variant={envVariant(schema.env)} />
                  </div>
                </div>
              )
            })}
            {schemas.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-8">暂无可用 Schema，请先在权限管理页添加</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
