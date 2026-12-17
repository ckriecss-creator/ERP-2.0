import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import express from 'express';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  bootstrapDataDirs,
  loadCompanies,
  saveCompanies,
  loadCompanyUsers,
  findUserByIdentifier,
  saveUser,
  deleteUserFile,
  getCompanyFile,
  getCompanyDir,
  getCompanyUploadsDir,
  loadJson,
  saveJson,
  appendAudit,
  validateStorageQuota,
  resolveInside,
  sanitizeIdentifier,
  loadKeys,
  saveKeys,
  loadHelpdesk,
  saveHelpdesk,
  formatDate10,
  formatTime12h,
  formatDateTime12h,
  runMaintenanceCleanup,
} from './server/storage.ts';
import {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  extractBearerToken,
  requireCompanyAuth,
  requireUserAuth,
  requireAdmin,
  requireMasterCreator,
  requireCkriecsSuperAdmin,
  isMasterBootstrapped,
  ensureMasterCompanyRecord,
  sanitizeUserPublic,
} from './server/auth.ts';
import type { AuthedRequest } from './server/auth.ts';
import type {
  AccountLedgerEntry,
  AccountingExpense,
  AlertItem,
  BreakStatus,
  CalendarEvent,
  CashMovement,
  ChatMessage,
  ClientItem,
  CompanyRecord,
  CustomAlertButton,
  DayMenu,
  HelpdeskTicket,
  ProductItem,
  PurchaseRecord,
  QuoteRecord,
  RestaurantOrder,
  RestaurantTable,
  SaleRecord,
  StorageFolder,
  SupplierItem,
  SystemConfig,
  UserRecord,
  UserRole,
} from './server/types.ts';

bootstrapDataDirs();
ensureMasterCompanyRecord();

// If env MASTER_ADMIN_EMAIL & MASTER_ADMIN_PASSWORD are provided, ensure the creator user record exists
const defaultCreatorEmail = (process.env.MASTER_ADMIN_EMAIL || 'ckriecss@gmail.com').trim().toLowerCase();
const existingMasterUsers = loadCompanyUsers('master');
const existingCreator = existingMasterUsers.find((u) => u.id === 'creador_general' || u.role === 'creador');

if (process.env.MASTER_ADMIN_PASSWORD?.trim()) {
  const hashed = hashPassword(process.env.MASTER_ADMIN_PASSWORD.trim());
  if (!existingCreator) {
    saveUser('master', {
      id: 'creador_general',
      nombre: 'Ckriecs',
      nombreCompleto: 'Ckriecs · Administrador General',
      correo: defaultCreatorEmail,
      passwordHash: hashed,
      role: 'creador',
      status: 'activo',
      modulos: {
        archivos: true,
        punto_venta: true,
        restaurante: true,
        contabilidad: true,
        configuracion: true,
        ventas: true,
        inventario_compras: true,
      },
      notas: [],
      prefs: { tema: 'dark', layout: 'layout-left', chat_size: 13, formato_hora: '12' },
    });
  } else {
    existingCreator.nombre = 'Ckriecs';
    existingCreator.correo = defaultCreatorEmail;
    existingCreator.passwordHash = hashed;
    saveUser('master', existingCreator);
  }
} else if (existingCreator && (existingCreator.nombre === 'Admin General' || existingCreator.correo === 'ckriecs@gmail.com')) {
  existingCreator.nombre = 'Ckriecs';
  existingCreator.correo = defaultCreatorEmail;
  saveUser('master', existingCreator);
  ensureMasterCompanyRecord(defaultCreatorEmail);
}

const app = express();
app.set('trust proxy', 1);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json({ limit: '15mb' }));

app.get('/api/server-info', (_req, res) => {
  const nets = os.networkInterfaces();
  const port = Number(process.env.PORT || 3000);
  const lanUrls: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        lanUrls.push(`http://${net.address}:${port}`);
      }
    }
  }
  res.json({
    ok: true,
    port,
    lanUrls,
    connectedClients: wss.clients.size,
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  try {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  } catch {
    socket.destroy();
  }
});

interface ClientSocket extends WebSocket {
  companyId?: string;
  username?: string;
  isAlive?: boolean;
}

const activeBreaks = new Map<string, Record<string, BreakStatus>>();
const onlineUsers = new Map<string, Set<string>>();

function broadcastToCompany(companyId: string, event: string, payload: unknown): void {
  const msg = JSON.stringify({ event, payload });
  for (const client of wss.clients) {
    const cs = client as ClientSocket;
    if (cs.readyState === WebSocket.OPEN && cs.companyId === companyId) {
      cs.send(msg);
    }
  }
}

function broadcastToUser(companyId: string, username: string, event: string, payload: unknown): void {
  const msg = JSON.stringify({ event, payload });
  for (const client of wss.clients) {
    const cs = client as ClientSocket;
    if (cs.readyState === WebSocket.OPEN && cs.companyId === companyId && cs.username === username) {
      cs.send(msg);
    }
  }
}

function emitOnlinePresence(companyId: string): void {
  const set = onlineUsers.get(companyId);
  broadcastToCompany(companyId, 'personal_online', set ? Array.from(set) : []);
}

wss.on('connection', (ws: ClientSocket, req) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const token = url.searchParams.get('token') || undefined;
    const auth = verifyToken(token);
    if (!auth || auth.type !== 'user' || !auth.username) {
      ws.close(1008, 'No autorizado');
      return;
    }

    ws.companyId = auth.companyId;
    ws.username = auth.username;
    ws.isAlive = true;

    let set = onlineUsers.get(auth.companyId);
    if (!set) {
      set = new Set<string>();
      onlineUsers.set(auth.companyId, set);
    }
    set.add(auth.username);
    emitOnlinePresence(auth.companyId);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('close', () => {
      if (!ws.companyId || !ws.username) return;
      // Check if user still has another open tab/device
      let stillConnected = false;
      for (const client of wss.clients) {
        const cs = client as ClientSocket;
        if (cs !== ws && cs.readyState === WebSocket.OPEN && cs.companyId === ws.companyId && cs.username === ws.username) {
          stillConnected = true;
          break;
        }
      }
      if (!stillConnected) {
        onlineUsers.get(ws.companyId)?.delete(ws.username);
        emitOnlinePresence(ws.companyId);
      }
    });
  } catch {
    ws.close(1011, 'Error de conexión');
  }
});

setInterval(() => {
  for (const client of wss.clients) {
    const cs = client as ClientSocket;
    if (cs.isAlive === false) {
      cs.terminate();
      continue;
    }
    cs.isAlive = false;
    cs.ping();
  }
}, 30_000);

runMaintenanceCleanup(
  (companyId, alerts) => broadcastToCompany(companyId, 'actualizar_alertas', alerts),
  (companyId, folders) => broadcastToCompany(companyId, 'actualizar_almacen_global', folders)
);

// ==========================================
// FILE UPLOAD & SAFE SERVING
// ==========================================
const ALLOWED_UPLOAD_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.csv',
  '.xlsx',
  '.docx',
  '.webm',
  '.ogg',
  '.mp3',
  '.wav',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

app.post('/api/upload', requireUserAuth, upload.single('file'), (req: AuthedRequest, res) => {
  const file = req.file;
  const companyId = req.auth!.companyId;
  if (!file) {
    res.status(400).json({ error: 'Archivo faltante' });
    return;
  }

  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_UPLOAD_EXT.has(ext)) {
    res.status(400).json({ error: 'Tipo de archivo no permitido' });
    return;
  }

  if (!validateStorageQuota(companyId, file.size)) {
    res.status(413).json({ error: 'Límite de almacenamiento de la empresa excedido' });
    return;
  }

  const safeBase = sanitizeIdentifier(path.basename(file.originalname, ext));
  const filename = `${Date.now()}_${safeBase}${ext}`;
  const targetDir = getCompanyUploadsDir(companyId);
  const targetPath = resolveInside(targetDir, filename);
  fs.writeFileSync(targetPath, file.buffer);

  res.json({
    filename,
    originalName: file.originalname,
    url: `/api/uploads/${encodeURIComponent(companyId)}/${encodeURIComponent(filename)}`,
    sizeBytes: file.size,
  });
});

app.post('/api/upload-camera', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const { image, codigo } = req.body as { image?: string; codigo?: string };
  if (!image || !image.startsWith('data:image/')) {
    res.status(400).json({ error: 'Imagen base64 inválida' });
    return;
  }
  const commaIdx = image.indexOf(',');
  if (commaIdx === -1) {
    res.status(400).json({ error: 'Formato inválido' });
    return;
  }
  const buffer = Buffer.from(image.slice(commaIdx + 1), 'base64');
  if (buffer.length > 10 * 1024 * 1024) {
    res.status(413).json({ error: 'Imagen demasiado grande' });
    return;
  }
  if (!validateStorageQuota(companyId, buffer.length)) {
    res.status(413).json({ error: 'Límite de almacenamiento excedido' });
    return;
  }

  const safeCode = sanitizeIdentifier(codigo || 'platillo');
  const filename = `prod_${safeCode}_${Date.now()}.jpg`;
  const targetPath = resolveInside(getCompanyUploadsDir(companyId), filename);
  fs.writeFileSync(targetPath, buffer);

  const invPath = getCompanyFile(companyId, 'config/inventario.json');
  const inv = loadJson<ProductItem[]>(invPath, []);
  for (const p of inv) {
    if (p.codigo === codigo) {
      p.fotos = p.fotos || [];
      p.fotos.push(filename);
      break;
    }
  }
  saveJson(invPath, inv);
  broadcastToCompany(companyId, 'actualizar_inventario', inv);

  res.json({
    filename,
    url: `/api/uploads/${encodeURIComponent(companyId)}/${encodeURIComponent(filename)}`,
  });
});

app.get('/api/uploads/:companyId/:filename', (req, res) => {
  try {
    const companyId = sanitizeIdentifier(req.params.companyId);
    const filename = path.basename(req.params.filename);
    const targetPath = resolveInside(getCompanyUploadsDir(companyId), filename);
    if (!fs.existsSync(targetPath)) {
      res.status(404).send('No encontrado');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(targetPath);
  } catch {
    res.status(400).send('Solicitud inválida');
  }
});

// ==========================================
// AUTHENTICATION & BOOTSTRAP
// ==========================================
app.get('/api/auth/status', (_req, res) => {
  res.json({
    masterBootstrapped: isMasterBootstrapped(),
    envConfigured: Boolean(process.env.MASTER_ADMIN_PASSWORD?.trim()),
    defaultCreatorEmail: process.env.MASTER_ADMIN_EMAIL?.trim() || 'ckriecss@gmail.com',
  });
});

app.post('/api/auth/bootstrap-master', (req, res) => {
  if (isMasterBootstrapped()) {
    res.status(409).json({ error: 'El usuario creador general ya fue inicializado' });
    return;
  }

  const { correo, password, nombre } = req.body as {
    correo?: string;
    password?: string;
    nombre?: string;
  };

  const cleanEmail = (correo || 'ckriecss@gmail.com').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@') || !password || password.length < 6) {
    res.status(400).json({ error: 'Ingresa un correo Gmail válido y una contraseña de al menos 6 caracteres' });
    return;
  }

  const pwdHash = hashPassword(password);
  const masterCompany = ensureMasterCompanyRecord(cleanEmail, pwdHash);
  masterCompany.correo = cleanEmail;
  masterCompany.passwordHash = pwdHash;
  const companies = loadCompanies();
  const idx = companies.findIndex((c) => c.id === 'master');
  if (idx >= 0) companies[idx] = masterCompany;
  else companies.push(masterCompany);
  saveCompanies(companies);

  const creatorUser: UserRecord = {
    id: 'creador_general',
    nombre: (nombre || 'Ckriecs').trim(),
    nombreCompleto: 'Ckriecs · Administrador General',
    correo: cleanEmail,
    passwordHash: pwdHash,
    role: 'creador',
    status: 'activo',
    modulos: {
      archivos: true,
      punto_venta: true,
      restaurante: true,
      contabilidad: true,
      configuracion: true,
      ventas: true,
      inventario_compras: true,
    },
    notas: [],
    prefs: { tema: 'dark', layout: 'layout-left', chat_size: 13, formato_hora: '12' },
  };
  saveUser('master', creatorUser);

  const userToken = signToken({
    type: 'user',
    companyId: 'master',
    userId: creatorUser.id,
    username: creatorUser.nombre,
    email: creatorUser.correo,
    role: 'creador',
  });

  res.json({
    token: userToken,
    company: {
      id: masterCompany.id,
      nombre: masterCompany.nombre,
      correo: masterCompany.correo,
      vencimiento: masterCompany.vencimiento,
      modulos: masterCompany.modulos,
    },
    user: sanitizeUserPublic(creatorUser),
  });
});

