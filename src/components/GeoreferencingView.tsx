import { useState } from 'react';
import { CheckCircle2, Compass, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import type {
  AccuracyReport,
  CameraIntrinsics,
  DisasterMission,
  UavTelemetry,
} from '../types/disaster';

interface GeoreferencingViewProps {
  activeMission: DisasterMission;
  telemetry: UavTelemetry;
  intrinsics: CameraIntrinsics;
  accuracyReport: AccuracyReport;
  onUpdateTelemetry: (next: UavTelemetry) => void;
  onUpdateIntrinsics: (next: CameraIntrinsics) => void;
  onResetCalibration: () => void;
  onReprojectDetections: () => void;
}

export default function GeoreferencingView({
  activeMission,
  telemetry,
  intrinsics,
  accuracyReport,
  onUpdateTelemetry,
  onUpdateIntrinsics,
  onResetCalibration,
  onReprojectDetections,
}: GeoreferencingViewProps) {
  const [hoveredGcpId, setHoveredGcpId] = useState<string | null>(null);
  const [reprojectedNotice, setReprojectedNotice] = useState(false);

  const handleApplyReprojection = () => {
    onReprojectDetections();
    setReprojectedNotice(true);
    window.setTimeout(() => setReprojectedNotice(false), 2400);
  };

  // SVG bullseye scatter geometry (range +/- 16 meters)
  const plotSize = 300;
  const center = plotSize / 2;
  const maxRangeM = 16;
  const pxPerMeter = (plotSize / 2 - 22) / maxRangeM;

  const hoveredGcp = accuracyReport.gcpResults.find((g) => g.id === hoveredGcpId) || null;

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-3.5rem)]">
      {/* Left Calibration & Photogrammetry Controls */}
      <aside className="w-full lg:w-[360px] shrink-0 bg-[#0E131D] border-b lg:border-b-0 lg:border-r border-slate-800 p-5 space-y-5 overflow-y-auto">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-cyan-400" />
            <span>Photogrammetric Georeferencing Lab</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Adjust UAV GNSS, gimbal attitude, and camera intrinsics to evaluate ray-plane ground coordinate projection against the 10.0 m mean positional error target.
          </p>
        </div>

        {/* UAV GNSS & Orientation */}
        <div className="space-y-3 pt-3 border-t border-slate-800">
          <div className="text-xs font-semibold text-slate-300">UAV GNSS & Gimbal Orientation</div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Altitude AGL</span>
              <span className="font-mono text-slate-100 tabular-nums">{telemetry.altitudeM} m</span>
            </div>
            <input
              type="range"
              min={50}
              max={350}
              step={5}
              value={telemetry.altitudeM}
              onChange={(e) =>
                onUpdateTelemetry({ ...telemetry, altitudeM: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Camera Pitch (Off-Nadir)</span>
              <span className="font-mono text-slate-100 tabular-nums">{telemetry.pitchDeg}°</span>
            </div>
            <input
              type="range"
              min={0}
              max={55}
              step={1}
              value={telemetry.pitchDeg}
              onChange={(e) =>
                onUpdateTelemetry({ ...telemetry, pitchDeg: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Heading / Yaw</span>
              <span className="font-mono text-slate-100 tabular-nums">{telemetry.yawDeg}°</span>
            </div>
            <input
              type="range"
              min={0}
              max={359}
              step={1}
              value={telemetry.yawDeg}
              onChange={(e) =>
                onUpdateTelemetry({ ...telemetry, yawDeg: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">GNSS Horizontal Noise (RTK/SBAS)</span>
              <span className="font-mono text-slate-100 tabular-nums">
                ±{telemetry.gnssHorizontalErrorM.toFixed(1)} m
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={12.0}
              step={0.1}
              value={telemetry.gnssHorizontalErrorM}
              onChange={(e) =>
                onUpdateTelemetry({ ...telemetry, gnssHorizontalErrorM: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">IMU Gimbal Attitude Drift</span>
              <span className="font-mono text-slate-100 tabular-nums">
                ±{telemetry.attitudeDriftDeg.toFixed(1)}°
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={4.5}
              step={0.1}
              value={telemetry.attitudeDriftDeg}
              onChange={(e) =>
                onUpdateTelemetry({ ...telemetry, attitudeDriftDeg: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>
        </div>

        {/* Camera Intrinsic Parameters */}
        <div className="space-y-3 pt-3 border-t border-slate-800">
          <div className="text-xs font-semibold text-slate-300">Camera Intrinsic Parameters</div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Focal Length (f)</span>
              <span className="font-mono text-slate-100 tabular-nums">
                {intrinsics.focalLengthMm} mm
              </span>
            </div>
            <input
              type="range"
              min={12}
              max={85}
              step={1}
              value={intrinsics.focalLengthMm}
              onChange={(e) =>
                onUpdateIntrinsics({ ...intrinsics, focalLengthMm: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Radial Distortion (k1)</span>
              <span className="font-mono text-slate-100 tabular-nums">
                {intrinsics.radialDistortionK1.toFixed(3)}
              </span>
            </div>
            <input
              type="range"
              min={-0.12}
              max={0.05}
              step={0.005}
              value={intrinsics.radialDistortionK1}
              onChange={(e) =>
                onUpdateIntrinsics({ ...intrinsics, radialDistortionK1: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1 text-[11px] font-mono text-slate-400 tabular-nums">
            <div>
              <span className="block text-slate-500">Sensor Size</span>
              <span className="text-slate-200">
                {intrinsics.sensorWidthMm} × {intrinsics.sensorHeightMm} mm
              </span>
            </div>
            <div>
              <span className="block text-slate-500">Resolution</span>
              <span className="text-slate-200">
                {intrinsics.imageWidthPx} × {intrinsics.imageHeightPx} px
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="pt-3 border-t border-slate-800 space-y-2">
          <button
            type="button"
            onClick={handleApplyReprojection}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>
              {reprojectedNotice ? 'Map Coordinates Updated' : 'Re-Project All Detections to Map'}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetCalibration}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 bg-transparent hover:bg-[#161E2E] border border-slate-800 rounded-md transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Flight Calibration</span>
          </button>
        </div>
      </aside>

      {/* Main Evaluation Stage */}
      <section className="flex-1 p-5 lg:p-6 space-y-6 overflow-y-auto bg-[#07090E]">
        {/* Header & Target Pass/Fail Banner */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-100">
              Georeferencing Accuracy Evaluation — {activeMission.name}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Ground Control Point (GCP) residual analysis validating collinearity projection against the ≤ 10.0 m mean positional error requirement.
            </p>
          </div>

          <div
            className={`px-3.5 py-2 rounded-md border text-xs font-mono font-semibold flex items-center gap-2 ${
              accuracyReport.meetsTarget
                ? 'bg-emerald-950/40 border-emerald-700/70 text-emerald-300'
                : 'bg-rose-950/40 border-rose-700/70 text-rose-300'
            }`}
          >
            {accuracyReport.meetsTarget ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-400" />
            )}
            <span>
              {accuracyReport.meetsTarget
                ? `TARGET MET · ${accuracyReport.meanPositionalErrorM.toFixed(2)} m ≤ 10.0 m`
                : `EXCEEDS TARGET · ${accuracyReport.meanPositionalErrorM.toFixed(2)} m > 10.0 m`}
            </span>
          </div>
        </div>

        {/* 4-Column Precision Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#0E131D] border border-slate-800 rounded-md p-4">
            <div className="text-xs text-slate-400">Mean Positional Error</div>
            <div className="mt-1.5 flex items-baseline">
              <span
                className={`text-2xl font-semibold font-mono tabular-nums ${
                  accuracyReport.meetsTarget ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {accuracyReport.meanPositionalErrorM.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">m</span>
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">
              Target threshold: ≤ 10.00 m
            </div>
          </div>

          <div className="bg-[#0E131D] border border-slate-800 rounded-md p-4">
            <div className="text-xs text-slate-400">Horizontal RMSE</div>
            <div className="mt-1.5 flex items-baseline">
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                {accuracyReport.rmseM.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">m</span>
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">
              P95: {accuracyReport.p95ErrorM.toFixed(2)} m · Max: {accuracyReport.maxErrorM.toFixed(2)} m
            </div>
          </div>

          <div className="bg-[#0E131D] border border-slate-800 rounded-md p-4">
            <div className="text-xs text-slate-400">Ground Sampling Distance</div>
            <div className="mt-1.5 flex items-baseline">
              <span className="text-2xl font-semibold font-mono tabular-nums text-cyan-400">
                {accuracyReport.gsdCmPerPx.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">cm/px</span>
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">
              Altitude {telemetry.altitudeM} m / f={intrinsics.focalLengthMm} mm
            </div>
          </div>

          <div className="bg-[#0E131D] border border-slate-800 rounded-md p-4">
            <div className="text-xs text-slate-400">Ground Swath Footprint</div>
            <div className="mt-1.5 flex items-baseline">
              <span className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                {accuracyReport.footprintWidthM}×{accuracyReport.footprintHeightM}
              </span>
              <span className="text-xs font-mono text-slate-400 ml-1.5">m</span>
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">
              WGS84 Datum · {accuracyReport.gcpResults.length} GCPs verified
            </div>
          </div>
        </div>

        {/* Residual Target Bullseye & Formula Explanation */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <div className="xl:col-span-5 bg-[#0E131D] border border-slate-800 rounded-md p-5 flex flex-col items-center justify-between">
            <div className="w-full flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                GCP Residual Scatter (Meters E/N)
              </h3>
              <span className="text-[11px] font-mono text-cyan-400">10 m Target Ring</span>
            </div>

            <svg
              viewBox={`0 0 ${plotSize} ${plotSize}`}
              className="w-full max-w-[290px] h-auto my-3"
              role="img"
              aria-label="Georeferencing positional error bullseye plot"
            >
              {/* Coordinate axes */}
              <line x1={center} y1={16} x2={center} y2={plotSize - 16} stroke="#1E293B" strokeWidth="1" />
              <line x1={16} y1={center} x2={plotSize - 16} y2={center} stroke="#1E293B" strokeWidth="1" />

              {/* Concentric rings: 5m, 10m target, 15m */}
              <circle cx={center} cy={center} r={5 * pxPerMeter} fill="none" stroke="#1E293B" strokeDasharray="3 3" />
              <circle
                cx={center}
                cy={center}
                r={10 * pxPerMeter}
                fill={accuracyReport.meetsTarget ? 'rgba(6, 182, 212, 0.06)' : 'rgba(239, 68, 68, 0.06)'}
                stroke={accuracyReport.meetsTarget ? '#06B6D4' : '#EF4444'}
                strokeWidth="1.5"
              />
              <circle cx={center} cy={center} r={15 * pxPerMeter} fill="none" stroke="#1E293B" />

              {/* Ring labels */}
              <text x={center + 4} y={center - 5 * pxPerMeter - 3} fill="#64748B" fontSize="9" fontFamily="IBM Plex Mono">
                5m
              </text>
              <text x={center + 4} y={center - 10 * pxPerMeter - 3} fill="#22D3EE" fontSize="9" fontFamily="IBM Plex Mono">
                10m limit
              </text>
              <text x={center + 4} y={center - 15 * pxPerMeter - 3} fill="#64748B" fontSize="9" fontFamily="IBM Plex Mono">
                15m
              </text>
              <text x={center - 3} y={12} fill="#94A3B8" fontSize="9" fontFamily="IBM Plex Mono">N</text>
              <text x={plotSize - 12} y={center + 3} fill="#94A3B8" fontSize="9" fontFamily="IBM Plex Mono">E</text>

              {/* Plot GCP residual points */}
              {accuracyReport.gcpResults.map((gcp) => {
                const clampedE = Math.max(-maxRangeM, Math.min(maxRangeM, gcp.errorEastM));
                const clampedN = Math.max(-maxRangeM, Math.min(maxRangeM, gcp.errorNorthM));
                const cx = center + clampedE * pxPerMeter;
                const cy = center - clampedN * pxPerMeter;
                const pass = gcp.positionalErrorM <= 10.0;
                const isHovered = hoveredGcpId === gcp.id;

                return (
                  <g
                    key={gcp.id}
                    onMouseEnter={() => setHoveredGcpId(gcp.id)}
                    onMouseLeave={() => setHoveredGcpId(null)}
                    className="cursor-pointer"
                  >
                    <line
                      x1={center}
                      y1={center}
                      x2={cx}
                      y2={cy}
                      stroke={pass ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.45)'}
                      strokeWidth="1"
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 6 : 4.5}
                      fill={pass ? '#10B981' : '#EF4444'}
                      stroke="#07090E"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </svg>

            <div className="w-full pt-2 border-t border-slate-800 text-[11px] font-mono text-slate-400 tabular-nums text-center">
              {hoveredGcp
                ? `${hoveredGcp.id} (${hoveredGcp.name}): ΔE ${hoveredGcp.errorEastM}m, ΔN ${hoveredGcp.errorNorthM}m → ${hoveredGcp.positionalErrorM}m`
                : 'Hover any GCP point to inspect East/North residual error vector'}
            </div>
          </div>

          {/* GCP Verification Table */}
          <div className="xl:col-span-7 bg-[#0E131D] border border-slate-800 rounded-md overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                Ground Control Point (GCP) Accuracy Table
              </h3>
              <span className="text-[11px] font-mono text-slate-400">
                Collinearity Ray-Plane Projection
              </span>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-medium">
                    <th className="py-2.5 px-4">GCP</th>
                    <th className="py-2.5 px-4">Surveyed WGS84</th>
                    <th className="py-2.5 px-4">Estimated WGS84</th>
                    <th className="py-2.5 px-4 text-right">Error (m)</th>
                    <th className="py-2.5 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {accuracyReport.gcpResults.map((gcp) => {
                    const pass = gcp.positionalErrorM <= 10.0;
                    return (
                      <tr
                        key={gcp.id}
                        onMouseEnter={() => setHoveredGcpId(gcp.id)}
                        onMouseLeave={() => setHoveredGcpId(null)}
                        className="hover:bg-[#131926]"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-mono text-cyan-400">{gcp.id}</div>
                          <div className="text-[11px] text-slate-400">{gcp.name}</div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-300 tabular-nums">
                          {gcp.trueLat.toFixed(5)}°N, {gcp.trueLon.toFixed(5)}°E
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-300 tabular-nums">
                          {gcp.estLat.toFixed(5)}°N, {gcp.estLon.toFixed(5)}°E
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums ${
                            pass ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {gcp.positionalErrorM.toFixed(2)} m
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono text-[11px] ${
                            pass ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {pass ? 'Pass' : 'Exceeds'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
