import { useState, useRef, useEffect } from "react";
import { FlaskConical, Send } from "lucide-react";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import { toast } from "sonner";
import { API_BASE } from "@/config";
import { useLanguage } from "@/hooks/useLanguage";
import { contextService } from "@/services/voice/ContextService";

interface Message {
  role: "bot" | "user";
  text: string;
  time: string;
}

const Fertilizer = () => {
  const { isTelugu, t } = useLanguage();
  const [messages, setMessages] = useState<Message[]>([
    { 
      role: "bot", 
      text: isTelugu 
        ? "నమస్కారం! ఎరువులు, సూక్ష్మ పోషకాలు లేదా నేల ఆరోగ్యం గురించి ఏదైనా ప్రశ్న అడగండి."
        : "Ask a specific question about fertilizers, nutrients, or soil health.", 
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) 
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    contextService.setScreenData("fertilizer", {
      messageCount: messages.length,
      lastUserQuestion: [...messages].reverse().find((m) => m.role === "user")?.text || "",
      lastBotReply: [...messages].reverse().find((m) => m.role === "bot")?.text || "",
      availableActions: ["ask_fertilizer_question", "ask_npk_dosage"],
    });
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || loading) return;
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const userMsg = input.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text: userMsg, time: now }]);
    setLoading(true);

    const hasTeluguInput = /[\u0C00-\u0C7F]/.test(userMsg);
    const replyLang = isTelugu || hasTeluguInput ? "te" : "en";
    const outgoingMsg = replyLang === "te"
      ? `${userMsg} (దయచేసి రైతులకు సులభంగా అర్థమయ్యే సహజమైన తెలుగులో సమాధానం ఇవ్వండి)`
      : userMsg;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 9000);

    try {
      const token = localStorage.getItem("agri_token") || localStorage.getItem("access_token");
      const farmContext = contextService.buildLiveContextSnippet("/farmer/fertilizer").slice(0, 2200);
      const res = await fetch(`${API_BASE}/fertilizer-chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ message: outgoingMsg, language: replyLang, farm_context: farmContext }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Server returned HTTP ${res.status}`);
      }
      const data = await res.json();

      const botTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setMessages((prev) => [...prev, { role: "bot", text: data.reply || (replyLang === "te" ? "సమాధానం అందలేదు. మళ్లీ ప్రయత్నించండి." : "I couldn't process that. Please try again."), time: botTime }]);
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      const msg = err instanceof Error ? err.message : "Failed to get response";
      console.warn("Fertilizer chat error:", msg);
      const botTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text:
            replyLang === "te"
              ? "ప్రస్తుతం AI ఎరువుల సలహా సేవ అందుబాటులో లేదు. దయచేసి ఇంటర్నెట్ కనెక్షన్ తనిఖీ చేసి కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి."
              : `Could not retrieve live fertilizer advice right now (${msg}). Please retry in a moment.`,
          time: botTime,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 sm:mb-6">
        <div className="flex items-center gap-3">
          <FlaskConical className="w-6 h-6 text-primary flex-shrink-0" />
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold text-agri-orange uppercase tracking-wide">{t("AI Chatbot", "రైతు AI సహాయకుడు")}</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">{t("Expert AI Advice", "నిపుణుల వ్యవసాయ & ఎరువుల సలహాలు")}</p>
          </div>
        </div>
        <span className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1 bg-accent text-primary text-xs font-semibold rounded-full">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse-gentle" /> {isTelugu ? "AI సిద్ధంగా ఉంది" : "AI Active"}
        </span>
      </div>

      <div className="max-w-2xl mx-auto bg-card rounded-xl card-shadow border border-border flex flex-col h-[calc(100dvh-230px)] min-h-[340px] max-h-[620px]">
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-3 sm:space-y-4">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[88%] sm:max-w-[80%] ${m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"} rounded-xl px-3.5 sm:px-4 py-2.5 sm:py-3 break-words`}>
                <p className="text-xs sm:text-sm whitespace-pre-wrap">{m.text}</p>
                <p className={`text-[10px] mt-1 ${m.role === "user" ? "opacity-70" : "text-muted-foreground"}`}>{m.time}</p>
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-muted rounded-xl px-4 py-3 text-xs text-muted-foreground">
                <AgriLoader
                  variant="chat"
                  size="sm"
                  iconClassName="text-primary"
                  label={isTelugu ? "AgroSmart AI ఆలోచిస్తోంది..." : "AgroSmart AI is thinking..."}
                />
              </div>
            </div>
          )}
        </div>
        <div className="p-2.5 sm:p-4 border-t border-border flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            placeholder={isTelugu ? "ఎరువులు, యూరియా గురించి అడగండి..." : "Ask about NPK, Urea, or Organic Fertilizers..."}
            className="flex-1 px-3 sm:px-4 h-11 rounded-lg bg-muted text-xs sm:text-sm border-0 focus:outline-none focus:ring-2 focus:ring-ring"
            disabled={loading}
          />
          <button 
            onClick={handleSend} 
            disabled={loading} 
            aria-label="Send message"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center agri-gradient rounded-lg text-primary-foreground disabled:opacity-50 touch-target"
          >
            {loading ? <AgriLoaderIcon variant="chat" size="xs" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Fertilizer;
