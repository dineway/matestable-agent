export const PLAYGROUND_PROTOCOL = "matie-playground/1";
export const ownerPanels = ["chat","taste","character","world","data"] as const;
export type OwnerPanel = (typeof ownerPanels)[number];

export const ownerSettings = {
 character: { label: "Character", icon: "character", href: "/profile/matie/settings/?section=name" },
 taste: { label: "Taste", icon: "guide", href: "/profile/matie/memory/" },
 world: { label: "World settings", icon: "recommendation", href: "/profile/matie/settings/?section=playground" },
 data: { label: "Data & portability", icon: "download", href: "/profile/matie/data/" },
} as const satisfies Record<Exclude<OwnerPanel, "chat">, { label: string; icon: string; href: string }>;

// The official account can manage a roster. An independent Site edits one avatar.
export function characterTabs(personal = false) {
 return [
  [personal ? "identity" : "name", "Profile"],
  ["avatar", personal ? "Avatar" : "My Matie"],
  ["personality", "Personality"],
  ["writing", "Writing"],
 ] as const;
}

export function isOwnerPanel(value: unknown): value is OwnerPanel {
 return typeof value === "string" && ownerPanels.some(panel => panel === value);
}
export interface PlaygroundConnection { url: string | null; savedUrl?: string | null; version: string }
export interface PlaygroundIdentity {
	name: string; owner: string; slug: string; cityNumber?: string | null;
	image: { src: string; alt: string; width?: number; height?: number; spriteVersionNumber?: 1 | 2 } | null;
	shareHref: string | null;
}
export interface PlaygroundExtension {
	public: Record<string, unknown>; private?: Record<string, unknown>; version: number;
}

/** Official content links belong to Matestable; theme extension values stay owner-defined. */
export function officialPlaygroundLinks(value: unknown, origin: string): unknown {
 if (Array.isArray(value)) return value.map(item => officialPlaygroundLinks(item, origin));
 if (!value || typeof value !== "object") return value;
 return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
  ["src", "href", "shareHref", "venueHref"].includes(key) && typeof item === "string" && item.startsWith("/")
   ? new URL(item, origin).href : officialPlaygroundLinks(item, origin),
 ]));
}
