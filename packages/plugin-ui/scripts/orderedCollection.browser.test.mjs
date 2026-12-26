import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium, webkit } from 'playwright';
import { browserFixtureResolution } from './browserFixtureResolution.mjs';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

async function bundleFixture() {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: resolve(repositoryRoot, 'packages/plugin-ui'),
      sourcefile: 'orderedCollection.browser.fixture.tsx',
      loader: 'tsx',
      contents: `
        import { useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { PageCollectionVirtualizer } from './src/presentation/collection/pageCollectionVirtualizer.tsx';

        import { useHappierTreeInteraction } from './src/presentation/navigation/treeInteraction.ts';

        const scroller = document.getElementById('scroller');
        const listeners = new Set();
        let viewport = { top: 0, bottom: 160 };
        const position = top => {
          scroller.scrollTop = top;
          viewport = { top: scroller.scrollTop, bottom: scroller.scrollTop + 160 };
          for (const listener of listeners) listener();
        };
        scroller.addEventListener('scroll', () => position(scroller.scrollTop));
        const tracker = {
          getWindow: () => viewport,
          getVisibleWindow: () => viewport,
          subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
          measureSpan: async () => ({ top: 0 }),
          getLayoutRevision: () => 0,
          invalidateLayout() {},
          scrollToOffset: position,
        };
        const ids = Array.from({ length: 40 }, (_, index) => String(index));
        const retainedKeys = new Set(['0']);
        const keyForItem = id => id;
        const rowHeight = () => 40;
        const noHandle = () => {};
        const treeNodes = [{ key: 'tree', kind: 'leaf', expanded: false, depth: 0, parentKey: null }];
        function Tree() {
          const [focusedKey, setFocus] = useState(null);
          const tree = useHappierTreeInteraction({ visibleNodes: treeNodes, focusedKey,
            onFocus: setFocus, onExpandedChange: noHandle, onActivate: noHandle });
          return <button id="tree" ref={node => tree.bindFocusTarget('tree', node)}
            onFocus={() => tree.onFocusChange('tree', true)} onBlur={() => tree.onFocusChange('tree', false)}>Tree</button>;
        }
        function Fixture() {
          const flat = window.flatWidth !== undefined;
          const sectioned = window.sectionWidth !== undefined;
          const boundaries = flat || sectioned || window.orderedWidth !== undefined;
          const history = Array.from({ length: 330 }, (_, index) => String(index));
          const sections = Array.from({ length: 11 }, (_, index) => ({
            key: 'day-' + index, title: 'Day ' + index, data: history.slice(index * 30, (index + 1) * 30),
          }));
          const [fleet, showFleet] = useState(true);
          const [tree, showTree] = useState(false);
          window.showFleet = showFleet;
          window.showTree = showTree;
          const [rows, setRows] = useState(ids);
          const [width, setWidth] = useState(window.sectionWidth ?? window.flatWidth ?? window.orderedWidth ?? 520);
          const [expanded, setExpanded] = useState(false);
          window.reorder = () => setRows([ids[1], ids[0], ...ids.slice(2)]);
          window.expand = () => setExpanded(true);
          window.resize = () => setWidth(200);
          window.position = position;
          const [action, setAction] = useState('Processes');
          window.replaceAction = () => setAction('Inspect');
          const renderItem = (id, _index, _section, rowPresented = true) => {
            window.wrapperPreparations = (window.wrapperPreparations ?? 0) + 1;
            return <div data-testid={id + '-activity'} data-presented={String(rowPresented)} style={{ height: id === '0' && expanded ? 64 : 40 }}>
              {sectioned ? <a href={'#receipt-' + id} data-testid={id + '-open'}>Receipt {id}</a>
                : <button data-testid={id + '-open'}>Open</button>}
              {sectioned ? <a href={'#operation-' + id} data-testid={id + '-action'}>Operation {id}</a>
                : <button data-testid={id + '-action'}>{action}</button>}
            </div>;
          };
          return <div style={{ width }}>{tree ? <Tree /> : null}
            {boundaries ? <button id="before-machines">Previous control</button> : null}
            {fleet ? <PageCollectionVirtualizer
            request={sectioned
              ? { kind: 'sections', role: 'list', sections, keyForItem, renderItem, onHandle: noHandle,
                renderSectionHeader: index => <div style={{ height: 20 }}>{sections[index].title}</div> }
              : { kind: 'flat', role: 'group', items: rows, keyForItem, renderItem, onHandle: noHandle }}
            geometry={{ width, rowHeight, defaultRowHeight: 40, headerHeight: sectioned ? 20 : 0,
              rowTabOrder: flat || sectioned, orderedColumns: flat || sectioned ? undefined : { gap: 10, minColumnWidth: 140, stackedGap: 10 } }}
            tracker={tracker} retainedKeys={boundaries ? undefined : retainedKeys} tabStopKey={null}
            onWindowItemsChange={items => { window.nearItems = items; }} /> : null}
            {boundaries ? <button id="all-machines">All Machines</button> : null}
          </div>;
        }
        createRoot(document.getElementById('root')).render(<Fixture />);
      `,
    },
    bundle: true, write: false, jsx: 'automatic', conditions: ['happier-source', 'browser'],
    define: { 'process.env.NODE_ENV': '"production"' },
    ...browserFixtureResolution,
  });
  return outputFiles[0].text;
}

