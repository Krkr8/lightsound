/** A minimal protobuf wire-format reader: enough to walk Spotify's metadata messages. */

export type Value = number | Uint8Array;
export interface Field {
  no: number;
  /** 0 varint, 1 fixed64, 2 length-delimited, 5 fixed32. */
  wire: 0 | 1 | 2 | 5;
  value: Value;
}

export class ProtoError extends Error {}

/**
 * Varints are returned as numbers. Values above 2^53 lose precision; the fields we read
 * (lengths, durations, sizes, flags) are all far below that.
 */
function varint(buf: Uint8Array, pos: number): [number, number] {
  let result = 0;
  let mul = 1;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new ProtoError("truncated varint");
    const b = buf[pos++];
    result += (b & 0x7f) * mul;
    if (b < 0x80) return [result, pos];
    mul *= 128;
  }
  throw new ProtoError("varint too long");
}

/** Every top-level field of one message, in wire order. Throws on malformed input. */
export function fields(buf: Uint8Array): Field[] {
  const out: Field[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const [key, p] = varint(buf, pos);
    pos = p;
    const no = Math.floor(key / 8);
    const wire = key & 7;
    let value: Value;
    if (wire === 0) {
      [value, pos] = varint(buf, pos);
    } else if (wire === 2) {
      const [len, q] = varint(buf, pos);
      if (q + len > buf.length) throw new ProtoError("truncated field");
      value = buf.subarray(q, q + len);
      pos = q + len;
    } else if (wire === 1 || wire === 5) {
      const n = wire === 1 ? 8 : 4;
      if (pos + n > buf.length) throw new ProtoError("truncated fixed field");
      value = buf.subarray(pos, pos + n);
      pos += n;
    } else {
      throw new ProtoError(`unsupported wire type ${wire}`);
    }
    if (no === 0) throw new ProtoError("field number 0");
    out.push({ no, wire: wire as Field["wire"], value });
  }
  return out;
}

/** A decoded message with typed getters. Missing fields read as undefined or []. */
export class Message {
  readonly list: Field[];
  constructor(buf: Uint8Array) {
    this.list = fields(buf);
  }
  private all(no: number, wire: Field["wire"]): Value[] {
    return this.list.filter((f) => f.no === no && f.wire === wire).map((f) => f.value);
  }
  bytes(no: number): Uint8Array | undefined {
    return this.all(no, 2).at(-1) as Uint8Array | undefined;
  }
  allBytes(no: number): Uint8Array[] {
    return this.all(no, 2) as Uint8Array[];
  }
  string(no: number): string | undefined {
    const b = this.bytes(no);
    return b === undefined ? undefined : new TextDecoder().decode(b);
  }
  message(no: number): Message | undefined {
    const b = this.bytes(no);
    return b === undefined ? undefined : new Message(b);
  }
  messages(no: number): Message[] {
    return this.allBytes(no).map((b) => new Message(b));
  }
  uint(no: number): number | undefined {
    return this.all(no, 0).at(-1) as number | undefined;
  }
  /** A zigzag-encoded sint32/sint64. */
  sint(no: number): number | undefined {
    const v = this.uint(no);
    return v === undefined ? undefined : v % 2 === 0 ? v / 2 : -(v + 1) / 2;
  }
  bool(no: number): boolean {
    return (this.uint(no) ?? 0) !== 0;
  }
}

/** Writes one length-delimited field (a string, bytes or an encoded message). */
export function writeField(no: number, value: string | Uint8Array): Uint8Array {
  const body = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return joinBytes([writeVarint(no * 8 + 2), writeVarint(body.length), body]);
}

/** Writes one non-negative integer field. */
export function writeUint(no: number, value: number): Uint8Array {
  return joinBytes([writeVarint(no * 8), writeVarint(value)]);
}

function writeVarint(n: number): Uint8Array {
  const out: number[] = [];
  for (; n >= 0x80; n = Math.floor(n / 128)) out.push((n % 128) | 0x80);
  out.push(n);
  return Uint8Array.from(out);
}

export function joinBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}
