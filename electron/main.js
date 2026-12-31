// Mac / Windows 用アプリ（Electron）の本体。中身は公開ページと同じ index.html をそのまま開く
const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const fs = require('node:fs/promises');
const { writeFileSync, renameSync } = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ONECOMME_PORT = 11180;
const TEMPLATE_NAME = 'arigatou-maker';

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 420,
    minHeight: 500,
    title: 'スパチャ演出メーカー',
    backgroundColor: '#fff6fa',
    icon: path.join(ROOT, 'icons', 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // 「わんコメから開く」などのリンクはふだんのブラウザで開く
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(ROOT, 'index.html'));
}

// わんコメは知らない Origin からの接続を断るので、わんコメ宛ての WebSocket だけ localhost から来たことにする
function allowOneComme() {
  const urls = [`ws://localhost:${ONECOMME_PORT}/*`, `ws://127.0.0.1:${ONECOMME_PORT}/*`];
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls }, (details, callback) => {
    details.requestHeaders.Origin = `http://localhost:${ONECOMME_PORT}`;
    callback({ requestHeaders: details.requestHeaders });
  });
}

// わんコメのテンプレートフォルダ。起動中のわんコメに聞き、だめなら OS ごとの決まった場所
async function templateRoot() {
  try {
    const res = await fetch(`http://localhost:${ONECOMME_PORT}/api/info`, { signal: AbortSignal.timeout(2000) });
    const info = await res.json();
    if (info.templatePath) return info.templatePath;
  } catch (e) { /* わんコメが起動していない */ }
  return path.join(app.getPath('appData'), 'onecomme', 'templates');
}

// 「設定を保存」：テンプレート（index.html・template.json）と settings.json をまとめてわんコメに入れる
function checkSettings(json) {
  if (typeof json !== 'string' || json.length > 120 * 1024 * 1024) throw new Error('bad settings');
  if (JSON.parse(json).app !== 'arigatou-maker') throw new Error('bad settings');
}
ipcMain.handle('save-onecomme', async (_e, json) => {
  checkSettings(json);
  const root = await templateRoot();
  try { await fs.access(root); } catch (e) { return { ok: false, reason: 'no-onecomme', root }; }
  const dir = path.join(root, 'custom', TEMPLATE_NAME);
  await fs.mkdir(dir, { recursive: true });
  await fs.copyFile(path.join(ROOT, 'index.html'), path.join(dir, 'index.html'));
  await fs.copyFile(path.join(ROOT, 'template.json'), path.join(dir, 'template.json'));
  await fs.writeFile(path.join(dir, 'settings.json'), json, 'utf8');
  return { ok: true, dir };
});

// 前回の設定：アプリが自動で控えておき、次に起動したときに戻す。控えがなければわんコメに保存した設定を使う
const lastFile = () => path.join(app.getPath('userData'), 'last-settings.json');
function saveLast(json) {
  checkSettings(json);
  // 書いている途中で終了しても前の控えが壊れないよう、別名で書いてから入れ替える
  writeFileSync(`${lastFile()}.tmp`, json, 'utf8');
  renameSync(`${lastFile()}.tmp`, lastFile());
}
ipcMain.handle('save-last', (_e, json) => saveLast(json));
ipcMain.on('save-last-sync', (e, json) => { // 閉じる直前用
  try { saveLast(json); e.returnValue = true; } catch (err) { e.returnValue = false; }
});
ipcMain.handle('load-last', async () => {
  const read = async (file) => { try { const json = await fs.readFile(file, 'utf8'); checkSettings(json); return json; } catch (e) { return null; } };
  return await read(lastFile()) || read(path.join(await templateRoot(), 'custom', TEMPLATE_NAME, 'settings.json'));
});

// 更新のお知らせ：GitHub の最新リリースと今のバージョンを比べる（自動で入れ替えはしない。Mac は署名なしだと自動更新できないため）
const REPO = 'kodadadada/arigatou-maker';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
function isNewer(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}
ipcMain.handle('check-update', async () => {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const latest = String((await res.json()).tag_name || '').replace(/^v/, '');
    if (!/^\d+\.\d+\.\d+$/.test(latest)) return null;
    return { current: app.getVersion(), latest, newer: isNewer(latest, app.getVersion()) };
  } catch (e) { return null; } // オフラインなど
});
ipcMain.handle('open-releases', () => shell.openExternal(RELEASES_URL));

ipcMain.handle('open-onecomme-folder', async () => {
  const dir = path.join(await templateRoot(), 'custom', TEMPLATE_NAME);
  try { await fs.access(dir); } catch (e) { return false; }
  await shell.openPath(dir);
  return true;
});

app.whenReady().then(() => {
  allowOneComme();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