async function mount(t, browser, fixture, flatWidth, orderedWidth, sectionWidth) {
  const page = await browser.newPage(sectionWidth ? { viewport: { width: sectionWidth, height: 900 } } : {});
  t.after(() => page.close());
  await page.setContent('<input id="editor" aria-label="Editor"><div id="scroller" style="height:160px;overflow:auto"><div id="root"></div></div>');
  await page.evaluate(({ flatWidth, orderedWidth, sectionWidth }) => {
    window.flatWidth = flatWidth;
    window.sectionWidth = sectionWidth;
    window.orderedWidth = orderedWidth;
    const capture = new Map();
    const counters = { callbacks: 0, timers: 0 };
    const add = document.addEventListener;
    const remove = document.removeEventListener;
    document.addEventListener = function (type, listener, options) {
      if ((type !== 'pointerdown' && type !== 'keydown') || options !== true) return add.call(this, type, listener, options);
      let listeners = capture.get(type);
      if (!listeners) capture.set(type, listeners = new Map());
      if (listeners.has(listener)) return;
      const wrapped = event => {
        counters.callbacks++;
        const setTimer = window.setTimeout;
        window.setTimeout = (...args) => { counters.timers++; return setTimer(...args); };
        try { listener(event); } finally { window.setTimeout = setTimer; }
      };
      listeners.set(listener, wrapped);
      return add.call(this, type, wrapped, options);
    };
    document.removeEventListener = function (type, listener, options) {
      const listeners = options === true ? capture.get(type) : undefined;
      const wrapped = listeners?.get(listener);
      if (wrapped) listeners.delete(listener);
      return remove.call(this, type, wrapped ?? listener, options);
    };
    window.captureCounts = () => ({ pointer: capture.get('pointerdown')?.size ?? 0,
      key: capture.get('keydown')?.size ?? 0, ...counters });
  }, { flatWidth, orderedWidth, sectionWidth });
  await page.addScriptTag({ content: fixture });
  await page.getByTestId('0-open').waitFor();
  return page;
}

for (const [name, engine] of [['Chromium', chromium], ['WebKit', webkit]]) {
  test(`ordered Collection keeps the moved control focused in ${name}`, async t => {
    if (name === 'WebKit' && !existsSync(engine.executablePath())) return t.skip('Playwright WebKit is unavailable');
    const fixture = await bundleFixture();
    const browser = await engine.launch().catch(error => {
      if (name === 'WebKit' && error.message.includes('Host system is missing dependencies')) {
        t.skip('Playwright WebKit host dependencies are unavailable');
        return null;
      }
      throw error;
    });
    if (browser === null) return;
    t.after(() => browser.close());
    for (const control of ['open', 'action', 'editor']) {
      await t.test(control, async t => {
        const page = await mount(t, browser, fixture);
        const rowControl = page.getByTestId(control === 'editor' ? '0-action' : `0-${control}`);
        const element = await rowControl.elementHandle();
        await rowControl.focus();
        if (control === 'editor') await page.getByRole('textbox', { name: 'Editor' }).focus();
        const originalRow = await element.evaluateHandle(node => node.closest('[data-collection-row]'));
        await page.evaluate(() => window.reorder());
        await page.waitForFunction(row => {
          const first = document.querySelector('[data-collection-row]');
          return first?.dataset.collectionRow === '1' && first.nextElementSibling === row;
        }, originalRow);
        assert.equal(await element.evaluate((node, editing) => document.activeElement === (editing
          ? document.getElementById('editor') : node), control === 'editor'), true);
        assert.equal(await element.evaluate(node => node.isConnected), true);
      });
    }
  });
}

