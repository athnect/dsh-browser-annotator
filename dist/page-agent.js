"use strict";
(() => {
  // src/shared/contract.ts
  var PROTOCOL_VERSION = 1;
  var AGENT_API_VERSION = 2;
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
    maxAgentResultLength: 1048576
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
    shieldLayer;
    shields = [];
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
      hoverLayer.append(this.shieldLayer, this.highlight, this.badge, this.pill);
      shadow.append(this.marksLayer, hoverLayer);
      (document2.documentElement ?? document2.body).appendChild(this.host);
    }
    setMode(mode) {
      this.hideHover();
      if (mode === null) {
        this.pill.style.display = "none";
        this.setShields([]);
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
    const toolSurface = createToolSurface({ overlay, pageInfo, toViewportRect, toDocumentRect });
    const queue = [];
    const disposers = [];
    let armed = false;
    let mode = null;
    let drag = null;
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
      if (mode !== "element" || lastPointer === null) {
        overlay.hideHover();
        return;
      }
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
      armed = false;
      mode = null;
      drag = null;
      lastPointer = null;
      cancelHoverFrame();
      resetHoverCache();
      stopShieldTracking();
      overlay.setMode(null);
    }
    function stop(emitCancel) {
      if (!armed) return;
      pauseForCapture();
      if (emitCancel) emit({ v: PROTOCOL_VERSION, type: "cancel" });
    }
    function arm(nextMode) {
      if (nextMode !== "element" && nextMode !== "region") return false;
      if (!armed) queue.length = 0;
      armed = true;
      mode = nextMode;
      drag = null;
      lastPointer = null;
      resetHoverCache();
      overlay.setMode(nextMode);
      startShieldTracking();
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
      suppress(event);
      if (mode === "region") {
        if (drag === null) return;
        drag.current = pointerPoint(event);
        updateRegionPreview();
        scheduleShieldSync();
        return;
      }
      lastPointer = { x: event.clientX, y: event.clientY };
      scheduleHover();
      scheduleShieldSync();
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
      const element = hitTest(event.clientX, event.clientY, overlay);
      if (element !== null) emitElementPick(element);
      scheduleHover();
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
      if (drag !== null) {
        drag = null;
        overlay.hideHover();
        return;
      }
      stop(true);
    };
    const onScrollOrResize = () => {
      if (!armed) return;
      scheduleShieldSync();
      if (mode === "region") {
        if (drag !== null) updateRegionPreview();
        return;
      }
      scheduleHover();
    };
    const onBlur = () => {
      drag = null;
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
