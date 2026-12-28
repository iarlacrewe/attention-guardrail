import { browserApi } from "@/shared/browser-polyfill";
import { DEFAULT_DAILY_LIMITS } from "@/shared/constants";
import { createBrandMark, createBrandWordmark } from "@/shared/branding";
import type { RuntimeMessage, RuntimeResponse } from "@/types/messages";
import type { DailyLimitsConfig, DailyUsage, SessionConfig, ThemeMode } from "@/types/session";

interface DraftState {
  themeMode: ThemeMode;
  sharedDailyLimit: number;
}

const THEME_CACHE_KEY = "focusdeck:settings-theme-mode";

function mustElement<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return node;
}

async function send<T>(message: RuntimeMessage): Promise<RuntimeResponse<T>> {
  try {
    return await browserApi.runtime.sendMessage(message) as RuntimeResponse<T>;
  } catch {
    return { ok: false };
  }
}

function toInt(value: string, fallback = 0): number {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(0, parsed);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const themeInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="themeMode"]'));
const sharedDailyLimit = mustElement<HTMLInputElement>("#sharedDailyLimit");
const usageSummary = mustElement<HTMLParagraphElement>("#usageSummary");
const usageMeter = mustElement<HTMLSpanElement>("#usageMeter");
const status = mustElement<HTMLParagraphElement>("#status");
const savebar = mustElement<HTMLElement>(".savebar");
const applyChanges = mustElement<HTMLButtonElement>("#applyChanges");
const resetDefaults = mustElement<HTMLButtonElement>("#resetDefaults");
const clearSnapshot = mustElement<HTMLButtonElement>("#clearSnapshot");
const clearDailyUsage = mustElement<HTMLButtonElement>("#clearDailyUsage");

const draft: DraftState = {
  themeMode: "system",
  sharedDailyLimit: DEFAULT_DAILY_LIMITS.global.maxPosts
};

let dailyLimitEdited = false;
let todayUsage: DailyUsage | null = null;
let dirty = false;
let draftRevision = 0;
let saveInFlight = false;

function setStatus(message: string): void {
  status.textContent = message;
}

function setDirty(next: boolean): void {
  dirty = next;
  applyChanges.disabled = !dirty;
  savebar.dataset.dirty = String(dirty);
}

function markUnsaved(): void {
  draftRevision += 1;
  setDirty(true);
  setStatus("Unsaved changes");
}

// Size the big limit numeral to keep the unit beside it.
function sizeLimitInput(): void {
  sharedDailyLimit.style.width = `${Math.max(1, sharedDailyLimit.value.length) + 0.4}ch`;
}

function renderUsage(): void {
  const meter = usageMeter.parentElement;
  if (!todayUsage) {
    usageSummary.textContent = "Couldn't load today's X post count.";
    meter?.setAttribute("data-state", "off");
    return;
  }

  const viewed = todayUsage.global.postsViewed;
  const limit = draft.sharedDailyLimit;
  const count = document.createElement("strong");

  if (limit <= 0) {
    count.textContent = plural(viewed, "X post");
    usageSummary.replaceChildren(count, " viewed today. No daily limit set.");
    meter?.setAttribute("data-state", "off");
    return;
  }

  count.textContent = String(viewed);
  usageSummary.replaceChildren(count, ` of ${plural(limit, "X post")} viewed today`);
  usageMeter.style.width = `${Math.min(100, (viewed / limit) * 100)}%`;
  meter?.setAttribute("data-state", viewed >= limit ? "over" : "on");
}

function readThemeMode(): ThemeMode {
  const checked = themeInputs.find((input) => input.checked)?.value;
  return checked === "light" || checked === "dark" ? checked : "system";
}

function renderThemeMode(mode: ThemeMode): void {
  for (const input of themeInputs) {
    input.checked = input.value === mode;
  }
  applyThemePreview(mode);
}

function applyThemePreview(mode: ThemeMode): void {
  if (mode === "system") {
    document.documentElement.removeAttribute("data-fd-theme");
    return;
  }

  document.documentElement.setAttribute("data-fd-theme", mode);
}

function cacheThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_CACHE_KEY, mode);
  } catch {
    return;
  }
}

function syncDraftFromForm(): void {
  draft.themeMode = readThemeMode();
  draft.sharedDailyLimit = toInt(sharedDailyLimit.value, draft.sharedDailyLimit);
}

function renderDraftToForm(): void {
  renderThemeMode(draft.themeMode);
  sharedDailyLimit.value = String(draft.sharedDailyLimit);
  sizeLimitInput();
}