app.post('/api/auth/company-login', (req, res) => {
  const { correo, password } = req.body as { correo?: string; password?: string };
  const cleanEmail = (correo || '').trim().toLowerCase();
  const cleanPass = (password || '').trim();
  if (!cleanEmail || !cleanPass) {
    res.status(400).json({ error: 'Correo y contraseña requeridos' });
    return;
  }

  const companies = loadCompanies();
  const company = companies.find((c) => c.correo.toLowerCase() === cleanEmail);
  if (!company || !verifyPassword(cleanPass, company.passwordHash)) {
    res.status(401).json({ error: 'Correo o contraseña de empresa incorrectos' });
    return;
  }

  if (company.status === 'inactivo') {
    res.status(403).json({
      error: 'Empresa suspendida o pendiente de aprobación por el administrador general.',
    });
    return;
  }

  const today = formatDate10(new Date());
  if (company.vencimiento && company.vencimiento < today) {
    res.status(403).json({
      error: 'Prueba terminada o Licencia Expirada',
      expired: true,
      correo: company.correo,
    });
    return;
  }

  const companyToken = signToken({
    type: 'company',
    companyId: company.id,
    email: company.correo,
  });

  const sysCfg = loadJson<SystemConfig>(getCompanyFile(company.id, 'config/sistema.json'), {});
  const users = loadCompanyUsers(company.id);

  res.json({
    companyToken,
    needsFirstAdmin: users.length === 0,
    company: {
      id: company.id,
      nombre: company.nombre,
      correo: company.correo,
      vencimiento: company.vencimiento,
      status: company.status,
      plan: company.plan || 'Corporativo',
      modulos: company.modulos,
      sys: sysCfg,
    },
  });
});

app.get('/api/auth/company-context/:companyId', (req, res) => {
  const companyId = sanitizeIdentifier(req.params.companyId);
  const companies = loadCompanies();
  const company = companies.find((c) => c.id === companyId);
  if (!company) {
    res.status(404).json({ error: 'Sucursal recordada no encontrada' });
    return;
  }
  if (company.status === 'inactivo') {
    res.status(403).json({
      error: 'Sucursal suspendida o inactiva. Contacta al administrador general.',
    });
    return;
  }
  const today = formatDate10(new Date());
  if (company.vencimiento && company.vencimiento < today) {
    res.status(403).json({
      error: 'Prueba terminada o Licencia Expirada',
      expired: true,
      correo: company.correo,
    });
    return;
  }

  const sysCfg = loadJson<SystemConfig>(getCompanyFile(company.id, 'config/sistema.json'), {});
  const users = loadCompanyUsers(company.id);
  const companyToken = signToken({
    type: 'company',
    companyId: company.id,
    email: company.correo,
  });

  res.json({
    companyToken,
    needsFirstAdmin: users.length === 0,
    company: {
      id: company.id,
      nombre: company.nombre,
      correo: company.correo,
      vencimiento: company.vencimiento,
      status: company.status,
      plan: company.plan || 'Corporativo',
      modulos: company.modulos,
      sys: sysCfg,
    },
  });
});

app.post('/api/auth/company-register', (req, res) => {
  const {
    reg_nombre,
    reg_correo,
    reg_password,
    reg_admin,
    reg_admin_pass,
    reg_admin_fullname,
    reg_admin_tel,
    reg_admin_email,
    reg_admin_dir,
    reg_actividad,
  } = req.body as Record<string, string>;

  const nombre = (reg_nombre || '').trim();
  const correo = (reg_correo || '').trim().toLowerCase();
  const password = (reg_password || '').trim();
  const adminName = (reg_admin || '').trim();
  const adminPass = (reg_admin_pass || '').trim();
  const actividad: 'tienda' | 'restaurante' | 'ambas' =
    reg_actividad === 'restaurante' || reg_actividad === 'ambas' ? reg_actividad : 'tienda';

  if (!nombre || !correo || !password || !adminName || !adminPass) {
    res.status(400).json({ error: 'Faltan campos obligatorios de empresa o administrador' });
    return;
  }

  const companies = loadCompanies();
  if (companies.some((c) => c.correo.toLowerCase() === correo)) {
    res.status(409).json({ error: 'El correo corporativo ya está registrado' });
    return;
  }

  const newId = `emp_${Date.now()}`;
  const trialEnd = new Date();
  trialEnd.setDate(trialEnd.getDate() + 30);
  const trialEndStr = formatDate10(trialEnd);
  const tiendaActiva = actividad === 'tienda' || actividad === 'ambas';
  const restActiva = actividad === 'restaurante' || actividad === 'ambas';

  const newCompany: CompanyRecord = {
    id: newId,
    nombre,
    rfc: 'Pendiente',
    correo,
    passwordHash: hashPassword(password),
    almacenaje: 0,
    vencimiento: trialEndStr,
    status: 'activo',
    plan:
      actividad === 'ambas'
        ? 'Prueba 30 Días (Tienda + Restaurante)'
        : actividad === 'restaurante'
        ? 'Prueba 30 Días (Solo Restaurante)'
        : 'Prueba 30 Días (Solo Tienda POS)',
    renta: {
      modo: actividad,
      tienda: {
        activa: tiendaActiva,
        monto: tiendaActiva ? 499 : 0,
        pagado: tiendaActiva,
        vencimiento: trialEndStr,
      },
      restaurante: {
        activa: restActiva,
        monto: restActiva ? 499 : 0,
        pagado: restActiva,
        vencimiento: trialEndStr,
      },
    },
    modulos: {
      archivos: true,
      punto_venta: tiendaActiva,
      restaurante: restActiva,
      contabilidad: true,
      configuracion: true,
      ventas: tiendaActiva,
      inventario_compras: tiendaActiva,
      restaurante_meseros: restActiva,
      restaurante_cocina: restActiva,
      restaurante_caja: restActiva,
    },
  };
  companies.push(newCompany);
  saveCompanies(companies);
  getCompanyDir(newId);
  getCompanyUploadsDir(newId);

  const adminUser: UserRecord = {
    id: sanitizeIdentifier(adminName) || `usr_${Date.now()}`,
    nombre: adminName,
    nombreCompleto: (reg_admin_fullname || adminName).trim(),
    correo: (reg_admin_email || correo).trim().toLowerCase(),
    passwordHash: hashPassword(adminPass),
    role: 'admin',
    telefono: (reg_admin_tel || '').trim(),
    direccion: (reg_admin_dir || '').trim(),
    status: 'activo',
    modulos: {
      archivos: true,
      punto_venta: true,
      restaurante: true,
      contabilidad: true,
      configuracion: true,
      ventas: true,
      inventario_compras: true,
    },
    notas: [],
    prefs: { tema: 'dark', layout: 'layout-left', chat_size: 13, formato_hora: '12' },
  };
  saveUser(newId, adminUser);

  res.json({
    success: true,
    message: 'Empresa y administrador creados exitosamente (30 días de prueba gratis).',
  });
});

app.post('/api/auth/create-first-admin', requireCompanyAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const users = loadCompanyUsers(companyId);
  if (users.length > 0) {
    res.status(409).json({ error: 'La empresa ya tiene usuarios configurados' });
    return;
  }

  const { nombre, password, correo } = req.body as { nombre?: string; password?: string; correo?: string };
  if (!nombre?.trim() || !password?.trim()) {
    res.status(400).json({ error: 'Usuario y contraseña requeridos' });
    return;
  }

  const comp = loadCompanies().find((c) => c.id === companyId);
  const adminUser: UserRecord = {
    id: sanitizeIdentifier(nombre.trim()) || `usr_${Date.now()}`,
    nombre: nombre.trim(),
    correo: (correo || comp?.correo || '').trim().toLowerCase(),
    passwordHash: hashPassword(password.trim()),
    role: 'admin',
    status: 'activo',
    modulos: {
      archivos: true,
      punto_venta: true,
      restaurante: true,
      contabilidad: true,
      configuracion: true,
      ventas: true,
      inventario_compras: true,
    },
    notas: [],
    prefs: { tema: 'dark', layout: 'layout-left', chat_size: 13, formato_hora: '12' },
  };
  saveUser(companyId, adminUser);
  res.json({ success: true, user: sanitizeUserPublic(adminUser) });
});

app.post('/api/auth/renew-license', (req, res) => {
  const { correo, key } = req.body as { correo?: string; key?: string };
  const cleanEmail = (correo || '').trim().toLowerCase();
  const cleanKey = (key || '').trim().toUpperCase();

  const keys = loadKeys();
  const foundIdx = keys.findIndex((k) => k.key === cleanKey && k.correo === cleanEmail);
  if (foundIdx === -1) {
    res.status(400).json({ error: 'Key inválida o no corresponde al correo ingresado' });
    return;
  }

  const companies = loadCompanies();
  const comp = companies.find((c) => c.correo.toLowerCase() === cleanEmail);
  if (!comp) {
    res.status(404).json({ error: 'Empresa no encontrada' });
    return;
  }

  const foundKey = keys[foundIdx];
  const now = new Date();
  let baseDate = comp.vencimiento ? new Date(`${comp.vencimiento}T00:00:00`) : now;
  if (Number.isNaN(baseDate.getTime()) || baseDate < now) baseDate = now;
  baseDate.setDate(baseDate.getDate() + 30 * Number(foundKey.meses || 1));

  comp.vencimiento = formatDate10(baseDate);
  comp.status = 'activo';
  comp.plan = `${foundKey.meses} Mes(es) (Key)`;
  saveCompanies(companies);
  keys.splice(foundIdx, 1);
  saveKeys(keys);

  res.json({ success: true, vencimiento: comp.vencimiento });
});

app.post('/api/auth/user-login', (req, res) => {
  const tokenPayload = verifyToken(extractBearerToken(req));
  const { identifier, password, companyId: bodyCompanyId } = req.body as {
    identifier?: string;
    password?: string;
    companyId?: string;
  };
  const companyId = tokenPayload?.companyId || (bodyCompanyId ? sanitizeIdentifier(bodyCompanyId) : '');
  if (!companyId) {
    res.status(401).json({ error: 'Sesión de empresa requerida' });
    return;
  }
  if (!identifier?.trim() || !password?.trim()) {
    res.status(400).json({ error: 'Usuario o correo Gmail y contraseña requeridos' });
    return;
  }

  const companies = loadCompanies();
  const comp = companies.find((c) => c.id === companyId);
  if (!comp) {
    res.status(404).json({ error: 'Empresa no encontrada' });
    return;
  }
  if (comp.status === 'inactivo') {
    res.status(403).json({ error: 'Empresa suspendida o inactiva.' });
    return;
  }
  const today = formatDate10(new Date());
  if (comp.vencimiento && comp.vencimiento < today) {
    res.status(403).json({
      error: 'Prueba terminada o Licencia Expirada',
      expired: true,
      correo: comp.correo,
    });
    return;
  }

  const user = findUserByIdentifier(companyId, identifier);
  if (!user || user.status === 'baja' || !verifyPassword(password.trim(), user.passwordHash)) {
    res.status(401).json({ error: 'Credenciales de empleado incorrectas' });
    return;
  }

  const userToken = signToken({
    type: 'user',
    companyId,
    userId: user.id,
    username: user.nombre,
    email: user.correo,
    role: user.role,
  });

  res.json({
    token: userToken,
    company: {
      id: comp.id,
      nombre: comp.nombre,
      correo: comp.correo,
      vencimiento: comp.vencimiento,
      status: comp.status,
      plan: comp.plan || 'Corporativo',
      modulos: comp.modulos,
    },
    user: sanitizeUserPublic(user),
  });
});

