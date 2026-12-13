import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFeed } from "../lib/podcast.ts";
import type { Episode } from "../lib/types";

const episode = (overrides: Partial<Episode>): Episode => ({
  id: "2026-12-12-19:05",
  date: "2026-12-12",
  startTime: "19:05",
  endTime: "20:00",
  title: "Dub me wiser & more",
  presenters: "Michael Bartle",
  description: "Über Dennis Bovell.",
  detailUrl: "https://www.br.de/radio/bayern2/programmkalender/ausstrahlung-4146716.html",
  streamUrl: "",
  hasAired: true,
  ...overrides
});

test("lists one item per recorded hour, with escaped text", () => {
  const feed = buildFeed(
    [
      episode({}),
      episode({
        date: "2026-12-11",
        startTime: "19:04",
        endTime: "21:00",
        title: "Die Alben des Jahres",
        detailUrl: "https://www.br.de/radio/bayern2/programmkalender/ausstrahlung-4146568.html"
      })
    ],
    "https://example.test"
  );

  assert.match(feed, /<title>Dub me wiser &amp; more<\/title>/);
  assert.match(feed, /url="https:\/\/example.test\/api\/episode\/4146716.m4a"/);
  assert.match(feed, /<itunes:image href="https:\/\/example.test\/api\/artwork\/4146716-v2.jpg"\/>/);
  assert.match(feed, /<pubDate>Sat, 12 Dec 2026 18:05:00 GMT<\/pubDate>/);
  assert.match(feed, /<title>Die Alben des Jahres \(Teil 1\/2\)<\/title>/);
  assert.match(feed, /url="https:\/\/example.test\/api\/episode\/4146568-2.m4a"/);
  assert.match(feed, /Die Aufnahme beginnt um 20:00 Uhr/);
  assert.equal(feed.match(/<item>/g)?.length, 3);
});

test("skips episodes without a BR broadcast page", () => {
  assert.doesNotMatch(buildFeed([episode({ detailUrl: undefined })], "https://example.test"), /<item>/);
});
