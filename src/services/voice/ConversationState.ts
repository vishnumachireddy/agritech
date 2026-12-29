// Multi-Step Conversational Memory & Slot-Filling State for AgroSmart AI Voice Assistant

export type ConversationSubject =
  | "drones"
  | "bookings"
  | "crops"
  | "orders"
  | "bulk_orders"
  | "weather"
  | "schemes"
  | "crop_plan"
  | "scan"
  | "logistics"
  | "farmers"
  | "demand_supply"
  | "buyers"
  | "regions"
  | "regional_insights"
  | "irrigation"
  | "agri_chrono"
  | "dashboard"
  | "fertilizer"
  | null;

export interface ActiveSlotFlow {
  type: "drone_booking" | "place_order" | "crop_plan";
  slots: Record<string, any>;
  missing: string[];
  updatedAt: number;
}

export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
}

const FLOW_TTL_MS = 5 * 60 * 1000;
const MAX_TURNS = 10;

export class ConversationState {
  public lastSubject: ConversationSubject = null;
  public lastDroneProviders: any[] = [];
  public lastBookings: any[] = [];
  public lastCrops: any[] = [];
  public lastOrders: any[] = [];
  public lastBulkOrders: any[] = [];
  public lastSchemes: any[] = [];
  public lastRecords: any[] = [];
  public lastDatasetLabel: string = "";
  public lastModuleKey: string | null = null;
  public lastUpdatedAt: number = 0;
  public lastReplyEn: string = "";
  public lastReplyTe: string = "";
  public selectedEntity: { type: string; item: any; index?: number } | null = null;
  public activeSlotFlow: ActiveSlotFlow | null = null;
  public recentTurns: ConversationTurn[] = [];
  public languageLock: "en" | "te" | null = null;
  public pendingLanguageQuestion: boolean = false;

  public recordDataset(
    subject: ConversationSubject,
    label: string,
    records: any[],
    moduleKey?: string | null
  ) {
    this.lastSubject = subject;
    this.lastDatasetLabel = label;
    this.lastRecords = Array.isArray(records) ? records : [];
    this.lastModuleKey = moduleKey ?? null;
    this.lastUpdatedAt = Date.now();
  }

  public recordLastAnswer(en: string, te: string) {
    this.lastReplyEn = en;
    this.lastReplyTe = te;
  }

  public addTurn(role: "user" | "assistant", text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    this.recentTurns.push({ role, text: trimmed.slice(0, 500) });
    if (this.recentTurns.length > MAX_TURNS) {
      this.recentTurns = this.recentTurns.slice(this.recentTurns.length - MAX_TURNS);
    }
  }

  public setLanguageLock(lang: "en" | "te" | null) {
    this.languageLock = lang;
    this.pendingLanguageQuestion = false;
  }

  public startOrUpdateFlow(
    type: ActiveSlotFlow["type"],
    slots: Record<string, any>,
    missing: string[]
  ) {
    this.activeSlotFlow = {
      type,
      slots,
      missing,
      updatedAt: Date.now(),
    };
  }

  public getActiveFlow(): ActiveSlotFlow | null {
    if (!this.activeSlotFlow) return null;
    if (Date.now() - this.activeSlotFlow.updatedAt > FLOW_TTL_MS) {
      this.activeSlotFlow = null;
      return null;
    }
    return this.activeSlotFlow;
  }

  public clearFlow() {
    this.activeSlotFlow = null;
  }

  public reset() {
    this.lastSubject = null;
    this.lastDroneProviders = [];
    this.lastBookings = [];
    this.lastCrops = [];
    this.lastOrders = [];
    this.lastBulkOrders = [];
    this.lastSchemes = [];
    this.lastRecords = [];
    this.lastDatasetLabel = "";
    this.lastModuleKey = null;
    this.lastUpdatedAt = 0;
    this.lastReplyEn = "";
    this.lastReplyTe = "";
    this.selectedEntity = null;
    this.activeSlotFlow = null;
    this.recentTurns = [];
    this.pendingLanguageQuestion = false;
    // Keep explicit languageLock unless caller changes language
  }
}

export const conversationState = new ConversationState();