app.post('/api/auth/google-login', async (req, res) => {
  const authHeader = req.headers.authorization;
  const googleToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!googleToken) {
    res.status(401).json({ error: 'Token de Google requerido' });
    return;
  }

  try {
    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${googleToken}` },
    });
    if (!userInfoRes.ok) {
      res.status(401).json({ error: 'Sesión de Google inválida o expirada' });
      return;
    }

    const profile = (await userInfoRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const googleEmail = (profile.email || '').trim().toLowerCase();
    if (!googleEmail || profile.email_verified === false) {
      res.status(401).json({ error: 'La cuenta de Google no tiene un correo verificado' });
      return;
    }

    const { companyId: preferredCompanyId, companyName } = (req.body || {}) as {
      companyId?: string;
      companyName?: string;
    };

    // 1. Automatic Master Creator sign-in for ckriecss@gmail.com
    if (googleEmail === defaultCreatorEmail) {
      const masterComp = ensureMasterCompanyRecord(defaultCreatorEmail);
      const masterUsers = loadCompanyUsers('master');
      let creator = masterUsers.find((u) => u.role === 'creador' || u.id === 'creador_general');
      if (!creator) {
        creator = {
          id: 'creador_general',
          nombre: 'Ckriecs',
          nombreCompleto: profile.name || 'Ckriecs · Administrador General',
          correo: defaultCreatorEmail,
          passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
          role: 'creador',
          status: 'activo',
          modulos: {
            archivos: true,
            punto_venta: true,
            restaurante: true,
            contabilidad: true,
            configuracion: true,
            ventas: true,
            inventario_compras: true,
          },
          notas: [],
          prefs: { tema: 'dark', layout: 'layout-left', chat_size: 13, formato_hora: '12' },
        };
        saveUser('master', creator);
      }

      const token = signToken({
        type: 'user',
        companyId: 'master',
        userId: creator.id,
        username: creator.nombre,
        email: creator.correo,
        role: creator.role,
      });

      res.json({
        mode: 'user',
        token,
        company: {
          id: masterComp.id,
          nombre: masterComp.nombre,
          correo: masterComp.correo,
          vencimiento: masterComp.vencimiento,
          status: masterComp.status,
          plan: masterComp.plan || 'Master Ilimitado',
          modulos: masterComp.modulos,
        },
        user: sanitizeUserPublic(creator),
      });
      return;
    }

    const companies = loadCompanies();
    const today = formatDate10(new Date());

    // 2. If user is inside a selected company, match internal user by Gmail
    if (preferredCompanyId) {
      const comp = companies.find((c) => c.id === preferredCompanyId);
      if (comp && comp.status !== 'inactivo' && (!comp.vencimiento || comp.vencimiento >= today)) {
        const users = loadCompanyUsers(comp.id);
        const matched = users.find(
          (u) => u.status !== 'baja' && u.correo?.trim().toLowerCase() === googleEmail
        );
        if (matched) {
          const token = signToken({
            type: 'user',
            companyId: comp.id,
            userId: matched.id,
            username: matched.nombre,
            email: matched.correo,
            role: matched.role,
          });
          res.json({
            mode: 'user',
            token,
            company: {
              id: comp.id,
              nombre: comp.nombre,
              correo: comp.correo,
              vencimiento: comp.vencimiento,
              status: comp.status,
              plan: comp.plan || 'Corporativo',
              modulos: comp.modulos,
            },
            user: sanitizeUserPublic(matched),
          });
          return;
        }
      }
    }

    // 3. Search across all active companies for an employee assigned this Gmail
    for (const comp of companies) {
      if (comp.status === 'inactivo') continue;
      if (comp.vencimiento && comp.vencimiento < today) continue;
      const users = loadCompanyUsers(comp.id);
      const matchedUser = users.find(
        (u) => u.status !== 'baja' && u.correo?.trim().toLowerCase() === googleEmail
      );
      if (matchedUser) {
        const token = signToken({
          type: 'user',
          companyId: comp.id,
          userId: matchedUser.id,
          username: matchedUser.nombre,
          email: matchedUser.correo,
          role: matchedUser.role,
        });
        res.json({
          mode: 'user',
          token,
          company: {
            id: comp.id,
            nombre: comp.nombre,
            correo: comp.correo,
            vencimiento: comp.vencimiento,
            status: comp.status,
            plan: comp.plan || 'Corporativo',
            modulos: comp.modulos,
          },
          user: sanitizeUserPublic(matchedUser),
        });
        return;
      }
    }

    // 4. Match corporate email of a registered company
    const compMatch = companies.find((c) => c.correo.trim().toLowerCase() === googleEmail);
    if (compMatch) {
      if (compMatch.status === 'inactivo') {
        res.status(403).json({
          error: 'Tu empresa está suspendida o pendiente de aprobación.',
        });
        return;
      }
      if (compMatch.vencimiento && compMatch.vencimiento < today) {
        res.status(403).json({
          error: 'Prueba terminada o Licencia Expirada',
          expired: true,
          correo: compMatch.correo,
        });
        return;
      }
      const companyToken = signToken({
        type: 'company',
        companyId: compMatch.id,
        email: compMatch.correo,
      });
      const sysCfg = loadJson<SystemConfig>(getCompanyFile(compMatch.id, 'config/sistema.json'), {});
      const users = loadCompanyUsers(compMatch.id);
      res.json({
        mode: 'company',
        isNewCompany: false,
        companyToken,
        needsFirstAdmin: users.length === 0,
        company: {
          id: compMatch.id,
          nombre: compMatch.nombre,
          correo: compMatch.correo,
          vencimiento: compMatch.vencimiento,
          status: compMatch.status,
          plan: compMatch.plan || 'Corporativo',
          modulos: compMatch.modulos,
          sys: sysCfg,
        },
      });
      return;
    }

    // 5. Auto-provision a brand new company with a 30-day free trial for this Google account
    const newId = `emp_${Date.now()}`;
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 30);
    const derivedName =
      (companyName || '').trim() ||
      (profile.name ? `Empresa de ${profile.name}` : `Empresa ${googleEmail.split('@')[0]}`);

    const newCompany: CompanyRecord = {
      id: newId,
      nombre: derivedName.slice(0, 120),
      rfc: 'Pendiente',
      correo: googleEmail,
      passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
      almacenaje: 0,
      vencimiento: formatDate10(trialEnd),
      status: 'activo',
      plan: 'Prueba 30 Días',
      createdViaGoogle: true,
      modulos: {
        archivos: true,
        punto_venta: true,
        restaurante: true,
        contabilidad: true,
        configuracion: true,
        ventas: true,
        inventario_compras: true,
      },
    };
    companies.push(newCompany);
    saveCompanies(companies);
    getCompanyDir(newId);
    getCompanyUploadsDir(newId);

    const companyToken = signToken({
      type: 'company',
      companyId: newId,
      email: googleEmail,
    });

    res.json({
      mode: 'company',
      isNewCompany: true,
      companyToken,
      needsFirstAdmin: true,
      company: {
        id: newCompany.id,
        nombre: newCompany.nombre,
        correo: newCompany.correo,
        vencimiento: newCompany.vencimiento,
        status: newCompany.status,
        plan: newCompany.plan,
        createdViaGoogle: true,
        modulos: newCompany.modulos,
        sys: {},
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'Error al validar cuenta de Google' });
  }
});

// ==========================================
// BOOTSTRAP FULL ERP STATE
// ==========================================
app.get('/api/bootstrap', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const role = req.auth!.role!;

  const companies = loadCompanies();
  const comp = companies.find((c) => c.id === companyId);
  const users = loadCompanyUsers(companyId);
  const me = users.find((u) => u.nombre === username) || findUserByIdentifier(companyId, username);

  // Sync internal employees as eligible POS clients automatically (like original on_join)
  const clientesPath = getCompanyFile(companyId, 'config/clientes.json');
  const clientes = loadJson<ClientItem[]>(clientesPath, []);
  let clientesChanged = false;
  for (const u of users) {
    if (u.status !== 'baja' && !clientes.some((c) => c.nombre === u.nombre)) {
      clientes.push({
        clave: `EMP-${u.nombre.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`,
        nombre: u.nombre,
        alias: 'Empleado Interno',
        correos: u.correo ? [u.correo] : [],
        telefonos: u.telefono ? [u.telefono] : [],
        domicilios: [],
        num_precio: 1,
        limite_credito: 5000,
        dias_credito: 30,
      });
      clientesChanged = true;
    }
  }
  if (clientesChanged) saveJson(clientesPath, clientes);

  const allChat = loadJson<ChatMessage[]>(getCompanyFile(companyId, 'chat_logs/memoria.json'), []);
  const visibleChat = allChat.filter((m) => !(m.oculto_para || []).includes(username));
  const chatSidebar: ChatMessage[] = [];
  const seenConvos = new Set<string>();
  const noLeidos: Record<string, number> = {};

  for (let i = visibleChat.length - 1; i >= 0; i--) {
    const m = visibleChat[i];
    const convo = m.destino === 'GENERAL' ? 'GENERAL' : m.emisor === username ? m.destino : m.emisor;
    if (!seenConvos.has(convo)) {
      chatSidebar.push(m);
      seenConvos.add(convo);
    }
    if (m.emisor !== username && !m.leido && (m.destino === 'GENERAL' || m.destino === username)) {
      noLeidos[convo] = (noLeidos[convo] || 0) + 1;
    }
  }
  chatSidebar.reverse();

  const canAdmin = role === 'admin' || role === 'creador';
  const allHelpdesk = loadHelpdesk();
  const helpdesk =
    companyId === 'master' ? allHelpdesk : allHelpdesk.filter((t) => t.empresaId === companyId);

  res.json({
    company: comp
      ? {
          id: comp.id,
          nombre: comp.nombre,
          correo: comp.correo,
          rfc: comp.rfc,
          vencimiento: comp.vencimiento,
          status: comp.status,
          plan: comp.plan || 'Corporativo',
          almacenaje: comp.almacenaje,
          renta: comp.renta,
          modulos: comp.modulos,
        }
      : null,
    me: me ? sanitizeUserPublic(me) : null,
    sys: loadJson<SystemConfig>(getCompanyFile(companyId, 'config/sistema.json'), {}),
    usuarios: users.filter((u) => u.status !== 'baja').map((u) => ({
      nombre: u.nombre,
      correo: u.correo,
      role: u.role,
    })),
    onlineUsers: Array.from(onlineUsers.get(companyId) || []),
    breaks: activeBreaks.get(companyId) || {},
    alertas: loadJson<AlertItem[]>(getCompanyFile(companyId, 'config/alertas.json'), []),
    botones: loadJson<CustomAlertButton[]>(getCompanyFile(companyId, 'config/botones.json'), []),
    chatSidebar,
    noLeidos,
    tareasCal: loadJson<CalendarEvent[]>(getCompanyFile(companyId, 'scheduled/prog.json'), []),
    almacen: loadJson<StorageFolder[]>(getCompanyFile(companyId, 'config/almacen.json'), []),
    inventario: loadJson<ProductItem[]>(getCompanyFile(companyId, 'config/inventario.json'), []),
    ventas: loadJson<SaleRecord[]>(getCompanyFile(companyId, 'logs/ventas.json'), []),
    clientes,
    proveedores: loadJson<SupplierItem[]>(getCompanyFile(companyId, 'config/proveedores.json'), []),
    compras: loadJson<PurchaseRecord[]>(getCompanyFile(companyId, 'config/compras.json'), []),
    caja: loadJson<CashMovement[]>(getCompanyFile(companyId, 'logs/caja.json'), []),
    cotizaciones: loadJson<QuoteRecord[]>(getCompanyFile(companyId, 'logs/cotizaciones.json'), []),
    cuentasClientes: loadJson<AccountLedgerEntry[]>(
      getCompanyFile(companyId, 'logs/cuentas_clientes.json'),
      []
    ),
    cuentasEmp: loadJson<AccountLedgerEntry[]>(
      getCompanyFile(companyId, 'logs/cuentas_empleados.json'),
      []
    ),
    contabilidad: canAdmin
      ? loadJson<AccountingExpense[]>(getCompanyFile(companyId, 'logs/contabilidad.json'), [])
      : [],
    auditoria: canAdmin ? loadJson(getCompanyFile(companyId, 'logs/auditoria.json'), []) : [],
    mesasRestaurante: loadJson<RestaurantTable[]>(
      getCompanyFile(companyId, 'logs/restaurante_mesas.json'),
      []
    ),
    pedidosRestaurante: loadJson<RestaurantOrder[]>(
      getCompanyFile(companyId, 'logs/restaurante_pedidos.json'),
      []
    ),
    menuDia: loadJson<DayMenu>(getCompanyFile(companyId, 'config/menu_dia.json'), {
      costo: 0,
      sopa: '',
      fuerte: '',
      bebida: '',
      postre: '',
    }),
    helpdesk,
  });
});

// ==========================================
// ALERTS, CUSTOM BUTTONS, POST-ITS & PREFS
// ==========================================
app.post('/api/alerts', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const role = req.auth!.role!;
  const { asunto, prioridad, destinatarios, sonido, adjunto, clientTxId } = req.body as Partial<AlertItem>;
  if (!asunto?.trim()) {
    res.status(400).json({ error: 'Asunto requerido' });
    return;
  }

  const p = getCompanyFile(companyId, 'config/alertas.json');
  const alertas = loadJson<AlertItem[]>(p, []);
  if (clientTxId) {
    const existingAlert = alertas.find((a) => a.clientTxId === clientTxId);
    if (existingAlert) {
      res.json(existingAlert);
      return;
    }
  }

  const now = new Date();
  const resolvedDest =
    destinatarios && destinatarios.length > 0
      ? destinatarios
      : role === 'admin' || role === 'creador'
      ? ['GENERAL']
      : [username];

  const alert: AlertItem = {
    id: `${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    clientTxId,
    emisor: username,
    destinatarios: resolvedDest,
    asunto: asunto.trim(),
    prioridad: prioridad || 'Media',
    sonido: sonido || 'alerta_corporativa',
    adjunto: adjunto || '',
    hora: formatTime12h(now),
    fecha_creacion: formatDate10(now),
    aceptado_por: null,
    atendido: false,
  };

  alertas.push(alert);
  saveJson(p, alertas);
  broadcastToCompany(companyId, 'actualizar_alertas', alertas);
  broadcastToCompany(companyId, 'recibir_alerta_sonido', alert);
  res.json(alert);
});

app.patch('/api/alerts/:id/accept', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const p = getCompanyFile(companyId, 'config/alertas.json');
  const alertas = loadJson<AlertItem[]>(p, []);
  const now = new Date();
  const target = alertas.find((a) => a.id === req.params.id);
  if (target && !target.aceptado_por) {
    target.aceptado_por = username;
    target.hora_aceptado = formatTime12h(now);
    target.fecha_aceptado = formatDate10(now);
    saveJson(p, alertas);
    broadcastToCompany(companyId, 'actualizar_alertas', alertas);
  }
  res.json({ ok: true });
});

