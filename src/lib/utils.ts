import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

// shadcn standart yardımcısı (kaynak: https://ui.shadcn.com/docs/installation/manual, MIT).
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
