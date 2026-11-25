import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { LoginPage } from './components/LoginPage'
import { RoleContext, installAuthFetch, logout, storedRole, type Role } from './lib/auth'

// Wrapped once, before any component can call the API.
let expire: () => void = () => {}
installAuthFetch(() => expire())

function Root() {
  const [role, setRole] = useState<Role | null>(storedRole())
  useEffect(() => {
    expire = () => {
      logout()
      setRole(null)
    }
  }, [])
  // A stored session may be stale (e.g. the backend restarted): this call detects it.
  useEffect(() => {
    if (role) void fetch('/api/auth/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  }, [role])

  if (!role) return <LoginPage onSignIn={setRole} />
  return (
    <RoleContext.Provider value={role}>
      <App onLogout={() => { logout(); setRole(null) }} />
    </RoleContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
