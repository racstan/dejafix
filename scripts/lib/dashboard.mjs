// Driving the dashboard page for the media scripts: wait for data, type the way React sees it, and click
// with a visible pointer. `ctx` is an execution context id when the dashboard sits in an iframe.
import { POINTER, sleep } from "./cdp.mjs";

export function dashboard(page, base, ctx) {
  const ev = (expr) => page.evaluate(expr, ctx);
  /** A JS expression for the first element matching a selector, optionally the one whose text starts with `text`. */
  const pick = (selector, text) =>
    text === undefined
      ? `document.querySelector(${JSON.stringify(selector)})`
      : `[...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;

  const d = {
    ev,
    /** Waits until the page has drawn its data (no loading line left) and the live dot is connected. */
    async ready(timeoutMs = 15000) {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const ok = await ev(`!!document.querySelector(".page") && !/Reading the runbook|Loading|Searching/.test(document.querySelector(".main")?.innerText ?? "") && !!document.querySelector(".live:not(.off):not(.connecting)") && /dejafix \\d/.test(document.querySelector(".sidebar")?.textContent ?? "dejafix 0")`).catch(() => false);
        if (ok) return;
        await sleep(150);
      }
      console.warn("  (page still loading after waiting; taking it anyway)");
    },
    async go(path, settle = 600) {
      if (ctx) await ev(`location.href = ${JSON.stringify(base + path)}`);
      else await page.navigate(base + path);
      await sleep(400);
      await d.ready();
      await sleep(settle);
    },
    theme: (t) => ev(`localStorage.setItem("dejafix.theme", ${JSON.stringify(t)})`),
    sidebar: (collapsed) => ev(collapsed ? `localStorage.setItem("dejafix.sidebar-collapsed", "1")` : `localStorage.removeItem("dejafix.sidebar-collapsed")`),
    /** Sets a field's whole value. */
    set: (selector, text, index = 0) =>
      ev(`(() => {
        const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(text)});
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.focus();
      })()`),
    /** Types a field character group by character group, recording as it goes. */
    async type(rec, selector, text, { index = 0, step = 2, delay = 35 } = {}) {
      for (let i = step; i < text.length + step; i += step) {
        await d.set(selector, text.slice(0, i), index);
        await sleep(delay);
        await rec.hold(0.05);
      }
    },
    exists: (selector, text) => ev(`!!(${pick(selector, text)})`),
    async pointer() {
      await ev(POINTER);
    },
    /** Moves the pointer onto the element (scrolling it into view), recording the movement. */
    async point(rec, selector, text) {
      await d.pointer();
      const box = await ev(`(() => {
        const el = ${pick(selector, text)};
        if (!el) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 };
      })()`);
      if (!box) throw new Error(`Nothing matches ${selector}${text ? ` "${text}"` : ""}`);
      await ev(`document.getElementById("media-pointer").style.transform = "translate(${box.x - 4}px, ${box.y - 3}px)"`);
      if (rec) await rec.burst(650);
      else await sleep(650);
      return box;
    },
    /** Points at the element, shows a click ring, clicks it. */
    async click(rec, selector, text) {
      const box = await d.point(rec, selector, text);
      await ev(`(() => {
        const r = document.getElementById("media-ring");
        r.style.transition = "none"; r.style.opacity = "1"; r.style.transform = "translate(${box.x - 14}px, ${box.y - 14}px) scale(.4)";
        r.getBoundingClientRect();
        r.style.transition = "opacity .45s, transform .45s"; r.style.opacity = "0"; r.style.transform = "translate(${box.x - 14}px, ${box.y - 14}px) scale(1.4)";
      })()`);
      await ev(`${pick(selector, text)}.click()`);
    },
    /** Sends a key press to the page (for the `[` and `a` shortcuts). */
    key: (key) => ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true }))`),
    hidePointer: () => ev(`document.getElementById("media-pointer")?.style.setProperty("transform", "translate(-60px,-60px)")`),
  };
  return d;
}
