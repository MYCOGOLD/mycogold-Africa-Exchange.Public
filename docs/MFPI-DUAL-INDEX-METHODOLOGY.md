# MycoGold Fresh Produce Index (MFPI) — Dual Index Methodology

## Scope
Platform-wide index across participating MycoGold markets. Kenya/KES is the initial configured reference market; additional countries and currencies require verified FX observations. The index must not be described as pan-African or global coverage until the corresponding markets contribute eligible data.

## Two independent series
- **INDICATIVE**: active, seller-verified and listing-verified asking prices. Prices are converted to KES using an approved FX rate, normalized to a configured commodity unit, and freshness-adjusted. The primary commodity statistic is a quantity-weighted median.
- **VERIFIED**: completed trade evidence from `verified_trades`, requiring a non-empty settlement reference, positive verified quantity and price, and a verified timestamp. This is not inferred from listings or order matches alone.

## Base and aggregation
The selected base level is **99.06654**. Each commodity is normalized independently:

`commodity_index = 99.06654 * observed_price_kes / base_price_kes`

The composite is the basket-weighted mean of eligible commodity indices, renormalized over eligible basket weight. Publication requires at least 60% basket-weight coverage and at least three contributing commodities. Verified publication additionally requires at least five trades, three distinct buyers and three distinct sellers. Indicative publication requires at least three eligible listings.

The initial six-commodity basket has equal weights: mushrooms, potatoes, tomatoes, onions, kales and cabbage. Basket weights are methodology defaults and should be reviewed against reliable market expenditure/volume data before public institutional use.

## Baseline integrity
Commodity base prices are intentionally NULL on first deployment. They must be approved and populated from a documented base-period dataset before either composite can publish. The existing legacy pooled KES 52 reference is not reused as a baseline for unlike commodities. No synthetic index value is generated to fill missing data.

## Units, currencies and geography
Listings and verified trades have explicit country, currency and unit columns. Existing rows have no inferred unit and therefore do not qualify until their unit is confirmed. FX rates are expressed as KES per one unit of currency and must be marked verified. KES=1 is the initial reference. New countries must have verified FX and compatible unit/grade mapping.

## Freshness
The indicative series uses the commodity-specific `lambda_per_day` and exponential decay `price * exp(-lambda * age_days)`. Initial coefficients are provisional (mushroom 0.18, tomato 0.08; others 0.10) and must not be called calibrated without empirical shelf-life/price-decay evidence.

## Publication statuses
- UNPUBLISHED: no eligible observations or no configured baselines.
- LOW_CONFIDENCE: evidence or basket coverage below the configured threshold.
- PUBLISHED: all minimum coverage and sample rules pass.
- STALE: reserved for a future freshness monitor; not automatically assigned by this first migration.

## Operational controls
The database owns calculation and publication. Client roles receive read-only access to published snapshots and methodology. Calculation functions live in the non-exposed `private` schema and are executable by `service_role` only. Listing and verified-trade statement triggers refresh the current Nairobi reporting date; pg_cron runs the daily refresh at 00:10 Africa/Nairobi (21:10 UTC).

## Known launch blockers
1. Approve and populate commodity base prices from a documented base-period sample.
2. Confirm unit/grade normalization for every eligible listing and trade.
3. Add verified FX rates before including non-KES markets.
4. Connect the verified-trade producer to completed payment/settlement evidence.
5. Validate thresholds and basket weights against pilot-market data before external publication.
