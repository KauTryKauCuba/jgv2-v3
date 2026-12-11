import { toast } from "sonner";
import i18n from "@/i18n";

/** Copies, and says so. */
export async function copyText(text: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.success(i18n.t("common.copied"));
	} catch {
		toast.error(i18n.t("common.copyFailed"));
	}
}
