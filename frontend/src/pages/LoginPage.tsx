import { FormEvent, useState } from 'react'
import { apiLogin, apiRegister } from '../api'

interface Props {
  onLoginSuccess: () => void
}

type Mode = 'login' | 'register'

export default function LoginPage({ onLoginSuccess }: Props) {
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      if (mode === 'login') {
        await apiLogin(username, password)
        onLoginSuccess()
      } else {
        await apiRegister(username, password)
        // 注册成功直接切回登录，让用户用新账号登录一遍，形成完整闭环
        setMode('login')
        setError('注册成功，请登录')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <h1 className="login-title">管理后台</h1>
        <div className="mode-tabs">
          <button
            className={mode === 'login' ? 'tab active' : 'tab'}
            onClick={() => setMode('login')}
            type="button"
          >
            登录
          </button>
          <button
            className={mode === 'register' ? 'tab active' : 'tab'}
            onClick={() => setMode('register')}
            type="button"
          >
            注册
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <label className="field">
            <span>用户名</span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="3-20 位字母/数字/下划线"
              autoComplete="username"
              required
            />
          </label>
          <label className="field">
            <span>密码</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? '至少 8 位' : '请输入密码'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
            />
          </label>

          {error && <p className={error.includes('成功') ? 'hint ok' : 'hint err'}>{error}</p>}

          <button className="submit" type="submit" disabled={loading}>
            {loading ? '处理中…' : mode === 'login' ? '登 录' : '注 册'}
          </button>
        </form>
      </div>
    </div>
  )
}
