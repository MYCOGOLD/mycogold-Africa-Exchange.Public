import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  weightedPriceKes,
  mfpiFromWeightedPrice,
  mfpiFromConfirmedTrades,
  isMfpiPublishable,
  BASE_MFPI,
  MIN_VERIFIED_TRADES_TO_PUBLISH,
  parseMfpiSnapshot,
} from './mfpi';

describe('MFPI pilot calculation', () => {
  it('calculates a quantity-weighted price, not a simple average', () => {
    // (100*10 + 50*30) / 40 = 62.5
    assert.equal(weightedPriceKes([
      { price_KES: 100, kg: 10 },
      { price_KES: 50, kg: 30 },
    ]), 62.5);
  });

  it('maps the baseline price to the baseline index', () => {
    assert.equal(mfpiFromWeightedPrice(52), BASE_MFPI);
  });

  it('applies the existing linear index formula exactly', () => {
    // 104 is 100% above the 52 KES/kg baseline.
    assert.ok(Math.abs((mfpiFromWeightedPrice(104) ?? 0) - 199.06654) < 1e-8);
  });

  it('returns null for empty, zero, negative, non-finite or overflow inputs', () => {
    assert.equal(weightedPriceKes([]), null);
    assert.equal(weightedPriceKes([{ price_KES: 100, kg: 0 }]), null);
    assert.equal(weightedPriceKes([{ price_KES: -1, kg: 2 }]), null);
    assert.equal(weightedPriceKes([{ price_KES: Number.NaN, kg: 10 }]), null);
    assert.equal(weightedPriceKes([{ price_KES: Number.MAX_VALUE, kg: 2 }]), null);
    assert.equal(mfpiFromConfirmedTrades([]), null);
    assert.equal(mfpiFromWeightedPrice(Number.POSITIVE_INFINITY), null);
  });

  it('does not confuse a zero trade count with a zero index', () => {
    assert.equal(isMfpiPublishable(0), false);
    assert.equal(isMfpiPublishable(MIN_VERIFIED_TRADES_TO_PUBLISH - 1), false);
    assert.equal(isMfpiPublishable(MIN_VERIFIED_TRADES_TO_PUBLISH), true);
  });

  it('accepts an explicit zero-trade unpublished snapshot without inventing a zero index', () => {\n    assert.deepEqual(parseMfpiSnapshot([{ trade_date: '2026-12-11', mfpi_value: null, status: 'UNPUBLISHED', total_verified_trades: 0 }]), { trade_date: '2026-12-11', mfpi_value: null, status: 'UNPUBLISHED', total_verified_trades: 0 });\n    assert.equal(parseMfpiSnapshot([]), null);\n    assert.equal(parseMfpiSnapshot([{ trade_date: '2026-12-11', mfpi_value: 0, status: 'PUBLISHED', total_verified_trades: 0 }]), null);\n  });\n\n  it('returns auditable volume and trade-count metadata', () => {
    const result = mfpiFromConfirmedTrades([
      { price_KES: 52, kg: 4 },
      { price_KES: 52, kg: 6 },
    ]);
    assert.deepEqual(result, {
      weighted_price_kes: 52,
      total_verified_kg: 10,
      total_verified_trades: 2,
      mfpi: BASE_MFPI,
    });
  });
});
