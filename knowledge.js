const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIMS = 256;
const EMBED_BATCH_SIZE = 50;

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

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function chunkMarkdown(rawText, maxChunkChars = 1100) {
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
    chunks.push({
      hash: sha256(text),
      heading: currentHeading,
      text,
      lower: text.toLowerCase(),
      tokens: tokenize(text),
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
  constructor(filePath, cachePath = null) {
    this.filePath = filePath;
    this.cachePath = cachePath;
    this.mtimeMs = 0;
    this.chunks = [];
    this.df = new Map();
    this.vectors = new Map(); // hash -> number[]
    this.syncPromise = null;
    this.loadCache();
  }

  setCachePath(cachePath) {
    this.cachePath = cachePath;
    this.loadCache();
  }

  loadCache() {
    if (!this.cachePath) return;
    try {
      if (!fs.existsSync(this.cachePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf-8'));
      if (
        parsed &&
        parsed.model === EMBEDDING_MODEL &&
        parsed.dims === EMBEDDING_DIMS &&
        parsed.vectors &&
        typeof parsed.vectors === 'object'
      ) {
        this.vectors = new Map(Object.entries(parsed.vectors));
      }
    } catch (err) {
      console.warn('Failed to load embedding cache:', err.message);
    }
  }

  saveCache() {
    if (!this.cachePath) return;
    try {
      const dir = path.dirname(this.cachePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const validHashes = new Set(this.chunks.map((c) => c.hash));
      const pruned = {};
      for (const [hash, vec] of this.vectors.entries()) {
        if (validHashes.size === 0 || validHashes.has(hash)) {
          pruned[hash] = vec;
        }
      }
      const tmp = `${this.cachePath}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({ model: EMBEDDING_MODEL, dims: EMBEDDING_DIMS, vectors: pruned }),
        'utf-8'
      );
      fs.renameSync(tmp, this.cachePath);
    } catch (err) {
      console.warn('Failed to save embedding cache:', err.message);
    }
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
        const unique = new Set(chunk.tokens);
        for (const term of unique) {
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

  /**
   * Incrementally embeds ONLY new or edited chunks (by SHA-256 hash) and persists
   * the vectors to disk so subsequent app launches require 0 embedding calls.
   */
  async syncEmbeddings(ai) {
    if (this.syncPromise) return this.syncPromise;

    this.syncPromise = (async () => {
      this.refreshIfNeeded();
      if (!ai || this.chunks.length === 0) return;

      const missing = this.chunks.filter((c) => !this.vectors.has(c.hash));
      if (missing.length === 0) return;

      console.log(`Embedding ${missing.length} new/changed knowledge.md chunks...`);
      for (let i = 0; i < missing.length; i += EMBED_BATCH_SIZE) {
        const batch = missing.slice(i, i + EMBED_BATCH_SIZE);
        const response = await ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: batch.map((c) => c.text),
          config: {
            outputDimensionality: EMBEDDING_DIMS,
            taskType: 'RETRIEVAL_DOCUMENT',
          },
        });

        const embeddings = response.embeddings || [];
        for (let j = 0; j < batch.length; j++) {
          const values = embeddings[j]?.values;
          if (Array.isArray(values) && values.length > 0) {
            this.vectors.set(batch[j].hash, values);
          }
        }
      }

      this.saveCache();
      console.log(`Cached ${this.vectors.size} chunk embeddings locally.`);
    })()
      .catch((err) => {
        console.warn('Background embedding sync skipped:', err.message);
      })
      .finally(() => {
        this.syncPromise = null;
      });

    return this.syncPromise;
  }

  rankBm25(query) {
    const queryTokens = tokenize(query);
    if (queryTokens.length === 0) return [];

    const N = this.chunks.length;
    const queryLower = query.toLowerCase().trim();
    const scored = [];

    for (let idx = 0; idx < this.chunks.length; idx++) {
      const chunk = this.chunks[idx];
      if (chunk.tokens.length === 0) continue;

      const tf = new Map();
      for (const t of chunk.tokens) {
        tf.set(t, (tf.get(t) || 0) + 1);
      }

      let score = 0;
      let matchedTerms = 0;
      for (const term of queryTokens) {
        const freq = tf.get(term) || 0;
        if (freq > 0) {
          matchedTerms++;
          const docFreq = this.df.get(term) || 1;
          const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
          const tfNorm = (freq * 2.2) / (freq + 1.2 * (0.25 + 0.75 * (chunk.tokens.length / 120)));
          score += idf * tfNorm;
          if (chunk.headingTokens.has(term)) {
            score += idf * 1.5;
          }
        }
      }

      if (matchedTerms === 0) continue;
      score *= 1 + (matchedTerms / queryTokens.length) * 0.5;
      if (queryLower.length >= 6 && chunk.lower.includes(queryLower)) {
        score += 4;
      }

      scored.push({ idx, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  search(query, topK = 4) {
    this.refreshIfNeeded();
    if (this.chunks.length === 0) return [];
    return this.rankBm25(query)
      .slice(0, topK)
      .map((s) => this.chunks[s.idx].text);
  }

  /**
   * Hybrid search combining BM25 keyword rank + cached Gemini embedding cosine similarity
   * via Reciprocal Rank Fusion (RRF). Falls back gracefully to BM25 if embeddings aren't ready.
   */
  async searchHybrid(ai, query, topK = 4) {
    const changed = this.refreshIfNeeded();
    if (this.chunks.length === 0) return [];

    // Trigger incremental background sync if knowledge.md was edited
    if (changed && ai) {
      void this.syncEmbeddings(ai);
    }

    const bm25Ranked = this.rankBm25(query);
    const hasVectors = ai && this.vectors.size > 0;

    if (!hasVectors) {
      return bm25Ranked.slice(0, topK).map((s) => this.chunks[s.idx].text);
    }

    let semanticRanked = [];
    try {
      const res = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: query,
        config: {
          outputDimensionality: EMBEDDING_DIMS,
          taskType: 'RETRIEVAL_QUERY',
        },
      });
      const queryVec = res.embeddings?.[0]?.values;
      if (Array.isArray(queryVec) && queryVec.length > 0) {
        for (let idx = 0; idx < this.chunks.length; idx++) {
          const vec = this.vectors.get(this.chunks[idx].hash);
          if (!vec) continue;
          const sim = cosineSimilarity(queryVec, vec);
          if (sim > 0.25) {
            semanticRanked.push({ idx, score: sim });
          }
        }
        semanticRanked.sort((a, b) => b.score - a.score);
      }
    } catch (err) {
      console.warn('Semantic query embedding fallback to BM25:', err.message);
      return bm25Ranked.slice(0, topK).map((s) => this.chunks[s.idx].text);
    }

    // Reciprocal Rank Fusion (RRF): favors chunks strong in semantic meaning AND/OR exact keywords
    const RRF_K = 40;
    const fused = new Map();

    semanticRanked.slice(0, 20).forEach((item, rank) => {
      fused.set(item.idx, (fused.get(item.idx) || 0) + 1.2 / (RRF_K + rank + 1));
    });

    bm25Ranked.slice(0, 20).forEach((item, rank) => {
      fused.set(item.idx, (fused.get(item.idx) || 0) + 1.0 / (RRF_K + rank + 1));
    });

    return Array.from(fused.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topK)
      .map(([idx]) => this.chunks[idx].text);
  }
}

module.exports = { KnowledgeIndex };
