export class ElementMock {
  isConnected = true;
  hidden = false;
  emptyCount = 0;
  rows = 0;
  placeholder = "";
  settings: Setting[] = [];
  empty(): void { this.emptyCount += 1; this.settings = []; }
  show(): void { this.hidden = false; }
  hide(): void { this.hidden = true; }
  addClass(): void { /* No layout in state tests. */ }
}

export class DropdownComponent {
  selectEl = new ElementMock();
  options = new Map<string, string>();
  value = "";
  change: (value: string) => unknown = () => undefined;
  constructor() { this.selectEl.empty = () => this.options.clear(); }
  addOption(value: string, label: string): this { this.options.set(value, label); return this; }
  addOptions(options: Record<string, string>): this {
    for (const [value, label] of Object.entries(options)) this.addOption(value, label);
    return this;
  }
  setValue(value: string): this { this.value = value; return this; }
  onChange(callback: (value: string) => unknown): this { this.change = callback; return this; }
}

export class TextComponent {
  inputEl = new ElementMock();
  value = "";
  change: (value: string) => unknown = () => undefined;
  setValue(value: string): this { this.value = value; return this; }
  onChange(callback: (value: string) => unknown): this { this.change = callback; return this; }
}

export class ButtonComponent {
  disabled = false;
  click: () => unknown = () => undefined;
  setButtonText(): this { return this; }
  setWarning(): this { return this; }
  setDisabled(value: boolean): this { this.disabled = value; return this; }
  onClick(callback: () => unknown): this { this.click = callback; return this; }
}

export class Setting {
  settingEl = new ElementMock();
  name = "";
  description = "";
  dropdown?: DropdownComponent;
  text?: TextComponent;
  button?: ButtonComponent;
  constructor(container: ElementMock) { container.settings.push(this); }
  setName(name: string): this { this.name = name; return this; }
  setDesc(description: string): this { this.description = description; return this; }
  setHeading(): this { return this; }
  addDropdown(callback: (dropdown: DropdownComponent) => unknown): this {
    this.dropdown = new DropdownComponent(); callback(this.dropdown); return this;
  }
  addText(callback: (text: TextComponent) => unknown): this {
    this.text = new TextComponent(); callback(this.text); return this;
  }
  addTextArea(callback: (text: TextComponent) => unknown): this { return this.addText(callback); }
  addButton(callback: (button: ButtonComponent) => unknown): this {
    this.button = new ButtonComponent(); callback(this.button); return this;
  }
}

export class PluginSettingTab { containerEl = new ElementMock(); }
export class ItemView {
  app: unknown;
  constructor(leaf: { app: unknown }) { this.app = leaf.app; }
}
export class TFile { constructor(public path: string) {} }
export class Component { loaded = false; }
export class MarkdownView { file = null; }
export class Notice { constructor(public message = "") {} }
export const MarkdownRenderer = {};
export const Platform = { isDesktopApp: true, isMobile: false };
