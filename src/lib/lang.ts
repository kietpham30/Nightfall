import { useSyncExternalStore } from 'react'

export type Lang = 'en' | 'vi'

const KEY = 'nightfall:lang'
const listeners = new Set<() => void>()

export function getLang(): Lang {
  try {
    return localStorage.getItem(KEY) === 'vi' ? 'vi' : 'en'
  } catch {
    return 'en'
  }
}

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    // Storage can be unavailable in private contexts; the toggle still updates live.
  }
  listeners.forEach((listener) => listener())
}

export function useLang(): Lang {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, getLang)
}

/** Translate outside React (toasts, errors, non-component helpers). */
export function tr(en: string, vi: string): string {
  return getLang() === 'vi' ? vi : en
}

/** Component helper: returns a translate function bound to the current language. */
export function useT() {
  const lang = useLang()
  return (en: string, vi: string) => (lang === 'vi' ? vi : en)
}
