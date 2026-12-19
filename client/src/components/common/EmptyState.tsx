import { EmptyState as OneSmallEmptyState } from '@onesmall/ui';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
}

// OneSmallUI's EmptyState with an h3 heading: pages place it under an h2. Children become its
// actions, so callers keep the same props they had with TaskForge's earlier hand-built version.
const EmptyState = ({ icon, title, description, children }: EmptyStateProps) => (
  <OneSmallEmptyState
    icon={icon}
    title={title}
    description={description}
    headingLevel={3}
    actions={children}
  />
);

export default EmptyState;