test('a flat sheet preserves its extent and focus while revealing offscreen rows in Chromium', async t => {
  const fixture = await bundleFixture();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const width of [860, 390]) {
    const page = await mount(t, browser, fixture, width);
    const scroller = page.locator('#scroller');
    const extent = await scroller.evaluate(node => node.scrollHeight);
    const interior = page.getByTestId('1-open');
    const last = page.getByTestId('39-open');
    await interior.focus();
    await page.evaluate(() => window.position(1490));
    await page.getByTestId('37-open').waitFor();
    assert.equal(await interior.evaluate(node => document.activeElement === node, null, { timeout: 500 }), true);
    assert.equal(await scroller.evaluate(node => node.scrollHeight), extent);
    await last.focus();
    await interior.waitFor({ state: 'detached' });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#all-machines').evaluate(node => document.activeElement === node), true);
  }
});

function activeControl(page) {
  return page.evaluate(() => document.activeElement?.dataset.testid ?? document.activeElement?.id);
}

for (const width of [860, 390]) {
  test(`flat Collection enters at both logical endpoints after an independent wheel at ${width}px`, async t => {
    const fixture = await bundleFixture();
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await mount(t, browser, fixture, width);
    const scroller = page.locator('#scroller');
    const extent = await scroller.evaluate(node => node.scrollHeight);
    await page.locator('#before-machines').focus();
    await scroller.hover({ position: { x: 120, y: 80 } });
    await page.mouse.wheel(0, 980);
    await page.waitForFunction(() => document.querySelector('#scroller').scrollTop > 800
      && window.nearItems?.includes('25'));
    assert.equal(await activeControl(page), 'before-machines');
    assert.equal(await page.evaluate(() => window.nearItems.includes('0') || window.nearItems.includes('39')), false);
    assert.equal(await page.getByTestId('0-activity').getAttribute('data-presented'), 'false');
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), '0-open');
    await page.waitForFunction(() => document.querySelector('[data-testid="0-activity"]')?.dataset.presented === 'true');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), 'before-machines');

    await page.locator('#all-machines').focus();
    await scroller.hover({ position: { x: 120, y: 80 } });
    await page.mouse.wheel(0, -980);
    await page.waitForFunction(() => document.querySelector('#scroller').scrollTop < 800
      && !window.nearItems.includes('39'));
    assert.equal(await activeControl(page), 'all-machines');
    await page.evaluate(() => window.replaceAction());
    await page.waitForFunction(() => document.querySelector('[data-testid="39-action"]')?.textContent === 'Inspect'
      || !document.querySelector('[data-testid="39-action"]'));
    assert.equal(await page.getByTestId('39-activity').getAttribute('data-presented'), 'false');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), '39-action');
    await page.waitForFunction(() => document.querySelector('[data-testid="39-activity"]')?.dataset.presented === 'true');
    assert.equal(await page.getByTestId('39-action').textContent(), 'Inspect');
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), 'all-machines');
    assert.equal(await scroller.evaluate(node => node.scrollHeight), extent);
  });
}

