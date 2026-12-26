// Reusable Web Speech API Recognition Service for AgroSmart AI
// Reliable English ('en-IN') and Telugu ('te-IN') turn-by-turn speech recognition.

export type RecognitionState = "idle" | "listening" | "processing" | "error";

export interface SpeechRecognitionCallbacks {
  onStateChange: (state: RecognitionState) => void;
  onTranscript: (transcript: string, isFinal: boolean, alternatives?: string[]) => void;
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
  private isListening: boolean = false;
  private currentLanguage: "en" | "te" = "en";
  private callbacks: Partial<SpeechRecognitionCallbacks> = {};
  private silenceTimer: any = null;
  private manualStop: boolean = false;

  private getRecognitionCtor() {
    if (typeof window === "undefined") return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  /**
   * Always creates a clean instance configured for the exact requested BCP-47 locale.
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
        this.callbacks.onTranscript?.(text, isFinal, alternatives);
      }

      if (isFinal) {
        this.callbacks.onStateChange?.("processing");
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
    return Boolean(this.getRecognitionCtor());
  }

  public start(lang?: "en" | "te"): boolean {
    if (lang) {
      this.currentLanguage = lang;
    }

    if (!this.isSupported()) {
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

    try {
      this.recognition = this.createInstance(this.currentLanguage);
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
    this.manualStop = true;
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
    this.manualStop = true;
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
