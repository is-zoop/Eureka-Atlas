import { BadRequestException } from "@nestjs/common";

export const quote = (name: string) => `\`${name.replace(/\`/g, "\`\`")}\``;
export const sqlString = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

export function literal(type: string, value: string) {
  if (type === "INTEGER" || type === "DECIMAL") {
    const valid = type === "INTEGER" ? /^-?\d+$/.test(value) : /^-?(?:\d+|\d*\.\d+)$/.test(value);
    if (!valid) throw new BadRequestException(type === "INTEGER" ? "整数筛选值无效" : "数字筛选值无效");
    return value;
  }
  if (type === "BOOLEAN") {
    if (value !== "true" && value !== "false") throw new BadRequestException("布尔筛选值必须为 true 或 false");
    return value.toUpperCase();
  }
  return sqlString(value);
}
