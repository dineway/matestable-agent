import { avatarStyle, matieAvatar, DEFAULT_MATIE_AVATAR, type AvatarState } from "@matestable/matie-contracts/avatar";
export function createMatieAvatar(value?: unknown, size = 32, state: AvatarState = "idle") {
	const avatar = matieAvatar(value), element = document.createElement("span");
	element.className = "matie-mascot"; element.dataset.matieAvatar = ""; element.dataset.state = state; element.setAttribute("aria-hidden", "true");
	if (avatar.spriteVersionNumber) element.dataset.sprite = String(avatar.spriteVersionNumber);
	element.style.width = `${size}px`; element.style.height = `${size}px`;
	for (const [key, value] of Object.entries(avatarStyle(avatar, state))) element.style.setProperty(key, value);
	const image = document.createElement("img"); image.src = avatar.src; image.alt = ""; image.loading = "lazy"; element.append(image);
	return element;
}
let observing = false;
export function observeMatieAvatars() {
	if (observing) return; observing = true;
	const seen = new WeakSet<Element>(), visible = new Map<Element, boolean>();
	const pause = (element: Element) => element.toggleAttribute("data-paused", document.hidden || !visible.get(element));
	const observer = new IntersectionObserver(entries => entries.forEach(entry => { visible.set(entry.target, entry.isIntersecting); pause(entry.target); }), { rootMargin: "40px" });
	const avatars = (root: ParentNode) => [...(root instanceof Element && root.matches("[data-matie-avatar]") ? [root] : []), ...root.querySelectorAll<HTMLElement>("[data-matie-avatar]")];
	const scan = (root: ParentNode) => avatars(root).forEach(element => {
		if (seen.has(element)) return; seen.add(element); observer.observe(element);
		const image = element.querySelector("img"); if (!image) return;
		const fallback = () => {
			if (image.getAttribute("src") === DEFAULT_MATIE_AVATAR.src) return;
			image.src = DEFAULT_MATIE_AVATAR.src; (element as HTMLElement).dataset.sprite = "1"; (element as HTMLElement).dataset.state = "idle";
			for (const [key, value] of Object.entries(avatarStyle())) (element as HTMLElement).style.setProperty(key, value);
		};
		image.addEventListener("error", fallback); if (image.complete && !image.naturalWidth) fallback();
	});
	scan(document);
	const changes = new MutationObserver(records => { for (const record of records) {
		for (const node of record.removedNodes) if (node instanceof Element && !node.isConnected) for (const element of avatars(node)) { observer.unobserve(element); visible.delete(element); seen.delete(element); }
		for (const node of record.addedNodes) if (node instanceof Element) scan(node);
	} });
	changes.observe(document.body, { childList: true, subtree: true });
	const visibility = () => { for (const element of visible.keys()) pause(element); };
	document.addEventListener("visibilitychange", visibility);
	const cleanup = (event: PageTransitionEvent) => {
		// A cached page resumes with the same DOM and observers when the user goes back.
		if (event.persisted) return;
		observing = false; observer.disconnect(); changes.disconnect(); visible.clear(); document.removeEventListener("visibilitychange", visibility);
		window.removeEventListener("pagehide", cleanup);
	};
	window.addEventListener("pagehide", cleanup);
}
