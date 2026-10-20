// Renders the GoFlowOS app icon (assets/brand/app-icon.svg) to assets/icon.png (app/installer) and a 32px tray copy.
// Run with: electron scripts/make-icons.cjs
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const assets = path.join(__dirname, '..', 'assets');

async function render(svg, size) {
  const win = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}"></body></html>`;
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
  await new Promise(resolve => setTimeout(resolve, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  win.destroy();
  return image;
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const icon = await render(readFileSync(path.join(assets, 'brand', 'app-icon.svg'), 'utf8'), 512);
  writeFileSync(path.join(assets, 'icon.png'), icon.toPNG());
  // The tray uses the same tile, scaled down.
  writeFileSync(path.join(assets, 'tray.png'), icon.resize({ width: 32, height: 32, quality: 'best' }).toPNG());
  app.quit();
});
