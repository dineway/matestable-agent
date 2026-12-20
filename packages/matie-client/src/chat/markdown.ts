import * as smd from "streaming-markdown";

export function safeChatUrl(value: string, base = "https://matestable.com") {
	const text = value.trim();
	if (!text || /[\u0000-\u0020\u007f\\]/.test(text) || text.startsWith("//")) return null;
	if (!/^(https?:\/\/|\/|\.\.?\/|#)/i.test(text)) return null;
	try { const url = new URL(text, base); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url : null; }
	catch { return null; }
}

export function markdownParser(element: HTMLElement, linkHref = (value: string) => value) {
	const renderer = smd.default_renderer(element);
	renderer.set_attr = (data, type, value) => {
		const node = data.nodes[data.index];
		if (type === smd.Attr.Src) return;
		if (type === smd.Attr.Href) {
			const url = safeChatUrl(linkHref(value), window.location.origin);
			if (!url || node.tagName !== "A") return;
			node.setAttribute("href", url.href);
			if (url.origin !== window.location.origin) { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener noreferrer"); }
			return;
		}
		smd.default_set_attr(data, type, value);
	};
	return smd.parser(renderer);
}

export function createReplyRenderer(element: HTMLElement, onProgress: () => void, onDone: () => void, animate: boolean, linkHref?: (value: string) => string) {
	const parser = markdownParser(element, linkHref), motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
	let received = "", pending = "", finishing = false, closed = false, frame = 0, budget = 0;
	function write(text: string) { if (text) { smd.parser_write(parser, text); onProgress(); } }
	function close() { if (closed) return; closed = true; cancelAnimationFrame(frame); smd.parser_end(parser); onProgress(); motion?.removeEventListener("change", motionChanged); onDone(); }
	function flush() { write(pending); pending = ""; if (finishing) close(); }
	function motionChanged() { if (motion?.matches) flush(); }
	motion?.addEventListener("change", motionChanged);
	function tick() {
		frame = 0;
		if (closed) return;
		if (!animate || motion?.matches || document.hidden) { flush(); return; }
		budget += Math.min(32, Math.max(2, pending.length / 20));
		let end = 0;
		while (pending) {
			// CJK has no spaces between words. Release one complete code point there.
			const match = /^(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|\s*\S+\s+)/u.exec(pending);
			end = match?.[0].length ?? (finishing ? pending.length : 0);
			if (!end || end > budget) break;
			write(pending.slice(0, end)); pending = pending.slice(end); budget -= end;
		}
		if (finishing && !pending) close();
		else if (end > 0) frame = requestAnimationFrame(tick);
	}
	function schedule() { if (!frame && !closed) frame = requestAnimationFrame(tick); }
	return {
		update(text: string) {
			if (closed || !text.startsWith(received)) return;
			pending += text.slice(received.length); received = text;
			if (!animate || motion?.matches) flush(); else schedule();
		},
		finish(immediate = false) { finishing = true; if (immediate || !animate || motion?.matches) flush(); else schedule(); },
		destroy() { closed = true; cancelAnimationFrame(frame); motion?.removeEventListener("change", motionChanged); },
	};
}
