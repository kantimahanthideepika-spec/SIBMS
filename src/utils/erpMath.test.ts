import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyStockMovement,
  calculateOrderTotals,
  calculateProfitAndLoss,
  computeMovingAverageForecast,
  evaluateStockAlert,
} from './erpMath';

test('calculateOrderTotals computes subtotal, discount, GST, grand total, and COGS accurately', () => {
  const result = calculateOrderTotals(
    [
      { quantity: 2, unitPrice: 1000, costPrice: 600, taxRate: 18 },
      { quantity: 1, unitPrice: 500, costPrice: 300, taxRate: 18 },
    ],
    250,
    18
  );

  assert.equal(result.subtotal, 2500);
  assert.equal(result.discountAmount, 250);
  // Taxable amount = 2500 - 250 = 2250; 18% GST = 405
  assert.equal(result.taxAmount, 405);
  assert.equal(result.grandTotal, 2655);
  assert.equal(result.cogsTotal, 1500);
});

test('calculateProfitAndLoss follows Gross Profit = Net Sales - COGS and Net Profit = Gross Profit - Operating Expenses', () => {
  const pnl = calculateProfitAndLoss(50000, 32000, 8500);
  assert.equal(pnl.grossProfit, 18000);
  assert.equal(pnl.netProfit, 9500);
  assert.equal(pnl.grossMarginPct, 36);
  assert.equal(pnl.netMarginPct, 19);
});

test('evaluateStockAlert classifies Nominal, Low Stock, and Out of Stock with reorder qty', () => {
  assert.deepEqual(evaluateStockAlert(25, 10), { status: 'Nominal', suggestedReorderQty: 0 });
  assert.deepEqual(evaluateStockAlert(4, 10), { status: 'Low Stock', suggestedReorderQty: 16 });
  assert.deepEqual(evaluateStockAlert(0, 10), { status: 'Out of Stock', suggestedReorderQty: 20 });
});

test('applyStockMovement blocks negative stock unless explicitly allowed', () => {
  const blocked = applyStockMovement(5, 'Stock Out', 8, false);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.nextStock, 5);

  const allowed = applyStockMovement(5, 'Stock Out', 8, true);
  assert.equal(allowed.ok, true);
  assert.equal(allowed.nextStock, -3);

  const stockIn = applyStockMovement(5, 'Stock In', 12, false);
  assert.equal(stockIn.ok, true);
  assert.equal(stockIn.nextStock, 17);
});

test('computeMovingAverageForecast handles insufficient data and computes trend for >= 3 months', () => {
  const insufficient = computeMovingAverageForecast([
    { month: '2026-08', revenue: 12000, unitsSold: 40 },
    { month: '2026-09', revenue: 15000, unitsSold: 50 },
  ]);
  assert.equal(insufficient.hasSufficientData, false);
  assert.equal(insufficient.trendDirection, 'Insufficient Data');

  const sufficient = computeMovingAverageForecast([
    { month: '2026-06', revenue: 10000, unitsSold: 30 },
    { month: '2026-07', revenue: 12000, unitsSold: 36 },
    { month: '2026-08', revenue: 14000, unitsSold: 42 },
    { month: '2026-09', revenue: 16000, unitsSold: 48 },
    { month: '2026-10', revenue: 18000, unitsSold: 54 },
    { month: '2026-11', revenue: 20000, unitsSold: 60 },
  ]);
  assert.equal(sufficient.hasSufficientData, true);
  assert.equal(sufficient.trendDirection, 'Growing');
  assert.equal(sufficient.forecast.length, 3);
  assert.equal(sufficient.forecast[0].month, '2026-12');
  assert.ok(sufficient.forecast[0].predictedRevenue > 18000);
});
