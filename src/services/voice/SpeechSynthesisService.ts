// Native-First Web Speech API + Free Edge TTS Fallback Service for AgroSmart AI
// - English: preserves native browser Web Speech API ('en-IN' natural/local -> 'en') unchanged,
//   with free backend Edge TTS ('en-IN-NeerjaNeural') only if no browser voice exists.
// - Telugu: checks native browser speechSynthesis.getVoices() for an actual 'te-IN' voice FIRST.
//   If none is installed (or native playback errors), automatically falls back to the existing
//   free backend Edge TTS endpoint (/api/voice/tts -> 'te-IN-ShrutiNeural' / 'te-IN-MohanNeural').
// - Never assigns an English voice to Telugu text (strictly excludes English voices like Neerja).
// - Never fails silently: emits clear bilingual error messages via callbacks.onError.

import { API_BASE } from "@/config";

export interface SpeechSynthesisCallbacks {
  onStart: () => void;
  onEnd: () => void;
  onError: (error: string) => void;
}

export type TtsEngineUsed = "native" | "edge_tts" | null;

const TELUGU_UNAVAILABLE_ERR =
  "తెలుగు వాయిస్ అందుబాటులో లేదు: ఈ బ్రౌజర్/డివైస్‌లో తెలుగు (te-IN) స్పీచ్ వాయిస్ ఇన్‌స్టాల్ కాలేదు మరియు Edge TTS ఫాల్‌బ్యాక్ సేవ అందుబాటులో లేదు. / Telugu speech voice (te-IN) is unavailable on this device/browser and the fallback Edge TTS service could not be reached.";

export class SpeechSynthesisService {
  private synth: SpeechSynthesis | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private isMuted = false;
  private isPlaying = false;
  private serverTtsAvailable = true; // refreshed from GET /api/voice/capabilities
  private lastEngineUsed: TtsEngineUsed = null;
  private lastTtsError: string | null = null;
  private chunkQueue: string[] = [];
  private activeSessionId = 0;
  private lastSpokenText = "";
  private lastSpokenLang: "en" | "te" = "en";
  private lastSpokenAt = 0;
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

  public setServerTtsAvailable(available: boolean) {
    this.serverTtsAvailable = available;
  }

  public isServerTtsAvailable(): boolean {
    return this.serverTtsAvailable;
  }

  public getLastEngineUsed(): TtsEngineUsed {
    return this.lastEngineUsed;
  }

  public getLastError(): string | null {
    return this.lastTtsError;
  }

  private loadVoices(): SpeechSynthesisVoice[] {
    if (!this.synth) return [];
    const list = this.synth.getVoices();
    if (list && list.length > 0) {
      this.voices = list;
    }
    return this.voices;
  }

  public getAvailableVoices(): SpeechSynthesisVoice[] {
    return [...this.loadVoices()];
  }

  public setCallbacks(callbacks: Partial<SpeechSynthesisCallbacks>) {
    this.callbacks = callbacks;
  }

  public isSupported(): boolean {
    return (
      typeof window !== "undefined" &&
      (this.serverTtsAvailable || "speechSynthesis" in window)
    );
  }

  public hasNativeTeluguVoice(): boolean {
    return this.getBestVoice("te") !== null;
  }

  public hasTeluguVoice(): boolean {
    return this.hasNativeTeluguVoice() || this.serverTtsAvailable;
  }

