/**
 * The stored theme and the script that applies it before first paint.
 *
 * Kept out of the "use client" ThemeToggle module on purpose: a server component that imports a
 * value from a client module receives a client reference, not the value. The root layout's
 * <head> script then waited on the client chunks of that module, and when they arrived after
 * hydration had started, React resumed with its cursor in <head> and failed (#418).
 */
export const THEME_KEY = "pf-theme";

/** Runs before first paint (in <head>) so the stored theme applies without a flash. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
