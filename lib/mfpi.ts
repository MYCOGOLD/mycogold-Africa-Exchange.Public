/**
 * MFPI — MycoGold Fresh Produce Index (pilot methodology).
 *
 * This is a transaction-price index proxy, not an official national CPI.
 * Only server-verified completed trades are eligible. Seller asking prices,
 * trust scores, MCG rewards and unverified orders must never enter this input.
 *
 * Baseline: KES 52/kg maps to index 99.06654.
 * Volume weighting uses verified kilograms only:
 *   P_w = SUM(verified_price_kes * verified_kg) / SUM(verified_kg)
 *   MFPI = 99.06654 + ((P_w - 52) / 52 * 100)
 *
 * Publication is a separate governance decision: at least 5 valid verified
 * trades are required. The calculation helper itself remains useful for
 * deterministic tests and internal diagnostics below that threshold.
 *
 * Important limitation: one global KES/kg average across unlike commodities
 * is a pilot proxy and can move when the product mix changes. A statistically
 * stronger future release needs a fixed, versioned commodity basket, per-item
 * reference prices and published basket weights.
 */
export const BASE_MFPI = 99.06654;
export const BASE_WEIGHTED_PRICE = 52.00;
export const MIN_VERIFIED_TRADES_TO_PUBLISH = 5;

export type ConfirmedTradeInput = {
  price_KES: number;
  kg: number;
};

export type MfpiCalculation = {
  weighted_price_kes: number;
  total_verified_kg: number;
  total_verified_trades: number;
  mfpi: number;
};

export function weightedPriceKes(trades: ConfirmedTradeInput[]): number | null {
  if (!Array.isArray(trades) || trades.length === 0) return null;

  let totalKg = 0;
  let weightedSum = 0;

  // Kahan compensated summation limits floating-point drift on larger ledgers.
  let kgCompensation = 0;
  let valueCompensation = 0;

  for (const trade of trades) {
    if (!trade || !Number.isFinite(trade.price_KES) || !Number.isFinite(trade.kg)) return null;
    if (trade.price_KES <= 0 || trade.kg <= 0) return null;

    const lineValue = trade.price_KES * trade.kg;
    if (!Number.isFinite(lineValue)) return null;

    const adjustedKg = trade.kg - kgCompensation;
    const nextKg = totalKg + adjustedKg;
    kgCompensation = (nextKg - totalKg) - adjustedKg;
    totalKg = nextKg;

    const adjustedValue = lineValue - valueCompensation;
    const nextValue = weightedSum + adjustedValue;
    valueCompensation = (nextValue - weightedSum) - adjustedValue;
    weightedSum = nextValue;

    if (!Number.isFinite(totalKg) || !Number.isFinite(weightedSum)) return null;
  }

  if (totalKg <= 0) return null;
  const result = weightedSum / totalKg;
  return Number.isFinite(result) && result > 0 ? result : null;
}

export function mfpiFromWeightedPrice(weightedPrice: number): number | null {
  if (!Number.isFinite(weightedPrice) || weightedPrice <= 0) return null;
  const value = BASE_MFPI + ((weightedPrice - BASE_WEIGHTED_PRICE) / BASE_WEIGHTED_PRICE * 100);
  return Number.isFinite(value) ? value : null;
}

export function mfpiFromConfirmedTrades(trades: ConfirmedTradeInput[]): MfpiCalculation | null {
  if (!Array.isArray(trades) || trades.length === 0) return null;

  const weightedPrice = weightedPriceKes(trades);
  if (weightedPrice === null) return null;

  const mfpi = mfpiFromWeightedPrice(weightedPrice);
  if (mfpi === null) return null;

  const totalKg = trades.reduce((sum, trade) => sum + trade.kg, 0);
  if (!Number.isFinite(totalKg) || totalKg <= 0) return null;

  return {
    weighted_price_kes: weightedPrice,
    total_verified_kg: totalKg,
    total_verified_trades: trades.length,
    mfpi,
  };
}

export function isMfpiPublishable(tradeCount: number): boolean {
  return Number.isInteger(tradeCount) && tradeCount >= MIN_VERIFIED_TRADES_TO_PUBLISH;
}

export type MfpiSnapshotStatus = 'UNPUBLISHED' | 'PUBLISHED' | 'STALE';
export type MfpiSnapshot = {
  trade_date: string;
  mfpi_value: number | null;
  status: MfpiSnapshotStatus;
  total_verified_trades: number;
};

/** Parse a trusted daily aggregate row without treating zero trades as an invalid index. */
export function parseMfpiSnapshot(data: unknown): MfpiSnapshot | null {
  if (!Array.isArray(data) || data.length === 0) return null;
  const item: unknown = data[0];
  if (typeof item !== 'object' || item === null) return null;
  const row = item as Record<string, unknown>;
  const { trade_date, mfpi_value, status, total_verified_trades } = row;
  if (typeof trade_date !== 'string') return null;
  if (status !== 'UNPUBLISHED' && status !== 'PUBLISHED' && status !== 'STALE') return null;
  if (typeof total_verified_trades !== 'number' || !Number.isInteger(total_verified_trades) || total_verified_trades < 0) return null;

  const index = mfpi_value === null || mfpi_value === undefined ? null : Number(mfpi_value);
  if (index !== null && !Number.isFinite(index)) return null;
  if (status === 'PUBLISHED' && (index === null || !isMfpiPublishable(total_verified_trades))) return null;
  if (status === 'UNPUBLISHED' && total_verified_trades === 0 && index !== null) return null;

  return { trade_date, mfpi_value: index, status, total_verified_trades };
}
