import { useState } from 'react';
import { Button, Stack, type ButtonProps } from '@onesmall/ui';
import { useNavigate } from 'react-router-dom';
import { startDemoSession } from '../../api/demo';
import { useAppDispatch } from '../../redux/hooks/typedHooks';
import { clearAuth, setToken } from '../../redux/slices/authSlice';

// Opens a fresh sample workspace without an account or an AI key (KAN-87).
const TryDemoButton = ({
  label = 'Try the demo',
  ...buttonProps
}: { label?: string } & Pick<ButtonProps, 'size' | 'variant' | 'color' | 'fullWidth'>) => {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const start = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const token = await startDemoSession();
      dispatch(clearAuth());
      localStorage.setItem('token', token);
      dispatch(setToken(token));
      navigate('/home');
    } catch (caught) {
      setPending(false);
      setError(caught instanceof Error ? caught.message : 'The demo could not start.');
    }
  };
  return (
    <Stack gap={2} align="center">
      <Button type="button" loading={pending} onClick={() => void start()} {...buttonProps}>
        {label}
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
