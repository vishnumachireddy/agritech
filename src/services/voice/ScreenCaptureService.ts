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
}

export const screenCaptureService = new ScreenCaptureService();
