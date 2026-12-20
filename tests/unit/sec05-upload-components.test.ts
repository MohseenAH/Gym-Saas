import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { PrivateStorageImage } from "@/components/ui/private-storage-image";
import { STORAGE_CATEGORY_SPECS } from "@/lib/storage/constants";

describe("SEC-05 shared image fields", () => {
  it.each(Object.values(STORAGE_CATEGORY_SPECS))("renders $category with bounded image types", spec => {
    const html = renderToStaticMarkup(createElement(ImageUploadField, {
      category: spec.category, label: "Fixture", entityId: "fixture",
      currentPath: "private/object.webp", allowRemove: spec.allowRemoval
    }));
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(html).toContain('aria-label="Fixture"');
    expect(html).not.toContain("private/object.webp");
    expect(html.includes(">Remove<")).toBe(spec.category !== "expense_receipt");
  });
  it("shows the fallback without exposing a private path when signing is unavailable", () => {
    const html = renderToStaticMarkup(createElement(PrivateStorageImage, {
      fallback: "Initials", alt: "Member", refreshParams: {
        category: "member_avatar", entityId: "fixture", path: "private/object.webp"
      }
    }));
    expect(html).toBe("Initials");
  });
});