for (const width of [520, 200]) {
  test(`ordered Collection enters and exits at both logical endpoints after an independent wheel at ${width}px`, async t => {
    const fixture = await bundleFixture();
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await mount(t, browser, fixture, undefined, width);
    const scroller = page.locator('#scroller');
    const extent = await scroller.evaluate(node => node.scrollHeight);
    const before = page.locator('#before-machines');
    const after = page.locator('#all-machines');
    const at = 480;
    const near = ['11', '12', '13', '14', '15', '16'];
    if (width === 520) near.push('31', '32', '33', '34', '35', '36');
    const wheelToMiddle = async (focused = null) => {
      const current = await scroller.evaluate(node => node.scrollTop);
      if (current !== at) {
        await scroller.hover({ position: { x: 120, y: 80 } });
        await page.mouse.wheel(0, at - current);
      }
      await page.waitForFunction(offset => document.querySelector('#scroller').scrollTop === offset
        && window.nearItems?.includes('11'), at);
      assert.deepEqual(await page.evaluate(() => window.nearItems), focused ? [focused, ...near] : near,
        'only the focused endpoint can join meter demand');
    };

    await before.focus();
    await wheelToMiddle();
    assert.equal(await activeControl(page), 'before-machines');
    assert.equal(await page.getByTestId('0-activity').getAttribute('data-presented'), 'false');
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), '0-open');
    await page.waitForFunction(() => document.querySelector('[data-testid="0-activity"]').dataset.presented === 'true');
    await wheelToMiddle('0');
    assert.equal(await activeControl(page), '0-open');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), 'before-machines');
    await wheelToMiddle();

    await after.focus();
    await wheelToMiddle();
    assert.equal(await activeControl(page), 'all-machines');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), '39-action');
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), 'all-machines');

    await before.focus();
    await wheelToMiddle();
    await page.evaluate(() => window.reorder());
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), '1-open', 'the entry pin follows the live logical head');
    assert.equal(await scroller.evaluate(node => node.scrollHeight), extent);
  });
}

for (const layout of ['flat', 'ordered']) {
  test(`adjacent Tab moves in a ${layout} Collection prepare no wrappers and keep a scrolled-out focus`, async t => {
    const fixture = await bundleFixture();
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await mount(t, browser, fixture, layout === 'flat' ? 390 : undefined);
    await page.getByTestId('1-action').focus();
    const snapshot = () => page.evaluate(() => ({ wrappers: window.wrapperPreparations, near: window.nearItems }));
    const before = await snapshot();
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), '2-open');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), '1-action');
    assert.deepEqual(await snapshot(), before);
    await page.evaluate(() => window.position(640));
    await page.waitForFunction(() => window.nearItems.includes('16'));
    assert.equal(await activeControl(page), '1-action');
    assert.ok((await snapshot()).near.includes('1'));
    await page.locator('#editor').focus();
    await page.getByTestId('1-action').waitFor({ state: 'detached' });
    assert.ok(!(await snapshot()).near.includes('1'));
  });
}

test('Fleet and Tree share capture tracking in Chromium and release the last consumer', async t => {
  const fixture = await bundleFixture();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await mount(t, browser, fixture);
  const counts = () => page.evaluate(() => window.captureCounts());
  const outsideInput = () => page.evaluate(() => {
    const editor = document.querySelector('#editor');
    editor.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  });
  assert.deepEqual(await counts(), { pointer: 1, key: 1, callbacks: 0, timers: 0 });
  await page.evaluate(() => window.showFleet(false));
  await page.getByTestId('0-open').waitFor({ state: 'detached' });
  await outsideInput();
  assert.deepEqual(await counts(), { pointer: 0, key: 0, callbacks: 0, timers: 0 });
  await page.evaluate(() => { window.showFleet(true); window.showTree(true); });
  await page.locator('#tree').waitFor();
  assert.deepEqual(await counts(), { pointer: 1, key: 1, callbacks: 0, timers: 0 });

  const row = page.getByTestId('0-action');
  await row.focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.getByTestId('1-open').evaluate(node => document.activeElement === node), true);
  await page.locator('#editor').click();
  assert.equal(await page.locator('#editor').evaluate(node => document.activeElement === node), true);
  // The host move is independent of the preceding press's focus task.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));

  await row.focus();
  await row.evaluate(node => {
    const cell = node.closest('[data-collection-row]');
    const parent = cell.parentNode;
    const successor = cell.nextElementSibling;
    cell.remove();
    parent.insertBefore(cell, successor);
  });
  assert.equal(await row.evaluate(node => document.activeElement === node), true);
  await page.evaluate(() => window.showFleet(false));
  await page.getByTestId('0-open').waitFor({ state: 'detached' });
  const retained = await counts();
  assert.equal(retained.pointer, 1);
  assert.equal(retained.key, 1);
  await outsideInput();
  assert.deepEqual(await counts(), { ...retained, callbacks: retained.callbacks + 2, timers: retained.timers + 2 });
  await page.evaluate(() => window.showTree(false));
  await page.locator('#tree').waitFor({ state: 'detached' });
  const released = await counts();
  await outsideInput();
  assert.deepEqual(await counts(), { ...released, pointer: 0, key: 0 });
});

