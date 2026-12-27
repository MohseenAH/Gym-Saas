"use client";

import { useState } from "react";
import {
  Banknote,
  Building2,
  CreditCard,
  Dumbbell,
  Home,
  Layers,
  Megaphone,
  MoreHorizontal,
  Search,
  Smartphone,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { FormField, TextArea, TextInput } from "@/components/ui/form-field";
import { MoneyInput } from "@/components/ui/money-input";
import { SelectField } from "@/components/ui/select-field";
import { DatePicker } from "@/components/ui/date-picker";
import { OptionTileGroup } from "@/components/ui/option-tile-group";
import { FilterBarLayout, FilterPillBar } from "@/components/ui/filter-pill-bar";

const CATEGORY_OPTIONS = [
  { value: "rent", label: "Rent", icon: <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />, badgeClassName: "bg-indigo-500/12 text-indigo-500 border-indigo-500/25" },
  { value: "electricity", label: "Electricity", icon: <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />, badgeClassName: "bg-amber-500/12 text-amber-500 border-amber-500/25" },
  { value: "equipment", label: "Equipment", icon: <Dumbbell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />, badgeClassName: "bg-sky-500/12 text-sky-500 border-sky-500/25" },
  { value: "maintenance", label: "Repairs", icon: <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />, badgeClassName: "bg-orange-500/12 text-orange-500 border-orange-500/25" },
  { value: "marketing", label: "Marketing", icon: <Megaphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />, badgeClassName: "bg-pink-500/12 text-pink-500 border-pink-500/25" },
  { value: "misc", label: "Misc", icon: <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />, badgeClassName: "bg-emerald-500/12 text-emerald-500 border-emerald-500/25" },
];

const PAYMENT_OPTIONS = [
  { value: "cash", label: "Cash", icon: <Banknote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> },
  { value: "upi", label: "UPI", icon: <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> },
  { value: "card", label: "Card", icon: <CreditCard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> },
  { value: "other", label: "Other", icon: <MoreHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> },
];

const BRANCH_OPTIONS = [
  { value: "main", label: "Main Branch", description: "Primary gym floor" },
  { value: "east", label: "East Wing", description: "Cardio & studio" },
  { value: "west", label: "West Plaza", description: "Personal training hub" },
];

export function UiKitPlaygroundClient() {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("1500");
  const [branch, setBranch] = useState("main");
  const [date, setDate] = useState("2026-12-27");
  const [category, setCategory] = useState("rent");
  const [method, setMethod] = useState("upi");
  const [status, setStatus] = useState<"all" | "active" | "expired">("all");
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <div className="min-h-screen bg-canvas text-foreground p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              GymApra UI Kit (Dev Only)
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Pass 1 proof-of-feel for all 7 zero-dependency primitives.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDialogOpen(true)}
            className="h-10 px-4 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Open Live Dialog</span>
          </button>
        </header>

        <section className="rounded-[14px] border border-border bg-card p-4 sm:p-5 space-y-4">
          <h2 className="text-sm font-bold text-foreground">Form Primitives</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Member Name" htmlFor="uk-name" required>
              <TextInput
                id="uk-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
              />
            </FormField>

            <FormField label="Amount (₹)" htmlFor="uk-amount" required hint="±₹100 stepper">
              <MoneyInput
                id="uk-amount"
                value={amount}
                onChange={setAmount}
                min={0}
              />
            </FormField>

            <FormField label="Branch" htmlFor="uk-branch" required>
              <SelectField
                id="uk-branch"
                value={branch}
                onChange={setBranch}
                options={BRANCH_OPTIONS}
                searchable
                leftIcon={<Building2 className="w-4 h-4" />}
              />
            </FormField>

            <FormField label="Expense Date" htmlFor="uk-date" required>
              <DatePicker
                id="uk-date"
                value={date}
                onChange={setDate}
                clearable
                ariaLabel="Expense Date"
              />
            </FormField>
          </div>

          <FormField label="Category" required>
            <OptionTileGroup
              options={CATEGORY_OPTIONS}
              value={category}
              onChange={setCategory}
              columns={3}
              ariaLabel="Category"
            />
          </FormField>

          <FormField label="Payment Method" required>
            <OptionTileGroup
              options={PAYMENT_OPTIONS}
              value={method}
              onChange={setMethod}
              columns={4}
              compact
              ariaLabel="Payment Method"
            />
          </FormField>

          <FormField
            label="Description"
            htmlFor="uk-note"
            optional
            rightMeta={`${note.length} / 500`}
          >
            <TextArea
              id="uk-note"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note..."
            />
          </FormField>
        </section>

        <section className="rounded-[14px] border border-border bg-card p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-foreground">FilterBarLayout + FilterPillBar</h2>
          <FilterBarLayout
            searchSlot={
              <TextInput
                placeholder="Search members..."
                leftIcon={<Search className="w-4 h-4" />}
              />
            }
            statusSlot={
              <FilterPillBar
                items={[
                  { id: "all", label: "All" },
                  { id: "active", label: "Active" },
                  { id: "expired", label: "Expired" },
                ]}
                value={status}
                onChange={setStatus}
              />
            }
            dateSlot={
              <div className="w-full sm:w-[160px]">
                <DatePicker value={date} onChange={setDate} />
              </div>
            }
          />
        </section>
      </div>

      <ResponsiveDialog
        isOpen={dialogOpen}
        onRequestClose={() => setDialogOpen(false)}
        title="Portaled Controls Test"
        subtitle="SelectField & DatePicker render at z-[95] above overflow-hidden."
        icon={<Sparkles className="w-4 h-4" />}
        maxWidthClass="md:max-w-[520px]"
        footer={
          <button
            type="button"
            onClick={() => setDialogOpen(false)}
            className="h-10 px-4 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold cursor-pointer"
          >
            Done
          </button>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <FormField label="Amount (₹)" htmlFor="dlg-amount" required>
              <MoneyInput id="dlg-amount" value={amount} onChange={setAmount} />
            </FormField>
            <FormField label="Date" htmlFor="dlg-date" required>
              <DatePicker id="dlg-date" value={date} onChange={setDate} clearable />
            </FormField>
          </div>
          <FormField label="Branch" htmlFor="dlg-branch" required>
            <SelectField
              id="dlg-branch"
              value={branch}
              onChange={setBranch}
              options={BRANCH_OPTIONS}
              searchable
              leftIcon={<Building2 className="w-4 h-4" />}
            />
          </FormField>
          <FormField label="Category" required>
            <OptionTileGroup
              options={CATEGORY_OPTIONS}
              value={category}
              onChange={setCategory}
              columns={3}
              ariaLabel="Dialog Category"
            />
          </FormField>
        </div>
      </ResponsiveDialog>
    </div>
  );
}
