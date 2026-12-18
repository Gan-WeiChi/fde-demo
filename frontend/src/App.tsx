import { useCallback, useEffect, useState } from 'react'
import { clearTokens, loadTokens, setUnauthorizedHandler } from './api'
import LoginPage from './pages/LoginPage'
import Dashboard from './pages/Dashboard'

export default function App() {
  // tokens 非空 = 已登录；登录态就一个判断，不需要引入状态库
  const [tokens, setTokens] = useState(() => loadTokens())

  useEffect(() => {
    // refreshToken 也失效时，请求层会调这里把界面切回登录页
    setUnauthorizedHandler(() => setTokens(null))
  }, [])

  const handleLogout = useCallback(() => {
    clearTokens()
    setTokens(null)
  }, [])

  if (!tokens) {
    return <LoginPage onLoginSuccess={() => setTokens(loadTokens())} />
  }

  return <Dashboard onLogout={handleLogout} />
}