  public getTeluguVoiceName(): string | null {
    const v = this.getBestVoice("te");
    if (v?.name) return v.name;
    return this.serverTtsAvailable ? "te-IN-ShrutiNeural" : null;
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

  private isTeluguVoice(v: SpeechSynthesisVoice): boolean {
    const l = (v.lang || "").toLowerCase();
    const n = (v.name || "").toLowerCase();
    // Explicitly reject any English-tagged voice even if its name looks similar
    if (l.startsWith("en")) return false;
    return (
      l.startsWith("te") ||
      n.includes("telugu") ||
      n.includes("తెలుగు") ||
      n.includes("shruti") ||
      n.includes("mohan")
    );
  }

  private getBestVoice(lang: "en" | "te"): SpeechSynthesisVoice | null {
    const voices = this.loadVoices();

    if (lang === "te") {
      // Strictly match actual Telugu voices — NEVER substitute an English voice for Telugu text
      const teVoices = voices.filter((v) => this.isTeluguVoice(v));
      if (teVoices.length === 0) return null;
      const neural = teVoices.find((v) => /natural|neural|online|google/i.test(v.name || ""));
      return neural || teVoices[0];
    }

    // Existing English voice priority preserved unchanged
    const indianNatural = voices.find(
      (v) =>
        (v.lang || "").toLowerCase().includes("en-in") &&
        /natural|neural|online|google/i.test(v.name || "")
    );
    if (indianNatural) return indianNatural;

    const indianVoice = voices.find((v) => (v.lang || "").toLowerCase().includes("en-in"));
    if (indianVoice) return indianVoice;

    const englishVoice = voices.find((v) => (v.lang || "").toLowerCase().startsWith("en"));
    if (englishVoice) return englishVoice;

    return voices[0] || null;
  }

  private sanitizeForSpeech(text: string, lang: "en" | "te"): string {
    const stripped = text
      .replace(/```[\s\S]*?```/g, "")
      .replace(/[*_#`~•]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (lang === "te") {
      return stripped
        .replace(/₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*\/\s*(?:kg|Kg)/g, "$1 రూపాయలు కిలోకు")
        .replace(/₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*\/\s*(?:acre|ac)/gi, "$1 రూపాయలు ఎకరాకు")
        .replace(/₹\s*/g, "రూపాయలు ")
        .replace(/°C/g, " డిగ్రీల సెల్సియస్")
        .replace(/km\/h/gi, " కిలోమీటర్లు ప్రతి గంటకు")
        .replace(/%/g, " శాతం")
        .replace(/\bacres?\b/gi, "ఎకరాలు");
    }
    return stripped
      .replace(/₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*\/\s*kg/gi, "$1 rupees per kg")
      .replace(/₹\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*\/\s*(?:acre|ac)/gi, "$1 rupees per acre")
      .replace(/₹\s*/g, "Rupees ")
      .replace(/°C/g, " degrees Celsius")
      .replace(/km\/h/gi, " kilometers per hour")
      .replace(/%/g, " percent");
  }

  private chunkText(text: string, maxLen = 190): string[] {
    if (text.length <= maxLen) return [text];
    const sentences = text.split(/(?<=[.!?।])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    const chunks: string[] = [];
    let current = "";
    for (const s of sentences) {
      if ((current + " " + s).trim().length <= maxLen) {
        current = (current + " " + s).trim();
      } else {
        if (current) chunks.push(current);
        if (s.length <= maxLen) {
          current = s;
        } else {
          const parts = s.split(/(?<=[,;])\s+/).filter(Boolean);
          let partBuf = "";
          for (const p of parts) {
            if ((partBuf + " " + p).trim().length <= maxLen) {
              partBuf = (partBuf + " " + p).trim();
            } else {
              if (partBuf) chunks.push(partBuf);
              partBuf = p;
            }
          }
          current = partBuf;
        }
      }
    }
    if (current) chunks.push(current);
    return chunks.length > 0 ? chunks : [text.slice(0, maxLen)];
  }

  private reportFailure(message: string, onFinish?: () => void) {
    this.lastTtsError = message;
    this.isPlaying = false;
    this.callbacks.onError?.(message);
    this.callbacks.onEnd?.();
    onFinish?.();
  }

  private async playServerTts(
    text: string,
    lang: "en" | "te",
    sessionId: number,
    onFinish?: () => void
  ): Promise<{ ok: boolean; error?: string }> {
    if (typeof window === "undefined" || typeof fetch === "undefined" || typeof Audio === "undefined") {
      return { ok: false, error: "Audio playback is unavailable in this environment." };
    }

    const controller = new AbortController();
    this.activeAbortController = controller;
    const tid = setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch(`${API_BASE}/voice/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, 900), language: lang }),
        signal: controller.signal,
      });
      clearTimeout(tid);
      if (sessionId !== this.activeSessionId || this.isMuted) {
        return { ok: true }; // cancelled deliberately
      }
      if (!res.ok) {
        return { ok: false, error: `Edge TTS server returned HTTP ${res.status}.` };
      }
      const blob = await res.blob();
      if (!blob || blob.size === 0) {
        return { ok: false, error: "Edge TTS returned empty audio." };
      }
      if (sessionId !== this.activeSessionId || this.isMuted) {
        return { ok: true };
      }

      const url = URL.createObjectURL(blob);
      this.currentObjectUrl = url;
      const audio = new Audio(url);
      this.currentAudio = audio;
      this.lastEngineUsed = "edge_tts";
      this.lastTtsError = null;

      this.isPlaying = true;
      this.callbacks.onStart?.();

      audio.onended = () => {
        if (sessionId !== this.activeSessionId) return;
        this.cleanupAudio();
        this.isPlaying = false;
        this.callbacks.onEnd?.();
        onFinish?.();
      };

      audio.onerror = () => {
        if (sessionId !== this.activeSessionId) return;
        this.cleanupAudio();
        this.reportFailure(
          lang === "te"
            ? "తెలుగు ఆడియో ప్లేబ్యాక్ విఫలమైంది. / Telugu audio playback failed in this browser."
            : "Audio playback failed in this browser.",
          onFinish
        );
      };

      await audio.play();
      return { ok: true };
    } catch (err: any) {
      clearTimeout(tid);
      this.cleanupAudio();
      if (sessionId !== this.activeSessionId || this.isMuted) {
        return { ok: true };
      }
      const errName = err?.name || "";
      const errMsg =
        errName === "AbortError"
          ? "Edge TTS request timed out."
          : errName === "NotAllowedError"
          ? "Browser blocked audio autoplay. Click the Repeat button to hear the response."
          : err?.message || "Could not reach Edge TTS service.";
      return { ok: false, error: errMsg };
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  private playBrowserTts(
    cleanText: string,
    effectiveLang: "en" | "te",
    voice: SpeechSynthesisVoice,
    sessionId: number,
    onFinish?: () => void,
    onRuntimeError?: () => void
  ): boolean {
    if (!this.synth) {
      this.reportFailure("Browser speech synthesis is unavailable.", onFinish);
      return false;
    }

    // Double-check we never pass an English voice for Telugu text
    if (effectiveLang === "te" && !this.isTeluguVoice(voice)) {
      onRuntimeError?.();
      return false;
    }

    this.chunkQueue = this.chunkText(cleanText, effectiveLang === "te" ? 160 : 210);
    this.lastEngineUsed = "native";
    this.lastTtsError = null;
    this.isPlaying = true;
    this.callbacks.onStart?.();

    const playNext = () => {
      if (sessionId !== this.activeSessionId || !this.synth || this.isMuted) {
        this.isPlaying = false;
        this.callbacks.onEnd?.();
        onFinish?.();
        return;
      }
      const chunk = this.chunkQueue.shift();
      if (!chunk) {
        this.isPlaying = false;
        this.currentUtterance = null;
        this.callbacks.onEnd?.();
        onFinish?.();
        return;
      }

      try {
        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.voice = voice;
        utterance.lang = effectiveLang === "te" ? "te-IN" : voice.lang || "en-IN";
        utterance.rate = effectiveLang === "te" ? 0.92 : 0.98;
        utterance.pitch = 1.0;

        utterance.onend = () => {
          if (sessionId !== this.activeSessionId) return;
          this.currentUtterance = null;
          playNext();
        };

        utterance.onerror = (e) => {
          if (sessionId !== this.activeSessionId) return;
          this.currentUtterance = null;
          if (e.error !== "canceled" && e.error !== "interrupted") {
            console.warn("SpeechSynthesis error:", e.error);
            if (onRuntimeError) {
              this.isPlaying = false;
              onRuntimeError();
            } else {
              this.reportFailure(
                effectiveLang === "te"
                  ? `తెలుగు వాయిస్ ప్లేబ్యాక్ లోపం (${e.error}).`
                  : `Speech playback error (${e.error}).`,
                onFinish
              );
            }
          }
        };

        this.currentUtterance = utterance;
        this.synth.speak(utterance);
      } catch (e: any) {
        console.error("SpeechSynthesis speak exception:", e);
        if (onRuntimeError) {
          this.isPlaying = false;
          onRuntimeError();
        } else {
          this.reportFailure(e?.message || "Speech synthesis failed.", onFinish);
        }
      }
    };

    playNext();
    return true;
  }

  public speak(
    text: string,
    lang: "en" | "te" = "en",
    onFinish?: () => void,
    options?: { force?: boolean }
  ): boolean {
    if (this.isMuted || !text.trim()) {
      onFinish?.();
      return false;
    }

    const now = Date.now();
    if (!options?.force && text.trim() === this.lastSpokenText.trim() && now - this.lastSpokenAt < 1200) {
      onFinish?.();
      return false;
    }

    const effectiveLang: "en" | "te" = /[\u0C00-\u0C7F]/.test(text) ? "te" : lang;
    this.stop();

    const sessionId = ++this.activeSessionId;
    this.lastSpokenText = text;
    this.lastSpokenLang = effectiveLang;
    this.lastSpokenAt = now;
    this.lastTtsError = null;

    const cleanText = this.sanitizeForSpeech(text, effectiveLang);
    const nativeVoice = this.getBestVoice(effectiveLang);

    // Option 2 (Telugu): Check native te-IN Web Speech API FIRST.
    // If unavailable (or if native playback fails at runtime), automatically fall back
    // to the free backend Edge TTS endpoint (te-IN-ShrutiNeural).
    // NEVER fall back to an English voice for Telugu text.
    if (effectiveLang === "te") {
      const triggerEdgeFallback = () => {
        if (sessionId !== this.activeSessionId || this.isMuted) return;
        if (!this.serverTtsAvailable) {
          this.reportFailure(TELUGU_UNAVAILABLE_ERR, onFinish);
          return;
        }
        this.isPlaying = true;
        this.callbacks.onStart?.();
        void this.playServerTts(cleanText, "te", sessionId, onFinish).then((res) => {
          if (!res.ok && sessionId === this.activeSessionId && !this.isMuted) {
            this.reportFailure(
              `${TELUGU_UNAVAILABLE_ERR}${res.error ? ` (${res.error})` : ""}`,
              onFinish
            );
          }
        });
      };

      if (nativeVoice && this.synth) {
        return this.playBrowserTts(cleanText, "te", nativeVoice, sessionId, onFinish, triggerEdgeFallback);
      }

      triggerEdgeFallback();
      return this.serverTtsAvailable;
    }

    // English: keep existing native browser speechSynthesis functionality unchanged
    if (nativeVoice && this.synth) {
      return this.playBrowserTts(cleanText, "en", nativeVoice, sessionId, onFinish);
    }

    if (this.serverTtsAvailable) {
      this.isPlaying = true;
      this.callbacks.onStart?.();
      void this.playServerTts(cleanText, "en", sessionId, onFinish).then((res) => {
        if (!res.ok && sessionId === this.activeSessionId && !this.isMuted) {
          this.reportFailure(res.error || "English speech synthesis is unavailable.", onFinish);
        }
      });
      return true;
    }

    this.reportFailure("No compatible speech synthesis voice is available on this device/browser.", onFinish);
    return false;
  }

  private cleanupAudio() {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.onended = null;
        this.currentAudio.onerror = null;
        this.currentAudio.src = "";
      } catch {
        // ignore
      }
      this.currentAudio = null;
    }
    if (this.currentObjectUrl) {
      try {
        URL.revokeObjectURL(this.currentObjectUrl);
      } catch {
        // ignore
      }
      this.currentObjectUrl = null;
    }
  }

  public stop() {
    this.activeSessionId++;
    this.chunkQueue = [];
    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {
        // ignore
      }
      this.activeAbortController = null;
    }
    this.cleanupAudio();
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
    if (this.isPlaying) {
      this.isPlaying = false;
      this.callbacks.onEnd?.();
    }
  }

  public repeatLast(): boolean {
    if (!this.lastSpokenText) return false;
    return this.speak(this.lastSpokenText, this.lastSpokenLang, undefined, { force: true });
  }

  public isSpeaking(): boolean {
    return this.isPlaying || Boolean(this.synth?.speaking);
  }
}

export const speechSynthesisService = new SpeechSynthesisService();
