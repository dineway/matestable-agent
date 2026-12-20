import type { ChatReadingPosition } from "@matestable/matie-contracts/chat";

type Point = NonNullable<ChatReadingPosition["anchor"]>;
const paragraphs = (message: HTMLElement) => {
	const blocks = Array.from(message.querySelectorAll<HTMLElement>("p,pre,h2,h3,li,blockquote"));
	return blocks.length ? blocks : [message];
};

export function captureChatReading(root: HTMLElement, selector: string, scroller: HTMLElement | Window) {
	const top = scroller instanceof HTMLElement ? scroller.getBoundingClientRect().top : 0;
	for (const message of root.querySelectorAll<HTMLElement>(selector)) {
		if (!message.id || message.getBoundingClientRect().bottom <= top) continue;
		const blocks = paragraphs(message);
		const index = blocks.findIndex(block => block.getBoundingClientRect().bottom > top);
		if (index === -1) continue;
		return { point: { messageId: message.id, paragraph: index }, offset: blocks[index].getBoundingClientRect().top - top };
	}
	return null;
}

export function restoreChatReading(root: HTMLElement, scroller: HTMLElement | Window, point: Point, offset = 8) {
	const message = root.querySelector<HTMLElement>(`#${CSS.escape(point.messageId)}`);
	if (!message) return false;
	const target = paragraphs(message)[point.paragraph] ?? message;
	const top = scroller instanceof HTMLElement ? scroller.getBoundingClientRect().top : 0;
	scroller.scrollBy({ top: target.getBoundingClientRect().top - top - offset, behavior: "instant" });
	return true;
}

export function syncChatReading(options: {
	root: HTMLElement;
	scroller: HTMLElement | Window;
	selector: string;
	signal: AbortSignal;
	load: () => Promise<ChatReadingPosition>;
	save: (position: ChatReadingPosition) => Promise<ChatReadingPosition>;
	restore: (point: Point) => void;
}) {
	const { root, scroller, selector, signal } = options;
	let position: ChatReadingPosition | undefined, pending: Point | undefined, working = false, intent = 0, timer: ReturnType<typeof setTimeout>;
	const markIntent = () => { intent = Date.now() + 1000; };
	const changed = (a: Point | null, b: Point) => a?.messageId !== b.messageId || a.paragraph !== b.paragraph;
	async function save() {
		if (!pending || !position || working) return;
		const anchor = pending; pending = undefined;
		if (!changed(position.anchor, anchor)) return;
		working = true;
		try { position = await options.save({ revision: position.revision, anchor }); }
		catch { /* The next scroll attempts to save again. */ }
		finally { working = false; if (pending && !signal.aborted) void save(); }
	}
	const ready = options.load().then(next => {
		if (signal.aborted) return;
		position = next;
		if (next.anchor && !intent) options.restore(next.anchor);
		void save();
	}).catch(() => { /* Older installations may still serve the transcript. */ });
	for (const type of ["wheel", "touchmove", "pointerdown"])
		root.addEventListener(type, markIntent, { passive: true, signal });
	root.addEventListener("keydown", event => {
		if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) markIntent();
	}, { signal });
	scroller.addEventListener("scroll", () => {
		if (intent < Date.now() || document.hidden) return;
		pending = captureChatReading(root, selector, scroller)?.point;
		clearTimeout(timer);
		timer = setTimeout(() => void save(), 240);
	}, { passive: true, signal });
	window.addEventListener("pagehide", () => { clearTimeout(timer); void save(); }, { signal });
	signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
	return ready;
}

export function observeReplyStarts(root: HTMLElement, signal: AbortSignal, seen: (id: string) => Promise<unknown>) {
	const observed = new WeakSet<HTMLElement>(), sent = new Set<string>();
	let frame = 0;
	const check = () => {
		frame = 0;
		if (document.hidden) return;
		for (const marker of root.querySelectorAll<HTMLElement>("[data-reply-start]")) {
			const id = marker.dataset.replyStart!;
			if (sent.has(id)) continue;
			const start = marker.querySelector("p,h2,h3,li,pre,blockquote") ?? marker;
			const { left, top, width, height } = start.getBoundingClientRect();
			if (!width || !height || top < 0 || top >= innerHeight) continue;
			const hit = document.elementFromPoint(left + Math.min(12, width / 2), top + Math.min(3, height / 2));
			if (!hit || !marker.contains(hit)) continue;
			sent.add(id);
			void seen(id).catch(() => sent.delete(id));
		}
	};
	const schedule = () => { if (!frame) frame = requestAnimationFrame(check); };
	const intersection = new IntersectionObserver(schedule);
	const observe = () => {
		for (const marker of root.querySelectorAll<HTMLElement>("[data-reply-start]")) {
			if (!observed.has(marker)) { observed.add(marker); intersection.observe(marker); }
		}
		schedule();
	};
	const changes = new MutationObserver(observe);
	changes.observe(root, { childList: true, subtree: true });
	document.addEventListener("visibilitychange", schedule, { signal });
	window.addEventListener("scroll", schedule, { capture: true, passive: true, signal });
	document.addEventListener("toggle", schedule, { capture: true, signal });
	signal.addEventListener("abort", () => {
		changes.disconnect();
		intersection.disconnect();
		cancelAnimationFrame(frame);
	}, { once: true });
	observe();
}
