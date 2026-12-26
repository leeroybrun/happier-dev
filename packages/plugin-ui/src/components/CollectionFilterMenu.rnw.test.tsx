import * as React from 'react';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Text, View } from 'react-native';
import {
  createPluginUiTestkit,
  createSurfaceContextFixture,
  type PluginUiTestkit,
} from '@happier-dev/plugin-sdk/testing';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import {
  Collection,
  CollectionConditionTokens,
  CollectionFilterMenu,
  CollectionToolbar,
  useCollectionConditionEditorLabels,
  useCollectionSavedViewsSelection,
  type CollectionFilter,
} from '@happier-dev/plugin-ui/components';
import { defineUiSurface } from '@happier-dev/plugin-ui';

import { useHappierCollection } from '../presentation/collection/useCollection.js';
import { HappierCollectionList, type HappierCollectionListHost } from '../presentation/collection/CollectionList.js';
import type {
  CollectionConditionEdit,
  CollectionConditionModel,
} from '../presentation/collection/conditionModel.js';

const mounted: PluginUiTestkit[] = [];
afterEach(async () => {
  for (const fixture of mounted.splice(0)) await fixture.dispose();
});

type Row = Readonly<{ id: string; title: string }>;
const ROWS: readonly Row[] = [
  { id: 'a', title: 'Approval sheet loses the wrapped command' },
];

const STATUS = {
  id: 'status',
  label: 'Status',
  icon: 'neutral' as const,
  kind: 'set' as const,
  operators: ['is' as const],
  valueOptions: [
    { value: 'todo', label: 'To do' },
    { value: 'doing', label: 'In progress' },
  ],
};

/** A model whose fields count their reads: the closed menu must never look at what it could offer. */
function countedModel(
  rows: CollectionConditionModel['rows'],
  reads: { fields: number },
): CollectionConditionModel {
  return {
    rows,
    get availableFields() {
      reads.fields += 1;
      return [STATUS];
    },
  };
}

function List(
  props: Readonly<{
    reads: { fields: number };
    edits: CollectionConditionEdit[];
    applied: string[];
  }>,
) {
  const labels = useCollectionConditionEditorLabels();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selection = useCollectionSavedViewsSelection({
    scope: 'account-a',
    selectedId,
    labels: { title: 'Views' },
    items: [
      { id: 'mine', label: 'My open work' },
      { id: 'blocked', label: 'Blocked on me' },
    ],
    onSelect: (id) => {
      setSelectedId(id);
      if (id !== null) props.applied.push(id);
    },
  });
  const [rows, setRows] = React.useState<CollectionConditionModel['rows']>([]);
  const filter = React.useMemo(
    (): CollectionFilter => ({
      model: countedModel(rows, props.reads),
      labels,
      onChange: (edit) => {
        props.edits.push(edit);
        if (edit.type === 'add')
          setRows([
            {
              id: 'status:is',
              fieldId: 'status',
              field: STATUS,
              operator: 'is',
              values: edit.condition.values,
              available: true,
            },
          ]);
      },
      views: {
        items: selection.items,
        radioGroups: selection.radioGroups,
        selectItem: selection.selectItem,
        modified: rows.length > 0,
      },
    }),
    [
      labels,
      props.edits,
      props.reads,
      rows,
      selection.items,
      selection.radioGroups,
      selection.selectItem,
    ],
  );
  const model = useHappierCollection<Row>({
    items: ROWS,
    keyOf: (row) => row.id,
  });
  return (
    <Collection<Row>
      model={model}
      accessibilityLabel="Tasks"
      presentation="list"
      detail="none"
      testID="tasks"
      search={{
        label: 'Search tasks',
        value: '',
        onValueChange: () => undefined,
        conditions: filter,
        testID: 'search',
      }}
      header={(slots) => (
        <CollectionToolbar
          slots={slots}
          refine={{ label: 'Filter', conditions: filter }}
        />
      )}
      anatomy={{
        glyph: () => null,
        title: (row) => row.title,
        accessibilityLabel: (row) => row.title, columnTitles: { title: 'Task' },
      }}
    />
  );
}

async function mount(props: React.ComponentProps<typeof List>) {
  let fixture!: PluginUiTestkit;
  await act(async () => {
    fixture = await createPluginUiTestkit({
      identity: { instanceId: 'filter-menu', mountNonce: 'filter-menu' },
      authorPlugin: { id: 'happier.example', version: '0.0.0' },
      surface: defineUiSurface(() => <List {...props} />),
      surfaceContext: createSurfaceContextFixture(),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
    });
  });
  mounted.push(fixture);
  return fixture;
}

