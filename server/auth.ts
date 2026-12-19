import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import {
  loadCompanies,
  saveCompanies,
  loadCompanyUsers,
  getCompanyDir,
  getCompanyUploadsDir,
} from './storage.ts';
import type { CompanyRecord, UserRecord, UserRole } from './types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export const CREATOR_EMAILS = ['ckriecss@gmail.com', 'ckriecs@gmail.com'] as const;

export function isCreatorEmail(email?: string | null): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  const envEmail = process.env.MASTER_ADMIN_EMAIL?.trim().toLowerCase();
  return (
    (Boolean(envEmail) && clean === envEmail) ||
    clean === 'ckriecss@gmail.com' ||
    clean === 'ckriecs@gmail.com'
  );
}

export interface SessionTokenPayload {
  type: 'company' | 'user' | 'google_setup';
  companyId: string;
  userId?: string;
  username?: string;
  email?: string;
  role?: UserRole;
  exp: number;
}

export function signToken(payload: Omit<SessionTokenPayload, 'exp'>, ttlSeconds = 86400): string {
  const full: SessionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string | undefined): SessionTokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionTokenPayload;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return undefined;
}

export interface AuthedRequest extends Request {
  auth?: SessionTokenPayload;
}

export function requireCompanyAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const payload = verifyToken(extractBearerToken(req));
  if (!payload || (payload.type !== 'company' && payload.type !== 'user')) {
    res.status(401).json({ error: 'Sesión de empresa requerida' });
    return;
  }
  req.auth = payload;
  next();
}

export function requireUserAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const payload = verifyToken(extractBearerToken(req));
  if (!payload || payload.type !== 'user' || !payload.username) {
    res.status(401).json({ error: 'Sesión de usuario requerida' });
    return;
  }
  req.auth = payload;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireUserAuth(req, res, () => {
    if (req.auth?.role !== 'admin' && req.auth?.role !== 'creador') {
      res.status(403).json({ error: 'Permisos de administrador requeridos' });
      return;
    }
    next();
  });
}

export function requireMasterCreator(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireUserAuth(req, res, () => {
    if (req.auth?.companyId !== 'master' || req.auth?.role !== 'creador') {
      res.status(403).json({ error: 'Acceso restringido al Creador General' });
      return;
    }
    next();
  });
}

export function requireCkriecsSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireMasterCreator(req, res, () => {
    if (!isCreatorEmail(req.auth?.email)) {
      res.status(403).json({ error: 'Solo las cuentas creadoras maestras pueden autorizar tiempos y suscripciones' });
      return;
    }
    next();
  });
}

export function isMasterBootstrapped(): boolean {
  const envPass = process.env.MASTER_ADMIN_PASSWORD?.trim();
  if (envPass) return true;
  const users = loadCompanyUsers('master');
  return users.some((u) => u.role === 'creador');
}

export function ensureMasterCompanyRecord(correo?: string, passwordHash?: string): CompanyRecord {
  const companies = loadCompanies();
  const existing = companies.find((c) => c.id === 'master');
  const envEmail = process.env.MASTER_ADMIN_EMAIL?.trim().toLowerCase();
  const envPass = process.env.MASTER_ADMIN_PASSWORD?.trim();

  if (existing) {
    let changed = false;
    if (envEmail && existing.correo !== envEmail) {
      existing.correo = envEmail;
      changed = true;
    }
    if (envPass) {
      existing.passwordHash = hashPassword(envPass);
      changed = true;
    } else if (passwordHash && !existing.passwordHash) {
      existing.passwordHash = passwordHash;
      changed = true;
    }
    if (!existing.modulos?.gimnasio) {
      existing.modulos = {
        ...existing.modulos,
        gimnasio: true,
        gimnasio_coach: true,
      };
      changed = true;
    }
    if (changed) saveCompanies(companies);
    return existing;
  }

  const masterCompany: CompanyRecord = {
    id: 'master',
    nombre: 'CISTek Global (Admin General)',
    rfc: 'CIS911231FBA',
    correo: envEmail || (correo ? correo.trim().toLowerCase() : 'ckriecss@gmail.com'),
    passwordHash: envPass ? hashPassword(envPass) : passwordHash || '',
    almacenaje: 0,
    vencimiento: '2099-12-31',
    status: 'activo',
    modulos: {
      archivos: true,
      punto_venta: true,
      restaurante: true,
      gimnasio: true,
      gimnasio_coach: true,
      contabilidad: true,
      configuracion: true,
    },
  };
  companies.push(masterCompany);
  saveCompanies(companies);
  getCompanyDir('master');
  getCompanyUploadsDir('master');
  return masterCompany;
}

export function sanitizeUserPublic(u: UserRecord) {
  return {
    id: u.id,
    nombre: u.nombre,
    nombreCompleto: u.nombreCompleto || u.nombre,
    correo: u.correo || '',
    role: u.role,
    telefono: u.telefono || '',
    direccion: u.direccion || '',
    status: u.status,
    modulos: u.modulos,
    notas: u.notas || [],
    prefs: u.prefs || {},
  };
}
