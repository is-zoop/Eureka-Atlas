import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ColumnSemanticType, Prisma, prisma, SemanticCatalogStatus, SemanticMetricCatalogType } from "@flarex/database";

type Tx = Prisma.TransactionClient;
type CatalogPatch = { description?: unknown; aliases?: unknown; dataSource?: unknown; category?: unknown; usageNotes?: unknown };
type SortDirection = "asc" | "desc";
const nameKey = (value: string) => value.trim().toLowerCase();
const string = (value: unknown) => typeof value === "string" ? value.trim() : "";
const optional = (value: unknown) => string(value) || null;
const aliases = (value: unknown) => Array.isArray(value) ? [...new Set(value.map(string).filter(Boolean))] : [];
const pageValue = (value: unknown, fallback: number, max = 100) => Math.min(max, Math.max(1, Number.parseInt(String(value ?? fallback), 10) || fallback));
const visibleCatalog = { status: SemanticCatalogStatus.PUBLISHED, bindings: { some: {} } };

function tableBindings(tableId: string) {
  const dimension = { columnSemantic: { metaColumn: { metaTableId: tableId } } };
  return { dimension, metric: { OR: [dimension, { semanticMetric: { metaTableId: tableId } }] } };
}

@Injectable()
export class SemanticCatalogService {
  async getTableCatalogIds(tx: Tx, tableId: string) {
    const { metric, dimension } = tableBindings(tableId);
    const [metricBindings, dimensionBindings] = await Promise.all([
      tx.semanticMetricBinding.findMany({ where: metric, select: { metricCatalogId: true } }),
      tx.semanticDimensionBinding.findMany({ where: dimension, select: { dimensionCatalogId: true } }),
    ]);
    return {
      metrics: metricBindings.map(binding => binding.metricCatalogId),
      dimensions: dimensionBindings.map(binding => binding.dimensionCatalogId),
    };
  }

  async syncForTable(tx: Tx, tableId: string, previous: { metrics: string[]; dimensions: string[] }) {
    const [atomic, derived, dimensions] = await Promise.all([
      tx.columnSemantic.findMany({ where: { semanticType: ColumnSemanticType.METRIC, metaColumn: { metaTableId: tableId } }, include: { metaColumn: true } }),
      tx.semanticMetric.findMany({ where: { metaTableId: tableId } }),
      tx.columnSemantic.findMany({ where: { semanticType: ColumnSemanticType.DIMENSION, metaColumn: { metaTableId: tableId } }, include: { metaColumn: true } }),
    ]);
    const { metric, dimension } = tableBindings(tableId);
    await tx.semanticMetricBinding.deleteMany({ where: metric });
    await tx.semanticDimensionBinding.deleteMany({ where: dimension });
    const metricIds = new Set(previous.metrics);
    for (const source of atomic) {
      const catalog = await this.metricCatalog(tx, source.metricName, source.metaColumn.comment ?? "");
      metricIds.add(catalog.id);
      await tx.semanticMetricBinding.create({ data: { metricCatalogId: catalog.id, columnSemanticId: source.id } });
    }
    for (const source of derived) {
      const catalog = await this.metricCatalog(tx, source.name, "");
      metricIds.add(catalog.id);
      await tx.semanticMetricBinding.create({ data: { metricCatalogId: catalog.id, semanticMetricId: source.id } });
    }
    for (const source of dimensions) {
      const catalog = await this.dimensionCatalog(tx, source.metricName, source.metaColumn.comment ?? "");
      await tx.semanticDimensionBinding.create({ data: { dimensionCatalogId: catalog.id, columnSemanticId: source.id } });
    }
    await Promise.all([...metricIds].map((id) => this.refreshMetric(tx, id)));
    if (previous.dimensions.length) {
      await tx.semanticDimensionCatalog.updateMany({
        where: { id: { in: previous.dimensions }, status: SemanticCatalogStatus.PUBLISHED, bindings: { none: {} } },
        data: { status: SemanticCatalogStatus.ARCHIVED },
      });
    }
  }

