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

/** Replaces `expected` at `offset` with `bytes`, if the file holds `expected`. */
export type Patch = { offset: number; expected: Uint8Array; bytes: Uint8Array };

/**
 * Passes on bytes `start` to `end` of `body`, overwriting the bytes covered
 * by `patches`. Stops reading `body` as soon as the range has been sent.
 */
export function sliceBody(
  body: ReadableStream<Uint8Array>,
  { start, end }: ByteRange,
  patches: Patch[] = []
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let position = 0;

  // Hold back the start of the file until every patched byte has arrived,
  // so that each patch is checked and applied as a whole.
  const headLength = Math.max(0, ...patches.map((p) => p.offset + p.bytes.length));

  async function read(): Promise<ReadableStreamReadResult<Uint8Array>> {
    const head: Uint8Array[] = [];
    let length = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done || position > 0 || length + value.length >= headLength) {
        if (head.length === 0) return done ? { done, value: undefined } : { done, value };
        if (!done) head.push(value);
        const joined = new Uint8Array(length + (done ? 0 : value.length));
        let offset = 0;
        for (const chunk of head) {
          joined.set(chunk, offset);
          offset += chunk.length;
        }
        return { done: false, value: joined };
      }
      head.push(value);
      length += value.length;
    }
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (true) {
        const { done, value } = await read();

        if (done) {
          // The upstream file ended early: fail, so that the client retries.
          controller.error(new Error(`Upstream ended at byte ${position}`));
          return;
        }

        const chunkStart = position;
        position += value.length;
        if (position <= start) continue;

        const from = Math.max(start, chunkStart);
        const to = Math.min(end + 1, position);
        let part = value.subarray(from - chunkStart, to - chunkStart);

        for (const patch of patches) {
          const patchEnd = patch.offset + patch.bytes.length;
          if (patchEnd <= from || patch.offset >= to) continue;
          if (!matches(part, from, patch)) continue;
          if (part.buffer === value.buffer) part = part.slice();
          for (let i = Math.max(from, patch.offset); i < Math.min(to, patchEnd); i++) {
            part[i - from] = patch.bytes[i - patch.offset];
          }
        }

        controller.enqueue(part);

        if (position > end) {
          controller.close();
          await reader.cancel();
        }
        return;
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    }
  });
}

function matches(part: Uint8Array, from: number, patch: Patch): boolean {
  const first = Math.max(from, patch.offset);
  const last = Math.min(from + part.length, patch.offset + patch.bytes.length);
  for (let i = first; i < last; i++) {
    if (part[i - from] !== patch.expected[i - patch.offset]) return false;
  }
  return true;
}