describe('the one filter menu (polish lab filters:menu)', () => {
  it('holds nothing while closed: no property is read until the funnel opens it', async () => {
    const reads = { fields: 0 };
    const fixture = await mount({ reads, edits: [], applied: [] });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(reads.fields).toBe(0);
    await act(async () => {
      await fixture.press(
        await fixture.getByRole('button', { name: 'Filter' }),
      );
    });
    await expect(fixture.getByRole('menu')).resolves.toBeDefined();
    expect(reads.fields).toBeGreaterThan(0);
  });

  it('applies a saved view from its last section and closes', async () => {
    const applied: string[] = [];
    const fixture = await mount({ reads: { fields: 0 }, edits: [], applied });
    await act(async () => {
      await fixture.press(
        await fixture.getByRole('button', { name: 'Filter' }),
      );
    });
    await act(async () => {
      await fixture.press(
        await fixture.getByRole('menuitemradio', { name: 'Blocked on me' }),
      );
    });
    expect(applied).toEqual(['blocked']);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('opens on F from inside the list with its search, and never from a text field', async () => {
    await mount({ reads: { fields: 0 }, edits: [], applied: [] });
    const list = document.querySelector<HTMLElement>('[data-testid="tasks"]')!;
    expect(list.querySelector('[aria-label="Filter"]')?.getAttribute('aria-keyshortcuts')).toBe('F');
    const press = (target: Element) => act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, composed: true }));
    });
    // Typing an f into the list's own search field is text, never the shortcut.
    const field = list.querySelector('input');
    expect(field).not.toBeNull();
    await press(field!);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await press(list);
    // Open, with its "Add filter…" search ready (the host's popover moves focus into its first field on open).
    const menu = document.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();
    expect(document.querySelector('input[placeholder="Add filter…"], input[aria-label="Add filter…"]')).not.toBeNull();
  });
});

/** A list outside a plugin Collection (a Settings column): the funnel ends its own search field, the tokens follow. */
const columnHost: HappierCollectionListHost = {
  Text: ({ children }) => <Text>{children}</Text>,
  Scroller: ({ children }) => <View>{children}</View>,
  SearchField: ({ trailing, placeholder }) => <View><input placeholder={placeholder} />{trailing}</View>,
  SearchToggle: ({ accessibilityLabel, onPress, open }) =>
    <button aria-pressed={open} onClick={onPress}>{accessibilityLabel}</button>,
  surfaceStyle: {},
};

function Column(props: Readonly<{ edits: CollectionConditionEdit[]; collapsible: boolean }>) {
  const labels = useCollectionConditionEditorLabels();
  const filter = React.useMemo((): CollectionFilter => ({
    model: { availableFields: [STATUS], rows: [{ id: 'status:is', fieldId: 'status', field: STATUS, operator: 'is', values: ['todo'], available: true }] },
    labels, onChange: (edit) => { props.edits.push(edit); },
  }), [labels, props.edits]);
  const funnel = <CollectionFilterMenu filter={filter} trigger="funnel" />;
  const conditions = <CollectionConditionTokens filter={filter} testIDPrefix="column-filter" />;
  return props.collapsible ? <HappierCollectionList host={columnHost} title="Agents"
    search={{ value: '', onChangeText: () => {}, placeholder: 'Search agents', trailing: funnel, collapsible: true }}
    conditions={conditions} /> : <>{funnel}{conditions}</>;
}

async function mountColumn(edits: CollectionConditionEdit[], collapsible = false) {
  let fixture!: PluginUiTestkit;
  await act(async () => { fixture = await createPluginUiTestkit({
    identity: { instanceId: 'filter-column', mountNonce: 'filter-column' },
    authorPlugin: { id: 'happier.example', version: '0.0.0' },
    surface: defineUiSurface(() => <Column edits={edits} collapsible={collapsible} />), surfaceContext: createSurfaceContextFixture(),
    adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
  }); });
  mounted.push(fixture);
  return fixture;
}

