// Just enough of a page for Discover without a browser: drawing the page puts its shelves in
// #subjectDiscoveryRoot, where each one can then be swapped or taken down on its own.
export function createDiscoverDom() {
  const status = { textContent: '' };
  const root = {
    innerHTML: '',
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    get children() {
      return (this.innerHTML.match(/<section[\s\S]*?<\/section>/g) || []).map(html => {
        const swap = next => { this.innerHTML = this.innerHTML.replace(html, () => next); };
        return { dataset: { subject: html.match(/data-subject="([^"]+)"/)[1] }, set outerHTML(next) { swap(next); }, remove: () => swap('') };
      });
    },
  };
  const main = {
    listeners: [],
    html: '',
    get innerHTML() { return this.html; },
    set innerHTML(html) {
      this.html = html;
      const [, busy, rest] = html.match(/id="subjectDiscoveryRoot" aria-busy="(\w+)">([\s\S]*)/);
      root.attributes = { 'aria-busy': busy };
      root.innerHTML = rest.replace(/<section(?:(?!<section)[\s\S])*data-subject="waiting"[\s\S]*/, '');
    },
    addEventListener(type, handler) { this.listeners.push([type, handler]); },
  };
  const nodes = { mainContent: main, subjectDiscoveryRoot: root, discoverStatus: status };
  return { main, root, status, documentRoot: { getElementById: id => nodes[id] || null } };
}
