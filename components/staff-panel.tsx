'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '../lib/supabase'

type ListingRow = {
  id: string
  seller_id?: string
  product?: string | null
  category?: string | null
  location?: string | null
  price?: number | null
  quantity?: number | null
  status?: string | null
  seller_phone?: string | null
  seller_profile_name?: string | null
}
type SellerRow = {
  seller_id: string
  name: string
  phone: string | null
  verification: { status: string; reviewed_at?: string | null; notes?: string | null }
}
type AuditRow = {
  id: string
  actor_id: string
  action: string
  target_type: string
  target_id: string | null
  metadata: Record<string, unknown>
  created_at: string
}
type RoleRow = { user_id: string; role: string; granted_by: string | null; created_at: string }
type Permissions = { canModerateListings: boolean; canVerifySellers: boolean; canManageRoles: boolean }
type Workspace = {
  listings: ListingRow[]
  trades: Record<string, unknown>[]
  sellers: SellerRow[]
  auditLogs: AuditRow[]
  roleAssignments: RoleRow[]
  permissions: Permissions
}

const emptyPermissions: Permissions = { canModerateListings: false, canVerifySellers: false, canManageRoles: false }
const staffRoles = ['admin', 'moderator', 'listing_reviewer', 'seller_verifier', 'support']

export function StaffPanel() {
  const [data, setData] = useState<Workspace>({
    listings: [], trades: [], sellers: [], auditLogs: [], roleAssignments: [], permissions: emptyPermissions,
  })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [targetUserId, setTargetUserId] = useState('')
  const [targetRole, setTargetRole] = useState('listing_reviewer')

  const request = useCallback(async (method: 'GET' | 'PATCH', payload?: Record<string, unknown>) => {
    const supabase = createClient()
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('Your session has expired. Sign in again.')
    const response = await fetch('/api/admin/governance', {
      method,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: 'no-store',
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(String(result.error || 'Governance request failed.'))
    return result as Workspace
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const result = await request('GET')
      setData({
        listings: Array.isArray(result.listings) ? result.listings : [],
        trades: Array.isArray(result.trades) ? result.trades : [],
        sellers: Array.isArray(result.sellers) ? result.sellers : [],
        auditLogs: Array.isArray(result.auditLogs) ? result.auditLogs : [],
        roleAssignments: Array.isArray(result.roleAssignments) ? result.roleAssignments : [],
        permissions: result.permissions || emptyPermissions,
      })
      setMessage('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load admin workspace.')
    } finally {
      setLoading(false)
    }
  }, [request])

  useEffect(() => { void refresh() }, [refresh])

  async function mutate(key: string, payload: Record<string, unknown>, success: string) {
    setBusy(key)
    setMessage('Saving governance action…')
    try {
      await request('PATCH', payload)
      setMessage(success)
      await refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Governance action failed.')
    } finally {
      setBusy('')
    }
  }

  function moderateListing(row: ListingRow, status: 'active' | 'inactive') {
    if (status === 'active') {
      if (!row.seller_phone) {
        setMessage('Cannot approve: seller has no contact phone on file.')
        return
      }
      if (!window.confirm(`Have you contacted ${row.seller_phone} and manually verified this seller and listing?`)) return
    }
    void mutate(row.id, {
      action: 'moderate_listing',
      id: row.id,
      status,
      sellerContactConfirmed: status === 'active',
    }, status === 'active' ? 'Listing approved and audit event recorded.' : 'Listing deactivated and audit event recorded.')
  }

  function reviewSeller(seller: SellerRow, status: 'verified' | 'rejected') {
    const action = status === 'verified' ? 'verify_seller' : 'reject_seller'
    void mutate(seller.seller_id, {
      action,
      sellerId: seller.seller_id,
      notes: status === 'verified' ? 'Seller identity/contact manually reviewed by staff.' : 'Seller verification not approved.',
    }, status === 'verified' ? 'Seller verified and audit event recorded.' : 'Seller verification rejected and audit event recorded.')
  }

  function changeRole(userId: string, role: string, action: 'grant_role' | 'revoke_role') {
    if (!userId.trim()) {
      setMessage('Enter the target Supabase user UUID.')
      return
    }
    void mutate(`${userId}:${role}`, { action, targetUserId: userId.trim(), role },
      action === 'grant_role' ? 'Staff role granted and audited.' : 'Staff role revoked and audited.')
  }

  const pendingListings = data.listings.filter(row => row.status === 'pending')

  return <section className="shell pb-10">
    <div className="glass gold-border space-y-6 p-5 md:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mono text-[10px] tracking-[.24em] gold">SERVER-CONTROLLED GOVERNANCE</p>
          <h2 className="mt-2 text-2xl font-bold">Marketplace operations</h2>
          <p className="muted mt-2 text-xs">User-selected buyer/seller/trader profile labels never grant staff permissions. Every privileged action is checked against public.user_roles on the server.</p>
        </div>
        <button className="ghost-btn min-h-10 px-3" onClick={() => void refresh()} disabled={loading}>Refresh</button>
      </div>
      {message && <p className="rounded-lg bg-white/[.04] p-3 text-sm gold" role="status">{message}</p>}
      {loading && <p className="muted text-sm">Loading governance records…</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="glass p-3"><p className="muted text-xs">Pending listings</p><p className="mt-1 text-2xl font-bold">{pendingListings.length}</p></div>
        <div className="glass p-3"><p className="muted text-xs">Sellers tracked</p><p className="mt-1 text-2xl font-bold">{data.sellers.length}</p></div>
        <div className="glass p-3"><p className="muted text-xs">Trades loaded</p><p className="mt-1 text-2xl font-bold">{data.trades.length}</p></div>
        <div className="glass p-3"><p className="muted text-xs">Audit events</p><p className="mt-1 text-2xl font-bold">{data.auditLogs.length}</p></div>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="font-semibold">Listing approval queue</h3>
          <span className="muted text-xs">{pendingListings.length} pending · {data.listings.length} loaded</span>
        </div>
        <div className="space-y-2">
          {pendingListings.length === 0 ? <p className="muted rounded-xl bg-white/[.03] p-4 text-sm">No listings awaiting review.</p> : pendingListings.map(row => {
            const sellerVerified = data.sellers.some(seller => seller.seller_id === row.seller_id && seller.verification.status === 'verified')
            return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[.03] p-3" key={row.id}>
              <div className="min-w-0 text-sm">
                <p className="font-semibold">{row.product || row.category || 'Produce'}</p>
                <p className="muted text-xs">{row.location || 'Kenya'} · {row.price ?? '—'} KES · {row.quantity ?? '—'} kg</p>
                <p className="muted text-xs">Seller: {row.seller_profile_name || 'Unknown'} · <span className="gold">{row.seller_phone || 'No phone on file'}</span></p>
                <p className="mt-1 text-xs">Seller verification: <span className={sellerVerified ? 'text-[#68ff91]' : 'text-[#ffcc61]'}>{sellerVerified ? 'Verified' : 'Not verified — verify seller first'}</span></p>
              </div>
              {data.permissions.canModerateListings && <div className="flex gap-2">
                <button className="min-h-10 rounded-lg bg-[#68ff91]/10 px-3 text-xs text-[#68ff91]" disabled={!!busy || !sellerVerified} onClick={() => moderateListing(row, 'active')}>Approve</button>
                <button className="min-h-10 rounded-lg bg-[#ff6262]/10 px-3 text-xs text-[#ff7777]" disabled={!!busy} onClick={() => moderateListing(row, 'inactive')}>Reject</button>
              </div>}
            </div>
          })}
        </div>
      </section>

      <section>
        <h3 className="mb-3 font-semibold">Seller verification</h3>
        <div className="space-y-2">
          {data.sellers.length === 0 ? <p className="muted rounded-xl bg-white/[.03] p-4 text-sm">No seller accounts are currently linked to listings.</p> : data.sellers.map(seller =>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[.03] p-3" key={seller.seller_id}>
              <div className="min-w-0 text-sm">
                <p className="font-semibold">{seller.name}</p>
                <p className="muted text-xs">{seller.phone || 'No phone on file'} · {seller.seller_id}</p>
                <p className="mt-1 text-xs gold">Verification: {seller.verification.status}</p>
              </div>
              {data.permissions.canVerifySellers && <div className="flex gap-2">
                <button className="min-h-10 rounded-lg bg-[#68ff91]/10 px-3 text-xs text-[#68ff91]" disabled={!!busy} onClick={() => reviewSeller(seller, 'verified')}>Verify</button>
                <button className="min-h-10 rounded-lg bg-[#ff6262]/10 px-3 text-xs text-[#ff7777]" disabled={!!busy} onClick={() => reviewSeller(seller, 'rejected')}>Reject</button>
              </div>}
            </div>
          )}
        </div>
      </section>

      {data.permissions.canManageRoles && <section className="rounded-xl border border-[#ffd60a]/20 p-4">
        <h3 className="font-semibold">Privileged role management</h3>
        <p className="muted mt-1 text-xs">Only active admins can grant or revoke staff permissions. Use the exact Supabase Auth user UUID.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-[1fr_190px_auto]">
          <input className="field min-h-11" value={targetUserId} onChange={event => setTargetUserId(event.target.value)} placeholder="Target user UUID" aria-label="Target user UUID"/>
          <select className="field min-h-11" value={targetRole} onChange={event => setTargetRole(event.target.value)} aria-label="Staff role">
            {staffRoles.map(role => <option key={role} value={role}>{role}</option>)}
          </select>
          <button className="gold-btn min-h-11 px-4" disabled={!!busy} onClick={() => changeRole(targetUserId, targetRole, 'grant_role')}>Grant role</button>
        </div>
        <div className="mt-4 space-y-2">
          {data.roleAssignments.map(item => <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[.03] p-3 text-xs" key={item.user_id + item.role}>
            <span>{item.role} · {item.user_id}</span>
            <button className="text-[#ff7777] underline" disabled={!!busy} onClick={() => changeRole(item.user_id, item.role, 'revoke_role')}>Revoke</button>
          </div>)}
        </div>
      </section>}

      <section>
        <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Immutable governance audit</h3><span className="muted text-xs">Latest {data.auditLogs.length}</span></div>
        <div className="space-y-2">
          {data.auditLogs.length === 0 ? <p className="muted rounded-xl bg-white/[.03] p-4 text-sm">No governance events recorded yet.</p> : data.auditLogs.map(event =>
            <div className="rounded-xl bg-white/[.03] p-3 text-xs" key={event.id}>
              <div className="flex flex-wrap justify-between gap-2"><span className="font-semibold gold">{event.action}</span><time className="muted">{new Date(event.created_at).toLocaleString()}</time></div>
              <p className="muted mt-1">{event.target_type} · {event.target_id || '—'} · actor {event.actor_id}</p>
            </div>
          )}
        </div>
      </section>

      <section>
        <h3 className="mb-3 font-semibold">Trade activity</h3>
        {data.trades.length ? <div className="space-y-2">{data.trades.slice(0, 20).map((trade, index) =>
          <div className="flex justify-between rounded-xl bg-white/[.03] p-3 text-sm" key={String(trade.id || index)}>
            <span>{String(trade.type || 'Trade')} · {String(trade.kg || '—')} kg</span>
            <span className="gold">{String(trade.status || 'Recorded')}</span>
          </div>
        )}</div> : <p className="muted text-sm">No trade records loaded.</p>}
      </section>
    </div>
  </section>
}
