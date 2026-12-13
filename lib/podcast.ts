import { berlinDate } from "./berlin-time.ts";
import { broadcastId } from "./br.ts";
import { hourlyRecordings } from "./stream.ts";
import type { Episode } from "./types";

// The length of BR's one-hour recordings. The files served by /api/episode
// are slightly longer because of the artwork, which the feed need not know
// exactly: players use the value only to estimate download progress.
const RECORDING_BYTES = 57_123_067;
const RECORDING_SECONDS = 3600;

// Apple caches artwork by URL, so changed images need a new version here.
const ARTWORK_VERSION = "v2";

/** Path of the square artwork of a broadcast, or of the show for "show". */
export function artworkPath(id: string): string {
  return `/api/artwork/${id}-${ARTWORK_VERSION}.jpg`;
}

export function episodeFileName(id: string, part: number): string {
  return part === 1 ? `${id}.m4a` : `${id}-${part}.m4a`;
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

function items(episode: Episode, origin: string): string[] {
  const id = broadcastId(episode.detailUrl);
  if (!id) return [];

  const parts = hourlyRecordings(episode.date, episode.startTime, episode.endTime);
  const start = berlinDate(episode.date, episode.startTime).getTime();

  return parts.map(({ hour }, index) => {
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

/** The podcast feed of the given episodes. */
export function buildFeed(episodes: Episode[], origin: string): string {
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
${episodes.flatMap((episode) => items(episode, origin)).join("\n")}
</channel>
</rss>
`;
}
