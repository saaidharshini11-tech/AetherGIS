import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  ScanSearch,
  SlidersHorizontal,
  Upload,
  Video,
} from 'lucide-react';
import type {
  CameraIntrinsics,
  DetectionRecord,
  DisasterMission,
  ObjectClass,
  SensorMode,
  UavTelemetry,
} from '../types/disaster';
import { projectPixelToGround } from '../utils/georeferencing';

interface UavAnalyticsViewProps {
  activeMission: DisasterMission;
  detections: DetectionRecord[];
  telemetry: UavTelemetry;
  intrinsics: CameraIntrinsics;
  selectedDetectionId: string | null;
  onSelectDetection: (id: string | null) => void;
  onDetectionsUpdated: (newDetections: DetectionRecord[], sceneSummary: string) => void;
}

const DAMAGE_STROKE: Record<string, string> = {
  critical: '#EF4444',
  major: '#F59E0B',
  minor: '#38BDF8',
  intact: '#10B981',
};

const OBJECT_FILTERS: { id: 'all' | ObjectClass; label: string }[] = [
  { id: 'all', label: 'All Classes' },
  { id: 'person', label: 'Person' },
  { id: 'vehicle', label: 'Vehicle' },
  { id: 'building', label: 'Building' },
  { id: 'road_blockage', label: 'Road Blockage' },
  { id: 'affected_area', label: 'Affected Area' },
];

/**
 * Loads an image URL or File data URL into an HTMLImageElement and compresses to <=1280px JPEG
 * so uploads are fast, reliable, and never fail due to size or canvas decoding timing.
 */
async function compressImageSourceToJpeg(src: string, maxDim = 1280): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode the selected image file.'));
    el.src = src;
  });

  const naturalW = img.naturalWidth || 1280;
  const naturalH = img.naturalHeight || 720;
  const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const w = Math.max(1, Math.round(naturalW * scale));
  const h = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser canvas context unavailable.');
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.84);
}

