export interface OrderLineInput {
  quantity: number;
  unitPrice: number;
  costPrice?: number;
  taxRate?: number;
}

export interface OrderCalculationResult {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  cogsTotal: number;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateOrderTotals(
  items: OrderLineInput[],
  discountAmount = 0,
  defaultTaxRate = 18
): OrderCalculationResult {
  let subtotal = 0;
  let cogsTotal = 0;
  let weightedTaxBase = 0;

  for (const item of items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    const cost = Math.max(0, Number(item.costPrice) || 0);
    const rate = item.taxRate !== undefined ? Math.max(0, Number(item.taxRate)) : defaultTaxRate;

    const lineSubtotal = qty * price;
    subtotal += lineSubtotal;
    cogsTotal += qty * cost;
    weightedTaxBase += lineSubtotal * (rate / 100);
  }

  const safeDiscount = Math.min(Math.max(0, Number(discountAmount) || 0), subtotal);
  const discountRatio = subtotal > 0 ? (subtotal - safeDiscount) / subtotal : 0;
  const taxAmount = weightedTaxBase * discountRatio;
  const grandTotal = subtotal - safeDiscount + taxAmount;

  return {
    subtotal: roundCurrency(subtotal),
    discountAmount: roundCurrency(safeDiscount),
    taxAmount: roundCurrency(taxAmount),
    grandTotal: roundCurrency(grandTotal),
    cogsTotal: roundCurrency(cogsTotal),
  };
}

export interface ProfitLossSummary {
  netSales: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  grossMarginPct: number;
  netMarginPct: number;
}

export function calculateProfitAndLoss(
  netSales: number,
  cogs: number,
  operatingExpenses: number
): ProfitLossSummary {
  const safeNetSales = roundCurrency(netSales);
  const safeCogs = roundCurrency(cogs);
  const safeExpenses = roundCurrency(operatingExpenses);

  // Accounting definition: Gross Profit = Net Sales - Cost of Goods Sold
  const grossProfit = roundCurrency(safeNetSales - safeCogs);
  // Net Profit = Gross Profit - Operating Expenses
  const netProfit = roundCurrency(grossProfit - safeExpenses);

  const grossMarginPct = safeNetSales > 0 ? roundCurrency((grossProfit / safeNetSales) * 100) : 0;
  const netMarginPct = safeNetSales > 0 ? roundCurrency((netProfit / safeNetSales) * 100) : 0;

  return {
    netSales: safeNetSales,
    cogs: safeCogs,
    grossProfit,
    operatingExpenses: safeExpenses,
    netProfit,
    grossMarginPct,
    netMarginPct,
  };
}

export interface StockAlertEvaluation {
  status: 'Out of Stock' | 'Low Stock' | 'Nominal';
  suggestedReorderQty: number;
}

export function evaluateStockAlert(
  currentStock: number,
  minStockLevel: number
): StockAlertEvaluation {
  const stock = Number(currentStock) || 0;
  const minLevel = Math.max(0, Number(minStockLevel) || 0);

  if (stock <= 0) {
    return {
      status: 'Out of Stock',
      suggestedReorderQty: Math.max(minLevel * 2, 10),
    };
  }
  if (stock < minLevel) {
    return {
      status: 'Low Stock',
      suggestedReorderQty: Math.max(minLevel * 2 - stock, minLevel - stock),
    };
  }
  return {
    status: 'Nominal',
    suggestedReorderQty: 0,
  };
}

export type StockMovementType =
  | 'Stock In'
  | 'Stock Out'
  | 'Adjustment'
  | 'Transfer'
  | 'Purchase Receipt'
  | 'Sale Dispatch';

export function applyStockMovement(
  currentStock: number,
  type: StockMovementType,
  quantity: number,
  allowNegativeStock = false
): { ok: boolean; nextStock: number; delta: number; error?: string } {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty === 0) {
    return { ok: false, nextStock: currentStock, delta: 0, error: 'Quantity must be a non-zero number.' };
  }

