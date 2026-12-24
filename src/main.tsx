import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { countVisit } from './visits.ts'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Says only that the editor was opened. Nothing of a PDF is ever sent.
countVisit('/editor/')
