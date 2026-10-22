const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const PRACTICAL_EMAIL_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9._+\-]{0,62}[A-Za-z0-9])?@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)+$/;

export const LOGIN_IDENTIFIER_MESSAGE = "Enter a valid email or username.";

export function passwordError(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 12) {
    return "Password must be at least 12 characters.";
  }
  if (!/\d/.test(value)) {
    return "Password must include a digit.";
  }
  if (!/[A-Z]/.test(value)) {
    return "Password must include an uppercase letter.";
  }
  if (!/[a-z]/.test(value)) {
    return "Password must include a lowercase letter.";
  }
  if (!/[^A-Za-z0-9]/.test(value)) {
    return "Password must include a character that is not a letter or digit.";
  }
  return null;
}

export function loginIdentifierError(value: unknown): string | null {
  if (typeof value !== "string") {
    return LOGIN_IDENTIFIER_MESSAGE;
  }
  const identifier = value.trim();
  if (USERNAME_PATTERN.test(identifier) || isPracticalEmail(identifier)) {
    return null;
  }
  return LOGIN_IDENTIFIER_MESSAGE;
}

function isPracticalEmail(value: string): boolean {
  if (!value || value.length > 254) {
    return false;
  }
  if (/\s/.test(value) || value.includes("'") || value.includes('"')) {
    return false;
  }
  if (value.includes("--") || value.includes("/*") || value.includes("*/")) {
    return false;
  }
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@")) {
    return false;
  }
  const domain = value.slice(at + 1);
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) {
    return false;
  }
  return PRACTICAL_EMAIL_PATTERN.test(value);
}
