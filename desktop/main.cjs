// App de Mac do Kith: sobe o servidor Next (standalone) num processo filho e abre a janela apontando pra ele.
// Dev: KITH_DEV_URL=http://localhost:3000 pnpm desktop:dev (usa o `pnpm dev` que já está rodando).
const { app, autoUpdater, BrowserWindow, Menu, dialog, nativeTheme, shell, utilityProcess } = require('electron')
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

// link kith://activate?license=... (botão "abrir no kith" das páginas /entrar e /obrigado do site): liga a conta
// do Kith neste Mac. É assim que o primeiro login (com Google, no navegador) volta pro app.
// No Mac o link chega pelo evento open-url, que pode vir antes do app terminar de abrir: guarda e trata depois.
let pendingLink = null
if (app.isPackaged) app.setAsDefaultProtocolClient('kith')
app.on('open-url', (event, url) => {
  event.preventDefault()
  pendingLink = url
  if (baseUrl) handleLink()
})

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
  if (pendingLink) handleLink()
  setupUpdates()
}

async function handleLink() {
  const raw = pendingLink
  pendingLink = null
  let link
  try { link = new URL(raw) } catch { return }
  const action = link.hostname || link.pathname.replace(/^\/+/, '')
  if (link.protocol !== 'kith:' || action !== 'activate') return
  try {
    const res = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kithLicense: link.searchParams.get('license') || '' }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error || `erro ${res.status}`)
    const win = BrowserWindow.getAllWindows()[0] ?? createWindow()
    // primeiro login (nada importado ainda): direto pro importar; senão, mostra o plano em Configurações
    win.loadURL(body.firstRun ? `${baseUrl}/import` : `${baseUrl}/settings?ativado=1`)
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  } catch (err) {
    dialog.showErrorBox('Não deu pra entrar no Kith', `${err.message}\n\nCopie o código de ativação da página do navegador e cole no app.`)
  }
}

// Atualização automática: o autoUpdater do próprio Electron (Squirrel.Mac) lendo os Releases do GitHub
// pelo update.electronjs.org (grátis pra repositório público; pede o .zip "-mac" + "-arm64" e app assinado).
function setupUpdates() {
  if (!app.isPackaged) return
  const feed = `https://update.electronjs.org/henriquegpb/kith/${process.platform}-${process.arch}/${app.getVersion()}`
  try {
    autoUpdater.setFeedURL({ url: feed })
  } catch (err) {
    logLine(`atualização desligada: ${err.message}`)
    return
  }
  autoUpdater.on('error', (err) => logLine(`atualização: ${err.message}`))
  autoUpdater.on('update-downloaded', async (_event, _notes, name) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Reiniciar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
      message: 'Tem uma versão nova do Kith',
      detail: `${name || 'A atualização'} já foi baixada. Reinicie pra usar agora; se deixar pra depois, ela entra da próxima vez que você abrir o Kith.`,
    })
    if (response === 0) {
      quitting = true
      server?.kill()
      autoUpdater.quitAndInstall()
    }
  })
  autoUpdater.checkForUpdates()
  setInterval(() => autoUpdater.checkForUpdates(), 4 * 60 * 60 * 1000)
}

function logLine(text) {
  try { fs.appendFileSync(logFile(), `${new Date().toISOString()} ${text}\n`) } catch {}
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
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false, preload: path.join(__dirname, 'preload.cjs') },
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
    if (internal(url)) return
    e.preventDefault()
    // arquivo solto fora da área de importar: não abre nada (nem na janela, nem no app padrão)
    if (!url.startsWith('file:')) shell.openExternal(url)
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
      KITH_APP_VERSION: app.getVersion(), // vai no resumo de uso (lib/usage-report.ts)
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
