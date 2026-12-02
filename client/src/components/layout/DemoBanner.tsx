import { useAppSelector } from '../../redux/hooks/typedHooks';
import { isDemoToken, tokenExpiry } from '../../utils/session';
import TextLink from '../auth/TextLink';

// Shown on every signed-in page of a "Try the demo" session (KAN-87).
const DemoBanner = () => {
  const token = useAppSelector((state) => state.auth.token);
  if (!token || !isDemoToken(token)) return null;
  const expires = tokenExpiry(token);
  const time = expires
    ? expires.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : null;
  return (
    <section aria-label="Demo workspace" className="tf-panel os-p-4 os-mb-6">
      <p className="os-m-0">
        <span className="os-font-medium">You’re in a demo workspace with sample data.</span> It ends
        {time ? ` at about ${time}` : ' two hours after you started'}, and then it and anything you
        add are deleted. Nothing carries over to a new account. Runs use simulation, so no AI key is
        needed. <TextLink to="/register">Create a free account</TextLink> for a workspace that
        stays.
      </p>
    </section>
  );
};

export default DemoBanner;
