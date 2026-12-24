/** Remove AI formula formatting, without changing SQL string constants. Validate before saving. */
export function normalizeAiMetricFormula(value: string): string {
  const trimmed = value.trim();
  const fenced = /^```(?:sql|hive|maxcompute|odps)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  const expression = fenced ? fenced[1] : trimmed;
  return expression.replace(/'(?:[^'\\]|\\[\s\S]|'')*'|"(?:[^"\\]|\\[\s\S]|"")*"|`+/g,
    (token) => token.startsWith("`") ? "" : token).trim();
}
