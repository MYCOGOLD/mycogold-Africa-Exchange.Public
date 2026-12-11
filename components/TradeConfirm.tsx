'use client'

import { useEffect, useState } from 'react'
import { ShoppingCart } from 'lucide-react'
import { createClient } from '../lib/supabase'

export function TradeConfirm({
  listingId,
  price,
  kg,
}: {
  listingId: string
  price: number
  kg: number
}) {
  const [quantity, setQuantity] = useState('1')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const available = Number(kg)
  const unitPrice = Number(price)
  const requested = Number(quantity)
  const valid = Number.isFinite(requested) && requested > 0 && requested <= available
  const total = valid && Number.isFinite(unitPrice) ? requested * unitPrice : 0

  useEffect(() => {
    let active = true
    async function restoreRequest() {
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!active || !user) return
        setUserId(user.id)
        const key = `mycogold-order-request:${listingId}`
        const raw = localStorage.getItem(key)
        if (!raw) return
        const saved = JSON.parse(raw) as { ownerId?: string; quantity?: string; orderId?: string }
        if (typeof saved.quantity === 'string' && Number(saved.quantity) > 0) setQuantity(saved.quantity)
        if (saved.ownerId !== user.id || typeof saved.orderId !== 'string') return
        const { data } = await supabase.from('orders').select('id,status').eq('id', saved.orderId).eq('buyer_id', user.id).maybeSingle()
        if (!active) return
        if (data?.status === 'requested') {
          setPendingOrderId(data.id)
          setMessage('Your previous request is still saved. Track it from Dashboard → My Orders.')
        } else {
          localStorage.setItem(key, JSON.stringify({ quantity: saved.quantity || '1' }))
        }
      } catch {
        // A malformed local draft must never block the order request form.
      }
    }
    void restoreRequest()
    return () => { active = false }
  }, [listingId])

  async function requestOrder() {
    if (!valid) {
      setMessage('Enter a quantity greater than zero and no more than the available amount.')
      return
    }

    setLoading(true)
    setMessage('')
    try {
      const supabase = createClient()
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (authError || !user) {
        setMessage('Sign in before requesting an order.')
        return
      }

      let orderId = pendingOrderId
      if (!orderId) {
        const { data, error } = await supabase
          .from('orders')
          .insert({ listing_id: listingId, quantity: requested })
          .select('id')
          .single()

        if (error) throw error
        if (!data) throw new Error('The order could not be created.')
        orderId = data.id
        setPendingOrderId(orderId)
        localStorage.setItem(`mycogold-order-request:${listingId}`, JSON.stringify({ ownerId: user.id, quantity: String(requested), orderId }))
      }
      if (!orderId) throw new Error('The order could not be created.')

      setMessage('Order request saved. Find it later in Dashboard → My Orders. No payment has been taken; this is a non-binding interest request.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not submit the order request.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mt-4 w-full rounded-xl border border-[#ffd60a]/20 bg-[#ffd60a]/5 p-3">
      <div className="flex items-center gap-2 text-xs gold">
        <ShoppingCart size={14} /> Request an order
      </div>
      <div className="mt-3 flex items-center gap-2">
        <input
          className="field min-h-10 w-24"
          type="number"
          min="0.01"
          max={Number.isFinite(available) ? available : undefined}
          step="0.01"
          value={quantity}
          disabled={loading || Boolean(pendingOrderId)}
          onChange={(event) => { const next = event.target.value; setQuantity(next); localStorage.setItem(`mycogold-order-request:${listingId}`, JSON.stringify({ ownerId: userId, quantity: next })) }}
          aria-label="Requested quantity in kilograms"
        />
        <span className="text-xs muted">kg · Max {available} kg</span>
        <span className="ml-auto text-xs gold">
          {Number.isFinite(total) ? `KES ${total.toLocaleString()}` : '—'}
        </span>
      </div>
      <button
        type="button"
        className="gold-btn mt-3 min-h-10 w-full"
        disabled={loading || !valid || Boolean(pendingOrderId)}
        onClick={requestOrder}
      >
        {loading ? 'Sending request…' : pendingOrderId ? 'Request sent' : 'Request order'}
      </button>
      <p className="mt-2 text-[11px] muted">
        This records interest only. The app does not take payment or provide escrow.
      </p>
      {message && <p className="mt-2 text-xs gold" role="status">{message}</p>}
    </div>
  )
}
