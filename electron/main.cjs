const { app, BrowserWindow, Notification, ipcMain, session } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

app.setAppUserModelId('com.cistek.erp');

let mainWindow = null;
let serverProc = null;

function getAppIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'public', 'pwa-512x512.png')
    : path.join(__dirname, '..', 'public', 'pwa-512x512.png');
}

function waitForServer(url, retries = 40) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (n <= 0) reject(new Error('El servidor interno no respondió a tiempo.'));
          else setTimeout(() => attempt(n - 1), 300);
        });
    };
    attempt(retries);
  });
}

function startEmbeddedServer() {
  const isPackaged = app.isPackaged;
  const rootDir = isPackaged ? process.resourcesPath : path.join(__dirname, '..');
  const bundledServer = path.join(rootDir, 'dist-server', 'server.cjs');
  const dataDir = path.join(app.getPath('userData'), 'cistek-data');

  const env = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: '3000',
    CISTEK_DATA_DIR: dataDir,
    ELECTRON_RUN_AS_NODE: '1',
  };

  serverProc = spawn(process.execPath, [bundledServer], {
    cwd: rootDir,
    env,
    stdio: 'pipe',
  });

  serverProc.on('error', (err) => {
    console.error('Error iniciando backend CISTek:', err);
  });
}

ipcMain.on('cistek-notify', (_event, opts) => {
  try {
    if (Notification.isSupported()) {
      const notif = new Notification({
        title: String(opts?.title || 'CISTek ERP'),
        body: String(opts?.body || ''),
        icon: getAppIconPath(),
        urgency: opts?.urgent ? 'critical' : 'normal',
        timeoutType: opts?.urgent ? 'never' : 'default',
        silent: true,
      });
      notif.on('click', () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      });
      notif.show();
    }
    if (mainWindow && !mainWindow.isFocused()) {
      mainWindow.flashFrame(true);
    }
  } catch (err) {
    console.error('Error mostrando notificación nativa Windows:', err);
  }
});

async function createWindow() {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = ['notifications', 'media', 'audioCapture', 'fullscreen', 'clipboard-sanitized-write'];
    callback(allowed.includes(permission));
  });

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: "CISTek's ERP Corporativo",
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const remoteTarget = process.env.CISTEK_SERVER_URL && process.env.CISTEK_SERVER_URL.trim();
  const initialUrl = remoteTarget || 'http://127.0.0.1:3000';

  if (!remoteTarget) {
    try {
      await waitForServer('http://127.0.0.1:3000/api/auth/status');
    } catch (err) {
      console.error(err);
    }
  }
  await mainWindow.loadURL(initialUrl);
}

app.whenReady().then(() => {
  startEmbeddedServer();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (serverProc) {
    serverProc.kill();
    serverProc = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
