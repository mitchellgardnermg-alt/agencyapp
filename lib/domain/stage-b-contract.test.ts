import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AVAILABILITY_WARNING, WORKER_UNAVAILABLE } from "./assignment";
import { LOCATION_REQUIRED, OUTSIDE_GEOFENCE, VENUE_PIN_REQUIRED } from "./geofence";
import { OFFER_CLOSED, OFFER_EXPIRED } from "./offers";

const sql = readFileSync(new URL("../../supabase/migrations/202612151002_availability_offers_geofence.sql", import.meta.url), "utf8");

describe("offers and geofence migration", () => {
  it("uses the same availability, offer and clock-in messages as the domain rules", () => {
    for (const message of [AVAILABILITY_WARNING, WORKER_UNAVAILABLE, LOCATION_REQUIRED, OUTSIDE_GEOFENCE, VENUE_PIN_REQUIRED, OFFER_EXPIRED, OFFER_CLOSED]) {
      expect(sql).toContain(message);
    }
  });
});
