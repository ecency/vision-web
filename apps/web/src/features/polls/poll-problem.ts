import type { PollSnapshot } from "./components";

/** The text that tells why a poll cannot go out with its post, or nothing. */
export function pollProblem(poll: PollSnapshot | undefined, publishAt: Date): string | undefined {
  if (!poll) {
    return undefined;
  }
  const choices = poll.choices.map((choice) => choice.trim());
  if (
    !poll.title.trim() ||
    choices.length < 2 ||
    choices.some((choice) => !choice) ||
    new Set(choices).size !== choices.length
  ) {
    return "polls.incomplete";
  }
  return new Date(poll.endTime).getTime() > publishAt.getTime() ? undefined : "polls.over-too-early";
}
