const puppeteer = require('puppeteer');
const fs = require('fs');
(async () => {
  const url = process.argv[2] || 'https://cinemaos-tech.vercel.app/movie/watch/1239134';
  console.log('Opening', url);
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  const logs = [];
  const xhrs = [];
  page.on('console', msg => {
    logs.push({ type: msg.type(), text: msg.text() });
    if (msg.type() === 'error') console.error('PAGE ERROR:', msg.text());
  });
  page.on('pageerror', err => {
    logs.push({ type: 'pageerror', text: err.message, stack: err.stack });
    console.error('PAGE EXCEPTION:', err.stack || err.message);
  });
  page.on('requestfinished', async req => {
    try {
      if (req.resourceType() === 'xhr' || req.url().includes('/watch/sources') || req.url().includes('/api/providerv4')) {
        const resp = await req.response();
        const status = resp.status();
        const text = await resp.text().catch(()=>"<no-text>");
        xhrs.push({ url: req.url(), status, response: text.slice(0,2000) });
        console.log('XHR', req.url(), status);
      }
    } catch (e) {
      console.warn('requestfinished error', e.message);
    }
  });
  page.on('requestfailed', req => {
    console.warn('REQUEST FAILED', req.url(), req.failure() && req.failure().errorText);
  });

  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 }).catch(e=>console.error('goto error', e.message));
  // wait a bit for player initialization
  await new Promise(r => setTimeout(r, 5000));
  // take screenshot
  const shot = 'headless_screenshot.png';
  await page.screenshot({ path: shot, fullPage: false });
  console.log('Saved screenshot', shot);
  // dump logs
  const out = { url, logs, xhrs };
  const outFile = 'headless_logs.json';
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  console.log('Wrote', outFile);
  await browser.close();
})();