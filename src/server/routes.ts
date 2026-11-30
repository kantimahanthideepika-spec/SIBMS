import crypto from 'crypto';
import express from 'express';
import { and, desc, eq, gte, ilike, lte, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  categories,
  customers,
  expenses,
  inventoryTransactions,
  invoices,
  notifications,
  payments,
  products,
  purchaseOrderItems,
  purchaseOrders,
  roles,
  salesOrderItems,
  salesOrders,
  suppliers,
  systemSettings,
  users,
} from '../db/schema.ts';
import {
  type AuthRequest,
  ROLE_PERMISSIONS,
  ensureRolesExist,
  getOrCreateFirebaseUser,
  hashPassword,
  requireAuth,
  requireRoles,
  signSessionToken,
  verifyPassword,
} from './auth.ts';
import { ensureDatabaseSeeded } from './seed.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  applyStockMovement,
  calculateOrderTotals,
  calculateProfitAndLoss,
  computeMovingAverageForecast,
  evaluateStockAlert,
  roundCurrency,
  type StockMovementType,
} from '../utils/erpMath.ts';

export const apiRouter = express.Router();

// Ensure DB seed runs lazily on API activity
apiRouter.use(async (_req, _res, next) => {
  try {
    await ensureDatabaseSeeded();
  } catch (err) {
    console.error('Database initialization warning:', err);
  }
  next();
});

async function getSettingValue(key: string, fallback: string): Promise<string> {
  const rows = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, key))
    .limit(1);
  return rows[0]?.value ?? fallback;
}

async function syncStockNotification(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db,
  product: { id: number; name: string; sku: string; currentStock: number; minStockLevel: number; unit: string }
) {
  const alert = evaluateStockAlert(product.currentStock, product.minStockLevel);
  if (alert.status === 'Out of Stock') {
    await tx.insert(notifications).values({
      type: 'OUT_OF_STOCK',
      title: `Out of Stock: ${product.name}`,
      message: `${product.sku} reached 0 ${product.unit}. Recommended reorder: ${alert.suggestedReorderQty} ${product.unit}.`,
      productId: product.id,
      severity: 'critical',
      isRead: false,
    });
  } else if (alert.status === 'Low Stock') {
    await tx.insert(notifications).values({
      type: 'LOW_STOCK',
      title: `Low Stock Alert: ${product.name}`,
      message: `${product.sku} is at ${product.currentStock} ${product.unit} (below min ${product.minStockLevel}). Recommended reorder: ${alert.suggestedReorderQty} ${product.unit}.`,
      productId: product.id,
      severity: 'warning',
      isRead: false,
    });
  }
}

async function recordAudit(
  user: { id?: number; fullName: string } | undefined,
  action: string,
  entityType: string,
  entityId: string,
  details: string
) {
  try {
    await db.insert(auditLogs).values({
      userId: user?.id ?? null,
      userName: user?.fullName ?? 'System',
      action,
      entityType,
      entityId,
      details,
    });
  } catch (e) {
    console.error('Audit log insert failed:', e);
  }
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// Authentication & Session Routes
// ---------------------------------------------------------------------------
apiRouter.get('/auth/bootstrap-status', async (_req, res) => {
  try {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.roleName, 'Admin'))
      .limit(1);
    res.json({ hasAdmin: admins.length > 0 });
  } catch (error) {
    console.error('Bootstrap status failed:', error);
    res.status(500).json({ error: 'Unable to check workspace setup status' });
  }
});

apiRouter.post('/auth/register', async (req: AuthRequest, res) => {
  try {
    await ensureRolesExist();
    const { fullName, email, password, roleName } = req.body ?? {};
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    }
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const existingAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.roleName, 'Admin'))
      .limit(1);

    const requestedRole = typeof roleName === 'string' && ROLE_PERMISSIONS[roleName] ? roleName : 'Sales Staff';
    // First-run admin claim: if no Admin exists yet, allow Admin creation; otherwise disallow self-registering as Admin
    let finalRoleName = existingAdmins.length === 0 ? (roleName === 'Admin' || !roleName ? 'Admin' : requestedRole) : requestedRole;
    if (existingAdmins.length > 0 && finalRoleName === 'Admin') {
      return res.status(403).json({
        error: 'An Administrator account already exists. Please register as Manager, Inventory Staff, or Sales Staff, or ask an Admin to upgrade your role.',
      });
    }

    const roleRows = await db.select().from(roles).where(eq(roles.name, finalRoleName)).limit(1);
    const role = roleRows[0];
    if (!role) {
      return res.status(400).json({ error: 'Invalid role selected.' });
    }

    const uid = `erp-${crypto.randomUUID()}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        fullName: fullName.trim(),
        email: normalizedEmail,
        passwordHash: hashPassword(password),
        roleId: role.id,
        roleName: role.name,
        isActive: true,
      })
      .returning();

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      email: created.email,
      fullName: created.fullName,
      roleName: created.roleName,
    });

    await recordAudit(created, 'USER_REGISTERED', 'users', String(created.id), `Registered ${created.email} as ${created.roleName}`);

    res.status(201).json({
      token,
      user: {
        id: created.id,
        uid: created.uid,
        fullName: created.fullName,
        email: created.email,
        roleName: created.roleName,
        permissions: ROLE_PERMISSIONS[created.roleName] || [],
      },
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const userRows = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (userRows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = userRows[0];
    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
    }
    if (!user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signSessionToken({
      userId: user.id,
      uid: user.uid,
      email: user.email,
      fullName: user.fullName,
      roleName: user.roleName,
    });

    await recordAudit(user, 'USER_LOGIN', 'users', String(user.id), `Signed in via credentials`);

    res.json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        fullName: user.fullName,
        email: user.email,
        roleName: user.roleName,
        permissions: ROLE_PERMISSIONS[user.roleName] || [],
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Authentication failed. Please try again.' });
  }
});

apiRouter.post('/auth/firebase', async (req, res) => {
  try {
    const { idToken } = req.body ?? {};
    if (!idToken || typeof idToken !== 'string') {
      return res.status(400).json({ error: 'Firebase ID token is required.' });
    }
    const decoded = await adminAuth.verifyIdToken(idToken);
    const dbUser = await getOrCreateFirebaseUser(
      decoded.uid,
      decoded.email || `${decoded.uid}@erp.local`,
      decoded.name || decoded.email?.split('@')[0] || 'ERP User'
    );
    if (!dbUser.isActive) {
      return res.status(403).json({ error: 'Account is disabled.' });
    }

    await recordAudit(dbUser, 'USER_LOGIN_GOOGLE', 'users', String(dbUser.id), 'Signed in via Google OAuth');

    res.json({
      token: idToken,
      user: {
        id: dbUser.id,
        uid: dbUser.uid,
        fullName: dbUser.fullName,
        email: dbUser.email,
        roleName: dbUser.roleName,
        permissions: ROLE_PERMISSIONS[dbUser.roleName] || [],
      },
    });
  } catch (error) {
    console.error('Firebase auth error:', error);
    res.status(401).json({ error: 'Google authentication could not be verified.' });
  }
});

apiRouter.post('/auth/forgot-password', async (req, res) => {
  try {
    const { email } = req.body ?? {};
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const userRows = await db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (userRows.length > 0) {
      await recordAudit(
        { id: userRows[0].id, fullName: userRows[0].fullName },
        'PASSWORD_RESET_REQUESTED',
        'users',
        String(userRows[0].id),
        `Password reset initiated for ${normalizedEmail}`
      );
    }
    res.json({
      message: 'If an account matches that email, reset instructions have been logged for your workspace administrator.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Unable to process password reset request.' });
  }
});

apiRouter.post('/auth/logout', requireAuth, async (req: AuthRequest, res) => {
  await recordAudit(req.authUser, 'USER_LOGOUT', 'users', String(req.authUser?.id ?? ''), 'User signed out');
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

// ---------------------------------------------------------------------------
// Dashboard Analytics Route
// ---------------------------------------------------------------------------
apiRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const period = (req.query.period as string) || 'monthly';
    const startDate = (req.query.startDate as string) || '';
    const endDate = (req.query.endDate as string) || '';

    const [allProducts, allCats, allSales, allSaleItems, allPurchases, allExpenses, allTx] = await Promise.all([
      db.select().from(products),
      db.select().from(categories),
      db.select().from(salesOrders).orderBy(desc(salesOrders.orderDate)),
      db.select().from(salesOrderItems),
      db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.orderDate)),
      db.select().from(expenses).orderBy(desc(expenses.expenseDate)),
      db.select().from(inventoryTransactions).orderBy(desc(inventoryTransactions.createdAt)).limit(12),
    ]);

    const filterByDate = (dateStr: string) => {
      if (startDate && dateStr < startDate) return false;
      if (endDate && dateStr > endDate) return false;
      return true;
    };

    const filteredSales = allSales.filter((s) => s.orderStatus !== 'Cancelled' && filterByDate(s.orderDate));
    const filteredPurchases = allPurchases.filter((p) => p.status !== 'Cancelled' && filterByDate(p.orderDate));
    const filteredExpenses = allExpenses.filter((e) => filterByDate(e.expenseDate));

    const filteredSaleIds = new Set(filteredSales.map((s) => s.id));
    const filteredSaleItems = allSaleItems.filter((item) => filteredSaleIds.has(item.salesOrderId));

    const totalProducts = allProducts.length;
    const totalStockQuantity = allProducts.reduce((sum, p) => sum + p.currentStock, 0);
    const inventoryValuation = roundCurrency(
      allProducts.reduce((sum, p) => sum + p.currentStock * p.purchasePrice, 0)
    );

    const lowStockProducts = allProducts
      .map((p) => ({
        ...p,
        alert: evaluateStockAlert(p.currentStock, p.minStockLevel),
      }))
      .filter((p) => p.alert.status !== 'Nominal')
      .sort((a, b) => a.currentStock - b.currentStock);

    const totalRevenue = roundCurrency(
      filteredSales.reduce((sum, s) => sum + (s.subtotal - s.discountAmount), 0)
    );
    const totalSalesBilled = roundCurrency(filteredSales.reduce((sum, s) => sum + s.grandTotal, 0));
    const cogs = roundCurrency(filteredSales.reduce((sum, s) => sum + s.cogsTotal, 0));
    const totalPurchaseSpend = roundCurrency(filteredPurchases.reduce((sum, p) => sum + p.totalAmount, 0));
    const operatingExpenses = roundCurrency(filteredExpenses.reduce((sum, e) => sum + e.amount, 0));

    const pnl = calculateProfitAndLoss(totalRevenue, cogs, operatingExpenses);

    // Grouping key based on period
    const bucketKey = (dateStr: string) => {
      if (period === 'yearly') return dateStr.slice(0, 4);
      if (period === 'weekly') {
        const dt = new Date(dateStr + 'T00:00:00Z');
        const startOfYear = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
        const week = Math.ceil(((dt.getTime() - startOfYear.getTime()) / 86400000 + startOfYear.getUTCDay() + 1) / 7);
        return `${dt.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
      }
      return dateStr.slice(0, 7);
    };

    const bucketMap = new Map<
      string,
      { label: string; salesRevenue: number; purchaseSpend: number; cogs: number; expenses: number; netProfit: number; orders: number }
    >();

    const ensureBucket = (key: string) => {
      if (!bucketMap.has(key)) {
        bucketMap.set(key, {
          label: key,
          salesRevenue: 0,
          purchaseSpend: 0,
          cogs: 0,
          expenses: 0,
          netProfit: 0,
          orders: 0,
        });
      }
      return bucketMap.get(key)!;
    };

    for (const s of filteredSales) {
      const b = ensureBucket(bucketKey(s.orderDate));
      b.salesRevenue = roundCurrency(b.salesRevenue + (s.subtotal - s.discountAmount));
      b.cogs = roundCurrency(b.cogs + s.cogsTotal);
      b.orders += 1;
    }
    for (const p of filteredPurchases) {
      const b = ensureBucket(bucketKey(p.orderDate));
      b.purchaseSpend = roundCurrency(b.purchaseSpend + p.totalAmount);
    }
    for (const e of filteredExpenses) {
      const b = ensureBucket(bucketKey(e.expenseDate));
      b.expenses = roundCurrency(b.expenses + e.amount);
    }

    const timeline = Array.from(bucketMap.values())
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((b) => ({
        ...b,
        grossProfit: roundCurrency(b.salesRevenue - b.cogs),
        netProfit: roundCurrency(b.salesRevenue - b.cogs - b.expenses),
      }));

    // Top selling products
    const productMap = new Map(allProducts.map((p) => [p.id, p]));
    const topSalesAgg = new Map<number, { productId: number; name: string; sku: string; unitsSold: number; revenue: number }>();
    for (const item of filteredSaleItems) {
      const prod = productMap.get(item.productId);
      if (!prod) continue;
      const cur = topSalesAgg.get(item.productId) || {
        productId: prod.id,
        name: prod.name,
        sku: prod.sku,
        unitsSold: 0,
        revenue: 0,
      };
      cur.unitsSold += item.quantity;
      cur.revenue = roundCurrency(cur.revenue + item.lineTotal);
      topSalesAgg.set(item.productId, cur);
    }
    const topSellingProducts = Array.from(topSalesAgg.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    // Inventory distribution by category
    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const catDistAgg = new Map<string, { category: string; stockQty: number; valuation: number; productCount: number }>();
    for (const p of allProducts) {
      const catName = catMap.get(p.categoryId) || 'Uncategorized';
      const cur = catDistAgg.get(catName) || { category: catName, stockQty: 0, valuation: 0, productCount: 0 };
      cur.stockQty += p.currentStock;
      cur.valuation = roundCurrency(cur.valuation + p.currentStock * p.purchasePrice);
      cur.productCount += 1;
      catDistAgg.set(catName, cur);
    }

    const recentTransactions = allTx.map((t) => ({
      ...t,
      productName: productMap.get(t.productId)?.name || 'Product',
      sku: productMap.get(t.productId)?.sku || '',
    }));

    res.json({
      kpis: {
        totalProducts,
        totalStockQuantity,
        totalSalesCount: filteredSales.length,
        totalPurchasesCount: filteredPurchases.length,
        totalRevenue,
        totalSalesBilled,
        totalExpenses: operatingExpenses,
        totalPurchaseSpend,
        cogs,
        grossProfit: pnl.grossProfit,
        netProfit: pnl.netProfit,
        profitMarginPct: pnl.netMarginPct,
        lowStockCount: lowStockProducts.filter((p) => p.alert.status === 'Low Stock').length,
        outOfStockCount: lowStockProducts.filter((p) => p.alert.status === 'Out of Stock').length,
        lowStockTotal: lowStockProducts.length,
        inventoryValuation,
      },
      charts: {
        timeline,
        topSellingProducts,
        inventoryDistribution: Array.from(catDistAgg.values()),
      },
      recentTransactions,
      lowStockAlerts: lowStockProducts.map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        currentStock: p.currentStock,
        minStockLevel: p.minStockLevel,
        unit: p.unit,
        status: p.alert.status,
        suggestedReorderQty: p.alert.suggestedReorderQty,
      })),
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ error: 'Failed to load dashboard metrics.' });
  }
});

