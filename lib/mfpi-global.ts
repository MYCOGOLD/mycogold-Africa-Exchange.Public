export const MFPI_BASE_VALUE = 99.06654

export type PriceObservation = {
  priceKes: number
  quantity: number
}

export type BasketItem = {
  weight: number
  observedPriceKes: number | null
  basePriceKes: number | null
}

export type IndexPublication = {
  value: number | null
  coverage: number
  status: 'UNPUBLISHED' | 'LOW_CONFIDENCE' | 'PUBLISHED'
}

export function quantityWeightedMedian(items: PriceObservation[]): number | null {
  if (!items.length) return null
  if (items.some(x => !Number.isFinite(x.priceKes) || x.priceKes <= 0 ||
    !Number.isFinite(x.quantity) || x.quantity <= 0)) return null

  const sorted = [...items].sort((a, b) => a.priceKes - b.priceKes)
  const total = sorted.reduce((sum, item) => sum + item.quantity, 0)
  let cumulative = 0
  for (const item of sorted) {
    cumulative += item.quantity
    if (cumulative >= total / 2) return item.priceKes
  }
  return null
}

export function computeBasketIndex(
  basket: BasketItem[],
  minimumCoverage = 0.6,
  minimumCommodities = 3,
): IndexPublication {
  if (!basket.length || basket.some(x => !Number.isFinite(x.weight) || x.weight <= 0)) {
    return { value: null, coverage: 0, status: 'UNPUBLISHED' }
  }

  const totalWeight = basket.reduce((sum, item) => sum + item.weight, 0)
  const eligible = basket.filter(item =>
    item.observedPriceKes !== null &&
    item.basePriceKes !== null &&
    Number.isFinite(item.observedPriceKes) &&
    Number.isFinite(item.basePriceKes) &&
    item.observedPriceKes > 0 &&
    item.basePriceKes > 0
  )
  const coverage = eligible.reduce((sum, item) => sum + item.weight, 0) / totalWeight
  if (!eligible.length) return { value: null, coverage, status: 'UNPUBLISHED' }

  const weightedRelative = eligible.reduce(
    (sum, item) => sum + item.weight * (MFPI_BASE_VALUE * item.observedPriceKes! / item.basePriceKes!),
    0,
  ) / eligible.reduce((sum, item) => sum + item.weight, 0)

  if (coverage < minimumCoverage || eligible.length < minimumCommodities) {
    return { value: null, coverage, status: 'LOW_CONFIDENCE' }
  }
  return { value: weightedRelative, coverage, status: 'PUBLISHED' }
}
