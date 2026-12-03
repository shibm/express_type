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
  'how', 'why', 'when', 'where', 'tell', 'explain', 'give', 'please', 'does',
]);

/**
 * Lightweight English stemmer so "indexing" matches "index", "caching" matches
 * "cache", "rendering" matches "render", "queries" matches "query", etc.
 */
function stemWord(word) {
  let w = word;
  if (w.length <= 3) return w;

  if (w.endsWith('ies') && w.length > 4) {
    w = `${w.slice(0, -3)}y`;
  } else if (w.endsWith('ing') && w.length > 5) {
    w = w.slice(0, -3);
    if (w.length > 3 && w[w.length - 1] === w[w.length - 2]) {
      w = w.slice(0, -1); // "running" -> "run"
    }
  } else if (w.endsWith('ed') && w.length > 4) {
    w = w.slice(0, -2);
    if (w.length > 3 && w[w.length - 1] === w[w.length - 2]) {
      w = w.slice(0, -1);
    }
  } else if (w.endsWith('es') && w.length > 4) {
    w = w.slice(0, -2);
  } else if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) {
    w = w.slice(0, -1);
  }

  return w;
}

function tokenize(text) {
  const raw = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));

  const out = [];
  for (const w of raw) {
    out.push(w);
    const stemmed = stemWord(w);
    if (stemmed !== w && stemmed.length > 1) {
      out.push(stemmed);
    }
  }
  return out;
}

function chunkMarkdown(rawText, maxChunkChars = DEFAULT_CHUNK_CHARS) {
  const lines = rawText.split(/\r?\n/);
  const chunks = [];
  let currentHeading = '';
  let buffer = [];
  let bufferLen = 0;

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (!body && !currentHeading) return;

    const cleanHeading = currentHeading.replace(/^#+\s*/, '').trim();
    const text = body || cleanHeading;
    const combinedForIndex = cleanHeading ? `${cleanHeading}\n${text}` : text;

    const tokens = tokenize(combinedForIndex);
    const tf = new Map();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }

    chunks.push({
      heading: cleanHeading || 'Reference Note',
      text,
      lower: combinedForIndex.toLowerCase(),
      tokens,
      tf,
      headingTokens: new Set(tokenize(cleanHeading)),
    });
    buffer = [];
    bufferLen = 0;
  };

  for (const line of lines) {
    const trimmed = line.trim();

    // Split on Markdown headings (# / ## / ###) OR numbered Q&A items ("59. What is...?")
    const isMdHeading = /^#{1,4}\s+/.test(trimmed);
    const isNumberedQuestion = /^\d+\.\s+.{6,}/.test(trimmed);

    if (isMdHeading || isNumberedQuestion) {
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

    const queryTokens = Array.from(new Set(tokenize(queryLower)));
    const N = this.chunks.length;
    const scored = [];

    for (const chunk of this.chunks) {
      let score = 0;
      let matchedTerms = 0;

      for (const term of queryTokens) {
        let freq = chunk.tf.get(term) || 0;

        // Bidirectional prefix / root match (e.g. "indexing" <-> "index", "red" <-> "redis")
        if (freq === 0 && term.length >= 3) {
          for (const [docTerm, count] of chunk.tf.entries()) {
            if (
              docTerm.length >= 3 &&
              (docTerm.startsWith(term) || term.startsWith(docTerm))
            ) {
              freq += count * 0.7;
              break;
            }
          }
        }

        if (freq > 0) {
          matchedTerms++;
          const docFreq = this.df.get(term) || 1;
          const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
          const tfNorm = (freq * 2.2) / (freq + 1.2 * (0.25 + 0.75 * (chunk.tokens.length / 80)));
          score += idf * tfNorm;
          if (chunk.headingTokens.has(term)) {
            score += idf * 2.0;
          }
        }
      }

      if (queryLower.length >= 3 && chunk.lower.includes(queryLower)) {
        score += 5;
        matchedTerms = Math.max(matchedTerms, 1);
      }

      if (matchedTerms === 0) continue;

      if (queryTokens.length > 0) {
        score *= 1 + (matchedTerms / queryTokens.length) * 0.6;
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
