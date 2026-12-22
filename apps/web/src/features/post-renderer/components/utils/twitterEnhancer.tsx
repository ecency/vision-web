import { createRoot, Root } from "react-dom/client";
import React from "react";
import { fillWith } from "./dom-swap";
import { getTweetId } from "./get-tweet-id";

/**
 * Utility to enhance Twitter links with embedded tweets
 */
export function applyTwitterEmbeds(
    container: HTMLElement,
    ComponentInstance: React.FC<{ id: string }>,
    undos: (() => void)[] = []
): Root[] {
    const roots: Root[] = [];
    const elements = Array.from(
        container.querySelectorAll<HTMLElement>(
            ".markdown-view:not(.markdown-view-pure) .markdown-external-link"
        )
    );

    elements.forEach((el) => {
        const tweetId = getTweetId(el.getAttribute("href"));
        if (!tweetId || el.dataset.enhanced === "true") return;
        el.dataset.enhanced = "true";

        try {
            const wrapper = document.createElement("div");
            wrapper.classList.add("er-twitter-frame");

            undos.push(fillWith(el, wrapper)); // replaces the link text

            const root = createRoot(wrapper);
            root.render(<ComponentInstance id={tweetId} />);
            roots.push(root);
        } catch (e) {
            console.warn("applyTwitterEmbeds failed to render tweet:", e);
        }
    });

    return roots;
}
