import type { PollSnapshot } from "./components";

/**
 * The text that tells why a poll cannot go out with its post, or nothing. The post goes out
 * now, or at the date it is scheduled for. The poll may come from an old draft without a part.
 */
export function pollProblem(
  poll: Partial<PollSnapshot> | undefined,
  scheduledFor?: Date | string | null
): string | undefined {
  if (!poll) {
    return undefined;
  }
  const publishAt = Math.max(Date.now(), scheduledFor ? new Date(scheduledFor).getTime() : 0);
  const choices = (poll.choices ?? []).map((choice) => String(choice ?? "").trim());
  if (
    !poll.title?.trim() ||
    choices.length < 2 ||
    choices.some((choice) => !choice) ||
    new Set(choices).size !== choices.length
  ) {
    return "polls.incomplete";
  }
  return new Date(poll.endTime ?? 0).getTime() > publishAt ? undefined : "polls.over-too-early";
}
