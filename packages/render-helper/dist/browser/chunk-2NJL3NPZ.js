import { quotes } from './chunk-S4UQYL62.js';
import { sanitizeHtml } from './chunk-HKZQMCXS.js';
import { linearLinkify } from './chunk-2NIW25TO.js';
import { boundedMarks } from './chunk-525PML3N.js';
import { withoutLoneSurrogates } from './chunk-EHL62ZCR.js';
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
//# sourceMappingURL=chunk-2NJL3NPZ.js.map
//# sourceMappingURL=chunk-2NJL3NPZ.js.map