import type { Edits, Patch } from "./byte-range.ts";

// BR's recordings are laid out as ftyp (24 bytes), mdat (the audio), moov
// (the index), and moov ends the file. Tags go into a udta box appended to
// the end of moov: the audio and every offset pointing into it stay where
// they are, and only moov's size field changes.

export type Tags = {
  title: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  date?: string;
  genre?: string;
  description?: string;
  cover?: { bytes: Uint8Array; type: "jpeg" | "png" };
};

const encoder = new TextEncoder();

function uint32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

/** Box types are four bytes in Latin-1; "©nam" starts with byte 0xA9. */
function fourCC(type: string): Uint8Array {
  return Uint8Array.from(type, (char) => char.charCodeAt(0));
}

function box(type: string, ...children: Uint8Array[]): Uint8Array {
  const length = 8 + children.reduce((sum, child) => sum + child.length, 0);
  const result = new Uint8Array(length);
  result.set(uint32(length));
  result.set(fourCC(type), 4);
  let offset = 8;
  for (const child of children) {
    result.set(child, offset);
    offset += child.length;
  }
  return result;
}

// Well-known types of iTunes metadata values.
const UTF8 = 1;
const JPEG = 13;
const PNG = 14;

function item(type: string, dataType: number, value: Uint8Array): Uint8Array {
  return box(type, box("data", uint32(dataType), uint32(0), value));
}

const textItem = (type: string, value?: string) =>
  value ? [item(type, UTF8, encoder.encode(value))] : [];

/** A udta box holding iTunes-style tags, as read by Apple's players. */
export function buildUdta(tags: Tags): Uint8Array {
  const handler = box(
    "hdlr",
    uint32(0), // version and flags
    uint32(0), // pre_defined
    fourCC("mdir"),
    fourCC("appl"),
    new Uint8Array(9) // two reserved words and an empty name
  );

  const items = [
    ...textItem("©nam", tags.title),
    ...textItem("©ART", tags.artist),
    ...textItem("aART", tags.albumArtist),
    ...textItem("©alb", tags.album),
    ...textItem("©day", tags.date),
    ...textItem("©gen", tags.genre),
    ...textItem("desc", tags.description?.slice(0, 255)),
    ...textItem("ldes", tags.description),
    ...(tags.cover
      ? [item("covr", tags.cover.type === "png" ? PNG : JPEG, tags.cover.bytes)]
      : [])
  ];

  return box("udta", box("meta", uint32(0), handler, box("ilst", ...items)));
}

const ascii = (text: string) => encoder.encode(text);

// BR's files start with an "mp42" file type box, which players read as video.
// The M4A brand has the same length, so no other byte moves.
const AUDIO_BRAND: Patch = {
  offset: 0,
  expected: new Uint8Array([0, 0, 0, 24, ...ascii("ftypmp42"), 0, 0, 0, 0, ...ascii("isommp42")]),
  bytes: new Uint8Array([0, 0, 0, 24, ...ascii("ftypM4A "), 0, 0, 0, 0, ...ascii("M4A isom")])
};

const HEAD_LENGTH = 40; // ftyp and the header of mdat, with a 64-bit size

/**
 * The edits that turn one of BR's recordings of `size` bytes into an M4A
 * file carrying `udta`. Throws while streaming if the layout is different.
 */
export function m4aEdits(size: number, udta: Uint8Array): Edits {
  return {
    headLength: HEAD_LENGTH,
    suffix: udta,
    plan(head) {
      const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
      if (String.fromCharCode(...head.subarray(28, 32)) !== "mdat") {
        throw new Error("Unexpected MP4 layout: no mdat after ftyp");
      }

      // BR writes mdat with a 64-bit size: the 32-bit field holds 1.
      const shortSize = view.getUint32(24);
      const mdatSize = shortSize === 1 ? Number(view.getBigUint64(32)) : shortSize;
      const moovStart = 24 + mdatSize;
      const moovSize = size - moovStart;

      return [
        AUDIO_BRAND,
        {
          offset: moovStart,
          expected: new Uint8Array([...uint32(moovSize), ...ascii("moov")]),
          bytes: new Uint8Array([...uint32(moovSize + udta.length), ...ascii("moov")])
        }
      ];
    }
  };
}
