// Dual-Engine Speech Recognition Service for AgroSmart AI
// 1. Auto/Server mode: MediaRecorder -> POST /api/voice/transcribe (Groq Whisper for accurate
//    Telugu Unicode, English, and Telugu-English code-switched recognition).
// 2. Browser mode: Web Speech API ('te-IN' / 'en-IN') fallback with fresh instance per locale,
//    duplicate-transcript debounce, silence detection, and graceful bilingual error messages.

import { API_BASE } from "@/config";

export type RecognitionState = "idle" | "listening" | "processing" | "error";
export type VoiceInputMode = "auto" | "en" | "te";

export interface SpeechRecognitionCallbacks {
  onStateChange: (state: RecognitionState) => void;
  onTranscript: (
    transcript: string,
    isFinal: boolean,
    alternatives?: string[],
    detectedLanguage?: "en" | "te"
  ) => void;
  onError: (errorMessage: string, errorCode: string) => void;
  onEnd: () => void;
}

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

export class SpeechRecognitionService {
  private recognition: any = null;
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private audioChunks: Blob[] = [];
  private isListening = false;
  private currentLanguage: "en" | "te" = "en";
  private inputMode: VoiceInputMode = "en";
  private whisperAvailable = false;
  private callbacks: Partial<SpeechRecognitionCallbacks> = {};
  private silenceTimer: any = null;
  private maxRecordTimer: any = null;
  private manualStop = false;
  private lastFinalText = "";
  private lastFinalAt = 0;

