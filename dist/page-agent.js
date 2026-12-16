"use strict";
(() => {
  // src/shared/contract.ts
  var PROTOCOL_VERSION = 1;
  var AGENT_GLOBAL = "__DSH_BROWSER_ANNOTATOR__";
  var LIMITS = {
    maxItems: 12,
    maxCommentLength: 2e3,
    maxTextLength: 2e3,
    maxDomLength: 2e3,
    maxRegionTextLength: 1200,
    maxStyleEntries: 16,
    maxLocators: 6,
    maxContextLength: 48e3,
    reducedTextLength: 400,
    maxUrlLength: 2048,
    maxPageTitleLength: 200,
    maxLabelLength: 400,
    maxLocatorValueLength: 400,
    maxStyleValueLength: 200,
    maxErrorLength: 500,
    maxTagLength: 64,
    maxIdLength: 200,
    maxRoleLength: 100,
    maxClasses: 12,
    maxClassNameLength: 100,
    maxShadowPathLength: 8,
    maxShadowPathEntryLength: 200,
    maxQueuedEvents: 32
  };

  // src/page-agent/overlay.ts
  var FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  var ACCENT = "#2563eb";
  var ACCENT_SOFT = "rgba(37, 99, 235, 0.12)";
  var ACCENT_FAINT = "rgba(37, 99, 235, 0.06)";
  var INK = "#111827";
  function makeDiv(document2) {
    return document2.createElement("div");
  }
  var Overlay = class {
    host;
    marksLayer;
    highlight;
    badge;
    pill;
    constructor(document2) {
      this.host = makeDiv(document2);
      this.host.setAttribute("data-dsh-browser-annotator", "");
      this.host.setAttribute("data-mark-count", "0");
      this.host.setAttribute("aria-hidden", "true");
      this.host.style.position = "absolute";
      this.host.style.top = "0";
      this.host.style.left = "0";
      this.host.style.width = "0";
      this.host.style.height = "0";
      this.host.style.zIndex = "2147483647";
      this.host.style.pointerEvents = "none";
      this.host.style.display = "block";
      const shadow = this.host.attachShadow({ mode: "closed" });
      this.marksLayer = makeDiv(document2);
      this.marksLayer.style.position = "absolute";
      this.marksLayer.style.top = "0";
      this.marksLayer.style.left = "0";
      this.marksLayer.style.width = "0";
      this.marksLayer.style.height = "0";
      this.marksLayer.style.pointerEvents = "none";
      const hoverLayer = makeDiv(document2);
      hoverLayer.style.position = "fixed";
      hoverLayer.style.top = "0";
      hoverLayer.style.left = "0";
      hoverLayer.style.width = "100vw";
      hoverLayer.style.height = "100vh";
      hoverLayer.style.pointerEvents = "none";
      this.highlight = makeDiv(document2);
      this.highlight.style.position = "fixed";
      this.highlight.style.boxSizing = "border-box";
      this.highlight.style.borderWidth = "2px";
      this.highlight.style.borderStyle = "solid";
      this.highlight.style.borderColor = ACCENT;
      this.highlight.style.backgroundColor = ACCENT_SOFT;
      this.highlight.style.borderRadius = "4px";
      this.highlight.style.boxShadow = "0 0 0 1px rgba(255, 255, 255, 0.75)";
      this.highlight.style.pointerEvents = "none";
      this.highlight.style.display = "none";
      this.badge = makeDiv(document2);
      this.badge.style.position = "fixed";
      this.badge.style.maxWidth = "320px";
      this.badge.style.overflow = "hidden";
      this.badge.style.textOverflow = "ellipsis";
      this.badge.style.whiteSpace = "nowrap";
      this.badge.style.padding = "4px 8px";
      this.badge.style.borderRadius = "6px";
      this.badge.style.backgroundColor = INK;
      this.badge.style.color = "#ffffff";
      this.badge.style.fontFamily = FONT_FAMILY;
      this.badge.style.fontSize = "12px";
      this.badge.style.lineHeight = "16px";
      this.badge.style.boxShadow = "0 2px 8px rgba(0, 0, 0, 0.25)";
      this.badge.style.pointerEvents = "none";
      this.badge.style.display = "none";
      this.pill = makeDiv(document2);
      this.pill.style.position = "fixed";
      this.pill.style.top = "14px";
      this.pill.style.left = "50%";
      this.pill.style.transform = "translateX(-50%)";
      this.pill.style.maxWidth = "90vw";
      this.pill.style.overflow = "hidden";
      this.pill.style.textOverflow = "ellipsis";
      this.pill.style.whiteSpace = "nowrap";
      this.pill.style.padding = "8px 14px";
      this.pill.style.borderRadius = "999px";
      this.pill.style.backgroundColor = INK;
      this.pill.style.color = "#ffffff";
      this.pill.style.fontFamily = FONT_FAMILY;
      this.pill.style.fontSize = "12px";
      this.pill.style.lineHeight = "16px";
      this.pill.style.boxShadow = "0 4px 14px rgba(0, 0, 0, 0.25)";
      this.pill.style.pointerEvents = "none";
      this.pill.style.display = "none";
      hoverLayer.append(this.highlight, this.badge, this.pill);
      shadow.append(this.marksLayer, hoverLayer);
      (document2.documentElement ?? document2.body).appendChild(this.host);
    }
    setMode(mode) {
      this.hideHover();
      if (mode === null) {
        this.pill.style.display = "none";
        return;
      }
      this.pill.textContent = mode === "element" ? "Picking element - click to select; Esc to cancel" : "Picking region - drag to select; Esc to cancel";
      this.pill.style.display = "block";
    }
    showHover(rect, label, dashed = false) {
      this.highlight.style.left = `${rect.x}px`;
      this.highlight.style.top = `${rect.y}px`;
      this.highlight.style.width = `${Math.max(1, rect.width)}px`;
      this.highlight.style.height = `${Math.max(1, rect.height)}px`;
      this.highlight.style.borderStyle = dashed ? "dashed" : "solid";
      this.highlight.style.backgroundColor = dashed ? ACCENT_FAINT : ACCENT_SOFT;
      this.highlight.style.display = "block";
      const viewportWidth = Math.max(0, window.innerWidth);
      const viewportHeight = Math.max(0, window.innerHeight);
      const left = Math.min(Math.max(8, rect.x), Math.max(8, viewportWidth - 280));
      const above = rect.y - 28;
      const top = above >= 8 ? above : Math.min(Math.max(8, rect.y + rect.height + 6), Math.max(8, viewportHeight - 30));
      this.badge.textContent = label;
      this.badge.style.left = `${left}px`;
      this.badge.style.top = `${top}px`;
      this.badge.style.display = label === "" ? "none" : "block";
    }
    hideHover() {
      this.highlight.style.display = "none";
      this.badge.style.display = "none";
    }
    setMarks(marks) {
      this.marksLayer.replaceChildren();
      let count = 0;
      for (const mark of marks) {
        if (!Number.isFinite(mark.order) || !Number.isFinite(mark.rect.width) || !Number.isFinite(mark.rect.height)) continue;
        const box = makeDiv(this.host.ownerDocument);
        box.style.position = "absolute";
        box.style.left = `${mark.rect.x}px`;
        box.style.top = `${mark.rect.y}px`;
        box.style.width = `${Math.max(1, mark.rect.width)}px`;
        box.style.height = `${Math.max(1, mark.rect.height)}px`;
        box.style.boxSizing = "border-box";
        box.style.border = `2px ${mark.scope === "region" ? "dashed" : "solid"} ${ACCENT}`;
        box.style.borderRadius = "4px";
        box.style.backgroundColor = mark.scope === "region" ? ACCENT_FAINT : ACCENT_SOFT;
        box.style.boxShadow = "0 0 0 1px rgba(255, 255, 255, 0.7)";
        box.style.pointerEvents = "none";
        const pin = makeDiv(this.host.ownerDocument);
        pin.textContent = String(mark.order);
        pin.style.position = "absolute";
        pin.style.left = "-11px";
        pin.style.top = "-11px";
        pin.style.width = "22px";
        pin.style.height = "22px";
        pin.style.borderRadius = "50%";
        pin.style.backgroundColor = ACCENT;
        pin.style.color = "#ffffff";
        pin.style.fontFamily = FONT_FAMILY;
        pin.style.fontSize = "12px";
        pin.style.fontWeight = "600";
        pin.style.lineHeight = "22px";
        pin.style.textAlign = "center";
        pin.style.boxShadow = "0 1px 4px rgba(0, 0, 0, 0.35)";
        pin.style.pointerEvents = "none";
        box.appendChild(pin);
        this.marksLayer.appendChild(box);
        count += 1;
      }
      this.host.setAttribute("data-mark-count", String(count));
    }
    clearMarks() {
      this.setMarks([]);
    }
    dispose() {
      this.host.remove();
    }
  };

  // src/page-agent/pick.ts
  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }
  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }
  function rectFromPoints(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y)
    };
  }
  function toViewportRect(rect) {
    return {
      x: finiteOr(rect.x, 0),
      y: finiteOr(rect.y, 0),
      width: Math.max(0, finiteOr(rect.width, 0)),
      height: Math.max(0, finiteOr(rect.height, 0))
    };
  }
  function toDocumentRect(rect) {
    return {
      x: rect.x + finiteOr(window.scrollX, 0),
      y: rect.y + finiteOr(window.scrollY, 0),
      width: rect.width,
      height: rect.height
    };
  }
  function pageInfo() {
    return {
      url: window.location.href,
      title: document.title.slice(0, LIMITS.maxPageTitleLength),
      viewport: {
        width: Math.max(1, finiteOr(window.innerWidth, 1)),
        height: Math.max(1, finiteOr(window.innerHeight, 1)),
        dpr: Math.max(0.1, finiteOr(window.devicePixelRatio, 1))
      }
    };
  }
  function hitTest(x, y, host) {
    let element = document.elementFromPoint(x, y);
    while (element !== null && element.shadowRoot !== null) {
      const inner = element.shadowRoot.elementFromPoint(x, y);
      if (inner === null || inner === element) break;
      element = inner;
    }
    if (element === null || element === host || host.contains(element)) return null;
    return element;
  }
  function captureElement(element) {
    const tag = (element.tagName || "element").toLowerCase();
    const ariaLabel = element.getAttribute("aria-label")?.trim() ?? "";
    const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
    const name = (ariaLabel || text).slice(0, 120);
    const metadata = { tag, locators: [] };
    if (name !== "") metadata.name = name;
    const label = (name === "" ? tag : `${tag} "${name}"`).slice(0, LIMITS.maxLabelLength);
    return { element: metadata, label };
  }
  function captureRegion(_rect) {
    return {};
  }
  function sanitizeMarks(value) {
    if (!Array.isArray(value)) return [];
    const marks = [];
    for (const entry of value.slice(0, LIMITS.maxItems)) {
      if (entry === null || typeof entry !== "object") continue;
      const candidate = entry;
      if (typeof candidate.order !== "number" || !Number.isFinite(candidate.order) || candidate.order < 0) continue;
      if (candidate.scope !== "element" && candidate.scope !== "region") continue;
      if (candidate.rect === null || typeof candidate.rect !== "object") continue;
      const rect = candidate.rect;
      const numbers = [rect.x, rect.y, rect.width, rect.height];
      if (!numbers.every((number) => typeof number === "number" && Number.isFinite(number))) continue;
      if (rect.width < 0 || rect.height < 0) continue;
      marks.push({
        order: Math.round(candidate.order),
        scope: candidate.scope,
        rect: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height
        }
      });
    }
    return marks;
  }
  function installAgent() {
    const globalScope = window;
    const previous = globalScope[AGENT_GLOBAL];
    if (typeof previous?.dispose === "function") {
      try {
        previous.dispose();
      } catch {
      }
    }
    for (const host of Array.from(document.querySelectorAll("[data-dsh-browser-annotator]"))) host.remove();
    const overlay = new Overlay(document);
    const queue = [];
    const disposers = [];
    let armed = false;
    let mode = null;
    let drag = null;
    let lastPointer = null;
    function emit(event) {
      if (queue.length >= LIMITS.maxQueuedEvents) queue.shift();
      queue.push(event);
    }
    function suppress(event) {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }
    function pointerPoint(event) {
      return {
        x: clamp(finiteOr(event.clientX, 0), 0, Math.max(0, window.innerWidth)),
        y: clamp(finiteOr(event.clientY, 0), 0, Math.max(0, window.innerHeight))
      };
    }
    function refreshHover() {
      if (!armed) return;
      if (mode !== "element" || lastPointer === null) {
        overlay.hideHover();
        return;
      }
      const element = hitTest(lastPointer.x, lastPointer.y, overlay.host);
      if (element === null) {
        overlay.hideHover();
        return;
      }
      const captured = captureElement(element);
      overlay.showHover(toViewportRect(element.getBoundingClientRect()), captured.label);
    }
    function updateRegionPreview() {
      if (drag === null) {
        overlay.hideHover();
        return;
      }
      const rect = rectFromPoints(drag.start, drag.current);
      overlay.showHover(rect, `Region ${Math.round(rect.width)}x${Math.round(rect.height)}`, true);
    }
    function pauseForCapture() {
      armed = false;
      mode = null;
      drag = null;
      lastPointer = null;
      overlay.setMode(null);
    }
    function stop(emitCancel) {
      if (!armed) return;
      pauseForCapture();
      if (emitCancel) emit({ v: PROTOCOL_VERSION, type: "cancel" });
    }
    function arm(nextMode) {
      if (nextMode !== "element" && nextMode !== "region") return false;
      armed = true;
      mode = nextMode;
      drag = null;
      lastPointer = null;
      overlay.setMode(nextMode);
      return true;
    }
    function disarm() {
      pauseForCapture();
    }
    function emitElementPick(element) {
      const rect = toViewportRect(element.getBoundingClientRect());
      const captured = captureElement(element);
      const selection = {
        scope: "element",
        rect,
        documentRect: toDocumentRect(rect),
        page: pageInfo(),
        element: captured.element,
        label: captured.label
      };
      emit({ v: PROTOCOL_VERSION, type: "pick", selection });
    }
    function emitRegionPick(rect) {
      const selection = {
        scope: "region",
        rect,
        documentRect: toDocumentRect(rect),
        page: pageInfo(),
        region: captureRegion(rect),
        label: `Region ${Math.round(rect.width)}x${Math.round(rect.height)}`
      };
      emit({ v: PROTOCOL_VERSION, type: "pick", selection });
    }
    const onPointerDown = (event) => {
      if (!armed) return;
      suppress(event);
      if (event.button !== 0) return;
      if (mode === "region") {
        const point = pointerPoint(event);
        drag = { start: point, current: point };
        updateRegionPreview();
      } else {
        lastPointer = { x: event.clientX, y: event.clientY };
        refreshHover();
      }
    };
    const onPointerMove = (event) => {
      if (!armed) return;
      if (mode === "region") {
        if (drag === null) return;
        drag.current = pointerPoint(event);
        if (event.cancelable) event.preventDefault();
        updateRegionPreview();
        return;
      }
      lastPointer = { x: event.clientX, y: event.clientY };
      refreshHover();
    };
    const onPointerUp = (event) => {
      if (!armed) return;
      suppress(event);
      if (event.button !== 0 && event.pointerType !== "touch") return;
      if (mode === "region") {
        const finished = drag;
        drag = null;
        overlay.hideHover();
        if (finished !== null) {
          const rect = rectFromPoints(finished.start, pointerPoint(event));
          if (rect.width >= 4 && rect.height >= 4) emitRegionPick(rect);
        }
        return;
      }
      lastPointer = { x: event.clientX, y: event.clientY };
      const element = hitTest(event.clientX, event.clientY, overlay.host);
      if (element !== null) emitElementPick(element);
      refreshHover();
    };
    const onPointerCancel = () => {
      if (!armed) return;
      drag = null;
      overlay.hideHover();
    };
    const onSuppressOnly = (event) => {
      if (armed) suppress(event);
    };
    const onKeyDown = (event) => {
      if (!armed || event.key !== "Escape") return;
      suppress(event);
      stop(true);
    };
    const onScrollOrResize = () => {
      if (!armed) return;
      if (mode === "region") {
        if (drag !== null) updateRegionPreview();
        return;
      }
      refreshHover();
    };
    const onBlur = () => {
      drag = null;
      lastPointer = null;
      if (armed) overlay.hideHover();
    };
    function addDisposer(dispose) {
      disposers.push(dispose);
    }
    function listen(type, handler, options) {
      window.addEventListener(type, handler, options);
      addDisposer(() => window.removeEventListener(type, handler, options));
    }
    listen("pointerdown", onPointerDown, { capture: true, passive: false });
    listen("pointermove", onPointerMove, { capture: true, passive: false });
    listen("pointerup", onPointerUp, { capture: true, passive: false });
    listen("pointercancel", onPointerCancel, { capture: true, passive: false });
    listen("mousedown", onSuppressOnly, { capture: true, passive: false });
    listen("mouseup", onSuppressOnly, { capture: true, passive: false });
    listen("click", onSuppressOnly, { capture: true, passive: false });
    listen("auxclick", onSuppressOnly, { capture: true, passive: false });
    listen("dblclick", onSuppressOnly, { capture: true, passive: false });
    listen("contextmenu", onSuppressOnly, { capture: true, passive: false });
    listen("submit", onSuppressOnly, { capture: true, passive: false });
    listen("keydown", onKeyDown, { capture: true, passive: false });
    listen("scroll", onScrollOrResize, { capture: true, passive: true });
    listen("resize", onScrollOrResize, { capture: true, passive: true });
    listen("blur", onBlur, { capture: true });
    function setMarks(value) {
      overlay.setMarks(sanitizeMarks(value));
    }
    function clearMarks() {
      overlay.clearMarks();
    }
    function drain() {
      const payload = JSON.stringify(queue);
      queue.length = 0;
      return payload;
    }
    function cleanup() {
      for (const dispose of disposers.splice(0)) dispose();
      pauseForCapture();
      overlay.dispose();
      queue.length = 0;
      if (globalScope[AGENT_GLOBAL] === api) delete globalScope[AGENT_GLOBAL];
    }
    const api = {
      version: PROTOCOL_VERSION,
      arm,
      disarm,
      isArmed: () => armed,
      setMarks,
      clearMarks,
      drain,
      dispose: cleanup
    };
    globalScope[AGENT_GLOBAL] = api;
    return api;
  }

  // src/page-agent/index.ts
  installAgent();
})();
