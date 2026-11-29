# MycoGold Africa — MFPI and MCG Publication Standard

**Status:** Proposed public methodology and governance standard  
**Version:** 1.0-draft  
**Date:** 29 November 2026

This document defines what MycoGold may publish now, what requires verified data, and what must remain disabled until governance and testing are complete. It is a methodology proposal, not a claim that an index or financial product is already live.

## 1. MFPI — MycoGold Fresh Produce Index

### Definition and purpose

The **MycoGold Fresh Produce Index (MFPI)** is a proposed transaction-based benchmark designed to measure price movements in a defined basket of fresh produce traded through eligible Kenyan markets.

MFPI is market information. It is not a seller's asking-price average, a forecast, a guaranteed future price, a security, a derivative, an investment product or a price guarantee.

### Data hierarchy

Keep these data classes separate:

1. **Seller asking price:** price requested in a listing. Useful for discovery; excluded from MFPI.
2. **Hub/market quote:** observed quote, not proof of a completed sale. May be published separately; excluded from MFPI.
3. **Verified completed trade:** server-authoritative transaction with verified price, quantity, product, grade, unit, market, timestamp and evidence. This is the eligible MFPI input.
4. **External official observation:** third-party bulletin or dataset. Publish separately with source, licence and date; do not blend into MFPI unless a future methodology version explicitly permits it.

Client-submitted price, quantity, seller identity, trust score or browser state is not authoritative evidence.

### Index structure

Publish commodity sub-indices first (for example tomato, onion, potato, cabbage and mushroom), each with canonical product/variety and grade definitions. Publish market/location sub-indices only when sample coverage is sufficient. Publish a headline Kenya basket index only after a stable basket and fixed weights have been approved.

Do not calculate one raw average across unrelated products. KES/kg tomatoes cannot be directly averaged with mushrooms priced per punnet or leafy vegetables priced per bunch.

### Required trade data

Each eligible trade must include:
- immutable trade ID and source order references;
- completion/verification status and verification evidence;
- commodity code, variety and grade;
- market/hub/location code;
- canonical unit and measured net quantity;
- unit price and total consideration in KES;
- completed timestamp in UTC and Nairobi business date;
- restricted internal buyer/seller references;
- evidence reference and verification-policy version;
- correction, reversal and dispute state.

Normalize to **KES per net kilogram** only where measured net weight is known and comparable. Packaged produce without verified net weight requires a separate package-specific series.

### Proposed calculation

**Base level:** 100.00 at an approved base period.

For commodity cell i, calculate its quantity-weighted mean unit price:

P(i,t) = sum(price_per_kg × verified_kg) / sum(verified_kg)

For each commodity cell, calculate its price relative:

R(i,t) = P(i,t) / P(i,0)

The headline basket uses fixed base-period weights:

MFPI(t) = 100 × sum(w(i,0) × R(i,t))

The weights sum to 1 and are derived from documented base-period expenditure/value shares or another approved economic weighting policy. They are not invented or adjusted to make the index look attractive. This Laspeyres-style approach aggregates relative price movements rather than averaging incompatible commodity prices.

### Base period and rebalancing

Build the base period from a documented pilot window with adequate verified transaction coverage. Publish the start/end dates, eligible trade count, verified quantity, commodity coverage and weight derivation. Set the base level to 100 only after review. Freeze weights for a defined methodology period. Reweighting or rebasing creates a new methodology version and a documented historical link; never reset silently.

The pilot duration and basket weights remain to be approved after observing real transaction coverage.

### Eligibility and publication gates

Approve numerical thresholds in advance for minimum completed trades, independent counterparties, verified quantity, commodity/location coverage, stale-data age, outlier review, duplicate/reversed/disputed/cancelled trades.

A possible pilot starting point is at least 5 eligible trades from at least 3 distinct sellers and 3 distinct buyers per commodity/market/day, plus a commodity-specific minimum quantity. This is only a proposal, not an adopted rule; validate it against real liquidity before publication.

If a cell fails its gate, mark it **INSUFFICIENT DATA**. If the headline basket fails coverage, mark MFPI **UNPUBLISHED**. Never fill gaps with synthetic ticks, seller listings or model forecasts. Version and publish all thresholds before using them.

### Publication and correction

