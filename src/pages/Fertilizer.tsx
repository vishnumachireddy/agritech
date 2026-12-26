import { useState, useRef, useEffect } from "react";
import { Send, AlertTriangle } from "lucide-react";
import { AgriLoader, AgriLoaderIcon } from "@/components/ui/agri-loader";
import { Button } from "@/components/ui/button";
import { API_BASE } from "@/config";
import { useLanguage } from "@/hooks/useLanguage";

interface Message {
  role: "bot" | "user";
  text: string;
  time: string;
  isFallback?: boolean;
}

const STARTER_EN = [
  "NPK ratio for Kharif rice",
  "When should I apply Urea top-dressing?",
  "Organic alternatives to improve black soil",
];

const STARTER_TE = [
  "వరి పంటకు NPK నిష్పత్తి ఎంత?",
  "యూరియా ఎప్పుడు వేయాలి?",
  "నల్లరేగడి నేల సారం పెంచడానికి సేంద్రీయ ఎరువులు",
];

const Fertilizer = () => {
  const { isTelugu, t } = useLanguage();
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "bot",
      text: isTelugu
        ? "నమస్కారం! ఎరువులు, సూక్ష్మ పోషకాలు లేదా నేల ఆరోగ్యం గురించి ఏదైనా ప్రశ్న అడగండి."
        : "Ask a question about fertilizers, crop nutrients, or soil health.",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  const sendMessage = async (text: string) => {
    const userMsg = text.trim();
    if (!userMsg || loading) return;
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text: userMsg, time: now }]);
    setLoading(true);

    const outgoingMsg = isTelugu
      ? `${userMsg} (దయచేసి రైతులకు సులభంగా అర్థమయ్యే విధంగా సరళమైన తెలుగులో సమాధానం ఇవ్వండి)`
      : userMsg;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5500);

    try {
      const res = await fetch(`${API_BASE}/fertilizer-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: outgoingMsg }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) throw new Error("Backend chat service unreachable");
      const data = await res.json();

      const botTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: data.reply || "I could not process that request. Please try again.",
          time: botTime,
        },
      ]);
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      const msg = err instanceof Error ? err.message : "Failed to get response";
      console.warn("Fertilizer chat network error or timeout:", msg);
      const botTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          isFallback: true,
          text: isTelugu
            ? "లైవ్ సర్వర్ అందుబాటులో లేదు. సాధారణ సలహా: సమతుల్య పంట పోషణ కోసం NPK ను 4:2:1 నిష్పత్తిలో వాడండి మరియు సేంద్రీయ ఎరువులతో కలపండి."
            : "The live chat service did not respond. General guidance: apply NPK in a 4:2:1 ratio and pair urea with bio-fertilizers and organic manure.",
          time: botTime,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const starters = isTelugu ? STARTER_TE : STARTER_EN;

  return (
    <div className="animate-fade-in space-y-6">
      <div className="pb-5 border-b border-border flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-foreground leading-tight">
            {t("AI Chatbot", "రైతు AI సహాయకుడు")}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {t("Fertilizer and soil nutrition advisory in English and Telugu", "నిపుణుల వ్యవసాయ & ఎరువుల సలహాలు")}
          </p>
        </div>
        <span className="meta-mono text-xs text-muted-foreground">
          {isTelugu ? "భాష: తెలుగు" : "Language: English"}
        </span>
      </div>

      <div className="max-w-3xl mx-auto bg-card rounded-xl card-shadow border border-border flex flex-col h-[calc(100dvh-250px)] min-h-[440px] max-h-[680px] overflow-hidden">
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-background">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[88%] sm:max-w-[78%] rounded-xl px-4 py-3 break-words ${
                  m.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-card border border-border text-foreground"
                }`}
              >
                {m.isFallback && (
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-agri-amber mb-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Offline fallback response
                  </p>
                )}
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{m.text}</p>
                <p
                  className={`meta-mono text-[11px] mt-1.5 ${
                    m.role === "user" ? "text-primary-foreground/75" : "text-muted-foreground"
                  }`}
                >
                  {m.time}
                </p>
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-card border border-border rounded-xl px-4 py-3 text-xs text-muted-foreground">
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

        {messages.length <= 1 && (
          <div className="px-4 py-2.5 bg-surface-deep border-t border-border flex items-center gap-2 overflow-x-auto no-scrollbar">
            {starters.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendMessage(prompt)}
                className="whitespace-nowrap text-xs px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors duration-150 shrink-0"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="p-3 sm:p-4 bg-card border-t border-border flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Ask about fertilizers or soil health"
            placeholder={isTelugu ? "ఎరువులు, యూరియా గురించి అడగండి" : "Ask about NPK, urea, or organic manure"}
            className="flex-1 px-3.5 h-11 rounded-lg bg-background border border-input text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            disabled={loading}
          />
          <Button
            type="submit"
            size="icon"
            disabled={loading || !input.trim()}
            aria-label="Send message"
            className="h-11 w-11 shrink-0"
          >
            {loading ? <AgriLoaderIcon variant="chat" size="xs" /> : <Send className="w-4 h-4" strokeWidth={1.5} />}
          </Button>
        </form>
      </div>
    </div>
  );
};

export default Fertilizer;
