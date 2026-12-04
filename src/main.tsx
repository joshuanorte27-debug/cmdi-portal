import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { AuthProvider } from './auth/AuthProvider'
import { VerifyPage } from './pages/VerifyPage'
import './index.css'

// Public QR check: /verify/<code> works without logging in.
const verifyMatch = window.location.pathname.match(/^\/verify\/([^/?#]+)/)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {verifyMatch ? (
      <VerifyPage code={decodeURIComponent(verifyMatch[1])} />
    ) : (
      <AuthProvider>
        <App />
      </AuthProvider>
    )}
  </React.StrictMode>,
)
