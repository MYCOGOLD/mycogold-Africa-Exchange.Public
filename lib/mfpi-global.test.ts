import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { computeBasketIndex, MFPI_BASE_VALUE, quantityWeightedMedian } from './mfpi-global'

describe('MFPI dual-index quantitative methodology', () => {
  it('uses a quantity-weighted median rather than a simple mean', () => {
    assert.equal(quantityWeightedMedian([
      { priceKes: 10, quantity: 80 },
      { priceKes: 20, quantity: 10 },
      { priceKes: 30, quantity: 10 },
    ]), 10)
  })

  it('rejects invalid prices and quantities', () => {
    assert.equal(quantityWeightedMedian([{ priceKes: 0, quantity: 2 }]), null)
    assert.equal(quantityWeightedMedian([{ priceKes: 5, quantity: -1 }]), null)
  })

  it('returns the selected base level when all commodity prices equal base prices', () => {
    const result = computeBasketIndex([
      { weight: 1/3, observedPriceKes: 50, basePriceKes: 50 },
      { weight: 1/3, observedPriceKes: 100, basePriceKes: 100 },
      { weight: 1/3, observedPriceKes: 25, basePriceKes: 25 },
    ])
    assert.equal(result.status, 'PUBLISHED')
    assert.ok(Math.abs(result.value! - MFPI_BASE_VALUE) < 1e-8)
  })

  it('does not publish when there is no baseline evidence', () => {
    const result = computeBasketIndex([
      { weight: 0.5, observedPriceKes: 50, basePriceKes: null },
      { weight: 0.5, observedPriceKes: 100, basePriceKes: null },
    ])
    assert.equal(result.value, null)
    assert.equal(result.status, 'UNPUBLISHED')
  })

  it('does not publish when basket coverage is too low', () => {
    const result = computeBasketIndex([
      { weight: 0.5, observedPriceKes: 50, basePriceKes: 50 },
      { weight: 0.5, observedPriceKes: null, basePriceKes: 50 },
    ])
    assert.equal(result.status, 'LOW_CONFIDENCE')
    assert.equal(result.value, null)
  })
})
