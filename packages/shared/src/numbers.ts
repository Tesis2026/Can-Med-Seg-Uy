/**
 * Lectura de números escritos a mano en formato uruguayo: coma decimal y,
 * opcionalmente, punto de miles. Las celdas numéricas de Excel llegan como
 * texto con punto decimal («7.5»), así que el punto también se acepta como
 * decimal cuando no puede ser de miles.
 *
 * «1.000» es ambiguo (mil, o uno con tres decimales): se rechaza en vez de
 * adivinar, para no guardar en silencio un valor mil veces menor.
 */
export type ParsedDecimal = { value: number } | { error: "ambiguous" | "invalid" };

export function parseDecimalText(raw: string): ParsedDecimal {
  const text = raw.trim();
  // 7 · 7,5
  if (/^\d+(,\d+)?$/.test(text)) return { value: Number(text.replace(",", ".")) };
  // 1.000 · 12.345: un solo grupo de tres después del punto. Con un 0 inicial
  // («0.125») no puede ser punto de miles y se lee como decimal más abajo.
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(text)) return { error: "ambiguous" };
  // 1.000,5 · 1.000.000: punto de miles.
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(text)) {
    return { value: Number(text.replaceAll(".", "").replace(",", ".")) };
  }
  // 7.5 · 0.07 · 1234.567: punto decimal (celdas numéricas de Excel).
  if (/^\d+\.\d+$/.test(text)) return { value: Number(text) };
  return { error: "invalid" };
}

/** Número para mostrar en un campo editable: coma decimal, sin punto de miles. */
export function formatDecimalText(value: number): string {
  return String(value).replace(".", ",");
}
