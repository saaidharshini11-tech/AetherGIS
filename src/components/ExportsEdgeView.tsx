import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  Download,
  FileJson,
  FileSpreadsheet,
  Search,
} from 'lucide-react';
import type {
  CameraIntrinsics,
  DetectionRecord,
  DisasterMission,
  EdgeHardwareProfile,
  UavTelemetry,
} from '../types/disaster';
import { EDGE_HARDWARE_PROFILES, TECHNICAL_GLOSSARY } from '../data/missions';
import {
  buildCSV,
  buildGeoJSON,
  triggerFileDownload,
} from '../utils/georeferencing';

interface ExportsEdgeViewProps {
  activeMission: DisasterMission;
  detections: DetectionRecord[];
  telemetry: UavTelemetry;
  intrinsics: CameraIntrinsics;
}

export default function ExportsEdgeView({
  activeMission,
  detections,
  telemetry,
  intrinsics,
}: ExportsEdgeViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    EDGE_HARDWARE_PROFILES[0].id
  );
  const [copiedGeoJson, setCopiedGeoJson] = useState(false);

  const filteredDetections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return detections;
    return detections.filter(
      (d) =>
        d.label.toLowerCase().includes(q) ||
        d.objectClass.toLowerCase().includes(q) ||
        d.damageLevel.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q)
    );
  }, [detections, searchQuery]);

  const geoJsonString = useMemo(
    () => buildGeoJSON(activeMission.name, filteredDetections, telemetry, intrinsics),
    [activeMission.name, filteredDetections, telemetry, intrinsics]
  );

  const handleDownloadGeoJSON = () => {
    triggerFileDownload(
      geoJsonString,
      `${activeMission.id}_detections.geojson`,
      'application/geo+json;charset=utf-8'
    );
  };

  const handleDownloadCSV = () => {
    const csv = buildCSV(filteredDetections);
    triggerFileDownload(
      csv,
      `${activeMission.id}_detections.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleCopyGeoJSON = () => {
    navigator.clipboard.writeText(geoJsonString).then(() => {
      setCopiedGeoJson(true);
      window.setTimeout(() => setCopiedGeoJson(false), 1800);
    });
  };

  const activeProfile: EdgeHardwareProfile =
    EDGE_HARDWARE_PROFILES.find((p) => p.id === selectedProfileId) ||
    EDGE_HARDWARE_PROFILES[0];

  const totalLatencyMs =
    activeProfile.decodeMs +
    activeProfile.inferenceMs +
    activeProfile.georefMs +
    activeProfile.trackerMs;
  const throughputFps = 1000 / totalLatencyMs;
  const fpsPerWatt = throughputFps / activeProfile.powerWatts;

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-8">
      {/* Section 1: Georeferenced Detection Records & GeoJSON / CSV Export */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-100">
              01. Georeferenced Detection Records & GIS Export
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Standardised RFC 7946 GeoJSON and CSV tables containing object class, normalized bounding boxes, WGS84 ground coordinates, and capture timestamps.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter class, damage, ID..."
                className="pl-8 pr-3 py-2 text-xs bg-[#0E131D] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 w-52"
              />
            </div>

            <button
              type="button"
              onClick={handleDownloadGeoJSON}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Export GeoJSON</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-100 bg-[#161E2E] hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-400" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Structured Table */}
          <div className="xl:col-span-7 bg-[#0E131D] border border-slate-800 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-medium">
                    <th className="py-2.5 px-4">ID</th>
                    <th className="py-2.5 px-4">Class & Label</th>
                    <th className="py-2.5 px-4">Damage</th>
                    <th className="py-2.5 px-4 text-right">Lat / Lon</th>
                    <th className="py-2.5 px-4 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredDetections.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No georeferenced records match "{searchQuery}".
                      </td>
                    </tr>
                  ) : (
                    filteredDetections.map((det) => (
                      <tr key={det.id} className="hover:bg-[#131926]">
                        <td className="py-2.5 px-4 font-mono text-cyan-400">{det.id}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-100">{det.label}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {det.objectClass} · BBox [{det.bbox.join(', ')}] · {det.source}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono capitalize text-slate-300">
                          {det.damageLevel}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                          {det.lat.toFixed(5)}, {det.lon.toFixed(5)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {det.timestamp.slice(11, 19)} UTC
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live RFC 7946 GeoJSON Preview */}
          <div className="xl:col-span-5 bg-[#0E131D] border border-slate-800 rounded-md flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                <span>RFC 7946 GeoJSON Payload Preview</span>
              </span>
              <button
                type="button"
                onClick={handleCopyGeoJSON}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-cyan-300 border border-slate-800 rounded cursor-pointer"
              >
                {copiedGeoJson ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-[11px] font-mono text-slate-300 overflow-auto max-h-[340px] leading-relaxed bg-[#07090E]">
              {geoJsonString}
            </pre>
          </div>
        </div>
      </section>

      {/* Section 2: Edge-Optimised Embedded GPU Video Processing Pipeline */}
      <section className="space-y-4 pt-6 border-t border-slate-800">
        <div>
          <h2 className="text-xl font-semibold text-slate-100 flex items-center gap-2">
            <Cpu className="w-5 h-5 text-cyan-400" />
            <span>02. Edge-Optimised Embedded GPU Inference Pipeline</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            End-to-end onboard UAV video analytics latency budget across embedded GPU payloads and TensorRT quantization modes.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Profile Selector */}
          <div className="lg:col-span-5 space-y-2">
            {EDGE_HARDWARE_PROFILES.map((profile) => {
              const selected = profile.id === activeProfile.id;
              const profileTotal =
                profile.decodeMs + profile.inferenceMs + profile.georefMs + profile.trackerMs;
              const fps = (1000 / profileTotal).toFixed(1);

              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => setSelectedProfileId(profile.id)}
                  className={`w-full text-left p-4 rounded-md border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#161E2E] border-cyan-500/60'
                      : 'bg-[#0E131D] border-slate-800 hover:bg-[#131926]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-100">{profile.name}</span>
                    <span className="font-mono text-xs text-cyan-400 tabular-nums shrink-0">
                      {fps} FPS
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400 font-mono">
                    {profile.precision} · {profile.modelArch} · {profile.powerWatts}W TDP
                  </div>
                </button>
              );
            })}
          </div>

          {/* Detailed Pipeline Stage Breakdown */}
          <div className="lg:col-span-7 bg-[#0E131D] border border-slate-800 rounded-md p-5 flex flex-col justify-between space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-400">End-to-End Latency</div>
                <div className="mt-1 flex items-baseline">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                    {totalLatencyMs.toFixed(1)}
                  </span>
                  <span className="text-xs font-mono text-slate-400 ml-1">ms</span>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Real-Time Throughput</div>
                <div className="mt-1 flex items-baseline">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-cyan-400">
                    {throughputFps.toFixed(1)}
                  </span>
                  <span className="text-xs font-mono text-slate-400 ml-1">FPS</span>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Power Efficiency</div>
                <div className="mt-1 flex items-baseline">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-emerald-400">
                    {fpsPerWatt.toFixed(2)}
                  </span>
                  <span className="text-xs font-mono text-slate-400 ml-1">FPS/W</span>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">VRAM Footprint</div>
                <div className="mt-1 flex items-baseline">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                    {activeProfile.memoryGb.toFixed(1)}
                  </span>
                  <span className="text-xs font-mono text-slate-400 ml-1">GB</span>
                </div>
              </div>
            </div>

            {/* Stacked Latency Bar */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">
                  Per-Frame Stage Breakdown ({activeProfile.maxStreamRes})
                </span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {totalLatencyMs.toFixed(1)} ms / frame (Target &lt; 33.3 ms for 30 FPS)
                </span>
              </div>

              <div className="h-4 w-full bg-[#07090E] rounded-sm overflow-hidden flex border border-slate-800">
                <div
                  style={{ width: `${(activeProfile.decodeMs / totalLatencyMs) * 100}%` }}
                  className="bg-sky-500 h-full"
                  title={`NVDEC Video Decode: ${activeProfile.decodeMs} ms`}
                />
                <div
                  style={{ width: `${(activeProfile.inferenceMs / totalLatencyMs) * 100}%` }}
                  className="bg-cyan-400 h-full"
                  title={`TensorRT Detection & Damage: ${activeProfile.inferenceMs} ms`}
                />
                <div
                  style={{ width: `${(activeProfile.georefMs / totalLatencyMs) * 100}%` }}
                  className="bg-emerald-400 h-full"
                  title={`Photogrammetric Georeferencing: ${activeProfile.georefMs} ms`}
                />
                <div
                  style={{ width: `${(activeProfile.trackerMs / totalLatencyMs) * 100}%` }}
                  className="bg-amber-400 h-full"
                  title={`ByteTrack + HUD Overlay: ${activeProfile.trackerMs} ms`}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-[11px] font-mono tabular-nums">
                <div>
                  <span className="text-sky-400">■</span> NVDEC Decode: {activeProfile.decodeMs} ms
                </div>
                <div>
                  <span className="text-cyan-400">■</span> Vision Model: {activeProfile.inferenceMs} ms
                </div>
                <div>
                  <span className="text-emerald-400">■</span> Ray Georef: {activeProfile.georefMs} ms
                </div>
                <div>
                  <span className="text-amber-400">■</span> Tracker/HUD: {activeProfile.trackerMs} ms
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: ISRO DMSP Linkage & Technical Reference Glossary */}
      <section className="space-y-4 pt-6 border-t border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            03. ISRO Disaster Management Support Programme Alignment & Glossary
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Designed to integrate current and future Indian Earth Observation data streams (Cartosat-3, EOS-04 C-Band SAR, Resourcesat-2A, and hyperspectral payloads) with tactical UAV edge analytics.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4 bg-[#0E131D] border border-slate-800 rounded-md p-5">
          {TECHNICAL_GLOSSARY.map((item) => (
            <div key={item.term} className="space-y-1">
              <div className="text-xs font-semibold text-cyan-300">{item.term}</div>
              <p className="text-xs text-slate-400 leading-relaxed">{item.definition}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
