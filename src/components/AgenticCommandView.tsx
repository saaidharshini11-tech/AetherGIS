import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Loader2,
  Send,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import type {
  AccuracyReport,
  AgenticPlan,
  DetectionRecord,
  DisasterMission,
  EmergencyResource,
} from '../types/disaster';
import { triggerFileDownload } from '../utils/georeferencing';

interface AgenticCommandViewProps {
  activeMission: DisasterMission;
  plan: AgenticPlan;
  resources: EmergencyResource[];
  detections: DetectionRecord[];
  accuracyReport: AccuracyReport;
  isAnalyzing: boolean;
  agentError: string | null;
  onRunAgentOrchestration: (directive?: string) => void;
  onToggleDispatch: (orderId: string, resourceName: string, targetZone: string) => void;
}

const DIRECTIVE_PRESETS = [
  'Primary bridge confirmed impassable — prioritize rooftop airlift and waterborne extraction.',
  'Heavy rainfall reduced visibility to 300 m — switch routing to SAR-verified dry corridors only.',
  'Two additional NDRF medical units arrived — optimize triage staging near nearest hospital.',
];

export default function AgenticCommandView({
  activeMission,
  plan,
  resources,
  detections,
  accuracyReport,
  isAnalyzing,
  agentError,
  onRunAgentOrchestration,
  onToggleDispatch,
}: AgenticCommandViewProps) {
  const [directiveInput, setDirectiveInput] = useState('');

  const handleSubmitDirective = (e: React.FormEvent) => {
    e.preventDefault();
    onRunAgentOrchestration(directiveInput.trim() || undefined);
  };

  const handleExportSitRep = () => {
    const esc = (s: string | number) =>
      String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>AetherGIS Situation Report — ${esc(activeMission.name)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; max-width: 920px; margin: 32px auto; padding: 0 24px; line-height: 1.5; }
    h1 { font-size: 22px; margin: 0 0 4px; }
    h2 { font-size: 15px; margin: 24px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #cbd5e1; text-transform: uppercase; letter-spacing: 0.04em; color: #0f172a; }
    .meta { font-size: 12px; color: #475569; font-family: monospace; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 16px 0; }
    .metric { border: 1px solid #cbd5e1; padding: 10px 12px; border-radius: 4px; }
    .metric-label { font-size: 11px; color: #64748b; }
    .metric-val { font-size: 18px; font-weight: 700; font-family: monospace; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; }
    .mono { font-family: monospace; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="meta">AETHERGIS · ISRO DMSP ALIGNED INCIDENT SITUATION REPORT (SITREP)</div>
  <h1>${esc(activeMission.name)} — ${esc(activeMission.disasterType)}</h1>
  <div class="meta">${esc(activeMission.region)} · ${esc(activeMission.isroProgramRef)} · Generated ${esc(new Date().toISOString())}</div>

  <div class="grid">
    <div class="metric"><div class="metric-label">Affected Footprint</div><div class="metric-val">${activeMission.affectedAreaSqKm.toFixed(2)} km²</div></div>
    <div class="metric"><div class="metric-label">Exposed Population</div><div class="metric-val">${activeMission.affectedPopulation.toLocaleString()}</div></div>
    <div class="metric"><div class="metric-label">Georeferencing MPE</div><div class="metric-val">${accuracyReport.meanPositionalErrorM.toFixed(2)} m (${accuracyReport.meetsTarget ? 'PASS' : 'FAIL'})</div></div>
    <div class="metric"><div class="metric-label">Verified Detections</div><div class="metric-val">${detections.length} objects</div></div>
  </div>

  <h2>1. Executive Operational Brief</h2>
  <p>${esc(plan.executiveBrief)}</p>

  <h2>2. Multi-Agent Reasoning Chain</h2>
  <table>
    <thead><tr><th>Step</th><th>Agent</th><th>Inputs</th><th>Key Finding</th><th>Conf.</th></tr></thead>
    <tbody>
      ${plan.agentTraces
        .map(
          (t) =>
            `<tr><td class="mono">0${t.stepNumber}</td><td><strong>${esc(t.agentName)}</strong><br/>${esc(t.role)}</td><td>${esc(t.inputsUsed)}</td><td>${esc(t.finding)}</td><td class="mono">${t.confidencePct}%</td></tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>3. Prioritized High-Risk Areas & Explainable Routes</h2>
  <table>
    <thead><tr><th>Rank</th><th>Sector</th><th>Risk / Access</th><th>People</th><th>Recommended Route & Rationale</th><th>ETA</th></tr></thead>
    <tbody>
      ${plan.priorityZones
        .map(
          (z) =>
            `<tr><td class="mono">#${z.rank}</td><td><strong>${esc(z.zoneName)}</strong></td><td>${esc(z.riskLevel)} / ${esc(z.accessStatus)}</td><td class="mono">${z.estimatedPeopleAtRisk}</td><td><strong>${esc(z.recommendedRoute)}</strong><br/>${esc(z.rationale)}</td><td class="mono">${z.etaMinutes} min</td></tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>4. Emergency Resource Deployment Orders</h2>
  <table>
    <thead><tr><th>Order</th><th>Unit</th><th>Origin → Target</th><th>Distance / ETA</th><th>Status</th><th>Justification</th></tr></thead>
    <tbody>
      ${plan.deploymentOrders
        .map(
          (o) =>
            `<tr><td class="mono">${esc(o.orderId)}</td><td><strong>${esc(o.resourceName)}</strong> (${esc(o.resourceType)})</td><td>${esc(o.originFacility)} → ${esc(o.targetZone)}</td><td class="mono">${o.distanceKm.toFixed(2)} km / ${o.etaMinutes}m</td><td class="mono">${o.dispatched ? 'DISPATCHED' : o.priority}</td><td>${esc(o.justification)}</td></tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>5. Georeferenced Detection Coordinates (WGS84)</h2>
  <table>
    <thead><tr><th>ID</th><th>Class & Label</th><th>Severity</th><th>WGS84 Lat, Lon</th><th>BBox [ymin,xmin,ymax,xmax]</th></tr></thead>
    <tbody>
      ${detections
        .map(
          (d) =>
            `<tr><td class="mono">${esc(d.id)}</td><td>${esc(d.label)} (${esc(d.objectClass)})</td><td class="mono">${esc(d.damageLevel)}</td><td class="mono">${d.lat.toFixed(5)}, ${d.lon.toFixed(5)}</td><td class="mono">[${d.bbox.join(', ')}]</td></tr>`
        )
        .join('')}
    </tbody>
  </table>
</body>
</html>`;

    triggerFileDownload(
      html,
      `${activeMission.id}_incident_sitrep.html`,
      'text/html;charset=utf-8'
    );
  };

  const availableCount = resources.filter((r) => r.status === 'Available').length;
  const dispatchedCount = resources.filter((r) => r.status !== 'Available').length;

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Executive Operational Brief & Directive Input */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#0E131D] border border-slate-800 rounded-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span className="font-mono text-cyan-400">
                {plan.isLiveAi ? 'Live Gemini Multi-Agent Synthesis' : 'Calibrated Mission Baseline Plan'}
              </span>
              <span className="font-mono tabular-nums">
                Updated {new Date(plan.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
            <h1 className="text-xl font-semibold text-slate-100 mt-2">
              {activeMission.name} — Emergency Decision Support
            </h1>
            <p className="text-sm text-slate-300 mt-2.5 leading-relaxed">
              {plan.executiveBrief}
            </p>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-400 font-mono tabular-nums">
              <span>
                Zones: <strong className="text-slate-100">{plan.priorityZones.length}</strong>
              </span>
              <span>
                Orders: <strong className="text-slate-100">{plan.deploymentOrders.length}</strong>
              </span>
              <span>
                Available: <strong className="text-emerald-400">{availableCount}</strong>
              </span>
              <span>
                Active: <strong className="text-cyan-400">{dispatchedCount}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={handleExportSitRep}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-300 bg-[#161E2E] hover:bg-slate-800 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Download Mission SitRep</span>
            </button>
          </div>
        </div>

        {/* Commander Tactical Directive Form */}
        <div className="lg:col-span-5 bg-[#0E131D] border border-slate-800 rounded-md p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Tactical Re-Planning Directive
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Inject field updates (road collapse, weather shift, new casualties) to re-run all 5 collaborating AI agents via Gemini.
            </p>

            <form onSubmit={handleSubmitDirective} className="mt-3 space-y-3">
              <textarea
                rows={3}
                value={directiveInput}
                onChange={(e) => setDirectiveInput(e.target.value)}
                placeholder="Example: Bridge approach washed out; reassign boat squads to West Bank elderly shelter..."
                className="w-full rounded-md bg-[#07090E] border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 resize-none"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500">
                  Uses current map detections & road status
                </span>
                <button
                  type="submit"
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:bg-cyan-400/50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{isAnalyzing ? 'Running Agents...' : 'Re-Plan with Agents'}</span>
                </button>
              </div>
            </form>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-800 space-y-1.5">
            <div className="text-[11px] text-slate-400">Quick scenario injections:</div>
            <div className="flex flex-col gap-1">
              {DIRECTIVE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDirectiveInput(preset)}
                  className="text-left text-[11px] text-cyan-400 hover:text-cyan-300 truncate cursor-pointer"
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {agentError && (
        <div className="p-3.5 rounded-md bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{agentError}</span>
        </div>
      )}

      {/* 5-Agent Sequential Collaboration Chain */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100">
            01. Multi-Agent Reasoning Pipeline
          </h2>
          <span className="text-xs text-slate-400">
            Explainable handoff chain across 5 specialised agents
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {plan.agentTraces.map((step) => (
            <article
              key={`${step.stepNumber}-${step.agentName}`}
              className="bg-[#0E131D] border border-slate-800 rounded-md p-4 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span className="text-cyan-400 font-semibold">
                    Agent 0{step.stepNumber}
                  </span>
                  <span className="tabular-nums">{step.confidencePct}% conf.</span>
                </div>
                <h3 className="text-sm font-semibold text-slate-100 mt-1.5 leading-snug">
                  {step.agentName}
                </h3>
                <div className="text-[11px] text-slate-400 mt-0.5">{step.role}</div>
                <p className="text-xs text-slate-300 mt-3 leading-relaxed">
                  {step.finding}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-1 text-[11px]">
                <div className="text-slate-500 truncate" title={step.inputsUsed}>
                  Input: <span className="text-slate-400">{step.inputsUsed}</span>
                </div>
                <div className="text-slate-400 flex items-center gap-1 font-mono truncate">
                  <ArrowRight className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span className="truncate">{step.handoffTo}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Priority High-Risk Areas & Explainable Recommendations */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-cyan-400" />
            <span>02. Prioritized High-Risk Areas & Accessible Routes</span>
          </h2>
          <span className="text-xs text-slate-400">
            Ranked by life-safety urgency, structural damage, and isolation
          </span>
        </div>

        <div className="bg-[#0E131D] border border-slate-800 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-medium">
                  <th className="py-3 px-4">Rank</th>
                  <th className="py-3 px-4">Target Sector</th>
                  <th className="py-3 px-4">Risk & Access</th>
                  <th className="py-3 px-4 text-right">People at Risk</th>
                  <th className="py-3 px-4">Recommended Route & Explainable Rationale</th>
                  <th className="py-3 px-4 text-right">ETA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {plan.priorityZones.map((zone) => {
                  const riskTone =
                    zone.riskLevel === 'Critical'
                      ? 'text-rose-400'
                      : zone.riskLevel === 'High'
                      ? 'text-amber-400'
                      : 'text-sky-400';

                  return (
                    <tr key={`${zone.rank}-${zone.zoneName}`} className="hover:bg-[#131926] align-top">
                      <td className="py-3.5 px-4 font-mono text-sm font-semibold text-cyan-400 tabular-nums">
                        #{zone.rank}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-100">{zone.zoneName}</div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          Assigned: {zone.assignedResources.join(' · ')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono whitespace-nowrap">
                        <div className={`font-semibold ${riskTone}`}>{zone.riskLevel}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{zone.accessStatus}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-sm text-slate-100 tabular-nums">
                        {zone.estimatedPeopleAtRisk.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 max-w-md">
                        <div className="text-cyan-300 font-medium">{zone.recommendedRoute}</div>
                        <p className="text-slate-300 mt-1 leading-relaxed">{zone.rationale}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                        {zone.etaMinutes} min
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Resource Planning & Interactive Dispatch Board */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Deployment Orders */}
        <div className="lg:col-span-8 space-y-3">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Truck className="w-4 h-4 text-cyan-400" />
            <span>03. Resource Deployment Orders</span>
          </h2>

          <div className="bg-[#0E131D] border border-slate-800 rounded-md divide-y divide-slate-800">
            {plan.deploymentOrders.map((order) => {
              const matchedRes = resources.find((r) => r.name === order.resourceName);
              const isDispatched = Boolean(order.dispatched || matchedRes?.status === 'Dispatched');

              const priorityTone =
                order.priority === 'Immediate'
                  ? 'text-rose-400'
                  : order.priority === 'Urgent'
                  ? 'text-amber-400'
                  : 'text-sky-400';

              return (
                <div
                  key={order.orderId}
                  className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="text-cyan-400">{order.orderId}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className={`font-semibold ${priorityTone}`}>{order.priority}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-slate-400 tabular-nums">
                        {order.distanceKm.toFixed(2)} km · ETA {order.etaMinutes} min
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-100">
                      {order.resourceName}{' '}
                      <span className="text-xs font-normal text-slate-400">
                        ({order.resourceType})
                      </span>
                    </div>
                    <div className="text-xs text-slate-300">
                      <span className="text-slate-500">From:</span> {order.originFacility}{' '}
                      <span className="text-cyan-400 mx-1">→</span>{' '}
                      <span className="text-slate-500">To:</span> {order.targetZone}
                    </div>
                    <div className="text-xs text-slate-400 leading-relaxed">
                      {order.routeSummary} — {order.justification}
                    </div>
                  </div>

                  <div className="shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onToggleDispatch(order.orderId, order.resourceName, order.targetZone)
                      }
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        isDispatched
                          ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300 hover:bg-emerald-900/60'
                          : 'bg-[#161E2E] border-slate-700 text-slate-100 hover:border-cyan-500 hover:text-cyan-300'
                      }`}
                    >
                      {isDispatched && <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>{isDispatched ? 'Dispatched (Recall)' : 'Dispatch Unit'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Live Asset Inventory */}
        <div className="lg:col-span-4 space-y-3">
          <h2 className="text-base font-semibold text-slate-100">
            Available Response Assets
          </h2>
          <div className="bg-[#0E131D] border border-slate-800 rounded-md divide-y divide-slate-800">
            {resources.map((res) => {
              const statusTone =
                res.status === 'Available'
                  ? 'text-emerald-400'
                  : res.status === 'Dispatched'
                  ? 'text-cyan-400'
                  : 'text-amber-400';

              return (
                <div key={res.id} className="p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{res.name}</span>
                    <span className={`text-[11px] font-mono font-medium ${statusTone}`}>
                      {res.status}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    {res.type} · {res.personnelCount} personnel · {res.baseFacility}
                  </div>
                  {res.assignedTarget && (
                    <div className="mt-1 text-[11px] font-mono text-cyan-400 truncate">
                      Tasked: {res.assignedTarget}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
