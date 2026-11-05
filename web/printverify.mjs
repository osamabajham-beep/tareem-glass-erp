import puppeteer from 'puppeteer-core';
import fs from 'fs';
const B = 'http://127.0.0.1:8080';
const out = 'output';
if (!fs.existsSync(out)) fs.mkdirSync(out);
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const p = await br.newPage();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

// A4 printable width @96dpi: (210-20)mm * 3.7795 ≈ 718px
const A4W = 718;
async function printShot(name, setup) {
  await p.setViewport({ width: 1440, height: 1000 });
  await setup();
  await p.setViewport({ width: A4W, height: 1200 });
  await p.emulateMediaType('print');
  await wait(900);
  const info = await p.evaluate(() => {
    const area = document.querySelector('.print-area');
    if (!area) return { found: false };
    const b = area.getBoundingClientRect();
    const over = [...document.querySelectorAll('.print-area *')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.right > window.innerWidth + 1 || r.left < -1;
    }).length;
    return { found: true, w: Math.round(b.width), h: Math.round(b.height),
      textLen: area.innerText.trim().length, overflow: over,
      head: area.innerText.trim().slice(0, 80).replace(/\s+/g, ' ') };
  });
  await p.screenshot({ path: `shots/${name}.png`, clip: { x: 0, y: 0, width: A4W, height: Math.min(1050, Math.max(400, info.h + 40)) } });
  await p.pdf({ path: `output/${name}.pdf`, format: 'A4', printBackground: true,
    margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } });
  await p.emulateMediaType('screen');
  console.log(name, JSON.stringify(info));
  return info;
}

await p.goto(B + '/login', { waitUntil: 'networkidle2' });
await wait(900);
await p.type('input[autocomplete="username"]', 'admin');
await p.type('input[autocomplete="current-password"]', 'admin123');
await p.keyboard.press('Enter');
await wait(2400);

// 1) invoice via list print button
await printShot('p1-invoice', async () => {
  await p.goto(B + '/invoices', { waitUntil: 'networkidle2' });
  await wait(1700);
  const b = await p.$('button[title="طباعة"]');
  await b.click();
  await wait(1600);
});
await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'إغلاق'); if (b) b.click(); });
await wait(600);

// 2) voucher
await printShot('p2-voucher', async () => {
  await p.goto(B + '/receipts', { waitUntil: 'networkidle2' });
  await wait(1900);
  await p.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('title') === 'طباعة');
    if (b) b.click();
  });
  await wait(1700);
});
await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'إغلاق'); if (b) b.click(); });
await wait(600);

// 3) statement
await printShot('p3-statement', async () => {
  await p.goto(B + '/statements', { waitUntil: 'networkidle2' });
  await wait(1500);
  await p.evaluate(() => {
    const s = document.querySelector('select.field');
    const o = s && [...s.options].find((x) => x.value);
    if (o) { s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await wait(2300);
});

// 4) reports
await printShot('p4-report', async () => {
  await p.goto(B + '/reports', { waitUntil: 'networkidle2' });
  await wait(2400);
});

console.log('ERRORS:', errs.length);
errs.slice(0, 8).forEach((e) => console.log(' -', e.slice(0, 180)));
await br.close();
