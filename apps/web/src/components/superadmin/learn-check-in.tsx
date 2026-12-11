import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDateFormat } from "@/lib/use-date-format";
import { orpc } from "@/utils/orpc";
import { CodeEntry, QrScanner, ScanResult } from "./qr-scanner";

type Result = Awaited<ReturnType<typeof orpc.learn.adminCheckIn.call>>;

export function useLearnCheckIn(classId?: string) {
	const queryClient = useQueryClient();
	const [result, setResult] = useState<Result | null>(null);
	const mutation = useMutation({
		...orpc.learn.adminCheckIn.mutationOptions(),
		onSuccess: (r) => {
			setResult(r);
			void queryClient.invalidateQueries({ queryKey: orpc.learn.adminJoinRequests.key() });
		},
	});
	return { result, pending: mutation.isPending, checkIn: (ticketId: string) => mutation.mutate({ ticketId, classId }) };
}

export function LearnCheckInResult({ result }: { result: Result }) {
	const { t } = useTranslation("common");
	const { dateTime } = useDateFormat();
	if (result.kind === "not-found") {
		return <ScanResult tone="red" title={t("superadmin.gigalearn.scan.notFound")} body={result.ticketId || null} />;
	}
	const who = `${result.request.name} · ${result.classTitle}`;
	if (result.kind === "checked-in") return <ScanResult tone="green" title={t("superadmin.gigalearn.scan.checkedIn")} body={who} />;
	if (result.kind === "already") {
		return (
			<ScanResult
				tone="gold"
				title={t("superadmin.gigalearn.scan.already")}
				body={`${who}${result.request.checkedInAt ? ` · ${dateTime(result.request.checkedInAt)}` : ""}`}
			/>
		);
	}
	return <ScanResult tone="red" title={t(`superadmin.gigalearn.scan.${result.kind === "other-class" ? "otherClass" : "notApproved"}`)} body={who} />;
}

/** v1's "Check people in": scan or type entry passes. With classId, only that class's. */
export function LearnCheckIn({ classId }: { classId?: string }) {
	const { t } = useTranslation("common");
	const { result, pending, checkIn } = useLearnCheckIn(classId);
	return (
		<div className="flex flex-col gap-[14px]">
			<QrScanner onScan={checkIn} />
			<CodeEntry label={t("superadmin.gigalearn.passId")} pending={pending} onSubmit={checkIn} />
			{result && <LearnCheckInResult result={result} />}
		</div>
	);
}
