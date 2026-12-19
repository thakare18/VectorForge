const { generateResponse, generateEmbedding, generateAnswer } = require("../services/ai.service");
const { loadVectors } = require("../services/vector.persistence.service");
const { retrieve } = require("../services/rag-retrieval.service");
const profile = require("../config/embedding");
const { validateValues } = require("../validators/vector.contract");
const input = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 16000;
const failures = {
    AI_TIMEOUT: [504, "AI response timed out. Please try again shortly."],
    AI_QUOTA_EXCEEDED: [429, "AI usage limit reached. Wait before retrying; if it persists, check the Gemini project's quota and billing."],
    AI_CONFIGURATION_ERROR: [503, "AI configuration needs attention. Check the server's Gemini API key, model access and billing."],
    AI_UNAVAILABLE: [503, "AI provider is temporarily unavailable. Please try again shortly."],
    AI_CONTENT_BLOCKED: [422, "The AI provider could not answer this request. Try rephrasing your question."],
    AI_OUTPUT_LIMIT: [502, "AI reached its response limit. Please ask a shorter or more specific question."],
    AI_INVALID_RESPONSE: [502, "AI returned no usable answer. Please try again."]
};
const fail = (res, error) => {
    if (!error) error = { code: "AI_INVALID_RESPONSE" };
    const [status, message] = error?.status === 413 ? [413, "Search dataset exceeds the in-process search budget."] :
        failures[error?.code] || [503, "The request could not be completed. Please try again shortly."];
    const code = failures[error?.code] ? error.code : "REQUEST_FAILED";
    console.warn("AI request failed:", code, "status:", status);
    return res.status(status).json({ success: false, code, message });
};
const usable = (text) => typeof text === "string" && Boolean(text.trim());
const chat = async (req, res) => {
    if (!input(req.body?.prompt)) return res.status(400).json({ success: false, message: "A prompt of up to 16000 characters is required." });
    try {
        const answer = await generateResponse(req.body.prompt.trim(), { signal: AbortSignal.timeout(45000) });
        if (!usable(answer)) return fail(res);
        res.json({ success: true, answer });
    } catch (error) { return fail(res, error); }
};
const embed = async (req, res) => {
    if (!input(req.body?.text)) return res.status(400).json({ success: false, message: "Text of up to 16000 characters is required." });
    try {
        const embedding = await generateEmbedding(req.body.text.trim(), { signal: AbortSignal.timeout(45000) });
        validateValues(embedding, profile.dimensions);
        res.json({ success: true, dimensions: embedding.length, embeddingModel: profile.model, profile: profile.profile, embedding });
    } catch (error) { return fail(res, error); }
};
const ragChat = async (req, res) => {
    const threshold = req.body?.similarityThreshold ?? 0.6;
    if (!input(req.body?.question) || typeof threshold !== "number" || !Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
        return res.status(400).json({ success: false, message: "A question and a numeric similarityThreshold from 0 to 1 are required." });
    }
    try {
        const signal = AbortSignal.timeout(45000), question = req.body.question.trim();
        const records = await loadVectors(req.user._id);
        const compatible = records.filter((v) => v.values.length === profile.dimensions && v.embeddingModel === profile.model && (!v.profile || v.profile === profile.profile));
        const excludedVectors = records.length - compatible.length;
        if (records.length && !compatible.length) return res.status(409).json({ success: false,
            message: "No compatible document embeddings. Verify legacy model metadata or re-upload documents; existing data has been preserved.", excludedVectors });
        const common = { success: true, similarityThreshold: threshold, excludedVectors, embeddingModel: profile.model };
        if (!compatible.length) return res.json({ ...common, retrievedChunks: 0, sources: [], answer: "Upload a PDF document first, then ask a question in RAG Mode." });
        if (/^(?:hi|hello|hey|namaste)[\s!.?]*$/i.test(question)) return res.json({ ...common, retrievedChunks: 0, sources: [], answer: "Hi! Ask a question about your PDF, or ask me to summarize it." });
        const query = await generateEmbedding(question, { signal }); validateValues(query, profile.dimensions);
        const { results, strategy } = retrieve(compatible, query, question, threshold);
        if (!results.length) return res.json({ ...common, retrievedChunks: 0, sources: [], answer: "I couldn't find the answer in the uploaded document." });
        // Include document identity for title/topic questions; treat filenames as untrusted data.
        let budget = 20000;
        const excerpts = results.map((v) => {
            const text = v.metadata.text.slice(0, Math.max(0, budget)); budget -= text.length;
            return { id: v.id, fileName: v.metadata.fileName || "Uploaded document", text };
        }).filter((v) => v.text);
        const included = new Set(excerpts.map((v) => v.id));
        const context = JSON.stringify(excerpts);
        const answer = await generateAnswer(context, question, { signal });
        if (!usable(answer)) return fail(res);
        const sources = results.filter((v) => included.has(v.id)).map((v) => ({ id: v.id, fileName: v.metadata.fileName,
            score: Number(v.score.toFixed(4)) }));
        res.json({ ...common, retrievalStrategy: strategy, retrievedChunks: sources.length, sources, answer });
    } catch (error) { return fail(res, error); }
};
module.exports = { chat, embed, ragChat };
