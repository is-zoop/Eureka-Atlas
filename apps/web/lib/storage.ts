const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
const formatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

export function formatStorage(bytes: string | bigint | null) {
  if (bytes === null) return "未统计";
  const value = Number(bytes);
  const unit = value > 0 ? Math.min(Math.floor(Math.log2(value) / 10), units.length - 1) : 0;
  return `${formatter.format(value / 1024 ** unit)} ${units[unit]}`;
}
