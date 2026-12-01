import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractReadableError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      return `${parsed.error.status || parsed.error.code || 'API Error'}: ${parsed.error.message}`;
    }
  } catch {
    // raw string is already plain text
  }
  return raw;
}

function isTransientError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('fetch failed')
  );
}

/**
 * Calls Gemini with exponential backoff on transient 503/429 spikes,
 * failing over seamlessly from gemini-4-hydrogen to gemini-3.1-flash-lite when needed.
 */
async function generateJsonWithResilience(
  ai: GoogleGenAI,
  contents: unknown,
  config: Record<string, unknown>
): Promise<{ text: string; modelUsed: string }> {
  const attempts: { model: string; delayMs: number; useThinking: boolean }[] = [
    { model: PRIMARY_MODEL, delayMs: 0, useThinking: true },
    { model: FALLBACK_MODEL, delayMs: 250, useThinking: false },
    { model: FALLBACK_MODEL, delayMs: 900, useThinking: false },
  ];

  let lastError: unknown;

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const requestConfig = { ...config };
      if (attempt.useThinking) {
        requestConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      } else {
        delete requestConfig.thinkingConfig;
      }

      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
        config: requestConfig,
      });

      const text = (response.text ?? '').trim();
      if (!text) {
        throw new Error(`Empty response received from ${attempt.model}.`);
      }

      return { text, modelUsed: attempt.model };
    } catch (err) {
      lastError = err;
      console.warn(
        `[Gemini Retry] model=${attempt.model} failed: ${extractReadableError(err)}`
      );
      if (!isTransientError(err)) {
        // Non-transient errors (e.g., invalid key or 400 schema error) should not keep looping
        break;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(extractReadableError(lastError));
}

function parseStrictJson(rawText: string): unknown {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      primaryModel: PRIMARY_MODEL,
      fallbackModel: FALLBACK_MODEL,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // Server-side Vision & Damage Detection Endpoint (UAV / Satellite Imagery)
  app.post('/api/vision/detect', async (req, res) => {
    try {
      const { imageBase64, mimeType, missionName, disasterType, sensorMode } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        missionName?: string;
        disasterType?: string;
        sensorMode?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'Missing image payload for vision detection.' });
      }

      const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      if (!cleanBase64 || cleanBase64.length < 100) {
        return res.status(400).json({ error: 'Uploaded image data appears empty or corrupted.' });
      }

      const safeMimeType = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
      const ai = getGeminiClient();

      const prompt = `Analyze this ${sensorMode || 'Optical UAV/Satellite'} disaster imagery for "${missionName || 'Custom Aerial Feed'}" (${disasterType || 'Disaster Assessment'}).
Identify all important visible objects and affected areas for emergency response:
- person (stranded people, survivors, rescue workers)
- vehicle (cars, trucks, boats, ambulances, excavators)
- building (collapsed, flooded, roof-damaged, or intact buildings)
- road_blockage (submerged bridges, landslide debris, blocked or flooded roads)
- affected_area (flooded basins, debris fields, storm surge zones, landslide scars)

Return accurate normalized bounding boxes [ymin, xmin, ymax, xmax] scaled from 0 to 1000.
Assess damage severity for each item (critical, major, minor, or intact), confidence (0.65 to 0.99), a clear label, and a concise operational note.`;

      const { text, modelUsed } = await generateJsonWithResilience(
        ai,
        {
          parts: [
            {
              inlineData: {
                mimeType: safeMimeType,
                data: cleanBase64,
              },
            },
            { text: prompt },
          ],
        },
        {
          systemInstruction:
            'You are an ISRO Earth Observation and UAV disaster computer vision model. Return strict JSON matching the schema with accurate 0-1000 bounding boxes [ymin, xmin, ymax, xmax] grounded strictly in visible features of the image.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sceneSummary: {
                type: Type.STRING,
                description: 'Concise 2-sentence operational summary of visible disaster impact and hazards.',
              },
              estimatedAffectedAreaSqKm: {
                type: Type.NUMBER,
                description: 'Estimated visibly impacted footprint in square kilometers.',
              },
              detections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    objectClass: {
                      type: Type.STRING,
                      description: 'One of: person, vehicle, building, road_blockage, affected_area',
                    },
                    label: {
                      type: Type.STRING,
                      description: 'Short human-readable identification',
                    },
                    damageLevel: {
                      type: Type.STRING,
                      description: 'One of: critical, major, minor, intact',
                    },
                    confidence: {
                      type: Type.NUMBER,
                      description: 'Detection confidence between 0.5 and 0.99',
                    },
                    ymin: { type: Type.INTEGER, description: 'Top edge 0-1000' },
                    xmin: { type: Type.INTEGER, description: 'Left edge 0-1000' },
                    ymax: { type: Type.INTEGER, description: 'Bottom edge 0-1000' },
                    xmax: { type: Type.INTEGER, description: 'Right edge 0-1000' },
                    notes: {
                      type: Type.STRING,
                      description: 'One-sentence operational observation for rescue teams.',
                    },
                  },
                  required: ['objectClass', 'label', 'damageLevel', 'confidence', 'ymin', 'xmin', 'ymax', 'xmax', 'notes'],
                },
              },
            },
            required: ['sceneSummary', 'estimatedAffectedAreaSqKm', 'detections'],
          },
        }
      );

      const parsed = parseStrictJson(text) as Record<string, unknown>;
      res.json({ ...parsed, modelUsed });
    } catch (error: unknown) {
      const message = extractReadableError(error);
      console.error('[/api/vision/detect] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  // Server-side Multi-Agent Orchestration Endpoint (5 Collaborative Specialized Agents)
  app.post('/api/agents/orchestrate', async (req, res) => {
    try {
      const { missionSummary, detections, facilities, roads, resources, directive, meanPositionalErrorM } = req.body;

      if (!missionSummary) {
        return res.status(400).json({ error: 'Missing mission context for multi-agent orchestration.' });
      }

      const ai = getGeminiClient();

      const prompt = `Execute a coordinated 5-agent disaster assessment and emergency response planning cycle for the following real-time operational state:

MISSION CONTEXT:
${JSON.stringify(missionSummary, null, 2)}

GEOREFERENCED DETECTIONS (Mean Positional Error: ${meanPositionalErrorM ?? 'N/A'} m):
${JSON.stringify(detections, null, 2)}

CRITICAL FACILITIES:
${JSON.stringify(facilities, null, 2)}

ROAD NETWORK STATUS:
${JSON.stringify(roads, null, 2)}

AVAILABLE EMERGENCY RESOURCES:
${JSON.stringify(resources, null, 2)}

COMMANDER DIRECTIVE / SCENARIO UPDATE:
${directive || 'Standard rapid assessment: prioritize life safety, stranded persons, blocked access corridors, and optimal NDRF deployment.'}

Produce outputs from all 5 specialized AI agents working sequentially:
1. Image Interpretation Agent
2. Damage Analysis Agent
3. Spatial Reasoning Agent
4. Risk Prioritization Agent
5. Emergency Response Planner Agent

Be quantitative, grounded strictly in the provided coordinates, roads, facilities, and resources, and give transparent, explainable rationales.`;

      const { text, modelUsed } = await generateJsonWithResilience(ai, prompt, {
        systemInstruction:
          'You are an Agentic AI Disaster Management Decision-Support Coordinator aligned with ISRO Disaster Management Support Programme (DMSP) and NDRF protocols. Output clear, structured, explainable JSON with no markdown wrappers.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveBrief: {
              type: Type.STRING,
              description: 'Concise 2-sentence situational overview and primary operational objective.',
            },
            agentTraces: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  stepNumber: { type: Type.INTEGER },
                  agentName: { type: Type.STRING },
                  role: { type: Type.STRING },
                  inputsUsed: { type: Type.STRING },
                  finding: { type: Type.STRING },
                  handoffTo: { type: Type.STRING },
                  confidencePct: { type: Type.INTEGER },
                },
                required: ['stepNumber', 'agentName', 'role', 'inputsUsed', 'finding', 'handoffTo', 'confidencePct'],
              },
            },
            priorityZones: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  rank: { type: Type.INTEGER },
                  zoneName: { type: Type.STRING },
                  riskLevel: { type: Type.STRING, description: 'Critical, High, or Moderate' },
                  estimatedPeopleAtRisk: { type: Type.INTEGER },
                  accessStatus: { type: Type.STRING, description: 'Accessible, Restricted, or Cut Off' },
                  recommendedRoute: { type: Type.STRING },
                  etaMinutes: { type: Type.INTEGER },
                  rationale: { type: Type.STRING, description: 'Explainable justification for priority ranking and route.' },
                  assignedResources: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: [
                  'rank',
                  'zoneName',
                  'riskLevel',
                  'estimatedPeopleAtRisk',
                  'accessStatus',
                  'recommendedRoute',
                  'etaMinutes',
                  'rationale',
                  'assignedResources',
                ],
              },
            },
            deploymentOrders: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  orderId: { type: Type.STRING },
                  resourceName: { type: Type.STRING },
                  resourceType: { type: Type.STRING },
                  originFacility: { type: Type.STRING },
                  targetZone: { type: Type.STRING },
                  routeSummary: { type: Type.STRING },
                  distanceKm: { type: Type.NUMBER },
                  etaMinutes: { type: Type.INTEGER },
                  priority: { type: Type.STRING, description: 'Immediate, Urgent, or Scheduled' },
                  justification: { type: Type.STRING },
                },
                required: [
                  'orderId',
                  'resourceName',
                  'resourceType',
                  'originFacility',
                  'targetZone',
                  'routeSummary',
                  'distanceKm',
                  'etaMinutes',
                  'priority',
                  'justification',
                ],
              },
            },
          },
          required: ['executiveBrief', 'agentTraces', 'priorityZones', 'deploymentOrders'],
        },
      });

      const parsed = parseStrictJson(text) as Record<string, unknown>;
      res.json({ ...parsed, modelUsed });
    } catch (error: unknown) {
      const message = extractReadableError(error);
      console.error('[/api/agents/orchestrate] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AetherGIS server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start AetherGIS server:', err);
  process.exit(1);
});
