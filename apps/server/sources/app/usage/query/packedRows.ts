/** Per-row text slots keep identity combinations from creating a shape for every row. */
const ownTexts = new Set([
    'id', 'placeId', 'turnId', 'externalKey', 'inferenceId', 'responseKey', 'replyKeys', 'key', 'reportKey',
    'reportedTotalId', 'reportedTotalContributionIds', 'contributingEventIds', 'subjectKey',
    'sessionId', 'linkedSessionId', 'nativeSessionId', 'nativeSessionKey',
]);

type Shape = { kind: 'same'; value: unknown } | { kind: 'number' | 'date' | 'text' | 'bigint' }
    | { kind: 'parts'; keys: readonly (string | symbol)[]; shapes: readonly Shape[]; list: boolean };

const number: Shape = { kind: 'number' };
const bigint: Shape = { kind: 'bigint' };
const date: Shape = { kind: 'date' };
const text: Shape = { kind: 'text' };
const rowsPerBlock = 4096;

type Block = { shapes: ArrayLike<number>; numberStarts: ArrayLike<number>; textStarts: ArrayLike<number>; numbers: ArrayLike<number>; texts: string[] };

const createOpenBlock = () => ({ shapes: [] as number[], numberStarts: [] as number[], textStarts: [] as number[],
    numbers: [] as number[], texts: [] as string[] });

function ownKeys(value: object, keepSymbols: boolean): (string | symbol)[] {
    const keys: (string | symbol)[] = Object.keys(value);
    if (keepSymbols) {
        for (const key of Object.getOwnPropertySymbols(value)) {
            if (Object.prototype.propertyIsEnumerable.call(value, key)) keys.push(key);
        }
    }
    return keys;
}

function shapeOf(value: unknown, name: string | symbol, keepSymbols: boolean): Shape {
    if (typeof value === 'number') return number;
    if (typeof value === 'bigint') return bigint;
    if (typeof value === 'string') return typeof name === 'string' && ownTexts.has(name) ? text : { kind: 'same', value };
    if (value === null || typeof value !== 'object') return { kind: 'same', value };
    if (value instanceof Date) return date;
    const keys = ownKeys(value, keepSymbols);
    const shapes = keys.map(key => shapeOf(Reflect.get(value, key), Array.isArray(value) ? name : key, keepSymbols));
    return shapes.every(shape => shape.kind === 'same') ? { kind: 'same', value } : { kind: 'parts', keys, shapes, list: Array.isArray(value) };
}

/**
 * Plain rows as numbers and their own texts beside the parts they share: about a tenth of the memory of the rows.
 * Reading a row gives an equal one. Parts without a number or an own text are the same object in every row.
 */
export class PackedRows<Row extends object> {
    private readonly blocks: Block[] = [];
    private readonly shapes: Shape[] = [];
    private readonly shapeIndex = new Map<string, number>();
    private readonly symbolIndices = new Map<symbol, number>();
    private open = createOpenBlock();
    length = 0;

    constructor(private readonly keepSymbols = false) {}

    add(row: Row): number {
        const { open } = this;
        open.numberStarts.push(open.numbers.length);
        const textStart = open.texts.length;
        open.textStarts.push(textStart);
        const write = (value: unknown, name: string | symbol): string => {
            if (value === null) return '~';
            switch (typeof value) {
                case 'number': open.numbers.push(value); return '#';
                case 'bigint': open.texts.push(String(value)); return '!';
                case 'string': {
                    if (typeof name !== 'string' || !ownTexts.has(name)) return `${value.length}:${value}`;
                    // The same text can stand in a row twice.
                    const known = open.texts.indexOf(value, textStart);
                    open.texts.push(known < 0 ? value : open.texts[known]!);
                    return '$';
                }
                case 'boolean': return value ? '+' : '-';
                case 'undefined': return '?';
                case 'object': break;
                default: throw new Error('A packed row holds plain values only');
            }
            if (value instanceof Date) { open.numbers.push(value.getTime()); return '@'; }
            const list = Array.isArray(value);
            let shape = list ? '[' : '{';
            for (const key of ownKeys(value, this.keepSymbols)) {
                let keyId: string;
                if (typeof key === 'symbol') {
                    let index = this.symbolIndices.get(key);
                    if (index === undefined) this.symbolIndices.set(key, index = this.symbolIndices.size);
                    keyId = `!${index}`;
                } else {
                    keyId = `${key.length}:${key}`;
                }
                shape += `${keyId}=${write(Reflect.get(value, key), list ? name : key)},`;
            }
            return shape + '}';
        };
        const key = write(row, '');
        let shape = this.shapeIndex.get(key);
        if (shape === undefined) {
            shape = this.shapes.push(shapeOf(row, '', this.keepSymbols)) - 1;
            this.shapeIndex.set(key, shape);
        }
        open.shapes.push(shape);
        if (open.shapes.length === rowsPerBlock) {
            this.blocks.push({ shapes: Uint32Array.from(open.shapes), numberStarts: Uint32Array.from(open.numberStarts),
                textStarts: Uint32Array.from(open.textStarts), numbers: Float64Array.from(open.numbers), texts: open.texts.slice() });
            this.open = createOpenBlock();
        }
        return this.length++;
    }

    read(index: number): Row {
        const block: Block = this.blocks[Math.floor(index / rowsPerBlock)] ?? this.open;
        const at = index % rowsPerBlock;
        let nextNumber = block.numberStarts[at]!;
        let nextText = block.textStarts[at]!;
        const build = (shape: Shape): unknown => {
            switch (shape.kind) {
                case 'same': return shape.value;
                case 'number': return block.numbers[nextNumber++]!;
                case 'date': return new Date(block.numbers[nextNumber++]!);
                case 'bigint': return BigInt(block.texts[nextText++]!);
                case 'text': return block.texts[nextText++]!;
                case 'parts': {
                    const { keys, shapes } = shape;
                    if (shape.list) return shapes.map(build);
                    const parts: Record<string | symbol, unknown> = {};
                    for (let part = 0; part < keys.length; part++) parts[keys[part]!] = build(shapes[part]!);
                    return parts;
                }
            }
        };
        return build(this.shapes[block.shapes[at]!]!) as Row;
    }
}
