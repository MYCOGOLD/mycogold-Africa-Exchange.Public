/**
 * MFPI v1 calculation primitives.
 *
 * This module calculates only from caller-supplied, already verified trade inputs.
 * It does not query the database, verify payments, or decide whether a trade is
 * eligible. Those are responsibilities of the trusted ingestion layer.
 *
 * Units: pricePerKgKes = KES per net kg; quantityKg = verified net kg.
 * Basket weights must be approved, fixed base-period weights summing to 1.
 */

export type VerifiedTradeForIndex = {
  tradeId: string;
  commodityCode: string;
  gradeCode: string;
  marketCode: string;
  pricePerKgKes: number;
  quantityKg: number;
};

export type IndexCellDefinition = {
  commodityCode: string;
  gradeCode: string;
  marketCode: string;
  basePricePerKgKes: number;
  weight: number;
};

export type CellIndexResult = {
  key: string;
  commodityCode: string;
  gradeCode: string;
  marketCode: string;
  currentPricePerKgKes: number;
  basePricePerKgKes: number;
  priceRelative: number;
  weight: number;
  tradeCount: number;
  verifiedQuantityKg: number;
};

export type MfpiResult = {
  value: number;
  baseValue: 100;
  methodology: "MFPI_LASPEYRES_RELATIVE_V1";
  cells: CellIndexResult[];
  tradeCount: number;
  verifiedQuantityKg: number;
};

export type MfpiCalculation =
  | { status: "PUBLISHED"; result: MfpiResult }
  | { status: "INSUFFICIENT_DATA"; missingCells: string[]; reason: string }
  | { status: "INVALID_INPUT"; reason: string };

const cellKey = (commodity: string, grade: string, market: string) =>
  [commodity, grade, market].map(value => value.trim().toUpperCase()).join("|");

function validCode(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 128;
}

function validCellCode(value: unknown): value is string {
  // Cell keys use "|" as a separator; restrict dimensions to an unambiguous
  // canonical code alphabet. Display names must be mapped to codes upstream.
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value.trim());
}

/** Kahan summation reduces avoidable floating-point error in published aggregates. */
function compensatedSum(values: number[]): number {
  let sum = 0;
  let compensation = 0;
  for (const value of values) {
    const adjusted = value - compensation;
    const next = sum + adjusted;
    compensation = (next - sum) - adjusted;
    sum = next;
  }
  return sum;
}

/** Stable lexical ordering makes calculations independent of input row order. */
function compareStableId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Quantity-weighted mean price for one homogeneous commodity/grade/market cell. */
export function weightedCellPriceKes(
  trades: VerifiedTradeForIndex[],
): { pricePerKgKes: number; quantityKg: number; tradeCount: number } | null {
  if (!Array.isArray(trades) || trades.length === 0) return null;
  const seen = new Set<string>();
  let expectedCell: string | null = null;

  for (const trade of trades) {
    if (!trade || !validCode(trade.tradeId) ||
        !validCellCode(trade.commodityCode) || !validCellCode(trade.gradeCode) ||
        !validCellCode(trade.marketCode) ||
        !Number.isFinite(trade.pricePerKgKes) || trade.pricePerKgKes <= 0 ||
        !Number.isFinite(trade.quantityKg) || trade.quantityKg <= 0) return null;

    const key = cellKey(trade.commodityCode, trade.gradeCode, trade.marketCode);
    if (expectedCell === null) expectedCell = key;
    else if (key !== expectedCell) return null;

    const id = trade.tradeId.trim();
    if (seen.has(id)) return null;
    seen.add(id);
  }

  const orderedTrades = [...trades].sort((a, b) => compareStableId(a.tradeId.trim(), b.tradeId.trim()));
  const weightedValue = compensatedSum(orderedTrades.map(trade => trade.pricePerKgKes * trade.quantityKg));
  const quantityKg = compensatedSum(orderedTrades.map(trade => trade.quantityKg));
  if (!Number.isFinite(weightedValue) || !Number.isFinite(quantityKg) || quantityKg <= 0) return null;
  const pricePerKgKes = weightedValue / quantityKg;
  if (!Number.isFinite(pricePerKgKes) || pricePerKgKes <= 0) return null;
  return { pricePerKgKes, quantityKg, tradeCount: trades.length };
}

/**
 * Calculate a fixed-weight basket from complete, homogeneous cells.
 * Sample sufficiency and trade verification must be enforced upstream.
 */