Recommended initial cadence: one daily snapshot for the Nairobi business date after verification and reconciliation cut-off. Each immutable snapshot includes index value and change, status, methodology version, base period, as-of and publication times, trade count, verified quantity, commodity/location coverage and quality summary.

Corrections create a superseding snapshot with an explanation and audit trail. Suggested statuses: PUBLISHED, INSUFFICIENT DATA, UNPUBLISHED and STALE.

### Current release status

The repository's preliminary MFPI helper uses a fixed weighted-price anchor. That is not sufficient to establish a properly weighted multi-commodity index and must not be treated as the approved headline calculation. The UI currently correctly displays MFPI as unpublished when there is no verified trade ledger. Keep it unpublished until the data contract, basket, thresholds, snapshot pipeline and independent checks are implemented and validated.

## 2. MCG — MycoGold Credits (provisional product definition)

### Naming

This standard proposes **MCG = MycoGold Credits** as the public-facing name for an internal platform reward/accounting unit. This is a proposed naming resolution, not evidence that a cryptocurrency or regulated financial instrument exists. The product owner must approve the name before changing legal terms or database identifiers. Keep legacy database names such as mcg_ledger stable until a separately reviewed migration is approved.

Use **MCG** consistently as the provisional public name. Treat MYCG as a legacy/alternate code requiring explicit naming and migration review. Do not use both names interchangeably in public copy.

### Meaning and limitations

Until separate legal and commercial approval:
- MCG is a non-cash platform reward/credit unit;
- it is recorded only for eligible, policy-defined platform actions;
- it is tracked in an auditable ledger;
- it is separate from KES balances, customer funds, seller proceeds and trade settlement;
- it is not automatically transferable, redeemable, withdrawable or convertible.

Do not describe MCG as cash, Kenyan shillings, a deposit, stored-value facility, e-money, cryptocurrency, investment, equity, profit share, guaranteed return, produce payment method or claim on MycoGold assets/revenue.

Any future transfer, redemption, KES conversion, payment use, external listing or investment claim requires separate legal, regulatory, tax, accounting, risk and product approval before implementation or promotion.

### Issuance policy

Every award must reference a named eligible source event and a versioned reward policy defining evidence, award formula, per-user/day/programme caps, exclusions, abuse controls, duplicate prevention, approval authority, effective dates, reversal rules and support/dispute process.

Do not award MCG merely because an order was created or a payment callback was received. The qualifying event must be explicit and verified. Rewards must never alter MFPI eligibility, price, quantity or weighting.

### Supply disclosure

A repository migration declares a total supply figure of **67,000,000 MCG** in a tokenomics view. This is a software-configured parameter in that migration. It does not prove the migration is deployed, that 67 million units have been minted or allocated, that units circulate, that MCG is backed by assets, or that holders can redeem or transfer it.

Do not advertise “67 million circulating”, “fully backed”, “fixed token supply” or a monetary valuation without independent live-database reconciliation and approved product/legal terms. Supply reporting must distinguish authorised cap, issued awards, reversals, outstanding ledger balance and unissued headroom.

### Ledger controls

- KES and MCG use separate asset-coded accounts and balanced journals.
- MCG balances derive from authoritative server-side ledger records, not client-submitted values.
- Issuance and reversal are idempotent by source-event key.
- Ledger records are append-only; corrections use explicit reversals.
- Posting is restricted to trusted server-side functions and least-privilege roles.
- Reconcile awards, reversals, user balances and programme supply on a schedule.
- Preserve actor, reason, source event, policy version and timestamps.
- No browser may mint, edit or directly increment an MCG balance.

The repository has a legacy mcg_ledger/mcg_balances rewards subsystem and a separately drafted double-entry ledger with MCG as an asset code. The new ledger migration is not proof of deployment or production validation. Do not silently merge or backfill the legacy subsystem.

## 3. MFPI and MCG are separate

MFPI is a market price statistic. MCG is a platform reward/accounting unit. They have no direct conversion, shared valuation or causal relationship.

- MCG issuance never changes MFPI.
- MFPI movements never automatically mint, burn or revalue MCG.
- Do not express MFPI points as MCG or MCG as a percentage of produce prices.
- If market activity later qualifies for rewards, MCG amounts remain governed by a separately approved reward policy and do not feed back into index calculations.

## 4. Public-facing wording

### MFPI

