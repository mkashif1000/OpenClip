import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/globals.css'
import App from './App.tsx'
import { startUndoHistory } from './lib/undoHistory'
import { clearReloadMark } from './lib/chunkReload'

clearReloadMark()

// Ctrl/Cmd+Z undoes any clip or style change, anywhere in the app.
startUndoHistory()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Dev-only handle for debugging stores from the browser console.
if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
  void Promise.all([
    import('./stores/projectStore'), import('./stores/clipStore'),
    import('./stores/styleStore'), import('./stores/uiStore'), import('./stores/settingsStore'),
    import('./stores/processingStore'),
  ]).then(([project, clip, style, ui, settings, processing]) => {
    (window as unknown as { __openclip: unknown }).__openclip = { project, clip, style, ui, settings, processing };
  });
}