export default function UavAnalyticsView({
  activeMission,
  detections,
  telemetry,
  intrinsics,
  selectedDetectionId,
  onSelectDetection,
  onDetectionsUpdated,
}: UavAnalyticsViewProps) {
  const [sensorMode, setSensorMode] = useState<SensorMode>('optical');
  const [classFilter, setClassFilter] = useState<'all' | ObjectClass>('all');
  const [showBoxes, setShowBoxes] = useState(true);
  const [compareMode, setCompareMode] = useState(false);
  const [splitPercent, setSplitPercent] = useState(50);

  // Playback / UAV sweep state
  const [isPlaying, setIsPlaying] = useState(false);
  const [frameIndex, setFrameIndex] = useState(24);
  const totalFrames = 120;

  // Custom uploaded media (Image DataURL or Video Blob URL)
  const [customImageDataUrl, setCustomImageDataUrl] = useState<string | null>(null);
  const [customVideoUrl, setCustomVideoUrl] = useState<string | null>(null);
  const [customMediaName, setCustomMediaName] = useState<string | null>(null);

  // Gemini Vision inference state
  const [isDetecting, setIsDetecting] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionSummary, setVisionSummary] = useState<string | null>(null);
  const [visionModelUsed, setVisionModelUsed] = useState<string | null>(null);

  // Annotated UAV WebM video recorder state
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [recordingProgress, setRecordingProgress] = useState(0);

  // Crosshair live ground projection probe
  const [probe, setProbe] = useState<{
    u: number;
    v: number;
    lat: number;
    lon: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reset custom media when mission switches
  useEffect(() => {
    setCustomImageDataUrl(null);
    setCustomVideoUrl(null);
    setCustomMediaName(null);
    setCompareMode(false);
    setVisionError(null);
    setVisionSummary(null);
    setVisionModelUsed(null);
    setIsPlaying(false);
  }, [activeMission.id]);

  // Simulated UAV video timeline playback when viewing imagery
  useEffect(() => {
    if (!isPlaying || customVideoUrl) return;
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % totalFrames);
    }, 120);
    return () => window.clearInterval(timer);
  }, [isPlaying, customVideoUrl]);

  const togglePlayback = () => {
    if (customVideoUrl && videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying((prev) => !prev);
    }
  };

  const activeImageSrc = customImageDataUrl || activeMission.postImageUrl;

  const filteredDetections = detections.filter(
    (d) => classFilter === 'all' || d.objectClass === classFilter
  );

  const panOffsetX = isPlaying && !customVideoUrl ? Math.sin((frameIndex / totalFrames) * Math.PI * 2) * 1.4 : 0;
  const panOffsetY = isPlaying && !customVideoUrl ? Math.cos((frameIndex / totalFrames) * Math.PI * 2) * 0.9 : 0;

  const spectralFilterStyle =
    sensorMode === 'sar'
      ? 'grayscale(100%) contrast(155%) brightness(88%)'
      : sensorMode === 'hyperspectral'
      ? 'hue-rotate(195deg) saturate(195%) contrast(125%)'
      : 'none';

  // Core Gemini Vision inference routine (works for preloaded imagery, uploaded photos, and video frames)
  const runGeminiVisionOnDataUrl = async (jpegDataUrl: string, mediaLabel: string) => {
    setVisionError(null);
    setIsDetecting(true);
    try {
      const response = await fetch('/api/vision/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: jpegDataUrl,
          mimeType: 'image/jpeg',
          missionName: mediaLabel,
          disasterType: activeMission.disasterType,
          sensorMode,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || `Vision inference failed (${response.status})`);
      }

      const rawList = Array.isArray(payload.detections) ? payload.detections : [];
      const nowIso = new Date().toISOString();

      const georeferenced: DetectionRecord[] = rawList.map(
        (
          item: {
            objectClass?: string;
            label?: string;
            damageLevel?: string;
            confidence?: number;
            ymin?: number;
            xmin?: number;
            ymax?: number;
            xmax?: number;
            notes?: string;
          },
          idx: number
        ) => {
          const ymin = Math.max(0, Math.min(960, Number(item.ymin ?? 100)));
          const xmin = Math.max(0, Math.min(960, Number(item.xmin ?? 100)));
          const ymax = Math.max(ymin + 20, Math.min(1000, Number(item.ymax ?? 300)));
          const xmax = Math.max(xmin + 20, Math.min(1000, Number(item.xmax ?? 300)));

          const centerU = (xmin + xmax) / 2;
          const centerV = (ymin + ymax) / 2;
          const ground = projectPixelToGround(centerU, centerV, telemetry, intrinsics);

          const validClass: ObjectClass = (
            ['person', 'vehicle', 'building', 'road_blockage', 'affected_area'].includes(
              String(item.objectClass)
            )
              ? item.objectClass
              : 'affected_area'
          ) as ObjectClass;

          const validDamage = (
            ['critical', 'major', 'minor', 'intact'].includes(String(item.damageLevel))
              ? item.damageLevel
              : 'major'
          ) as DetectionRecord['damageLevel'];

          return {
            id: `AI-${String(idx + 1).padStart(2, '0')}`,
            objectClass: validClass,
            label: item.label || `Detected ${validClass.replace('_', ' ')}`,
            damageLevel: validDamage,
            confidence: Math.max(0.5, Math.min(0.99, Number(item.confidence ?? 0.88))),
            bbox: [ymin, xmin, ymax, xmax],
            lat: Number(ground.lat.toFixed(6)),
            lon: Number(ground.lon.toFixed(6)),
            timestamp: nowIso,
            source: 'Gemini Vision',
            notes: item.notes || 'Detected and georeferenced via live Gemini Vision pipeline.',
          };
        }
      );

      if (georeferenced.length === 0) {
        setVisionError('No disaster objects were identified in this frame. Try another aerial photo or video frame.');
      } else {
        setVisionSummary(payload.sceneSummary || 'Live Gemini Vision detection completed and georeferenced.');
        setVisionModelUsed(payload.modelUsed || 'gemini-4-hydrogen');
        onDetectionsUpdated(georeferenced, payload.sceneSummary || '');
      }
    } catch (err: unknown) {
      setVisionError(
        err instanceof Error ? err.message : 'Unable to complete Gemini Vision analysis.'
      );
    } finally {
      setIsDetecting(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value so picking the same file again triggers onChange
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (!file) return;

    setVisionError(null);
    setVisionSummary(null);
    setCompareMode(false);
    setCustomMediaName(file.name);

    if (file.type.startsWith('video/')) {
      const url = URL.createObjectURL(file);
      setCustomVideoUrl(url);
      setCustomImageDataUrl(null);
      setIsPlaying(false);
      return;
    }

    // Image file: read via FileReader, compress reliably to JPEG, display, and auto-detect!
    try {
      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read uploaded image file.'));
        reader.readAsDataURL(file);
      });

      const compressedJpeg = await compressImageSourceToJpeg(rawDataUrl, 1280);
      setCustomImageDataUrl(compressedJpeg);
      setCustomVideoUrl(null);
      setIsPlaying(false);

      // Automatically run Gemini Vision on the newly uploaded disaster photo
      await runGeminiVisionOnDataUrl(compressedJpeg, file.name);
    } catch (err: unknown) {
      setVisionError(
        err instanceof Error ? err.message : 'Unable to load the uploaded image. Please choose a JPG, PNG, or WebP file.'
      );
    }
  };

  const handleRunGeminiVision = async () => {
    setVisionError(null);
    try {
      if (customVideoUrl && videoRef.current) {
        const video = videoRef.current;
        if (video.readyState < 2 || video.videoWidth === 0) {
          throw new Error('Video frame is still loading. Wait a moment or press Play/Pause first.');
        }
        const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable.');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frameJpeg = canvas.toDataURL('image/jpeg', 0.84);
        await runGeminiVisionOnDataUrl(frameJpeg, customMediaName || activeMission.name);
      } else {
        const compressedJpeg = await compressImageSourceToJpeg(activeImageSrc, 1280);
        await runGeminiVisionOnDataUrl(compressedJpeg, customMediaName || activeMission.name);
      }
    } catch (err: unknown) {
      setVisionError(err instanceof Error ? err.message : 'Unable to capture frame for analysis.');
    }
  };

  const handleExportAnnotatedPng = async () => {
    try {
      const targetW = 1280;
      const targetH = 720;
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (customVideoUrl && videoRef.current && videoRef.current.readyState >= 2) {
        ctx.filter = spectralFilterStyle;
        ctx.drawImage(videoRef.current, 0, 0, targetW, targetH);
        ctx.filter = 'none';
      } else {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image load error'));
          el.src = activeImageSrc;
        });
        ctx.filter = spectralFilterStyle;
        ctx.drawImage(img, 0, 0, targetW, targetH);
        ctx.filter = 'none';
      }

      filteredDetections.forEach((det) => {
        const [ymin, xmin, ymax, xmax] = det.bbox;
        const x = (xmin / 1000) * targetW;
        const y = (ymin / 1000) * targetH;
        const w = ((xmax - xmin) / 1000) * targetW;
        const h = ((ymax - ymin) / 1000) * targetH;
        const stroke = DAMAGE_STROKE[det.damageLevel] || '#38BDF8';

        ctx.strokeStyle = stroke;
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, w, h);

        const tag = `${det.objectClass.toUpperCase()} · ${det.damageLevel.toUpperCase()} ${(det.confidence * 100).toFixed(0)}%`;
        ctx.font = '600 13px "IBM Plex Mono", monospace';
        const textW = ctx.measureText(tag).width + 12;
        const labelY = Math.max(22, y);
        ctx.fillStyle = 'rgba(7, 9, 14, 0.88)';
        ctx.fillRect(x, labelY - 22, textW, 22);
        ctx.fillStyle = stroke;
        ctx.fillText(tag, x + 6, labelY - 7);
      });

      ctx.fillStyle = 'rgba(7, 9, 14, 0.88)';
      ctx.fillRect(0, targetH - 34, targetW, 34);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '500 13px "IBM Plex Mono", monospace';
      ctx.fillText(
        `AetherGIS | ${customMediaName || activeMission.name} | GNSS ${telemetry.gnssLat.toFixed(5)}N ${telemetry.gnssLon.toFixed(5)}E | ALT ${telemetry.altitudeM}m | MODE ${sensorMode.toUpperCase()}`,
        16,
        targetH - 12
      );

      const link = document.createElement('a');
      link.download = `${activeMission.id}_annotated_frame_${frameIndex}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch {
      setVisionError('Could not export annotated frame PNG.');
    }
  };

  /**
   * Renders a real 5-second 24fps annotated UAV video (.webm) with live moving camera pan,
   * bounding boxes, damage labels, and GNSS telemetry HUD using HTML5 Canvas + MediaRecorder.
   */
  const handleRecordAnnotatedVideo = async () => {
    if (isRecordingVideo) return;
    if (typeof MediaRecorder === 'undefined') {
      setVisionError('Video recording is not supported in this browser.');
      return;
    }

    setVisionError(null);
    setIsRecordingVideo(true);
    setRecordingProgress(0);

    try {
      const targetW = 1280;
      const targetH = 720;
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable.');

      let sourceImg: HTMLImageElement | null = null;
      if (!customVideoUrl) {
        sourceImg = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Could not load source frame for video export.'));
          el.src = activeImageSrc;
        });
      } else if (videoRef.current) {
        videoRef.current.play().catch(() => {});
      }

      const stream = canvas.captureStream(24);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const recordingDone = new Promise<void>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${activeMission.id}_annotated_uav_feed.webm`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          resolve();
        };
      });

      recorder.start();

      const durationMs = 5000;
      const startTime = performance.now();

      await new Promise<void>((resolve) => {
        const renderStep = (now: number) => {
          const elapsed = now - startTime;
          const pct = Math.min(1, elapsed / durationMs);
          setRecordingProgress(Math.round(pct * 100));

          const driftX = customVideoUrl ? 0 : Math.sin(pct * Math.PI * 2) * 18;
          const driftY = customVideoUrl ? 0 : Math.cos(pct * Math.PI * 2) * 10;

          ctx.fillStyle = '#07090E';
          ctx.fillRect(0, 0, targetW, targetH);

          ctx.save();
          ctx.filter = spectralFilterStyle;
          if (customVideoUrl && videoRef.current) {
            ctx.drawImage(videoRef.current, 0, 0, targetW, targetH);
          } else if (sourceImg) {
            ctx.drawImage(sourceImg, -22 + driftX, -14 + driftY, targetW + 44, targetH + 28);
          }
          ctx.restore();

          // Draw tracked bounding boxes synchronized to UAV sweep
          filteredDetections.forEach((det) => {
            const [ymin, xmin, ymax, xmax] = det.bbox;
            const x = (xmin / 1000) * targetW + driftX;
            const y = (ymin / 1000) * targetH + driftY;
            const w = ((xmax - xmin) / 1000) * targetW;
            const h = ((ymax - ymin) / 1000) * targetH;
            const stroke = DAMAGE_STROKE[det.damageLevel] || '#38BDF8';

            ctx.strokeStyle = stroke;
            ctx.lineWidth = 3;
            ctx.strokeRect(x, y, w, h);

            const tag = `${det.id} ${det.objectClass.toUpperCase()} · ${det.damageLevel.toUpperCase()} ${(det.confidence * 100).toFixed(0)}%`;
            ctx.font = '600 13px "IBM Plex Mono", monospace';
            const textW = ctx.measureText(tag).width + 12;
            const labelY = Math.max(24, y);
            ctx.fillStyle = 'rgba(7, 9, 14, 0.88)';
            ctx.fillRect(x, labelY - 22, textW, 22);
            ctx.fillStyle = stroke;
            ctx.fillText(tag, x + 6, labelY - 7);
          });

          // Live Telemetry HUD Banner
          ctx.fillStyle = 'rgba(7, 9, 14, 0.88)';
          ctx.fillRect(0, targetH - 36, targetW, 36);
          ctx.fillStyle = '#22D3EE';
          ctx.font = '600 13px "IBM Plex Mono", monospace';
          const frameNum = String(Math.round(pct * 120)).padStart(3, '0');
          ctx.fillText(
            `AetherGIS UAV ANALYTICS | ${activeMission.name} | FRAME ${frameNum}/120 | GNSS ${telemetry.gnssLat.toFixed(5)}N ${telemetry.gnssLon.toFixed(5)}E | ALT ${telemetry.altitudeM}m | DETECTIONS ${filteredDetections.length}`,
            16,
            targetH - 13
          );

          if (elapsed < durationMs) {
            window.requestAnimationFrame(renderStep);
          } else {
            resolve();
          }
        };
        window.requestAnimationFrame(renderStep);
      });

      recorder.stop();
      await recordingDone;
    } catch (err: unknown) {
      setVisionError(
        err instanceof Error ? err.message : 'Unable to export annotated UAV video.'
      );
    } finally {
      setIsRecordingVideo(false);
      setRecordingProgress(0);
    }
  };

  const handleMouseMoveStage = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const u = Math.max(0, Math.min(1000, ((e.clientX - rect.left) / rect.width) * 1000));
    const v = Math.max(0, Math.min(1000, ((e.clientY - rect.top) / rect.height) * 1000));
    const ground = projectPixelToGround(u, v, telemetry, intrinsics);
    setProbe({ u: Math.round(u), v: Math.round(v), lat: ground.lat, lon: ground.lon });
  };

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-3.5rem)]">
      {/* Left Analytics Controls Column */}
      <aside className="w-full lg:w-[330px] shrink-0 bg-[#0E131D] border-b lg:border-b-0 lg:border-r border-slate-800 p-4 space-y-5 overflow-y-auto">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Multimodal Imagery & Video Analytics
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Upload any UAV/satellite photo or drone video to automatically detect objects and damage with Gemini Vision and georeference every bounding box to the map.
          </p>
        </div>

        {/* Upload Custom Image or UAV Video */}
        <div className="space-y-2 pt-3 border-t border-slate-800">
          <div className="text-xs font-semibold text-slate-300">Source Media</div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
            onChange={handleFileUpload}
            className="hidden"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isDetecting}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-100 bg-[#161E2E] hover:bg-slate-800 disabled:opacity-50 border border-slate-700 rounded-md transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-cyan-400" />
              <span>Upload Photo / Video</span>
            </button>
            {(customImageDataUrl || customVideoUrl) && (
              <button
                type="button"
                onClick={() => {
                  setCustomImageDataUrl(null);
                  setCustomVideoUrl(null);
                  setCustomMediaName(null);
                  setVisionError(null);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-400 hover:text-slate-100 border border-slate-800 rounded-md cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
          {customMediaName && (
            <div className="text-[11px] font-mono text-cyan-400 truncate">
              Loaded: {customMediaName}
            </div>
          )}
        </div>

        {/* Live AI Vision Detection */}
        <div className="space-y-2.5 pt-3 border-t border-slate-800">
          <div className="text-xs font-semibold text-slate-300">Computer Vision Inference</div>
          <button
            type="button"
            onClick={handleRunGeminiVision}
            disabled={isDetecting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 disabled:bg-cyan-400/50 rounded-md transition-colors cursor-pointer"
          >
            {isDetecting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ScanSearch className="w-4 h-4" />
            )}
            <span>
              {isDetecting
                ? 'Analyzing Imagery...'
                : customVideoUrl
                ? 'Analyze Current Video Frame'
                : 'Detect Objects with Gemini Vision'}
            </span>
          </button>

          {visionError && (
            <div className="p-2.5 rounded-md bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div>{visionError}</div>
                <button
                  type="button"
                  onClick={handleRunGeminiVision}
                  className="text-cyan-300 hover:underline font-medium cursor-pointer"
                >
                  Retry detection
                </button>
              </div>
            </div>
          )}

          {visionSummary && !visionError && (
            <div className="p-2.5 rounded-md bg-[#161E2E] border border-cyan-500/40 text-xs text-slate-200 leading-relaxed">
              <div className="font-mono text-[11px] text-emerald-400 mb-1 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Georeferenced ({visionModelUsed || 'Gemini Vision'})</span>
              </div>
              {visionSummary}
            </div>
          )}
        </div>

        {/* Multisource Spectral Sensor Mode */}
        <div className="space-y-2 pt-3 border-t border-slate-800">
          <div className="text-xs font-semibold text-slate-300">Multisource Sensor View</div>
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#07090E] rounded-md border border-slate-800">
            {(
              [
                { id: 'optical', label: 'Optical' },
                { id: 'sar', label: 'SAR' },
                { id: 'hyperspectral', label: 'Hyperspec' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setSensorMode(mode.id)}
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  sensorMode === mode.id
                    ? 'bg-[#161E2E] text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">
            {sensorMode === 'optical' &&
              'High-resolution RGB UAV/Cartosat-3 optical band for visual structural inspection.'}
            {sensorMode === 'sar' &&
              'Simulated C-Band Synthetic Aperture Radar backscatter contrast (cloud-penetrating flood view).'}
            {sensorMode === 'hyperspectral' &&
              'Simulated SWIR/NIR false-color spectral index highlighting turbid water, debris, and saturated soils.'}
          </p>
        </div>

        {/* Multi-temporal Pre/Post Comparison */}
        {activeMission.preImageUrl && !customImageDataUrl && !customVideoUrl && (
          <div className="space-y-2 pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                <span>Multi-Temporal Change</span>
              </span>
              <button
                type="button"
                onClick={() => setCompareMode((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
                  compareMode
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                    : 'bg-transparent border-slate-700 text-slate-300 hover:text-slate-100'
                }`}
              >
                {compareMode ? 'Exit Compare' : 'Pre vs. Post'}
              </button>
            </div>
            {compareMode && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono text-slate-400">
                  <span>Pre-Disaster ({splitPercent}%)</span>
                  <span>Post-Disaster ({100 - splitPercent}%)</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={splitPercent}
                  onChange={(e) => setSplitPercent(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            )}
          </div>
        )}

        {/* Class Filter & Annotation Overlay Options */}
        <div className="space-y-2 pt-3 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Detection Class Filter</span>
            <label className="flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showBoxes}
                onChange={() => setShowBoxes((v) => !v)}
                className="rounded border-slate-700 bg-[#07090E] text-cyan-400"
              />
              <span>Boxes</span>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {OBJECT_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setClassFilter(f.id)}
                className={`px-2.5 py-1.5 text-xs text-left rounded border transition-colors cursor-pointer ${
                  classFilter === f.id
                    ? 'bg-[#161E2E] border-cyan-500/60 text-cyan-300 font-medium'
                    : 'border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Export Annotated Media */}
        <div className="pt-3 border-t border-slate-800 space-y-2">
          <button
            type="button"
            onClick={handleRecordAnnotatedVideo}
            disabled={isRecordingVideo || isDetecting}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-cyan-300 bg-[#161E2E] hover:bg-slate-800 disabled:opacity-50 border border-cyan-500/50 rounded-md transition-colors cursor-pointer"
          >
            {isRecordingVideo ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
            ) : (
              <Video className="w-3.5 h-3.5 text-cyan-400" />
            )}
            <span>
              {isRecordingVideo
                ? `Rendering Video (${recordingProgress}%)...`
                : 'Export Annotated UAV Video (.webm)'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportAnnotatedPng}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-transparent hover:bg-[#161E2E] border border-slate-800 rounded-md transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-400" />
            <span>Export Annotated Frame PNG</span>
          </button>
        </div>
      </aside>

      {/* Main Annotated Video / Imagery Stage */}
      <section className="flex-1 flex flex-col min-w-0 bg-[#07090E] p-4 lg:p-6 space-y-5 overflow-y-auto">
        {/* Stage Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-100">
              {customMediaName ? `Custom Aerial Feed — ${customMediaName}` : activeMission.name}
            </h1>
            <div className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
              {telemetry.platformName} · GNSS {telemetry.gnssLat.toFixed(5)}°N, {telemetry.gnssLon.toFixed(5)}°E · Alt {telemetry.altitudeM} m · Pitch {telemetry.pitchDeg}°
            </div>
          </div>
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            Showing {filteredDetections.length} of {detections.length} detections
          </div>
        </div>

        {/* Interactive 16:9 Annotated Viewport */}
        <div className="border border-slate-800 rounded-md overflow-hidden bg-[#0B0F17]">
          <div
            ref={stageRef}
            onMouseMove={handleMouseMoveStage}
            onMouseLeave={() => setProbe(null)}
            className="relative aspect-video w-full overflow-hidden cursor-crosshair select-none bg-black"
          >
            {/* Primary Media Layer: Uploaded Video OR Imagery */}
            {customVideoUrl ? (
              <video
                ref={videoRef}
                src={customVideoUrl}
                controls={false}
                loop
                playsInline
                muted
                style={{ filter: spectralFilterStyle }}
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                ref={imgRef}
                src={activeImageSrc}
                alt={`Disaster aerial feed for ${customMediaName || activeMission.name}`}
                referrerPolicy="no-referrer"
                style={{
                  filter: spectralFilterStyle,
                  transform: `scale(${isPlaying ? 1.04 : 1}) translate(${panOffsetX}%, ${panOffsetY}%)`,
                  transition: 'transform 120ms linear',
                }}
                className="w-full h-full object-cover"
              />
            )}

            {/* Analyzing Overlay */}
            {isDetecting && (
              <div className="absolute inset-0 bg-[#07090E]/65 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center gap-2 text-center px-4">
                <Loader2 className="w-7 h-7 text-cyan-400 animate-spin" />
                <div className="text-sm font-semibold text-slate-100">
                  Running Computer Vision Detection & Georeferencing
                </div>
                <div className="text-xs text-slate-300 font-mono">
                  Extracting objects, damage levels, bounding boxes, and WGS84 coordinates...
                </div>
              </div>
            )}

            {/* Pre-Disaster Multi-Temporal Comparison Split Overlay */}
            {compareMode && activeMission.preImageUrl && !customImageDataUrl && !customVideoUrl && (
              <>
                <div
                  className="absolute inset-0 overflow-hidden pointer-events-none"
                  style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                >
                  <img
                    src={activeMission.preImageUrl}
                    alt={`Pre-disaster baseline for ${activeMission.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-3 left-3 px-2.5 py-1 bg-[#07090E]/85 border border-slate-700 text-xs font-mono text-emerald-300">
                    PRE-DISASTER BASELINE
                  </div>
                </div>
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-cyan-400 pointer-events-none"
                  style={{ left: `${splitPercent}%` }}
                />
                <div className="absolute top-3 right-3 px-2.5 py-1 bg-[#07090E]/85 border border-slate-700 text-xs font-mono text-rose-300 pointer-events-none">
                  POST-DISASTER CAPTURE
                </div>
              </>
            )}

            {/* Bounding Box Vector Annotation Overlay */}
            {showBoxes && !compareMode && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  transform: `scale(${isPlaying && !customVideoUrl ? 1.04 : 1}) translate(${panOffsetX}%, ${panOffsetY}%)`,
                  transition: 'transform 120ms linear',
                }}
              >
                {filteredDetections.map((det) => {
                  const [ymin, xmin, ymax, xmax] = det.bbox;
                  const stroke = DAMAGE_STROKE[det.damageLevel] || '#38BDF8';
                  const isSelected = det.id === selectedDetectionId;

                  return (
                    <button
                      key={det.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDetection(det.id);
                      }}
                      style={{
                        top: `${ymin / 10}%`,
                        left: `${xmin / 10}%`,
                        height: `${(ymax - ymin) / 10}%`,
                        width: `${(xmax - xmin) / 10}%`,
                        borderColor: isSelected ? '#FFFFFF' : stroke,
                        backgroundColor: isSelected ? `${stroke}26` : `${stroke}14`,
                      }}
                      className="absolute border-2 pointer-events-auto cursor-pointer transition-colors group focus-visible:outline-none"
                    >
                      <span
                        style={{ backgroundColor: '#07090EE6', color: stroke }}
                        className="absolute -top-6 left-0 px-1.5 py-0.5 text-[10px] font-mono font-semibold whitespace-nowrap border border-slate-800"
                      >
                        {det.objectClass.replace('_', ' ')} · {(det.confidence * 100).toFixed(0)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Live Ground Coordinate Probe HUD */}
            <div className="absolute bottom-3 left-3 bg-[#07090E]/88 border border-slate-800 px-3 py-1.5 text-[11px] font-mono tabular-nums text-slate-200 pointer-events-none">
              {probe ? (
                <span>
                  PX ({probe.u}, {probe.v}) → WGS84 {probe.lat.toFixed(5)}°N, {probe.lon.toFixed(5)}°E
                </span>
              ) : (
                <span>Hover viewport to project pixel ray to WGS84 ground coordinate</span>
              )}
            </div>
          </div>

          {/* Playback & Frame Scrubber Bar */}
          <div className="px-4 py-2.5 bg-[#0E131D] border-t border-slate-800 flex items-center gap-4">
            <button
              type="button"
              onClick={togglePlayback}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#161E2E] hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 text-cyan-400" /> : <Play className="w-3.5 h-3.5 text-cyan-400" />}
              <span>{isPlaying ? 'Pause' : 'Play Feed'}</span>
            </button>

            <div className="flex-1 flex items-center gap-3">
              <Film className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <input
                type="range"
                min={0}
                max={totalFrames - 1}
                value={frameIndex}
                onChange={(e) => setFrameIndex(Number(e.target.value))}
                disabled={Boolean(customVideoUrl)}
                className="w-full"
              />
            </div>

            <div className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
              {customVideoUrl ? 'Uploaded Video Stream' : `Frame ${String(frameIndex + 1).padStart(3, '0')} / ${totalFrames}`}
            </div>
          </div>
        </div>

        {/* Multi-Temporal & Spectral Change Detection Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#0E131D] border border-slate-800 rounded-md p-4">
          <div>
            <div className="text-[11px] text-slate-400">Multi-Temporal Area Delta</div>
            <div className="mt-1 font-mono text-base font-semibold text-rose-400 tabular-nums">
              +{activeMission.affectedAreaSqKm.toFixed(2)} km²
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">EOS-04 SAR Backscatter Shift</div>
            <div className="mt-1 font-mono text-base font-semibold text-cyan-400 tabular-nums">
              {activeMission.disasterType === 'Mountain Landslide' ? '+4.6 dB' : '-8.4 dB'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Blocked / Severed Corridors</div>
            <div className="mt-1 font-mono text-base font-semibold text-amber-400 tabular-nums">
              {activeMission.roads.filter((r) => r.status === 'Blocked').length} of {activeMission.roads.length}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Active Spectral Mode</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100 uppercase">
              {sensorMode}
            </div>
          </div>
        </div>

        {/* Detected Objects Summary Table */}
        <div className="border border-slate-800 rounded-md bg-[#0E131D] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">
              Frame Detection Inspector (Click row to highlight bounding box)
            </h3>
            <span className="text-[11px] font-mono text-slate-400">
              Normalized BBox [ymin, xmin, ymax, xmax]
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-medium">
                  <th className="py-2.5 px-4">ID</th>
                  <th className="py-2.5 px-4">Detection</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Severity</th>
                  <th className="py-2.5 px-4 text-right">Conf.</th>
                  <th className="py-2.5 px-4 text-right">Ground Lat / Lon</th>
                  <th className="py-2.5 px-4 text-right">BBox</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredDetections.map((det) => {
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
                    <tr
                      key={det.id}
                      onClick={() => onSelectDetection(det.id)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-[#161E2E]' : 'hover:bg-[#131926]'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono text-cyan-400">{det.id}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-100">{det.label}</td>
                      <td className="py-2.5 px-4 text-slate-300 capitalize">
                        {det.objectClass.replace('_', ' ')}
                      </td>
                      <td className={`py-2.5 px-4 font-mono font-medium capitalize ${tone}`}>
                        {det.damageLevel}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                        {(det.confidence * 100).toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                        {det.lat.toFixed(5)}, {det.lon.toFixed(5)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                        [{det.bbox.join(', ')}]
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
