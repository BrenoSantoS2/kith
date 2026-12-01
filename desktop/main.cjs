// App de Mac do Kith: sobe o servidor Next (standalone) num processo filho e abre a janela apontando pra ele.
// Dev: KITH_DEV_URL=http://localhost:3000 pnpm desktop:dev (usa o `pnpm dev` que já está rodando).
const { app, BrowserWindow, Menu, dialog, nativeTheme, shell, utilityProcess } = require('electron')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')

app.setName('Kith')
// ~/Library/Application Support/Kith: fora da Mesa/Documentos (que o iCloud sincroniza)
app.setPath('userData', path.join(app.getPath('appData'), 'Kith'))

// porta fixa (com plano B): localStorage (tema, preferências do mapa) é por origem, e uma porta nova a cada abertura zeraria tudo
const PREFERRED_PORT = 47610
const DEV_URL = process.env.KITH_DEV_URL

let server = null
let baseUrl = null
let quitting = false

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => focusOrCreate())
  app.whenReady().then(start)
}

async function start() {
  Menu.setApplicationMenu(buildMenu())
  try {
    baseUrl = DEV_URL ?? (await startServer())
  } catch (err) {
    dialog.showErrorBox('O Kith não conseguiu abrir', `${err.message}\n\nDetalhes em: ${logFile()}`)
    app.exit(1)
    return
  }
  createWindow()
  app.on('activate', focusOrCreate)
}

function focusOrCreate() {
  const [win] = BrowserWindow.getAllWindows()
  if (!win) return baseUrl && createWindow()
  if (win.isMinimized()) win.restore()
  win.focus()
}

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600,
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    backgroundColor: dark ? '#282B2F' : '#EDEDEB', // --color-stone-200 (fundo do shell)
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false },
  })
  win.once('ready-to-show', () => win.show())
  // a página usa isso pra abrir espaço pros botões da janela (app/layout.tsx)
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} KithDesktop/${app.getVersion()}`)

  // links de fora abrem no navegador; o app só navega dentro do próprio servidor
  const internal = (url) => url.startsWith(baseUrl)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!internal(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!internal(url)) { e.preventDefault(); shell.openExternal(url) }
  })

  win.loadURL(baseUrl)
  return win
}

async function startServer() {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(__dirname, '..', '.next-desktop', 'standalone')
  const entry = path.join(dir, 'server.js')
  if (!fs.existsSync(entry)) throw new Error(`Servidor não encontrado em ${dir}. Rode pnpm desktop:build.`)

  const port = await freePort(PREFERRED_PORT)
  const log = fs.createWriteStream(logFile(), { flags: 'a' })
  log.write(`\n--- ${new Date().toISOString()} · porta ${port}\n`)

  server = utilityProcess.fork(entry, [], {
    cwd: dir,
    serviceName: 'Kith Server',
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      HOSTNAME: '127.0.0.1', // só a própria máquina enxerga o servidor
      KITH_DATA_DIR: dataDir(), // separado dos caches do Chromium, que ficam no userData
      NEXT_TELEMETRY_DISABLED: '1',
    },
  })
  server.stdout?.pipe(log)
  server.stderr?.pipe(log)
  server.on('exit', (code) => {
    server = null
    if (quitting) return
    dialog.showErrorBox('O Kith parou', `O servidor interno fechou (código ${code}).\n\nDetalhes em: ${logFile()}`)
    app.exit(1)
  })

  const url = `http://127.0.0.1:${port}`
  await waitUntilUp(url, 30_000)
  return url
}

function dataDir() {
  return path.join(app.getPath('userData'), 'data')
}

function logFile() {
  const dir = app.getPath('logs')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'server.log')
}

function freePort(preferred) {
  const tryPort = (port) => new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(port, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)) })
  })
  return tryPort(preferred).catch(() => tryPort(0))
}

async function waitUntilUp(url, timeoutMs) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    if (!server) throw new Error('O servidor interno fechou ao iniciar.')
    try { await fetch(url, { method: 'HEAD' }); return } catch { await new Promise((r) => setTimeout(r, 150)) }
  }
  throw new Error('O servidor interno não respondeu a tempo.')
}

function buildMenu() {
  return Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: 'Visualizar',
      submenu: [
        { role: 'reload', label: 'Recarregar' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
        { type: 'separator' },
        { role: 'resetZoom', label: 'Tamanho real' },
        { role: 'zoomIn', label: 'Aumentar' },
        { role: 'zoomOut', label: 'Diminuir' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Tela cheia' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Abrir pasta de dados', click: () => shell.openPath(dataDir()) },
        { label: 'Abrir log do servidor', click: () => shell.openPath(logFile()) },
      ],
    },
  ])
}

app.on('window-all-closed', () => {}) // Mac: fechar a janela não encerra o app; reabre pelo Dock
app.on('before-quit', () => {
  quitting = true
  server?.kill()
})
