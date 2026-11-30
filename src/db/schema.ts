import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// 1. Roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').notNull(),
  permissions: text('permissions').notNull(), // JSON array of permission strings
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Users
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase UID or local UUID
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'), // Nullable for Google Sign-In accounts
  roleId: integer('role_id')
    .references(() => roles.id)
    .notNull(),
  roleName: text('role_name').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. Categories
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. Suppliers
export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  supplierCode: text('supplier_code').notNull().unique(),
  name: text('name').notNull(),
  companyName: text('company_name').notNull(),
  contactNumber: text('contact_number').notNull(),
  email: text('email').notNull(),
  address: text('address').notNull(),
  gstin: text('gstin').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 5. Products
export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  sku: text('sku').notNull().unique(),
  barcode: text('barcode').default('').notNull(),
  name: text('name').notNull(),
  categoryId: integer('category_id')
    .references(() => categories.id)
    .notNull(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id)
    .notNull(),
  description: text('description').default('').notNull(),
  purchasePrice: doublePrecision('purchase_price').notNull(),
  sellingPrice: doublePrecision('selling_price').notNull(),
  currentStock: integer('current_stock').default(0).notNull(),
  minStockLevel: integer('min_stock_level').default(10).notNull(),
  unit: text('unit').default('Units').notNull(),
  imageUrl: text('image_url').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 6. Inventory Transactions
export const inventoryTransactions = pgTable('inventory_transactions', {
  id: serial('id').primaryKey(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  transactionType: text('transaction_type').notNull(), // 'Stock In' | 'Stock Out' | 'Adjustment' | 'Transfer' | 'Purchase Receipt' | 'Sale Dispatch'
  quantity: integer('quantity').notNull(),
  previousStock: integer('previous_stock').notNull(),
  updatedStock: integer('updated_stock').notNull(),
  referenceNumber: text('reference_number').notNull(),
  notes: text('notes').default('').notNull(),
  userId: integer('user_id').references(() => users.id),
  userName: text('user_name').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Customers
export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  customerCode: text('customer_code').notNull().unique(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  address: text('address').notNull(),
  gstin: text('gstin').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 8. Purchase Orders
export const purchaseOrders = pgTable('purchase_orders', {
  id: serial('id').primaryKey(),
  poNumber: text('po_number').notNull().unique(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id)
    .notNull(),
  status: text('status').default('Pending').notNull(), // 'Pending' | 'Approved' | 'Ordered' | 'Received' | 'Cancelled'
  subtotal: doublePrecision('subtotal').notNull(),
  discountAmount: doublePrecision('discount_amount').default(0).notNull(),
  taxAmount: doublePrecision('tax_amount').default(0).notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  notes: text('notes').default('').notNull(),
  orderDate: text('order_date').notNull(), // YYYY-MM-DD
  receivedDate: text('received_date').default('').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 9. Purchase Order Items
export const purchaseOrderItems = pgTable('purchase_order_items', {
  id: serial('id').primaryKey(),
  purchaseOrderId: integer('purchase_order_id')
    .references(() => purchaseOrders.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  quantity: integer('quantity').notNull(),
  unitCost: doublePrecision('unit_cost').notNull(),
  taxRate: doublePrecision('tax_rate').default(18).notNull(),
  lineTotal: doublePrecision('line_total').notNull(),
});

// 10. Sales Orders
export const salesOrders = pgTable('sales_orders', {
  id: serial('id').primaryKey(),
  orderNumber: text('order_number').notNull().unique(),
  customerId: integer('customer_id')
    .references(() => customers.id)
    .notNull(),
  paymentStatus: text('payment_status').default('Paid').notNull(), // 'Paid' | 'Unpaid' | 'Partially Paid'
  orderStatus: text('order_status').default('Confirmed').notNull(), // 'Confirmed' | 'Cancelled'
  subtotal: doublePrecision('subtotal').notNull(),
  discountAmount: doublePrecision('discount_amount').default(0).notNull(),
  gstAmount: doublePrecision('gst_amount').default(0).notNull(),
  grandTotal: doublePrecision('grand_total').notNull(),
  cogsTotal: doublePrecision('cogs_total').default(0).notNull(),
  notes: text('notes').default('').notNull(),
  orderDate: text('order_date').notNull(), // YYYY-MM-DD
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 11. Sales Order Items
export const salesOrderItems = pgTable('sales_order_items', {
  id: serial('id').primaryKey(),
  salesOrderId: integer('sales_order_id')
    .references(() => salesOrders.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  quantity: integer('quantity').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
  costPrice: doublePrecision('cost_price').notNull(),
  gstRate: doublePrecision('gst_rate').default(18).notNull(),
  lineTotal: doublePrecision('line_total').notNull(),
});

// 12. Invoices
export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  salesOrderId: integer('sales_order_id')
    .references(() => salesOrders.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id')
    .references(() => customers.id)
    .notNull(),
  invoiceDate: text('invoice_date').notNull(),
  dueDate: text('due_date').notNull(),
  subtotal: doublePrecision('subtotal').notNull(),
  discountAmount: doublePrecision('discount_amount').default(0).notNull(),
  gstAmount: doublePrecision('gst_amount').default(0).notNull(),
  grandTotal: doublePrecision('grand_total').notNull(),
  paidAmount: doublePrecision('paid_amount').default(0).notNull(),
  paymentStatus: text('payment_status').notNull(),
  terms: text('terms').default('Payment due within 15 days. Goods once sold will not be taken back without prior authorization.').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 13. Payments
export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id')
    .references(() => invoices.id, { onDelete: 'cascade' })
    .notNull(),
  salesOrderId: integer('sales_order_id')
    .references(() => salesOrders.id, { onDelete: 'cascade' })
    .notNull(),
  amount: doublePrecision('amount').notNull(),
  method: text('method').default('Bank Transfer').notNull(),
  referenceNo: text('reference_no').default('').notNull(),
  paymentDate: text('payment_date').notNull(),
  recordedBy: text('recorded_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 14. Expenses
export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  category: text('category').notNull(),
  title: text('title').notNull(),
  amount: doublePrecision('amount').notNull(),
  expenseDate: text('expense_date').notNull(),
  paymentMethod: text('payment_method').default('Bank Transfer').notNull(),
  referenceNo: text('reference_no').default('').notNull(),
  notes: text('notes').default('').notNull(),
  recordedBy: text('recorded_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 15. Notifications
export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  type: text('type').notNull(), // 'LOW_STOCK' | 'OUT_OF_STOCK' | 'SYSTEM'
  title: text('title').notNull(),
  message: text('message').notNull(),
  productId: integer('product_id').references(() => products.id, { onDelete: 'cascade' }),
  severity: text('severity').default('warning').notNull(), // 'warning' | 'critical' | 'info'
  isRead: boolean('is_read').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 16. Audit Logs
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  userName: text('user_name').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').default('').notNull(),
  details: text('details').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 17. System Settings
export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Relations
export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, { fields: [products.categoryId], references: [categories.id] }),
  supplier: one(suppliers, { fields: [products.supplierId], references: [suppliers.id] }),
  inventoryTransactions: many(inventoryTransactions),
}));

export const purchaseOrdersRelations = relations(purchaseOrders, ({ one, many }) => ({
  supplier: one(suppliers, { fields: [purchaseOrders.supplierId], references: [suppliers.id] }),
  items: many(purchaseOrderItems),
}));

export const salesOrdersRelations = relations(salesOrders, ({ one, many }) => ({
  customer: one(customers, { fields: [salesOrders.customerId], references: [customers.id] }),
  items: many(salesOrderItems),
}));
