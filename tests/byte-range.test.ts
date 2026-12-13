import assert from "node:assert/strict";
import { test } from "node:test";
import { editedChunks, parseRange, rangeStream, sizeFromEtag, type Edits } from "../lib/byte-range.ts";

test("parses the forms of Range header that players send", () => {
  assert.equal(parseRange(null, 100), null);
  assert.deepEqual(parseRange("bytes=0-1", 100), { start: 0, end: 1 });
  assert.deepEqual(parseRange("bytes=50-", 100), { start: 50, end: 99 });
  assert.deepEqual(parseRange("bytes=90-500", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=-500", 100), { start: 0, end: 99 });
  assert.equal(parseRange("bytes=100-", 100), "unsatisfiable");
  assert.equal(parseRange("bytes=5-4", 100), "unsatisfiable");
  assert.equal(parseRange("bytes=0-1,5-6", 100), null);
});

test("reads the file size from BR's nginx ETag", () => {
  assert.equal(sizeFromEtag('W/"3a1794b0-367a0fb"'), 57_123_067);
  assert.equal(sizeFromEtag('"abc"'), null);
  assert.equal(sizeFromEtag(null), null);
});

function streamOf(chunks: number[][]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk));
      controller.close();
    }
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const bytes: number[] = [];
  const reader = stream.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    bytes.push(...next.value);
  }
  return bytes;
}

const file = () => streamOf([[0, 1, 2], [3, 4, 5, 6], [7, 8, 9]]);
const none: Edits = { headLength: 0, plan: () => [], suffix: new Uint8Array() };

const read = (edits: Edits, start: number, end: number) =>
  collect(rangeStream(editedChunks(file(), 10, edits), { start, end }));

test("passes on exactly the requested bytes across chunk borders", async () => {
  assert.deepEqual(await read(none, 2, 7), [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(await read(none, 0, 9), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(await read(none, 9, 9), [9]);
});

// The patch spans two chunks of the upstream file, and is planned from the head.
const edits: Edits = {
  headLength: 4,
  plan: (head) => [
    { offset: 2, expected: new Uint8Array([2, 3, 4]), bytes: new Uint8Array([head[0] + 20, 21, 22]) }
  ],
  suffix: new Uint8Array([10, 11])
};

test("applies patches across chunk borders and appends the suffix", async () => {
  assert.deepEqual(await read(edits, 0, 11), [0, 1, 20, 21, 22, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(await read(edits, 3, 3), [21]);
  assert.deepEqual(await read(edits, 9, 10), [9, 10]);
  assert.deepEqual(await read(edits, 11, 11), [11]);
});

test("fails instead of sending a different file", async () => {
  const wrong: Edits = {
    ...edits,
    plan: () => [{ offset: 2, expected: new Uint8Array([9, 9]), bytes: new Uint8Array([0, 0]) }]
  };
  await assert.rejects(read(wrong, 0, 11));
  await assert.rejects(collect(rangeStream(editedChunks(file(), 12, none), { start: 0, end: 11 })));
});
