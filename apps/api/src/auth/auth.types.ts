import type { Request } from "express";
import type { AuthUser } from "@flarex/types" with { "resolution-mode": "import" };

export type AuthRequest = Request & { authUser?: AuthUser; authElapsedMs?: number };