> **MFPI — MycoGold Fresh Produce Index**  
> A proposed transaction-based benchmark designed to track price movements across a defined basket of fresh produce in participating Kenyan markets. It will be published only when verified trade coverage meets the published methodology. Seller asking prices are shown separately and are not used as completed-trade prices.

Current status:

> **MFPI: UNPUBLISHED**  
> No verified trade dataset currently meets the publication requirements. Current marketplace prices are seller asking prices, not an official MFPI reading.

### MCG

> **MCG — MycoGold Credits**  
> A proposed internal platform reward unit for recording eligible participation under MycoGold's published reward rules. MCG is not cash, has no guaranteed KES value, and is not currently represented as a transferable or redeemable financial asset.

Do not publish a conversion rate, market price, yield, return, backing claim or redemption promise.

## 5. DevOps release checklist

### MFPI
- [ ] Approve methodology and assign a named owner.
- [ ] Confirm canonical product, variety, grade, market and unit dictionaries.
- [ ] Verify trade provenance and completion state in the live database.
- [ ] Approve numerical sample, coverage, outlier and staleness thresholds.
- [ ] Implement a server-side daily calculation from verified trades only.
- [ ] Add immutable versioned snapshots and superseding corrections.
- [ ] Add tests for weighting, base values, missing cells, duplicates, reversals, stale data and outliers.
- [ ] Independently reconcile sample index inputs to source trades.
- [ ] Confirm UI distinguishes asking-price summaries from MFPI.
- [ ] Run local CI and isolated database tests; record actual output.
- [ ] Publish methodology, status, as-of time, coverage and change log.

### MCG
- [ ] Approve MCG = MycoGold Credits and resolve MCG/MYCG legacy naming.
- [ ] Approve legal/product classification and public terms.
- [ ] Approve versioned reward events, amounts, caps and reversal policy.
- [ ] Inspect live schema and reconcile legacy ledger/balance rows.
- [ ] Validate the 67,000,000 parameter against approved supply governance; do not imply circulation or backing.
- [ ] Validate idempotent issuance, authorization, immutability, reversals and reconciliation in an isolated database.
- [ ] Ensure KES and MCG cannot be mixed or converted by hidden application logic.
- [ ] Keep transfers, redemption, KES conversion and payment use disabled unless separately approved.
- [ ] Publish a clear user explanation and support/dispute process.

**Release rule:** this proposed methodology may be published with its status clearly marked. A live MFPI value or monetary MCG claim must not be published until its release gates are met.


## Implementation checkpoint — calculation primitives and UI wording (2026-11-29)

- Replaced the single-anchor helper with pure fixed-weight basket calculation primitives in `lib/mfpi.ts`.
- The function accepts already verified, homogeneous trade inputs and an approved basket with base prices and fixed weights. It validates duplicate trade IDs, duplicate basket cells, positive finite prices/quantities, and weights summing to one.
- It returns `INSUFFICIENT_DATA` when any approved basket cell has no input trades; it does not fabricate a value or substitute asking prices.
- Added unit tests in `lib/mfpi.test.ts` for weighted cell prices, basket math, missing cells, malformed weights, duplicate cells/trades and invalid values.
- This is a calculation library only. It does not authenticate trades, fetch the database, enforce minimum sample sizes/counterparty counts, apply outlier/staleness rules, persist snapshots or publish a live index. No MFPI value should be displayed from this helper until those controls are implemented.
- Updated the MCG modal to call the feature a reward programme and disclose that MCG is non-cash, has no guaranteed KES value and is not currently represented as transferable/redeemable. Supply labels now distinguish configured programme cap from recorded ledger awards.
- Code commits: MFPI calculation `8b546c3`; MFPI tests `4d938e6`; MCG UI clarification `460e72d`.

## MCG issuance security finding

The inspected `award_mcg` function in migration `20261117063816_harden_public_access_and_function_search_paths.sql` accepts a caller-supplied amount and reason, checks the daily cap using a read-then-write sum, and appends a hash using the latest ledger row. The inspected function has no explicit source-event idempotency key or per-user/day serialization. Concurrent requests may therefore race the daily cap, duplicate a qualifying award, or compete on the global hash-chain tip unless other live constraints/locking mechanisms prevent it. Those controls have not been verified here.

Do not expand or enable MCG issuance until the live table constraints and function grants are inspected and a replacement transaction design enforces policy-derived award amounts, source-event idempotency, per-user/day locking, and safe ledger sequencing. This finding is a repository-source review, not a live-database exploit or proof of deployed behavior.


