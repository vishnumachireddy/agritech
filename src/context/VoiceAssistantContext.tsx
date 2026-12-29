// Voice Assistant React Context for AgroSmart AI
// Centralizes speech recognition, speech synthesis, intent resolution, multi-step memory,
// opt-in screen capture, and verified execution state across all application routes.

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { speechRecognitionService, RecognitionState, VoiceInputMode } from "@/services/voice/SpeechRecognitionService";
import { speechSynthesisService } from "@/services/voice/SpeechSynthesisService";
import { intentResolver, ResolvedIntent } from "@/services/voice/IntentResolver";
import { actionRegistry, PendingAction, VoiceCardType } from "@/services/voice/ActionRegistry";
import { conversationState } from "@/services/voice/ConversationState";
import { screenCaptureService, ScreenCaptureState } from "@/services/voice/ScreenCaptureService";
import { screenActionAgent } from "@/services/voice/ScreenActionAgent";
import { useLanguage } from "@/hooks/useLanguage";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

export type AssistantStatus =
  | "idle"
  | "listening"
  | "processing"
  | "retrieving_data"
  | "awaiting_details"
  | "awaiting_confirmation"
  | "executing"
  | "speaking"
  | "success"
  | "error";

export interface MessageHistoryItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  time: string;
  type?: string;
  targetPath?: string;
  cardType?: VoiceCardType;
  cardData?: any;
  executedActions?: string[];
  visionUsed?: boolean;
}

export interface VoiceAssistantContextType {
  isListening: boolean;
  isProcessing: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  isOpen: boolean;
  isSupported: boolean;
  assistantStatus: AssistantStatus;
  hasActiveFlow: boolean;
  transcript: string;
  interimTranscript: string;
  lastResponse: string;
  pendingAction: PendingAction | null;
  history: MessageHistoryItem[];
  error: string | null;
  screenCaptureSupported: boolean;
  screenCaptureState: ScreenCaptureState;
  voiceInputMode: VoiceInputMode;
  whisperAvailable: boolean;
  continuousMode: boolean;
  setVoiceInputMode: (mode: VoiceInputMode) => void;
  toggleContinuousMode: () => void;
  startListening: () => void;
  stopListening: () => void;
  sendText: (text: string) => Promise<void>;
  confirmPendingAction: () => Promise<void>;
  cancelPendingAction: () => void;
  cancelActiveFlow: () => void;
  toggleMute: () => void;
  stopSpeaking: () => void;
  repeatLastResponse: () => void;
  setIsOpen: (open: boolean) => void;
  clearHistory: () => void;
  startScreenCapture: () => Promise<void>;
  stopScreenCapture: () => void;
}

const VoiceAssistantContext = createContext<VoiceAssistantContextType | undefined>(undefined);

export const useVoiceAssistant = () => {
  const context = useContext(VoiceAssistantContext);
  if (!context) {
    throw new Error("useVoiceAssistant must be used within a VoiceAssistantProvider");
  }
  return context;
};

