import { count } from 'drizzle-orm';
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
  salesOrderItems,
  salesOrders,
  suppliers,
  systemSettings,
} from '../db/schema.ts';
import { ensureRolesExist } from './auth.ts';
import { calculateOrderTotals, evaluateStockAlert } from '../utils/erpMath.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  await ensureRolesExist();

  const existingCatCount = await db.select({ value: count() }).from(categories);
  if (Number(existingCatCount[0]?.value || 0) > 0) {
    return;
  }

  // 1. System Settings
  const defaultSettings = [
    { key: 'companyName', value: 'Inflexion Commerce Pvt. Ltd.' },
    { key: 'companyGstin', value: '29AABCI1681G1Z8' },
    { key: 'companyAddress', value: '420 Industrial Estate, Phase II, Bengaluru 560058' },
    { key: 'companyPhone', value: '+91 80 4128 9000' },
    { key: 'companyEmail', value: 'billing@inflexion-erp.com' },
    { key: 'allowNegativeStock', value: 'false' },
    { key: 'defaultGstRate', value: '18' },
    { key: 'currencySymbol', value: '₹' },
  ];
  for (const s of defaultSettings) {
    await db.insert(systemSettings).values(s).onConflictDoNothing({ target: systemSettings.key });
  }

  // 2. Categories (5)
  const insertedCategories = await db
    .insert(categories)
    .values([
      { name: 'Electronics & IT', description: 'Point-of-sale terminals, scanners, routers, and monitors' },
      { name: 'Office Furniture', description: 'Ergonomic seating, standing desks, and modular storage' },
      { name: 'Packaging & Logistics', description: 'Corrugated cartons, thermal labels, and stretch film' },
      { name: 'Industrial Hardware', description: 'Pallet jacks, digital scales, and shelving racks' },
      { name: 'Consumables & Supplies', description: 'Printer cartridges, thermal paper rolls, and safety gear' },
    ])
    .returning();

  const catMap = Object.fromEntries(insertedCategories.map((c) => [c.name, c.id]));

  // 3. Suppliers (5)
  const insertedSuppliers = await db
    .insert(suppliers)
    .values([
      {
        supplierCode: 'SUP-101',
        name: 'Rajesh Kulkarni',
        companyName: 'Apex Microelectronics Ltd.',
        contactNumber: '+91 98450 11201',
        email: 'orders@apexmicro.in',
        address: 'Plot 18, Peenya Industrial Area, Bengaluru 560058',
        gstin: '29AAACA4821M1Z2',
      },
      {
        supplierCode: 'SUP-102',
        name: 'Meera Nair',
        companyName: 'ErgoCraft Workspace Systems',
        contactNumber: '+91 98201 44510',
        email: 'supply@ergocraft.co.in',
        address: 'Sector 14, MIDC Industrial Park, Pune 411019',
        gstin: '27AABCE9012K1Z9',
      },
      {
        supplierCode: 'SUP-103',
        name: 'Vikramjit Singh',
        companyName: 'PackWell Industrial Cartons',
        contactNumber: '+91 98112 77890',
        email: 'sales@packwell.in',
        address: 'B-42 Okhla Industrial Estate Phase III, New Delhi 110020',
        gstin: '07AAACP3318L1Z5',
      },
      {
        supplierCode: 'SUP-104',
        name: 'Ananya Deshmukh',
        companyName: 'TitanRack Material Handling',
        contactNumber: '+91 97654 22319',
        email: 'dispatch@titanrack.in',
        address: '109 Ambattur Industrial Estate, Chennai 600058',
        gstin: '33AAACT7741D1Z1',
      },
      {
        supplierCode: 'SUP-105',
        name: 'Suresh Agarwal',
        companyName: 'Metro Office & Print Consumables',
        contactNumber: '+91 98300 66541',
        email: 'b2b@metroconsumables.in',
        address: '214 Salt Lake Electronics Complex, Kolkata 700091',
        gstin: '19AABCM6120Q1Z4',
      },
    ])
    .returning();

  const supMap = Object.fromEntries(insertedSuppliers.map((s) => [s.supplierCode, s.id]));

  // 4. Customers (10)
  const insertedCustomers = await db
    .insert(customers)
    .values([
      {
        customerCode: 'CUST-201',
        name: 'Kaveri Retail Enterprises',
        phone: '+91 98451 90011',
        email: 'procurement@kaveriretail.in',
        address: '12 MG Road, Bengaluru 560001',
        gstin: '29AAACK1234F1Z1',
      },
      {
        customerCode: 'CUST-202',
        name: 'BlueWave Logistics Hub',
        phone: '+91 98204 88122',
        email: 'ops@bluewavelogistics.in',
        address: 'Plot 7, JNPT Logistics Park, Navi Mumbai 400707',
        gstin: '27AAACB5541G1Z8',
      },
      {
        customerCode: 'CUST-203',
        name: 'Horizon Tech Parks Pvt Ltd',
        phone: '+91 98802 33144',
        email: 'facilities@horizontech.in',
        address: 'Tower B, HITEC City, Hyderabad 500081',
        gstin: '36AAACH8810H1Z3',
      },
      {
        customerCode: 'CUST-204',
        name: 'GreenLeaf Organics Mart',
        phone: '+91 98109 55123',
        email: 'store@greenleaforganics.in',
        address: '45 Cyber Hub Lane, Gurugram 122002',
        gstin: '06AAACG4412J1Z6',
      },
      {
        customerCode: 'CUST-205',
        name: 'Southern Precision Pharma',
        phone: '+91 94440 12098',
        email: 'admin@southernpharma.in',
        address: '88 Guindy Industrial Park, Chennai 600032',
        gstin: '33AAACS6721M1Z2',
      },
      {
        customerCode: 'CUST-206',
        name: 'Deccan Mart Superstores',
        phone: '+91 98220 44190',
        email: 'buying@deccanmart.in',
        address: 'FC Road Commercial Plaza, Pune 411004',
        gstin: '27AAACD1198N1Z7',
      },
      {
        customerCode: 'CUST-207',
        name: 'NorthStar E-Commerce Fulfillment',
        phone: '+91 98180 77341',
        email: 'supply@northstarfulfill.in',
        address: 'Sector 62 Industrial Zone, Noida 201309',
        gstin: '09AAACN9912P1Z4',
      },
      {
        customerCode: 'CUST-208',
        name: 'Vanguard Auto Components',
        phone: '+91 98401 66210',
        email: 'stores@vanguardauto.in',
        address: 'Sriperumbudur Auto Corridor, Tamil Nadu 602105',
        gstin: '33AAACV3102R1Z9',
      },
      {
        customerCode: 'CUST-209',
        name: 'SilverLine Diagnostics Network',
        phone: '+91 98311 45012',
        email: 'purchase@silverlinedx.in',
        address: 'Park Street Medical Arcade, Kolkata 700016',
        gstin: '19AAACS8812T1Z0',
      },
      {
        customerCode: 'CUST-210',
        name: 'Western Coast Apparel Co.',
        phone: '+91 98250 19834',
        email: 'warehouse@westerncoast.in',
        address: 'SG Highway Trade Center, Ahmedabad 380054',
        gstin: '24AAACW2201V1Z5',
      },
    ])
    .returning();

  // 5. Products (22 products across 5 categories; includes low-stock and out-of-stock examples)
  const productSeeds = [
    {
      sku: 'ELC-1001',
      barcode: '890100100101',
      name: '2D Wireless Barcode Scanner Pro',
      categoryId: catMap['Electronics & IT'],
      supplierId: supMap['SUP-101'],
      description: 'Dual-mode Bluetooth & 2.4GHz omnidirectional QR/1D scanner with charging cradle.',
      purchasePrice: 2800,
      sellingPrice: 4250,
      currentStock: 42,
      minStockLevel: 12,
      unit: 'Units',
    },
    {
      sku: 'ELC-1002',
      barcode: '890100100102',
      name: 'Thermal Receipt & Label Printer 80mm',
      categoryId: catMap['Electronics & IT'],
      supplierId: supMap['SUP-101'],
      description: 'High-speed USB + LAN thermal POS printer with auto-cutter.',
      purchasePrice: 5200,
      sellingPrice: 7800,
      currentStock: 26,
      minStockLevel: 10,
      unit: 'Units',
    },
    {
      sku: 'ELC-1003',
      barcode: '890100100103',
      name: 'Enterprise Dual-Band PoE Access Point',
      categoryId: catMap['Electronics & IT'],
      supplierId: supMap['SUP-101'],
      description: 'Wi-Fi 6 warehouse coverage access point with ceiling mount kit.',
      purchasePrice: 6400,
      sellingPrice: 9500,
      currentStock: 6,
      minStockLevel: 10,
      unit: 'Units',
    },
    {
      sku: 'ELC-1004',
      barcode: '890100100104',
      name: '24-Inch IPS Inventory Terminal Monitor',
      categoryId: catMap['Electronics & IT'],
      supplierId: supMap['SUP-101'],
      description: 'Anti-glare Full HD workstation display with VESA mount.',
      purchasePrice: 8100,
      sellingPrice: 11900,
      currentStock: 18,
      minStockLevel: 8,
      unit: 'Units',
    },
    {
      sku: 'ELC-1005',
      barcode: '890100100105',
      name: 'Smart RFID Handheld Inventory Reader',
      categoryId: catMap['Electronics & IT'],
      supplierId: supMap['SUP-101'],
      description: 'UHF RFID long-range stock counter with Android sync.',
      purchasePrice: 14500,
      sellingPrice: 21500,
      currentStock: 0,
      minStockLevel: 5,
      unit: 'Units',
    },
    {
      sku: 'FRN-2001',
      barcode: '890100200201',
      name: 'ErgoMesh High-Back Task Chair',
      categoryId: catMap['Office Furniture'],
      supplierId: supMap['SUP-102'],
      description: 'Breathable lumbar-support ergonomic chair with aluminum base.',
      purchasePrice: 6800,
      sellingPrice: 10400,
      currentStock: 34,
      minStockLevel: 10,
      unit: 'Units',
    },
    {
      sku: 'FRN-2002',
      barcode: '890100200202',
      name: 'Motorized Sit-Stand Desk Frame 150cm',
      categoryId: catMap['Office Furniture'],
      supplierId: supMap['SUP-102'],
      description: 'Dual-motor height adjustable workstation with matte walnut top.',
      purchasePrice: 15500,
      sellingPrice: 22900,
      currentStock: 15,
      minStockLevel: 6,
      unit: 'Units',
    },
    {
      sku: 'FRN-2003',
      barcode: '890100200203',
      name: '3-Drawer Steel Mobile Pedestal',
      categoryId: catMap['Office Furniture'],
      supplierId: supMap['SUP-102'],
      description: 'Central lockable under-desk steel cabinet on heavy-duty casters.',
      purchasePrice: 3900,
      sellingPrice: 5950,
      currentStock: 28,
      minStockLevel: 8,
      unit: 'Units',
    },
    {
      sku: 'FRN-2004',
      barcode: '890100200204',
      name: 'Modular Conference Table 8-Seater',
      categoryId: catMap['Office Furniture'],
      supplierId: supMap['SUP-102'],
      description: 'Cable-managed boardroom table with powder-coated steel legs.',
      purchasePrice: 24000,
      sellingPrice: 34500,
      currentStock: 5,
      minStockLevel: 4,
      unit: 'Units',
    },
    {
      sku: 'PKG-3001',
      barcode: '890100300301',
      name: '5-Ply Heavy Duty Shipping Cartons (Pack of 25)',
      categoryId: catMap['Packaging & Logistics'],
      supplierId: supMap['SUP-103'],
      description: '18x14x12 inch kraft corrugated shipping boxes for e-commerce.',
      purchasePrice: 1150,
      sellingPrice: 1750,
      currentStock: 140,
      minStockLevel: 40,
      unit: 'Packs',
    },
    {
      sku: 'PKG-3002',
      barcode: '890100300302',
      name: 'Industrial Stretch Pallet Wrap 500mm',
      categoryId: catMap['Packaging & Logistics'],
      supplierId: supMap['SUP-103'],
      description: '23-micron high-cling LLDPE pallet wrapping film roll (300m).',
      purchasePrice: 420,
      sellingPrice: 680,
      currentStock: 85,
      minStockLevel: 30,
      unit: 'Rolls',
    },
    {
      sku: 'PKG-3003',
      barcode: '890100300303',
      name: 'Direct Thermal Shipping Labels 4x6 (1000/Roll)',
      categoryId: catMap['Packaging & Logistics'],
      supplierId: supMap['SUP-103'],
      description: 'Perforated adhesive courier shipping labels compatible with Zebra/TSC.',
      purchasePrice: 290,
      sellingPrice: 490,
      currentStock: 18,
      minStockLevel: 25,
      unit: 'Rolls',
    },
    {
      sku: 'PKG-3004',
      barcode: '890100300304',
      name: 'Tamper-Evident Security Courier Bags (100/Pack)',
      categoryId: catMap['Packaging & Logistics'],
      supplierId: supMap['SUP-103'],
      description: 'Waterproof 60-micron poly mailers with POD document sleeve.',
      purchasePrice: 380,
      sellingPrice: 620,
      currentStock: 92,
      minStockLevel: 25,
      unit: 'Packs',
    },
    {
      sku: 'PKG-3005',
      barcode: '890100300305',
      name: 'Acrylic Heavy-Duty Packing Tape (Box of 36)',
      categoryId: catMap['Packaging & Logistics'],
      supplierId: supMap['SUP-103'],
      description: '48mm x 65m clear BOPP carton sealing tape.',
      purchasePrice: 920,
      sellingPrice: 1450,
      currentStock: 44,
      minStockLevel: 15,
      unit: 'Boxes',
    },
    {
      sku: 'HDW-4001',
      barcode: '890100400401',
      name: 'Hydraulic Hand Pallet Jack 2500kg',
      categoryId: catMap['Industrial Hardware'],
      supplierId: supMap['SUP-104'],
      description: 'Polyurethane tandem wheel pallet truck with ergonomic handle.',
      purchasePrice: 16800,
      sellingPrice: 24500,
      currentStock: 9,
      minStockLevel: 4,
      unit: 'Units',
    },
    {
      sku: 'HDW-4002',
      barcode: '890100400402',
      name: 'Digital Platform Weighing Scale 300kg',
      categoryId: catMap['Industrial Hardware'],
      supplierId: supMap['SUP-104'],
      description: 'Stainless steel warehouse platform scale with backlit LED display.',
      purchasePrice: 4600,
      sellingPrice: 6900,
      currentStock: 14,
      minStockLevel: 5,
      unit: 'Units',
    },
    {
      sku: 'HDW-4003',
      barcode: '890100400403',
      name: '5-Tier Boltless Warehouse Shelving Rack',
      categoryId: catMap['Industrial Hardware'],
      supplierId: supMap['SUP-104'],
      description: 'Heavy-duty powder-coated steel rack (200kg per shelf capacity).',
      purchasePrice: 5400,
      sellingPrice: 8200,
      currentStock: 7,
      minStockLevel: 10,
      unit: 'Units',
    },
    {
      sku: 'HDW-4004',
      barcode: '890100400404',
      name: 'Foldable Aluminum Platform Trolley 150kg',
      categoryId: catMap['Industrial Hardware'],
      supplierId: supMap['SUP-104'],
      description: 'Quiet rubber-caster warehouse picking cart.',
      purchasePrice: 2650,
      sellingPrice: 4100,
      currentStock: 21,
      minStockLevel: 8,
      unit: 'Units',
    },
    {
      sku: 'CON-5001',
      barcode: '890100500501',
      name: 'A4 80GSM Copier Paper (5-Ream Carton)',
      categoryId: catMap['Consumables & Supplies'],
      supplierId: supMap['SUP-105'],
      description: 'Bright white high-speed laser & inkjet printer paper (2500 sheets).',
      purchasePrice: 1120,
      sellingPrice: 1650,
      currentStock: 68,
      minStockLevel: 20,
      unit: 'Cartons',
    },
    {
      sku: 'CON-5002',
      barcode: '890100500502',
      name: 'High-Yield Black Laser Toner Cartridge',
      categoryId: catMap['Consumables & Supplies'],
      supplierId: supMap['SUP-105'],
      description: '3,000-page enterprise monochrome toner cartridge.',
      purchasePrice: 1650,
      sellingPrice: 2550,
      currentStock: 31,
      minStockLevel: 12,
      unit: 'Units',
    },
    {
      sku: 'CON-5003',
      barcode: '890100500503',
      name: 'Thermal POS Paper Rolls 80x80mm (Box of 50)',
      categoryId: catMap['Consumables & Supplies'],
      supplierId: supMap['SUP-105'],
      description: 'BPA-free crisp billing paper rolls for retail & warehouse terminals.',
      purchasePrice: 1350,
      sellingPrice: 2100,
      currentStock: 39,
      minStockLevel: 15,
      unit: 'Boxes',
    },
    {
      sku: 'CON-5004',
      barcode: '890100500504',
      name: 'Warehouse Cut-Resistant Safety Gloves (12 Pairs)',
      categoryId: catMap['Consumables & Supplies'],
      supplierId: supMap['SUP-105'],
      description: 'EN388 Level-5 nitrile-coated handling gloves.',
      purchasePrice: 880,
      sellingPrice: 1390,
      currentStock: 50,
      minStockLevel: 15,
      unit: 'Packs',
    },
  ];

  const insertedProducts = await db.insert(products).values(productSeeds).returning();

  // Generate Low-Stock / Out-of-Stock notifications for initial state
  for (const prod of insertedProducts) {
    const alert = evaluateStockAlert(prod.currentStock, prod.minStockLevel);
    if (alert.status === 'Out of Stock') {
      await db.insert(notifications).values({
        type: 'OUT_OF_STOCK',
        title: `Out of Stock: ${prod.name}`,
        message: `${prod.sku} has 0 ${prod.unit} remaining. Suggested reorder: ${alert.suggestedReorderQty} ${prod.unit}.`,
        productId: prod.id,
        severity: 'critical',
        isRead: false,
      });
    } else if (alert.status === 'Low Stock') {
      await db.insert(notifications).values({
        type: 'LOW_STOCK',
        title: `Low Stock Alert: ${prod.name}`,
        message: `${prod.sku} is at ${prod.currentStock} ${prod.unit} (min ${prod.minStockLevel}). Suggested reorder: ${alert.suggestedReorderQty} ${prod.unit}.`,
        productId: prod.id,
        severity: 'warning',
        isRead: false,
      });
    }
  }

  // 6. Purchase Orders (10) across June–November 2026
  const poDefinitions = [
    { poNumber: 'PO-2026-001', supIdx: 0, status: 'Received', date: '2026-06-10', items: [[0, 25], [1, 15]] },
    { poNumber: 'PO-2026-002', supIdx: 1, status: 'Received', date: '2026-06-22', items: [[5, 20], [6, 10]] },
    { poNumber: 'PO-2026-003', supIdx: 2, status: 'Received', date: '2026-07-12', items: [[9, 100], [10, 60]] },
    { poNumber: 'PO-2026-004', supIdx: 3, status: 'Received', date: '2026-08-05', items: [[14, 6], [15, 10]] },
    { poNumber: 'PO-2026-005', supIdx: 4, status: 'Received', date: '2026-08-24', items: [[18, 50], [19, 25]] },
    { poNumber: 'PO-2026-006', supIdx: 0, status: 'Received', date: '2026-09-14', items: [[2, 12], [3, 14]] },
    { poNumber: 'PO-2026-007', supIdx: 2, status: 'Received', date: '2026-10-08', items: [[11, 40], [12, 60], [13, 30]] },
    { poNumber: 'PO-2026-008', supIdx: 3, status: 'Ordered', date: '2026-11-12', items: [[16, 12], [17, 10]] },
    { poNumber: 'PO-2026-009', supIdx: 0, status: 'Approved', date: '2026-11-20', items: [[4, 10], [2, 10]] },
    { poNumber: 'PO-2026-010', supIdx: 4, status: 'Pending', date: '2026-11-26', items: [[20, 30], [21, 25]] },
  ];

  for (const poDef of poDefinitions) {
    const lineInputs = poDef.items.map(([pIdx, qty]) => {
      const p = insertedProducts[pIdx];
      return {
        productId: p.id,
        quantity: qty,
        unitPrice: p.purchasePrice,
        taxRate: 18,
      };
    });
    const totals = calculateOrderTotals(lineInputs, 0, 18);

    const [poRow] = await db
      .insert(purchaseOrders)
      .values({
        poNumber: poDef.poNumber,
        supplierId: insertedSuppliers[poDef.supIdx].id,
        status: poDef.status,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxAmount: totals.taxAmount,
        totalAmount: totals.grandTotal,
        notes: 'Standard supplier procurement order',
        orderDate: poDef.date,
        receivedDate: poDef.status === 'Received' ? poDef.date : '',
        createdBy: 'System Seed',
      })
      .returning();

    for (const li of lineInputs) {
      await db.insert(purchaseOrderItems).values({
        purchaseOrderId: poRow.id,
        productId: li.productId,
        quantity: li.quantity,
        unitCost: li.unitPrice,
        taxRate: 18,
        lineTotal: li.quantity * li.unitPrice,
      });

      if (poDef.status === 'Received') {
        const p = insertedProducts.find((x) => x.id === li.productId)!;
        await db.insert(inventoryTransactions).values({
          productId: p.id,
          transactionType: 'Purchase Receipt',
          quantity: li.quantity,
          previousStock: Math.max(0, p.currentStock - li.quantity),
          updatedStock: p.currentStock,
          referenceNumber: poDef.poNumber,
          notes: `Received from ${insertedSuppliers[poDef.supIdx].companyName}`,
          userName: 'Procurement Desk',
        });
      }
    }
  }

  // 7. Sales Orders (20) + Invoices + Payments across June–November 2026 (growing trajectory)
  const salesDefs = [
    { num: 'SO-2026-001', custIdx: 0, date: '2026-06-06', pay: 'Paid', items: [[0, 4], [1, 3]], disc: 500 },
    { num: 'SO-2026-002', custIdx: 1, date: '2026-06-18', pay: 'Paid', items: [[9, 25], [10, 15]], disc: 0 },
    { num: 'SO-2026-003', custIdx: 2, date: '2026-06-27', pay: 'Paid', items: [[5, 6], [7, 4]], disc: 1200 },
    { num: 'SO-2026-004', custIdx: 3, date: '2026-07-04', pay: 'Paid', items: [[11, 20], [18, 12]], disc: 0 },
    { num: 'SO-2026-005', custIdx: 4, date: '2026-07-15', pay: 'Paid', items: [[2, 3], [3, 4]], disc: 1000 },
    { num: 'SO-2026-006', custIdx: 5, date: '2026-07-26', pay: 'Paid', items: [[14, 2], [15, 3]], disc: 800 },
    { num: 'SO-2026-007', custIdx: 6, date: '2026-08-03', pay: 'Paid', items: [[9, 30], [12, 20], [13, 12]], disc: 1500 },
    { num: 'SO-2026-008', custIdx: 7, date: '2026-08-14', pay: 'Paid', items: [[16, 4], [17, 5]], disc: 0 },
    { num: 'SO-2026-009', custIdx: 8, date: '2026-08-25', pay: 'Paid', items: [[6, 3], [5, 8]], disc: 1800 },
    { num: 'SO-2026-010', custIdx: 9, date: '2026-09-05', pay: 'Paid', items: [[0, 6], [1, 4], [20, 15]], disc: 1000 },
    { num: 'SO-2026-011', custIdx: 0, date: '2026-09-16', pay: 'Paid', items: [[3, 5], [19, 10]], disc: 750 },
    { num: 'SO-2026-012', custIdx: 2, date: '2026-09-24', pay: 'Paid', items: [[8, 2], [6, 3]], disc: 2500 },
    { num: 'SO-2026-013', custIdx: 1, date: '2026-10-03', pay: 'Paid', items: [[14, 3], [9, 35]], disc: 1200 },
    { num: 'SO-2026-014', custIdx: 4, date: '2026-10-12', pay: 'Paid', items: [[4, 3], [0, 5]], disc: 1500 },
    { num: 'SO-2026-015', custIdx: 6, date: '2026-10-21', pay: 'Partially Paid', items: [[15, 6], [10, 20], [12, 25]], disc: 900 },
    { num: 'SO-2026-016', custIdx: 3, date: '2026-10-29', pay: 'Paid', items: [[5, 10], [7, 8]], disc: 2000 },
    { num: 'SO-2026-017', custIdx: 5, date: '2026-11-04', pay: 'Paid', items: [[6, 4], [3, 6]], disc: 2200 },
    { num: 'SO-2026-018', custIdx: 7, date: '2026-11-11', pay: 'Unpaid', items: [[16, 6], [14, 2]], disc: 1000 },
    { num: 'SO-2026-019', custIdx: 8, date: '2026-11-18', pay: 'Paid', items: [[1, 8], [20, 20], [18, 15]], disc: 1100 },
    { num: 'SO-2026-020', custIdx: 9, date: '2026-11-24', pay: 'Partially Paid', items: [[8, 1], [5, 12], [0, 8]], disc: 2500 },
  ];

  for (let i = 0; i < salesDefs.length; i++) {
    const sd = salesDefs[i];
    const lineInputs = sd.items.map(([pIdx, qty]) => {
      const p = insertedProducts[pIdx];
      return {
        productId: p.id,
        quantity: qty,
        unitPrice: p.sellingPrice,
        costPrice: p.purchasePrice,
        taxRate: 18,
      };
    });

    const totals = calculateOrderTotals(lineInputs, sd.disc, 18);

    const [soRow] = await db
      .insert(salesOrders)
      .values({
        orderNumber: sd.num,
        customerId: insertedCustomers[sd.custIdx].id,
        paymentStatus: sd.pay,
        orderStatus: 'Confirmed',
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        gstAmount: totals.taxAmount,
        grandTotal: totals.grandTotal,
        cogsTotal: totals.cogsTotal,
        notes: 'Verified B2B sales dispatch',
        orderDate: sd.date,
        createdBy: 'Sales Operations',
      })
      .returning();

    for (const li of lineInputs) {
      await db.insert(salesOrderItems).values({
        salesOrderId: soRow.id,
        productId: li.productId,
        quantity: li.quantity,
        unitPrice: li.unitPrice,
        costPrice: li.costPrice,
        gstRate: 18,
        lineTotal: li.quantity * li.unitPrice,
      });

      const p = insertedProducts.find((x) => x.id === li.productId)!;
      await db.insert(inventoryTransactions).values({
        productId: p.id,
        transactionType: 'Sale Dispatch',
        quantity: li.quantity,
        previousStock: p.currentStock + li.quantity,
        updatedStock: p.currentStock,
        referenceNumber: sd.num,
        notes: `Dispatched to ${insertedCustomers[sd.custIdx].name}`,
        userName: 'Sales Operations',
      });
    }

    const invNumber = `INV-2026-${String(i + 1).padStart(4, '0')}`;
    const paidAmt =
      sd.pay === 'Paid'
        ? totals.grandTotal
        : sd.pay === 'Partially Paid'
          ? Math.round(totals.grandTotal * 0.5)
          : 0;

    const [invRow] = await db
      .insert(invoices)
      .values({
        invoiceNumber: invNumber,
        salesOrderId: soRow.id,
        customerId: insertedCustomers[sd.custIdx].id,
        invoiceDate: sd.date,
        dueDate: sd.date,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        gstAmount: totals.taxAmount,
        grandTotal: totals.grandTotal,
        paidAmount: paidAmt,
        paymentStatus: sd.pay,
      })
      .returning();

    if (paidAmt > 0) {
      await db.insert(payments).values({
        invoiceId: invRow.id,
        salesOrderId: soRow.id,
        amount: paidAmt,
        method: i % 2 === 0 ? 'NEFT / RTGS' : 'Corporate UPI',
        referenceNo: `TXN-${202600 + i}`,
        paymentDate: sd.date,
        recordedBy: 'Accounts Receivable',
      });
    }
  }

  // 8. Operating Expenses across June–November 2026
  await db.insert(expenses).values([
    { category: 'Warehouse Lease', title: 'Central Fulfillment Hub Rent - June', amount: 42000, expenseDate: '2026-06-05', paymentMethod: 'Bank Transfer', referenceNo: 'EXP-601', recordedBy: 'Finance Admin' },
    { category: 'Payroll', title: 'Warehouse & Sales Operations Payroll - July', amount: 68000, expenseDate: '2026-07-30', paymentMethod: 'Bank Transfer', referenceNo: 'EXP-701', recordedBy: 'Finance Admin' },
    { category: 'Warehouse Lease', title: 'Central Fulfillment Hub Rent - August', amount: 42000, expenseDate: '2026-08-05', paymentMethod: 'Bank Transfer', referenceNo: 'EXP-801', recordedBy: 'Finance Admin' },
    { category: 'Utilities & Power', title: 'Facility Electricity & Broadband - August', amount: 11500, expenseDate: '2026-08-18', paymentMethod: 'Corporate Card', referenceNo: 'EXP-802', recordedBy: 'Finance Admin' },
    { category: 'Freight & Logistics', title: 'Regional Fleet & Courier Settlements - September', amount: 24500, expenseDate: '2026-09-22', paymentMethod: 'Bank Transfer', referenceNo: 'EXP-901', recordedBy: 'Finance Admin' },
    { category: 'Payroll', title: 'Warehouse & Sales Operations Payroll - October', amount: 71000, expenseDate: '2026-10-30', paymentMethod: 'Bank Transfer', referenceNo: 'EXP-1001', recordedBy: 'Finance Admin' },
    { category: 'Warehouse Lease', title: 'Central Fulfillment Hub Rent - November', amount: 42000, expenseDate: '2026-11-05', paymentMethod: 'Bank Transfer', referenceNo: 'EXP-1101', recordedBy: 'Finance Admin' },
    { category: 'Marketing & B2B Outreach', title: 'Q4 Trade Fair & Catalog Promotion', amount: 18500, expenseDate: '2026-11-15', paymentMethod: 'Corporate Card', referenceNo: 'EXP-1102', recordedBy: 'Finance Admin' },
  ]);

  // 9. Initial Audit Log
  await db.insert(auditLogs).values({
    userName: 'System',
    action: 'DATABASE_INITIALIZED',
    entityType: 'system',
    entityId: 'seed',
    details: 'Initialized 22 products, 5 categories, 5 suppliers, 10 customers, 10 POs, 20 sales orders, and financial ledger.',
  });
}
