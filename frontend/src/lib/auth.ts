import { createContext, useContext } from "react";

export type Role = "admin" | "operator";

const KEY = "ocima-auth";
type Stored = { token: string; role: Role };

function read(): Stored | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Stored | null;
  } catch {
    return null;
  }
}

export const storedRole = (): Role | null => read()?.role ?? null;

export async function login(role: Role, password: string): Promise<Role> {
  const response = await window.fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role, password }),
  });
  const body = (await response.json()) as { token?: string; message?: string };
  if (!response.ok || !body.token) throw new Error(body.message || "Accesso non riuscito.");
  sessionStorage.setItem(KEY, JSON.stringify({ token: body.token, role }));
  return role;
}

export async function verifyPassword(password: string): Promise<void> {
  const response = await fetch("/api/auth/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message || "Password non corretta.");
  }
}

export function logout() {
  sessionStorage.removeItem(KEY);
}

/** Adds the session token to every API call; an expired session sends the user back to the login. */
export function installAuthFetch(onExpired: () => void) {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("/api/") || url.startsWith("/api/auth/login")) return original(input, init);
    const headers = new Headers(init?.headers);
    const token = read()?.token;
    if (token) headers.set("x-auth-token", token);
    const response = await original(input, { ...init, headers });
    if (response.status === 401) onExpired();
    return response;
  };
}

export const RoleContext = createContext<Role>("operator");
export const useRole = () => useContext(RoleContext);
export const useCanEdit = () => useRole() === "admin";
