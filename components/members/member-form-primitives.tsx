"use client";

import { COUNTRY_CODE_OPTIONS } from "@/lib/member-form-utils";
export {
  ResponsiveDialog,
  ResponsiveDialog as ResponsiveMemberDialog,
  type ResponsiveDialogProps,
} from "@/components/ui/responsive-dialog";

interface CountryPhoneInputProps {
  id: string;
  countryCode: string;
  onCountryCodeChange: (code: string) => void;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  prefixIcon?: React.ReactNode;
}

/**
 * Dual-segment country dialing code + subscriber number input matching Master V2 form styling.
 * Uses 16px (text-base) on mobile viewports (< md) to avoid iOS zoom while staying compact on tablet/desktop.
 */
export function CountryPhoneInput({
  id,
  countryCode,
  onCountryCodeChange,
  value,
  onChange,
  placeholder = "Enter mobile number",
  required = false,
  disabled = false,
  readOnly = false,
  prefixIcon,
}: CountryPhoneInputProps) {
  const isLocked = disabled || readOnly;

  return (
    <div
      className={`flex items-stretch min-h-[44px] md:min-h-[40px] rounded-[10px] border border-input bg-input-bg focus-within:ring-2 focus-within:ring-ring/20 focus-within:border-ring transition-colors duration-150 motion-reduce:transition-none overflow-hidden ${
        isLocked ? "opacity-70 bg-disabled-bg border-border cursor-not-allowed" : "hover:border-border-strong"
      }`}
    >
      <div className="flex items-center pl-2.5 pr-1 border-r border-input bg-muted/60 shrink-0">
        {prefixIcon && <span className="mr-1.5 shrink-0">{prefixIcon}</span>}
        <select
          data-compound-input="true"
          aria-label={`${id} country code`}
          value={countryCode}
          onChange={(e) => onCountryCodeChange(e.target.value)}
          disabled={isLocked}
          className="bg-transparent text-base md:text-sm font-medium text-foreground focus:outline-none py-2 pr-1 cursor-pointer disabled:cursor-not-allowed"
        >
          {COUNTRY_CODE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code} className="bg-card text-foreground">
              {opt.code}
            </option>
          ))}
        </select>
      </div>
      <input
        data-compound-input="true"
        id={id}
        type="tel"
        inputMode="tel"
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-w-0 px-3 py-2 bg-transparent text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-none disabled:cursor-not-allowed"
      />
    </div>
  );
}
