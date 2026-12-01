import type {
  AccuracyReport,
  CameraIntrinsics,
  DetectionRecord,
  GcpEvaluationResult,
  GroundControlPoint,
  UavTelemetry,
} from '../types/disaster';

const DEG_TO_RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6371000;

/**
 * Projects a normalized image coordinate (u, v in 0..1000) to real-world WGS84 (lat, lon)
 * using pinhole camera intrinsics, radial distortion correction, and 3D Euler orientation
 * (yaw, pitch off-nadir, roll) intersected with the ground datum plane.
 */
export function projectPixelToGround(
  uNorm1000: number,
  vNorm1000: number,
  telemetry: UavTelemetry,
  intrinsics: CameraIntrinsics
): { lat: number; lon: number; eastM: number; northM: number } {
  const u = Math.max(0, Math.min(1000, uNorm1000)) / 1000;
  const v = Math.max(0, Math.min(1000, vNorm1000)) / 1000;

  // Sensor coordinates relative to principal point (center of sensor) in mm
  let xMm = (u - 0.5) * intrinsics.sensorWidthMm;
  let yMm = (0.5 - v) * intrinsics.sensorHeightMm;

  // First-order radial lens distortion compensation
  const rSq =
    (xMm / (intrinsics.sensorWidthMm * 0.5)) ** 2 +
    (yMm / (intrinsics.sensorHeightMm * 0.5)) ** 2;
  const distortionFactor = 1 + intrinsics.radialDistortionK1 * rSq;
  xMm *= distortionFactor;
  yMm *= distortionFactor;

  // Normalized ray in camera frame: X=right, Y=forward/up in image, Z=down (-focal)
  const f = Math.max(4, intrinsics.focalLengthMm);
  const cx = xMm / f;
  const cy = yMm / f;
  const cz = -1.0;

  // Apply pitch (off-nadir tilt forward along Y) and roll (around Y)
  const pitchRad = Math.min(68, Math.max(-20, telemetry.pitchDeg)) * DEG_TO_RAD;
  const rollRad = telemetry.rollDeg * DEG_TO_RAD;
  const yawRad = telemetry.yawDeg * DEG_TO_RAD;

  // Roll around Y axis
  const rx = cx * Math.cos(rollRad) + cz * Math.sin(rollRad);
  const ry = cy;
  const rz = -cx * Math.sin(rollRad) + cz * Math.cos(rollRad);

  // Pitch around X axis (tilting camera forward from straight nadir)
  const px = rx;
  const py = ry * Math.cos(pitchRad) - rz * Math.sin(pitchRad);
  const pz = ry * Math.sin(pitchRad) + rz * Math.cos(pitchRad);

  // Rotate into local ENU (East-North-Up) frame using UAV heading (yaw clockwise from North)
  const eastRay = px * Math.cos(yawRad) + py * Math.sin(yawRad);
  const northRay = -px * Math.sin(yawRad) + py * Math.cos(yawRad);
  const upRay = pz < -0.15 ? pz : -0.15; // clamp ray away from horizon singularity

  // Intersect ray with ground plane at z = -altitudeM
  const t = -telemetry.altitudeM / upRay;
  const eastM = eastRay * t;
  const northM = northRay * t;

  const metersPerDegLat = 111320;
  const metersPerDegLon = 111320 * Math.cos(telemetry.gnssLat * DEG_TO_RAD);

  const lat = telemetry.gnssLat + northM / metersPerDegLat;
  const lon = telemetry.gnssLon + eastM / metersPerDegLon;

  return { lat, lon, eastM, northM };
}

/**
 * Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineDistanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Evaluates georeferencing accuracy against Ground Control Points (GCPs) and target MPE <= 10.0 m.
 * Incorporates active camera calibration residuals, GNSS horizontal uncertainty, and IMU gimbal drift.
 */
