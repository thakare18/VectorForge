const { test } = require("node:test");
const assert = require("node:assert/strict");
const { retrieve } = require("../src/services/rag-retrieval.service");
const record = (id, score, text, extra = {}) => ({ id, values: [score, Math.sqrt(1 - score ** 2)], metadata: { text, ...extra } });

test("exact keyword retrieves document evidence below the semantic threshold and outside semantic top five", () => {
    const rows = Array.from({ length: 6 }, (_, i) => record("unrelated" + i, 0.7, "Unrelated stored passage"));
    rows.push(record("render", 0.53, "The app uses Render for backend deployment."));
    const result = retrieve(rows, [1, 0], "Render", 0.6);
    assert.equal(result.results[0].id, "render"); assert.equal(result.results[0].lexicalScore, 1);
    assert.ok(result.results[0].score < 0.6); assert.equal(result.strategy, "hybrid");
});
test("matching common words or only one term does not bypass the semantic threshold", () => {
    const rows = [record("partial", 0.3, "Render hosts this backend. The PDF contains deployment details.")];
    assert.equal(retrieve(rows, [1, 0], "Does Render support quantum teleportation?", 0.6).results.length, 0);
    assert.equal(retrieve(rows, [1, 0], "what is that pdf", 0.6).results.length, 0);
    assert.equal(retrieve(rows, [1, 0], "Blender", 0.6).results.length, 0);
});
test("topic and summary questions retrieve the latest document in reading order despite low cosine scores", () => {
    const rows = [
        { ...record("old", 0.9, "Old topic", { documentId: "old" }), createdAt: "2026-01-01" },
        { ...record("second", 0.3, "Projects and skills", { documentId: "latest", chunkIndex: 2, fileName: "resume.pdf" }), createdAt: "2026-12-19" },
        { ...record("first", 0.2, "Mira's resume", { documentId: "latest", chunkIndex: 1, fileName: "resume.pdf" }), createdAt: "2026-12-19" }
    ];
    for (const question of ["name of that pdf topic", "Summarize the uploaded document", "What is this PDF about?"]) {
        const result = retrieve(rows, [1, 0], question, 0.6);
        assert.equal(result.strategy, "document-overview");
        assert.deepEqual(result.results.map((v) => v.id), ["first", "second"]);
    }
});
test("blank metadata is excluded before ranking and overview context stays bounded with end coverage", () => {
    const rows = Array.from({ length: 100 }, (_, i) => record(String(i), 0.2, "Document text", { documentId: "long", chunkIndex: i }));
    rows.unshift(record("blank", 0.99, " "));
    const { results } = retrieve(rows, [1, 0], "summary", 0.6);
    assert.equal(results.length, 20); assert.equal(results[0].id, "0"); assert.equal(results.at(-1).id, "99");
});
