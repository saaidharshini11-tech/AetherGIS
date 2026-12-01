import type {
  AccuracyReport,
  AgenticPlan,
  DetectionRecord,
  DisasterMission,
  EmergencyResource,
  UavTelemetry,
} from '../types/disaster';
import { triggerFileDownload } from './georeferencing';

function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates and downloads a formal, print-ready Situation Report (SITREP)
 * summarizing EO sensor context, georeferencing MPE compliance, detections,
 * 5-agent reasoning chain, prioritized zones, and resource deployment orders.
 */
export function downloadSituationReport(params: {
  mission: DisasterMission;
  telemetry: UavTelemetry;
  detections: DetectionRecord[];
  accuracyReport: AccuracyReport;
  plan: AgenticPlan;
  resources: EmergencyResource[];
}): void {
  const { mission, telemetry, detections, accuracyReport, plan, resources } = params;
  const generatedStr = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>SITREP — ${escapeHtml(mission.name)} | AetherGIS</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #ffffff; margin: 0; padding: 36px; line-height: 1.5; }
  .header { border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: flex-end; }
  .title { font-size: 22px; font-weight: 700; margin: 0; }
  .subtitle { font-size: 12px; color: #475569; margin-top: 4px; }
  .meta { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; text-align: right; color: #334155; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
  .kpi { border: 1px solid #cbd5e1; padding: 12px; border-radius: 4px; }
  .kpi-label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi-value { font-size: 18px; font-weight: 700; font-family: ui-monospace, monospace; margin-top: 4px; }
  h2 { font-size: 15px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin: 24px 0 12px; }
  p.brief { background: #f8fafc; border: 1px solid #e2e8f0; padding: 14px; border-radius: 4px; font-size: 13px; margin: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; vertical-align: top; }
  th { background: #f8fafc; font-weight: 600; color: #334155; }
  .mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; }
  .pass { color: #059669; font-weight: 700; }
  .fail { color: #dc2626; font-weight: 700; }
  .footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #cbd5e1; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
  @media print { body { padding: 16px; } }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">AetherGIS Disaster Situation Report (SITREP)</h1>
      <div class="subtitle">${escapeHtml(mission.name)} · ${escapeHtml(mission.disasterType)} · ${escapeHtml(mission.region)}</div>
      <div class="subtitle">${escapeHtml(mission.isroProgramRef)}</div>
    </div>
    <div class="meta">
      <div>Generated: ${escapeHtml(generatedStr)}</div>
      <div>UAV Platform: ${escapeHtml(telemetry.platformName)}</div>
      <div>GNSS: ${telemetry.gnssLat.toFixed(5)}°N, ${telemetry.gnssLon.toFixed(5)}°E · Alt ${telemetry.altitudeM} m</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Affected Area</div>
      <div class="kpi-value">${mission.affectedAreaSqKm.toFixed(2)} km²</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Exposed Population</div>
      <div class="kpi-value">${mission.affectedPopulation.toLocaleString()}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Georef. Mean Error</div>
      <div class="kpi-value ${accuracyReport.meetsTarget ? 'pass' : 'fail'}">${accuracyReport.meanPositionalErrorM.toFixed(2)} m (${accuracyReport.meetsTarget ? 'PASS ≤10m' : 'FAIL'})</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Verified Detections</div>
      <div class="kpi-value">${detections.length} objects</div>
    </div>
  </div>

  <h2>1. Executive Operational Brief</h2>
  <p class="brief">${escapeHtml(plan.executiveBrief)}</p>

  <h2>2. Multi-Agent Reasoning Chain (5 Collaborative Agents)</h2>
  <table>
    <thead>
      <tr><th>Step</th><th>Agent</th><th>Inputs Consumed</th><th>Key Finding</th><th>Handoff</th></tr>
    </thead>
    <tbody>
      ${plan.agentTraces
        .map(
          (t) => `<tr>
        <td class="mono">0${t.stepNumber}</td>
        <td><strong>${escapeHtml(t.agentName)}</strong><br/><span style="color:#64748b;font-size:11px;">${escapeHtml(t.role)}</span></td>
        <td>${escapeHtml(t.inputsUsed)}</td>
        <td>${escapeHtml(t.finding)}</td>
        <td class="mono">${escapeHtml(t.handoffTo)}</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>3. Prioritized High-Risk Areas & Explainable Routing</h2>
  <table>
    <thead>
      <tr><th>Rank</th><th>Target Zone</th><th>Risk / Access</th><th>People at Risk</th><th>Recommended Route & Rationale</th><th>ETA</th></tr>
    </thead>
    <tbody>
      ${plan.priorityZones
        .map(
          (z) => `<tr>
        <td class="mono">#${z.rank}</td>
        <td><strong>${escapeHtml(z.zoneName)}</strong></td>
        <td class="mono">${escapeHtml(z.riskLevel)} · ${escapeHtml(z.accessStatus)}</td>
        <td class="mono">${z.estimatedPeopleAtRisk.toLocaleString()}</td>
        <td><strong>${escapeHtml(z.recommendedRoute)}</strong><br/>${escapeHtml(z.rationale)}</td>
        <td class="mono">${z.etaMinutes} min</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>

  <h2>4. Emergency Resource Deployment Orders</h2>
  <table>
    <thead>
      <tr><th>Order ID</th><th>Unit</th><th>Origin → Target</th><th>Distance / ETA</th><th>Priority</th><th>Status</th></tr>
    </thead>
    <tbody>
      ${plan.deploymentOrders
        .map((o) => {
          const matched = resources.find((r) => r.name === o.resourceName);
          const status = o.dispatched || matched?.status === 'Dispatched' ? 'DISPATCHED' : 'PLANNED';
          return `<tr>
        <td class="mono">${escapeHtml(o.orderId)}</td>
        <td><strong>${escapeHtml(o.resourceName)}</strong> (${escapeHtml(o.resourceType)})</td>
        <td>${escapeHtml(o.originFacility)} → ${escapeHtml(o.targetZone)}<br/><span style="color:#475569;">${escapeHtml(o.routeSummary)}</span></td>
        <td class="mono">${o.distanceKm.toFixed(2)} km · ${o.etaMinutes} min</td>
        <td class="mono">${escapeHtml(o.priority)}</td>
        <td class="mono">${status}</td>
      </tr>`;
        })
        .join('')}
    </tbody>
  </table>

  <h2>5. Georeferenced Detection Records (WGS84)</h2>
  <table>
    <thead>
      <tr><th>ID</th><th>Class</th><th>Label</th><th>Damage</th><th>Conf.</th><th>Coordinates (Lat, Lon)</th><th>BBox [ymin,xmin,ymax,xmax]</th></tr>
    </thead>
    <tbody>
      ${detections
        .map(
          (d) => `<tr>
        <td class="mono">${escapeHtml(d.id)}</td>
        <td class="mono">${escapeHtml(d.objectClass)}</td>
        <td>${escapeHtml(d.label)}</td>
        <td class="mono">${escapeHtml(d.damageLevel.toUpperCase())}</td>
        <td class="mono">${(d.confidence * 100).toFixed(1)}%</td>
        <td class="mono">${d.lat.toFixed(5)}°N, ${d.lon.toFixed(5)}°E</td>
        <td class="mono">[${d.bbox.join(', ')}]</td>
      </tr>`
        )
        .join('')}
    </tbody>
  </table>

  <div class="footer">
    <span>AetherGIS · Agentic AI Disaster Assessment & Emergency Response Platform</span>
    <span>Georeferencing RMSE: ${accuracyReport.rmseM.toFixed(2)} m · GSD: ${accuracyReport.gsdCmPerPx.toFixed(2)} cm/px</span>
  </div>
</body>
</html>`;

  triggerFileDownload(
    html,
    `${mission.id}_SITREP_${new Date().toISOString().slice(0, 10)}.html`,
    'text/html;charset=utf-8'
  );
}
