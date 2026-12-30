// Where the sun is, by NOAA's General Solar Position Algorithm: https://gml.noaa.gov/grad/solcalc/calcdetails.html
// Good to about an arc-minute from 1901 to 2099.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export interface SolarPosition {
  /** Degrees above the horizon. Negative means the sun is down. */
  altitude: number;
  /** Degrees clockwise from true north (0 = N, 90 = E, 180 = S, 270 = W). */
  azimuth: number;
  /** Solar declination for the day, in degrees. */
  declination: number;
  /** Equation of time, in minutes. */
  equationOfTime: number;
  /** Hour angle, in degrees (negative = morning). */
  hourAngle: number;
}

/** Day of year (1–365/366) for a given month (1–12) and day. */
export function dayOfYear(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 1);
  const d = Date.UTC(year, month - 1, day);
  return Math.round((d - start) / 86400000) + 1;
}

/**
 * Solar declination + equation of time from the fractional year.
 * NOAA GSPA, expressed in radians internally.
 */
export function solarDayTerms(year: number, doy: number, hour: number) {
  const daysInYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
  const g = ((2 * Math.PI) / daysInYear) * (doy - 1 + (hour - 12) / 24);

  const eqTime = 229.18 * (
    0.000075
    + 0.001868 * Math.cos(g)
    - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g)
    - 0.040849 * Math.sin(2 * g)
  );

  const declRad =
    0.006918
    - 0.399912 * Math.cos(g)
    + 0.070257 * Math.sin(g)
    - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g)
    + 0.00148 * Math.sin(3 * g);

  return { eqTime, declination: declRad * DEG, declRad };
}

/**
 * Full solar position for a place and local clock time.
 * @param hour local standard time in decimal hours (13.5 = 13:30)
 * @param tzOffset hours from UTC (e.g. −5 for US Eastern Standard Time)
 */
export function solarPosition(
  lat: number, lon: number, year: number, month: number, day: number,
  hour: number, tzOffset: number,
): SolarPosition {
  const doy = dayOfYear(year, month, day);
  const { eqTime, declination, declRad } = solarDayTerms(year, doy, hour);

  // True solar time (minutes past local midnight), corrected for the
  // longitude offset within the time zone and the equation of time.
  const timeOffset = eqTime + 4 * lon - 60 * tzOffset;
  const tst = hour * 60 + timeOffset;
  let hourAngle = tst / 4 - 180;
  // Wrap into −180…180 so pre-dawn and post-dusk hours behave.
  while (hourAngle < -180) hourAngle += 360;
  while (hourAngle > 180) hourAngle -= 360;

  const latRad = lat * RAD;
  const haRad = hourAngle * RAD;

  const cosZenith = Math.sin(latRad) * Math.sin(declRad)
    + Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
  const zenith = Math.acos(Math.max(-1, Math.min(1, cosZenith)));
  const altitude = 90 - zenith * DEG;

  // Azimuth measured clockwise from true north, per the NOAA spreadsheet:
  // afternoon (HA > 0) → (A + 180) mod 360, morning → (540 − A) mod 360.
  let azimuth: number;
  const sinZenith = Math.sin(zenith);
  if (Math.abs(sinZenith) < 1e-8 || Math.abs(Math.cos(latRad)) < 1e-8) {
    azimuth = hourAngle > 0 ? 270 : 90;
  } else {
    const cosAz = (Math.sin(latRad) * Math.cos(zenith) - Math.sin(declRad)) / (Math.cos(latRad) * sinZenith);
    const a = Math.acos(Math.max(-1, Math.min(1, cosAz))) * DEG;
    azimuth = hourAngle > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }

  return { altitude, azimuth, declination, equationOfTime: eqTime, hourAngle };
}

/**
 * Sunrise, solar noon and sunset in local decimal hours.
 * Uses the standard 90.833° zenith (refraction + solar disc radius).
 * Returns null sunrise/sunset for polar day or polar night.
 */
export function sunTimes(lat: number, lon: number, year: number, month: number, day: number, tzOffset: number) {
  const doy = dayOfYear(year, month, day);
  const { eqTime, declRad } = solarDayTerms(year, doy, 12);
  const latRad = lat * RAD;

  const noon = (720 - 4 * lon - eqTime + tzOffset * 60) / 60;

  const cosHa = Math.cos(90.833 * RAD) / (Math.cos(latRad) * Math.cos(declRad)) - Math.tan(latRad) * Math.tan(declRad);
  if (cosHa > 1) return { sunrise: null, sunset: null, noon, dayLength: 0 };        // polar night
  if (cosHa < -1) return { sunrise: null, sunset: null, noon, dayLength: 24 };      // midnight sun

  const ha = Math.acos(cosHa) * DEG;
  const sunrise = noon - ha / 15;
  const sunset = noon + ha / 15;
  return { sunrise, sunset, noon, dayLength: sunset - sunrise };
}

// A few real reference cities so the tool is usable in one click.
export const PRESETS: { name: string; lat: number; lon: number; tz: number }[] = [
  { name: 'New York', lat: 40.7128, lon: -74.0060, tz: -5 },
  { name: 'Los Angeles', lat: 34.0522, lon: -118.2437, tz: -8 },
  { name: 'Chicago', lat: 41.8781, lon: -87.6298, tz: -6 },
  { name: 'London', lat: 51.5074, lon: -0.1278, tz: 0 },
  { name: 'Lagos', lat: 6.5244, lon: 3.3792, tz: 1 },
  { name: 'Dubai', lat: 25.2048, lon: 55.2708, tz: 4 },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503, tz: 9 },
  { name: 'Sydney', lat: -33.8688, lon: 151.2093, tz: 10 },
  { name: 'São Paulo', lat: -23.5505, lon: -46.6333, tz: -3 },
  { name: 'Nairobi', lat: -1.2921, lon: 36.8219, tz: 3 },
];
