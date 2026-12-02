"use client";

import { PlanFormModal, CreatePlanResult } from "./plan-form-modal";

interface CreatePlanModalProps {
  gymId: string;
  branches: { id: string; name: string }[];
  defaultBranchId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (plan: CreatePlanResult) => void;
}

export function CreatePlanModal({
  gymId,
  branches,
  defaultBranchId,
  isOpen,
  onClose,
  onSuccess,
}: CreatePlanModalProps) {
  return (
    <PlanFormModal
      mode="create"
      gymId={gymId}
      branches={branches}
      defaultBranchId={defaultBranchId}
      isOpen={isOpen}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}
