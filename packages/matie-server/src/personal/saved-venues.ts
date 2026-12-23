import { randomUUID } from "node:crypto";
import { MAX_SAVED_VENUES, saveVenueInput, type SavedVenue } from "@matestable/matie-contracts/chat";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalDatabase } from "./database.js";
import { personalTasteOwner } from "./taste-store.js";

export async function savedVenuesAvailable(db: PersonalDatabase) {
  return (
    (
      await db.all({
        sql: "SELECT 1 FROM sqlite_master WHERE type='table' AND name='matie_personal_saved_venues'",
      })
    ).length > 0
  );
}

export async function listSavedVenues(db: PersonalDatabase) {
  return db.all<SavedVenue & { saved_at: string }>({
    sql: "SELECT id,name,city,saved_at FROM matie_personal_saved_venues ORDER BY saved_at DESC,id",
  });
}

export async function savedVenues(db: PersonalDatabase, user: string, input?: unknown) {
  if (!(await savedVenuesAvailable(db)))
    throw new ApiError(426, "MATIE_RESTAURANTS_UPDATE_REQUIRED", "Update this Playground to save restaurants.");
  if (input === undefined) return { venues: await listSavedVenues(db) };

  const parsed = saveVenueInput.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "MATIE_RESTAURANT_INVALID", "Choose a restaurant from the list.");
  const owner = await personalTasteOwner(db, user);
  if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This copy is read-only.");
  const item = parsed.data;
  const mutation = randomUUID(),
    at = new Date().toISOString();
  const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND last_mutation=?)";
  const [changed] = await db.batch([
    {
      sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=?
            WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?
            AND (?=0 OR EXISTS(SELECT 1 FROM matie_personal_saved_venues WHERE id=?)
                 OR (SELECT count(*) FROM matie_personal_saved_venues)<?)`,
      values: [mutation, at, user, owner.revision, Number(item.saved), item.id, MAX_SAVED_VENUES],
    },
    item.saved
      ? {
          sql:
            "INSERT OR IGNORE INTO matie_personal_saved_venues(id,name,city,saved_at) SELECT ?,?,?,? WHERE " +
            guard,
          values: [item.id, item.name, item.city, at, mutation],
        }
      : {
          sql: "DELETE FROM matie_personal_saved_venues WHERE id=? AND " + guard,
          values: [item.id, mutation],
        },
  ]);
  if (!changed.changes) {
    if (item.saved && (await listSavedVenues(db)).length >= MAX_SAVED_VENUES)
      throw new ApiError(409, "MATIE_RESTAURANTS_FULL", "Remove a saved restaurant before adding another.");
    throw new ApiError(409, "MATIE_RESTAURANTS_CHANGED", "Your Matie changed. Open the saved list and try again.");
  }
  return { venues: await listSavedVenues(db) };
}
