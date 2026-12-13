// BR serves its MP4 recordings without a length and ignores Range headers.
// Apple's players need both, so /api/episode emulates them while streaming.

export type ByteRange = { start: number; end: number };

/**
 * Parses a Range header for a file of `size` bytes. Returns null when the
 * whole file should be sent and "unsatisfiable" for a range outside it.
 * Requests for several ranges at once get the whole file, as HTTP allows.
 */
export function parseRange(
  header: string | null,
  size: number
): ByteRange | null | "unsatisfiable" {
  const match = header?.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;

  let start: number;
  let end: number;

  if (!match[1]) {
    // "bytes=-500" asks for the last 500 bytes.
    const length = Number(match[2]);
    if (length === 0) return "unsatisfiable";
    start = Math.max(0, size - length);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start >= size || end < start) return "unsatisfiable";
  }

  return { start, end };
}

/**
 * BR's ETag is nginx's weak ETag, W/"<mtime hex>-<size hex>". It is the only
 * place BR's response states the size of the file.
 */
export function sizeFromEtag(etag: string | null): number | null {
  const match = etag?.match(/^(?:W\/)?"[0-9a-f]+-([0-9a-f]+)"$/i);
  return match ? parseInt(match[1], 16) : null;
}

/** Replaces `expected` at `offset` with `bytes`. */
export type Patch = { offset: number; expected: Uint8Array; bytes: Uint8Array };

export type Edits = {
  /** How many bytes from the start of the file `plan` needs to see. */
  headLength: number;
  /** Decides the patches once the first `headLength` bytes have arrived. */
  plan: (head: Uint8Array) => Patch[];
  /** Bytes added after the end of the file. */
  suffix: Uint8Array;
};

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  const joined = new Uint8Array(a.length + b.length);
  joined.set(a);
  joined.set(b, a.length);
  return joined;
}

/**
 * Yields `body`, which must be `size` bytes long, with `edits` applied.
 * A chunk never ends inside a patch, so each patch is checked and applied
 * as a whole. Throws if the original bytes are not the expected ones: the
 * client has been promised the edited length, so a silent fallback would
 * corrupt the file.
 */
export async function* editedChunks(
  body: ReadableStream<Uint8Array>,
  size: number,
  edits: Edits
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  let position = 0;
  let carry: Uint8Array = new Uint8Array(0);
  let patches: Patch[] | null = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = concat(carry, value);
      const chunkEnd = position + chunk.length;

      if (patches === null) {
        if (chunkEnd < edits.headLength) {
          carry = chunk;
          continue;
        }
        patches = edits.plan(chunk.subarray(0, edits.headLength));
      }

      let cut = chunk.length;
      for (const patch of patches) {
        const patchEnd = patch.offset + patch.bytes.length;
        if (patch.offset < chunkEnd && patchEnd > chunkEnd) {
          cut = Math.min(cut, Math.max(0, patch.offset - position));
        }
      }

      const part = chunk.slice(0, cut);
      carry = chunk.slice(cut);
      applyPatches(part, position, patches);
      position += cut;
      if (part.length > 0) yield part;
    }

    if (position + carry.length !== size || patches === null) {
      throw new Error(`Upstream ended at byte ${position + carry.length} of ${size}`);
    }
    applyPatches(carry, position, patches);
    if (carry.length > 0) yield carry;
    if (edits.suffix.length > 0) yield edits.suffix;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function applyPatches(part: Uint8Array, offset: number, patches: Patch[]) {
  for (const patch of patches) {
    const from = patch.offset - offset;
    if (from < 0 || from + patch.bytes.length > part.length) continue;

    const original = part.subarray(from, from + patch.bytes.length);
    if (!original.every((byte, i) => byte === patch.expected[i])) {
      throw new Error(`Unexpected bytes at offset ${patch.offset}`);
    }
    part.set(patch.bytes, from);
  }
}

/** Streams bytes `start` to `end` of `chunks` and stops reading after them. */
export function rangeStream(
  chunks: AsyncGenerator<Uint8Array>,
  { start, end }: ByteRange
): ReadableStream<Uint8Array> {
  let position = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (true) {
        const { done, value } = await chunks.next();

        if (done) {
          controller.error(new Error(`File ended at byte ${position}`));
          return;
        }

        const chunkStart = position;
        position += value.length;
        if (position <= start) continue;

        controller.enqueue(
          value.subarray(Math.max(start, chunkStart) - chunkStart, Math.min(end + 1, position) - chunkStart)
        );

        if (position > end) {
          controller.close();
          await chunks.return(undefined);
        }
        return;
      }
    },
    async cancel() {
      await chunks.return(undefined);
    }
  });
}
