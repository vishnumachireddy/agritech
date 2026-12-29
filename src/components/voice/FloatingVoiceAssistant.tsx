// Floating Multilingual Voice Assistant Widget for AgroSmart AI
// Supports English, Telugu, and Tenglish with granular status feedback, route-aware quick chips,
// scrollable complete-record cards, confirmation gates, cancel-flow control, and opt-in screen share.

import React, { useState, useRef, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useVoiceAssistant } from "@/context/VoiceAssistantContext";
import { speechSynthesisService } from "@/services/voice/SpeechSynthesisService";
import { contextService } from "@/services/voice/ContextService";
import { AgriLoader } from "@/components/ui/agri-loader";
import { useLanguage } from "@/hooks/useLanguage";
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  RotateCcw,
  Square,
  X,
  Send,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Globe,
  HelpCircle,
  TrendingUp,
  Cloud,
  ScanLine,
  Plane,
  Package,
  Clock,
  Monitor,
  MonitorOff,
  Sprout,
  Truck,
  Users,
  Repeat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import ErrorBoundary from "@/components/ErrorBoundary";

export const FloatingVoiceAssistant: React.FC = () => {
  const location = useLocation();
  const {
    isListening,
    isProcessing,
    isSpeaking,
    isMuted,
    isOpen,
    isSupported,
    assistantStatus,
    hasActiveFlow,
    interimTranscript,
    pendingAction,
    history,
    error,
    screenCaptureSupported,
    screenCaptureState,
    voiceInputMode,
    whisperAvailable,
    continuousMode,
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
    startScreenCapture,
    stopScreenCapture,
    setVoiceInputMode,
    toggleContinuousMode,
  } = useVoiceAssistant();

  const { language, toggleLanguage, isTelugu } = useLanguage();
  const [inputText, setInputText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [history, isOpen, interimTranscript]);

  const handleToggleMic = () => {
    if (isListening) {
      stopListening();
    } else {
      setIsOpen(true);
      startListening();
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isProcessing) return;
    const msg = inputText.trim();
    setInputText("");
    await sendText(msg);
  };

  const statusLabel = (() => {
    if (isListening) return isTelugu ? "వింటున్నాను... మాట్లాడండి" : "Listening... speak now";
    switch (assistantStatus) {
      case "retrieving_data":
        return isTelugu ? "లైవ్ డేటా తెస్తున్నాను..." : "Retrieving live data...";
      case "processing":
        return isTelugu ? "కమాండ్ అర్థం చేసుకుంటున్నాను..." : "Understanding command...";
      case "awaiting_details":
        return isTelugu ? "మీ వివరాలు కావాలి" : "Waiting for details";
      case "awaiting_confirmation":
        return isTelugu ? "నిర్ధారణ అవసరం" : "Waiting for confirmation";
      case "executing":
        return isTelugu ? "అమలు చేస్తున్నాను..." : "Executing operation...";
      case "speaking":
        return isTelugu ? "మాట్లాడుతున్నాను..." : "Speaking...";
      case "success":
        return isTelugu ? "విజయవంతమైంది" : "Completed";
      case "error":
        return isTelugu ? "లోపం ఏర్పడింది" : "Error — see message";
      default:
        return isTelugu ? "మీ వ్యవసాయ సహాయకుడు" : "Your AI Farm Assistant";
    }
  })();

  const isDroneRoute = location.pathname.includes("spray-booking");
  const isMarketRoute =
    location.pathname.includes("market") || location.pathname.includes("demand");

  const quickChips = isTelugu
    ? isDroneRoute
      ? [
          { label: "స్క్రీన్ చదువు", query: "ఈ పేజీలో ఏముంది చదువు", icon: HelpCircle },
          { label: "అన్ని డ్రోన్లు", query: "అందుబాటులో ఉన్న డ్రోన్లు అన్నీ చెప్పు", icon: Plane },
          { label: "రిజెక్ట్ కారణాలు", query: "తిరస్కరించిన డ్రోన్ బుకింగ్స్ కారణాలు చెప్పు", icon: AlertTriangle },
          { label: "బుకింగ్ హిస్టరీ", query: "డ్రోన్ బుకింగ్ హిస్టరీ చూపించు", icon: Clock },
        ]
      : isMarketRoute
      ? [
          { label: "స్క్రీన్ చదువు", query: "ఈ పేజీలో ఏముంది చదువు", icon: HelpCircle },
          { label: "అన్ని పంట ధరలు", query: "అన్ని పంటల ధరలు చెప్పు", icon: TrendingUp },
          { label: "మంచి ధర", query: "ఈరోజు ఏ పంటకు మంచి ధర ఉంది?", icon: TrendingUp },
          { label: "రిజెక్ట్ పంటలు", query: "తిరస్కరించిన పంటలు ఏవి?", icon: AlertTriangle },
        ]
      : [
          { label: "స్క్రీన్ చదువు", query: "ఈ పేజీలో ఏముంది చదువు", icon: HelpCircle },
          { label: "వాతావరణం", query: "వాతావరణం ఎలా ఉంది", icon: Cloud },
          { label: "అన్ని పంట ధరలు", query: "అన్ని పంటల ధరలు చెప్పు", icon: TrendingUp },
          { label: "అన్ని డ్రోన్లు", query: "అందుబాటులో ఉన్న డ్రోన్లు అన్నీ చెప్పు", icon: Plane },
          { label: "యాక్టివ్ ఆర్డర్లు", query: "యాక్టివ్ ఆర్డర్లు ఎన్ని ఉన్నాయి?", icon: Package },
          { label: "పంట స్కానర్", query: "పంట వ్యాధి స్కానర్ తెరువు", icon: ScanLine },
        ]
    : isDroneRoute
    ? [
        { label: "Pending Count", query: "How many pending?", icon: Clock },
        { label: "Filter Completed", query: "Select Completed", icon: CheckCircle2 },
        { label: "Read Screen", query: "What is displayed on this page?", icon: HelpCircle },
        { label: "All Drones", query: "Show all available drones", icon: Plane },
      ]
    : isMarketRoute
    ? [
        { label: "Read Screen", query: "What is displayed on this page?", icon: HelpCircle },
        { label: "All Crop Prices", query: "List all crops and prices", icon: TrendingUp },
        { label: "Highest Price", query: "Which crop has the highest price?", icon: TrendingUp },
        { label: "Rejected Crops", query: "Which crops are rejected?", icon: AlertTriangle },
      ]
    : [
        { label: "Read Screen", query: "What is on my screen right now?", icon: HelpCircle },
        { label: "Weather", query: "How is the weather today?", icon: Cloud },
        { label: "All Prices", query: "List all crops and prices", icon: TrendingUp },
        { label: "All Drones", query: "Show all available drones", icon: Plane },
        { label: "Active Orders", query: "How many active orders are there?", icon: Package },
        { label: "Crop Scanner", query: "Open crop disease scanner", icon: ScanLine },
      ];

  const showTeluguVoiceNote =
    isTelugu && speechSynthesisService.isSupported() && !speechSynthesisService.hasTeluguVoice();

  return (
    <div
      data-voice-assistant="true"
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end max-w-[calc(100vw-32px)]"
    >
      {isOpen && (
        <div
          role="region"
          aria-label="AgroSmart Voice Assistant"
          className="mb-3 w-[calc(100vw-32px)] sm:w-[420px] max-h-[78dvh] h-[540px] bg-card border border-border rounded-2xl shadow-lg flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
        >
          {/* Header */}
          <div className="bg-primary/5 border-b border-border px-3 sm:px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center transition-colors ${
                  isListening
                    ? "bg-red-600 text-white"
                    : isSpeaking
                    ? "bg-primary text-primary-foreground"
                    : "bg-primary/15 text-primary"
                }`}
              >
                {isListening ? <Mic className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-semibold text-sm leading-tight text-foreground truncate">
                    {isTelugu ? "అగ్రోస్మార్ట్ వాయిస్" : "AgroSmart Voice"}
                  </h3>
                  {isSpeaking && (
                    <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" aria-label="Speaking" />
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{statusLabel}</p>
              </div>
            </div>

            {/* Quick Controls */}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={toggleLanguage}
                className="px-2 py-1 rounded-md text-xs font-semibold bg-muted hover:bg-muted/80 text-foreground flex items-center gap-1 transition-colors"
                title="Switch Language / భాష మార్చండి"
              >
                <Globe className="w-3 h-3 text-primary" />
                <span>{language === "en" ? "EN" : "తె"}</span>
              </button>

              <button
                type="button"
                onClick={toggleMute}
                className={`p-1.5 rounded-md transition-colors ${
                  isMuted ? "text-destructive hover:bg-destructive/10" : "text-muted-foreground hover:bg-muted"
                }`}
                title={isMuted ? "Unmute Voice" : "Mute Voice"}
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              {isSpeaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="p-1.5 rounded-md text-amber-600 hover:bg-amber-100 dark:hover:bg-amber-950/40 transition-colors"
                  title="Stop Speaking / మాట నిలుపు"
                >
                  <Square className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  stopListening();
                  stopSpeaking();
                  setIsOpen(false);
                }}
                className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Active Screen Context & Voice Mode Controls */}
          <div className="px-3 py-1.5 bg-muted/60 border-b border-border/70 flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-muted-foreground">
            <span className="truncate font-medium min-w-0 flex-1">
              {contextService.getLiveStatusBadge(location.pathname, language)}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <div
                className="inline-flex rounded-md border border-border bg-background p-0.5"
                role="group"
                aria-label="Speech recognition language mode"
                title={
                  whisperAvailable
                    ? "Auto mode uses Groq Whisper STT for Telugu + English code-switching"
                    : "Browser speech recognition mode (Auto defaults to UI language)"
                }
              >
                {(["auto", "en", "te"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setVoiceInputMode(mode)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors ${
                      voiceInputMode === mode
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {mode === "auto" ? "Auto" : mode === "en" ? "EN" : "తె"}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={toggleContinuousMode}
                title={
                  continuousMode
                    ? "Continuous follow-up listening ON"
                    : "Continuous follow-up listening OFF"
                }
                aria-pressed={continuousMode}
                className={`p-1 rounded border transition-colors ${
                  continuousMode
                    ? "bg-primary/15 border-primary/40 text-primary"
                    : "bg-background border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                <Repeat className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={repeatLastResponse}
                className="p-1 rounded border border-border bg-background text-muted-foreground hover:text-foreground transition-colors"
                title="Repeat Response / మళ్లీ చెప్పు"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              {screenCaptureSupported && (
                <button
                  type="button"
                  onClick={() =>
                    screenCaptureState.active ? stopScreenCapture() : void startScreenCapture()
                  }
                  className={`p-1 rounded border transition-colors ${
                    screenCaptureState.active
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-600"
                      : "bg-background border-border text-muted-foreground hover:text-foreground"
                  }`}
                  title={
                    screenCaptureState.active
                      ? "Stop screen share"
                      : "Share screen explicitly (opt-in)"
                  }
                >
                  {screenCaptureState.active ? (
                    <MonitorOff className="w-3 h-3" />
                  ) : (
                    <Monitor className="w-3 h-3" />
                  )}
                </button>
              )}
              {screenCaptureState.active && (
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Vision ON
                </span>
              )}
            </div>
          </div>

          {/* Explicit Screen Share Status Bar */}
          {screenCaptureState.active && (
            <div className="px-3 py-1.5 bg-emerald-500/10 border-b border-emerald-500/20 flex items-center justify-between text-[11px] text-emerald-700 dark:text-emerald-300">
              <span className="truncate">Screen sharing active ({screenCaptureState.label || "browser tab"})</span>
              <button
                type="button"
                onClick={stopScreenCapture}
                className="font-semibold underline shrink-0 ml-2"
              >
                Stop
              </button>
            </div>
          )}

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-background/50">
            {history.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col ${item.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                    item.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-xs"
                      : "bg-muted text-foreground rounded-bl-xs border border-border/60"
                  }`}
                >
                  <p
                    lang={/[\u0C00-\u0C7F]/.test(item.text) ? "te" : "en"}
                    className={`whitespace-pre-wrap ${/[\u0C00-\u0C7F]/.test(item.text) ? "font-telugu leading-7" : "leading-relaxed"}`}
                  >
                    {item.text}
                  </p>

                  {Array.isArray(item.executedActions) && item.executedActions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.executedActions.map((act, idx) => (
                        <Badge
                          key={idx}
                          variant="outline"
                          className="text-[10px] py-0 px-1.5 bg-background/80 text-primary border-primary/30"
                        >
                          ✓ {act}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {item.visionUsed && (
                    <span className="mt-1 inline-block text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                      Read via live screen vision
                    </span>
                  )}

                  {/* Orders List (Complete scrollable list — never truncated to 4) */}
                  {item.cardType === "orders_list" && Array.isArray(item.cardData) && item.cardData.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 pt-2 border-t border-border/50 text-xs max-h-52 overflow-y-auto pr-1">
                      {item.cardData.map((ord: any, idx: number) => (
                        <div key={ord.id || idx} className="flex items-center justify-between p-1.5 bg-background/80 rounded-md border border-border/40 text-[11px] gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold truncate text-foreground">{ord.crop_name}</p>
                            <p className="text-[10px] text-muted-foreground">{ord.quantity} {ord.unit || "kg"} • ₹{ord.total_price}</p>
                            {ord.rejection_reason && (
                              <p className="text-[10px] text-destructive">Reason: {ord.rejection_reason}</p>
                            )}
                          </div>
                          <Badge
                            variant={ord.status === "rejected" ? "destructive" : ord.status === "pending" ? "outline" : "default"}
                            className="text-[9px] py-0 px-1.5 capitalize shrink-0"
                          >
                            {ord.status?.replace(/_/g, " ")}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Drones / Operators List */}
                  {item.cardType === "drones_list" && Array.isArray(item.cardData) && item.cardData.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 pt-2 border-t border-border/50 text-xs max-h-52 overflow-y-auto pr-1">
                      {item.cardData.map((p: any, idx: number) => (
                        <div key={p.id || idx} className="p-2 bg-background/80 rounded-md border border-border/40 text-[11px] space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground truncate">
                              {idx + 1}. {p.provider_name}
                            </span>
                            <span className="font-bold text-primary shrink-0">₹{p.rate_per_acre}/ac</span>
                          </div>
                          <p className="text-[10px] text-muted-foreground">
                            {p.service_type} • {p.service_region || "Region N/A"} • ★ {p.rating ?? "—"}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Spray Bookings List (shows exact rejection/cancellation reason verbatim) */}
                  {item.cardType === "bookings_list" && Array.isArray(item.cardData) && item.cardData.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 pt-2 border-t border-border/50 text-xs max-h-52 overflow-y-auto pr-1">
                      {item.cardData.map((b: any, idx: number) => (
                        <div key={b.id || idx} className="p-2 bg-background/80 rounded-md border border-border/40 text-[11px] space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground truncate">{b.crop} ({b.booking_id || b.id})</span>
                            <Badge variant={b.status === "REJECTED" ? "destructive" : "outline"} className="text-[9px] shrink-0">
                              {b.status}
                            </Badge>
                          </div>
                          <p className="text-[10px] text-muted-foreground">
                            {b.provider_name} • {b.field_area} ac • {b.booking_date} • ₹{b.estimated_cost}
                          </p>
                          {(b.rejection_reason || b.cancellation_reason) && (
                            <p className="text-[10px] text-destructive">
                              Reason: {b.rejection_reason || b.cancellation_reason}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {item.cardType === "order_summary" && item.cardData && (
                    <div className="mt-2.5 p-2 bg-background/80 rounded-lg border border-border/50 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-foreground text-xs">{item.cardData.crop_name}</span>
                        <Badge className="text-[9px] capitalize">{item.cardData.status}</Badge>
                      </div>
                      <div className="flex justify-between text-[11px] text-muted-foreground pt-0.5">
                        <span>Qty: <strong>{item.cardData.quantity} {item.cardData.unit || "kg"}</strong></span>
                        <span>Total: <strong>₹{item.cardData.total_price}</strong></span>
                      </div>
                    </div>
                  )}

                  {item.cardType === "logistics" && item.cardData && (
                    <div className="mt-2.5 p-2 bg-background/80 rounded-lg border border-border/50 text-xs space-y-1">
                      <div className="flex items-center gap-1.5 font-semibold text-foreground">
                        <Truck className="w-3.5 h-3.5 text-primary" />
                        <span>{item.cardData.crop_name}</span>
                        <Badge className="ml-auto text-[9px] capitalize">{String(item.cardData.status || "").replace(/_/g, " ")}</Badge>
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        Order #{String(item.cardData.id || "").slice(0, 8)} • {item.cardData.quantity} {item.cardData.unit || "kg"} • ₹{item.cardData.total_price}
                      </p>
                      {item.cardData.delivery_address && (
                        <p className="text-[10px] text-muted-foreground">To: {item.cardData.delivery_address}</p>
                      )}
                    </div>
                  )}

                  {item.cardType === "bulk_progress" && item.cardData && (
                    <div className="mt-2.5 p-2.5 bg-background/80 rounded-lg border border-border/50 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-foreground text-xs">{item.cardData.crop_name}</span>
                        <span className="font-bold text-primary text-xs">{item.cardData.progress_percentage}%</span>
                      </div>
                      <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                        <div className="bg-primary h-full rounded-full transition-all" style={{ width: `${item.cardData.progress_percentage}%` }} />
                      </div>
                      <div className="grid grid-cols-2 text-[10px] text-muted-foreground">
                        <span>Fulfilled: <strong>{item.cardData.fulfilled_quantity} {item.cardData.unit}</strong></span>
                        <span className="text-right">Remaining: <strong>{item.cardData.remaining_quantity} {item.cardData.unit}</strong></span>
                      </div>
                    </div>
                  )}

                  {item.cardType === "weather" && item.cardData && (
                    <div className="mt-2.5 p-2 bg-background/80 rounded-lg border border-border/50 text-xs space-y-1">
                      <p className="font-semibold text-foreground text-xs">
                        {item.cardData.location?.formatted_location || item.cardData.location?.name}
                      </p>
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-bold text-sm text-primary">
                          {typeof item.cardData.current?.temperature === "number" ? `${item.cardData.current.temperature}°C` : "—"}
                        </span>
                        <span className="truncate">{item.cardData.current?.condition}</span>
                        <span className="text-muted-foreground shrink-0">💧 {item.cardData.current?.humidity}%</span>
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        Wind: {item.cardData.current?.wind_speed} km/h • {item.cardData.source || "open-meteo"}
                      </p>
                    </div>
                  )}

                  {item.cardType === "price_list" && Array.isArray(item.cardData) && item.cardData.length > 0 && (
                    <div className="mt-2.5 space-y-1 pt-2 border-t border-border/50 text-xs max-h-52 overflow-y-auto pr-1">
                      {item.cardData.map((c: any, idx: number) => (
                        <div key={c.id || idx} className="flex justify-between items-center text-[11px] p-1 bg-background/80 rounded border border-border/40 gap-2">
                          <span className="font-medium text-foreground truncate">{c.name || c.crop_name}</span>
                          <span className="font-bold text-primary shrink-0">₹{c.price}/{c.unit || "kg"}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {item.cardType === "schemes" && Array.isArray(item.cardData) && (
                    <div className="mt-2.5 space-y-1 pt-2 border-t border-border/50 text-xs max-h-48 overflow-y-auto pr-1">
                      {item.cardData.map((s: any, idx: number) => (
                        <div key={s.id || idx} className="p-1.5 bg-background/80 rounded border border-border/40 text-[11px]">
                          <p className="font-semibold text-foreground">{s.title || s.name}</p>
                          <p className="text-[10px] text-muted-foreground">{s.category}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {item.cardType === "farmers_list" && Array.isArray(item.cardData) && (
                    <div className="mt-2.5 space-y-1 pt-2 border-t border-border/50 text-xs max-h-48 overflow-y-auto pr-1">
                      {item.cardData.map((f: any, idx: number) => (
                        <div key={idx} className="p-1.5 bg-background/80 rounded border border-border/40 text-[11px] flex items-center gap-2">
                          <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">{f.name}</p>
                            <p className="text-[10px] text-muted-foreground truncate">{f.region}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {item.cardType === "scan_result" && item.cardData && (
                    <div className="mt-2.5 p-2 bg-background/80 rounded-lg border border-border/50 text-xs space-y-0.5">
                      <p className="font-bold text-foreground">{item.cardData.disease}</p>
                      <p className="text-[10px] text-muted-foreground">
                        Confidence: {item.cardData.confidence}% • Severity: {item.cardData.severity}
                      </p>
                    </div>
                  )}

                  {item.cardType === "crop_plan" && item.cardData && (
                    <div className="mt-2.5 p-2 bg-background/80 rounded-lg border border-border/50 text-xs flex items-center gap-2">
                      <Sprout className="w-4 h-4 text-primary shrink-0" />
                      <span className="text-[11px] text-foreground">Crop plan recommendation received</span>
                    </div>
                  )}
                </div>
                <span className="text-[10px] text-muted-foreground/70 mt-1 px-1">{item.time}</span>
              </div>
            ))}

            {isListening && (
              <div className="flex flex-col items-end animate-pulse">
                <div className="max-w-[85%] bg-primary/20 border border-primary/40 rounded-2xl rounded-br-xs px-3.5 py-2.5 text-sm">
                  <div className="flex items-center gap-2 text-foreground">
                    <span className="flex gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                    </span>
                    <p className="italic">{interimTranscript || (isTelugu ? "మీ స్వరం వింటున్నాను..." : "Listening...")}</p>
                  </div>
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="flex items-start">
                <div className="bg-muted text-foreground border border-border/60 rounded-2xl rounded-bl-xs px-3.5 py-2 text-xs">
                  <AgriLoader variant="chat" size="sm" iconClassName="text-primary" label={statusLabel} />
                </div>
              </div>
            )}

            {pendingAction && (
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2.5 my-2">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-semibold text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{isTelugu ? "నిర్ధారణ అవసరం" : "Confirmation Required"}</span>
                </div>
                <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">
                  {isTelugu ? pendingAction.summaryTe : pendingAction.summaryEn}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    onClick={confirmPendingAction}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8 gap-1.5 shadow-sm"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isTelugu ? "ఖరారు చేయి" : "Confirm"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={cancelPendingAction}
                    className="text-xs h-8 px-3 border-destructive/40 text-destructive hover:bg-destructive/10"
                  >
                    {isTelugu ? "రద్దు" : "Cancel"}
                  </Button>
                </div>
              </div>
            )}

            {hasActiveFlow && !pendingAction && (
              <div className="flex items-center justify-between p-2 rounded-lg bg-muted/60 border border-border text-[11px]">
                <span className="text-muted-foreground">
                  {isTelugu ? "మల్టీ-స్టెప్ కమాండ్ నడుస్తోంది..." : "Multi-step command in progress..."}
                </span>
                <button type="button" onClick={cancelActiveFlow} className="text-destructive font-semibold">
                  {isTelugu ? "రద్దు" : "Cancel"}
                </button>
              </div>
            )}

            {error && (
              <div className="p-2.5 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Route-Aware Quick Action Chips */}
          <div className="px-3 py-2 bg-muted/40 border-t border-border flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {quickChips.map((chip, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => sendText(chip.query)}
                className="whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-medium bg-card hover:bg-primary hover:text-primary-foreground border border-border text-muted-foreground transition-all flex items-center gap-1.5 shrink-0 shadow-2xs"
              >
                <chip.icon className="w-3 h-3 text-primary" />
                <span>{chip.label}</span>
              </button>
            ))}
          </div>

          {/* Text Fallback & Mic Trigger Footer */}
          <form onSubmit={handleSendText} className="p-3 bg-card border-t border-border flex items-center gap-2">
            <Input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                isTelugu ? "తెలుగు, Tenglish లేదా English లో టైప్ చేయండి..." : "Type in English, Telugu, or Tenglish..."
              }
              className="text-xs h-9 bg-muted/50 border-border focus-visible:ring-primary"
            />
            {inputText.trim() ? (
              <Button type="submit" size="sm" disabled={isProcessing} className="h-9 w-9 p-0 rounded-lg shrink-0">
                <Send className="w-4 h-4" />
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={handleToggleMic}
                className={`h-9 w-9 p-0 rounded-lg shrink-0 transition-all ${
                  isListening
                    ? "bg-red-500 hover:bg-red-600 text-white animate-pulse"
                    : "bg-primary text-primary-foreground hover:bg-primary/90"
                }`}
                title={isListening ? "Stop Listening" : "Start Speaking"}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </Button>
            )}
          </form>

          {showTeluguVoiceNote && (
            <div className="bg-muted text-muted-foreground text-[11px] px-3 py-1.5 text-center border-t border-border">
              ఈ డివైస్‌లో తెలుగు వాయిస్ ప్యాక్ లేకపోతే సమాధానం టెక్స్ట్‌గా కనిపిస్తుంది (Chrome / Android లో తెలుగు వాయిస్ పనిచేస్తుంది).
            </div>
          )}

          {!isSupported && (
            <div className="bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[10px] px-3 py-1 text-center border-t border-amber-500/20">
              {isTelugu
                ? "వాయిస్ రికగ్నిషన్ సపోర్ట్ లేదు — మీరు టెక్స్ట్ బాక్స్ ద్వారా ఉపయోగించవచ్చు."
                : "Speech recognition unavailable on this browser — text input mode active."}
            </div>
          )}
        </div>
      )}

      {/* Floating Action Button */}
      <div className="relative flex items-center">
        {isListening && <span className="absolute -inset-1 rounded-full bg-red-500/25 pointer-events-none" />}
        {isSpeaking && <span className="absolute -inset-1 rounded-full bg-emerald-500/25 pointer-events-none" />}

        <button
          type="button"
          onClick={handleToggleMic}
          aria-label={
            isListening
              ? "Stop listening"
              : isTelugu
              ? "అగ్రోస్మార్ట్ వాయిస్ సహాయకుడిని ప్రారంభించండి"
              : "Activate AgroSmart Voice Assistant"
          }
          className={`relative group flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full shadow-lg transition-colors duration-200 active:scale-95 ${
            isListening
              ? "bg-red-600 text-white ring-4 ring-red-400/40"
              : isSpeaking
              ? "bg-emerald-600 text-white ring-4 ring-emerald-400/40"
              : "bg-primary text-primary-foreground hover:bg-primary/90"
          }`}
          title={
            isTelugu
              ? "వాయిస్ అసిస్టెంట్ (మాట్లాడటానికి క్లిక్ చేయండి)"
              : "AgroSmart Voice Assistant (Click to speak)"
          }
        >
          {isListening ? (
            <Mic className="w-6 h-6" />
          ) : isSpeaking ? (
            <Volume2 className="w-6 h-6" />
          ) : (
            <Mic className="w-6 h-6" />
          )}
          <span
            className={`absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-background ${
              isListening ? "bg-red-500" : isSpeaking ? "bg-emerald-400" : "bg-primary-foreground"
            }`}
          />
        </button>
      </div>
    </div>
  );
};

const SafeFloatingVoiceAssistant: React.FC = () => (
  <ErrorBoundary fallback={null}>
    <FloatingVoiceAssistant />
  </ErrorBoundary>
);

export default SafeFloatingVoiceAssistant;
