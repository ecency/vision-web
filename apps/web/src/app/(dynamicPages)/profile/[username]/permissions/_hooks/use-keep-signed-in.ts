import { useGlobalStore } from "@/core/global-store";
import { getSessionActiveKey, setSessionActiveKey } from "@/utils/session-active-key";
import { getUser } from "@/utils/user-token";
import { PrivateKey } from "@ecency/sdk";

type Replaced = Record<"active" | "posting", string[]>;

/**
 * The browser signs with keys it holds. When one of them is replaced on the chain,
 * the new one takes its place here too, or the next vote or transfer fails.
 */
export function useKeepSignedIn(username: string) {
  const addUser = useGlobalStore((state) => state.addUser);
  const setSigningKey = useGlobalStore((state) => state.setSigningKey);

  return (keys: Record<"active" | "posting", string>, replaced: Replaced) => {
    const isReplaced = (key: string | null | undefined, authority: "active" | "posting") => {
      try {
        return !!key && replaced[authority].includes(PrivateKey.fromString(key).createPublic().toString());
      } catch {
        return false;
      }
    };

    // Read now: another tab may have renewed the token meanwhile.
    const user = getUser(username);
    if (user && isReplaced(user.postingKey, "posting")) {
      addUser({ ...user, postingKey: keys.posting });
    }
    if (isReplaced(getSessionActiveKey(username), "active")) {
      setSessionActiveKey(keys.active, username);
    }
    // Of whoever is signed in now.
    const { activeUser, signingKey } = useGlobalStore.getState();
    if (activeUser?.username === username && isReplaced(signingKey, "active")) {
      setSigningKey(keys.active);
    }
  };
}
