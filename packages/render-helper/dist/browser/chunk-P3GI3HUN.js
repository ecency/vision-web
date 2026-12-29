import { DOMParser } from './chunk-HOTV3G27.js';
import { removeDuplicateAttributes } from './chunk-GW4ON6ZY.js';

// src/create-doc.ts
function createDoc(html) {
  if (html.trim() === "") {
    return null;
  }
  const cleanedHtml = removeDuplicateAttributes(html);
  try {
    return DOMParser.parseFromString(`<body>${cleanedHtml}</body>`, "text/html");
  } catch {
    return null;
  }
}

export { createDoc };
//# sourceMappingURL=chunk-P3GI3HUN.js.map
//# sourceMappingURL=chunk-P3GI3HUN.js.map