app.patch('/api/alerts/:id/finish', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const p = getCompanyFile(companyId, 'config/alertas.json');
  const alertas = loadJson<AlertItem[]>(p, []);
  const now = new Date();
  const target = alertas.find((a) => a.id === req.params.id);
  if (target) {
    target.atendido = true;
    target.hora_fin = formatTime12h(now);
    target.fecha_fin = formatDate10(now);
    saveJson(p, alertas);
    broadcastToCompany(companyId, 'actualizar_alertas', alertas);
  }
  res.json({ ok: true });
});

app.patch('/api/alerts/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const role = req.auth!.role!;
  const { asunto } = req.body as { asunto?: string };
  const p = getCompanyFile(companyId, 'config/alertas.json');
  const alertas = loadJson<AlertItem[]>(p, []);
  const target = alertas.find((a) => a.id === req.params.id);
  if (target && (target.emisor === username || role === 'admin' || role === 'creador') && asunto?.trim()) {
    target.asunto = asunto.trim();
    saveJson(p, alertas);
    broadcastToCompany(companyId, 'actualizar_alertas', alertas);
  }
  res.json({ ok: true });
});

app.delete('/api/alerts/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const role = req.auth!.role!;
  const p = getCompanyFile(companyId, 'config/alertas.json');
  const alertas = loadJson<AlertItem[]>(p, []);
  const filtered = alertas.filter(
    (a) => !(a.id === req.params.id && (a.emisor === username || role === 'admin' || role === 'creador'))
  );
  saveJson(p, filtered);
  broadcastToCompany(companyId, 'actualizar_alertas', filtered);
  res.json({ ok: true });
});

app.post('/api/alert-buttons', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const { id, nombre, prioridad, color, sonido } = req.body as Partial<CustomAlertButton>;
  if (!nombre?.trim()) {
    res.status(400).json({ error: 'Nombre requerido' });
    return;
  }
  const p = getCompanyFile(companyId, 'config/botones.json');
  const btns = loadJson<CustomAlertButton[]>(p, []);
  const existing = id ? btns.find((b) => b.id === id) : undefined;
  if (existing) {
    existing.nombre = nombre.trim();
    existing.prioridad = prioridad || 'Media';
    existing.color = color || '#2563eb';
    existing.sonido = sonido || '';
  } else {
    btns.push({
      id: id || `${Date.now()}`,
      nombre: nombre.trim(),
      prioridad: prioridad || 'Media',
      color: color || '#2563eb',
      sonido: sonido || '',
    });
  }
  saveJson(p, btns);
  broadcastToCompany(companyId, 'actualizar_botones', btns);
  res.json(btns);
});

app.delete('/api/alert-buttons/:id', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const p = getCompanyFile(companyId, 'config/botones.json');
  const btns = loadJson<CustomAlertButton[]>(p, []).filter((b) => b.id !== req.params.id);
  saveJson(p, btns);
  broadcastToCompany(companyId, 'actualizar_botones', btns);
  res.json(btns);
});

app.post('/api/notes', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { asunto, info } = req.body as { asunto?: string; info?: string };
  if (!asunto?.trim() || !info?.trim()) {
    res.status(400).json({ error: 'Asunto e información requeridos' });
    return;
  }
  const user = findUserByIdentifier(companyId, username);
  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  user.notas = user.notas || [];
  user.notas.push({
    id: `${Date.now()}`,
    asunto: asunto.trim(),
    info: info.trim(),
    fecha: formatDateTime12h(new Date()),
  });
  saveUser(companyId, user);
  broadcastToUser(companyId, username, 'actualizar_notas', user.notas);
  res.json(user.notas);
});

app.delete('/api/notes/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const user = findUserByIdentifier(companyId, username);
  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  user.notas = (user.notas || []).filter((n) => n.id !== req.params.id);
  saveUser(companyId, user);
  broadcastToUser(companyId, username, 'actualizar_notas', user.notas);
  res.json(user.notas);
});

app.post('/api/preferences', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const user = findUserByIdentifier(companyId, username);
  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  user.prefs = { ...(user.prefs || {}), ...(req.body as UserRecord['prefs']) };
  saveUser(companyId, user);
  broadcastToUser(companyId, username, 'prefs_actualizadas', user.prefs);
  res.json(user.prefs);
});

app.post('/api/breaks/start', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const motivo = (req.body as { motivo?: string }).motivo || 'Salida Corta';
  const companyBreaks = activeBreaks.get(companyId) || {};
  companyBreaks[username] = { motivo, hora_salida: formatTime12h(new Date()) };
  activeBreaks.set(companyId, companyBreaks);

  const p = getCompanyFile(companyId, 'logs/breaks.json');
  const hist = loadJson<Array<Record<string, string>>>(p, []);
  hist.push({
    usuario: username,
    motivo,
    accion: 'Salida',
    fecha_hora: formatDateTime12h(new Date()),
  });
  saveJson(p, hist);
  const audit = appendAudit(companyId, username, 'Estado Break', `Salió a break: ${motivo}`);
  broadcastToCompany(companyId, 'actualizar_breaks_global', companyBreaks);
  broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  res.json(companyBreaks);
});

app.post('/api/breaks/end', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const companyBreaks = activeBreaks.get(companyId) || {};
  delete companyBreaks[username];
  activeBreaks.set(companyId, companyBreaks);

  const p = getCompanyFile(companyId, 'logs/breaks.json');
  const hist = loadJson<Array<Record<string, string>>>(p, []);
  hist.push({
    usuario: username,
    accion: 'Regreso',
    fecha_hora: formatDateTime12h(new Date()),
  });
  saveJson(p, hist);
  const audit = appendAudit(companyId, username, 'Estado Activo', 'Regresó de su break.');
  broadcastToCompany(companyId, 'actualizar_breaks_global', companyBreaks);
  broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  res.json(companyBreaks);
});

// ==========================================
// CHAT
// ==========================================
app.get('/api/chat/history', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const conv = String(req.query.conversacion || 'GENERAL');
  const offset = Math.max(0, Number(req.query.offset || 0));
  const limit = 20;

  const history = loadJson<ChatMessage[]>(getCompanyFile(companyId, 'chat_logs/memoria.json'), []);
  const msgs = history.filter((m) => {
    if ((m.oculto_para || []).includes(username)) return false;
    if (conv === 'GENERAL') return m.destino === 'GENERAL';
    return (m.emisor === username && m.destino === conv) || (m.emisor === conv && m.destino === username);
  });
  const total = msgs.length;
  const sliceStart = Math.max(0, total - offset - limit);
  const sliceEnd = Math.max(0, total - offset);
  res.json({ conversacion: conv, mensajes: msgs.slice(sliceStart, sliceEnd), offset, total });
});

