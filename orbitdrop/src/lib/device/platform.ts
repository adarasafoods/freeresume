export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** Asks the browser not to clear OrbitDrop's files by itself. True when it agrees. */
export const persist = async () => !!(await navigator.storage?.persist?.().catch(() => false));
export const persisted = async () => !!(await navigator.storage?.persisted?.().catch(() => false));