  private getRecognitionCtor() {
    if (typeof window === "undefined") return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  public setWhisperAvailable(available: boolean) {
    this.whisperAvailable = available;
  }

  public isWhisperAvailable(): boolean {
    return this.whisperAvailable;
  }

  public setInputMode(mode: VoiceInputMode) {
    this.inputMode = mode;
    if (mode === "en" || mode === "te") {
      this.currentLanguage = mode;
    }
  }

  public getInputMode(): VoiceInputMode {
    return this.inputMode;
  }

  public setLanguage(lang: "en" | "te") {
    this.currentLanguage = lang;
  }

  public getActiveLocale(): "en-IN" | "te-IN" {
    return this.currentLanguage === "te" ? "te-IN" : "en-IN";
  }

  public setCallbacks(callbacks: Partial<SpeechRecognitionCallbacks>) {
    this.callbacks = callbacks;
  }

  public isSupported(): boolean {
    const hasMediaRecorder =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== "undefined";
    return Boolean(this.getRecognitionCtor() || (this.whisperAvailable && hasMediaRecorder));
  }

  public isBrowserSpeechSupported(): boolean {
    return Boolean(this.getRecognitionCtor());
  }

  private emitFinalOnce(text: string, alternatives: string[], detectedLang?: "en" | "te") {
    const normalized = text.trim();
    if (!normalized) return;
    const now = Date.now();
    // Duplicate guard: prevent rapid identical STT final firings
    if (normalized.toLowerCase() === this.lastFinalText && now - this.lastFinalAt < 1800) {
      return;
    }
    this.lastFinalText = normalized.toLowerCase();
    this.lastFinalAt = now;
    this.callbacks.onTranscript?.(normalized, true, alternatives, detectedLang);
  }

  private async blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = typeof reader.result === "string" ? reader.result : "";
        const comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(new Error("Failed to encode audio"));
      reader.readAsDataURL(blob);
    });
  }

  private async startWhisperCapture(hintLang: "auto" | "en" | "te"): Promise<boolean> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaStream = stream;
      this.audioChunks = [];
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      this.mediaRecorder = recorder;
      this.isListening = true;
      this.manualStop = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.audioChunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        clearTimeout(this.maxRecordTimer);
        this.cleanupMediaStream();
        this.isListening = false;
        const wasManualAbort = this.manualStop && this.audioChunks.length === 0;
        if (wasManualAbort) {
          this.callbacks.onStateChange?.("idle");
          this.callbacks.onEnd?.();
          return;
        }
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(this.audioChunks, { type: mimeType });
        this.audioChunks = [];

        if (blob.size < 600) {
          this.callbacks.onStateChange?.("idle");
          this.callbacks.onEnd?.();
          return;
        }

        this.callbacks.onStateChange?.("processing");
        try {
          const audioBase64 = await this.blobToBase64(blob);
          const token =
            typeof localStorage !== "undefined"
              ? localStorage.getItem("agri_token") || localStorage.getItem("access_token")
              : null;
          const res = await fetch(`${API_BASE}/voice/transcribe`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              audio_base64: audioBase64,
              mime_type: mimeType,
              language: hintLang,
            }),
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const data = await res.json();
          const transcript = String(data?.transcript || "").trim();
          const detLang: "en" | "te" = data?.language === "te" ? "te" : "en";
          if (!transcript) {
            this.callbacks.onError?.(
              this.currentLanguage === "te"
                ? "మాట స్పష్టంగా వినిపించలేదు. మళ్లీ ప్రయత్నించండి."
                : "Could not catch clear speech. Please try again.",
              "no-speech"
            );
            return;
          }
          this.emitFinalOnce(transcript, [transcript], detLang);
        } catch {
          this.callbacks.onError?.(
            this.currentLanguage === "te"
              ? "సర్వర్ వాయిస్ ట్రాన్స్‌క్రిప్షన్ అందుబాటులో లేదు. బ్రౌజర్ మైక్ లేదా టెక్స్ట్ వాడండి."
              : "Server speech transcription unavailable. Switched to browser recognition or text input.",
            "network"
          );
        } finally {
          this.callbacks.onEnd?.();
        }
      };

      recorder.start();
      this.callbacks.onStateChange?.("listening");
      // Auto-stop after 12 seconds so clips stay fast and low-latency
      this.maxRecordTimer = setTimeout(() => {
        if (this.mediaRecorder && this.mediaRecorder.state === "recording") {
          this.mediaRecorder.stop();
        }
      }, 12000);
      return true;
    } catch (err: any) {
      this.cleanupMediaStream();
      this.isListening = false;
      const msg =
        err?.name === "NotAllowedError"
          ? this.currentLanguage === "te"
            ? "మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. దయచేసి బ్రౌజర్ సెట్టింగ్స్‌లో మైక్రోఫోన్ అనుమతించండి."
            : "Microphone access was denied. Please allow microphone permissions in your browser."
          : err?.name === "NotFoundError"
          ? this.currentLanguage === "te"
            ? "మైక్రోఫోన్ కనుగొనబడలేదు."
            : "No microphone device was found."
          : this.currentLanguage === "te"
          ? "మైక్రోఫోన్ ప్రారంభించడంలో సమస్య ఏర్పడింది."
          : "Could not start microphone recording.";
      this.callbacks.onError?.(msg, err?.name || "audio-capture");
      return false;
    }
  }

  private cleanupMediaStream() {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.mediaStream = null;
    }
  }

  /**
   * Always creates a clean Web Speech instance configured for the exact requested BCP-47 locale.
   * Reusing a single instance across language switches causes Chromium to ignore `lang` updates.
   */
  private createInstance(lang: "en" | "te") {
    const SpeechRecognitionClass = this.getRecognitionCtor();
    if (!SpeechRecognitionClass) return null;

    const instance = new SpeechRecognitionClass();
    instance.lang = lang === "te" ? "te-IN" : "en-IN";
    instance.continuous = false;
    instance.interimResults = true;
    instance.maxAlternatives = 3;

    instance.onstart = () => {
      this.isListening = true;
      this.manualStop = false;
      this.callbacks.onStateChange?.("listening");
      this.resetSilenceTimer();
    };

    instance.onresult = (event: any) => {
      this.resetSilenceTimer();
      let interim = "";
      let final = "";
      const alternatives: string[] = [];

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const item = event.results[i];
        if (item.isFinal) {
          final += item[0].transcript;
          for (let j = 0; j < item.length; j++) {
            const alt = item[j]?.transcript?.trim();
            if (alt && !alternatives.includes(alt)) {
              alternatives.push(alt);
            }
          }
        } else {
          interim += item[0].transcript;
        }
      }

      const text = (final || interim).trim();
      const isFinal = Boolean(final);

      if (text) {
        if (isFinal) {
          this.emitFinalOnce(text, alternatives, lang);
          this.callbacks.onStateChange?.("processing");
        } else {
          this.callbacks.onTranscript?.(text, false, alternatives, lang);
        }
      }
    };

    instance.onerror = (event: any) => {
      clearTimeout(this.silenceTimer);
      this.isListening = false;
      const errCode = event.error || "unknown";
      let message = "";

      switch (errCode) {
        case "not-allowed":
        case "permission-denied":
          message =
            this.currentLanguage === "te"
              ? "మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. దయచేసి బ్రౌజర్ సెట్టింగ్స్‌లో మైక్రోఫోన్ అనుమతించండి."
              : "Microphone access was denied. Please allow microphone permissions in your browser.";
          break;
        case "audio-capture":
          message =
            this.currentLanguage === "te"
              ? "మైక్రోఫోన్ కనుగొనబడలేదు లేదా మరొక యాప్‌లో వాడుతున్నారు."
              : "No working microphone found or it is being used by another app.";
          break;
        case "no-speech":
          message =
            this.currentLanguage === "te"
              ? "శబ్దం వినిపించలేదు. తెలుగులో లేదా ఇంగ్లీష్‌లో మళ్లీ స్పష్టంగా మాట్లాడండి."
              : "No speech was detected. Please try speaking again.";
          break;
        case "language-not-supported":
          message =
            this.currentLanguage === "te"
              ? "ఈ బ్రౌజర్‌లో తెలుగు వాయిస్ గుర్తింపు సపోర్ట్ లేదు. Google Chrome వాడండి లేదా తెలుగులో టైప్ చేయండి."
              : "Selected speech recognition language is not supported in this browser.";
          break;
        case "network":
          message =
            this.currentLanguage === "te"
              ? "నెట్‌వర్క్ సమస్య ఏర్పడింది. ఇంటర్నెట్ కనెక్షన్ తనిఖీ చేయండి."
              : "Network error occurred with speech recognition. Check your connection.";
          break;
        case "aborted":
          return;
        default:
          message =
            this.currentLanguage === "te"
              ? `వాయిస్ గుర్తించడంలో సమస్య ఏర్పడింది (${errCode}).`
              : `Speech recognition error: ${errCode}`;
      }

      this.callbacks.onStateChange?.("error");
      this.callbacks.onError?.(message, errCode);
    };

    instance.onend = () => {
      clearTimeout(this.silenceTimer);
      this.isListening = false;
      if (!this.manualStop) {
        this.callbacks.onStateChange?.("idle");
      }
      this.callbacks.onEnd?.();
    };

    return instance;
  }

  private resetSilenceTimer() {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => {
      if (this.isListening) {
        this.stop();
      }
    }, 9000);
  }

  public start(lang?: "en" | "te", modeOverride?: VoiceInputMode): boolean {
    const mode = modeOverride || this.inputMode;
    if (lang) {
      this.currentLanguage = lang;
    }

    // Prefer Groq Whisper server STT when explicitly in "auto" mode and backend supports it
    if (
      mode === "auto" &&
      this.whisperAvailable &&
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== "undefined"
    ) {
      this.abort();
      void this.startWhisperCapture("auto");
      return true;
    }

    if (!this.isBrowserSpeechSupported()) {
      if (
        this.whisperAvailable &&
        typeof navigator !== "undefined" &&
        Boolean(navigator.mediaDevices?.getUserMedia) &&
        typeof MediaRecorder !== "undefined"
      ) {
        this.abort();
        void this.startWhisperCapture(this.currentLanguage);
        return true;
      }
      this.callbacks.onError?.(
        this.currentLanguage === "te"
          ? "ఈ బ్రౌజర్‌లో వాయిస్ రికగ్నిషన్ సపోర్ట్ లేదు. దయచేసి టెక్స్ట్ ఉపయోగించండి."
          : "Voice recognition is not supported in this browser. Please use text input.",
        "unsupported"
      );
      return false;
    }

    // Safely abort any stale instance before creating a fresh one for the active locale
    if (this.recognition) {
      try {
        this.manualStop = true;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
      this.isListening = false;
    }

    const effectiveBrowserLang: "en" | "te" =
      mode === "te" ? "te" : mode === "en" ? "en" : this.currentLanguage;
    this.currentLanguage = effectiveBrowserLang;

    try {
      this.recognition = this.createInstance(effectiveBrowserLang);
      if (!this.recognition) return false;
      this.manualStop = false;
      this.recognition.start();
      return true;
    } catch (err) {
      console.warn("SpeechRecognition start error:", err);
      this.isListening = false;
      return false;
    }
  }

  public stop() {
    clearTimeout(this.silenceTimer);
    clearTimeout(this.maxRecordTimer);
    this.manualStop = true;
    if (this.mediaRecorder && this.mediaRecorder.state === "recording") {
      try {
        // Stop normally so onstop uploads and transcribes the recorded clip
        this.mediaRecorder.stop();
        return;
      } catch {
        this.cleanupMediaStream();
      }
    }
    if (this.recognition && this.isListening) {
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
    }
    this.isListening = false;
    this.callbacks.onStateChange?.("idle");
  }

  public abort() {
    clearTimeout(this.silenceTimer);
    clearTimeout(this.maxRecordTimer);
    this.manualStop = true;
    this.audioChunks = [];
    if (this.mediaRecorder && this.mediaRecorder.state === "recording") {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
    this.cleanupMediaStream();
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
    }
    this.isListening = false;
    this.callbacks.onStateChange?.("idle");
  }
}

export const speechRecognitionService = new SpeechRecognitionService();
