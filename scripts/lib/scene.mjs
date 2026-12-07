/**
 * Picks today's header photo from the portfolio's photo set and prepares it for the banner.
 * The same place is chosen for the whole day (India time), and the next place the day after.
 */
import { fetchWithRetry } from './util.mjs';

export const BANNER_PHOTO = { width: 1500, height: 510 };

export function pickPlace(places, day) {
  if (!places.length) return null;
  const index = ((day % places.length) + places.length) % places.length;
  return { place: places[index], position: index + 1, total: places.length };
}

/** Downloads the place's day photo and returns a cropped JPEG as a data URI, or null on failure. */
export async function loadPhoto(place, portfolio) {
  try {
    const { default: sharp } = await import('sharp');
    const url = `https://raw.githubusercontent.com/${portfolio.repo}/${portfolio.branch}/${portfolio.publicDir}/${place.src}-1920.webp`;
    const response = await fetchWithRetry(url, { headers: { 'User-Agent': 'profile-readme-builder' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const input = Buffer.from(await response.arrayBuffer());
    const jpeg = await sharp(input)
      .resize(BANNER_PHOTO.width, BANNER_PHOTO.height, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 72, mozjpeg: true, progressive: true })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  } catch (error) {
    console.warn(`  Header photo unavailable (${error.message}); using the drawn landscape instead.`);
    return null;
  }
}
