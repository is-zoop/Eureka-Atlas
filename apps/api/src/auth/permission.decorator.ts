import { SetMetadata } from "@nestjs/common";
import type { FlareXPermission } from "@flarex/types" with { "resolution-mode": "import" };

export const REQUIRED_PERMISSION = "flarex:required-permission";
export const RequirePermission = (permission: FlareXPermission) => SetMetadata(REQUIRED_PERMISSION, permission);
