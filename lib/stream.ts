import { addDays, berlinOffset, pad2 } from "./berlin-time.ts";

const STREAM_BASE = "https://mcdn.hf-nh.br.de/br/hf/7t/b2";

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * BR archives the station in one-hour recordings that start on the hour.
 * Returns every recording the show touches.
 */
export function hourlyRecordings(
  date: string,
  startTime: string,
  endTime: string
): { date: string; hour: number }[] {
  const start = toMinutes(startTime);
  let end = toMinutes(endTime);
  if (end <= start) end += 24 * 60;

  const recordings: { date: string; hour: number }[] = [];

  for (let hour = Math.floor(start / 60); hour * 60 < end; hour += 1) {
    recordings.push({ date: addDays(date, Math.floor(hour / 24)), hour: hour % 24 });
  }

  return recordings;
}

/** The playlist of every recording the show touches. */
export function hourlyPlaylistUrls(
  date: string,
  startTime: string,
  endTime: string
): string[] {
  return hourlyRecordings(date, startTime, endTime).map(
    ({ date: day, hour }) => `${recordingUrl(day, hour)}/index-a1.m3u8`
  );
}

/** The MP4 file of the one-hour recording that starts at `hour` on `date`. */
export function recordingUrl(date: string, hour: number): string {
  const stamp = `${date.replaceAll("-", "")}T${pad2(hour)}0000${berlinOffset(date)}`;
  return `${STREAM_BASE}/b2_${stamp}.mp4`;
}

/** Playlist for the whole show; longer shows go through /api/stream. */
export function createStreamUrl(
  date: string,
  startTime: string,
  endTime: string
): string {
  const urls = hourlyPlaylistUrls(date, startTime, endTime);
  if (urls.length === 1) return urls[0];

  const query = new URLSearchParams({ date, start: startTime, end: endTime });
  return `/api/stream?${query}`;
}

// BR's recordings end in a stub segment of about 0.04 seconds whose last audio
// frame cannot be decoded. Players abort there instead of moving on.
const MIN_FINAL_SEGMENT_SECONDS = 1;

/** Joins media playlists into one continuous playlist. */
export function joinPlaylists(parts: { url: string; text: string }[]): string {
  let targetDuration = 0;

  const sections = parts.map(({ url, text }) => {
    const segments: { duration: number; lines: string }[] = [];
    let info = "";

    for (const line of text.split(/\r?\n/).map((value) => value.trim())) {
      if (line.startsWith("#EXT-X-TARGETDURATION:")) {
        targetDuration = Math.max(targetDuration, Number(line.split(":")[1]));
      } else if (line.startsWith("#EXTINF:")) {
        info = line;
      } else if (line && !line.startsWith("#")) {
        segments.push({
          duration: parseFloat(info.slice("#EXTINF:".length)),
          lines: `${info}\n${new URL(line, url)}`
        });
      }
    }

    const last = segments.at(-1);
    if (last && last.duration < MIN_FINAL_SEGMENT_SECONDS) segments.pop();

    return segments.map((segment) => segment.lines).join("\n");
  });

  return [
    "#EXTM3U",
    "#EXT-X-VERSION:4",
    `#EXT-X-TARGETDURATION:${targetDuration}`,
    "#EXT-X-MEDIA-SEQUENCE:1",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    sections.join("\n#EXT-X-DISCONTINUITY\n"),
    "#EXT-X-ENDLIST",
    ""
  ].join("\n");
}
