import { Injectable, NotFoundException } from "@nestjs/common";
import { prisma } from "@flarex/database";

@Injectable()
export class GovernanceService {
  async list() {
    const tasks = await prisma.governanceTask.findMany({ include: { metaTable: { include: { metaProject: true } } }, orderBy: { createdAt: "desc" } });
    return Promise.all(tasks.map(async (task) => {
      const selectedIds = this.columnIds(task.selectedColumns);
      return {
        id: task.id,
        table: { id: task.metaTable.id, name: task.metaTable.name, project: task.metaTable.metaProject.name },
        columnCount: selectedIds.length,
        semanticCount: await prisma.columnSemantic.count({ where: { metaColumnId: { in: selectedIds } } }),
        status: task.status,
        createdBy: task.createdBy,
        createdByName: task.createdByName,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      };
    }));
  }

  async get(id: string) {
    const task = await prisma.governanceTask.findUnique({ where: { id }, include: { metaTable: { include: { metaProject: true } } } });
    if (!task) throw new NotFoundException("治理任务不存在");
    const selectedIds = this.columnIds(task.selectedColumns);
    const columns = await prisma.metaColumn.findMany({ where: { id: { in: selectedIds }, metaTableId: task.metaTableId }, select: { id: true, name: true, dataType: true, comment: true, ordinal: true, isPartition: true } });
    const [aiSuggestionCount, semanticCount, semanticPackage] = await Promise.all([prisma.aiColumnSuggestion.count({ where: { governanceTaskId: id } }), prisma.columnSemantic.count({ where: { metaColumnId: { in: selectedIds } } }), prisma.semanticPackage.findUnique({ where: { metaTableId: task.metaTableId }, select: { id: true } })]);
    const columnsById = new Map(columns.map((column) => [column.id, column]));
    return {
      id: task.id,
      status: task.status,
      createdBy: task.createdBy,
      createdByName: task.createdByName,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      aiSuggestionCount,
      semanticCount,
      semanticPackageAvailable: Boolean(semanticPackage),
      table: { id: task.metaTable.id, name: task.metaTable.name, type: task.metaTable.type, comment: task.metaTable.comment, project: task.metaTable.metaProject.name },
      columns: selectedIds.map((columnId) => columnsById.get(columnId)).filter((column): column is NonNullable<typeof column> => Boolean(column)),
    };
  }

  private columnIds(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  }
}
