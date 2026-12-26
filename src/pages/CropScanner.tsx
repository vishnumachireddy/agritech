import { useState, useRef } from "react";
import { Upload, Camera, ScanLine, AlertTriangle, ShieldAlert, X } from "lucide-react";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { API_BASE } from "@/config";
import { contextService } from "@/services/voice/ContextService";

interface ScanResult {
  disease: string;
  confidence: number;
  severity: string;
  symptoms: string[];
  treatment: string;
  prevention: string;
}

const CropScanner = () => {
  const [selectedCrop, setSelectedCrop] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageSizeKb, setImageSizeKb] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [scanStage, setScanStage] = useState<string>("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const handleReset = () => {
    setImagePreview(null);
    setImageBase64(null);
    setImageSizeKb(null);
    setResult(null);
    setScanError(null);
    setFileError(null);
    setSelectedCrop("");
    setScanStage("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  /**
   * Client-side image downscaling and compression to 960px JPEG (~60-90 KB)
   * before dispatching to the disease detection pipeline.
   */
  const optimizeImage = (
    fileOrDataUrl: File | string,
    maxDimension = 960,
    quality = 0.82
  ): Promise<{ previewUrl: string; base64: string; sizeKb: number }> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width === 0 || height === 0) {
          reject(new Error("Image has invalid dimensions"));
          return;
        }

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas context initialization failed"));
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const optimizedDataUrl = canvas.toDataURL("image/jpeg", quality);
        const base64Clean = optimizedDataUrl.split(",")[1];
        const sizeKb = Math.round((base64Clean.length * 3) / 4 / 1024);
        resolve({ previewUrl: optimizedDataUrl, base64: base64Clean, sizeKb });
      };
      img.onerror = () => reject(new Error("Unable to read or parse image"));

      if (typeof fileOrDataUrl === "string") {
        img.src = fileOrDataUrl;
      } else {
        const reader = new FileReader();
        reader.onload = (e) => {
          img.src = e.target?.result as string;
        };
        reader.onerror = () => reject(new Error("Failed to read file"));
        reader.readAsDataURL(fileOrDataUrl);
      }
    });
  };

  const openCamera = async () => {
    try {
      if (!navigator?.mediaDevices?.getUserMedia) {
        toast.error("Camera is not supported on this browser or connection");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      setCameraStream(stream);
      setIsCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 100);
    } catch (err: any) {
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        toast.error("Camera permission was denied. Allow camera access in browser settings.");
      } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        toast.error("No camera found on this device");
      } else {
        toast.error("Camera access failed: " + (err.message || "Unknown error"));
      }
      console.error("Camera error:", err);
    }
  };

  const closeCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
    }
    setCameraStream(null);
    setIsCameraOpen(false);
  };

  const captureImage = async () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video.videoWidth === 0 || video.videoHeight === 0) {
        toast.error("Camera video feed is not ready. Try again.");
        return;
      }
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const rawDataUrl = canvas.toDataURL("image/jpeg", 0.9);
        closeCamera();
        setFileError(null);
        setScanError(null);

        setIsProcessingImage(true);
        try {
          const { previewUrl, base64, sizeKb } = await optimizeImage(rawDataUrl);
          setImagePreview(previewUrl);
          setImageBase64(base64);
          setImageSizeKb(sizeKb);
          setResult(null);
          toast.success(`Photo captured (${sizeKb} KB)`);
        } catch {
          setImagePreview(rawDataUrl);
          setImageBase64(rawDataUrl.split(",")[1]);
          setResult(null);
          toast.success("Image captured");
        } finally {
          setIsProcessingImage(false);
        }
      }
    }
  };

  const handleFileSelect = async (file: File) => {
    if (!file) return;
    setFileError(null);
    setScanError(null);

    if (file.size === 0) {
      const msg = "The selected file is empty. Choose a valid image.";
      setFileError(msg);
      toast.error(msg);
      return;
    }

    const allowedMimes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedMimes.includes(file.type.toLowerCase())) {
      const msg = "Unsupported file type. Upload a JPEG, PNG, or WebP image.";
      setFileError(msg);
      toast.error(msg);
      return;
    }

    setIsProcessingImage(true);
    try {
      const { previewUrl, base64, sizeKb } = await optimizeImage(file);
      setImagePreview(previewUrl);
      setImageBase64(base64);
      setImageSizeKb(sizeKb);
      setResult(null);
      toast.success(`Image ready (${sizeKb} KB)`);
    } catch (err) {
      console.error("Image optimization error:", err);
      const msg = "Could not read this image. Select a valid JPEG, PNG, or WebP photo.";
      setFileError(msg);
      toast.error(msg);
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleAnalyze = async () => {
    if (!imageBase64) {
      toast.error("Upload or capture a crop image first");
      return;
    }
    setLoading(true);
    setResult(null);
    setScanError(null);
    setScanStage("Scanning your crop...");

    let diagnosticResult: ScanResult | null = null;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6500);

    // Channel 1: Supabase Edge Function
    try {
      const { data, error } = await supabase.functions.invoke("crop-disease-scan", {
        body: { imageBase64, cropType: selectedCrop },
      });
      clearTimeout(timeoutId);

      if (!error && data && !data.error && data.disease) {
        diagnosticResult = data as ScanResult;
      } else {
        throw new Error(error?.message || data?.error || "Edge function empty response");
      }
    } catch (primaryErr: any) {
      clearTimeout(timeoutId);
      console.warn("Primary Edge Function unavailable, trying backend failover:", primaryErr.message);

      // Channel 2: FastAPI Backend route failover
      try {
        setScanStage("Identifying possible diseases...");
        const failoverRes = await fetch(`${API_BASE}/crop-disease-scan`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64,
            cropType: selectedCrop || "Crop",
          }),
        });

        if (failoverRes.ok) {
          const failoverData = await failoverRes.json();
          if (failoverData && failoverData.disease) {
            diagnosticResult = failoverData as ScanResult;
          }
        }
      } catch (backupErr) {
        console.warn("Failover diagnostic engine also offline:", backupErr);
      }
    }

    if (diagnosticResult) {
      setResult(diagnosticResult);
      contextService.setScreenData("cropScan", diagnosticResult);
      toast.success("Analysis complete");
    } else {
      const errMsg = "Both diagnostic services are unreachable or timed out. Check your connection and retry.";
      setScanError(errMsg);
      toast.error(errMsg);
    }

    setLoading(false);
    setScanStage("");
  };

  const severityStyle = (severity: string) => {
    switch (severity?.toLowerCase()) {
      case "high":
        return "border-destructive/30 bg-destructive/10 text-destructive";
      case "medium":
        return "border-agri-amber/30 bg-agri-amber/10 text-agri-amber";
      case "low":
        return "border-primary/30 bg-primary/10 text-primary";
      default:
        return "border-border bg-secondary text-secondary-foreground";
    }
  };

  const confidenceValue = result ? Math.min(100, Math.max(0, Number(result.confidence) || 0)) : 0;

  return (
    <div className="animate-fade-in space-y-6">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            Crop Disease Scanner
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Upload or photograph a leaf to receive pathology findings, symptoms, and treatment guidance.
          </p>
        </div>
        {(imagePreview || result) && (
          <Button variant="outline" size="sm" onClick={handleReset} className="self-start sm:self-auto">
            <X className="w-3.5 h-3.5" strokeWidth={1.5} /> Clear scan
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Upload column */}
        <section className="lg:col-span-5 bg-card rounded-xl border border-border p-5 sm:p-6 card-shadow space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-foreground">1. Input image</h2>
            {imageSizeKb !== null && (
              <span className="meta-mono text-xs text-muted-foreground">{imageSizeKb} KB</span>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="scanner-crop-type" className="text-xs font-medium text-muted-foreground block">
              Crop type (optional)
            </label>
            <select
              id="scanner-crop-type"
              value={selectedCrop}
              onChange={(e) => setSelectedCrop(e.target.value)}
              className="w-full h-10 bg-background border border-input rounded-lg px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Auto-detect crop</option>
              <option value="Tomato">Tomato</option>
              <option value="Potato">Potato</option>
              <option value="Rice">Rice</option>
              <option value="Cotton">Cotton</option>
              <option value="Maize">Maize</option>
            </select>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileSelect(file);
            }}
          />

          <div
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileSelect(file);
            }}
            className="border border-dashed border-input rounded-xl bg-background hover:bg-muted/50 transition-colors duration-150 cursor-pointer overflow-hidden aspect-[4/3] flex flex-col items-center justify-center text-center p-4"
            onClick={() => fileInputRef.current?.click()}
          >
            {isProcessingImage ? (
              <AgriLoader
                variant="upload"
                size="lg"
                layout="stack"
                label="Uploading image..."
                sublabel="Processing image..."
              />
            ) : imagePreview ? (
              <img src={imagePreview} alt="Selected crop leaf preview" className="w-full h-full rounded-lg object-cover" />
            ) : (
              <div className="space-y-2 max-w-[240px]">
                <Upload className="w-6 h-6 text-muted-foreground mx-auto" strokeWidth={1.5} />
                <p className="text-sm font-medium text-foreground">Drop a leaf photo or browse</p>
                <p className="text-xs text-muted-foreground">JPEG, PNG, or WebP. Resized locally before upload.</p>
              </div>
            )}
          </div>

          {fileError && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
              <span>{fileError}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} className="h-10">
              <Upload className="w-4 h-4" strokeWidth={1.5} /> Upload file
            </Button>
            <Button type="button" variant="outline" onClick={openCamera} className="h-10">
              <Camera className="w-4 h-4" strokeWidth={1.5} /> Open camera
            </Button>
          </div>

          <Button onClick={handleAnalyze} disabled={loading || isProcessingImage || !imageBase64} className="w-full h-11">
            {loading ? (
              <AgriLoaderIcon variant="scanner" size="xs" />
            ) : (
              <ScanLine className="w-4 h-4" strokeWidth={1.5} />
            )}
            {loading ? scanStage || "Scanning your crop..." : "Analyze image"}
          </Button>
        </section>

        {/* Results column */}
        <section className="lg:col-span-7 bg-card rounded-xl border border-border overflow-hidden card-shadow flex flex-col min-h-[420px]">
          <div className="bg-surface-deep px-5 sm:px-6 py-3.5 border-b border-border flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-foreground">2. Diagnostic report</h2>
            {result && (
              <Badge variant="outline" className={`capitalize ${severityStyle(result.severity)}`}>
                {result.severity} severity
              </Badge>
            )}
          </div>

          <div className="p-5 sm:p-6 flex-1 bg-card">
            {loading && (
              <div className="flex flex-col items-center justify-center text-center py-20 h-full gap-3">
                <AgriLoader
                  variant="scanner"
                  size="lg"
                  layout="stack"
                  label="Scanning your crop..."
                  sublabel={scanStage || "Analyzing leaf condition..."}
                />
              </div>
            )}

            {!loading && scanError && (
              <div className="flex flex-col items-center justify-center text-center py-16 h-full max-w-sm mx-auto gap-3">
                <div className="w-10 h-10 rounded-lg bg-destructive/10 text-destructive flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <p className="text-sm font-medium text-foreground">Analysis unavailable</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{scanError}</p>
                <Button variant="outline" size="sm" onClick={handleAnalyze} disabled={!imageBase64} className="mt-1">
                  Retry analysis
                </Button>
              </div>
            )}

            {!loading && !scanError && !result && (
              <div className="flex flex-col items-center justify-center text-center py-20 h-full text-muted-foreground">
                <ShieldAlert className="w-8 h-8 mb-3 opacity-40" strokeWidth={1.5} />
                <p className="text-sm font-medium text-foreground">No report yet</p>
                <p className="text-xs text-muted-foreground mt-1 max-w-[260px]">
                  Select a well-lit photo of an affected leaf and run analysis to view findings here.
                </p>
              </div>
            )}

            {!loading && result && (
              <div className="space-y-6 animate-fade-in">
                <div className="rounded-lg border border-border bg-background p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Detected condition</p>
                      <p className="text-xl sm:text-2xl font-medium tracking-[-0.015em] text-foreground mt-0.5">
                        {result.disease}
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-xs text-muted-foreground">Confidence</p>
                      <p className="meta-mono text-xl font-medium text-primary mt-0.5">{confidenceValue}%</p>
                    </div>
                  </div>
                  <Progress value={confidenceValue} className="h-1.5" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-medium text-foreground">Observed symptoms</h3>
                    <ul className="space-y-2 text-sm text-muted-foreground">
                      {result.symptoms?.map((s, i) => (
                        <li key={i} className="flex items-start gap-2.5 leading-relaxed">
                          <span className="w-1.5 h-1.5 rounded-full bg-agri-amber shrink-0 mt-2" />
                          <span>{s}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <h3 className="text-sm font-medium text-foreground mb-1.5">Recommended treatment</h3>
                      <p className="text-sm text-foreground bg-background p-3.5 rounded-lg border border-border leading-relaxed">
                        {result.treatment}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-foreground mb-1.5">Prevention guidance</h3>
                      <p className="text-sm text-muted-foreground leading-relaxed">{result.prevention}</p>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-agri-amber/25 bg-agri-amber/5 p-3.5 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-agri-amber shrink-0 mt-0.5" strokeWidth={1.5} />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Diagnostic results are advisory only. Confirm with a local agricultural officer before large-scale chemical application.
                  </p>
                </div>
              </div>
            )}
          </div>

          <canvas ref={canvasRef} className="hidden" />

          <Dialog
            open={isCameraOpen}
            onOpenChange={(open) => {
              if (!open) closeCamera();
            }}
          >
            <DialogContent className="sm:max-w-xl p-0 overflow-hidden bg-black border-border" aria-describedby="camera-feed-desc">
              <DialogHeader className="sr-only">
                <DialogTitle>Camera view</DialogTitle>
                <DialogDescription id="camera-feed-desc">
                  Live camera stream for capturing crop leaf photos
                </DialogDescription>
              </DialogHeader>
              <div className="relative aspect-video bg-black flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                  onLoadedMetadata={() => videoRef.current?.play()}
                />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-56 h-56 border border-dashed border-white/60 rounded-lg" />
                </div>
              </div>
              <div className="p-4 bg-card border-t border-border flex justify-center gap-3">
                <Button variant="outline" onClick={closeCamera}>Cancel</Button>
                <Button onClick={captureImage}>
                  <Camera className="w-4 h-4" strokeWidth={1.5} /> Capture photo
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </section>
      </div>
    </div>
  );
};

export default CropScanner;
