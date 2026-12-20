import { Alert } from '@onesmall/ui';
import { useAppSelector } from '../../redux/hooks/typedHooks';
import { isDemoToken, tokenExpiry } from '../../utils/session';
import TextLink from '../auth/TextLink';

// Shown on every signed-in page of a "Try the demo" session (KAN-87). The section keeps the
// "Demo workspace" landmark; the OneSmallUI Alert inside it is static (live="off") because the
// notice is part of the page, not news to announce.
const DemoBanner = () => {
  const token = useAppSelector((state) => state.auth.token);
  if (!token || !isDemoToken(token)) return null;
  const expires = tokenExpiry(token);
  const time = expires
    ? expires.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : null;
  return (
    <section aria-label="Demo workspace" className="os-mb-6">
      <Alert color="info" live="off">
        <span className="os-font-medium">You’re in a demo workspace with sample data.</span> It ends
        {time ? ` at about ${time}` : ' two hours after you started'}, and then it and anything you
        add are deleted. Nothing carries over to a new account. Runs use simulation, so no AI key is
        needed. <TextLink to="/register">Create a free account</TextLink> for a workspace that
        stays.
      </Alert>
    </section>
  );
};

export default DemoBanner;
