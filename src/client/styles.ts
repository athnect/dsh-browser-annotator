export const STYLES = `
.dsh-browser-annotator-root {
  --ba-bg-base: var(--dsw-alias-bg-base, #ffffff);
  --ba-bg-1: var(--dsw-alias-bg-layer-1, #f7f7f8);
  --ba-bg-2: var(--dsw-alias-bg-layer-2, #eceef2);
  --ba-border-1: var(--dsw-alias-border-l1, #e5e7eb);
  --ba-border-2: var(--dsw-alias-border-l2, #d1d5db);
  --ba-label: var(--dsw-alias-label-primary, #111827);
  --ba-label-2: var(--dsw-alias-label-secondary, #6b7280);
  --ba-brand: var(--dsw-alias-brand-primary, #2563eb);
  --ba-error: var(--dsw-alias-state-error-primary, #b91c1c);
  --ba-success: var(--dsw-alias-state-success-primary, #15803d);
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--ba-label);
  background: transparent;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13px;
  line-height: 1.4;
}

.dsh-browser-annotator-root,
.dsh-browser-annotator-root *,
.dsh-browser-annotator-root *::before,
.dsh-browser-annotator-root *::after {
  box-sizing: border-box;
}

.dsh-browser-annotator-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px;
  border-bottom: 1px solid var(--ba-border-1);
  background: var(--ba-bg-1);
}

.dsh-browser-annotator-bar__nav {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.dsh-browser-annotator-bar__form {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
}

.dsh-browser-annotator-input {
  flex: 1 1 auto;
  min-width: 80px;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--ba-border-1);
  border-radius: 7px;
  background: var(--ba-bg-base);
  color: var(--ba-label);
  font: inherit;
  font-size: 12px;
}

.dsh-browser-annotator-input::placeholder {
  color: var(--ba-label-2);
}

.dsh-browser-annotator-input:focus-visible {
  outline: 2px solid var(--ba-brand);
  outline-offset: 1px;
  border-color: transparent;
}

.dsh-browser-annotator-icon-button {
  width: 28px;
  height: 28px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--ba-label);
  font: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}

.dsh-browser-annotator-icon-button:hover:not(:disabled) {
  background: var(--ba-bg-2);
}

.dsh-browser-annotator-icon-button:focus-visible,
.dsh-browser-annotator-button:focus-visible,
.dsh-browser-annotator-card__remove:focus-visible,
.dsh-browser-annotator-panel__clear:focus-visible,
.dsh-browser-annotator-notice__action:focus-visible,
.dsh-browser-annotator-comment-input:focus-visible {
  outline: 2px solid var(--ba-brand);
  outline-offset: 1px;
}

.dsh-browser-annotator-icon-button:disabled {
  opacity: 0.4;
  cursor: default;
}

.dsh-browser-annotator-button {
  height: 30px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid var(--ba-border-1);
  border-radius: 7px;
  background: var(--ba-bg-base);
  color: var(--ba-label);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-browser-annotator-button:hover:not(:disabled) {
  background: var(--ba-bg-2);
}

.dsh-browser-annotator-button:disabled {
  opacity: 0.45;
  cursor: default;
}

.dsh-browser-annotator-button--primary {
  border-color: transparent;
  background: var(--ba-label);
  color: var(--ba-bg-base);
}

.dsh-browser-annotator-button--primary:hover:not(:disabled) {
  background: var(--ba-label);
  opacity: 0.9;
}

.dsh-browser-annotator-button--ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ba-label-2);
}

.dsh-browser-annotator-button--ghost:hover:not(:disabled) {
  background: var(--ba-bg-2);
  color: var(--ba-label);
}

.dsh-browser-annotator-button[data-active="true"] {
  border-color: transparent;
  background: var(--ba-brand);
  color: #ffffff;
}

.dsh-browser-annotator-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 8px 10px 0;
  padding: 7px 9px;
  border: 1px solid var(--ba-border-1);
  border-radius: 8px;
  background: var(--ba-bg-1);
  color: var(--ba-label);
  font-size: 12px;
}

.dsh-browser-annotator-notice__action {
  flex: none;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ba-brand);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.dsh-browser-annotator-notice--error {
  border-color: var(--ba-error);
}

.dsh-browser-annotator-notice--success {
  border-color: var(--ba-success);
}

.dsh-browser-annotator-page {
  position: relative;
  flex: 1 1 auto;
  min-height: 180px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--ba-bg-base);
}

.dsh-browser-annotator-page-host {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  width: 100%;
}

.dsh-browser-annotator-webview {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  border: 0;
  background: var(--ba-bg-base);
}

.dsh-browser-annotator-state {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
  background: var(--ba-bg-base);
  color: var(--ba-label-2);
  pointer-events: none;
}

.dsh-browser-annotator-state--interactive {
  pointer-events: auto;
}

.dsh-browser-annotator-state__title {
  margin: 0;
  color: var(--ba-label);
  font-size: 13px;
  font-weight: 600;
}

.dsh-browser-annotator-state__body {
  margin: 0;
  max-width: 360px;
  font-size: 12px;
}

.dsh-browser-annotator-state__actions {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}

.dsh-browser-annotator-loading {
  position: absolute;
  top: 8px;
  right: 58px;
  z-index: 3;
  padding: 4px 8px;
  border-radius: 999px;
  background: var(--ba-bg-1);
  border: 1px solid var(--ba-border-1);
  color: var(--ba-label-2);
  font-size: 11px;
  pointer-events: none;
}

.dsh-browser-annotator-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--ba-border-1);
  border-bottom: 1px solid var(--ba-border-1);
  background: var(--ba-bg-1);
}

.dsh-browser-annotator-toolbar__hint {
  margin-left: auto;
  color: var(--ba-label-2);
  font-size: 11px;
  text-align: right;
}

.dsh-browser-annotator-panel {
  display: flex;
  flex-direction: column;
  flex: 0 1 auto;
  min-height: 0;
  max-height: 45%;
  background: var(--ba-bg-base);
}

.dsh-browser-annotator-panel__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  flex: none;
}

.dsh-browser-annotator-panel__title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--ba-label);
}

.dsh-browser-annotator-panel__count {
  color: var(--ba-label-2);
  font-size: 11px;
}

.dsh-browser-annotator-panel__spacer {
  flex: 1 1 auto;
}

.dsh-browser-annotator-panel__clear {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ba-label-2);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.dsh-browser-annotator-panel__clear:hover:not(:disabled) {
  color: var(--ba-label);
}

.dsh-browser-annotator-panel__clear:disabled {
  opacity: 0.45;
  cursor: default;
}

.dsh-browser-annotator-panel__empty {
  padding: 4px 12px 16px;
  color: var(--ba-label-2);
  font-size: 12px;
  text-align: center;
}

.dsh-browser-annotator-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow: auto;
  padding: 0 10px 10px;
}

.dsh-browser-annotator-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--ba-border-1);
  border-radius: 8px;
  background: var(--ba-bg-1);
}

.dsh-browser-annotator-card__header {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.dsh-browser-annotator-order-badge {
  flex: none;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--ba-brand);
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.dsh-browser-annotator-card__heading {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dsh-browser-annotator-card__eyebrow {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.dsh-browser-annotator-card__kind {
  color: var(--ba-label-2);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.dsh-browser-annotator-card__page {
  padding: 1px 5px;
  border: 1px solid var(--ba-border-2);
  border-radius: 999px;
  color: var(--ba-label-2);
  font-size: 10px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.dsh-browser-annotator-card__label {
  color: var(--ba-label);
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-browser-annotator-card__remove {
  flex: none;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--ba-label-2);
  font: inherit;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.dsh-browser-annotator-card__remove:hover {
  color: var(--ba-error);
}

.dsh-browser-annotator-card__meta {
  color: var(--ba-label-2);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-browser-annotator-card__locator {
  color: var(--ba-label-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-browser-annotator-comment-label {
  color: var(--ba-label-2);
  font-size: 11px;
}

.dsh-browser-annotator-comment-input {
  width: 100%;
  min-height: 52px;
  padding: 6px 8px;
  border: 1px solid var(--ba-border-1);
  border-radius: 7px;
  background: var(--ba-bg-base);
  color: var(--ba-label);
  font: inherit;
  font-size: 12px;
  resize: vertical;
}

.dsh-browser-annotator-comment-input::placeholder {
  color: var(--ba-label-2);
}

.dsh-browser-annotator-comment-input:focus-visible {
  outline: 2px solid var(--ba-brand);
  outline-offset: 1px;
  border-color: transparent;
}

.dsh-browser-annotator-panel__footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: none;
  padding: 8px 10px 10px;
  border-top: 1px solid var(--ba-border-1);
  background: var(--ba-bg-1);
}

.dsh-browser-annotator-footer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}

.dsh-browser-annotator-screenshot-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ba-label);
  font-size: 12px;
  cursor: pointer;
}

.dsh-browser-annotator-screenshot-label input {
  margin: 0;
  accent-color: var(--ba-brand);
}

.dsh-browser-annotator-footer-hint {
  color: var(--ba-label-2);
  font-size: 11px;
}

.dsh-browser-annotator-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
}

.dsh-browser-annotator-action-status {
  margin-right: auto;
  color: var(--ba-label-2);
  font-size: 11px;
}

.dsh-browser-annotator-panel__status {
  color: var(--ba-label-2);
  font-size: 11px;
}

.dsh-browser-annotator-panel__status--error {
  color: var(--ba-error);
}

.dsh-browser-annotator-panel__status--success {
  color: var(--ba-success);
}

.dsh-browser-annotator-source-note {
  color: var(--ba-label-2);
  font-size: 11px;
}

.dsh-browser-annotator-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.dsh-browser-annotator-annotation-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--ba-border-1);
  background: var(--ba-bg-1);
}

.dsh-browser-annotator-annotation-row__status {
  margin-left: auto;
  color: var(--ba-label-2);
  font-size: 11px;
}

.dsh-browser-annotator-restore {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  max-width: 420px;
  padding: 16px;
  text-align: center;
}

.dsh-browser-annotator-restore__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.dsh-browser-annotator-restore__saved-title {
  margin: 0;
  font-weight: 500;
}

.dsh-browser-annotator-restore__url {
  margin: 0;
  color: var(--ba-label-2);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dsh-browser-annotator-restore__actions {
  display: flex;
  gap: 6px;
  margin-top: 6px;
}

.dsh-browser-annotator-legacy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  height: 100%;
  padding: 20px;
  color: var(--ba-label);
  background: var(--ba-bg-base);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13px;
  line-height: 1.5;
}

.dsh-browser-annotator-legacy__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.dsh-browser-annotator-legacy__body {
  margin: 0;
  max-width: 440px;
  color: var(--ba-label-2);
}

.dsh-browser-annotator-legacy__actions {
  display: flex;
  gap: 6px;
}

.dsh-browser-annotator-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-browser-annotator-feedback-toggle {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 16;
  width: 40px;
  height: 40px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 50%;
  background: rgba(17, 24, 39, 0.94);
  color: #60a5fa;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, transform 120ms ease;
}

.dsh-browser-annotator-feedback-toggle:hover:not(:disabled) {
  background: rgba(31, 41, 55, 0.98);
  color: #93c5fd;
}

.dsh-browser-annotator-feedback-toggle[data-active="true"] {
  background: #2563eb;
  border-color: transparent;
  color: #ffffff;
}

.dsh-browser-annotator-feedback-toggle[data-active="true"]:hover:not(:disabled) {
  background: #1d4ed8;
  color: #ffffff;
}

.dsh-browser-annotator-feedback-toggle:disabled {
  opacity: 0.4;
  cursor: default;
}

.dsh-browser-annotator-feedback-toggle:focus-visible,
.dsh-browser-annotator-feedback-prompt__save:focus-visible,
.dsh-browser-annotator-feedback-tool:focus-visible,
.dsh-browser-annotator-feedback-send:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

.dsh-browser-annotator-feedback {
  position: absolute;
  inset: 0;
  z-index: 15;
  pointer-events: none;
}

.dsh-browser-annotator-feedback-prompt {
  position: absolute;
  top: 10px;
  left: 10px;
  right: 58px;
  max-width: 480px;
  height: 46px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px 4px 14px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 16px;
  background: rgba(17, 24, 39, 0.94);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
  backdrop-filter: blur(8px);
  pointer-events: auto;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}

.dsh-browser-annotator-feedback-prompt:focus-within {
  border-color: #60a5fa;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28), 0 0 0 2px rgba(96, 165, 250, 0.25);
}

.dsh-browser-annotator-feedback-prompt__input {
  flex: 1 1 auto;
  min-width: 0;
  height: 36px;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: #f9fafb;
  font: inherit;
  font-size: 13px;
  line-height: 1.2;
}

.dsh-browser-annotator-feedback-prompt__input::placeholder {
  color: #a3adbd;
  opacity: 1;
}

.dsh-browser-annotator-feedback-prompt__input:disabled {
  color: #9ca3af;
}

.dsh-browser-annotator-feedback-prompt__save {
  flex: none;
  width: 34px;
  height: 34px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #f9fafb;
  cursor: pointer;
}

.dsh-browser-annotator-feedback-prompt__save:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.12);
}

.dsh-browser-annotator-feedback-prompt__save:disabled {
  opacity: 0.32;
  cursor: default;
}

.dsh-browser-annotator-feedback-status {
  position: absolute;
  left: 50%;
  bottom: 76px;
  z-index: 16;
  max-width: calc(100% - 32px);
  padding: 6px 12px;
  transform: translateX(-50%);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  background: rgba(17, 24, 39, 0.92);
  color: #e5e7eb;
  font-size: 11px;
  line-height: 1.35;
  text-align: center;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.26);
  pointer-events: none;
}

.dsh-browser-annotator-feedback-status--error {
  border-color: rgba(248, 113, 113, 0.5);
  color: #fecaca;
}

.dsh-browser-annotator-feedback-status--success {
  border-color: rgba(74, 222, 128, 0.4);
  color: #bbf7d0;
}

.dsh-browser-annotator-feedback-toolbar {
  position: absolute;
  left: 50%;
  bottom: 12px;
  z-index: 16;
  max-width: calc(100% - 16px);
  padding: 5px 6px;
  display: flex;
  align-items: center;
  gap: 2px;
  transform: translateX(-50%);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 16px;
  background: rgba(17, 24, 39, 0.96);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.35);
  backdrop-filter: blur(8px);
  pointer-events: auto;
}

.dsh-browser-annotator-feedback-tool {
  flex: none;
  width: 36px;
  height: 36px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: #d1d5db;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}

.dsh-browser-annotator-feedback-tool:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
}

.dsh-browser-annotator-feedback-tool[data-active="true"] {
  background: #2563eb;
  color: #ffffff;
}

.dsh-browser-annotator-feedback-tool[data-active="true"]:hover:not(:disabled) {
  background: #1d4ed8;
}

.dsh-browser-annotator-feedback-tool:disabled {
  opacity: 0.35;
  cursor: default;
}

.dsh-browser-annotator-feedback-divider {
  flex: none;
  width: 1px;
  height: 20px;
  margin: 0 4px;
  background: rgba(255, 255, 255, 0.14);
}

.dsh-browser-annotator-feedback-send {
  flex: none;
  height: 36px;
  margin-left: 2px;
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: #374151;
  color: #ffffff;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background 120ms ease;
}

.dsh-browser-annotator-feedback-send:hover:not(:disabled) {
  background: #4b5563;
}

.dsh-browser-annotator-feedback-send:disabled {
  opacity: 0.5;
  cursor: default;
}

@media (max-width: 520px) {
  .dsh-browser-annotator-feedback-toggle {
    top: 8px;
    right: 8px;
    width: 36px;
    height: 36px;
  }

  .dsh-browser-annotator-feedback-prompt {
    top: 8px;
    left: 8px;
    right: 52px;
    height: 42px;
    padding-left: 12px;
  }

  .dsh-browser-annotator-feedback-toolbar {
    bottom: 8px;
    padding: 4px;
    gap: 0;
  }

  .dsh-browser-annotator-feedback-tool {
    width: 32px;
    height: 32px;
    border-radius: 9px;
  }

  .dsh-browser-annotator-feedback-send {
    height: 32px;
    padding: 0 10px;
  }

  .dsh-browser-annotator-feedback-status {
    bottom: 64px;
  }
}
`
