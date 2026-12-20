import type { PersonalDatabase } from "./database.ts";

export async function recentGameMemories(db: PersonalDatabase, question: string) {
 if (!/\b(?:your (?:virtual |last |recent |first )*(?:trip|journey|travels?|outing|postcard|diary)|travel (?:photo|diary)|virtual (?:visit|trip))\b|(?:你|上次|这次).{0,8}(?:旅行|探店|旅途|出游|明信片|游记)/iu.test(question)) return;
 const [schema] = await db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('matie_game_trips','matie_game_events','matie_game_rewards')" });
 if (schema.count !== 3) return;
 // Route coordinates and model settings stay out of conversational context.
 const trips = await db.all<{ id: string; stops: string; at: string }>({ sql: `SELECT id,departed_at AS at,
  (SELECT json_group_array(json_object('place',json_extract(s.value,'$.venue.name'),'moment',json_extract(s.value,'$.moment'),'visit',json_extract(s.value,'$.visit')))
   FROM json_each(t.plan_json,'$.stops') s WHERE s.key<t.processed_stops) AS stops
  FROM matie_game_trips t WHERE state <> 'travelling' AND processed_stops>0
  ORDER BY EXISTS (SELECT 1 FROM json_each(t.plan_json,'$.stops') s WHERE s.key<t.processed_stops
    AND instr(lower(?),lower(json_extract(s.value,'$.venue.name')))>0) DESC, departed_at DESC LIMIT 3`, values: [question] });
 return Promise.all(trips.map(async trip => {
  const [entries, events] = await Promise.all([
   db.all<{ text: string }>({ sql: "SELECT substr(text,1,600) AS text FROM matie_game_rewards WHERE trip_id=? AND kind='diary' AND status='ready' ORDER BY created_at LIMIT 3", values: [trip.id] }),
   db.all<{ text: string }>({ sql: "SELECT json_extract(event_json,'$.text') AS text FROM matie_game_events WHERE trip_id=? ORDER BY created_at LIMIT 6", values: [trip.id] }),
  ]);
  return { day: trip.at.slice(0,10), stops: JSON.parse(trip.stops), diary: entries.map(e => e.text), events: events.map(e => e.text) };
 }));
}
