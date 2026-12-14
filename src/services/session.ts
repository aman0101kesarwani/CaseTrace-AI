export const SESSION_TOKEN_KEY = "caseflow_access_token";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  company: string;
};

export type Session = {
  token: string;
  expiresAt: number;
  user: SessionUser;
};

export function decodeSession(token: string): Session | null {
  try {
    const parts = token.split(".");

    if (parts.length !== 3 || parts.some((part) => !part)) {
      return null;
    }

    const encoded = parts[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const padded = encoded.padEnd(
      Math.ceil(encoded.length / 4) * 4,
      "="
    );

    const bytes = Uint8Array.from(
      atob(padded),
      (character) => character.charCodeAt(0)
    );

    const payload = JSON.parse(
      new TextDecoder().decode(bytes)
    );

    if (
      typeof payload.sub !== "string" ||
      !/^[1-9]\d*$/.test(payload.sub) ||
      Number(payload.sub) > 2147483647 ||
      typeof payload.email !== "string" ||
      !payload.email ||
      typeof payload.exp !== "number" ||
      !Number.isFinite(payload.exp) ||
      payload.exp * 1000 <= Date.now() ||
      !["ADMIN", "USER"].includes(payload.role)
    ) {
      return null;
    }

    return {
      token,
      expiresAt: payload.exp * 1000,
      user: {
        id: payload.sub,
        name: payload.email,
        email: payload.email,
        role: payload.role,
        company: "",
      },
    };
  } catch {
    return null;
  }
}

export function getSession(): Session | null {
  const token = localStorage.getItem(SESSION_TOKEN_KEY);

  return token ? decodeSession(token) : null;
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_TOKEN_KEY);
  localStorage.removeItem("persist:root");
}

export function startSession(token: string): void {
  if (!decodeSession(token)) {
    throw new Error("Invalid authentication response");
  }

  clearSession();
  localStorage.setItem(SESSION_TOKEN_KEY, token);
}

export function endSession(): void {
  clearSession();
  window.location.replace("/sign-in");
}