app.post('/api/chat/send', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { destino, mensaje, tipo, audioUrl } = req.body as {
    destino?: string;
    mensaje?: string;
    tipo?: 'text' | 'audio';
    audioUrl?: string;
  };
  if (!destino || (!mensaje?.trim() && !audioUrl)) {
    res.status(400).json({ error: 'Mensaje vacío' });
    return;
  }

  const now = new Date();
  const msg: ChatMessage = {
    id: `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ts: Math.floor(Date.now() / 1000),
    emisor: username,
    destino,
    mensaje: tipo === 'audio' ? 'Nota de voz' : (mensaje || '').trim(),
    tipo: tipo === 'audio' ? 'audio' : 'text',
    audioUrl: tipo === 'audio' ? audioUrl : undefined,
    hora: formatTime12h(now),
    fecha: formatDate10(now),
    leido: false,
    oculto_para: [],
  };

  const p = getCompanyFile(companyId, 'chat_logs/memoria.json');
  const history = loadJson<ChatMessage[]>(p, []);
  history.push(msg);
  saveJson(p, history);
  broadcastToCompany(companyId, 'recibir_mensaje_chat', msg);
  res.json(msg);
});

app.post('/api/chat/read', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { conversacion } = req.body as { conversacion?: string };
  if (!conversacion) {
    res.json({ ok: true });
    return;
  }
  const p = getCompanyFile(companyId, 'chat_logs/memoria.json');
  const history = loadJson<ChatMessage[]>(p, []);
  let mod = false;
  for (const m of history) {
    if (conversacion === 'GENERAL') {
      if (m.destino === 'GENERAL' && m.emisor !== username && !m.leido) {
        m.leido = true;
        mod = true;
      }
    } else if (m.emisor === conversacion && m.destino === username && !m.leido) {
      m.leido = true;
      mod = true;
    }
  }
  if (mod) saveJson(p, history);
  res.json({ ok: true });
});

app.delete('/api/chat/message/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const p = getCompanyFile(companyId, 'chat_logs/memoria.json');
  const history = loadJson<ChatMessage[]>(p, []);
  const target = history.find((m) => m.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Mensaje no encontrado' });
    return;
  }
  if (target.emisor !== username) {
    res.status(403).json({ error: 'Solo puedes eliminar tus propios mensajes' });
    return;
  }
  const conv = target.destino === 'GENERAL' ? 'GENERAL' : target.destino;
  const updated = history.filter((m) => m.id !== req.params.id);
  saveJson(p, updated);
  broadcastToCompany(companyId, 'fuerza_recarga_chat', { conversacion: conv });
  res.json({ ok: true });
});

app.post('/api/chat/clear-private', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { otro_usuario } = req.body as { otro_usuario?: string };
  const p = getCompanyFile(companyId, 'chat_logs/memoria.json');
  const history = loadJson<ChatMessage[]>(p, []);
  const updated: ChatMessage[] = [];
  for (const m of history) {
    if (
      (m.emisor === username && m.destino === otro_usuario) ||
      (m.emisor === otro_usuario && m.destino === username)
    ) {
      const hidden = new Set(m.oculto_para || []);
      hidden.add(username);
      m.oculto_para = Array.from(hidden);
      if (!otro_usuario || !hidden.has(otro_usuario)) updated.push(m);
    } else {
      updated.push(m);
    }
  }
  saveJson(p, updated);
  res.json({ ok: true });
});

app.post('/api/chat/clear-general', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const p = getCompanyFile(companyId, 'chat_logs/memoria.json');
  const history = loadJson<ChatMessage[]>(p, []).filter((m) => m.destino !== 'GENERAL');
  saveJson(p, history);
  const audit = appendAudit(companyId, username, 'Mantenimiento Chat', 'Vació el historial del Chat General.');
  broadcastToCompany(companyId, 'fuerza_recarga_chat', { conversacion: 'GENERAL' });
  broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  res.json({ ok: true });
});

// ==========================================
// CALENDAR
// ==========================================
app.post('/api/calendar', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { fecha_hora, descripcion, usuarios_asignados, sonido } = req.body as Partial<CalendarEvent>;
  if (!fecha_hora || !descripcion?.trim()) {
    res.status(400).json({ error: 'Fecha y descripción requeridas' });
    return;
  }
  const p = getCompanyFile(companyId, 'scheduled/prog.json');
  const events = loadJson<CalendarEvent[]>(p, []);
  events.push({
    id: `${Date.now()}`,
    fecha_hora,
    descripcion: descripcion.trim(),
    usuarios_asignados: usuarios_asignados || ['GENERAL'],
    completada: false,
    creado_por: username,
    sonido: sonido || 'calendario_campana',
    notificado: false,
  });
  saveJson(p, events);
  broadcastToCompany(companyId, 'actualizar_calendario', events);
  res.json(events);
});

app.patch('/api/calendar/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const { fecha_hora, descripcion, completada, sonido, usuarios_asignados } = req.body as Partial<CalendarEvent>;
  const p = getCompanyFile(companyId, 'scheduled/prog.json');
  const events = loadJson<CalendarEvent[]>(p, []);
  const target = events.find((e) => e.id === req.params.id);
  if (target) {
    if (fecha_hora !== undefined) {
      target.fecha_hora = fecha_hora;
      target.notificado = false;
    }
    if (descripcion !== undefined) target.descripcion = descripcion.trim();
    if (completada !== undefined) target.completada = completada;
    if (sonido !== undefined) target.sonido = sonido;
    if (usuarios_asignados !== undefined && usuarios_asignados.length > 0) {
      target.usuarios_asignados = usuarios_asignados;
    }
    saveJson(p, events);
    broadcastToCompany(companyId, 'actualizar_calendario', events);
  }
  res.json(events);
});

app.delete('/api/calendar/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const p = getCompanyFile(companyId, 'scheduled/prog.json');
  const events = loadJson<CalendarEvent[]>(p, []).filter((e) => e.id !== req.params.id);
  saveJson(p, events);
  broadcastToCompany(companyId, 'actualizar_calendario', events);
  res.json(events);
});

// ==========================================
// FILES STORAGE (ALMACÉN)
// ==========================================
app.post('/api/files/folders', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const { id, nombre, descripcion } = req.body as { id?: string; nombre?: string; descripcion?: string };
  if (!nombre?.trim()) {
    res.status(400).json({ error: 'Nombre de carpeta requerido' });
    return;
  }
  const p = getCompanyFile(companyId, 'config/almacen.json');
  const folders = loadJson<StorageFolder[]>(p, []);
  const existing = id ? folders.find((f) => f.id === id) : undefined;
  if (existing) {
    existing.nombre = nombre.trim();
    existing.descripcion = (descripcion || '').trim();
  } else {
    folders.push({
      id: `fld_${Date.now()}`,
      nombre: nombre.trim(),
      descripcion: (descripcion || '').trim(),
      archivos: [],
    });
  }
  saveJson(p, folders);
  broadcastToCompany(companyId, 'actualizar_almacen_global', folders);
  res.json(folders);
});

app.delete('/api/files/folders/:id', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const p = getCompanyFile(companyId, 'config/almacen.json');
  const folders = loadJson<StorageFolder[]>(p, []);
  const target = folders.find((f) => f.id === req.params.id);
  if (target) {
    for (const f of target.archivos) {
      try {
        const disk = resolveInside(getCompanyUploadsDir(companyId), path.basename(f.filename));
        if (fs.existsSync(disk)) fs.unlinkSync(disk);
      } catch {
        // Ignore missing files
      }
    }
  }
  const updated = folders.filter((f) => f.id !== req.params.id);
  saveJson(p, updated);
  broadcastToCompany(companyId, 'actualizar_almacen_global', updated);
  res.json(updated);
});

app.post('/api/files/folders/:id/link', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { filename, originalName, descripcion, expiracion, sizeBytes } = req.body as {
    filename?: string;
    originalName?: string;
    descripcion?: string;
    expiracion?: string;
    sizeBytes?: number;
  };
  if (!filename) {
    res.status(400).json({ error: 'Archivo requerido' });
    return;
  }

  let expDateStr: string | null = null;
  if (expiracion && expiracion !== 'perm') {
    const exp = new Date();
    if (expiracion === '12h') exp.setHours(exp.getHours() + 12);
    else if (expiracion === '1d') exp.setDate(exp.getDate() + 1);
    else if (expiracion === '1w') exp.setDate(exp.getDate() + 7);
    else if (expiracion === '1m') exp.setMonth(exp.getMonth() + 1);
    expDateStr = `${formatDate10(exp)} ${String(exp.getHours()).padStart(2, '0')}:${String(
      exp.getMinutes()
    ).padStart(2, '0')}:00`;
  }

  const p = getCompanyFile(companyId, 'config/almacen.json');
  const folders = loadJson<StorageFolder[]>(p, []);
  const folder = folders.find((f) => f.id === req.params.id);
  if (!folder) {
    res.status(404).json({ error: 'Carpeta no encontrada' });
    return;
  }
  folder.archivos = folder.archivos || [];
  folder.archivos.push({
    filename,
    originalName: originalName || filename,
    descripcion: (descripcion || '').trim(),
    fecha: formatDateTime12h(new Date()),
    fecha_expiracion: expDateStr,
    subido_por: username,
    sizeBytes,
  });
  saveJson(p, folders);
  broadcastToCompany(companyId, 'actualizar_almacen_global', folders);
  res.json(folders);
});

app.delete('/api/files/folders/:folderId/files/:filename', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const targetName = path.basename(req.params.filename);
  const p = getCompanyFile(companyId, 'config/almacen.json');
  const folders = loadJson<StorageFolder[]>(p, []);
  const folder = folders.find((f) => f.id === req.params.folderId);
  if (folder) {
    folder.archivos = folder.archivos.filter((a) => a.filename !== targetName);
    saveJson(p, folders);
    try {
      const disk = resolveInside(getCompanyUploadsDir(companyId), targetName);
      if (fs.existsSync(disk)) fs.unlinkSync(disk);
    } catch {
      // Ignore
    }
    broadcastToCompany(companyId, 'actualizar_almacen_global', folders);
  }
  res.json(folders);
});

// ==========================================
// POINT OF SALE (POS)
// ==========================================
app.post('/api/pos/products', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const comp = loadCompanies().find((c) => c.id === companyId);
  if (comp && !comp.modulos?.punto_venta && !comp.modulos?.restaurante) {
    res.status(403).json({ error: 'Tu empresa no tiene renta activa para Punto de Venta' });
    return;
  }
  const actor = findUserByIdentifier(companyId, username);
  const isAdm = actor?.role === 'admin' || actor?.role === 'creador';
  const canInv = isAdm || (actor?.modulos?.punto_venta !== false && actor?.modulos?.inventario_compras !== false);
  if (!canInv) {
    res.status(403).json({ error: 'No tienes permiso para ingresar o editar inventario' });
    return;
  }
  const item = req.body as ProductItem;
  if (!item.codigo?.trim() || !item.descripcion?.trim()) {
    res.status(400).json({ error: 'Código principal y descripción son obligatorios' });
    return;
  }
  const p = getCompanyFile(companyId, 'config/inventario.json');
  const inv = loadJson<ProductItem[]>(p, []);
  const idx = inv.findIndex((x) => x.codigo === item.codigo);
  if (idx >= 0) {
    inv[idx] = { ...inv[idx], ...item, stock: inv[idx].stock ?? 0 };
    const audit = appendAudit(companyId, username, 'Modifica Producto', `${item.codigo} - ${item.descripcion}`);
    broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  } else {
    inv.push({ ...item, stock: item.stock ?? 0 });
    const audit = appendAudit(companyId, username, 'Crea Producto', `${item.codigo} - ${item.descripcion}`);
    broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  }
  saveJson(p, inv);
  broadcastToCompany(companyId, 'actualizar_inventario', inv);
  res.json(inv);
});

app.delete('/api/pos/products/:codigo', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const actor = findUserByIdentifier(companyId, username);
  const isAdm = actor?.role === 'admin' || actor?.role === 'creador';
  const canInv = isAdm || (actor?.modulos?.punto_venta !== false && actor?.modulos?.inventario_compras !== false);
  if (!canInv) {
    res.status(403).json({ error: 'No tienes permiso para eliminar artículos del inventario' });
    return;
  }
  const p = getCompanyFile(companyId, 'config/inventario.json');
  const inv = loadJson<ProductItem[]>(p, []).filter((x) => x.codigo !== req.params.codigo);
  saveJson(p, inv);
  const audit = appendAudit(companyId, username, 'Elimina Producto', `Código: ${req.params.codigo}`);
  broadcastToCompany(companyId, 'actualizar_inventario', inv);
  broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  res.json(inv);
});

app.post('/api/pos/clients', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const client = req.body as ClientItem;
  if (!client.clave?.trim() || !client.nombre?.trim()) {
    res.status(400).json({ error: 'Clave y nombre requeridos' });
    return;
  }
  const p = getCompanyFile(companyId, 'config/clientes.json');
  const clients = loadJson<ClientItem[]>(p, []);
  const idx = clients.findIndex((c) => c.clave === client.clave);
  if (idx >= 0) clients[idx] = client;
  else clients.push(client);
  saveJson(p, clients);
  broadcastToCompany(companyId, 'actualizar_clientes', clients);
  res.json(clients);
});

app.delete('/api/pos/clients/:clave', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const p = getCompanyFile(companyId, 'config/clientes.json');
  const clients = loadJson<ClientItem[]>(p, []).filter((c) => c.clave !== req.params.clave);
  saveJson(p, clients);
  broadcastToCompany(companyId, 'actualizar_clientes', clients);
  res.json(clients);
});

app.post('/api/pos/clients/:clave/payment', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { cliente, monto, metodo, referencia, clientTxId } = req.body as {
    cliente: string;
    monto: number;
    metodo: string;
    referencia?: string;
    clientTxId?: string;
  };
  if (!cliente || !monto || monto <= 0) {
    res.status(400).json({ error: 'Monto inválido' });
    return;
  }
  const nowStr = formatDateTime12h(new Date());
  const ccPath = getCompanyFile(companyId, 'logs/cuentas_clientes.json');
  const cc = loadJson<AccountLedgerEntry[]>(ccPath, []);
  const cajaPath = getCompanyFile(companyId, 'logs/caja.json');
  const caja = loadJson<CashMovement[]>(cajaPath, []);

  if (clientTxId && cc.some((entry) => entry.clientTxId === clientTxId)) {
    res.json({ cuentasClientes: cc, caja });
    return;
  }

  cc.push({
    id: `${Date.now()}`,
    clientTxId,
    fecha_hora: nowStr,
    cliente,
    tipo: 'Abono',
    monto: Number(monto),
    concepto: `Abono (${metodo}${referencia ? ` Ref:${referencia}` : ''})`,
    metodo,
    referencia,
    usuario: username,
  });
  saveJson(ccPath, cc);

  caja.push({
    id: `${Date.now()}`,
    clientTxId,
    fecha_hora: nowStr,
    tipo: 'Entrada',
    monto: Number(monto),
    concepto: `Abono Cliente: ${cliente}`,
    metodo_pago: metodo || 'Efectivo',
    usuario: username,
  });
  saveJson(cajaPath, caja);

  broadcastToCompany(companyId, 'actualizar_cuentas_clientes', cc);
  broadcastToCompany(companyId, 'actualizar_caja', caja);
  res.json({ cuentasClientes: cc, caja });
});

app.post('/api/pos/suppliers', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const sup = req.body as SupplierItem;
  if (!sup.nombre?.trim()) {
    res.status(400).json({ error: 'Razón social requerida' });
    return;
  }
  const p = getCompanyFile(companyId, 'config/proveedores.json');
  const sups = loadJson<SupplierItem[]>(p, []);
  const idx = sups.findIndex((s) => s.nombre === sup.nombre);
  if (idx >= 0) sups[idx] = sup;
  else sups.push(sup);
  saveJson(p, sups);
  broadcastToCompany(companyId, 'actualizar_proveedores', sups);
  res.json(sups);
});

app.delete('/api/pos/suppliers/:nombre', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const p = getCompanyFile(companyId, 'config/proveedores.json');
  const sups = loadJson<SupplierItem[]>(p, []).filter((s) => s.nombre !== req.params.nombre);
  saveJson(p, sups);
  broadcastToCompany(companyId, 'actualizar_proveedores', sups);
  res.json(sups);
});

app.post('/api/pos/sales', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const comp = loadCompanies().find((c) => c.id === companyId);
  if (comp && !comp.modulos?.punto_venta) {
    res.status(403).json({ error: 'Esta empresa solo tiene renta de Restaurante; Punto de Venta Tienda no está contratado.' });
    return;
  }
  const actor = findUserByIdentifier(companyId, username);
  const isAdm = actor?.role === 'admin' || actor?.role === 'creador' || actor?.role === 'usuario/ventas';
  const canSell = isAdm || (actor?.modulos?.punto_venta !== false && actor?.modulos?.ventas !== false);
  if (!canSell) {
    res.status(403).json({ error: 'No tienes permiso para registrar ventas' });
    return;
  }
  const body = req.body as Omit<SaleRecord, 'id' | 'fecha_registro' | 'registrado_por'>;
  if (!body.productos || body.productos.length === 0) {
    res.status(400).json({ error: 'Carrito vacío' });
    return;
  }

  const ventasPath = getCompanyFile(companyId, 'logs/ventas.json');
  const ventas = loadJson<SaleRecord[]>(ventasPath, []);
  if (body.clientTxId) {
    const existingSale = ventas.find((v) => v.clientTxId === body.clientTxId);
    if (existingSale) {
      res.json(existingSale);
      return;
    }
  }

  const nowStr = formatDateTime12h(new Date());
  const nextId = ventas.length > 0 ? Math.max(...ventas.map((v) => v.id)) + 1 : 1001;

  const sale: SaleRecord = {
    id: nextId,
    clientTxId: body.clientTxId,
    fecha_registro: nowStr,
    cliente: body.cliente || 'Mostrador',
    metodo_pago: body.metodo_pago || 'Efectivo',
    referencia: body.referencia || '',
    origen: body.origen || 'Local',
    gastos_adicionales: body.gastos_adicionales || [],
    comentario: body.comentario || '',
    productos: body.productos,
    total: Number(body.total || 0),
    registrado_por: username,
  };
  ventas.push(sale);
  saveJson(ventasPath, ventas);

  // Deduct stock if controlled
  const invPath = getCompanyFile(companyId, 'config/inventario.json');
  const inv = loadJson<ProductItem[]>(invPath, []);
  for (const line of sale.productos) {
    const prod = inv.find((p) => p.codigo === line.codigo);
    if (prod && prod.control_inventario !== false) {
      prod.stock = Number(((prod.stock || 0) - Number(line.cantidad)).toFixed(3));
    }
  }
  saveJson(invPath, inv);

  if (sale.metodo_pago === 'Crédito') {
    const ccPath = getCompanyFile(companyId, 'logs/cuentas_clientes.json');
    const cc = loadJson<AccountLedgerEntry[]>(ccPath, []);
    cc.push({
      id: `${Date.now()}`,
      clientTxId: body.clientTxId,
      fecha_hora: nowStr,
      cliente: sale.cliente,
      tipo: 'Cargo',
      monto: sale.total,
      concepto: `Venta Folio #${sale.id}`,
      usuario: username,
    });
    saveJson(ccPath, cc);
    broadcastToCompany(companyId, 'actualizar_cuentas_clientes', cc);
  } else {
    const cajaPath = getCompanyFile(companyId, 'logs/caja.json');
    const caja = loadJson<CashMovement[]>(cajaPath, []);
    caja.push({
      id: `${Date.now()}`,
      clientTxId: body.clientTxId,
      fecha_hora: nowStr,
      tipo: 'Entrada',
      monto: sale.total,
      concepto: `Venta Folio #${sale.id}`,
      metodo_pago: sale.metodo_pago,
      usuario: username,
    });
    saveJson(cajaPath, caja);
    broadcastToCompany(companyId, 'actualizar_caja', caja);
  }

  broadcastToCompany(companyId, 'actualizar_ventas', ventas);
  broadcastToCompany(companyId, 'actualizar_inventario', inv);
  res.json(sale);
});

