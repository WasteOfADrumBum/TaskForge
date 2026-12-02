import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@onesmall/ui';
import {
  OAUTH_PROVIDER_NAMES,
  completeOAuthLink,
  describeOAuthError,
  getSignInMethods,
  removeSignInMethod,
  startOAuthLink,
  clearOAuthNonce,
  readHashParam,
  readOAuthNonce,
  takeHashParam,
  type OAuthProvider,
  type SignInMethods as Methods,
} from '../../api/oauth';
import { useAppSelector } from '../../redux/hooks/typedHooks';
import { SessionExpiredError } from '../../utils/session';

const PROVIDERS = Object.keys(OAUTH_PROVIDER_NAMES) as OAuthProvider[];
const CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// The return from a connect flow lands on /settings with #link_code=<one-time code> (to confirm
// here, from this tab) or #oauth_error=<code>. Read either once and clear it from the address bar.
const readReturn = () => {
  const code = readHashParam('link_code');
  return {
    linkCode: code && CODE_PATTERN.test(code) ? code : null,
    nonce: code ? readOAuthNonce() : null,
    error: describeOAuthError(readHashParam('oauth_error')),
  };
};

// Settings › Sign-in methods (KAN-84): connect or disconnect Google and GitHub. Hidden until the
// owner turns at least one provider on, unless the account already has one connected.
const SignInMethods = () => {
  const token = useAppSelector((state) => state.auth.token);
  const [initial] = useState(readReturn);
  const [methods, setMethods] = useState<Methods | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  // One confirmation per return, shared if the effect runs again (React strict mode).
  const completion = useRef<Promise<{ message: string; failure: string | null }> | null>(null);
  const noteId = useId();

  // Clear what the return carried once it is safely in state.
  useEffect(() => {
    if (takeHashParam('link_code') !== null) clearOAuthNonce();
    takeHashParam('oauth_error');
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const load = async () => {
      // Finish a connect flow that came back to this tab before listing the methods.
      if (!completion.current) {
        completion.current = (async () => {
          if (!initial.linkCode) return { message: '', failure: initial.error };
          try {
            const provider = await completeOAuthLink(token, initial.linkCode, initial.nonce ?? '');
            return { message: `${OAUTH_PROVIDER_NAMES[provider]} connected.`, failure: null };
          } catch (caught) {
            if (caught instanceof SessionExpiredError) throw caught;
            return {
              message: '',
              failure: caught instanceof Error ? caught.message : 'Unable to connect',
            };
          }
        })();
      }
      const { message, failure } = await completion.current;
      const loaded = await getSignInMethods(token, controller.signal);
      setMethods(loaded);
      // Set messages after the panel (and its live regions) is on the page, so they are read out.
      window.setTimeout(() => {
        if (controller.signal.aborted) return;
        if (message) setStatus(message);
        if (failure) setError(failure);
      }, 50);
    };
    load().catch((caught: unknown) => {
      if (controller.signal.aborted || caught instanceof SessionExpiredError) return;
      setError('Sign-in methods could not be loaded. Refresh to try again.');
    });
    return () => controller.abort();
  }, [token, initial]);

  const visible =
    methods &&
    (PROVIDERS.some((provider) => methods.providers[provider]) || methods.identities.length > 0);
  if (!visible) {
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
  const onlyMethod = methodCount <= 1 && methods.identities.length === 1;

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
                    disabled={onlyMethod || busy !== null}
                    aria-label={`Disconnect ${name}`}
                    aria-describedby={onlyMethod ? noteId : undefined}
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
      {onlyMethod && (
        <p id={noteId} className="os-text-muted os-text-sm os-mt-3 os-mb-0">
          This is your only way to sign in, so it can’t be disconnected. To set a password, sign out
          and use “Forgot password?” with this email.
        </p>
      )}
      <p role="status" aria-live="polite" className="os-mt-3 os-mb-0">
        {status}
      </p>
      <p role="alert" className="os-text-danger os-mt-2 os-mb-0">
        {error}
      </p>
    </div>
  );
};

export default SignInMethods;
