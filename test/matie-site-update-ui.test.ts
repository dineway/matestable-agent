import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";

test("The compact update button copies only the Site origin, confirms success briefly and reports blocked writes", async () => {
 const page = new Window({url:"https://playground.example/?playground=1&private=hidden#secret"});
 const globals = { window:page, document:page.document, location:page.location, customElements:page.customElements,
  HTMLElement:page.HTMLElement, AbortController:page.AbortController, AbortSignal:page.AbortSignal };
 for (const [key,value] of Object.entries(globals)) Object.defineProperty(globalThis,key,{value,configurable:true});
 let checks=0,copy="",denied=false;
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{
  clipboard:{async writeText(value:string){if(denied)throw new Error("Blocked");copy=value;}}
 }});
 Object.defineProperty(page.document,"execCommand",{configurable:true,value:()=>false});
 Object.defineProperty(globalThis,"fetch",{value:async(url:string) => {
  checks++;
  assert.equal(url,"/api/matie-release.json");
  return Response.json({updates:[{sdk:"server",version:"1.0.1"}]});
 }});
 const timers=new Map<number,()=>void>();
 const schedule=page.setTimeout.bind(page);
 const flush=()=>new Promise(resolve=>schedule(resolve,0));
 Object.defineProperty(page,"setTimeout",{configurable:true,value:(callback:()=>void,delay:number)=>{
  if(delay!==2500 && delay!==3500)return schedule(callback,delay);
  timers.set(delay,callback);return 0;
 }});
 await import("../packages/matie-client/dist/playground/site-update-controller.js");
 const mount=async (connected=false) => {
  const el=page.document.createElement("matie-site-update");
  el.hidden=true;
  if(connected)el.setAttribute("data-connected","");
  el.innerHTML='<button data-copy-update>Update available</button><span role="status"></span>';
  page.document.body.append(el);
  assert.equal(el.hidden,true);
  timers.get(2500)!();
  await flush();
  return el;
 };
 try {
  let banner=await mount();
  assert.equal(banner.hidden,false);
  const button=banner.querySelector("button")!;
  assert.match(button.getAttribute("aria-label")!,/1\.0\.1/);
  button.click();
  await flush();
  assert.match(copy,/independent.*https:\/\/playground.example\//);
  assert.doesNotMatch(copy,/hidden|secret|\?/);
  assert.match(banner.textContent,/Paste into ChatGPT/);
  assert.ok(button.hasAttribute("data-copied"));
  timers.get(3500)!();
  assert.equal(button.hasAttribute("data-copied"),false);
  assert.equal(banner.querySelector("[role=status]")!.textContent,"");
  banner.remove();
  banner=await mount(true);
  banner.querySelector("button")!.click();
  await flush();
  assert.match(copy,/connected Matie Playground/);
  assert.match(copy,/same ChatGPT Site/);
  denied=true;
  banner.querySelector("button")!.click();
  await flush();
  assert.match(banner.textContent,/Copy blocked/);
  assert.equal(banner.querySelector("textarea, [data-copied]"),null);
  timers.get(3500)!();
  assert.equal(banner.querySelector("[role=status]")!.textContent,"");
  copy="";
  Object.defineProperty(page.document,"execCommand",{value:(command:string)=>{
   assert.equal(command,"copy");
   const event=new page.ClipboardEvent("copy",{cancelable:true,clipboardData:new page.DataTransfer()});
   page.document.dispatchEvent(event);
   copy=event.clipboardData!.getData("text/plain");
   return event.defaultPrevented;
  }});
  banner.querySelector("button")!.click();
  await flush();
  assert.match(copy,/connected Matie Playground/);
  assert.ok(banner.querySelector("[data-copied]"));
  assert.equal(checks,1);
 } finally { page.document.body.replaceChildren(); await page.happyDOM.close(); }
});
