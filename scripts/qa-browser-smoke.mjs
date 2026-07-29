import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const edgeCandidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const browserPath = edgeCandidates.find((candidate) => fs.existsSync(candidate));
if (!browserPath) throw new Error('No supported Chromium browser was found.');

const profileDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-qa-browser-'));
const debuggingPort = 9333;
const browser = spawn(browserPath, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  `--remote-debugging-port=${debuggingPort}`,
  `--user-data-dir=${profileDirectory}`,
  'about:blank',
], { stdio: 'ignore', windowsHide: true });
const browserExited = new Promise((resolve) => browser.once('exit', resolve));

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitForJson(url, attempts = 50) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch {
      // Browser startup is still in progress.
    }
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function connectCdp(webSocketDebuggerUrl) {
  const socket = new WebSocket(webSocketDebuggerUrl);
  let commandId = 0;
  const pending = new Map();
  const listeners = new Map();

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const callback = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) callback?.reject(new Error(message.error.message));
      else callback?.resolve(message.result);
      return;
    }
    for (const listener of listeners.get(message.method) || []) listener(message.params || {});
  });

  return {
    ready: new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    }),
    command(method, params = {}) {
      const id = ++commandId;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    on(method, listener) {
      listeners.set(method, [...(listeners.get(method) || []), listener]);
    },
    close() {
      socket.close();
    },
  };
}

