const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const USERNAME_MESSAGE =
  "Username must be 1 to 32 characters, start with a letter, and use only letters, digits, and underscores.";

export const PASSWORD_MESSAGE =
  "Password must be at least 12 characters and include a digit, an uppercase letter, a lowercase letter, and a character that is not a letter or digit.";

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return null;
  }
  return email;
}

export function normalizeUsername(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const username = value.trim();
  if (!USERNAME_PATTERN.test(username)) {
    return null;
  }
  return username;
}

export function passwordError(value: unknown): string | null {
  if (typeof value !== "string") {
    return PASSWORD_MESSAGE;
  }
  const hasDigit = /\d/.test(value);
  const hasUpper = /[A-Z]/.test(value);
  const hasLower = /[a-z]/.test(value);
  const hasSymbol = /[^A-Za-z0-9]/.test(value);
  if (value.length < 12 || !hasDigit || !hasUpper || !hasLower || !hasSymbol) {
    return PASSWORD_MESSAGE;
  }
  return null;
}