app.post('/api/pos/sales/:id/return', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const folio = Number(req.params.id);
  const { items } = req.body as { items: Array<{ codigo: string; cantidad: number }> };

  const ventasPath = getCompanyFile(companyId, 'logs/ventas.json');
  const ventas = loadJson<SaleRecord[]>(ventasPath, []);
  const sale = ventas.find((v) => v.id === folio);
  if (!sale) {
    res.status(404).json({ error: 'Ticket no encontrado' });
    return;
  }

  const invPath = getCompanyFile(companyId, 'config/inventario.json');
  const inv = loadJson<ProductItem[]>(invPath, []);

  let refund = 0;
  let allReturned = true;

  for (const line of sale.productos) {
    const reqItem = items.find((i) => i.codigo === line.codigo);
    const alreadyDev = line.devuelta || 0;
    const maxCanReturn = Math.max(0, line.cantidad - alreadyDev);
    const qty = reqItem ? Math.min(maxCanReturn, Math.max(0, Number(reqItem.cantidad))) : 0;
    if (qty > 0) {
      refund += qty * line.precio_venta;
      line.devuelta = alreadyDev + qty;
      const prod = inv.find((p) => p.codigo === line.codigo);
      if (prod && prod.control_inventario !== false) {
        prod.stock = Number(((prod.stock || 0) + qty).toFixed(3));
      }
    }
    if ((line.devuelta || 0) < line.cantidad) {
      allReturned = false;
    }
  }

  if (refund <= 0) {
    res.status(400).json({ error: 'No hay cantidades válidas por devolver' });
    return;
  }

  if (allReturned) sale.devuelta_totalmente = true;
  sale.procesado_por = username;
  saveJson(ventasPath, ventas);
  saveJson(invPath, inv);

  const nowStr = formatDateTime12h(new Date());
  if (sale.metodo_pago === 'Crédito') {
    const ccPath = getCompanyFile(companyId, 'logs/cuentas_clientes.json');
    const cc = loadJson<AccountLedgerEntry[]>(ccPath, []);
    cc.push({
      id: `${Date.now()}`,
      fecha_hora: nowStr,
      cliente: sale.cliente,
      tipo: 'Abono',
      monto: refund,
      concepto: `Devolución Folio #${sale.id}`,
      usuario: username,
    });
    saveJson(ccPath, cc);
    broadcastToCompany(companyId, 'actualizar_cuentas_clientes', cc);
  } else {
    const cajaPath = getCompanyFile(companyId, 'logs/caja.json');
    const caja = loadJson<CashMovement[]>(cajaPath, []);
    caja.push({
      id: `${Date.now()}`,
      fecha_hora: nowStr,
      tipo: 'Salida',
      monto: refund,
      concepto: `Devolución Folio #${sale.id}`,
      metodo_pago: sale.metodo_pago,
      usuario: username,
    });
    saveJson(cajaPath, caja);
    broadcastToCompany(companyId, 'actualizar_caja', caja);
  }

  const audit = appendAudit(
    companyId,
    username,
    'Devolución Venta',
    `Folio #${folio} - Reembolso $${refund.toFixed(2)}`
  );
  broadcastToCompany(companyId, 'actualizar_ventas', ventas);
  broadcastToCompany(companyId, 'actualizar_inventario', inv);
  broadcastToCompany(companyId, 'actualizar_auditoria', audit);

  res.json({ folio, reembolso: refund });
});

app.post('/api/pos/quotes', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const body = req.body as Omit<QuoteRecord, 'id' | 'fecha_registro' | 'estado' | 'registrado_por'>;
  const p = getCompanyFile(companyId, 'logs/cotizaciones.json');
  const quotes = loadJson<QuoteRecord[]>(p, []);
  if (body.clientTxId && quotes.some((q) => q.clientTxId === body.clientTxId)) {
    res.json(quotes);
    return;
  }
  const nextId = quotes.length > 0 ? Math.max(...quotes.map((q) => q.id)) + 1 : 5001;
  quotes.push({
    id: nextId,
    clientTxId: body.clientTxId,
    fecha_registro: formatDateTime12h(new Date()),
    cliente: body.cliente || 'Público General',
    vigencia: body.vigencia || '',
    productos: body.productos || [],
    total: Number(body.total || 0),
    estado: 'Pendiente',
    registrado_por: username,
  });
  saveJson(p, quotes);
  broadcastToCompany(companyId, 'actualizar_cotizaciones', quotes);
  res.json(quotes);
});

app.patch('/api/pos/quotes/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const id = Number(req.params.id);
  const { estado } = req.body as { estado: QuoteRecord['estado'] };
  const p = getCompanyFile(companyId, 'logs/cotizaciones.json');
  const quotes = loadJson<QuoteRecord[]>(p, []);
  const q = quotes.find((x) => x.id === id);
  if (q && estado) {
    q.estado = estado;
    saveJson(p, quotes);
    broadcastToCompany(companyId, 'actualizar_cotizaciones', quotes);
  }
  res.json(quotes);
});

app.post('/api/pos/purchases', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const actor = findUserByIdentifier(companyId, username);
  const isAdm = actor?.role === 'admin' || actor?.role === 'creador';
  const canPur = isAdm || (actor?.modulos?.punto_venta !== false && actor?.modulos?.inventario_compras !== false);
  if (!canPur) {
    res.status(403).json({ error: 'No tienes permiso para registrar compras e ingresos de inventario' });
    return;
  }
  const body = req.body as Omit<PurchaseRecord, 'id' | 'fecha_registro' | 'registrado_por'>;
  if (!body.productos || body.productos.length === 0) {
    res.status(400).json({ error: 'Compra sin productos' });
    return;
  }

  const p = getCompanyFile(companyId, 'config/compras.json');
  const purchases = loadJson<PurchaseRecord[]>(p, []);
  if (body.clientTxId) {
    const existingPur = purchases.find((c) => c.clientTxId === body.clientTxId);
    if (existingPur) {
      res.json(existingPur);
      return;
    }
  }

  const nowStr = formatDateTime12h(new Date());
  const nextId = purchases.length > 0 ? Math.max(...purchases.map((c) => c.id)) + 1 : 2001;

  const rec: PurchaseRecord = {
    id: nextId,
    clientTxId: body.clientTxId,
    fecha_registro: nowStr,
    proveedor: body.proveedor || 'General',
    folio_factura: body.folio_factura || '',
    fecha_factura: body.fecha_factura || '',
    fecha_entrega: body.fecha_entrega || '',
    estado: body.estado || 'Pendiente',
    fecha_pago: body.fecha_pago || '',
    metodo_pago: body.metodo_pago || 'Efectivo',
    productos: body.productos,
    total: Number(body.total || 0),
    registrado_por: username,
  };
  purchases.push(rec);
  saveJson(p, purchases);

  // Update inventory stock and cost
  const invPath = getCompanyFile(companyId, 'config/inventario.json');
  const inv = loadJson<ProductItem[]>(invPath, []);
  for (const line of rec.productos) {
    const existing = inv.find((item) => item.codigo === line.codigo);
    if (existing) {
      existing.stock = Number(((existing.stock || 0) + Number(line.cantidad)).toFixed(3));
      existing.costo_neto = Number(line.precio_compra);
    } else {
      inv.push({
        codigo: line.codigo,
        codigos: [line.codigo],
        fotos: [],
        descripcion: line.descripcion,
        departamento: 'General',
        categoria: 'General',
        unidad: 'PZA',
        control_inventario: true,
        impuestos: 16,
        proveedores_costos: [
          {
            prov: rec.proveedor,
            costo_sin_impuesto: Number(line.precio_compra),
            costo_con_impuesto: Number((line.precio_compra * 1.16).toFixed(2)),
          },
        ],
        costo_neto: Number(line.precio_compra),
        precios: [Number((line.precio_compra * 1.3).toFixed(2))],
        precios_con_impuesto: [Number((line.precio_compra * 1.3 * 1.16).toFixed(2))],
        utilidades: [30],
        precio_1: Number((line.precio_compra * 1.3 * 1.16).toFixed(2)),
        stock: Number(line.cantidad),
      });
    }
  }
  saveJson(invPath, inv);

  if (rec.estado === 'Pagada' && rec.metodo_pago === 'Efectivo') {
    const cajaPath = getCompanyFile(companyId, 'logs/caja.json');
    const caja = loadJson<CashMovement[]>(cajaPath, []);
    caja.push({
      id: `${Date.now()}`,
      clientTxId: body.clientTxId,
      fecha_hora: nowStr,
      tipo: 'Salida',
      monto: rec.total,
      concepto: `Pago Compra #${rec.id} (${rec.proveedor})`,
      metodo_pago: 'Efectivo',
      usuario: username,
    });
    saveJson(cajaPath, caja);
    broadcastToCompany(companyId, 'actualizar_caja', caja);
  }

  broadcastToCompany(companyId, 'actualizar_compras', purchases);
  broadcastToCompany(companyId, 'actualizar_inventario', inv);
  res.json(rec);
});

app.post('/api/pos/cash', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { tipo, monto, concepto, metodo_pago, clientTxId } = req.body as Partial<CashMovement>;
  if (!tipo || monto === undefined || !concepto?.trim()) {
    res.status(400).json({ error: 'Datos de caja incompletos' });
    return;
  }
  const p = getCompanyFile(companyId, 'logs/caja.json');
  const caja = loadJson<CashMovement[]>(p, []);
  if (clientTxId && caja.some((m) => m.clientTxId === clientTxId)) {
    res.json(caja);
    return;
  }
  caja.push({
    id: `${Date.now()}`,
    clientTxId,
    fecha_hora: formatDateTime12h(new Date()),
    tipo,
    monto: Number(monto),
    concepto: concepto.trim(),
    metodo_pago: metodo_pago || 'Efectivo',
    usuario: username,
  });
  saveJson(p, caja);
  broadcastToCompany(companyId, 'actualizar_caja', caja);
  res.json(caja);
});

// ==========================================
// RESTAURANT & KDS
// ==========================================
app.post('/api/restaurant/tables', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const comp = loadCompanies().find((c) => c.id === companyId);
  if (comp && !comp.modulos?.restaurante) {
    res.status(403).json({ error: 'La empresa no tiene renta activa para Restaurante' });
    return;
  }
  const actor = findUserByIdentifier(companyId, username);
  const isAdm = actor?.role === 'admin' || actor?.role === 'creador';
  if (!isAdm && actor?.modulos?.restaurante === false) {
    res.status(403).json({ error: 'Tu usuario no tiene asignada operatividad de Restaurante' });
    return;
  }
  const { nombre } = req.body as { nombre?: string };
  if (!nombre?.trim()) {
    res.status(400).json({ error: 'Nombre de mesa requerido' });
    return;
  }
  const p = getCompanyFile(companyId, 'logs/restaurante_mesas.json');
  const mesas = loadJson<RestaurantTable[]>(p, []);
  mesas.push({
    id: `mesa_${Date.now()}`,
    nombre: nombre.trim(),
    abierta_por: username,
    fecha_apertura: formatDateTime12h(new Date()),
    platillos: [],
    total: 0,
  });
  saveJson(p, mesas);
  broadcastToCompany(companyId, 'actualizar_mesas_restaurante', mesas);
  res.json(mesas);
});

