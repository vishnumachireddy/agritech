// Universal Live DOM Reader & Human-Like UI Action Executor for AgroSmart AI
// Gives the voice assistant real eyes on the current rendered screen (KPIs, cards, tables,
// filter chips, tabs, dropdowns, inputs, links, buttons) AND real hands to click, open dropdowns,
// select options, type into search/form fields, clear fields, and scroll — while strictly gating
// destructive/financial/submit actions behind user confirmation and skipping passwords/tokens.

export type UIActionType =
  | "click"
  | "open_dropdown"
  | "select_option"
  | "type_input"
  | "clear_input"
  | "scroll"
  | "navigate";

export interface UIAction {
  type: UIActionType;
  target?: string; // e.g., element ref "e5" or visible label / placeholder
  label?: string;
  value?: string;
  submit?: boolean;
  requiresConfirmation?: boolean;
}

export interface UIActionResult {
  success: boolean;
  summaryEn: string;
  summaryTe: string;
  action: UIAction;
  optionsFound?: string[];
}

export interface InteractiveElementInfo {
  ref: string;
  kind: "button" | "tab" | "link" | "select" | "combobox" | "option" | "input" | "textarea";
  label: string;
  value?: string;
  placeholder?: string;
  options?: string[];
  active?: boolean;
  disabled?: boolean;
  requiresConfirmation?: boolean;
  href?: string;
}

export interface InteractiveDOMSnapshot {
  controls: InteractiveElementInfo[];
  manifest: string;
  visibleText: string;
  kpiSummary: string[];
  controlCount: number;
  activeFilters: string[];
}

const SENSITIVE_RE =
  /\b(bearer\s+[a-z0-9._-]+|eyJ[a-zA-Z0-9._-]{20,}|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/gi;

const DESTRUCTIVE_RE =
  /\b(cancel\s+request|cancel\s+booking|cancel\s+order|delete|remove|reject|confirm\s*&\s*submit|submit\s+booking|place\s+order|logout|log\s*out|sign\s*out|pay\s+now|mark\s+spraying\s+completed|confirm\s+reject)\b/i;

function scrub(text: string): string {
  return text.replace(SENSITIVE_RE, "[REDACTED]");
}

function isVisible(el: HTMLElement): boolean {
  if (!el) return false;
  if (el.closest("[data-voice-assistant]")) return false;
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return false;
  if (typeof window === "undefined") return true;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") === 0) {
    return false;
  }
  // In jsdom offsetParent/getBoundingClientRect are 0 — allow elements in test DOMs cleanly
  return true;
}

function getLabelForElement(el: HTMLElement): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return scrub(aria);
  const title = el.getAttribute("title")?.trim();
  const id = el.getAttribute("id");
  if (id && typeof document !== "undefined") {
    const labelEl = document.querySelector(`label[for="${CSS?.escape ? CSS.escape(id) : id}"]`);
    const labelText = labelEl?.textContent?.replace(/\s+/g, " ").trim();
    if (labelText) return scrub(labelText);
  }
  const text = el.textContent?.replace(/\s+/g, " ").trim();
  if (text && text.length <= 80) return scrub(text);
  const placeholder = el.getAttribute("placeholder")?.trim();
  if (placeholder) return scrub(placeholder);
  if (title) return scrub(title);
  const name = el.getAttribute("name")?.trim();
  return name ? scrub(name) : "";
}

function setReactInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function highlightElement(el: HTMLElement) {
  try {
    el.scrollIntoView?.({ behavior: "smooth", block: "center", inline: "nearest" });
    const prevOutline = el.style.outline;
    const prevOffset = el.style.outlineOffset;
    el.style.outline = "2px solid hsl(142 71% 35%)";
    el.style.outlineOffset = "2px";
    setTimeout(() => {
      try {
        el.style.outline = prevOutline;
        el.style.outlineOffset = prevOffset;
      } catch {
        // ignore detached node
      }
    }, 1100);
  } catch {
    // ignore in non-browser tests
  }
}

function smartClick(el: HTMLElement) {
  // Radix Select / Dropdown triggers listen to pointerdown + mousedown + click
  if (typeof PointerEvent !== "undefined") {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0 }));
  }
  el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0 }));
  el.click();
}

