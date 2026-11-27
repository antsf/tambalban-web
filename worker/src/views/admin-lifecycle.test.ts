import { describe, expect, it } from "vitest";
// @ts-expect-error Vitest runs in Node; production Worker has no Node ambient types.
import { readFileSync } from "node:fs";
// @ts-expect-error Vitest runs in Node; production Worker has no Node ambient types.
import { runInNewContext } from "node:vm";

// This harness checks ownership/request races. Native top-layer/focus is exercised in Edge.
function harness() {
  const listeners = new Map<string, Array<(event: any) => void>>();
  const attrs = new Map<string, string>();
  const state = { focused: "", process: 0 };
  const reason = { value: "", setCustomValidity(message: string) { attrs.set('validity', message); }, focus() { state.focused = "reason"; } };
  const feedback = { textContent: "" };
  const form: any = { dataset: {}, isConnected: true, elements: { reason }, reset() { reason.value = ""; },
    setAttribute(k: string, v: string) { attrs.set(k, v); }, removeAttribute(k: string) { attrs.delete(k); },
    matches(s: string) { return s === '[data-reject-form]'; }, closest(s: string) { return s === '[data-reject-form]' ? form : null; } };
  const dialog: any = { id: "reject-dialog", open: false, isConnected: true, dataset: {},
    querySelector(s: string) { return s === '[data-reject-form]' ? form : s === '[data-reject-feedback]' ? feedback : s === '[name="reason"]' ? reason : null; },
    showModal() { this.open = true; }, close() { this.open = false; fire('close', { target: dialog }); },
    removeAttribute(k: string) { if (k === 'open') this.open = false; }, contains(node: any) { return node === form || node === dialog; } };
  const nodes: any = { 'reject-dialog': dialog, 'reject-title': { textContent: '' }, toast: { textContent: 'Server: alasan ditolak' }, main: { focus() { state.focused = 'main'; } } };
  const document: any = { readyState: 'complete', body: {}, addEventListener(k: string, fn: any) { listeners.set(k, [...(listeners.get(k) || []), fn]); },
    getElementById(k: string) { return nodes[k] || null; }, querySelector() { return null; },
    createElement() { const template = { innerHTML: '', content: { querySelector() { return /id="toast" hx-swap-oob=/.test(template.innerHTML) ? {} : null; } } }; return template; },
    querySelectorAll(s: string) { return s === 'dialog[open]' && dialog.open ? [dialog] : []; } };
  const window: any = { htmx: { config: {}, process() { state.process++; } }, basecoat: { initAll() {} }, addEventListener() {}, matchMedia: () => ({ matches: true }), location: { search: '', href: 'http://localhost/' } };
  function fire(name: string, event: any = {}) { for (const fn of listeners.get(name) || []) fn({ target: document.body, detail: {}, preventDefault() {}, ...event }); }
  function trigger(id = 'one') { const button: any = { dataset: { action: 'reject-submission', rejectName: id, rejectUrl: `/api/admin/submissions/${id}/reject` }, isConnected: true, focus() { state.focused = id; }, closest(s: string) { return s === '[data-action]' ? button : null; } }; return button; }
  // @ts-expect-error import.meta.url is a Vitest ESM runtime facility.
  runInNewContext(readFileSync(new URL('../../public/ui.js', import.meta.url), 'utf8'), { window, document, navigator: {}, AbortController, URL, URLSearchParams, queueMicrotask, console });
  return { state, attrs, dialog, reason, feedback, form, nodes, window, fire, trigger, click(button: any) { fire('click', { target: button }); } };
}