export const VoiceAssistantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { language, setLanguage, isTelugu } = useLanguage();
  const { user, role } = useAuth();

  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isSupported, setIsSupported] = useState(true);
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [lastResponse, setLastResponse] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [screenCaptureSupported, setScreenCaptureSupported] = useState(false);
  const [whisperAvailable, setWhisperAvailable] = useState(false);
  const [voiceInputMode, setVoiceInputModeState] = useState<VoiceInputMode>(() => {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("agri-voice-input-mode");
      if (saved === "auto" || saved === "en" || saved === "te") return saved;
    }
    return language;
  });
  const [continuousMode, setContinuousMode] = useState(false);
  const [screenCaptureState, setScreenCaptureState] = useState<ScreenCaptureState>({
    active: false,
    label: "",
    startedAt: null,
  });
  const lastSubmittedRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const continuousModeRef = useRef(continuousMode);
  const voiceInputModeRef = useRef(voiceInputMode);
  const isSpeakingRef = useRef(isSpeaking);
  const isProcessingRef = useRef(isProcessing);
  const isOpenRef = useRef(isOpen);
  useEffect(() => { continuousModeRef.current = continuousMode; }, [continuousMode]);
  useEffect(() => { voiceInputModeRef.current = voiceInputMode; }, [voiceInputMode]);
  useEffect(() => { isSpeakingRef.current = isSpeaking; }, [isSpeaking]);
  useEffect(() => { isProcessingRef.current = isProcessing; }, [isProcessing]);
  useEffect(() => { isOpenRef.current = isOpen; }, [isOpen]);
  const followUpTimerRef = useRef<any>(null);
  const [history, setHistory] = useState<MessageHistoryItem[]>(() => [
    {
      id: "msg_init",
      role: "assistant",
      text: isTelugu
        ? "నమస్కారం! నేను మీ అగ్రోస్మార్ట్ వాయిస్ సహాయకుడిని. తెలుగు, ఇంగ్లీష్ లేదా మిక్స్డ్ భాషలో మాట్లాడండి: 'అన్ని పంటల ధరలు చెప్పు', 'అందుబాటులో ఉన్న డ్రోన్లు అన్నీ చెప్పు' లేదా 'ఈ స్క్రీన్ చదువు'."
        : "Hello! I am your AgroSmart Voice Assistant. Speak or type in English, Telugu, or mixed Telugu-English (e.g., 'List all available drones', 'Read all crop prices', or 'What is on my screen?').",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);

  const pendingActionRef = useRef<PendingAction | null>(pendingAction);
  useEffect(() => {
    pendingActionRef.current = pendingAction;
  }, [pendingAction]);

  const processUserInputRef = useRef<(input: string) => Promise<void>>(async () => {});

  useEffect(() => {
    setIsSupported(speechRecognitionService.isSupported());
    setScreenCaptureSupported(screenCaptureService.isSupported());
    const unsub = screenCaptureService.subscribe((st) => setScreenCaptureState(st));

    // Probe server Whisper & Neural Telugu TTS availability once.
    // Only override defaults when the backend responds — avoid permanently disabling
    // Edge TTS during transient network blips or Render free-tier cold starts.
    void actionRegistry.fetchVoiceCapabilities().then((caps) => {
      if (!caps.reachable) return;
      speechRecognitionService.setWhisperAvailable(caps.whisper_available);
      speechSynthesisService.setServerTtsAvailable(caps.tts_available);
      setWhisperAvailable(caps.whisper_available);
      setIsSupported(speechRecognitionService.isSupported());
    });

    // Listen for live DB mutations across modules to prevent stale assistant context
    const onDbChange = () => {
      window.dispatchEvent(new CustomEvent("agrosmart_voice_context_sync"));
    };
    window.addEventListener("supabase_db_change", onDbChange);

    return () => {
      unsub();
      window.removeEventListener("supabase_db_change", onDbChange);
      clearTimeout(followUpTimerRef.current);
      screenCaptureService.stop();
    };
  }, []);

  useEffect(() => {
    speechRecognitionService.setLanguage(language);
  }, [language]);

  useEffect(() => {
    speechRecognitionService.setInputMode(voiceInputMode);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("agri-voice-input-mode", voiceInputMode);
    }
  }, [voiceInputMode]);

  useEffect(() => {
    speechSynthesisService.setCallbacks({
      onStart: () => {
        setIsSpeaking(true);
        setError(null);
        setAssistantStatus((prev) =>
          prev === "awaiting_confirmation" || prev === "awaiting_details" ? prev : "speaking"
        );
      },
      onEnd: () => {
        setIsSpeaking(false);
        setAssistantStatus((prev) => (prev === "speaking" ? "idle" : prev));
        // Optional continuous follow-up listening with 650ms echo guard
        if (continuousModeRef.current && isOpenRef.current && !isProcessingRef.current) {
          clearTimeout(followUpTimerRef.current);
          followUpTimerRef.current = setTimeout(() => {
            if (continuousModeRef.current && isOpenRef.current && !isSpeakingRef.current && !isProcessingRef.current) {
              const mode = voiceInputModeRef.current;
              speechRecognitionService.start(
                conversationState.languageLock || language,
                mode
              );
            }
          }, 650);
        }
      },
      onError: (ttsErr: string) => {
        setIsSpeaking(false);
        setAssistantStatus((prev) => (prev === "speaking" ? "idle" : prev));
        if (ttsErr) {
          setError(ttsErr);
        }
      },
    });

    speechRecognitionService.setCallbacks({
      onStateChange: (state: RecognitionState) => {
        setIsListening(state === "listening");
        if (state === "listening") setAssistantStatus("listening");
        if (state === "processing") {
          setIsProcessing(true);
          setAssistantStatus("processing");
        }
        if (state === "error") {
          setIsListening(false);
          setIsProcessing(false);
          setAssistantStatus("error");
        }
      },
      onTranscript: (liveTranscript: string, isFinal: boolean, _alts?: string[], detectedLang?: "en" | "te") => {
        if (isFinal) {
          setTranscript(liveTranscript);
          setInterimTranscript("");
          if (detectedLang && !conversationState.languageLock && voiceInputModeRef.current === "auto") {
            conversationState.setLanguageLock(detectedLang);
          }
          void processUserInputRef.current(liveTranscript);
        } else {
          setInterimTranscript(liveTranscript);
        }
      },
      onError: (errMsg: string) => {
        setError(errMsg);
        toast.error(errMsg);
        setIsListening(false);
        setIsProcessing(false);
        setAssistantStatus("error");
      },
      onEnd: () => {
        setIsListening(false);
      },
    });

    return () => {
      speechSynthesisService.stop();
      speechRecognitionService.abort();
    };
  }, []);

  const processUserInput = useCallback(
    async (userInput: string) => {
      const cleaned = userInput.trim();
      if (!cleaned) return;

      // Duplicate utterance guard (prevents accidental double submissions from STT or rapid taps)
      const now = Date.now();
      if (
        cleaned.toLowerCase() === lastSubmittedRef.current.text &&
        now - lastSubmittedRef.current.at < 1600
      ) {
        return;
      }
      lastSubmittedRef.current = { text: cleaned.toLowerCase(), at: now };

      const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setHistory((prev) => [
        ...prev,
        { id: "usr_" + Date.now(), role: "user", text: cleaned, time: timeStr },
      ]);
      setIsOpen(true);
      setError(null);
      setIsProcessing(true);
      setAssistantStatus("retrieving_data");

      try {
        const resolved: ResolvedIntent = await intentResolver.resolve(userInput, {
          currentPath: location.pathname,
          language,
          userRole: role || undefined,
          userId: user?.id,
          userName: user?.full_name || user?.user_metadata?.full_name || user?.name,
          userEmail: user?.email,
          userPhone: user?.phone || user?.phone_number,
          userRegion: user?.region || user?.address,
          pendingAction: pendingActionRef.current,
        });

        const effectiveLang: "en" | "te" = resolved.effectiveLanguage || language;
        const spokenText = effectiveLang === "te" ? resolved.spokenResponseTe : resolved.spokenResponseEn;
        setLastResponse(spokenText);

        const assistantItem: MessageHistoryItem = {
          id: "ast_" + Date.now(),
          role: "assistant",
          text: spokenText,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          type: resolved.type,
          targetPath: resolved.targetPath,
          cardType: resolved.cardType,
          cardData: resolved.cardData,
          visionUsed: resolved.visionUsed,
        };

        // Helper: execute safe UI actions directly on the live page & gate destructive ones
        const runPlannedUIActions = async (actions: typeof resolved.uiActions) => {
          if (!actions || actions.length === 0) return;
          const logs: string[] = [];
          const optionNotes: string[] = [];
          for (const act of actions) {
            if (act.requiresConfirmation) {
              setPendingAction({
                id: `ui_confirm_${Date.now()}`,
                actionType: "ui_click",
                category: "consequential",
                payload: { target: act.target || act.label, label: act.label || act.target },
                summaryEn: `Confirm clicking "${act.label || act.target}"?`,
                summaryTe: `"${act.label || act.target}" క్లిక్ చేయడానికి ఖరారు చేయమంటారా?`,
                createdAt: Date.now(),
                expiresAt: Date.now() + 60000,
              });
              setAssistantStatus("awaiting_confirmation");
              continue;
            }
            if (act.type === "navigate" && act.target) {
              navigate(act.target);
              logs.push(`Opened ${act.target}`);
              continue;
            }
            const actRes = await screenActionAgent.executeUIAction(act);
            logs.push(effectiveLang === "te" ? actRes.summaryTe : actRes.summaryEn);
            if (!actRes.success || (actRes.optionsFound && actRes.optionsFound.length > 0)) {
              optionNotes.push(effectiveLang === "te" ? actRes.summaryTe : actRes.summaryEn);
            }
          }
          if (logs.length > 0) {
            assistantItem.executedActions = logs;
          }
          if (optionNotes.length > 0) {
            assistantItem.text = `${assistantItem.text}\n${optionNotes.join(" ")}`;
            setLastResponse(assistantItem.text);
          }
        };

        if (resolved.type === "control_stop") {
          speechSynthesisService.stop();
          setIsSpeaking(false);
          setAssistantStatus("idle");
        } else if (resolved.type === "control_repeat") {
          speechSynthesisService.repeatLast();
        } else if (resolved.type === "control_language" && resolved.executedData?.targetLanguage) {
          const nextLang = resolved.executedData.targetLanguage;
          setLanguage(nextLang);
          setVoiceInputModeState(nextLang);
          speechSynthesisService.speak(spokenText, nextLang);
          setAssistantStatus("success");
        } else if (resolved.type === "ui_action") {
          if (resolved.pendingAction) {
            setPendingAction(resolved.pendingAction);
            setAssistantStatus("awaiting_confirmation");
          } else {
            setAssistantStatus("executing");
            await runPlannedUIActions(resolved.uiActions);
            setAssistantStatus("success");
          }
          speechSynthesisService.speak(assistantItem.text, effectiveLang);
        } else if (
          (resolved.type === "initiate_booking" ||
            resolved.type === "initiate_cancel_booking" ||
            resolved.type === "initiate_place_order" ||
            resolved.type === "initiate_status_update") &&
          resolved.pendingAction
        ) {
          setPendingAction(resolved.pendingAction);
          setAssistantStatus("awaiting_confirmation");
          speechSynthesisService.speak(spokenText, effectiveLang);
          if (resolved.targetPath && location.pathname !== resolved.targetPath) {
            navigate(resolved.targetPath);
          }
        } else if (resolved.type === "slot_fill_prompt") {
          setAssistantStatus("awaiting_details");
          speechSynthesisService.speak(spokenText, effectiveLang);
          if (resolved.targetPath && location.pathname !== resolved.targetPath) {
            navigate(resolved.targetPath);
          }
        } else if (resolved.type === "confirm_action" && pendingActionRef.current) {
          const action = pendingActionRef.current;
          setPendingAction(null);
          setAssistantStatus("executing");

          let result;
          if (action.actionType === "update_order_status") {
            result = await actionRegistry.executeOrderStatusUpdate(action);
          } else if (action.actionType === "cancel_booking") {
            result = await actionRegistry.executeCancelDroneBooking(action);
          } else if (action.actionType === "place_order") {
            result = await actionRegistry.executePlaceOrder(action);
          } else if (action.actionType === "ui_click") {
            const clickRes = await screenActionAgent.executeUIAction({
              type: "click",
              target: action.payload.target,
              label: action.payload.label,
            });
            result = {
              success: clickRes.success,
              messageEn: clickRes.summaryEn,
              messageTe: clickRes.summaryTe,
            };
            assistantItem.executedActions = [effectiveLang === "te" ? clickRes.summaryTe : clickRes.summaryEn];
          } else {
            result = await actionRegistry.executeDroneBooking(action);
          }

          const confirmText = effectiveLang === "te" ? result.messageTe : result.messageEn;
          assistantItem.text = confirmText;
          if ((result as any).cardType) assistantItem.cardType = (result as any).cardType;
          if ((result as any).cardData) assistantItem.cardData = (result as any).cardData;
          setLastResponse(confirmText);
          setAssistantStatus(result.success ? "success" : "error");
          speechSynthesisService.speak(confirmText, effectiveLang);
        } else if (resolved.type === "cancel_action") {
          setPendingAction(null);
          conversationState.clearFlow();
          setAssistantStatus("idle");
          speechSynthesisService.speak(spokenText, effectiveLang);
        } else if (resolved.type === "navigate_back") {
          setAssistantStatus("success");
          speechSynthesisService.speak(spokenText, effectiveLang);
          navigate(-1);
        } else if (resolved.type === "navigate" && resolved.targetPath) {
          setAssistantStatus("success");
          speechSynthesisService.speak(spokenText, effectiveLang);
          if (location.pathname !== resolved.targetPath) {
            navigate(resolved.targetPath);
          }
        } else {
          if (resolved.uiActions && resolved.uiActions.length > 0) {
            setAssistantStatus("executing");
            await runPlannedUIActions(resolved.uiActions);
          }
          setAssistantStatus("idle");
          speechSynthesisService.speak(assistantItem.text, effectiveLang);
        }

        setHistory((prev) => [...prev, assistantItem]);
      } catch (err: any) {
        console.error("Voice process error:", err);
        const errMsg =
          language === "te"
            ? "సమాధానం ప్రాసెస్ చేయడంలో లోపం ఏర్పడింది. దయచేసి మళ్లీ ప్రయత్నించండి."
            : "Sorry, there was an issue processing your request. Please try again.";
        setError(errMsg);
        setAssistantStatus("error");
        toast.error(errMsg);
        speechSynthesisService.speak(errMsg, language);
      } finally {
        setIsProcessing(false);
      }
    },
    [location.pathname, language, user, role, navigate, setLanguage]
  );

  useEffect(() => {
    processUserInputRef.current = processUserInput;
  }, [processUserInput]);

  const startListening = useCallback(() => {
    clearTimeout(followUpTimerRef.current);
    setError(null);
    setTranscript("");
    setInterimTranscript("");
    speechSynthesisService.stop();
    const targetLang =
      voiceInputMode === "te"
        ? "te"
        : voiceInputMode === "en"
        ? "en"
        : conversationState.languageLock || language;
    const success = speechRecognitionService.start(targetLang, voiceInputMode);
    if (!success) {
      setIsOpen(true);
    }
  }, [language, voiceInputMode]);

  const setVoiceInputMode = useCallback((mode: VoiceInputMode) => {
    setVoiceInputModeState(mode);
    speechRecognitionService.setInputMode(mode);
    if (mode === "te" || mode === "en") {
      conversationState.setLanguageLock(mode);
    } else {
      conversationState.setLanguageLock(null);
    }
  }, []);

  const toggleContinuousMode = useCallback(() => {
    setContinuousMode((prev) => {
      const next = !prev;
      if (!next) clearTimeout(followUpTimerRef.current);
      return next;
    });
  }, []);

  const stopListening = useCallback(() => {
    speechRecognitionService.stop();
    setAssistantStatus("idle");
  }, []);

  const sendText = useCallback(async (text: string) => {
    await processUserInput(text);
  }, [processUserInput]);

  const confirmPendingAction = useCallback(async () => {
    if (!pendingAction) return;
    await processUserInput(language === "te" ? "సరే ఖరారు చేయి" : "Confirm");
  }, [pendingAction, language, processUserInput]);

  const cancelPendingAction = useCallback(() => {
    setPendingAction(null);
    conversationState.clearFlow();
    setAssistantStatus("idle");
    const msg = language === "te" ? "అభ్యర్థన రద్దు చేయబడింది." : "Action cancelled.";
    speechSynthesisService.speak(msg, language);
    toast.info(msg);
  }, [language]);

  const cancelActiveFlow = useCallback(() => {
    setPendingAction(null);
    conversationState.clearFlow();
    setAssistantStatus("idle");
    const msg = language === "te" ? "ప్రస్తుత కమాండ్ రద్దు చేయబడింది." : "Active command cancelled.";
    toast.info(msg);
  }, [language]);

  const toggleMute = useCallback(() => {
    const isNowMuted = speechSynthesisService.toggleMute();
    setIsMuted(isNowMuted);
    toast.info(isNowMuted ? "Voice output muted" : "Voice output enabled");
  }, []);

  const stopSpeaking = useCallback(() => {
    speechSynthesisService.stop();
    setIsSpeaking(false);
    setAssistantStatus("idle");
  }, []);

  const repeatLastResponse = useCallback(() => {
    if (lastResponse) {
      speechSynthesisService.speak(lastResponse, language);
    }
  }, [lastResponse, language]);

  const clearHistory = useCallback(() => {
    setHistory([]);
    setPendingAction(null);
    conversationState.reset();
    setAssistantStatus("idle");
  }, []);

  const startScreenCapture = useCallback(async () => {
    try {
      await screenCaptureService.start();
      toast.success("Screen sharing enabled (you can stop anytime).");
    } catch (err: any) {
      toast.info(err?.message || "Screen sharing permission was declined.");
    }
  }, []);

  const stopScreenCapture = useCallback(() => {
    screenCaptureService.stop();
    toast.info("Screen sharing stopped.");
  }, []);

  const hasActiveFlow = Boolean(conversationState.getActiveFlow() || pendingAction);

  return (
    <VoiceAssistantContext.Provider
      value={{
        isListening,
        isProcessing,
        isSpeaking,
        isMuted,
        isOpen,
        isSupported,
        assistantStatus,
        hasActiveFlow,
        transcript,
        interimTranscript,
        lastResponse,
        pendingAction,
        history,
        error,
        screenCaptureSupported,
        screenCaptureState,
        voiceInputMode,
        whisperAvailable,
        continuousMode,
        setVoiceInputMode,
        toggleContinuousMode,
        startListening,
        stopListening,
        sendText,
        confirmPendingAction,
        cancelPendingAction,
        cancelActiveFlow,
        toggleMute,
        stopSpeaking,
        repeatLastResponse,
        setIsOpen,
        clearHistory,
        startScreenCapture,
        stopScreenCapture,
      }}
    >
      {children}
    </VoiceAssistantContext.Provider>
  );
};
