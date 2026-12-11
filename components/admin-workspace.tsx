'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '../lib/supabase'
import { StaffPanel } from './staff-panel'

export default function AdminWorkspace() {
  const [state, setState] = useState<'loading' | 'signed-out' | 'forbidden' | 'ready' | 'error'>('loading')
  const [message, setMessage] = useState('Verifying trusted staff access…')
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let active = true
    async function verify() {
      try {
        const supabase = createClient()
        const { data, error } = await supabase.auth.getSession()
        if (error) throw error
        const session = data.session
        if (!session) {
          if (active) setState('signed-out')
          return
        }
        const response = await fetch('/api/profile-access', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        })
        if (!response.ok) throw new Error('Could not verify your account permissions.')
        const result = await response.json() as { isStaff?: boolean }
        if (!active) return
        if (result.isStaff !== true) {
          setState('forbidden')
          return
        }
        setState('ready')
      } catch (error) {
        if (!active) return
        setMessage(error instanceof Error ? error.message : 'Admin access verification failed.')
        setState('error')
      }
    }
    void verify()
    return () => { active = false }
  }, [retryCount])

  return <main className="shell mx-auto max-w-6xl space-y-4 p-3 md:p-6">
    <Link className="ghost-btn inline-flex min-h-10 items-center" href="/">← Back to marketplace</Link>
    {state === 'loading' && <div className="glass p-6 muted">{message}</div>}
    {state === 'signed-out' && <div className="glass space-y-3 p-6"><h1 className="text-2xl font-bold">Admin sign in required</h1><p className="muted">Sign in with an account explicitly granted trusted staff or admin permissions.</p><Link className="gold-btn inline-flex min-h-11 items-center px-4" href="/profile">Go to sign in</Link></div>}
    {state === 'forbidden' && <div className="glass space-y-2 p-6"><h1 className="text-2xl font-bold">Access denied</h1><p className="muted">Your account does not have a trusted staff/admin role. Public profile roles cannot grant admin access.</p></div>}
    {state === 'error' && <div className="glass space-y-3 p-6 text-sm" role="alert"><p className="text-[#ff7777]">{message}</p><button type="button" className="ghost-btn min-h-11" onClick={() => { setState('loading'); setMessage('Retrying trusted staff access verification…'); setRetryCount(value => value + 1) }}>Retry verification</button></div>}
    {state === 'ready' && <><div className="glass p-5"><p className="mono text-xs gold">MYCOGOLD AFRICA EXCHANGE · ADMIN</p><h1 className="mt-2 text-2xl font-bold">Operations workspace</h1><p className="muted mt-1 text-sm">Trusted staff access verified by the server. Listing approvals require manual seller verification.</p></div><StaffPanel /></>}
  </main>
}
