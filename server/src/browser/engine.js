// The browser engine that reads pages built by JavaScript. Nothing here is
// installed until someone clicks "Set up" in the app. Then playwright-core
// (about 13 MB, no dependencies) goes into browser-engine/ at the top of the
// project, and drives the Chrome or Edge already on this computer. Only when
// neither is found does it also download a browser (over 100 MB), into
// browser-engine/chromium. Deleting the browser-engine folder removes it all.

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

export const ENGINE_DIR = fileURLToPath(new URL('../../../browser-engine/', import.meta.url));
export const CHROMIUM_DIR = join(ENGINE_DIR, 'chromium');
export const PLAYWRIGHT_DIR = join(ENGINE_DIR, 'node_modules', 'playwright-core');
/** What playwright-core takes on disk (13.3 MB unpacked). */
export const PACKAGE_MB = 13;

const INSTALL_TIMEOUT_MS = 5 * 60_000;
const BROWSER_DOWNLOAD_TIMEOUT_MS = 20 * 60_000;

/** Where Chrome, Edge and Chromium are usually installed: [name, path]. */
function usualPlaces() {
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    return [
      ...roots.map((root) => ['Chrome', join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')]),
      ...roots.map((root) => ['Edge', join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]),
    ];
  }
  if (process.platform === 'darwin') {
    const apps = ['/Applications', join(homedir(), 'Applications')];
    return [
      ...apps.map((dir) => ['Chrome', join(dir, 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome')]),
      ...apps.map((dir) => ['Edge', join(dir, 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge')]),
      ...apps.map((dir) => ['Chromium', join(dir, 'Chromium.app', 'Contents', 'MacOS', 'Chromium')]),
    ];
  }
  return [
    ['Chrome', '/usr/bin/google-chrome'],
    ['Chrome', '/usr/bin/google-chrome-stable'],
    ['Chrome', '/opt/google/chrome/chrome'],
    ['Edge', '/usr/bin/microsoft-edge'],
    ['Edge', '/usr/bin/microsoft-edge-stable'],
    ['Edge', '/opt/microsoft/msedge/msedge'],
    ['Chromium', '/usr/bin/chromium'],
    ['Chromium', '/usr/bin/chromium-browser'],
    ['Chromium', '/snap/bin/chromium'],
  ];
}

/**
 * The browser on this computer to drive: the one in BROWSER_PATH, or the first
 * Chrome, Edge or Chromium found.
 * @returns {{ name: string, path: string } | null}
 */
export function findBrowser() {
  if (config.browser.path) return existsSync(config.browser.path) ? { name: 'the browser in BROWSER_PATH', path: config.browser.path } : null;
  for (const [name, path] of usualPlaces()) {
    if (existsSync(path)) return { name, path };
  }
  return null;
}

/** A browser that setup downloaded because none was found. */
export function hasDownloadedChromium() {
  try {
    return readdirSync(CHROMIUM_DIR).some(
      (name) => name.startsWith('chromium') && existsSync(join(CHROMIUM_DIR, name, 'INSTALLATION_COMPLETE')),
    );
  } catch {
    return false;
  }
}

export const isEngineInstalled = () => existsSync(join(PLAYWRIGHT_DIR, 'package.json'));

/**
 * What is set up, and what setting up would download.
 * @returns {{ ready: boolean, engine: string|null, downloadMB: number, browserDownload: boolean }}
 */
export function engineState() {
  const installed = isEngineInstalled();
  const found = findBrowser();
  const downloaded = !found && hasDownloadedChromium();
  return {
    ready: installed && Boolean(found || downloaded),
    engine: found?.name ?? (downloaded ? 'Chromium' : null), // the browser it uses, or will use
    downloadMB: installed ? 0 : PACKAGE_MB,
    browserDownload: !found && !downloaded, // a browser of over 100 MB is downloaded too
  };
}

/** npm's own script, run by this Node: no shell, so the spaces in folder names need no quoting. */
function npmCli() {
  const nodeDir = dirname(process.execPath);
  return [
    process.env.npm_execpath,
    join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].find((path) => path && /npm-cli\.js$/.test(path) && existsSync(path));
}

/** This process's environment without the settings npm hands to scripts, which would point npm at the project. */
function cleanEnv(extra = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^npm_/i.test(key) && key.toUpperCase() !== 'INIT_CWD'),
  );
  return { ...env, ...extra };
}

/** Run a program; resolves when it succeeds, rejects with the last line it printed when it doesn't. */
function run(command, args, { cwd, env, shell = false, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell, windowsHide: true });
    let output = '';
    const keep = (chunk) => {
      output = (output + chunk).slice(-4000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      const lines = output.split(/\r?\n/).map((line) => line.replace(/^npm (?:error|ERR!)\s*/i, '').trim()).filter(Boolean);
      reject(new Error(lines.at(-1) ?? (code === null ? 'it took too long' : `exit code ${code}`)));
    });
  });
}

/**
 * Install playwright-core into browser-engine/, and a browser too when none
 * was found on this computer.
 * @param {(step: string) => void} onStep says what is happening now
 */
export async function installEngine(onStep) {
  if (config.browser.path && !existsSync(config.browser.path)) {
    throw new Error(`BROWSER_PATH in server/.env is “${config.browser.path}”, and there’s nothing there.`);
  }
  await mkdir(ENGINE_DIR, { recursive: true });
  const manifest = {
    name: 'datfilter-browser-engine',
    private: true,
    description: 'Reads pages built by JavaScript for DatFilter. Delete this folder to remove it: the app offers to set it up again.',
    dependencies: { 'playwright-core': config.browser.playwrightVersion },
  };
  await writeFile(join(ENGINE_DIR, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  if (!isEngineInstalled()) {
    onStep(`Downloading the browser engine (about ${PACKAGE_MB} MB)…`);
    const args = ['install', '--no-audit', '--no-fund', '--loglevel=error', '--prefix', ENGINE_DIR];
    const cli = npmCli();
    if (cli) {
      await run(process.execPath, [cli, ...args], { cwd: ENGINE_DIR, env: cleanEnv(), timeoutMs: INSTALL_TIMEOUT_MS });
    } else {
      // npm's script wasn't found: ask the shell for npm. The folder is the working
      // directory, not part of the command, so nothing needs quoting.
      await run('npm install --no-audit --no-fund --loglevel=error', [], {
        cwd: ENGINE_DIR,
        env: cleanEnv(),
        shell: true,
        timeoutMs: INSTALL_TIMEOUT_MS,
      });
    }
  }

  if (!findBrowser() && !hasDownloadedChromium()) {
    onStep('No Chrome or Edge was found, so downloading a browser (over 100 MB)…');
    await run(process.execPath, [join(PLAYWRIGHT_DIR, 'cli.js'), 'install', 'chromium-headless-shell'], {
      cwd: ENGINE_DIR,
      env: cleanEnv({ PLAYWRIGHT_BROWSERS_PATH: CHROMIUM_DIR }),
      timeoutMs: BROWSER_DOWNLOAD_TIMEOUT_MS,
    });
  }
}
