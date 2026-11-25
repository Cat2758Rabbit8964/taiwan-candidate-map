import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './App.css'
import { CoveragePage } from './CoverageDialog.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CoveragePage />
  </StrictMode>,
)
