import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeElement } from './helpers/fake-dom.js';
import { bindUpdateCheck, UPDATE_CHECK_FAILED } from '../src/lib/settings.js';

test('bindUpdateCheck shows up-to-date, newer release with safe URL, error, and cancels on close', async () => {
  const button = new FakeElement('check', 'button');
  button.textContent = 'Check for updates';
  const status = new FakeElement('status', 'span');
  const link = new FakeElement('link', 'a');
  link.hidden = true;

  let mode = 'uptodate';
  let aborted = false;
  let pendingResolve;
  const ctl = bindUpdateCheck({
    button,
    status,
    link,
    check: ({ signal }) => {
      if (mode === 'uptodate') {
        return Promise.resolve({ current_version: '0.1.20', latest_version: '0.1.20', update_available: false });
      }
      if (mode === 'newer') {
        return Promise.resolve({
          current_version: '0.1.20',
          latest_version: '0.1.21',
          update_available: true,
          release_url: 'https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.21',
        });
      }
      if (mode === 'error') return Promise.reject(new Error('network'));
      return new Promise((resolve) => {
        signal.addEventListener('abort', () => { aborted = true; });
        pendingResolve = resolve;
      });
    },
  });

  await ctl.run();
  assert.equal(status.textContent, 'You are up to date (v0.1.20).');
  assert.equal(link.hidden, true);
  assert.equal(button.disabled, false);

  mode = 'newer';
  await ctl.run();
  assert.equal(status.textContent, 'Update available: v0.1.21 (you have v0.1.20).');
  assert.equal(link.hidden, false);
  assert.equal(link.href, 'https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.21');

  mode = 'error';
  await ctl.run();
  assert.equal(status.textContent, UPDATE_CHECK_FAILED);
  assert.equal(link.hidden, true);

  mode = 'hang';
  const inflight = ctl.run();
  assert.equal(button.disabled, true);
  ctl.cancel();
  assert.equal(aborted, true);
  pendingResolve?.({});
  await inflight;
});
