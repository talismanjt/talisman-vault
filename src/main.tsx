import { createRoot } from 'react-dom/client'
import '@fontsource-variable/red-hat-display'
import '@fontsource-variable/commissioner'
import '@fontsource-variable/red-hat-mono'
import { App } from './app/App'
import './index.css'

createRoot(document.getElementById('root')!).render(<App />)
