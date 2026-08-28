import type { ITheme } from '@xterm/xterm'

/**
 * Paleta do terminal = cores “de CLI”, não o chrome do cockpit.
 * Claude Code / outras TUIs usam ANSI 16 + truecolor; se remapearmos a paleta
 * pro âmbar do Maestro, o Claude perde o visual original (verde de tool use,
 * azul de links, etc.). Fundo escuro neutro + ANSI clássica (github-dark-ish).
 */
export const lightTheme: ITheme = {
  background: '#ffffff', foreground: '#1f2328',
  cursor: '#0969da', selectionBackground: '#add6ff',
  black: '#24292f', red: '#cf222e', green: '#116329', yellow: '#4d2d00',
  blue: '#0969da', magenta: '#8250df', cyan: '#1b7c83', white: '#6e7781',
  brightBlack: '#57606a', brightRed: '#a40e26', brightGreen: '#1a7f37',
  brightYellow: '#633c01', brightBlue: '#218bff', brightMagenta: '#a475f9',
  brightCyan: '#3192aa', brightWhite: '#8c959f',
}

/** Tema escuro neutro — preserva as cores ANSI que o Claude Code espera. */
export const darkTheme: ITheme = {
  background: '#0d1117', foreground: '#c9d1d9',
  cursor: '#58a6ff', selectionBackground: '#264f78',
  black: '#484f58', red: '#ff7b72', green: '#3fb950', yellow: '#d29922',
  blue: '#58a6ff', magenta: '#bc8cff', cyan: '#39c5cf', white: '#b1bac4',
  brightBlack: '#6e7681', brightRed: '#ffa198', brightGreen: '#56d364',
  brightYellow: '#e3b341', brightBlue: '#79c0ff', brightMagenta: '#d2a8ff',
  brightCyan: '#56d4dd', brightWhite: '#ffffff',
}

export function resolveTheme(pref: 'system' | 'light' | 'dark'): ITheme {
  if (pref === 'system') return window.matchMedia('(prefers-color-scheme: dark)').matches ? darkTheme : lightTheme
  return pref === 'dark' ? darkTheme : lightTheme
}
