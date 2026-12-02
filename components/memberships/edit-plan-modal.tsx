"use client";

import { PlanFormModal, EditablePlan, UpdatePlanResult } from "./plan-form-modal";

export type { EditablePlan };

interface EditPlanModalProps {
  gymId: string;
  branches: { id: string; name: string }[];
  plan: EditablePlan | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (result: UpdatePlanResult) => void;
}

export function EditPlanModal({
  gymId,
  branches,
  plan,
  isOpen,
  onClose,
  onSuccess,
}: EditPlanModalProps) {
  if (!isOpen || !plan) return null;

  return (
    <PlanFormModal
      mode="edit"
      gymId={gymId}
      branches={branches}
      plan={plan}
      isOpen={isOpen}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}
