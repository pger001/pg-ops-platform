import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../store/auth'

// Dev JWT signed with JWT_SECRET from .env (sub=admin, exp=9999999999)
const MOCK_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
  '.eyJzdWIiOiJhZG1pbiIsImV4cCI6OTk5OTk5OTk5OX0' +
  '.AbRDbBuo2rFn89cxOWdKjOFdwNw7Y03haHAexsNdEo8'

export default function LoginPage() {
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [error, setError] = useState('')
  const { token, login } = useAuthStore()
  const navigate = useNavigate()

  // Already logged in — go straight to app
  if (token) return <Navigate to="/permissions" replace />

  const handleLogin = () => {
    if (user === 'admin' && pass === 'admin123') {
      login(MOCK_TOKEN, user)
      navigate('/permissions', { replace: true })
    } else {
      setError('用户名或密码错误（开发账号：admin / admin123）')
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="bg-white rounded-xl shadow-md p-8 w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="text-4xl mb-2">🐘</div>
          <h1 className="text-xl font-bold text-gray-800">PG 运维平台</h1>
          <p className="text-sm text-gray-500 mt-1">PostgreSQL 多租户管理系统</p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">用户名</label>
            <input
              type="text"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="admin"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">密码</label>
            <input
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="••••••••"
            />
          </div>
          {error && <p className="text-xs text-red-500">{error}</p>}
          <button
            onClick={handleLogin}
            className="w-full bg-blue-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-blue-700 transition-colors"
          >
            登录
          </button>
        </div>
      </div>
    </div>
  )
}
