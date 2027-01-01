// Ranks sections against a question: BM25 with a word in a title or heading counting for more.
const STOP = new Set('the a an is are was of to in on for and or how do does what why when where which who can i we it our my be with from this that should'.split(' '));
const WEIGHT = { title: 6, heading: 4, body: 1 }, K = 1.2, B = .75;

/** One form for a word's common endings, so "expires" finds "expiry" no better and no worse than "expire". */
export function stem(word) {
  let w = word;
  if (w.length < 4 || /\d/.test(w)) return w;
  w = w.replace(/(ss|i)es$/, '$1').replace(/([^su])s$/, '$1');
  const cut = w.replace(/(ational|ations?|ating|ated|ator|ate)$/, 'at').replace(/(ements?|ments?|ness|ingly|edly|ing|ed|ly)$/, '');
  if (cut !== w && /[aeiouy]/.test(cut) && cut.length > 2) w = cut.replace(/([bdfgmnprt])\1$/, '$1');
  return w.replace(/(ie|y|e|i)$/, '');
}
const words = text => (text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** `docs` are { title, heading, body, ... }; returns those that match, best first, each with a score. */
export function rank(docs, question) {
  const asked = words(question).filter(w => w.length > 1), kept = asked.filter(w => !STOP.has(w));
  const query = [...new Set((kept.length ? kept : asked).map(stem))], found = new Map(query.map(w => [w, 0]));
  let total = 0;
  const counted = docs.map(doc => {
    const hits = new Map(); let length = 0;
    for (const [field, weight] of Object.entries(WEIGHT)) for (const w of words(doc[field])) {
      length++;
      const s = stem(w);
      if (found.has(s)) hits.set(s, (hits.get(s) ?? 0) + weight);
    }
    for (const w of hits.keys()) found.set(w, found.get(w) + 1);
    total += length;
    return { doc, hits, length };
  });
  const mean = total / Math.max(1, docs.length);
  const idf = w => Math.max(1e-6, Math.log((docs.length - found.get(w) + .5) / (found.get(w) + .5)));
  return counted.filter(c => c.hits.size).map(({ doc, hits, length }) => {
    let score = 0;
    for (const [w, n] of hits) score += idf(w) * n * (K + 1) / (n + K * (1 - B + B * length / mean));
    return { ...doc, score };
  }).sort((a, b) => b.score - a.score);
}

/** The stretch of a section that holds most of the question's words. */
export function excerpt(body, question, size = 40) {
  const want = new Set(words(question).filter(w => !STOP.has(w)).map(stem)), all = body.split(/\s+/).filter(Boolean);
  const hit = all.map(w => (words(w).some(x => want.has(stem(x))) ? 1 : 0));
  let best = 0, most = -1;
  for (let i = 0; i === 0 || i <= all.length - size; i++) {
    const n = hit.slice(i, i + size).reduce((a, b) => a + b, 0);
    if (n > most) { most = n; best = i; }
  }
  return `${best ? '… ' : ''}${all.slice(best, best + size).join(' ')}${best + size < all.length ? ' …' : ''}`;
}
