import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { roles, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export interface SessionPayload {
  userId: number;
  uid: string;
  email: string;
  fullName: string;
  roleName: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24, // 24 hours
  };
  const data = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  roleName: string;
  permissions: string[];
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  Admin: ['*'],
  Manager: [
    'dashboard:read',
    'products:read',
    'products:write',
    'inventory:read',
    'inventory:write',
    'purchases:read',
    'purchases:write',
    'sales:read',
    'sales:write',
    'invoices:read',
    'invoices:write',
    'suppliers:read',
    'suppliers:write',
    'customers:read',
    'customers:write',
    'finance:read',
    'finance:write',
    'reports:read',
  ],
  'Inventory Staff': [
    'dashboard:read',
    'products:read',
    'products:write',
    'inventory:read',
    'inventory:write',
    'purchases:read',
    'purchases:receive',
    'suppliers:read',
  ],
  'Sales Staff': [
    'dashboard:read',
    'products:read',
    'customers:read',
    'customers:write',
    'sales:read',
    'sales:write',
    'invoices:read',
    'invoices:write',
    'reports:read',
  ],
};

export async function ensureRolesExist() {
  const defaultRoles = [
    {
      name: 'Admin',
      description: 'Full system governance, security settings, user roles, and all ERP modules.',
      permissions: JSON.stringify(ROLE_PERMISSIONS.Admin),
    },
    {
      name: 'Manager',
      description: 'Operational oversight across procurement, sales, finance, and analytics.',
      permissions: JSON.stringify(ROLE_PERMISSIONS.Manager),
    },
    {
      name: 'Inventory Staff',
      description: 'Product catalog, stock movements, warehouse adjustments, and PO receipts.',
      permissions: JSON.stringify(ROLE_PERMISSIONS['Inventory Staff']),
    },
    {
      name: 'Sales Staff',
      description: 'Customer accounts, sales order billing, payments, and invoice generation.',
      permissions: JSON.stringify(ROLE_PERMISSIONS['Sales Staff']),
    },
  ];

  for (const r of defaultRoles) {
    await db.insert(roles).values(r).onConflictDoNothing({ target: roles.name });
  }
}

export async function getOrCreateFirebaseUser(uid: string, email: string, fullName: string) {
  await ensureRolesExist();
  const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (existing.length > 0) {
    return existing[0];
  }

  // Check if any user exists yet; first user gets Admin, subsequent get Manager unless updated
  const allUsers = await db.select({ id: users.id }).from(users).limit(1);
  const assignedRoleName = allUsers.length === 0 ? 'Admin' : 'Manager';
  const roleRow = await db.select().from(roles).where(eq(roles.name, assignedRoleName)).limit(1);

  const inserted = await db
    .insert(users)
    .values({
      uid,
      email: email.toLowerCase(),
      fullName: fullName || email.split('@')[0],
      passwordHash: null,
      roleId: roleRow[0].id,
      roleName: roleRow[0].name,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email: email.toLowerCase(), updatedAt: new Date() },
    })
    .returning();

  return inserted[0];
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }

  const token = authHeader.slice('Bearer '.length).trim();

  // 1. Try custom signed ERP session token
  const sessionPayload = verifySessionToken(token);
  if (sessionPayload) {
    try {
      const dbUserRows = await db
        .select()
        .from(users)
        .where(eq(users.id, sessionPayload.userId))
        .limit(1);
      if (dbUserRows.length === 0 || !dbUserRows[0].isActive) {
        return res.status(401).json({ error: 'Unauthorized: Account disabled or not found' });
      }
      const user = dbUserRows[0];
      req.authUser = {
        id: user.id,
        uid: user.uid,
        email: user.email,
        fullName: user.fullName,
        roleName: user.roleName,
        permissions: ROLE_PERMISSIONS[user.roleName] || [],
      };
      return next();
    } catch (error) {
      console.error('Session lookup error:', error);
      return res.status(500).json({ error: 'Authentication verification failed' });
    }
  }

  // 2. Fallback to Firebase ID Token verification
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const dbUser = await getOrCreateFirebaseUser(
      decoded.uid,
      decoded.email || `${decoded.uid}@erp.local`,
      decoded.name || decoded.email?.split('@')[0] || 'ERP User'
    );
    if (!dbUser.isActive) {
      return res.status(403).json({ error: 'Account is currently inactive' });
    }
    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      roleName: dbUser.roleName,
      permissions: ROLE_PERMISSIONS[dbUser.roleName] || [],
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};

export function requireRoles(allowedRoles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (req.authUser.roleName === 'Admin' || allowedRoles.includes(req.authUser.roleName)) {
      return next();
    }
    return res.status(403).json({
      error: `Forbidden: ${req.authUser.roleName} role does not have permission for this action.`,
    });
  };
}
