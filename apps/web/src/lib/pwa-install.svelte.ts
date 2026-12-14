/**
 * PWA installation state. Chromium browsers fire `beforeinstallprompt` once, early: it is captured
 * from the root layout so the menu can offer the install whenever the member opens it.
 * Safari (iOS) has no such event: the user has to go through the Share sheet, so we only explain it.
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let deferred = $state<InstallPromptEvent | null>(null);
let installed = $state(false);
let ios = $state(false);

export const pwaInstall = {
  /** The browser can show its own install dialog */
  get canPrompt() {
    return deferred !== null && !installed;
  },
  /** iOS Safari, not yet on the home screen: manual steps */
  get needsManualSteps() {
    return ios && !installed;
  },
  get available() {
    return this.canPrompt || this.needsManualSteps;
  },
  async install() {
    if (!deferred) return;
    const event = deferred;
    // The event can only be used once
    deferred = null;
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === 'accepted') installed = true;
  },
};

/** Starts listening (browser only). Returns a cleanup function. */
export function watchPwaInstall(): () => void {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  installed = standalone;
  ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone;

  const onPrompt = (event: Event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
  };
  const onInstalled = () => {
    installed = true;
    deferred = null;
  };
  window.addEventListener('beforeinstallprompt', onPrompt);
  window.addEventListener('appinstalled', onInstalled);
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt);
    window.removeEventListener('appinstalled', onInstalled);
  };
}
