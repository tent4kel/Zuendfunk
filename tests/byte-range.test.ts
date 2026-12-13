import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRange, sizeFromEtag, sliceBody } from "../lib/byte-range.ts";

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

test("passes on exactly the requested bytes across chunk borders", async () => {
  assert.deepEqual(await collect(sliceBody(file(), { start: 2, end: 7 })), [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(await collect(sliceBody(file(), { start: 0, end: 9 })), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(await collect(sliceBody(file(), { start: 9, end: 9 })), [9]);
});

test("patches bytes only where the original matches", async () => {
  const patch = { offset: 1, expected: new Uint8Array([1, 2, 3]), bytes: new Uint8Array([11, 12, 13]) };
  assert.deepEqual(await collect(sliceBody(file(), { start: 0, end: 4 }, [patch])), [0, 11, 12, 13, 4]);
  assert.deepEqual(await collect(sliceBody(file(), { start: 2, end: 3 }, [patch])), [12, 13]);

  const other = { ...patch, expected: new Uint8Array([1, 2, 99]) };
  assert.deepEqual(await collect(sliceBody(file(), { start: 0, end: 4 }, [other])), [0, 1, 2, 3, 4]);
});

test("fails when the file ends before the requested range", async () => {
  await assert.rejects(collect(sliceBody(file(), { start: 5, end: 20 })));
});
