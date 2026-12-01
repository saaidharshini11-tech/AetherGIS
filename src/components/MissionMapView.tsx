import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Crosshair,
  ExternalLink,
  Layers,
  MapPin,
  Navigation,
  RefreshCw,
  Route,
  Satellite,
  Zap,
} from 'lucide-react';
import type {
  AccuracyReport,
  DetectionRecord,
  DisasterMission,
  RoadSegment,
} from '../types/disaster';
import { haversineDistanceM } from '../utils/georeferencing';

interface MissionMapViewProps {
  missions: DisasterMission[];
  activeMission: DisasterMission;
  detections: DetectionRecord[];
  roads: RoadSegment[];
  accuracyReport: AccuracyReport;
  selectedDetectionId: string | null;
  onSelectMission: (missionId: string) => void;
  onSelectDetection: (id: string | null) => void;
  onInspectInUav: (detectionId: string) => void;
  onToggleRoadStatus: (roadId: string) => void;
  onReplanWithUpdatedRoads: () => void;
}

const DAMAGE_COLORS: Record<string, string> = {
  critical: '#EF4444',
  major: '#F59E0B',
  minor: '#38BDF8',
  intact: '#10B981',
};

const ROAD_COLORS: Record<string, string> = {
  Accessible: '#10B981',
  Restricted: '#F59E0B',
  Blocked: '#EF4444',
};

