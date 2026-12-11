'use client'

import { useEffect, useState } from 'react'
import { Coins } from 'lucide-react'
import { createClient } from '../lib/supabase'
import { parseMfpiSnapshot, type MfpiSnapshot } from '../lib/mfpi'

type MfpiState = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'ready'; row: MfpiSnapshot | null }

// Only consume the global aggregate written by the trusted database calculator.
const GLOBAL_MFPI_CATEGORY = 'ALL'
const MINIMUM_PUBLICATION_TRADES = 5

function nairobiTradeDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function MarketEconomicsBar() {
  const [mfpi, setMfpi] = useState<MfpiState>({ kind: 'loading' })
  const [userId, setUserId] = useState<string | null>(null)
  const [balance, setBalance] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    let latestRequest = 0
    let cleanup: () => void = () => {}

    try {
      const supabase = createClient()

      async function refresh(sessionUserId?: string | null) {
        const requestId = ++latestRequest
        const tradeDate = nairobiTradeDate(new Date())

        // MFPI must resolve independently from optional account/balance requests.
        try {
          const mfpiResult = await supabase
            .from('mfpi_daily')
            .select('trade_date,mfpi_value,status,total_verified_trades')
            .eq('category', GLOBAL_MFPI_CATEGORY)
            .eq('trade_date', tradeDate)
            .order('computed_at', { ascending: false })
            .limit(1)

          if (mfpiResult.error) throw mfpiResult.error
          if (!active || requestId !== latestRequest) return
          // An empty successful query is a resolved "no daily snapshot" state, not a spinner.
          setMfpi({ kind: 'ready', row: parseMfpiSnapshot(mfpiResult.data) })
        } catch {
          if (active && requestId === latestRequest) setMfpi({ kind: 'unavailable' })
        }

        try {
          const resolvedUserId = sessionUserId === undefined
            ? (await supabase.auth.getUser()).data.user?.id || null
            : sessionUserId

          if (!active || requestId !== latestRequest) return
          setUserId(resolvedUserId)

          if (!resolvedUserId) {
            setBalance(null)
            return
          }

          const { data, error } = await supabase
            .from('mcg_balances')
            .select('balance')
            .eq('user_id', resolvedUserId)
            .maybeSingle()

          if (active && requestId === latestRequest) setBalance(error ? null : Number(data?.balance ?? 0))
        } catch {
          if (active && requestId === latestRequest) {
            setUserId(null)
            setBalance(null)
          }
        }
      }

      void refresh()
      const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
        void refresh(session?.user.id || null)
      })
      const handleRefresh = () => { void refresh() }
      window.addEventListener('focus', handleRefresh)
      window.addEventListener('mcg:updated', handleRefresh)

      cleanup = () => {
        authListener.subscription.unsubscribe()
        window.removeEventListener('focus', handleRefresh)
        window.removeEventListener('mcg:updated', handleRefresh)
      }
    } catch {
      setMfpi({ kind: 'unavailable' })
    }

    return () => {
      active = false
      latestRequest += 1
      cleanup()
    }
  }, [])

  const row = mfpi.kind === 'ready' ? mfpi.row : null
  const statusText =
    mfpi.kind === 'loading' ? 'MFPI · CONNECTING'
    : mfpi.kind === 'unavailable' ? 'MFPI · DATA SOURCE UNAVAILABLE'
    : !row ? 'MFPI · UNPUBLISHED · No daily snapshot yet'
    : row.status === 'PUBLISHED' && row.mfpi_value !== null
      ? `MFPI · ${row.mfpi_value.toLocaleString(undefined, { maximumFractionDigits: 5 })} · ${row.total_verified_trades} verified trades`
      : row.status === 'STALE' ? 'MFPI · STALE · Awaiting a fresh verified-trade calculation'
      : row.total_verified_trades === 0
        ? 'MFPI · UNPUBLISHED · No verified trades recorded today'
        : `MFPI · UNPUBLISHED · ${row.total_verified_trades}/${MINIMUM_PUBLICATION_TRADES} verified trades (minimum ${MINIMUM_PUBLICATION_TRADES})`

  return (
    <section className="border-b border-white/10 bg-black/90" aria-label="Verified market index and MCG balance">
      <div className="shell flex min-h-12 flex-wrap items-center justify-between gap-3 py-2">
        <p className="text-xs font-semibold tracking-wide" role="status">{statusText}</p>
        <a className="inline-flex min-h-9 items-center gap-2 rounded-md border border-white/15 px-3 text-sm hover:border-[#ffd60a]/60" href="/mcg-history">
          <Coins size={16} className="gold" aria-hidden="true" />
          {userId ? `${balance === null ? '—' : balance.toLocaleString()} MCG` : 'Sign in for MCG'}
        </a>
      </div>
    </section>
  )
}
