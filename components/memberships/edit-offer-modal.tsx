"use client";

import { OfferItem } from "@/lib/validations/offers";
import { OfferFormModal } from "./offer-form-modal";

interface EditOfferModalProps {
  gymId: string;
  offer: OfferItem | null;
  availablePlans: { id: string; name: string; price: number }[];
  availableBranches?: { id: string; name: string }[];
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (updatedOffer: OfferItem) => void;
  onToggleStatus: (offerId: string, nextActive: boolean) => void;
  onDelete: (offerId: string) => void;
}

export function EditOfferModal({
  gymId,
  offer,
  availablePlans,
  availableBranches,
  isOpen,
  onClose,
  onUpdate,
  onToggleStatus,
  onDelete,
}: EditOfferModalProps) {
  if (!isOpen || !offer) return null;

  return (
    <OfferFormModal
      mode="edit"
      gymId={gymId}
      offer={offer}
      availablePlans={availablePlans}
      availableBranches={availableBranches}
      isOpen={isOpen}
      onClose={onClose}
      onUpdate={onUpdate}
      onToggleStatus={onToggleStatus}
      onDelete={onDelete}
    />
  );
}
