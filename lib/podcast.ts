import { addDays, berlinDate, getBerlinDateString, pad2 } from "./berlin-time.ts";
import { broadcastId } from "./br.ts";
import { hourlyRecordings } from "./stream.ts";
import type { Episode } from "./types";

// The length of BR's one-hour recordings. The files served by /api/episode
// are slightly longer because of the artwork, which the feed need not know
// exactly: players use the value only to estimate download progress.
const RECORDING_BYTES = 57_123_067;
const RECORDING_SECONDS = 3600;

// BR publishes an hour's recording only after the hour has ended: on
// 2026-12-16 the 19:00 file appeared at 20:16. Until then its URL is a 404,
// which Apple may remember, so an hour is listed only after this margin.
const PUBLISH_DELAY_MS = 30 * 60_000;

// BR's own app offers seven days; the recordings are deleted after about
// nine or ten. Listing seven keeps every item playable.
const FEED_DAYS = 7;

// Apple caches artwork by URL, so changed images need a new version here.
const ARTWORK_VERSION = "v2";

/** Path of the square artwork of a broadcast, or of the show for "show". */
export function artworkPath(id: string): string {
  return `/api/artwork/${id}-${ARTWORK_VERSION}.jpg`;
}

export function episodeFileName(id: string, part: number): string {
  return part === 1 ? `${id}.m4a` : `${id}-${part}.m4a`;
}

/** When the recording of the given hour is expected to be online. */
function availableAt(date: string, hour: number): number {
  return berlinDate(date, `${pad2(hour)}:00`).getTime() + 3_600_000 + PUBLISH_DELAY_MS;
}

function recent(episodes: Episode[], now: Date): Episode[] {
  const oldest = addDays(getBerlinDateString(now), -(FEED_DAYS - 1));
  return episodes.filter((episode) => episode.date >= oldest);
}

/**
 * When the next hour of the given episodes becomes available, or null if
 * every hour already is: the feed should be rebuilt then.
 */
export function nextPublication(episodes: Episode[], now = new Date()): Date | null {
  const upcoming = recent(episodes, now)
    .flatMap((episode) => hourlyRecordings(episode.date, episode.startTime, episode.endTime))
    .map(({ date, hour }) => availableAt(date, hour))
    .filter((time) => time > now.getTime());

  return upcoming.length ? new Date(Math.min(...upcoming)) : null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(episode: Episode): string {
  const [year, month, day] = episode.date.split("-");
  return `${day}.${month}.${year}, ${episode.startTime}–${episode.endTime} Uhr`;
}

function items(episode: Episode, origin: string, now: Date): string[] {
  const id = broadcastId(episode.detailUrl);
  if (!id) return [];

  const parts = hourlyRecordings(episode.date, episode.startTime, episode.endTime);
  const start = berlinDate(episode.date, episode.startTime).getTime();

  return parts.flatMap(({ date, hour }, index) => {
    if (availableAt(date, hour) > now.getTime()) return [];

    const part = index + 1;
    const title = parts.length > 1
      ? `${episode.title} (Teil ${part}/${parts.length})`
      : episode.title;

    const description = [
      episode.description,
      episode.presenters && `Mit ${episode.presenters}.`,
      `Zündfunk vom ${formatTime(episode)}. Die Aufnahme beginnt um ${hour}:00 Uhr mit den Nachrichten.`
    ]
      .filter(Boolean)
      .join("\n\n");

    return `
<item>
  <title>${escapeXml(title)}</title>
  <description>${escapeXml(description)}</description>
  ${episode.detailUrl ? `<link>${escapeXml(episode.detailUrl)}</link>` : ""}
  <guid isPermaLink="false">zuendfunk-${id}-${part}</guid>
  <pubDate>${new Date(start + index * 3_600_000).toUTCString()}</pubDate>
  ${episode.presenters ? `<itunes:author>${escapeXml(episode.presenters)}</itunes:author>` : ""}
  <itunes:duration>${RECORDING_SECONDS}</itunes:duration>
  <itunes:episodeType>full</itunes:episodeType>
  <itunes:image href="${origin}${artworkPath(id)}"/>
  <enclosure url="${origin}/api/episode/${episodeFileName(id, part)}" type="audio/x-m4a" length="${RECORDING_BYTES}"/>
</item>`;
  });
}

/**
 * The podcast feed of the given episodes: those of the last seven days, and
 * of those only the hours whose recordings are online.
 */
export function buildFeed(episodes: Episode[], origin: string, now = new Date()): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
     xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"
     xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Zündfunk Direkt</title>
<link>${origin}</link>
<description>Die letzten Sendungen des Bayern 2 Zündfunk, direkt aus dem Archiv von BR.</description>
<language>de-DE</language>
<atom:link href="${origin}/feed.xml" rel="self" type="application/rss+xml"/>
<itunes:author>Bayern 2</itunes:author>
<itunes:image href="${origin}${artworkPath("show")}"/>
<itunes:category text="Music"/>
<itunes:explicit>false</itunes:explicit>
<itunes:type>episodic</itunes:type>
<itunes:block>Yes</itunes:block>
${recent(episodes, now).flatMap((episode) => items(episode, origin, now)).join("\n")}
</channel>
</rss>
`;
}
