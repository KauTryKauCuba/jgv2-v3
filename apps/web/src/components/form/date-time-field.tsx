import { useState } from "react";
import { DatePicker } from "./date-picker";
import { TimePicker } from "./time-picker";

/**
 * A day and a time, as "YYYY-MM-DDTHH:MM" ("" until the day is chosen).
 * Picking only the day starts it at `defaultTime`.
 */
export function DateTimeField({
	id,
	value,
	onChange,
	min,
	defaultTime = "09:00",
	accent = "teal",
}: {
	id?: string;
	value: string;
	onChange: (value: string) => void;
	/** ISO day. */
	min?: string;
	defaultTime?: string;
	accent?: "teal" | "gold";
}) {
	const [day, time] = value ? value.split("T") : ["", ""];
	// Kept while there's no day yet to put it on.
	const [waitingTime, setWaitingTime] = useState("");
	return (
		<div className="grid grid-cols-[1.3fr_1fr] gap-[8px]">
			<DatePicker id={id} value={day ?? ""} min={min} accent={accent} onChange={(d) => onChange(d ? `${d}T${time || waitingTime || defaultTime}` : "")} />
			<TimePicker value={time || waitingTime} accent={accent} onChange={(v) => (day && v ? onChange(`${day}T${v}`) : setWaitingTime(v))} />
		</div>
	);
}

/** A moment as this field's value, in the reader's own time. */
export function toLocalDateTime(iso: string | null | undefined): string {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
