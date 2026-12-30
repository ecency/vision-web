import { quotes } from './chunk-S4UQYL62.js';
import { sanitizeHtml } from './chunk-ENQSD4SU.js';
import { linearLinkify } from './chunk-2NIW25TO.js';
import { boundedMarks } from './chunk-WESBXORS.js';
import { withoutLoneSurrogates } from './chunk-KAORGK4J.js';
import { Remarkable } from 'remarkable';
import { linkify } from 'remarkable/linkify';

var mdInstance = null;
function getMd() {
  if (!mdInstance) {
    mdInstance = new Remarkable({
      html: true,
      breaks: true,
      typographer: false
    }).use(linkify).use(linearLinkify).use(boundedMarks).use(quotes);
  }
  return mdInstance;
}
function simpleMarkdownToHTML(input) {
  if (!input) return "";
  const html = getMd().render(withoutLoneSurrogates(input));
  return sanitizeHtml(html);
}

export { simpleMarkdownToHTML };
//# sourceMappingURL=chunk-KU3XWCJT.js.map
//# sourceMappingURL=chunk-KU3XWCJT.js.map