describe('A5 rejection ownership/lifecycle', () => {
  it('opens a native modal, focuses reason, targets the selected record, and returns focus on close', () => {
    const h = harness(); const trigger = h.trigger(); h.click(trigger);
    expect(h.dialog.open).toBe(true); expect(h.state.focused).toBe('reason');
    expect(h.attrs.get('hx-post')).toBe('/api/admin/submissions/one/reject');
    h.dialog.close(); expect(h.state.focused).toBe('one');
  });
  it('trims JSON reason, retains it and exposes server feedback on failure, and never removes a row itself', () => {
    const h = harness(); h.click(h.trigger()); h.reason.value = '  reason kept  ';
    const parameters = { reason: h.reason.value };
    h.fire('htmx:configRequest', { detail: { elt: h.form, parameters } });
    expect(parameters.reason).toBe('reason kept');
    const xhr = { status: 409 };
    h.fire('htmx:beforeRequest', { detail: { elt: h.form, xhr } });
    h.fire('htmx:afterRequest', { detail: { elt: h.form, xhr, successful: false } });
    expect(h.dialog.open).toBe(true); expect(h.reason.value).toBe('  reason kept  ');
    expect(h.feedback.textContent).toContain('Server:');
  });
  it('clears stale dialog owners on history and never closes a newer modal for an older request', () => {
    const h = harness(); const old = h.trigger('old'); h.click(old);
    const xhr = { status: 200 }; h.fire('htmx:beforeRequest', { detail: { elt: h.form, xhr } });
    h.dialog.close(); h.click(h.trigger('new'));
    h.fire('htmx:afterRequest', { detail: { elt: h.form, xhr, successful: true } });
    expect(h.dialog.open).toBe(true); expect(h.attrs.get('hx-post')).toContain('/new/reject');
    h.reason.value = 'private'; h.fire('htmx:beforeHistorySave');
    expect(h.dialog.open).toBe(false); expect(h.reason.value).toBe('');
    h.window.TambalBanUI.init(); h.window.TambalBanUI.init();
    h.click(h.trigger('restored')); expect(h.state.process).toBe(3);
  });
  it('refreshes bulk outcomes from the server-owned queue and never applies requested IDs optimistically', () => {
    const h = harness();
    const calls: any[] = [];
    h.window.htmx.ajax = (...args: any[]) => calls.push(args);
    const queue = { isConnected: true }; h.nodes.queue = queue;
    const bulkForm = { matches: (s: string) => s === '[data-bulk-action]' };
    const xhr = { status: 409 };
    h.fire('htmx:beforeRequest', { detail: { elt: bulkForm, xhr } });
    h.fire('htmx:afterRequest', { detail: { elt: bulkForm, xhr, successful: false } });
    expect(calls).toEqual([['GET', '/admin', { target: '#queue', select: '#queue', swap: 'outerHTML' }]]);
    const old = { status: 200 };
    h.fire('htmx:beforeRequest', { detail: { elt: bulkForm, xhr: old } });
    h.nodes.queue = { isConnected: true };
    h.fire('htmx:afterRequest', { detail: { elt: bulkForm, xhr: old, successful: true } });
    expect(calls).toHaveLength(1);
  });
  it('preserves server-authored OOB toasts and blocks stale request swaps', () => {
    const h = harness(); h.click(h.trigger('old'));
    const xhr = { status: 200, responseText: '<div id="toast" hx-swap-oob="innerHTML">Authored toast</div>' };
    h.fire('htmx:beforeRequest', { detail: { elt: h.form, xhr } });
    const detail: any = { target: h.nodes.toast, xhr, shouldSwap: true };
    h.nodes.toast.id = 'toast';
    h.fire('htmx:beforeSwap', { detail });
    expect(detail.swapOverride).toBe('none');
    h.dialog.close(); h.click(h.trigger('new'));
    const stale: any = { target: h.nodes.toast, xhr, shouldSwap: true };
    h.fire('htmx:beforeSwap', { detail: stale });
    expect(stale.shouldSwap).toBe(false);
  });
  it('closes only the current successful request and focuses a connected fallback after OOB row removal', () => {
    const h = harness(); const trigger = h.trigger(); h.click(trigger);
    const xhr = { status: 200 }; h.fire('htmx:beforeRequest', { detail: { elt: h.form, xhr } });
    trigger.isConnected = false;
    h.fire('htmx:afterRequest', { detail: { elt: h.form, xhr, successful: true } });
    expect(h.dialog.open).toBe(false); expect(h.state.focused).toBe('main');
    expect(h.reason.value).toBe('');
  });
});
