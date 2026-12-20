import { createHash } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { bagCost, TRAVEL_BUDGETS, TRAVEL_RULES } from "@matestable/matie-contracts/travel/catalog";
import { PersonalGame } from "./game.ts";
import { personalGameSources } from "./game-sources.ts";
import { personalTasteOwner } from "./taste-store.ts";
import type { PersonalDatabase } from "./database.ts";
import type { MatestableContentClient } from "../content/client.ts";

const interval = 60_000;
const zones = z.string().max(80).refine(zone => {
 try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
});
export const travelScheduleSchema = z.object({
 enabled: z.boolean(),
 game: z.enum(["personal", "official"]),
 maxCoins: z.number().int().min(1).max(1_000_000),
 timeZone: zones,
 hour: z.number().int().min(0).max(23),
 minute: z.number().int().min(0).max(59),
 days: z.array(z.enum(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"])).min(1).max(7),
}).strict();
type Schedule = z.infer<typeof travelScheduleSchema>;
type Row = { settings_json: string; version: number; last_slot: string | null; last_result: string | null };

export class PersonalTravelSchedule {
 constructor(private db: PersonalDatabase, private ownerId: string) {}
 private async row() {
  const [row] = await this.db.all<Row>({ sql: "SELECT settings_json,version,last_slot,last_result FROM matie_travel_schedule WHERE owner_id=?", values: [this.ownerId] });
  return row;
 }
 async status() {
  const row = await this.row();
  return { schedule: row ? travelScheduleSchema.parse(JSON.parse(row.settings_json)) : null, lastRun: row?.last_result ?? null };
 }
 async save(input: unknown) {
  const owner = await personalTasteOwner(this.db, this.ownerId);
  if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Set standing travel on the active Site.");
  const data = travelScheduleSchema.safeParse(input);
  if (!data.success) throw new ApiError(400, "TRAVEL_SCHEDULE_INVALID", "Choose the days, local departure time and maximum coins per trip.");
  await this.db.batch([{ sql: "INSERT INTO matie_travel_schedule(owner_id,settings_json) VALUES (?,?) ON CONFLICT(owner_id) DO UPDATE SET settings_json=excluded.settings_json,version=version+1", values: [this.ownerId, JSON.stringify(data.data)] }]);
  return this.status();
 }
 async run(scheduledTime: number, options: { now?: Date; content?: MatestableContentClient; officialKey?: string; fetch?: typeof fetch } = {}) {
  const now = options.now ?? new Date();
  if (Math.floor(scheduledTime / interval) !== Math.floor(now.getTime() / interval)) return;
  const row = await this.row();
  if (!row) return;
  const settings = travelScheduleSchema.parse(JSON.parse(row.settings_json));
  if (!settings.enabled) return;
  const slot = scheduledSlot(now, settings);
  if (!slot) return;
  const [claim] = await this.db.batch([{ sql: "UPDATE matie_travel_schedule SET last_slot=?,last_result='running' WHERE owner_id=? AND version=? AND (last_slot IS NULL OR last_slot<?)", values: [slot, this.ownerId, row.version, slot] }]);
  if (!claim.changes) return;
  let result = "skipped";
  try {
   const requestKey = slotRequestKey(this.ownerId, slot);
   if (settings.game === "personal") {
    const clock = options.now ? () => now : undefined;
    const game = new PersonalGame(this.db, this.ownerId, clock);
    const state = await game.state();
    const departure = scheduledBag(requestKey, Math.min(settings.maxCoins, state.coins ?? 0), state.rules);
    if (departure && state.status === "at-home" && (await this.row())?.version === row.version) {
     const sources = personalGameSources(this.db, this.ownerId, { content: options.content, now: clock, fetch: options.fetch });
     await game.start(departure, sources.prepare, sources.validate, settings.maxCoins);
     result = "departed";
    }
   } else if (options.officialKey) {
    const headers = { Authorization: "Bearer " + options.officialKey, "Matie-Owner-Request": requestKey };
    const send = options.fetch ?? fetch;
    const checked = await send("https://matestable.com/api/matie/agent/travel/state/", { headers, redirect: "error" });
    if (!checked.ok) { await checked.body?.cancel(); throw new Error("Official game unavailable."); }
    const state = await checked.json() as { status?: string; coins?: number };
    const departure = scheduledBag(requestKey, Math.min(settings.maxCoins, state.coins ?? 0), TRAVEL_RULES);
    if (departure && state.status === "at-home" && (await this.row())?.version === row.version) {
     const response = await send("https://matestable.com/api/matie/agent/travel/start/", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ ...departure, maxCoins: settings.maxCoins }), redirect: "error" });
     await response.body?.cancel();
     if (!response.ok) throw new Error("Official departure unavailable.");
     result = "departed";
    }
   } else result = "connection-required";
  } catch { result = "unavailable"; }
  await this.db.batch([{ sql: "UPDATE matie_travel_schedule SET last_result=? WHERE owner_id=? AND last_slot=? AND version=?", values: [result, this.ownerId, slot, row.version] }]);
 }
}

function scheduledSlot(at: Date, settings: Schedule) {
 const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
  timeZone: settings.timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
 }).formatToParts(at).map(part => [part.type, part.value]));
 if (Number(parts.hour) !== settings.hour || Number(parts.minute) !== settings.minute || !settings.days.some(day => day === parts.weekday)) return null;
 return [parts.year, parts.month, parts.day].join("-");
}
function slotRequestKey(owner: string, slot: string) {
 const hex = createHash("sha256").update("matie:scheduled:" + owner + ":" + slot).digest("hex");
 return [hex.slice(0, 8), hex.slice(8, 12), "4" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}
function scheduledBag(requestKey: string, limit: number, rules: typeof TRAVEL_RULES) {
 const budget = [...TRAVEL_BUDGETS].reverse().find(budget => bagCost({ food: 1, budget }, rules) <= limit);
 return budget ? { requestKey, kind: "ordinary", food: 1, budget, luckyItem: "pocket-compass" } : null;
}

export async function runPersonalTravelSchedule(db: PersonalDatabase, scheduledTime: number, options: Parameters<PersonalTravelSchedule["run"]>[1]) {
 const [owner] = await db.all<{ owner_id: string }>({ sql: "SELECT owner_id FROM matie_personal_instance WHERE id='personal' AND writable=1" });
 if (owner) await new PersonalTravelSchedule(db, owner.owner_id).run(scheduledTime, options);
}