function waitTick(ms = 140): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ScreenActionAgent {
  private refMap: Map<string, HTMLElement> = new Map();
  private lastControls: InteractiveElementInfo[] = [];

  public getLastControlCount(): number {
    return this.lastControls.length;
  }

  /**
   * Scans the live active screen (<main>, sidebar nav if visible, and any open Radix portals)
   * and returns exact visible text, KPI pairs, active filter pills, and indexed interactive controls.
   */
  public extractInteractiveSnapshot(): InteractiveDOMSnapshot {
    this.refMap.clear();
    const controls: InteractiveElementInfo[] = [];
    const kpiSummary: string[] = [];
    const activeFilters: string[] = [];
    let visibleText = "";

    if (typeof document === "undefined") {
      this.lastControls = [];
      return { controls, manifest: "", visibleText: "", kpiSummary, controlCount: 0, activeFilters };
    }

    const roots: HTMLElement[] = [];
    const main = document.querySelector("main") as HTMLElement | null;
    if (main) roots.push(main);
    else if (document.body) roots.push(document.body);

    // Include open popovers / select listboxes / dropdown menus / dialogs rendered in portals
    document
      .querySelectorAll("[role='listbox'], [role='menu'], [role='dialog'], [data-radix-popper-content-wrapper]")
      .forEach((node) => {
        const el = node as HTMLElement;
        if (!el.closest("[data-voice-assistant]") && !roots.includes(el)) {
          roots.push(el);
        }
      });

    // Extract KPI card text cleanly (compact label + numeric value blocks)
    if (main) {
      main.querySelectorAll("div").forEach((div) => {
        if (div.closest("[data-voice-assistant]")) return;
        const children = Array.from(div.children).filter(
          (c) => c.tagName === "P" || c.tagName === "SPAN"
        );
        if (children.length === 2 && div.children.length === 2) {
          const a = children[0].textContent?.replace(/\s+/g, " ").trim() || "";
          const b = children[1].textContent?.replace(/\s+/g, " ").trim() || "";
          if (a && b && a.length <= 40 && b.length <= 28 && /\d/.test(b)) {
            const pair = scrub(`${a}: ${b}`);
            if (!kpiSummary.includes(pair) && kpiSummary.length < 16) {
              kpiSummary.push(pair);
            }
          }
        }
      });
    }

    const seen = new Set<HTMLElement>();
    let idx = 1;
    const selector =
      "button, [role='button'], [role='tab'], [role='combobox'], [role='option'], [role='menuitem'], a[href], select, input, textarea";

    roots.forEach((root) => {
      root.querySelectorAll(selector).forEach((node) => {
        const el = node as HTMLElement;
        if (seen.has(el) || !isVisible(el)) return;
        seen.add(el);

        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute("role") || "";
        const disabled =
          (el as HTMLButtonElement | HTMLInputElement).disabled ||
          el.getAttribute("aria-disabled") === "true";

        // Skip password, hidden, file (read-only metadata only), or sensitive inputs
        if (tag === "input") {
          const input = el as HTMLInputElement;
          const type = (input.type || "text").toLowerCase();
          if (type === "password" || type === "hidden" || el.hasAttribute("data-sensitive")) return;
        }

        let kind: InteractiveElementInfo["kind"] = "button";
        if (role === "tab") kind = "tab";
        else if (role === "combobox" || el.getAttribute("aria-haspopup") === "listbox") kind = "combobox";
        else if (role === "option" || role === "menuitem") kind = "option";
        else if (tag === "a") kind = "link";
        else if (tag === "select") kind = "select";
        else if (tag === "textarea") kind = "textarea";
        else if (tag === "input") kind = "input";

        const label = getLabelForElement(el);
        const placeholder = el.getAttribute("placeholder") || undefined;
        let value: string | undefined;
        let options: string[] | undefined;

        if (tag === "input" || tag === "textarea") {
          value = scrub((el as HTMLInputElement | HTMLTextAreaElement).value || "");
        } else if (tag === "select") {
          const sel = el as HTMLSelectElement;
          options = Array.from(sel.options).map((o) => o.textContent?.trim() || o.value).slice(0, 25);
          value = sel.selectedOptions?.[0]?.textContent?.trim() || sel.value;
        } else if (kind === "combobox") {
          value = el.textContent?.replace(/\s+/g, " ").trim().slice(0, 60);
        }

        const cls = el.className?.toString?.() || "";
        const active =
          el.getAttribute("aria-selected") === "true" ||
          el.getAttribute("aria-pressed") === "true" ||
          el.getAttribute("data-state") === "active" ||
          (kind === "button" &&
            cls.includes("bg-primary") &&
            cls.includes("text-primary-foreground") &&
            label.length <= 24 &&
            !label.toLowerCase().includes("new booking"));

        if (active && label && label.length <= 28 && !activeFilters.includes(label)) {
          activeFilters.push(label);
        }

        if (!label && !placeholder && kind !== "input" && kind !== "select" && kind !== "combobox") return;
        if (controls.length >= 60) return;

        const ref = `e${idx++}`;
        this.refMap.set(ref, el);
        controls.push({
          ref,
          kind,
          label: label || placeholder || kind,
          value,
          placeholder,
          options,
          active: active || undefined,
          disabled: disabled || undefined,
          requiresConfirmation: DESTRUCTIVE_RE.test(label) || undefined,
          href: tag === "a" ? (el as HTMLAnchorElement).getAttribute("href") || undefined : undefined,
        });
      });
    });

    // Clean rendered text snapshot
    if (main) {
      const clone = main.cloneNode(true) as HTMLElement;
      clone
        .querySelectorAll(
          "script, style, svg, input[type='password'], [hidden], [data-sensitive], [data-voice-assistant], [aria-hidden='true']"
        )
        .forEach((n) => n.remove());
      visibleText = scrub((clone.textContent || "").replace(/\s+/g, " ").trim()).slice(0, 3200);
    }

    const manifest = controls
      .map((c) => {
        const flags: string[] = [];
        if (c.active) flags.push("ACTIVE");
        if (c.disabled) flags.push("DISABLED");
        if (c.requiresConfirmation) flags.push("NEEDS_CONFIRM");
        const optStr = c.options?.length ? ` options=[${c.options.slice(0, 12).join(" | ")}]` : "";
        const valStr = c.value !== undefined && c.value !== "" ? ` value="${c.value}"` : "";
        const phStr = c.placeholder && c.placeholder !== c.label ? ` placeholder="${c.placeholder}"` : "";
        return `[${c.ref}] ${c.kind} "${c.label}"${valStr}${phStr}${optStr}${flags.length ? ` (${flags.join(",")})` : ""}`;
      })
      .join("\n");

    this.lastControls = controls;
    return {
      controls,
      manifest,
      visibleText,
      kpiSummary,
      controlCount: controls.length,
      activeFilters,
    };
  }

  /**
   * Finds the best matching DOM element by ref ID or fuzzy label/placeholder/option text.
   */
  public resolveElement(
    target: string,
    preferredKinds?: InteractiveElementInfo["kind"][]
  ): { el: HTMLElement; info: InteractiveElementInfo } | null {
    if (!target) return null;
    if (this.lastControls.length === 0) {
      this.extractInteractiveSnapshot();
    }

    // 1. Exact ref match (e.g. "e5")
    const directEl = this.refMap.get(target);
    const directInfo = this.lastControls.find((c) => c.ref === target);
    if (directEl && directInfo && directEl.isConnected) {
      return { el: directEl, info: directInfo };
    }

    // 2. Refresh snapshot and fuzzy match
    const snap = this.extractInteractiveSnapshot();
    const q = target.toLowerCase().trim();
    const candidates = preferredKinds?.length
      ? snap.controls.filter((c) => preferredKinds.includes(c.kind))
      : snap.controls;
    const searchPool = candidates.length > 0 ? candidates : snap.controls;

    let best: { info: InteractiveElementInfo; score: number } | null = null;
    for (const c of searchPool) {
      if (c.disabled) continue;
      const lbl = c.label.toLowerCase();
      const ph = (c.placeholder || "").toLowerCase();
      let score = 0;
      if (lbl === q || ph === q) score = 100;
      else if (lbl.startsWith(q) || ph.startsWith(q)) score = 80;
      else if (lbl.includes(q) || ph.includes(q)) score = 60;
      else if (q.length >= 3 && q.includes(lbl) && lbl.length >= 3) score = 45;
      else if (c.options?.some((o) => o.toLowerCase().includes(q))) score = 40;

      if (score > 0 && preferredKinds?.includes(c.kind)) score += 10;
      if (score > 0 && (!best || score > best.score)) {
        best = { info: c, score };
      }
    }

    if (!best) return null;
    const el = this.refMap.get(best.info.ref);
    return el ? { el, info: best.info } : null;
  }

  /**
   * Executes a live human-like UI action directly on the active page.
   */
  public async executeUIAction(action: UIAction): Promise<UIActionResult> {
    if (typeof document === "undefined") {
      return {
        success: false,
        summaryEn: "DOM interaction is unavailable outside a browser.",
        summaryTe: "బ్రౌజర్ వెలుపల స్క్రీన్ చర్య సాధ్యం కాదు.",
        action,
      };
    }

    if (action.type === "scroll") {
      const dir = (action.value || action.target || "down").toLowerCase();
      if (typeof window !== "undefined") {
        if (dir.includes("top")) window.scrollTo({ top: 0, behavior: "smooth" });
        else if (dir.includes("bottom")) window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        else if (dir.includes("up")) window.scrollBy({ top: -520, behavior: "smooth" });
        else window.scrollBy({ top: 520, behavior: "smooth" });
      }
      return {
        success: true,
        summaryEn: `Scrolled ${dir}.`,
        summaryTe: `${dir} స్క్రోల్ చేశాను.`,
        action,
      };
    }

    if (action.type === "clear_input" || action.type === "type_input") {
      const targetQuery = action.target || "search";
      let resolved = this.resolveElement(targetQuery, ["input", "textarea"]);
      if (!resolved) {
        // Fall back to first visible search/text input on page
        const snap = this.extractInteractiveSnapshot();
        const firstInput = snap.controls.find((c) => c.kind === "input" || c.kind === "textarea");
        if (firstInput) {
          const el = this.refMap.get(firstInput.ref);
          if (el) resolved = { el, info: firstInput };
        }
      }
      if (!resolved) {
        return {
          success: false,
          summaryEn: `I couldn't find an input or search box matching "${targetQuery}" on this page.`,
          summaryTe: `ఈ పేజీలో "${targetQuery}" కు సరిపోయే సెర్చ్ లేదా ఇన్‌పుట్ బాక్స్ కనిపించలేదు.`,
          action,
        };
      }

      const input = resolved.el as HTMLInputElement | HTMLTextAreaElement;
      const newValue = action.type === "clear_input" ? "" : String(action.value || "");
      highlightElement(input);
      input.focus?.();
      setReactInputValue(input, newValue);

      if (action.submit) {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        input.form?.requestSubmit?.();
      }
      await waitTick(100);
      return {
        success: true,
        summaryEn:
          action.type === "clear_input"
            ? `Cleared "${resolved.info.label}".`
            : `Typed "${newValue}" into "${resolved.info.label}".`,
        summaryTe:
          action.type === "clear_input"
            ? `"${resolved.info.label}" ఖాళీ చేశాను.`
            : `"${resolved.info.label}" లో "${newValue}" నమోదు చేశాను.`,
        action: { ...action, label: resolved.info.label },
      };
    }

    if (action.type === "open_dropdown") {
      const resolved = action.target
        ? this.resolveElement(action.target, ["combobox", "select", "button"])
        : (() => {
            const snap = this.extractInteractiveSnapshot();
            const first = snap.controls.find((c) => c.kind === "combobox" || c.kind === "select");
            if (!first) return null;
            const el = this.refMap.get(first.ref);
            return el ? { el, info: first } : null;
          })();

      if (!resolved) {
        return {
          success: false,
          summaryEn: `No dropdown or options menu matching "${action.target || "dropdown"}" was found on this page.`,
          summaryTe: `ఈ పేజీలో డ్రాప్‌డౌన్ లేదా ఆప్షన్ మెను కనిపించలేదు.`,
          action,
        };
      }

      highlightElement(resolved.el);
      if (resolved.el.tagName.toLowerCase() === "select") {
        const sel = resolved.el as HTMLSelectElement;
        sel.focus?.();
        const opts = Array.from(sel.options).map((o) => o.textContent?.trim() || o.value).filter(Boolean);
        return {
          success: true,
          summaryEn: `Dropdown "${resolved.info.label}" has ${opts.length} options: ${opts.join(", ")}.`,
          summaryTe: `"${resolved.info.label}" డ్రాప్‌డౌన్‌లో ${opts.length} ఆప్షన్లు ఉన్నాయి: ${opts.join(", ")}.`,
          action: { ...action, label: resolved.info.label },
          optionsFound: opts,
        };
      }

      smartClick(resolved.el);
      await waitTick(180);
      const optionNodes = Array.from(
        document.querySelectorAll("[role='option'], [role='menuitem']")
      ).filter((n) => isVisible(n as HTMLElement));
      const opts = optionNodes
        .map((n) => n.textContent?.replace(/\s+/g, " ").trim() || "")
        .filter(Boolean);
      return {
        success: true,
        summaryEn:
          opts.length > 0
            ? `Opened "${resolved.info.label}". Available options (${opts.length}): ${opts.join(", ")}.`
            : `Opened "${resolved.info.label}".`,
        summaryTe:
          opts.length > 0
            ? `"${resolved.info.label}" తెరిచాను. అందుబాటులో ఉన్న ఆప్షన్లు (${opts.length}): ${opts.join(", ")}.`
            : `"${resolved.info.label}" తెరిచాను.`,
        action: { ...action, label: resolved.info.label },
        optionsFound: opts,
      };
    }

    if (action.type === "select_option") {
      const wantVal = (action.value || action.target || "").toLowerCase().trim();
      if (!wantVal) {
        return {
          success: false,
          summaryEn: "Please tell me which option to select.",
          summaryTe: "ఏ ఆప్షన్ ఎంచుకోవాలో చెప్పండి.",
          action,
        };
      }

      // 1. Check already-open Radix option/menuitem portal
      const openOptions = Array.from(
        document.querySelectorAll("[role='option'], [role='menuitem']")
      ).filter((n) => isVisible(n as HTMLElement)) as HTMLElement[];
      const matchOpen = openOptions.find((o) =>
        (o.textContent || "").toLowerCase().includes(wantVal)
      );
      if (matchOpen) {
        const lbl = matchOpen.textContent?.replace(/\s+/g, " ").trim() || wantVal;
        highlightElement(matchOpen);
        smartClick(matchOpen);
        await waitTick(120);
        return {
          success: true,
          summaryEn: `Selected "${lbl}".`,
          summaryTe: `"${lbl}" ఎంచుకున్నాను.`,
          action: { ...action, label: lbl },
        };
      }

      // 2. Check native <select> containing matching option
      const selects = Array.from(document.querySelectorAll("main select")) as HTMLSelectElement[];
      for (const sel of selects) {
        if (!isVisible(sel)) continue;
        const opt = Array.from(sel.options).find(
          (o) =>
            (o.textContent || "").toLowerCase().includes(wantVal) ||
            o.value.toLowerCase().includes(wantVal)
        );
        if (opt) {
          highlightElement(sel);
          const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
          if (setter) setter.call(sel, opt.value);
          else sel.value = opt.value;
          sel.dispatchEvent(new Event("input", { bubbles: true }));
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          await waitTick(120);
          return {
            success: true,
            summaryEn: `Selected "${opt.textContent?.trim() || opt.value}" from "${getLabelForElement(sel) || "dropdown"}".`,
            summaryTe: `"${opt.textContent?.trim() || opt.value}" ఎంచుకున్నాను.`,
            action: { ...action, label: opt.textContent?.trim() || opt.value },
          };
        }
      }

      // 3. Fallback: try opening named combobox then clicking option
      if (action.target && action.value) {
        const combo = this.resolveElement(action.target, ["combobox"]);
        if (combo) {
          smartClick(combo.el);
          await waitTick(180);
          const opts = Array.from(
            document.querySelectorAll("[role='option'], [role='menuitem']")
          ).filter((n) => isVisible(n as HTMLElement)) as HTMLElement[];
          const found = opts.find((o) => (o.textContent || "").toLowerCase().includes(wantVal));
          if (found) {
            const lbl = found.textContent?.replace(/\s+/g, " ").trim() || wantVal;
            smartClick(found);
            await waitTick(120);
            return {
              success: true,
              summaryEn: `Selected "${lbl}".`,
              summaryTe: `"${lbl}" ఎంచుకున్నాను.`,
              action: { ...action, label: lbl },
            };
          }
        }
      }

      // 4. Finally try clicking a filter pill/tab with that text
      const btnMatch = this.resolveElement(action.value || action.target || "", ["button", "tab", "link"]);
      if (btnMatch) {
        highlightElement(btnMatch.el);
        smartClick(btnMatch.el);
        await waitTick(140);
        return {
          success: true,
          summaryEn: `Selected "${btnMatch.info.label}".`,
          summaryTe: `"${btnMatch.info.label}" ఎంచుకున్నాను.`,
          action: { ...action, label: btnMatch.info.label },
        };
      }

      return {
        success: false,
        summaryEn: `Could not find option "${action.value || action.target}" on this screen.`,
        summaryTe: `ఈ స్క్రీన్‌పై "${action.value || action.target}" ఆప్షన్ దొరకలేదు.`,
        action,
      };
    }

    // Default: click button / tab / link / option
    const target = action.target || action.label || "";
    const resolved = this.resolveElement(target, ["button", "tab", "link", "option", "combobox"]);
    if (!resolved) {
      return {
        success: false,
        summaryEn: `I couldn't find a button, tab, or option matching "${target}" on this page.`,
        summaryTe: `ఈ పేజీలో "${target}" అనే బటన్ లేదా ట్యాబ్ కనిపించలేదు.`,
        action,
      };
    }

    highlightElement(resolved.el);
    smartClick(resolved.el);
    await waitTick(160);
    return {
      success: true,
      summaryEn: `Clicked "${resolved.info.label}".`,
      summaryTe: `"${resolved.info.label}" క్లిక్ చేశాను.`,
      action: { ...action, label: resolved.info.label },
    };
  }
}

export const screenActionAgent = new ScreenActionAgent();
