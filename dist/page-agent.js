"use strict";
(() => {
  // src/shared/contract.ts
  var PROTOCOL_VERSION = 1;
  var AGENT_API_VERSION = 3;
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
    maxQueuedEvents: 32,
    maxDrainLength: 512e3,
    maxSnapshotElements: 80,
    maxSnapshotTextLength: 4e3,
    maxSnapshotLabelLength: 160,
    maxTypeTextLength: 4e3,
    maxScrollAmount: 5e3,
    maxBridgeBodyBytes: 1048576,
    maxPendingBridgeCommands: 8,
    maxAgentRunLength: 131072,
    maxAgentResultLength: 1048576,
    maxFeedbackPromptLength: 2e3,
    maxVisualMarks: 24,
    maxStrokePoints: 400,
    maxVisualTextLength: 120
  };
  var STYLE_ALLOWLIST = [
    "color",
    "background-color",
    "display",
    "position",
    "width",
    "height",
    "margin",
    "padding",
    "border",
    "border-radius",
    "font-family",
    "font-size",
    "font-weight",
    "line-height",
    "opacity",
    "z-index"
  ];

  // src/page-agent/overlay.ts
  var SVG_NS = ["http", "://www.w3.org/2000/svg"].join("");
  var FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  var ACCENT = "#2563eb";
  var ACCENT_LIGHT = "#60a5fa";
  var ACCENT_SOFT = "rgba(37, 99, 235, 0.12)";
  var ACCENT_FAINT = "rgba(37, 99, 235, 0.06)";
  var INK = "#111827";
  function marksSignatureOf(marks) {
    return marks.map(
      (mark) => [
        mark.order,
        mark.scope,
        mark.rect.x,
        mark.rect.y,
        mark.rect.width,
        mark.rect.height,
        mark.comment ?? ""
      ].join(":")
    ).join("|");
  }
  function makeDiv(document2) {
    return document2.createElement("div");
  }
  function addSvg(document2, parent, tag, attributes) {
    const element = document2.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    parent.appendChild(element);
    return element;
  }
  function wrapLabel(text) {
    const words = text.split(/\s+/).filter((word) => word !== "");
    if (words.length === 0) return [];
    const lines = [];
    let current = "";
    for (const word of words) {
      const candidate = current === "" ? word : `${current} ${word}`;
      if (candidate.length <= 32 || current === "") {
        if (word.length > 32 && current === "") {
          for (let index = 0; index < word.length && lines.length < 4; index += 32) {
            lines.push(word.slice(index, index + 32));
          }
          continue;
        }
        current = candidate;
        continue;
      }
      lines.push(current);
      current = word;
      if (lines.length >= 4) break;
    }
    if (current !== "" && lines.length < 4) lines.push(current);
    return lines.slice(0, 4);
  }
  var Overlay = class {
    host;
    onCommentCommit;
    visualLayer;
    marksLayer;
    shieldLayer;
    shields = [];
    highlight;
    badge;
    hoverLayer;
    textInput = null;
    marks = [];
    knownOrders = /* @__PURE__ */ new Set();
    editingOrder = null;
    editDraft = "";
    editingTextarea = null;
    editButtons = /* @__PURE__ */ new Map();
    commentUiElements = [];
    marksSignature = "";
    constructor(document2, callbacks = {}) {
      this.onCommentCommit = callbacks.onCommentCommit;
      this.host = makeDiv(document2);
      this.host.setAttribute("data-dsh-browser-annotator", "");
      this.host.setAttribute("data-mark-count", "0");
      this.host.setAttribute("data-visual-count", "0");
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
      this.visualLayer = document2.createElementNS(SVG_NS, "svg");
      this.visualLayer.setAttribute("aria-hidden", "true");
      this.visualLayer.style.position = "absolute";
      this.visualLayer.style.top = "0";
      this.visualLayer.style.left = "0";
      this.visualLayer.style.width = "1px";
      this.visualLayer.style.height = "1px";
      this.visualLayer.style.overflow = "visible";
      this.visualLayer.style.pointerEvents = "none";
      this.marksLayer = makeDiv(document2);
      this.marksLayer.style.position = "absolute";
      this.marksLayer.style.top = "0";
      this.marksLayer.style.left = "0";
      this.marksLayer.style.width = "0";
      this.marksLayer.style.height = "0";
      this.marksLayer.style.pointerEvents = "none";
      this.hoverLayer = makeDiv(document2);
      this.hoverLayer.style.position = "fixed";
      this.hoverLayer.style.top = "0";
      this.hoverLayer.style.left = "0";
      this.hoverLayer.style.width = "100vw";
      this.hoverLayer.style.height = "100vh";
      this.hoverLayer.style.pointerEvents = "none";
      this.shieldLayer = makeDiv(document2);
      this.shieldLayer.style.position = "fixed";
      this.shieldLayer.style.top = "0";
      this.shieldLayer.style.left = "0";
      this.shieldLayer.style.width = "0";
      this.shieldLayer.style.height = "0";
      this.shieldLayer.style.pointerEvents = "none";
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
      this.hoverLayer.append(this.shieldLayer, this.highlight, this.badge);
      shadow.append(this.visualLayer, this.marksLayer, this.hoverLayer);
      (document2.documentElement ?? document2.body).appendChild(this.host);
    }
    setMode(mode) {
      this.hideHover();
      if (mode === null) this.setShields([]);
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
    setShields(rects) {
      this.shieldLayer.replaceChildren();
      this.shields.length = 0;
      for (const rect of rects) {
        if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) continue;
        if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height)) continue;
        if (rect.width <= 0 || rect.height <= 0) continue;
        const shield = makeDiv(this.host.ownerDocument);
        shield.style.position = "fixed";
        shield.style.left = `${rect.x}px`;
        shield.style.top = `${rect.y}px`;
        shield.style.width = `${rect.width}px`;
        shield.style.height = `${rect.height}px`;
        shield.style.background = "transparent";
        shield.style.pointerEvents = "auto";
        shield.style.cursor = "crosshair";
        this.shieldLayer.appendChild(shield);
        this.shields.push(shield);
      }
    }
    setShieldsInteractive(interactive) {
      for (const shield of this.shields) shield.style.pointerEvents = interactive ? "auto" : "none";
    }
    setMarks(marks) {
      const normalized = [];
      for (const mark of marks) {
        if (!Number.isFinite(mark.order) || !Number.isFinite(mark.rect.width) || !Number.isFinite(mark.rect.height)) continue;
        if (!Number.isFinite(mark.rect.x) || !Number.isFinite(mark.rect.y)) continue;
        if (mark.rect.width < 0 || mark.rect.height < 0) continue;
        normalized.push({
          ...mark,
          comment: typeof mark.comment === "string" ? mark.comment.slice(0, LIMITS.maxCommentLength) : ""
        });
      }
      const signature = marksSignatureOf(normalized);
      if (signature === this.marksSignature) return;
      const nextOrders = new Set(normalized.map((mark) => mark.order));
      const newOrders = normalized.filter((mark) => !this.knownOrders.has(mark.order));
      if (this.editingOrder !== null && !nextOrders.has(this.editingOrder)) {
        this.editingOrder = null;
        this.editDraft = "";
      }
      this.marks = normalized;
      this.knownOrders = nextOrders;
      this.marksSignature = signature;
      if (this.editingOrder === null && newOrders.length > 0) {
        const next = newOrders[newOrders.length - 1];
        this.editingOrder = next.order;
        this.editDraft = next.comment ?? "";
      }
      this.renderMarks();
    }
    commentAnchor(mark) {
      const gap = 8;
      const width = 248;
      const scrollX = Number.isFinite(window.scrollX) ? window.scrollX : 0;
      const viewWidth = Number.isFinite(window.innerWidth) ? window.innerWidth : 1024;
      const viewportLeft = scrollX;
      const viewportRight = scrollX + viewWidth;
      const right = mark.rect.x + mark.rect.width + gap;
      if (right + width <= viewportRight - 8) return { left: right, top: mark.rect.y };
      const leftCandidate = mark.rect.x - gap - width;
      if (leftCandidate >= viewportLeft + 8) return { left: leftCandidate, top: mark.rect.y };
      return {
        left: Math.max(viewportLeft + 8, Math.min(mark.rect.x, viewportRight - width - 8)),
        top: mark.rect.y + mark.rect.height + gap
      };
    }
    renderCommentUi(mark) {
      const document2 = this.host.ownerDocument;
      const anchor = this.commentAnchor(mark);
      const wrap = makeDiv(document2);
      wrap.style.position = "absolute";
      wrap.style.left = `${anchor.left}px`;
      wrap.style.top = `${anchor.top}px`;
      if (this.editingOrder === mark.order || (mark.comment ?? "") !== "") wrap.style.width = "248px";
      wrap.style.display = "flex";
      wrap.style.alignItems = "flex-start";
      wrap.style.gap = "4px";
      wrap.style.pointerEvents = "auto";
      wrap.style.fontFamily = FONT_FAMILY;
      wrap.style.zIndex = "1";
      if (this.editingOrder === mark.order) {
        const editor = makeDiv(document2);
        editor.style.display = "flex";
        editor.style.alignItems = "flex-start";
        editor.style.gap = "4px";
        editor.style.width = "248px";
        editor.style.boxSizing = "border-box";
        editor.style.padding = "6px";
        editor.style.border = `1px solid ${ACCENT}`;
        editor.style.borderRadius = "10px";
        editor.style.backgroundColor = "#ffffff";
        editor.style.boxShadow = "0 6px 18px rgba(0, 0, 0, 0.25)";
        const textarea = document2.createElement("textarea");
        textarea.value = this.editDraft;
        textarea.rows = 2;
        textarea.maxLength = LIMITS.maxCommentLength;
        textarea.placeholder = "Tell the agent what to change";
        textarea.setAttribute("aria-label", `Comment for selection ${mark.order}`);
        textarea.style.flex = "1 1 auto";
        textarea.style.minWidth = "0";
        textarea.style.width = "100%";
        textarea.style.margin = "0";
        textarea.style.padding = "2px";
        textarea.style.border = "0";
        textarea.style.outline = "none";
        textarea.style.background = "transparent";
        textarea.style.color = INK;
        textarea.style.fontFamily = FONT_FAMILY;
        textarea.style.fontSize = "13px";
        textarea.style.lineHeight = "1.35";
        textarea.style.maxHeight = "120px";
        textarea.style.overflowY = "auto";
        textarea.style.boxSizing = "border-box";
        textarea.style.resize = "none";
        const autoSize = () => {
          textarea.style.height = "auto";
          if (textarea.scrollHeight > 0) textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
        };
        autoSize();
        textarea.addEventListener("input", () => {
          this.editDraft = textarea.value;
          autoSize();
        });
        textarea.addEventListener("keydown", (event) => {
          if (event.isComposing) return;
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            this.commitCommentEdit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.cancelCommentEdit();
          }
        });
        const save = document2.createElement("button");
        save.type = "button";
        save.setAttribute("aria-label", "Save comment");
        save.title = "Save comment";
        save.textContent = "\u2713";
        save.style.flex = "none";
        save.style.width = "26px";
        save.style.height = "26px";
        save.style.padding = "0";
        save.style.border = "0";
        save.style.borderRadius = "50%";
        save.style.background = ACCENT;
        save.style.color = "#ffffff";
        save.style.fontSize = "14px";
        save.style.lineHeight = "26px";
        save.style.cursor = "pointer";
        save.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.commitCommentEdit();
        });
        editor.append(textarea, save);
        wrap.appendChild(editor);
        this.editingTextarea = textarea;
      } else {
        const comment = mark.comment ?? "";
        if (comment !== "") {
          const chip = makeDiv(document2);
          chip.textContent = comment;
          chip.style.flex = "1 1 auto";
          chip.style.minWidth = "0";
          chip.style.maxHeight = "64px";
          chip.style.overflow = "hidden";
          chip.style.padding = "6px 8px";
          chip.style.borderRadius = "8px";
          chip.style.background = INK;
          chip.style.color = "#ffffff";
          chip.style.fontFamily = FONT_FAMILY;
          chip.style.fontSize = "12px";
          chip.style.lineHeight = "1.4";
          chip.style.whiteSpace = "pre-wrap";
          chip.style.wordBreak = "break-word";
          chip.style.pointerEvents = "none";
          chip.style.boxShadow = "0 2px 8px rgba(0, 0, 0, 0.25)";
          wrap.appendChild(chip);
        }
        const edit = document2.createElement("button");
        edit.type = "button";
        edit.setAttribute("aria-label", "Edit comment");
        edit.title = "Edit comment";
        edit.style.flex = "none";
        edit.style.width = "24px";
        edit.style.height = "24px";
        edit.style.padding = "0";
        edit.style.display = "inline-flex";
        edit.style.alignItems = "center";
        edit.style.justifyContent = "center";
        edit.style.border = `1px solid ${ACCENT}`;
        edit.style.borderRadius = "6px";
        edit.style.background = "#ffffff";
        edit.style.color = ACCENT;
        edit.style.cursor = "pointer";
        edit.style.boxShadow = "0 2px 6px rgba(0, 0, 0, 0.2)";
        const svg = document2.createElementNS(SVG_NS, "svg");
        svg.setAttribute("width", "13");
        svg.setAttribute("height", "13");
        svg.setAttribute("viewBox", "0 0 20 20");
        svg.setAttribute("fill", "none");
        svg.setAttribute("aria-hidden", "true");
        addSvg(document2, svg, "path", {
          d: "m13.6 3.7 2.7 2.7-8.8 8.8-3.5.9.9-3.5z",
          stroke: "currentColor",
          "stroke-width": "1.6",
          "stroke-linejoin": "round"
        });
        edit.appendChild(svg);
        edit.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.beginCommentEdit(mark.order);
        });
        this.editButtons.set(mark.order, edit);
        wrap.appendChild(edit);
      }
      this.commentUiElements.push(wrap);
      this.marksLayer.appendChild(wrap);
    }
    renderMarks() {
      const document2 = this.host.ownerDocument;
      this.marksLayer.replaceChildren();
      this.commentUiElements = [];
      this.editButtons.clear();
      this.editingTextarea = null;
      let count = 0;
      let commentCount = 0;
      for (const mark of this.marks) {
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
        if ((mark.comment ?? "") !== "") commentCount += 1;
        this.renderCommentUi(mark);
      }
      this.host.setAttribute("data-mark-count", String(count));
      this.host.setAttribute("data-comment-count", String(commentCount));
      this.host.setAttribute("data-comment-editing", this.editingOrder === null ? "" : String(this.editingOrder));
      const focused = this.editingTextarea;
      focused?.focus({ preventScroll: true });
    }
    beginCommentEdit(order) {
      const mark = this.marks.find((entry) => entry.order === order);
      if (mark === void 0) return;
      if (this.editingOrder !== null && this.editingOrder !== order) this.commitCommentEdit();
      this.editingOrder = order;
      this.editDraft = mark.comment ?? "";
      this.renderMarks();
    }
    commitCommentEdit() {
      if (this.editingOrder === null) return;
      const order = this.editingOrder;
      const comment = this.editDraft.trim().slice(0, LIMITS.maxCommentLength);
      this.editingOrder = null;
      this.editDraft = "";
      this.marks = this.marks.map((mark) => mark.order === order ? { ...mark, comment } : mark);
      this.marksSignature = marksSignatureOf(this.marks);
      this.renderMarks();
      this.onCommentCommit?.(order, comment);
      this.editButtons.get(order)?.focus({ preventScroll: true });
    }
    cancelCommentEdit() {
      if (this.editingOrder === null) return;
      const order = this.editingOrder;
      this.editingOrder = null;
      this.editDraft = "";
      this.renderMarks();
      this.editButtons.get(order)?.focus({ preventScroll: true });
    }
    isEditingComment() {
      return this.editingOrder !== null;
    }
    hasMarks() {
      return this.marks.length > 0;
    }
    isCommentUiPoint(clientX, clientY) {
      for (const element of this.commentUiElements) {
        const rect = element.getBoundingClientRect();
        if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) return true;
      }
      return false;
    }
    clearMarks() {
      this.setMarks([]);
    }
    setVisualMarks(marks) {
      const document2 = this.host.ownerDocument;
      this.visualLayer.replaceChildren();
      let count = 0;
      for (const mark of marks) {
        if (mark.kind === "stroke") {
          const points = mark.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
          if (points.length === 0) continue;
          const stable = points.length === 1 ? [points[0], { x: points[0].x + 0.1, y: points[0].y + 0.1 }] : points;
          const coordinates = stable.map((point) => `${point.x},${point.y}`).join(" ");
          addSvg(document2, this.visualLayer, "polyline", {
            points: coordinates,
            fill: "none",
            stroke: "#ffffff",
            "stroke-width": 6,
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            opacity: 0.85
          });
          addSvg(document2, this.visualLayer, "polyline", {
            points: coordinates,
            fill: "none",
            stroke: ACCENT,
            "stroke-width": 3,
            "stroke-linecap": "round",
            "stroke-linejoin": "round"
          });
        } else if (mark.kind === "rect") {
          const { rect } = mark;
          if (![rect.x, rect.y, rect.width, rect.height].every((value) => Number.isFinite(value))) continue;
          const x = Math.min(rect.x, rect.x + rect.width);
          const y = Math.min(rect.y, rect.y + rect.height);
          const width = Math.abs(rect.width);
          const height = Math.abs(rect.height);
          addSvg(document2, this.visualLayer, "rect", {
            x,
            y,
            width,
            height,
            rx: 4,
            fill: "none",
            stroke: "#ffffff",
            "stroke-width": 5,
            opacity: 0.85
          });
          addSvg(document2, this.visualLayer, "rect", {
            x,
            y,
            width,
            height,
            rx: 4,
            fill: ACCENT_SOFT,
            stroke: ACCENT,
            "stroke-width": 2.5
          });
        } else {
          const text = mark.text.trim();
          if (text === "" || !Number.isFinite(mark.x) || !Number.isFinite(mark.y)) continue;
          const lines = wrapLabel(text);
          if (lines.length === 0) continue;
          const width = Math.min(280, Math.max(48, Math.max(...lines.map((line) => line.length)) * 7.2 + 20));
          const height = lines.length * 17 + 12;
          addSvg(document2, this.visualLayer, "rect", {
            x: mark.x,
            y: mark.y,
            width,
            height,
            rx: 8,
            fill: INK,
            "fill-opacity": 0.95,
            stroke: ACCENT_LIGHT,
            "stroke-width": 1.5
          });
          const label = addSvg(document2, this.visualLayer, "text", {
            x: mark.x + 10,
            y: mark.y + 20,
            fill: "#ffffff",
            "font-family": FONT_FAMILY,
            "font-size": 13,
            "font-weight": 500
          });
          lines.forEach((line, index) => {
            if (index === 0) {
              label.textContent = line;
            } else {
              const span = addSvg(document2, label, "tspan", { x: mark.x + 10, dy: 17 });
              span.textContent = line;
            }
          });
        }
        count += 1;
      }
      this.host.setAttribute("data-visual-count", String(count));
    }
    openTextInput(clientX, clientY, maxLength) {
      this.closeTextInput();
      const document2 = this.host.ownerDocument;
      const input = document2.createElement("input");
      input.type = "text";
      input.maxLength = maxLength;
      input.setAttribute("aria-label", "Annotation text");
      input.placeholder = "Type a label and press Enter";
      input.style.position = "fixed";
      input.style.left = `${Math.min(Math.max(8, clientX), Math.max(8, window.innerWidth - 220))}px`;
      input.style.top = `${Math.min(Math.max(8, clientY + 10), Math.max(8, window.innerHeight - 42))}px`;
      input.style.width = "208px";
      input.style.height = "32px";
      input.style.padding = "0 10px";
      input.style.border = `1px solid ${ACCENT_LIGHT}`;
      input.style.borderRadius = "8px";
      input.style.background = INK;
      input.style.color = "#ffffff";
      input.style.fontFamily = FONT_FAMILY;
      input.style.fontSize = "13px";
      input.style.lineHeight = "30px";
      input.style.boxShadow = "0 6px 18px rgba(0, 0, 0, 0.35)";
      input.style.outline = "none";
      input.style.pointerEvents = "auto";
      this.hoverLayer.appendChild(input);
      this.textInput = input;
      input.focus({ preventScroll: true });
      return input;
    }
    closeTextInput() {
      if (this.textInput === null) return;
      this.textInput.remove();
      this.textInput = null;
    }
    dispose() {
      this.closeTextInput();
      this.host.remove();
    }
  };

  // src/shared/redact.ts
  var SECRET_PATTERNS = [
    /\b(?:sk|rk|pk)[_-](?:live[_-]|test[_-]|prod[_-])?[A-Za-z0-9_-]{8,}\b/g,
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    /\bAKIA[0-9A-Z]{16}\b/g,
    /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    /\bBearer\s+[A-Za-z0-9._~+_/-]{12,}=*/gi,
    /\b(?:api[\s_-]?key|apikey|access[\s_-]?token|auth[\s_-]?token|refresh[\s_-]?token|client[\s_-]?secret|secret[\s_-]?key|password|passwd|token|secret)\s*[:=]\s*["']?(?=[A-Za-z0-9._~+_/-]{8,})(?=[A-Za-z0-9._~+_/-]*[0-9._~+_/-])[A-Za-z0-9._~+_/-]{8,}["']?/gi
  ];
  function redactSecrets(value) {
    let text = value;
    for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, "[redacted]");
    return text;
  }

  // src/page-agent/locator.ts
  var SHORT_TEXT_LIMIT = 80;
  var GENERATED_PREFIX = /^(?:ember|react|radix|headlessui|mui|chakra|rc|ng|vue|svelte|sc|css|jsx|emotion|styled|tw)[-_]/i;
  var NAME_FROM_CONTENT_ROLES = /* @__PURE__ */ new Set([
    "button",
    "link",
    "heading",
    "checkbox",
    "radio",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "option",
    "switch",
    "tab",
    "treeitem",
    "cell",
    "gridcell",
    "columnheader",
    "rowheader",
    "tooltip"
  ]);
  var ROLE_PEER_SELECTOR = [
    "[role]",
    "button",
    "a[href]",
    "area[href]",
    "input",
    "textarea",
    "select",
    "img",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "summary",
    "nav",
    "main",
    "header",
    "footer",
    "form"
  ].join(", ");
  var SKIP_TEXT_SELECTOR = 'script, style, noscript, template, textarea, select, option, [aria-hidden="true"], [hidden], [inert]';
  function hasHiddenAttribute(element) {
    if (element.hasAttribute("hidden") || element.hasAttribute("inert")) return true;
    return (element.getAttribute("aria-hidden") ?? "").toLowerCase() === "true";
  }
  function isElementHidden(element) {
    let current = element;
    while (current !== null) {
      if (hasHiddenAttribute(current)) return true;
      const check = current.checkVisibility;
      if (typeof check === "function") {
        try {
          if (check.call(current, { checkOpacity: true, checkVisibilityCSS: true })) return false;
        } catch {
        }
        try {
          const style2 = window.getComputedStyle(current);
          if (style2.display === "contents") {
            if (style2.opacity === "0" || style2.visibility === "hidden" || style2.visibility === "collapse") return true;
            current = current.parentElement;
            continue;
          }
          return true;
        } catch {
          return false;
        }
      }
      let style;
      try {
        style = window.getComputedStyle(current);
      } catch {
        return false;
      }
      if (style.display === "contents") {
        if (style.opacity === "0" || style.visibility === "hidden" || style.visibility === "collapse") return true;
        current = current.parentElement;
        continue;
      }
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return true;
      if (style.opacity === "0") return true;
      return false;
    }
    return false;
  }
  function normalizeText(value) {
    return value.replace(/\s+/g, " ").trim();
  }
  function isStableId(value) {
    const id = value.trim();
    if (id === "" || id.length > 80) return false;
    if (id.includes(":")) return false;
    if (/^\d+$/.test(id)) return false;
    if (/^[0-9a-f]{8,}$/i.test(id)) return false;
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id)) return false;
    if (GENERATED_PREFIX.test(id) && /\d/.test(id)) return false;
    if (/^[a-z]+[-_]?\d{6,}$/i.test(id)) return false;
    return true;
  }
  function isHashedClass(value) {
    const name = value.trim();
    if (name === "" || name.length > 80) return true;
    if (name.includes(":")) return true;
    if (GENERATED_PREFIX.test(name)) return true;
    if (/^(?:is|has|js|state)-/i.test(name)) return true;
    if (/^[0-9a-f]{5,}$/i.test(name)) return true;
    if (/\d{4,}/.test(name)) return true;
    return false;
  }
  function stableClasses(element) {
    const classes = [];
    for (const raw of Array.from(element.classList)) {
      if (isHashedClass(raw)) continue;
      classes.push(raw);
      if (classes.length >= LIMITS.maxClasses) break;
    }
    return classes;
  }
  function scopeRoot(element) {
    const root = element.getRootNode();
    return root instanceof ShadowRoot ? root : document;
  }
  function cssString(value) {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ").replace(/\r/g, "\\d ");
  }
  function uniqueInRoot(root, selector) {
    try {
      return root.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  }
  function resolveById(root, id) {
    return root.getElementById(id);
  }
  function labelText(element) {
    const withLabels = element;
    const labels = withLabels.labels;
    if (labels === null || labels === void 0) return "";
    return normalizeText(Array.from(labels, (label) => label.textContent ?? "").join(" "));
  }
  function ariaLabelledByText(element) {
    const value = element.getAttribute("aria-labelledby")?.trim() ?? "";
    if (value === "") return "";
    const root = scopeRoot(element);
    const pieces = [];
    for (const id of value.split(/\s+/)) {
      const referenced = resolveById(root, id);
      if (referenced === null) continue;
      const text = normalizeText(referenced.textContent ?? "");
      if (text !== "") pieces.push(text);
    }
    return pieces.join(" ");
  }
  function computedRole(element) {
    const explicit = element.getAttribute("role")?.trim().split(/\s+/)[0]?.toLowerCase();
    if (explicit !== void 0 && explicit !== "") return explicit;
    const tag = element.tagName.toLowerCase();
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "a" || tag === "area") return element.hasAttribute("href") ? "link" : null;
    if (tag === "textarea") return "textbox";
    if (tag === "select") return "combobox";
    if (tag === "img") return "img";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "ul" || tag === "ol") return "list";
    if (tag === "li") return "listitem";
    if (tag === "table") return "table";
    if (tag === "nav") return "navigation";
    if (tag === "main") return "main";
    if (tag === "header") return "banner";
    if (tag === "footer") return "contentinfo";
    if (tag === "form") return "form";
    if (tag === "input") {
      const type = (element.getAttribute("type") ?? "text").toLowerCase();
      if (type === "hidden") return null;
      if (type === "button" || type === "submit" || type === "reset" || type === "image") return "button";
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "range") return "slider";
      if (type === "number") return "spinbutton";
      if (type === "search") return "searchbox";
      return "textbox";
    }
    return null;
  }
  function supportsNameFromContent(element) {
    const role = computedRole(element);
    return role !== null && NAME_FROM_CONTENT_ROLES.has(role);
  }
  function textNodeVisible(node, range) {
    try {
      range.selectNodeContents(node);
      return range.getClientRects().length > 0;
    } catch {
      return false;
    }
  }
  function visibleText(element, maxLength = LIMITS.maxTextLength) {
    if (maxLength <= 0) return "";
    const parts = [];
    let total = 0;
    const range = document.createRange();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
      acceptNode(node2) {
        const parent = node2.parentElement;
        if (parent === null || parent.closest(SKIP_TEXT_SELECTOR) !== null) return NodeFilter.FILTER_REJECT;
        if (isElementHidden(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node = walker.nextNode();
    while (node !== null && total < maxLength) {
      const textNode = node;
      if (textNodeVisible(textNode, range)) {
        const text = redactSecrets(normalizeText(textNode.data));
        if (text !== "") {
          const separator = parts.length === 0 ? "" : " ";
          const room = maxLength - total - separator.length;
          if (room <= 0) break;
          const piece = text.length > room ? text.slice(0, room) : text;
          parts.push(piece);
          total += separator.length + piece.length;
          if (piece.length < text.length) break;
        }
      }
      node = walker.nextNode();
    }
    return redactSecrets(parts.join(" "));
  }
  function accessibleNameRaw(element) {
    const ariaLabel = normalizeText(element.getAttribute("aria-label") ?? "");
    if (ariaLabel !== "") return ariaLabel.slice(0, LIMITS.maxTextLength);
    const labelledBy = ariaLabelledByText(element);
    if (labelledBy !== "") return labelledBy.slice(0, LIMITS.maxTextLength);
    const labels = labelText(element);
    if (labels !== "") return labels.slice(0, LIMITS.maxTextLength);
    const tag = element.tagName.toLowerCase();
    if (tag === "img" || tag === "area" || tag === "input" && (element.getAttribute("type") ?? "").toLowerCase() === "image") {
      const alt = normalizeText(element.getAttribute("alt") ?? "");
      if (alt !== "") return alt.slice(0, LIMITS.maxTextLength);
    }
    if (tag === "input" || tag === "textarea") {
      const placeholder = normalizeText(element.getAttribute("placeholder") ?? "");
      if (placeholder !== "") return placeholder.slice(0, LIMITS.maxTextLength);
    }
    const title = normalizeText(element.getAttribute("title") ?? "");
    if (title !== "") return title.slice(0, LIMITS.maxTextLength);
    if (supportsNameFromContent(element)) {
      return visibleText(element, LIMITS.maxTextLength);
    }
    return "";
  }
  function accessibleName(element) {
    return redactSecrets(accessibleNameRaw(element)).slice(0, LIMITS.maxTextLength);
  }
  function rolePeers(element, role) {
    const root = scopeRoot(element);
    const possible = Array.from(root.querySelectorAll(ROLE_PEER_SELECTOR));
    return possible.filter((candidate) => computedRole(candidate) === role && accessibleName(candidate) === accessibleName(element));
  }
  function textPeers(element, text) {
    const root = scopeRoot(element);
    const tag = element.tagName.toLowerCase();
    let peers;
    try {
      peers = Array.from(root.querySelectorAll(tag));
    } catch {
      return [];
    }
    return peers.filter((candidate) => visibleText(candidate, SHORT_TEXT_LIMIT + 1) === text);
  }
  function testAttributeCandidate(element, root) {
    for (const attribute of ["data-testid", "data-test", "data-qa"]) {
      if (!element.hasAttribute(attribute)) continue;
      const value = (element.getAttribute(attribute) ?? "").trim();
      if (value === "" || value.length > LIMITS.maxLocatorValueLength) continue;
      const selector = `[${attribute}="${cssString(value)}"]`;
      return { kind: "testid", value, unique: uniqueInRoot(root, selector) };
    }
    return null;
  }
  function idCandidate(element, root) {
    const id = element.getAttribute("id")?.trim() ?? "";
    if (!isStableId(id) || id.length > LIMITS.maxLocatorValueLength) return null;
    const selector = `#${CSS.escape(id)}`;
    if (!uniqueInRoot(root, selector)) return null;
    return { kind: "id", value: id, unique: true };
  }
  function roleCandidate(element) {
    const role = computedRole(element);
    if (role === null) return null;
    const name = accessibleName(element);
    if (name === "") return null;
    if (rolePeers(element, role).length !== 1) return null;
    const value = `${role} "${name}"`.slice(0, LIMITS.maxLocatorValueLength);
    return { kind: "role", value, unique: true };
  }
  function textCandidate(element) {
    const text = visibleText(element, SHORT_TEXT_LIMIT + 1);
    if (text === "" || text.length > SHORT_TEXT_LIMIT) return null;
    if (textPeers(element, text).length !== 1) return null;
    return { kind: "text", value: text, unique: true };
  }
  function stableClassSelector(element) {
    const tag = element.tagName.toLowerCase();
    const classes = stableClasses(element).slice(0, 3);
    if (classes.length === 0) return tag;
    return `${tag}${classes.map((name) => `.${CSS.escape(name)}`).join("")}`;
  }
  function structuralCssPath(element, root, includeClasses) {
    const segments = [];
    let current = element;
    for (let depth = 0; current !== null && depth < 8; depth += 1) {
      const node = current;
      const id = node.getAttribute("id")?.trim() ?? "";
      const idSelector = isStableId(id) ? `#${CSS.escape(id)}` : "";
      if (idSelector !== "" && uniqueInRoot(root, idSelector)) {
        segments.unshift(idSelector);
        break;
      }
      let segment = includeClasses ? stableClassSelector(node) : node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (parent !== null) {
        const sameTag = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
        if (sameTag.length > 1) {
          segment += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
        }
      }
      segments.unshift(segment);
      if (node === document.body) break;
      if (root instanceof ShadowRoot && parent === null) break;
      current = parent;
    }
    return segments.join(" > ");
  }
  function boundedCssPath(element, root) {
    const detailed = structuralCssPath(element, root, true);
    if (detailed !== "" && detailed.length <= LIMITS.maxLocatorValueLength) return detailed;
    const tagOnly = structuralCssPath(element, root, false);
    if (tagOnly !== "" && tagOnly.length <= LIMITS.maxLocatorValueLength) return tagOnly;
    const tag = element.tagName.toLowerCase();
    return tag !== "" && tag.length <= LIMITS.maxLocatorValueLength ? tag : "*";
  }
  function cssCandidate(element, root) {
    const tag = element.tagName.toLowerCase();
    const id = element.getAttribute("id")?.trim() ?? "";
    const idSelector = isStableId(id) ? `#${CSS.escape(id)}` : "";
    if (idSelector !== "" && uniqueInRoot(root, idSelector)) {
      return { kind: "css", value: idSelector, unique: true };
    }
    const classSelector = stableClassSelector(element);
    if (classSelector !== tag && uniqueInRoot(root, classSelector)) {
      return { kind: "css", value: classSelector, unique: true };
    }
    const path = boundedCssPath(element, root);
    return { kind: "css", value: path, unique: uniqueInRoot(root, path) };
  }
  function candidateLocators(element) {
    const root = scopeRoot(element);
    const candidates = [];
    const test = testAttributeCandidate(element, root);
    if (test !== null) candidates.push(test);
    const id = idCandidate(element, root);
    if (id !== null) candidates.push(id);
    const role = roleCandidate(element);
    if (role !== null) candidates.push(role);
    const text = textCandidate(element);
    if (text !== null) candidates.push(text);
    const css = cssCandidate(element, root);
    candidates.push(css);
    return candidates.slice(0, LIMITS.maxLocators).map((candidate) => ({ ...candidate, value: redactSecrets(candidate.value) }));
  }

  // src/page-agent/snapshot.ts
  var SKIP_TAGS = /* @__PURE__ */ new Set([
    "script",
    "style",
    "noscript",
    "template",
    "link",
    "meta",
    "base",
    "svg",
    "canvas"
  ]);
  var VOID_TAGS = /* @__PURE__ */ new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr"
  ]);
  var SELF_CONTAINED_TAGS = /* @__PURE__ */ new Set(["input", "textarea", "select"]);
  var ATTRIBUTE_ALLOWLIST = [
    "id",
    "class",
    "role",
    "aria-label",
    "aria-labelledby",
    "title",
    "name",
    "type",
    "placeholder",
    "alt",
    "for",
    "data-testid",
    "data-test",
    "data-qa"
  ];
  var MAX_ATTRIBUTE_LENGTH = 160;
  var MAX_SERIALIZER_DEPTH = 12;
  function escapeText(value) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escapeAttribute(value) {
    return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function append(state, text) {
    if (text === "" || state.length >= state.limit) return false;
    const room = state.limit - state.length;
    if (text.length > room) {
      state.pieces.push(text.slice(0, room));
      state.length = state.limit;
      return false;
    }
    state.pieces.push(text);
    state.length += text.length;
    return true;
  }
  function safeTag(element) {
    const tag = element.tagName.toLowerCase();
    if (!/^[a-z][a-z0-9-]*$/.test(tag)) return null;
    if (SKIP_TAGS.has(tag)) return null;
    if (tag === "input" && (element.getAttribute("type") ?? "").toLowerCase() === "hidden") return null;
    return tag;
  }
  function safeAttributeValue(name, element) {
    if (name === "class") {
      const classes = stableClasses(element);
      return classes.length === 0 ? null : redactSecrets(classes.join(" "));
    }
    if (name === "id") {
      const id = element.getAttribute("id")?.trim() ?? "";
      return id !== "" && isStableId(id) ? redactSecrets(id) : null;
    }
    const value = element.getAttribute(name);
    if (value === null) return null;
    const normalized = normalizeText(value);
    if (normalized === "") return null;
    return redactSecrets(normalized).slice(0, MAX_ATTRIBUTE_LENGTH);
  }
  function serializeElement(element, state, depth) {
    if (state.length >= state.limit || depth > MAX_SERIALIZER_DEPTH) return;
    if (isElementHidden(element)) return;
    const tag = safeTag(element);
    if (tag === null) return;
    let opening = `<${tag}`;
    for (const attribute of ATTRIBUTE_ALLOWLIST) {
      if (!element.hasAttribute(attribute)) continue;
      const value = safeAttributeValue(attribute, element);
      if (value === null) continue;
      opening += ` ${attribute}="${escapeAttribute(value)}"`;
    }
    opening += ">";
    if (!append(state, opening)) return;
    if (SELF_CONTAINED_TAGS.has(tag)) {
      if (!VOID_TAGS.has(tag)) append(state, `</${tag}>`);
      return;
    }
    if (VOID_TAGS.has(tag)) return;
    for (const child of Array.from(element.childNodes)) {
      if (state.length >= state.limit) break;
      if (child.nodeType === Node.TEXT_NODE) {
        const text = redactSecrets(normalizeText(child.data));
        if (text !== "") append(state, escapeText(text));
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        serializeElement(child, state, depth + 1);
      }
    }
    append(state, `</${tag}>`);
  }
  function sanitizedDomExcerpt(element) {
    const state = { pieces: [], length: 0, limit: LIMITS.maxDomLength };
    serializeElement(element, state, 0);
    return state.pieces.join("");
  }
  function computedStyles(element) {
    const computed = window.getComputedStyle(element);
    const styles = {};
    let count = 0;
    for (const property of STYLE_ALLOWLIST) {
      if (count >= LIMITS.maxStyleEntries) break;
      const value = normalizeText(computed.getPropertyValue(property));
      if (value === "") continue;
      styles[property] = value.slice(0, LIMITS.maxStyleValueLength);
      count += 1;
    }
    return count === 0 ? void 0 : styles;
  }
  function hostDescriptor(host) {
    const tag = host.tagName.toLowerCase();
    const id = host.getAttribute("id")?.trim() ?? "";
    if (isStableId(id)) return redactSecrets(`${tag}#${id}`);
    const classes = stableClasses(host);
    return classes.length === 0 ? tag : redactSecrets(`${tag}.${classes[0]}`);
  }
  function shadowPathFor(element) {
    const path = [];
    let current = element;
    for (let depth = 0; current !== null && depth < LIMITS.maxShadowPathLength; depth += 1) {
      const root = current.getRootNode();
      if (!(root instanceof ShadowRoot)) break;
      path.unshift(hostDescriptor(root.host));
      current = root.host;
    }
    return path.length === 0 ? void 0 : path;
  }
  function labelFor(element, name) {
    const tag = element.tagName.toLowerCase();
    if (name !== "") return `${tag} "${name}"`.slice(0, LIMITS.maxLabelLength);
    const id = element.getAttribute("id")?.trim() ?? "";
    if (id !== "") return `${tag}#${id}`.slice(0, LIMITS.maxLabelLength);
    const classes = stableClasses(element);
    if (classes.length > 0) return `${tag}.${classes[0]}`.slice(0, LIMITS.maxLabelLength);
    return tag;
  }
  function labelForElement(element) {
    return redactSecrets(labelFor(element, accessibleName(element)));
  }
  function snapshotRect(element) {
    const rect = element.getBoundingClientRect();
    return {
      x: Number.isFinite(rect.x) ? rect.x : 0,
      y: Number.isFinite(rect.y) ? rect.y : 0,
      width: Math.max(0, Number.isFinite(rect.width) ? rect.width : 0),
      height: Math.max(0, Number.isFinite(rect.height) ? rect.height : 0)
    };
  }
  function elementDisabled(element) {
    const control = element;
    return control.disabled === true || (element.getAttribute("aria-disabled") ?? "").toLowerCase() === "true";
  }
  function safeRole(element) {
    const role = computedRole(element);
    if (role === null || role === "") return void 0;
    const value = redactSecrets(role).slice(0, LIMITS.maxRoleLength);
    return value === "" ? void 0 : value;
  }
  function snapshotElementSummary(element, ref) {
    const tag = element.tagName.toLowerCase();
    const role = safeRole(element);
    const name = redactSecrets(accessibleName(element)).slice(0, LIMITS.maxSnapshotLabelLength);
    const text = redactSecrets(visibleText(element, LIMITS.maxSnapshotLabelLength)).slice(0, LIMITS.maxSnapshotLabelLength);
    const summary = {
      ref,
      tag,
      rect: snapshotRect(element),
      disabled: elementDisabled(element)
    };
    if (role !== void 0) summary.role = role;
    if (name !== "") summary.name = name;
    if (text !== "") summary.text = text;
    return summary;
  }
  function snapshotPageText(maxLength) {
    if (maxLength <= 0) return "";
    const container = document.body ?? document.documentElement;
    if (container === null) return "";
    return visibleText(container, maxLength);
  }
  function describeElement(element) {
    const tag = element.tagName.toLowerCase();
    const name = accessibleName(element);
    const role = safeRole(element);
    const id = element.getAttribute("id")?.trim() ?? "";
    const classes = stableClasses(element);
    const text = visibleText(element, LIMITS.maxTextLength);
    const domExcerpt = sanitizedDomExcerpt(element);
    const styles = computedStyles(element);
    const locators = candidateLocators(element);
    const shadowPath = shadowPathFor(element);
    const metadata = { tag, locators };
    if (id !== "" && id.length <= LIMITS.maxIdLength) metadata.id = redactSecrets(id);
    if (classes.length > 0) {
      metadata.classes = classes.slice(0, LIMITS.maxClasses).map((value) => redactSecrets(value.slice(0, LIMITS.maxClassNameLength)));
    }
    if (role !== void 0) metadata.role = role;
    if (name !== "") metadata.name = name;
    if (text !== "") metadata.text = text;
    if (domExcerpt !== "") metadata.domExcerpt = domExcerpt;
    if (styles !== void 0) metadata.styles = styles;
    if (shadowPath !== void 0) metadata.shadowPath = shadowPath;
    return { element: metadata, label: redactSecrets(labelFor(element, name)) };
  }
  function intersects(rect, region) {
    if (rect.width <= 0 || rect.height <= 0) return false;
    return rect.right > region.x && rect.left < region.x + region.width && rect.bottom > region.y && rect.top < region.y + region.height;
  }
  var REGION_SKIP_SELECTOR = 'script, style, noscript, template, textarea, select, option, [aria-hidden="true"], [hidden], [inert]';
  function collectRegionText(region, maxLength) {
    if (maxLength <= 0) return "";
    const container = document.body ?? document.documentElement;
    if (container === null) return "";
    const parts = [];
    let total = 0;
    const range = document.createRange();
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node2) {
        const parent = node2.parentElement;
        if (parent === null || parent.closest(REGION_SKIP_SELECTOR) !== null) return NodeFilter.FILTER_REJECT;
        if (isElementHidden(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node = walker.nextNode();
    while (node !== null && total < maxLength) {
      const textNode = node;
      const text = redactSecrets(normalizeText(textNode.data));
      if (text !== "") {
        let hit = false;
        try {
          range.selectNodeContents(textNode);
          hit = Array.from(range.getClientRects()).some((rect) => intersects(rect, region));
        } catch {
          hit = false;
        }
        if (hit) {
          const separator = parts.length === 0 ? "" : " ";
          const room = maxLength - total - separator.length;
          if (room <= 0) break;
          const piece = text.length > room ? text.slice(0, room) : text;
          parts.push(piece);
          total += separator.length + piece.length;
          if (piece.length < text.length) break;
        }
      }
      node = walker.nextNode();
    }
    return redactSecrets(parts.join(" "));
  }
  function describeRegion(rect) {
    const text = collectRegionText(rect, LIMITS.maxRegionTextLength);
    return text === "" ? {} : { text };
  }

  // src/shared/tools.ts
  var PRESS_KEYS = [
    "Enter",
    "Escape",
    "Tab",
    "Backspace",
    "Delete",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Home",
    "End",
    "PageUp",
    "PageDown",
    "Space"
  ];
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function hasKeys(value, required, optional = []) {
    if (!isRecord(value)) return false;
    const allowed = /* @__PURE__ */ new Set([...required, ...optional]);
    return Object.keys(value).every((key) => allowed.has(key)) && required.every((key) => key in value);
  }
  function isText(value, max, allowEmpty = true) {
    return typeof value === "string" && value.length <= max && (allowEmpty || value.trim() !== "");
  }
  function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
  }
  function isIntegerInRange(value, min, max) {
    return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
  }
  function isRef(value) {
    return typeof value === "string" && /^e[1-9][0-9]*$/.test(value);
  }
  function isPressKey(value) {
    return typeof value === "string" && PRESS_KEYS.includes(value);
  }
  function isDirection(value) {
    return value === "up" || value === "down" || value === "left" || value === "right";
  }
  function parseRect(value) {
    if (!hasKeys(value, ["x", "y", "width", "height"])) return null;
    const { x, y, width, height } = value;
    if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(width) || !isFiniteNumber(height)) return null;
    if (width < 0 || height < 0) return null;
    return { x, y, width, height };
  }
  function parseSnapshotArgs(raw) {
    const includeText = raw.includeText === void 0 ? true : raw.includeText;
    const maxElements = raw.maxElements === void 0 ? 40 : raw.maxElements;
    const maxTextLength = raw.maxTextLength === void 0 ? 1500 : raw.maxTextLength;
    if (typeof includeText !== "boolean") return null;
    if (!isIntegerInRange(maxElements, 1, LIMITS.maxSnapshotElements)) return null;
    if (!isIntegerInRange(maxTextLength, 0, LIMITS.maxSnapshotTextLength)) return null;
    return { includeText, maxElements, maxTextLength };
  }
  function parseScrollArgs(raw) {
    const hasRef = raw.ref !== void 0;
    const hasDirection = raw.direction !== void 0;
    if (hasRef === hasDirection) return null;
    if (hasRef) {
      if (raw.amount !== void 0 || !isRef(raw.ref)) return null;
      return { ref: raw.ref };
    }
    if (!isDirection(raw.direction)) return null;
    const amount = raw.amount === void 0 ? 600 : raw.amount;
    if (!isIntegerInRange(amount, 1, LIMITS.maxScrollAmount)) return null;
    return { direction: raw.direction, amount };
  }
  function parseAgentRunCommand(raw) {
    if (!isRecord(raw) || typeof raw.action !== "string") return null;
    switch (raw.action) {
      case "snapshot": {
        if (!hasKeys(raw, ["action"], ["includeText", "maxElements", "maxTextLength"])) return null;
        const parsed = parseSnapshotArgs(raw);
        return parsed === null ? null : { action: "snapshot", ...parsed };
      }
      case "annotate_ref": {
        if (!hasKeys(raw, ["action", "ref"]) || !isRef(raw.ref)) return null;
        return { action: "annotate_ref", ref: raw.ref };
      }
      case "annotate_region": {
        if (!hasKeys(raw, ["action", "rect"])) return null;
        const rect = parseRect(raw.rect);
        return rect === null ? null : { action: "annotate_region", rect };
      }
      case "prepare_click":
      case "click_fallback":
      case "prepare_type": {
        if (!hasKeys(raw, ["action", "ref"]) || !isRef(raw.ref)) return null;
        return { action: raw.action, ref: raw.ref };
      }
      case "type_fallback": {
        if (!hasKeys(raw, ["action", "ref", "text"])) return null;
        if (!isRef(raw.ref) || !isText(raw.text, LIMITS.maxTypeTextLength, true)) return null;
        return { action: "type_fallback", ref: raw.ref, text: raw.text };
      }
      case "press_fallback": {
        if (!hasKeys(raw, ["action", "key"]) || !isPressKey(raw.key)) return null;
        return { action: "press_fallback", key: raw.key };
      }
      case "scroll": {
        if (!hasKeys(raw, ["action"], ["ref", "direction", "amount"])) return null;
        const parsed = parseScrollArgs(raw);
        return parsed === null ? null : { action: "scroll", ...parsed };
      }
      default:
        return null;
    }
  }

  // src/page-agent/tools.ts
  var CANDIDATE_SELECTOR = [
    "a[href]",
    "button",
    'input:not([type="hidden"]):not([type="password"]):not([type="file"])',
    "select",
    "textarea",
    "summary",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "nav",
    "main",
    "header",
    "footer",
    "form",
    "table",
    "img[alt]",
    '[contenteditable]:not([contenteditable="false"])',
    "[role]",
    "[aria-label]",
    "[data-testid]",
    "[data-test]",
    "[data-qa]"
  ].join(",");
  var TEXT_INPUT_TYPES = /* @__PURE__ */ new Set([
    "text",
    "search",
    "email",
    "url",
    "tel",
    "number",
    "date",
    "datetime-local",
    "month",
    "time",
    "week"
  ]);
  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }
  function scrollPoint() {
    return { x: finiteOr(window.scrollX, 0), y: finiteOr(window.scrollY, 0) };
  }
  function fail(code, message) {
    return { ok: false, error: { code, message } };
  }
  function isDisabled(element) {
    const control = element;
    return control.disabled === true || (element.getAttribute("aria-disabled") ?? "").toLowerCase() === "true";
  }
  function isTextTarget(element) {
    if (element instanceof HTMLTextAreaElement) return true;
    if (element instanceof HTMLInputElement) {
      const type = (element.getAttribute("type") ?? "text").toLowerCase();
      return TEXT_INPUT_TYPES.has(type);
    }
    return element instanceof HTMLElement && element.isContentEditable;
  }
  function typeError(element) {
    if (isDisabled(element)) return "target-disabled";
    if (!isTextTarget(element)) return "target-not-editable";
    if (element instanceof HTMLInputElement && element.readOnly) return "target-not-editable";
    if (element instanceof HTMLTextAreaElement && element.readOnly) return "target-not-editable";
    return null;
  }
  function scrollIntoViewSafely(element) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0 && rect.right <= Math.max(0, window.innerWidth) && rect.bottom <= Math.max(0, window.innerHeight)) {
      return;
    }
    try {
      element.scrollIntoView({ block: "center", inline: "center" });
    } catch {
      try {
        element.scrollIntoView();
      } catch {
      }
    }
  }
  function setNativeValue(element, value) {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (typeof setter === "function") setter.call(element, value);
    else element.value = value;
  }
  function dispatchInput(element, includeChange) {
    element.dispatchEvent(new Event("input", { bubbles: true }));
    if (includeChange) element.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function targetFor(element, ref) {
    return { ref, label: labelForElement(element) };
  }
  function clickElement(element) {
    const clickable = element;
    if (typeof clickable.click === "function") clickable.click();
    else element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }
  function verifyVisibleTarget(element, deps) {
    if (!element.isConnected) return fail("stale-ref", "That element is no longer on the page. Take a new snapshot.");
    if (isElementHidden(element)) return fail("invalid-target", "That element is no longer visible.");
    const rect = deps.toViewportRect(element.getBoundingClientRect());
    if (rect.width <= 0 || rect.height <= 0) return fail("invalid-target", "That element has no visible area.");
    return null;
  }
  function activeElementIs(element) {
    let active = document.activeElement;
    for (let depth = 0; active !== null && depth < 16; depth += 1) {
      const inner = active.shadowRoot?.activeElement ?? null;
      if (inner === null || inner === active) break;
      active = inner;
    }
    return active === element || active !== null && element.contains(active);
  }
  function createToolSurface(deps) {
    let refs = /* @__PURE__ */ new Map();
    function page() {
      return { ...deps.pageInfo(), scroll: scrollPoint() };
    }
    function lookup(ref) {
      return refs.get(ref) ?? null;
    }
    function stale() {
      return fail("stale-ref", "That element reference is no longer available. Take a new snapshot.");
    }
    function isCandidate(element) {
      if (element === deps.overlay.host || deps.overlay.host.contains(element)) return false;
      if (element.matches('input[type="password"], input[type="file"], input[type="hidden"]')) return false;
      let matches = false;
      try {
        matches = element.matches(CANDIDATE_SELECTOR);
      } catch {
        return false;
      }
      if (!matches) return false;
      const rect = deps.toViewportRect(element.getBoundingClientRect());
      return rect.width > 0 && rect.height > 0;
    }
    function collect(maxElements) {
      const collected = [];
      const stopAt = maxElements + 1;
      const visit = (element) => {
        if (collected.length >= stopAt) return true;
        if (element === deps.overlay.host || deps.overlay.host.contains(element)) return false;
        if (isElementHidden(element)) return false;
        if (isCandidate(element)) {
          collected.push(element);
          if (collected.length >= stopAt) return true;
        }
        for (const child of Array.from(element.children)) {
          if (visit(child)) return true;
        }
        if (element.shadowRoot !== null) {
          for (const child of Array.from(element.shadowRoot.children)) {
            if (visit(child)) return true;
          }
        }
        return false;
      };
      const root = document.documentElement ?? document.body;
      if (root !== null) visit(root);
      const truncated = collected.length > maxElements;
      return { elements: collected.slice(0, maxElements), truncated };
    }
    function snapshot(command) {
      refs = /* @__PURE__ */ new Map();
      const { elements: collected, truncated } = collect(command.maxElements);
      const elements = collected.map((element, index) => {
        const ref = `e${index + 1}`;
        refs.set(ref, element);
        return snapshotElementSummary(element, ref);
      });
      if (command.includeText) {
        return {
          ok: true,
          action: "snapshot",
          page: page(),
          text: snapshotPageText(command.maxTextLength),
          elements,
          elementsTruncated: truncated
        };
      }
      return { ok: true, action: "snapshot", page: page(), elements, elementsTruncated: truncated };
    }
    function annotateRef(command) {
      const element = lookup(command.ref);
      if (element === null) return stale();
      const visible = verifyVisibleTarget(element, deps);
      if (visible !== null) return visible;
      const rect = deps.toViewportRect(element.getBoundingClientRect());
      const captured = describeElement(element);
      const selection = {
        scope: "element",
        rect,
        documentRect: deps.toDocumentRect(rect),
        page: deps.pageInfo(),
        element: captured.element,
        label: captured.label
      };
      return { ok: true, action: "annotate_ref", selection };
    }
    function annotateRegion(command) {
      const selection = {
        scope: "region",
        rect: command.rect,
        documentRect: deps.toDocumentRect(command.rect),
        page: deps.pageInfo(),
        region: describeRegion(command.rect),
        label: `Region ${Math.round(command.rect.width)}x${Math.round(command.rect.height)}`
      };
      return { ok: true, action: "annotate_region", selection };
    }
    function prepareClick(command) {
      const element = lookup(command.ref);
      if (element === null) return stale();
      if (isDisabled(element)) return fail("target-disabled", "That control is disabled.");
      const visible = verifyVisibleTarget(element, deps);
      if (visible !== null) return visible;
      scrollIntoViewSafely(element);
      const afterScroll = verifyVisibleTarget(element, deps);
      if (afterScroll !== null) return afterScroll;
      const rect = deps.toViewportRect(element.getBoundingClientRect());
      return {
        ok: true,
        action: "prepare_click",
        target: targetFor(element, command.ref),
        center: {
          x: finiteOr(rect.x + rect.width / 2, 0),
          y: finiteOr(rect.y + rect.height / 2, 0)
        }
      };
    }
    function clickFallback(command) {
      const element = lookup(command.ref);
      if (element === null) return stale();
      if (isDisabled(element)) return fail("target-disabled", "That control is disabled.");
      const visible = verifyVisibleTarget(element, deps);
      if (visible !== null) return visible;
      scrollIntoViewSafely(element);
      const afterScroll = verifyVisibleTarget(element, deps);
      if (afterScroll !== null) return afterScroll;
      const target = targetFor(element, command.ref);
      clickElement(element);
      return { ok: true, action: "click_fallback", target };
    }
    function prepareType(command) {
      const element = lookup(command.ref);
      if (element === null) return stale();
      const code = typeError(element);
      if (code !== null) return fail(code, code === "target-disabled" ? "That control is disabled." : "That element cannot receive typed text.");
      const visible = verifyVisibleTarget(element, deps);
      if (visible !== null) return visible;
      scrollIntoViewSafely(element);
      const target = targetFor(element, command.ref);
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        element.focus();
        if (!activeElementIs(element)) return fail("invalid-target", "That element could not be focused for typing.");
        setNativeValue(element, "");
        dispatchInput(element, false);
      } else if (element instanceof HTMLElement) {
        element.focus();
        if (!activeElementIs(element)) return fail("invalid-target", "That element could not be focused for typing.");
        element.textContent = "";
        dispatchInput(element, false);
      }
      return { ok: true, action: "prepare_type", target };
    }
    function typeFallback(command) {
      const element = lookup(command.ref);
      if (element === null) return stale();
      const code = typeError(element);
      if (code !== null) return fail(code, code === "target-disabled" ? "That control is disabled." : "That element cannot receive typed text.");
      const visible = verifyVisibleTarget(element, deps);
      if (visible !== null) return visible;
      scrollIntoViewSafely(element);
      const target = targetFor(element, command.ref);
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        element.focus();
        if (!activeElementIs(element)) return fail("invalid-target", "That element could not be focused for typing.");
        setNativeValue(element, command.text);
        dispatchInput(element, true);
      } else if (element instanceof HTMLElement) {
        element.focus();
        if (!activeElementIs(element)) return fail("invalid-target", "That element could not be focused for typing.");
        element.textContent = command.text;
        dispatchInput(element, true);
      }
      return { ok: true, action: "type_fallback", target, length: command.text.length };
    }
    function pressFallback(command) {
      const active = document.activeElement;
      const target = active instanceof HTMLElement ? active : document.body ?? document.documentElement;
      if (target === null) return fail("invalid-target", "There is no element to receive the key.");
      const keydown = new KeyboardEvent("keydown", { key: command.key, bubbles: true, cancelable: true });
      const allowed = target.dispatchEvent(keydown);
      if (allowed && command.key === "Enter") {
        const multiline = target instanceof HTMLTextAreaElement || target instanceof HTMLElement && target.isContentEditable;
        if (!multiline) {
          const form = target.closest("form") ?? (target instanceof HTMLInputElement ? target.form : null);
          if (form !== null && typeof form.requestSubmit === "function") {
            try {
              form.requestSubmit();
            } catch {
            }
          }
        }
      }
      target.dispatchEvent(new KeyboardEvent("keyup", { key: command.key, bubbles: true, cancelable: true }));
      return { ok: true, action: "press_fallback", key: command.key };
    }
    function scroll(command) {
      if (command.ref !== void 0) {
        const element = lookup(command.ref);
        if (element === null) return stale();
        const visible = verifyVisibleTarget(element, deps);
        if (visible !== null) return visible;
        scrollIntoViewSafely(element);
        return { ok: true, action: "scroll", scroll: scrollPoint(), target: targetFor(element, command.ref) };
      }
      const amount = command.amount ?? 600;
      const direction = command.direction;
      if (direction === void 0) return fail("invalid-command", "A scroll direction or element reference is required.");
      const dx = direction === "left" ? -amount : direction === "right" ? amount : 0;
      const dy = direction === "up" ? -amount : direction === "down" ? amount : 0;
      window.scrollBy(dx, dy);
      return { ok: true, action: "scroll", scroll: scrollPoint() };
    }
    function run(command) {
      try {
        switch (command.action) {
          case "snapshot":
            return snapshot(command);
          case "annotate_ref":
            return annotateRef(command);
          case "annotate_region":
            return annotateRegion(command);
          case "prepare_click":
            return prepareClick(command);
          case "click_fallback":
            return clickFallback(command);
          case "prepare_type":
            return prepareType(command);
          case "type_fallback":
            return typeFallback(command);
          case "press_fallback":
            return pressFallback(command);
          case "scroll":
            return scroll(command);
        }
      } catch {
      }
      return fail("internal-error", "The page action could not be completed.");
    }
    return {
      run,
      clearRefs: () => {
        refs = /* @__PURE__ */ new Map();
      }
    };
  }

  // src/page-agent/pick.ts
  function finiteOr2(value, fallback) {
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
      x: finiteOr2(rect.x, 0),
      y: finiteOr2(rect.y, 0),
      width: Math.max(0, finiteOr2(rect.width, 0)),
      height: Math.max(0, finiteOr2(rect.height, 0))
    };
  }
  function toDocumentRect(rect) {
    return {
      x: rect.x + finiteOr2(window.scrollX, 0),
      y: rect.y + finiteOr2(window.scrollY, 0),
      width: rect.width,
      height: rect.height
    };
  }
  function toDocumentPoint(point) {
    return {
      x: point.x + finiteOr2(window.scrollX, 0),
      y: point.y + finiteOr2(window.scrollY, 0)
    };
  }
  function clampTextPosition(point) {
    const maxX = Math.max(0, finiteOr2(window.scrollX, 0) + window.innerWidth - 260);
    const maxY = Math.max(0, finiteOr2(window.scrollY, 0) + window.innerHeight - 48);
    return { x: Math.min(Math.max(0, point.x), maxX), y: Math.min(Math.max(0, point.y), maxY) };
  }
  function pageInfo() {
    return {
      url: window.location.href,
      title: redactSecrets(document.title).slice(0, LIMITS.maxPageTitleLength),
      viewport: {
        width: Math.max(1, finiteOr2(window.innerWidth, 1)),
        height: Math.max(1, finiteOr2(window.innerHeight, 1)),
        dpr: Math.max(0.1, finiteOr2(window.devicePixelRatio, 1))
      }
    };
  }
  function hitTest(x, y, overlay) {
    overlay.setShieldsInteractive(false);
    let element;
    try {
      element = document.elementFromPoint(x, y);
      while (element !== null && element.shadowRoot !== null) {
        const inner = element.shadowRoot.elementFromPoint(x, y);
        if (inner === null || inner === element) break;
        element = inner;
      }
    } finally {
      overlay.setShieldsInteractive(true);
    }
    if (element === null) return null;
    const closedHost = closedShadowHost(element);
    if (closedHost !== null) element = closedHost;
    if (element === overlay.host || overlay.host.contains(element)) return null;
    return element;
  }
  function closedShadowHost(element) {
    let current = element;
    for (let depth = 0; depth < 16; depth += 1) {
      const root = current.getRootNode();
      if (!(root instanceof ShadowRoot)) return null;
      if (root.mode === "closed") return root.host;
      current = root.host;
    }
    return null;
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
        },
        comment: typeof candidate.comment === "string" ? candidate.comment.slice(0, LIMITS.maxCommentLength) : ""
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
    const overlay = new Overlay(document, {
      onCommentCommit: (order, comment) => {
        emit({ v: PROTOCOL_VERSION, type: "comment", order, comment });
      }
    });
    const toolSurface = createToolSurface({ overlay, pageInfo, toViewportRect, toDocumentRect });
    const queue = [];
    const disposers = [];
    let armed = false;
    let feedbackOpen = false;
    let mode = null;
    let drag = null;
    let dragMoved = false;
    let visualDrag = null;
    let activeVisual = null;
    const visualMarks = [];
    let textEditing = null;
    let lastPointer = null;
    let hoverFrame = 0;
    let shieldFrame = 0;
    let hoveredElement = null;
    let hoveredLabel = "";
    let iframeObserver = null;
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
        x: clamp(finiteOr2(event.clientX, 0), 0, Math.max(0, window.innerWidth)),
        y: clamp(finiteOr2(event.clientY, 0), 0, Math.max(0, window.innerHeight))
      };
    }
    function documentPoint(event) {
      return toDocumentPoint(pointerPoint(event));
    }
    function visualLimitReached() {
      return visualMarks.length >= LIMITS.maxVisualMarks;
    }
    function emitVisualCap() {
      emit({ v: PROTOCOL_VERSION, type: "error", message: "Annotation limit reached." });
    }
    function emitVisualCount() {
      emit({ v: PROTOCOL_VERSION, type: "visual", count: visualMarks.length });
    }
    function renderVisuals() {
      overlay.setVisualMarks(activeVisual === null ? visualMarks : [...visualMarks, activeVisual]);
    }
    function finishTextEditing(state, commit) {
      if (state.closed) return;
      state.closed = true;
      if (textEditing === state) textEditing = null;
      const value = state.input.value.replace(/\s+/g, " ").trim().slice(0, LIMITS.maxVisualTextLength);
      overlay.closeTextInput();
      if (armed) overlay.setShieldsInteractive(true);
      if (!commit || value === "") return;
      if (visualLimitReached()) {
        emitVisualCap();
        return;
      }
      const position = clampTextPosition({ x: state.x, y: state.y });
      visualMarks.push({ kind: "text", x: position.x, y: position.y, text: value });
      emitVisualCount();
      renderVisuals();
    }
    function openTextEditor(event) {
      if (visualLimitReached()) {
        emitVisualCap();
        return;
      }
      const point = documentPoint(event);
      const input = overlay.openTextInput(event.clientX, event.clientY, LIMITS.maxVisualTextLength);
      const state = { input, x: point.x, y: point.y, closed: false };
      textEditing = state;
      overlay.setShieldsInteractive(false);
      input.addEventListener("blur", () => {
        if (textEditing === state) finishTextEditing(state, true);
      });
    }
    function resetHoverCache() {
      hoveredElement = null;
      hoveredLabel = "";
    }
    function cancelHoverFrame() {
      if (hoverFrame !== 0) {
        window.cancelAnimationFrame(hoverFrame);
        hoverFrame = 0;
      }
    }
    function hoverLabel(element) {
      if (element === hoveredElement) return hoveredLabel;
      hoveredElement = element;
      hoveredLabel = labelForElement(element);
      return hoveredLabel;
    }
    function refreshHover() {
      if (!armed) return;
      if (mode !== "element" || lastPointer === null || dragMoved) return;
      const element = hitTest(lastPointer.x, lastPointer.y, overlay);
      if (element === null) {
        overlay.hideHover();
        return;
      }
      overlay.showHover(toViewportRect(element.getBoundingClientRect()), hoverLabel(element));
    }
    function scheduleHover() {
      if (hoverFrame !== 0) return;
      hoverFrame = window.requestAnimationFrame(() => {
        hoverFrame = 0;
        refreshHover();
      });
    }
    function iframeRects() {
      const rects = [];
      for (const frame of Array.from(document.querySelectorAll("iframe, frame"))) {
        const rect = toViewportRect(frame.getBoundingClientRect());
        if (rect.width > 0 && rect.height > 0) rects.push(rect);
      }
      return rects;
    }
    function syncIframeShields() {
      if (!armed) {
        overlay.setShields([]);
        return;
      }
      overlay.setShields(iframeRects());
    }
    function scheduleShieldSync() {
      if (!armed || shieldFrame !== 0) return;
      shieldFrame = window.requestAnimationFrame(() => {
        shieldFrame = 0;
        if (armed) syncIframeShields();
      });
    }
    function stopShieldTracking() {
      if (iframeObserver !== null) {
        iframeObserver.disconnect();
        iframeObserver = null;
      }
      if (shieldFrame !== 0) {
        window.cancelAnimationFrame(shieldFrame);
        shieldFrame = 0;
      }
      overlay.setShields([]);
    }
    function startShieldTracking() {
      syncIframeShields();
      if (iframeObserver !== null || typeof MutationObserver === "undefined") return;
      const target = document.documentElement ?? document.body;
      if (target === null) return;
      iframeObserver = new MutationObserver(() => {
        if (armed) scheduleShieldSync();
      });
      iframeObserver.observe(target, { childList: true, subtree: true });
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
      if (textEditing !== null) finishTextEditing(textEditing, false);
      visualDrag = null;
      activeVisual = null;
      armed = false;
      mode = null;
      drag = null;
      dragMoved = false;
      lastPointer = null;
      cancelHoverFrame();
      resetHoverCache();
      stopShieldTracking();
      overlay.setMode(null);
      renderVisuals();
    }
    function stop(emitCancel) {
      if (!armed) return;
      pauseForCapture();
      if (emitCancel) emit({ v: PROTOCOL_VERSION, type: "cancel" });
    }
    function arm(nextMode) {
      if (nextMode !== "element" && nextMode !== "region" && nextMode !== "pen" && nextMode !== "rect" && nextMode !== "text") {
        return false;
      }
      if (textEditing !== null) finishTextEditing(textEditing, false);
      if (!armed) {
        for (let index = queue.length - 1; index >= 0; index -= 1) {
          if (queue[index]?.type !== "comment") queue.splice(index, 1);
        }
      }
      armed = true;
      mode = nextMode;
      drag = null;
      dragMoved = false;
      visualDrag = null;
      activeVisual = null;
      lastPointer = null;
      resetHoverCache();
      overlay.setMode(nextMode);
      startShieldTracking();
      renderVisuals();
      return true;
    }
    function disarm() {
      pauseForCapture();
    }
    function emitElementPick(element) {
      const rect = toViewportRect(element.getBoundingClientRect());
      const captured = describeElement(element);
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
        region: describeRegion(rect),
        label: `Region ${Math.round(rect.width)}x${Math.round(rect.height)}`
      };
      emit({ v: PROTOCOL_VERSION, type: "pick", selection });
    }
    const onPointerDown = (event) => {
      if (!armed) return;
      if (overlay.isCommentUiPoint(event.clientX, event.clientY)) return;
      if (overlay.isEditingComment()) overlay.commitCommentEdit();
      if (textEditing !== null) {
        if (event.target === overlay.host) return;
        finishTextEditing(textEditing, true);
        suppress(event);
        return;
      }
      suppress(event);
      if (event.button !== 0) return;
      if (mode === "pen" || mode === "rect") {
        if (visualLimitReached()) {
          emitVisualCap();
          return;
        }
        const point = documentPoint(event);
        visualDrag = { kind: mode, start: point, current: point, points: [point] };
        activeVisual = mode === "pen" ? { kind: "stroke", points: [point] } : { kind: "rect", rect: { x: point.x, y: point.y, width: 0, height: 0 } };
        renderVisuals();
        return;
      }
      if (mode === "text") {
        openTextEditor(event);
        return;
      }
      if (mode === "region") {
        const point = pointerPoint(event);
        drag = { start: point, current: point };
        updateRegionPreview();
      } else {
        const point = pointerPoint(event);
        drag = { start: point, current: point };
        dragMoved = false;
        lastPointer = point;
        refreshHover();
      }
    };
    const onPointerMove = (event) => {
      if (!armed) return;
      if (textEditing !== null) return;
      if (overlay.isCommentUiPoint(event.clientX, event.clientY)) {
        overlay.hideHover();
        return;
      }
      suppress(event);
      if (visualDrag !== null) {
        const point2 = documentPoint(event);
        visualDrag.current = point2;
        if (visualDrag.kind === "pen") {
          const last = visualDrag.points[visualDrag.points.length - 1];
          if (visualDrag.points.length < LIMITS.maxStrokePoints && Math.hypot(point2.x - last.x, point2.y - last.y) >= 2) {
            visualDrag.points.push(point2);
          }
          activeVisual = { kind: "stroke", points: visualDrag.points.slice() };
        } else {
          activeVisual = { kind: "rect", rect: rectFromPoints(visualDrag.start, point2) };
        }
        renderVisuals();
        return;
      }
      if (mode === "pen" || mode === "rect" || mode === "text") return;
      if (mode === "region") {
        if (drag === null) return;
        drag.current = pointerPoint(event);
        updateRegionPreview();
        scheduleShieldSync();
        return;
      }
      const point = pointerPoint(event);
      if (drag !== null) {
        drag.current = point;
        if (!dragMoved && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) >= 6) dragMoved = true;
        if (dragMoved) {
          const rect = rectFromPoints(drag.start, point);
          overlay.showHover(rect, `Region ${Math.round(rect.width)}x${Math.round(rect.height)}`, true);
          scheduleShieldSync();
          return;
        }
      }
      lastPointer = point;
      scheduleHover();
      scheduleShieldSync();
    };
    const onPointerUp = (event) => {
      if (!armed) return;
      if (overlay.isCommentUiPoint(event.clientX, event.clientY)) return;
      if (textEditing !== null) return;
      suppress(event);
      if (event.button !== 0 && event.pointerType !== "touch") return;
      if (visualDrag !== null) {
        const finished = visualDrag;
        visualDrag = null;
        activeVisual = null;
        if (finished.kind === "pen") {
          const point2 = documentPoint(event);
          const last = finished.points[finished.points.length - 1];
          if (finished.points.length < LIMITS.maxStrokePoints && Math.hypot(point2.x - last.x, point2.y - last.y) >= 1) {
            finished.points.push(point2);
          }
          visualMarks.push({ kind: "stroke", points: finished.points });
          emitVisualCount();
        } else {
          const rect = rectFromPoints(finished.start, documentPoint(event));
          if (rect.width >= 4 && rect.height >= 4) {
            visualMarks.push({ kind: "rect", rect });
            emitVisualCount();
          }
        }
        renderVisuals();
        return;
      }
      if (mode === "pen" || mode === "rect" || mode === "text") return;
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
      const point = pointerPoint(event);
      if (drag !== null && dragMoved) {
        const finished = drag;
        drag = null;
        dragMoved = false;
        overlay.hideHover();
        const rect = rectFromPoints(finished.start, point);
        if (rect.width >= 4 && rect.height >= 4) emitRegionPick(rect);
        scheduleHover();
        return;
      }
      drag = null;
      dragMoved = false;
      lastPointer = point;
      const element = hitTest(event.clientX, event.clientY, overlay);
      if (element !== null) emitElementPick(element);
      scheduleHover();
    };
    const onPointerCancel = () => {
      if (!armed) return;
      if (visualDrag !== null) {
        visualDrag = null;
        activeVisual = null;
        renderVisuals();
        return;
      }
      drag = null;
      dragMoved = false;
      overlay.hideHover();
    };
    const onSuppressOnly = (event) => {
      const point = event;
      if (typeof point.clientX === "number" && typeof point.clientY === "number" && overlay.isCommentUiPoint(point.clientX, point.clientY)) {
        return;
      }
      if (textEditing !== null && event.target === overlay.host) return;
      if (armed) suppress(event);
    };
    const onKeyDown = (event) => {
      if (overlay.isEditingComment()) return;
      if (textEditing !== null) {
        if (event.key === "Escape") {
          suppress(event);
          finishTextEditing(textEditing, false);
          return;
        }
        if (event.key === "Enter") {
          suppress(event);
          finishTextEditing(textEditing, true);
          return;
        }
        return;
      }
      if (event.key !== "Escape") return;
      if (!armed) {
        if (feedbackOpen) {
          suppress(event);
          emit({ v: PROTOCOL_VERSION, type: "cancel" });
        }
        return;
      }
      suppress(event);
      if (visualDrag !== null) {
        visualDrag = null;
        activeVisual = null;
        renderVisuals();
        return;
      }
      if (drag !== null) {
        drag = null;
        dragMoved = false;
        overlay.hideHover();
        return;
      }
      stop(true);
    };
    const onScrollOrResize = () => {
      if (!armed) return;
      scheduleShieldSync();
      if (visualDrag !== null) {
        renderVisuals();
        return;
      }
      if (mode === "region") {
        if (drag !== null) updateRegionPreview();
        return;
      }
      if (mode === "element") {
        if (drag !== null && dragMoved) updateRegionPreview();
        else scheduleHover();
        return;
      }
      scheduleHover();
    };
    const onBlur = () => {
      if (visualDrag !== null) {
        visualDrag = null;
        activeVisual = null;
        renderVisuals();
      }
      drag = null;
      dragMoved = false;
      lastPointer = null;
      cancelHoverFrame();
      resetHoverCache();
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
    function clearVisual() {
      if (textEditing !== null) finishTextEditing(textEditing, false);
      visualMarks.length = 0;
      visualDrag = null;
      activeVisual = null;
      renderVisuals();
      emitVisualCount();
    }
    function visualCount() {
      return visualMarks.length;
    }
    function drain() {
      if (armed) syncIframeShields();
      const payload = JSON.stringify(queue);
      queue.length = 0;
      return payload;
    }
    function cleanup() {
      for (const dispose of disposers.splice(0)) dispose();
      pauseForCapture();
      cancelHoverFrame();
      toolSurface.clearRefs();
      if (textEditing !== null) finishTextEditing(textEditing, false);
      visualMarks.length = 0;
      overlay.dispose();
      queue.length = 0;
      if (globalScope[AGENT_GLOBAL] === api) delete globalScope[AGENT_GLOBAL];
    }
    const api = {
      version: AGENT_API_VERSION,
      arm,
      disarm,
      isArmed: () => armed,
      setMarks,
      clearMarks,
      clearVisual,
      visualCount,
      commitCommentEdit: () => overlay.commitCommentEdit(),
      setFeedbackOpen: (open) => {
        feedbackOpen = open;
      },
      drain,
      run: (commandJson) => {
        if (typeof commandJson !== "string" || commandJson.length > LIMITS.maxAgentRunLength) {
          return JSON.stringify({
            ok: false,
            error: { code: "invalid-command", message: "The browser command is invalid." }
          });
        }
        let parsed;
        try {
          parsed = JSON.parse(commandJson);
        } catch {
          return JSON.stringify({
            ok: false,
            error: { code: "invalid-command", message: "The browser command is invalid." }
          });
        }
        const command = parseAgentRunCommand(parsed);
        if (command === null) {
          return JSON.stringify({
            ok: false,
            error: { code: "invalid-command", message: "The browser command is invalid." }
          });
        }
        return JSON.stringify(toolSurface.run(command));
      },
      dispose: cleanup
    };
    globalScope[AGENT_GLOBAL] = api;
    return api;
  }

  // src/page-agent/index.ts
  installAgent();
})();
