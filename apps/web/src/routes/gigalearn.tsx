import { createFileRoute } from "@tanstack/react-router";
import { GigalearnPageView } from "@/components/learn/gigalearn-page-view";

// v1's public /gigalearn.
export const Route = createFileRoute("/gigalearn")({
	component: GigalearnPageView,
});