export function calculateMfpi(
  trades: VerifiedTradeForIndex[],
  basket: IndexCellDefinition[],
): MfpiCalculation {
  if (!Array.isArray(trades) || !Array.isArray(basket) || basket.length === 0) {
    return { status: "INVALID_INPUT", reason: "Trades and a non-empty approved basket are required." };
  }

  const definitions = new Map<string, IndexCellDefinition>();
  for (const item of basket) {
    if (!item || !validCellCode(item.commodityCode) || !validCellCode(item.gradeCode) ||
        !validCellCode(item.marketCode) ||
        !Number.isFinite(item.basePricePerKgKes) || item.basePricePerKgKes <= 0 ||
        !Number.isFinite(item.weight) || item.weight <= 0) {
      return { status: "INVALID_INPUT", reason: "Basket contains an invalid cell, base price or weight." };
    }
    const key = cellKey(item.commodityCode, item.gradeCode, item.marketCode);
    if (definitions.has(key)) {
      return { status: "INVALID_INPUT", reason: `Duplicate basket cell: ${key}` };
    }
    definitions.set(key, item);
  }

  const orderedDefinitions = [...definitions.entries()].sort(([a], [b]) => compareStableId(a, b));
  const weightTotal = compensatedSum(orderedDefinitions.map(([, definition]) => definition.weight));
  if (!Number.isFinite(weightTotal) || Math.abs(weightTotal - 1) > 1e-9) {
    return { status: "INVALID_INPUT", reason: "Approved basket weights must sum to 1." };
  }

  const grouped = new Map<string, VerifiedTradeForIndex[]>();
  const seenTradeIds = new Set<string>();
  for (const trade of trades) {
    if (!trade || !validCode(trade.tradeId) || !validCellCode(trade.commodityCode) ||
        !validCellCode(trade.gradeCode) || !validCellCode(trade.marketCode) ||
        !Number.isFinite(trade.pricePerKgKes) || trade.pricePerKgKes <= 0 ||
        !Number.isFinite(trade.quantityKg) || trade.quantityKg <= 0) {
      return { status: "INVALID_INPUT", reason: "Trade input contains invalid identifiers, price or quantity." };
    }
    const tradeId = trade.tradeId.trim();
    if (seenTradeIds.has(tradeId)) {
      return { status: "INVALID_INPUT", reason: `Duplicate trade ID: ${tradeId}` };
    }
    seenTradeIds.add(tradeId);

    const key = cellKey(trade.commodityCode, trade.gradeCode, trade.marketCode);
    if (!definitions.has(key)) continue;
    const group = grouped.get(key) ?? [];
    group.push(trade);
    grouped.set(key, group);
  }

  const missingCells: string[] = [];
  const cells: CellIndexResult[] = [];
  for (const [key, definition] of orderedDefinitions) {
    const group = grouped.get(key) ?? [];
    const aggregate = weightedCellPriceKes(group);
    if (!aggregate) {
      missingCells.push(key);
      continue;
    }
    const priceRelative = aggregate.pricePerKgKes / definition.basePricePerKgKes;
    if (!Number.isFinite(priceRelative) || priceRelative <= 0) {
      return { status: "INVALID_INPUT", reason: `Invalid price relative for cell: ${key}` };
    }
    cells.push({
      key,
      commodityCode: definition.commodityCode,
      gradeCode: definition.gradeCode,
      marketCode: definition.marketCode,
      currentPricePerKgKes: aggregate.pricePerKgKes,
      basePricePerKgKes: definition.basePricePerKgKes,
      priceRelative,
      weight: definition.weight,
      tradeCount: aggregate.tradeCount,
      verifiedQuantityKg: aggregate.quantityKg,
    });
  }

  if (missingCells.length > 0) {
    return {
      status: "INSUFFICIENT_DATA",
      missingCells,
      reason: "One or more approved basket cells have no eligible verified trades.",
    };
  }

  const weightedRelative = compensatedSum(cells.map(cell => cell.weight * cell.priceRelative));
  const value = 100 * weightedRelative;
  const verifiedQuantityKg = compensatedSum(cells.map(cell => cell.verifiedQuantityKg));
  const tradeCount = cells.reduce((sum, cell) => sum + cell.tradeCount, 0);
  if (!Number.isFinite(weightedRelative) || !Number.isFinite(value) || value <= 0 ||
      !Number.isFinite(verifiedQuantityKg) || verifiedQuantityKg <= 0 ||
      !Number.isSafeInteger(tradeCount) || tradeCount <= 0) {
    return { status: "INVALID_INPUT", reason: "Calculated index or aggregate totals are not finite and positive." };
  }

  return {
    status: "PUBLISHED",
    result: {
      value,
      baseValue: 100,
      methodology: "MFPI_LASPEYRES_RELATIVE_V1",
      cells,
      tradeCount,
      verifiedQuantityKg,
    },
  };
}
