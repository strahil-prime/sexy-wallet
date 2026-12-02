"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/**
 * Demo-recording touch indicators (inspired by ipepe/show-touches-js, rewritten).
 * A soft circle follows every finger and ripples out on release, so screen recordings
 * show where the presenter taps. Touch only (phones/tablets); off by default.
 *
 * Hidden switch: hold "Add to Wallet" on the Card page for 1.5 s.
 *
 * Uses touch events (not pointer events) because iOS Safari fires pointercancel as soon
 * as a drag turns into a scroll, while touchmove keeps flowing. All listeners are passive
 * and the overlay is pointer-events:none, so scrolling and taps are never affected.
 * Dots are plain DOM nodes moved with transforms; React never re-renders on a touch.
 */

const KEY = "nobby:touches:v1";
const EVENT = "nobby:touches";
const SIZE = 44;

export function touchesEnabled() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function toggleTouches() {
  const on = !touchesEnabled();
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new CustomEvent(EVENT, { detail: on }));
  toast(on ? "Touch indicators on" : "Touch indicators off", {
    id: "touches",
    description: on ? "Taps and swipes now show a circle. Hold Add to Wallet again to turn off." : "Hold Add to Wallet again to turn them back on.",
  });
  navigator.vibrate?.(on ? [12, 40, 12] : 12);
  return on;
}

