// Opt-in Browser Screen Capture Service (getDisplayMedia) for AgroSmart AI
// Strict privacy rules:
// - NEVER captures silently or automatically on mount.
// - ALWAYS requires explicit user gesture and browser permission dialog.
// - Provides clear start/stop controls and auto-cleans up when sharing ends.
// - Never reads passwords, auth tokens, or hidden input values.

export interface ScreenCaptureState {
  active: boolean;
  label: string;
  startedAt: string | null;
}

type StateListener = (state: ScreenCaptureState) => void;

export class ScreenCaptureService {
  private stream: MediaStream | null = null;
  private listeners: Set<StateListener> = new Set();
  private startedAt: string | null = null;

  public isSupported(): boolean {
    return (
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function")
    );
  }

  public getState(): ScreenCaptureState {
    const track = this.stream?.getVideoTracks()?.[0];
    return {
      active: Boolean(track && track.readyState === "live"),
      label: track?.label || "",
      startedAt: this.startedAt,
    };
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    const snap = this.getState();
    this.listeners.forEach((fn) => fn(snap));
  }

  public async start(): Promise<ScreenCaptureState> {
    if (!this.isSupported()) {
      throw new Error("Screen sharing is not supported in this browser.");
    }
    this.stop();

    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: "never" } as MediaTrackConstraints,
      audio: false,
    });

    this.stream = stream;
    this.startedAt = new Date().toISOString();

    const [videoTrack] = stream.getVideoTracks();
    if (videoTrack) {
      videoTrack.onended = () => {
        this.stream = null;
        this.startedAt = null;
        this.emit();
      };
    }

    this.emit();
    return this.getState();
  }

  public stop() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => {
        t.onended = null;
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.stream = null;
    }
    this.startedAt = null;
    this.emit();
  }

  /**
   * Captures a single JPEG frame from the user-approved screen share stream (in-memory only).
   * Returns null if screen sharing is inactive or unavailable.
   */
  public async captureFrameBase64(maxWidth = 1024, quality = 0.6): Promise<string | null> {
    const track = this.stream?.getVideoTracks()?.[0];
    if (!this.stream || !track || track.readyState !== "live" || typeof document === "undefined") {
      return null;
    }
    try {
      const video = document.createElement("video");
      video.srcObject = this.stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      if (!video.videoWidth || !video.videoHeight) {
        video.srcObject = null;
        return null;
      }
      const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        video.srcObject = null;
        return null;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      video.pause();
      video.srcObject = null;
      const commaIdx = dataUrl.indexOf(",");
      return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : null;
    } catch {
      return null;
    }
  }
}

export const screenCaptureService = new ScreenCaptureService();
