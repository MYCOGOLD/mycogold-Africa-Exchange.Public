# MFPI — MycoGold Fresh Produce Index

## Phase 0 definition

MFPI is MycoGold Africa Exchange's pilot, verified-transaction price indicator. It is not an official Kenyan CPI, a government statistic, a spot quote, or a prediction.

Only server-verified completed trades in `public.verified_trades` are eligible. Seller asking prices, pending order requests, trust scores, MCG rewards and demo data are excluded.

## Current pilot calculation

For eligible trades (i=1...n):

`P_w = SUM(verified_price_kes × verified_kg) / SUM(verified_kg)`

`MFPI = 99.06654 + ((P_w - 52) / 52 × 100)`

- Base weighted price: KES 52/kg
- Base index: 99.06654
- Weight: verified kilograms only
- Publication floor: at least 5 valid verified trades
- Trading-day boundary: Africa/Nairobi
- Global snapshot category: `ALL`

At the baseline price of KES 52/kg, MFPI is 99.06654. At KES 104/kg, the formula returns 199.06654.

## State contract

- `PUBLISHED`: at least five valid verified trades and a finite calculated index.
- `UNPUBLISHED`: fewer than five valid trades. With zero trades, `mfpi_value` is NULL and `total_verified_trades` is 0. NULL is not the number zero.
- `STALE`: a previously computed value is not current and must not be presented as a fresh tick.
- No row: no daily snapshot exists yet. The UI must resolve to an explicit no-snapshot message, never remain in a loading state.
- Query error: show unavailable and provide a retry path; do not manufacture a value.

## Computation and integrity

The database function `public.compute_mfpi_daily()` is the authoritative calculator. It writes both category snapshots and the global `ALL` snapshot, including an explicit zero-trade row. A database trigger recomputes after verified-trade inserts. Browser clients have SELECT-only access to aggregate snapshots; privileged writes remain server-side.

The TypeScript implementation in `lib/mfpi.ts` mirrors the calculation for deterministic tests and diagnostics. It is not a client-side authority for publishing the index.

## Known methodology limitation

The current global pilot formula uses one volume-weighted KES/kg average across unlike produce categories. Changes in the mix of products can therefore move the aggregate even when individual commodity prices do not change. This is acceptable only as a clearly labelled pilot proxy.

A statistically stronger MFPI v2 should use a fixed, versioned basket of commodities, a base-period price for each commodity, transparent basket weights, minimum sample/coverage rules, outlier policy, and reproducible revision history. Do not introduce those weights until real reference-price data and governance approval exist.
