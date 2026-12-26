import assert from 'node:assert/strict';
import { relative } from 'node:path';

export function metroFileChangeEvent(rootDir, { added = [], modified = [], removed = [] }) {
  const entries = paths => paths.map(path => [relative(rootDir, path), {}]);
  return {
    rootDir,
    changes: {
      addedFiles: entries(added),
      modifiedFiles: entries(modified),
      removedFiles: entries(removed),
    },
  };
}

export async function assertWaitingForMetroFiles(watcher, startAdmission) {
  let observeListener;
  const listenerAdded = new Promise(resolve => {
    observeListener = event => {
      if (event === 'change') resolve();
    };
    watcher.on('newListener', observeListener);
  });
  const ready = startAdmission();
  try {
    await Promise.race([
      listenerAdded,
      ready.then(() => assert.fail('admission settled before Metro indexed the published file')),
    ]);
  } finally {
    watcher.off('newListener', observeListener);
  }
  return { ready };
}
