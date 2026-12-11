/** Sen → "RM 1,234.50" (v1 keeps commission and class prices in sen). */
export function formatSen(sen: number) {
	return `RM ${(sen / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
