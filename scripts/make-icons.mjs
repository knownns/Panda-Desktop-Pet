// Renders the app/tray icons from the vector panda mark (requires Playwright's Chromium).
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import pngToIco from 'png-to-ico';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'assets');
fs.mkdirSync(out, { recursive: true });

const mark = (s) => `<svg viewBox="0 0 64 64" width="${s}" height="${s}">
  <circle cx="14" cy="15" r="9" fill="#1C1C20"/><circle cx="50" cy="15" r="9" fill="#1C1C20"/>
  <circle cx="32" cy="35" r="24" fill="#FFFFFF" stroke="#1C1C20" stroke-width="2.5"/>
  <ellipse cx="22" cy="33" rx="7" ry="9" transform="rotate(25 22 33)" fill="#1C1C20"/>
  <ellipse cx="42" cy="33" rx="7" ry="9" transform="rotate(-25 42 33)" fill="#1C1C20"/>
  <circle cx="23" cy="32" r="3.2" fill="#7A4524"/><circle cx="41" cy="32" r="3.2" fill="#7A4524"/>
  <circle cx="24" cy="31" r="1.1" fill="#fff"/><circle cx="42" cy="31" r="1.1" fill="#fff"/>
  <ellipse cx="32" cy="42" rx="4" ry="2.8" fill="#1C1C20"/>
  <path d="M28 47q2 2 4 0q2 2 4 0" fill="none" stroke="#1C1C20" stroke-width="1.6" stroke-linecap="round"/></svg>`;

const tile = (s) => `<div style="width:${s}px;height:${s}px;border-radius:${s * 0.23}px;
  background:radial-gradient(120% 100% at 50% 10%, #E9F4EC 0%, #BFDCC8 55%, #7FB592 100%);
  display:grid;place-items:center;box-shadow:inset 0 -${s * 0.02}px 0 rgba(0,0,0,.08)">${mark(s * 0.8)}</div>`;

const browser = await chromium.launch();
const page = await browser.newPage();
async function shot(html, size, file) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`);
  await page.screenshot({ path: file, omitBackground: true });
}
const sizes = [16, 24, 32, 48, 64, 128, 256];
const icoParts = [];
for (const s of sizes) {
  const f = path.join(out, `icon-${s}.png`);
  await shot(s <= 32 ? mark(s) : tile(s), s, f);
  icoParts.push(f);
}
await shot(tile(1024), 1024, path.join(out, 'icon.png'));
await shot(mark(32), 32, path.join(out, 'tray.png'));
await browser.close();

fs.writeFileSync(path.join(out, 'icon.ico'), await pngToIco(icoParts));
fs.writeFileSync(path.join(out, 'tray.ico'), await pngToIco([path.join(out, 'icon-16.png'), path.join(out, 'icon-24.png'), path.join(out, 'icon-32.png')]));
for (const f of icoParts) fs.unlinkSync(f);
console.log('icons written to', out);
