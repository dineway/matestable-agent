export { MatieClientError as PersonalRequestError } from "../http.ts";
export const personalError = (error: unknown) => error instanceof Error ? error.message : "This request could not finish. Try again.";
export function downloadPersonalData(value: unknown, name: string) {
	const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" })), link = document.createElement("a");
	link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
