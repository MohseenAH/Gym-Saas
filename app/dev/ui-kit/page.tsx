import { notFound } from "next/navigation";
import { UiKitPlaygroundClient } from "@/components/dev/ui-kit-playground-client";

export default function DevUiKitPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <UiKitPlaygroundClient />;
}
