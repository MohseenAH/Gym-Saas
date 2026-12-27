"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Building2 } from "lucide-react";
import { SelectField } from "@/components/ui/select-field";

interface BranchSelectorProps {
  gymId: string;
  branches: { id: string; name: string }[];
  currentBranchId?: string;
}

export function BranchSelector({
  gymId,
  branches,
  currentBranchId,
}: BranchSelectorProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  if (branches.length <= 1) return null;

  function handleChange(branchId: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (branchId === "all") {
      params.delete("branchId");
    } else {
      params.set("branchId", branchId);
    }
    router.push(`/app/${gymId}/dashboard?${params.toString()}`);
  }

  return (
    <div className="w-[210px] sm:w-[230px]">
      <SelectField
        value={currentBranchId || "all"}
        onChange={handleChange}
        leftIcon={<Building2 className="w-3.5 h-3.5 text-primary" />}
        ariaLabel="Select branch"
        className="h-9 md:h-9 text-xs font-semibold"
        options={[
          { value: "all", label: "All Branches (Consolidated)" },
          ...branches.map((b) => ({
            value: b.id,
            label: b.name,
          })),
        ]}
      />
    </div>
  );
}
