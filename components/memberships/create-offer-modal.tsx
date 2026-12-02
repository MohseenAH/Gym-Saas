"use client";

import { OfferItem } from "@/lib/validations/offers";
import { OfferFormModal } from "./offer-form-modal";

interface CreateOfferModalProps {
  gymId: string;
  availablePlans: { id: string; name: string; price: number }[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newOffer: OfferItem) => void;
}

export function CreateOfferModal({
  gymId,
  availablePlans,
  isOpen,
  onClose,
  onSuccess,
}: CreateOfferModalProps) {
  return (
    <OfferFormModal
      mode="create"
      gymId={gymId}
      availablePlans={availablePlans}
      isOpen={isOpen}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}