export default function MissionMapView({
  missions,
  activeMission,
  detections,
  roads,
  accuracyReport,
  selectedDetectionId,
  onSelectMission,
  onSelectDetection,
  onInspectInUav,
  onToggleRoadStatus,
  onReplanWithUpdatedRoads,
}: MissionMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);

  const [basemap, setBasemap] = useState<'satellite' | 'tactical'>('satellite');
  const [tileFallbackActive, setTileFallbackActive] = useState(false);
  const [showOrthoOverlay, setShowOrthoOverlay] = useState(true);
  const [showDetections, setShowDetections] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  const [showOptimalRoute, setShowOptimalRoute] = useState(true);
  const [showSarLayer, setShowSarLayer] = useState(true);
  const [showHyperspectral, setShowHyperspectral] = useState(true);
  const [showFacilities, setShowFacilities] = useState(true);
  const [showFlightPath, setShowFlightPath] = useState(true);
  const [roadsModified, setRoadsModified] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number }>({
    lat: activeMission.mapCenter[0],
    lon: activeMission.mapCenter[1],
  });

  // Reset modified badge when switching scenario
  useEffect(() => {
    setRoadsModified(false);
  }, [activeMission.id]);

  // Dynamically compute optimal emergency dispatch corridor from nearest operational origin to priority target
  const optimalRescueRoute = useMemo(() => {
    const priorityTarget =
      detections.find((d) => d.objectClass === 'person' && d.damageLevel === 'critical') ||
      detections.find((d) => d.damageLevel === 'critical') ||
      detections[0];

    if (!priorityTarget) return null;

    const accessibleRoads = roads.filter((r) => r.status === 'Accessible');
    const ndrfBase =
      activeMission.facilities.find((f) => f.type === 'ndrf_base') ||
      activeMission.facilities[0];
    const helipad =
      activeMission.facilities.find((f) => f.type === 'helipad') ||
      activeMission.facilities[0];

    if (accessibleRoads.length > 0 && ndrfBase) {
      // Route along the primary accessible road corridor from NDRF base -> staging waypoint -> target
      const primaryRoad = accessibleRoads[0];
      const stagingPt = primaryRoad.coordinates[Math.floor(primaryRoad.coordinates.length / 2)];
      const path: [number, number][] = [
        [ndrfBase.lat, ndrfBase.lon],
        stagingPt,
        [priorityTarget.lat, priorityTarget.lon],
      ];
      const leg1 = haversineDistanceM(ndrfBase.lat, ndrfBase.lon, stagingPt[0], stagingPt[1]);
      const leg2 = haversineDistanceM(stagingPt[0], stagingPt[1], priorityTarget.lat, priorityTarget.lon);
      const distKm = (leg1 + leg2) / 1000;
      const etaMin = Math.max(3, Math.round((distKm / 22) * 60 + 3));

      return {
        mode: 'Ground + Boat Staging Corridor' as const,
        originName: ndrfBase.name,
        targetName: priorityTarget.label,
        viaName: primaryRoad.name,
        distanceKm: distKm,
        etaMinutes: etaMin,
        coordinates: path,
        color: '#22D3EE',
      };
    }

    // All ground corridors blocked: automatically reroute via direct Helipad Airlift corridor
    const origin = helipad || ndrfBase;
    if (!origin) return null;
    const distKm =
      haversineDistanceM(origin.lat, origin.lon, priorityTarget.lat, priorityTarget.lon) / 1000;
    const etaMin = Math.max(2, Math.round((distKm / 120) * 60 + 3));

    return {
      mode: 'Direct Airlift Bypass (All Roads Blocked)' as const,
      originName: origin.name,
      targetName: priorityTarget.label,
      viaName: 'Unobstructed Aerial Track',
      distanceKm: distKm,
      etaMinutes: etaMin,
      coordinates: [
        [origin.lat, origin.lon],
        [priorityTarget.lat, priorityTarget.lon],
      ] as [number, number][],
      color: '#F59E0B',
    };
  }, [activeMission.facilities, detections, roads]);

  // Initialize Leaflet map + ResizeObserver
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: activeMission.mapCenter,
      zoom: activeMission.mapZoom,
      zoomControl: true,
      preferCanvas: true,
    });

    const overlayGroup = L.layerGroup().addTo(map);
    overlayGroupRef.current = overlayGroup;
    mapRef.current = map;

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setCursorCoords({ lat: e.latlng.lat, lon: e.latlng.lng });
    });

    const invalidate = () => {
      if (mapRef.current) {
        mapRef.current.invalidateSize({ animate: false });
      }
    };

    const rafId = window.requestAnimationFrame(invalidate);
    const t1 = window.setTimeout(invalidate, 180);
    const t2 = window.setTimeout(invalidate, 500);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => invalidate());
      observer.observe(container);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      overlayGroupRef.current = null;
      tileLayerRef.current = null;
    };
  }, []);

  // Update basemap tiles with automatic OSM fallback
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    const useOsmFallback = basemap === 'satellite' && tileFallbackActive;

    const url =
      basemap === 'satellite' && !useOsmFallback
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

    const attribution =
      basemap === 'satellite' && !useOsmFallback
        ? 'Imagery © Esri / ISRO EO Mission View'
        : '© OpenStreetMap contributors';

    let errorCount = 0;
    const layer = L.tileLayer(url, {
      attribution,
      maxZoom: 19,
      crossOrigin: true,
    });

    layer.on('tileerror', () => {
      errorCount += 1;
      if (basemap === 'satellite' && !tileFallbackActive && errorCount >= 4) {
        setTileFallbackActive(true);
      }
    });

    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [basemap, tileFallbackActive]);

  // Recenter smoothly when switching mission
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(activeMission.mapCenter, activeMission.mapZoom, { animate: true });
    map.invalidateSize({ animate: false });
    setCursorCoords({ lat: activeMission.mapCenter[0], lon: activeMission.mapCenter[1] });
  }, [activeMission.id, activeMission.mapCenter, activeMission.mapZoom]);

  // Render vector overlays + dynamic optimal rescue route
  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group) return;
    group.clearLayers();

    // 0. Geo-registered UAV/Satellite Mission Orthophoto Footprint
    if (showOrthoOverlay) {
      const [cLat, cLon] = activeMission.mapCenter;
      const orthoBounds: L.LatLngBoundsExpression = [
        [cLat - 0.0022, cLon - 0.0036],
        [cLat + 0.0022, cLon + 0.0036],
      ];
      L.imageOverlay(activeMission.postImageUrl, orthoBounds, {
        opacity: 0.72,
        interactive: false,
      }).addTo(group);

      L.rectangle(orthoBounds, {
        color: '#22D3EE',
        weight: 1.5,
        dashArray: '4 4',
        fill: false,
        interactive: false,
      }).addTo(group);
    }

    // 1. Affected area polygons
    activeMission.polygons.forEach((poly) => {
      if (poly.layer === 'sar' && !showSarLayer) return;
      if (poly.layer === 'optical' && !showSarLayer) return;
      if (poly.layer === 'hyperspectral' && !showHyperspectral) return;

      const color =
        poly.layer === 'sar'
          ? '#06B6D4'
          : poly.layer === 'hyperspectral'
          ? '#F59E0B'
          : '#EF4444';

      L.polygon(poly.coordinates, {
        color,
        weight: 2,
        dashArray: poly.layer === 'hyperspectral' ? '6 4' : undefined,
        fillColor: color,
        fillOpacity: poly.layer === 'sar' ? 0.2 : 0.16,
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#F8FAFC;">${poly.name}</strong><br/>
            <span style="color:#94A3B8;">Layer:</span> ${poly.layer.toUpperCase()} ·
            <span style="color:#94A3B8;">Area:</span> ${poly.areaSqKm.toFixed(2)} km²<br/>
            <span style="color:#94A3B8;">Severity:</span> ${poly.severity}
          </div>`
        )
        .addTo(group);
    });

    // 2. Road Accessibility Graph (live state)
    if (showRoads) {
      roads.forEach((road) => {
        const color = ROAD_COLORS[road.status] || '#94A3B8';
        L.polyline(road.coordinates, {
          color,
          weight: road.status === 'Blocked' ? 5 : 4,
          opacity: 0.95,
          dashArray: road.status === 'Restricted' ? '8 6' : undefined,
        })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.45;">
              <strong style="color:#F8FAFC;">${road.name}</strong><br/>
              <span style="color:${color};font-weight:600;">${road.status}</span><br/>
              <span style="color:#CBD5E1;">${road.reason}</span>
            </div>`
          )
          .addTo(group);
      });
    }

    // 3. Live Computed Optimal Rescue Route
    if (showOptimalRoute && optimalRescueRoute) {
      L.polyline(optimalRescueRoute.coordinates, {
        color: optimalRescueRoute.color,
        weight: 4,
        dashArray: '10 6',
        opacity: 0.98,
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#22D3EE;">Computed Optimal Rescue Route</strong><br/>
            <span style="color:#F8FAFC;">${optimalRescueRoute.mode}</span><br/>
            <span style="color:#94A3B8;">From:</span> ${optimalRescueRoute.originName}<br/>
            <span style="color:#94A3B8;">To:</span> ${optimalRescueRoute.targetName}<br/>
            <span style="font-family:'IBM Plex Mono',monospace;color:#38BDF8;">${optimalRescueRoute.distanceKm.toFixed(2)} km · ETA ${optimalRescueRoute.etaMinutes} min</span>
          </div>`
        )
        .addTo(group);
    }

    // 4. UAV Flight Track
    if (showFlightPath && activeMission.uavFlightPath.length > 1) {
      L.polyline(activeMission.uavFlightPath, {
        color: '#94A3B8',
        weight: 2,
        dashArray: '4 6',
        opacity: 0.75,
      })
        .bindPopup(
          `<div style="font-size:12px;">
            <strong>${activeMission.telemetry.platformName}</strong><br/>
            Altitude: ${activeMission.telemetry.altitudeM} m AGL · Yaw: ${activeMission.telemetry.yawDeg}°
          </div>`
        )
        .addTo(group);
    }

    // 5. Critical Facilities
    if (showFacilities) {
      activeMission.facilities.forEach((fac) => {
        const code =
          fac.type === 'hospital'
            ? 'H'
            : fac.type === 'ndrf_base'
            ? 'N'
            : fac.type === 'helipad'
            ? 'L'
            : 'S';
        const bg =
          fac.type === 'hospital'
            ? '#0284C7'
            : fac.type === 'ndrf_base'
            ? '#0D9488'
            : fac.type === 'helipad'
            ? '#6366F1'
            : '#2563EB';

        const icon = L.divIcon({
          className: '',
          html: `<div style="width:26px;height:26px;border-radius:4px;background:${bg};border:1.5px solid #F8FAFC;color:#FFFFFF;font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.65);">${code}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });

        L.marker([fac.lat, fac.lon], { icon })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.45;">
              <strong style="color:#F8FAFC;">${fac.name}</strong><br/>
              <span style="color:#94A3B8;">Status:</span> ${fac.status} · ${fac.capacity}<br/>
              <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:#38BDF8;">${fac.lat.toFixed(5)}°N, ${fac.lon.toFixed(5)}°E</span>
            </div>`
          )
          .addTo(group);
      });
    }

    // 6. Georeferenced Detections
    if (showDetections) {
      detections.forEach((det) => {
        const color = DAMAGE_COLORS[det.damageLevel] || '#38BDF8';
        const isSelected = det.id === selectedDetectionId;

        const marker = L.circleMarker([det.lat, det.lon], {
          radius: isSelected ? 10 : 7.5,
          color: isSelected ? '#FFFFFF' : '#07090E',
          weight: isSelected ? 2.5 : 2,
          fillColor: color,
          fillOpacity: 0.92,
        })
          .bindPopup(
            `<div style="font-size:12px;line-height:1.45;min-width:210px;">
              <strong style="color:#F8FAFC;">${det.label}</strong><br/>
              <span style="color:#94A3B8;">Class:</span> ${det.objectClass.replace('_', ' ')} ·
              <span style="color:${color};font-weight:600;">${det.damageLevel.toUpperCase()}</span><br/>
              <span style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:#38BDF8;">${det.lat.toFixed(5)}°N, ${det.lon.toFixed(5)}°E</span><br/>
              <span style="color:#CBD5E1;">${det.notes}</span>
            </div>`
          )
          .on('click', () => {
            onSelectDetection(det.id);
          });

        marker.addTo(group);
      });
    }
  }, [
    activeMission,
    detections,
    roads,
    optimalRescueRoute,
    selectedDetectionId,
    showOrthoOverlay,
    showDetections,
    showRoads,
    showOptimalRoute,
    showSarLayer,
    showHyperspectral,
    showFacilities,
    showFlightPath,
    onSelectDetection,
  ]);

  // Pan smoothly to selected detection
  useEffect(() => {
    if (!selectedDetectionId || !mapRef.current) return;
    const det = detections.find((d) => d.id === selectedDetectionId);
    if (det) {
      mapRef.current.panTo([det.lat, det.lon], { animate: true });
    }
  }, [selectedDetectionId, detections]);

  const selectedDetection = detections.find((d) => d.id === selectedDetectionId) || null;
  const criticalCount = detections.filter((d) => d.damageLevel === 'critical').length;
  const blockedRoadsCount = roads.filter((r) => r.status === 'Blocked').length;

  return (
    <div className="flex flex-col md:flex-row md:h-[calc(100vh-3.5rem)] md:overflow-hidden">
      {/* Main Map Stage */}
      <section className="order-1 md:order-2 flex-1 flex flex-col min-w-0 bg-[#07090E] relative">
        {/* Top Context & Active Rescue Route Ribbon */}
        <div className="px-4 py-2.5 bg-[#0E131D] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-300 min-w-0">
            <Satellite className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="font-semibold text-slate-100 truncate">{activeMission.name}</span>
            {optimalRescueRoute && (
              <>
                <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
                <span className="text-cyan-300 font-mono text-[11px] truncate hidden sm:inline">
                  Active Route: {optimalRescueRoute.mode} ({optimalRescueRoute.distanceKm.toFixed(2)} km · ETA {optimalRescueRoute.etaMinutes}m)
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-4 font-mono text-[11px] text-slate-300 tabular-nums">
            <span className="flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
              {cursorCoords.lat.toFixed(5)}°N, {cursorCoords.lon.toFixed(5)}°E
            </span>
          </div>
        </div>

        {/* Guaranteed-Height Map Canvas Container */}
        <div className="relative w-full h-[58vh] min-h-[430px] md:h-auto md:flex-1">
          <div ref={mapContainerRef} className="absolute inset-0 w-full h-full z-0" />

          {/* Legend Overlay */}
          <div className="absolute bottom-4 left-4 z-[1000] bg-[#0E131D]/92 backdrop-blur-sm border border-slate-700/80 rounded-md px-3.5 py-2.5 text-[11px] text-slate-300 space-y-1.5 pointer-events-auto">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <Route className="w-3.5 h-3.5 text-cyan-400" />
              <span>Map Key</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-emerald-400 font-medium">━ Accessible</span>
              <span className="text-amber-400 font-medium">┄ Restricted</span>
              <span className="text-rose-400 font-medium">━ Blocked</span>
              <span className="text-cyan-300 font-medium">┅ Optimal Rescue</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400 font-mono">
              <span>[H] Hospital</span>
              <span>[N] NDRF</span>
              <span>[S] Shelter</span>
              <span>[L] Helipad</span>
            </div>
          </div>

          {/* Selected Detection Detail Card */}
          {selectedDetection && (
            <div className="absolute top-4 right-4 z-[1000] w-72 sm:w-80 max-w-[calc(100%-2rem)] bg-[#0E131D]/95 backdrop-blur-sm border border-slate-700 rounded-md p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-cyan-400">
                    {selectedDetection.id} · {selectedDetection.objectClass.replace('_', ' ')}
                  </div>
                  <h4 className="text-sm font-semibold text-slate-100 mt-0.5">
                    {selectedDetection.label}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectDetection(null)}
                  className="text-xs text-slate-400 hover:text-slate-100 px-1.5 py-0.5 cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                {selectedDetection.notes}
              </p>
              <div className="mt-3 pt-3 border-t border-slate-800 grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block">Ground Coordinate</span>
                  <span className="text-slate-200">
                    {selectedDetection.lat.toFixed(5)}°N, {selectedDetection.lon.toFixed(5)}°E
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Severity / Conf.</span>
                  <span className="text-slate-200 capitalize">
                    {selectedDetection.damageLevel} · {(selectedDetection.confidence * 100).toFixed(1)}%
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onInspectInUav(selectedDetection.id)}
                className="mt-3 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-cyan-300 bg-[#161E2E] hover:bg-slate-800 border border-slate-700 rounded-md transition-colors cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Inspect Bounding Box in UAV Feed</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Left Control & Spatial Inspector Column */}
      <aside className="order-2 md:order-1 w-full md:w-[310px] lg:w-[350px] shrink-0 bg-[#0E131D] border-t md:border-t-0 md:border-r border-slate-800 flex flex-col md:overflow-y-auto">
        {/* Mission Selector */}
        <div className="p-4 border-b border-slate-800">
          <h2 className="text-xs font-semibold text-slate-400 tracking-wide mb-2.5">
            Active Disaster Scenario
          </h2>
          <div className="space-y-1.5">
            {missions.map((m) => {
              const active = m.id === activeMission.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMission(m.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#161E2E] border-cyan-500/60 text-slate-100'
                      : 'bg-transparent border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-[#131926]'
                  }`}
                >
                  <div className="text-sm font-semibold leading-snug">{m.name}</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {m.disasterType} · {m.region}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quantitative Spatial Summary */}
        <div className="p-4 border-b border-slate-800 grid grid-cols-2 gap-4">
          <div>
            <div className="text-xs text-slate-400">Affected Area</div>
            <div className="mt-1 flex items-baseline">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-100">
                {activeMission.affectedAreaSqKm.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1">km²</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Exposed Population</div>
            <div className="mt-1 flex items-baseline">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-100">
                {activeMission.affectedPopulation.toLocaleString()}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1">est</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Critical Detections</div>
            <div className="mt-1 flex items-baseline">
              <span className="text-xl font-semibold font-mono tabular-nums text-rose-400">
                {criticalCount}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1">/ {detections.length}</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Mean Pos. Error</div>
            <div className="mt-1 flex items-baseline">
              <span
                className={`text-xl font-semibold font-mono tabular-nums ${
                  accuracyReport.meetsTarget ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {accuracyReport.meanPositionalErrorM.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1">m (≤10m)</span>
            </div>
          </div>
        </div>

        {/* Interactive Road Blockage & Dynamic Rerouting Simulator */}
        <div className="p-4 border-b border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-cyan-400" />
              <span>Live Road Access Simulator</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-500">Click to toggle</span>
          </div>

          <div className="space-y-1.5">
            {roads.map((road) => {
              const tone =
                road.status === 'Accessible'
                  ? 'text-emerald-400 border-emerald-900/60 hover:border-emerald-600'
                  : road.status === 'Restricted'
                  ? 'text-amber-400 border-amber-900/60 hover:border-amber-600'
                  : 'text-rose-400 border-rose-900/60 hover:border-rose-600';

              return (
                <button
                  key={road.id}
                  type="button"
                  onClick={() => {
                    onToggleRoadStatus(road.id);
                    setRoadsModified(true);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md bg-[#07090E] border text-left transition-colors cursor-pointer ${tone}`}
                >
                  <span className="text-xs text-slate-200 truncate">{road.name}</span>
                  <span className="font-mono text-[11px] font-semibold shrink-0">
                    {road.status}
                  </span>
                </button>
              );
            })}
          </div>

          {roadsModified && (
            <button
              type="button"
              onClick={onReplanWithUpdatedRoads}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-Plan AI Agents with Updated Roads</span>
            </button>
          )}
        </div>

        {/* Multisource Layer Controls */}
        <div className="p-4 border-b border-slate-800">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              <span>Geospatial & EO Layers</span>
            </h3>
            <div className="flex items-center gap-1 p-0.5 bg-[#07090E] rounded-md border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setTileFallbackActive(false);
                  setBasemap('satellite');
                }}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  basemap === 'satellite'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Satellite
              </button>
              <button
                type="button"
                onClick={() => setBasemap('tactical')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  basemap === 'tactical'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Road Map
              </button>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            {[
              { label: 'Computed Rescue Route', checked: showOptimalRoute, toggle: () => setShowOptimalRoute((v) => !v), meta: optimalRescueRoute ? `${optimalRescueRoute.etaMinutes}m` : '—' },
              { label: 'UAV Orthophoto Footprint', checked: showOrthoOverlay, toggle: () => setShowOrthoOverlay((v) => !v), meta: 'Geo-Ref' },
              { label: 'Georeferenced Detections', checked: showDetections, toggle: () => setShowDetections((v) => !v), meta: `${detections.length} pts` },
              { label: 'Road Accessibility Graph', checked: showRoads, toggle: () => setShowRoads((v) => !v), meta: `${blockedRoadsCount} blocked` },
              { label: 'SAR / Optical Extent Mask', checked: showSarLayer, toggle: () => setShowSarLayer((v) => !v), meta: 'EOS-04' },
              { label: 'Hyperspectral Debris / Soil', checked: showHyperspectral, toggle: () => setShowHyperspectral((v) => !v), meta: 'SWIR' },
              { label: 'Hospitals, Shelters & NDRF', checked: showFacilities, toggle: () => setShowFacilities((v) => !v), meta: `${activeMission.facilities.length} sites` },
              { label: 'UAV Flight Corridor', checked: showFlightPath, toggle: () => setShowFlightPath((v) => !v), meta: `${activeMission.telemetry.altitudeM} m` },
            ].map((layer) => (
              <label
                key={layer.label}
                className="flex items-center justify-between py-1 text-slate-300 cursor-pointer hover:text-slate-100"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={layer.checked}
                    onChange={layer.toggle}
                    className="rounded border-slate-700 bg-[#07090E] text-cyan-400 focus:ring-cyan-500"
                  />
                  <span>{layer.label}</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500">{layer.meta}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Georeferenced Detection Feed */}
        <div className="p-4 flex-1">
          <h3 className="text-xs font-semibold text-slate-400 mb-2.5 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-cyan-400" />
            <span>Georeferenced Detections</span>
          </h3>
          <div className="divide-y divide-slate-800/80">
            {detections.map((det) => {
              const selected = det.id === selectedDetectionId;
              const tone =
                det.damageLevel === 'critical'
                  ? 'text-rose-400'
                  : det.damageLevel === 'major'
                  ? 'text-amber-400'
                  : det.damageLevel === 'minor'
                  ? 'text-sky-400'
                  : 'text-emerald-400';

              return (
                <button
                  key={det.id}
                  type="button"
                  onClick={() => onSelectDetection(det.id)}
                  className={`w-full text-left py-2.5 px-2 transition-colors cursor-pointer ${
                    selected ? 'bg-[#161E2E]' : 'hover:bg-[#131926]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100 truncate">{det.label}</span>
                    <span className={`text-[11px] font-mono font-medium shrink-0 ${tone}`}>
                      {det.damageLevel}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] font-mono text-slate-400 tabular-nums">
                    {det.lat.toFixed(5)}°N, {det.lon.toFixed(5)}°E · {(det.confidence * 100).toFixed(0)}%
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
