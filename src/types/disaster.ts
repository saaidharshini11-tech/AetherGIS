export type ObjectClass = 'person' | 'vehicle' | 'building' | 'road_blockage' | 'affected_area';
export type DamageLevel = 'critical' | 'major' | 'minor' | 'intact';
export type SensorMode = 'optical' | 'sar' | 'hyperspectral';
export type ActiveTab = 'map' | 'uav' | 'agents' | 'georef' | 'exports';

export interface CameraIntrinsics {
  focalLengthMm: number;
  sensorWidthMm: number;
  sensorHeightMm: number;
  imageWidthPx: number;
  imageHeightPx: number;
  radialDistortionK1: number;
}

export interface UavTelemetry {
  gnssLat: number;
  gnssLon: number;
  altitudeM: number;
  yawDeg: number; // Heading clockwise from North (0 = N, 90 = E)
  pitchDeg: number; // Tilt off-nadir in degrees (0 = straight down nadir, 30 = 30 deg oblique)
  rollDeg: number;
  gnssHorizontalErrorM: number; // Simulated RTK/GNSS uncertainty for calibration lab
  attitudeDriftDeg: number; // Simulated IMU gimbal drift for calibration lab
  captureTimestamp: string;
  platformName: string;
  satelliteRef: string;
}

export interface DetectionRecord {
  id: string;
  objectClass: ObjectClass;
  label: string;
  damageLevel: DamageLevel;
  confidence: number;
  bbox: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000 normalized scale
  lat: number;
  lon: number;
  timestamp: string;
  source: 'UAV' | 'Satellite' | 'Gemini Vision';
  notes: string;
}

export interface GroundControlPoint {
  id: string;
  name: string;
  pixelU: number; // 0..1000
  pixelV: number; // 0..1000
  trueLat: number;
  trueLon: number;
  seedOffsetEastM: number;
  seedOffsetNorthM: number;
}

export interface GcpEvaluationResult {
  id: string;
  name: string;
  trueLat: number;
  trueLon: number;
  estLat: number;
  estLon: number;
  errorEastM: number;
  errorNorthM: number;
  positionalErrorM: number;
}

export interface AccuracyReport {
  meanPositionalErrorM: number;
  rmseM: number;
  maxErrorM: number;
  p95ErrorM: number;
  targetThresholdM: number;
  meetsTarget: boolean;
  gsdCmPerPx: number;
  footprintWidthM: number;
  footprintHeightM: number;
  gcpResults: GcpEvaluationResult[];
}

export interface GeospatialFacility {
  id: string;
  name: string;
  type: 'hospital' | 'shelter' | 'ndrf_base' | 'helipad';
  lat: number;
  lon: number;
  capacity: string;
  status: 'Operational' | 'At Capacity' | 'Limited';
}

export interface RoadSegment {
  id: string;
  name: string;
  status: 'Accessible' | 'Restricted' | 'Blocked';
  coordinates: [number, number][]; // [lat, lon][]
  reason: string;
}

export interface AffectedPolygon {
  id: string;
  name: string;
  layer: 'optical' | 'sar' | 'hyperspectral';
  severity: 'Critical' | 'Major' | 'Moderate';
  areaSqKm: number;
  coordinates: [number, number][];
}

export interface EmergencyResource {
  id: string;
  name: string;
  type: 'NDRF Team' | 'Rescue Boat' | 'Helicopter' | 'Medical Unit' | 'Excavator' | 'Relief Convoy';
  baseFacility: string;
  status: 'Available' | 'Dispatched' | 'En Route';
  assignedTarget?: string;
  personnelCount: number;
}

export interface AgentTraceStep {
  stepNumber: number;
  agentName: string;
  role: string;
  inputsUsed: string;
  finding: string;
  handoffTo: string;
  confidencePct: number;
}

export interface PriorityZonePlan {
  rank: number;
  zoneName: string;
  riskLevel: 'Critical' | 'High' | 'Moderate';
  estimatedPeopleAtRisk: number;
  accessStatus: 'Accessible' | 'Restricted' | 'Cut Off';
  recommendedRoute: string;
  etaMinutes: number;
  rationale: string;
  assignedResources: string[];
}

export interface DeploymentOrder {
  orderId: string;
  resourceName: string;
  resourceType: string;
  originFacility: string;
  targetZone: string;
  routeSummary: string;
  distanceKm: number;
  etaMinutes: number;
  priority: 'Immediate' | 'Urgent' | 'Scheduled';
  justification: string;
  dispatched?: boolean;
}

export interface AgenticPlan {
  executiveBrief: string;
  generatedAt: string;
  isLiveAi: boolean;
  agentTraces: AgentTraceStep[];
  priorityZones: PriorityZonePlan[];
  deploymentOrders: DeploymentOrder[];
}

export interface DisasterMission {
  id: string;
  name: string;
  region: string;
  disasterType: 'Riverine Flood' | 'Mountain Landslide' | 'Coastal Cyclone Surge';
  isroProgramRef: string;
  mapCenter: [number, number];
  mapZoom: number;
  postImageUrl: string;
  preImageUrl?: string;
  affectedPopulation: number;
  affectedAreaSqKm: number;
  telemetry: UavTelemetry;
  intrinsics: CameraIntrinsics;
  uavFlightPath: [number, number][];
  detections: DetectionRecord[];
  gcps: GroundControlPoint[];
  facilities: GeospatialFacility[];
  roads: RoadSegment[];
  polygons: AffectedPolygon[];
  resources: EmergencyResource[];
  initialPlan: AgenticPlan;
}

export interface EdgeHardwareProfile {
  id: string;
  name: string;
  powerWatts: number;
  precision: 'FP32' | 'FP16 TensorRT' | 'INT8 TensorRT';
  modelArch: string;
  decodeMs: number;
  inferenceMs: number;
  georefMs: number;
  trackerMs: number;
  memoryGb: number;
  maxStreamRes: string;
}
