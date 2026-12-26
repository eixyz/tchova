// Portuguese and English. The English text in the code is the key; the
// Portuguese lives in pt.ts. Placeholders are {0}, {1}…
//   tr('Replying to {0}', name)
import { useSyncExternalStore } from 'react';
import { PT } from './pt';

export type Lang = 'en' | 'pt';
const KEY = 'lang';
const listeners = new Set<() => void>();

function initial(): Lang {
  const saved = localStorage.getItem(KEY);
  if (saved === 'pt' || saved === 'en') return saved;
  return (navigator.languages?.[0] ?? navigator.language ?? 'en').toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

let lang: Lang = initial();
document.documentElement.lang = lang;

export const getLang = () => lang;
/** For Intl dates and times: the device's own region when it speaks this language. */
export const locale = () => {
  const own = navigator.languages?.find((l) => l.toLowerCase().startsWith(lang));
  return own ?? (lang === 'pt' ? 'pt-PT' : 'en-GB');
};

export function setLang(l: Lang) {
  localStorage.setItem(KEY, l);
  lang = l;
  document.documentElement.lang = l;
  listeners.forEach((f) => f());
}

export function useLang(): Lang {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, getLang);
}

export function tr(text: string, ...args: (string | number)[]): string {
  const s = lang === 'pt' ? PT[text] ?? text : text;
  return args.length ? s.replace(/\{(\d)\}/g, (_, i) => String(args[+i] ?? '')) : s;
}