// ---------------------------------------------------------------------------
// Categories & Products Routes
// ---------------------------------------------------------------------------
apiRouter.get('/categories', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(categories).orderBy(categories.name);
    res.json(rows);
  } catch (error) {
    console.error('Categories fetch error:', error);
    res.status(500).json({ error: 'Failed to load categories.' });
  }
});

apiRouter.post('/categories', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), async (req: AuthRequest, res) => {
  try {
    const { name, description } = req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'Category name is required.' });
    }
    const existing = await db.select().from(categories).where(eq(categories.name, name.trim())).limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Category already exists.' });
    }
    const [created] = await db
      .insert(categories)
      .values({ name: name.trim(), description: typeof description === 'string' ? description.trim() : '' })
      .returning();
    await recordAudit(req.authUser, 'CATEGORY_CREATED', 'categories', String(created.id), `Created category ${created.name}`);
    res.status(201).json(created);
  } catch (error) {
    console.error('Create category error:', error);
    res.status(500).json({ error: 'Failed to create category.' });
  }
});

apiRouter.get('/products', requireAuth, async (req, res) => {
  try {
    const search = ((req.query.search as string) || '').trim();
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const sortBy = (req.query.sortBy as string) || 'name';
    const sortDir = (req.query.sortDir as string) === 'desc' ? 'desc' : 'asc';

    const [allProds, allCats, allSups] = await Promise.all([
      db.select().from(products),
      db.select().from(categories),
      db.select().from(suppliers),
    ]);

    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const supMap = new Map(allSups.map((s) => [s.id, s.companyName]));

    let enriched = allProds.map((p) => {
      const alert = evaluateStockAlert(p.currentStock, p.minStockLevel);
      return {
        ...p,
        categoryName: catMap.get(p.categoryId) || 'General',
        supplierName: supMap.get(p.supplierId) || 'Unknown Supplier',
        stockStatus: alert.status,
        suggestedReorderQty: alert.suggestedReorderQty,
        stockValuation: roundCurrency(p.currentStock * p.purchasePrice),
      };
    });

    if (search) {
      const q = search.toLowerCase();
      enriched = enriched.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q)
      );
    }

    if (categoryId && !Number.isNaN(categoryId)) {
      enriched = enriched.filter((p) => p.categoryId === categoryId);
    }

    enriched.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'sellingPrice') cmp = a.sellingPrice - b.sellingPrice;
      else if (sortBy === 'purchasePrice') cmp = a.purchasePrice - b.purchasePrice;
      else if (sortBy === 'currentStock') cmp = a.currentStock - b.currentStock;
      else if (sortBy === 'sku') cmp = a.sku.localeCompare(b.sku);
      else cmp = a.name.localeCompare(b.name);
      return sortDir === 'desc' ? -cmp : cmp;
    });

    res.json(enriched);
  } catch (error) {
    console.error('Products list error:', error);
    res.status(500).json({ error: 'Failed to fetch products.' });
  }
});

