import { useEffect, useRef, useState } from 'react';
import { Spinner, Stack } from '@onesmall/ui';
import { useNavigate } from 'react-router-dom';
import {
  clearOAuthNonce,
  exchangeOAuthCode,
  readHashParam,
  readOAuthNonce,
  takeHashParam,
} from '../../api/oauth';
import AuthPageFrame from '../../components/auth/AuthPageFrame';
import styles from '../../components/auth/AuthPage.module.css';
import TextLink from '../../components/auth/TextLink';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useAppDispatch } from '../../redux/hooks/typedHooks';
import { clearAuth, setToken } from '../../redux/slices/authSlice';

const CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// Google or GitHub sent the browser back here with a one-time code in the fragment (#code=…),
// which never reaches Vercel. Trade it for a TaskForge session, then go to the workspace.
const OAuthCallbackPage = () => {
  // Read during render without side effects; they are cleared once the page has mounted.
  const [code] = useState(() => {
    const value = readHashParam('code');
    return value && CODE_PATTERN.test(value) ? value : null;
  });
  // The nonce this tab kept when it started the flow; without it the code is refused.
  const [nonce] = useState(readOAuthNonce);
  const [error, setError] = useState<string | null>(() =>
    code ? null : 'This sign-in link is missing or broken. Start again from the sign-in page.',
  );
  const started = useRef(false);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  useDocumentTitle(error ? 'Sign-in problem · TaskForge' : 'Signing you in · TaskForge');

  useEffect(() => {
    takeHashParam('code');
    clearOAuthNonce();
    if (started.current || !code) return;
    started.current = true;
    exchangeOAuthCode(code, nonce ?? '')
      .then((token) => {
        dispatch(clearAuth());
        localStorage.setItem('token', token);
        dispatch(setToken(token));
        navigate('/home', { replace: true });
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : 'Sign-in did not finish. Try again.');
      });
  }, [code, nonce, dispatch, navigate]);

  return (
    <AuthPageFrame>
      <div className={styles.card}>
        <Stack gap={4}>
          <h1 className="tf-h1 os-m-0">{error ? 'Sign-in did not finish' : 'Signing you in'}</h1>
          {error ? (
            <>
              <p role="alert" className="os-m-0">
                {error}
              </p>
              <p className="os-m-0">
                <TextLink to="/login">Back to sign in</TextLink>
              </p>
            </>
          ) : (
            <p role="status" className="os-flex os-items-center os-gap-2 os-m-0">
              <Spinner size="sm" aria-hidden="true" /> Finishing sign-in…
            </p>
          )}
        </Stack>
      </div>
    </AuthPageFrame>
  );
};

export default OAuthCallbackPage;
