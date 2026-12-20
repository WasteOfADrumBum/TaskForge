import { Badge } from '@onesmall/ui';
import { WarningIcon } from '@onesmall/ui/icons';

// Risk is stated in text, so it never depends on color alone.
const ProjectRiskBadge = ({ overdue }: { overdue: number }) => (
  <Badge color="secondary" style={{ flexShrink: 0 }}>
    <WarningIcon className="tf-icon-inline" />
    At risk: {overdue} overdue
  </Badge>
);

export default ProjectRiskBadge;
