import { XMLBuilder, XMLParser } from 'fast-xml-parser';

// Order-preserving round trip: everything but the names is written back as it was read
const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: false,
});
const builder = new XMLBuilder({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  processEntities: false,
  suppressEmptyNode: true,
});

type Node = Record<string, unknown>;
const children = (node: Node, tag: string) => node[tag] as Node[];
const tagOf = (node: Node) => Object.keys(node).find((k) => k !== ':@' && k !== '#text');

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nameNode = (name: string): Node => ({ name: [{ '#text': escapeXml(name) }] });

/** Sets the `<name>` of a metadata, track or route element (first child, as the GPX schema wants). */
function setName(element: Node, tag: string, name: string) {
  const kids = children(element, tag);
  const existing = kids.find((k) => tagOf(k) === 'name');
  if (existing) existing['name'] = [{ '#text': escapeXml(name) }];
  else kids.unshift(nameNode(name));
}

/**
 * Copy of a GPX file whose metadata, track and route names are all `name`. Garmin (Connect, devices)
 * shows that internal name, not the file name: this makes the two agree. The stored file is untouched.
 * Throws when the content is not a GPX document.
 */
export function renameGpx(content: Buffer | string, name: string): Buffer {
  const doc = parser.parse(content.toString('utf8')) as Node[];
  const gpx = doc.find((n) => tagOf(n) === 'gpx');
  if (!gpx) throw new Error('not a GPX file');
  const root = children(gpx, 'gpx');
  let hasMetadata = false;
  for (const el of root) {
    const tag = tagOf(el);
    if (tag === 'metadata') {
      hasMetadata = true;
      setName(el, 'metadata', name);
    } else if (tag === 'trk' || tag === 'rte') {
      setName(el, tag, name);
    }
  }
  // The schema puts <metadata> first
  if (!hasMetadata) root.unshift({ metadata: [nameNode(name)] });
  return Buffer.from(builder.build(doc) as string, 'utf8');
}

/**
 * The GPX named like its file name (`ACC_05122026_long.gpx` -> `ACC_05122026_long`), what Garmin shows;
 * the original bytes when it cannot be rewritten.
 */
export function withFileName(content: Buffer, fileName: string): Buffer {
  try {
    return renameGpx(content, fileName.replace(/\.gpx$/i, ''));
  } catch {
    return content;
  }
}
