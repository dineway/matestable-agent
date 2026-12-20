import { identityIconPaths, type IdentityIconName } from "../icons.js";

export function identityIcon(name: IdentityIconName) {
 const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
 for (const [key, value] of Object.entries({ width: "20", height: "20", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(key, value);
 const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", identityIconPaths[name]); svg.append(path); return svg;
}
