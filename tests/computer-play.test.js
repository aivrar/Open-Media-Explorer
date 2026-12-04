import test from 'node:test';
import assert from 'node:assert/strict';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { computerLibrary } from '../src/lib/computer-library.js';
import { createPlayerComputer } from '../src/lib/player-computer.js';

test('COMPUTER_FILE_GONE forwards the saved folder and relative filename to the library', (t) => {
  const mark = t.mock.method(computerLibrary, 'markFileMissing', () => {});
  const { markMissingComputerFile } = createPlayerComputer({});
  const folder = 'a'.repeat(32);
  const item = makeComputerItem({ id: 'song', kind: 'audio', folder, rel: 'Album/Song.flac' });
  markMissingComputerFile(item, { code: 'COMPUTER_FILE_GONE' });
  assert.deepEqual(mark.mock.calls[0].arguments, ['song', { folder, rel: 'Album/Song.flac' }]);
});
