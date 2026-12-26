import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { RegionProvider } from './lib/RegionContext'
import { AuthProvider } from './auth/AuthContext'
import './index.css'

// HashRouter keeps every deep link working on GitHub Pages (static hosting has no server-side rewrites).
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RegionProvider>
      <HashRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </HashRouter>
    </RegionProvider>
  </StrictMode>,
)
