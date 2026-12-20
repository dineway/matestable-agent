import { wellFormedPrefix } from '../text/unicode.js';

export function parseJson(value, fallback = null) {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function plainText(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const parsed = parseJson(value);
    return parsed ? plainText(parsed) : value.replace(/<[^>]*>/g, '').trim();
  }
  if (Array.isArray(value)) return value.map(plainText).filter(Boolean).join('\n');
  if (value.children) return value.children.map((child) => child.text ?? '').join('');
  return value.text ?? '';
}

export function mediaSource(value, origin = 'https://matestable.com') {
  const image = parseJson(value, value);
  if (!image || typeof image !== 'object') return null;
  if (
    typeof image.src === 'string' &&
    /^(https:\/\/|\/(?!\/))/.test(image.src) &&
    !/[\\\u0000-\u0020]/.test(image.src)
  )
    return new URL(image.src, origin).href;
  const key = image.meta?.storageKey;
  if (
    typeof key !== 'string' ||
    !key.split('/').every((part) => part && part !== '.' && part !== '..' && /^[\w.-]+$/.test(part))
  )
    return null;
  return `${origin}/_dineway/api/media/file/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export function numericPrice(raw, currency = 'AUD') {
  if (!currency) return null;
  const maximum = currency === 'AUD' ? 10000 : 100000000;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 && raw <= maximum ? raw : null;
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  const symbols = { AUD: 'AUD|A\\$|\\$', SGD: 'SGD|S\\$|\\$', NZD: 'NZD|NZ\\$|\\$',
    JPY: 'JPY|¥|￥', IDR: 'IDR|Rp', THB: 'THB|฿' };
  const prefix = symbols[currency] ?? (/^[A-Z]{3}$/.test(currency) ? currency : null);
  if (!prefix || !new RegExp(`^(?:(?:${prefix})\\s*)?\\d{1,${currency === 'AUD' ? 4 : 8}}(?:\\.\\d{1,2})?(?:\\s*${currency})?$`, 'i').test(clean)) return null;
  const value = Number(clean.replace(new RegExp(`${prefix}|\\s`, 'gi'), ''));
  return value > 0 && value <= maximum ? value : null;
}

export function normalizeMenu(raw, currency = 'AUD') {
  const parsed = parseJson(raw, {});
  const categories = Array.isArray(parsed) ? parsed : (parsed?.categories ?? []);
  let invalidPrices = 0;
  let itemCount = 0;
  const menu = categories
    .filter((cat) => cat && typeof cat === 'object')
    .map((cat) => ({
      name: String(cat.name ?? cat.category ?? 'Menu'),
      items: (Array.isArray(cat.items) ? cat.items : [])
        .filter((item) => item && typeof item === 'object' && item.name)
        .map((item) => {
          itemCount++;
          const rawPrice = typeof item.price === 'object' ? item.price?.normal : item.price;
          const amount = numericPrice(rawPrice, currency);
          // A valid dish name can be one or two characters (茶, 饺子, Pho).
          // Flag missing lexical content, not a language-dependent length.
          const suspiciousName = !/\p{L}/u.test(String(item.name).trim());
          if ((rawPrice != null && rawPrice !== '' && amount == null) || suspiciousName)
            invalidPrices++;
          return {
            name: String(item.name),
            description: String(item.description ?? ''),
            amount: suspiciousName ? null : amount,
            currency,
            rawPrice: rawPrice == null ? null : String(rawPrice),
            quality:
              suspiciousName || (rawPrice && amount == null)
                ? 'NEEDS_REVIEW'
                : amount == null
                  ? 'PRICE_UNKNOWN'
                  : 'ARCHIVED_PRICE',
          };
        }),
    }))
    .filter((cat) => cat.items.length);
  return { categories: menu, itemCount, invalidPrices };
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const clockMinutes = (text, inherited) => {
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(text.trim());
  if (!match) return null;
  const suffix = (match[3] ?? inherited)?.toUpperCase();
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (minute > 59 || !suffix || hour < 1 || hour > 12) return null;
  hour = (hour % 12) + (suffix === 'PM' ? 12 : 0);
  return hour * 60 + minute;
};

export function parseHours(raw) {
  if (typeof raw !== 'string')
    return { raw: raw ? JSON.stringify(raw) : '', days: {}, reliable: false };
  const days = {};
  for (const original of raw.split('\n')) {
    const line = original.replace(/[\u2000-\u200b\u202f\u00a0]/g, ' ');
    const match = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday):\s*(.*)$/i.exec(
      line,
    );
    if (!match) continue;
    const day = DAYS.find((d) => d.toLowerCase() === match[1].toLowerCase());
    if (/^closed$/i.test(match[2])) {
      days[day] = [];
      continue;
    }
    if (/^open 24 hours$/i.test(match[2])) {
      days[day] = [[0, 1440]];
      continue;
    }
    const ranges = [];
    for (const part of match[2].split(',')) {
      const ends = part.split(/\s*[–—-]\s*/);
      if (ends.length !== 2) {
        ranges.length = 0;
        break;
      }
      const suffix = /\b(AM|PM)\b/i.exec(ends[1])?.[1];
      const start = clockMinutes(ends[0], suffix);
      const end = clockMinutes(ends[1]);
      if (start == null || end == null || start === end) {
        ranges.length = 0;
        break;
      }
      ranges.push([start, end > start ? end : end + 1440]);
    }
    if (ranges.length) days[day] = ranges;
  }
  return { raw, days, reliable: Object.keys(days).length === 7 };
}

export function openingAt(hours, dateLocal, timeLocal) {
  if (
    !dateLocal ||
    !timeLocal ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateLocal) ||
    !/^\d{2}:\d{2}$/.test(timeLocal)
  )
    return 'UNKNOWN';
  const date = new Date(`${dateLocal}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateLocal)
    return 'UNKNOWN';
  const [h, m] = timeLocal.split(':').map(Number);
  if (h > 23 || m > 59) return 'UNKNOWN';
  const at = h * 60 + m;
  const index = (date.getUTCDay() + 6) % 7;
  const current = hours?.days?.[DAYS[index]];
  const previous = hours?.days?.[DAYS[(index + 6) % 7]];
  if (previous?.some(([a, b]) => b > 1440 && at + 1440 >= a && at + 1440 < b))
    return 'OPEN_IN_ARCHIVE';
  if (current?.some(([a, b]) => at >= a && at < b)) return 'OPEN_IN_ARCHIVE';
  return current && previous ? 'CLOSED_IN_ARCHIVE' : 'UNKNOWN';
}

