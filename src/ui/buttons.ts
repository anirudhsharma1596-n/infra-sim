// How buttons look, everywhere. The colour says what a button does; its words,
// and often an icon, say it too.
const base =
  'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-45'
const quiet = `${base} px-3 py-1`
const filled = `${base} border-transparent px-3.5 py-1.5 font-semibold whitespace-nowrap shadow-sm enabled:hover:brightness-110`

/** Everything that isn't one of the others. */
export const button = `${quiet} border-line bg-surface enabled:hover:border-muted enabled:hover:bg-page`
/** The main thing to do where it is. */
export const primary = `${filled} bg-primary text-on-primary`
/** Runs something. */
export const run = `${filled} bg-go text-on-go`
/** Starts, pauses or goes on with a live run. */
export const live = `${filled} bg-live text-on-live`
/** Earns stars. */
export const gold = `${filled} bg-gold text-on-gold`
/** Adds to what is running, or puts something right. */
export const good = `${quiet} border-go/40 bg-go/10 text-tab-tests enabled:hover:bg-go/20`
/** Breaks, stops or removes something. */
export const danger = `${quiet} border-fail/40 bg-fail/8 text-fail enabled:hover:bg-fail/15`
/** A square button with only an icon. It needs a label of its own. */
export const iconButton = `${base} size-8 border-transparent text-muted enabled:hover:bg-page enabled:hover:text-ink`
