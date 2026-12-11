import type { orpc } from "@/utils/orpc";

export type LearnClassItem = Awaited<ReturnType<typeof orpc.learn.publicList.call>>[number];
export type LearnRequest = Awaited<ReturnType<typeof orpc.learn.myJoinRequests.call>>[number];
