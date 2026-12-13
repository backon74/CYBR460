"use client";
import { createContext, useContext } from "react";

export interface User {
  id: string;
  name: string;
  honorific: string | null;
  roles: string[];
  exp: number;
  demoCode?: boolean;
}
export const UserCtx = createContext<User | null>(null);
export function useUser() {
  const u = useContext(UserCtx);
  if (!u) throw new Error("no user");
  return u;
}
export const has = (u: User, r: string) => u.roles.includes(r);