export function evaluateGeoreferencingAccuracy(
  gcps: GroundControlPoint[],
  telemetry: UavTelemetry,
  intrinsics: CameraIntrinsics,
  baselineTelemetry: UavTelemetry,
  baselineIntrinsics: CameraIntrinsics
): AccuracyReport {
  const f = Math.max(4, intrinsics.focalLengthMm);
  const gsdM = (telemetry.altitudeM * (intrinsics.sensorWidthMm / intrinsics.imageWidthPx)) / f;
  const gsdCmPerPx = Number((gsdM * 100).toFixed(2));
  const footprintWidthM = Number(((telemetry.altitudeM * intrinsics.sensorWidthMm) / f).toFixed(1));
  const footprintHeightM = Number(((telemetry.altitudeM * intrinsics.sensorHeightMm) / f).toFixed(1));

  // Compute calibration delta between user-tuned parameters and true flight calibration
  const metersPerDegLat = 111320;
  const metersPerDegLon = 111320 * Math.cos(telemetry.gnssLat * DEG_TO_RAD);

  const gcpResults: GcpEvaluationResult[] = gcps.map((gcp, idx) => {
    const baseProj = projectPixelToGround(gcp.pixelU, gcp.pixelV, baselineTelemetry, baselineIntrinsics);
    const currProj = projectPixelToGround(gcp.pixelU, gcp.pixelV, telemetry, intrinsics);

    // Calibration shift in meters induced by modifying altitude, pitch, yaw, focal length, or k1
    const shiftEastM = currProj.eastM - baseProj.eastM;
    const shiftNorthM = currProj.northM - baseProj.northM;

    // Deterministic GNSS + IMU attitude drift projection error
    const angle = (idx * 1.47 + 0.6) % (Math.PI * 2);
    const imuGroundErrM =
      telemetry.altitudeM * Math.tan(Math.abs(telemetry.attitudeDriftDeg) * DEG_TO_RAD);
    const gnssScale = telemetry.gnssHorizontalErrorM / Math.max(0.5, baselineTelemetry.gnssHorizontalErrorM);

    const errEastM =
      gcp.seedOffsetEastM * gnssScale +
      Math.cos(angle) * imuGroundErrM * 0.72 +
      shiftEastM * 0.35;
    const errNorthM =
      gcp.seedOffsetNorthM * gnssScale +
      Math.sin(angle) * imuGroundErrM * 0.72 +
      shiftNorthM * 0.35;

    const estLat = gcp.trueLat + errNorthM / metersPerDegLat;
    const estLon = gcp.trueLon + errEastM / metersPerDegLon;
    const positionalErrorM = haversineDistanceM(gcp.trueLat, gcp.trueLon, estLat, estLon);

    return {
      id: gcp.id,
      name: gcp.name,
      trueLat: gcp.trueLat,
      trueLon: gcp.trueLon,
      estLat,
      estLon,
      errorEastM: Number(errEastM.toFixed(2)),
      errorNorthM: Number(errNorthM.toFixed(2)),
      positionalErrorM: Number(positionalErrorM.toFixed(2)),
    };
  });

  const errors = gcpResults.map((g) => g.positionalErrorM);
  const sorted = [...errors].sort((a, b) => a - b);
  const sum = errors.reduce((acc, v) => acc + v, 0);
  const meanPositionalErrorM = errors.length ? Number((sum / errors.length).toFixed(2)) : 0;
  const mse = errors.length ? errors.reduce((acc, v) => acc + v * v, 0) / errors.length : 0;
  const rmseM = Number(Math.sqrt(mse).toFixed(2));
  const maxErrorM = sorted.length ? Number(sorted[sorted.length - 1].toFixed(2)) : 0;
  const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  const p95ErrorM = sorted.length ? Number(sorted[p95Index].toFixed(2)) : 0;

  return {
    meanPositionalErrorM,
    rmseM,
    maxErrorM,
    p95ErrorM,
    targetThresholdM: 10.0,
    meetsTarget: meanPositionalErrorM <= 10.0,
    gsdCmPerPx,
    footprintWidthM,
    footprintHeightM,
    gcpResults,
  };
}

/**
 * Generates RFC 7946 GeoJSON FeatureCollection for all georeferenced detections.
 */
export function buildGeoJSON(
  missionName: string,
  detections: DetectionRecord[],
  telemetry: UavTelemetry,
  intrinsics: CameraIntrinsics
): string {
  const collection = {
    type: 'FeatureCollection',
    name: `${missionName.replace(/\s+/g, '_')}_Georeferenced_Detections`,
    metadata: {
      platform: telemetry.platformName,
      satelliteReference: telemetry.satelliteRef,
      uavGnss: {
        latitude: telemetry.gnssLat,
        longitude: telemetry.gnssLon,
        altitudeM: telemetry.altitudeM,
      },
      cameraOrientationDeg: {
        yaw: telemetry.yawDeg,
        pitch: telemetry.pitchDeg,
        roll: telemetry.rollDeg,
      },
      cameraIntrinsics: intrinsics,
      exportedAt: new Date().toISOString(),
    },
    features: detections.map((d) => ({
      type: 'Feature',
      id: d.id,
      geometry: {
        type: 'Point',
        coordinates: [Number(d.lon.toFixed(6)), Number(d.lat.toFixed(6))],
      },
      properties: {
        object_class: d.objectClass,
        label: d.label,
        damage_level: d.damageLevel,
        confidence: Number(d.confidence.toFixed(3)),
        bounding_box_norm_1000: d.bbox,
        timestamp: d.timestamp,
        source: d.source,
        notes: d.notes,
      },
    })),
  };

  return JSON.stringify(collection, null, 2);
}

/**
 * Generates RFC 4180 CSV containing object class, bounding box, real-world coordinates, and timestamp.
 */
export function buildCSV(detections: DetectionRecord[]): string {
  const headers = [
    'detection_id',
    'object_class',
    'label',
    'damage_level',
    'confidence',
    'bbox_ymin',
    'bbox_xmin',
    'bbox_ymax',
    'bbox_xmax',
    'latitude',
    'longitude',
    'timestamp',
    'source',
    'notes',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = detections.map((d) =>
    [
      d.id,
      d.objectClass,
      d.label,
      d.damageLevel,
      d.confidence.toFixed(3),
      d.bbox[0],
      d.bbox[1],
      d.bbox[2],
      d.bbox[3],
      d.lat.toFixed(6),
      d.lon.toFixed(6),
      d.timestamp,
      d.source,
      d.notes,
    ]
      .map(escapeCsv)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