app.post('/api/restaurant/orders', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const comp = loadCompanies().find((c) => c.id === companyId);
  if (comp && !comp.modulos?.restaurante) {
    res.status(403).json({ error: 'La empresa no tiene renta activa para Restaurante' });
    return;
  }
  const { mesa_id, platillos, total } = req.body as {
    mesa_id: string;
    platillos: RestaurantOrder['platillos'];
    total: number;
  };
  const mesasPath = getCompanyFile(companyId, 'logs/restaurante_mesas.json');
  const mesas = loadJson<RestaurantTable[]>(mesasPath, []);
  const mesa = mesas.find((m) => m.id === mesa_id);
  if (!mesa || !platillos || platillos.length === 0) {
    res.status(400).json({ error: 'Mesa o platillos inválidos' });
    return;
  }

  mesa.platillos = [...(mesa.platillos || []), ...platillos];
  mesa.total = mesa.platillos.reduce((sum, item) => sum + Number(item.precio || 0), 0);
  saveJson(mesasPath, mesas);

  const pedPath = getCompanyFile(companyId, 'logs/restaurante_pedidos.json');
  const pedidos = loadJson<RestaurantOrder[]>(pedPath, []);
  pedidos.push({
    id: `ord_${Date.now()}`,
    mesa_id: mesa.id,
    mesa_nombre: mesa.nombre,
    platillos,
    total: Number(total || 0),
    estado: 'Recepcion',
    fecha_hora: formatTime12h(new Date()),
    atendido_por: username,
  });
  saveJson(pedPath, pedidos);

  broadcastToCompany(companyId, 'actualizar_mesas_restaurante', mesas);
  broadcastToCompany(companyId, 'actualizar_pedidos_restaurante', pedidos);
  broadcastToCompany(companyId, 'recibir_alerta_restaurante', {
    titulo: `Nueva Comanda · ${mesa.nombre}`,
    mensaje: `${username} envió ${platillos.length} platillo(s) a cocina`,
    sonido: 'campana_cocina',
  });
  res.json({ mesas, pedidos });
});

app.patch('/api/restaurant/orders/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const { estado } = req.body as { estado: RestaurantOrder['estado'] };
  const pedPath = getCompanyFile(companyId, 'logs/restaurante_pedidos.json');
  let pedidos = loadJson<RestaurantOrder[]>(pedPath, []);
  const targetRef = pedidos.find((p) => p.id === req.params.id);
  if (estado === 'Entregado') {
    pedidos = pedidos.filter((p) => p.id !== req.params.id);
  } else if (targetRef) {
    targetRef.estado = estado;
  }
  saveJson(pedPath, pedidos);
  broadcastToCompany(companyId, 'actualizar_pedidos_restaurante', pedidos);
  if (targetRef && estado === 'Terminado') {
    broadcastToCompany(companyId, 'recibir_alerta_restaurante', {
      titulo: `Orden Lista · ${targetRef.mesa_nombre}`,
      mensaje: `Comanda terminada en cocina (Mesero: ${targetRef.atendido_por})`,
      sonido: 'campana_cocina',
    });
  }
  res.json(pedidos);
});

app.post('/api/restaurant/tables/:id/close', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { metodo_pago } = req.body as { metodo_pago?: string };

  const mesasPath = getCompanyFile(companyId, 'logs/restaurante_mesas.json');
  const mesas = loadJson<RestaurantTable[]>(mesasPath, []);
  const mesa = mesas.find((m) => m.id === req.params.id);
  if (!mesa) {
    res.status(404).json({ error: 'Mesa no encontrada' });
    return;
  }

  const nowStr = formatDateTime12h(new Date());
  if (mesa.total > 0) {
    const cajaPath = getCompanyFile(companyId, 'logs/caja.json');
    const caja = loadJson<CashMovement[]>(cajaPath, []);
    caja.push({
      id: `${Date.now()}`,
      fecha_hora: nowStr,
      tipo: 'Entrada',
      monto: mesa.total,
      concepto: `Cuenta Mesa: ${mesa.nombre}`,
      metodo_pago: metodo_pago || 'Efectivo',
      usuario: username,
    });
    saveJson(cajaPath, caja);
    broadcastToCompany(companyId, 'actualizar_caja', caja);

    const histPath = getCompanyFile(companyId, 'logs/restaurante_historial.json');
    const hist = loadJson<Array<Record<string, unknown>>>(histPath, []);
    hist.push({
      mesa: mesa.nombre,
      platillos: mesa.platillos,
      total: mesa.total,
      metodo_pago: metodo_pago || 'Efectivo',
      cobro_por: username,
      fecha_cierre: nowStr,
    });
    saveJson(histPath, hist);
  }

  const remaining = mesas.filter((m) => m.id !== req.params.id);
  saveJson(mesasPath, remaining);
  broadcastToCompany(companyId, 'actualizar_mesas_restaurante', remaining);
  res.json(remaining);
});

app.post('/api/restaurant/day-menu', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const menu = req.body as DayMenu;
  const p = getCompanyFile(companyId, 'config/menu_dia.json');
  saveJson(p, menu);
  broadcastToCompany(companyId, 'actualizar_menu_dia', menu);
  res.json(menu);
});

// ==========================================
// ACCOUNTING
// ==========================================
app.post('/api/accounting/expenses', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { categoria, monto, concepto } = req.body as Partial<AccountingExpense>;
  if (!categoria || !monto || !concepto?.trim()) {
    res.status(400).json({ error: 'Datos de gasto requeridos' });
    return;
  }
  const p = getCompanyFile(companyId, 'logs/contabilidad.json');
  const expenses = loadJson<AccountingExpense[]>(p, []);
  expenses.push({
    id: `${Date.now()}`,
    fecha_hora: formatDateTime12h(new Date()),
    categoria,
    monto: Number(monto),
    concepto: concepto.trim(),
    usuario: username,
  });
  saveJson(p, expenses);
  broadcastToCompany(companyId, 'actualizar_contabilidad', expenses);
  res.json(expenses);
});

app.post('/api/accounting/employee-accounts', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { empleado, monto, tipo, concepto } = req.body as {
    empleado: string;
    monto: number;
    tipo: 'Cargo' | 'Abono';
    concepto: string;
  };
  if (!empleado || !monto || !concepto?.trim()) {
    res.status(400).json({ error: 'Datos incompletos' });
    return;
  }
  const p = getCompanyFile(companyId, 'logs/cuentas_empleados.json');
  const accounts = loadJson<AccountLedgerEntry[]>(p, []);
  accounts.push({
    id: `${Date.now()}`,
    fecha_hora: formatDateTime12h(new Date()),
    empleado,
    monto: Number(monto),
    tipo,
    concepto: concepto.trim(),
    usuario: username,
  });
  saveJson(p, accounts);
  broadcastToCompany(companyId, 'actualizar_cuentas_emp', accounts);
  res.json(accounts);
});

// ==========================================
// ADMIN, USERS (WITH GMAIL), BRANDING, MASTER & HELPDESK
// ==========================================
app.get('/api/admin/users', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const users = loadCompanyUsers(companyId).map(sanitizeUserPublic);
  res.json(users);
});

app.post('/api/admin/users', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const actor = req.auth!.username!;
  const { idOriginal, nombre, password, role, telefono, correo, direccion, modulos } = req.body as {
    idOriginal?: string;
    nombre: string;
    password?: string;
    role: UserRole;
    telefono?: string;
    correo?: string;
    direccion?: string;
    modulos?: UserRecord['modulos'];
  };

  if (!nombre?.trim()) {
    res.status(400).json({ error: 'Nombre de usuario obligatorio' });
    return;
  }

  let assignedRole: UserRole = role || 'user';
  if (assignedRole === 'creador' && companyId !== 'master') {
    assignedRole = 'admin';
  }

  const users = loadCompanyUsers(companyId);
  const comp = loadCompanies().find((c) => c.id === companyId);
  const allowPos = comp ? Boolean(comp.modulos?.punto_venta) : true;
  const allowRest = comp ? Boolean(comp.modulos?.restaurante) : true;

  const clampModulos = (raw?: UserRecord['modulos']): UserRecord['modulos'] => {
    const base: UserRecord['modulos'] = raw || {
      archivos: true,
      punto_venta: allowPos,
      restaurante: allowRest,
      contabilidad: false,
      configuracion: false,
      ventas: allowPos,
      inventario_compras: allowPos,
      restaurante_meseros: allowRest,
      restaurante_cocina: allowRest,
      restaurante_caja: allowRest,
    };
    return {
      ...base,
      punto_venta: allowPos && Boolean(base.punto_venta),
      ventas: allowPos && Boolean(base.ventas ?? base.punto_venta),
      inventario_compras: allowPos && Boolean(base.inventario_compras),
      restaurante: allowRest && Boolean(base.restaurante),
      restaurante_meseros: allowRest && Boolean(base.restaurante_meseros ?? base.restaurante),
      restaurante_cocina: allowRest && Boolean(base.restaurante_cocina ?? base.restaurante),
      restaurante_caja: allowRest && Boolean(base.restaurante_caja ?? base.restaurante),
    };
  };

  const existing = idOriginal ? users.find((u) => u.id === idOriginal || u.nombre === idOriginal) : undefined;

  if (existing) {
    existing.nombre = nombre.trim();
    existing.role = assignedRole;
    existing.telefono = telefono ?? existing.telefono ?? '';
    existing.correo = (correo ?? existing.correo ?? '').trim().toLowerCase();
    existing.direccion = direccion ?? existing.direccion ?? '';
    if (modulos) existing.modulos = clampModulos(modulos);
    if (password?.trim()) existing.passwordHash = hashPassword(password.trim());
    saveUser(companyId, existing);
    broadcastToUser(companyId, existing.nombre, 'usuario_actualizado', sanitizeUserPublic(existing));
    const audit = appendAudit(companyId, actor, 'Gestión Usuarios', `Editó perfil/permisos de: ${existing.nombre}`);
    broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  } else {
    if (!password?.trim()) {
      res.status(400).json({ error: 'Contraseña obligatoria para usuario nuevo' });
      return;
    }
    const cleanEmail = (correo || '').trim().toLowerCase();
    if (
      users.some(
        (u) =>
          u.nombre.toLowerCase() === nombre.trim().toLowerCase() ||
          (cleanEmail && u.correo?.toLowerCase() === cleanEmail)
      )
    ) {
      res.status(409).json({ error: 'El nombre o correo Gmail ya pertenece a otro usuario' });
      return;
    }
    const newUser: UserRecord = {
      id: `usr_${Date.now()}`,
      nombre: nombre.trim(),
      correo: cleanEmail,
      passwordHash: hashPassword(password.trim()),
      role: assignedRole,
      telefono: (telefono || '').trim(),
      direccion: (direccion || '').trim(),
      status: 'activo',
      modulos: clampModulos(modulos),
      notas: [],
      prefs: {
        tema: 'dark',
        layout: 'layout-left',
        chat_size: 13,
        formato_hora: '12',
        notif_duration: 10,
        alert_sound: 'alerta_corporativa',
        calendar_sound: 'calendario_campana',
        chat_sound: 'chat_burbuja',
      },
    };
    saveUser(companyId, newUser);
    const audit = appendAudit(companyId, actor, 'Gestión Usuarios', `Creó al usuario: ${newUser.nombre}`);
    broadcastToCompany(companyId, 'actualizar_auditoria', audit);
  }

  const updated = loadCompanyUsers(companyId).filter((u) => u.status !== 'baja');
  broadcastToCompany(
    companyId,
    'usuarios_chat_actualizados',
    updated.map((u) => ({ nombre: u.nombre, correo: u.correo, role: u.role }))
  );
  res.json(updated.map(sanitizeUserPublic));
});

app.delete('/api/admin/users/:id', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const actor = req.auth!.username!;
  const users = loadCompanyUsers(companyId);
  const target = users.find((u) => u.id === req.params.id || u.nombre === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Usuario no encontrado' });
    return;
  }
  if (target.role === 'creador' || target.id === req.auth?.userId) {
    res.status(400).json({ error: 'No puedes eliminar tu propia cuenta activa ni al Creador General' });
    return;
  }

  deleteUserFile(companyId, target.id || target.nombre);
  const audit = appendAudit(companyId, actor, 'Gestión Usuarios', `Eliminó al usuario: ${target.nombre}`);
  broadcastToCompany(companyId, 'actualizar_auditoria', audit);

  const updated = loadCompanyUsers(companyId).filter((u) => u.status !== 'baja');
  broadcastToCompany(
    companyId,
    'usuarios_chat_actualizados',
    updated.map((u) => ({ nombre: u.nombre, correo: u.correo, role: u.role }))
  );
  res.json(updated.map(sanitizeUserPublic));
});

app.post('/api/admin/system-config', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const body = req.body as SystemConfig;
  const p = getCompanyFile(companyId, 'config/sistema.json');
  const current = loadJson<SystemConfig>(p, {});
  const updated: SystemConfig = { ...current, ...body };
  if (req.auth!.role !== 'creador' || companyId !== 'master') {
    updated.fondo_estacional = current.fondo_estacional;
  }
  saveJson(p, updated);
  broadcastToCompany(companyId, 'sys_actualizado', updated);
  res.json(updated);
});

