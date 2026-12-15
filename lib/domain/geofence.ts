export const GEOFENCE_RADIUS_METRES = 200;
export const OUTSIDE_GEOFENCE = "Clock in from the venue. You are outside the allowed area.";
export const LOCATION_REQUIRED = "Share your location to clock in.";
export const VENUE_PIN_REQUIRED = "This venue needs a map pin before anyone can clock in.";

const EARTH_METRES = 6_371_000;

export type GeoPoint = { latitude: number; longitude: number };

export function distanceMetres(from: GeoPoint, to: GeoPoint): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_METRES * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

export function clockInAllowed(input: {
  venueLatitude: number | null;
  venueLongitude: number | null;
  radiusMetres: number;
  latitude: number | null;
  longitude: number | null;
  consent: boolean;
}): { ok: true; distanceMetres: number } | { ok: false; reason: string } {
  if (input.venueLatitude == null || input.venueLongitude == null) return { ok: false, reason: VENUE_PIN_REQUIRED };
  if (!input.consent || input.latitude == null || input.longitude == null) return { ok: false, reason: LOCATION_REQUIRED };
  const distance = distanceMetres(
    { latitude: input.venueLatitude, longitude: input.venueLongitude },
    { latitude: input.latitude, longitude: input.longitude },
  );
  if (distance > input.radiusMetres) return { ok: false, reason: OUTSIDE_GEOFENCE };
  return { ok: true, distanceMetres: distance };
}
