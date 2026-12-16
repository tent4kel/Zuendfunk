import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFeed, nextPublication } from "../lib/podcast.ts";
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

// Well after both test broadcasts, and within the seven days.
const LATER = new Date("2026-12-13T12:00:00Z");

const twoHours = episode({
  id: "2026-12-16-19:05",
  date: "2026-12-16",
  startTime: "19:05",
  endTime: "21:00",
  detailUrl: "https://www.br.de/radio/bayern2/programmkalender/ausstrahlung-4147000.html"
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
    "https://example.test",
    LATER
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
  assert.doesNotMatch(buildFeed([episode({ detailUrl: undefined })], "https://example.test", LATER), /<item>/);
});

test("lists an hour only half an hour after its recording has ended", () => {
  // Berlin is UTC+1: the first hour ends at 19:00 UTC, the second at 20:00.
  const count = (now: string) =>
    buildFeed([twoHours], "https://example.test", new Date(now)).match(/<item>/g)?.length ?? 0;

  assert.equal(count("2026-12-16T18:30:00Z"), 0);
  assert.equal(count("2026-12-16T19:29:59Z"), 0);
  assert.equal(count("2026-12-16T19:30:00Z"), 1);
  assert.equal(count("2026-12-16T20:30:00Z"), 2);
});

test("names when the next hour comes online", () => {
  assert.equal(
    nextPublication([twoHours], new Date("2026-12-16T19:00:00Z"))?.toISOString(),
    "2026-12-16T19:30:00.000Z"
  );
  assert.equal(
    nextPublication([twoHours], new Date("2026-12-16T19:30:00Z"))?.toISOString(),
    "2026-12-16T20:30:00.000Z"
  );
  assert.equal(nextPublication([twoHours], new Date("2026-12-16T20:30:00Z")), null);
});

test("lists only the last seven days", () => {
  const feed = (now: string) => buildFeed([episode({})], "https://example.test", new Date(now));

  // The test broadcast is on 12 December.
  assert.match(feed("2026-12-18T12:00:00Z"), /<item>/);
  assert.doesNotMatch(feed("2026-12-19T12:00:00Z"), /<item>/);
});
