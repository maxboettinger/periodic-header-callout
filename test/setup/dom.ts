// Obsidian extends the DOM prototypes (createEl, addClass, …). jsdom tests get the subset
// src/render and src/settings use. Node-environment tests have no HTMLElement and skip this.
interface CreateOpts { cls?: string | string[]; text?: string; attr?: Record<string, string | number | boolean | null> }

if (typeof HTMLElement !== 'undefined') {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.createEl = function (this: Element, tag: string, opts?: CreateOpts): Element {
    const el = this.ownerDocument.createElement(tag);
    if (opts?.cls) el.classList.add(...(Array.isArray(opts.cls) ? opts.cls : opts.cls.split(' ')).filter(Boolean));
    if (opts?.text !== undefined) el.textContent = opts.text;
    for (const [k, v] of Object.entries(opts?.attr ?? {})) if (v !== null) el.setAttribute(k, String(v));
    this.appendChild(el);
    return el;
  };
  proto.createDiv = function (this: Element & { createEl: (t: string, o?: CreateOpts) => Element }, opts?: CreateOpts) { return this.createEl('div', opts); };
  proto.createSpan = function (this: Element & { createEl: (t: string, o?: CreateOpts) => Element }, opts?: CreateOpts) { return this.createEl('span', opts); };
  proto.addClass = function (this: Element, ...cls: string[]) { this.classList.add(...cls); };
  proto.removeClass = function (this: Element, ...cls: string[]) { this.classList.remove(...cls); };
  proto.hasClass = function (this: Element, cls: string) { return this.classList.contains(cls); };
  proto.toggleClass = function (this: Element, cls: string, on: boolean) { this.classList.toggle(cls, on); };
  proto.setAttr = function (this: Element, name: string, value: string | number | boolean | null) {
    if (value === null) this.removeAttribute(name); else this.setAttribute(name, String(value));
  };
  proto.empty = function (this: Element) { this.replaceChildren(); };
  proto.setText = function (this: Element, text: string) { this.textContent = text; };
  // Obsidian fires this from a CSS animation. Tests dispatch `node-inserted` themselves; listeners
  // run in registration order, as they do in the app.
  proto.onNodeInserted = function (this: Element, listener: () => void, once?: boolean) {
    this.addEventListener('node-inserted', listener, { once });
    return () => this.removeEventListener('node-inserted', listener);
  };
}
