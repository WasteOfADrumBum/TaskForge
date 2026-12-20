import { EmptyState as OneSmallEmptyState } from '@onesmall/ui';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
}

// OneSmallUI's EmptyState with an h3 heading, since pages place it under an h2, at the compact size
// so the heading stays smaller than that h2. Children become its actions, so callers keep the props
// they had with TaskForge's earlier hand-built version. Let it size the icon: don't pass `size`.
const EmptyState = ({ icon, title, description, children }: EmptyStateProps) => (
  <OneSmallEmptyState
    icon={icon}
    title={title}
    description={description}
    headingLevel={3}
    size="compact"
    actions={children}
  />
);

export default EmptyState;
