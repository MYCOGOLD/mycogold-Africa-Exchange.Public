import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateMfpi, weightedCellPriceKes, type IndexCellDefinition, type VerifiedTradeForIndex } from "./mfpi";

const basket: IndexCellDefinition[] = [
  { commodityCode: "TOMATO", gradeCode: "GRADE_1", marketCode: "NAIROBI", basePricePerKgKes: 100, weight: 0.6 },
  { commodityCode: "ONION", gradeCode: "GRADE_1", marketCode: "NAIROBI", basePricePerKgKes: 200, weight: 0.4 },
];

const trades: VerifiedTradeForIndex[] = [
  { tradeId: "t-1", commodityCode: "TOMATO", gradeCode: "GRADE_1", marketCode: "NAIROBI", pricePerKgKes: 120, quantityKg: 10 },
  { tradeId: "t-2", commodityCode: "TOMATO", gradeCode: "GRADE_1", marketCode: "NAIROBI", pricePerKgKes: 100, quantityKg: 10 },
  { tradeId: "o-1", commodityCode: "ONION", gradeCode: "GRADE_1", marketCode: "NAIROBI", pricePerKgKes: 220, quantityKg: 5 },
];

describe("MFPI fixed-weight basket calculation", () => {
  it("calculates quantity-weighted price for a homogeneous cell", () => {
    const result = weightedCellPriceKes(trades.slice(0, 2));
    assert.ok(result);
    assert.equal(result.pricePerKgKes, 110);
    assert.equal(result.quantityKg, 20);
    assert.equal(result.tradeCount, 2);
  });

  it("rejects mixed commodity cells in the standalone weighted-price helper", () => {
    assert.equal(weightedCellPriceKes([trades[0], trades[2]]), null);
  });

  it("calculates commodity relatives then fixed-weight basket index", () => {
    const result = calculateMfpi(trades, basket);
    assert.equal(result.status, "PUBLISHED");
    if (result.status !== "PUBLISHED") return;
    // 100 * (0.6 * 1.1 + 0.4 * 1.1) = 110
    assert.equal(result.result.value, 110);
    assert.equal(result.result.baseValue, 100);
    assert.equal(result.result.tradeCount, 3);
    assert.equal(result.result.verifiedQuantityKg, 25);
    assert.equal(result.result.methodology, "MFPI_LASPEYRES_RELATIVE_V1");
  });

  it("produces identical output when trade and basket input order changes", () => {
    const forward = calculateMfpi(trades, basket);
    const reversed = calculateMfpi([...trades].reverse(), [...basket].reverse());
    assert.deepEqual(reversed, forward);
    assert.deepEqual(
      weightedCellPriceKes(trades.slice(0, 2).reverse()),
      weightedCellPriceKes(trades.slice(0, 2)),
    );
  });

  it("rejects arithmetic overflow instead of returning a non-finite cell price", () => {
    const extreme = {
      ...trades[0],
      pricePerKgKes: Number.MAX_VALUE,
      quantityKg: 2,
    };
    assert.equal(weightedCellPriceKes([extreme]), null);
  });

  it("rejects overflow in cross-cell verified quantity totals", () => {
    const extremeBasket: IndexCellDefinition[] = [
      { commodityCode: "TOMATO", gradeCode: "GRADE_1", marketCode: "NAIROBI", basePricePerKgKes: 1, weight: 0.5 },
      { commodityCode: "ONION", gradeCode: "GRADE_1", marketCode: "NAIROBI", basePricePerKgKes: 1, weight: 0.5 },
    ];
    const extremeTrades: VerifiedTradeForIndex[] = [
      { tradeId: "large-tomato", commodityCode: "TOMATO", gradeCode: "GRADE_1", marketCode: "NAIROBI", pricePerKgKes: 1, quantityKg: Number.MAX_VALUE },
      { tradeId: "large-onion", commodityCode: "ONION", gradeCode: "GRADE_1", marketCode: "NAIROBI", pricePerKgKes: 1, quantityKg: Number.MAX_VALUE },
    ];
    assert.equal(calculateMfpi(extremeTrades, extremeBasket).status, "INVALID_INPUT");
  });

  it("does not publish when a required basket cell has no eligible trades", () => {
    const result = calculateMfpi(trades.slice(0, 2), basket);
    assert.equal(result.status, "INSUFFICIENT_DATA");
    if (result.status === "INSUFFICIENT_DATA") {
      assert.deepEqual(result.missingCells, ["ONION|GRADE_1|NAIROBI"]);
    }
  });

  it("rejects weights that do not sum to one", () => {
    const result = calculateMfpi(trades, [
      { ...basket[0], weight: 0.5 },
      basket[1],
    ]);
    assert.equal(result.status, "INVALID_INPUT");
  });

  it("rejects cell codes containing the internal key separator", () => {
    const malformed = [{ ...basket[0], commodityCode: "TOMATO|ONION" }, basket[1]];
    const result = calculateMfpi(trades, malformed);
    assert.equal(result.status, "INVALID_INPUT");
  });

  it("rejects ambiguous dimension codes in both public calculation entry points", () => {
    const malformedTrade = { ...trades[0], marketCode: "NAIROBI|MOMBASA" };
    assert.equal(weightedCellPriceKes([malformedTrade]), null);
    const result = calculateMfpi([malformedTrade, trades[2]], basket);
    assert.equal(result.status, "INVALID_INPUT");
  });

  it("rejects duplicate basket cells", () => {
    const result = calculateMfpi(trades, [basket[0], basket[0]]);
    assert.equal(result.status, "INVALID_INPUT");
  });

  it("rejects duplicate trade IDs", () => {
    const result = calculateMfpi([trades[0], { ...trades[1], tradeId: "t-1" }, trades[2]], basket);
    assert.equal(result.status, "INVALID_INPUT");
  });

  it("rejects invalid or non-positive price and quantity", () => {
    assert.equal(weightedCellPriceKes([{ ...trades[0], pricePerKgKes: 0 }]), null);
    assert.equal(weightedCellPriceKes([{ ...trades[0], quantityKg: Number.NaN }]), null);
    assert.equal(weightedCellPriceKes([]), null);
  });

  it("ignores valid trades outside the approved basket", () => {
    const outside = {
      tradeId: "potato-1", commodityCode: "POTATO", gradeCode: "GRADE_1",
      marketCode: "NAIROBI", pricePerKgKes: 80, quantityKg: 10,
    };
    const result = calculateMfpi([...trades, outside], basket);
    assert.equal(result.status, "PUBLISHED");
    if (result.status === "PUBLISHED") assert.equal(result.result.tradeCount, 3);
  });
});
