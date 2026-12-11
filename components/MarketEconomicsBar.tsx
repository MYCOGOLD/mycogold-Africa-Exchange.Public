'use client'

import { useEffect, useState } from 'react'
import { Coins } from 'lucide-react'
import { createClient } from '../lib/supabase'

type IndexStatus = 'UNPUBLISHED' | 'LOW_CONFIDENCE' | 'PUBLISHED' | 'STALE'
type IndexRow = {
  index_type: 'INDICATIVE' | 'VERIFIED'
  snapshot_date: string
  index_value: number | null
  status: IndexStatus
  observation_count: number
  basket_coverage: number
  contributing_commodities: number
  computed_at: string
}
type IndexState = {
  indicative: IndexRow | null
  verified: IndexRow | null
  unavailable: boolean
}

const EMPTY: IndexState = { indicative: null, verified: null, unavailable: false }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseRow(value: unknown): IndexRow | null {
  if (!isRecord(value)) return null
  const status = value.status
  const indexType = value.index_type
  if (indexType !== 'INDICATIVE' && indexType !== 'VERIFIED') return null
  if (status !== 'UNPUBLISHED' && status !== 'LOW_CONFIDENCE' && status !== 'PUBLISHED' && status !== 'STALE') return null
  if (typeof value.snapshot_date !== 'string') return null
  const numeric = (input: unknown) => Number.isFinite(Number(input)) ? Number(input) : 0
  const indexValue = value.index_value === null || value.index_value === undefined ? null : Number(value.index_value)
  return {
    index_type: indexType,
    snapshot_date: value.snapshot_date,
    index_value: indexValue !== null && Number.isFinite(indexValue) ? indexValue : null,
    status,
    observation_count: numeric(value.observation_count),
    basket_coverage: numeric(value.basket_coverage),
    contributing_commodities: numeric(value.contributing_commodities),
    computed_at: typeof value.computed_at === 'string' ? value.computed_at : '',
  }
}

function label(row: IndexRow | null, unavailable: boolean, kind: 'INDICATIVE' | 'VERIFIED') {
  const prefix = kind === 'INDICATIVE' ? 'GLOBAL INDICATIVE' : 'VERIFIED MARKET'
  if (unavailable) return `MFPI ${prefix} · DATA UNAVAILABLE`
  if (!row || row.status === 'UNPUBLISHED') return `MFPI ${prefix} · UNPUBLISHED`
  if (row.status === 'LOW_CONFIDENCE') return `MFPI ${prefix} · INSUFFICIENT EVIDENCE`
  if (row.status === 'STALE') return `MFPI ${prefix} · STALE`
  return `MFPI ${prefix} · ${Number(row.index_value).toFixed(5)}`
}

export function MarketEconomicsBar() {
  // Render an honest zero-data state immediately; never leave the homepage stuck on "loading".
  const [indices, setIndices] = useState<IndexState>(EMPTY)
  const [userId, setUserId] = useState<string | null>(null)
  const [balance, setBalance] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    let cleanup = () => {}

    try {
      const supabase = createClient()

      async function refresh(sessionUserId?: string | null) {
        const [userResult, indicativeResult, verifiedResult] = await Promise.all([
          sessionUserId === undefined
            ? supabase.auth.getUser().then(({ data }) => data.user?.id || null)
            : Promise.resolve(sessionUserId),
          supabase.from('mfpi_global_daily')
            .select('index_type,snapshot_date,index_value,status,observation_count,basket_coverage,contributing_commodities,computed_at')
            .eq('index_type', 'INDICATIVE')
            .order('snapshot_date', { ascending: false })
            .order('computed_at', { ascending: false })
            .limit(1),
          supabase.from('mfpi_global_daily')
            .select('index_type,snapshot_date,index_value,status,observation_count,basket_coverage,contributing_commodities,computed_at')
            .eq('index_type', 'VERIFIED')
            .order('snapshot_date', { ascending: false })
            .order('computed_at', { ascending: false })
            .limit(1),
        ])
        if (!active) return

        setUserId(userResult)
        setIndices({
          indicative: indicativeResult.error ? null : parseRow(indicativeResult.data?.[0]),
          verified: verifiedResult.error ? null : parseRow(verifiedResult.data?.[0]),
          unavailable: Boolean(indicativeResult.error || verifiedResult.error),
        })

        if (!userResult) {
          setBalance(null)
          return
        }
        const { data, error } = await supabase
          .from('mcg_balances')
          .select('balance')
          .eq('user_id', userResult)
          .maybeSingle()
        if (active) setBalance(error ? null : Number(data?.balance ?? 0))
      }

      void refresh()
      const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
        void refresh(session?.user.id || null)
      })
      const handleRefresh = () => { void refresh() }
      window.addEventListener('focus', handleRefresh)
      window.addEventListener('mfpi:refresh', handleRefresh)
      cleanup = () => {
        authListener.subscription.unsubscribe()
        window.removeEventListener('focus', handleRefresh)
        window.removeEventListener('mfpi:refresh', handleRefresh)
      }
    } catch {
      setIndices({ ...EMPTY, unavailable: true })
    }

    return () => {
      active = false
      cleanup()
    }
  }, [])

  return (
    <section className="border-b border-white/10 bg-black/90" aria-label="MycoGold market indices and MCG balance">
      <div className="shell flex flex-wrap items-center justify-between gap-3 py-2">
        <div className="min-w-0 space-y-1" aria-live="polite">
          <p className="text-xs font-semibold tracking-wide text-[#ffd60a]" role="status">
            {label(indices.indicative, indices.unavailable, 'INDICATIVE')}
            {indices.indicative?.status === 'PUBLISHED' && indices.indicative.index_value !== null
              ? ` · ${indices.indicative.observation_count} listings`
              : ''}
          </p>
          <p className="text-xs font-semibold tracking-wide text-white/75">
            {label(indices.verified, indices.unavailable, 'VERIFIED')}
            {indices.verified?.status === 'PUBLISHED' && indices.verified.index_value !== null
              ? ` · ${indices.verified.observation_count} settled trades`
              : ''}
          </p>
          <p className="text-[10px] text-white/45">
            Asking-price intelligence is separate from completed, settlement-referenced transactions.
          </p>
        </div>
        <a className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md border border-white/15 px-3 text-sm hover:border-[#ffd60a]/60" href="/mcg-history">
          <Coins size={16} className="text-[#ffd60a]" aria-hidden="true" />
          {userId ? `${balance === null ? '—' : balance.toLocaleString()} MCG` : 'Sign in for MCG'}
        </a>
      </div>
    </section>
  )
}