  async metrics(query: Record<string, unknown>): Promise<unknown> {
    const q = string(query.q);
    const type = string(query.type);
    const editStatus = string(query.editStatus);
    const maintainer = string(query.maintainer);
    const sortBy = string(query.sortBy);
    const sortDirection: SortDirection = query.sortDirection === "desc" ? "desc" : "asc";
    const pageSize = pageValue(query.pageSize, 20);
    const page = pageValue(query.page, 1);
    const aliasIds = q ? await this.aliasMatches("metrics", q) : [];
    const where: Prisma.SemanticMetricCatalogWhereInput = {
      ...visibleCatalog,
      ...(type ? { type: type as SemanticMetricCatalogType } : {}),
      ...(maintainer ? { editedByName: maintainer } : {}),
      ...(editStatus === "EDITED" ? { editedAt: { not: null } } : editStatus === "UNEDITED" ? { editedAt: null } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }, { id: { in: aliasIds } }] } : {}),
    };
    const [total, items, maintainers] = await Promise.all([
      prisma.semanticMetricCatalog.count({ where }),
      prisma.semanticMetricCatalog.findMany({ where, include: { _count: { select: { bindings: true } } }, orderBy: this.metricOrderBy(sortBy, sortDirection), skip: (page - 1) * pageSize, take: pageSize }),
      prisma.semanticMetricCatalog.findMany({ where: { ...visibleCatalog, editedByName: { not: null } }, distinct: ["editedByName"], select: { editedByName: true }, orderBy: { editedByName: "asc" } }),
    ]);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const validPage = Math.min(page, totalPages);
    if (validPage !== page) return this.metrics({ ...query, page: validPage });
    return {
      items: items.map((item) => this.metricListItem(item)),
      total,
      page,
      pageSize,
      totalPages,
      filters: {
        types: Object.values(SemanticMetricCatalogType),
        maintainers: maintainers.map((item) => item.editedByName).filter((value): value is string => Boolean(value)),
      },
    };
  }

  async dimensions(query: Record<string, unknown>): Promise<unknown> {
    const q = string(query.q);
    const editStatus = string(query.editStatus);
    const maintainer = string(query.maintainer);
    const sortBy = string(query.sortBy);
    const sortDirection: SortDirection = query.sortDirection === "desc" ? "desc" : "asc";
    const pageSize = pageValue(query.pageSize, 20);
    const page = pageValue(query.page, 1);
    const aliasIds = q ? await this.aliasMatches("dimensions", q) : [];
    const where: Prisma.SemanticDimensionCatalogWhereInput = {
      ...visibleCatalog,
      ...(maintainer ? { editedByName: maintainer } : {}),
      ...(editStatus === "EDITED" ? { editedAt: { not: null } } : editStatus === "UNEDITED" ? { editedAt: null } : {}),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }, { id: { in: aliasIds } }] } : {}),
    };
    const [total, items, maintainers] = await Promise.all([
      prisma.semanticDimensionCatalog.count({ where }),
      prisma.semanticDimensionCatalog.findMany({ where, include: { _count: { select: { bindings: true } } }, orderBy: this.dimensionOrderBy(sortBy, sortDirection), skip: (page - 1) * pageSize, take: pageSize }),
      prisma.semanticDimensionCatalog.findMany({ where: { ...visibleCatalog, editedByName: { not: null } }, distinct: ["editedByName"], select: { editedByName: true }, orderBy: { editedByName: "asc" } }),
    ]);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const validPage = Math.min(page, totalPages);
    if (validPage !== page) return this.dimensions({ ...query, page: validPage });
    return {
      items: items.map((item) => ({
        ...this.maintenance(item),
        dataSource: item.dataSource,
        editStatus: item.editedAt ? "EDITED" : "UNEDITED",
        editedByName: item.editedByName,
        editedAt: item.editedAt,
        sourceCount: item._count.bindings,
      })),
      total,
      page,
      pageSize,
      totalPages,
      filters: {
        maintainers: maintainers.map((item) => item.editedByName).filter((value): value is string => Boolean(value)),
      },
    };
  }

  async metric(id: string) {
    const item = await prisma.semanticMetricCatalog.findUnique({ where: { id, ...visibleCatalog }, include: { bindings: { include: { columnSemantic: { include: { metaColumn: { include: { metaTable: { include: { metaProject: true } } } } } }, semanticMetric: { include: { metaTable: { include: { metaProject: true } } } } } } } });
    if (!item) throw new NotFoundException("Metric catalog not found");
    return {
      ...this.maintenance(item),
      dataSource: item.dataSource,
      editStatus: item.editedAt ? "EDITED" : "UNEDITED",
      editedByName: item.editedByName,
      editedAt: item.editedAt,
      type: item.type,
      unit: item.unit,
      status: item.status,
      sources: item.bindings.map((binding) => binding.columnSemantic ? { kind: "ATOMIC", table: this.table(binding.columnSemantic.metaColumn.metaTable), field: binding.columnSemantic.metaColumn.name, fieldType: binding.columnSemantic.metaColumn.dataType, aggregation: binding.columnSemantic.aggregation, unit: binding.columnSemantic.unit, formula: null } : binding.semanticMetric ? { kind: "DERIVED", table: this.table(binding.semanticMetric.metaTable), field: null, fieldType: null, aggregation: null, unit: binding.semanticMetric.unit, formula: binding.semanticMetric.formula } : null).filter(Boolean),
    };
  }

  async dimension(id: string) {
    const item = await prisma.semanticDimensionCatalog.findUnique({
      where: { id, ...visibleCatalog },
      include: { bindings: { include: { columnSemantic: { include: { metaColumn: { include: { metaTable: { include: { metaProject: true } } } } } } } } },
    });
    if (!item) throw new NotFoundException("Dimension catalog not found");
    return {
      ...this.maintenance(item),
      dataSource: item.dataSource,
      editStatus: item.editedAt ? "EDITED" : "UNEDITED",
      editedByName: item.editedByName,
      editedAt: item.editedAt,
      status: item.status,
      sources: item.bindings.map((binding) => ({ table: this.table(binding.columnSemantic.metaColumn.metaTable), field: binding.columnSemantic.metaColumn.name, fieldType: binding.columnSemantic.metaColumn.dataType, comment: binding.columnSemantic.metaColumn.comment })),
    };
  }

  async updateMetric(id: string, input: CatalogPatch, editedByName?: string | null) {
    await this.metric(id);
    return this.metricUpdate(prisma.semanticMetricCatalog, id, input, editedByName);
  }

  async updateDimension(id: string, input: CatalogPatch, editedByName?: string | null) {
    await this.dimension(id);
    return this.dimensionUpdate(id, input, editedByName);
  }

  private metricOrderBy(sortBy: string, direction: SortDirection): Prisma.SemanticMetricCatalogOrderByWithRelationInput[] {
    switch (sortBy) {
      case "name":
        return [{ name: direction }, { id: "asc" }];
      case "type":
        return [{ type: direction }, { name: "asc" }, { id: "asc" }];
      case "editStatus":
        return [{ editedAt: { sort: "desc", nulls: direction === "asc" ? "last" : "first" } }, { name: "asc" }, { id: "asc" }];
      case "description":
        return [{ description: direction }, { name: "asc" }, { id: "asc" }];
      case "aliases":
        return [{ aliases: direction }, { name: "asc" }, { id: "asc" }];
      case "unit":
        return [{ unit: { sort: direction, nulls: "last" } }, { name: "asc" }, { id: "asc" }];
      case "sourceCount":
        return [{ bindings: { _count: direction } }, { name: "asc" }, { id: "asc" }];
      case "editedByName":
        return [{ editedByName: { sort: direction, nulls: "last" } }, { name: "asc" }, { id: "asc" }];
      case "editedAt":
        return [{ editedAt: { sort: direction, nulls: "last" } }, { name: "asc" }, { id: "asc" }];
      default:
        return [{ name: "asc" }, { id: "asc" }];
    }
  }

  private dimensionOrderBy(sortBy: string, direction: SortDirection): Prisma.SemanticDimensionCatalogOrderByWithRelationInput[] {
    switch (sortBy) {
      case "name":
        return [{ name: direction }, { id: "asc" }];
      case "editStatus":
        return [{ editedAt: { sort: "desc", nulls: direction === "asc" ? "last" : "first" } }, { name: "asc" }, { id: "asc" }];
      case "description":
        return [{ description: direction }, { name: "asc" }, { id: "asc" }];
      case "aliases":
        return [{ aliases: direction }, { name: "asc" }, { id: "asc" }];
      case "sourceCount":
        return [{ bindings: { _count: direction } }, { name: "asc" }, { id: "asc" }];
      case "editedByName":
        return [{ editedByName: { sort: direction, nulls: "last" } }, { name: "asc" }, { id: "asc" }];
      case "editedAt":
        return [{ editedAt: { sort: direction, nulls: "last" } }, { name: "asc" }, { id: "asc" }];
      default:
        return [{ name: "asc" }, { id: "asc" }];
    }
  }

  private async aliasMatches(kind: "metrics" | "dimensions", query: string) {
    const table = kind === "metrics" ? Prisma.sql`semantic_metric_catalog` : Prisma.sql`semantic_dimension_catalog`;
    // JSON array containment only matches whole aliases. Search each alias as
    // literal text so partial names work without treating %, _ or quotes as SQL.
    const matches = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT id FROM ${table}
      WHERE status = 'PUBLISHED' AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(aliases) AS alias(value)
        WHERE strpos(lower(alias.value), lower(${query})) > 0
      )
    `);
    return matches.map((item) => item.id);
  }

  private async metricCatalog(tx: Tx, name: string, description: string) { const normalizedName = nameKey(name); return tx.semanticMetricCatalog.upsert({ where: { normalizedName }, create: { normalizedName, name: name.trim(), description }, update: { name: name.trim(), status: SemanticCatalogStatus.PUBLISHED } }); }
  private async dimensionCatalog(tx: Tx, name: string, description: string) { const normalizedName = nameKey(name); return tx.semanticDimensionCatalog.upsert({ where: { normalizedName }, create: { normalizedName, name: name.trim(), description }, update: { name: name.trim(), status: SemanticCatalogStatus.PUBLISHED } }); }
  private async refreshMetric(tx: Tx, id: string) {
    const item = await tx.semanticMetricCatalog.findUnique({ where: { id }, include: { bindings: { include: { columnSemantic: true, semanticMetric: true } } } });
    if (!item) return;
    const { bindings } = item;
    if (!bindings.length) {
      await tx.semanticMetricCatalog.updateMany({
        where: { id, status: SemanticCatalogStatus.PUBLISHED, bindings: { none: {} } },
        data: { status: SemanticCatalogStatus.ARCHIVED },
      });
      return;
    }
    const atomic = bindings.some(binding => binding.columnSemantic);
    const derived = bindings.some(binding => binding.semanticMetric);
    const units = [...new Set(bindings.map(binding => binding.columnSemantic?.unit ?? binding.semanticMetric?.unit)
      .filter((unit): unit is string => Boolean(unit)))];
    await tx.semanticMetricCatalog.update({
      where: { id },
      data: {
        type: atomic && derived ? SemanticMetricCatalogType.MIXED : derived ? SemanticMetricCatalogType.DERIVED : SemanticMetricCatalogType.ATOMIC,
        unit: units.length === 1 ? units[0] : units.length > 1 ? "多单位" : null,
      },
    });
  }
  private maintenance(item: { id: string; name: string; description: string; aliases: Prisma.JsonValue; category: string | null; usageNotes: string | null }) { return { id: item.id, name: item.name, description: item.description, aliases: aliases(item.aliases), category: item.category, usageNotes: item.usageNotes }; }
  private metricListItem(item: { id: string; name: string; description: string; type: SemanticMetricCatalogType; unit: string | null; aliases: Prisma.JsonValue; dataSource: string; editedAt: Date | null; editedByName: string | null; category: string | null; usageNotes: string | null; _count: { bindings: number } }) { return { ...this.maintenance(item), dataSource: item.dataSource, type: item.type, unit: item.unit, sourceCount: item._count.bindings, editStatus: item.editedAt ? "EDITED" : "UNEDITED", editedByName: item.editedByName, editedAt: item.editedAt }; }
  private table(table: { id: string; name: string; metaProject: { name: string } }) { return { id: table.id, name: table.name, project: table.metaProject.name }; }
  private patch(input: CatalogPatch) {
    const allowed = ["description", "aliases", "dataSource", "category", "usageNotes"];
    if (Object.keys(input).some((key) => !allowed.includes(key))) throw new BadRequestException("Only catalog maintenance fields can be updated");
    return {
      ...(Object.hasOwn(input, "description") ? { description: string(input.description) } : {}),
      ...(Object.hasOwn(input, "aliases") ? { aliases: aliases(input.aliases) } : {}),
      ...(Object.hasOwn(input, "dataSource") ? { dataSource: string(input.dataSource) } : {}),
      ...(Object.hasOwn(input, "category") ? { category: optional(input.category) } : {}),
      ...(Object.hasOwn(input, "usageNotes") ? { usageNotes: optional(input.usageNotes) } : {}),
    };
  }
  private async metricUpdate(delegate: typeof prisma.semanticMetricCatalog, id: string, input: CatalogPatch, editedByName?: string | null) {
    await delegate.update({ where: { id }, data: { ...this.patch(input), editedAt: new Date(), editedByName: optional(editedByName) } });
    return this.metric(id);
  }
  private async dimensionUpdate(id: string, input: CatalogPatch, editedByName?: string | null) {
    await prisma.semanticDimensionCatalog.update({ where: { id }, data: { ...this.patch(input), editedAt: new Date(), editedByName: optional(editedByName) } });
    return this.dimension(id);
  }
}
