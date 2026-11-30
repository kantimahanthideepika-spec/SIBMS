import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export interface AuthUser {
  id: number;
  uid: string;
  fullName: string;
  email: string;
  roleName: string;
  permissions: string[];
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg = typeof data === 'object' && data?.error ? data.error : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export function formatCurrency(value: number | string | null | undefined, symbol = '₹'): string {
  const num = Number(value || 0);
  const absFormatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-${symbol}${absFormatted}` : `${symbol}${absFormatted}`;
}

export function downloadCsv(filename: string, rows: Record<string, any>[]) {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ];
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface InvoiceRecord {
  id: number;
  invoiceNumber: string;
  orderNumber: string;
  invoiceDate: string;
  dueDate: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress: string;
  customerGstin: string;
  subtotal: number;
  discountAmount: number;
  gstAmount: number;
  grandTotal: number;
  paidAmount: number;
  paymentStatus: string;
  terms: string;
  company: {
    name: string;
    gstin: string;
    address: string;
    phone: string;
    email: string;
  };
  items: Array<{
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    gstRate: number;
    lineTotal: number;
  }>;
}

export function downloadInvoicePdf(inv: InvoiceRecord) {
  const doc = new jsPDF();

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 210, 34, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text(inv.company.name || 'Inflexion Commerce Pvt. Ltd.', 14, 15);
  doc.setFontSize(9);
  doc.text(`GSTIN: ${inv.company.gstin}  |  ${inv.company.phone}  |  ${inv.company.email}`, 14, 22);
  doc.text(inv.company.address || '', 14, 28);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(14);
  doc.text('TAX INVOICE', 14, 46);

  doc.setFontSize(10);
  doc.text(`Invoice No: ${inv.invoiceNumber}`, 14, 54);
  doc.text(`Sales Order: ${inv.orderNumber}`, 14, 60);
  doc.text(`Invoice Date: ${inv.invoiceDate}`, 14, 66);
  doc.text(`Due Date: ${inv.dueDate}`, 14, 72);
  doc.text(`Payment Status: ${inv.paymentStatus}`, 14, 78);

  doc.text('Billed To:', 120, 54);
  doc.setFontSize(10);
  doc.text(inv.customerName, 120, 60);
  doc.setFontSize(9);
  doc.text(inv.customerAddress || '', 120, 66, { maxWidth: 76 });
  doc.text(`Phone: ${inv.customerPhone}`, 120, 76);
  if (inv.customerGstin) {
    doc.text(`GSTIN: ${inv.customerGstin}`, 120, 82);
  }

  autoTable(doc, {
    startY: 90,
    head: [['SKU', 'Product Description', 'Qty', 'Unit Price (INR)', 'GST %', 'Line Total (INR)']],
    body: inv.items.map((item) => [
      item.sku,
      item.productName,
      String(item.quantity),
      item.unitPrice.toFixed(2),
      `${item.gstRate}%`,
      item.lineTotal.toFixed(2),
    ]),
    headStyles: { fillColor: [11, 31, 58] },
    styles: { fontSize: 9 },
  });

  const finalY = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 10 : 160;
  doc.setFontSize(10);
  doc.text(`Subtotal: INR ${inv.subtotal.toFixed(2)}`, 135, finalY);
  doc.text(`Discount: -INR ${inv.discountAmount.toFixed(2)}`, 135, finalY + 6);
  doc.text(`GST: INR ${inv.gstAmount.toFixed(2)}`, 135, finalY + 12);
  doc.setFontSize(12);
  doc.text(`Grand Total: INR ${inv.grandTotal.toFixed(2)}`, 135, finalY + 20);
  doc.setFontSize(9);
  doc.text(`Amount Paid: INR ${inv.paidAmount.toFixed(2)}`, 135, finalY + 26);

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Terms & Conditions:', 14, finalY + 36);
  doc.text(inv.terms || '', 14, finalY + 41, { maxWidth: 180 });

  doc.save(`${inv.invoiceNumber}.pdf`);
}

export function downloadReportPdf(title: string, columns: string[], rows: Array<Array<string | number>>) {
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(title, 14, 15);
  doc.setFontSize(8);
  doc.text(`Generated: ${new Date().toISOString().slice(0, 10)}`, doc.internal.pageSize.getWidth() - 55, 15);

  autoTable(doc, {
    startY: 32,
    head: [columns],
    body: rows.map((r) => r.map((c) => String(c ?? ''))),
    headStyles: { fillColor: [11, 31, 58] },
    styles: { fontSize: 8 },
  });

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  doc.save(`${slug}.pdf`);
}