  let nextStock = currentStock;
  if (type === 'Stock In' || type === 'Purchase Receipt') {
    if (qty < 0) {
      return { ok: false, nextStock: currentStock, delta: 0, error: 'Inbound quantity must be positive.' };
    }
    nextStock = currentStock + qty;
  } else if (type === 'Stock Out' || type === 'Sale Dispatch' || type === 'Transfer') {
    if (qty < 0) {
      return { ok: false, nextStock: currentStock, delta: 0, error: 'Outbound quantity must be positive.' };
    }
    nextStock = currentStock - qty;
  } else if (type === 'Adjustment') {
    nextStock = currentStock + qty;
  }

  if (nextStock < 0 && !allowNegativeStock) {
    return {
      ok: false,
      nextStock: currentStock,
      delta: 0,
      error: `Insufficient stock: available ${currentStock}, requested reduction would result in ${nextStock}.`,
    };
  }

  return {
    ok: true,
    nextStock,
    delta: nextStock - currentStock,
  };
}

export interface MonthlySalesPoint {
  month: string; // YYYY-MM
  revenue: number;
  unitsSold: number;
}

export interface SalesForecastResult {
  averageMonthlySales: number;
  trendDirection: 'Growing' | 'Declining' | 'Stable' | 'Insufficient Data';
  trendPct: number;
  hasSufficientData: boolean;
  historical: MonthlySalesPoint[];
  forecast: Array<{ month: string; predictedRevenue: number; predictedUnits: number }>;
}

function addMonths(ym: string, offset: number): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const dt = new Date(Date.UTC(y, m + offset, 1));
  const nextY = dt.getUTCFullYear();
  const nextM = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

export function computeMovingAverageForecast(
  monthlySeries: MonthlySalesPoint[],
  windowSize = 3,
  horizon = 3
): SalesForecastResult {
  const sorted = [...monthlySeries].sort((a, b) => a.month.localeCompare(b.month));
  if (sorted.length < 3) {
    const avg =
      sorted.length > 0
        ? roundCurrency(sorted.reduce((acc, item) => acc + item.revenue, 0) / sorted.length)
        : 0;
    return {
      averageMonthlySales: avg,
      trendDirection: 'Insufficient Data',
      trendPct: 0,
      hasSufficientData: false,
      historical: sorted,
      forecast: [],
    };
  }

  const totalRevenue = sorted.reduce((acc, item) => acc + item.revenue, 0);
  const averageMonthlySales = roundCurrency(totalRevenue / sorted.length);

  const recentWindow = sorted.slice(-windowSize);
  const priorWindow = sorted.slice(-windowSize * 2, -windowSize);

  const recentAvgRev =
    recentWindow.reduce((sum, p) => sum + p.revenue, 0) / recentWindow.length;
  const recentAvgUnits =
    recentWindow.reduce((sum, p) => sum + p.unitsSold, 0) / recentWindow.length;

  let trendPct = 0;
  if (priorWindow.length > 0) {
    const priorAvgRev =
      priorWindow.reduce((sum, p) => sum + p.revenue, 0) / priorWindow.length;
    if (priorAvgRev > 0) {
      trendPct = roundCurrency(((recentAvgRev - priorAvgRev) / priorAvgRev) * 100);
    }
  } else {
    const first = sorted[0].revenue;
    const last = sorted[sorted.length - 1].revenue;
    if (first > 0) {
      trendPct = roundCurrency(((last - first) / first) * 100);
    }
  }

  let trendDirection: SalesForecastResult['trendDirection'] = 'Stable';
  if (trendPct > 3) trendDirection = 'Growing';
  else if (trendPct < -3) trendDirection = 'Declining';

  // Damped moving-average projection
  const dampedStepGrowth = Math.max(-0.15, Math.min(0.15, (trendPct / 100) * 0.35));
  const lastMonth = sorted[sorted.length - 1].month;
  const forecast: Array<{ month: string; predictedRevenue: number; predictedUnits: number }> = [];

  for (let i = 1; i <= horizon; i++) {
    const factor = 1 + dampedStepGrowth * i;
    forecast.push({
      month: addMonths(lastMonth, i),
      predictedRevenue: roundCurrency(Math.max(0, recentAvgRev * factor)),
      predictedUnits: Math.max(0, Math.round(recentAvgUnits * factor)),
    });
  }

  return {
    averageMonthlySales,
    trendDirection,
    trendPct,
    hasSufficientData: true,
    historical: sorted,
    forecast,
  };
}