export function publicVenue(venue) {
  const fields = ['id', 'slug', 'city', 'name', 'suburb', 'address', 'cuisine',
    'latitude', 'longitude', 'priceLabel', 'hours', 'menu', 'description',
    'highlights', 'image', 'gallery', 'website', 'bookingUrl', 'phone',
    'jobs', 'sections', 'differentiators', 'quality'];
  return {
    ...Object.fromEntries(fields.filter(key => Object.hasOwn(venue, key)).map(key => [key, venue[key]])),
    evidenceCount: venue.evidence?.length ?? 0,
    source: {
      url: venue.provenance?.sourceUrl ?? null,
      snapshotAt: venue.provenance?.snapshotAt ?? null,
      descriptionVerifiedAt: venue.provenance?.descriptionVerifiedAt ?? null,
      datasetVersion: venue.provenance?.datasetVersion ?? null,
    },
  };
}

export function publicEvidence(record) {
  return {
    id: record.id,
    sourceType: record.sourceType,
    text: wellFormedPrefix(record.text ?? '', 900),
    author: record.author ?? null,
    publishedAt: record.publishedAt ?? null,
    sourceUrl: record.sourceUrl ?? null,
    scope: record.scope ?? 'ARCHIVED_CONSUMER_ACCOUNT',
  };
}

export function venueCard(venue) {
  return {
    id: venue.id,
    slug: venue.slug,
    name: venue.name,
    suburb: venue.suburb,
    cuisine: venue.cuisine,
    image: venue.image,
    priceLabel: venue.priceLabel,
    description: venue.description,
    sourceUrl: venue.provenance.sourceUrl,
    snapshotAt: venue.provenance.snapshotAt,
    jobs: venue.jobs.slice(0, 3),
    evidenceCount: venue.evidence.length,
  };
}
