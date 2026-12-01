import { useMemo, useState } from 'react';
import { Compass, Cpu, Film, Map as MapIcon, Network } from 'lucide-react';
import TopBar from './components/TopBar';
import MissionMapView from './components/MissionMapView';
import UavAnalyticsView from './components/UavAnalyticsView';
import AgenticCommandView from './components/AgenticCommandView';
import GeoreferencingView from './components/GeoreferencingView';
import ExportsEdgeView from './components/ExportsEdgeView';
import { DISASTER_MISSIONS } from './data/missions';
import type {
  ActiveTab,
  AgenticPlan,
  CameraIntrinsics,
  DetectionRecord,
  EmergencyResource,
  UavTelemetry,
} from './types/disaster';
import {
  evaluateGeoreferencingAccuracy,
  projectPixelToGround,
} from './utils/georeferencing';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const [activeMissionId, setActiveMissionId] = useState<string>(DISASTER_MISSIONS[0].id);

  // Per-mission mutable workspace state so edits, AI detections, calibration, and dispatches persist cleanly
  const [detectionsByMission, setDetectionsByMission] = useState<Record<string, DetectionRecord[]>>(
    () =>
      Object.fromEntries(DISASTER_MISSIONS.map((m) => [m.id, m.detections]))
  );
  const [telemetryByMission, setTelemetryByMission] = useState<Record<string, UavTelemetry>>(
    () =>
      Object.fromEntries(DISASTER_MISSIONS.map((m) => [m.id, m.telemetry]))
  );
  const [intrinsicsByMission, setIntrinsicsByMission] = useState<Record<string, CameraIntrinsics>>(
    () =>
      Object.fromEntries(DISASTER_MISSIONS.map((m) => [m.id, m.intrinsics]))
  );
  const [plansByMission, setPlansByMission] = useState<Record<string, AgenticPlan>>(
    () =>
      Object.fromEntries(DISASTER_MISSIONS.map((m) => [m.id, m.initialPlan]))
  );
  const [resourcesByMission, setResourcesByMission] = useState<Record<string, EmergencyResource[]>>(
    () =>
      Object.fromEntries(DISASTER_MISSIONS.map((m) => [m.id, m.resources]))
  );
  const [roadsByMission, setRoadsByMission] = useState<Record<string, typeof DISASTER_MISSIONS[0]['roads']>>(
    () =>
      Object.fromEntries(DISASTER_MISSIONS.map((m) => [m.id, m.roads]))
  );

  const [selectedDetectionId, setSelectedDetectionId] = useState<string | null>(
    DISASTER_MISSIONS[0].detections[0]?.id ?? null
  );
  const [isAnalyzingAgents, setIsAnalyzingAgents] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);

  const activeMission = useMemo(
    () => DISASTER_MISSIONS.find((m) => m.id === activeMissionId) || DISASTER_MISSIONS[0],
    [activeMissionId]
  );

  const detections = detectionsByMission[activeMission.id] || activeMission.detections;
  const telemetry = telemetryByMission[activeMission.id] || activeMission.telemetry;
  const intrinsics = intrinsicsByMission[activeMission.id] || activeMission.intrinsics;
  const plan = plansByMission[activeMission.id] || activeMission.initialPlan;
  const resources = resourcesByMission[activeMission.id] || activeMission.resources;
  const roads = roadsByMission[activeMission.id] || activeMission.roads;

  const accuracyReport = useMemo(
    () =>
      evaluateGeoreferencingAccuracy(
        activeMission.gcps,
        telemetry,
        intrinsics,
        activeMission.telemetry,
        activeMission.intrinsics
      ),
    [activeMission.gcps, activeMission.telemetry, activeMission.intrinsics, telemetry, intrinsics]
  );

  const handleSelectMission = (missionId: string) => {
    setActiveMissionId(missionId);
    const nextMission = DISASTER_MISSIONS.find((m) => m.id === missionId);
    const nextDetections = detectionsByMission[missionId] || nextMission?.detections || [];
    setSelectedDetectionId(nextDetections[0]?.id ?? null);
    setAgentError(null);
  };

  const handleToggleRoadStatus = (roadId: string) => {
    setRoadsByMission((prev) => {
      const currentRoads = prev[activeMission.id] || activeMission.roads;
      const nextRoads = currentRoads.map((r) => {
        if (r.id !== roadId) return r;
        const nextStatus =
          r.status === 'Blocked'
            ? ('Accessible' as const)
            : r.status === 'Accessible'
            ? ('Blocked' as const)
            : ('Blocked' as const);
        return {
          ...r,
          status: nextStatus,
          reason:
            nextStatus === 'Blocked'
              ? 'Simulated field blockage / structural compromise triggered during live assessment.'
              : 'Cleared and verified passable for emergency response convoys.',
        };
      });
      return { ...prev, [activeMission.id]: nextRoads };
    });
  };

  const handleUpdateTelemetry = (next: UavTelemetry) => {
    setTelemetryByMission((prev) => ({ ...prev, [activeMission.id]: next }));
  };

  const handleUpdateIntrinsics = (next: CameraIntrinsics) => {
    setIntrinsicsByMission((prev) => ({ ...prev, [activeMission.id]: next }));
  };

  const handleResetCalibration = () => {
    setTelemetryByMission((prev) => ({ ...prev, [activeMission.id]: activeMission.telemetry }));
    setIntrinsicsByMission((prev) => ({ ...prev, [activeMission.id]: activeMission.intrinsics }));
  };

  const handleReprojectDetections = () => {
    setDetectionsByMission((prev) => {
      const current = prev[activeMission.id] || activeMission.detections;
      const updated = current.map((det) => {
        const centerU = (det.bbox[1] + det.bbox[3]) / 2;
        const centerV = (det.bbox[0] + det.bbox[2]) / 2;
        const projected = projectPixelToGround(centerU, centerV, telemetry, intrinsics);
        return {
          ...det,
          lat: Number(projected.lat.toFixed(6)),
          lon: Number(projected.lon.toFixed(6)),
        };
      });
      return { ...prev, [activeMission.id]: updated };
    });
  };

  const handleDetectionsUpdated = (newDetections: DetectionRecord[]) => {
    setDetectionsByMission((prev) => ({ ...prev, [activeMission.id]: newDetections }));
    setSelectedDetectionId(newDetections[0]?.id ?? null);
  };

  const handleRunAgentOrchestration = async (directive?: string) => {
    setActiveTab('agents');
    setIsAnalyzingAgents(true);
    setAgentError(null);

    try {
      const response = await fetch('/api/agents/orchestrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          missionSummary: {
            name: activeMission.name,
            region: activeMission.region,
            disasterType: activeMission.disasterType,
            affectedPopulation: activeMission.affectedPopulation,
            affectedAreaSqKm: activeMission.affectedAreaSqKm,
            isroProgramRef: activeMission.isroProgramRef,
          },
          detections: detections.map((d) => ({
            id: d.id,
            objectClass: d.objectClass,
            label: d.label,
            damageLevel: d.damageLevel,
            confidence: d.confidence,
            lat: d.lat,
            lon: d.lon,
            notes: d.notes,
          })),
          facilities: activeMission.facilities,
          roads: roads.map((r) => ({
            name: r.name,
            status: r.status,
            reason: r.reason,
          })),
          resources,
          meanPositionalErrorM: accuracyReport.meanPositionalErrorM,
          directive,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || `Multi-agent orchestration failed (${response.status})`);
      }

      const nextPlan: AgenticPlan = {
        executiveBrief: payload.executiveBrief || plan.executiveBrief,
        generatedAt: new Date().toISOString(),
        isLiveAi: true,
        agentTraces: Array.isArray(payload.agentTraces) && payload.agentTraces.length
          ? payload.agentTraces
          : plan.agentTraces,
        priorityZones: Array.isArray(payload.priorityZones) && payload.priorityZones.length
          ? payload.priorityZones
          : plan.priorityZones,
        deploymentOrders: Array.isArray(payload.deploymentOrders) && payload.deploymentOrders.length
          ? payload.deploymentOrders
          : plan.deploymentOrders,
      };

      setPlansByMission((prev) => ({ ...prev, [activeMission.id]: nextPlan }));
    } catch (err: unknown) {
      setAgentError(
        err instanceof Error
          ? err.message
          : 'Failed to coordinate Agentic AI response plan.'
      );
    } finally {
      setIsAnalyzingAgents(false);
    }
  };

  const handleToggleDispatch = (orderId: string, resourceName: string, targetZone: string) => {
    setPlansByMission((prev) => {
      const curr = prev[activeMission.id] || activeMission.initialPlan;
      const nextOrders = curr.deploymentOrders.map((o) =>
        o.orderId === orderId ? { ...o, dispatched: !o.dispatched } : o
      );
      return { ...prev, [activeMission.id]: { ...curr, deploymentOrders: nextOrders } };
    });

    setResourcesByMission((prev) => {
      const curr = prev[activeMission.id] || activeMission.resources;
      const nextRes = curr.map((r) => {
        if (r.name !== resourceName) return r;
        const willDispatch = r.status !== 'Dispatched';
        return {
          ...r,
          status: willDispatch ? ('Dispatched' as const) : ('Available' as const),
          assignedTarget: willDispatch ? targetZone : undefined,
        };
      });
      return { ...prev, [activeMission.id]: nextRes };
    });
  };

  const handleInspectInUav = (detectionId: string) => {
    setSelectedDetectionId(detectionId);
    setActiveTab('uav');
  };

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 flex flex-col pb-14 md:pb-0">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onRunAgenticAnalysis={() => handleRunAgentOrchestration()}
        isAnalyzingAgents={isAnalyzingAgents}
      />

      <main className="flex-1 min-h-0">
        {activeTab === 'map' && (
          <MissionMapView
            missions={DISASTER_MISSIONS}
            activeMission={activeMission}
            detections={detections}
            roads={roads}
            accuracyReport={accuracyReport}
            selectedDetectionId={selectedDetectionId}
            onSelectMission={handleSelectMission}
            onSelectDetection={setSelectedDetectionId}
            onInspectInUav={handleInspectInUav}
            onToggleRoadStatus={handleToggleRoadStatus}
            onReplanWithUpdatedRoads={() =>
              handleRunAgentOrchestration(
                `Road accessibility updated in field simulation (${roads
                  .filter((r) => r.status === 'Blocked')
                  .map((r) => r.name)
                  .join(', ') || 'all corridors clear'}). Recompute optimal rescue routes and unit assignments.`
              )
            }
          />
        )}

        {activeTab === 'uav' && (
          <UavAnalyticsView
            activeMission={activeMission}
            detections={detections}
            telemetry={telemetry}
            intrinsics={intrinsics}
            selectedDetectionId={selectedDetectionId}
            onSelectDetection={setSelectedDetectionId}
            onDetectionsUpdated={handleDetectionsUpdated}
          />
        )}

        {activeTab === 'agents' && (
          <AgenticCommandView
            activeMission={activeMission}
            plan={plan}
            resources={resources}
            detections={detections}
            accuracyReport={accuracyReport}
            isAnalyzing={isAnalyzingAgents}
            agentError={agentError}
            onRunAgentOrchestration={handleRunAgentOrchestration}
            onToggleDispatch={handleToggleDispatch}
          />
        )}

        {activeTab === 'georef' && (
          <GeoreferencingView
            activeMission={activeMission}
            telemetry={telemetry}
            intrinsics={intrinsics}
            accuracyReport={accuracyReport}
            onUpdateTelemetry={handleUpdateTelemetry}
            onUpdateIntrinsics={handleUpdateIntrinsics}
            onResetCalibration={handleResetCalibration}
            onReprojectDetections={handleReprojectDetections}
          />
        )}

        {activeTab === 'exports' && (
          <ExportsEdgeView
            activeMission={activeMission}
            detections={detections}
            telemetry={telemetry}
            intrinsics={intrinsics}
          />
        )}
      </main>

      {/* Mobile bottom tab switcher (strictly <= 56px, well within 15% mobile sticky cap) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#0E131D]/95 backdrop-blur-sm border-t border-slate-800 grid grid-cols-5"
      >
        {(
          [
            { id: 'map', label: 'Map', icon: MapIcon },
            { id: 'uav', label: 'UAV', icon: Film },
            { id: 'agents', label: 'Agents', icon: Network },
            { id: 'georef', label: 'Georef', icon: Compass },
            { id: 'exports', label: 'Export', icon: Cpu },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                active ? 'text-cyan-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
