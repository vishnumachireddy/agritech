// Floating Multilingual Voice Assistant Widget for AgroSmart AI
// Accessible to both literate and illiterate farmers with high-contrast states,
// spoken audio responses, and text-fallback input.

import React, { useState, useRef, useEffect } from "react";
import { useVoiceAssistant } from "@/context/VoiceAssistantContext";
import { speechSynthesisService } from "@/services/voice/SpeechSynthesisService";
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
  CheckCircle2,
  AlertTriangle,
  Globe,
  HelpCircle,
  TrendingUp,
  Cloud,
  ScanLine,
  Package,
  Clock,
  Droplets,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import ErrorBoundary from "@/components/ErrorBoundary";

export const FloatingVoiceAssistant: React.FC = () => {
  const {
    isListening,
    isProcessing,
    isSpeaking,
    isMuted,
    isOpen,
    isSupported,
    interimTranscript,
    pendingAction,
    history,
    error,
    startListening,
    stopListening,
    sendText,
    confirmPendingAction,
    cancelPendingAction,
    toggleMute,
    stopSpeaking,
    repeatLastResponse,
    setIsOpen,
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

  const quickChips = isTelugu
    ? [
        { label: "స్క్రీన్ చదువు", query: "ఈ పేజీలో ఏముంది చదువు", icon: HelpCircle },
        { label: "వాతావరణం", query: "వాతావరణం ఎలా ఉంది", icon: Cloud },
        { label: "బుకింగ్ హిస్టరీ", query: "డ్రోన్ బుకింగ్ హిస్టరీ చూపించు", icon: Clock },
        { label: "యాక్టివ్ ఆర్డర్లు", query: "ప్రస్తుతం ఎన్ని యాక్టివ్ ఆర్డర్లు ఉన్నాయి?", icon: Package },
        { label: "రిజెక్ట్ ఆర్డర్లు", query: "తిరస్కరించిన ఆర్డర్లు ఎన్ని ఉన్నాయి?", icon: AlertTriangle },
        { label: "బల్క్ ఆర్డర్ శాతం", query: "బల్క్ ఆర్డర్ ఎంత శాతం పూర్తయింది?", icon: TrendingUp },
        { label: "తాజా ఆర్డర్", query: "నా తాజా ఆర్డర్ స్థితి ఏమిటి?", icon: CheckCircle2 },
        { label: "పంట స్కానర్", query: "పంట వ్యాధి స్కానర్ తెరువు", icon: ScanLine },
      ]
    : [
        { label: "Read screen", query: "What is on my screen right now?", icon: HelpCircle },
        { label: "Weather", query: "How is the weather today?", icon: Cloud },
        { label: "Booking history", query: "Open booking history", icon: Clock },
        { label: "Active orders", query: "How many active orders are there?", icon: Package },
        { label: "Rejected orders", query: "How many rejected orders do I have?", icon: AlertTriangle },
        { label: "Bulk progress", query: "What percentage of this bulk order is completed?", icon: TrendingUp },
        { label: "Latest order", query: "What is the status of my latest order?", icon: CheckCircle2 },
        { label: "Crop scanner", query: "Open crop disease scanner", icon: ScanLine },
      ];

  const showTeluguVoiceNote = isTelugu && speechSynthesisService.isSupported() && !speechSynthesisService.hasTeluguVoice();

  return (
    <div data-voice-assistant="true" className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-50 flex flex-col items-end max-w-[calc(100vw-32px)]">
      {isOpen && (
        <div
          role="region"
          aria-label="AgroSmart Voice Assistant"
          className="mb-3 w-[calc(100vw-32px)] sm:w-[400px] max-h-[78vh] h-[500px] bg-card border border-border rounded-2xl shadow-[0_12px_32px_rgba(24,28,25,0.14)] flex flex-col overflow-hidden animate-fade-in"
        >
          {/* Header */}
          <div className="bg-surface-deep border-b border-border px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 ${
                  isListening
                    ? "bg-destructive text-destructive-foreground"
                    : isSpeaking
                    ? "bg-primary text-primary-foreground"
                    : "bg-card border border-border text-primary"
                }`}
              >
                {isSpeaking ? (
                  <Volume2 className="w-4 h-4" strokeWidth={1.5} />
                ) : (
                  <Mic className="w-4 h-4" strokeWidth={1.5} />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="font-medium text-sm leading-none text-foreground truncate">
                  {isTelugu ? "అగ్రోస్మార్ట్ వాయిస్" : "Voice assistant"}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-1 truncate">
                  {isListening
                    ? isTelugu
                      ? "వింటున్నాను..."
                      : "Listening..."
                    : isProcessing
                    ? isTelugu
                      ? "ఆలోచిస్తున్నాను..."
                      : "Processing..."
                    : isSpeaking
                    ? isTelugu
                      ? "మాట్లాడుతున్నాను"
                      : "Speaking"
                    : isTelugu
                    ? "మీ వ్యవసాయ సహాయకుడు"
                    : "English and Telugu"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleLanguage}
                className="h-7 px-2 rounded-md text-xs font-medium border border-border bg-card hover:bg-muted text-foreground inline-flex items-center gap-1 transition-colors duration-150"
                title="Switch language / భాష మార్చండి"
              >
                <Globe className="w-3 h-3 text-muted-foreground" strokeWidth={1.5} />
                <span>{language === "en" ? "EN" : "తె"}</span>
              </button>

              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? "Unmute voice" : "Mute voice"}
                className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors duration-150 ${
                  isMuted ? "text-destructive hover:bg-destructive/10" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
              </button>

              {isSpeaking && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  aria-label="Stop speaking"
                  className="w-7 h-7 rounded-md flex items-center justify-center text-agri-amber hover:bg-muted transition-colors duration-150"
                >
                  <Square className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}

              <button
                type="button"
                onClick={repeatLastResponse}
                aria-label="Repeat response"
                className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition-colors duration-150"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>

              <button
                type="button"
                onClick={() => {
                  stopListening();
                  stopSpeaking();
                  setIsOpen(false);
                }}
                aria-label="Close voice assistant"
                className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition-colors duration-150"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-background">
            {history.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col ${item.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-[13px] ${
                    item.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground border border-border"
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{item.text}</p>

                  {item.cardType === "orders_list" && Array.isArray(item.cardData) && (
                    <div className="mt-2.5 space-y-1.5 pt-2 border-t border-border text-xs">
                      {item.cardData.slice(0, 4).map((ord: any, idx: number) => (
                        <div key={idx} className="flex items-center justify-between gap-2 p-2 bg-background rounded-lg border border-border text-xs">
                          <div className="min-w-0">
                            <p className="font-medium truncate text-foreground">{ord.crop_name}</p>
                            <p className="meta-mono text-[11px] text-muted-foreground">{ord.quantity} kg · ₹{ord.total_price}</p>
                          </div>
                          <Badge
                            variant={ord.status === "rejected" ? "destructive" : ord.status === "pending" ? "outline" : "default"}
                            className="text-[11px] capitalize shrink-0"
                          >
                            {ord.status?.replace(/_/g, " ")}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}

                  {item.cardType === "order_summary" && item.cardData && (
                    <div className="mt-2.5 p-2.5 bg-background rounded-lg border border-border text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{item.cardData.crop_name}</span>
                        <Badge className="text-[11px] capitalize">{item.cardData.status}</Badge>
                      </div>
                      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums pt-1">
                        <span>{item.cardData.quantity} kg</span>
                        <span className="font-medium text-foreground">₹{item.cardData.total_price}</span>
                      </div>
                    </div>
                  )}

                  {item.cardType === "bulk_progress" && item.cardData && (
                    <div className="mt-2.5 p-2.5 bg-background rounded-lg border border-border text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground">{item.cardData.crop_name}</span>
                        <span className="meta-mono font-medium text-primary">{item.cardData.progress_percentage}%</span>
                      </div>
                      <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-primary h-full rounded-full transition-transform duration-300"
                          style={{ width: `${item.cardData.progress_percentage}%` }}
                        />
                      </div>
                      <div className="grid grid-cols-2 text-[11px] text-muted-foreground tabular-nums">
                        <span>Fulfilled: {item.cardData.fulfilled_quantity} {item.cardData.unit}</span>
                        <span className="text-right">Left: {item.cardData.remaining_quantity} {item.cardData.unit}</span>
                      </div>
                    </div>
                  )}

                  {item.cardType === "weather" && item.cardData && (
                    <div className="mt-2.5 p-2.5 bg-background rounded-lg border border-border text-xs space-y-1">
                      <p className="font-medium text-foreground">
                        {item.cardData.location?.formatted_location || item.cardData.location?.name}
                      </p>
                      <div className="flex items-center justify-between text-[11px] tabular-nums gap-2">
                        <span className="font-medium text-sm text-foreground">
                          {typeof item.cardData.current?.temperature === "number"
                            ? `${item.cardData.current.temperature}°C`
                            : "—"}
                        </span>
                        <span className="text-muted-foreground truncate">{item.cardData.current?.condition}</span>
                        <span className="inline-flex items-center gap-1 text-muted-foreground shrink-0">
                          <Droplets className="w-3 h-3" strokeWidth={1.5} />
                          {item.cardData.current?.humidity}%
                        </span>
                      </div>
                      {typeof item.cardData.current?.wind_speed === "number" && (
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          {isTelugu ? "గాలి వేగం:" : "Wind:"} {item.cardData.current.wind_speed} km/h
                        </p>
                      )}
                    </div>
                  )}

                  {item.cardType === "price_list" && Array.isArray(item.cardData) && (
                    <div className="mt-2.5 space-y-1 pt-2 border-t border-border text-xs">
                      {item.cardData.map((c: any, idx: number) => (
                        <div key={idx} className="flex justify-between items-center p-1.5 bg-background rounded-md border border-border tabular-nums">
                          <span className="font-medium text-foreground">{c.name}</span>
                          <span className="meta-mono text-primary">₹{c.price}/{c.unit || "kg"}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <span className="meta-mono text-[11px] text-muted-foreground mt-1 px-1">
                  {item.time}
                </span>
              </div>
            ))}

            {isListening && (
              <div className="flex flex-col items-end">
                <div className="max-w-[85%] bg-card border border-destructive/40 text-foreground rounded-xl px-3.5 py-2.5 text-[13px] flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-destructive shrink-0" />
                  <p>
                    {interimTranscript || (isTelugu ? "మీ స్వరం వింటున్నాను..." : "Listening...")}
                  </p>
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="flex items-start">
                <div className="bg-card text-muted-foreground border border-border rounded-xl px-3.5 py-2 text-xs">
                  <AgriLoader
                    variant="chat"
                    size="sm"
                    iconClassName="text-primary"
                    label={isTelugu ? "AgroSmart AI ఆలోచిస్తోంది..." : "AgroSmart AI is thinking..."}
                  />
                </div>
              </div>
            )}

            {pendingAction && (
              <div className="p-3.5 bg-card border border-agri-amber/40 rounded-xl space-y-2.5 my-2">
                <div className="flex items-center gap-2 text-agri-amber font-medium text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>{isTelugu ? "బుకింగ్ నిర్ధారణ అవసరం" : "Confirmation required"}</span>
                </div>
                <p className="text-xs text-foreground leading-relaxed">
                  {isTelugu ? pendingAction.summaryTe : pendingAction.summaryEn}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <Button size="sm" onClick={confirmPendingAction} className="flex-1 h-8 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {isTelugu ? "ఖరారు చేయి" : "Confirm"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={cancelPendingAction}
                    className="h-8 text-xs text-destructive hover:text-destructive"
                  >
                    {isTelugu ? "రద్దు" : "Cancel"}
                  </Button>
                </div>
              </div>
            )}

            {error && (
              <div className="p-2.5 bg-destructive/10 border border-destructive/20 text-destructive rounded-lg text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                <span>{error}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick chips */}
          <div className="px-3 py-2 bg-surface-deep border-t border-border flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {quickChips.map((chip, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => sendText(chip.query)}
                className="whitespace-nowrap px-2.5 py-1 rounded-md text-xs bg-card hover:bg-muted border border-border text-muted-foreground hover:text-foreground transition-colors duration-150 inline-flex items-center gap-1.5 shrink-0"
              >
                <chip.icon className="w-3 h-3 text-muted-foreground" strokeWidth={1.5} />
                <span>{chip.label}</span>
              </button>
            ))}
          </div>

          {/* Input footer */}
          <form onSubmit={handleSendText} className="p-3 bg-card border-t border-border flex items-center gap-2">
            <Input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isTelugu ? "ఇక్కడ టైప్ చేయండి..." : "Ask a question"}
              className="text-xs h-9 bg-background"
            />
            {inputText.trim() ? (
              <Button type="submit" size="icon" disabled={isProcessing} aria-label="Send message" className="shrink-0">
                <Send className="w-4 h-4" strokeWidth={1.5} />
              </Button>
            ) : (
              <Button
                type="button"
                size="icon"
                variant={isListening ? "destructive" : "default"}
                onClick={handleToggleMic}
                aria-label={isListening ? "Stop listening" : "Start speaking"}
                className="shrink-0"
              >
                {isListening ? <MicOff className="w-4 h-4" strokeWidth={1.5} /> : <Mic className="w-4 h-4" strokeWidth={1.5} />}
              </Button>
            )}
          </form>

          {showTeluguVoiceNote && (
            <div className="bg-surface-deep text-muted-foreground text-[11px] px-3 py-1.5 text-center border-t border-border">
              ఈ డివైస్‌లో తెలుగు వాయిస్ ప్యాక్ లేకపోతే సమాధానం టెక్స్ట్‌గా కనిపిస్తుంది (Chrome / Android లో తెలుగు వాయిస్ పనిచేస్తుంది).
            </div>
          )}

          {!isSupported && (
            <div className="bg-surface-deep text-muted-foreground text-[11px] px-3 py-1.5 text-center border-t border-border">
              {isTelugu
                ? "వాయిస్ సపోర్ట్ లేదు — టెక్స్ట్ మోడ్ వాడండి"
                : "Speech recognition unavailable in this browser — text input active"}
            </div>
          )}
        </div>
      )}

      {/* Floating trigger */}
      <button
        type="button"
        onClick={handleToggleMic}
        aria-label={
          isListening
            ? "Stop listening"
            : isTelugu
            ? "అగ్రోస్మార్ట్ వాయిస్ సహాయకుడిని ప్రారంభించండి"
            : "Open AgroSmart AI voice assistant"
        }
        className={`relative flex items-center justify-center w-12 h-12 rounded-xl border transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.97] shadow-[0_6px_20px_rgba(24,28,25,0.14)] ${
          isListening
            ? "bg-destructive text-destructive-foreground border-destructive"
            : isSpeaking
            ? "bg-primary text-primary-foreground border-primary"
            : "bg-primary text-primary-foreground border-primary hover:bg-primary/90"
        }`}
        title={isTelugu ? "వాయిస్ అసిస్టెంట్" : "Voice assistant"}
      >
        {isSpeaking ? (
          <Volume2 className="w-5 h-5" strokeWidth={1.5} />
        ) : (
          <Mic className="w-5 h-5" strokeWidth={1.5} />
        )}
      </button>
    </div>
  );
};

const SafeFloatingVoiceAssistant: React.FC = () => (
  <ErrorBoundary fallback={null}>
    <FloatingVoiceAssistant />
  </ErrorBoundary>
);

export default SafeFloatingVoiceAssistant;
