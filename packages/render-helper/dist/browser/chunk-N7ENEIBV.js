import { DOMParser } from './chunk-HOTV3G27.js';
import { removeDuplicateAttributes } from './chunk-KAORGK4J.js';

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
//# sourceMappingURL=chunk-N7ENEIBV.js.map
//# sourceMappingURL=chunk-N7ENEIBV.js.map