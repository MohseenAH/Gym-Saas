"use client";

import { createContext, useContext } from "react";

export type HelpTopic = "plans" | "members" | "bulk-import" | null;

interface ShellActionsContextValue {
  openHelpSupport: (topic?: HelpTopic) => void;
  openSearch: () => void;
}

const ShellActionsContext = createContext<ShellActionsContextValue | null>(null);

export function ShellActionsProvider({
  value,
  children,
}: {
  value: ShellActionsContextValue;
  children: React.ReactNode;
}) {
  return (
    <ShellActionsContext.Provider value={value}>
      {children}
    </ShellActionsContext.Provider>
  );
}

export function useShellActions(): ShellActionsContextValue | null {
  return useContext(ShellActionsContext);
}
