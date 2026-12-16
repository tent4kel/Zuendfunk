import * as cheerio from "cheerio";
import {
  addDays,
  berlinDate,
  getBerlinDateString,
  pad2
} from "./berlin-time.ts";
import { createStreamUrl } from "./stream.ts";
import type { Episode } from "./types";

const BR_BASE = "https://www.br.de";
const PROGRAMME_INDEX_URL =
  "https://www.br.de/radio/bayern2/service/programm/index.html";

const DAYS_TO_SCAN = 10;
const MAX_EPISODES = 9;
const REQUEST_TIMEOUT_MS = 12_000;

// Zündfunk airs once daily around 19:04–19:05 Berlin time. There is
// nothing new to discover before that, so the cache only needs to
// refresh once per day, shortly after broadcast start.
const DAILY_REFRESH_TIME = "20:00";

function absoluteUrl(value?: string | null): string | undefined {
  if (!value) return undefined;

  try {
    return new URL(value, BR_BASE).toString();
  } catch {
    return undefined;
  }
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

class BrError extends Error {
  readonly status: number;

  constructor(status: number, url: string) {
    super(`BR returned ${status} for ${url}`);
    this.status = status;
  }
}

// Not cached by default: /api/episodes is cached as a whole by the CDN. A
// second cache underneath would feed outdated pages into that daily refresh.
async function fetchHtml(url: string, revalidate?: number): Promise<string> {
  const response = await fetch(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "de-DE,de;q=0.9,en;q=0.7",
      "User-Agent":
        "Mozilla/5.0 (compatible; ZuendfunkDirekt/1.0; +https://zuendfunk.vercel.app)"
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...(revalidate ? { next: { revalidate } } : { cache: "no-store" as const })
  });

  if (!response.ok) {
    throw new BrError(response.status, url);
  }

  return response.text();
}

export function secondsUntilNextRefresh(now = new Date()): number {
  const today = getBerlinDateString(now);
  let refreshAt = berlinDate(today, DAILY_REFRESH_TIME);

  if (refreshAt.getTime() <= now.getTime()) {
    refreshAt = berlinDate(addDays(today, 1), DAILY_REFRESH_TIME);
  }

  return Math.max(
    60,
    Math.round((refreshAt.getTime() - now.getTime()) / 1000)
  );
}

async function discoverCalendarUrls(): Promise<Map<string, string>> {
  const $ = cheerio.load(await fetchHtml(PROGRAMME_INDEX_URL));
  const calendars = new Map<string, string>();

  // The URLs contain a hash, so they have to be read from the index page.
  $('a[href*="programmfahne102"][href*="_date-"]').each((_, element) => {
    const href = $(element).attr("href");
    const date = href?.match(/_date-(\d{4}-\d{2}-\d{2})_/)?.[1];
    const url = absoluteUrl(href);

    if (date && url) calendars.set(date, url);
  });

  return calendars;
}

async function discoverBroadcastUrls(calendarUrl: string): Promise<string[]> {
  const $ = cheerio.load(await fetchHtml(calendarUrl));

  return $('a[href*="ausstrahlung-"]')
    .toArray()
    .filter((element) => /Zündfunk/i.test($(element).text()))
    .map((element) => absoluteUrl($(element).attr("href")))
    .filter((url) => url !== undefined);
}

function extractTitle($: cheerio.CheerioAPI): string {
  // The first paragraph holds one title part per line, followed by
  // boilerplate. A second paragraph, if any, is the long description.
  const copy = $("p.copytext").first().clone();
  copy.find("br").replaceWith("\n");

  const title = copy
    .text()
    .split("\n")
    .map(normalizeText)
    .filter(
      (line) =>
        line &&
        !/^Diese Sendung\b|ARD Sounds|bayern2\.de\/zuendfunk|als Podcast verfügbar/i.test(line) &&
        // Schedule entries such as "20.00 Nachrichten, Wetter"
        !/^\d{1,2}[.:]\d{2}\s/.test(line)
    )
    .reduce(
      (joined, line) =>
        joined ? `${joined}${/[.:?!]$/.test(joined) ? "" : ":"} ${line}` : line,
      ""
    )
    .replace(/^(?:Bayern\s*2\s+)?Zündfunk(?![\p{L}\p{N}-])\s*[:|–—-]?\s*/iu, "");

  return title || "Zündfunk";
}

