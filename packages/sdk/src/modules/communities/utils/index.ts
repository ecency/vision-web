import { CommunityRole, CommunityType, ROLES } from "../types";

const TYPES: Record<number, CommunityType> = { 1: "Topic", 2: "Journal", 3: "Council" };

/**
 * The name tells the type a community was made with, `type_id` the one it has now: its admins
 * can change it. Pass -1 when only the name is known.
 */
export function getCommunityType(name: string, type_id: number): CommunityType {
  return TYPES[type_id] ?? TYPES[Number(name.match(/^hive-(\d)/)?.[1])] ?? "Topic";
}

export function getCommunityPermissions({
  communityType,
  userRole,
}: {
  communityType: CommunityType;
  userRole: CommunityRole;
  /** Joining changes nothing: what somebody may do depends on the type and the role. */
  subscribed: boolean;
}) {
  const canPost = (() => {
    if (userRole === ROLES.MUTED) return false;

    if (communityType === "Topic") return true;

    // Journal & Council
    return [ROLES.OWNER, ROLES.ADMIN, ROLES.MOD, ROLES.MEMBER].includes(
      userRole
    );
  })();

  const canComment = (() => {
    if (userRole === ROLES.MUTED) return false;

    // Posts in a journal are for members, comments are open to everybody.
    return communityType === "Council" ? canPost : true;
  })();

  const isModerator = [ROLES.OWNER, ROLES.ADMIN, ROLES.MOD].includes(userRole);

  return {
    canPost,
    canComment,
    isModerator,
  };
}
