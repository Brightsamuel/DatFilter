// The browser engine as the rest of the server sees it: its status, setting it
// up (from the app's "Set up" button), and reading a page with it.
// Tests pass a stand-in with the same three methods (deps.browser).

import { engineState, installEngine } from './engine.js';
import { checkBrowser, renderPage } from './render.js';

let setup = { running: false, step: '', error: '' };

/**
 * @returns {{ state: 'missing'|'installing'|'ready'|'failed', engine: string|null, downloadMB: number,
 *   browserDownload: boolean, step: string, message: string }}
 */
export function browserStatus() {
  const { ready, engine, downloadMB, browserDownload } = engineState();
  let state = ready ? 'ready' : 'missing';
  if (setup.running) state = 'installing';
  else if (setup.error) state = 'failed';
  return { state, engine, downloadMB, browserDownload, step: setup.running ? setup.step : '', message: setup.error };
}

/** Start setting up (nothing happens if it's already under way). Returns the status. */
export function startBrowserSetup() {
  if (!setup.running) {
    setup = { running: true, step: 'Starting…', error: '' };
    installEngine((step) => {
      setup.step = step;
    })
      .then(() => {
        setup.step = 'Checking that it works…';
        return checkBrowser();
      })
      .then(
        () => {
          setup = { running: false, step: '', error: '' };
        },
        (error) => {
          setup = { running: false, step: '', error: `The browser engine couldn’t be set up: ${error.message}` };
        },
      );
  }
  return browserStatus();
}

export const browser = { status: browserStatus, startSetup: startBrowserSetup, render: renderPage };