function extractDescription($: cheerio.CheerioAPI): string | undefined {
  const text = normalizeText($("p.copytext").eq(1).text());
  return text || undefined;
}

/** Parses a BR broadcast page ("ausstrahlung-….html"). */
export function parseBroadcastPage(
  html: string,
  detailUrl: string
): Episode | null {
  const $ = cheerio.load(html);

  // "Freitag, 04.12.2026 19:04 bis 21:00 Uhr"
  const match = normalizeText($(".bcast_date").first().text()).match(
    /(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2})[:.](\d{2})\s+bis\s+(\d{1,2})[:.](\d{2})/
  );
  if (!match) return null;

  const [, day, month, year, startHour, startMinute, endHour, endMinute] = match;
  const date = `${year}-${pad2(month)}-${pad2(day)}`;
  const startTime = `${pad2(startHour)}:${startMinute}`;
  const endTime = `${pad2(endHour)}:${endMinute}`;

  const presenters = normalizeText(
    $(".bcast_headline .bcast_subtitle").first().text()
  ).match(/^(?:Mit|Moderation:?)\s+(.+)$/i)?.[1];

  return {
    id: `${date}-${startTime}`,
    date,
    startTime,
    endTime,
    title: extractTitle($),
    presenters,
    description: extractDescription($),
    detailUrl,
    imageUrl: absoluteUrl($('meta[property="og:image"]').attr("content")),
    streamUrl: createStreamUrl(date, startTime, endTime),
    hasAired: berlinDate(date, startTime).getTime() <= Date.now()
  };
}

const BROADCAST_ID = /ausstrahlung-(\d+)\.html/;

/** BR's ID of a broadcast, from its page URL. */
export function broadcastId(detailUrl?: string): string | undefined {
  return detailUrl?.match(BROADCAST_ID)?.[1];
}

/**
 * One broadcast by BR's ID, or null if BR has no such page (any more: pages
 * are removed some days after the broadcast). Pages are cached for an hour.
 */
export async function getBroadcast(id: string): Promise<Episode | null> {
  const url = `${BR_BASE}/radio/bayern2/programmkalender/ausstrahlung-${id}.html`;

  try {
    return parseBroadcastPage(await fetchHtml(url, 3600), url);
  } catch (error) {
    if (error instanceof BrError && (error.status === 404 || error.status === 410)) return null;
    throw error;
  }
}

/**
 * Returns the latest aired episodes. `complete` is false if any BR page
 * could not be fetched, so that callers do not cache a partial list for long.
 */
export async function getEpisodes(): Promise<{
  episodes: Episode[];
  complete: boolean;
}> {
  let complete = true;

  const today = getBerlinDateString();
  const dates = Array.from({ length: DAYS_TO_SCAN }, (_, index) =>
    addDays(today, -index)
  );

  const calendars = await discoverCalendarUrls();
  const calendarUrls = dates
    .map((date) => calendars.get(date))
    .filter((url) => url !== undefined);

  const broadcastUrls = await Promise.all(
    calendarUrls.map(async (url) => {
      try {
        return await discoverBroadcastUrls(url);
      } catch (error) {
        console.warn(`Could not read BR calendar ${url}:`, error);
        complete = false;
        return [];
      }
    })
  );

  // Each calendar page also shows the neighbouring days, hence the Set.
  const parsed = await Promise.all(
    [...new Set(broadcastUrls.flat())].map(async (url) => {
      try {
        const episode = parseBroadcastPage(await fetchHtml(url), url);
        if (!episode) console.warn(`No broadcast date/time found on ${url}`);
        return episode;
      } catch (error) {
        console.warn(`Could not read Zündfunk broadcast ${url}:`, error);
        complete = false;
        return null;
      }
    })
  );

  const episodes = parsed
    .filter((episode) => episode !== null)
    .filter((episode) => episode.hasAired && dates.includes(episode.date))
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, MAX_EPISODES);

  if (episodes.length === 0) {
    throw new Error("No Zündfunk episodes found; has the BR markup changed?");
  }

  return { episodes, complete };
}
