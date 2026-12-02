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

export const clearProviderKey = () => {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored or storage unavailable; either way no key remains readable.
  }
};

export const HOSTED_DATA_NOTICE =
  'Hosted runs send this task’s text, and project notes if you include them, to Google’s Gemini API. On Google’s free tier, Google may use that content to improve its products, so do not run hosted drafts on private or confidential information.';
