import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getInstances, createInstance, updateInstance, updateInstanceStatus, getInstanceDatabases, getInstanceSchemas, type Instance } from '../../api/instances'
import { getSchemas, createSchema, getSchemaPermissions, triggerCollect, getSchemaRoles, type Schema, type RoleInfo } from '../../api/schemas'
import Badge from '../../components/Badge'
import PrivMatrix from '../../components/PrivMatrix'
import Pagination from '../../components/Pagination'

const envVariant = (env: string) =>
  env === 'prod' ? 'error' : env === 'dev' ? 'info' : 'default'

// ─── 共用表单字段组件 ─────────────────────────────────────────────────────────
function InstanceFormFields({
  form, set,
}: {
  form: Record<string, any>
  set: (k: string, v: any) => void
}) {
  return (
    <div className="space-y-3 text-sm">
      {[
        { label: '实例名称', key: 'name', placeholder: 'prod-pg-01' },
        { label: '主机地址', key: 'host', placeholder: '192.168.1.100' },
      ].map(({ label, key, placeholder }) => (
        <div key={key}>
          <label className="block text-xs font-medium text-gray-600 mb-1">{label} <span className="text-red-400">*</span></label>
          <input
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder={placeholder}
            value={form[key] ?? ''}
            onChange={(e) => set(key, e.target.value)}
          />
        </div>
      ))}

      <div className="flex gap-3">
        <div className="flex-1">
          <label className="block text-xs font-medium text-gray-600 mb-1">端口 <span className="text-red-400">*</span></label>
          <input
            type="number"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={form.port ?? 5432}
            onChange={(e) => set('port', Number(e.target.value))}
          />
        </div>
        <div className="flex-1">
          <label className="block text-xs font-medium text-gray-600 mb-1">环境</label>
          <select
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={form.env ?? 'dev'}
            onChange={(e) => set('env', e.target.value)}
          >
            {['dev', 'staging', 'prod'].map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        </div>
      </div>

      <div className="border-t border-gray-100 pt-3">
        <p className="text-xs text-gray-400 mb-2">连接凭证（用户名 + 密码直接填写，或填写 Vault 路径）</p>
        <div className="flex gap-3">
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-600 mb-1">数据库用户名</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="postgres"
              value={form.pg_user ?? ''}
              onChange={(e) => set('pg_user', e.target.value)}
            />
          </div>
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-600 mb-1">密码</label>
            <input
              type="password"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder={form._isEdit ? '不填则不修改' : ''}
              value={form.pg_password ?? ''}
              onChange={(e) => set('pg_password', e.target.value)}
            />
          </div>
        </div>
        <div className="mt-2">
          <label className="block text-xs font-medium text-gray-600 mb-1">Vault 路径（可选，优先使用上面的用户名/密码）</label>
          <input
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="dev_01"
            value={form.vault_path ?? ''}
            onChange={(e) => set('vault_path', e.target.value)}
          />
        </div>
      </div>
    </div>
  )
}

// ─── Modal: 新增实例 ───────────────────────────────────────────────────────────
function AddInstanceModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState<Record<string, any>>({
    name: '', host: '', port: 5432, env: 'dev', vault_path: '', pg_user: '', pg_password: '',
  })
  const [err, setErr] = useState('')

  const mut = useMutation({
    mutationFn: () => createInstance({
      name: form.name, host: form.host, port: form.port, env: form.env,
      vault_path: form.vault_path || '',
      pg_user: form.pg_user || undefined,
      pg_password: form.pg_password || undefined,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['instances'] }); onClose() },
    onError: (e: any) => setErr(e.response?.data?.detail ?? '创建失败'),
  })

  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }))

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-gray-800 mb-4">新增数据库实例</h3>
        <InstanceFormFields form={form} set={set} />
        {err && <p className="text-xs text-red-500 mt-2">{err}</p>}
        <div className="flex gap-2 mt-5">
          <button
            onClick={() => mut.mutate()}
            disabled={mut.isPending || !form.name || !form.host}
            className="flex-1 bg-blue-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-40"
          >
            {mut.isPending ? '创建中...' : '创建'}
          </button>
          <button onClick={onClose} className="flex-1 border border-gray-300 rounded-lg py-2 text-sm hover:bg-gray-50">
            取消
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Modal: 编辑实例 ───────────────────────────────────────────────────────────
function EditInstanceModal({ instance, onClose }: { instance: Instance; onClose: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState<Record<string, any>>({
    _isEdit: true,
    name: instance.name,
    host: instance.host,
    port: instance.port,
    env: instance.env,
    vault_path: instance.vault_path ?? '',
    pg_user: instance.pg_user ?? '',
    pg_password: '',   // 不回显密码，留空=不修改
  })
  const [err, setErr] = useState('')
  const [connResult, setConnResult] = useState<{
    ok: boolean; msg: string; ms: number
  } | null>(null)

  const mut = useMutation({
    mutationFn: () => updateInstance(instance.id, {
      name: form.name,
      host: form.host,
      port: form.port,
      env: form.env,
      vault_path: form.vault_path,
      pg_user: form.pg_user || undefined,
      pg_password: form.pg_password || undefined,
    }),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['instances'] })
      // 显示连接测试结果（后端保存后自动探测）
      setConnResult({
        ok: data.conn_ok,
        msg: data.conn_msg ?? '',
        ms: data.conn_ms ?? 0,
      })
    },
    onError: (e: any) => setErr(e.response?.data?.detail ?? '保存失败'),
  })

  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }))

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={!connResult ? onClose : undefined}>
      <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold text-gray-800">编辑实例</h3>
          <span className="text-xs text-gray-400 font-mono">#{instance.id} · {instance.created_at.slice(0, 10)}</span>
        </div>

        {/* 连接测试结果面板（保存后替换表单） */}
        {connResult ? (
          <div className={`rounded-xl border p-5 mb-4 ${connResult.ok ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'}`}>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xl">{connResult.ok ? '✅' : '❌'}</span>
              <span className={`font-semibold text-sm ${connResult.ok ? 'text-green-700' : 'text-red-700'}`}>
                {connResult.ok ? '连接成功' : '连接失败'}
              </span>
              {connResult.ok && (
                <span className="ml-auto text-xs text-green-600 font-mono">{connResult.ms} ms</span>
              )}
            </div>
            <p className={`text-xs font-mono break-all ${connResult.ok ? 'text-green-600' : 'text-red-600'}`}>
              {connResult.msg}
            </p>
            {!connResult.ok && (
              <p className="text-xs text-gray-500 mt-2">
                实例配置已保存，请检查主机地址、端口或用户名/密码是否正确。
              </p>
            )}
          </div>
        ) : (
          <InstanceFormFields form={form} set={set} />
        )}

        {err && <p className="text-xs text-red-500 mt-2">{err}</p>}

        <div className="flex gap-2 mt-4">
          {!connResult ? (
            <>
              <button
                onClick={() => mut.mutate()}
                disabled={mut.isPending || !form.name || !form.host}
                className="flex-1 bg-blue-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {mut.isPending ? (
                  <>
                    <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    保存并测试连接…
                  </>
                ) : '💾 保存并测试连接'}
              </button>
              <button onClick={onClose} className="flex-1 border border-gray-300 rounded-lg py-2 text-sm hover:bg-gray-50">
                取消
              </button>
            </>
          ) : (
            <>
              {!connResult.ok && (
                <button
                  onClick={() => setConnResult(null)}
                  className="flex-1 border border-gray-300 rounded-lg py-2 text-sm hover:bg-gray-50"
                >
                  ← 返回修改
                </button>
              )}
              <button
                onClick={onClose}
                className="flex-1 bg-blue-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-blue-700"
              >
                {connResult.ok ? '完成' : '关闭'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Modal: 新增 Schema ────────────────────────────────────────────────────────
function AddSchemaModal({ instances, defaultInstanceId, onClose }: {
  instances: Instance[]
  defaultInstanceId?: number
  onClose: () => void
}) {
  const qc = useQueryClient()
  const initInstanceId = defaultInstanceId ?? (instances[0]?.id ?? 0)
  const [instanceId, setInstanceId] = useState<number>(initInstanceId)
  const [dbName, setDbName] = useState('')
  const [schemaName, setSchemaName] = useState('')
  const [pgUser, setPgUser] = useState(() => instances.find(i => i.id === initInstanceId)?.pg_user ?? '')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [err, setErr] = useState('')

  // 拉取选中实例的数据库列表
  const { data: databases = [], isFetching: dbLoading, error: dbError } = useQuery({
    queryKey: ['instance-dbs', instanceId],
    queryFn: () => getInstanceDatabases(instanceId),
    enabled: instanceId > 0,
    staleTime: 30000,
    retry: false,
  })

  // 拉取选中数据库的 schema 列表
  const { data: schemas = [], isFetching: schemaLoading } = useQuery({
    queryKey: ['instance-schemas', instanceId, dbName],
    queryFn: () => getInstanceSchemas(instanceId, dbName),
    enabled: instanceId > 0 && dbName !== '',
    staleTime: 30000,
    retry: false,
  })

  // 数据库列表加载完成后，自动选中第一个
  const prevDbs = useState<string[]>([])[0]
  useState(() => {
    if (databases.length > 0 && !dbName) {
      setDbName(databases[0])
    }
  })

  // 当实例切换时，重置 db/schema 选择，并同步 pg_user
  const handleInstanceChange = (id: number) => {
    setInstanceId(id)
    setDbName('')
    setSchemaName('')
    const inst = instances.find(i => i.id === id)
    setPgUser(inst?.pg_user ?? '')
  }

  // db 切换时重置 schema
  const handleDbChange = (db: string) => {
    setDbName(db)
    setSchemaName('')
  }

  const mut = useMutation({
    mutationFn: () => createSchema({
      instance_id: instanceId,
      db_name: dbName,
      schema_name: schemaName,
      pg_user: pgUser,
      owner_email: ownerEmail || undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schemas'] })
      onClose()
    },
    onError: (e: any) => setErr(e.response?.data?.detail ?? '创建失败'),
  })

  const canSubmit = !mut.isPending && dbName !== '' && schemaName !== '' && pgUser !== ''

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-gray-800 mb-4">新增 Schema</h3>
        <div className="space-y-3 text-sm">

          {/* 实例选择 */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">所属实例 <span className="text-red-400">*</span></label>
            <select
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={instanceId}
              onChange={(e) => handleInstanceChange(Number(e.target.value))}
            >
              {instances.map((i) => (
                <option key={i.id} value={i.id}>{i.name} ({i.host}:{i.port})</option>
              ))}
            </select>
          </div>

          {/* 数据库选择（从实例查询） */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              数据库 <span className="text-red-400">*</span>
              {dbLoading && <span className="ml-1 text-gray-400">（加载中…）</span>}
            </label>
            {dbError ? (
              <div className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2">
                ⚠ 无法查询数据库列表: {(dbError as any)?.response?.data?.detail ?? '连接失败'}
              </div>
            ) : databases.length > 0 ? (
              <select
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={dbName}
                onChange={(e) => handleDbChange(e.target.value)}
              >
                <option value="">— 请选择数据库 —</option>
                {databases.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            ) : (
              <input
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="手动输入数据库名"
                value={dbName}
                onChange={(e) => handleDbChange(e.target.value)}
              />
            )}
          </div>

          {/* Schema 选择（从数据库查询） */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Schema <span className="text-red-400">*</span>
              {schemaLoading && <span className="ml-1 text-gray-400">（加载中…）</span>}
            </label>
            {schemas.length > 0 ? (
              <select
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={schemaName}
                onChange={(e) => setSchemaName(e.target.value)}
                disabled={!dbName}
              >
                <option value="">— 请选择 Schema —</option>
                {schemas.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            ) : (
              <input
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder={dbName ? 'public' : '请先选择数据库'}
                value={schemaName}
                onChange={(e) => setSchemaName(e.target.value)}
                disabled={!dbName}
              />
            )}
          </div>

          {/* PG 用户名 */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">连接用户名 <span className="text-red-400">*</span></label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="postgres"
              value={pgUser}
              onChange={(e) => setPgUser(e.target.value)}
            />
          </div>

          {/* 负责人邮箱 */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">负责人邮箱（可选）</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="team@example.com"
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
            />
          </div>
        </div>

        {err && <p className="text-xs text-red-500 mt-2">{err}</p>}

        <div className="flex gap-2 mt-5">
          <button
            onClick={() => mut.mutate()}
            disabled={!canSubmit}
            className="flex-1 bg-blue-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-40"
          >
            {mut.isPending ? '创建中...' : '创建'}
          </button>
          <button onClick={onClose} className="flex-1 border border-gray-300 rounded-lg py-2 text-sm hover:bg-gray-50">
            取消
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Role Table ───────────────────────────────────────────────────────────────
function RoleAttrBadge({ on, label }: { on: boolean; label: string }) {
  if (!on) return null
  return (
    <span className="inline-block text-xs px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-medium mr-1">
      {label}
    </span>
  )
}

function RoleTable({ roles, loading, error }: { roles: RoleInfo[]; loading: boolean; error?: string }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  if (loading) return (
    <div className="py-12 text-center">
      <div className="inline-block w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mb-2" />
      <p className="text-sm text-gray-400">正在查询角色信息…</p>
    </div>
  )
  if (error) return (
    <div className="py-10 text-center">
      <p className="text-sm text-red-500 mb-1">⚠ 查询失败</p>
      <p className="text-xs text-gray-400 font-mono">{error}</p>
    </div>
  )
  if (!roles || roles.length === 0) return (
    <p className="text-sm text-gray-400 py-8 text-center">暂无角色数据（数据库内无用户自定义角色）</p>
  )

  const handleSearch = (val: string) => { setSearch(val); setPage(1) }

  const filtered = search
    ? roles.filter((r) => r.rolname.toLowerCase().includes(search.toLowerCase()))
    : roles

  // 先按类型分组，再统一分页（登录角色在前）
  const sorted = [
    ...filtered.filter((r) => r.rolcanlogin),
    ...filtered.filter((r) => !r.rolcanlogin),
  ]
  const pageData = sorted.slice((page - 1) * pageSize, page * pageSize)

  return (
    <div className="space-y-3">
      {/* 搜索栏 + 图例 */}
      <div className="flex items-center gap-4 flex-wrap">
        <div className="relative flex-1 max-w-xs">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs">🔍</span>
          <input
            type="text"
            placeholder="过滤角色名…"
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
            className="w-full pl-7 pr-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {search && (
            <button onClick={() => handleSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs">✕</button>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-500">
          <span>👤 登录角色</span>
          <span>👥 组角色</span>
          <span className="inline-block px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-mono">蓝色</span>
          <span>= 所属组</span>
          <span className="inline-block px-1.5 py-0.5 rounded bg-green-50 text-green-700 font-mono">绿色</span>
          <span>= 成员</span>
        </div>
      </div>

      {/* 表格 */}
      <div className="overflow-auto rounded-lg border border-gray-200">
        <table className="min-w-full text-sm border-collapse">
          <thead>
            <tr className="bg-gray-50">
              <th className="text-left px-3 py-2 border-b border-gray-200 font-medium text-gray-600 text-xs">角色名</th>
              <th className="text-left px-3 py-2 border-b border-gray-200 font-medium text-gray-600 text-xs">属性</th>
              <th className="text-left px-3 py-2 border-b border-gray-200 font-medium text-gray-600 text-xs">所属组（member of）</th>
              <th className="text-left px-3 py-2 border-b border-gray-200 font-medium text-gray-600 text-xs">成员（members）</th>
            </tr>
          </thead>
          <tbody>
            {pageData.map((role) => (
              <tr key={role.rolname} className="hover:bg-gray-50 border-b border-gray-100 last:border-0">
                <td className="px-3 py-2.5 font-mono text-sm font-medium text-gray-800">
                  {role.rolcanlogin ? '👤' : '👥'} {role.rolname}
                </td>
                <td className="px-3 py-2.5">
                  <RoleAttrBadge on={role.rolsuper} label="superuser" />
                  <RoleAttrBadge on={role.rolcreaterole} label="createrole" />
                  <RoleAttrBadge on={role.rolcreatedb} label="createdb" />
                  <RoleAttrBadge on={role.rolreplication} label="replication" />
                  {!role.rolsuper && !role.rolcreaterole && !role.rolcreatedb && !role.rolreplication && (
                    <span className="text-xs text-gray-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  {role.member_of.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {role.member_of.map((g) => (
                        <span key={g} className="text-xs px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-mono">{g}</span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-gray-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  {role.members.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {role.members.map((m) => (
                        <span key={m} className="text-xs px-1.5 py-0.5 rounded bg-green-50 text-green-700 font-mono">{m}</span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-gray-300">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 分页 */}
      <Pagination
        page={page}
        pageSize={pageSize}
        total={filtered.length}
        pageSizeOptions={[10, 20, 50]}
        onPageChange={setPage}
        onPageSizeChange={(s) => { setPageSize(s); setPage(1) }}
      />
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function PermissionPage() {
  const qc = useQueryClient()
  const [expandedInstance, setExpandedInstance] = useState<number | null>(null)
  const [selectedSchema, setSelectedSchema] = useState<Schema | null>(null)
  const [activeTab, setActiveTab] = useState<'tables' | 'views' | 'sequences' | 'roles'>('tables')
  const [showAddInstance, setShowAddInstance] = useState(false)
  const [editInstance, setEditInstance] = useState<Instance | null>(null)
  const [addSchemaForInstance, setAddSchemaForInstance] = useState<number | undefined>(undefined)

  const { data: instancesData } = useQuery({
    queryKey: ['instances'],
    queryFn: getInstances,
  })
  const instances = instancesData?.items ?? []

  const { data: schemas } = useQuery({
    queryKey: ['schemas', expandedInstance],
    queryFn: () => getSchemas(expandedInstance ?? undefined),
    enabled: expandedInstance !== null,
  })

  const { data: allSchemas = [] } = useQuery({
    queryKey: ['schemas'],
    queryFn: () => getSchemas(),
  })

  const { data: permissions } = useQuery({
    queryKey: ['permissions', selectedSchema?.id],
    queryFn: () => getSchemaPermissions(selectedSchema!.id),
    enabled: !!selectedSchema,
    staleTime: 5 * 60 * 1000,
  })

  const { data: roles = [], isFetching: rolesFetching, isError: rolesIsError, error: rolesError } = useQuery({
    queryKey: ['roles', selectedSchema?.id],
    queryFn: () => getSchemaRoles(selectedSchema!.id),
    enabled: !!selectedSchema && activeTab === 'roles',
    staleTime: 60 * 1000,
    retry: 1,
  })

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'active' | 'disabled' }) =>
      updateInstanceStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['instances'] }),
  })

  const collectMut = useMutation({
    mutationFn: (schemaId: number) => triggerCollect(schemaId),
    onSuccess: (_, schemaId) => {
      qc.invalidateQueries({ queryKey: ['permissions', schemaId] })
    },
  })

  return (
    <div className="flex gap-4 h-full">
      {/* Left sidebar */}
      <div className="w-72 bg-white rounded-lg border border-gray-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between flex-shrink-0">
          <h3 className="text-sm font-semibold text-gray-700">实例 / Schema</h3>
          <div className="flex gap-2">
            <button
              onClick={() => setAddSchemaForInstance(-1)}
              className="text-xs px-2 py-1 rounded border border-gray-300 hover:bg-gray-50 text-gray-600"
              title="新增 Schema"
            >
              + Schema
            </button>
            <button
              onClick={() => setShowAddInstance(true)}
              className="text-xs px-2 py-1 rounded bg-blue-600 text-white hover:bg-blue-700"
              title="新增实例"
            >
              + 实例
            </button>
          </div>
        </div>

        {/* Instance list */}
        <div className="flex-1 overflow-auto divide-y divide-gray-100">
          {instances.map((inst: Instance) => (
            <div key={inst.id}>
              {/* Instance row */}
              <div className="flex items-center gap-2 px-3 py-2 hover:bg-gray-50 group">
                <button
                  className="flex-1 flex items-center gap-2 text-left min-w-0"
                  onClick={() =>
                    setExpandedInstance(expandedInstance === inst.id ? null : inst.id)
                  }
                >
                  <span className="text-gray-400 text-xs">{expandedInstance === inst.id ? '▼' : '▶'}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-medium text-gray-700 truncate">{inst.name}</span>
                      <Badge label={inst.env} variant={envVariant(inst.env)} />
                      <Badge label={inst.status} variant={inst.status === 'active' ? 'success' : 'default'} />
                    </div>
                    <p className="text-xs text-gray-400 font-mono">{inst.host}:{inst.port}</p>
                  </div>
                </button>
                {/* Actions */}
                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                  <button
                    onClick={() => setAddSchemaForInstance(inst.id)}
                    className="text-xs px-1.5 py-0.5 rounded border border-gray-300 hover:bg-gray-100 text-gray-500"
                    title="新增 Schema"
                  >
                    + Schema
                  </button>
                  <button
                    onClick={() => setEditInstance(inst)}
                    className="text-xs px-1.5 py-0.5 rounded border border-gray-300 hover:bg-blue-50 text-blue-600"
                    title="编辑实例"
                  >
                    编辑
                  </button>
                  <button
                    onClick={() => statusMut.mutate({
                      id: inst.id,
                      status: inst.status === 'active' ? 'disabled' : 'active',
                    })}
                    className="text-xs px-1.5 py-0.5 rounded border border-gray-300 hover:bg-gray-100 text-gray-500"
                    title={inst.status === 'active' ? '禁用' : '启用'}
                  >
                    {inst.status === 'active' ? '禁用' : '启用'}
                  </button>
                </div>
              </div>

              {/* Schema list under instance */}
              {expandedInstance === inst.id && schemas && (
                <div className="bg-gray-50 pl-6 divide-y divide-gray-100">
                  {(schemas as Schema[])
                    .filter((s) => s.instance_id === inst.id)
                    .map((schema) => (
                      <button
                        key={schema.id}
                        className={`w-full text-left px-3 py-2 text-xs hover:bg-blue-50 flex items-center justify-between gap-2 ${
                          selectedSchema?.id === schema.id ? 'bg-blue-100 text-blue-700' : 'text-gray-600'
                        }`}
                        onClick={() => setSelectedSchema(schema)}
                      >
                        <span className="font-mono truncate">{schema.db_name}.{schema.schema_name}</span>
                        <Badge label={schema.status} variant={schema.status === 'active' ? 'success' : 'default'} />
                      </button>
                    ))}
                  {(schemas as Schema[]).filter((s) => s.instance_id === inst.id).length === 0 && (
                    <p className="px-3 py-2 text-xs text-gray-400 italic">暂无 Schema</p>
                  )}
                </div>
              )}
            </div>
          ))}

          {instances.length === 0 && (
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-gray-400">暂无实例</p>
              <button
                onClick={() => setShowAddInstance(true)}
                className="mt-2 text-sm text-blue-500 hover:text-blue-700"
              >
                点击添加首个实例 →
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right panel */}
      <div className="flex-1 bg-white rounded-lg border border-gray-200 overflow-auto">
        {selectedSchema ? (
          <div className="p-4">
            <div className="flex items-center gap-2 mb-4">
              <button
                onClick={() => setSelectedSchema(null)}
                className="text-sm text-blue-500 hover:text-blue-700"
              >
                ← 返回
              </button>
              <span className="text-gray-400">/</span>
              <span className="text-sm text-gray-700 font-medium">
                {selectedSchema.instance_name} / {selectedSchema.db_name} / {selectedSchema.schema_name}
              </span>
              {selectedSchema.pg_user && (
                <span className="text-xs text-gray-400">（用户：{selectedSchema.pg_user}）</span>
              )}
            </div>

            {/* Tab switcher */}
            <div className="flex gap-1 mb-4 border-b border-gray-200">
              {([
                { key: 'tables', label: '表权限' },
                { key: 'views', label: '视图权限' },
                { key: 'sequences', label: '序列权限' },
                { key: 'roles', label: '角色关系' },
              ] as const).map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => setActiveTab(key)}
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

            {activeTab === 'roles' ? (
              <RoleTable
                roles={roles as RoleInfo[]}
                loading={rolesFetching && (roles as RoleInfo[]).length === 0}
                error={rolesIsError ? ((rolesError as any)?.response?.data?.detail ?? String(rolesError)) : undefined}
              />
            ) : permissions ? (
              (permissions as any)[activeTab]?.length > 0
                ? <PrivMatrix items={(permissions as any)[activeTab]} type={activeTab} />
                : (
                  <div className="py-12 text-center">
                    <p className="text-sm text-gray-400 mb-3">暂无权限快照数据</p>
                    <button
                      onClick={() => collectMut.mutate(selectedSchema.id)}
                      disabled={collectMut.isPending}
                      className="px-4 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {collectMut.isPending ? '采集中...' : '立即采集'}
                    </button>
                    {collectMut.isError && (
                      <p className="text-xs text-red-500 mt-2">
                        {(collectMut.error as any)?.response?.data?.detail ?? '采集失败'}
                      </p>
                    )}
                    {collectMut.isSuccess && (
                      <p className="text-xs text-green-600 mt-2">采集完成，请切换 Tab 查看</p>
                    )}
                  </div>
                )
            ) : (
              <p className="text-sm text-gray-400">加载中...</p>
            )}
          </div>
        ) : (
          <div className="p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-gray-700">所有 Schema 汇总</h3>
              <button
                onClick={() => setAddSchemaForInstance(-1)}
                className="text-xs px-3 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700"
              >
                + 新增 Schema
              </button>
            </div>
            <table className="min-w-full text-sm border-collapse">
              <thead>
                <tr className="bg-gray-50">
                  {['实例', '主机', '数据库', 'Schema', 'PG 用户', '环境', '状态'].map((h) => (
                    <th key={h} className="text-left px-3 py-2 border border-gray-200 font-medium text-gray-600 text-xs">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(allSchemas as Schema[]).map((s) => (
                  <tr key={s.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => setSelectedSchema(s)}>
                    <td className="px-3 py-2 border border-gray-200 font-medium">{s.instance_name}</td>
                    <td className="px-3 py-2 border border-gray-200 text-xs text-gray-500 font-mono">
                      {instances.find((i) => i.id === s.instance_id)?.host ?? '-'}
                    </td>
                    <td className="px-3 py-2 border border-gray-200">{s.db_name}</td>
                    <td className="px-3 py-2 border border-gray-200 font-mono text-xs">{s.schema_name}</td>
                    <td className="px-3 py-2 border border-gray-200 text-xs text-gray-500">{s.pg_user}</td>
                    <td className="px-3 py-2 border border-gray-200">
                      <Badge label={s.env} variant={envVariant(s.env)} />
                    </td>
                    <td className="px-3 py-2 border border-gray-200">
                      <Badge label={s.status} variant={s.status === 'active' ? 'success' : 'default'} />
                    </td>
                  </tr>
                ))}
                {(allSchemas as Schema[]).length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-gray-400 text-sm">
                      暂无 Schema 数据，请先添加实例再注册 Schema
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modals */}
      {showAddInstance && (
        <AddInstanceModal onClose={() => setShowAddInstance(false)} />
      )}
      {editInstance && (
        <EditInstanceModal instance={editInstance} onClose={() => setEditInstance(null)} />
      )}
      {addSchemaForInstance !== undefined && (
        <AddSchemaModal
          instances={instances}
          defaultInstanceId={addSchemaForInstance === -1 ? undefined : addSchemaForInstance}
          onClose={() => setAddSchemaForInstance(undefined)}
        />
      )}
    </div>
  )
}