async function main() {
  const targets = await waitForJson(`http://127.0.0.1:${debuggingPort}/json/list`);
  const target = targets.find((item) => item.type === 'page');
  if (!target) throw new Error('Browser page target was not created.');
  const cdp = connectCdp(target.webSocketDebuggerUrl);
  await cdp.ready;

  const consoleErrors = [];
  const requestFailures = [];
  const httpErrors = [];
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    consoleErrors.push(exceptionDetails?.exception?.description || exceptionDetails?.text || 'Runtime exception');
  });
  cdp.on('Log.entryAdded', ({ entry }) => {
    if (entry?.level === 'error') consoleErrors.push(entry.text);
  });
  cdp.on('Network.loadingFailed', (event) => {
    if (!event.canceled) requestFailures.push(event.errorText || 'Network request failed');
  });
  cdp.on('Network.responseReceived', ({ response }) => {
    if (response?.status >= 400) httpErrors.push({ status: response.status, url: response.url });
  });

  await Promise.all([
    cdp.command('Page.enable'),
    cdp.command('Runtime.enable'),
    cdp.command('Log.enable'),
    cdp.command('Network.enable'),
  ]);

  async function evaluate(expression, awaitPromise = true) {
    const result = await cdp.command('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result?.value;
  }

  async function navigate(url) {
    await cdp.command('Page.navigate', { url });
    const expected = new URL(url);
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await delay(100);
      const state = await evaluate(`({
        readyState: document.readyState,
        pathname: location.pathname,
        search: location.search
      })`);
      if (state.readyState === 'complete' && state.pathname === expected.pathname && state.search === expected.search) break;
    }
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await delay(100);
      const stillLoading = await evaluate(`/loading|checking session|checking access/i.test(document.body?.innerText || '')`);
      if (!stillLoading) break;
    }
    await delay(300);
    return evaluate(`({
      url: location.pathname + location.search,
      title: document.title,
      heading: document.querySelector('h1,h2,h3')?.textContent?.trim() || '',
      bodyLength: document.body?.innerText?.length || 0,
      bodySample: document.body?.innerText?.slice(-500) || '',
      loading: Boolean(document.querySelector('[aria-busy="true"]')),
      unauthorized: /unauthorized|access denied/i.test(document.body?.innerText || '')
    })`);
  }

  const loginPage = await navigate('http://localhost:5173/login');
  const formLogin = await evaluate(`(async () => {
    const setValue = (element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const email = document.querySelector('input[type="email"], input[name="email"]');
    const password = document.querySelector('input[type="password"]');
    setValue(email, 'studio.admin@paradigm.studio');
    setValue(password, 'studioadmin123');
    await new Promise((resolve) => setTimeout(resolve, 50));
    document.querySelector('form').requestSubmit();
    for (let attempt = 0; attempt < 40 && location.pathname === '/login'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return { path: location.pathname, body: document.body.innerText.slice(0, 500) };
  })()`);

  const dashboard = await navigate('http://localhost:5173/studio-admin/dashboard');
  const navigationRoutes = await evaluate(`[...document.querySelectorAll('.portal-nav a[href]')]
    .map((link) => link.getAttribute('href'))
    .filter((href, index, all) => href && all.indexOf(href) === index)`);
  const routeResults = [];
  for (const route of navigationRoutes) {
    const result = await navigate(`http://localhost:5173${route}`);
    routeResults.push({ route, ...result });
  }

  const media = await navigate('http://localhost:5173/studio-admin/media');
  const mediaControls = await evaluate(`({
    search: Boolean(document.querySelector('input[type="search"]')),
    galleryButton: [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === 'Gallery'),
    compactButton: [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === 'Compact'),
    cards: document.querySelectorAll('.studio-onedrive-card').length,
    images: document.querySelectorAll('.studio-onedrive-card img').length
  })`);
  const announcements = await navigate('http://localhost:5173/studio-admin/announcements');
  const announcementControls = await evaluate(`({
    form: Boolean(document.querySelector('form')),
    title: Boolean(document.querySelector('form input')),
    message: Boolean(document.querySelector('form textarea')),
    submit: Boolean(document.querySelector('form button[type="submit"]')),
    historySearch: Boolean(document.querySelector('.studio-announcement-filters input[type="search"]'))
  })`);
  const uploads = await navigate('http://localhost:5173/studio-admin/uploads');
  const uploadControls = await evaluate(`({
    queue: /Upload processing queue/i.test(document.body.innerText),
    summaries: document.querySelectorAll('.studio-upload-summary > div').length,
    batches: document.querySelectorAll('.studio-list-card').length
  })`);
  const preferenceModes = await evaluate(`(async () => {
    const buttons = [...document.querySelectorAll('.portal-icon-controls > button')];
    const initial = { theme: document.documentElement.dataset.theme, language: document.documentElement.lang, direction: document.documentElement.dir };
    buttons[0]?.click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    const alternateTheme = document.documentElement.dataset.theme;
    buttons[0]?.click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    buttons[1]?.click();
    await new Promise((resolve) => setTimeout(resolve, 700));
    const alternateLanguage = {
      language: document.documentElement.lang,
      direction: document.documentElement.dir,
      heading: document.querySelector('h1,h2,h3')?.textContent?.trim() || ''
    };
    buttons[1]?.click();
    await new Promise((resolve) => setTimeout(resolve, 700));
    return {
      initial,
      alternateTheme,
      alternateLanguage,
      restored: { theme: document.documentElement.dataset.theme, language: document.documentElement.lang, direction: document.documentElement.dir }
    };
  })()`);

  const logoutStatus = await evaluate(`fetch('http://localhost:3001/api/auth/logout', {
    method: 'POST',
    credentials: 'include'
  }).then((response) => response.status)`);
  const unauthorizedDirect = await navigate('http://localhost:5173/studio-admin/dashboard');

  console.log(JSON.stringify({
    loginPage,
    formLogin,
    dashboard,
    navigationRoutes,
    routeResults,
    media: { page: media, controls: mediaControls },
    announcements: { page: announcements, controls: announcementControls },
    uploads: { page: uploads, controls: uploadControls },
    preferenceModes,
    logoutStatus,
    afterLogout: unauthorizedDirect,
    consoleErrors: [...new Set(consoleErrors)],
    requestFailures: [...new Set(requestFailures)],
    httpErrors: [...new Map(httpErrors.map((item) => [item.status + ':' + item.url, item])).values()],
  }, null, 2));
  cdp.close();
}

try {
  await main();
} finally {
  browser.kill();
  await Promise.race([browserExited, delay(3000)]);
  fs.rmSync(profileDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
