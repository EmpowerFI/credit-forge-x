import { createContext, useContext } from "react";
import { tr } from "../i18n";
import type { DiaryBusiness } from "./diary";

/**
 * Which of her businesses the diary is showing (20270128). Today, History and
 * Reports read and write that business; Challenges and her week stay hers.
 * With one business, nothing here shows and every call reads it, as before.
 */
export interface BusinessState {
  /** Every business she has, the first one first, archived ones last. */
  all: DiaryBusiness[];
  /** Those she can still record in. */
  active: DiaryBusiness[];
  /** The one on screen, or undefined while the list loads. */
  current: DiaryBusiness | undefined;
  select: (id: string) => void;
}

export const BusinessContext = createContext<BusinessState>({ all: [], active: [], current: undefined, select: () => undefined });
export const useBusiness = () => useContext(BusinessContext);

export const storeKey = (userId: string) => `empowerfi-diary-business:${userId}`;
export function stored(userId: string): string | null {
  try {
    return localStorage.getItem(storeKey(userId));
  } catch {
    return null;
  }
}

/** The name she sees: hers, or what she sells, or "My business". */
export const businessLabel = (b: Pick<DiaryBusiness, "name" | "sector"> | undefined) =>
  b?.name || b?.sector || tr({ en: "My business", pt: "Meu negócio" });

