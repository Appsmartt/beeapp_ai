import type { PlanId } from '@/lib/admin/types';

const PLAN_CONFIG: Record<PlanId, { label: string; className: string }> = {
  free: { label: 'Buddy Free', className: 'plan-badge-free' },
  plus: { label: 'Buddy Plus', className: 'plan-badge-plus' },
  services_free: { label: 'Services Free', className: 'plan-badge-free' },
  pro: { label: 'Services Pro', className: 'plan-badge-pro' },
  enterprise: { label: 'Enterprise', className: 'plan-badge-enterprise' },
};

interface PlanBadgeProps {
  planId: PlanId;
}

export default function PlanBadge({ planId }: PlanBadgeProps) {
  const config = PLAN_CONFIG[planId] ?? PLAN_CONFIG.free;

  return <span className={`plan-badge ${config.className}`}>{config.label}</span>;
}
