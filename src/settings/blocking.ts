import type { BlockedSite } from "@/background/block-list";
import { browserApi } from "@/shared/browser-polyfill";
import { domainOrigin, normalizeDomain } from "@/shared/domains";
import type { RuntimeResponse } from "@/types/messages";

const form = document.querySelector<HTMLFormElement>("#blockedSiteForm")!;
const field = document.querySelector<HTMLInputElement>("#blockedDomain")!;
const list = document.querySelector<HTMLUListElement>("#blockedSites")!;
const progress = document.querySelector<HTMLParagraphElement>("#blockStatus")!;

async function command(type: "guardrail:list-blocks" | "guardrail:add-block" | "guardrail:remove-block", domain?: string) {
  const response = await browserApi.runtime.sendMessage({ type, domain }) as RuntimeResponse<BlockedSite[]>;
  if (!response?.ok || !response.data) throw new Error(response?.error ?? "Could not load blocked sites.");
  return response.data;
}

function render(sites: BlockedSite[]): void {
  if (!sites.length) {
    const empty = document.createElement("li");
    empty.className = "row";
    empty.textContent = "No websites blocked.";
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...sites.map(({ domain, hasAccess }) => {
    const row = document.createElement("li");
    row.className = "row";
    const name = document.createElement("span");
    name.textContent = hasAccess ? domain : `${domain} (access needed)`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-quiet btn-small";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${domain} from blocked sites`);
    remove.onclick = () => {
      remove.disabled = true;
      void command("guardrail:remove-block", domain).then((updated) => {
        render(updated);
        progress.textContent = `${domain} unblocked.`;
        field.focus();
      }).catch(report).finally(() => { remove.disabled = false; });
    };
    row.append(name, remove);
    return row;
  }));
}

function report(error: unknown): void {
  progress.textContent = error instanceof Error ? error.message : "Could not update blocked sites.";
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const domain = normalizeDomain(field.value);
  if (!domain) {
    progress.textContent = "Enter a website domain, for example reddit.com.";
    field.focus();
    return;
  }
  const add = form.querySelector<HTMLButtonElement>("button")!;
  add.disabled = true;
  void browserApi.permissions.request({ origins: [domainOrigin(domain)] }).then(async (granted) => {
    if (!granted) {
      progress.textContent = `Allow access to ${domain} when prompted to block it.`;
      return;
    }
    render(await command("guardrail:add-block", domain));
    field.value = "";
    progress.textContent = `${domain} blocked.`;
    field.focus();
  }).catch(report).finally(() => { add.disabled = false; });
});

if (browserApi.declarativeNetRequest) {
  void command("guardrail:list-blocks").then(render).catch(report);
} else {
  form.hidden = true;
  progress.textContent = "Website blocking requires a browser with extension network rules.";
}
