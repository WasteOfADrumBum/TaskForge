import { useEffect, useState } from 'react';
import { Button, Stack } from '@onesmall/ui';
import { FaGithub, FaGoogle } from 'react-icons/fa';
import {
  OAUTH_PROVIDER_NAMES,
  getOAuthProviders,
  oauthStartUrl,
  type OAuthProvider,
  type ProviderFlags,
} from '../../api/oauth';

const ICONS: Record<OAuthProvider, typeof FaGoogle> = { google: FaGoogle, github: FaGithub };

// "Continue with Google / GitHub" for the sign-in and sign-up pages. Shows nothing until the
// server says a provider is on, so the pages look unchanged while the owner has not set it up.
const OAuthButtons = () => {
  const [providers, setProviders] = useState<ProviderFlags | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getOAuthProviders(controller.signal)
      .then(setProviders)
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  const enabled = (Object.keys(OAUTH_PROVIDER_NAMES) as OAuthProvider[]).filter(
    (provider) => providers?.[provider],
  );
  if (!enabled.length) return null;
  return (
    <Stack gap={3}>
      {enabled.map((provider) => {
        const Icon = ICONS[provider];
        return (
          <Button
            key={provider}
            href={oauthStartUrl(provider)}
            variant="outline"
            size="lg"
            fullWidth
            leftIcon={<Icon aria-hidden="true" focusable="false" />}
          >
            Continue with {OAUTH_PROVIDER_NAMES[provider]}
          </Button>
        );
      })}
      <p className="os-text-center os-text-muted os-text-sm os-m-0 os-max-w-none">
        or use your email
      </p>
    </Stack>
  );
};

export default OAuthButtons;
