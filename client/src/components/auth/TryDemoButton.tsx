import { useState } from 'react';
import { Button, Stack, type ButtonProps } from '@onesmall/ui';
import { useNavigate } from 'react-router-dom';
import { startDemoSession } from '../../api/demo';
import { useAppDispatch, useAppSelector } from '../../redux/hooks/typedHooks';
import { clearAuth, setToken } from '../../redux/slices/authSlice';
import { clearProviderKey } from '../../utils/providerKey';
import { isDemoToken, isTokenExpired } from '../../utils/session';

// Opens a fresh sample workspace without an account or an AI key (KAN-87).
const TryDemoButton = ({
  label = 'Try the demo',
  ...buttonProps
}: { label?: string } & Pick<ButtonProps, 'size' | 'variant' | 'color' | 'fullWidth'>) => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const token = useAppSelector((state) => state.auth.token);
  const live = token !== null && !isTokenExpired(token);
  // Someone signed in to a real account is never switched to a demo by a stray click.
  if (live && !isDemoToken(token)) return null;
  const start = async () => {
    if (pending) return;
    // A demo that is still running is reopened rather than creating another one.
    if (live) {
      navigate('/home');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const demoToken = await startDemoSession();
      dispatch(clearAuth());
      clearProviderKey();
      localStorage.setItem('token', demoToken);
      dispatch(setToken(demoToken));
      navigate('/home');
    } catch (caught) {
      setPending(false);
      setError(caught instanceof Error ? caught.message : 'The demo could not start.');
    }
  };
  return (
    <Stack gap={2} align="center">
      <Button
        type="button"
        loading={pending}
        loadingText="Opening the demo…"
        onClick={() => void start()}
        {...buttonProps}
      >
        {live && !pending ? 'Back to your demo' : label}
      </Button>
      {error && (
        <p role="alert" className="os-text-danger os-text-sm os-m-0 os-text-center">
          {error}
        </p>
      )}
    </Stack>
  );
};

export default TryDemoButton;
