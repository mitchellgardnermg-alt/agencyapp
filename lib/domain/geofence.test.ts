import { describe, expect, it } from "vitest";
import { LOCATION_REQUIRED, OUTSIDE_GEOFENCE, VENUE_PIN_REQUIRED, clockInAllowed, distanceMetres } from "./geofence";

const venue = { latitude: 51.5074, longitude: -0.1278 };

describe("venue geofence", () => {
  it("treats the same point as on site", () => {
    expect(distanceMetres(venue, venue)).toBe(0);
  });

  it("allows a clock-in about 100 metres from the pin", () => {
    const decision = clockInAllowed({
      venueLatitude: venue.latitude,
      venueLongitude: venue.longitude,
      radiusMetres: 200,
      latitude: 51.5083,
      longitude: -0.1278,
      consent: true,
    });
    expect(decision.ok).toBe(true);
  });

  it("rejects a clock-in a kilometre away, a missing pin, and a refused location", () => {
    expect(
      clockInAllowed({
        venueLatitude: venue.latitude,
        venueLongitude: venue.longitude,
        radiusMetres: 200,
        latitude: 51.52,
        longitude: -0.1278,
        consent: true,
      }),
    ).toEqual({ ok: false, reason: OUTSIDE_GEOFENCE });
    expect(
      clockInAllowed({
        venueLatitude: null,
        venueLongitude: null,
        radiusMetres: 200,
        latitude: venue.latitude,
        longitude: venue.longitude,
        consent: true,
      }).ok,
    ).toBe(false);
    expect(
      clockInAllowed({
        venueLatitude: venue.latitude,
        venueLongitude: venue.longitude,
        radiusMetres: 200,
        latitude: null,
        longitude: null,
        consent: false,
      }),
    ).toEqual({ ok: false, reason: LOCATION_REQUIRED });
    expect(VENUE_PIN_REQUIRED.length).toBeGreaterThan(0);
  });
});
