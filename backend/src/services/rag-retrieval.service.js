const bruteForce = require("../algorithms/bruteForce");
const stopWords = new Set("a an the of for to in on at and or is are was were be been it its this that these those my me your you i we what which who when where how why can could would should do does did tell about please pdf document documents file uploaded upload mentioned name explain describe give from with as by say find show".split(" "));
const tokens = (text) => String(text).toLowerCase().match(/[\p{L}\p{N}]+(?:[+#.][\p{L}\p{N}]+)*/gu) || [];
const isOverview = (question) => /\b(?:summari[sz]e|summary|overview)\b|\b(?:topic|title|file\s*name|filename)\b|\bwhat\b.*\b(?:pdf|document|file)\b.*\b(?:about|contain|cover)\b/i.test(question);
const documentKey = (record) => record.metadata?.documentId || record.metadata?.fileName || record.id;

function retrieve(records, query, question, threshold) {
    // Filter before ranking so vectors without document text cannot crowd out evidence.
    const documents = records.filter((v) => typeof v.metadata?.text === "string" && v.metadata.text.trim());
    if (!documents.length) return { results: [], strategy: "no-document-text" };
    const ranked = bruteForce.search(documents, query, Math.min(documents.length, 1000), "cosine");
    if (isOverview(question)) {
        // A general question about "the PDF" refers to the latest uploaded document.
        const latest = [...documents].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))[0];
        const chunks = ranked.filter((v) => documentKey(v) === documentKey(latest))
            .sort((a, b) => (a.metadata.chunkIndex || 0) - (b.metadata.chunkIndex || 0));
        // Cover both beginning and end of long documents within a bounded context.
        const results = chunks.length <= 20 ? chunks : Array.from({ length: 20 }, (_, i) => chunks[Math.round(i * (chunks.length - 1) / 19)]);
        return { results, strategy: "document-overview" };
    }
    const terms = [...new Set(tokens(question).filter((word) => word.length >= 2 && !stopWords.has(word)))];
    const candidates = ranked.map((v) => {
        const words = new Set(tokens(v.metadata.text));
        const lexicalScore = terms.length ? terms.filter((term) => words.has(term)).length / terms.length : 0;
        // Require all meaningful query terms for the lexical fallback. A single generic
        // word in a longer question must not bypass the user's semantic threshold.
        return { ...v, lexicalScore, retrievalScore: v.score + lexicalScore * 0.3 };
    }).filter((v) => v.score >= threshold || v.lexicalScore === 1)
        .sort((a, b) => b.retrievalScore - a.retrievalScore || a.id.localeCompare(b.id));
    return { results: candidates.slice(0, 5), strategy: "hybrid" };
}
module.exports = { retrieve, isOverview };
