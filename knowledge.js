const fs = require('node:fs');

const DEFAULT_CHUNK_CHARS = 1400;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'can', 'to', 'of', 'in', 'for', 'on', 'with',
  'at', 'by', 'from', 'as', 'into', 'about', 'like', 'through', 'after',
  'over', 'between', 'out', 'against', 'during', 'without', 'before',
  'under', 'around', 'among', 'and', 'or', 'but', 'if', 'then', 'than',
  'so', 'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'it', 'its', 'they', 'them',
  'how', 'why', 'when', 'where', 'tell', 'explain', 'give', 'please',
]);

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

function chunkMarkdown(rawText, maxChunkChars = DEFAULT_CHUNK_CHARS) {
  const lines = rawText.split(/\r?\n/);
  const chunks = [];
  let currentHeading = '';
  let buffer = [];
  let bufferLen = 0;

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (!body) return;
    const text = currentHeading && !body.startsWith('#')
      ? `${currentHeading}\n${body}`
      : body;
    const tokens = tokenize(text);
    const tf = new Map();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }

    chunks.push({
      heading: currentHeading.replace(/^#+\s*/, '').trim(),
      text,
      lower: text.toLowerCase(),
      tokens,
      tf,
      headingTokens: new Set(tokenize(currentHeading)),
    });
    buffer = [];
    bufferLen = 0;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^#{1,4}\s+/.test(trimmed)) {
      flush();
      currentHeading = trimmed;
      continue;
    }

    if (bufferLen + line.length > maxChunkChars && buffer.length > 0) {
      flush();
    }

    buffer.push(line);
    bufferLen += line.length + 1;
  }
  flush();

  return chunks;
}

class KnowledgeIndex {
  constructor(filePath) {
    this.filePath = filePath;
    this.mtimeMs = 0;
    this.chunks = [];
    this.df = new Map();
  }

  refreshIfNeeded() {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.chunks = [];
        this.df = new Map();
        this.mtimeMs = 0;
        return false;
      }
      const stat = fs.statSync(this.filePath);
      if (stat.mtimeMs === this.mtimeMs) return false;

      const raw = fs.readFileSync(this.filePath, 'utf-8');
      this.chunks = chunkMarkdown(raw);
      this.df = new Map();

      for (const chunk of this.chunks) {
        for (const term of chunk.tf.keys()) {
          this.df.set(term, (this.df.get(term) || 0) + 1);
        }
      }
      this.mtimeMs = stat.mtimeMs;
      return true;
    } catch (err) {
      console.warn('KnowledgeIndex refresh failed:', err);
      return false;
    }
  }

  search(query, topK = 4) {
    this.refreshIfNeeded();
    if (this.chunks.length === 0) return [];

    const queryLower = (query || '').toLowerCase().trim();
    if (!queryLower) return [];

    const queryTokens = tokenize(queryLower);
    const N = this.chunks.length;
    const scored = [];

    for (const chunk of this.chunks) {
      let score = 0;
      let matchedTerms = 0;

      for (const term of queryTokens) {
        let freq = chunk.tf.get(term) || 0;

        // Prefix match support (e.g., "red" matches "redis")
        if (freq === 0 && term.length >= 3) {
          for (const [docTerm, count] of chunk.tf.entries()) {
            if (docTerm.startsWith(term)) {
              freq += count * 0.6;
              break;
            }
          }
        }

        if (freq > 0) {
          matchedTerms++;
          const docFreq = this.df.get(term) || 1;
          const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
          const tfNorm = (freq * 2.2) / (freq + 1.2 * (0.25 + 0.75 * (chunk.tokens.length / 120)));
          score += idf * tfNorm;
          if (chunk.headingTokens.has(term)) {
            score += idf * 1.8;
          }
        }
      }

      if (queryLower.length >= 3 && chunk.lower.includes(queryLower)) {
        score += 5;
        matchedTerms = Math.max(matchedTerms, 1);
      }

      if (matchedTerms === 0) continue;

      if (queryTokens.length > 0) {
        score *= 1 + (matchedTerms / queryTokens.length) * 0.5;
      }

      scored.push({
        heading: chunk.heading || 'Reference Note',
        text: chunk.text,
        score: Number(score.toFixed(2)),
      });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }
}

module.exports = { KnowledgeIndex };
