/**
 * Browser rendering tests (Playwright + Chrome, Binance mocked, no real network).
 *
 * Unit tests cannot prove the chart really paints. These checks read the pixels of the <canvas> elements
 * under #chart and assert on what is drawn. They reuse the mocks and helpers of smoke.e2e.js.
 *
 * Run:  npm run test:e2e:rendering   (Playwright + Chrome are auto-detected; CHROME_PATH overrides)
 */

const path = require('path');
const { launchBrowser } = require('./browser.cjs');
const http = require('http');
const fs = require('fs');

const APP_ROOT = process.env.APP_ROOT || path.resolve(__dirname, '..', '..');
const MOCK_SYMBOLS = { BTCUSDT: 100000.0, ETHUSDT: 3500.0, SOLUSDT: 200.0, BNBUSDT: 700.0, XRPUSDT: 2.5, DOGEUSDT: 0.4 };
const INTERVAL_SECONDS = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2592000 };

const results = [];

function check(name, condition, detail = '') {
  results.push([name, Boolean(condition), detail]);
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (!condition && detail ? `  [${detail}]` : ''));
}

function serveRepository() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let filePath = path.join(APP_ROOT, req.url === '/' ? '/index.html' : req.url);
      const extname = path.extname(filePath);
      const contentTypes = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpg',
        '.svg': 'image/svg+xml',
      };
      const contentType = contentTypes[extname] || 'text/plain';

      fs.readFile(filePath, (error, content) => {
        if (error) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('404 Not Found');
        } else {
          res.writeHead(200, { 'Content-Type': contentType, 'access-control-allow-origin': '*' });
          res.end(content, 'utf-8');
        }
      });
    });

    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function buildKlines(interval, limit, endMs = null, startMs = null) {
  const stepMs = (INTERVAL_SECONDS[interval] || 3600) * 1000;
  const lastOpen = Math.floor((endMs || Date.now()) / stepMs) * stepMs;
  let firstOpen = lastOpen - (limit - 1) * stepMs;
  if (startMs !== null) {
    firstOpen = Math.floor((startMs + stepMs - 1) / stepMs) * stepMs;
    limit = Math.max(0, Math.min(limit, Math.floor((lastOpen - firstOpen) / stepMs) + 1));
  }
  const rows = [];
  for (let index = 0; index < limit; index++) {
    const openTime = firstOpen + index * stepMs;
    const base = 100000 + ((openTime / stepMs) % 20) * 10;
    rows.push([openTime, String(base), String(base + 30), String(base - 30), String(base + 5), '10.5',
      openTime + stepMs - 1, '1000000', 100, '5', '500000', '0']);
  }
  return rows;
}

function buildTickers() {
  return Object.entries(MOCK_SYMBOLS).map(([symbol, price], index) => ({
    symbol,
    lastPrice: price < 10 ? price.toFixed(4).replace(/\.?0+$/, '') : price.toFixed(2),
    priceChangePercent: '1.2',
    quoteVolume: String(1e9 - index * 1e6)
  }));
}

async function installNetworkMocks(page, sockets) {
  await page.route('https://fapi.binance.com/**', (route) => {
    const url = route.request().url();
    if (url.includes('/fapi/v1/ticker/24hr')) {
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(buildTickers()) });
    }
    if (url.includes('/fapi/v1/klines')) {
      const params = new URL(url).searchParams;
      const limit = Math.min(parseInt(params.get('limit') || '250'), 1500);
      const endMs = params.has('endTime') ? parseInt(params.get('endTime')) : null;
      const startMs = params.has('startTime') ? parseInt(params.get('startTime')) : null;
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(buildKlines(params.get('interval') || '1h', limit, endMs, startMs)) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([]) });
  });

  await page.routeWebSocket(/^wss:\/\/fstream\.binance\.com\//, (ws) => {
    sockets.push(ws);
    ws.onMessage(() => {}); // Accept SUBSCRIBE/UNSUBSCRIBE frames
  });
}

async function waitFor(predicate, timeoutS = 15.0) {
  const deadline = Date.now() + timeoutS * 1000;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
}

async function openApp(browser, baseUrl, query = '') {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  const errors = [], sockets = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await installNetworkMocks(page, sockets);
  await page.goto(`${baseUrl}/index.html${query}`);
  return { context, page, errors, sockets };
}

function pixelCheck() {
  const out = { canvases: 0, painted: 0, colours: 0, w: 0, h: 0 };
  const colours = new Set();
  for (const c of document.querySelectorAll('#chart canvas')) {
    if (c.width < 50 || c.height < 50) continue;
    out.canvases++; out.w = Math.max(out.w, c.width); out.h = Math.max(out.h, c.height);
    const img = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < img.length; i += 4 * 7) {
      if (img[i + 3] === 0) continue;
      out.painted++;
      colours.add((img[i] >> 4) + ',' + (img[i + 1] >> 4) + ',' + (img[i + 2] >> 4));
    }
  }
  out.colours = colours.size;
  return out;
}

async function runRenderingChecks(browser, baseUrl) {
  const { context, page, errors } = await openApp(browser, baseUrl);
  
  const ready = await waitFor(async () => await page.evaluate(() => typeof data !== 'undefined' && data.length > 0 && !!document.querySelector('#chart canvas')), 25);
  check('render: app booted with candles', ready);
  await page.waitForTimeout(600);

  const base = await page.evaluate(pixelCheck);
  check('render: chart canvases are non-empty and sized', base.canvases >= 1 && base.w > 300 && base.h > 200, JSON.stringify(base));
  check('render: candles paint pixels in several colours', base.painted > 500 && base.colours >= 3, JSON.stringify(base));

  const box = await page.locator('#chart').boundingBox();
  check('render: #chart fills a sensible area of the viewport', box.width > 600 && box.height > 300, JSON.stringify(box));

  const chartTypes = await page.evaluate(() => CHART_TYPES.map(t => t[0]));
  const blank = [];
  for (const chartType of chartTypes) {
    await page.evaluate((type) => setChartType(type), chartType);
    await page.waitForTimeout(250);
    const px = await page.evaluate(pixelCheck);
    if (px.painted < 300) blank.push(chartType);
  }
  await page.evaluate(() => setChartType('candles'));
  check('render: every chart type paints something', chartTypes.length >= 12 && blank.length === 0, `blank=${JSON.stringify(blank)}`);

  await page.waitForTimeout(300);
  const before = await page.evaluate(pixelCheck);
  await page.click('#btnInd');
  const hasEma = await page.locator('#imenu button[data-t="ema"]').count() > 0;
  if (hasEma) {
    await page.click('#imenu button[data-t="ema"]');
  } else {
    await page.click('#imenu button[data-t]');
  }
  await page.waitForTimeout(500);
  const after = await page.evaluate(pixelCheck);
  const indCount = await page.evaluate(() => IND.count());
  check('render: adding an indicator changes the painted output', indCount >= 1 && JSON.stringify(after) !== JSON.stringify(before), `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);

  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForTimeout(500);
  const small = await page.evaluate(pixelCheck);
  check('render: chart repaints after a viewport resize', small.w < base.w && small.painted > 300, `${base.w} -> ${small.w}`);

  check('render: no uncaught page errors', errors.length === 0, errors.slice(0, 3).join('; '));
  await context.close();
}

async function main() {
  const server = await serveRepository();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  
  const browser = await launchBrowser();
  try {
    await runRenderingChecks(browser, baseUrl);
  } finally {
    await browser.close();
  }
  
  server.close();
  
  const failed = results.filter(([_, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length > 0 ? 1 : 0);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}
