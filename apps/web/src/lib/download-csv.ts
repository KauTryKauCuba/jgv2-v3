/** Saves rows as a CSV that Excel opens properly. Cells that could run as formulas are quoted. */
export function downloadCsv(fileName: string, header: string[], rows: (string | number | null | undefined)[][]) {
	const cell = (value: string | number | null | undefined) => {
		let text = String(value ?? "");
		if (/^[=+\-@\t\r]/.test(text) && typeof value !== "number") text = `'${text}`;
		return `"${text.replace(/"/g, '""')}"`;
	};
	// The mark at the start tells Excel it's UTF-8.
	const csv = `﻿${[header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}`;
	const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
	const a = document.createElement("a");
	a.href = url;
	a.download = fileName;
	a.click();
	URL.revokeObjectURL(url);
}
