/**
 * Whether a jobseeker's application can show the form: "todo" while they're
 * invited to (or just had) an interview they didn't decline and the company
 * asks for at least one section; "submitted" once sent; otherwise "none".
 */
export function applicationFormState(args: {
	pipelineStatus: string;
	interviewResponse: string | null;
	hasData: boolean;
	enabledCount: number;
}): "none" | "todo" | "submitted" {
	if (args.hasData) return "submitted";
	if (args.enabledCount === 0 || !args.interviewResponse || args.interviewResponse === "declined") return "none";
	return args.pipelineStatus === "interview" || args.pipelineStatus === "interviewed" ? "todo" : "none";
}
