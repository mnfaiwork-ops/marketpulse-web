import React, { useState, useEffect } from 'react'
import Login from './screens/Login.jsx'
import Dashboard from './screens/Dashboard.jsx'
import Customers from './screens/Customers.jsx'
import CustomerDetail from './screens/CustomerDetail.jsx'
import Onboarding from './screens/Onboarding.jsx'
import Segmentasi from './screens/Segmentasi.jsx'
import FollowUp from './screens/FollowUp.jsx'
import AnalisispProduk from './screens/AnalisispProduk.jsx'
import RepeatRevenue from './screens/RepeatRevenue.jsx'
import ReportWeeklyMarketplace from './screens/ReportWeeklyMarketplace.jsx'
import Voucher from './screens/Voucher.jsx'
import RedemptionPerformance from './screens/RedemptionPerformance.jsx'
import Laporan from './screens/Laporan.jsx'
import PerformaCS from './screens/PerformaCS.jsx'
import UploadData from './screens/UploadData.jsx'
import KirimKeManager from './screens/KirimKeManager.jsx'
import AdminPanel from './screens/AdminPanel.jsx'
import TargetKPI from './screens/TargetKPI.jsx'
import Cltv from './screens/Cltv.jsx'
import UpdateDialog from './components/ui/UpdateDialog.jsx'
import PurchasingApp from './purchasing/PurchasingApp.jsx'
import { readRememberToken, clearRememberToken } from './utils/rememberMe.js'

export default function App() {
  // 'crm' for the CS and manager install, 'purchasing' for the Purchasing one.
  const [mode, setMode] = useState(null)
  useEffect(() => { window.electronAPI.app.getMode().then(setMode).catch(() => setMode('crm')) }, [])
  const [user, setUser] = useState(null)
  // True until the remembered session, if any, has been checked, so the login
  // form does not flash up for someone who is about to be let straight in.
  const [resuming, setResuming] = useState(() => !!readRememberToken())
  const [screen, setScreen] = useState({ name: 'dashboard', params: {} })
  const [activeSegment, setActiveSegment] = useState(null)

  useEffect(() => {
    const token = readRememberToken()
    if (!token) return
    window.electronAPI.auth.resume(token)
      .then(res => {
        if (res.ok) setUser(res.user)
        else clearRememberToken()
      })
      .catch(() => {})
      .finally(() => setResuming(false))
  }, [])

  const navigate = (name, params = {}) => setScreen({ name, params })
  const logout = () => {
    const token = readRememberToken()
    clearRememberToken()
    if (token) window.electronAPI.auth.forget(token).catch(() => {})
    setUser(null)
    setScreen({ name: 'dashboard', params: {} })
  }

  if (mode === null) return null
  if (mode === 'purchasing') return <><PurchasingApp /><UpdateDialog /></>
  if (resuming) return <UpdateDialog />
  if (!user) {
    return <><Login onLogin={(u) => { setUser(u); navigate('dashboard') }} /><UpdateDialog /></>
  }
  if (user.role === 'Purchasing') {
    return <PurchasingApp initialUser={user} onLogout={logout} />
  }

  const { name, params } = screen
  const props = { user, navigate, onLogout: logout }

  let content
  if (name === 'customer')  content = <CustomerDetail {...props} id={params.id} />
  else if (name === 'customers') content = <Customers {...props} />
  // Two entries, one component. The screen id 'onboarding' is kept for the
  // New variant so nothing that already navigates there has to change.
  else if (name === 'onboarding') content = <Onboarding {...props} mode="new" />
  else if (name === 'followup-existing') content = <Onboarding {...props} mode="existing" />
  else if (name === 'segmentasi') content = <Segmentasi {...props} onApplyToFollowUp={setActiveSegment} />
  else if (name === 'followup') content = <FollowUp {...props} activeSegment={activeSegment} onChangeSegment={setActiveSegment} />
  else if (name === 'analisis-produk') content = <AnalisispProduk {...props} />
  else if (name === 'repeat-revenue') content = <RepeatRevenue {...props} />
  else if (name === 'report-weekly-marketplace' && user.role === 'Admin') content = <ReportWeeklyMarketplace {...props} />
  else if (name === 'cltv') content = <Cltv {...props} onApplyToFollowUp={setActiveSegment} />
  else if (name === 'voucher') content = <Voucher {...props} />
  else if (name === 'redemption-performance') content = <RedemptionPerformance {...props} />
  // Open to every role: an Admin sees all operators, anyone else sees only
  // their own row, and the narrowing happens in the query rather than in the
  // renderer, so a CS's machine never receives a colleague's figures.
  else if (name === 'performa-cs') content = <PerformaCS {...props} />
  else if (name === 'laporan' && user.role === 'Admin') content = <Laporan {...props} />
  else if (name === 'target-kpi' && user.role === 'Admin') content = <TargetKPI {...props} />
  else if (name === 'upload')    content = <UploadData {...props} />
  else if (name === 'kirim' && (user.role === 'Admin' || user.role === 'Staff')) content = <KirimKeManager {...props} />
  else if (name === 'admin' && (user.role === 'Admin' || user.role === 'Staff')) content = <AdminPanel {...props} tab={params.tab} />
  else content = <Dashboard {...props} />

  return <>{content}<UpdateDialog /></>
}
