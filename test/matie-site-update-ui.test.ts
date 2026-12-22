import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";

test("The upgrade prompt only identifies the existing Site and works with a blocked clipboard", async () => {
 const page = new Window({url:"https://playground.example/?playground=1&private=hidden#secret"});
 const globals = { window:page, document:page.document, location:page.location, sessionStorage:page.sessionStorage,
  customElements:page.customElements, HTMLElement:page.HTMLElement, AbortController:page.AbortController, AbortSignal:page.AbortSignal };
 for (const [key,value] of Object.entries(globals)) Object.defineProperty(globalThis,key,{value,configurable:true});
 let checks=0,copy="",denied=false;
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{
  clipboard:{async writeText(value:string){if(denied)throw new Error("Blocked");copy=value;}}
 }});
 Object.defineProperty(globalThis,"fetch",{value:async(url:string) => {
  checks++;
  assert.equal(url,"/api/matie-release.json");
  return Response.json({updates:[{sdk:"server",version:"1.0.1"}]});
 }});
 const timers:(()=>Promise<void>)[]=[];
 const setTimeout=page.setTimeout.bind(page);
 Object.defineProperty(page,"setTimeout",{configurable:true,value:(callback:()=>Promise<void>,delay:number)=>{
  if(delay!==2500)return setTimeout(callback,delay);
  timers.push(callback);return 0;
 }});
 await import("../packages/matie-client/dist/playground/site-update-controller.js");
 const mount=async (connected=false) => {
  const el=page.document.createElement("matie-site-update");
  el.hidden=true;
  if(connected)el.setAttribute("data-connected","");
  el.innerHTML='<button data-copy-update><strong data-update-title></strong><span data-update-version></span><span data-update-action></span></button><button data-dismiss-update></button><textarea readonly hidden></textarea>';
  page.document.body.append(el);
  assert.equal(el.hidden,true);
  await timers.shift()!();
  await new Promise(resolve=>setTimeout(resolve,0));
  return el;
 };
 try {
  let banner=await mount();
  assert.equal(banner.hidden,false);
  assert.match(banner.textContent,/1\.0\.1/);
  banner.querySelector("button")!.click();
  await Promise.resolve();
  assert.match(copy,/independent.*https:\/\/playground.example\//);
  assert.doesNotMatch(copy,/hidden|secret|\?/);
  assert.match(banner.textContent,/Paste it into ChatGPT/);
  banner.remove();
  denied=true;
  banner=await mount(true);
  banner.querySelector("button")!.click();
  await Promise.resolve();
  const manual=banner.querySelector("textarea")!;
  assert.equal(manual.hidden,false);
  assert.match(manual.value,/connected Matie Playground/);
  assert.match(manual.value,/same ChatGPT Site/);
  banner.querySelector<HTMLButtonElement>("[data-dismiss-update]")!.click();
  assert.ok(banner.hidden);
  banner.remove();
  assert.ok((await mount()).hidden,"ignore the same release during this tab session");
  assert.equal(checks,1);
 } finally { page.document.body.replaceChildren(); await page.happyDOM.close(); }
});
