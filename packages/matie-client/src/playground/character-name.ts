const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function characterLetters(name: string) {
 return Array.from(graphemes.segment(name), ({ segment }, index) => ({
  text: segment, delay: `${160 + Math.min(index, 16) * 38}ms`,
 }));
}

export function updateCharacterName(element: HTMLElement, name: string) {
 if (element.textContent === name) return;
 if (!element.classList.contains("pendant-name")) { element.textContent = name; return; }
 const letters = characterLetters(name);
 element.setAttribute("aria-label", name);
 element.style.setProperty("--name-length", String(Math.max(5, letters.length)));
 element.replaceChildren(...letters.map(letter => {
  const span = document.createElement("span");
  span.setAttribute("aria-hidden", "true");
  span.style.animationDelay = letter.delay;
  span.textContent = letter.text;
  return span;
 }));
}
