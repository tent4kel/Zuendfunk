import assert from "node:assert/strict";
import { test } from "node:test";
import { editedChunks, rangeStream } from "../lib/byte-range.ts";
import { buildUdta, m4aEdits } from "../lib/mp4-metadata.ts";

type Box = { type: string; start: number; end: number };

function children(bytes: Uint8Array, start: number, end: number): Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const boxes: Box[] = [];
  for (let offset = start; offset < end; ) {
    let size = view.getUint32(offset);
    if (size === 1) size = Number(view.getBigUint64(offset + 8));
    assert.ok(size >= 8 && offset + size <= end, `bad box size at ${offset}`);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    boxes.push({ type, start: offset, end: offset + size });
    offset += size;
  }
  return boxes;
}

function find(bytes: Uint8Array, path: string[], from = 0, to = bytes.length): Box {
  const [type, ...rest] = path;
  const found = children(bytes, from, to).find((box) => box.type === type);
  assert.ok(found, `no ${type} box`);
  if (rest.length === 0) return found;
  // meta is a full box: four bytes of version and flags precede its children.
  return find(bytes, rest, found.start + (type === "meta" ? 12 : 8), found.end);
}

const ascii = (text: string) => new TextEncoder().encode(text);
const uint32 = (value: number) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
};

const udta = buildUdta({
  title: "Dub me wiser",
  artist: "Michael Bartle",
  album: "Zündfunk",
  cover: { bytes: new Uint8Array([0xff, 0xd8, 0xff]), type: "jpeg" }
});

test("builds iTunes tags with UTF-8 text and the cover", () => {
  const items = find(udta, ["udta", "meta", "ilst"]);
  const types = children(udta, items.start + 8, items.end).map((box) => box.type);
  assert.deepEqual(types, ["©nam", "©ART", "©alb", "covr"]);

  const album = find(udta, ["udta", "meta", "ilst", "©alb", "data"]);
  assert.equal(new TextDecoder().decode(udta.subarray(album.start + 16, album.end)), "Zündfunk");

  const cover = find(udta, ["udta", "meta", "ilst", "covr", "data"]);
  assert.equal(new DataView(udta.buffer).getUint32(cover.start + 8), 13); // JPEG
});

// A miniature of BR's layout: ftyp, mdat with a 64-bit size, then moov at
// the end of the file.
const original = new Uint8Array([
  ...uint32(24), ...ascii("ftypmp42"), ...uint32(0), ...ascii("isommp42"),
  ...uint32(1), ...ascii("mdat"), ...uint32(0), ...uint32(20), 1, 2, 3, 4,
  ...uint32(16), ...ascii("moov"), ...uint32(8), ...ascii("mvhd")
]);

function streamInChunksOf(size: number) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < original.length; i += size) {
        controller.enqueue(original.slice(i, i + size));
      }
      controller.close();
    }
  });
}

test("turns BR's layout into an M4A file with the tags inside moov", async () => {
  for (const chunkSize of [1, 5, 32, 1000]) {
    const chunks = editedChunks(streamInChunksOf(chunkSize), original.length, m4aEdits(original.length, udta));
    const reader = rangeStream(chunks, { start: 0, end: original.length + udta.length - 1 }).getReader();
    const parts: number[] = [];
    for (let next = await reader.read(); !next.done; next = await reader.read()) parts.push(...next.value);
    const result = new Uint8Array(parts);

    assert.deepEqual(children(result, 0, result.length).map((box) => box.type), ["ftyp", "mdat", "moov"]);
    assert.equal(String.fromCharCode(...result.subarray(8, 12)), "M4A ");
    assert.deepEqual([...result.subarray(40, 44)], [1, 2, 3, 4], "audio unchanged");

    const moov = find(result, ["moov"]);
    assert.deepEqual(children(result, moov.start + 8, moov.end).map((box) => box.type), ["mvhd", "udta"]);
  }
});
