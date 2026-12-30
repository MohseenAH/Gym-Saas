"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Building2 } from "lucide-react";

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
      <select
        value={currentBranchId || "all"}
        onChange={(e) => handleChange(e.target.value)}
        aria-label="Select branch"
        className="w-full h-9 px-3 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
      >
        <option value="all" className="bg-popover text-popover-foreground">
          All Branches (Consolidated)
        </option>
        {branches.map((b) => (
          <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
            {b.name}
          </option>
        ))}
      </select>
    </div>
  );
}
