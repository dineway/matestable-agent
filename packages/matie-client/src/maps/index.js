export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';
// Positron combines Latin and local-script names by default. Prefer English,
// with a romanised place name when no English name exists, on every map.
export function englishMapStyle(_previous, next) {
  const usesPlaceName = value => Array.isArray(value) && (
    (['get', 'has'].includes(value[0]) && /^name(?:_|:|$)/.test(value[1] ?? '')) ||
    value.some(usesPlaceName));
  return { ...next, layers: next.layers.map(layer => usesPlaceName(layer.layout?.['text-field'])
    ? { ...layer, layout: { ...layer.layout, 'text-field':
      ['coalesce', ['get', 'name_en'], ['get', 'name:en'], ['get', 'name:latin'], ''] } }
    : layer) };
}
export { loadMapRuntime } from './vite.ts';
export const reducedMapMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const node = (tag, cls = '', text = '') => {
  const element = document.createElement(tag); element.className = cls; element.textContent = text;
  return element;
};
export function mapButtons(host, labels, handlers) {
  const controls = node('div', 'mate-map-controls');
  ['+', '−', '↗'].forEach((text, index) => {
    const button = node('button', '', text); button.type = 'button';
    button.setAttribute('aria-label', labels[index]); button.title = labels[index];
    button.addEventListener('click', handlers[index]); controls.append(button);
  });
  host.append(controls); return controls;
}
