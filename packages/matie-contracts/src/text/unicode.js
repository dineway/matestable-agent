// Bound provider-facing text by UTF-16 length without cutting an astral character in half.
export function wellFormedPrefix(value, limit) {
  const text = String(value);
  let end = Math.min(text.length, limit);
  if (end < text.length && end > 0) {
    const last = text.charCodeAt(end - 1);
    const next = text.charCodeAt(end);
    if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF)
      end--;
  }
  return text.slice(0, end);
}

export function hasLoneSurrogate(value) {
  if (typeof value === 'string') {
    for (const scalar of value) {
      const code = scalar.codePointAt(0);
      if (code >= 0xD800 && code <= 0xDFFF) return true;
    }
    return false;
  }
  if (Array.isArray(value)) return value.some(hasLoneSurrogate);
  if (value && typeof value === 'object')
    return Object.entries(value).some(([key, item]) =>
      hasLoneSurrogate(key) || hasLoneSurrogate(item));
  return false;
}
