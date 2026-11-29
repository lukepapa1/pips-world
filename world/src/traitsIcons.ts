import type { Pictogram } from "@pips/shared";

export function portraitSvg(): string {
  return `<svg class="portrait-face" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="18" r="9" fill="#f0c7a4"/><path d="M7.5 15.5c.4-6 4.2-9 8.5-9s8.1 3 8.5 9v1.5h-17z" fill="#d4653e"/><circle cx="13" cy="18.5" r="1.15" fill="#241c18"/><circle cx="19" cy="18.5" r="1.15" fill="#241c18"/></svg>`;
}

export function pictogramSvg(name: Pictogram): string {
  const open = `<svg viewBox="0 0 16 16" aria-hidden="true">`;
  const close = `</svg>`;
  if (name === "cloud") {
    return `${open}<path d="M4.2 11.2h7.1a2.3 2.3 0 0 0 .3-4.6 3 3 0 0 0-5.8-.8 2 2 0 0 0-1.6 5.4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>${close}`;
  }
  if (name === "rest") {
    return `${open}<path d="M3 10.5c2.2-3 7.8-3 10 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>${close}`;
  }
  if (name === "calm") {
    return `${open}<circle cx="8" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.4"/>${close}`;
  }
  if (name === "sun") {
    return `${open}<circle cx="8" cy="8" r="2.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6M4 4l1.1 1.1M10.9 10.9 12 12M12 4l-1.1 1.1M5.1 10.9 4 12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>${close}`;
  }
  return `${open}<path d="M8 2.2 9.1 6.4 13.4 8 9.1 9.6 8 13.8 6.9 9.6 2.6 8 6.9 6.4z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>${close}`;
}
