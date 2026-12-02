// A visitor's own hosted-model key (KAN-83). It lives only in this browser tab's
// sessionStorage, is cleared on sign-out and session expiry, and is sent only as a header on
// a hosted run. The TaskForge server never stores it. Storage can be unavailable (private
// windows, blocked site data), so every access is guarded and failure means "no key".
const STORAGE_KEY = 'taskforge.aiProviderKey';
export const PROVIDER_KEY_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;

export const isProviderKeyShape = (value: string) => PROVIDER_KEY_PATTERN.test(value);

export const readProviderKey = (): string | null => {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);
    return value && isProviderKeyShape(value) ? value : null;
  } catch {
    return null;
  }
};

export const saveProviderKey = (value: string): boolean => {
  const key = value.trim();
  if (!isProviderKeyShape(key)) return false;
  try {
    sessionStorage.setItem(STORAGE_KEY, key);
    return true;
  } catch {
    return false;
  }
};

// Keys for the bring-your-own-key providers (KAN-85), kept only in this tab when the user picks
// "This tab only". Gemini shares the original free-mode slot, so a key saved before keeps working.
export type TabKeyProvider = 'anthropic' | 'openai' | 'gemini' | 'xai' | 'meta';
const TAB_PROVIDERS: TabKeyProvider[] = ['anthropic', 'openai', 'gemini', 'xai', 'meta'];
const tabSlot = (provider: TabKeyProvider) =>
  provider === 'gemini' ? STORAGE_KEY : `${STORAGE_KEY}.${provider}`;
export const TAB_KEY_PATTERN = /^[A-Za-z0-9_.-]{20,300}$/;

export const readTabKey = (provider: TabKeyProvider): string | null => {
  try {
    const value = sessionStorage.getItem(tabSlot(provider));
    return value && TAB_KEY_PATTERN.test(value) ? value : null;
  } catch {
    return null;
  }
};
export const saveTabKey = (provider: TabKeyProvider, value: string): boolean => {
  const key = value.trim();
  if (!TAB_KEY_PATTERN.test(key)) return false;
  try {
    sessionStorage.setItem(tabSlot(provider), key);
    return true;
  } catch {
    return false;
  }
};
export const clearTabKey = (provider: TabKeyProvider) => {
  try {
    sessionStorage.removeItem(tabSlot(provider));
  } catch {
    // Storage unavailable; nothing readable remains.
  }
};

export const clearProviderKey = () => {
  for (const provider of TAB_PROVIDERS) clearTabKey(provider);
};

export const HOSTED_DATA_NOTICE =
  'Hosted runs send this task’s text, and project notes if you include them, to Google’s Gemini API. On Google’s free tier, Google may use that content to improve its products, so do not run hosted drafts on private or confidential information.';
