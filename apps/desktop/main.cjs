// MY_IA · Escritorio Windows x64 (Electron)
// - Arranca el backend MY_IA empaquetado (server.cjs, ELECTRON_RUN_AS_NODE)
//   en loopback interno (solo esta máquina, sin acceso web), y carga la web servida por él.
// - Puente local por IPC (bridge.cjs): sin puertos expuestos a Internet.
// - Los modelos de IA NO van en el instalador: se conectan por .env.
const { app, BrowserWindow, dialog, ipcMain, shell, screen, protocol } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const PIPE_PATH = '\\\\.\\pipe\\myia-api';
try { protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]); } catch { /* noop */ }
function pipeRequest(pathWithQuery, method, headers, bodyBuf) {
  return new Promise((resolve, reject) => {
    const agent = new http.Agent({ keepAlive: false, createConnection: () => net.connect(PIPE_PATH) });
    const r = http.request({ agent, host: 'myia', path: pathWithQuery, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    if (bodyBuf && bodyBuf.length) r.write(bodyBuf);
    r.end();
  });
}
const { detectTools, launchDetached, compileSketch, unityExe, blenderExe } = require('./bridge.cjs');

const isDev = !app.isPackaged;
const API_PORT = process.env.API_PORT || '8000';
let apiChild = null;
let mainWindow = null;

function myiaDataRoot() {
  // Datos del usuario fuera de Program Files: Documentos\My_AI (Proyectos, .env opcional)
  const docs = app.getPath('documents');
  const root = path.join(docs, 'My_AI');
  fs.mkdirSync(root, { recursive: true });
  return root;
}
function bundledServerPath() {
  if (isDev) return path.join(__dirname, '..', '..', 'services', 'api', 'src', 'server.mjs');
  return path.join(process.resourcesPath, 'server.cjs');
}
function webDistPath() {
  if (isDev) return path.join(__dirname, '..', 'web', 'dist');
  return path.join(process.resourcesPath, 'web-dist');
}
function repoRootDev() { return path.join(__dirname, '..', '..'); }

async function healthCheck() {
  try { const r = await pipeRequest('/api/health', 'GET', {}, null); return r.status === 200; } catch { /* cae a loopback */ }
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${API_PORT}/api/health`, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false)); req.setTimeout(1500, () => { req.destroy(); resolve(false); });
  });
}
async function waitHealthy(ms = 45000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await healthCheck()) return true; await new Promise((r) => setTimeout(r, 200)); }
  return false;
}
function startApi() {
  const root = isDev ? repoRootDev() : myiaDataRoot();
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    API_PORT,
    MYIA_ROOT: root,
    MYIA_DATA_DIR: path.join(root, '.myia-data'),
    MYIA_PROJECTS_DIR: process.env.MYIA_PROJECTS_DIR || path.join(root, 'Proyectos'),
    MYIA_WEB_DIST: webDistPath(),
    MYIA_PIPE_PATH: PIPE_PATH,
    MYIA_GEN3D_SCRIPT: isDev ? path.join(repoRootDev(), 'scripts', 'gen3d_blender.py') : path.join(process.resourcesPath, 'gen3d_blender.py'),
    MYIA_GRADIO_CLIENT: isDev ? path.join(repoRootDev(), 'services', 'api', 'node_modules', '@gradio', 'client', 'dist', 'index.cjs') : path.join(process.resourcesPath, 'gradio', 'node_modules', '@gradio', 'client', 'dist', 'index.cjs'),
    MYIA_MODELS_DIR: process.env.MYIA_MODELS_DIR || (fs.existsSync(String.raw`D:\My_AI\Modelos_AI`) ? String.raw`D:\My_AI\Modelos_AI` : path.join(root, 'Modelos_AI')),
  };
  apiChild = spawn(process.execPath, [bundledServerPath()], { env, windowsHide: true, stdio: 'inherit' });
  apiChild.on('exit', (code) => { if (code && mainWindow) console.error('[MY_IA API] salió con código', code); });
}

function createWindow() {
  // Tamaño según el monitor real (p. ej. 1024x728 útil en un 19"): nunca desborda la pantalla.
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const winW = Math.max(640, Math.min(1280, wa.width - 16));
  const winH = Math.max(480, Math.min(800, wa.height - 16));
  mainWindow = new BrowserWindow({
    width: winW, height: winH, minWidth: 640, minHeight: 480,
    title: 'MY_IA',
    backgroundColor: '#04141c',
    title: 'MY_IA - Plataforma Personal de IA',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url) && !url.includes('127.0.0.1')) { shell.openExternal(url); return { action: 'deny' }; } return { action: 'allow' }; });
  const devUrl = process.env.MYIA_DEV_URL;
  mainWindow.loadURL(devUrl || 'app://myia/');
  mainWindow.on('closed', () => { mainWindow = null; });
}

// --- Puente local (IPC allowlist) ---
ipcMain.handle('myia:detectTools', async () => detectTools());
ipcMain.handle('myia:launchTool', async (_e, kind) => {
  const exe = kind === 'blender' ? blenderExe() : unityExe();
  if (!exe) return { ok: false, error: `${kind} no detectado en este equipo.` };
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'question', buttons: ['Cancelar', 'Abrir'],
    defaultId: 0, cancelId: 0,
    title: 'MY_IA · Puente local',
    message: `¿Abrir ${kind === 'blender' ? 'Blender 5.3' : 'Unity 6'}?\n${exe}`,
  });
  if (response !== 1) return { ok: false, cancelled: true };
  const pid = launchDetached(exe, kind === 'blender' ? [] : []);
  return { ok: true, pid, exe };
});
ipcMain.handle('myia:compile', async (_e, payload) => {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning', buttons: ['Cancelar', 'Compilar'],
    defaultId: 0, cancelId: 0,
    title: 'MY_IA · Compilar',
    message: `¿Compilar el sketch para «${payload?.board || 'placa'}»?\nCompilar NO carga nada a la placa: subir el firmware se hace aparte, tras verificar modelo y voltaje.`,
  });
  if (response !== 1) return { ok: false, cancelled: true };
  return compileSketch({ board: payload?.board, code: String(payload?.code || ''), workRoot: path.join(myiaDataRoot(), 'compilaciones') });
});
ipcMain.handle('myia:openFolder', async (_e, p) => {
  const allowed = [myiaDataRoot(), String.raw`D:\My_AI\Proyectos`, String.raw`D:\My_AI`];
  const target = path.resolve(String(p || ''));
  if (!allowed.some((a) => target === a || target.startsWith(path.resolve(a) + path.sep))) return { ok: false, error: 'Carpeta fuera de las rutas permitidas de MY_IA.' };
  await shell.openPath(target);
  return { ok: true };
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); }
app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });

app.whenReady().then(async () => {
  // Protocolo propio de la app: la interfaz se sirve desde los archivos empaquetados
  // (sin barra de direcciones web) y /api se reenvía al backend interno por tubo nombrado.
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.txt': 'text/plain', '.woff2': 'font/woff2' };
  protocol.handle('app', async (request) => {
    const u = new URL(request.url);
    if (u.pathname.startsWith('/api/')) {
      const method = request.method;
      const buf = (method === 'GET' || method === 'HEAD') ? null : Buffer.from(await request.arrayBuffer());
      const headers = {};
      for (const [k, v] of Object.entries(request.headers)) { const lk = k.toLowerCase(); if (lk !== 'host' && lk !== 'connection' && lk !== 'content-length') headers[k] = v; }
      if (buf) headers['content-length'] = String(buf.length);
      try {
        const r = await pipeRequest(u.pathname + u.search, method, headers, buf);
        const outH = {};
        for (const [k, v] of Object.entries(r.headers)) { if (k.toLowerCase() !== 'content-length') outH[k] = v; }
        return new Response(r.body, { status: r.status, headers: outH });
      } catch (e) {
        return fetch(`http://127.0.0.1:${API_PORT}${u.pathname}${u.search}`, { method, headers, body: buf || undefined });
      }
    }
    const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname.slice(1));
    const safe = path.resolve(path.join(webDistPath(), rel));
    if (!safe.startsWith(path.resolve(webDistPath()))) return new Response('Not Found', { status: 404 });
    try {
      const data = await fs.promises.readFile(safe);
      return new Response(data, { headers: { 'Content-Type': MIME[path.extname(safe).toLowerCase()] || 'application/octet-stream' } });
    } catch {
      const idx = await fs.promises.readFile(path.join(webDistPath(), 'index.html'));
      return new Response(idx, { headers: { 'Content-Type': 'text/html' } });
    }
  });
  if (!(await healthCheck())) {
    startApi();
    const ok = await waitHealthy();
    if (!ok) dialog.showErrorBox('MY_IA', 'El backend local no arrancó. Cierra MY_IA si quedó abierto y reintenta.');
  }
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('quit', () => { try { apiChild?.kill(); } catch { /* noop */ } });