## MCG v2 issuance hardening checkpoint (2026-11-29)

A new additive migration, `supabase/migrations/20261129120000_harden_mcg_reward_issuance.sql`, introduces a service-role-only `award_mcg_v2` RPC and `mcg_reward_events` idempotency map. In this version, only verified-trade reward reasons DELIVERY (5 MCG), QUALITY (2 MCG) and CONFIRM (1 MCG) are supported. The amount is derived from the reason, not supplied by the caller. The source event key is unique; mismatched reuse is rejected. Per-user daily cap checks and the legacy global hash-chain append are serialized with transaction-scoped advisory locks. The timestamp is captured after the locks so chain ordering follows serialized append order.

This migration has **not** been applied to Supabase and has not been run against a disposable database. The existing legacy `award_mcg` function remains present; callers must not be switched to v2 until the verified-trade ownership semantics, live table schema, migration ordering and backend callsites are reviewed. The new RPC checks that the trade ID exists in `verified_trades`, but does not yet establish that the trade belongs to the supplied user. That ownership binding is a mandatory pre-deployment gate. Do not grant browser execution or call the RPC from a client.

The local production safety script now checks for the new idempotency, policy-derived amount, advisory lock and service-role-only grant patterns. These are static source assertions, not proof of SQL execution or concurrency correctness.


## Live-schema discovery gate (2026-11-29)

Repository code references `verified_trades` and `mfpi_daily`, but the migration directory inspection did not establish the complete creation schema for these relations or the production state of the database. Do not infer their columns or ownership semantics from API select statements. Added a catalog-only, read-only audit at `supabase/audit_mfpi_mcg_live_schema.sql` to inspect relation presence, columns, constraints, indexes, RLS policies, function definitions, effective EXECUTE ACLs and relevant extensions without reading personal trade or balance rows.

The MCG v2 event map now also has a unique `(user_id, trade_id, reason)` constraint, preventing a caller from bypassing source-key idempotency by submitting a different key for the same user's same reward reason on the same trade. The v2 function still does not establish whether the specified user is the buyer or seller entitled to the award; ownership/eligibility mapping must be designed from the verified trade workflow before deployment.


The MCG v2 trade guard now requires the recipient to be either the verified trade's `seller_id` or `buyer_id`. This prevents unrelated accounts from claiming rewards against a valid trade. It does not yet define which participant earns each reward reason (for example, delivery versus confirmation); that business-policy mapping remains a required review before activation.
 

## Additional engineering controls

The MFPI helper rejects dimension codes outside its canonical identifier alphabet to avoid ambiguous compound-key parsing. The MCG v2 migration now fails early if required legacy columns, the configured pgcrypto digest function or a valid unique index on mcg_balances.user_id are absent. These are defensive preflight checks, not substitutes for inspecting the live schema or testing transaction behavior.


### Additional MCG v2 deployment blocker — legacy writer coordination

The v2 advisory lock only serializes writers that acquire the same lock. The legacy `award_mcg` function has not yet been proven to use that lock. If both functions can write to `mcg_ledger` concurrently, v2's lock cannot guarantee a single global hash-chain tip or a race-free daily cap across both paths. Before activation, either migrate all issuance callers to one coordinated writer and revoke the legacy writer's execution path, or update both writers to share the same lock protocol in a reviewed migration. Do not enable v2 while an uncoordinated legacy writer remains active.
 

### MFPI input-validation clarification

The canonical dimension-code rule is now enforced at both public calculation entry points, not merely declared as a helper. Malformed commodity, grade or market identifiers are rejected by the standalone weighted-price helper and the full index calculator. The final basket aggregation also rejects non-finite intermediate values. Tests have been added but are not yet executed.


## Calculation reproducibility controls

The MFPI calculation implementation sorts eligible trade inputs by stable trade ID and basket cells by canonical cell key before aggregation. It uses compensated summation for weighted prices, quantities and basket relatives, and rejects non-finite cell relatives or aggregate totals. This makes results independent of input row ordering for the same input set and reduces avoidable floating-point accumulation error. These controls do not replace decimal/fixed-point arithmetic, authoritative source verification, approved sample thresholds or independent publication review. The implementation remains a preliminary calculation helper, not a live index publication pipeline.
