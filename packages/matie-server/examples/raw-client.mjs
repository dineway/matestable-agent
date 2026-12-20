/** A Fetch-only example for an already authenticated host. No Matie SDK imports. */
export function createRawMatieClient({ baseUrl = '/api/personal', fetch: send = globalThis.fetch, headers: suppliedHeaders = () => ({}), maxResponseBytes = 2_000_000 } = {}) {
 const base = new URL(baseUrl.replace(/\/$/, '') + '/', globalThis.location?.href);
 if (base.username || base.password || base.search || base.hash || !['https:', 'http:'].includes(base.protocol)) throw new Error('Use an HTTP(S) API address without embedded credentials.');
 if (base.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) throw new Error('Use HTTPS outside local development.');
 if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1024) throw new Error('Choose a bounded response size.');
 const failure = (code, message, status = 0, turn) => Object.assign(new Error(message), { code, status, ...(turn ? { turn } : {}) });
 async function json(response) {
  if (!response.body) throw failure('MATIE_RESPONSE_INVALID', 'The response has no body.', response.status);
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', size = 0;
  try {
   for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength;
    if (size > maxResponseBytes) throw failure('MATIE_RESPONSE_TOO_LARGE', 'Use a smaller page or a larger explicit response limit.', response.status);
    text += decoder.decode(value, { stream: true });
   }
   return JSON.parse(text + decoder.decode());
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
 }
 async function open(path, { body, signal, accept = 'application/json' } = {}) {
  const url = new URL(path, base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || url.username || url.password || url.hash) throw failure('MATIE_ADDRESS_INVALID', 'Requests must stay within the configured API mount.');
  const headers = new Headers(await suppliedHeaders()); headers.set('Accept', accept); headers.set('Matie-API-Version', '1');
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await send(url, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
   headers, signal, credentials: 'same-origin', redirect: 'manual', cache: 'no-store' });
  if (!response.ok) {
   const data = response.headers.get('Content-Type')?.includes('application/json') ? await json(response) : null;
   if (!data) await response.body?.cancel();
   throw failure(typeof data?.error === 'string' ? data.error : 'MATIE_ACCESS_REQUIRED', typeof data?.message === 'string' ? data.message : 'Sign in through the configured host, then check saved state before retrying.', response.status);
  }
  if (response.headers.get('Matie-API-Version') !== '1' || !response.headers.get('Content-Type')?.includes(accept)) {
   await response.body?.cancel(); throw failure('MATIE_PROTOCOL_INVALID', 'The host returned an unsupported API response.', response.status);
  }
  return response;
 }
 async function request(path, body, signal) { return json(await open(path, { body, signal })); }
 async function chat(input, { signal, onEvent = () => {} } = {}) {
  if (!input.requestId || !input.chatId) throw failure('MATIE_MESSAGE_ID_REQUIRED', 'Keep explicit request and conversation IDs for recovery.');
  const response = await open('chat', { body: input, signal, accept: 'text/event-stream' });
  if (!response.body) throw failure('MATIE_STREAM_INTERRUPTED', 'Reload the saved conversation before retrying.');
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '', terminal, saved;
  function consume(frame) {
   const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n');
   if (!data) return;
   const event = JSON.parse(data);
   if (!event || typeof event.type !== 'string') throw failure('MATIE_EVENT_INVALID', 'The response contained an invalid event.');
   if (terminal) throw failure('MATIE_EVENT_INVALID', 'The response continued after its terminal event.');
   if (event.type === 'saved' || event.type === 'done') {
    if (event.turn?.id !== input.requestId || event.turn?.chat_id !== input.chatId || typeof event.turn.reply !== 'string') throw failure('MATIE_EVENT_INVALID', 'The response belongs to another message.');
    saved = event.turn; if (event.type === 'done') terminal = event.turn;
   } else if (event.type === 'error') throw failure('MATIE_STREAM_INTERRUPTED', event.message || 'Reload to check the saved message.', 0, saved);
   onEvent(event);
  }
  try {
   for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary;
    while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
     const frame = buffer.slice(0, boundary.index); buffer = buffer.slice(boundary.index + boundary[0].length);
     if (new TextEncoder().encode(frame).byteLength > maxResponseBytes) throw failure('MATIE_EVENT_TOO_LARGE', 'This stream event exceeds the chosen response limit.');
     consume(frame);
    }
    if (new TextEncoder().encode(buffer).byteLength > maxResponseBytes) throw failure('MATIE_EVENT_TOO_LARGE', 'This stream event exceeds the chosen response limit.');
   }
   buffer += decoder.decode();
   if (buffer.trim() || !terminal) throw failure('MATIE_STREAM_INTERRUPTED', 'The stream ended before a complete terminal frame. Reload saved state before retrying.', 0, saved);
   if (terminal.status !== 'completed') throw failure(terminal.error_code || 'MATIE_REPLY_INCOMPLETE', terminal.error_message || 'This saved reply did not complete.', 0, terminal);
   return terminal;
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
 }
 return { request, chat,
  document: (cabinet = 'flavour', signal) => request(`taste/document?cabinet=${encodeURIComponent(cabinet)}`, undefined, signal),
  saveField: (change, signal) => request('taste/field', change, signal),
  conversation: (id, signal) => request(`chat?id=${encodeURIComponent(id)}`, undefined, signal),
  stop: (id, signal) => request('chat/stop', { id }, signal),
 };
}