apiRouter.post('/products', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), async (req: AuthRequest, res) => {
  try {
    const body = req.body ?? {};
    const sku = typeof body.sku === 'string' ? body.sku.trim().toUpperCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const categoryId = Number(body.categoryId);
    const supplierId = Number(body.supplierId);
    const purchasePrice = Number(body.purchasePrice);
    const sellingPrice = Number(body.sellingPrice);
    const currentStock = Number(body.currentStock ?? 0);
    const minStockLevel = Number(body.minStockLevel ?? 10);

    if (!sku || !name) {
      return res.status(400).json({ error: 'Product name and SKU are required.' });
    }
    if (!Number.isInteger(categoryId) || !Number.isInteger(supplierId)) {
      return res.status(400).json({ error: 'Valid category and supplier must be selected.' });
    }
    if (Number.isNaN(purchasePrice) || purchasePrice < 0 || Number.isNaN(sellingPrice) || sellingPrice < 0) {
      return res.status(400).json({ error: 'Purchase and selling prices must be non-negative numbers.' });
    }
    if (Number.isNaN(currentStock) || currentStock < 0 || Number.isNaN(minStockLevel) || minStockLevel < 0) {
      return res.status(400).json({ error: 'Stock quantities must be non-negative integers.' });
    }

    const dupSku = await db.select({ id: products.id }).from(products).where(eq(products.sku, sku)).limit(1);
    if (dupSku.length > 0) {
      return res.status(409).json({ error: `SKU "${sku}" already exists. Duplicate SKUs are not permitted.` });
    }

    const created = await db.transaction(async (tx) => {
      const [prod] = await tx
        .insert(products)
        .values({
          sku,
          barcode: typeof body.barcode === 'string' ? body.barcode.trim() : '',
          name,
          categoryId,
          supplierId,
          description: typeof body.description === 'string' ? body.description.trim() : '',
          purchasePrice,
          sellingPrice,
          currentStock: Math.trunc(currentStock),
          minStockLevel: Math.trunc(minStockLevel),
          unit: typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : 'Units',
          imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '',
        })
        .returning();

      if (prod.currentStock > 0) {
        await tx.insert(inventoryTransactions).values({
          productId: prod.id,
          transactionType: 'Stock In',
          quantity: prod.currentStock,
          previousStock: 0,
          updatedStock: prod.currentStock,
          referenceNumber: `INIT-${prod.sku}`,
          notes: 'Opening stock upon product creation',
          userId: req.authUser?.id ?? null,
          userName: req.authUser?.fullName ?? 'System',
        });
      }

      await syncStockNotification(tx, prod);
      return prod;
    });

    await recordAudit(req.authUser, 'PRODUCT_CREATED', 'products', String(created.id), `Created ${created.sku} - ${created.name}`);
    res.status(201).json(created);
  } catch (error) {
    console.error('Create product error:', error);
    res.status(500).json({ error: 'Failed to create product.' });
  }
});

apiRouter.get('/products/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid product ID.' });
    const rows = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Product not found.' });
    res.json(rows[0]);
  } catch (error) {
    console.error('Get product error:', error);
    res.status(500).json({ error: 'Failed to fetch product.' });
  }
});

apiRouter.put('/products/:id', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid product ID.' });

    const existingRows = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (existingRows.length === 0) return res.status(404).json({ error: 'Product not found.' });
    const existing = existingRows[0];

    const body = req.body ?? {};
    const sku = typeof body.sku === 'string' ? body.sku.trim().toUpperCase() : existing.sku;
    const name = typeof body.name === 'string' ? body.name.trim() : existing.name;

    if (!sku || !name) return res.status(400).json({ error: 'SKU and Product Name cannot be empty.' });

    if (sku !== existing.sku) {
      const dup = await db.select({ id: products.id }).from(products).where(eq(products.sku, sku)).limit(1);
      if (dup.length > 0) {
        return res.status(409).json({ error: `SKU "${sku}" is already assigned to another product.` });
      }
    }

    const purchasePrice = body.purchasePrice !== undefined ? Number(body.purchasePrice) : existing.purchasePrice;
    const sellingPrice = body.sellingPrice !== undefined ? Number(body.sellingPrice) : existing.sellingPrice;
    const minStockLevel = body.minStockLevel !== undefined ? Math.trunc(Number(body.minStockLevel)) : existing.minStockLevel;

    if (purchasePrice < 0 || sellingPrice < 0 || minStockLevel < 0) {
      return res.status(400).json({ error: 'Prices and minimum stock level must be non-negative.' });
    }

    const [updated] = await db
      .update(products)
      .set({
        sku,
        barcode: typeof body.barcode === 'string' ? body.barcode.trim() : existing.barcode,
        name,
        categoryId: body.categoryId ? Number(body.categoryId) : existing.categoryId,
        supplierId: body.supplierId ? Number(body.supplierId) : existing.supplierId,
        description: typeof body.description === 'string' ? body.description.trim() : existing.description,
        purchasePrice,
        sellingPrice,
        minStockLevel,
        unit: typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : existing.unit,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id))
      .returning();

    await syncStockNotification(db, updated);
    await recordAudit(req.authUser, 'PRODUCT_UPDATED', 'products', String(id), `Updated ${updated.sku} - ${updated.name}`);
    res.json(updated);
  } catch (error) {
    console.error('Update product error:', error);
    res.status(500).json({ error: 'Failed to update product.' });
  }
});

apiRouter.delete('/products/:id', requireAuth, requireRoles(['Admin', 'Manager']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid product ID.' });

    const existing = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Product not found.' });

    // Check if linked to sales or purchase orders
    const [poLinked, soLinked] = await Promise.all([
      db.select({ id: purchaseOrderItems.id }).from(purchaseOrderItems).where(eq(purchaseOrderItems.productId, id)).limit(1),
      db.select({ id: salesOrderItems.id }).from(salesOrderItems).where(eq(salesOrderItems.productId, id)).limit(1),
    ]);
    if (poLinked.length > 0 || soLinked.length > 0) {
      return res.status(409).json({
        error: 'Cannot delete product with existing purchase or sales history. You may adjust stock to 0 instead.',
      });
    }

    await db.delete(products).where(eq(products.id, id));
    await recordAudit(req.authUser, 'PRODUCT_DELETED', 'products', String(id), `Deleted ${existing[0].sku}`);
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete product error:', error);
    res.status(500).json({ error: 'Failed to delete product.' });
  }
});

// ---------------------------------------------------------------------------
// Inventory Management Routes
// ---------------------------------------------------------------------------
apiRouter.get('/inventory', requireAuth, async (_req, res) => {
  try {
    const [allProds, allCats] = await Promise.all([
      db.select().from(products).orderBy(products.name),
      db.select().from(categories),
    ]);
    const catMap = new Map(allCats.map((c) => [c.id, c.name]));

    const items = allProds.map((p) => {
      const alert = evaluateStockAlert(p.currentStock, p.minStockLevel);
      return {
        ...p,
        categoryName: catMap.get(p.categoryId) || 'General',
        alertStatus: alert.status,
        suggestedReorderQty: alert.suggestedReorderQty,
        valuationCost: roundCurrency(p.currentStock * p.purchasePrice),
        valuationRetail: roundCurrency(p.currentStock * p.sellingPrice),
      };
    });

    const totalValuationCost = roundCurrency(items.reduce((s, x) => s + x.valuationCost, 0));
    const totalValuationRetail = roundCurrency(items.reduce((s, x) => s + x.valuationRetail, 0));

    res.json({
      items,
      summary: {
        totalSkus: items.length,
        totalUnits: items.reduce((s, x) => s + x.currentStock, 0),
        totalValuationCost,
        totalValuationRetail,
        lowStockCount: items.filter((x) => x.alertStatus === 'Low Stock').length,
        outOfStockCount: items.filter((x) => x.alertStatus === 'Out of Stock').length,
      },
    });
  } catch (error) {
    console.error('Inventory overview error:', error);
    res.status(500).json({ error: 'Failed to load inventory overview.' });
  }
});

apiRouter.get('/inventory/history', requireAuth, async (req, res) => {
  try {
    const productId = req.query.productId ? Number(req.query.productId) : null;
    const allProds = await db.select().from(products);
    const prodMap = new Map(allProds.map((p) => [p.id, p]));

    const rows = productId
      ? await db
          .select()
          .from(inventoryTransactions)
          .where(eq(inventoryTransactions.productId, productId))
          .orderBy(desc(inventoryTransactions.createdAt))
      : await db.select().from(inventoryTransactions).orderBy(desc(inventoryTransactions.createdAt)).limit(200);

    res.json(
      rows.map((r) => ({
        ...r,
        productName: prodMap.get(r.productId)?.name || 'Unknown',
        sku: prodMap.get(r.productId)?.sku || '',
      }))
    );
  } catch (error) {
    console.error('Inventory history error:', error);
    res.status(500).json({ error: 'Failed to load inventory history.' });
  }
});

async function handleStockMovement(
  req: AuthRequest,
  res: express.Response,
  movementType: StockMovementType
) {
  try {
    const { productId, quantity, referenceNumber, notes } = req.body ?? {};
    const pid = Number(productId);
    const qty = Math.trunc(Number(quantity));

    if (!Number.isInteger(pid) || Number.isNaN(qty) || qty === 0) {
      return res.status(400).json({ error: 'Valid productId and non-zero integer quantity are required.' });
    }

    const allowNegativeStr = await getSettingValue('allowNegativeStock', 'false');
    const allowNegative = allowNegativeStr === 'true' && req.authUser?.roleName === 'Admin';

    const result = await db.transaction(async (tx) => {
      const rows = await tx.select().from(products).where(eq(products.id, pid)).limit(1);
      if (rows.length === 0) {
        return { status: 404 as const, error: 'Product not found.' };
      }
      const prod = rows[0];
      const evalMove = applyStockMovement(prod.currentStock, movementType, qty, allowNegative);
      if (!evalMove.ok) {
        return { status: 400 as const, error: evalMove.error || 'Invalid stock movement.' };
      }

      const [updated] = await tx
        .update(products)
        .set({ currentStock: evalMove.nextStock, updatedAt: new Date() })
        .where(eq(products.id, pid))
        .returning();

      const ref =
        typeof referenceNumber === 'string' && referenceNumber.trim()
          ? referenceNumber.trim()
          : `INV-${Date.now().toString().slice(-6)}`;

      const [txRow] = await tx
        .insert(inventoryTransactions)
        .values({
          productId: pid,
          transactionType: movementType,
          quantity: Math.abs(qty),
          previousStock: prod.currentStock,
          updatedStock: evalMove.nextStock,
          referenceNumber: ref,
          notes: typeof notes === 'string' ? notes.trim() : '',
          userId: req.authUser?.id ?? null,
          userName: req.authUser?.fullName ?? 'System',
        })
        .returning();

      await syncStockNotification(tx, updated);
      return { status: 200 as const, product: updated, transaction: txRow };
    });

    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }

    await recordAudit(
      req.authUser,
      `INVENTORY_${movementType.toUpperCase().replace(/\s+/g, '_')}`,
      'inventory_transactions',
      String(result.transaction.id),
      `${result.product.sku}: ${result.transaction.previousStock} -> ${result.transaction.updatedStock}`
    );

    res.status(201).json(result);
  } catch (error) {
    console.error('Stock movement error:', error);
    res.status(500).json({ error: 'Failed to process inventory transaction.' });
  }
}