export function TouchIndicators() {
  useEffect(() => {
    let layer: HTMLDivElement | null = null;
    const dots = new Map<number, HTMLDivElement>();

    const ensureLayer = () => {
      if (layer) return layer;
      layer = document.createElement("div");
      layer.setAttribute("aria-hidden", "true");
      layer.style.cssText =
        "position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;contain:strict;";
      document.body.appendChild(layer);
      return layer;
    };

    const place = (el: HTMLElement, x: number, y: number) => {
      el.style.transform = `translate3d(${x - SIZE / 2}px, ${y - SIZE / 2}px, 0)`;
    };

    const makeDot = (x: number, y: number) => {
      const el = document.createElement("div");
      el.style.cssText = [
        "position:absolute",
        "left:0",
        "top:0",
        `width:${SIZE}px`,
        `height:${SIZE}px`,
        "will-change:transform",
      ].join(";");
      const core = document.createElement("div");
      core.style.cssText = [
        "width:100%",
        "height:100%",
        "border-radius:9999px",
        "background:radial-gradient(circle, rgb(255 255 255/0.55) 0%, rgb(255 255 255/0.28) 60%, rgb(255 255 255/0.18) 100%)",
        "box-shadow:0 0 0 1.5px rgb(255 255 255/0.85), 0 0 18px 2px rgb(120 220 255/0.35), 0 2px 10px rgb(0 0 0/0.35)",
      ].join(";");
      el.appendChild(core);
      place(el, x, y);
      ensureLayer().appendChild(el);
      core.animate(
        [
          { transform: "scale(0.55)", opacity: 0 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 140, easing: "cubic-bezier(.2,.9,.3,1.2)", fill: "both" },
      );
      return el;
    };

    const release = (el: HTMLDivElement) => {
      const core = el.firstElementChild as HTMLElement;
      // Ripple ring that expands from the dot.
      const ring = document.createElement("div");
      ring.style.cssText =
        "position:absolute;inset:0;border-radius:9999px;box-shadow:0 0 0 2px rgb(255 255 255/0.8), 0 0 14px rgb(120 220 255/0.4);";
      el.appendChild(ring);
      ring.animate(
        [
          { transform: "scale(1)", opacity: 0.9 },
          { transform: "scale(2)", opacity: 0 },
        ],
        { duration: 420, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" },
      );
      const fade = core.animate(
        [
          { transform: "scale(1)", opacity: 1 },
          { transform: "scale(0.7)", opacity: 0 },
        ],
        { duration: 320, easing: "ease-out", fill: "forwards" },
      );
      fade.finished.then(() => setTimeout(() => el.remove(), 120)).catch(() => el.remove());
      setTimeout(() => el.remove(), 900);
    };

    // Last time each finger was seen, so a dot can never outlive its touch.
    const seen = new Map<number, number>();
    // Touch events keep targeting the element the finger first landed on. If React removes
    // that element mid-touch (a menu item closing, a button swapping), its touchend no longer
    // bubbles to window, so we also listen on the target itself.
    const targets = new Set<EventTarget>();

    const drop = (id: number, x?: number, y?: number) => {
      const el = dots.get(id);
      dots.delete(id);
      seen.delete(id);
      if (!el) return;
      if (x !== undefined && y !== undefined) place(el, x, y);
      release(el);
    };
    const dropAll = () => {
      for (const id of Array.from(dots.keys())) drop(id);
      untrack();
    };
    const untrack = () => {
      targets.forEach((t) => {
        t.removeEventListener("touchmove", onMove as EventListener, opts);
        t.removeEventListener("touchend", onEnd as EventListener, opts);
        t.removeEventListener("touchcancel", onEnd as EventListener, opts);
      });
      targets.clear();
    };
    const track = (t: EventTarget | null) => {
      if (!t || targets.has(t)) return;
      targets.add(t);
      t.addEventListener("touchmove", onMove as EventListener, opts);
      t.addEventListener("touchend", onEnd as EventListener, opts);
      t.addEventListener("touchcancel", onEnd as EventListener, opts);
    };
    // Any dot whose finger is no longer on the screen gets released (covers lost touchend/cancel).
    const reconcile = (e: TouchEvent) => {
      const live = new Set(Array.from(e.touches, (t) => t.identifier));
      for (const id of Array.from(dots.keys())) if (!live.has(id)) drop(id);
      if (live.size === 0) untrack();
    };

    const onStart = (e: TouchEvent) => {
      reconcile(e);
      const now = performance.now();
      for (const t of Array.from(e.changedTouches)) {
        dots.get(t.identifier)?.remove();
        dots.set(t.identifier, makeDot(t.clientX, t.clientY));
        seen.set(t.identifier, now);
        track(t.target);
      }
    };
    const onMove = (e: TouchEvent) => {
      const now = performance.now();
      for (const t of Array.from(e.changedTouches)) {
        const el = dots.get(t.identifier);
        if (!el) continue;
        place(el, t.clientX, t.clientY);
        seen.set(t.identifier, now);
      }
    };
    const onEnd = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) drop(t.identifier, t.clientX, t.clientY);
      reconcile(e);
    };

    // Safety net: iOS can swallow both touchend and touchcancel (long-press callouts, drag
    // and drop, system gestures). A dot that hasn't moved for a few seconds fades out.
    const STALE_MS = 3000;
    let watchdog = 0;
    const sweep = () => {
      const now = performance.now();
      seen.forEach((t, id) => {
        if (now - t > STALE_MS) drop(id);
      });
      if (dots.size === 0) untrack();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") dropAll();
    };

    const opts: AddEventListenerOptions = { passive: true, capture: true };
    let active = false;
    const attach = () => {
      if (active) return;
      active = true;
      window.addEventListener("touchstart", onStart, opts);
      window.addEventListener("touchmove", onMove, opts);
      window.addEventListener("touchend", onEnd, opts);
      window.addEventListener("touchcancel", onEnd, opts);
      window.addEventListener("contextmenu", dropAll, opts);
      window.addEventListener("blur", dropAll);
      window.addEventListener("pagehide", dropAll);
      document.addEventListener("visibilitychange", onHide);
      watchdog = window.setInterval(sweep, 500);
    };
    const detach = () => {
      if (!active) return;
      active = false;
      window.removeEventListener("touchstart", onStart, opts);
      window.removeEventListener("touchmove", onMove, opts);
      window.removeEventListener("touchend", onEnd, opts);
      window.removeEventListener("touchcancel", onEnd, opts);
      window.removeEventListener("contextmenu", dropAll, opts);
      window.removeEventListener("blur", dropAll);
      window.removeEventListener("pagehide", dropAll);
      document.removeEventListener("visibilitychange", onHide);
      window.clearInterval(watchdog);
      untrack();
      dots.forEach((el) => el.remove());
      dots.clear();
      seen.clear();
      layer?.remove();
      layer = null;
    };

    const sync = () => (touchesEnabled() ? attach() : detach());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
      detach();
    };
  }, []);

  return null;
}
