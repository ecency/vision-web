import React, { createContext, JSX, useState } from "react";

export * from "./identifiable-entry";
export * from "./deck-threads-column-manager";

interface Context {
  /** Goes up by one when all columns of waves should ask the server again. */
  reloadCount: number;
  reload: () => void;
}

export const DeckThreadsContext = createContext<Context>({
  reloadCount: 0,
  reload: () => {}
});

export const DeckThreadsManager = ({ children }: { children: JSX.Element }) => {
  const [reloadCount, setReloadCount] = useState(0);
  const reload = () => setReloadCount((count) => count + 1);

  return (
    <DeckThreadsContext.Provider value={{ reloadCount, reload }}>
      {children}
    </DeckThreadsContext.Provider>
  );
};
