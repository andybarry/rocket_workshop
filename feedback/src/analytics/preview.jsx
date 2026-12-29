import { createRoot } from 'react-dom/client'
import '../index.css'
import '../App.css'
import Dashboard from './Dashboard'

if (import.meta.env.DEV) {
  createRoot(document.getElementById('root')).render(
    <Dashboard preview onBack={()=>window.location.assign('/feedback')}/>
  )
}
