import './api/electronShim.js'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { PwaBanners } from './components/ui/PwaBanners.jsx'
import { registerServiceWorker } from './pwa/register.js'

registerServiceWorker()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <PwaBanners />
  </React.StrictMode>
)