describe('every funnel, wherever its list stands (delta 29)', () => {
  it('reveals the collapsed search and opens its one filter menu on the first F', async () => {
    const fixture = await mountColumn([], true);
    const toggle = Array.from(document.querySelectorAll('button[aria-pressed="false"]'))
      .find(button => button.textContent === 'Search agents');
    expect(toggle).toBeDefined();
    await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true })); });
    expect(toggle?.isConnected).toBe(false);
    expect(document.querySelector('input[placeholder="Search agents"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Filter"]')?.getAttribute('aria-expanded')).toBe('true');
    await expect(fixture.getByRole('menu')).resolves.toBeDefined();
    expect(document.querySelectorAll('input[placeholder="Add filter…"]')).toHaveLength(1);
  });

  it('opens on F with nothing focused, not only inside a plugin Collection', async () => {
    await mountColumn([]);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, composed: true })); });
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    expect(document.querySelector('input[placeholder="Add filter…"]')).not.toBeNull();
  });

  it('keeps an F pressed inside a page region to that region: another region\'s funnel never answers it', async () => {
    await mountColumn([]);
    const funnel = document.querySelector('[aria-label="Filter"]')!;
    // A pane of its own (the Database page beside the sidebar's Sessions list), whose table has no funnel.
    const pane = document.createElement('section');
    pane.setAttribute('role', 'region');
    pane.setAttribute('aria-label', 'Show Database');
    const cell = document.createElement('div');
    cell.tabIndex = 0;
    pane.append(cell);
    document.body.append(pane);
    try {
      cell.focus();
      await act(async () => { cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true, composed: true })); });
      expect(document.querySelector('[role="menu"]')).toBeNull();
      // The same F inside the region that holds the funnel's list still opens it.
      let column: Element = funnel;
      while (column.parentElement !== null && column.parentElement !== document.body) column = column.parentElement;
      pane.append(column);
      await act(async () => { cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true, composed: true })); });
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    } finally {
      pane.remove();
    }
  });

  it('leaves an F typed into a code editor to the editor (an editor host that is a textbox, not contenteditable)', async () => {
    await mountColumn([]);
    // Monaco on Chromium types through EditContext: its focus target is a plain div with role="textbox".
    const editor = document.createElement('div');
    editor.setAttribute('role', 'textbox');
    editor.tabIndex = 0;
    const line = document.createElement('span');
    editor.append(line);
    document.body.append(editor);
    try {
      for (const target of [editor, line]) {
        await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true, composed: true })); });
        expect(document.querySelector('[role="menu"]')).toBeNull();
      }
    } finally {
      editor.remove();
    }
  });

  it('opens a token\'s operator in place, offering is and is not, the field\'s unsupported one disabled', async () => {
    const fixture = await mountColumn([]);
    await act(async () => { await fixture.press(await fixture.getByRole('button', { name: 'Status is' })); });
    await expect(fixture.getByRole('menuitemradio', { name: 'is' })).resolves.toMatchObject({ state: expect.objectContaining({ checked: true }) });
    await expect(fixture.getByRole('menuitemradio', { name: 'is not' })).resolves.toMatchObject({ state: expect.objectContaining({ disabled: true }) });
  });
});

// Both token producers share the same suffix-preserving value renderer.
it.each([false, true])('keeps the distinguishing suffix in a separate text run (static: %s)', async (staticToken) => {
  const name = 'NLDW3-5-36-33 · 58f6';
  function Tokens() {
    const labels = useCollectionConditionEditorLabels();
    const field = { ...STATUS, id: 'machine', label: 'Machine', valueOptions: [{ value: 'm', label: name }] };
    const filter: CollectionFilter = { labels, onChange: () => {}, model: {
      availableFields: [field], rows: [{ id: 'machine:is', fieldId: 'machine', field, operator: 'is', values: ['m'], available: true }],
    } };
    return staticToken ? <CollectionConditionTokens testIDPrefix="suffix" tokens={[{
      rowId: 'machine:is', fieldId: 'machine', field: 'Machine', operator: 'is', value: name,
      operatorChoices: [], removable: true, whole: false, unknown: false,
    }]} onRemove={() => {}} removeLabel={() => 'Remove machine'} />
      : <CollectionConditionTokens testIDPrefix="suffix" filter={filter} />;
  }
  let fixture!: PluginUiTestkit;
  await act(async () => { fixture = await createPluginUiTestkit({
    identity: { instanceId: 'suffix', mountNonce: 'suffix' }, authorPlugin: { id: 'happier.example', version: '0.0.0' },
    surface: defineUiSurface(Tokens), surfaceContext: createSurfaceContextFixture(),
    adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
  }); });
  mounted.push(fixture);
  const token = document.querySelector('[data-testid="suffix-token:machine"]')!;
  const tail = [...token.querySelectorAll('*')].find(node => node.children.length === 0 && node.textContent === '\u00a0· 58f6');
  expect(tail).toBeDefined();
  expect(token.textContent).toContain('NLDW3-5-36-33');
});
