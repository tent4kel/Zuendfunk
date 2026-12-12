import assert from "node:assert/strict";
import { test } from "node:test";
import { createStreamUrl, hourlyPlaylistUrls, joinPlaylists } from "../lib/stream.ts";

const CDN = "https://mcdn.hf-nh.br.de/br/hf/7t/b2";

test("a show within one hour uses BR's playlist directly", () => {
  assert.equal(
    createStreamUrl("2026-12-10", "19:04", "20:00"),
    `${CDN}/b2_20261210T190000+0100.mp4/index-a1.m3u8`
  );
});

test("a longer show covers every hour and uses the joined playlist", () => {
  assert.deepEqual(hourlyPlaylistUrls("2026-07-10", "19:04", "21:00"), [
    `${CDN}/b2_20260710T190000+0200.mp4/index-a1.m3u8`,
    `${CDN}/b2_20260710T200000+0200.mp4/index-a1.m3u8`
  ]);
  assert.equal(
    createStreamUrl("2026-12-11", "19:04", "21:00"),
    "/api/stream?date=2026-12-11&start=19%3A04&end=21%3A00"
  );
});

test("a show running past midnight continues on the next date", () => {
  assert.deepEqual(hourlyPlaylistUrls("2026-12-31", "23:05", "01:00"), [
    `${CDN}/b2_20261231T230000+0100.mp4/index-a1.m3u8`,
    `${CDN}/b2_20270101T000000+0100.mp4/index-a1.m3u8`
  ]);
});

// Every BR recording ends in a stub segment with an undecodable last frame.
test("joins playlists into one timeline, without the broken stub segments", () => {
  const text = (duration: number) =>
    `#EXTM3U\n#EXT-X-VERSION:4\n#EXT-X-TARGETDURATION:${duration}\n#EXT-X-MEDIA-SEQUENCE:1\n#EXTINF:${duration}.000,\nseg-1-a1.ts\n#EXTINF:0.043,\nseg-2-a1.ts\n#EXT-X-ENDLIST\n`;

  assert.equal(
    joinPlaylists([
      { url: "https://cdn.test/a/index-a1.m3u8", text: text(4) },
      { url: "https://cdn.test/b/index-a1.m3u8", text: text(5) }
    ]),
    [
      "#EXTM3U",
      "#EXT-X-VERSION:4",
      "#EXT-X-TARGETDURATION:5",
      "#EXT-X-MEDIA-SEQUENCE:1",
      "#EXT-X-PLAYLIST-TYPE:VOD",
      "#EXTINF:4.000,",
      "https://cdn.test/a/seg-1-a1.ts",
      "#EXT-X-DISCONTINUITY",
      "#EXTINF:5.000,",
      "https://cdn.test/b/seg-1-a1.ts",
      "#EXT-X-ENDLIST",
      ""
    ].join("\n")
  );
});
