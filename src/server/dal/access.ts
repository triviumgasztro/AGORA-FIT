import type { AuthUser, Role } from "@/server/auth/core";

/** Thrown when a signed-in user asks for something their role does not allow. */
export class ForbiddenError extends Error {
  constructor(message = "Ehhez nincs jogosultságod.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function assertRole(user: AuthUser | null, ...roles: Role[]): asserts user is AuthUser {
  if (!user) throw new ForbiddenError("Bejelentkezés szükséges.");
  if (!roles.includes(user.role)) throw new ForbiddenError();
}