apiRouter.post('/inventory/stock-in', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), (req: AuthRequest, res) =>
  handleStockMovement(req, res, 'Stock In')
);

apiRouter.post('/inventory/stock-out', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), (req: AuthRequest, res) =>
  handleStockMovement(req, res, 'Stock Out')
);

apiRouter.post('/inventory/adjust', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), (req: AuthRequest, res) => {
  const mode = req.body?.mode === 'Transfer' ? 'Transfer' : 'Adjustment';
  return handleStockMovement(req, res, mode);
});

// ---------------------------------------------------------------------------
// Suppliers Routes
// ---------------------------------------------------------------------------
apiRouter.get('/suppliers', requireAuth, async (_req, res) => {
  try {
    const [allSups, allProds, allPOs] = await Promise.all([
      db.select().from(suppliers).orderBy(suppliers.companyName),
      db.select().from(products),
      db.select().from(purchaseOrders),
    ]);

    const enriched = allSups.map((s) => {
      const suppliedProducts = allProds.filter((p) => p.supplierId === s.id);
      const supplierPOs = allPOs.filter((po) => po.supplierId === s.id);
      const totalPurchased = roundCurrency(
        supplierPOs.filter((po) => po.status !== 'Cancelled').reduce((sum, po) => sum + po.totalAmount, 0)
      );
      return {
        ...s,
        productCount: suppliedProducts.length,
        productsSupplied: suppliedProducts.map((p) => p.name),
        totalOrders: supplierPOs.length,
        totalPurchased,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('Suppliers list error:', error);
    res.status(500).json({ error: 'Failed to fetch suppliers.' });
  }
});

apiRouter.post('/suppliers', requireAuth, requireRoles(['Admin', 'Manager']), async (req: AuthRequest, res) => {
  try {
    const { name, companyName, contactNumber, email, address, gstin } = req.body ?? {};
    if (!name || !companyName || !contactNumber || !email || !address) {
      return res.status(400).json({ error: 'Supplier name, company name, contact number, email, and address are required.' });
    }

    const code = `SUP-${Date.now().toString().slice(-4)}`;
    const [created] = await db
      .insert(suppliers)
      .values({
        supplierCode: code,
        name: String(name).trim(),
        companyName: String(companyName).trim(),
        contactNumber: String(contactNumber).trim(),
        email: String(email).trim(),
        address: String(address).trim(),
        gstin: typeof gstin === 'string' ? gstin.trim().toUpperCase() : '',
      })
      .returning();

    await recordAudit(req.authUser, 'SUPPLIER_CREATED', 'suppliers', String(created.id), `Created supplier ${created.companyName}`);
    res.status(201).json(created);
  } catch (error) {
    console.error('Create supplier error:', error);
    res.status(500).json({ error: 'Failed to create supplier.' });
  }
});

apiRouter.put('/suppliers/:id', requireAuth, requireRoles(['Admin', 'Manager']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid supplier ID.' });
    const existing = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Supplier not found.' });

    const body = req.body ?? {};
    const [updated] = await db
      .update(suppliers)
      .set({
        name: typeof body.name === 'string' ? body.name.trim() : existing[0].name,
        companyName: typeof body.companyName === 'string' ? body.companyName.trim() : existing[0].companyName,
        contactNumber: typeof body.contactNumber === 'string' ? body.contactNumber.trim() : existing[0].contactNumber,
        email: typeof body.email === 'string' ? body.email.trim() : existing[0].email,
        address: typeof body.address === 'string' ? body.address.trim() : existing[0].address,
        gstin: typeof body.gstin === 'string' ? body.gstin.trim().toUpperCase() : existing[0].gstin,
        updatedAt: new Date(),
      })
      .where(eq(suppliers.id, id))
      .returning();

    await recordAudit(req.authUser, 'SUPPLIER_UPDATED', 'suppliers', String(id), `Updated ${updated.companyName}`);
    res.json(updated);
  } catch (error) {
    console.error('Update supplier error:', error);
    res.status(500).json({ error: 'Failed to update supplier.' });
  }
});

apiRouter.delete('/suppliers/:id', requireAuth, requireRoles(['Admin', 'Manager']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid supplier ID.' });
    const linkedProds = await db.select({ id: products.id }).from(products).where(eq(products.supplierId, id)).limit(1);
    const linkedPOs = await db.select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.supplierId, id)).limit(1);
    if (linkedProds.length > 0 || linkedPOs.length > 0) {
      return res.status(409).json({ error: 'Cannot delete supplier with linked products or purchase orders.' });
    }
    await db.delete(suppliers).where(eq(suppliers.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete supplier error:', error);
    res.status(500).json({ error: 'Failed to delete supplier.' });
  }
});

apiRouter.get('/suppliers/:id/history', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid supplier ID.' });
    const [pos, prods] = await Promise.all([
      db.select().from(purchaseOrders).where(eq(purchaseOrders.supplierId, id)).orderBy(desc(purchaseOrders.orderDate)),
      db.select().from(products).where(eq(products.supplierId, id)),
    ]);
    res.json({ purchaseOrders: pos, products: prods });
  } catch (error) {
    console.error('Supplier history error:', error);
    res.status(500).json({ error: 'Failed to load supplier history.' });
  }
});

