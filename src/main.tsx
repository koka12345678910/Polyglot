import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './app/App'
import { registerServiceWorker, watchOnline } from './platform/pwa'

watchOnline()
void registerServiceWorker()

const root = document.getElementById('root')
if (!root) throw new Error('#root не найден')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
