import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';

/**
 * Radius of Earth in meters
 */
const EARTH_RADIUS_METERS = 6371000;

/**
 * Normalizes legacy Philippine longitudes mistakenly stored as 20..35 instead of 120..135.
 */
export function normalizeLongitude(longitude: number): number {
  if (!Number.isFinite(longitude)) return NaN;
  return longitude >= 20 && longitude <= 35 ? longitude + 100 : longitude;
}

/**
 * Calculates geodesic distance between two latitude/longitude points in meters
 * using the Haversine formula. Returns NaN when any coordinate is invalid.
 */
export function calculateDistanceInMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return NaN;
  }

  const normLon1 = normalizeLongitude(lon1);
  const normLon2 = normalizeLongitude(lon2);

  const toRad = (angle: number) => (angle * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(normLon2 - normLon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Formats distance into a clean, human-readable string (e.g. "14 m" or "2.4 km").
 */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) {
    return 'N/A';
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

export type ProximityStatus = 'ON_SITE' | 'NEARBY' | 'MISMATCH' | 'UNKNOWN';

export interface ProximityEvaluation {
  status: ProximityStatus;
  isVerified: boolean;
  distanceMeters: number | null;
  formattedDistance: string;
  badgeLabel: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  alertTitle: string;
  alertDescription: string;
}

/**
 * Evaluates proximity against anti-cheating thresholds:
 * - 0 - 50m:   ON_SITE (Verified)
 * - 51 - 150m: NEARBY (Acceptable setback / GPS drift tolerance)
 * - > 150m:    MISMATCH (Flagged as scan location mismatch)
 */
export function evaluateProximity(
  distanceMeters: number | null | undefined
): ProximityEvaluation {
  if (distanceMeters === null || distanceMeters === undefined || Number.isNaN(distanceMeters)) {
    return {
      status: 'UNKNOWN',
      isVerified: true,
      distanceMeters: null,
      formattedDistance: 'N/A',
      badgeLabel: 'GPS Location Unavailable',
      badgeBg: 'bg-slate-100',
      badgeBorder: 'border-slate-200',
      badgeText: 'text-slate-600',
      alertTitle: 'GPS Telemetry Pending',
      alertDescription: 'Coordinates could not be acquired during this scan.',
    };
  }

  const formatted = formatDistance(distanceMeters);

  if (distanceMeters <= 50) {
    return {
      status: 'ON_SITE',
      isVerified: true,
      distanceMeters,
      formattedDistance: formatted,
      badgeLabel: `${formatted} away · On-Site`,
      badgeBg: 'bg-[#4d6029]/10',
      badgeBorder: 'border-[#4d6029]/20',
      badgeText: 'text-[#4d6029]',
      alertTitle: 'Physical On-Site Verified',
      alertDescription: `Device was within ${formatted} of the registered pole when scanned.`,
    };
  }

  if (distanceMeters <= 150) {
    return {
      status: 'NEARBY',
      isVerified: true,
      distanceMeters,
      formattedDistance: formatted,
      badgeLabel: `🟡 ${formatted} away · Nearby`,
      badgeBg: 'bg-amber-50',
      badgeBorder: 'border-amber-200',
      badgeText: 'text-amber-800',
      alertTitle: 'Near Registered Pole',
      alertDescription: `Device was ${formatted} from the registered pole (within physical tolerance).`,
    };
  }

  return {
    status: 'MISMATCH',
    isVerified: false,
    distanceMeters,
    formattedDistance: formatted,
    badgeLabel: `⚠️ ${formatted} away · Mismatch`,
    badgeBg: 'bg-rose-50',
    badgeBorder: 'border-rose-300',
    badgeText: 'text-rose-700',
    alertTitle: 'Scan Location Mismatch Detected',
    alertDescription: `Physical audit scanned ${formatted} away from registered pole coordinates. This scan has been flagged in central security logs for review.`,
  };
}

/**
 * Gracefully requests and gets the current device GPS position.
 * Returns { latitude, longitude, accuracy } or null on timeout/error.
 */
export async function getCurrentLocationAsync(
  timeoutMs = 5000
): Promise<{ latitude: number; longitude: number; accuracy?: number | null } | null> {
  // 1. Web navigator.geolocation fallback
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Geolocation timeout')), timeoutMs);
        navigator.geolocation.getCurrentPosition(
          (p) => {
            clearTimeout(timer);
            resolve(p);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          },
          { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 10000 }
        );
      });
      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
      };
    } catch {
      // Fall through to expo-location or return null
    }
  }

  // 2. Native / Expo Location
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      // Never read cached position when permission is denied
      return null;
    }

    const MAX_LAST_KNOWN_AGE_MS = 2 * 60 * 1000;
    const MAX_LAST_KNOWN_ACCURACY_M = 150;

    // Fast path candidate: read cached last-known position (only used if fresh & accurate)
    const lastKnown = await Location.getLastKnownPositionAsync({
      maxAge: MAX_LAST_KNOWN_AGE_MS,
      requiredAccuracy: MAX_LAST_KNOWN_ACCURACY_M,
    }).catch(() => null);

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const locationPromise = Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    const timeoutPromise = new Promise<null>((resolve) => {
      timeoutId = setTimeout(() => resolve(null), timeoutMs);
    });

    const result = await Promise.race([locationPromise, timeoutPromise]);
    if (timeoutId) clearTimeout(timeoutId);

    if (result && 'coords' in result) {
      return {
        latitude: result.coords.latitude,
        longitude: result.coords.longitude,
        accuracy:
          typeof result.coords.accuracy === 'number' && Number.isFinite(result.coords.accuracy)
            ? result.coords.accuracy
            : null,
      };
    }

    // Fallback if current fix took longer than timeout AND lastKnown is fresh & reasonably accurate
    if (lastKnown && 'coords' in lastKnown) {
      const ageMs = typeof lastKnown.timestamp === 'number' ? Date.now() - lastKnown.timestamp : Infinity;
      const accuracyM = typeof lastKnown.coords.accuracy === 'number' ? lastKnown.coords.accuracy : Infinity;
      if (ageMs <= MAX_LAST_KNOWN_AGE_MS && accuracyM <= MAX_LAST_KNOWN_ACCURACY_M) {
        return {
          latitude: lastKnown.coords.latitude,
          longitude: lastKnown.coords.longitude,
          accuracy: Number.isFinite(accuracyM) ? accuracyM : null,
        };
      }
    }
  } catch (error) {
    console.warn('GPS coordinates fetch error:', error);
  }

  return null;
}

/**
 * Opens Google Maps turn-by-turn navigation directly to the given destination coordinates.
 * Compatible with Android, iOS, and Web.
 */
export async function openGoogleMapsNavigation(
  latitude: number | string | undefined | null,
  longitude: number | string | undefined | null,
  siteName?: string
): Promise<boolean> {
  const lat = Number(latitude);
  const lon = normalizeLongitude(Number(longitude));

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat === 0 || lon === 0) {
    return false;
  }

  // Official universal Google Maps Directions URL
  const destination = `${lat},${lon}`;
  const url = `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;

  try {
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
      return true;
    } else {
      await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lon}`);
      return true;
    }
  } catch (error) {
    console.warn('Failed to open Google Maps navigation:', error);
    try {
      await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lon}`);
      return true;
    } catch {
      return false;
    }
  }
}