// ---------------------------------------------------------------------------
// Customers Routes
// ---------------------------------------------------------------------------
apiRouter.get('/customers', requireAuth, async (_req, res) => {
  try {
    const [allCusts, allSales, allInvs] = await Promise.all([
      db.select().from(customers).orderBy(customers.name),
      db.select().from(salesOrders),
      db.select().from(invoices),
    ]);

    const enriched = allCusts.map((c) => {
      const custSales = allSales.filter((s) => s.customerId === c.id && s.orderStatus !== 'Cancelled');
      const custInvs = allInvs.filter((inv) => inv.customerId === c.id);
      const totalPurchases = roundCurrency(custSales.reduce((sum, s) => sum + s.grandTotal, 0));
      const outstandingBalance = roundCurrency(
        custInvs.reduce((sum, inv) => sum + Math.max(0, inv.grandTotal - inv.paidAmount), 0)
      );
      return {
        ...c,
        totalOrders: custSales.length,
        totalPurchases,
        outstandingBalance,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('Customers list error:', error);
    res.status(500).json({ error: 'Failed to fetch customers.' });
  }
});

apiRouter.post('/customers', requireAuth, requireRoles(['Admin', 'Manager', 'Sales Staff']), async (req: AuthRequest, res) => {
  try {
    const { name, phone, email, address, gstin } = req.body ?? {};
    if (!name || !phone || !email || !address) {
      return res.status(400).json({ error: 'Customer name, phone, email, and address are required.' });
    }
    const code = `CUST-${Date.now().toString().slice(-4)}`;
    const [created] = await db
      .insert(customers)
      .values({
        customerCode: code,
        name: String(name).trim(),
        phone: String(phone).trim(),
        email: String(email).trim(),
        address: String(address).trim(),
        gstin: typeof gstin === 'string' ? gstin.trim().toUpperCase() : '',
      })
      .returning();

    await recordAudit(req.authUser, 'CUSTOMER_CREATED', 'customers', String(created.id), `Created customer ${created.name}`);
    res.status(201).json(created);
  } catch (error) {
    console.error('Create customer error:', error);
    res.status(500).json({ error: 'Failed to create customer.' });
  }
});

apiRouter.put('/customers/:id', requireAuth, requireRoles(['Admin', 'Manager', 'Sales Staff']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid customer ID.' });
    const existing = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Customer not found.' });

    const body = req.body ?? {};
    const [updated] = await db
      .update(customers)
      .set({
        name: typeof body.name === 'string' ? body.name.trim() : existing[0].name,
        phone: typeof body.phone === 'string' ? body.phone.trim() : existing[0].phone,
        email: typeof body.email === 'string' ? body.email.trim() : existing[0].email,
        address: typeof body.address === 'string' ? body.address.trim() : existing[0].address,
        gstin: typeof body.gstin === 'string' ? body.gstin.trim().toUpperCase() : existing[0].gstin,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
      .returning();

    res.json(updated);
  } catch (error) {
    console.error('Update customer error:', error);
    res.status(500).json({ error: 'Failed to update customer.' });
  }
});

apiRouter.delete('/customers/:id', requireAuth, requireRoles(['Admin', 'Manager']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid customer ID.' });
    const linked = await db.select({ id: salesOrders.id }).from(salesOrders).where(eq(salesOrders.customerId, id)).limit(1);
    if (linked.length > 0) {
      return res.status(409).json({ error: 'Cannot delete customer with existing sales orders.' });
    }
    await db.delete(customers).where(eq(customers.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete customer error:', error);
    res.status(500).json({ error: 'Failed to delete customer.' });
  }
});

apiRouter.get('/customers/:id/history', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid customer ID.' });
    const [orders, custInvs] = await Promise.all([
      db.select().from(salesOrders).where(eq(salesOrders.customerId, id)).orderBy(desc(salesOrders.orderDate)),
      db.select().from(invoices).where(eq(invoices.customerId, id)).orderBy(desc(invoices.invoiceDate)),
    ]);
    res.json({ salesOrders: orders, invoices: custInvs });
  } catch (error) {
    console.error('Customer history error:', error);
    res.status(500).json({ error: 'Failed to load customer history.' });
  }
});

// ---------------------------------------------------------------------------
// Purchase Management Routes
// ---------------------------------------------------------------------------
apiRouter.get('/purchases', requireAuth, async (_req, res) => {
  try {
    const [allPOs, allItems, allSups, allProds] = await Promise.all([
      db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.id)),
      db.select().from(purchaseOrderItems),
      db.select().from(suppliers),
      db.select().from(products),
    ]);

    const supMap = new Map(allSups.map((s) => [s.id, s]));
    const prodMap = new Map(allProds.map((p) => [p.id, p]));

    const result = allPOs.map((po) => ({
      ...po,
      supplierName: supMap.get(po.supplierId)?.companyName || 'Unknown Supplier',
      items: allItems
        .filter((i) => i.purchaseOrderId === po.id)
        .map((i) => ({
          ...i,
          productName: prodMap.get(i.productId)?.name || 'Product',
          sku: prodMap.get(i.productId)?.sku || '',
        })),
    }));

    res.json(result);
  } catch (error) {
    console.error('Purchases list error:', error);
    res.status(500).json({ error: 'Failed to load purchase orders.' });
  }
});

apiRouter.post('/purchases', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), async (req: AuthRequest, res) => {
  try {
    const { supplierId, items, discountAmount, taxRate, orderDate, status, notes } = req.body ?? {};
    const supId = Number(supplierId);
    if (!Number.isInteger(supId) || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Supplier and at least one product line item are required.' });
    }

    const allowedStatuses = ['Pending', 'Approved', 'Ordered', 'Received'];
    const initialStatus = allowedStatuses.includes(status) ? status : 'Pending';
    const effectiveDate = typeof orderDate === 'string' && orderDate ? orderDate : new Date().toISOString().slice(0, 10);

    const created = await db.transaction(async (tx) => {
      const supRows = await tx.select().from(suppliers).where(eq(suppliers.id, supId)).limit(1);
      if (supRows.length === 0) {
        throw new Error('SUPPLIER_NOT_FOUND');
      }

      const validatedItems: Array<{ productId: number; quantity: number; unitPrice: number; taxRate: number }> = [];
      for (const line of items) {
        const pid = Number(line.productId);
        const qty = Math.trunc(Number(line.quantity));
        const unitCost = Number(line.unitCost);
        if (!Number.isInteger(pid) || qty <= 0 || Number.isNaN(unitCost) || unitCost < 0) {
          throw new Error('INVALID_LINE_ITEM');
        }
        validatedItems.push({
          productId: pid,
          quantity: qty,
          unitPrice: unitCost,
          taxRate: line.taxRate !== undefined ? Number(line.taxRate) : Number(taxRate ?? 18),
        });
      }

      const totals = calculateOrderTotals(validatedItems, Number(discountAmount || 0), Number(taxRate ?? 18));
      const poNumber = `PO-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;

      const [poRow] = await tx
        .insert(purchaseOrders)
        .values({
          poNumber,
          supplierId: supId,
          status: initialStatus,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.grandTotal,
          notes: typeof notes === 'string' ? notes.trim() : '',
          orderDate: effectiveDate,
          receivedDate: initialStatus === 'Received' ? effectiveDate : '',
          createdBy: req.authUser?.fullName || 'ERP User',
        })
        .returning();

      for (const li of validatedItems) {
        await tx.insert(purchaseOrderItems).values({
          purchaseOrderId: poRow.id,
          productId: li.productId,
          quantity: li.quantity,
          unitCost: li.unitPrice,
          taxRate: li.taxRate,
          lineTotal: roundCurrency(li.quantity * li.unitPrice),
        });

        if (initialStatus === 'Received') {
          const prodRows = await tx.select().from(products).where(eq(products.id, li.productId)).limit(1);
          if (prodRows.length > 0) {
            const p = prodRows[0];
            const nextStock = p.currentStock + li.quantity;
            const [updatedProd] = await tx
              .update(products)
              .set({ currentStock: nextStock, purchasePrice: li.unitPrice, updatedAt: new Date() })
              .where(eq(products.id, p.id))
              .returning();

            await tx.insert(inventoryTransactions).values({
              productId: p.id,
              transactionType: 'Purchase Receipt',
              quantity: li.quantity,
              previousStock: p.currentStock,
              updatedStock: nextStock,
              referenceNumber: poNumber,
              notes: `Received from ${supRows[0].companyName}`,
              userId: req.authUser?.id ?? null,
              userName: req.authUser?.fullName ?? 'System',
            });
            await syncStockNotification(tx, updatedProd);
          }
        }
      }

      return poRow;
    });

    await recordAudit(req.authUser, 'PURCHASE_ORDER_CREATED', 'purchase_orders', String(created.id), `Created ${created.poNumber} (${created.status})`);
    res.status(201).json(created);
  } catch (error: any) {
    if (error?.message === 'SUPPLIER_NOT_FOUND') return res.status(404).json({ error: 'Selected supplier not found.' });
    if (error?.message === 'INVALID_LINE_ITEM') return res.status(400).json({ error: 'Each purchase line requires a valid product, positive quantity, and non-negative cost.' });
    console.error('Create purchase error:', error);
    res.status(500).json({ error: 'Failed to create purchase order.' });
  }
});

apiRouter.patch('/purchases/:id/status', requireAuth, requireRoles(['Admin', 'Manager', 'Inventory Staff']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const nextStatus = req.body?.status;
    const validStatuses = ['Pending', 'Approved', 'Ordered', 'Received', 'Cancelled'];
    if (!Number.isInteger(id) || !validStatuses.includes(nextStatus)) {
      return res.status(400).json({ error: 'Valid purchase order ID and status are required.' });
    }

    const result = await db.transaction(async (tx) => {
      const poRows = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
      if (poRows.length === 0) return { status: 404 as const, error: 'Purchase order not found.' };
      const po = poRows[0];

      if (po.status === 'Received' && nextStatus !== 'Received') {
        return { status: 400 as const, error: 'Received purchase orders cannot revert to an earlier status.' };
      }
      if (po.status === 'Cancelled') {
        return { status: 400 as const, error: 'Cancelled purchase orders cannot be modified.' };
      }

      const receivedDate = nextStatus === 'Received' ? new Date().toISOString().slice(0, 10) : po.receivedDate;
      const [updatedPo] = await tx
        .update(purchaseOrders)
        .set({ status: nextStatus, receivedDate, updatedAt: new Date() })
        .where(eq(purchaseOrders.id, id))
        .returning();

      // Automatically increase inventory when transitioning into Received
      if (po.status !== 'Received' && nextStatus === 'Received') {
        const items = await tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.purchaseOrderId, id));
        for (const item of items) {
          const prodRows = await tx.select().from(products).where(eq(products.id, item.productId)).limit(1);
          if (prodRows.length > 0) {
            const p = prodRows[0];
            const nextStock = p.currentStock + item.quantity;
            const [updatedProd] = await tx
              .update(products)
              .set({ currentStock: nextStock, updatedAt: new Date() })
              .where(eq(products.id, p.id))
              .returning();

            await tx.insert(inventoryTransactions).values({
              productId: p.id,
              transactionType: 'Purchase Receipt',
              quantity: item.quantity,
              previousStock: p.currentStock,
              updatedStock: nextStock,
              referenceNumber: po.poNumber,
              notes: `PO ${po.poNumber} marked Received`,
              userId: req.authUser?.id ?? null,
              userName: req.authUser?.fullName ?? 'System',
            });
            await syncStockNotification(tx, updatedProd);
          }
        }
      }

      return { status: 200 as const, po: updatedPo };
    });

    if (result.status !== 200) return res.status(result.status).json({ error: result.error });

    await recordAudit(
      req.authUser,
      'PURCHASE_STATUS_UPDATED',
      'purchase_orders',
      String(id),
      `${result.po.poNumber} -> ${result.po.status}`
    );
    res.json(result.po);
  } catch (error) {
    console.error('Update PO status error:', error);
    res.status(500).json({ error: 'Failed to update purchase order status.' });
  }
});

// ---------------------------------------------------------------------------
// Sales & Invoice Management Routes
// ---------------------------------------------------------------------------
apiRouter.get('/sales', requireAuth, async (_req, res) => {
  try {
    const [allSales, allItems, allCusts, allProds, allInvs] = await Promise.all([
      db.select().from(salesOrders).orderBy(desc(salesOrders.id)),
      db.select().from(salesOrderItems),
      db.select().from(customers),
      db.select().from(products),
      db.select().from(invoices),
    ]);

    const custMap = new Map(allCusts.map((c) => [c.id, c]));
    const prodMap = new Map(allProds.map((p) => [p.id, p]));
    const invBySale = new Map(allInvs.map((i) => [i.salesOrderId, i]));

    res.json(
      allSales.map((s) => ({
        ...s,
        customerName: custMap.get(s.customerId)?.name || 'Walk-in Customer',
        invoiceNumber: invBySale.get(s.id)?.invoiceNumber || '',
        invoiceId: invBySale.get(s.id)?.id || null,
        paidAmount: invBySale.get(s.id)?.paidAmount || 0,
        items: allItems
          .filter((i) => i.salesOrderId === s.id)
          .map((i) => ({
            ...i,
            productName: prodMap.get(i.productId)?.name || 'Product',
            sku: prodMap.get(i.productId)?.sku || '',
          })),
      }))
    );
  } catch (error) {
    console.error('Sales list error:', error);
    res.status(500).json({ error: 'Failed to fetch sales orders.' });
  }
});

apiRouter.post('/sales', requireAuth, requireRoles(['Admin', 'Manager', 'Sales Staff']), async (req: AuthRequest, res) => {
  try {
    const { customerId, items, discountAmount, gstRate, paymentStatus, paidAmount, paymentMethod, orderDate, notes } =
      req.body ?? {};

    const custId = Number(customerId);
    if (!Number.isInteger(custId) || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Customer and at least one product line item are required.' });
    }

    const validPaymentStatuses = ['Paid', 'Unpaid', 'Partially Paid'];
    const finalPaymentStatus = validPaymentStatuses.includes(paymentStatus) ? paymentStatus : 'Paid';
    const effectiveDate = typeof orderDate === 'string' && orderDate ? orderDate : new Date().toISOString().slice(0, 10);
    const allowNegativeStr = await getSettingValue('allowNegativeStock', 'false');
    const allowNegative = allowNegativeStr === 'true' && req.authUser?.roleName === 'Admin';
    const defaultGst = Number(await getSettingValue('defaultGstRate', '18'));
    const effectiveGstRate = gstRate !== undefined ? Number(gstRate) : defaultGst;

    const created = await db.transaction(async (tx) => {
      const custRows = await tx.select().from(customers).where(eq(customers.id, custId)).limit(1);
      if (custRows.length === 0) throw new Error('CUSTOMER_NOT_FOUND');

      const resolvedLines: Array<{
        product: typeof products.$inferSelect;
        quantity: number;
        unitPrice: number;
        costPrice: number;
        taxRate: number;
      }> = [];

      for (const line of items) {
        const pid = Number(line.productId);
        const qty = Math.trunc(Number(line.quantity));
        if (!Number.isInteger(pid) || qty <= 0) {
          throw new Error('INVALID_LINE_ITEM');
        }
        const prodRows = await tx.select().from(products).where(eq(products.id, pid)).limit(1);
        if (prodRows.length === 0) throw new Error('PRODUCT_NOT_FOUND');
        const prod = prodRows[0];

        if (prod.currentStock < qty && !allowNegative) {
          throw new Error(`INSUFFICIENT_STOCK:${prod.name} (Available: ${prod.currentStock}, Requested: ${qty})`);
        }

        const unitPrice = line.unitPrice !== undefined ? Number(line.unitPrice) : prod.sellingPrice;
        resolvedLines.push({
          product: prod,
          quantity: qty,
          unitPrice,
          costPrice: prod.purchasePrice,
          taxRate: line.taxRate !== undefined ? Number(line.taxRate) : effectiveGstRate,
        });
      }

      const totals = calculateOrderTotals(
        resolvedLines.map((l) => ({
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          costPrice: l.costPrice,
          taxRate: l.taxRate,
        })),
        Number(discountAmount || 0),
        effectiveGstRate
      );

      const suffix = String(Date.now()).slice(-5);
      const orderNumber = `SO-${new Date().getFullYear()}-${suffix}`;
      const invoiceNumber = `INV-${new Date().getFullYear()}-${suffix}`;

      const [soRow] = await tx
        .insert(salesOrders)
        .values({
          orderNumber,
          customerId: custId,
          paymentStatus: finalPaymentStatus,
          orderStatus: 'Confirmed',
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          gstAmount: totals.taxAmount,
          grandTotal: totals.grandTotal,
          cogsTotal: totals.cogsTotal,
          notes: typeof notes === 'string' ? notes.trim() : '',
          orderDate: effectiveDate,
          createdBy: req.authUser?.fullName || 'Sales Desk',
        })
        .returning();

      for (const l of resolvedLines) {
        await tx.insert(salesOrderItems).values({
          salesOrderId: soRow.id,
          productId: l.product.id,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          costPrice: l.costPrice,
          gstRate: l.taxRate,
          lineTotal: roundCurrency(l.quantity * l.unitPrice),
        });

        const nextStock = l.product.currentStock - l.quantity;
        const [updatedProd] = await tx
          .update(products)
          .set({ currentStock: nextStock, updatedAt: new Date() })
          .where(eq(products.id, l.product.id))
          .returning();

        await tx.insert(inventoryTransactions).values({
          productId: l.product.id,
          transactionType: 'Sale Dispatch',
          quantity: l.quantity,
          previousStock: l.product.currentStock,
          updatedStock: nextStock,
          referenceNumber: orderNumber,
          notes: `Sold to ${custRows[0].name}`,
          userId: req.authUser?.id ?? null,
          userName: req.authUser?.fullName ?? 'Sales Desk',
        });

        await syncStockNotification(tx, updatedProd);
      }

      const initialPaid =
        finalPaymentStatus === 'Paid'
          ? totals.grandTotal
          : finalPaymentStatus === 'Partially Paid'
            ? Math.min(totals.grandTotal, Math.max(0, Number(paidAmount || 0)))
            : 0;

      const dueDateObj = new Date(effectiveDate + 'T00:00:00Z');
      dueDateObj.setUTCDate(dueDateObj.getUTCDate() + 15);
      const dueDate = dueDateObj.toISOString().slice(0, 10);

      const [invRow] = await tx
        .insert(invoices)
        .values({
          invoiceNumber,
          salesOrderId: soRow.id,
          customerId: custId,
          invoiceDate: effectiveDate,
          dueDate,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          gstAmount: totals.taxAmount,
          grandTotal: totals.grandTotal,
          paidAmount: initialPaid,
          paymentStatus: finalPaymentStatus,
        })
        .returning();

      if (initialPaid > 0) {
        await tx.insert(payments).values({
          invoiceId: invRow.id,
          salesOrderId: soRow.id,
          amount: initialPaid,
          method: typeof paymentMethod === 'string' && paymentMethod ? paymentMethod : 'Bank Transfer',
          referenceNo: `PAY-${suffix}`,
          paymentDate: effectiveDate,
          recordedBy: req.authUser?.fullName || 'Sales Desk',
        });
      }

      return { salesOrder: soRow, invoice: invRow };
    });

    await recordAudit(
      req.authUser,
      'SALES_ORDER_CONFIRMED',
      'sales_orders',
      String(created.salesOrder.id),
      `Confirmed ${created.salesOrder.orderNumber} / ${created.invoice.invoiceNumber} (₹${created.salesOrder.grandTotal})`
    );
    res.status(201).json(created);
  } catch (error: any) {
    if (error?.message === 'CUSTOMER_NOT_FOUND') return res.status(404).json({ error: 'Selected customer not found.' });
    if (error?.message === 'PRODUCT_NOT_FOUND') return res.status(404).json({ error: 'One or more selected products not found.' });
    if (error?.message === 'INVALID_LINE_ITEM') return res.status(400).json({ error: 'Each sales line requires a valid product and positive quantity.' });
    if (typeof error?.message === 'string' && error.message.startsWith('INSUFFICIENT_STOCK:')) {
      return res.status(400).json({ error: error.message.replace('INSUFFICIENT_STOCK:', 'Insufficient stock for ') });
    }
    console.error('Create sales order error:', error);
    res.status(500).json({ error: 'Failed to create sales order.' });
  }
});

apiRouter.post('/sales/:id/payment', requireAuth, requireRoles(['Admin', 'Manager', 'Sales Staff']), async (req: AuthRequest, res) => {
  try {
    const saleId = Number(req.params.id);
    const amount = Number(req.body?.amount);
    const method = typeof req.body?.method === 'string' && req.body.method ? req.body.method : 'Bank Transfer';
    if (!Number.isInteger(saleId) || Number.isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Valid sales order ID and positive payment amount are required.' });
    }

    const updated = await db.transaction(async (tx) => {
      const invRows = await tx.select().from(invoices).where(eq(invoices.salesOrderId, saleId)).limit(1);
      if (invRows.length === 0) throw new Error('INVOICE_NOT_FOUND');
      const inv = invRows[0];

      const newPaid = roundCurrency(Math.min(inv.grandTotal, inv.paidAmount + amount));
      const newStatus = newPaid >= inv.grandTotal ? 'Paid' : newPaid > 0 ? 'Partially Paid' : 'Unpaid';

      const [updatedInv] = await tx
        .update(invoices)
        .set({ paidAmount: newPaid, paymentStatus: newStatus })
        .where(eq(invoices.id, inv.id))
        .returning();

      await tx
        .update(salesOrders)
        .set({ paymentStatus: newStatus, updatedAt: new Date() })
        .where(eq(salesOrders.id, saleId));

      await tx.insert(payments).values({
        invoiceId: inv.id,
        salesOrderId: saleId,
        amount: roundCurrency(amount),
        method,
        referenceNo: `PAY-${Date.now().toString().slice(-6)}`,
        paymentDate: new Date().toISOString().slice(0, 10),
        recordedBy: req.authUser?.fullName || 'Accounts',
      });

      return updatedInv;
    });

    await recordAudit(req.authUser, 'PAYMENT_RECORDED', 'invoices', String(updated.id), `Recorded ₹${amount} on ${updated.invoiceNumber}`);
    res.json(updated);
  } catch (error: any) {
    if (error?.message === 'INVOICE_NOT_FOUND') return res.status(404).json({ error: 'Invoice not found for sales order.' });
    console.error('Payment record error:', error);
    res.status(500).json({ error: 'Failed to record payment.' });
  }
});

apiRouter.get('/invoices', requireAuth, async (req, res) => {
  try {
    const search = ((req.query.search as string) || '').trim().toLowerCase();
    const [allInvs, allCusts, allSales, allItems, allProds, allSettings] = await Promise.all([
      db.select().from(invoices).orderBy(desc(invoices.id)),
      db.select().from(customers),
      db.select().from(salesOrders),
      db.select().from(salesOrderItems),
      db.select().from(products),
      db.select().from(systemSettings),
    ]);

    const custMap = new Map(allCusts.map((c) => [c.id, c]));
    const saleMap = new Map(allSales.map((s) => [s.id, s]));
    const prodMap = new Map(allProds.map((p) => [p.id, p]));
    const companySettings = Object.fromEntries(allSettings.map((s) => [s.key, s.value]));

    let result = allInvs.map((inv) => {
      const customer = custMap.get(inv.customerId);
      const sale = saleMap.get(inv.salesOrderId);
      const items = allItems
        .filter((item) => item.salesOrderId === inv.salesOrderId)
        .map((item) => ({
          ...item,
          productName: prodMap.get(item.productId)?.name || 'Product',
          sku: prodMap.get(item.productId)?.sku || '',
          unit: prodMap.get(item.productId)?.unit || 'Units',
        }));

      return {
        ...inv,
        orderNumber: sale?.orderNumber || '',
        customerName: customer?.name || 'Customer',
        customerEmail: customer?.email || '',
        customerPhone: customer?.phone || '',
        customerAddress: customer?.address || '',
        customerGstin: customer?.gstin || '',
        items,
        company: {
          name: companySettings.companyName || 'Inflexion Commerce Pvt. Ltd.',
          gstin: companySettings.companyGstin || '',
          address: companySettings.companyAddress || '',
          phone: companySettings.companyPhone || '',
          email: companySettings.companyEmail || '',
        },
      };
    });

    if (search) {
      result = result.filter(
        (i) =>
          i.invoiceNumber.toLowerCase().includes(search) ||
          i.orderNumber.toLowerCase().includes(search) ||
          i.customerName.toLowerCase().includes(search)
      );
    }

    res.json(result);
  } catch (error) {
    console.error('Invoices list error:', error);
    res.status(500).json({ error: 'Failed to load invoices.' });
  }
});

// ---------------------------------------------------------------------------
// Financial Management & Expenses Routes
// ---------------------------------------------------------------------------
apiRouter.get('/finance/summary', requireAuth, requireRoles(['Admin', 'Manager', 'Sales Staff']), async (req, res) => {
  try {
    const period = (req.query.period as string) || 'monthly';
    const [allSales, allPurchases, allExpenses, allInvs, allProds] = await Promise.all([
      db.select().from(salesOrders),
      db.select().from(purchaseOrders),
      db.select().from(expenses).orderBy(desc(expenses.expenseDate)),
      db.select().from(invoices),
      db.select().from(products),
    ]);

    const confirmedSales = allSales.filter((s) => s.orderStatus !== 'Cancelled');
    const validPurchases = allPurchases.filter((p) => p.status !== 'Cancelled');

    const netSales = roundCurrency(confirmedSales.reduce((s, o) => s + (o.subtotal - o.discountAmount), 0));
    const totalGstCollected = roundCurrency(confirmedSales.reduce((s, o) => s + o.gstAmount, 0));
    const totalGrossSales = roundCurrency(confirmedSales.reduce((s, o) => s + o.grandTotal, 0));
    const cogs = roundCurrency(confirmedSales.reduce((s, o) => s + o.cogsTotal, 0));
    const operatingExpenses = roundCurrency(allExpenses.reduce((s, e) => s + e.amount, 0));
    const purchaseExpenses = roundCurrency(validPurchases.reduce((s, p) => s + p.totalAmount, 0));
    const outstandingPayments = roundCurrency(
      allInvs.reduce((s, inv) => s + Math.max(0, inv.grandTotal - inv.paidAmount), 0)
    );
    const inventoryValuation = roundCurrency(
      allProds.reduce((s, p) => s + p.currentStock * p.purchasePrice, 0)
    );

    const pnl = calculateProfitAndLoss(netSales, cogs, operatingExpenses);

    // Group P&L by period (daily | monthly | annual)
    const keyFn = (dateStr: string) =>
      period === 'daily' ? dateStr : period === 'annual' ? dateStr.slice(0, 4) : dateStr.slice(0, 7);

    const map = new Map<string, { period: string; revenue: number; cogs: number; expenses: number; purchases: number }>();
    const getRow = (k: string) => {
      if (!map.has(k)) map.set(k, { period: k, revenue: 0, cogs: 0, expenses: 0, purchases: 0 });
      return map.get(k)!;
    };

    for (const s of confirmedSales) {
      const r = getRow(keyFn(s.orderDate));
      r.revenue = roundCurrency(r.revenue + (s.subtotal - s.discountAmount));
      r.cogs = roundCurrency(r.cogs + s.cogsTotal);
    }
    for (const e of allExpenses) {
      const r = getRow(keyFn(e.expenseDate));
      r.expenses = roundCurrency(r.expenses + e.amount);
    }
    for (const p of validPurchases) {
      const r = getRow(keyFn(p.orderDate));
      r.purchases = roundCurrency(r.purchases + p.totalAmount);
    }

    const breakdown = Array.from(map.values())
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((r) => {
        const subPnl = calculateProfitAndLoss(r.revenue, r.cogs, r.expenses);
        return {
          ...r,
          grossProfit: subPnl.grossProfit,
          netProfit: subPnl.netProfit,
          netMarginPct: subPnl.netMarginPct,
        };
      });

    res.json({
      summary: {
        ...pnl,
        totalGrossSales,
        totalGstCollected,
        purchaseExpenses,
        outstandingPayments,
        inventoryValuation,
      },
      breakdown,
      expenses: allExpenses,
    });
  } catch (error) {
    console.error('Finance summary error:', error);
    res.status(500).json({ error: 'Failed to load financial summary.' });
  }
});

apiRouter.post('/expenses', requireAuth, requireRoles(['Admin', 'Manager']), async (req: AuthRequest, res) => {
  try {
    const { category, title, amount, expenseDate, paymentMethod, referenceNo, notes } = req.body ?? {};
    const amt = Number(amount);
    if (!category || !title || Number.isNaN(amt) || amt <= 0) {
      return res.status(400).json({ error: 'Expense category, title, and positive amount are required.' });
    }
    const [created] = await db
      .insert(expenses)
      .values({
        category: String(category).trim(),
        title: String(title).trim(),
        amount: roundCurrency(amt),
        expenseDate: typeof expenseDate === 'string' && expenseDate ? expenseDate : new Date().toISOString().slice(0, 10),
        paymentMethod: typeof paymentMethod === 'string' && paymentMethod ? paymentMethod : 'Bank Transfer',
        referenceNo: typeof referenceNo === 'string' ? referenceNo.trim() : `EXP-${Date.now().toString().slice(-4)}`,
        notes: typeof notes === 'string' ? notes.trim() : '',
        recordedBy: req.authUser?.fullName || 'Finance',
      })
      .returning();

    await recordAudit(req.authUser, 'EXPENSE_RECORDED', 'expenses', String(created.id), `${created.title} (₹${created.amount})`);
    res.status(201).json(created);
  } catch (error) {
    console.error('Create expense error:', error);
    res.status(500).json({ error: 'Failed to record expense.' });
  }
});

apiRouter.delete('/expenses/:id', requireAuth, requireRoles(['Admin', 'Manager']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid expense ID.' });
    await db.delete(expenses).where(eq(expenses.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete expense error:', error);
    res.status(500).json({ error: 'Failed to delete expense.' });
  }
});

// ---------------------------------------------------------------------------
// Reports, Forecasting & Power BI Export Routes
// ---------------------------------------------------------------------------
apiRouter.get('/reports/forecast', requireAuth, async (_req, res) => {
  try {
    const [allSales, allSaleItems, allProds] = await Promise.all([
      db.select().from(salesOrders),
      db.select().from(salesOrderItems),
      db.select().from(products),
    ]);

    const confirmedSales = allSales.filter((s) => s.orderStatus !== 'Cancelled');
    const saleMonthMap = new Map(confirmedSales.map((s) => [s.id, s.orderDate.slice(0, 7)]));
    const monthlyAgg = new Map<string, { month: string; revenue: number; unitsSold: number }>();

    for (const s of confirmedSales) {
      const m = s.orderDate.slice(0, 7);
      const cur = monthlyAgg.get(m) || { month: m, revenue: 0, unitsSold: 0 };
      cur.revenue = roundCurrency(cur.revenue + (s.subtotal - s.discountAmount));
      monthlyAgg.set(m, cur);
    }

    for (const item of allSaleItems) {
      const m = saleMonthMap.get(item.salesOrderId);
      if (!m) continue;
      const cur = monthlyAgg.get(m);
      if (cur) cur.unitsSold += item.quantity;
    }

    const forecastResult = computeMovingAverageForecast(Array.from(monthlyAgg.values()), 3, 3);

    // Per-product demand & inventory requirement estimation
    const prodAgg = new Map<number, number>();
    for (const item of allSaleItems) {
      if (!saleMonthMap.has(item.salesOrderId)) continue;
      prodAgg.set(item.productId, (prodAgg.get(item.productId) || 0) + item.quantity);
    }
    const monthsCount = Math.max(1, monthlyAgg.size);

    const productDemand = allProds
      .map((p) => {
        const totalUnits = prodAgg.get(p.id) || 0;
        const avgMonthlyUnits = roundCurrency(totalUnits / monthsCount);
        const projectedNextQuarter = Math.ceil(avgMonthlyUnits * 3);
        const estimatedRestockNeeded = Math.max(0, projectedNextQuarter - p.currentStock);
        return {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          currentStock: p.currentStock,
          minStockLevel: p.minStockLevel,
          totalHistoricalUnits: totalUnits,
          avgMonthlyDemand: avgMonthlyUnits,
          projectedNextQuarterDemand: projectedNextQuarter,
          estimatedRestockNeeded,
        };
      })
      .sort((a, b) => b.avgMonthlyDemand - a.avgMonthlyDemand);

    res.json({
      forecast: forecastResult,
      productDemand,
    });
  } catch (error) {
    console.error('Forecast error:', error);
    res.status(500).json({ error: 'Failed to generate sales forecast.' });
  }
});

apiRouter.get('/reports/sales', requireAuth, async (req, res) => {
  try {
    const startDate = (req.query.startDate as string) || '';
    const endDate = (req.query.endDate as string) || '';
    const [allSales, allCusts] = await Promise.all([
      db.select().from(salesOrders).orderBy(desc(salesOrders.orderDate)),
      db.select().from(customers),
    ]);
    const custMap = new Map(allCusts.map((c) => [c.id, c.name]));
    const rows = allSales
      .filter((s) => (!startDate || s.orderDate >= startDate) && (!endDate || s.orderDate <= endDate))
      .map((s) => ({
        orderNumber: s.orderNumber,
        orderDate: s.orderDate,
        customerName: custMap.get(s.customerId) || 'Customer',
        subtotal: s.subtotal,
        discountAmount: s.discountAmount,
        gstAmount: s.gstAmount,
        grandTotal: s.grandTotal,
        cogsTotal: s.cogsTotal,
        grossProfit: roundCurrency(s.subtotal - s.discountAmount - s.cogsTotal),
        paymentStatus: s.paymentStatus,
      }));
    res.json(rows);
  } catch (error) {
    console.error('Sales report error:', error);
    res.status(500).json({ error: 'Failed to generate sales report.' });
  }
});

apiRouter.get('/reports/purchases', requireAuth, async (req, res) => {
  try {
    const startDate = (req.query.startDate as string) || '';
    const endDate = (req.query.endDate as string) || '';
    const [allPOs, allSups] = await Promise.all([
      db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.orderDate)),
      db.select().from(suppliers),
    ]);
    const supMap = new Map(allSups.map((s) => [s.id, s.companyName]));
    const rows = allPOs
      .filter((p) => (!startDate || p.orderDate >= startDate) && (!endDate || p.orderDate <= endDate))
      .map((p) => ({
        poNumber: p.poNumber,
        orderDate: p.orderDate,
        receivedDate: p.receivedDate,
        supplierName: supMap.get(p.supplierId) || 'Supplier',
        status: p.status,
        subtotal: p.subtotal,
        taxAmount: p.taxAmount,
        totalAmount: p.totalAmount,
      }));
    res.json(rows);
  } catch (error) {
    console.error('Purchase report error:', error);
    res.status(500).json({ error: 'Failed to generate purchase report.' });
  }
});

apiRouter.get('/reports/profit-loss', requireAuth, async (_req, res) => {
  try {
    const [allSales, allExpenses] = await Promise.all([db.select().from(salesOrders), db.select().from(expenses)]);
    const confirmed = allSales.filter((s) => s.orderStatus !== 'Cancelled');
    const netSales = roundCurrency(confirmed.reduce((s, o) => s + (o.subtotal - o.discountAmount), 0));
    const cogs = roundCurrency(confirmed.reduce((s, o) => s + o.cogsTotal, 0));
    const operatingExpenses = roundCurrency(allExpenses.reduce((s, e) => s + e.amount, 0));
    res.json(calculateProfitAndLoss(netSales, cogs, operatingExpenses));
  } catch (error) {
    console.error('Profit loss report error:', error);
    res.status(500).json({ error: 'Failed to generate Profit & Loss report.' });
  }
});

apiRouter.get('/reports/powerbi-export', requireAuth, async (_req, res) => {
  try {
    const [allProds, allCats, allSups, allCusts, allSales, allSaleItems, allPOs, allExpenses] = await Promise.all([
      db.select().from(products),
      db.select().from(categories),
      db.select().from(suppliers),
      db.select().from(customers),
      db.select().from(salesOrders),
      db.select().from(salesOrderItems),
      db.select().from(purchaseOrders),
      db.select().from(expenses),
    ]);
    res.json({
      schemaVersion: '1.0',
      generatedAt: new Date().toISOString(),
      source: 'Smart Inventory & Business Management System',
      dimensions: {
        products: allProds,
        categories: allCats,
        suppliers: allSups,
        customers: allCusts,
      },
      facts: {
        salesOrders: allSales,
        salesOrderItems: allSaleItems,
        purchaseOrders: allPOs,
        expenses: allExpenses,
      },
    });
  } catch (error) {
    console.error('Power BI export error:', error);
    res.status(500).json({ error: 'Failed to export Power BI dataset.' });
  }
});

// ---------------------------------------------------------------------------
// Notifications, Settings, Users & Audit Logs Routes
// ---------------------------------------------------------------------------
apiRouter.get('/notifications', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(40);
    res.json(rows);
  } catch (error) {
    console.error('Notifications error:', error);
    res.status(500).json({ error: 'Failed to fetch notifications.' });
  }
});

apiRouter.patch('/notifications/:id/read', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid notification ID.' });
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

apiRouter.post('/notifications/mark-all-read', requireAuth, async (_req, res) => {
  try {
    await db.update(notifications).set({ isRead: true });
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark all read error:', error);
    res.status(500).json({ error: 'Failed to update notifications.' });
  }
});

apiRouter.get('/settings', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(systemSettings);
    res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  } catch (error) {
    console.error('Settings fetch error:', error);
    res.status(500).json({ error: 'Failed to load settings.' });
  }
});

apiRouter.put('/settings', requireAuth, requireRoles(['Admin']), async (req: AuthRequest, res) => {
  try {
    const allowedKeys = [
      'companyName',
      'companyGstin',
      'companyAddress',
      'companyPhone',
      'companyEmail',
      'allowNegativeStock',
      'defaultGstRate',
      'currencySymbol',
    ];
    const body = req.body ?? {};
    for (const key of allowedKeys) {
      if (body[key] !== undefined) {
        const val = String(body[key]);
        await db
          .insert(systemSettings)
          .values({ key, value: val, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: { value: val, updatedAt: new Date() },
          });
      }
    }
    await recordAudit(req.authUser, 'SETTINGS_UPDATED', 'system_settings', 'global', 'Updated workspace configuration');
    const rows = await db.select().from(systemSettings);
    res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ error: 'Failed to update settings.' });
  }
});

apiRouter.get('/users', requireAuth, requireRoles(['Admin', 'Manager']), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        fullName: users.fullName,
        email: users.email,
        roleName: users.roleName,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(users.id);
    res.json(rows);
  } catch (error) {
    console.error('Users list error:', error);
    res.status(500).json({ error: 'Failed to fetch users.' });
  }
});

apiRouter.patch('/users/:id/role', requireAuth, requireRoles(['Admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { roleName, isActive } = req.body ?? {};
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid user ID.' });

    const targetRows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (targetRows.length === 0) return res.status(404).json({ error: 'User not found.' });

    let nextRoleId = targetRows[0].roleId;
    let nextRoleName = targetRows[0].roleName;
    if (typeof roleName === 'string' && ROLE_PERMISSIONS[roleName]) {
      const rRows = await db.select().from(roles).where(eq(roles.name, roleName)).limit(1);
      if (rRows.length > 0) {
        nextRoleId = rRows[0].id;
        nextRoleName = rRows[0].name;
      }
    }

    const nextActive = typeof isActive === 'boolean' ? isActive : targetRows[0].isActive;
    const [updated] = await db
      .update(users)
      .set({ roleId: nextRoleId, roleName: nextRoleName, isActive: nextActive, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        uid: users.uid,
        fullName: users.fullName,
        email: users.email,
        roleName: users.roleName,
        isActive: users.isActive,
      });

    await recordAudit(req.authUser, 'USER_ROLE_UPDATED', 'users', String(id), `Role -> ${updated.roleName}, Active -> ${updated.isActive}`);
    res.json(updated);
  } catch (error) {
    console.error('Update user role error:', error);
    res.status(500).json({ error: 'Failed to update user role.' });
  }
});

apiRouter.get('/audit-logs', requireAuth, requireRoles(['Admin', 'Manager']), async (_req, res) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
    res.json(rows);
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ error: 'Failed to fetch audit logs.' });
  }
});

// Suppress unused import warnings while keeping Drizzle query helpers handy
void and;
void gte;
void ilike;
void lte;
void or;
