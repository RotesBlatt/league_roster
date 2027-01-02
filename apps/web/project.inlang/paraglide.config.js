/**
 * Paraglide compiler options, read by the CLI and the Vite plugin alike (i18n.md §4, §5).
 *
 * `outdir` resolves against the cwd — both entry points run from `apps/web`, so the generated
 * code lands in `apps/web/paraglide/`, outside `src/` where the raw-string scan never sees it.
 * The strategy stack is the locale decision chain: a stored choice wins, else the browser
 * language, else the base locale. Both `en` and `de` are in `locales` in settings.json, and the
 * parity test keeps `messages/de.json` complete.
 */
export default {
  outdir: './paraglide',
  emitTsDeclarations: true,
  strategy: ['localStorage', 'preferredLanguage', 'baseLocale'],
  outputStructure: 'message-modules',
}