test('ordered Collection keeps the reading edge after a measured disclosure and reflow', async t => {
  const fixture = await bundleFixture();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await mount(t, browser, fixture);
  const position = () => page.locator('#scroller').evaluate(node => ({
    offset: node.scrollTop,
    inset: node.getBoundingClientRect().top - node.querySelector('[data-collection-row="1"]').getBoundingClientRect().top,
  }));
  await page.evaluate(() => window.position(53));
  await page.waitForFunction(() => document.getElementById('scroller').scrollTop === 53);
  assert.deepEqual(await position(), { offset: 53, inset: 13 });
  await page.evaluate(() => window.expand());
  await page.waitForFunction(() => document.querySelector('[data-collection-row="0"]').getBoundingClientRect().height === 64);
  await page.waitForFunction(() => document.querySelector('[data-collection-row="1"]').style.top === '64px');
  assert.deepEqual(await position(), { offset: 77, inset: 13 });
  await page.evaluate(() => window.resize());
  await page.waitForFunction(() => document.querySelector('[data-collection-row="20"]') === null);
  // RNW remeasures the expanded row after its width changes.
  await page.waitForFunction(() => document.querySelector('[data-collection-row="1"]').style.top === '64px');
  assert.deepEqual(await position(), { offset: 77, inset: 13 });
});

for (const width of [860, 390]) {
  test(`330 sectioned history rows traverse a day and draw edge at ${width}px`, async t => {
    const fixture = await bundleFixture();
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await mount(t, browser, fixture, undefined, undefined, width);
    const scroller = page.locator('#scroller');
    const before = page.locator('#before-machines');
    const after = page.locator('#all-machines');
    const wheel = async (delta, predicate) => {
      await scroller.hover({ position: { x: 120, y: 80 } });
      await page.mouse.wheel(0, delta);
      await page.waitForFunction(predicate);
    };
    await before.focus();
    await wheel(1050, () => window.nearItems?.includes('28') && !window.nearItems.includes('30'));
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), '0-open');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), 'before-machines');
    await wheel(1090 - await scroller.evaluate(node => node.scrollTop), () => window.nearItems.includes('29'));
    await page.getByTestId('29-open').focus();
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), '29-action', 'native order within the row');
    await wheel(-await scroller.evaluate(node => node.scrollTop), () => window.nearItems?.includes('0'));
    assert.equal(await activeControl(page), '29-action', 'wheel does not unmount the focused row');
    assert.equal(await page.getByTestId('29-activity').getAttribute('data-presented'), 'true');
    const ids = await page.evaluate(() => window.nearItems);
    assert.equal(ids.filter(id => id === '29').length, 1, 'the focused row stays admitted exactly once');
    assert.ok(ids.length < 15 && !ids.includes('329'), 'the passive tail stays cold');
    assert.equal(await page.getByTestId('30-open').count(), 0);
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), '30-open', 'forward across the gap and day');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), '29-action', 'reverse across the day');
    await page.keyboard.press('Enter');
    assert.equal(new URL(page.url()).hash, '#operation-29');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal(new URL(page.url()).hash, '#receipt-30');
    await after.focus();
    await wheel(-900, () => !window.nearItems.includes('329'));
    await page.keyboard.press('Shift+Tab');
    assert.equal(await activeControl(page), '329-action');
    await page.keyboard.press('Tab');
    assert.equal(await activeControl(page), 'all-machines');
  });
}
