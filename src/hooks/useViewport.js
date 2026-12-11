import { useEffect, useState } from 'react'

// Breakpoints follow where the desktop layout stops working, not device names:
// below 640 the 220px sidebar plus a 4-column KPI row no longer fits, so the
// phone layout takes over (bottom nav, one column). 640 to 1023 keeps the
// sidebar but collapsed to icons and halves the grids.
export const PHONE_MAX = 639
export const TABLET_MAX = 1023

function read() {
  if (typeof window === 'undefined') return 'desktop'
  const w = window.innerWidth
  if (w <= PHONE_MAX) return 'phone'
  if (w <= TABLET_MAX) return 'tablet'
  return 'desktop'
}

export function useViewport() {
  const [vp, setVp] = useState(read)
  useEffect(() => {
    const phone = window.matchMedia(`(max-width: ${PHONE_MAX}px)`)
    const tablet = window.matchMedia(`(max-width: ${TABLET_MAX}px)`)
    const update = () => setVp(read())
    phone.addEventListener('change', update)
    tablet.addEventListener('change', update)
    return () => {
      phone.removeEventListener('change', update)
      tablet.removeEventListener('change', update)
    }
  }, [])
  return vp
}

// Pick a grid template per viewport. Missing entries fall back to the next wider one.
export function cols(vp, desktop, tablet = desktop, phone = '1fr') {
  if (vp === 'phone') return phone
  if (vp === 'tablet') return tablet
  return desktop
}
