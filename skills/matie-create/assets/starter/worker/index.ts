import { handle } from "@astrojs/cloudflare/handler";
import { MatestableContentClient } from "@matestable/matie-server-sdk/content";
import { personalD1Database } from "@matestable/matie-server-sdk/storage";
import { runPersonalTravelSchedule } from "@matestable/matie-server-sdk/game/schedule";

export default {
 fetch(request: Request, env: Cloudflare.Env, context: ExecutionContext) {
  return handle(request, env, context);
 },
 scheduled(event: ScheduledController, env: Cloudflare.Env) {
  if (!env.DB) return;
  return runPersonalTravelSchedule(personalD1Database(env.DB), event.scheduledTime, {
   content: new MatestableContentClient(fetch, env.MATIE_CONTENT_URL),
   officialKey: env.MATIE_OFFICIAL_AGENT_KEY,
  });
 },
};
