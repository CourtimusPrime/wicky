type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) if (c) node.append(c);
  return node;
}

export function button(
  label: string,
  onClick: () => void,
  primary = false,
): HTMLButtonElement {
  const b = el(
    "button",
    { type: "button", class: primary ? "primary" : "" },
    label,
  );
  b.addEventListener("click", onClick);
  return b;
}

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

export const dom = {
  pair: $<HTMLDivElement>("pair"),
  mode: $<HTMLDivElement>("mode"),
  startTitle: $<HTMLHeadingElement>("start-title"),
  targetTitle: $<HTMLHeadingElement>("target-title"),
  rerollStart: $<HTMLButtonElement>("reroll-start"),
  rerollTarget: $<HTMLButtonElement>("reroll-target"),
  brandNew: $<HTMLButtonElement>("brand-new"),
  startLabel: $<HTMLDivElement>("start-label"),
  targetLabel: $<HTMLDivElement>("target-label"),
  guideArrow: $<HTMLDivElement>("guide-arrow"),
  counter: $<HTMLDivElement>("counter"),
  mute: $<HTMLButtonElement>("mute"),
  help: $<HTMLButtonElement>("help"),
  map: $<HTMLCanvasElement>("map"),
  toast: $<HTMLDivElement>("toast"),
  form: $<HTMLFormElement>("sprout"),
  input: $<HTMLInputElement>("sprout-input"),
  suggest: $<HTMLUListElement>("suggest"),
  modal: $<HTMLDialogElement>("modal"),
};

let toastTimer = 0;

export function toast(message: string, bad = false): void {
  dom.toast.textContent = message;
  dom.toast.className = `toast show${bad ? " bad" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    dom.toast.className = "toast";
  }, 2600);
}

export function openModal(...children: Child[]): void {
  dom.modal.replaceChildren(...children.filter((c): c is Node | string => !!c));
  if (!dom.modal.open) dom.modal.showModal();
}

export function closeModal(): void {
  if (dom.modal.open) dom.modal.close();
}