async function applyAllChanges(): Promise<void> {
  if (saveInFlight) {
    return;
  }
  syncDraftFromForm();
  const savedDraft = { ...draft };
  const savesDailyLimit = dailyLimitEdited;
  const revision = draftRevision;
  saveInFlight = true;
  try {
    const existingLimitsRes = await send<DailyLimitsConfig>({ type: "focusdeck:get-daily-limits" });
    if (!existingLimitsRes.ok || !existingLimitsRes.data) {
      setStatus(existingLimitsRes.error ?? "Couldn't load the daily post limit on X. Try saving again.");
      return;
    }
    const dailyLimitPayload: DailyLimitsConfig = {
      global: { maxPosts: savesDailyLimit ? savedDraft.sharedDailyLimit : existingLimitsRes.data.global.maxPosts },
      perSite: existingLimitsRes.data.perSite
    };
    const [configRes, limitsRes] = await Promise.all([
      send<SessionConfig>({
        type: "focusdeck:set-config",
        payload: { themeMode: savedDraft.themeMode }
      }),
      send<DailyLimitsConfig>({
        type: "focusdeck:set-daily-limits",
        payload: dailyLimitPayload
      })
    ]);

    if (!configRes.ok) {
      setStatus(configRes.error ?? "Couldn't save the theme.");
      return;
    }

    if (!limitsRes.ok) {
      setStatus(limitsRes.error ?? "Couldn't save the daily post limit on X.");
      return;
    }

    cacheThemeMode(savedDraft.themeMode);
    if (revision === draftRevision) {
      dailyLimitEdited = false;
      draft.sharedDailyLimit = limitsRes.data?.global.maxPosts ?? dailyLimitPayload.global.maxPosts;
      renderDraftToForm();
      renderUsage();
      setDirty(false);
      setStatus("Changes saved");
    } else {
      setDirty(true);
      setStatus("Unsaved changes");
    }
  } finally {
    saveInFlight = false;
  }
}

async function loadData(): Promise<void> {
  const [configRes, limitsRes, usageRes] = await Promise.all([
    send<SessionConfig>({ type: "focusdeck:get-config" }),
    send<DailyLimitsConfig>({ type: "focusdeck:get-daily-limits" }),
    send<DailyUsage>({ type: "focusdeck:get-daily-usage" })
  ]);

  if (configRes.ok && configRes.data) {
    draft.themeMode = configRes.data.themeMode;
    cacheThemeMode(draft.themeMode);
  }

  if (limitsRes.ok && limitsRes.data) {
    draft.sharedDailyLimit = limitsRes.data.global.maxPosts;
  }

  renderDraftToForm();

  todayUsage = usageRes.ok && usageRes.data ? usageRes.data : null;
  renderUsage();

  setDirty(false);
  setStatus(configRes.ok && limitsRes.ok ? "No unsaved changes" : "Couldn't load all settings.");
}

for (const input of themeInputs) {
  input.addEventListener("change", () => {
    draft.themeMode = readThemeMode();
    applyThemePreview(draft.themeMode);
    markUnsaved();
  });
}

sharedDailyLimit.addEventListener("input", () => {
  dailyLimitEdited = true;
  sizeLimitInput();
  draft.sharedDailyLimit = toInt(sharedDailyLimit.value, 0);
  renderUsage();
  markUnsaved();
});

sharedDailyLimit.addEventListener("change", () => {
  dailyLimitEdited = true;
  sharedDailyLimit.value = String(toInt(sharedDailyLimit.value, 0));
  sizeLimitInput();
  draft.sharedDailyLimit = toInt(sharedDailyLimit.value, 0);
  renderUsage();
  markUnsaved();
});

applyChanges.addEventListener("click", () => {
  void applyAllChanges();
});

resetDefaults.addEventListener("click", () => {
  dailyLimitEdited = true;
  draft.themeMode = "system";
  draft.sharedDailyLimit = DEFAULT_DAILY_LIMITS.global.maxPosts;
  renderDraftToForm();
  renderUsage();
  draftRevision += 1;
  setDirty(true);
  setStatus("Defaults restored. Save to keep them.");
});

clearSnapshot.addEventListener("click", () => {
  void send({ type: "focusdeck:clear-session-snapshot" }).then((response) => {
    setStatus(response.ok ? "Unfinished X session cleared" : response.error ?? "Couldn't clear the unfinished X session.");
  });
});

clearDailyUsage.addEventListener("click", () => {
  if (!window.confirm("Reset today's X post count to 0?")) {
    return;
  }

  void send<DailyUsage>({ type: "focusdeck:clear-daily-usage" }).then((response) => {
    if (!response.ok || !response.data) {
      setStatus(response.error ?? "Couldn't reset today's X post count.");
      return;
    }

    todayUsage = response.data;
    renderUsage();
    setStatus("Today's X post count reset");
  });
});

document.querySelector(".brand-icon")?.replaceWith(createBrandMark("brand-icon"));
document.querySelector(".masthead h1")?.replaceChildren(createBrandWordmark("brand-wordmark"));
setDirty(false);
void loadData();
