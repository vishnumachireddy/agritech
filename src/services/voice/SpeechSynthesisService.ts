// Reusable Browser SpeechSynthesis Service for AgroSmart AI
// Supports English ('en-IN', 'en-US') and Telugu ('te-IN') WITHOUT forcing English voices onto Telugu text.

export interface SpeechSynthesisCallbacks {
  onStart: () => void;
  onEnd: () => void;
  onError: (error: string) => void;
}

export class SpeechSynthesisService {
  private synth: SpeechSynthesis | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private isMuted: boolean = false;
  private lastSpokenText: string = "";
  private lastSpokenLang: "en" | "te" = "en";
  private callbacks: Partial<SpeechSynthesisCallbacks> = {};

  constructor() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      this.synth = window.speechSynthesis;
      this.loadVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = () => this.loadVoices();
      }
    }
  }

  private loadVoices(): SpeechSynthesisVoice[] {
    if (!this.synth) return [];
    const list = this.synth.getVoices();
    if (list && list.length > 0) {
      this.voices = list;
    }
    return this.voices;
  }

  public setCallbacks(callbacks: Partial<SpeechSynthesisCallbacks>) {
    this.callbacks = callbacks;
  }

  public isSupported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  public hasTeluguVoice(): boolean {
    const voices = this.loadVoices();
    return voices.some((v) => {
      const lang = (v.lang || "").toLowerCase();
      const name = (v.name || "").toLowerCase();
      return lang.startsWith("te") || name.includes("telugu") || name.includes("తెలుగు") || name.includes("shruti") || name.includes("mohan");
    });
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (muted) {
      this.stop();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  private getBestVoice(lang: "en" | "te"): SpeechSynthesisVoice | null {
    const voices = this.loadVoices();

    if (lang === "te") {
      // Strictly match Telugu voices — NEVER substitute an en-IN voice for Telugu script
      // because feeding Telugu Unicode to an English voice engine produces silence or garbage.
      const teluguVoice = voices.find((v) => {
        const l = (v.lang || "").toLowerCase();
        const n = (v.name || "").toLowerCase();
        return l.startsWith("te") || n.includes("telugu") || n.includes("తెలుగు") || n.includes("shruti") || n.includes("mohan");
      });
      return teluguVoice || null;
    }

    const indianVoice = voices.find((v) => (v.lang || "").toLowerCase().includes("en-in"));
    if (indianVoice) return indianVoice;

    const englishVoice = voices.find((v) => (v.lang || "").toLowerCase().startsWith("en"));
    if (englishVoice) return englishVoice;

    return voices[0] || null;
  }

  private sanitizeForSpeech(text: string, lang: "en" | "te"): string {
    const stripped = text.replace(/[*_#`~]/g, "").trim();
    if (lang === "te") {
      return stripped
        .replace(/₹\s*/g, "రూపాయలు ")
        .replace(/°C/g, " డిగ్రీల సెల్సియస్")
        .replace(/km\/h/gi, " కిలోమీటర్లు ప్రతి గంటకు")
        .replace(/%/g, " శాతం");
    }
    return stripped
      .replace(/₹\s*/g, "Rupees ")
      .replace(/°C/g, " degrees Celsius")
      .replace(/km\/h/gi, " kilometers per hour")
      .replace(/%/g, " percent");
  }

  public speak(
    text: string,
    lang: "en" | "te" = "en",
    onFinish?: () => void
  ): boolean {
    if (!this.synth || this.isMuted || !text.trim()) {
      onFinish?.();
      return false;
    }

    // Automatically detect Telugu Unicode script even if toggle says EN
    const effectiveLang: "en" | "te" = /[\u0C00-\u0C7F]/.test(text) ? "te" : lang;

    this.stop();

    this.lastSpokenText = text;
    this.lastSpokenLang = effectiveLang;

    try {
      const cleanText = this.sanitizeForSpeech(text, effectiveLang);
      const utterance = new SpeechSynthesisUtterance(cleanText);
      const voice = this.getBestVoice(effectiveLang);

      // Assign voice ONLY if it matches the target language; otherwise let the browser pick a cloud voice via utterance.lang
      if (voice) {
        utterance.voice = voice;
      }
      utterance.lang = effectiveLang === "te" ? "te-IN" : "en-IN";
      utterance.rate = effectiveLang === "te" ? 0.92 : 1.0;
      utterance.pitch = 1.0;

      utterance.onstart = () => {
        this.callbacks.onStart?.();
      };

      utterance.onend = () => {
        if (this.currentUtterance === utterance) {
          this.currentUtterance = null;
          this.callbacks.onEnd?.();
        }
        onFinish?.();
      };

      utterance.onerror = (e) => {
        if (this.currentUtterance === utterance) {
          this.currentUtterance = null;
        }
        if (e.error !== "canceled" && e.error !== "interrupted") {
          console.warn("SpeechSynthesis error:", e.error);
          this.callbacks.onError?.(e.error);
        }
        this.callbacks.onEnd?.();
        onFinish?.();
      };

      this.currentUtterance = utterance;
      this.synth.speak(utterance);
      return true;
    } catch (e) {
      console.error("SpeechSynthesis speak exception:", e);
      onFinish?.();
      return false;
    }
  }

  public stop() {
    if (this.currentUtterance) {
      this.currentUtterance.onend = null;
      this.currentUtterance.onerror = null;
      this.currentUtterance = null;
    }
    if (this.synth) {
      try {
        this.synth.cancel();
      } catch {
        // ignore
      }
    }
    this.callbacks.onEnd?.();
  }

  public repeatLast(): boolean {
    if (!this.lastSpokenText) return false;
    return this.speak(this.lastSpokenText, this.lastSpokenLang);
  }

  public isSpeaking(): boolean {
    return Boolean(this.synth?.speaking);
  }
}

export const speechSynthesisService = new SpeechSynthesisService();
