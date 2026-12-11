/**
 * PHP serialize() output, the way MyDoc stores each protocol group in /patientseeing:
 * a:1:{i:0;a:6:{i:0;s:12:"Форма";i:1;s:7:"select2";…}}. String lengths count UTF-8 bytes, not characters,
 * so the parser walks bytes. Lists (keys 0..n-1) become arrays, anything else a plain object.
 * Throws on anything it does not understand; callers fall back to treating the text as text.
 */
export function phpUnserialize(src: string): unknown {
  const b = new TextEncoder().encode(src);
  const text = new TextDecoder('utf-8', { fatal: true });
  let i = 0;

  const fail = (why: string): never => {
    throw new Error(`not PHP-serialized data: ${why} at byte ${i}`);
  };
  /** Reads up to (not including) `stop` and steps over it. */
  const until = (stop: number) => {
    const start = i;
    while (i < b.length && b[i] !== stop) i++;
    if (i >= b.length) fail('unexpected end');
    return text.decode(b.subarray(start, i++));
  };
  const count = (stop: number) => {
    const raw = until(stop);
    if (!/^\d+$/.test(raw)) fail(`bad length "${raw}"`);
    return Number(raw);
  };
  const expect = (ch: number) => {
    if (b[i] !== ch) fail(`expected "${String.fromCharCode(ch)}"`);
    i++;
  };

  const value = (depth: number): unknown => {
    if (depth > 32) fail('nested too deep');
    const type = b[i];
    if (type === 0x4e /* N */) {
      i++;
      expect(0x3b /* ; */);
      return null;
    }
    i++;
    expect(0x3a /* : */);
    switch (type) {
      case 0x69 /* i */:
      case 0x64 /* d */: {
        const raw = until(0x3b);
        const n = Number(raw);
        if (raw === '' || Number.isNaN(n)) fail(`bad number "${raw}"`);
        return n;
      }
      case 0x62 /* b */:
        return until(0x3b) === '1';
      case 0x73 /* s */: {
        const n = count(0x3a);
        expect(0x22 /* " */);
        if (i + n > b.length) fail('string runs past the end');
        const s = text.decode(b.subarray(i, i + n));
        i += n;
        expect(0x22);
        expect(0x3b);
        return s;
      }
      case 0x61 /* a */: {
        const n = count(0x3a);
        expect(0x7b /* { */);
        const entries: [unknown, unknown][] = [];
        for (let k = 0; k < n; k++) {
          const key = value(depth + 1);
          if (typeof key !== 'number' && typeof key !== 'string') fail('bad array key');
          entries.push([key, value(depth + 1)]);
        }
        expect(0x7d /* } */);
        return entries.every(([key], idx) => key === idx) ? entries.map(([, v]) => v) : Object.fromEntries(entries.map(([k, v]) => [String(k), v]));
      }
      default:
        return fail(`unknown type "${String.fromCharCode(type)}"`);
    }
  };

  const out = value(0);
  if (i !== b.length) fail('trailing data');
  return out;
}