app.post('/api/admin/renew-internal', requireAdmin, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const { key } = req.body as { key?: string };
  const cleanKey = (key || '').trim().toUpperCase();
  const companies = loadCompanies();
  const comp = companies.find((c) => c.id === companyId);
  if (!comp) {
    res.status(404).json({ error: 'Empresa no encontrada' });
    return;
  }

  const keys = loadKeys();
  const idx = keys.findIndex((k) => k.key === cleanKey && k.correo === comp.correo.toLowerCase());
  if (idx === -1) {
    res.status(400).json({ error: 'Key inválida o no corresponde a esta empresa' });
    return;
  }
  const foundKey = keys[idx];
  const now = new Date();
  let base = comp.vencimiento ? new Date(`${comp.vencimiento}T00:00:00`) : now;
  if (Number.isNaN(base.getTime()) || base < now) base = now;
  base.setDate(base.getDate() + 30 * Number(foundKey.meses || 1));
  comp.vencimiento = formatDate10(base);
  comp.status = 'activo';
  comp.plan = `${foundKey.meses} Mes(es) (Key)`;
  saveCompanies(companies);
  keys.splice(idx, 1);
  saveKeys(keys);
  res.json({ vencimiento: comp.vencimiento });
});

function sanitizeCompanyList(companies: CompanyRecord[]) {
  return companies.map((c) => ({
    id: c.id,
    nombre: c.nombre,
    rfc: c.rfc,
    correo: c.correo,
    almacenaje: c.almacenaje,
    vencimiento: c.vencimiento,
    status: c.status,
    plan: c.plan || (c.id === 'master' ? 'Master Ilimitado' : 'Corporativo'),
    createdViaGoogle: Boolean(c.createdViaGoogle),
    renta: c.renta,
    modulos: c.modulos,
  }));
}

// MASTER SUPERADMIN ENDPOINTS
app.get('/api/master/companies', requireMasterCreator, (_req, res) => {
  res.json(sanitizeCompanyList(loadCompanies()));
});

app.post('/api/master/companies', requireMasterCreator, (req, res) => {
  const { id, nombre, rfc, correo, password, almacenaje, vencimiento, status, plan, renta, modulos } = req.body as {
    id?: string;
    nombre: string;
    rfc?: string;
    correo: string;
    password?: string;
    almacenaje?: number;
    vencimiento?: string;
    status?: 'activo' | 'inactivo';
    plan?: string;
    renta?: CompanyRecord['renta'];
    modulos?: CompanyRecord['modulos'];
  };
  const cleanEmail = (correo || '').trim().toLowerCase();
  if (!nombre?.trim() || !cleanEmail) {
    res.status(400).json({ error: 'Nombre y correo son obligatorios' });
    return;
  }

  const syncModsWithRenta = (baseMods: CompanyRecord['modulos'], r?: CompanyRecord['renta']): CompanyRecord['modulos'] => {
    if (!r) return baseMods;
    const posAct = Boolean(r.tienda?.activa);
    const restAct = Boolean(r.restaurante?.activa);
    return {
      ...baseMods,
      punto_venta: posAct,
      ventas: posAct,
      inventario_compras: posAct,
      restaurante: restAct,
      restaurante_meseros: restAct,
      restaurante_cocina: restAct,
      restaurante_caja: restAct,
    };
  };

  const companies = loadCompanies();
  const existing = id ? companies.find((c) => c.id === id) : undefined;
  if (existing) {
    if (companies.some((c) => c.correo.toLowerCase() === cleanEmail && c.id !== existing.id)) {
      res.status(409).json({ error: 'El correo ya pertenece a otra empresa' });
      return;
    }
    existing.nombre = nombre.trim();
    existing.rfc = rfc || existing.rfc;
    existing.correo = cleanEmail;
    if (password?.trim()) existing.passwordHash = hashPassword(password.trim());
    existing.almacenaje = Number(almacenaje ?? existing.almacenaje ?? 0);
    existing.vencimiento = vencimiento || existing.vencimiento;
    if (status) existing.status = status;
    if (plan) existing.plan = plan;
    if (renta) existing.renta = renta;
    if (modulos) existing.modulos = syncModsWithRenta(modulos, renta || existing.renta);
    else if (renta) existing.modulos = syncModsWithRenta(existing.modulos, renta);
  } else {
    if (!password?.trim()) {
      res.status(400).json({ error: 'Contraseña requerida para empresa nueva' });
      return;
    }
    if (companies.some((c) => c.correo.toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'El correo ya está registrado' });
      return;
    }
    const newId = `emp_${Date.now()}`;
    const defaultMods: CompanyRecord['modulos'] = modulos || {
      archivos: true,
      punto_venta: true,
      restaurante: true,
      contabilidad: true,
      configuracion: true,
      ventas: true,
      inventario_compras: true,
    };
    const syncedMods = syncModsWithRenta(defaultMods, renta);
    companies.push({
      id: newId,
      nombre: nombre.trim(),
      rfc: rfc || 'Pendiente',
      correo: cleanEmail,
      passwordHash: hashPassword(password.trim()),
      almacenaje: Number(almacenaje || 0),
      vencimiento: vencimiento || '2099-12-31',
      status: status || 'activo',
      plan: plan || 'Corporativo',
      renta,
      modulos: syncedMods,
    });
    getCompanyDir(newId);
    getCompanyUploadsDir(newId);
  }
  saveCompanies(companies);
  if (existing) {
    broadcastToCompany(existing.id, 'compania_actualizada', {
      renta: existing.renta,
      modulos: existing.modulos,
      plan: existing.plan,
      status: existing.status,
      vencimiento: existing.vencimiento,
    });
  }
  res.json(sanitizeCompanyList(companies));
});

// Exclusive subscription approval & time assignment endpoint (ckriecss@gmail.com only)
app.post('/api/master/companies/:id/subscription', requireCkriecsSuperAdmin, (req, res) => {
  const companies = loadCompanies();
  const target = companies.find((c) => c.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Empresa no encontrada' });
    return;
  }
  if (target.id === 'master') {
    res.status(400).json({ error: 'La empresa Master no requiere cambios de vigencia' });
    return;
  }

  const { status, meses, dias, vencimiento, plan, resetFromToday, renta } = req.body as {
    status?: 'activo' | 'inactivo';
    meses?: number;
    dias?: number;
    vencimiento?: string;
    plan?: string;
    resetFromToday?: boolean;
    renta?: CompanyRecord['renta'];
  };

  const now = new Date();
  let baseDate =
    !resetFromToday && target.vencimiento ? new Date(`${target.vencimiento}T00:00:00`) : now;
  if (Number.isNaN(baseDate.getTime()) || baseDate < now) {
    baseDate = now;
  }

  if (vencimiento && /^\d{4}-\d{2}-\d{2}$/.test(vencimiento)) {
    target.vencimiento = vencimiento;
  } else if (meses && Number(meses) > 0) {
    const nextDate = new Date(baseDate.getTime());
    nextDate.setMonth(nextDate.getMonth() + Number(meses));
    target.vencimiento = formatDate10(nextDate);
    target.plan =
      plan ||
      (Number(meses) >= 12
        ? 'Anualidad (12 Meses)'
        : Number(meses) === 6
        ? 'Semestral (6 Meses)'
        : Number(meses) === 3
        ? 'Trimestral (3 Meses)'
        : 'Mensualidad (1 Mes)');
  } else if (dias && Number(dias) > 0) {
    const nextDate = new Date(baseDate.getTime());
    nextDate.setDate(nextDate.getDate() + Number(dias));
    target.vencimiento = formatDate10(nextDate);
    target.plan = plan || `+${Number(dias)} Días`;
  } else if (plan) {
    target.plan = plan;
  }

  if (renta) {
    target.renta = renta;
    const posAct = Boolean(renta.tienda?.activa);
    const restAct = Boolean(renta.restaurante?.activa);
    target.modulos = {
      ...target.modulos,
      punto_venta: posAct,
      ventas: posAct,
      inventario_compras: posAct,
      restaurante: restAct,
      restaurante_meseros: restAct,
      restaurante_cocina: restAct,
      restaurante_caja: restAct,
    };
  }

  if (status) {
    target.status = status;
  } else if (meses || dias || vencimiento) {
    target.status = 'activo';
  }

  saveCompanies(companies);
  broadcastToCompany(target.id, 'compania_actualizada', {
    renta: target.renta,
    modulos: target.modulos,
    plan: target.plan,
    status: target.status,
    vencimiento: target.vencimiento,
  });
  res.json({
    updated: {
      id: target.id,
      nombre: target.nombre,
      correo: target.correo,
      rfc: target.rfc,
      almacenaje: target.almacenaje,
      vencimiento: target.vencimiento,
      status: target.status,
      plan: target.plan,
      renta: target.renta,
      modulos: target.modulos,
    },
    companies: sanitizeCompanyList(companies),
  });
});

app.delete('/api/master/companies/:id', requireMasterCreator, (req, res) => {
  if (req.params.id === 'master') {
    res.status(400).json({ error: 'No se puede eliminar la empresa Master' });
    return;
  }
  const companies = loadCompanies().filter((c) => c.id !== req.params.id);
  saveCompanies(companies);
  const cdir = getCompanyDir(req.params.id);
  if (fs.existsSync(cdir)) fs.rmSync(cdir, { recursive: true, force: true });
  const udir = getCompanyUploadsDir(req.params.id);
  if (fs.existsSync(udir)) fs.rmSync(udir, { recursive: true, force: true });
  res.json({ ok: true });
});

app.post('/api/master/generate-key', requireMasterCreator, (req, res) => {
  const { correo, meses } = req.body as { correo?: string; meses?: number };
  const cleanEmail = (correo || '').trim().toLowerCase();
  if (!cleanEmail || !meses || meses < 1) {
    res.status(400).json({ error: 'Correo y meses válidos requeridos' });
    return;
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const groups: string[] = [];
  for (let g = 0; g < 6; g++) {
    let seg = '';
    for (let i = 0; i < 4; i++) {
      seg += chars[crypto.randomInt(chars.length)];
    }
    groups.push(seg);
  }
  const key = groups.join('-');
  const keys = loadKeys();
  keys.push({
    key,
    correo: cleanEmail,
    meses: Number(meses),
    fecha_generacion: formatDateTime12h(new Date()),
  });
  saveKeys(keys);
  res.json({ key });
});

// HELPDESK
app.post('/api/helpdesk', requireUserAuth, (req: AuthedRequest, res) => {
  const companyId = req.auth!.companyId;
  const username = req.auth!.username!;
  const { asunto } = req.body as { asunto?: string };
  if (!asunto?.trim()) {
    res.status(400).json({ error: 'Describe el problema' });
    return;
  }
  const comp = loadCompanies().find((c) => c.id === companyId);
  const tickets = loadHelpdesk();
  const ticket: HelpdeskTicket = {
    id: `tkt_${Date.now()}`,
    empresaId: companyId,
    empresa: comp?.nombre || companyId,
    usuario: username,
    asunto: asunto.trim(),
    fecha_hora: formatDateTime12h(new Date()),
    estado: 'Abierto',
  };
  tickets.push(ticket);
  saveHelpdesk(tickets);
  broadcastToCompany('master', 'actualizar_helpdesk', tickets);
  res.json(ticket);
});

app.patch('/api/helpdesk/:id', requireUserAuth, (req: AuthedRequest, res) => {
  const username = req.auth!.username!;
  const { estado } = req.body as { estado: HelpdeskTicket['estado'] };
  const tickets = loadHelpdesk();
  const t = tickets.find((x) => x.id === req.params.id);
  if (t) {
    if (estado === 'En Proceso' && req.auth!.companyId === 'master') {
      t.estado = 'En Proceso';
      t.atendido_por = username;
    } else if (estado === 'Resuelto') {
      t.estado = 'Resuelto';
      t.fecha_cierre = formatDateTime12h(new Date());
    }
    saveHelpdesk(tickets);
    broadcastToCompany('master', 'actualizar_helpdesk', tickets);
  }
  res.json(tickets);
});

// ==========================================
// CALENDAR REAL-TIME ALARM WATCHER
// ==========================================
setInterval(() => {
  try {
    const now = new Date();
    const todayPrefix = formatDate10(now);
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const currentKey = `${todayPrefix} ${hhmm}`;
    const companies = loadCompanies();
    for (const comp of companies) {
      const calPath = getCompanyFile(comp.id, 'scheduled/prog.json');
      if (!fs.existsSync(calPath)) continue;
      const events = loadJson<CalendarEvent[]>(calPath, []);
      let changed = false;
      for (const ev of events) {
        if (!ev.completada && !ev.notificado && ev.fecha_hora && ev.fecha_hora.slice(0, 16) === currentKey) {
          ev.notificado = true;
          changed = true;
          broadcastToCompany(comp.id, 'recibir_alerta_calendario', ev);
        }
      }
      if (changed) {
        saveJson(calPath, events);
        broadcastToCompany(comp.id, 'actualizar_calendario', events);
      }
    }
  } catch {
    // Keep calendar scheduler resilient
  }
}, 15_000);

// ==========================================
// VITE / STATIC SPA SERVING
// ==========================================
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
        hmr: hmrDisabled ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CISTek ERP servidor escuchando en http://0.0.0.0:${PORT}`);
  });
}

start();
