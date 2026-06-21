const express = require('express');
const axios = require('axios');
const path = require('path');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const LIVE_BASE_URL = process.env.LIVE_BASE_URL || 'https://cinemaos.tech';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname), { index: 'index.html' }));

const axiosInstance = axios.create({
  timeout: 30000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  },
  validateStatus: () => true,
});

// Optional Puppeteer fallback to fetch JSON pages that block direct requests (enable with USE_PUPPETEER=1)
const fetchJsonWithPuppeteer = async (url) => {
  let browser;
  try {
    // dynamic require so server still runs if puppeteer isn't installed
    const puppeteer = require('puppeteer');
    browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36');
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
    const text = await page.evaluate(() => {
      const pre = document.querySelector('pre');
      return pre ? pre.innerText : document.body.innerText;
    });
    await browser.close();
    return JSON.parse(text);
  } catch (e) {
    console.warn('Puppeteer fetch failed', e.message);
    try { if (browser) await browser.close(); } catch (er) {}
    throw e;
  }
};

const proxyRequest = async (req, res, targetPath, responseType = 'json') => {
  const targetUrl = `${LIVE_BASE_URL}${targetPath}${req.url.includes('?') ? '?' + req.url.split('?')[1] : ''}`;
  try {
    // forward most client headers to the target, but drop hop-by-hop and host
    const forwardHeaders = { ...req.headers };
    delete forwardHeaders.host;
    delete forwardHeaders.connection;
    delete forwardHeaders['content-length'];
    delete forwardHeaders['accept-encoding'];

    const response = await axiosInstance({
      method: req.method,
      url: targetUrl,
      data: req.body,
      params: req.query,
      responseType,
      headers: { ...axiosInstance.defaults.headers, ...forwardHeaders },
    });

    Object.entries(response.headers).forEach(([key, value]) => {
      if (!['content-encoding', 'transfer-encoding', 'connection', 'keep-alive'].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    });
    res.status(response.status);

    if (responseType === 'stream' || Buffer.isBuffer(response.data)) {
      res.send(response.data);
    } else if (typeof response.data === 'object') {
      res.json(response.data);
    } else {
      res.send(response.data);
    }
  } catch (error) {
    console.error('Proxy error', error.message, 'target:', targetUrl);
    res.status(502).send('Bad gateway');
  }
};

// Helper: try list of candidate URLs until one returns JSON (200)
const trySourcesProviders = async (tmdbId, query) => {
  const candidates = [
    `https://api.cinepulse.fr/watch/sources?tmdbId=${tmdbId}${query ? '&' + query : ''}`,
    `${LIVE_BASE_URL}/watch/sources?tmdbId=${tmdbId}${query ? '&' + query : ''}`,
  ];

  for (const url of candidates) {
    try {
      console.log('Trying sources provider:', url);
      const resp = await axiosInstance.get(url, { responseType: 'json' });
      console.log('Provider', url, 'status', resp.status);
      if (resp.status === 200 && resp.data) return { status: 200, data: resp.data, headers: resp.headers };
    } catch (e) {
      console.warn('Provider failed', url, e.message);
    }
  }
  return null;
};

app.get('/_next/*', (req, res) => proxyRequest(req, res, req.path, 'arraybuffer'));
app.get('/images/*', (req, res) => proxyRequest(req, res, req.path, 'arraybuffer'));
app.get('/movie/watch/:id', (req, res) => proxyRequest(req, res, req.path, 'text'));
app.post('/api/*', (req, res) => proxyRequest(req, res, req.path));

// Proxy passthrough for Consumet API paths
// Proxy to an external host (used for Consumet)
const proxyExternal = async (req, res, externalBase) => {
  const pathPortion = req.url || req.path || '/';
  const targetUrl = `${externalBase.replace(/\/$/, '')}${pathPortion}`;
  try {
    const forwardHeaders = { ...req.headers };
    delete forwardHeaders.host;
    delete forwardHeaders.connection;
    delete forwardHeaders['content-length'];
    delete forwardHeaders['accept-encoding'];
    const response = await axiosInstance({
      method: req.method,
      url: targetUrl,
      data: req.body,
      params: req.query,
      responseType: 'json',
      headers: { ...axiosInstance.defaults.headers, ...forwardHeaders, accept: 'application/json', referer: externalBase },
    });
    Object.entries(response.headers).forEach(([key, value]) => {
      if (!['content-encoding', 'transfer-encoding', 'connection', 'keep-alive'].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    });
    res.status(response.status).send(response.data);
  } catch (err) {
    console.error('External proxy error', err.message, 'target:', externalBase, pathPortion);
    res.status(502).json({ error: 'external proxy error' });
  }
};

app.use('/api/consumet', (req, res) => proxyExternal(req, res, 'https://api.consumet.org'));

// Adapter for older client API: /api/providerv4?type=movie&tmdbId=...
app.get('/api/providerv4', async (req, res) => {
  const { type, tmdbId } = req.query;
  if (!tmdbId) return res.status(400).json({ error: 'missing tmdbId' });
  try {
    if (type === 'movie') {
      // Try Consumet via direct request; if it fails, optionally use Puppeteer fallback
      console.log('providerv4 -> fetching consumet meta for', tmdbId);
      const consumetUrl = `https://api.consumet.org/meta/tmdb/info/${encodeURIComponent(tmdbId)}?type=movie`;
      try {
        const resp = await axiosInstance.get(`https://api.consumet.org/meta/tmdb/info/${encodeURIComponent(tmdbId)}`, { params: { type: 'movie' }, responseType: 'json' });
        if (resp && resp.status === 200 && resp.data) {
          // If consumet meta contains `sources` or `result.sources`, return normalized
          if (resp.data.sources || (resp.data.result && resp.data.result.sources)) return res.status(200).json(resp.data);
          // otherwise continue to try watch endpoint
          console.log('providerv4: consumet meta had no sources, will try watch endpoint');
        }
        console.warn('providerv4 consumet returned non-200', resp.status);
      } catch (e) {
        console.warn('providerv4 consumet error', e.message);
      }
      // Try Consumet watch endpoint which may have provider streams
      try {
        const watchUrl = `https://api.consumet.org/watch/tmdb/${encodeURIComponent(tmdbId)}?type=movie`;
        const wresp = await axiosInstance.get(watchUrl, { responseType: 'json' });
        if (wresp && wresp.status === 200 && wresp.data) {
          console.log('providerv4: consumet watch returned data');
          return res.status(200).json(wresp.data);
        }
        console.warn('providerv4 consumet watch non-200', wresp && wresp.status);
      } catch (e) {
        console.warn('providerv4 consumet watch error', e.message);
      }

      // If enabled, try Puppeteer to bypass Cloudflare/anti-bot protections
      if (process.env.USE_PUPPETEER === '1') {
        try {
          const json = await fetchJsonWithPuppeteer(consumetUrl);
          if (json) return res.status(200).json(json);
        } catch (e) {
          console.warn('providerv4 puppeteer fallback failed', e.message);
        }
      }

      // final fallback: try puppeteer (if enabled) otherwise return 502 (no providers)
      if (process.env.USE_PUPPETEER === '1') {
        try {
          const json = await fetchJsonWithPuppeteer(consumetUrl);
          if (json) return res.status(200).json(json);
        } catch (e) {
          console.warn('providerv4 puppeteer fallback failed', e.message);
        }
      }

      if (process.env.DEBUG_MOCK === '1') {
        const sampleHls = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
        const sources = [{ url: sampleHls, isM3U8: true, quality: '720p', provider: 'mock', file: sampleHls }];
        const mockResp = { data: { sources }, sources, result: { sources }, message: 'mock fallback source (debug)' };
        return res.status(200).json(mockResp);
      }

      return res.status(502).json({ error: 'no providers available' });
    }
    // fallback: proxy original request to origin
    return proxyRequest(req, res, req.path);
  } catch (e) {
    console.error('providerv4 error', e.message);
    return res.status(502).json({ error: 'bad gateway' });
  }
});

// Explicit handler for watch sources used by client-side player
app.get('/watch/sources', async (req, res) => {
  const tmdbId = req.query.tmdbId || req.query.id || req.query.movieId;
  const rawQuery = Object.keys(req.query).filter(k=>k!=='tmdbId').map(k=>`${encodeURIComponent(k)}=${encodeURIComponent(req.query[k])}`).join('&');
  if (!tmdbId) return res.status(400).json({ error: 'missing tmdbId' });
  try {
    const result = await trySourcesProviders(tmdbId, rawQuery);
    if (result) {
      Object.entries(result.headers || {}).forEach(([k,v])=>{
        if (!['content-encoding','transfer-encoding','connection'].includes(k.toLowerCase())) res.setHeader(k, v);
      });
      return res.status(result.status).json(result.data);
    }
    // No provider returned yet. In production we should not serve a fake video.
    // If DEBUG_MOCK=1 is set, return a local mock HLS for testing; otherwise return 502.
    if (process.env.DEBUG_MOCK === '1') {
      const sampleHls = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
      const sources = [{ url: sampleHls, isM3U8: true, quality: '720p', provider: 'mock', file: sampleHls }];
      const mockResp = { data: { sources }, sources, result: { sources }, message: 'mock fallback source (debug)' };
      console.warn('watch/sources: returning DEBUG mock fallback for tmdbId=' + tmdbId);
      return res.status(200).json(mockResp);
    }
    console.warn('watch/sources: no providers found for tmdbId=' + tmdbId);
    return res.status(502).json({ error: 'no providers available' });
  } catch (e) {
    console.error('watch/sources error', e.message);
    return res.status(502).json({ error: 'bad gateway' });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', proxy: LIVE_BASE_URL });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((req, res) => {
  const localFile = path.join(__dirname, req.path);
  res.sendFile(localFile, (err) => {
    if (!err) return;
    proxyRequest(req, res, req.path, req.path.match(/\.(js|css|json|jpg|jpeg|png|svg|woff2?)$/i) ? 'arraybuffer' : 'text');
  });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Proxying dynamic requests to: ${LIVE_BASE_URL}`);
});
