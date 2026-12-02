import { useEffect, useState } from 'react';
import { Button } from '@onesmall/ui';
import {
  OAUTH_PROVIDER_NAMES,
  describeOAuthError,
  getSignInMethods,
  removeSignInMethod,
  startOAuthLink,
  takeHashParam,
  type OAuthProvider,
  type SignInMethods as Methods,
} from '../../api/oauth';
import { useAppSelector } from '../../redux/hooks/typedHooks';
import { SessionExpiredError } from '../../utils/session';

const PROVIDERS = Object.keys(OAUTH_PROVIDER_NAMES) as OAuthProvider[];

// The return from connecting a provider lands on /settings with #oauth=linked-<provider> or
// #oauth_error=<code>. Read either once and clear it from the address bar.
const readReturn = () => {
  const linked = takeHashParam('oauth');
  if (linked?.startsWith('linked-')) {
    const provider = linked.slice(7) as OAuthProvider;
    if (provider in OAUTH_PROVIDER_NAMES)
      return { ok: `${OAUTH_PROVIDER_NAMES[provider]} connected.` };
  }
  const error = describeOAuthError(takeHashParam('oauth_error'));
  return error ? { error } : {};
};

// Settings › Sign-in methods (KAN-84): connect or disconnect Google and GitHub. Hidden until the
// owner turns at least one provider on.
const SignInMethods = () => {
  const token = useAppSelector((state) => state.auth.token);
  const [methods, setMethods] = useState<Methods | null>(null);
  const [{ ok: initialOk, error: initialError }] = useState(readReturn);
  const [status, setStatus] = useState(initialOk ?? '');
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    getSignInMethods(token, controller.signal)
      .then(setMethods)
      .catch((caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionExpiredError) return;
        setError('Sign-in methods could not be loaded. Refresh to try again.');
      });
    return () => controller.abort();
  }, [token]);

  if (!methods || !PROVIDERS.some((provider) => methods.providers[provider])) {
    return error ? (
      <div className="tf-panel os-p-6">
        <h2 className="tf-h2 os-m-0">Sign-in methods</h2>
        <p role="alert" className="os-text-danger os-mt-2 os-mb-0">
          {error}
        </p>
      </div>
    ) : null;
  }

  const linked = (provider: OAuthProvider) =>
    methods.identities.find((identity) => identity.provider === provider);
  const methodCount = (methods.hasPassword ? 1 : 0) + methods.identities.length;

  const connect = async (provider: OAuthProvider) => {
    if (!token) return;
    setBusy(provider);
    setError(null);
    try {
      window.location.assign(await startOAuthLink(token, provider));
    } catch (caught) {
      setBusy(null);
      if (caught instanceof SessionExpiredError) return;
      setError(caught instanceof Error ? caught.message : 'Unable to start connecting');
    }
  };
  const disconnect = async (provider: OAuthProvider) => {
    if (!token) return;
    setBusy(provider);
    setError(null);
    setStatus('');
    try {
      await removeSignInMethod(token, provider);
      setStatus(`${OAUTH_PROVIDER_NAMES[provider]} disconnected.`);
      setMethods(await getSignInMethods(token));
    } catch (caught) {
      if (caught instanceof SessionExpiredError) return;
      setError(caught instanceof Error ? caught.message : 'Unable to disconnect');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="tf-panel os-p-6">
      <h2 className="tf-h2 os-m-0">Sign-in methods</h2>
      <p className="os-text-muted os-mt-1 os-mb-4">
        Connect Google or GitHub to sign in with one click. You can always keep your password too.
      </p>
      <ul className="os-list-unstyled os-m-0 os-p-0">
        <li className="os-flex os-flex-wrap os-items-center os-justify-between os-gap-3 os-py-2">
          <span>
            <span className="os-font-medium">Email and password</span>{' '}
            <span className="os-text-muted">{methods.hasPassword ? 'set' : 'not set'}</span>
          </span>
        </li>
        {PROVIDERS.filter((provider) => methods.providers[provider] || linked(provider)).map(
          (provider) => {
            const identity = linked(provider);
            const name = OAUTH_PROVIDER_NAMES[provider];
            const last = identity && methodCount <= 1;
            return (
              <li
                key={provider}
                className="os-flex os-flex-wrap os-items-center os-justify-between os-gap-3 os-py-2"
              >
                <span>
                  <span className="os-font-medium">{name}</span>{' '}
                  <span className="os-text-muted">
                    {identity
                      ? `connected${identity.email ? ` as ${identity.email}` : ''}`
                      : 'not connected'}
                  </span>
                </span>
                {identity ? (
                  <Button
                    variant="outline"
                    onClick={() => void disconnect(provider)}
                    loading={busy === provider}
                    disabled={Boolean(last) || busy !== null}
                    aria-label={`Disconnect ${name}`}
                  >
                    Disconnect
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => void connect(provider)}
                    loading={busy === provider}
                    disabled={busy !== null || !methods.providers[provider]}
                    aria-label={`Connect ${name}`}
                  >
                    Connect
                  </Button>
                )}
              </li>
            );
          },
        )}
      </ul>
      {methodCount <= 1 && methods.identities.length === 1 && (
        <p className="os-text-muted os-text-sm os-mt-3 os-mb-0">
          This is your only way to sign in, so it can’t be disconnected. To set a password, sign out
          and use “Forgot password?” with this email.
        </p>
      )}
      <p role="status" aria-live="polite" className="os-mt-3 os-mb-0">
        {status}
      </p>
      {error && (
        <p role="alert" className="os-text-danger os-mt-2 os-mb-0">
          {error}
        </p>
      )}
    </div>
  );
};

export default SignInMethods;
