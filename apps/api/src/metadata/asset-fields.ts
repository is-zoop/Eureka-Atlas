import { Prisma } from "@flarex/database";

// Both queries alias meta_table as t and its published table_semantic as s.
export const assetObjectType = Prisma.sql`
  CASE WHEN t.type IN ('VIEW', 'VIRTUAL_VIEW', 'MATERIALIZED_VIEW', 'MATERIALIZED VIEW')
    THEN 'VIEW' ELSE 'TABLE' END
`;

export const assetGovernanceStatus = Prisma.sql`
  CASE WHEN s.id IS NOT NULL THEN 'COMPLETED'
    WHEN EXISTS (
      SELECT 1 FROM governance_task g WHERE g."metaTableId" = t.id AND g.status <> 'COMPLETED'
    ) THEN 'DRAFT'
    ELSE 'UNGOVERNED'
  END
`;
