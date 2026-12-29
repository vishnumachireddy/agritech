// Hybrid Neural + Browser SpeechSynthesis Service for AgroSmart AI
// Guarantees natural, human-like Telugu ('te-IN-ShrutiNeural') and Indian English playback:
// - Uses backend Neural TTS (/api/voice/tts via edge-tts) FIRST for Telugu so users on
//   Windows/Chrome/Firefox/Safari hear fluent Telugu even without an OS Telugu voice pack!
// - Falls back cleanly to native browser te-IN voices only if backend TTS is unreachable.
// - Never assigns an English voice engine to Telugu Unicode text.
// - Splits long browser-TTS replies into sentence chunks and deduplicates rapid speak() calls.

import { API_BASE } from "@/config";

export interface SpeechSynthesisCallbacks {
  onStart: () => void;
  onEnd: () => void;
  onError: (error: string) => void;
}

export class SpeechSynthesisService {
  private synth: SpeechSynthesis | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private isMuted = false;
  private isPlaying = false;
  private serverTtsAvailable = true; // optimistic until /api/voice/capabilities reports false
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
    return (
      typeof window !== "undefined" &&
      (this.serverTtsAvailable || "speechSynthesis" in window)
    );
  }

  private hasNativeTeluguVoice(): boolean {
    const voices = this.loadVoices();
    return voices.some((v) => {
      const lang = (v.lang || "").toLowerCase();
      const name = (v.name || "").toLowerCase();
      return (
        lang.startsWith("te") ||
        name.includes("telugu") ||
        name.includes("తెలుగు") ||
        name.includes("shruti") ||
        name.includes("mohan") ||
        name.includes("neeraja")
      );
    });
  }

  public hasTeluguVoice(): boolean {
    return this.serverTtsAvailable || this.hasNativeTeluguVoice();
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

  private getBestVoice(lang: "en" | "te"): SpeechSynthesisVoice | null {
    const voices = this.loadVoices();

    if (lang === "te") {
      // Strictly match Telugu voices — NEVER substitute an en-IN voice for Telugu script
      const teVoices = voices.filter((v) => {
        const l = (v.lang || "").toLowerCase();
        const n = (v.name || "").toLowerCase();
        return (
          l.startsWith("te") ||
          n.includes("telugu") ||
          n.includes("తెలుగు") ||
          n.includes("shruti") ||
          n.includes("mohan") ||
          n.includes("neeraja")
        );
      });
      if (teVoices.length === 0) return null;
      const neural = teVoices.find((v) => /natural|neural|online|google/i.test(v.name || ""));
      return neural || teVoices[0];
    }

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

  private async playServerTts(
    text: string,
    lang: "en" | "te",
    sessionId: number,
    onFinish?: () => void
  ): Promise<boolean> {
    if (typeof window === "undefined" || typeof fetch === "undefined" || typeof Audio === "undefined") {
      return false;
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
        return true; // cancelled deliberately
      }
      if (!res.ok) {
        return false;
      }
      const blob = await res.blob();
      if (!blob || blob.size === 0 || sessionId !== this.activeSessionId || this.isMuted) {
        return false;
      }

      const url = URL.createObjectURL(blob);
      this.currentObjectUrl = url;
      const audio = new Audio(url);
      this.currentAudio = audio;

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
        this.isPlaying = false;
        this.callbacks.onEnd?.();
        onFinish?.();
      };

      await audio.play();
      return true;
    } catch {
      clearTimeout(tid);
      this.cleanupAudio();
      return false;
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  private playBrowserTts(
    cleanText: string,
    effectiveLang: "en" | "te",
    sessionId: number,
    onFinish?: () => void
  ): boolean {
    if (!this.synth) {
      onFinish?.();
      return false;
    }
    const voice = this.getBestVoice(effectiveLang);
    // Never substitute an English voice to read Telugu script aloud
    if (effectiveLang === "te" && !voice) {
      this.isPlaying = false;
      this.callbacks.onEnd?.();
      onFinish?.();
      return false;
    }

    this.chunkQueue = this.chunkText(cleanText, effectiveLang === "te" ? 160 : 210);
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
        if (voice) utterance.voice = voice;
        utterance.lang = effectiveLang === "te" ? "te-IN" : "en-IN";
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
            this.callbacks.onError?.(e.error);
            this.isPlaying = false;
            this.callbacks.onEnd?.();
            onFinish?.();
          }
        };

        this.currentUtterance = utterance;
        this.synth.speak(utterance);
      } catch (e) {
        console.error("SpeechSynthesis speak exception:", e);
        this.isPlaying = false;
        this.callbacks.onEnd?.();
        onFinish?.();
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

    const cleanText = this.sanitizeForSpeech(text, effectiveLang);

    // For Telugu, ALWAYS try backend Neural TTS (te-IN-ShrutiNeural) first so Windows/desktop Chrome
    // without local Telugu voice packs still speaks real fluent Telugu!
    if (effectiveLang === "te" && this.serverTtsAvailable) {
      this.isPlaying = true;
      this.callbacks.onStart?.();
      void this.playServerTts(cleanText, "te", sessionId, onFinish).then((ok) => {
        if (!ok && sessionId === this.activeSessionId && !this.isMuted) {
          this.isPlaying = false;
          this.playBrowserTts(cleanText, "te", sessionId, onFinish);
        }
      });
      return true;
    }

    // For English, prefer native en-IN voice for instant 0ms response; use backend neural TTS if absent.
    const browserVoice = this.getBestVoice(effectiveLang);
    if (browserVoice && this.synth) {
      return this.playBrowserTts(cleanText, effectiveLang, sessionId, onFinish);
    }

    if (this.serverTtsAvailable) {
      this.isPlaying = true;
      this.callbacks.onStart?.();
      void this.playServerTts(cleanText, effectiveLang, sessionId, onFinish).then((ok) => {
        if (!ok && sessionId === this.activeSessionId) {
          this.isPlaying = false;
          this.callbacks.onEnd?.();
          onFinish?.();
        }
      });
      return true;
    }

    onFinish?.();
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
