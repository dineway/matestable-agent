import { browserClient, errorMessage } from "@matestable/matie-client-sdk/browser/environment";
class PersonalHostedChat extends HTMLElement {
 connectedCallback() {
  this.onclick = async event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || button.disabled) return;
   if (button.dataset.revokeGrant && !window.confirm("Revoke this chat grant? Mate’s Table will lose this access to Taste.")) return;
   const status = this.querySelector<HTMLElement>("[data-grant-status]")!;
   const token = this.querySelector<HTMLInputElement>("[data-grant-token]")!;
   const panel = this.querySelector<HTMLElement>("[data-new-grant]")!;
   const client = browserClient(this);
   button.disabled = true;
   try {
    if (button.hasAttribute("data-create-grant")) {
     const grant = await client.request<{ id: string; token: string; expiresAt: string }>("hosted-chat/grants", {});
     const row = document.createElement("li"), revoke = document.createElement("button");
     row.textContent = `Expires ${new Date(grant.expiresAt).toLocaleDateString("en-AU", { timeZone: "UTC" })} `;
     revoke.type = "button"; revoke.dataset.revokeGrant = grant.id; revoke.textContent = "Revoke";
     row.append(revoke); this.querySelector("[data-grants]")?.prepend(row);
     token.value = grant.token; token.dataset.grantId = grant.id; panel.hidden = false;
     status.textContent = "Chat grant created. Copy it into Matie settings on Mate’s Table.";
    } else if (button.hasAttribute("data-copy-grant")) {
     await navigator.clipboard.writeText(token.value);
     status.textContent = "Chat grant copied.";
    } else if (button.dataset.revokeGrant) {
     await client.request("hosted-chat/revoke", { id: button.dataset.revokeGrant });
     if (token.dataset.grantId === button.dataset.revokeGrant) { token.value = ""; panel.hidden = true; }
     button.closest("li")?.remove();
     status.textContent = "Chat grant revoked.";
    }
   } catch (reason) { status.textContent = errorMessage(reason); }
   finally { button.disabled = false; }
  };
 }
 disconnectedCallback() {
  const token = this.querySelector<HTMLInputElement>("[data-grant-token]");
  if (token) token.value = "";
 }
}
if (!customElements.get("personal-hosted-chat")) customElements.define("personal-hosted-chat", PersonalHostedChat);
